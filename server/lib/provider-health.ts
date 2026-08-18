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
// - Minimal cost: each probe sends a tiny but usable output budget and a trivial prompt.
// - Self-healing: re-check can be triggered at any time via
//   runProviderHealthChecks(); the status endpoint exposes a manual-refresh
//   mechanism so admins can re-probe without restarting the server.
// - Silent: failures are caught and recorded rather than thrown; the check
//   must never crash the server.
// - Cascade-aware: probes walk the same strongest-first model priorities as
//   production runtime calls. Probe results update model health, never rewrite
//   the priority list or silently demote the configured strongest model.

import { resolveServerApiKey, PROVIDER_DEFAULT_MODELS, setAnthropicFailoverEnabled, clearProviderCreditExhausted } from "./runtime/providers/index";
import { acquireProviderSlot, ProviderCapTimeoutError } from "./runtime/concurrency-throttle";
import {
  applyProbeModelResult,
  getProviderModelPriority,
  type RuntimeModelFailureKind,
} from "./runtime/providers/runtime-model-cascade";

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

function isOpenAIReasoningModel(model: string): boolean {
  const lower = model.toLowerCase();
  return lower.startsWith("gpt-5") || /^o[1-9](?:-|$)/.test(lower);
}

async function probeOpenAISingleModel(
  apiKey: string,
  baseURL: string,
  model: string,
): Promise<{
  ok: boolean;
  latencyMs: number;
  error: string | null;
  status: ProviderHealthStatus;
  modelNotFound: boolean;
  emptyOutput: boolean;
}> {
  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        max_completion_tokens: 512,
        ...(isOpenAIReasoningModel(model) ? { reasoning_effort: "minimal" } : {}),
        messages: [{ role: "user", content: "Reply with exactly: pong" }],
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - t0;
    const body = await response.text().catch(() => "");
    if (!response.ok) {
      const lower = body.toLowerCase();
      const modelNotFound = response.status === 404 ||
        (response.status === 400 && lower.includes("model_not_found")) ||
        lower.includes("model not found") ||
        lower.includes("does not exist") ||
        lower.includes("does not have access") ||
        lower.includes("unknown model");
      return {
        ok: false,
        latencyMs,
        error: `HTTP ${response.status}: ${body.slice(0, 200)}`,
        status: modelNotFound ? "provider_unavailable" : classifyHttpProbeStatus(response.status, body),
        modelNotFound,
        emptyOutput: false,
      };
    }

    let output = "";
    try {
      const parsed = JSON.parse(body) as {
        choices?: Array<{ message?: { content?: string | null; refusal?: string | null } }>;
      };
      const message = parsed.choices?.[0]?.message;
      output = String(message?.content ?? message?.refusal ?? "").trim();
    } catch {
      return {
        ok: false,
        latencyMs,
        error: "HTTP 200 but provider health response was not valid JSON",
        status: "transient_degraded",
        modelNotFound: false,
        emptyOutput: true,
      };
    }
    if (!output) {
      return {
        ok: false,
        latencyMs,
        error: "HTTP 200 but model returned empty visible output",
        status: "transient_degraded",
        modelNotFound: false,
        emptyOutput: true,
      };
    }
    return {
      ok: true,
      latencyMs,
      error: null,
      status: "ok",
      modelNotFound: false,
      emptyOutput: false,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      latencyMs: Date.now() - t0,
      error: err instanceof Error ? err.message : String(err),
      status: "transient_degraded",
      modelNotFound: false,
      emptyOutput: false,
    };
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
  const priority = getProviderModelPriority("openai");

  if (!replitApiKey && !directKey) {
    return {
      status: "unconfigured",
      model: priority[0],
      checkedAt: new Date().toISOString(),
      latencyMs: null,
      error: "No OpenAI API key configured (neither AI_INTEGRATIONS_OPENAI_API_KEY nor OpenAI/OPENAI_API_KEY found)",
      reachable: false,
      failureReason: null,
    };
  }

  const credentials: Array<{ key: string; baseURL: string }> = [];
  if (replitApiKey) {
    credentials.push({
      key: replitApiKey,
      baseURL: replitBaseURL ?? "https://api.openai.com/v1",
    });
  }
  if (directKey) {
    // Probe the direct endpoint even when the raw key string matches the
    // managed credential: endpoint/model entitlements can differ, and the
    // runtime adapter itself retries the same model directly before demotion.
    credentials.push({ key: directKey, baseURL: "https://api.openai.com/v1" });
  }

  // Probes must not queue behind live traffic. The probe shares the same
  // provider slot discipline as production calls but uses a short ceiling.
  const _probeSlotRelease = await _tryAcquireProbeSlot("openai");
  if (!_probeSlotRelease) return _probeSaturatedResult("openai", priority[0]);
  try {
    let lastError: string | null = null;
    let lastLatency: number | null = null;
    let finalStatus: ProviderHealthStatus = "provider_unavailable";

  for (const candidate of priority) {
    const failures: Awaited<ReturnType<typeof probeOpenAISingleModel>>[] = [];

    for (const credential of credentials) {
      const result = await probeOpenAISingleModel(
        credential.key,
        credential.baseURL,
        candidate,
      );
      lastLatency = result.latencyMs;
      lastError = result.error;

      if (result.ok) {
        applyProbeModelResult("openai", candidate, true);
        clearProviderCreditExhausted("openai");
        return {
          status: "ok",
          model: candidate,
          checkedAt: new Date().toISOString(),
          latencyMs: result.latencyMs,
          error: null,
          reachable: true,
          failureReason: null,
        };
      }

      failures.push(result);
    }

    const allAuthInvalid = failures.length > 0 && failures.every(f => f.status === "auth_invalid");
    const allCreditsExhausted = failures.length > 0 && failures.every(f => f.status === "credits_exhausted");
    const allModelUnavailable = failures.length > 0 && failures.every(f => f.modelNotFound);
    const anyEmpty = failures.some(f => f.emptyOutput);
    const anyRateLimited = failures.some(f => f.status === "rate_limited");

    let kind: RuntimeModelFailureKind;
    if (allAuthInvalid) {
      kind = "auth_failure";
      finalStatus = "auth_invalid";
    } else if (allCreditsExhausted) {
      kind = "credits_exhausted";
      finalStatus = "credits_exhausted";
    } else if (allModelUnavailable) {
      kind = "model_unavailable";
      finalStatus = "provider_unavailable";
    } else if (anyEmpty) {
      kind = "empty_output";
      finalStatus = "transient_degraded";
    } else if (anyRateLimited) {
      kind = "rate_limited";
      finalStatus = "rate_limited";
    } else {
      kind = "transient";
      finalStatus = "transient_degraded";
    }

    applyProbeModelResult("openai", candidate, false, kind, lastError ?? undefined);
    console.warn(`[provider-health] OpenAI ${candidate} unavailable kind=${kind}; trying next strongest approved model`);

    // Credential-wide failures cannot be repaired by switching models.
    if (allAuthInvalid || allCreditsExhausted) break;
  }

  return {
    status: finalStatus,
    model: priority[0],
    checkedAt: new Date().toISOString(),
    latencyMs: lastLatency,
    error: lastError,
    reachable: false,
    failureReason: lastError,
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
  authFailure: boolean;
  modelNotFound: boolean;
  creditsExhausted: boolean;
  emptyOutput: boolean;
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
        max_tokens: 64,
        messages: [{ role: "user", content: "Reply with exactly: pong" }],
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - t0;
    const body = await response.text().catch(() => "");
    if (!response.ok) {
      const lower = body.toLowerCase();
      const creditsExhausted = response.status === 400 && bodyIndicatesCreditsExhausted(body);
      // Anthropic may use 403 for model entitlement as well as invalid keys.
      // Preserve the model-level classification so the probe/runtime can try
      // the next approved Anthropic model instead of disabling the provider.
      const modelNotFound = !creditsExhausted && (
        response.status === 404 ||
        lower.includes("model not found") ||
        lower.includes("does not exist") ||
        lower.includes("not available") ||
        lower.includes("no access to model") ||
        lower.includes("does not have access to") ||
        lower.includes("not authorized to use model")
      );
      const authFailure = !creditsExhausted && !modelNotFound &&
        (response.status === 401 || response.status === 403);
      return {
        ok: false,
        latencyMs,
        error: `HTTP ${response.status}: ${body.slice(0, 200)}`,
        authFailure,
        modelNotFound,
        creditsExhausted,
        emptyOutput: false,
      };
    }

    let output = "";
    try {
      const parsed = JSON.parse(body) as { content?: Array<{ type?: string; text?: string }> };
      output = (parsed.content ?? []).filter(b => b.type === "text").map(b => b.text ?? "").join("").trim();
    } catch {
      return { ok: false, latencyMs, error: "HTTP 200 but provider health response was not valid JSON", authFailure: false, modelNotFound: false, creditsExhausted: false, emptyOutput: true };
    }
    if (!output) {
      return { ok: false, latencyMs, error: "HTTP 200 but model returned empty visible output", authFailure: false, modelNotFound: false, creditsExhausted: false, emptyOutput: true };
    }
    return { ok: true, latencyMs, error: null, authFailure: false, modelNotFound: false, creditsExhausted: false, emptyOutput: false };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      latencyMs: Date.now() - t0,
      error: err instanceof Error ? err.message : String(err),
      authFailure: false,
      modelNotFound: false,
      creditsExhausted: false,
      emptyOutput: false,
    };
  }
}

async function probeAnthropic(): Promise<ProviderHealthResult> {
  const priority = getProviderModelPriority("anthropic");
  const apiKey = resolveServerApiKey("anthropic");
  if (!apiKey) {
    return {
      status: "unconfigured",
      model: priority[0],
      checkedAt: new Date().toISOString(),
      latencyMs: null,
      error: "No server API key configured (BYOK-only mode)",
      reachable: false,
      failureReason: null,
    };
  }

  const _probeSlotRelease = await _tryAcquireProbeSlot("anthropic");
  if (!_probeSlotRelease) return _probeSaturatedResult("anthropic", priority[0]);
  try {
    let lastError: string | null = null;
    let lastLatency: number | null = null;
    let finalStatus: ProviderHealthStatus = "provider_unavailable";

  for (const model of priority) {
    const probe = await probeAnthropicModel(apiKey, model);
    lastError = probe.error;
    lastLatency = probe.latencyMs;
    if (probe.ok) {
      applyProbeModelResult("anthropic", model, true);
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

    let kind: RuntimeModelFailureKind = "transient";
    if (probe.creditsExhausted) {
      kind = "credits_exhausted";
      finalStatus = "credits_exhausted";
    } else if (probe.authFailure) {
      kind = "auth_failure";
      finalStatus = "auth_invalid";
    } else if (probe.modelNotFound) {
      kind = "model_unavailable";
      finalStatus = "provider_unavailable";
    } else if (probe.emptyOutput) {
      kind = "empty_output";
      finalStatus = "transient_degraded";
    } else {
      kind = "transient";
      finalStatus = "transient_degraded";
    }
    applyProbeModelResult("anthropic", model, false, kind, probe.error ?? undefined);

    // Auth/billing is provider-wide; lower models use the same credential.
    if (probe.authFailure || probe.creditsExhausted) break;
    console.warn(`[provider-health] Anthropic ${model} unavailable kind=${kind}; trying next strongest approved model`);
  }

  return {
    status: finalStatus,
    model: priority[0],
    checkedAt: new Date().toISOString(),
    latencyMs: lastLatency,
    error: lastError,
    reachable: false,
    failureReason: lastError,
  };
  } finally {
    _probeSlotRelease();
  }
}

// Gemini probe uses the same canonical priority list as runtime dispatch.
async function probeGeminiSingleModel(
  apiKey: string,
  model: string,
): Promise<{
  ok: boolean;
  latencyMs: number;
  error: string | null;
  status: ProviderHealthStatus;
  noAccess: boolean;
  emptyOutput: boolean;
}> {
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
          contents: [{ parts: [{ text: "Reply with exactly: pong" }] }],
          generationConfig: { maxOutputTokens: 64 },
        }),
        signal: controller.signal,
      },
    );
    clearTimeout(timer);
    const latencyMs = Date.now() - t0;
    const body = await response.text().catch(() => "");
    if (!response.ok) {
      const lower = body.toLowerCase();
      const modelUnavailable = response.status === 404 ||
        lower.includes("model not found") ||
        lower.includes("does not exist") ||
        lower.includes("unknown model") ||
        lower.includes("no access to model") ||
        lower.includes("does not have access to") ||
        lower.includes("not authorized to use model");
      const status = modelUnavailable
        ? "provider_unavailable"
        : classifyHttpProbeStatus(response.status, body);
      return {
        ok: false,
        latencyMs,
        error: `HTTP ${response.status}: ${body.slice(0, 200)}`,
        status,
        noAccess: status === "auth_invalid",
        emptyOutput: false,
      };
    }

    let output = "";
    try {
      const parsed = JSON.parse(body) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      output = (parsed.candidates?.[0]?.content?.parts ?? []).map(p => p.text ?? "").join("").trim();
    } catch {
      return { ok: false, latencyMs, error: "HTTP 200 but provider health response was not valid JSON", status: "transient_degraded", noAccess: false, emptyOutput: true };
    }
    if (!output) {
      return { ok: false, latencyMs, error: "HTTP 200 but model returned empty visible output", status: "transient_degraded", noAccess: false, emptyOutput: true };
    }
    return { ok: true, latencyMs, error: null, status: "ok", noAccess: false, emptyOutput: false };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      latencyMs: Date.now() - t0,
      error: err instanceof Error ? err.message : String(err),
      status: "transient_degraded",
      noAccess: false,
      emptyOutput: false,
    };
  }
}

async function probeGemini(): Promise<ProviderHealthResult> {
  const priority = getProviderModelPriority("gemini");
  const apiKey = resolveServerApiKey("gemini");
  if (!apiKey) {
    return {
      status: "unconfigured",
      model: priority[0],
      checkedAt: new Date().toISOString(),
      latencyMs: null,
      error: "No server API key configured (BYOK-only mode)",
      reachable: false,
      failureReason: null,
    };
  }

  const _probeSlotRelease = await _tryAcquireProbeSlot("gemini");
  if (!_probeSlotRelease) return _probeSaturatedResult("gemini", priority[0]);
  try {
    let lastError: string | null = null;
    let lastLatency: number | null = null;
    let finalStatus: ProviderHealthStatus = "provider_unavailable";

  for (const model of priority) {
    const result = await probeGeminiSingleModel(apiKey, model);
    lastError = result.error;
    lastLatency = result.latencyMs;
    finalStatus = result.status;

    if (result.ok) {
      applyProbeModelResult("gemini", model, true);
      clearProviderCreditExhausted("gemini");
      return {
        status: "ok",
        model,
        checkedAt: new Date().toISOString(),
        latencyMs: result.latencyMs,
        error: null,
        reachable: true,
        failureReason: null,
      };
    }

    let kind: RuntimeModelFailureKind;
    if (result.status === "credits_exhausted") kind = "credits_exhausted";
    else if (result.status === "auth_invalid") kind = "auth_failure";
    else if (result.emptyOutput) kind = "empty_output";
    else if (result.status === "provider_unavailable") kind = "model_unavailable";
    else if (result.status === "rate_limited") kind = "rate_limited";
    else kind = "transient";

    applyProbeModelResult("gemini", model, false, kind, result.error ?? undefined);
    if (result.status === "auth_invalid" || result.status === "credits_exhausted") break;
    console.warn(`[provider-health] Gemini ${model} unavailable kind=${kind}; trying next strongest approved model`);
  }

  return {
    status: finalStatus,
    model: priority[0],
    checkedAt: new Date().toISOString(),
    latencyMs: lastLatency,
    error: lastError,
    reachable: false,
    failureReason: lastError,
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
    anthropic.status === "auth_invalid" ||
    anthropic.status === "credits_exhausted" ||
    anthropic.status === "provider_unavailable";
  setAnthropicFailoverEnabled(!anthropicShouldBeDisabled);

  console.log(
    `[provider-health] OpenAI: ${openai.status} | Anthropic: ${anthropic.status} | Gemini: ${gemini.status}`
  );
  if (!anthropicOperational && resolveServerApiKey("anthropic")) {
    // Key is present but the probe found no working model. Log a status-accurate
    // message that matches the actual failover gate behavior:
    if (anthropic.status === "unconfigured" || anthropic.status === "provider_unavailable" || anthropic.status === "auth_invalid") {
      console.warn(`[provider-health] Anthropic ${anthropic.status} (no usable model/credential) — removed from failover chain. Error: ${anthropic.error}`);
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
let _periodicHealthTimer: ReturnType<typeof setInterval> | null = null;
let _initialHealthPromise: Promise<AllProviderHealth> | null = null;

function startSharedInitialHealthProbe(): Promise<AllProviderHealth> {
  // If an earlier startup/barrier probe already populated every provider, do
  // not launch a duplicate delayed startup probe while phase execution is live.
  if (Object.values(_health).every((entry) => entry.checkedAt !== null)) {
    return Promise.resolve(_health);
  }
  if (_initialHealthPromise === null) {
    _initialHealthPromise = runProviderHealthChecks().finally(() => {
      // Manual/admin refreshes call runProviderHealthChecks directly.  Clearing
      // this promise does not erase the settled health snapshot above.
      _initialHealthPromise = null;
    });
  }
  return _initialHealthPromise;
}

/**
 * Wait for one shared initial probe before the first phase group dispatches.
 * The wait is bounded and the execution heartbeat remains active, so an
 * unavailable provider is quarantined once per fresh process instead of once
 * per early phase without creating a new liveness gap.
 */
export async function awaitInitialProviderHealthCheck(
  timeoutMs = 60_000,
): Promise<{ completed: boolean; health: AllProviderHealth }> {
  if (Object.values(_health).every((entry) => entry.checkedAt !== null)) {
    return { completed: true, health: _health };
  }
  const probe = startSharedInitialHealthProbe();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(1, timeoutMs));
    timer.unref?.();
  });
  const result = await Promise.race([probe, timeout]);
  if (timer !== null) clearTimeout(timer);
  return { completed: result !== null, health: result ?? _health };
}

export function scheduleStartupProviderHealthCheck(delayMs = 5_000): void {
  setTimeout(() => {
    startSharedInitialHealthProbe().catch((err) => {
      console.warn("[provider-health] Startup probe failed unexpectedly:", err instanceof Error ? err.message : String(err));
    });
  }, delayMs);

  // Passive runtime health is self-healing: quarantines expire and the next
  // real request re-tests the strongest candidate.  Do not create recurring
  // paid probe traffic by default.  Operators may opt into a low-frequency
  // proactive reprobe by setting MODEL_HEALTH_REPROBE_INTERVAL_MS to at least
  // 15 minutes.  A value of 0 / unset keeps proactive probing disabled.
  if (_periodicHealthTimer === null) {
    const intervalMsRaw = Number(process.env.MODEL_HEALTH_REPROBE_INTERVAL_MS ?? "0");
    if (Number.isFinite(intervalMsRaw) && intervalMsRaw >= 15 * 60_000) {
      const intervalMs = Math.floor(intervalMsRaw);
      _periodicHealthTimer = setInterval(() => {
        runProviderHealthChecks().catch((err) => {
          console.warn("[provider-health] Periodic model reprobe failed unexpectedly:", err instanceof Error ? err.message : String(err));
        });
      }, intervalMs);
      _periodicHealthTimer.unref?.();
    }
  }
}
