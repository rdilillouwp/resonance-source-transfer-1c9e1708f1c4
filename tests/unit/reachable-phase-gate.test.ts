/**
 * tests/unit/reachable-phase-gate.test.ts
 *
 * Task #2383 — Reachable Phase Planning & Gate Accounting.
 *
 * Regression tests for computeReachableGateCounts():
 *   T1: 5 inapplicable + 5 cascade-blocked out of 24 → denominator = 14
 *   T2: 10 passes out of 14 reachable (71.4%) is above the 70% gate threshold
 *       (and would have FAILED the old 10/24 = 41.7% denominator)
 *   T3: flagOn=false preserves old denominator; flagOn=true uses reachable
 *   T4: reachableNumerator / reachableDenominator always computed (for audit events)
 *
 * Additional coverage:
 *   - optional psych-skipped phases count; required psych-skipped phases do not
 *   - empty phaseEligibility falls back to old values unchanged
 */

import { describe, it, expect } from "vitest";
import { computeReachableGateCounts } from "../../server/lib/runtime/phase-controller";
import type { PlannedPhase } from "../../server/lib/runtime/types";
import { PHASE_COMPLETION_THRESHOLD } from "../../server/lib/runtime/hard-withhold-utils";

// ── Fixture builders ──────────────────────────────────────────────────────────

/**
 * Builds a 24-phase eligibility array with:
 *  - 14 required/reachable phases (no prerequisites, no exclusions)
 *  - 5 inapplicable psych phases
 *  - 5 cascade-blocked phases whose sole prerequisite is inapplicable
 */
function build24PhaseEligibility(): PlannedPhase[] {
  const phases: PlannedPhase[] = [];
  for (let i = 1; i <= 14; i++) {
    phases.push({
      phaseId: `phase_${i}`,
      eligibility: "required",
      prerequisitePhaseIds: [],
      exclusionReason: null,
    });
  }
  for (let i = 1; i <= 5; i++) {
    phases.push({
      phaseId: `phase_psych_${i}`,
      eligibility: "inapplicable",
      prerequisitePhaseIds: [],
      exclusionReason: "psych_irrelevant",
    });
  }
  for (let i = 1; i <= 5; i++) {
    phases.push({
      phaseId: `phase_dep_${i}`,
      eligibility: "optional",
      prerequisitePhaseIds: ["phase_psych_1"],
      exclusionReason: null,
    });
  }
  return phases;
}

/** Builds a minimal structured audit-log entry for a single phase action. */
function makeLog(
  action: string,
  phaseId: string,
): { action: string; details: Record<string, unknown> } {
  return { action, details: { phaseId } };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("computeReachableGateCounts", () => {
  it("T1: 5 inapplicable + 5 cascade-blocked out of 24 → denominator = 14", () => {
    const phaseEligibility = build24PhaseEligibility();
    const result = computeReachableGateCounts({
      phaseEligibility,
      executedLogs: [],
      oldNumerator: 0,
      oldDenominator: 24,
      flagOn: true,
    });

    expect(result.reachableDenominator).toBe(14);
    expect(result.inapplicableCount).toBe(5);
    expect(result.cascadeBlockedCount).toBe(5);
    expect(result.gateDenominator).toBe(14);
  });

  it("T2: 10/10 dispatched passes (100%) is above threshold; old 10/24 is not", () => {
    // Task #2433: only dispatched phases count in the denominator. Of the 14
    // required phases, 10 have phase_passed logs; the other 4 are orphaned
    // (planned but never dispatched) and are excluded. Denominator = 10, not 14.
    const phaseEligibility = build24PhaseEligibility();
    const executedLogs = Array.from({ length: 10 }, (_, i) =>
      makeLog("phase_passed", `phase_${i + 1}`),
    );

    const result = computeReachableGateCounts({
      phaseEligibility,
      executedLogs,
      oldNumerator: 10,
      oldDenominator: 24,
      flagOn: true,
    });

    expect(result.gateNumerator).toBe(10);
    expect(result.gateDenominator).toBe(10);
    expect(result.orphanedPlannedCount).toBe(4);
    expect(result.gateNumerator / result.gateDenominator).toBeGreaterThanOrEqual(
      PHASE_COMPLETION_THRESHOLD,
    );
    expect(10 / 24).toBeLessThan(PHASE_COMPLETION_THRESHOLD);
  });

  it("T3: flagOn=false preserves old denominator; flagOn=true uses reachable", () => {
    const phaseEligibility = build24PhaseEligibility();
    const executedLogs = Array.from({ length: 10 }, (_, i) =>
      makeLog("phase_passed", `phase_${i + 1}`),
    );

    const resultOff = computeReachableGateCounts({
      phaseEligibility,
      executedLogs,
      oldNumerator: 10,
      oldDenominator: 24,
      flagOn: false,
    });
    expect(resultOff.gateNumerator).toBe(10);
    expect(resultOff.gateDenominator).toBe(24);

    const resultOn = computeReachableGateCounts({
      phaseEligibility,
      executedLogs,
      oldNumerator: 10,
      oldDenominator: 24,
      flagOn: true,
    });
    expect(resultOn.gateNumerator).toBe(10);
    // Task #2433: 4 undispatched required phases are orphaned → denominator = 10
    expect(resultOn.gateDenominator).toBe(10);
  });

  it("T4: reachableNumerator and reachableDenominator always computed (for audit events)", () => {
    const phaseEligibility = build24PhaseEligibility();
    const executedLogs = Array.from({ length: 8 }, (_, i) =>
      makeLog("phase_passed", `phase_${i + 1}`),
    );

    const result = computeReachableGateCounts({
      phaseEligibility,
      executedLogs,
      oldNumerator: 8,
      oldDenominator: 24,
      flagOn: false,
    });

    expect(result.gateDenominator).toBe(24);
    expect(result.gateNumerator).toBe(8);
    // Task #2433: 6 of the 14 required phases have no dispatch record (orphaned)
    // → reachableDenominator = 8 (only the 8 dispatched phases count)
    expect(result.reachableDenominator).toBe(8);
    expect(result.reachableNumerator).toBe(8);
    expect(result.inapplicableCount).toBe(5);
    expect(result.cascadeBlockedCount).toBe(5);
    expect(result.orphanedPlannedCount).toBe(6);
  });

  it("optional psych-skipped phases count; required psych-skipped do not", () => {
    const phases: PlannedPhase[] = [
      {
        phaseId: "phase_req",
        eligibility: "required",
        prerequisitePhaseIds: [],
        exclusionReason: null,
      },
      {
        phaseId: "phase_opt",
        eligibility: "optional",
        prerequisitePhaseIds: [],
        exclusionReason: null,
      },
    ];
    const executedLogs = [
      makeLog("phase_skipped_psych_irrelevant", "phase_req"),
      makeLog("phase_skipped_psych_irrelevant", "phase_opt"),
    ];

    const result = computeReachableGateCounts({
      phaseEligibility: phases,
      executedLogs,
      oldNumerator: 2,
      oldDenominator: 2,
      flagOn: true,
    });

    expect(result.reachableDenominator).toBe(2);
    expect(result.reachableNumerator).toBe(1);
    expect(result.gateNumerator).toBe(1);
    expect(result.gateDenominator).toBe(2);
  });

  it("T5: orphaned planned phases excluded — PAR regression (car-02 pattern)", () => {
    // Reproduces the car-02 (session 33228) denominator-inflation regression introduced
    // by Task #2383. The ExecutionPlan had 29 phases, only 17 dispatched (16 passed
    // + 1 failed). 12 phases were planned but never dispatched (orphaned).
    // Before Task #2433: 16/29 = 55% → FAIL (false negative).
    // After Task #2433:  16/17 = 94% → PASS (correct).
    const phases: PlannedPhase[] = [];
    for (let i = 1; i <= 29; i++) {
      phases.push({
        phaseId: `phase_${i}`,
        eligibility: "required",
        prerequisitePhaseIds: [],
        exclusionReason: null,
      });
    }
    // 16 phases passed, 1 failed, 12 never dispatched
    const executedLogs: Array<{ action: string; details: Record<string, unknown> }> = [];
    for (let i = 1; i <= 16; i++) {
      executedLogs.push(makeLog("phase_passed", `phase_${i}`));
    }
    executedLogs.push(makeLog("phase_failed", "phase_17"));
    // phases 18–29 have no log entry (orphaned)

    const result = computeReachableGateCounts({
      phaseEligibility: phases,
      executedLogs,
      oldNumerator: 17, // old code counted _synthesis; new excludes it
      oldDenominator: 17,
      flagOn: true,
    });

    expect(result.reachableDenominator).toBe(17);
    expect(result.reachableNumerator).toBe(16);
    expect(result.gateDenominator).toBe(17);
    expect(result.gateNumerator).toBe(16);
    expect(result.orphanedPlannedCount).toBe(12);
    expect(result.inapplicableCount).toBe(0);
    expect(result.cascadeBlockedCount).toBe(0);
    // 16/17 = 94.1% — above the 70% threshold
    expect(result.gateNumerator / result.gateDenominator).toBeGreaterThanOrEqual(
      PHASE_COMPLETION_THRESHOLD,
    );
    // Confirm the pre-fix ratio (16/29) would have failed
    expect(16 / 29).toBeLessThan(PHASE_COMPLETION_THRESHOLD);
  });

  it("empty phaseEligibility → falls back to old values unchanged", () => {
    const result = computeReachableGateCounts({
      phaseEligibility: [],
      executedLogs: [],
      oldNumerator: 5,
      oldDenominator: 10,
      flagOn: true,
    });

    expect(result.gateNumerator).toBe(5);
    expect(result.gateDenominator).toBe(10);
    expect(result.reachableNumerator).toBe(5);
    expect(result.reachableDenominator).toBe(10);
    expect(result.inapplicableCount).toBe(0);
    expect(result.cascadeBlockedCount).toBe(0);
  });
});
