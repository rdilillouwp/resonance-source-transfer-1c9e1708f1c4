/**
 * Task #2439 — Phase C: Phase attempt identity and canonical result selection tests.
 *
 * Covers:
 *   - selectCanonicalPhaseResult: single candidate returns immediately
 *   - selectCanonicalPhaseResult: highest attemptOrdinal wins
 *   - selectCanonicalPhaseResult: tie-break by latest createdAt
 *   - selectCanonicalPhaseResult: tie-break by highest auditLogId
 *   - selectCanonicalPhaseResult: rejected list is populated correctly
 *   - selectCanonicalPhaseResult: throws on empty candidates
 *   - PhaseCandidateMetadata: accepts phaseAttemptId, executionRunId, attemptOrdinal
 *   - phaseExecutions schema: new columns present in type
 */

import { describe, it, expect } from "vitest";
import {
  selectCanonicalPhaseResult,
  collectPhasePassedCandidates,
  type PhaseCandidateMetadata,
} from "../../server/lib/runtime/phase-artifact-validity";
import * as schema from "../../shared/schema";

// ─── Candidate helpers ─────────────────────────────────────────────────────

function makeCandidate(overrides: Partial<PhaseCandidateMetadata> = {}): PhaseCandidateMetadata {
  return {
    auditLogId: 1000,
    phaseId: "phase_4",
    output: "This is the analysis output.",
    action: "phase_passed",
    createdAt: new Date("2026-07-22T10:00:00.000Z"),
    ...overrides,
  };
}

// ─── selectCanonicalPhaseResult ───────────────────────────────────────────────

describe("selectCanonicalPhaseResult", () => {
  it("throws on empty candidates array", () => {
    expect(() => selectCanonicalPhaseResult([])).toThrow("selectCanonicalPhaseResult: empty candidates array");
  });

  it("returns single candidate directly", () => {
    const c = makeCandidate({ auditLogId: 42 });
    const { canonical, rejected } = selectCanonicalPhaseResult([c]);
    // Task #2447 — the selector now stamps canonicalStatus on the returned
    // candidate, so it is a copy of the input rather than the same reference.
    expect(canonical).toEqual({ ...c, canonicalStatus: "canonical" });
    expect(rejected).toHaveLength(0);
  });

  it("selects the candidate with the highest attemptOrdinal", () => {
    const c1 = makeCandidate({ auditLogId: 100, attemptOrdinal: 1 });
    const c2 = makeCandidate({ auditLogId: 200, attemptOrdinal: 3 });
    const c3 = makeCandidate({ auditLogId: 150, attemptOrdinal: 2 });
    const { canonical, rejected } = selectCanonicalPhaseResult([c1, c2, c3]);
    expect(canonical.auditLogId).toBe(200); // highest ordinal = 3
    expect(rejected).toHaveLength(2);
  });

  it("tie-breaks by latest createdAt when attemptOrdinal is equal", () => {
    const c1 = makeCandidate({
      auditLogId: 100,
      attemptOrdinal: 1,
      createdAt: new Date("2026-07-22T09:00:00.000Z"),
    });
    const c2 = makeCandidate({
      auditLogId: 101,
      attemptOrdinal: 1,
      createdAt: new Date("2026-07-22T11:00:00.000Z"), // later
    });
    const { canonical, rejected } = selectCanonicalPhaseResult([c1, c2]);
    expect(canonical.auditLogId).toBe(101);
    expect(rejected.map(r => r.auditLogId)).toContain(100);
  });

  it("tie-breaks by highest auditLogId when createdAt is also equal", () => {
    const ts = new Date("2026-07-22T10:00:00.000Z");
    const c1 = makeCandidate({ auditLogId: 100, attemptOrdinal: 2, createdAt: ts });
    const c2 = makeCandidate({ auditLogId: 999, attemptOrdinal: 2, createdAt: ts });
    const { canonical, rejected } = selectCanonicalPhaseResult([c1, c2]);
    expect(canonical.auditLogId).toBe(999);
    expect(rejected.map(r => r.auditLogId)).toContain(100);
  });

  it("canonical is never in the rejected list", () => {
    const c1 = makeCandidate({ auditLogId: 1, attemptOrdinal: 1 });
    const c2 = makeCandidate({ auditLogId: 2, attemptOrdinal: 2 });
    const c3 = makeCandidate({ auditLogId: 3, attemptOrdinal: 3 });
    const { canonical, rejected } = selectCanonicalPhaseResult([c1, c2, c3]);
    expect(rejected.map(r => r.auditLogId)).not.toContain(canonical.auditLogId);
    expect(rejected).toHaveLength(2);
  });

  it("candidates with null attemptOrdinal are treated as ordinal 0", () => {
    const c1 = makeCandidate({ auditLogId: 100, attemptOrdinal: null });
    const c2 = makeCandidate({ auditLogId: 200, attemptOrdinal: 1 });
    const { canonical } = selectCanonicalPhaseResult([c1, c2]);
    // ordinal 1 > null (0)
    expect(canonical.auditLogId).toBe(200);
  });

  it("works with string createdAt timestamps", () => {
    const c1 = makeCandidate({
      auditLogId: 100,
      createdAt: "2026-07-22T08:00:00.000Z",
    });
    const c2 = makeCandidate({
      auditLogId: 200,
      createdAt: "2026-07-22T09:00:00.000Z",
    });
    const { canonical } = selectCanonicalPhaseResult([c1, c2]);
    expect(canonical.auditLogId).toBe(200);
  });

  it("preserves output of the canonical candidate", () => {
    const c1 = makeCandidate({ auditLogId: 1, output: "Output A", attemptOrdinal: 1 });
    const c2 = makeCandidate({ auditLogId: 2, output: "Output B", attemptOrdinal: 2 });
    const { canonical } = selectCanonicalPhaseResult([c1, c2]);
    expect(canonical.output).toBe("Output B");
  });

  it("does not mutate the input array", () => {
    const candidates = [
      makeCandidate({ auditLogId: 1, attemptOrdinal: 2 }),
      makeCandidate({ auditLogId: 2, attemptOrdinal: 1 }),
    ];
    const originalOrder = candidates.map(c => c.auditLogId);
    selectCanonicalPhaseResult(candidates);
    expect(candidates.map(c => c.auditLogId)).toEqual(originalOrder);
  });

  it("accepts phaseAttemptId, executionRunId, attemptOrdinal on metadata", () => {
    const c = makeCandidate({
      phaseAttemptId: "attempt-uuid-001",
      executionRunId: "exec-run-abc",
      attemptOrdinal: 3,
    });
    expect(c.phaseAttemptId).toBe("attempt-uuid-001");
    expect(c.executionRunId).toBe("exec-run-abc");
    expect(c.attemptOrdinal).toBe(3);
  });
});

// ─── Case 6 / cross-run selection (Task #2451 regression suite) ─────────────

describe("selectCanonicalPhaseResult — Case 6 cross-run and audit-event coverage", () => {
  it("selects the newest-run candidate rather than the last array entry", () => {
    // Older eligible candidate is in run-A; newer eligible candidate is in run-B.
    // Array is deliberately passed in reverse order so that a naive "last entry wins"
    // approach (like the old Map.set loop) would incorrectly return auditLogId 100.
    const older = makeCandidate({
      auditLogId: 100,
      executionRunId: "run-A",
      createdAt: new Date("2026-07-22T09:00:00.000Z"),
    });
    const newer = makeCandidate({
      auditLogId: 200,
      executionRunId: "run-B",
      createdAt: new Date("2026-07-22T11:00:00.000Z"),
    });
    // Reversed input: [newer, older] — last-entry logic would pick auditLogId 100.
    const { canonical } = selectCanonicalPhaseResult([newer, older]);
    expect(canonical.auditLogId).toBe(200);
  });

  it("keeps the older eligible candidate when the newer row is ineligible", () => {
    // A newer row that is ineligible (empty output) must not displace an older eligible row.
    // Note: MIN_SUBSTANTIVE_OUTPUT_LENGTH = 100 chars (Rule 9 in isPhaseArtifactSynthesisEligible).
    // The eligible candidate must be ≥ 100 chars so it clears Rule 9 and enters eligiblePool;
    // the ineligible candidate (output: "") is 0 chars and is excluded from the pool.
    // Once eligiblePool has exactly the eligible candidate, workingSet shrinks to 1 entry and
    // the ineligible newer run-B row cannot win even though its createdAt is later.
    const eligible = makeCandidate({
      auditLogId: 100,
      executionRunId: "run-A",
      createdAt: new Date("2026-07-22T09:00:00.000Z"),
      // 156 chars — clears MIN_SUBSTANTIVE_OUTPUT_LENGTH (100) so this candidate is synthesis-eligible
      output:
        "This is a properly substantive analysis output that contains enough characters to pass the minimum output length check for synthesis eligibility.",
    });
    const ineligible = makeCandidate({
      auditLogId: 200,
      executionRunId: "run-B",
      createdAt: new Date("2026-07-22T11:00:00.000Z"),
      output: "", // 0 chars → Rule 9 rejects with OUTPUT_TOO_SHORT → eligible: false
    });
    const { canonical, rejected } = selectCanonicalPhaseResult([eligible, ineligible]);
    expect(canonical.auditLogId).toBe(100);
    expect(rejected.map((r) => r.auditLogId)).toContain(200);
  });

  it("emits phase_candidate_newest_run_selected for competing cross-run rows", () => {
    const events: Array<{ action: string; details: Record<string, unknown> }> = [];
    const emitAudit = (action: string, details: Record<string, unknown>): void => {
      events.push({ action, details });
    };
    const c1 = makeCandidate({
      auditLogId: 100,
      executionRunId: "run-A",
      createdAt: new Date("2026-07-22T09:00:00.000Z"),
    });
    const c2 = makeCandidate({
      auditLogId: 200,
      executionRunId: "run-B",
      createdAt: new Date("2026-07-22T11:00:00.000Z"),
    });
    const { canonical } = selectCanonicalPhaseResult([c1, c2], 9999, emitAudit);
    expect(canonical.auditLogId).toBe(200);
    expect(events).toHaveLength(1);
    expect(events[0].action).toBe("phase_candidate_newest_run_selected");
    const d = events[0].details;
    expect(d.selectedAuditLogId).toBe(200);
    expect((d.candidateAuditLogIds as number[])).toContain(100);
    expect((d.candidateAuditLogIds as number[])).toContain(200);
    expect(d.selectionReason).toBe("newest_eligible_execution_run");
  });

  it("does not emit the competition event for a single-candidate phase", () => {
    const events: Array<{ action: string; details: Record<string, unknown> }> = [];
    const emitAudit = (action: string, details: Record<string, unknown>): void => {
      events.push({ action, details });
    };
    const single = makeCandidate({ auditLogId: 42, executionRunId: "run-X" });
    selectCanonicalPhaseResult([single], 1, emitAudit);
    expect(events).toHaveLength(0);
  });

  it("preserves deterministic synthesis ordering after cross-run selection", () => {
    // phase_3 has two competing rows (run-A and run-B); phase_4 and phase_5 have one each.
    // After selection, collectPhasePassedCandidates must return exactly one candidate per
    // phase in chronological order: phase_3 (run-B wins) → phase_4 → phase_5.
    //
    // PhasePassedAuditLog.output is a top-level field (extractPhasePassedCandidates reads
    // l.output for the filter); phaseId and executionRunId come from l.details.
    type MinimalLog = Parameters<typeof collectPhasePassedCandidates>[0][number];
    const makeLog = (
      id: number,
      phaseId: string,
      executionRunId: string,
      ts: string,
      output = "output text",
    ): MinimalLog =>
      ({
        id,
        action: "phase_passed",
        output, // top-level: used by extractPhasePassedCandidates filter (l.output)
        details: { phaseId, executionRunId },
        createdAt: new Date(ts),
      }) as MinimalLog;

    const logs = [
      makeLog(10, "phase_3", "run-A", "2026-07-22T09:00:00.000Z"),
      makeLog(11, "phase_3", "run-B", "2026-07-22T09:10:00.000Z"), // newer run wins
      makeLog(12, "phase_4", "run-B", "2026-07-22T09:20:00.000Z"),
      makeLog(13, "phase_5", "run-B", "2026-07-22T09:30:00.000Z"),
    ];
    const candidates = collectPhasePassedCandidates(logs, 1);
    expect(candidates).toHaveLength(3); // one winner per phase
    expect(candidates[0].phaseId).toBe("phase_3");
    expect(candidates[0].auditLogId).toBe(11); // run-B wins over run-A
    expect(candidates[1].phaseId).toBe("phase_4");
    expect(candidates[2].phaseId).toBe("phase_5");
  });

  it("does not deduplicate across different sessions", () => {
    // Two separate collectPhasePassedCandidates calls with different sessionIds.
    // Each session has one candidate for phase_4. Neither call should affect the other.
    //
    // PhasePassedAuditLog.output is a top-level field; phaseId and executionRunId
    // come from l.details.
    type MinimalLog = Parameters<typeof collectPhasePassedCandidates>[0][number];
    const makeLog = (id: number, sessionId: number, ts: string): MinimalLog =>
      ({
        id,
        action: "phase_passed",
        output: "text", // top-level: required for extractPhasePassedCandidates filter
        details: { phaseId: "phase_4", executionRunId: `run-${sessionId}` },
        createdAt: new Date(ts),
      }) as MinimalLog;

    const logsA = [makeLog(1, 100, "2026-07-22T09:00:00.000Z")];
    const logsB = [makeLog(2, 200, "2026-07-22T10:00:00.000Z")];
    const candidatesA = collectPhasePassedCandidates(logsA, 100);
    const candidatesB = collectPhasePassedCandidates(logsB, 200);
    expect(candidatesA).toHaveLength(1);
    expect(candidatesA[0].auditLogId).toBe(1);
    expect(candidatesB).toHaveLength(1);
    expect(candidatesB[0].auditLogId).toBe(2);
  });
});

// ─── Schema shape — phase_executions new columns ────────────────────────────

describe("phaseExecutions schema — new nullable columns", () => {
  it("phaseAttemptId is a string column (from drizzle type)", () => {
    // Verify that the new columns exist in the inferred type by reading the
    // column names from the drizzle table object at runtime.
    const columnNames = Object.keys(schema.phaseExecutions);
    // Drizzle tables expose their column keys directly
    expect(columnNames).toContain("phaseAttemptId");
    expect(columnNames).toContain("executionRunId");
    expect(columnNames).toContain("attemptOrdinal");
    expect(columnNames).toContain("supersededByAttemptId");
    expect(columnNames).toContain("terminalAttemptStatus");
  });
});
