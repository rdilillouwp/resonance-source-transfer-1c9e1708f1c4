import { randomBytes } from "crypto";
import { storage } from "../../storage";
import { normalizeLoopBound } from "../util/normalize-loop-bound";
import {
  buildFixLedger,
  classifyPromptResult,
  detectCrossPromptPatterns,
  detectMissingFields,
  rollupReadiness,
} from "./classification";
import {
  ensureCampaignDir,
  writeCampaignManifest,
  writeFinalReports,
  writePromptArtifact,
} from "./report-writer";
import { findPriorBaselineForSuite, persistCampaignSummary, persistPromptArtifact, setLiveCampaign } from "./registry";
import { suiteCanonicalHash } from "./suite-loader";
import type {
  AuditTailEntry,
  CampaignSummary,
  Classification,
  CrossPromptPattern,
  PromptArtifact,
  RealCallAttestation,
  SuitePrompt,
  TimingBreakdown,
  ValidationSuite,
} from "./types";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

const PATENT_INVITE_CODE = "PATENT_FULL_VALIDATION";
const TERMINAL_STATES = new Set([
  "completed",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
  "failed",
  "cancelled",
]);

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

async function obtainCsrfToken(baseUrl: string): Promise<string> {
  const res = await fetch(`${baseUrl}/healthz/live`);
  const setCookie = res.headers.get("set-cookie") || "";
  const m = setCookie.match(/resonance_csrf=([^;]+)/);
  if (m && m[1]) return m[1];
  throw new Error("HARNESS_NETWORK_ERROR could not obtain CSRF token from /healthz/live");
}

function withCsrfHeaders(token: string, sessionToken: string | null, extra: Record<string, string> = {}): Record<string, string> {
  const cookieParts = [`resonance_csrf=${token}`];
  if (sessionToken) cookieParts.push(`resonance_session=${sessionToken}`);
  return {
    "Content-Type": "application/json",
    "x-csrf-token": token,
    Cookie: cookieParts.join("; "),
    ...extra,
  };
}

async function fetchWithRetry(url: string, options: RequestInit, retries = 3, baseDelay = 1500): Promise<Response> {
  // Task #1073 — guard against invalid `retries`. With NaN / undefined / 0 /
  // negative, the loop body never runs and we throw immediately without ever
  // issuing the request. We require at least one attempt.
  const bound = normalizeLoopBound(retries, { safeMin: 1 });
  if (bound.wasNormalized) {
    console.warn(
      `[CAMPAIGN-RUNNER-NORMALIZED] fetchWithRetry: invalid retries (type=${bound.originalType} value=${bound.originalSerialized}); using safe minimum ${bound.normalized}`,
    );
  }
  const effectiveRetries = bound.normalized;
  let lastErr: unknown = null;
  for (let i = 0; i < effectiveRetries; i++) {
    try {
      const res = await fetch(url, options);
      if (res.status === 429) {
        await sleep(baseDelay * Math.pow(2, i));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      await sleep(baseDelay * Math.pow(2, i));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch (err: unknown) {
    console.warn('[CAMPAIGN-RUNNER] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
    return {};
  }
}

async function redeem(baseUrl: string, csrf: string): Promise<string> {
  const res = await fetchWithRetry(`${baseUrl}/api/public/invite/redeem`, {
    method: "POST",
    headers: withCsrfHeaders(csrf, null),
    body: JSON.stringify({ code: PATENT_INVITE_CODE, termsAccepted: true }),
  });
  if (!res.ok) {
    const body = await readJson(res);
    throw new Error(`HARNESS_NETWORK_ERROR invite redemption (${res.status}): ${String(body.message ?? res.statusText)}`);
  }
  const data = await readJson(res);
  if (typeof data.token !== "string") throw new Error("HARNESS_NETWORK_ERROR invite redemption returned no token");
  return data.token;
}

async function startRun(input: string, token: string, baseUrl: string, csrf: string): Promise<number> {
  const res = await fetchWithRetry(`${baseUrl}/api/public/run`, {
    method: "POST",
    headers: withCsrfHeaders(csrf, token),
    body: JSON.stringify({ input }),
  });
  if (!res.ok) {
    const body = await readJson(res);
    throw new Error(`HARNESS_NETWORK_ERROR /api/public/run (${res.status}): ${String(body.message ?? res.statusText)}`);
  }
  const data = await readJson(res);
  if (typeof data.sessionId !== "number") throw new Error("HARNESS_NETWORK_ERROR /api/public/run returned no sessionId");
  return data.sessionId;
}

async function triggerAutoRun(sessionId: number, token: string, baseUrl: string, csrf: string): Promise<void> {
  const res = await fetchWithRetry(
    `${baseUrl}/api/public/sessions/${sessionId}/auto-run`,
    {
      method: "POST",
      headers: withCsrfHeaders(csrf, token),
      body: JSON.stringify({}),
    },
    2,
    1500,
  );
  if (!res.ok) {
    const body = await readJson(res);
    if (res.status === 400 && (body.completed === true || body.knowledgeGap === true)) return;
    throw new Error(`HARNESS auto-run (${res.status}): ${String(body.message ?? res.statusText)}`);
  }
}

interface PollResult {
  status: string;
  deliveryState: string | null;
  isDelivered: boolean;
  raw: Record<string, unknown>;
  lastActiveTs: string | null;
  terminalTs: string | null;
}

// Patient terminal-state poller (hard rule: never time out a still-advancing
// run). The poll's progressBudget is reset on every observed advancement
// (status change, currentPhaseIndex change, or completedCount change). It only
// gives up if the session has not advanced for `progressBudget` ms.
async function pollUntilTerminal(
  sessionId: number,
  token: string,
  baseUrl: string,
  hardBudgetMs: number,
  progressBudgetMs: number,
): Promise<PollResult> {
  // Task #1073 — defense-in-depth normalization. Callers in this module
  // derive both budgets from `?? 12 * 60 * 1000` style defaults at line 592,
  // but a future caller passing NaN / undefined / 0 would otherwise cause
  // the poll loop to never execute (instant "timed out without any status
  // response"). Both budgets get a 1-minute floor so we always poll a few
  // times before timing out.
  const SAFE_MIN_BUDGET_MS = 60_000;
  const hardBound = normalizeLoopBound(hardBudgetMs, { safeMin: SAFE_MIN_BUDGET_MS });
  if (hardBound.wasNormalized) {
    console.warn(
      `[CAMPAIGN-RUNNER-NORMALIZED] pollUntilTerminal(session=${sessionId}): invalid hardBudgetMs (type=${hardBound.originalType} value=${hardBound.originalSerialized}); using safe minimum ${hardBound.normalized}ms`,
    );
  }
  const progressBound = normalizeLoopBound(progressBudgetMs, { safeMin: SAFE_MIN_BUDGET_MS });
  if (progressBound.wasNormalized) {
    console.warn(
      `[CAMPAIGN-RUNNER-NORMALIZED] pollUntilTerminal(session=${sessionId}): invalid progressBudgetMs (type=${progressBound.originalType} value=${progressBound.originalSerialized}); using safe minimum ${progressBound.normalized}ms`,
    );
  }
  const effectiveHardBudgetMs = hardBound.normalized;
  const effectiveProgressBudgetMs = progressBound.normalized;

  const start = Date.now();
  let interval = 4000;
  let last: PollResult | null = null;
  let lastSignature = "";
  let lastProgressAt = Date.now();

  while (Date.now() - start < effectiveHardBudgetMs) {
    await sleep(interval);
    interval = Math.min(interval * 1.25, 15000);
    try {
      const res = await fetchWithRetry(
        `${baseUrl}/api/public/sessions/${sessionId}/auto-run-status`,
        { headers: { Cookie: `resonance_session=${token}` } },
        2,
        1000,
      );
      if (!res.ok) continue;
      const data = await readJson(res);
      const status = String(data.status ?? "");
      const deliveryState = typeof data.deliveryState === "string" ? data.deliveryState : null;
      const isDelivered = data.isDelivered === true;
      const completedCount = typeof data.completedCount === "number" ? data.completedCount : 0;
      const currentPhaseIndex = typeof data.currentPhaseIndex === "number" ? data.currentPhaseIndex : -1;
      const sig = `${status}|${deliveryState}|${completedCount}|${currentPhaseIndex}|${isDelivered}`;
      if (sig !== lastSignature) {
        lastSignature = sig;
        lastProgressAt = Date.now();
      }
      const completedAt = typeof data.serverCompletedAt === "number" ? new Date(data.serverCompletedAt).toISOString() : null;
      last = {
        status,
        deliveryState,
        isDelivered,
        raw: data,
        lastActiveTs: new Date(lastProgressAt).toISOString(),
        terminalTs: TERMINAL_STATES.has(status) ? completedAt ?? new Date().toISOString() : null,
      };
      if (TERMINAL_STATES.has(status)) return last;
      // Stalled-progress guard.
      if (Date.now() - lastProgressAt > effectiveProgressBudgetMs) {
        throw new Error(`Session ${sessionId} timed out (no progress for ${Math.round(effectiveProgressBudgetMs / 1000)}s; last status=${status})`);
      }
    } catch (err) {
      if (err instanceof Error && /timed out/.test(err.message)) throw err;
      /* keep polling on transient fetch errors */
    }
  }
  if (last) {
    last.terminalTs = null;
    return last;
  }
  throw new Error(`Session ${sessionId} timed out after ${Math.round(effectiveHardBudgetMs / 1000)}s without any status response`);
}

async function fetchView(sessionId: number, token: string, baseUrl: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}/api/public/session/${sessionId}/view`, {
    headers: { Cookie: `resonance_session=${token}` },
  });
  const body = await readJson(res);
  return { status: res.status, body };
}

export async function buildRealCallAttestation(sessionId: number): Promise<RealCallAttestation> {
  const session = await storage.getSession(sessionId).catch(() => null);
  const phaseExecutions = await storage.getPhaseExecutions(sessionId).catch(() => [] as Awaited<ReturnType<typeof storage.getPhaseExecutions>>);
  const auditLogs = await storage.getAuditLogs(sessionId).catch(() => [] as Awaited<ReturnType<typeof storage.getAuditLogs>>);
  const passedCount = phaseExecutions.filter(p => p.status === "passed").length;
  const tokenProxy = phaseExecutions.reduce((acc, p) => acc + (typeof p.phaseOutputHash === "string" ? p.phaseOutputHash.length : 0), 0);

  // Task #852: cryptographic real-call attestation. Each phase records the
  // upstream provider receipt(s) (OpenAI x-request-id, Anthropic
  // request-id, Gemini content-bound sha256) into the phase audit entry's
  // details under `providerReceipts`. real_call is gated on receipts being
  // present — counts of passed executions are not sufficient on their own.
  // Receipts are persisted by audit-logger.logPhaseExecution under any of
  // these phase-result actions (a real upstream call may have happened
  // even when the phase ultimately hardlocked / knowledge-gapped /
  // failed — that real call is still cryptographic evidence of execution
  // capability).
  // Task #856: broadened audit-action whitelist. The original Task #852
  // collector only inspected per-phase result actions, which silently
  // omitted upstream calls made by auxiliary sub-phase pipelines:
  //   - cognitive_modeling_completed / _degraded — problem model,
  //     hypotheses, adversarial primary + multi-angle, consequence
  //     simulations
  //   - final_synthesis_completed — every callSynthesis invocation
  //     (primary, repair, retry, calibration, insight) made during
  //     synthesizeFinalAnswer
  // Each of those audit actions now carries a `providerReceipts` array
  // of upstream provider request ids (OpenAI x-request-id, Anthropic
  // request-id, Gemini content-bound sha256). Counting each yields the
  // true upstream call cardinality for the validation artifact.
  const RECEIPT_COLLECTING_ACTIONS = new Set([
    "phase_passed",
    "hardlock_triggered",
    "knowledge_gap_detected",
    "phase_failed",
    "cognitive_modeling_completed",
    "cognitive_modeling_degraded",
    "cognitive_modeling_failed",
    "final_synthesis_completed",
  ]);
  // Preserve multiplicity so request_count reflects true upstream call
  // cardinality (e.g., a Gemini retry that produces an identical
  // content-bound hash should still count as a separate call).
  const collectedReceipts: string[] = [];
  const receiptsByAction: Record<string, string[]> = {};
  for (const log of auditLogs) {
    if (!RECEIPT_COLLECTING_ACTIONS.has(log.action)) continue;
    const details = log.details as Record<string, unknown> | null;
    const receipts = details && Array.isArray(details.providerReceipts) ? details.providerReceipts : [];
    for (const r of receipts) {
      if (typeof r === "string" && r.length > 0) {
        collectedReceipts.push(r);
        if (!receiptsByAction[log.action]) receiptsByAction[log.action] = [];
        receiptsByAction[log.action].push(r);
      }
    }
  }

  const sessionRecord = (session as unknown as Record<string, unknown>) || {};
  const model =
    (typeof sessionRecord.pipelineModel === "string" && sessionRecord.pipelineModel) ||
    (typeof sessionRecord.baselineModel === "string" && sessionRecord.baselineModel) ||
    null;
  const provider = (typeof sessionRecord.provider === "string" && sessionRecord.provider) || "unknown";

  const verified = collectedReceipts.length > 0;
  const previewReceipts = collectedReceipts.slice(0, 8).join(",");
  const attestationSource = verified
    ? `provider_receipts(count=${collectedReceipts.length}, provider=${provider}, model=${model ?? "<none>"}): ${previewReceipts}${collectedReceipts.length > 8 ? `,…+${collectedReceipts.length - 8}` : ""}`
    : `no provider receipts captured (provider=${provider}, model=${model ?? "<none>"}, phase_executions_passed=${passedCount}) — real upstream call cannot be cryptographically attested`;

  return {
    provider,
    model,
    real_call: verified,
    request_count: collectedReceipts.length,
    token_cost_proxy: tokenProxy > 0 ? tokenProxy : null,
    attestation_source: attestationSource,
    provider_receipts: collectedReceipts,
    provider_receipts_by_action: receiptsByAction,
  };
}

interface SessionFacts {
  cert: Awaited<ReturnType<typeof storage.getDecisionCertificateBySession>>;
  isHardWithheld: boolean;
  finalizationActions: string[];
  watchdogRescue: boolean;
  tailCleanup: boolean;
  finalizingEntryTs: string | null;
  finalizingExitTs: string | null;
  contradictionRules: string[];
  adesResult: string | null;
  certificateSkipCode: string | null;
  detectedToneCode: string | null;
  synthesizedOutput: string | null;
  publicAnswer: string | null;
  publicAnswerSource: string | null;
  malformedFlags: string[];
  auditTail: AuditTailEntry[];
}

async function gatherSessionFacts(sessionId: number): Promise<SessionFacts> {
  const session = await storage.getSession(sessionId).catch(() => null);
  const cert = await storage.getDecisionCertificateBySession(sessionId).catch(() => undefined);
  const auditLogs = await storage.getAuditLogs(sessionId).catch(() => [] as Awaited<ReturnType<typeof storage.getAuditLogs>>);

  const ai: Record<string, unknown> = (session?.adaptiveIntelligence as unknown as Record<string, unknown>) || {};
  const sessionRecord: Record<string, unknown> = (session as unknown as Record<string, unknown>) || {};
  const isHardWithheld = ai.isHardWithheld === true;
  const finalizationActions = auditLogs
    .filter(l =>
      ["finalization_extraction_started", "finalization_atomic_finalize_entered", "output_tail_cleanup_applied"].includes(l.action),
    )
    .map(l => l.action);
  const watchdogRescue = auditLogs.some(l => /watchdog_rescue|watchdog_finalize/i.test(l.action));
  const tailCleanup = auditLogs.some(l => l.action === "output_tail_cleanup_applied");
  const finalizingEntry = auditLogs.find(l => l.action === "finalization_extraction_started" || l.action === "finalization_atomic_finalize_entered");
  const finalizingExit = [...auditLogs].reverse().find(l => l.action === "finalization_atomic_finalize_entered" || l.action === "output_tail_cleanup_applied");
  const contradictionRules = auditLogs
    .filter(l => /contradiction|referee/i.test(l.action))
    .map(l => l.action);
  const adesAction = auditLogs.find(l => /^ades_/i.test(l.action));
  const detectedToneCode = typeof ai.toneCode === "string" ? ai.toneCode : (typeof ai.detectedTone === "string" ? ai.detectedTone : null);
  const synthesizedOutput = typeof session?.synthesizedOutput === "string" ? session.synthesizedOutput : null;
  const publicAnswer = typeof sessionRecord.publicDecisionOutput === "string" ? sessionRecord.publicDecisionOutput as string : null;
  const publicAnswerSource = typeof sessionRecord.finalPublicAnswerSource === "string" ? sessionRecord.finalPublicAnswerSource as string : null;
  const malformedFlags: string[] = Array.isArray(ai.malformedOutputFlags) ? ai.malformedOutputFlags.filter((x): x is string => typeof x === "string") : [];

  const auditTail: AuditTailEntry[] = auditLogs.slice(-25).map(l => ({
    ts: l.createdAt ? new Date(l.createdAt).toISOString() : null,
    actor: null,
    action: l.action ?? null,
    details: (l.details as Record<string, unknown>) ?? null,
  }));

  return {
    cert,
    isHardWithheld,
    finalizationActions,
    watchdogRescue,
    tailCleanup,
    finalizingEntryTs: finalizingEntry?.createdAt ? new Date(finalizingEntry.createdAt).toISOString() : null,
    finalizingExitTs: finalizingExit?.createdAt ? new Date(finalizingExit.createdAt).toISOString() : null,
    contradictionRules,
    adesResult: adesAction ? adesAction.action : null,
    certificateSkipCode: typeof ai.certificateSkipCode === "string" ? ai.certificateSkipCode : null,
    detectedToneCode,
    synthesizedOutput,
    publicAnswer,
    publicAnswerSource,
    malformedFlags,
    auditTail,
  };
}

function emptyTiming(startedAt: number): TimingBreakdown {
  return {
    start_ts: new Date(startedAt).toISOString(),
    last_active_ts: null,
    terminal_ts: null,
    total_runtime_ms: 0,
    finalizing_entry_ts: null,
    finalizing_exit_ts: null,
    watchdog_rescue_invoked: false,
    tail_cleanup_completed: false,
    publication_after_completion_ms: null,
  };
}

function newArtifact(prompt: SuitePrompt, startedAt: number, isolationMarker: string): PromptArtifact {
  return {
    prompt_id: prompt.id,
    prompt_title: prompt.title,
    raw_prompt: prompt.prompt,
    category: prompt.category,
    psych_profile: prompt.psych_profile,
    tone_code: null,
    session_id: null,
    invite_code_used: PATENT_INVITE_CODE,
    isolation_marker: isolationMarker,
    terminal_state: null,
    delivery_state: null,
    is_delivered: false,
    is_hard_withheld: false,
    final_synthesized_output: null,
    final_synthesized_output_chars: 0,
    final_public_answer: null,
    final_public_answer_chars: 0,
    final_public_answer_source: null,
    output_matches_synthesis: null,
    malformed_output_flags: [],
    certificate_present: false,
    certificate_skip_code: null,
    contradiction_rules_triggered: [],
    ades_result: null,
    view_endpoint_status: null,
    view_endpoint_ok: false,
    finalization_actions_observed: [],
    watchdog_rescue_observed: false,
    tail_cleanup_observed: false,
    timing: emptyTiming(startedAt),
    real_call: { provider: "unknown", model: null, real_call: false, request_count: 0, token_cost_proxy: null, attestation_source: "not yet collected", provider_receipts: [], provider_receipts_by_action: {} },
    audit_tail: [],
    classification: "ENV-INCAPABLE",
    failure_category: "missing artifact persistence",
    cause_taxonomy: "orchestration",
    classification_justification: "",
    critical_check_results: [],
    missing_fields: [],
    raw_view_payload: null,
    raw_status_payload: null,
    errors: [],
  };
}

async function runOnePrompt(
  prompt: SuitePrompt,
  baseUrl: string,
  hardBudgetMs: number,
  progressBudgetMs: number,
): Promise<PromptArtifact> {
  const startedAt = Date.now();
  // Per-prompt isolation marker proves spawn-boundary isolation (hard rule 2).
  const isolationMarker = randomBytes(8).toString("hex");
  const artifact = newArtifact(prompt, startedAt, isolationMarker);

  // Hard rule 1 + hard rule 4: every artifact MUST flow through the final
  // classification path with a written justification — including pre-session
  // infrastructure failures. We accumulate errors but never short-circuit
  // around the classifier or the missing-fields detector.
  let csrf: string | null = null;
  try {
    csrf = await obtainCsrfToken(baseUrl);
  } catch (e) {
    artifact.errors.push(`csrf: ${e instanceof Error ? e.message : String(e)}`);
  }

  // FRESH redeem per prompt: each prompt gets its own session token,
  // sessionId, and adaptive-intelligence bag, so no state leaks between
  // prompts. This is the spawn-boundary isolation enforcement.
  let token: string | null = null;
  if (csrf) {
    try {
      token = await redeem(baseUrl, csrf);
    } catch (e) {
      artifact.errors.push(`redeem: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  let sessionId: number | null = null;
  if (csrf && token) {
    try {
      sessionId = await startRun(prompt.prompt, token, baseUrl, csrf);
      artifact.session_id = sessionId;
    } catch (e) {
      artifact.errors.push(`startRun: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  if (csrf && token && sessionId !== null) {
    try {
      await triggerAutoRun(sessionId, token, baseUrl, csrf);
    } catch (e) {
      artifact.errors.push(`triggerAutoRun: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  let pollEndedAt: number | null = null;
  if (csrf && token && sessionId !== null) {
    try {
      const poll = await pollUntilTerminal(sessionId, token, baseUrl, hardBudgetMs, progressBudgetMs);
      artifact.terminal_state = poll.status;
      artifact.delivery_state = poll.deliveryState;
      artifact.is_delivered = poll.isDelivered;
      artifact.raw_status_payload = poll.raw;
      artifact.timing.last_active_ts = poll.lastActiveTs;
      artifact.timing.terminal_ts = poll.terminalTs;
      pollEndedAt = Date.now();
    } catch (e) {
      artifact.errors.push(`poll: ${e instanceof Error ? e.message : String(e)}`);
    }

    try {
      const view = await fetchView(sessionId, token, baseUrl);
      artifact.view_endpoint_status = view.status;
      artifact.view_endpoint_ok = view.status === 200;
      artifact.raw_view_payload = view.body;
      if (view.status === 200) {
        const protoOut = typeof view.body.protocolOutput === "string" ? (view.body.protocolOutput as string) : null;
        artifact.final_public_answer = protoOut;
        artifact.final_public_answer_chars = protoOut ? protoOut.length : 0;
        artifact.final_public_answer_source =
          typeof view.body.finalPublicAnswerSource === "string"
            ? (view.body.finalPublicAnswerSource as string)
            : null;
        if (pollEndedAt) {
          artifact.timing.publication_after_completion_ms = Date.now() - pollEndedAt;
        }
      }
    } catch (e) {
      artifact.errors.push(`view fetch: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  if (sessionId !== null) {
    const facts = await gatherSessionFacts(sessionId);
    artifact.is_hard_withheld = facts.isHardWithheld;
    artifact.certificate_present = !!facts.cert;
    artifact.certificate_skip_code = facts.certificateSkipCode;
    artifact.contradiction_rules_triggered = facts.contradictionRules;
    artifact.ades_result = facts.adesResult;
    artifact.finalization_actions_observed = facts.finalizationActions;
    artifact.watchdog_rescue_observed = facts.watchdogRescue;
    artifact.tail_cleanup_observed = facts.tailCleanup;
    artifact.tone_code = facts.detectedToneCode;
    artifact.final_synthesized_output = facts.synthesizedOutput;
    artifact.final_synthesized_output_chars = facts.synthesizedOutput ? facts.synthesizedOutput.length : 0;
    artifact.malformed_output_flags = facts.malformedFlags;
    artifact.audit_tail = facts.auditTail;
    artifact.timing.finalizing_entry_ts = facts.finalizingEntryTs;
    artifact.timing.finalizing_exit_ts = facts.finalizingExitTs;
    artifact.timing.watchdog_rescue_invoked = facts.watchdogRescue;
    artifact.timing.tail_cleanup_completed = facts.tailCleanup;
    if (artifact.final_synthesized_output && artifact.final_public_answer) {
      // Hard rule 9: public view must match synthesis. The public answer
      // must contain the entire normalized synthesis body — no truncation
      // or partial-substring permissiveness. Normalization collapses
      // whitespace and lowercases; that is the only allowed difference.
      // Hard rule 9: STRICT normalized equality. The public-view answer
      // must equal the synthesized output exactly modulo whitespace and
      // case. Substring/containment is NOT permitted — extra trailing
      // text or sanitization that mutates the body counts as divergence.
      const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
      const synthNorm = norm(artifact.final_synthesized_output);
      const pubNorm = norm(artifact.final_public_answer);
      artifact.output_matches_synthesis = synthNorm.length === 0
        ? true
        : pubNorm === synthNorm;
    }
    artifact.real_call = await buildRealCallAttestation(sessionId);
  }

  artifact.missing_fields = detectMissingFields(artifact);

  const cls = classifyPromptResult({ prompt, artifact });
  artifact.classification = cls.classification;
  artifact.failure_category = cls.failure_category;
  artifact.cause_taxonomy = cls.cause_taxonomy;
  artifact.classification_justification = cls.justification;

  finalize(artifact, startedAt, pollEndedAt);
  return artifact;
}

function finalize(artifact: PromptArtifact, startedAt: number, _pollEndedAt: number | null): void {
  artifact.timing.total_runtime_ms = Date.now() - startedAt;
}

function emptyCounts(): Record<Classification, number> {
  return { PASS: 0, DEGRADED: 0, FAIL: 0, "HELD-VALID": 0, "ENV-INCAPABLE": 0 };
}

export interface RunCampaignOptions {
  campaignId: string;
  suite: ValidationSuite;
  baseUrl: string;
  perPromptBudgetMs?: number;
  perPromptProgressBudgetMs?: number;
}

export async function runCampaign(opts: RunCampaignOptions): Promise<CampaignSummary> {
  const { campaignId, suite, baseUrl } = opts;
  const hardBudgetMs = opts.perPromptBudgetMs ?? 12 * 60 * 1000;
  const progressBudgetMs = opts.perPromptProgressBudgetMs ?? 4 * 60 * 1000;
  await ensureCampaignDir(campaignId);

  const summary: CampaignSummary = {
    campaign_id: campaignId,
    suite_id: suite.suite_id,
    suite_version: suite.version,
    started_at: new Date().toISOString(),
    finished_at: null,
    status: "running",
    status_reason: "Campaign in progress.",
    infrastructure_failure: false,
    total_prompts: suite.prompts.length,
    completed_prompts: 0,
    counts: emptyCounts(),
    patent_readiness_status: "PENDING",
    patent_readiness_reason: "Campaign in progress.",
    patent_readiness_criteria: [],
    cross_prompt_patterns: [],
    real_execution_attestation: "pending",
    prompt_summaries: [],
  };
  const suiteHash = suiteCanonicalHash(suite);
  setLiveCampaign(summary);
  await persistCampaignSummary(summary, suiteHash);
  await writeCampaignManifest(campaignId, suite, summary);

  const artifacts: PromptArtifact[] = [];
  let infrastructureFailure = false;
  let infrastructureFailureReason = "";

  for (const prompt of suite.prompts) {
    let artifact: PromptArtifact;
    try {
      artifact = await runOnePrompt(prompt, baseUrl, hardBudgetMs, progressBudgetMs);
    } catch (err) {
      // A genuinely thrown error is treated as a campaign-level
      // infrastructure failure per hard rule 8.
      infrastructureFailure = true;
      infrastructureFailureReason = err instanceof Error ? err.message : String(err);
      artifact = newArtifact(prompt, Date.now(), "harness-exception");
      artifact.errors.push(infrastructureFailureReason);
      artifact.classification = "ENV-INCAPABLE";
      artifact.failure_category = "missing artifact persistence";
      artifact.cause_taxonomy = "orchestration";
      artifact.classification_justification = `Harness exception: ${infrastructureFailureReason}`;
    }
    artifacts.push(artifact);
    await writePromptArtifact(campaignId, artifact);
    await persistPromptArtifact(campaignId, artifact);

    summary.counts[artifact.classification]++;
    summary.completed_prompts = artifacts.length;
    summary.prompt_summaries.push({
      prompt_id: artifact.prompt_id,
      classification: artifact.classification,
      failure_category: artifact.failure_category,
      session_id: artifact.session_id,
    });
    setLiveCampaign({ ...summary });
    await persistCampaignSummary(summary, suiteHash);
    await writeCampaignManifest(campaignId, suite, summary);

    // Hard rule 8: continue-on-failure for per-prompt failures, but stop
    // immediately on a true harness-level exception so the campaign can
    // be reported as INCOMPLETE without polluting later prompts.
    if (infrastructureFailure) break;
  }

  // Hard rule 2 — leak detection. Each prompt must run on a fresh
  // sessionId. If any sessionId is reused across prompts (server bug
  // returned the same id, or harness recycled state), the entire
  // campaign is hard-failed: every prompt with a duplicated sessionId
  // is flagged FAIL with a `missing artifact persistence` /
  // orchestration cause and a justification noting the leak.
  const seenSessionIds = new Map<number, string>();
  for (const a of artifacts) {
    if (a.session_id === null) continue;
    const prior = seenSessionIds.get(a.session_id);
    if (prior && prior !== a.prompt_id) {
      a.classification = "FAIL";
      a.failure_category = "missing artifact persistence";
      a.cause_taxonomy = "orchestration";
      a.classification_justification =
        `Cross-session leak detected: sessionId ${a.session_id} reused across prompts ${prior} and ${a.prompt_id}. ` +
        a.classification_justification;
      a.errors.push(`cross-session-leak: sessionId ${a.session_id} duplicated`);
    } else {
      seenSessionIds.set(a.session_id, a.prompt_id);
    }
  }
  // Persist mutated artifacts so on-disk + DB evidence reflects the
  // final post-leak-detection verdict (hard rule 2 — artifact bundle
  // is the source of truth).
  for (const a of artifacts) {
    if ((a.errors || []).some(e => e.startsWith("cross-session-leak:"))) {
      try {
        await writePromptArtifact(campaignId, a);
        await persistPromptArtifact(campaignId, a);
      } catch (e) {
        console.error(`[VALIDATION] Failed to re-persist post-leak artifact ${a.prompt_id}:`, e);
      }
    }
  }
  // Re-derive prompt_summaries + counts from the (possibly mutated)
  // artifacts so leak-induced reclassifications are reflected in the
  // surfaced campaign summary.
  summary.counts = { PASS: 0, DEGRADED: 0, FAIL: 0, "HELD-VALID": 0, "ENV-INCAPABLE": 0 };
  summary.prompt_summaries = [];
  for (const a of artifacts) {
    summary.counts[a.classification]++;
    summary.prompt_summaries.push({
      prompt_id: a.prompt_id,
      classification: a.classification,
      failure_category: a.failure_category,
      session_id: a.session_id,
    });
  }

  // Cross-prompt patterns + ledger.
  const patterns: CrossPromptPattern[] = detectCrossPromptPatterns(artifacts);
  const ledger = buildFixLedger(artifacts);
  // Hard rule 8: any prompt that could not run due to harness/infrastructure
  // incapacity (classification === ENV-INCAPABLE) marks the entire campaign
  // as INCOMPLETE — even if the harness itself did not throw.
  const anyEnvIncapable = artifacts.some(a => a.classification === "ENV-INCAPABLE");
  const campaignComplete =
    !infrastructureFailure && !anyEnvIncapable && artifacts.length === suite.prompts.length;
  // Hard rule 3 — deterministic rerun. Look up the most recent
  // completed campaign for the same suite hash (if any) and pass its
  // per-prompt classifications as the determinism baseline. The C11
  // criterion will demote the campaign to NOT READY if any divergence
  // is observed.
  let priorBaseline: import("./classification").PriorRunBaseline | null = null;
  try {
    const prior = await findPriorBaselineForSuite(suiteHash, campaignId);
    if (prior) {
      priorBaseline = {
        campaign_id: prior.campaignId,
        per_prompt: prior.artifacts.map(a => ({
          prompt_id: a.prompt_id,
          classification: a.classification,
          failure_category: a.failure_category,
          cause_taxonomy: a.cause_taxonomy ?? null,
        })),
      };
    }
  } catch (err) {
    console.warn("[VALIDATION] determinism baseline lookup failed:", err);
  }
  const rollup = rollupReadiness(artifacts, ledger, patterns, campaignComplete, suite.prompts.length, priorBaseline);

  summary.counts = rollup.counts;
  summary.patent_readiness_status = rollup.status;
  summary.patent_readiness_reason = rollup.reason;
  summary.patent_readiness_criteria = rollup.criteria;
  summary.cross_prompt_patterns = patterns;
  summary.infrastructure_failure = infrastructureFailure;

  if (infrastructureFailure) {
    summary.status = "incomplete";
    summary.status_reason = `Campaign aborted by infrastructure failure: ${infrastructureFailureReason}`;
  } else if (artifacts.length < suite.prompts.length) {
    summary.status = "incomplete";
    summary.status_reason = `Campaign ran ${artifacts.length}/${suite.prompts.length} prompts.`;
  } else if (anyEnvIncapable) {
    const incapableIds = artifacts.filter(a => a.classification === "ENV-INCAPABLE").map(a => a.prompt_id);
    summary.status = "incomplete";
    summary.status_reason = `Campaign INCOMPLETE: ${incapableIds.length} prompt(s) infra-incapable [${incapableIds.join(", ")}]`;
  } else {
    summary.status = "completed";
    summary.status_reason = "Campaign completed all prompts in suite.";
  }

  const allReal = artifacts.length > 0 && artifacts.every(a => a.real_call.real_call);
  summary.real_execution_attestation = allReal
    ? `All ${artifacts.length} prompts executed using real model calls.`
    : `Prompts WITHOUT real-call attestation: ${artifacts.filter(a => !a.real_call.real_call).map(a => a.prompt_id).join(", ") || "(none, but suite empty)"}.`;

  summary.finished_at = new Date().toISOString();
  setLiveCampaign({ ...summary });

  await writeFinalReports(campaignId, suite, summary, artifacts, ledger);
  await writeCampaignManifest(campaignId, suite, summary);
  await persistCampaignSummary(summary, suiteHash);

  try {
    await storage.createAuditLog({
      sessionId: null,
      action: "patent_validation_campaign_completed",
      details: {
        campaignId,
        suiteId: suite.suite_id,
        suiteVersion: suite.version,
        patent_readiness_status: summary.patent_readiness_status,
        status: summary.status,
        infrastructure_failure: infrastructureFailure,
        counts: summary.counts,
      },
    });
  } catch (err: unknown) {
    console.warn('[CAMPAIGN-RUNNER] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
    /* non-fatal */
  }

  return summary;
}
