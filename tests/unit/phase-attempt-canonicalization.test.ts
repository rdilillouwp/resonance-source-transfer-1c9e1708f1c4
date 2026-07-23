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
