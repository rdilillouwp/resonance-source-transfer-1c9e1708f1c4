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
import type { PhaseAttemptTerminalStatus } from "./types";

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
  /** Task #2447 — ID of the attempt this one explicitly supersedes (authorized retry/correction). */
  supersedesAttemptId?: string | null;
  /** Task #2447 — Canonical selection status set by selectCanonicalPhaseResult. Separate from eligibility. */
  canonicalStatus?: PhaseAttemptTerminalStatus | null;
  /** Task #2447 — Duplicate or late completion reason set by selectCanonicalPhaseResult. */
  duplicateOrLateReason?: string | null;
}

/**
 * Task #2447 — version stamp for phase_candidate_newest_run_selected audit
 * events. Bump when the selection rule itself changes.
 */
export const PHASE_CANONICAL_SELECTOR_VERSION = "2447.2";

/**
 * Task #2447 — 7-case lineage-based canonical phase result selector.
 *
 * Given all phase-passed candidates for a SINGLE phaseId, returns exactly one
 * canonical result plus a list of rejected candidates annotated with their
 * rejection reason.  Lineage identity (phaseAttemptId, executionRunId,
 * supersedesAttemptId) is the primary discriminator; temporal sort is the
 * legacy fallback when identity is absent.
 *
 * Eligibility precedence (Task #2447 remediation): when the group contains a
 * mix of synthesis-eligible and ineligible candidates, ineligible candidates
 * are removed BEFORE run/lineage resolution. This preserves the production
 * rule already encoded by selectLatestEligiblePhaseCandidate — a newer
 * ineligible artifact (timeout, provider error, sentinel text) must never
 * displace an older eligible one. When NO candidate is eligible, the full
 * group is resolved as before so downstream coverage still records the
 * rejection.
 *
 * Cases handled (in resolution order):
 *   1. Single candidate              → canonical immediately.
 *   2. Failed + authorized retry     → supersession chain resolves to retry.
 *   3. Authorized correction         → explicit supersedesAttemptId chain.
 *   4. Same phaseAttemptId, two rows → duplicate_completion; keep highest id.
 *   5. Multi-success, no supersession→ ambiguous; emit anomaly; temporal fallback.
 *   6. Different executionRunId      → select from most-recent eligible run.
 *   7. Continuations (single attempt)→ handled by case 1/4 (one phase_passed row).
 *
 * Observability: every multi-candidate resolution that involved cross-run
 * competition (cache-hit + live, session re-runs) or dropped an ineligible
 * competing candidate emits `phase_candidate_newest_run_selected` with all
 * candidate identities, eligibility states, and the selected result. Ordinary
 * single-candidate phases never emit it.
 *
 * @param candidates  All PhaseCandidateMetadata for one phaseId.
 * @param sessionId   Used for log context only.
 * @param emitAudit   Optional sync callback for anomaly audit events.
 */
export function selectCanonicalPhaseResult(
  candidates: PhaseCandidateMetadata[],
  sessionId?: number,
  emitAudit?: (action: string, details: Record<string, unknown>) => void,
): { canonical: PhaseCandidateMetadata; rejected: PhaseCandidateMetadata[] } {
  if (candidates.length === 0) {
    throw new Error("selectCanonicalPhaseResult: empty candidates array");
  }
  // Case 1: trivially canonical
  if (candidates.length === 1) {
    return {
      canonical: { ...candidates[0], canonicalStatus: "canonical" },
      rejected: [],
    };
  }

  const ctx = sessionId != null ? `[Session ${sessionId}]` : "[unknown session]";
  const phaseId = candidates[0]?.phaseId ?? "unknown";

  function tsOf(c: PhaseCandidateMetadata): number {
    return new Date(c.createdAt).getTime();
  }

  // ── Eligibility precedence (before run/lineage resolution) ───────────────
  // A newer ineligible candidate must never displace an older eligible one.
  const eligibilityById = new Map<number, boolean>();
  for (const c of candidates) {
    eligibilityById.set(c.auditLogId, isPhaseArtifactSynthesisEligible(c).eligible);
  }
  const eligiblePool = candidates.filter(c => eligibilityById.get(c.auditLogId) === true);
  const ineligibleRejected: PhaseCandidateMetadata[] = [];
  let workingSet: PhaseCandidateMetadata[] = candidates;
  if (eligiblePool.length > 0 && eligiblePool.length < candidates.length) {
    workingSet = eligiblePool;
    for (const c of candidates) {
      if (eligibilityById.get(c.auditLogId) !== true) {
        ineligibleRejected.push({
          ...c,
          canonicalStatus: "superseded" as PhaseAttemptTerminalStatus,
          duplicateOrLateReason: "ineligible_competing_candidate",
        });
      }
    }
  }

  // Task #2447 remediation — Case 6 (newest-run-wins) is the production-active
  // path: cache-hit + live execution and session re-runs each mint their own
  // executionRunId. Emit a structured selection event whenever this group had
  // competing candidates across runs, or an ineligible competitor was dropped.
  const distinctRunKeys = new Set(candidates.map(c => c.executionRunId ?? "__legacy__"));
  const hadCrossRunCompetition = distinctRunKeys.size > 1;
  const finish = (
    canonical: PhaseCandidateMetadata,
    rejected: PhaseCandidateMetadata[],
  ): { canonical: PhaseCandidateMetadata; rejected: PhaseCandidateMetadata[] } => {
    if (hadCrossRunCompetition || ineligibleRejected.length > 0) {
      emitAudit?.("phase_candidate_newest_run_selected", {
        sessionId: sessionId ?? null,
        phaseId,
        candidateAuditLogIds: candidates.map(c => c.auditLogId),
        candidateExecutionRunIds: candidates.map(c => c.executionRunId ?? null),
        candidateCreatedAts: candidates.map(c => new Date(c.createdAt).toISOString()),
        candidateEligibility: candidates.map(c => eligibilityById.get(c.auditLogId) === true),
        selectedAuditLogId: canonical.auditLogId,
        selectedExecutionRunId: canonical.executionRunId ?? null,
        selectionReason: "newest_eligible_execution_run",
        selectorVersion: PHASE_CANONICAL_SELECTOR_VERSION,
      });
    }
    return { canonical, rejected };
  };

  if (workingSet.length === 1) {
    return finish(
      { ...workingSet[0], canonicalStatus: "canonical" },
      ineligibleRejected,
    );
  }

  // ── Case 6: Group by executionRunId; keep only most-recent run ───────────
  const crossRunRejected: PhaseCandidateMetadata[] = [];
  let activeCandidates: PhaseCandidateMetadata[];
  {
    const runGroups = new Map<string | null, PhaseCandidateMetadata[]>();
    for (const c of workingSet) {
      const key = c.executionRunId ?? null;
      if (!runGroups.has(key)) runGroups.set(key, []);
      runGroups.get(key)!.push(c);
    }
    const identifiedRuns = [...runGroups.entries()].filter(([k]) => k !== null) as [string, PhaseCandidateMetadata[]][];
    const legacyRun = runGroups.get(null) ?? [];

    if (identifiedRuns.length === 0) {
      // All legacy (no executionRunId) — treat as one group
      activeCandidates = legacyRun;
    } else if (identifiedRuns.length === 1) {
      // One identified run; legacy candidates are cross-run artefacts
      activeCandidates = identifiedRuns[0][1];
      crossRunRejected.push(...legacyRun.map(c => ({
        ...c, canonicalStatus: "superseded" as PhaseAttemptTerminalStatus,
        duplicateOrLateReason: "cross_run_rejected:legacy",
      })));
    } else {
      // Multiple identified runs → keep the run whose latest candidate is newest
      let bestRun: PhaseCandidateMetadata[] = identifiedRuns[0][1];
      let bestTs = Math.max(...bestRun.map(tsOf));
      let bestRunId = identifiedRuns[0][0];
      for (const [runId, rc] of identifiedRuns.slice(1)) {
        const maxTs = Math.max(...rc.map(tsOf));
        if (maxTs > bestTs) { bestTs = maxTs; bestRun = rc; bestRunId = runId; }
      }
      activeCandidates = bestRun;
      for (const [runId, rc] of identifiedRuns) {
        if (runId !== bestRunId) {
          crossRunRejected.push(...rc.map(c => ({
            ...c, canonicalStatus: "superseded" as PhaseAttemptTerminalStatus,
            duplicateOrLateReason: `cross_run_rejected:run=${runId}`,
          })));
        }
      }
      crossRunRejected.push(...legacyRun.map(c => ({
        ...c, canonicalStatus: "superseded" as PhaseAttemptTerminalStatus,
        duplicateOrLateReason: "cross_run_rejected:legacy",
      })));
    }
  }

  // ── Case 4: Deduplicate by phaseAttemptId (duplicate completion callback) ─
  const duplicateRejected: PhaseCandidateMetadata[] = [];
  const dedupedByAttempt: PhaseCandidateMetadata[] = [];
  {
    const attemptGroups = new Map<string | null, PhaseCandidateMetadata[]>();
    for (const c of activeCandidates) {
      const key = c.phaseAttemptId ?? null;
      if (!attemptGroups.has(key)) attemptGroups.set(key, []);
      attemptGroups.get(key)!.push(c);
    }
    for (const [attemptId, group] of attemptGroups.entries()) {
      if (group.length > 1 && attemptId !== null) {
        // Case 4: duplicate completion — keep highest auditLogId (most recent write)
        const sortedGroup = [...group].sort((a, b) => b.auditLogId - a.auditLogId);
        dedupedByAttempt.push(sortedGroup[0]);
        for (const dup of sortedGroup.slice(1)) {
          duplicateRejected.push({
            ...dup,
            canonicalStatus: "duplicate_completion",
            duplicateOrLateReason: `duplicate_callback:attemptId=${attemptId}`,
          });
        }
        emitAudit?.("phase_attempt_duplicate_completion", {
          phaseId,
          phaseAttemptId: attemptId,
          keptAuditLogId: sortedGroup[0].auditLogId,
          duplicateAuditLogIds: sortedGroup.slice(1).map(d => d.auditLogId),
        });
      } else {
        dedupedByAttempt.push(...group);
      }
    }
  }

  if (dedupedByAttempt.length === 1) {
    return finish(
      { ...dedupedByAttempt[0], canonicalStatus: "canonical" },
      [...ineligibleRejected, ...crossRunRejected, ...duplicateRejected],
    );
  }

  // ── Cases 2+3: Supersession chain resolution ─────────────────────────────
  const supersededIds = new Set(
    dedupedByAttempt
      .filter(c => c.supersedesAttemptId != null)
      .map(c => c.supersedesAttemptId!),
  );
  if (supersededIds.size > 0) {
    // Terminal = has a phaseAttemptId and is NOT itself listed as superseded
    const terminals = dedupedByAttempt.filter(
      c => c.phaseAttemptId != null && !supersededIds.has(c.phaseAttemptId),
    );
    if (terminals.length === 1) {
      const canonical = { ...terminals[0], canonicalStatus: "canonical" as PhaseAttemptTerminalStatus };
      const supersededRejected = dedupedByAttempt
        .filter(c => c !== terminals[0])
        .map(c => ({
          ...c,
          canonicalStatus: "superseded" as PhaseAttemptTerminalStatus,
          duplicateOrLateReason: `superseded_by:${terminals[0].phaseAttemptId ?? "terminal"}`,
        }));
      // Task #2447 — emit late-completion rejection event for each superseded candidate.
      // These are attempts that arrived (or were recorded) after explicit supersession,
      // meaning their phase_passed completion is a "late" delivery that must not enter synthesis.
      for (const sup of supersededRejected) {
        emitAudit?.("phase_attempt_late_completion_rejected", {
          phaseId,
          phaseAttemptId: sup.phaseAttemptId,
          canonicalAttemptId: canonical.phaseAttemptId,
          auditLogId: sup.auditLogId,
          reason: "superseded_by_explicit_lineage",
        });
      }
      const allRejected = [...ineligibleRejected, ...crossRunRejected, ...duplicateRejected, ...supersededRejected];
      console.warn(
        `[PHASE-ARTIFACT] ${ctx} selectCanonicalPhaseResult: phaseId=${phaseId} — ` +
        `supersession chain resolved; canonical attemptId=${canonical.phaseAttemptId ?? "n/a"}; ` +
        `rejected ${allRejected.length}`,
      );
      return finish(canonical, allRejected);
    }
  }

  // ── Case 5: Multiple success without clear supersession — AMBIGUOUS ───────
  const sortedFallback = [...dedupedByAttempt].sort((a, b) => {
    const aOrd = a.attemptOrdinal ?? 0;
    const bOrd = b.attemptOrdinal ?? 0;
    if (bOrd !== aOrd) return bOrd - aOrd;
    const tsDiff = tsOf(b) - tsOf(a);
    if (tsDiff !== 0) return tsDiff;
    return b.auditLogId - a.auditLogId;
  });

  const distinctAttemptIds = [
    ...new Set(
      dedupedByAttempt.map(c => c.phaseAttemptId).filter((id): id is string => id != null),
    ),
  ];
  const isAmbiguous = distinctAttemptIds.length > 1;

  if (isAmbiguous) {
    console.warn(
      `[PHASE-ARTIFACT] ${ctx} selectCanonicalPhaseResult: phaseId=${phaseId} — AMBIGUOUS: ` +
      `multiple successful attempt IDs without supersession chain. ` +
      `AttemptIds: [${distinctAttemptIds.join(", ")}]. Temporal fallback applied.`,
    );
    emitAudit?.("phase_attempt_ambiguous_selection", {
      phaseId,
      attemptIds: distinctAttemptIds,
      selectedAuditLogId: sortedFallback[0].auditLogId,
      note: "temporal_fallback_no_supersession_chain",
    });
  } else {
    console.warn(
      `[PHASE-ARTIFACT] ${ctx} selectCanonicalPhaseResult: phaseId=${phaseId} — ` +
      `selected by temporal sort (no identity); rejected ${sortedFallback.length - 1}.`,
    );
  }

  const canonical = {
    ...sortedFallback[0],
    canonicalStatus: (isAmbiguous ? "ambiguous" : "canonical") as PhaseAttemptTerminalStatus,
  };
  const ambiguousRejected = sortedFallback.slice(1).map(c => ({
    ...c,
    canonicalStatus: (isAmbiguous ? "ambiguous" : "canonical") as PhaseAttemptTerminalStatus,
    duplicateOrLateReason: isAmbiguous ? "ambiguous_multi_success_temporal_fallback" : undefined,
  }));

  return finish(
    canonical,
    [...ineligibleRejected, ...crossRunRejected, ...duplicateRejected, ...ambiguousRejected],
  );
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
 * Extract phase_passed candidates from raw audit logs, enriching with all
 * validity metadata from details. Preserves chronological ordering (createdAt,
 * then audit-log id) and does NOT deduplicate — every phase_passed row is
 * returned.
 *
 * This is the pure extraction layer. It replaces the bare
 * `.filter(l => l.action === "phase_passed" && l.output)` pattern and enriches
 * each entry with the metadata the gate needs.
 *
 * Task #2447 — callers split into two contracts:
 *   - Callers needing the FULL chronological history (e.g.
 *     selectLatestEligiblePhaseCandidate, which walks backward and may fall
 *     back to an older-eligible attempt when the newest is ineligible) use this
 *     function directly, so per-phaseId dedup never changes their behaviour.
 *   - Callers needing exactly one canonical result per phaseId use
 *     collectPhasePassedCandidates, which layers selectCanonicalPhaseResult on
 *     top of this extraction.
 */
export function extractPhasePassedCandidates(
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
        // Task #2447 — attempt identity extracted from phase_passed audit details
        phaseAttemptId: (d.phaseAttemptId as string | null) ?? null,
        executionRunId: (d.executionRunId as string | null) ?? null,
        attemptOrdinal: (d.attemptOrdinal as number | null) ?? null,
        supersedesAttemptId: (d.supersedesAttemptId as string | null) ?? null,
      };
    });
}

/**
 * Extract phase_passed candidates and reduce to EXACTLY ONE canonical result
 * per phaseId via selectCanonicalPhaseResult (all 7 lineage cases). Duplicate,
 * superseded, cross-run, and ambiguous-rejected candidates are excluded here;
 * emitAudit fires structured events for anomalies.
 *
 * Task #2447 — the canonical array is re-sorted chronologically (createdAt,
 * then auditLogId) before return. Per-phaseId grouping (Map iteration) would
 * otherwise yield first-occurrence order, and downstream consumers that assume
 * creation-time ordering must remain deterministic.
 */
export function collectPhasePassedCandidates(
  synthLogs: PhasePassedAuditLog[],
  sessionId?: number,
  emitAudit?: (action: string, details: Record<string, unknown>) => void,
): PhaseCandidateMetadata[] {
  const raw = extractPhasePassedCandidates(synthLogs);

  // Task #2447 — Per-phaseId canonical selection: only the canonical result per
  // phaseId enters synthesis. Duplicate, superseded, cross-run, and ambiguous-
  // rejected candidates are excluded here. selectCanonicalPhaseResult handles
  // all 7 lineage cases; emitAudit fires structured events for anomalies.
  const groups = new Map<string, PhaseCandidateMetadata[]>();
  for (const c of raw) {
    if (!groups.has(c.phaseId)) groups.set(c.phaseId, []);
    groups.get(c.phaseId)!.push(c);
  }
  const canonical: PhaseCandidateMetadata[] = [];
  for (const [, group] of groups) {
    const result = selectCanonicalPhaseResult(group, sessionId, emitAudit);
    canonical.push(result.canonical);
  }
  // Restore chronological ordering lost by per-phaseId Map grouping so callers
  // that assume creation-time order (synthesis assembly) stay deterministic.
  canonical.sort((a, b) => {
    const byCreatedAt = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    return byCreatedAt !== 0 ? byCreatedAt : a.auditLogId - b.auditLogId;
  });
  return canonical;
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
  emitAudit?: (action: string, details: Record<string, unknown>) => void,
): PhaseCandidateMetadata | null {
  const allowed = allowedPhaseIds && allowedPhaseIds.length > 0
    ? new Set(allowedPhaseIds)
    : null;
  // Task #2447 remediation — this selector must see the FULL chronological
  // phase_passed history (not the per-phaseId deduped canonical list), because
  // its production rule walks backward and falls back to an older eligible
  // artifact when the newest is ineligible. Deduping first would discard that
  // fallback and change published output.
  const candidates = extractPhasePassedCandidates(logs).filter(candidate =>
    allowed === null || allowed.has(candidate.phaseId),
  );

  // Task #2459 — Case 6 observability: collect all eligible candidates before
  // returning the newest so we can detect same-phase duplicate resolution and
  // emit a structured audit event. The selection result is identical to the
  // original backward-walk: eligibleCandidates is sorted oldest-to-newest
  // (inherited from extractPhasePassedCandidates), so the last element is newest.
  const eligibleCandidates = candidates.filter(
    c => isPhaseArtifactSynthesisEligible(c).eligible,
  );
  if (eligibleCandidates.length === 0) return null;

  const selected = eligibleCandidates[eligibleCandidates.length - 1];

  // Case 6 audit event: emit only when the selected phaseId has multiple
  // eligible candidates — i.e. a session rerun produced a second eligible
  // artifact for the same phase and newest-run-wins was applied within that
  // phase. Multi-phase eligible sets with no per-phase duplicates do not emit.
  const samePhaseEligible = eligibleCandidates.filter(c => c.phaseId === selected.phaseId);
  if (samePhaseEligible.length > 1) {
    emitAudit?.("phase_candidate_newest_run_selected", {
      phaseId: selected.phaseId,
      candidateCount: samePhaseEligible.length,
      selectedCandidateId: selected.auditLogId,
      selectedRunId: selected.executionRunId ?? null,
      selectedTimestamp: new Date(selected.createdAt).toISOString(),
      allCandidateIds: samePhaseEligible.map(c => c.auditLogId),
      selectorVersion: PHASE_CANONICAL_SELECTOR_VERSION,
    });
  }

  return selected;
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
