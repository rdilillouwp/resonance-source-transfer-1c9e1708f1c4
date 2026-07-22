// ═══════════════════════════════════════════════════════════════════════════
// PHASE ARTIFACT VALIDITY GATE — Task #1564
//
// Central gate between phase execution and synthesis.
//
// The system previously treated any audit log entry with:
//   action === "phase_passed" && output
// as sufficient proof that a phase produced a valid synthesis-ready artifact.
// That was not strong enough.
//
// This module enforces:
//   phase_passed + artifact validity = synthesis truth
//
// A phase output may enter synthesis only if it passes this gate.
// phase_passed is necessary but not sufficient.
//
// Design decisions (see task spec for rationale):
// - Metadata checks are primary; text checks are fallback protection.
// - ADES, TASK521, TASK613, V2-TERMINAL are NOT in the sentinel list.
// - HTTP status codes (HTTP 429, etc.) are NOT text-scanned — use callError.
// - English phrases ("decision tradeoff creates a real constraint") are NOT
//   in the production gate — they are regression test fixtures only.
// - Legacy logs (missing metadata) default to ELIGIBLE if text is clean.
// - In-gate provider retry is NOT implemented here — that is a separate task.
// ═══════════════════════════════════════════════════════════════════════════

import { getPhaseClassification } from "./phase-classification";

// ─── Rejection codes ──────────────────────────────────────────────────────

export type PhaseArtifactRejectionCode =
  | "TIMED_OUT_ARTIFACT"
  | "BLOCKED_ARTIFACT"
  | "DEPENDENCY_NOT_MET_ARTIFACT"
  | "PROVIDER_ERROR_ARTIFACT"
  | "RETRY_EXHAUSTED_ARTIFACT"
  | "CANNED_NO_USABLE_ANSWER"
  | "KNOWLEDGE_GAP_PLACEHOLDER"
  | "INTERNAL_STATUS_LEAKAGE"
  | "TEMPLATE_RESIDUE"
  | "OUTPUT_TOO_SHORT"
  | "REQUIRED_PHASE_INVALID"
  | "DEGRADED_NOT_SYNTHESIS_ELIGIBLE"
  | "UNKNOWN_PHASE_STATUS"
  | "MALFORMED_ARTIFACT";

export type SynthesisSeverity = "allow" | "degrade" | "withhold" | "fail";

// ─── Core result type ─────────────────────────────────────────────────────

export interface PhaseArtifactEligibilityResult {
  eligible: boolean;
  rejectionCode?: PhaseArtifactRejectionCode;
  rejectionReason?: string;
  severity: SynthesisSeverity;
  requiredPhase: boolean;
  synthesisEligible: boolean;
  recoverable: boolean;
}

// ─── Candidate metadata type ──────────────────────────────────────────────
// Enriched from audit log details. All fields optional because legacy logs
// may not carry the new metadata stamped by Task #1564's audit-logger patch.

export interface PhaseCandidateMetadata {
  auditLogId: number;
  phaseId: string;
  output: string;
  action: string;
  createdAt: Date | string;
  // From details — may be absent on legacy logs
  status?: string;
  phaseStatus?: string;
  executionVerdict?: string;
  blockedReason?: string | null;
  degradedReason?: string | null;
  dependencyState?: { valid?: boolean; missing?: string[] } | null;
  required?: boolean;
  routeFamily?: string | null;
  provider?: string | null;
  retryExhausted?: boolean;
  failoverAttempted?: boolean;
  synthesisEligible?: boolean;
  callError?: {
    provider: string;
    model?: string;
    errorClass: string;
    errorMessage: string;
    attempt: number;
  } | null;
  providerStatus?: string | null;
  // Task #2439 — Phase C: attempt identity (nullable, populated from phase_executions)
  phaseAttemptId?: string | null;
  executionRunId?: string | null;
  attemptOrdinal?: number | null;
}

/**
 * Task #2439 — Canonical result selector.
 *
 * When the same phaseId has multiple phase_passed candidates (e.g., after a
 * re-dispatch or a semantic rerun), select the single canonical result using
 * the 5-step invariant:
 *
 *   1. Prefer the candidate with the highest attemptOrdinal.
 *   2. Tie-break by latest createdAt timestamp.
 *   3. Tie-break by highest auditLogId.
 *   4. Log a structured event describing the rejected candidates.
 *   5. Never discard the winner — return it as the canonical result.
 *
 * When there is only one candidate for a given phaseId, returns it directly
 * without any tie-breaking overhead.
 */
export function selectCanonicalPhaseResult(
  candidates: PhaseCandidateMetadata[],
  sessionId?: number,
): { canonical: PhaseCandidateMetadata; rejected: PhaseCandidateMetadata[] } {
  if (candidates.length === 0) throw new Error("selectCanonicalPhaseResult: empty candidates array");
  if (candidates.length === 1) return { canonical: candidates[0], rejected: [] };

  const sorted = [...candidates].sort((a, b) => {
    // Step 1: highest attemptOrdinal wins
    const aOrd = a.attemptOrdinal ?? 0;
    const bOrd = b.attemptOrdinal ?? 0;
    if (bOrd !== aOrd) return bOrd - aOrd;
    // Step 2: latest createdAt wins
    const aTs = new Date(a.createdAt).getTime();
    const bTs = new Date(b.createdAt).getTime();
    if (bTs !== aTs) return bTs - aTs;
    // Step 3: highest auditLogId wins
    return b.auditLogId - a.auditLogId;
  });
  const canonical = sorted[0];
  const rejected = sorted.slice(1);

  // Step 4: structured log for observability
  const ctx = sessionId != null ? `[Session ${sessionId}]` : "[unknown session]";
  console.warn(
    `[PHASE-ARTIFACT] ${ctx} selectCanonicalPhaseResult: phaseId=${canonical.phaseId} — ` +
    `selected attemptOrdinal=${canonical.attemptOrdinal ?? "n/a"} auditLogId=${canonical.auditLogId}; ` +
    `rejected ${rejected.length} candidate(s): ` +
    rejected.map(r => `auditLogId=${r.auditLogId} ord=${r.attemptOrdinal ?? "n/a"}`).join(", "),
  );

  return { canonical, rejected };
}

export interface PhasePassedAuditLog {
  id: number;
  action: string;
  output?: string | null;
  details?: unknown;
  createdAt: Date | string;
}

// ─── Evaluation result types ──────────────────────────────────────────────

export interface EvaluatedPhaseArtifact {
  phaseId: string;
  output: string;
  auditLogId: number;
  eligibility: PhaseArtifactEligibilityResult;
}

export interface RejectedArtifactRecord {
  phaseId: string;
  rejectionCode: PhaseArtifactRejectionCode;
  rejectionReason: string;
  required: boolean;
  outputLength: number;
  auditLogId: number;
}

export interface SynthesisCoverage {
  requiredTotal: number;
  requiredEligible: number;
  requiredRejected: number;
  governingRequiredMissing: string[];
  /**
   * Task #2214 (Slice 2): required-phase rejections that belonged ONLY to a
   * secondary active capability and were dropped (degraded to advisory) instead
   * of withholding the whole session. Undefined/absent when not composite or
   * when no secondary required phase was rejected.
   */
  secondaryRequiredRejectedPhaseIds?: string[];
  optionalRejected: number;
  degradedEligible: number;
  rejectedArtifacts: RejectedArtifactRecord[];
  canSynthesize: boolean;
  synthesisMode: "full" | "advisory_partial" | "withhold_structural" | "fail_runtime";
}

// ─── Sentinel constants ───────────────────────────────────────────────────

export const TIMED_OUT_PLACEHOLDER_PREFIX = "[PHASE TIMED OUT]";

// Blocked text sentinels.
// Only strings that are structurally unambiguous — cannot appear in
// legitimate analytical prose.
const BLOCKED_TEXT_SENTINELS = [
  "PHASE STATUS: BLOCKED",
  "Phase Status: Blocked",
  "phase blocked",
  "blocked due to",
  "execution blocked",
] as const;

// Dependency failure sentinels.
const DEPENDENCY_TEXT_SENTINELS = [
  "dependency not met",
  "missing dependency",
  "prerequisite missing",
  "required artifact missing",
  "cannot execute downstream",
  "upstream phase unavailable",
] as const;

// Provider error text sentinels.
// Human-readable provider messages ONLY.
// Bare HTTP status codes (HTTP 429, HTTP 500, etc.) are intentionally excluded —
// those can appear in legitimate content about APIs, security, or web services.
// Use details.callError metadata for HTTP-level provider errors.
const PROVIDER_ERROR_TEXT_SENTINELS = [
  "credit balance is too low",
  "quota exceeded",
  "insufficient_quota",
  "model not found",
  "Anthropic rejected",
  "OpenAI rejected",
  "provider unavailable",
  "failover exhausted",
] as const;

// Canned no-usable-answer envelope strings.
const CANNED_ENVELOPE_SENTINELS = [
  "I can't release a reliable answer for this",
  "the run did not produce a usable answer body",
  "What would be needed: a successful re-run",
  "no usable candidate",
  "no viable candidate",
  "unable to provide a reliable answer",
] as const;

// Internal status leakage sentinels.
// ONLY structurally unambiguous internal markers — strings that cannot appear
// in legitimate analytical prose.
// Intentionally excluded: ADES (real word), TASK521/TASK613/V2-TERMINAL
// (code-comment identifiers; not in phase output text — see task spec).
const INTERNAL_STATUS_SENTINELS = [
  "PHASE STATUS:",
  "BLOCK_EXECUTIVE_BRIEF",
  "BLOCK_CORE_READ",
  "BLOCK_FULL_ANALYSIS",
  "synthesisFailureClass",
  "publicationReasonCode",
  "finalPublicAnswerSource",
  "terminalState",
  "outputContractGate",
] as const;

// Template residue sentinels.
// ONLY structurally unambiguous unfilled placeholders.
// Intentionally excluded: English phrases like "decision tradeoff creates a
// real constraint" — too close to legitimate analytical writing (false positives).
// Those belong in regression fixtures, not in the production gate.
const TEMPLATE_RESIDUE_SENTINELS = [
  "[constraint]",
  "{{constraint}}",
  "null is the deciding variable",
] as const;

// Minimum output length in characters to be considered substantive.
const MIN_SUBSTANTIVE_OUTPUT_LENGTH = 100;

// ─── Text scan helper ─────────────────────────────────────────────────────

/**
 * Check whether an output string contains any known-invalid artifact text.
 *
 * This is the text-scan fallback. Metadata checks in isPhaseArtifactSynthesisEligible
 * are the primary authority. This function is also used by the defense-in-depth
 * guard in collectPhaseContentForRoutePrompt (final-answer-synthesizer.ts).
 */
export function containsInvalidPhaseArtifactText(output: string): boolean {
  if (!output) return false;
  if (output.startsWith(TIMED_OUT_PLACEHOLDER_PREFIX)) return true;

  // Case-insensitive check for blocked/dependency sentinels
  const lower = output.toLowerCase();
  for (const s of BLOCKED_TEXT_SENTINELS) {
    if (lower.includes(s.toLowerCase())) return true;
  }
  for (const s of DEPENDENCY_TEXT_SENTINELS) {
    if (lower.includes(s.toLowerCase())) return true;
  }

  // Case-sensitive for provider error messages and internal markers
  // (these are exact strings from provider APIs and internal code)
  for (const s of PROVIDER_ERROR_TEXT_SENTINELS) {
    if (output.includes(s)) return true;
  }
  for (const s of CANNED_ENVELOPE_SENTINELS) {
    if (output.includes(s)) return true;
  }
  for (const s of INTERNAL_STATUS_SENTINELS) {
    if (output.includes(s)) return true;
  }
  for (const s of TEMPLATE_RESIDUE_SENTINELS) {
    if (output.includes(s)) return true;
  }

  return false;
}

// ─── Candidate collection ─────────────────────────────────────────────────

/**
 * Extract phase_passed candidates from raw audit logs, enriching with
 * all validity metadata from details. Preserves creation-time ordering.
 *
 * This replaces the bare `.filter(l => l.action === "phase_passed" && l.output)`
 * pattern and enriches each entry with the metadata the gate needs.
 */
export function collectPhasePassedCandidates(
  synthLogs: PhasePassedAuditLog[],
): PhaseCandidateMetadata[] {
  return synthLogs
    .filter(l => l.action === "phase_passed" && l.output)
    .sort((a, b) => {
      const byCreatedAt = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      // Audit-log reads are newest-first in storage. A deterministic id
      // tiebreak keeps this helper chronological even when multiple phase
      // events share the same database timestamp.
      return byCreatedAt !== 0 ? byCreatedAt : a.id - b.id;
    })
    .map(l => {
      const d = (l.details ?? {}) as Record<string, unknown>;
      return {
        auditLogId: l.id,
        phaseId: (d.phaseId as string) || "unknown",
        output: l.output || "",
        action: l.action,
        createdAt: l.createdAt,
        status: d.status as string | undefined,
        phaseStatus: d.phaseStatus as string | undefined,
        executionVerdict: d.executionVerdict as string | undefined,
        blockedReason: (d.blockedReason as string | null) ?? null,
        degradedReason: (d.degradedReason as string | null) ?? null,
        dependencyState: (d.dependencyState as PhaseCandidateMetadata["dependencyState"]) ?? null,
        required: d.required as boolean | undefined,
        routeFamily: (d.routeFamily as string | null) ?? null,
        provider: (d.provider as string | null) ?? null,
        retryExhausted: d.retryExhausted as boolean | undefined,
        failoverAttempted: d.failoverAttempted as boolean | undefined,
        synthesisEligible: d.synthesisEligible as boolean | undefined,
        callError: (d.callError as PhaseCandidateMetadata["callError"]) ?? null,
        providerStatus: (d.providerStatus as string | null) ?? null,
      };
    });
}

// ─── Central gate ─────────────────────────────────────────────────────────

const BLOCKED_META_VALUES = new Set([
  "blocked",
  "phase_blocked",
  "dependency_blocked",
  "provider_blocked",
  "hard_blocked",
]);

/**
 * Evaluate a single phase candidate through the artifact validity gate.
 *
 * Rules are applied in order. Metadata checks are preferred; text checks
 * are fallback protection for legacy artifacts and accidental leakage.
 *
 * Legacy log backward compatibility:
 *   Logs that predate this task's phase_passed enrichment will have no
 *   metadata fields. These default to ELIGIBLE if text is clean and output
 *   is substantive. Legacy required-governing phases are NOT treated more
 *   strictly than legacy optional phases.
 */
export function isPhaseArtifactSynthesisEligible(
  candidate: PhaseCandidateMetadata,
): PhaseArtifactEligibilityResult {
  const { phaseId, output } = candidate;
  const isRequired = getPhaseClassification(phaseId) === "REQUIRED_ENFORCEMENT_PHASE";

  const reject = (
    code: PhaseArtifactRejectionCode,
    reason: string,
    severity: SynthesisSeverity,
    recoverable = false,
  ): PhaseArtifactEligibilityResult => ({
    eligible: false,
    rejectionCode: code,
    rejectionReason: reason,
    severity,
    requiredPhase: isRequired,
    synthesisEligible: false,
    recoverable,
  });

  const allow = (): PhaseArtifactEligibilityResult => ({
    eligible: true,
    severity: "allow",
    requiredPhase: isRequired,
    synthesisEligible: true,
    recoverable: false,
  });

  const allowDegraded = (): PhaseArtifactEligibilityResult => ({
    eligible: true,
    severity: "degrade",
    requiredPhase: isRequired,
    synthesisEligible: true,
    recoverable: false,
  });

  // ── Rule 2: Timed-out ────────────────────────────────────────────────────
  // Metadata-primary, text-fallback.
  if (
    output.startsWith(TIMED_OUT_PLACEHOLDER_PREFIX) ||
    candidate.status === "timed_out" ||
    candidate.phaseStatus === "timed_out" ||
    candidate.executionVerdict === "timed_out"
  ) {
    return reject(
      "TIMED_OUT_ARTIFACT",
      `Phase ${phaseId} output is a timed-out artifact`,
      "withhold",
    );
  }

  // ── Rule 3: Blocked ──────────────────────────────────────────────────────
  // Metadata-primary.
  if (
    (candidate.phaseStatus && BLOCKED_META_VALUES.has(candidate.phaseStatus)) ||
    (candidate.executionVerdict && BLOCKED_META_VALUES.has(candidate.executionVerdict)) ||
    (candidate.blockedReason && candidate.blockedReason.length > 0)
  ) {
    return reject(
      "BLOCKED_ARTIFACT",
      `Phase ${phaseId} artifact is blocked (${candidate.blockedReason ?? candidate.phaseStatus})`,
      "withhold",
    );
  }
  // Text fallback for blocked.
  const lowerOutput = output.toLowerCase();
  for (const s of BLOCKED_TEXT_SENTINELS) {
    if (lowerOutput.includes(s.toLowerCase())) {
      return reject(
        "BLOCKED_ARTIFACT",
        `Phase ${phaseId} output contains block sentinel: "${s}"`,
        "withhold",
      );
    }
  }

  // ── Rule 4: Dependency missing ───────────────────────────────────────────
  // Metadata-primary.
  if (
    candidate.dependencyState?.valid === false ||
    (candidate.dependencyState?.missing && candidate.dependencyState.missing.length > 0)
  ) {
    return reject(
      "DEPENDENCY_NOT_MET_ARTIFACT",
      `Phase ${phaseId} dependency state invalid: missing=[${(candidate.dependencyState?.missing ?? []).join(", ")}]`,
      "withhold",
    );
  }
  // Text fallback for dependency.
  for (const s of DEPENDENCY_TEXT_SENTINELS) {
    if (lowerOutput.includes(s.toLowerCase())) {
      return reject(
        "DEPENDENCY_NOT_MET_ARTIFACT",
        `Phase ${phaseId} output contains dependency sentinel: "${s}"`,
        "withhold",
      );
    }
  }

  // ── Rule 5: Provider error ───────────────────────────────────────────────
  // callError metadata is primary. HTTP codes are NOT text-scanned.
  if (candidate.callError != null) {
    return reject(
      "PROVIDER_ERROR_ARTIFACT",
      `Phase ${phaseId} has persisted callError: ${candidate.callError.errorClass} — ${candidate.callError.errorMessage} (attempt ${candidate.callError.attempt})`,
      "withhold",
      true,
    );
  }
  if (candidate.retryExhausted === true) {
    return reject(
      "RETRY_EXHAUSTED_ARTIFACT",
      `Phase ${phaseId} retry exhausted without successful model call`,
      "withhold",
      false,
    );
  }
  if (candidate.providerStatus != null && candidate.providerStatus !== "success") {
    return reject(
      "PROVIDER_ERROR_ARTIFACT",
      `Phase ${phaseId} provider status: ${candidate.providerStatus}`,
      "withhold",
      true,
    );
  }
  // Text fallback — human-readable provider messages only (no bare HTTP codes).
  for (const s of PROVIDER_ERROR_TEXT_SENTINELS) {
    if (output.includes(s)) {
      return reject(
        "PROVIDER_ERROR_ARTIFACT",
        `Phase ${phaseId} output contains provider error text: "${s}"`,
        "withhold",
        true,
      );
    }
  }

  // ── Rule 6: Canned no-usable-answer envelope ─────────────────────────────
  for (const s of CANNED_ENVELOPE_SENTINELS) {
    if (output.includes(s)) {
      return reject(
        "CANNED_NO_USABLE_ANSWER",
        `Phase ${phaseId} output is a canned no-usable-answer envelope: "${s}"`,
        "withhold",
      );
    }
  }

  // ── Rule 7: Internal status leakage ─────────────────────────────────────
  // Structurally unambiguous internal marker strings only.
  for (const s of INTERNAL_STATUS_SENTINELS) {
    if (output.includes(s)) {
      return reject(
        "INTERNAL_STATUS_LEAKAGE",
        `Phase ${phaseId} output contains internal pipeline sentinel: "${s}"`,
        "withhold",
      );
    }
  }

  // ── Rule 8: Malformed structural placeholders ────────────────────────────
  // Structurally unambiguous unfilled placeholders only.
  // English phrases intentionally excluded (see file header).
  for (const s of TEMPLATE_RESIDUE_SENTINELS) {
    if (output.includes(s)) {
      return reject(
        "TEMPLATE_RESIDUE",
        `Phase ${phaseId} output contains unfilled template placeholder: "${s}"`,
        "degrade",
      );
    }
  }

  // ── Rule 9: Output too short ─────────────────────────────────────────────
  if (output.trim().length < MIN_SUBSTANTIVE_OUTPUT_LENGTH) {
    return reject(
      "OUTPUT_TOO_SHORT",
      `Phase ${phaseId} output too short (${output.trim().length} chars < ${MIN_SUBSTANTIVE_OUTPUT_LENGTH})`,
      "degrade",
    );
  }

  // ── Rule 10: Degraded — explicit synthesis eligibility required ───────────
  if (candidate.phaseStatus === "degraded" || (candidate.degradedReason && candidate.degradedReason.length > 0)) {
    if (candidate.synthesisEligible !== true) {
      return reject(
        "DEGRADED_NOT_SYNTHESIS_ELIGIBLE",
        `Phase ${phaseId} is degraded but synthesisEligible !== true (degradedReason=${candidate.degradedReason ?? "unknown"})`,
        "degrade",
      );
    }
    return allowDegraded();
  }

  // ── Rule 11: Explicit synthesisEligible=false (new logs post-Task-#1564) ──
  // Only act on explicit false. Absent (legacy logs) defaults to eligible.
  if (candidate.synthesisEligible === false) {
    return reject(
      "DEGRADED_NOT_SYNTHESIS_ELIGIBLE",
      `Phase ${phaseId} metadata synthesisEligible=false`,
      "degrade",
    );
  }

  return allow();
}

/**
 * Wrap isPhaseArtifactSynthesisEligible with the full candidate context,
 * returning the candidate's output alongside its eligibility result.
 */
export function evaluatePhaseArtifact(
  candidate: PhaseCandidateMetadata,
): EvaluatedPhaseArtifact {
  return {
    phaseId: candidate.phaseId,
    output: candidate.output,
    auditLogId: candidate.auditLogId,
    eligibility: isPhaseArtifactSynthesisEligible(candidate),
  };
}

/**
 * Select the newest phase artifact that is actually synthesis-eligible.
 *
 * Audit-log storage returns rows newest-first, while several callers need a
 * chronological "last good phase". Keeping that ordering rule here prevents
 * callers from accidentally using Array.pop() on a newest-first result and
 * publishing the oldest phase. Eligibility is evaluated before selection, so
 * a newer timeout/provider-error/internal-status artifact cannot displace the
 * most recent clean phase.
 */
export function selectLatestEligiblePhaseCandidate(
  logs: PhasePassedAuditLog[],
  allowedPhaseIds?: readonly string[] | null,
): PhaseCandidateMetadata | null {
  const allowed = allowedPhaseIds && allowedPhaseIds.length > 0
    ? new Set(allowedPhaseIds)
    : null;
  const candidates = collectPhasePassedCandidates(logs).filter(candidate =>
    allowed === null || allowed.has(candidate.phaseId),
  );

  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const candidate = candidates[index];
    if (isPhaseArtifactSynthesisEligible(candidate).eligible) {
      return candidate;
    }
  }
  return null;
}

// ─── Coverage computation ─────────────────────────────────────────────────

/**
 * Task #2214 (Slice 2): optional active-set context for graceful degradation.
 * Supplied by the phase-controller caller ONLY under
 * `featureFlags.additiveCapabilityCompositionV1`. When absent (flag OFF or a
 * non-composite session), {@link computeSynthesisCoverage} behaves
 * byte-for-byte as before.
 */
export interface SynthesisCompositionContext {
  /** True when >1 route-family capability is active for this session. */
  isComposite: boolean;
  /**
   * Capability tier of a phase under the active set:
   *  - "primary"   → belongs to the primary capability's phase families; a
   *                  required failure WITHHOLDS the session (today's behavior).
   *  - "secondary" → belongs ONLY to a secondary active capability; a required
   *                  failure drops that capability and degrades to advisory
   *                  instead of withholding the whole session.
   *  - "none"      → not part of the active set; treated as today (withholds).
   */
  classifyPhaseCapability: (phaseId: string) => "primary" | "secondary" | "none";
}

/**
 * Compute synthesis coverage from a set of evaluated phase artifacts.
 *
 * Determines whether full synthesis, advisory_partial, withhold_structural,
 * or fail_runtime is appropriate:
 *
 *   full              — all required governing phases have valid artifacts
 *   advisory_partial  — only optional/non-governing phases rejected
 *   withhold_structural — any required governing phase artifact rejected
 *   fail_runtime      — set externally (DB down, no provider, etc.)
 *
 * This function only sets full/advisory_partial/withhold_structural.
 * fail_runtime must be set by the caller when infrastructure is down.
 */
export function computeSynthesisCoverage(
  evaluated: EvaluatedPhaseArtifact[],
  compositionContext?: SynthesisCompositionContext,
): SynthesisCoverage {
  const rejectedArtifacts: RejectedArtifactRecord[] = [];
  let requiredTotal = 0;
  let requiredEligible = 0;
  let requiredRejected = 0;
  let optionalRejected = 0;
  let degradedEligible = 0;
  const governingRequiredMissing: string[] = [];

  // ── Per-artifact collection pass ─────────────────────────────────────────
  // All rejected artifacts are recorded for audit regardless of whether the
  // same phase also produced an eligible artifact via a later retry/rerun.
  // The per-phase coverage determination happens in the second pass below.
  const phaseEligibleSet = new Set<string>();
  const phaseWithholdRejected = new Set<string>();

  for (const e of evaluated) {
    const isRequired = e.eligibility.requiredPhase;

    if (!e.eligibility.eligible) {
      rejectedArtifacts.push({
        phaseId: e.phaseId,
        rejectionCode: e.eligibility.rejectionCode!,
        rejectionReason: e.eligibility.rejectionReason ?? "unknown",
        required: isRequired,
        outputLength: e.output.length,
        auditLogId: e.auditLogId,
      });
      // Track which required phases have withhold/fail-severity rejections.
      // "degrade"-severity rejections are not structural gaps — they degrade
      // to advisory_partial but do not block synthesis.
      if (isRequired && e.eligibility.severity !== "degrade") {
        phaseWithholdRejected.add(e.phaseId);
      }
    } else {
      phaseEligibleSet.add(e.phaseId);
      if (e.eligibility.severity === "degrade") degradedEligible++;
    }
  }

  // ── Per-phase coverage pass ───────────────────────────────────────────────
  // A required phase is structurally MISSING only when it has zero eligible
  // artifacts. If a phase produced a rejected artifact (e.g. from a 429-
  // exhausted first attempt) AND an eligible artifact (e.g. from a successful
  // semantic rerun), the phase is COVERED — the eligible artifact is usable.
  //
  // Previously this loop iterated artifacts and incremented requiredRejected
  // for every rejected artifact from a required phase, causing withhold even
  // when the same phase also had a clean eligible artifact. That was wrong.
  const seenRequiredPhases = new Set<string>();
  for (const e of evaluated) {
    const isRequired = e.eligibility.requiredPhase;
    if (!isRequired) {
      // Count optional rejections once per artifact (they degrade, not withhold).
      if (!e.eligibility.eligible) optionalRejected++;
      continue;
    }
    if (seenRequiredPhases.has(e.phaseId)) continue;
    seenRequiredPhases.add(e.phaseId);
    requiredTotal++;

    const hasCoverage = phaseEligibleSet.has(e.phaseId);
    if (hasCoverage) {
      requiredEligible++;
    } else if (phaseWithholdRejected.has(e.phaseId)) {
      // All artifacts from this required phase are rejected at withhold/fail
      // severity — there is a genuine structural gap in the evidence chain.
      requiredRejected++;
      governingRequiredMissing.push(e.phaseId);
    } else {
      // All rejections were degrade-severity — treat as optional degradation.
      optionalRejected++;
    }
  }

  // Task #2214 (Slice 2): under additive capability composition, a required
  // failure that belongs ONLY to a secondary active capability drops that
  // capability and degrades to advisory rather than withholding the whole
  // session. A primary-capability (or non-active "none") required failure still
  // withholds. `governingRequiredMissing` holds exactly the phaseIds counted in
  // `requiredRejected`, so partitioning it by tier is equivalent to the count.
  // Flag OFF / no compositionContext ⇒ byte-identical to the prior behavior.
  let synthesisMode: SynthesisCoverage["synthesisMode"];
  let secondaryRequiredRejectedPhaseIds: string[] | undefined;
  if (compositionContext?.isComposite && requiredRejected > 0) {
    const droppedSecondary: string[] = [];
    let blockingRequiredRejected = 0;
    for (const pid of governingRequiredMissing) {
      if (compositionContext.classifyPhaseCapability(pid) === "secondary") {
        droppedSecondary.push(pid);
      } else {
        blockingRequiredRejected += 1;
      }
    }
    secondaryRequiredRejectedPhaseIds = droppedSecondary.length > 0 ? droppedSecondary : undefined;
    if (blockingRequiredRejected > 0) {
      synthesisMode = "withhold_structural";
    } else if (optionalRejected > 0 || droppedSecondary.length > 0) {
      synthesisMode = "advisory_partial";
    } else {
      synthesisMode = "full";
    }
  } else if (requiredRejected > 0) {
    synthesisMode = "withhold_structural";
  } else if (optionalRejected > 0) {
    synthesisMode = "advisory_partial";
  } else {
    synthesisMode = "full";
  }

  return {
    requiredTotal,
    requiredEligible,
    requiredRejected,
    governingRequiredMissing,
    secondaryRequiredRejectedPhaseIds,
    optionalRejected,
    degradedEligible,
    rejectedArtifacts,
    canSynthesize: synthesisMode !== "withhold_structural",
    synthesisMode,
  };
}
