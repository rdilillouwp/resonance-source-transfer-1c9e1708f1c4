import { createHash } from "node:crypto";
import { storage } from "../../storage";
import { pool } from "../../db";
import type { PhaseExecutionResult } from "./types";
import { extractSymbolsFromPhase2Output } from "./symbol-extractor";
import { assembleOutputBundle } from "./output-bundle-assembler";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

// ── Task #864 ─────────────────────────────────────────────────────────────
// Soft per-body size cap for stored Gemini content-bound response bodies.
// Bodies under the cap are persisted verbatim and remain independently
// re-hashable. Bodies above the cap are replaced with a truncation marker
// that records the original byte size and the cap, plus the receipt's own
// expected sha256 (which is the receipt itself) so verifier output is
// self-explanatory. The marker keeps the audit row small without breaking
// the verifier — it simply reports those entries as "oversize_skipped"
// rather than failing the run, since the receipt itself remains intact and
// content-bound.
//
// Override via PROVIDER_RECEIPT_BODY_CAP_BYTES (e.g. for tests). Default:
// 64 KiB, which comfortably covers normal Gemini phase responses and only
// trips on pathologically large completions.
export const PROVIDER_RECEIPT_BODY_CAP_BYTES: number = (() => {
  const raw = process.env.PROVIDER_RECEIPT_BODY_CAP_BYTES;
  if (typeof raw === "string" && raw.length > 0) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  }
  return 64 * 1024;
})();

export interface TruncatedReceiptBody {
  truncated: true;
  originalSize: number;
  capBytes: number;
  bodySha256: string;
  // Task #864: bodies above the per-row size cap are replaced at write time
  // with this marker carrying reason "oversize".
  // Task #866: bodies on long-finished sessions are replaced retroactively
  // with this same marker shape but reason "archived" (and an archivedAt
  // ISO timestamp). Both shapes are handled identically by the verifier:
  // the receipt remains intact and content-bound, the body is just no
  // longer present on this row to re-hash.
  reason: "oversize" | "archived";
  archivedAt?: string;
}

export type StoredReceiptBody = string | TruncatedReceiptBody;

export function capProviderReceiptBodies(
  bodies: Record<string, unknown> | undefined | null
): Record<string, StoredReceiptBody> {
  const out: Record<string, StoredReceiptBody> = {};
  if (!bodies || typeof bodies !== "object") return out;
  for (const [receipt, body] of Object.entries(bodies)) {
    if (typeof body !== "string") continue;
    const size = Buffer.byteLength(body, "utf8");
    if (size <= PROVIDER_RECEIPT_BODY_CAP_BYTES) {
      out[receipt] = body;
    } else {
      out[receipt] = {
        truncated: true,
        originalSize: size,
        capBytes: PROVIDER_RECEIPT_BODY_CAP_BYTES,
        bodySha256: createHash("sha256").update(body).digest("hex"),
        reason: "oversize",
      };
    }
  }
  return out;
}

// ── Task #866 ─────────────────────────────────────────────────────────────
// Retention/compaction for very old Gemini receipt bodies.
//
// Task #864 capped each *new* persisted body at 64 KiB so a single audit row
// stays small. But historical sessions still keep every (capped) body forever
// even though long-completed sessions are essentially never re-verified in
// practice. This function rewrites those still-present raw bodies on phase
// audit rows belonging to finished sessions older than a configurable age,
// replacing each string body with an "archived" truncation marker that
// preserves the body's sha256 (which equals the receipt's hex suffix and
// therefore the hash chain). The verifier reports those entries as
// "archived_skipped" (a non-failing skip status that mirrors
// "oversize_skipped") — see scripts/verify-gemini-receipts.ts.
//
// Override the age threshold with PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS
// (default 30 days). A value <= 0 disables the job.
export const PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS: number = (() => {
  const raw = process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS;
  if (typeof raw === "string" && raw.length > 0) {
    const n = Number(raw);
    if (Number.isFinite(n)) return Math.floor(n);
  }
  return 30;
})();

// Action labels that carry providerReceiptBodies (mirrors the ones written by
// logPhaseExecution above and consumed by verify-gemini-receipts.ts).
const PHASE_RESULT_ACTIONS_FOR_ARCHIVE: ReadonlySet<string> = new Set([
  "phase_passed",
  "hardlock_triggered",
  "knowledge_gap_detected",
  "phase_failed",
]);

// Session statuses considered terminal/finished for archival purposes. Active
// or paused sessions are skipped — bodies on those may still be re-verified
// during the run.
const TERMINAL_SESSION_STATUSES_FOR_ARCHIVE: ReadonlySet<string> = new Set([
  "completed",
  "completed_with_errors",
  "failed",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
  "degraded",
]);

export interface ArchiveOptions {
  /** Age threshold in days. Defaults to PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS. */
  ageDays?: number;
  /** When true, do not write any updates — just count what would change. */
  dryRun?: boolean;
  /** Optional cap on number of audit rows updated this invocation. */
  maxRows?: number;
}

export interface ArchiveStats {
  cutoffIso: string;
  sessionsScanned: number;
  rowsScanned: number;
  rowsUpdated: number;
  bodiesArchived: number;
  bytesReclaimed: number;
  dryRun: boolean;
}

function isAlreadyMarker(v: unknown): boolean {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  return r.truncated === true;
}

/**
 * Replace string-typed Gemini bodies in a providerReceiptBodies map with
 * "archived" truncation markers. Non-Gemini receipts and existing markers
 * are left untouched. Returns the rewritten map and a count of bytes
 * reclaimed (sum of utf8 byte length of archived bodies).
 */
export function archiveGeminiBodyMap(
  bodies: Record<string, unknown> | undefined | null,
  archivedAtIso: string,
): { rewritten: Record<string, StoredReceiptBody>; archivedCount: number; bytesReclaimed: number; changed: boolean } {
  const rewritten: Record<string, StoredReceiptBody> = {};
  let archivedCount = 0;
  let bytesReclaimed = 0;
  let changed = false;
  if (!bodies || typeof bodies !== "object") {
    return { rewritten, archivedCount, bytesReclaimed, changed };
  }
  for (const [receipt, body] of Object.entries(bodies)) {
    // Only Gemini content-bound receipts have re-hashable raw bodies. Other
    // entries (if any) pass through unchanged.
    if (!receipt.startsWith("gemini:resp-sha256:")) {
      // Preserve whatever was there; it may be a string or a marker. Skip
      // unsupported value shapes (the cap function would have rejected them
      // at write time, but be defensive).
      if (typeof body === "string" || isAlreadyMarker(body)) {
        rewritten[receipt] = body as StoredReceiptBody;
      }
      continue;
    }
    if (isAlreadyMarker(body)) {
      rewritten[receipt] = body as TruncatedReceiptBody;
      continue;
    }
    if (typeof body !== "string") continue;
    // Defensive: derive bodySha256 from the receipt's hex suffix (same value
    // as sha256(body) by construction). Avoid an extra hash pass on
    // potentially many MB of data.
    const m = receipt.match(/^gemini:resp-sha256:([0-9a-f]{64})$/);
    if (!m) {
      // Malformed receipt — leave the row alone so the verifier can still
      // surface it as malformed_receipt rather than masking the issue.
      rewritten[receipt] = body;
      continue;
    }
    const size = Buffer.byteLength(body, "utf8");
    rewritten[receipt] = {
      truncated: true,
      originalSize: size,
      capBytes: PROVIDER_RECEIPT_BODY_CAP_BYTES,
      bodySha256: m[1],
      reason: "archived",
      archivedAt: archivedAtIso,
    };
    archivedCount += 1;
    bytesReclaimed += size;
    changed = true;
  }
  return { rewritten, archivedCount, bytesReclaimed, changed };
}

/**
 * Walk every finished session older than `ageDays` and archive any
 * still-raw Gemini receipt bodies on its phase audit rows. Idempotent:
 * a second invocation finds nothing to do.
 */
export async function archiveOldGeminiReceiptBodies(
  opts: ArchiveOptions = {},
): Promise<ArchiveStats> {
  const ageDays = typeof opts.ageDays === "number" ? opts.ageDays : PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS;
  const dryRun = opts.dryRun === true;
  const maxRows = typeof opts.maxRows === "number" && opts.maxRows > 0 ? opts.maxRows : Infinity;
  const cutoff = new Date(Date.now() - ageDays * 24 * 60 * 60 * 1000);
  const cutoffIso = cutoff.toISOString();
  const archivedAtIso = new Date().toISOString();
  const stats: ArchiveStats = {
    cutoffIso,
    sessionsScanned: 0,
    rowsScanned: 0,
    rowsUpdated: 0,
    bodiesArchived: 0,
    bytesReclaimed: 0,
    dryRun,
  };
  if (ageDays <= 0) return stats;

  const sessions = await storage.listFinishedSessionsOlderThan(
    cutoff,
    Array.from(TERMINAL_SESSION_STATUSES_FOR_ARCHIVE),
  );
  for (const s of sessions) {
    stats.sessionsScanned += 1;
    if (stats.rowsUpdated >= maxRows) break;
    const logs = await storage.getAuditLogs(s.id);
    for (const log of logs) {
      if (!PHASE_RESULT_ACTIONS_FOR_ARCHIVE.has(log.action)) continue;
      stats.rowsScanned += 1;
      const details = (log.details as Record<string, unknown> | null) ?? null;
      if (!details) continue;
      const bodies = details.providerReceiptBodies;
      if (!bodies || typeof bodies !== "object") continue;
      const { rewritten, archivedCount, bytesReclaimed, changed } = archiveGeminiBodyMap(
        bodies as Record<string, unknown>,
        archivedAtIso,
      );
      if (!changed) continue;
      stats.rowsUpdated += 1;
      stats.bodiesArchived += archivedCount;
      stats.bytesReclaimed += bytesReclaimed;
      if (!dryRun) {
        const newDetails = { ...details, providerReceiptBodies: rewritten };
        await storage.updateAuditLogDetails(log.id, newDetails);
      }
      if (stats.rowsUpdated >= maxRows) break;
    }
  }
  return stats;
}

/**
 * Issue a targeted `VACUUM (ANALYZE) audit_logs` so freed TOAST/heap pages
 * (created when the archival job replaced large string bodies with small
 * markers) are returned to the filesystem instead of waiting for autovacuum
 * to eventually catch up.
 *
 * Notes:
 *  - VACUUM cannot run inside a transaction block, so this acquires a
 *    dedicated client and runs the command directly on it.
 *  - The shared pool sets `statement_timeout = 30s` per session, which is
 *    too tight for VACUUM on a large table — we disable the timeout on the
 *    dedicated client only. The client is released back to the pool after,
 *    but pg resets session state on release.
 *  - This does NOT run `VACUUM FULL` or `pg_repack`; those require
 *    operator coordination (table-level lock / extension). Plain VACUUM is
 *    sufficient to return free space inside the table to the FSM and, for
 *    large reclaim, to truncate trailing empty pages from the relation.
 */
export interface VacuumAuditLogsResult {
  ok: boolean;
  durationMs: number;
  error?: string;
}

export async function vacuumAuditLogs(): Promise<VacuumAuditLogsResult> {
  const start = Date.now();
  const client = await pool.connect();
  try {
    await client.query("SET statement_timeout = 0");
    try {
      await client.query("VACUUM (ANALYZE) audit_logs");
      return { ok: true, durationMs: Date.now() - start };
    } catch (err) {
      return {
        ok: false,
        durationMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      // Restore the session-level statement_timeout before returning the
      // connection to the pool. Pooled clients keep their session GUCs
      // across release in node-postgres, so without this the next caller
      // would inherit the disabled timeout. Best-effort: a failure here
      // must not mask the vacuum result.
      try {
        await client.query("RESET statement_timeout");
      } catch (err: unknown) {
        console.warn('[AUDIT-LOGGER] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
        // ignore
      }
    }
  } finally {
    client.release();
  }
}

export type TelemetryEventType =
  | "module_started"
  | "module_completed"
  | "retry_scheduled"
  | "retry_exhausted"
  | "run_completed"
  | "phase_timeout"
  | "governor_classification";

export interface TelemetryEvent {
  event: TelemetryEventType;
  timestamp_ms: number;
  run_id: string;
  module_id: string;
  module_type: string;
  attempt: number;
  status?: string;
  outcome?: string;
  validation_errors?: string[];
  retries?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  phase_count?: number;
  ef_count?: number;
  timeout_ms?: number;
  tier?: string;
  composite_score?: number;
  hard_override?: boolean;
  [key: string]: unknown;
}

export async function logTelemetryEvent(
  sessionId: number,
  event: TelemetryEvent
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    action: "telemetry_event",
    details: event as unknown as Record<string, unknown>,
  });
}

export interface AuditEntry {
  sessionId: number;
  phaseExecutionId?: number;
  action: string;
  prompt?: string;
  output?: string;
  details?: Record<string, unknown>;
}

// ── Task #836 ─────────────────────────────────────────────────────────────
// Symbolic-interpretation phase audit entries carry the full
// ToneClassificationResult. The per-session tone payload is fetched once and
// cached in-memory so the existing per-phase audit write is not amplified
// into an extra DB read per phase.
// Phase-family sets used to label audit entries. Packaging phases (17–24) are
// NOT symbolic-interpretation; they are their own family. Both families
// receive the tone attachment, but the `phaseFamily` field on each audit
// entry must reflect the correct family so downstream consumers (claim-evidence
// queries, exec summaries) don't conflate the two.
const SYMBOLIC_INTERPRETATION_PHASE_IDS: ReadonlySet<string> = new Set([
  "phase_4",
  "phase_5",
  "phase_6",
  "phase_7",
  "phase_8",
]);
const PACKAGING_PHASE_IDS_AUDIT: ReadonlySet<string> = new Set([
  "phase_17",
  "phase_18",
  "phase_19",
  "phase_20",
  "phase_21",
  "phase_22",
  "phase_23",
  "phase_24",
]);
const _toneAttachmentCache = new Map<
  number,
  { toneCode: string; classifierVersion: string; classification: unknown } | null
>();
async function getToneAttachment(sessionId: number) {
  if (_toneAttachmentCache.has(sessionId)) return _toneAttachmentCache.get(sessionId)!;
  try {
    const session = await storage.getSession(sessionId);
    const ai = (session?.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? {};
    const tc = ai.toneCodeSelected;
    const classification = ai.toneClassification;
    if (typeof tc === "string" && classification && typeof classification === "object") {
      const att = {
        toneCode: tc,
        classifierVersion: (ai.toneClassifierVersion as string) ?? "unknown",
        classification,
      };
      _toneAttachmentCache.set(sessionId, att);
      return att;
    }
  } catch (err: unknown) {
    console.warn('[AUDIT-LOGGER] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
    // fall through — tone is advisory, never block audit
  }
  _toneAttachmentCache.set(sessionId, null);
  return null;
}

export async function logPhaseExecution(
  sessionId: number,
  phaseExecutionId: number,
  result: PhaseExecutionResult,
  capturedGeneration?: number,
  phaseAttemptId?: string | null,
  executionRunId?: string | null,
  attemptOrdinal?: number | null,
  supersedesAttemptId?: string | null,
  planId?: string,
  planRevision?: number,
): Promise<boolean> {
  // Task #836: enrich symbolic-interpretation AND packaging phase audit
  // entries with the full tone classification. Each family is tagged with
  // its CORRECT phaseFamily label so downstream consumers don't conflate
  // packaging with symbolic. Tone is routing/packaging signal only — it
  // never alters substantive analytical reasoning.
  const isSymbolicPhase = SYMBOLIC_INTERPRETATION_PHASE_IDS.has(result.phaseId);
  const isPackagingPhase = PACKAGING_PHASE_IDS_AUDIT.has(result.phaseId);
  const toneAttachment =
    isSymbolicPhase || isPackagingPhase ? await getToneAttachment(sessionId) : null;
  const phaseFamilyLabel: "symbolic_interpretation" | "packaging" | undefined = isSymbolicPhase
    ? "symbolic_interpretation"
    : isPackagingPhase
      ? "packaging"
      : undefined;
  // Task #1564 — Compute synthesis validity metadata once, before the audit
  // write. Used both in the details payload (so the Phase Artifact Validity
  // Gate can do metadata-primary checks) and in the warm-start hook below.
  // Centralising here avoids duplicating the validator logic.
  const _lgValidator = result.validatorResults as { passed?: boolean } | undefined;
  const _lgValidatorTrulyPassed = result.status === "passed" && _lgValidator?.passed === true;
  const _lgIsStable =
    result.status === "passed" &&
    !result.hardlockReason &&
    typeof result.output === "string" &&
    result.output.length > 0;
  const _lgHasCallError = !!result.callError;
  // synthesisEligible: true only when validator truly passed, output is stable,
  // and no call error was recorded. A best-available fail-open path
  // (status=passed, validator.passed=false) produces synthesisEligible=false.
  const _lgSynthesisEligible = _lgValidatorTrulyPassed && _lgIsStable && !_lgHasCallError;
  // phaseStatus: "degraded" for fail-open passes (validator.passed=false),
  // otherwise mirrors the raw execution status.
  const _lgPhaseStatus =
    result.status === "passed" && _lgValidator?.passed === false
      ? "degraded"
      : result.status;
  const _lgDegradedReason =
    result.status === "passed" && _lgValidator?.passed === false
      ? "validator_not_passed_best_available"
      : undefined;
  // retryExhausted: callError present after at least one retry attempt.
  const _lgRetryExhausted = _lgHasCallError && result.retries > 0;

  // Task #1556: this write MUST remain awaited — phase-controller.ts reads
  // phase_passed / hardlock_triggered / knowledge_gap_detected rows from
  // audit_logs to verify prerequisite satisfaction before each phase executes
  // (SATISFIED_PREREQ_ACTIONS gate at the top of runPhase). Making it
  // fire-and-forget would cause intermittent BLOCKED false-positives under DB
  // load because the next phase could start its prereq check before this row
  // is committed. All other non-phase-result audit writes remain fire-and-forget.
  //
  // Task #2359 (rev): Build the action string and details payload once, then
  // choose between two write paths:
  //   a) capturedGeneration provided + phase_passed → createAuditLogIfGenerationMatches:
  //      single atomic CTE INSERT that checks route_execution_generation in the
  //      same SQL statement, eliminating the TOCTOU window in the old
  //      checkRouteExecutionGeneration + createAuditLog two-step.
  //      If the generation no longer matches: emit stale_generation_result_discarded
  //      and return without writing (skipping fire-and-forget hooks).
  //   b) all other paths → createAuditLog (unconditional, existing behaviour).
  const _lgAction = result.status === "passed" ? "phase_passed"
    : result.status === "hardlocked" ? "hardlock_triggered"
    : result.status === "knowledge_gap" ? "knowledge_gap_detected"
    : "phase_failed";
  const _lgAuditDetails = {
    phaseId: result.phaseId,
    phaseName: result.phaseName,
    validatorResults: result.validatorResults ? { ...result.validatorResults } : undefined,
    retries: result.retries,
    promptHash: result.promptHash,
    model: result.model,
    provider: result.provider,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    // Task #852: cryptographic provider receipts (upstream request ids /
    // content-bound sha256) for every successful upstream model call this
    // phase made. The validation harness uses this to attest a real call.
    providerReceipts: Array.isArray(result.providerReceipts) ? result.providerReceipts : [],
    // Task #857: persist receipt → raw upstream response body for
    // content-bound receipts (Gemini's `gemini:resp-sha256:<hex>`). The
    // body is the exact bytes the recorded receipt was hashed over, so an
    // external auditor can re-run sha256(body) and confirm it matches the
    // receipt — turning the receipt into a true cryptographic attestation
    // rather than a self-asserted hash. Only Gemini receipts surface
    // here; OpenAI/Anthropic receipts are upstream request ids that are
    // self-attesting via the provider's own logs.
    // Task #864: cap each persisted body at PROVIDER_RECEIPT_BODY_CAP_BYTES
    // (default 64 KiB) so a long Gemini session does not balloon the audit
    // log table. Oversize bodies are replaced with a truncation marker
    // (originalSize, capBytes, bodySha256). The verifier reports those as
    // "oversize_skipped" rather than failing the run.
    providerReceiptBodies: capProviderReceiptBodies(
      result.providerReceiptBodies && typeof result.providerReceiptBodies === "object"
        ? (result.providerReceiptBodies as Record<string, unknown>)
        : {}
    ),
    hardlockReason: result.hardlockReason,
    // Task #601: per-phase route relevance trace (persisted into canonical audit entry)
    routeCompatibility: result.routeCompatibility,
    selectionReason: result.selectionReason,
    suppressionReason: result.suppressionReason,
    // Task #836: full tone-classification payload on symbolic-interpretation phase entries
    toneClassification: toneAttachment?.classification,
    toneCodeSelected: toneAttachment?.toneCode,
    toneClassifierVersion: toneAttachment?.classifierVersion,
    phaseFamily: phaseFamilyLabel,
    // Task #902 — structured per-phase wall-clock timings consumed by the
    // benchmark harness (`scripts/benchmarks/run-suite.ts`) to populate
    // `PhaseTimingRecord` aggregate reports. Optional; absence is treated
    // by the harness as "not measured".
    phaseTimings: result.phaseTimings,
    // Task #1072 — persisted provider call error metadata. When a model
    // call inside `executeWithRetry` throws, the catch block captures
    // `provider`, `model`, `errorClass`, `errorMessage`, and `attempt`
    // and plumbs them through `result.callError`. Recorded here so the
    // next regression on a phase that ends in a `[MODEL ERROR]`
    // placeholder is debuggable from the audit row alone — without
    // ever exposing the raw provider error to public output.
    callError: result.callError,
    // Task #1564 — synthesis validity metadata consumed by the Phase
    // Artifact Validity Gate in finalizeSession(). Metadata-primary checks
    // in the gate use these fields; text scanning is the fallback only.
    // synthesisEligible=false on any fail-open or call-error path so the
    // gate can reject contaminated output without text scanning alone.
    synthesisEligible: _lgSynthesisEligible,
    phaseStatus: _lgPhaseStatus,
    retryExhausted: _lgRetryExhausted,
    degradedReason: _lgDegradedReason,
    // Task #2447 — full attempt identity threaded from createPhaseExecution call-site
    phaseAttemptId: phaseAttemptId ?? undefined,
    executionRunId: executionRunId ?? undefined,
    attemptOrdinal: attemptOrdinal ?? undefined,
    supersedesAttemptId: supersedesAttemptId ?? undefined,
    failureLocation: {
      file: "server/lib/runtime/executors/phase-executor.ts",
      function: "executePhase",
      phase: result.phaseId,
      module: "PhaseExecutor",
    },
  };

  if (capturedGeneration !== undefined && _lgAction === "phase_passed") {
    // Atomic conditional write: check + insert in a single CTE SQL.
    const { written } = await storage.createAuditLogIfGenerationMatches(
      sessionId,
      capturedGeneration,
      {
        phaseExecutionId,
        action: _lgAction,
        prompt: result.prompt,
        output: result.output,
        details: _lgAuditDetails,
      },
    );
    if (!written) {
      logSessionEvent(sessionId, "stale_generation_result_discarded", {
        phaseId: result.phaseId,
        capturedGeneration,
        path: "normal_phase_passed_conditional_write",
        reason: "route_execution_generation_mismatch",
      }).catch(() => {});
      console.warn(
        `[REGEN] Session ${sessionId}: phase ${result.phaseId} conditional write discarded — ` +
        `capturedGeneration=${capturedGeneration} no longer current (hard-restart occurred)`,
      );
      return false; // Skip fire-and-forget hooks — result is stale for this route
    }
  } else {
    await storage.createAuditLog({
      sessionId,
      phaseExecutionId,
      action: _lgAction,
      prompt: result.prompt,
      output: result.output,
      details: _lgAuditDetails,
    });
  }

  // Fire-and-forget: extract symbols from Phase 2 output after it passes
  if (result.phaseId === "phase_2" && result.status === "passed" && result.output) {
    extractSymbolsFromPhase2Output(result.output, sessionId).catch(err => console.error(`[audit-logger] Symbol extraction from Phase 2 failed for session ${sessionId}:`, err));
  }

  // Task #905: warm-start synthesis preparation. Eligibility is grounded
  // in real phase truth — never hardcoded:
  //   • validatorPassed: ONLY when validatorResults.passed === true.
  //     A retry-exhausted "best-available" output (status=passed but
  //     validatorResults.passed=false) is INELIGIBLE — those outputs are
  //     fail-open and must not seed warm-start prep.
  //   • stable: no hardlock signal recorded for this attempt.
  //   • dependenciesResolved: a phase pass implies its declared upstream
  //     dependencies completed (the executor would not have invoked it
  //     otherwise); we cross-check by requiring no in-flight retry marker.
  // On any non-pass we invalidate prior prep for the phase + dependents,
  // so the final synthesizer never sees stale draft artefacts.
  try {
    // Task #1564: reuse pre-computed validity metadata (_lgValidatorTrulyPassed,
    // _lgIsStable) rather than re-deriving them here. Logic is identical.
    const dependenciesResolved = result.status === "passed";
    if (_lgValidatorTrulyPassed && _lgIsStable && dependenciesResolved && result.output) {
      const { prepareFromPhase } = await import("./synthesis-warm-start");
      prepareFromPhase(sessionId, result.output, {
        phaseId: result.phaseId,
        attemptVersion: typeof result.retries === "number" ? result.retries + 1 : 1,
        validatorPassed: _lgValidatorTrulyPassed,
        stable: _lgIsStable,
        dependenciesResolved,
      });
    } else if (result.status !== "passed" || _lgValidator?.passed === false) {
      // Either the phase did not pass or it passed only via the
      // best-available fail-open path — both invalidate any prior prep
      // so a downstream synthesis cannot reuse a stale clean snapshot.
      const { invalidateForPhase } = await import("./synthesis-warm-start");
      invalidateForPhase(sessionId, result.phaseId);
    }
  } catch (err) {
    console.error(`[audit-logger] warm-start hook failed for session ${sessionId} phase ${result.phaseId}:`, err);
  }

  // Fire-and-forget: assemble output bundle after Phase 24 passes
  if (result.phaseId === "phase_24" && result.status === "passed") {
    assembleOutputBundle(sessionId).catch(async (err: unknown) => {
      try {
        await storage.createAuditLog({ sessionId, action: "bundle_assembly_failed", details: { error: err instanceof Error ? err.message : String(err) } });
      } catch (innerErr) { console.error(`[audit-logger] Failed to log bundle assembly failure for session ${sessionId}:`, innerErr); }
    });
    // Analysis pipeline (emergence, cross-run, resonance) is now triggered by the sequencer
    // completion path in routes.ts to ensure it runs for ALL completed sessions, not just
    // those where phase_24 specifically passes.
  }

  // ── Task #2676 Fix C — per-phase artifact stamp for CPA advisory recovery ──
  //
  // When synthesis fails (throws, empty body, malformed, canned), ai.artifactGraph
  // is never stamped because the stamp happens inside the synthesis success block.
  // This leaves verifiedPhaseArtifactIds empty and forces CPA Step 6 (runtime_failure)
  // even when substantive phase outputs exist.
  //
  // Fix: after every eligible phase_passed, stamp the output under a dedicated
  // per-phase top-level key (phaseOut_{phaseId}) in adaptive_intelligence. Keys
  // are per-phaseId so concurrent phase writes never overwrite each other — JSONB
  // merge replaces only the named key, leaving all others intact. Fire-and-forget:
  // synthesis success already stamps the full artifactGraph which supersedes these
  // entries for normal sessions. buildTerminalDecisionEvidenceFromSession reads
  // these keys and injects phase_output candidates when no graph artifacts exist.
  if (
    _lgAction === "phase_passed" &&
    _lgSynthesisEligible &&
    typeof result.output === "string" &&
    result.output.length >= 100 &&
    typeof capturedGeneration === "number" &&
    typeof phaseAttemptId === "string" &&
    phaseAttemptId.length > 0 &&
    typeof planId === "string" &&
    planId.length > 0 &&
    typeof planRevision === "number" &&
    Number.isInteger(planRevision) &&
    planRevision > 0
  ) {
    const _fixCKey = `phaseOut_${result.phaseId}`;
    const _fixCEntry: Record<string, unknown> = {
      content: result.output.slice(0, 12000), // 12 KiB cap; advisory bodies don't need full text
      synthesisEligible: true,
      executionRunId: executionRunId ?? null,
      phaseAttemptId,
      planId,
      planRevision,
      routeExecutionGeneration: capturedGeneration,
      length: result.output.length,
      capturedAt: Date.now(),
    };
    // Use a generation-fenced JSONB field write. A terminal commit advances
    // routeExecutionGeneration in the same transaction, so a late phase can no
    // longer stamp an advisory-recovery artifact after the ticket is closed.
    storage.updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches(
      sessionId,
      capturedGeneration,
      _fixCKey,
      _fixCEntry,
    ).then((written) => {
      if (!written) {
        console.warn(
          `[FIX-C] Session ${sessionId}: skipped stale phaseOut stamp for ${result.phaseId}`,
        );
      }
    }).catch((e: unknown) => console.warn(
      `[FIX-C] Session ${sessionId}: phaseOut stamp failed for ${result.phaseId}:`,
      e instanceof Error ? e.message : String(e),
    ));
  }

  return true;
}

export async function logHardlock(
  sessionId: number,
  phaseId: string,
  reason: string,
  breachType: string,
  prompt?: string,
  failingRules?: { ruleId: string; ruleName: string; evidence?: string; severity: string; message?: string }[]
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    phaseExecutionId: undefined,
    action: "hardlock_triggered",
    prompt,
    output: undefined,
    details: {
      phaseId,
      breachType,
      reason,
      severity: "HARDLOCK",
      timestamp: new Date().toISOString(),
      failingRules: failingRules || [],
      failureLocation: {
        file: "server/lib/runtime/hardlock-manager.ts",
        function: "triggerHardlock",
        phase: phaseId,
        module: "HardlockManager",
      },
    },
  });
}

export async function logRetry(
  sessionId: number,
  phaseExecutionId: number,
  phaseId: string,
  attemptNumber: number,
  corrections: string[],
  retryType: "content_failure" | "external_constraint" | "infrastructure_retry" = "content_failure"
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    phaseExecutionId,
    action: "retry_triggered",
    details: {
      phaseId,
      attemptNumber,
      corrections,
      retryType,
      failureLocation: {
        file: "server/lib/runtime/retry-manager.ts",
        function: "executeWithRetry",
        phase: phaseId,
        module: "RetryManager",
      },
    },
  });
  // Task #905: mirror retry_triggered into the structured progress stream so
  // the client sees attempt N preserved and rendered. Best-effort.
  try {
    const { progressStream } = await import("./progress-stream");
    progressStream.emit_(sessionId, "retry_in_progress", {
      phaseId,
      attempt: attemptNumber,
      meta: { retryType },
    });
  } catch (err: unknown) { console.warn('[AUDIT-LOGGER] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
}

export interface SubmittedLiveInputFlags {
  contradictions: Array<{ id: string; text: string }>;
  assumptions: Array<{ id: string; text: string }>;
  missingContext: Array<{ id: string; text: string }>;
  difficultyEstimate?: string;
  counts: { contradictions: number; assumptions: number; missingContext: number };
  submittedAt: string;
}

// Task #783: Read back the live-input flags persisted at run submission so the
// run's narration can echo "we submitted with these N known gaps".
export async function getSubmittedLiveInputFlags(
  sessionId: number
): Promise<SubmittedLiveInputFlags | null> {
  const logs = await storage.getAuditLogs(sessionId);
  // Pick the most recent matching entry deterministically. getAuditLogs returns
  // rows ordered by createdAt DESC, but we re-sort defensively in case a future
  // change relaxes that ordering.
  const matching = logs
    .filter((l) => l.action === "live_input_flags_submitted")
    .sort((a, b) => {
      const at = a.createdAt instanceof Date ? a.createdAt.getTime() : 0;
      const bt = b.createdAt instanceof Date ? b.createdAt.getTime() : 0;
      return bt - at;
    });
  const entry = matching[0];
  if (!entry || !entry.details) return null;
  const details = entry.details as Record<string, unknown>;
  const sanitizeList = (v: unknown): Array<{ id: string; text: string }> => {
    if (!Array.isArray(v)) return [];
    return v
      .map((it) => {
        if (!it || typeof it !== "object") return null;
        const r = it as Record<string, unknown>;
        const id = typeof r.id === "string" ? r.id : null;
        const text = typeof r.text === "string" ? r.text : null;
        if (!id || !text) return null;
        return { id, text };
      })
      .filter((x): x is { id: string; text: string } => x !== null);
  };
  const contradictions = sanitizeList(details.contradictions);
  const assumptions = sanitizeList(details.assumptions);
  const missingContext = sanitizeList(details.missingContext);
  const difficultyEstimate = typeof details.difficultyEstimate === "string" ? details.difficultyEstimate : undefined;
  const countsRaw = details.counts && typeof details.counts === "object" ? details.counts as Record<string, unknown> : {};
  const counts = {
    contradictions: typeof countsRaw.contradictions === "number" ? countsRaw.contradictions : contradictions.length,
    assumptions: typeof countsRaw.assumptions === "number" ? countsRaw.assumptions : assumptions.length,
    missingContext: typeof countsRaw.missingContext === "number" ? countsRaw.missingContext : missingContext.length,
  };
  if (counts.contradictions + counts.assumptions + counts.missingContext === 0) {
    return null;
  }
  return {
    contradictions,
    assumptions,
    missingContext,
    difficultyEstimate,
    counts,
    submittedAt:
      entry.createdAt instanceof Date
        ? entry.createdAt.toISOString()
        : typeof entry.createdAt === "string"
          ? entry.createdAt
          : "",
  };
}

export async function logSessionEvent(
  sessionId: number,
  action: string,
  details: Record<string, unknown>
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    action,
    details,
  });

  // Task #905: mirror known audit actions into the structured progress stream.
  // Failure here must never break audit logging — the stream is best-effort.
  try {
    const { progressStream, mapAuditActionToProgressEvent } = await import("./progress-stream");
    const eventType = mapAuditActionToProgressEvent(action);
    if (eventType) {
      const phaseId = typeof details.phaseId === "string" ? (details.phaseId as string) : undefined;
      const phaseName = typeof details.phaseName === "string" ? (details.phaseName as string) : undefined;
      const attempt = typeof details.attempt === "number" ? (details.attempt as number) : undefined;
      const status = typeof details.status === "string" ? (details.status as string) : undefined;
      progressStream.emit_(sessionId, eventType, { phaseId, phaseName, attempt, status });
    }
  } catch (err: unknown) {
    console.warn('[AUDIT-LOGGER] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
    // best-effort
  }
}

export async function logRuntimeSpine(
  sessionId: number,
  phaseId: string,
  spine: Record<string, unknown>
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    action: "runtime_spine",
    details: { phaseId, spine },
  });
}

export interface EnterpriseAuditInput {
  sessionId: number;
  input: string;
  constraints: Record<string, string>;
  decision: string;
  risk: string;
  reasoningFingerprint: string;
  confidence: number;
  executionPath: string[];
  proofHash: string;
  modelParameters?: Record<string, unknown>;
}

export async function logEnterpriseAuditEntry(
  data: EnterpriseAuditInput
): Promise<void> {
  const now = new Date().toISOString();
  await storage.createEnterpriseAuditEntry({
    sessionId: data.sessionId,
    input: data.input,
    constraints: data.constraints,
    decision: data.decision,
    risk: data.risk,
    reasoningFingerprint: data.reasoningFingerprint,
    confidence: data.confidence,
    executionPath: data.executionPath,
    proofHash: data.proofHash,
    timestamps: {
      decisionAt: now,
      auditLoggedAt: now,
    },
    metadata: data.modelParameters ? { modelParameters: data.modelParameters } : null,
  });
}

export async function logSecurityViolation(
  sessionId: number,
  violation: string,
  matchedContent: string,
  messageRole: string,
  phaseId?: string
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    action: "security_violation",
    details: {
      violationType: "PROTOCOL_ISOLATION_BREACH",
      violation,
      matchedContent,
      messageRole,
      phaseId,
      severity: "CRITICAL",
      timestamp: new Date().toISOString(),
      enforcement: "PROMPT_INSPECTOR",
      message: "Attempt to expose protocol internals to AI model was blocked and logged.",
      failureLocation: {
        file: "server/lib/runtime/providers/index.ts",
        function: "callModel",
        module: "PromptInspector",
      },
    },
  });
}
