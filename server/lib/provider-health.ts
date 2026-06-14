// Task #1321 — Provider health-check module.
//
// Runs a minimal probe call against each configured AI provider on server
// startup and stores the outcome in memory so the /api/system/status endpoint
// can surface per-provider health without making a live API call on every
// admin page-load.
//
// Design constraints:
// - Non-blocking: the startup hook fires after httpServer.listen() resolves
//   (via the existing bindGate pattern in routes.ts) so it never delays boot.
// - Minimal cost: each probe sends max_tokens=1 with a trivial prompt.
// - Self-healing: re-check can be triggered at any time via
//   runProviderHealthChecks(); the status endpoint exposes a manual-refresh
//   mechanism so admins can re-probe without restarting the server.
// - Silent: failures are caught and recorded rather than thrown; the check
//   must never crash the server.
// - Model negotiation: Anthropic probes try models in descending quality
//   order and adopt the first one that responds OK. The effective model is
//   exported so callModel() can use it as the runtime default for the
//   server-side Anthropic key — preventing permanent 404 loops when the
//   key doesn't have access to the preferred model.
//
// ── OPERATOR NOTE — Dynamic Anthropic Model Adoption ─────────────────────────
// The Anthropic model used at runtime is NOT statically determined. It depends
// on which models the server-side API key (Anthropic_API / ANTHROPIC_API_KEY)
// has access to.
//
// On every server start, the probe iterates ANTHROPIC_MODEL_PRIORITY and runs
// a max_tokens=1 API call per candidate. The first model that responds HTTP 200
// is adopted: PROVIDER_DEFAULT_MODELS.anthropic is patched to that value in
// memory. All subsequent Anthropic calls in the same process (failover, baseline
// sidecar, etc.) use this adopted model.
//
// Implication for baseline comparisons: if you compare baseline output across
// two server instances started with different API keys, the Anthropic model may
// differ. The /api/system/status → providerHealth.anthropic.model field shows
// which model was adopted for the running instance.
//
// To pin a specific model regardless of key access, add it as the first entry
// in ANTHROPIC_MODEL_PRIORITY. If the key doesn't support it, the probe will
// fall back to the next candidate anyway.
// ─────────────────────────────────────────────────────────────────────────────

import { resolveServerApiKey, PROVIDER_DEFAULT_MODELS, setAnthropicFailoverEnabled, registerProviderHealthGetter } from "./runtime/providers/index";

// Task #1547 — Extended health states for explicit operator visibility.
// "credits_exhausted" — probe returned HTTP 400 with a billing/credit signal
//   (Anthropic: "credit balance is too low"). The key is valid but the account
//   has run out of credits. Anthropic is removed from the failover chain.
// "rate_limited"      — probe hit a 429. Key is valid; provider is throttling.
// "auth_invalid"      — probe returned 401/403. Key is present but rejected.
// "transient_degraded"— probe hit 5xx / network error. May self-heal.
// "provider_unavailable" — probe returned non-200 that doesn't match any known
//   category (e.g. 503 without JSON body).
export type ProviderHealthStatus =
  | "ok"
  | "degraded"
  | "credits_exhausted"
  | "rate_limited"
  | "auth_invalid"
  | "transient_degraded"
  | "provider_unavailable"
  | "unconfigured"
  | "pending";

export interface ProviderHealthResult {
  status: ProviderHealthStatus;
  model: string | null;
  checkedAt: string | null;
  latencyMs: number | null;
  error: string | null;
  /** true when the probe completed successfully (status === "ok"); false for every non-ok or sentinel result. */
  reachable: boolean;
  /** Populated only when the probe promise itself rejected unexpectedly (allSettled "rejected" arm). null otherwise. */
  failureReason: string | null;
}

export interface AllProviderHealth {
  openai: ProviderHealthResult;
  anthropic: ProviderHealthResult;
  gemini: ProviderHealthResult;
}

const PENDING: ProviderHealthResult = {
  status: "pending",
  model: null,
  checkedAt: null,
  latencyMs: null,
  error: null,
  reachable: false,
  failureReason: null,
};

let _health: AllProviderHealth = {
  openai: { ...PENDING },
  anthropic: { ...PENDING },
  gemini: { ...PENDING },
};

export function getProviderHealth(): AllProviderHealth {
  return _health;
}

// Register the getter with providers/index.ts so isProviderAvailableAsFailover
// and getFailoverProviders can read probe state synchronously without require().
// This call executes at module-evaluation time, after providers/index.ts is
// already fully loaded (it was imported above), so there is no circular hazard.
registerProviderHealthGetter(() => _health as unknown as Record<string, { status: string } | undefined>);

// ─── Probe implementations ────────────────────────────────────────────────────

// Task #1547 — Shared HTTP-status → ProviderHealthStatus classifier used by
// probeOpenAI and probeGemini so all three probes produce consistent, granular
// actionable states instead of collapsing everything to "degraded".
function classifyHttpProbeStatus(statusCode: number, body: string): ProviderHealthStatus {
  // Billing / credit exhaustion — check body first (provider-specific signals)
  if (bodyIndicatesCreditsExhausted(body)) return "credits_exhausted";
  const lowerBody = body.toLowerCase();
  if (
    lowerBody.includes("insufficient_quota") ||
    lowerBody.includes("billing") ||
    lowerBody.includes("quota exceeded") ||
    lowerBody.includes("resource_exhausted") ||
    lowerBody.includes("resource exhausted") ||
    statusCode === 402
  ) return "credits_exhausted";
  // Auth / key invalid
  if (statusCode === 401 || statusCode === 403) return "auth_invalid";
  // Rate limiting — key is valid but throttled
  if (statusCode === 429) return "rate_limited";
  // Server-side transient errors — may self-heal
  if (statusCode >= 500) return "transient_degraded";
  // Any other non-OK HTTP status
  return "provider_unavailable";
}

// Ordered list of OpenAI model candidates, from highest quality to most
// universally accessible. The health probe tries each in turn and adopts
// the first one that returns HTTP 200. This mirrors the Anthropic adoption
// pattern so both providers automatically degrade to what the key supports.
const OPENAI_MODEL_PRIORITY: string[] = [
  "gpt-5-mini",
  "gpt-4o",
  "gpt-4-turbo",
  "gpt-4",
];

async function listOpenAIModels(apiKey: string, baseURL: string): Promise<string[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`${baseURL}/models`, {
      method: "GET",
      headers: { "Authorization": `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) return [];
    const data = await response.json() as { data?: { id: string }[] };
    const models = (data.data ?? [])
      .filter(m => typeof m.id === "string" && m.id.startsWith("gpt"))
      .map(m => m.id);
    console.log(`[provider-health] OpenAI /v1/models returned ${models.length} model(s): ${models.slice(0, 5).join(", ")}${models.length > 5 ? "..." : ""}`);
    return models;
  } catch {
    clearTimeout(timer);
    return [];
  }
}

async function probeOpenAISingleModel(
  apiKey: string,
  baseURL: string,
  model: string,
): Promise<{ ok: boolean; latencyMs: number; error: string | null; noAccess: boolean; modelNotFound: boolean }> {
  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, max_completion_tokens: 1, messages: [{ role: "user", content: "ping" }] }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - t0;
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      const noAccess = response.status === 401 || response.status === 403;
      const modelNotFound = response.status === 404 ||
        (response.status === 400 && body.includes("model_not_found")) ||
        body.includes("does not exist") ||
        body.includes("does not have access");
      return { ok: false, latencyMs, error: `HTTP ${response.status}: ${body.slice(0, 200)}`, noAccess, modelNotFound };
    }
    return { ok: true, latencyMs, error: null, noAccess: false, modelNotFound: false };
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, latencyMs: Date.now() - t0, error: err instanceof Error ? err.message : String(err), noAccess: false, modelNotFound: false };
  }
}

async function probeOpenAI(): Promise<ProviderHealthResult> {
  const replitApiKey = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  const replitBaseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  const directKey = process.env.OpenAI ?? process.env.OPENAI_API_KEY;

  if (!replitApiKey && !directKey) {
    return {
      status: "unconfigured",
      model: PROVIDER_DEFAULT_MODELS.openai,
      checkedAt: new Date().toISOString(),
      latencyMs: null,
      error: "No OpenAI API key configured (neither AI_INTEGRATIONS_OPENAI_API_KEY nor OpenAI/OPENAI_API_KEY found)",
      reachable: false,
      failureReason: null,
    };
  }

  // Resolve best available key + base URL, mirroring callOpenAI's fallback chain.
  const effectiveKey = replitApiKey ?? directKey!;
  const effectiveBaseURL = replitApiKey
    ? (replitBaseURL ?? "https://api.openai.com/v1")
    : "https://api.openai.com/v1";

  // Fast path: try the preferred model first.
  const preferred = PROVIDER_DEFAULT_MODELS.openai;
  const fastResult = await probeOpenAISingleModel(effectiveKey, effectiveBaseURL, preferred);
  if (fastResult.ok) {
    return { status: "ok", model: preferred, checkedAt: new Date().toISOString(), latencyMs: fastResult.latencyMs, error: null, reachable: true, failureReason: null };
  }

  // If key is fundamentally invalid (auth error), no point trying other models.
  if (fastResult.noAccess) {
    return { status: "auth_invalid", model: preferred, checkedAt: new Date().toISOString(), latencyMs: fastResult.latencyMs, error: fastResult.error, reachable: false, failureReason: null };
  }

  // Preferred model inaccessible — try the managed→direct key chain if applicable.
  if (replitApiKey && directKey && directKey !== replitApiKey) {
    console.log(`[provider-health] OpenAI managed key unavailable for "${preferred}" — probing direct key fallback`);
    const directFast = await probeOpenAISingleModel(directKey, "https://api.openai.com/v1", preferred);
    if (directFast.ok) {
      return { status: "ok", model: preferred, checkedAt: new Date().toISOString(), latencyMs: directFast.latencyMs, error: null, reachable: true, failureReason: null };
    }
  }

  // Preferred model unavailable with all keys — discover what models this key
  // actually supports, then waterfall through OPENAI_MODEL_PRIORITY to adopt
  // the best accessible one. Mirrors the Anthropic adoption pattern exactly.
  console.log(`[provider-health] OpenAI preferred model "${preferred}" unavailable — running model adoption waterfall`);
  const discovered = await listOpenAIModels(effectiveKey, effectiveBaseURL);
  const candidates = discovered.length > 0
    ? [
        ...OPENAI_MODEL_PRIORITY.filter(m => discovered.includes(m)),
        ...OPENAI_MODEL_PRIORITY.filter(m => !discovered.includes(m)),
      ]
    : OPENAI_MODEL_PRIORITY;

  for (const candidate of candidates) {
    if (candidate === preferred) continue; // already tried
    const r = await probeOpenAISingleModel(effectiveKey, effectiveBaseURL, candidate);
    if (r.ok) {
      console.log(`[provider-health] OpenAI: adopted model "${candidate}" (preferred "${preferred}" unavailable with this key)`);
      PROVIDER_DEFAULT_MODELS.openai = candidate;
      return { status: "ok", model: candidate, checkedAt: new Date().toISOString(), latencyMs: r.latencyMs, error: null, reachable: true, failureReason: null };
    }
    if (r.noAccess) break; // auth failed — key is unusable
  }

  return {
    status: "provider_unavailable",
    model: preferred,
    checkedAt: new Date().toISOString(),
    latencyMs: fastResult.latencyMs,
    error: fastResult.error,
    reachable: false,
    failureReason: null,
  };
}

// Task #1321 — ordered list of Anthropic model candidates, from highest
// quality to most universally accessible. The health probe tries each in
// turn and adopts the first one that returns HTTP 200. If all explicit
// candidates fail (e.g. the server-side API key belongs to a restricted
// Anthropic workspace), the probe also calls GET /v1/models to discover
// what IS available and adopts the first usable model it finds there.
// Task #1321 — Session 16109 showed this API key is provisioned for Claude 4
// (claude-opus-4-x / claude-sonnet-4-x) and has NO access to Claude 3.x
// models. Claude 4 models are listed first so the fast path succeeds on the
// first try. Claude 3.x models remain as fallbacks for keys that only have
// Claude 3 access.
const ANTHROPIC_MODEL_PRIORITY: string[] = [
  // Claude 4 series (latest — this key only has access to these)
  "claude-sonnet-4-5",
  "claude-haiku-4-5",
  "claude-opus-4-5-20251101",
  "claude-haiku-4-5-20251001",
  "claude-sonnet-4-6",
  "claude-opus-4-7",
  "claude-opus-4-6",
  // Claude 3.5 series (for keys with broader access)
  "claude-3-5-sonnet-20241022",
  "claude-3-5-haiku-20241022",
  // Claude 3 series (most permissive — nearly all keys)
  "claude-3-opus-20240229",
  "claude-3-haiku-20240307",
];

// Mutable effective model: starts as the configured default, updated by
// the health-check probe to the first model that actually succeeds.
let _effectiveAnthropicModel: string = PROVIDER_DEFAULT_MODELS.anthropic;

export function getEffectiveAnthropicModel(): string {
  return _effectiveAnthropicModel;
}

// Task #1547 — Helper to detect billing/credit exhaustion signals in a response body.
// Anthropic returns HTTP 400 (not 402) with these strings when the account
// has run out of prepaid credits. We must NOT treat this as transient degradation —
// it is a permanent billing barrier until the account is topped up.
function bodyIndicatesCreditsExhausted(body: string): boolean {
  const lower = body.toLowerCase();
  return (
    lower.includes("credit balance is too low") ||
    lower.includes("insufficient_quota") ||
    lower.includes("billing_error") ||
    lower.includes("out of credit") ||
    lower.includes("credits exhausted") ||
    lower.includes("payment required") ||
    lower.includes("quota_exceeded")
  );
}

async function probeAnthropicModel(apiKey: string, model: string): Promise<{
  ok: boolean;
  latencyMs: number;
  error: string | null;
  noAccess: boolean;
  creditsExhausted: boolean;
}> {
  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 1,
        messages: [{ role: "user", content: "ping" }],
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - t0;
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      // Task #1547 — HTTP 400 with credit/billing signal → credits_exhausted.
      // Must be checked BEFORE the noAccess (401/403/404) check so a 400
      // credit error is classified correctly rather than falling into the
      // transient bucket (anyTransient = true → "degraded" → kept in failover
      // chain even though the account cannot make any calls).
      const creditsExhausted = response.status === 400 && bodyIndicatesCreditsExhausted(body);
      // 401/403/404 = key-level access denial (no-access); 5xx = transient outage.
      const noAccess = !creditsExhausted && (response.status === 401 || response.status === 403 || response.status === 404);
      return { ok: false, latencyMs, error: `HTTP ${response.status}: ${body.slice(0, 200)}`, noAccess, creditsExhausted };
    }
    return { ok: true, latencyMs, error: null, noAccess: false, creditsExhausted: false };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      latencyMs: Date.now() - t0,
      error: err instanceof Error ? err.message : String(err),
      noAccess: false,
      creditsExhausted: false, // network / timeout error — treat as transient
    };
  }
}

/**
 * Fetch the list of models the API key has access to via GET /v1/models.
 * Returns model IDs sorted by the API (most recent first in Anthropic's case).
 */
async function listAnthropicModels(apiKey: string): Promise<string[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch("https://api.anthropic.com/v1/models", {
      method: "GET",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) return [];
    const data = await response.json() as { data?: { id: string; type?: string }[] };
    const models = (data.data ?? [])
      .filter(m => typeof m.id === "string" && m.id.startsWith("claude"))
      .map(m => m.id);
    console.log(`[provider-health] Anthropic /v1/models returned ${models.length} model(s): ${models.slice(0, 5).join(", ")}${models.length > 5 ? "..." : ""}`);
    return models;
  } catch (err: unknown) {
    console.warn('[PROVIDER-HEALTH] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
    clearTimeout(timer);
    return [];
  }
}

async function probeAnthropic(): Promise<ProviderHealthResult> {
  const apiKey = resolveServerApiKey("anthropic");
  if (!apiKey) {
    return {
      status: "unconfigured",
      model: PROVIDER_DEFAULT_MODELS.anthropic,
      checkedAt: new Date().toISOString(),
      latencyMs: null,
      error: "No server API key configured (BYOK-only mode)",
      reachable: false,
      failureReason: null,
    };
  }

  // Task #1352 — Use /v1/models discovery as a candidate pre-filter BEFORE probing.
  // Previously the probe tried all 11 ANTHROPIC_MODEL_PRIORITY candidates sequentially
  // (up to 165s at 15s per probe), then fell back to /v1/models. Reversed order:
  //   1. Call /v1/models first to learn which models the API key can actually access.
  //   2. Build the candidate list as the intersection of ANTHROPIC_MODEL_PRIORITY
  //      (quality ordering) and the discovered set, with any discovery-only models
  //      appended at the end.
  //   3. If discovery returns nothing (network error or key without list permission),
  //      fall back to probing the full priority list.
  // This dramatically reduces probe time: a key with 2 accessible models now runs
  // at most 2 probes instead of potentially all 11.
  const discoveredModels = await listAnthropicModels(apiKey);

  let candidates: string[];
  if (discoveredModels.length > 0) {
    const priorityFiltered = ANTHROPIC_MODEL_PRIORITY.filter(m => discoveredModels.includes(m));
    const discoveryOnly = discoveredModels.filter(m => !ANTHROPIC_MODEL_PRIORITY.includes(m));
    candidates = [...priorityFiltered, ...discoveryOnly];
    console.log(`[provider-health] Anthropic: /v1/models returned ${discoveredModels.length} model(s); probing ${candidates.length} candidate(s)`);
  } else {
    candidates = ANTHROPIC_MODEL_PRIORITY;
    console.log(`[provider-health] Anthropic: /v1/models returned no results — probing full priority list (${candidates.length} candidates)`);
  }

  // Probe candidates in order; adopt the first that responds HTTP 200.
  // Task #1547 — Track specific failure categories across all model probes.
  // "noAccess"        (4xx auth denial) → "unconfigured": config gap
  // "creditsExhausted" (400 billing)   → "credits_exhausted": billing gap; remove from failover
  // transient         (5xx / network)  → "transient_degraded": keep in failover; may self-heal
  let lastError: string | null = null;
  let anyTransient = false;
  let anyCreditExhausted = false;
  for (const candidate of candidates) {
    const probe = await probeAnthropicModel(apiKey, candidate);
    if (probe.ok) {
      if (candidate !== _effectiveAnthropicModel) {
        console.log(`[provider-health] Anthropic: adopted model "${candidate}" (preferred "${PROVIDER_DEFAULT_MODELS.anthropic}" unavailable with this key)`);
        _effectiveAnthropicModel = candidate;
        PROVIDER_DEFAULT_MODELS.anthropic = candidate;
      }
      return {
        status: "ok",
        model: candidate,
        checkedAt: new Date().toISOString(),
        latencyMs: probe.latencyMs,
        error: null,
        reachable: true,
        failureReason: null,
      };
    }
    lastError = probe.error;
    if (probe.creditsExhausted) {
      anyCreditExhausted = true;
      // Credit exhaustion is account-wide — no point probing other models.
      console.warn(`[provider-health] Anthropic model "${candidate}" probe → credit balance exhausted (HTTP 400). Stopping probe loop — all models share the same billing account.`);
      break;
    }
    if (!probe.noAccess) anyTransient = true;
    console.warn(`[provider-health] Anthropic model "${candidate}" probe failed: ${probe.error}`);
  }

  // All candidates exhausted.
  // "credits_exhausted" = probe returned HTTP 400 with a billing/credit signal.
  //   Account has no credits — all models will fail. Remove from failover chain.
  // "unconfigured" = every probe returned a 4xx access denial → config gap.
  //   Failover will be disabled.
  // "transient_degraded" = at least one failure was transient (5xx / network).
  //   Keep Anthropic in the failover chain; a runtime attempt may succeed.
  const finalStatus: ProviderHealthStatus = anyCreditExhausted
    ? "credits_exhausted"
    : anyTransient
      ? "transient_degraded"
      : "unconfigured";

  const diagError = anyCreditExhausted
    ? `Anthropic account credit balance is too low. Top up credits at console.anthropic.com to restore failover capability. ` +
      `(HTTP 400 — credit balance too low; all models share the same billing account) Last error: ${lastError}`
    : discoveredModels.length === 0
      ? `API key has no accessible Claude models (all known models returned errors; /v1/models returned 0 results). ` +
        `This likely indicates the Anthropic workspace has all models disabled or the key is for a restricted integration. ` +
        `Replace the Anthropic_API / ANTHROPIC_API_KEY env var with a key that has model access.`
      : `All ${discoveredModels.length} discovered model(s) also failed. Last error: ${lastError}`;

  return {
    status: finalStatus,
    model: PROVIDER_DEFAULT_MODELS.anthropic,
    checkedAt: new Date().toISOString(),
    latencyMs: null,
    error: diagError,
    reachable: false,
    failureReason: null,
  };
}

async function probeGemini(): Promise<ProviderHealthResult> {
  const model = PROVIDER_DEFAULT_MODELS.gemini;
  const apiKey = resolveServerApiKey("gemini");
  if (!apiKey) {
    return { status: "unconfigured", model, checkedAt: new Date().toISOString(), latencyMs: null, error: "No server API key configured (BYOK-only mode)", reachable: false, failureReason: null };
  }
  const t0 = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    let response: Response;
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "ping" }] }],
            generationConfig: { maxOutputTokens: 1 },
          }),
          signal: controller.signal,
        }
      );
    } finally {
      clearTimeout(timer);
    }
    const latencyMs = Date.now() - t0;
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      return {
        status: classifyHttpProbeStatus(response.status, body),
        model,
        checkedAt: new Date().toISOString(),
        latencyMs,
        error: `HTTP ${response.status}: ${body.slice(0, 200)}`,
        reachable: false,
        failureReason: null,
      };
    }
    return { status: "ok", model, checkedAt: new Date().toISOString(), latencyMs, error: null, reachable: true, failureReason: null };
  } catch (err) {
    return {
      status: "provider_unavailable",
      model,
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - t0,
      error: err instanceof Error ? err.message : String(err),
      reachable: false,
      failureReason: null,
    };
  }
}

// ─── Public entry points ──────────────────────────────────────────────────────

/**
 * Run probes against all providers concurrently and store results.
 * Safe to call multiple times (e.g. manual refresh from admin panel).
 */
export async function runProviderHealthChecks(): Promise<AllProviderHealth> {
  console.log("[provider-health] Running provider health probes...");

  // Promise.allSettled ensures one provider timing out or throwing unexpectedly
  // never suppresses health data for the other two providers.  Each settled
  // result is either fulfilled (use the value as-is) or rejected (construct a
  // degraded sentinel with reachable: false so consumers can distinguish a
  // genuine probe result from an infrastructure failure).
  const settled = await Promise.allSettled([
    probeOpenAI(),
    probeAnthropic(),
    probeGemini(),
  ]);

  function toResult(
    settled: PromiseSettledResult<ProviderHealthResult>,
    fallbackModel: string,
  ): ProviderHealthResult {
    if (settled.status === "fulfilled") return settled.value;
    const reason = settled.reason instanceof Error ? settled.reason.message : String(settled.reason);
    return {
      status: "degraded",
      model: fallbackModel,
      checkedAt: new Date().toISOString(),
      latencyMs: null,
      error: reason,
      reachable: false,
      failureReason: reason,
    };
  }

  const [openai, anthropic, gemini] = [
    toResult(settled[0], PROVIDER_DEFAULT_MODELS.openai),
    toResult(settled[1], PROVIDER_DEFAULT_MODELS.anthropic),
    toResult(settled[2], PROVIDER_DEFAULT_MODELS.gemini),
  ];

  _health = { openai, anthropic, gemini };

  // Task #1352 / Task #1547 — Sync the failover-chain gate with the probe result.
  // When no working model was found, Anthropic is removed from the runtime
  // failover list so a genuine GPT failure doesn't burn a 404/400 round-trip.
  // The gate is re-enabled automatically on any subsequent successful probe.
  const anthropicOperational = anthropic.status === "ok";
  // Task #1547 — Disable failover for BOTH hard access denials ("unconfigured")
  // AND credit exhaustion ("credits_exhausted"). A "transient_degraded" result
  // means at least one failure was transient (5xx / network), so Anthropic stays
  // in the failover chain for a runtime retry attempt. "degraded" (legacy) is
  // kept for backwards-compat with existing test fixtures.
  const anthropicShouldBeDisabled =
    anthropic.status === "unconfigured" ||
    anthropic.status === "credits_exhausted";
  setAnthropicFailoverEnabled(!anthropicShouldBeDisabled);

  console.log(
    `[provider-health] OpenAI: ${openai.status} | Anthropic: ${anthropic.status} | Gemini: ${gemini.status}`
  );
  if (!anthropicOperational && resolveServerApiKey("anthropic")) {
    // Key is present but the probe found no working model. Log a status-accurate
    // message that matches the actual failover gate behavior:
    if (anthropic.status === "unconfigured") {
      console.warn(`[provider-health] Anthropic unconfigured (all probes 4xx access denial) — removed from failover chain. Error: ${anthropic.error}`);
    } else if (anthropic.status === "credits_exhausted") {
      console.warn(`[provider-health] Anthropic credits_exhausted (HTTP 400 billing) — removed from failover chain. Top up at console.anthropic.com. Error: ${anthropic.error}`);
    } else {
      console.warn(`[provider-health] Anthropic ${anthropic.status} (transient probe failure at startup) — kept in failover chain for runtime retry. Error: ${anthropic.error}`);
    }
  }

  return _health;
}

/**
 * Fire-and-forget probe run for the server startup hook.
 * Logs results; never throws.
 */
export function scheduleStartupProviderHealthCheck(delayMs = 5_000): void {
  setTimeout(() => {
    runProviderHealthChecks().catch((err) => {
      console.warn("[provider-health] Startup probe failed unexpectedly:", err instanceof Error ? err.message : String(err));
    });
  }, delayMs);
}
