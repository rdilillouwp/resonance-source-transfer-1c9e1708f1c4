/**
 * Task #2447 — Phase-attempt identity and canonical result selection.
 *
 * 13 regression tests for the exact cases named in the task spec:
 *   1.  Duplicate callback (same phaseAttemptId, two events)
 *   2.  Duplicate phase_passed (same phaseAttemptId, two DB rows)
 *   3.  Failed then successful retry
 *   4.  Timeout then successful retry
 *   5.  Authorized correction retry
 *   6.  Unauthorized second success
 *   7.  Late completion
 *   8.  Continuation
 *   9.  Multiple continuations
 *   10. Same phase in two execution runs
 *   11. Concurrent completion race
 *   12. Superseded warm-start artifact
 *   13. Exactly one canonical synthesis candidate (per phaseId)
 */
import { describe, it, expect, vi } from "vitest";
import {
  selectCanonicalPhaseResult,
  collectPhasePassedCandidates,
  selectLatestEligiblePhaseCandidate,
  PHASE_CANONICAL_SELECTOR_VERSION,
  type PhaseCandidateMetadata,
  type PhasePassedAuditLog,
} from "../../server/lib/runtime/phase-artifact-validity";

// Output long/clean enough to pass the artifact validity gate (≥100 chars,
// no sentinels). Candidates built with the default short "output-<id>" text
// are INELIGIBLE (OUTPUT_TOO_SHORT), which the original 13 cases rely on to
// exercise pure lineage resolution (all-ineligible groups keep full-pool
// behavior).
const ELIGIBLE_OUTPUT =
  "This phase produced a substantive analytical artifact with clear reasoning, " +
  "specific evidence, and a well-formed conclusion that satisfies the validity gate.";

// ─── Shared helpers ───────────────────────────────────────────────────────────

function makeCand(
  auditLogId: number,
  phaseId: string,
  opts: {
    phaseAttemptId?: string | null;
    executionRunId?: string | null;
    attemptOrdinal?: number | null;
    supersedesAttemptId?: string | null;
    createdAt?: Date | string;
    reusedFromCache?: boolean;
    output?: string;
  } = {},
): PhaseCandidateMetadata {
  return {
    auditLogId,
    phaseId,
    output: opts.output ?? `output-${auditLogId}`,
    action: "phase_passed",
    createdAt: opts.createdAt ?? new Date(`2024-01-01T00:00:0${auditLogId % 10}.000Z`),
    phaseAttemptId: opts.phaseAttemptId ?? null,
    executionRunId: opts.executionRunId ?? null,
    attemptOrdinal: opts.attemptOrdinal ?? null,
    supersedesAttemptId: opts.supersedesAttemptId ?? null,
  };
}

function makeLog(
  id: number,
  phaseId: string,
  opts: {
    phaseAttemptId?: string | null;
    executionRunId?: string | null;
    attemptOrdinal?: number | null;
    supersedesAttemptId?: string | null;
    createdAt?: Date | string;
    reusedFromCache?: boolean;
    output?: string;
  } = {},
): PhasePassedAuditLog {
  return {
    id,
    action: "phase_passed",
    output: opts.output ?? `output-${id}`,
    createdAt: opts.createdAt ?? new Date(`2024-01-01T00:00:0${id % 10}.000Z`),
    details: {
      phaseId,
      phaseAttemptId: opts.phaseAttemptId ?? null,
      executionRunId: opts.executionRunId ?? null,
      attemptOrdinal: opts.attemptOrdinal ?? null,
      supersedesAttemptId: opts.supersedesAttemptId ?? null,
      reusedFromCache: opts.reusedFromCache ?? false,
    },
  };
}

// ─── 13 required test cases ────────────────────────────────────────────────────

describe("Task #2447 — 13 required regression cases", () => {

  // ── Case 1: Duplicate callback ─────────────────────────────────────────────
  // Same phaseAttemptId fires twice (network retry, duplicate webhook).
  // Selector must emit phase_attempt_duplicate_completion and keep one result.
  it("T1: duplicate callback — emitAudit fires phase_attempt_duplicate_completion", () => {
    const audit = vi.fn();
    const first  = makeCand(10, "phase_1", { phaseAttemptId: "dup-uuid", executionRunId: "run-A" });
    const second = makeCand(11, "phase_1", { phaseAttemptId: "dup-uuid", executionRunId: "run-A" });

    const { canonical, rejected } = selectCanonicalPhaseResult([first, second], 42, audit);

    expect(audit).toHaveBeenCalledWith(
      "phase_attempt_duplicate_completion",
      expect.objectContaining({
        phaseAttemptId: "dup-uuid",
        keptAuditLogId: 11,
        duplicateAuditLogIds: [10],
      }),
    );
    expect(canonical.auditLogId).toBe(11);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].canonicalStatus).toBe("duplicate_completion");
  });

  // ── Case 2: Duplicate phase_passed ────────────────────────────────────────
  // Two DB rows share the same phaseAttemptId; lower auditLogId is rejected.
  it("T2: duplicate phase_passed — lower auditLogId rejected", () => {
    const older = makeCand(20, "phase_2", { phaseAttemptId: "same-id", executionRunId: "run-B" });
    const newer = makeCand(21, "phase_2", { phaseAttemptId: "same-id", executionRunId: "run-B" });

    const { canonical, rejected } = selectCanonicalPhaseResult([older, newer], 42);

    expect(canonical.auditLogId).toBe(21);
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].auditLogId).toBe(20);
    expect(rejected[0].duplicateOrLateReason).toContain("duplicate_callback:attemptId=same-id");
  });

  // ── Case 3: Failed then successful retry ──────────────────────────────────
  // Original attempt was degraded/failed; retry has supersedesAttemptId → retry canonical.
  it("T3: failed-then-retry — retry with supersedesAttemptId is canonical", () => {
    const failedAttempt = makeCand(30, "phase_3", {
      phaseAttemptId: "uuid-fail", executionRunId: "run-C", attemptOrdinal: 1,
    });
    const retryAttempt = makeCand(31, "phase_3", {
      phaseAttemptId: "uuid-retry", executionRunId: "run-C", attemptOrdinal: 2,
      supersedesAttemptId: "uuid-fail",
    });

    const { canonical, rejected } = selectCanonicalPhaseResult([failedAttempt, retryAttempt], 42);

    expect(canonical.phaseAttemptId).toBe("uuid-retry");
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].phaseAttemptId).toBe("uuid-fail");
    expect(rejected[0].canonicalStatus).toBe("superseded");
  });

  // ── Case 4: Timeout then successful retry ─────────────────────────────────
  // Timed-out attempt wrote a phase_passed (e.g. with sentinel output);
  // retry supersedes it → retry is canonical.
  it("T4: timeout-then-retry — superseding retry is canonical, timeout rejected", () => {
    const timedOut = makeCand(40, "phase_4", {
      phaseAttemptId: "uuid-timeout", executionRunId: "run-D", attemptOrdinal: 1,
      createdAt: new Date("2024-01-01T10:00:00.000Z"),
    });
    const successfulRetry = makeCand(41, "phase_4", {
      phaseAttemptId: "uuid-good", executionRunId: "run-D", attemptOrdinal: 2,
      supersedesAttemptId: "uuid-timeout",
      createdAt: new Date("2024-01-01T10:01:00.000Z"),
    });

    const { canonical, rejected } = selectCanonicalPhaseResult([timedOut, successfulRetry], 42);

    expect(canonical.phaseAttemptId).toBe("uuid-good");
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected[0].phaseAttemptId).toBe("uuid-timeout");
    expect(rejected[0].canonicalStatus).toBe("superseded");
    expect(rejected[0].duplicateOrLateReason).toContain("superseded_by:uuid-good");
  });

  // ── Case 5: Authorized correction retry ───────────────────────────────────
  // Explicit supersedesAttemptId chain: correction is terminal → canonical.
  it("T5: authorized correction retry — correction with supersedesAttemptId is canonical", () => {
    const original = makeCand(50, "phase_5", {
      phaseAttemptId: "uuid-orig", executionRunId: "run-E", attemptOrdinal: 1,
    });
    const correction = makeCand(51, "phase_5", {
      phaseAttemptId: "uuid-corr", executionRunId: "run-E", attemptOrdinal: 2,
      supersedesAttemptId: "uuid-orig",
    });

    const { canonical, rejected } = selectCanonicalPhaseResult([original, correction], 42);

    expect(canonical.phaseAttemptId).toBe("uuid-corr");
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].phaseAttemptId).toBe("uuid-orig");
    expect(rejected[0].canonicalStatus).toBe("superseded");
  });

  // ── Case 6: Unauthorized second success ───────────────────────────────────
  // Two distinct phaseAttemptIds succeed with no supersession chain → ambiguous;
  // emitAudit fires phase_attempt_ambiguous_selection; temporal fallback applied.
  it("T6: unauthorized second success — emitAudit fires ambiguous_selection, temporal fallback", () => {
    const audit = vi.fn();
    const first  = makeCand(60, "phase_6", {
      phaseAttemptId: "uuid-F1", executionRunId: "run-F",
      createdAt: new Date("2024-01-01T11:00:00.000Z"),
    });
    const second = makeCand(61, "phase_6", {
      phaseAttemptId: "uuid-F2", executionRunId: "run-F",
      createdAt: new Date("2024-01-01T11:00:01.000Z"),
    });

    const { canonical, rejected } = selectCanonicalPhaseResult([first, second], 42, audit);

    expect(audit).toHaveBeenCalledWith(
      "phase_attempt_ambiguous_selection",
      expect.objectContaining({ phaseId: "phase_6" }),
    );
    expect(canonical.auditLogId).toBe(61);
    expect(canonical.canonicalStatus).toBe("ambiguous");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].canonicalStatus).toBe("ambiguous");
  });

  // ── Case 7: Late completion ───────────────────────────────────────────────
  // A superseded attempt's phase_passed arrives "late" (after the canonical is
  // already established). Selector must emit phase_attempt_late_completion_rejected
  // for each such superseded candidate.
  it("T7: late completion — emitAudit fires phase_attempt_late_completion_rejected", () => {
    const audit = vi.fn();
    const lateAttempt = makeCand(70, "phase_7", {
      phaseAttemptId: "uuid-late", executionRunId: "run-G", attemptOrdinal: 1,
    });
    const canonicalAttempt = makeCand(71, "phase_7", {
      phaseAttemptId: "uuid-canon", executionRunId: "run-G", attemptOrdinal: 2,
      supersedesAttemptId: "uuid-late",
    });

    selectCanonicalPhaseResult([lateAttempt, canonicalAttempt], 42, audit);

    expect(audit).toHaveBeenCalledWith(
      "phase_attempt_late_completion_rejected",
      expect.objectContaining({
        phaseId: "phase_7",
        phaseAttemptId: "uuid-late",
        canonicalAttemptId: "uuid-canon",
        reason: "superseded_by_explicit_lineage",
      }),
    );
  });

  // ── Case 8: Continuation ─────────────────────────────────────────────────
  // A continuation uses the same phaseAttemptId as the originating attempt.
  // Only one phase_passed row exists per attempt → trivially canonical (Case 1).
  it("T8: continuation — single phase_passed for continuing attempt is trivially canonical", () => {
    const continuedAttempt = makeCand(80, "phase_8", {
      phaseAttemptId: "uuid-cont-H", executionRunId: "run-H", attemptOrdinal: 1,
    });

    const { canonical, rejected } = selectCanonicalPhaseResult([continuedAttempt], 42);

    expect(canonical.phaseAttemptId).toBe("uuid-cont-H");
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(0);
  });

  // ── Case 9: Multiple continuations ───────────────────────────────────────
  // Multiple phases, each with a single continuation candidate.
  // collectPhasePassedCandidates must return exactly one canonical per phaseId.
  it("T9: multiple continuations — each continued phase has exactly one canonical result", () => {
    const logs = [
      makeLog(90, "phase_9a",  { phaseAttemptId: "uuid-H1", executionRunId: "run-H" }),
      makeLog(91, "phase_9b",  { phaseAttemptId: "uuid-H2", executionRunId: "run-H" }),
      makeLog(92, "phase_9c",  { phaseAttemptId: "uuid-H3", executionRunId: "run-H" }),
    ];

    const candidates = collectPhasePassedCandidates(logs);

    expect(candidates).toHaveLength(3);
    const phaseIds = candidates.map(c => c.phaseId).sort();
    expect(phaseIds).toEqual(["phase_9a", "phase_9b", "phase_9c"]);
  });

  // ── Case 10: Same phase in two execution runs ─────────────────────────────
  // Two candidates for the same phaseId with different executionRunIds.
  // Most-recent run wins; old run is rejected as cross_run.
  it("T10: same phase in two execution runs — newest run canonical, old run rejected", () => {
    const audit = vi.fn();
    const oldRun = makeCand(100, "phase_10", {
      phaseAttemptId: "uuid-run1", executionRunId: "run-OLD",
      createdAt: new Date("2024-01-01T08:00:00.000Z"),
    });
    const newRun = makeCand(101, "phase_10", {
      phaseAttemptId: "uuid-run2", executionRunId: "run-NEW",
      createdAt: new Date("2024-01-01T09:00:00.000Z"),
    });

    const { canonical, rejected } = selectCanonicalPhaseResult([oldRun, newRun], 42, audit);

    expect(canonical.executionRunId).toBe("run-NEW");
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].executionRunId).toBe("run-OLD");
    expect(rejected[0].canonicalStatus).toBe("superseded");
    expect(rejected[0].duplicateOrLateReason).toContain("cross_run_rejected:run=run-OLD");
    // Task #2447 — cross-run resolution is the production-active path and must
    // be observable via the structured selection event.
    expect(audit).toHaveBeenCalledWith(
      "phase_candidate_newest_run_selected",
      expect.objectContaining({
        sessionId: 42,
        phaseId: "phase_10",
        candidateAuditLogIds: [100, 101],
        candidateExecutionRunIds: ["run-OLD", "run-NEW"],
        selectedAuditLogId: 101,
        selectedExecutionRunId: "run-NEW",
        selectionReason: "newest_eligible_execution_run",
        selectorVersion: PHASE_CANONICAL_SELECTOR_VERSION,
      }),
    );
  });

  // ── Case 11: Concurrent completion race ──────────────────────────────────
  // Two threads write phase_passed for the same phaseAttemptId concurrently.
  // Selector deduplicates by phaseAttemptId → highest auditLogId wins.
  it("T11: concurrent completion race — highest auditLogId wins for same phaseAttemptId", () => {
    const raceA = makeCand(110, "phase_11", {
      phaseAttemptId: "uuid-race", executionRunId: "run-I", attemptOrdinal: 1,
      createdAt: new Date("2024-01-01T12:00:00.000Z"),
    });
    const raceB = makeCand(111, "phase_11", {
      phaseAttemptId: "uuid-race", executionRunId: "run-I", attemptOrdinal: 1,
      createdAt: new Date("2024-01-01T12:00:00.000Z"),
    });

    const { canonical, rejected } = selectCanonicalPhaseResult([raceA, raceB], 42);

    expect(canonical.auditLogId).toBe(111);
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].auditLogId).toBe(110);
    expect(rejected[0].canonicalStatus).toBe("duplicate_completion");
  });

  // ── Case 12: Superseded warm-start artifact ───────────────────────────────
  // A cache-hit (reusedFromCache) phase_passed was the original attempt;
  // a live retry with supersedesAttemptId overwrites it. Retry is canonical.
  it("T12: superseded warm-start artifact — live retry supersedes cache-hit candidate", () => {
    const warmStart = makeCand(120, "phase_12", {
      phaseAttemptId: "uuid-warm", executionRunId: "run-J", attemptOrdinal: 1,
    });
    const liveRetry = makeCand(121, "phase_12", {
      phaseAttemptId: "uuid-live", executionRunId: "run-J", attemptOrdinal: 2,
      supersedesAttemptId: "uuid-warm",
    });

    const { canonical, rejected } = selectCanonicalPhaseResult([warmStart, liveRetry], 42);

    expect(canonical.phaseAttemptId).toBe("uuid-live");
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].phaseAttemptId).toBe("uuid-warm");
    expect(rejected[0].canonicalStatus).toBe("superseded");
    expect(rejected[0].duplicateOrLateReason).toContain("superseded_by:uuid-live");
  });

  // ── Case 13: Exactly one canonical synthesis candidate per phaseId ────────
  // collectPhasePassedCandidates with multiple phases, some having 2 candidates,
  // must return EXACTLY one canonical candidate per phaseId.
  it("T13: exactly one canonical synthesis candidate per phaseId via collectPhasePassedCandidates", () => {
    const logs: PhasePassedAuditLog[] = [
      // phase_13a: two candidates with same phaseAttemptId → deduplicated to 1
      makeLog(130, "phase_13a", {
        phaseAttemptId: "uuid-13a", executionRunId: "run-K",
        createdAt: new Date("2024-01-01T10:00:00.000Z"),
      }),
      makeLog(131, "phase_13a", {
        phaseAttemptId: "uuid-13a", executionRunId: "run-K",
        createdAt: new Date("2024-01-01T10:00:01.000Z"),
      }),
      // phase_13b: supersession chain → exactly 1 canonical
      makeLog(132, "phase_13b", {
        phaseAttemptId: "uuid-13b-orig", executionRunId: "run-K",
        createdAt: new Date("2024-01-01T10:01:00.000Z"),
      }),
      makeLog(133, "phase_13b", {
        phaseAttemptId: "uuid-13b-new", executionRunId: "run-K",
        supersedesAttemptId: "uuid-13b-orig",
        createdAt: new Date("2024-01-01T10:02:00.000Z"),
      }),
      // phase_13c: single candidate → canonical immediately
      makeLog(134, "phase_13c", {
        phaseAttemptId: "uuid-13c", executionRunId: "run-K",
        createdAt: new Date("2024-01-01T10:03:00.000Z"),
      }),
    ];

    const candidates = collectPhasePassedCandidates(logs);

    // Exactly one canonical per phaseId
    expect(candidates).toHaveLength(3);
    const byPhase = new Map(candidates.map(c => [c.phaseId, c]));
    expect(byPhase.has("phase_13a")).toBe(true);
    expect(byPhase.has("phase_13b")).toBe(true);
    expect(byPhase.has("phase_13c")).toBe(true);

    // phase_13a: highest auditLogId wins (131)
    expect(byPhase.get("phase_13a")!.auditLogId).toBe(131);
    // phase_13b: the superseding candidate wins
    expect(byPhase.get("phase_13b")!.phaseAttemptId).toBe("uuid-13b-new");
    // phase_13c: the single candidate is canonical
    expect(byPhase.get("phase_13c")!.phaseAttemptId).toBe("uuid-13c");
  });

});

// ─── Task #2447 remediation — directive regression cases ─────────────────────
// Required by the phase-result hardening directive:
//   1. older cache hit plus newer live result;
//   2. same phase from two session execution runs;
//   3. newer candidate is ineligible, older candidate remains eligible;
//   4. newest eligible candidate wins;
//   5. selected candidates retain deterministic synthesis ordering;
//   6. one candidate per phase reaches synthesis.
describe("Task #2447 remediation — selector eligibility precedence and Case 6 observability", () => {

  it("R1: older cache hit + newer live result — live (newest run) selected, event emitted", () => {
    const audit = vi.fn();
    const cacheHit = makeCand(200, "phase_r1", {
      phaseAttemptId: "uuid-cache", executionRunId: "run-cache",
      createdAt: new Date("2024-02-01T09:00:00.000Z"), output: ELIGIBLE_OUTPUT,
    });
    const live = makeCand(201, "phase_r1", {
      phaseAttemptId: "uuid-live", executionRunId: "run-live",
      createdAt: new Date("2024-02-01T10:00:00.000Z"), output: ELIGIBLE_OUTPUT,
    });

    const { canonical, rejected } = selectCanonicalPhaseResult([cacheHit, live], 42, audit);

    expect(canonical.auditLogId).toBe(201);
    expect(canonical.executionRunId).toBe("run-live");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].auditLogId).toBe(200);
    expect(audit).toHaveBeenCalledWith(
      "phase_candidate_newest_run_selected",
      expect.objectContaining({
        phaseId: "phase_r1",
        candidateEligibility: [true, true],
        selectedAuditLogId: 201,
        selectedExecutionRunId: "run-live",
        selectionReason: "newest_eligible_execution_run",
      }),
    );
  });

  it("R2: same phase from two session execution runs — newest run wins", () => {
    const runA = makeCand(210, "phase_r2", {
      phaseAttemptId: "uuid-a", executionRunId: "run-A",
      createdAt: new Date("2024-02-01T08:00:00.000Z"), output: ELIGIBLE_OUTPUT,
    });
    const runB = makeCand(211, "phase_r2", {
      phaseAttemptId: "uuid-b", executionRunId: "run-B",
      createdAt: new Date("2024-02-01T11:00:00.000Z"), output: ELIGIBLE_OUTPUT,
    });

    const { canonical, rejected } = selectCanonicalPhaseResult([runA, runB], 42);

    expect(canonical.executionRunId).toBe("run-B");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].executionRunId).toBe("run-A");
  });

  it("R3: newer candidate ineligible, older candidate eligible — older eligible wins", () => {
    const audit = vi.fn();
    const olderEligible = makeCand(220, "phase_r3", {
      phaseAttemptId: "uuid-old-good", executionRunId: "run-old",
      createdAt: new Date("2024-02-01T08:00:00.000Z"), output: ELIGIBLE_OUTPUT,
    });
    const newerIneligible = makeCand(221, "phase_r3", {
      phaseAttemptId: "uuid-new-bad", executionRunId: "run-new",
      createdAt: new Date("2024-02-01T12:00:00.000Z"),
      output: "[PHASE TIMED OUT] The provider did not return a completion before the deadline elapsed for this phase.",
    });

    const { canonical, rejected } = selectCanonicalPhaseResult(
      [olderEligible, newerIneligible], 42, audit,
    );

    expect(canonical.auditLogId).toBe(220);
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].auditLogId).toBe(221);
    expect(rejected[0].duplicateOrLateReason).toBe("ineligible_competing_candidate");
    expect(audit).toHaveBeenCalledWith(
      "phase_candidate_newest_run_selected",
      expect.objectContaining({
        phaseId: "phase_r3",
        candidateEligibility: [true, false],
        selectedAuditLogId: 220,
      }),
    );
  });

  it("R4: newest ELIGIBLE candidate wins across three runs (newest overall is ineligible)", () => {
    const oldEligible = makeCand(230, "phase_r4", {
      phaseAttemptId: "uuid-1", executionRunId: "run-1",
      createdAt: new Date("2024-02-01T08:00:00.000Z"), output: ELIGIBLE_OUTPUT,
    });
    const midEligible = makeCand(231, "phase_r4", {
      phaseAttemptId: "uuid-2", executionRunId: "run-2",
      createdAt: new Date("2024-02-01T09:00:00.000Z"), output: ELIGIBLE_OUTPUT,
    });
    const newestIneligible = makeCand(232, "phase_r4", {
      phaseAttemptId: "uuid-3", executionRunId: "run-3",
      createdAt: new Date("2024-02-01T10:00:00.000Z"),
      output: "[PHASE TIMED OUT] The provider did not return a completion before the deadline elapsed for this phase.",
    });

    const { canonical } = selectCanonicalPhaseResult(
      [oldEligible, midEligible, newestIneligible], 42,
    );

    expect(canonical.auditLogId).toBe(231);
    expect(canonical.executionRunId).toBe("run-2");
  });

  it("R5: selected candidates retain deterministic (chronological) synthesis ordering", () => {
    const logs: PhasePassedAuditLog[] = [
      // Deliberately supplied out of chronological order
      makeLog(242, "phase_c", {
        phaseAttemptId: "uuid-c", executionRunId: "run-X",
        createdAt: new Date("2024-02-01T10:03:00.000Z"), output: ELIGIBLE_OUTPUT,
      }),
      makeLog(240, "phase_a", {
        phaseAttemptId: "uuid-a", executionRunId: "run-X",
        createdAt: new Date("2024-02-01T10:01:00.000Z"), output: ELIGIBLE_OUTPUT,
      }),
      makeLog(241, "phase_b", {
        phaseAttemptId: "uuid-b", executionRunId: "run-X",
        createdAt: new Date("2024-02-01T10:02:00.000Z"), output: ELIGIBLE_OUTPUT,
      }),
    ];

    const candidates = collectPhasePassedCandidates(logs);

    expect(candidates.map(c => c.phaseId)).toEqual(["phase_a", "phase_b", "phase_c"]);
  });

  it("R6: exactly one candidate per phase reaches synthesis (multi-candidate groups)", () => {
    const logs: PhasePassedAuditLog[] = [
      makeLog(250, "phase_m1", {
        phaseAttemptId: "uuid-m1-cache", executionRunId: "run-cache",
        createdAt: new Date("2024-02-01T09:00:00.000Z"), output: ELIGIBLE_OUTPUT,
      }),
      makeLog(251, "phase_m1", {
        phaseAttemptId: "uuid-m1-live", executionRunId: "run-live",
        createdAt: new Date("2024-02-01T10:00:00.000Z"), output: ELIGIBLE_OUTPUT,
      }),
      makeLog(252, "phase_m2", {
        phaseAttemptId: "uuid-m2-old", executionRunId: "run-cache",
        createdAt: new Date("2024-02-01T09:30:00.000Z"), output: ELIGIBLE_OUTPUT,
      }),
      makeLog(253, "phase_m2", {
        phaseAttemptId: "uuid-m2-new", executionRunId: "run-live",
        createdAt: new Date("2024-02-01T10:30:00.000Z"), output: ELIGIBLE_OUTPUT,
      }),
    ];

    const candidates = collectPhasePassedCandidates(logs);

    expect(candidates).toHaveLength(2);
    const phaseIds = candidates.map(c => c.phaseId);
    expect(new Set(phaseIds).size).toBe(2);
    // Newest run won in both groups
    expect(candidates.find(c => c.phaseId === "phase_m1")!.auditLogId).toBe(251);
    expect(candidates.find(c => c.phaseId === "phase_m2")!.auditLogId).toBe(253);
  });

  it("R7: selectLatestEligiblePhaseCandidate walks back past a newer ineligible row to an older eligible one", () => {
    const logs: PhasePassedAuditLog[] = [
      makeLog(260, "phase_w", {
        phaseAttemptId: "uuid-w-good", executionRunId: "run-old",
        createdAt: new Date("2024-02-01T09:00:00.000Z"), output: ELIGIBLE_OUTPUT,
      }),
      makeLog(261, "phase_w", {
        phaseAttemptId: "uuid-w-bad", executionRunId: "run-new",
        createdAt: new Date("2024-02-01T11:00:00.000Z"),
        output: "[PHASE TIMED OUT] The provider did not return a completion before the deadline elapsed for this phase.",
      }),
    ];

    const selected = selectLatestEligiblePhaseCandidate(logs);

    expect(selected).not.toBeNull();
    expect(selected!.auditLogId).toBe(260);
    expect(selected!.phaseAttemptId).toBe("uuid-w-good");
  });

  it("R8: no phase_candidate_newest_run_selected event for ordinary single-candidate phases", () => {
    const audit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog(270, "phase_s1", {
        phaseAttemptId: "uuid-s1", executionRunId: "run-S",
        createdAt: new Date("2024-02-01T09:00:00.000Z"), output: ELIGIBLE_OUTPUT,
      }),
      makeLog(271, "phase_s2", {
        phaseAttemptId: "uuid-s2", executionRunId: "run-S",
        createdAt: new Date("2024-02-01T09:01:00.000Z"), output: ELIGIBLE_OUTPUT,
      }),
    ];

    collectPhasePassedCandidates(logs, 42, audit);

    expect(audit).not.toHaveBeenCalled();
  });

});
