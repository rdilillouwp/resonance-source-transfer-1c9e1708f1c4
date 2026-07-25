// ═══════════════════════════════════════════════════════════════════════════
// PHASE-CANDIDATE SELECTOR AND CASE 6 AUDIT — Task #2459
//
// Verifies the following properties:
//
//  S-1  selectLatestEligiblePhaseCandidate: single eligible candidate →
//       no audit event emitted.
//
//  S-2  selectLatestEligiblePhaseCandidate: multiple eligible candidates →
//       audit event emitted with correct winner (newest by createdAt/auditLogId)
//       and correct payload shape.
//
//  S-3  selectLatestEligiblePhaseCandidate: two candidates where newer is
//       ineligible → oldest is selected, no audit event (only 1 eligible).
//
//  S-4  selectLatestEligiblePhaseCandidate: zero candidates → returns null,
//       no event emitted.
//
//  S-5  Synthesis ordering: when plan phaseEligibility is provided, the
//       _synthArtifactCandidates sort guard orders candidates by plan position,
//       not by DB insertion order (auditLogId) or createdAt.
//
//  S-6  Synthesis ordering: when no plan phaseEligibility is provided, the
//       candidates retain their original collectPhasePassedCandidates order
//       (chronological by createdAt).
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
 * All metadata fields default to a "clean" state; the caller can override
 * individual fields to simulate ineligible artifacts.
 */
function makeLog(
  overrides: Partial<PhasePassedAuditLog> & {
    phaseId?: string;
    synthesisEligible?: boolean;
    status?: string;
    phaseStatus?: string;
  } = {},
): PhasePassedAuditLog {
  const {
    phaseId = "phase_1",
    synthesisEligible = true,
    status,
    phaseStatus,
    ...rest
  } = overrides;
  return {
    id: rest.id ?? 1,
    action: "phase_passed",
    output:
      rest.output ??
      "A".repeat(200), // substantive output (> 100 chars)
    details: {
      phaseId,
      synthesisEligible,
      ...(status !== undefined ? { status } : {}),
      ...(phaseStatus !== undefined ? { phaseStatus } : {}),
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

// ── S-2: Multiple eligible candidates → event emitted with newest winner ──

describe("S-2: multiple eligible candidates → audit event with correct winner", () => {
  it("emits phase_candidate_newest_run_selected when 2 eligible candidates exist", () => {
    const emitAudit = vi.fn();
    const olderDate = dateMs(0);
    const newerDate = dateMs(5000);
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 10, createdAt: new Date(olderDate), phaseId: "phase_1" }),
      makeLog({ id: 20, createdAt: new Date(newerDate), phaseId: "phase_1" }),
    ];
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    // Newest (auditLogId=20) must win
    expect(result?.auditLogId).toBe(20);
    expect(emitAudit).toHaveBeenCalledOnce();
    const [action, details] = emitAudit.mock.calls[0];
    expect(action).toBe("phase_candidate_newest_run_selected");
    expect(details.selectedAuditLogId).toBe(20);
    expect(details.candidateCount).toBe(2);
    expect(details.allCandidateAuditLogIds).toEqual([10, 20]);
    expect(details.selectionRule).toBe("newest_eligible_chronological");
    expect(details.selectorVersion).toBe(PHASE_CANONICAL_SELECTOR_VERSION);
  });

  it("payload contains selectedTimestamp matching the selected candidate", () => {
    const emitAudit = vi.fn();
    const newerDate = new Date(dateMs(9000));
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 1, createdAt: new Date(dateMs(0)), phaseId: "phase_5" }),
      makeLog({ id: 2, createdAt: newerDate, phaseId: "phase_5" }),
      makeLog({ id: 3, createdAt: new Date(dateMs(18000)), phaseId: "phase_5" }),
    ];
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    expect(result?.auditLogId).toBe(3);
    expect(emitAudit).toHaveBeenCalledOnce();
    const [, details] = emitAudit.mock.calls[0];
    expect(details.candidateCount).toBe(3);
    expect(details.selectedAuditLogId).toBe(3);
    // allCandidateAuditLogIds must be in chronological order (oldest first)
    expect(details.allCandidateAuditLogIds).toEqual([1, 2, 3]);
  });

  it("allowedPhaseIds filter is applied before eligibility count", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 100, phaseId: "phase_1", createdAt: new Date(dateMs(0)) }),
      makeLog({ id: 200, phaseId: "phase_2", createdAt: new Date(dateMs(5000)) }),
      makeLog({ id: 300, phaseId: "phase_1", createdAt: new Date(dateMs(10000)) }),
    ];
    // Only allow phase_1 — phase_2 must be excluded from count
    const result = selectLatestEligiblePhaseCandidate(logs, ["phase_1"], emitAudit);
    expect(result?.auditLogId).toBe(300);
    // Two phase_1 candidates are eligible → event fires
    expect(emitAudit).toHaveBeenCalledOnce();
    const [, details] = emitAudit.mock.calls[0];
    expect(details.candidateCount).toBe(2);
    expect(details.allCandidateAuditLogIds).toEqual([100, 300]);
  });
});

// ── S-3: Newer ineligible → oldest selected, no event ─────────────────────

describe("S-3: newer candidate is ineligible → older is returned, no event", () => {
  it("selects the older eligible candidate when newer is timed out", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 10, phaseId: "phase_1", createdAt: new Date(dateMs(0)) }),
      // Newer candidate is timed out → ineligible
      makeLog({
        id: 20,
        phaseId: "phase_1",
        createdAt: new Date(dateMs(5000)),
        output: "[PHASE TIMED OUT] phase_1 timed out after 60s",
      }),
    ];
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    expect(result?.auditLogId).toBe(10);
    // Only one eligible candidate → no event
    expect(emitAudit).not.toHaveBeenCalled();
  });

  it("selects the oldest eligible when all newer candidates are ineligible (synthesisEligible=false)", () => {
    const emitAudit = vi.fn();
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 1, createdAt: new Date(dateMs(0)) }),
      // Subsequent attempts have synthesisEligible=false
      makeLog({
        id: 2,
        createdAt: new Date(dateMs(3000)),
        synthesisEligible: false,
      }),
      makeLog({
        id: 3,
        createdAt: new Date(dateMs(6000)),
        synthesisEligible: false,
      }),
    ];
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    expect(result?.auditLogId).toBe(1);
    expect(emitAudit).not.toHaveBeenCalled();
  });
});

// ── S-4: Zero candidates → null, no event ─────────────────────────────────

describe("S-4: zero candidates → null, no audit event", () => {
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

// ── S-5: Synthesis plan-order sort guard ──────────────────────────────────
//
// The plan-order sort runs on _synthArtifactCandidates in phase-controller.ts
// using _sealedPlanForParity.phaseEligibility. We test the sorting logic here
// in isolation by applying the same sort algorithm to a candidate array.

describe("S-5: synthesis ordering — plan order takes precedence over DB order", () => {
  /**
   * Simulate the plan-order sort guard from phase-controller.ts:3405-3416.
   * This is the exact same algorithm — tested in isolation so the sort
   * contract is verifiable without spinning up the full controller.
   */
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
    // Plan order: phase_3, phase_1, phase_2
    const plan = [
      { phaseId: "phase_3" },
      { phaseId: "phase_1" },
      { phaseId: "phase_2" },
    ];
    // DB insertion order (by auditLogId): phase_2, phase_3, phase_1
    // createdAt order: phase_2 < phase_3 < phase_1
    const candidates: PhaseCandidateMetadata[] = [
      makeCandidateMeta("phase_2", 10, dateMs(0)),
      makeCandidateMeta("phase_3", 20, dateMs(5000)),
      makeCandidateMeta("phase_1", 30, dateMs(10000)),
    ];
    const sorted = applyPlanOrderSort(candidates, plan);
    // Expected plan order: phase_3 (idx 0), phase_1 (idx 1), phase_2 (idx 2)
    expect(sorted.map(c => c.phaseId)).toEqual(["phase_3", "phase_1", "phase_2"]);
  });

  it("phases not in plan are placed at the end (MAX_SAFE_INTEGER position)", () => {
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
    // phase_1 appears at plan index 0 for two candidates (hypothetical duplicate)
    const plan = [{ phaseId: "phase_1" }];
    const candidates: PhaseCandidateMetadata[] = [
      makeCandidateMeta("phase_1", 30, dateMs(10000)), // newer
      makeCandidateMeta("phase_1", 10, dateMs(0)),    // older
    ];
    const sorted = applyPlanOrderSort(candidates, plan);
    // Both at plan index 0 → createdAt tiebreak → older first
    expect(sorted[0].auditLogId).toBe(10);
    expect(sorted[1].auditLogId).toBe(30);
  });

  it("empty plan → candidates returned unchanged", () => {
    const candidates: PhaseCandidateMetadata[] = [
      makeCandidateMeta("phase_2", 1, dateMs(0)),
      makeCandidateMeta("phase_1", 2, dateMs(5000)),
    ];
    const sorted = applyPlanOrderSort(candidates, []);
    // No plan → identity (no sort applied)
    expect(sorted.map(c => c.phaseId)).toEqual(["phase_2", "phase_1"]);
  });
});

// ── S-6: No plan → original order preserved ───────────────────────────────

describe("S-6: no plan → synthesis order stays chronological", () => {
  it("selectLatestEligiblePhaseCandidate returns chronologically newest eligible", () => {
    // Simulates: 3 candidates in DB-insertion order newest-first (ids: 30,20,10)
    // but provided as audit logs in mixed order. extractPhasePassedCandidates
    // sorts oldest-first by createdAt before returning.
    const logs: PhasePassedAuditLog[] = [
      makeLog({ id: 30, phaseId: "phase_7", createdAt: new Date(dateMs(10000)) }),
      makeLog({ id: 10, phaseId: "phase_7", createdAt: new Date(dateMs(0)) }),
      makeLog({ id: 20, phaseId: "phase_7", createdAt: new Date(dateMs(5000)) }),
    ];
    const emitAudit = vi.fn();
    const result = selectLatestEligiblePhaseCandidate(logs, null, emitAudit);
    // Newest eligible → id=30
    expect(result?.auditLogId).toBe(30);
    expect(emitAudit).toHaveBeenCalledOnce();
    const [, details] = emitAudit.mock.calls[0];
    // allCandidateAuditLogIds must be in chronological order (oldest first)
    expect(details.allCandidateAuditLogIds).toEqual([10, 20, 30]);
  });
});
