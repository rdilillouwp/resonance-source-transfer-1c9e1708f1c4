/**
 * Task #2447 — Phase-attempt identity and canonical result selection.
 *
 * 13 regression tests covering:
 *   - selectCanonicalPhaseResult 7 cases (single, duplicate, supersession,
 *     ambiguous, cross-run, legacy, multi-level chain)
 *   - collectPhasePassedCandidates identity field extraction
 *   - canonicalStatus / duplicateOrLateReason annotation
 */
import { describe, it, expect, vi } from "vitest";
import {
  selectCanonicalPhaseResult,
  collectPhasePassedCandidates,
  type PhaseCandidateMetadata,
} from "../../server/lib/runtime/phase-artifact-validity";

// ─── Shared helper ────────────────────────────────────────────────────────────

function makeCand(
  auditLogId: number,
  phaseId: string,
  opts: {
    phaseAttemptId?: string | null;
    executionRunId?: string | null;
    attemptOrdinal?: number | null;
    supersedesAttemptId?: string | null;
    createdAt?: Date | string;
  } = {},
): PhaseCandidateMetadata {
  return {
    auditLogId,
    phaseId,
    output: `output-${auditLogId}`,
    action: "phase_passed",
    createdAt: opts.createdAt ?? new Date(`2024-01-01T00:00:0${auditLogId % 10}.000Z`),
    phaseAttemptId: opts.phaseAttemptId ?? null,
    executionRunId: opts.executionRunId ?? null,
    attemptOrdinal: opts.attemptOrdinal ?? null,
    supersedesAttemptId: opts.supersedesAttemptId ?? null,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("selectCanonicalPhaseResult", () => {
  // T1: Case 1 — single candidate is trivially canonical
  it("T1: returns single candidate immediately as canonical", () => {
    const c = makeCand(1, "phase_1", { phaseAttemptId: "uuid-a" });
    const { canonical, rejected } = selectCanonicalPhaseResult([c], 42);
    expect(canonical.auditLogId).toBe(1);
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(0);
  });

  // T2: empty array throws
  it("T2: throws on empty candidates array", () => {
    expect(() => selectCanonicalPhaseResult([], 42)).toThrow(
      "selectCanonicalPhaseResult: empty candidates array",
    );
  });

  // T3: Case 4 — duplicate phaseAttemptId keeps highest auditLogId
  it("T3: duplicate phaseAttemptId → lower auditLogId gets duplicate_completion status", () => {
    const c1 = makeCand(10, "phase_2", { phaseAttemptId: "same-uuid", executionRunId: "run-A" });
    const c2 = makeCand(20, "phase_2", { phaseAttemptId: "same-uuid", executionRunId: "run-A" });
    const { canonical, rejected } = selectCanonicalPhaseResult([c1, c2], 42);
    expect(canonical.auditLogId).toBe(20);
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].auditLogId).toBe(10);
    expect(rejected[0].canonicalStatus).toBe("duplicate_completion");
    expect(rejected[0].duplicateOrLateReason).toContain("duplicate_callback");
  });

  // T4: Case 4 — emitAudit is called for duplicate_completion
  it("T4: emitAudit callback fired for duplicate_completion", () => {
    const audit = vi.fn();
    const c1 = makeCand(5, "phase_3", { phaseAttemptId: "dup-id", executionRunId: "run-X" });
    const c2 = makeCand(6, "phase_3", { phaseAttemptId: "dup-id", executionRunId: "run-X" });
    selectCanonicalPhaseResult([c1, c2], 42, audit);
    expect(audit).toHaveBeenCalledWith(
      "phase_attempt_duplicate_completion",
      expect.objectContaining({
        phaseAttemptId: "dup-id",
        keptAuditLogId: 6,
      }),
    );
  });

  // T5: Cases 2+3 — supersession chain selects terminal
  it("T5: supersession chain resolves to single terminal candidate", () => {
    const original = makeCand(1, "phase_4", {
      phaseAttemptId: "uuid-orig", executionRunId: "run-B", attemptOrdinal: 1,
    });
    const retry = makeCand(2, "phase_4", {
      phaseAttemptId: "uuid-retry", executionRunId: "run-B", attemptOrdinal: 2,
      supersedesAttemptId: "uuid-orig",
    });
    const { canonical, rejected } = selectCanonicalPhaseResult([original, retry], 42);
    expect(canonical.auditLogId).toBe(2);
    expect(canonical.phaseAttemptId).toBe("uuid-retry");
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].auditLogId).toBe(1);
    expect(rejected[0].canonicalStatus).toBe("superseded");
    expect(rejected[0].duplicateOrLateReason).toContain("superseded_by:uuid-retry");
  });

  // T6: Case 5 — ambiguous multi-success without supersession → emitAudit called
  it("T6: ambiguous multi-success candidates trigger anomaly audit event", () => {
    const audit = vi.fn();
    const a = makeCand(30, "phase_5", {
      phaseAttemptId: "uuid-A", executionRunId: "run-C",
      createdAt: new Date("2024-01-01T00:00:01.000Z"),
    });
    const b = makeCand(31, "phase_5", {
      phaseAttemptId: "uuid-B", executionRunId: "run-C",
      createdAt: new Date("2024-01-01T00:00:02.000Z"),
    });
    const { canonical, rejected } = selectCanonicalPhaseResult([a, b], 42, audit);
    expect(audit).toHaveBeenCalledWith(
      "phase_attempt_ambiguous_selection",
      expect.objectContaining({ phaseId: "phase_5" }),
    );
    // Temporal fallback: latest createdAt wins (b)
    expect(canonical.auditLogId).toBe(31);
    expect(canonical.canonicalStatus).toBe("ambiguous");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].canonicalStatus).toBe("ambiguous");
    expect(rejected[0].duplicateOrLateReason).toContain("ambiguous_multi_success");
  });

  // T7: Case 6 — different executionRunId → newest run wins by timestamp
  it("T7: multiple executionRunIds → most-recent run wins", () => {
    const oldRun = makeCand(50, "phase_6", {
      phaseAttemptId: "uuid-old", executionRunId: "run-OLD",
      createdAt: new Date("2024-01-01T10:00:00.000Z"),
    });
    const newRun = makeCand(51, "phase_6", {
      phaseAttemptId: "uuid-new", executionRunId: "run-NEW",
      createdAt: new Date("2024-01-01T11:00:00.000Z"),
    });
    const { canonical, rejected } = selectCanonicalPhaseResult([oldRun, newRun], 42);
    expect(canonical.executionRunId).toBe("run-NEW");
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].executionRunId).toBe("run-OLD");
    expect(rejected[0].canonicalStatus).toBe("superseded");
    expect(rejected[0].duplicateOrLateReason).toContain("cross_run_rejected:run=run-OLD");
  });

  // T8: Case 6 — legacy candidates (no executionRunId) rejected when identified run exists
  it("T8: legacy candidates rejected when identified executionRunId run is present", () => {
    const legacy = makeCand(60, "phase_7", {
      phaseAttemptId: null, executionRunId: null,
      createdAt: new Date("2024-01-01T09:00:00.000Z"),
    });
    const identified = makeCand(61, "phase_7", {
      phaseAttemptId: "uuid-id", executionRunId: "run-ID",
      createdAt: new Date("2024-01-01T10:00:00.000Z"),
    });
    const { canonical, rejected } = selectCanonicalPhaseResult([legacy, identified], 42);
    expect(canonical.executionRunId).toBe("run-ID");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].executionRunId).toBeNull();
    expect(rejected[0].duplicateOrLateReason).toContain("cross_run_rejected:legacy");
  });

  // T9: All legacy (no executionRunId) → temporal fallback by attemptOrdinal then createdAt
  it("T9: all-legacy candidates resolved by temporal/ordinal fallback", () => {
    const old = makeCand(70, "phase_8", {
      phaseAttemptId: null, executionRunId: null, attemptOrdinal: 1,
      createdAt: new Date("2024-01-01T08:00:00.000Z"),
    });
    const newer = makeCand(71, "phase_8", {
      phaseAttemptId: null, executionRunId: null, attemptOrdinal: 2,
      createdAt: new Date("2024-01-01T09:00:00.000Z"),
    });
    const { canonical, rejected } = selectCanonicalPhaseResult([old, newer], 42);
    // Highest ordinal wins
    expect(canonical.auditLogId).toBe(71);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].auditLogId).toBe(70);
  });

  // T10: Multi-level supersession chain (A→B, B→C) — C is terminal
  it("T10: multi-level supersession chain resolves to deepest terminal", () => {
    const a = makeCand(100, "phase_9", {
      phaseAttemptId: "uuid-A", executionRunId: "run-Z",
    });
    const b = makeCand(101, "phase_9", {
      phaseAttemptId: "uuid-B", executionRunId: "run-Z",
      supersedesAttemptId: "uuid-A",
    });
    const c = makeCand(102, "phase_9", {
      phaseAttemptId: "uuid-C", executionRunId: "run-Z",
      supersedesAttemptId: "uuid-B",
    });
    const { canonical, rejected } = selectCanonicalPhaseResult([a, b, c], 42);
    expect(canonical.phaseAttemptId).toBe("uuid-C");
    expect(canonical.canonicalStatus).toBe("canonical");
    expect(rejected).toHaveLength(2);
    const rejectedIds = rejected.map(r => r.phaseAttemptId);
    expect(rejectedIds).toContain("uuid-A");
    expect(rejectedIds).toContain("uuid-B");
    rejected.forEach(r => {
      expect(r.canonicalStatus).toBe("superseded");
    });
  });

  // T11: Rejected list carries all candidates across different rejection reasons
  it("T11: rejected list covers all non-canonical candidates (cross-run + superseded)", () => {
    const oldRunLegacy = makeCand(200, "phase_10", {
      phaseAttemptId: null, executionRunId: null,
      createdAt: new Date("2024-01-01T06:00:00.000Z"),
    });
    const supersededInNewRun = makeCand(201, "phase_10", {
      phaseAttemptId: "uuid-orig", executionRunId: "run-NEW",
      createdAt: new Date("2024-01-01T07:00:00.000Z"),
    });
    const terminalInNewRun = makeCand(202, "phase_10", {
      phaseAttemptId: "uuid-term", executionRunId: "run-NEW",
      createdAt: new Date("2024-01-01T08:00:00.000Z"),
      supersedesAttemptId: "uuid-orig",
    });
    const { canonical, rejected } = selectCanonicalPhaseResult(
      [oldRunLegacy, supersededInNewRun, terminalInNewRun], 42,
    );
    expect(canonical.phaseAttemptId).toBe("uuid-term");
    expect(rejected).toHaveLength(2);
    const legacyRej = rejected.find(r => r.executionRunId === null);
    const supersededRej = rejected.find(r => r.phaseAttemptId === "uuid-orig");
    expect(legacyRej?.duplicateOrLateReason).toContain("cross_run_rejected:legacy");
    expect(supersededRej?.canonicalStatus).toBe("superseded");
  });
});

// ─── collectPhasePassedCandidates identity field extraction ──────────────────

describe("collectPhasePassedCandidates identity extraction", () => {
  // T12: phaseAttemptId extracted from audit details
  it("T12: extracts phaseAttemptId from phase_passed audit log details", () => {
    const logs = [
      {
        id: 1,
        action: "phase_passed",
        output: "some output",
        createdAt: new Date("2024-01-01T00:00:01.000Z"),
        details: {
          phaseId: "phase_1",
          phaseAttemptId: "uuid-1234",
          executionRunId: "run-abc",
          attemptOrdinal: 2,
          status: "passed",
        },
      },
    ];
    const candidates = collectPhasePassedCandidates(logs);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].phaseAttemptId).toBe("uuid-1234");
    expect(candidates[0].executionRunId).toBe("run-abc");
    expect(candidates[0].attemptOrdinal).toBe(2);
  });

  // T13: supersedesAttemptId extracted from audit details
  it("T13: extracts supersedesAttemptId from phase_passed audit log details", () => {
    const logs = [
      {
        id: 2,
        action: "phase_passed",
        output: "output text",
        createdAt: new Date("2024-01-01T00:00:02.000Z"),
        details: {
          phaseId: "phase_2",
          phaseAttemptId: "uuid-retry",
          executionRunId: "run-def",
          attemptOrdinal: 2,
          supersedesAttemptId: "uuid-original",
          status: "passed",
        },
      },
    ];
    const candidates = collectPhasePassedCandidates(logs);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].phaseAttemptId).toBe("uuid-retry");
    expect(candidates[0].supersedesAttemptId).toBe("uuid-original");
  });
});
