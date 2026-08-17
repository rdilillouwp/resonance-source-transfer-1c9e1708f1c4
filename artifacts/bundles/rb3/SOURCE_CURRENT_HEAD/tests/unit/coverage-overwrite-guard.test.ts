/**
 * Task #1022 — Unit test for the executionCoverage write-once guard.
 *
 * Pins the contract enforced by `checkExecutionCoverageOverwrite`, the
 * pure helper used by `storage.updateSessionAdaptiveIntelligence` to
 * lock the canonical `adaptiveIntelligence.executionCoverage` record
 * after it is first persisted.
 */

import { describe, it, expect } from "vitest";
import { checkExecutionCoverageOverwrite } from "../../server/lib/runtime/adaptive-intelligence-guards";

const COVERAGE_A = {
  enforcement_coverage_ratio: 0.5,
  route_required_enforcement_skipped: false,
  required_phases: ["phase_a", "phase_b"],
  executed_phases: ["phase_a"],
  skipped_phases: [],
};

const COVERAGE_A_REORDERED_KEYS = {
  // Same content as COVERAGE_A, but object key order shuffled. Deep
  // equality must treat these as equal (no false-positive overwrite).
  executed_phases: ["phase_a"],
  required_phases: ["phase_a", "phase_b"],
  skipped_phases: [],
  route_required_enforcement_skipped: false,
  enforcement_coverage_ratio: 0.5,
};

const COVERAGE_B_DIVERGENT = {
  enforcement_coverage_ratio: 1.0,
  route_required_enforcement_skipped: false,
  required_phases: ["phase_a", "phase_b"],
  executed_phases: ["phase_a", "phase_b"],
  skipped_phases: [],
};

describe("Task #1022 — executionCoverage overwrite guard", () => {
  it("allows the first write when no coverage is persisted", () => {
    const decision = checkExecutionCoverageOverwrite(
      {},
      { executionCoverage: COVERAGE_A },
    );
    expect(decision.action).toBe("allow");
  });

  it("allows writes that don't touch executionCoverage even after lock", () => {
    const decision = checkExecutionCoverageOverwrite(
      { executionCoverage: COVERAGE_A },
      { deliveryState: "synthesizing" },
    );
    expect(decision.action).toBe("allow");
  });

  it("treats a deeply-equal re-write as an idempotent no-op", () => {
    const decision = checkExecutionCoverageOverwrite(
      { executionCoverage: COVERAGE_A },
      { executionCoverage: COVERAGE_A_REORDERED_KEYS },
    );
    expect(decision.action).toBe("noop_idempotent");
  });

  it("rejects a divergent overwrite and surfaces both payloads", () => {
    const decision = checkExecutionCoverageOverwrite(
      { executionCoverage: COVERAGE_A },
      { executionCoverage: COVERAGE_B_DIVERGENT },
    );
    expect(decision.action).toBe("reject");
    if (decision.action === "reject") {
      expect(decision.existing).toEqual(COVERAGE_A);
      expect(decision.rejected).toEqual(COVERAGE_B_DIVERGENT);
    }
  });

  it("treats existing=null as 'no lock yet' and allows the first write", () => {
    const decision = checkExecutionCoverageOverwrite(
      { executionCoverage: null },
      { executionCoverage: COVERAGE_A },
    );
    expect(decision.action).toBe("allow");
  });

  it("rejects an attempt to clear the persisted record (incoming=null)", () => {
    // Once locked, even a null overwrite is treated as divergent — callers
    // must not silently blank out the canonical record.
    const decision = checkExecutionCoverageOverwrite(
      { executionCoverage: COVERAGE_A },
      { executionCoverage: null },
    );
    expect(decision.action).toBe("reject");
  });
});
