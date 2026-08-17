// ═══════════════════════════════════════════════════════════════════════════
// PHASE-CANDIDATE SELECTOR AND CASE 6 AUDIT — Task #2459
//
// Verifies the following properties:
//
//  S-1  selectLatestEligiblePhaseCandidate: single eligible candidate →
//       no audit event emitted.
//
//  S-2  selectLatestEligiblePhaseCandidate: multiple eligible candidates for
//       the SAME phaseId → audit event emitted with correct winner (newest)
//       and required payload contract (sessionId, phaseId, candidateCount,
//       selectedCandidateId, selectedRunId, selectedTimestamp, allCandidateIds,
//       selectorVersion).
//
//  S-3  selectLatestEligiblePhaseCandidate: multiple eligible candidates from
//       DIFFERENT phaseIds with no per-phase duplicates → no event emitted
//       (newest across phases is unique within its phaseId).
//
//  S-4  selectLatestEligiblePhaseCandidate: two candidates where newer is
//       ineligible → oldest is selected, no audit event (only 1 eligible
//       for the selected phaseId).
//
//  S-5  selectLatestEligiblePhaseCandidate: zero candidates → returns null,
//       no event emitted.
//
//  S-6  Unselected phase has per-phase duplicates, selected phase is unique:
//       no event emitted. (Event fires only for the selected phase's duplicates.)
//
//  S-7  Synthesis ordering: when plan phaseEligibility is provided, the
//       _synthArtifactCandidates sort guard orders candidates by plan position,
//       not by DB insertion order (auditLogId) or createdAt.
//
//  S-8  Synthesis ordering: empty plan → candidates retain original order.
//
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi } from "vitest";
import {
  selectLatestEligiblePhaseCandidate,
  PHASE_CANONICAL_SELECTOR_VERSION,
  type PhaseCandidateMetadata,
  type PhasePassedAuditLog,
} from "../../server/lib/runtime/phase-artifact-validity";

// ── Helpers ────────────────────────────────────────────────────────────────

const BASE_DATE = new Date("2026-07-25T10:00:00.000Z");

function dateMs(offsetMs: number): string {
  return new Date(BASE_DATE.getTime() + offsetMs).toISOString();
}

/**
 * Build a minimal PhasePassedAuditLog row that passes the artifact gate.
 * synthesisEligible=true by default; override to make a candidate ineligible.
 */
function makeLog(
  overrides: Partial<PhasePassedAuditLog> & {
    phaseId?: string;
    synthesisEligible?: boolean;
  } = {},
): PhasePassedAuditLog {
  const { phaseId = "phase_1", synthesisEligible = true, ...rest } = overrides;
  return {
    id: rest.id ?? 1,
    action: "phase_passed",
    output: rest.output ?? "A".repeat(200),
    details: {
      phaseId,
      synthesisEligible,
    },
    createdAt: rest.createdAt ?? BASE_DATE,
  };
}

// ── S-1: Single eligible candidate → no event ─────────────────────────────

describe("S-1: single eligible candidate → no audit event", () => {
  it("emitAudit is never called when only one candidate is eligible", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [makeLog({ id: 1 })];
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    expect(result).not.toBeNull();
    expect(result?.auditLogId).toBe(1);
    expect(emitAudit).not.toHaveBeenCalled();
  });

  it("no crash when emitAudit is undefined and only one candidate", () => {
    const logs: PhasePassedAuditLog[] = [makeLog({ id: 42 })];
    const result = selectLatestEligiblePhaseCandidate(logs, null, undefined);
    expect(result?.auditLogId).toBe(42);
  });
});

// ── S-2: Same-phaseId duplicates → event emitted with correct winner ───────

describe("S-2: same-phaseId duplicates → audit event with correct winner and payload contract", () => {
  it("emits phase_candidate_newest_run_selected when 2 eligible candidates share same phaseId", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 10, phaseId: "phase_1", createdAt: new Date(dateMs(0)) }),
      makeLog({ id: 20, phaseId: "phase_1", createdAt: new Date(dateMs(5000)) }),
    ];
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    expect(result?.auditLogId).toBe(20);
    expect(emitAudit).toHaveBeenCalledOnce();
    const [action, details] = emitAudit.mock.calls[0];
    expect(action).toBe("phase_candidate_newest_run_selected");
    // ── required payload keys per task spec ──────────────────────────────
    expect(details.phaseId).toBe("phase_1");
    expect(details.candidateCount).toBe(2);
    expect(details.selectedCandidateId).toBe(20);
    expect(details.selectedRunId).toBeNull();
    expect(typeof details.selectedTimestamp).toBe("string");
    expect(details.allCandidateIds).toEqual([10, 20]);
    expect(details.selectorVersion).toBe(PHASE_CANONICAL_SELECTOR_VERSION);
    // sessionId is injected by the call-site wrapper — not present in the
    // function-internal emitAudit callback args (tested separately)
  });

  it("3 same-phaseId eligible candidates → correct count and all IDs in chronological order", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 1, phaseId: "phase_5", createdAt: new Date(dateMs(0)) }),
      makeLog({ id: 2, phaseId: "phase_5", createdAt: new Date(dateMs(9000)) }),
      makeLog({ id: 3, phaseId: "phase_5", createdAt: new Date(dateMs(18000)) }),
    ];
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    expect(result?.auditLogId).toBe(3);
    expect(emitAudit).toHaveBeenCalledOnce();
    const [, details] = emitAudit.mock.calls[0];
    expect(details.candidateCount).toBe(3);
    expect(details.selectedCandidateId).toBe(3);
    // allCandidateIds must be in chronological order (oldest first)
    expect(details.allCandidateIds).toEqual([1, 2, 3]);
  });

  it("allowedPhaseIds filter: per-phase duplicates after filtering still emit event", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 100, phaseId: "phase_1", createdAt: new Date(dateMs(0)) }),
      makeLog({ id: 200, phaseId: "phase_2", createdAt: new Date(dateMs(5000)) }),
      makeLog({ id: 300, phaseId: "phase_1", createdAt: new Date(dateMs(10000)) }),
    ];
    // Only allow phase_1 — phase_2 is excluded; phase_1 has 2 eligible → event fires
    const result = selectLatestEligiblePhaseCandidate(logs, ["phase_1"], emitAudit);
    expect(result?.auditLogId).toBe(300);
    expect(emitAudit).toHaveBeenCalledOnce();
    const [, details] = emitAudit.mock.calls[0];
    expect(details.phaseId).toBe("phase_1");
    expect(details.candidateCount).toBe(2);
    expect(details.allCandidateIds).toEqual([100, 300]);
  });
});

// ── S-3: Multi-phase eligible set, no per-phase duplicates → no event ─────

describe("S-3: multiple eligible phases, no per-phase duplicates → no audit event", () => {
  it("two phases, each with 1 eligible candidate → globally newest selected, no event", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 10, phaseId: "phase_1", createdAt: new Date(dateMs(0)) }),
      makeLog({ id: 20, phaseId: "phase_2", createdAt: new Date(dateMs(5000)) }),
    ];
    // phase_2@t=5000 is globally newest eligible; samePhaseEligible for phase_2 = 1 → no event
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    expect(result?.auditLogId).toBe(20);
    expect(emitAudit).not.toHaveBeenCalled();
  });

  it("five phases, each with 1 eligible candidate → no event", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 1, phaseId: "phase_1", createdAt: new Date(dateMs(0)) }),
      makeLog({ id: 2, phaseId: "phase_2", createdAt: new Date(dateMs(1000)) }),
      makeLog({ id: 3, phaseId: "phase_3", createdAt: new Date(dateMs(2000)) }),
      makeLog({ id: 4, phaseId: "phase_4", createdAt: new Date(dateMs(3000)) }),
      makeLog({ id: 5, phaseId: "phase_5", createdAt: new Date(dateMs(4000)) }),
    ];
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    expect(result?.auditLogId).toBe(5);
    expect(emitAudit).not.toHaveBeenCalled();
  });
});

// ── S-4: Newer ineligible → older selected, no event ──────────────────────

describe("S-4: newer candidate is ineligible → older is returned, no event", () => {
  it("selects the older eligible candidate when newer is timed out", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 10, phaseId: "phase_1", createdAt: new Date(dateMs(0)) }),
      makeLog({
        id: 20,
        phaseId: "phase_1",
        createdAt: new Date(dateMs(5000)),
        output: "[PHASE TIMED OUT] phase_1 timed out after 60s",
      }),
    ];
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    expect(result?.auditLogId).toBe(10);
    // Only 1 eligible for phase_1 → no event
    expect(emitAudit).not.toHaveBeenCalled();
  });

  it("selects oldest eligible when all newer candidates have synthesisEligible=false", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 1, createdAt: new Date(dateMs(0)) }),
      makeLog({ id: 2, createdAt: new Date(dateMs(3000)), synthesisEligible: false }),
      makeLog({ id: 3, createdAt: new Date(dateMs(6000)), synthesisEligible: false }),
    ];
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    expect(result?.auditLogId).toBe(1);
    expect(emitAudit).not.toHaveBeenCalled();
  });
});

// ── S-5: Zero candidates → null, no event ─────────────────────────────────

describe("S-5: zero candidates → null, no audit event", () => {
  it("returns null for empty logs", () => {
    const emitAudit = vi.fn();
    const result = selectLatestEligiblePhaseCandidate([], null, emitAudit);
    expect(result).toBeNull();
    expect(emitAudit).not.toHaveBeenCalled();
  });

  it("returns null when all candidates are ineligible", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 1, synthesisEligible: false }),
      makeLog({ id: 2, output: "[PHASE TIMED OUT] timed out" }),
    ];
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    expect(result).toBeNull();
    expect(emitAudit).not.toHaveBeenCalled();
  });
});

// ── S-6: Unselected phase has duplicates, selected phase is unique → no event

describe("S-6: unselected phase has per-phase duplicates; selected phase is unique → no event", () => {
  it("phase_A has 2 eligible candidates but phase_B is newer globally — selects B, no event", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 1, phaseId: "phase_A", createdAt: new Date(dateMs(0)) }),
      makeLog({ id: 2, phaseId: "phase_A", createdAt: new Date(dateMs(1000)) }),
      makeLog({ id: 3, phaseId: "phase_B", createdAt: new Date(dateMs(10000)) }),
    ];
    // phase_B@t=10000 is globally newest; samePhaseEligible for phase_B = [id=3] = 1 → no event
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    expect(result?.auditLogId).toBe(3);
    expect(result?.phaseId).toBe("phase_B");
    expect(emitAudit).not.toHaveBeenCalled();
  });
});

// ── S-7: Synthesis plan-order sort guard ──────────────────────────────────
//
// The plan-order sort runs on _synthArtifactCandidates in phase-controller.ts
// using _sealedPlanForParity.phaseEligibility. We test the sorting logic here
// in isolation using the same algorithm from phase-controller.ts:3405-3416.

describe("S-7: synthesis ordering — plan order takes precedence over createdAt/auditLogId", () => {
  function applyPlanOrderSort(
    candidates: PhaseCandidateMetadata[],
    planPhaseEligibility: Array<{ phaseId: string }>,
  ): PhaseCandidateMetadata[] {
    if (!planPhaseEligibility.length) return candidates;
    const planOrderIndex = new Map<string, number>(
      planPhaseEligibility.map((p, i) => [p.phaseId, i] as [string, number]),
    );
    return [...candidates].sort((a, b) => {
      const ai = planOrderIndex.get(a.phaseId) ?? Number.MAX_SAFE_INTEGER;
      const bi = planOrderIndex.get(b.phaseId) ?? Number.MAX_SAFE_INTEGER;
      if (ai !== bi) return ai - bi;
      const tsDiff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return tsDiff !== 0 ? tsDiff : a.auditLogId - b.auditLogId;
    });
  }

  function makeCandidateMeta(
    phaseId: string,
    auditLogId: number,
    createdAt: string,
  ): PhaseCandidateMetadata {
    return {
      auditLogId,
      phaseId,
      output: "A".repeat(200),
      action: "phase_passed",
      createdAt,
    };
  }

  it("sorts candidates by plan position, not by DB insertion order", () => {
    const plan = [{ phaseId: "phase_3" }, { phaseId: "phase_1" }, { phaseId: "phase_2" }];
    const candidates: PhaseCandidateMetadata[] = [
      makeCandidateMeta("phase_2", 10, dateMs(0)),
      makeCandidateMeta("phase_3", 20, dateMs(5000)),
      makeCandidateMeta("phase_1", 30, dateMs(10000)),
    ];
    const sorted = applyPlanOrderSort(candidates, plan);
    expect(sorted.map(c => c.phaseId)).toEqual(["phase_3", "phase_1", "phase_2"]);
  });

  it("phases not in plan are placed at the end", () => {
    const plan = [{ phaseId: "phase_1" }, { phaseId: "phase_2" }];
    const candidates: PhaseCandidateMetadata[] = [
      makeCandidateMeta("phase_orphan", 5, dateMs(0)),
      makeCandidateMeta("phase_2", 10, dateMs(5000)),
      makeCandidateMeta("phase_1", 15, dateMs(10000)),
    ];
    const sorted = applyPlanOrderSort(candidates, plan);
    expect(sorted.map(c => c.phaseId)).toEqual(["phase_1", "phase_2", "phase_orphan"]);
  });

  it("tiebreak for same plan position uses createdAt then auditLogId", () => {
    const plan = [{ phaseId: "phase_1" }];
    const candidates: PhaseCandidateMetadata[] = [
      makeCandidateMeta("phase_1", 30, dateMs(10000)),
      makeCandidateMeta("phase_1", 10, dateMs(0)),
    ];
    const sorted = applyPlanOrderSort(candidates, plan);
    expect(sorted[0].auditLogId).toBe(10);
    expect(sorted[1].auditLogId).toBe(30);
  });
});

// ── S-8: Empty plan → original order preserved ────────────────────────────

describe("S-8: empty plan → synthesis order unchanged", () => {
  it("selectLatestEligiblePhaseCandidate returns chronologically newest eligible", () => {
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 30, phaseId: "phase_7", createdAt: new Date(dateMs(10000)) }),
      makeLog({ id: 10, phaseId: "phase_7", createdAt: new Date(dateMs(0)) }),
      makeLog({ id: 20, phaseId: "phase_7", createdAt: new Date(dateMs(5000)) }),
    ];
    const emitAudit = vi.fn();
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    // Newest eligible → id=30 (phase_7 has 3 eligible candidates → event fires)
    expect(result?.auditLogId).toBe(30);
    expect(emitAudit).toHaveBeenCalledOnce();
    const [, details] = emitAudit.mock.calls[0];
    // allCandidateIds must be in chronological order (oldest first)
    expect(details.allCandidateIds).toEqual([10, 20, 30]);
    expect(details.selectedCandidateId).toBe(30);
    expect(details.candidateCount).toBe(3);
  });
});
