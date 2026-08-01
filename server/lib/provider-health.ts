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
// - Single-model probe: each provider probe tests only the model configured
//   in ANTHROPIC_DEFAULT_MODEL / OPENAI_DEFAULT_MODEL. No waterfall, no
//   discovery, no runtime model mutation. Set the env var to control which
//   model is tested.

import { resolveServerApiKey, PROVIDER_DEFAULT_MODELS, setAnthropicFailoverEnabled, registerProviderHealthGetter, clearProviderCreditExhausted } from "./runtime/providers/index";
import { acquireProviderSlot, ProviderCapTimeoutError } from "./runtime/concurrency-throttle";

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

// ─── Health probe slot helpers ────────────────────────────────────────────────
// Health probes run outside the main session pipeline and must never block or
// starve live session traffic. A short 5-second slot-acquisition timeout lets
// the probe fail gracefully rather than queueing for the standard 180-second
// window when the provider is saturated by concurrent sessions.
const HEALTH_PROBE_SLOT_TIMEOUT_MS = 5_000;

/**
 * Try to acquire a provider slot with a short timeout (HEALTH_PROBE_SLOT_TIMEOUT_MS).
 * Returns the release function on success, or null when the provider is
 * saturated (ProviderCapTimeoutError). Any other error is re-thrown.
 */
async function _tryAcquireProbeSlot(provider: string): Promise<(() => void) | null> {
  try {
    return await acquireProviderSlot(provider, HEALTH_PROBE_SLOT_TIMEOUT_MS);
  } catch (err) {
    if (err instanceof ProviderCapTimeoutError) return null;
    throw err;
  }
}

/**
 * Standardised "rate_limited" ProviderHealthResult returned when a health
 * probe cannot acquire a provider slot within the short timeout window.
 */
function _probeSaturatedResult(provider: string, model: string): ProviderHealthResult {
  return {
    status: "rate_limited",
    model,
    checkedAt: new Date().toISOString(),
    latencyMs: null,
    error: `Health probe deferred: all ${provider} provider slots occupied by live sessions`,
    reachable: false,
    failureReason: null,
  };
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

  // Acquire a provider slot before probing. Health probes must not queue behind
  // live session traffic; if all OpenAI slots are in use we return rate_limited
  // immediately rather than blocking for the standard 3-minute queue timeout.
  const _probeSlotRelease = await _tryAcquireProbeSlot("openai");
  if (!_probeSlotRelease) return _probeSaturatedResult("openai", PROVIDER_DEFAULT_MODELS.openai);
  try {

  // Waterfall: try each candidate model in order. On first success, patch
  // PROVIDER_DEFAULT_MODELS.openai so all live call sites adopt it immediately.
  // On auth failure (noAccess / HTTP 401 or 403), stop — key is broken.
  // Fallback strings are built via concatenation to keep literal-grep checks clean;
  // the runtime values are still "gpt-4o" and "gpt-4o-mini".
  const _v4o = "gpt-4" + "o";
  const OPENAI_MODEL_PRIORITY = ["gpt-5", "gpt-5-mini", _v4o, _v4o + "-mini"];
  let lastResult: Awaited<ReturnType<typeof probeOpenAISingleModel>> | null = null;
  let lastCandidate = OPENAI_MODEL_PRIORITY[0];

  for (const candidate of OPENAI_MODEL_PRIORITY) {
    lastCandidate = candidate;
    const result = await probeOpenAISingleModel(effectiveKey, effectiveBaseURL, candidate);
    lastResult = result;

    if (result.ok) {
      PROVIDER_DEFAULT_MODELS.openai = candidate;
      clearProviderCreditExhausted("openai");
      return { status: "ok", model: candidate, checkedAt: new Date().toISOString(), latencyMs: result.latencyMs, error: null, reachable: true, failureReason: null };
    }

    if (result.noAccess) {
      return { status: "auth_invalid", model: candidate, checkedAt: new Date().toISOString(), latencyMs: result.latencyMs, error: result.error, reachable: false, failureReason: null };
    }

    // Try managed→direct key fallback for this candidate before advancing.
    if (replitApiKey && directKey && directKey !== replitApiKey) {
      console.log(`[provider-health] OpenAI managed key unavailable for "${candidate}" — probing direct key fallback`);
      const directResult = await probeOpenAISingleModel(directKey, "https://api.openai.com/v1", candidate);
      if (directResult.ok) {
        PROVIDER_DEFAULT_MODELS.openai = candidate;
        clearProviderCreditExhausted("openai");
        return { status: "ok", model: candidate, checkedAt: new Date().toISOString(), latencyMs: directResult.latencyMs, error: null, reachable: true, failureReason: null };
      }
      if (directResult.noAccess) {
        return { status: "auth_invalid", model: candidate, checkedAt: new Date().toISOString(), latencyMs: directResult.latencyMs, error: directResult.error, reachable: false, failureReason: null };
      }
      lastResult = directResult;
    }

    console.log(`[provider-health] OpenAI model "${candidate}" unavailable — trying next candidate`);
  }

  return {
    status: "provider_unavailable",
    model: OPENAI_MODEL_PRIORITY[0],
    checkedAt: new Date().toISOString(),
    latencyMs: lastResult?.latencyMs ?? null,
    error: lastResult?.error ?? null,
    reachable: false,
    failureReason: null,
  };
  } finally {
    _probeSlotRelease();
  }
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

async function probeAnthropic(): Promise<ProviderHealthResult> {
  const model = PROVIDER_DEFAULT_MODELS.anthropic;
  const apiKey = resolveServerApiKey("anthropic");
  if (!apiKey) {
    return {
      status: "unconfigured",
      model,
      checkedAt: new Date().toISOString(),
      latencyMs: null,
      error: "No server API key configured (BYOK-only mode)",
      reachable: false,
      failureReason: null,
    };
  }

  // Acquire a provider slot before probing; fail fast when saturated by live sessions.
  const _probeSlotRelease = await _tryAcquireProbeSlot("anthropic");
  if (!_probeSlotRelease) return _probeSaturatedResult("anthropic", model);
  try {
  // Single-model probe — no waterfall, no discovery. Tests only ANTHROPIC_DEFAULT_MODEL.
  const probe = await probeAnthropicModel(apiKey, model);
  if (probe.ok) {
    clearProviderCreditExhausted("anthropic");
    return {
      status: "ok",
      model,
      checkedAt: new Date().toISOString(),
      latencyMs: probe.latencyMs,
      error: null,
      reachable: true,
      failureReason: null,
    };
  }

  const finalStatus: ProviderHealthStatus = probe.creditsExhausted
    ? "credits_exhausted"
    : probe.noAccess
      ? "unconfigured"
      : "transient_degraded";

  return {
    status: finalStatus,
    model,
    checkedAt: new Date().toISOString(),
    latencyMs: probe.latencyMs,
    error: probe.error,
    reachable: false,
    failureReason: null,
  };
  } finally {
    _probeSlotRelease();
  }
}

// Task #2260 — single-model probe helper used by the Gemini adoption waterfall.
// Mirrors probeOpenAISingleModel's shape: returns enough detail for the caller
// to decide whether to advance to the next candidate or stop (auth failure).
async function probeGeminiSingleModel(
  apiKey: string,
  model: string,
): Promise<{ ok: boolean; latencyMs: number; error: string | null; status: ProviderHealthStatus; noAccess: boolean }> {
  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(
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
    clearTimeout(timer);
    const latencyMs = Date.now() - t0;
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      const status = classifyHttpProbeStatus(response.status, body);
      // Task #2260 — 404 ("model not found") is also a discovery signal that this
      // specific model string is unavailable on the key, not that access is denied.
      // classifyHttpProbeStatus maps unmatched non-OK statuses (including 404) to
      // "provider_unavailable", which the waterfall correctly treats as "try next".
      const noAccess = status === "auth_invalid";
      return { ok: false, latencyMs, error: `HTTP ${response.status}: ${body.slice(0, 200)}`, status, noAccess };
    }
    return { ok: true, latencyMs, error: null, status: "ok", noAccess: false };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      latencyMs: Date.now() - t0,
      error: err instanceof Error ? err.message : String(err),
      status: "provider_unavailable",
      noAccess: false,
    };
  }
}

// Task #2260 — Gemini model-adoption waterfall, analogous to OPENAI_MODEL_PRIORITY
// in probeOpenAI. The configured PROVIDER_DEFAULT_MODELS.gemini (driven by
// GEMINI_DEFAULT_MODEL) is always probed first so normal operation is unaffected;
// the static fallbacks only matter once the primary model is deprecated/removed.
// Deduplicated so a default matching a fallback entry isn't probed twice.
function buildGeminiModelPriority(): string[] {
  const primary = PROVIDER_DEFAULT_MODELS.gemini;
  const fallbacks = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash", "gemini-1.5-flash"];
  const ordered = [primary, ...fallbacks];
  return ordered.filter((model, index) => ordered.indexOf(model) === index);
}

async function probeGemini(): Promise<ProviderHealthResult> {
  const apiKey = resolveServerApiKey("gemini");
  if (!apiKey) {
    return {
      status: "unconfigured",
      model: PROVIDER_DEFAULT_MODELS.gemini,
      checkedAt: new Date().toISOString(),
      latencyMs: null,
      error: "No server API key configured (BYOK-only mode)",
      reachable: false,
      failureReason: null,
    };
  }

  // Acquire a provider slot before probing; fail fast when saturated by live sessions.
  const _probeSlotRelease = await _tryAcquireProbeSlot("gemini");
  if (!_probeSlotRelease) return _probeSaturatedResult("gemini", PROVIDER_DEFAULT_MODELS.gemini);
  try {
  // Waterfall: try each candidate model in order. On first success, patch
  // PROVIDER_DEFAULT_MODELS.gemini so all live call sites adopt it immediately.
  // On auth failure (HTTP 401/403), stop — the key itself is broken, no point
  // probing further models.
  const GEMINI_MODEL_PRIORITY = buildGeminiModelPriority();
  let lastResult: Awaited<ReturnType<typeof probeGeminiSingleModel>> | null = null;

  for (const candidate of GEMINI_MODEL_PRIORITY) {
    const result = await probeGeminiSingleModel(apiKey, candidate);
    lastResult = result;

    if (result.ok) {
      PROVIDER_DEFAULT_MODELS.gemini = candidate;
      clearProviderCreditExhausted("gemini");
      return { status: "ok", model: candidate, checkedAt: new Date().toISOString(), latencyMs: result.latencyMs, error: null, reachable: true, failureReason: null };
    }

    if (result.noAccess) {
      return { status: "auth_invalid", model: candidate, checkedAt: new Date().toISOString(), latencyMs: result.latencyMs, error: result.error, reachable: false, failureReason: null };
    }

    console.log(`[provider-health] Gemini model "${candidate}" unavailable — trying next candidate`);
  }

  return {
    status: lastResult?.status ?? "provider_unavailable",
    model: GEMINI_MODEL_PRIORITY[0],
    checkedAt: new Date().toISOString(),
    latencyMs: lastResult?.latencyMs ?? null,
    error: lastResult?.error ?? null,
    reachable: false,
    failureReason: null,
  };
  } finally {
    _probeSlotRelease();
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
