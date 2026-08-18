import { describe, expect, it } from "vitest";
import {
  classifySchedulerGroupDisposition,
  classifySchedulerPhaseResult,
  isSatisfiedPrerequisiteAuditAction,
  isSatisfiedPrerequisiteAuditEvent,
} from "../../../server/lib/runtime/phase-scheduler-semantics";
import {
  isPreSynthesisSchedulerBoundary,
  rebuildPendingPhaseGroups,
} from "../../../server/lib/runtime/phase-dependency-map";

describe("phase scheduler continuation semantics", () => {
  it("treats PARTIAL as degraded terminal progress, not a failed/missing phase", () => {
    expect(classifySchedulerPhaseResult({
      success: true,
      hardlocked: false,
      nextPhaseIndex: 8,
      completionSignal: { status: "PARTIAL" },
    })).toBe("degraded");
  });

  it("treats a generic timed-out phase's PARTIAL signal as degraded progress even when success=false", () => {
    expect(classifySchedulerPhaseResult({
      success: false,
      hardlocked: false,
      nextPhaseIndex: 9,
      completionSignal: { status: "PARTIAL" },
    })).toBe("degraded");
  });

  it("treats phase_degraded as a satisfied prerequisite", () => {
    expect(isSatisfiedPrerequisiteAuditAction("phase_degraded")).toBe(true);
    expect(isSatisfiedPrerequisiteAuditAction("phase_passed")).toBe(false);
    expect(isSatisfiedPrerequisiteAuditAction("phase_timed_out")).toBe(true);
    expect(isSatisfiedPrerequisiteAuditAction("phase_failed")).toBe(false);
  });

  it("uses post-semantic PASS/PARTIAL completion signals as canonical prerequisite receipts", () => {
    expect(isSatisfiedPrerequisiteAuditEvent({ action: "phase_passed", details: { phaseId: "phase_1" } })).toBe(false);
    expect(isSatisfiedPrerequisiteAuditEvent({ action: "phase_passed", details: { phaseId: "phase_1" } }, true)).toBe(true);
    expect(isSatisfiedPrerequisiteAuditEvent({ action: "phase_completion_signal", details: { status: "PASS" } })).toBe(true);
    expect(isSatisfiedPrerequisiteAuditEvent({ action: "phase_completion_signal", details: { status: "PARTIAL" } })).toBe(true);
    expect(isSatisfiedPrerequisiteAuditEvent({ action: "phase_completion_signal", details: { status: "BLOCKED" } })).toBe(false);
    expect(isSatisfiedPrerequisiteAuditEvent({ action: "phase_completion_signal", details: { status: "FAILED" } })).toBe(false);
  });

  it("continues independent scheduling after a terminal non-lock phase failure", () => {
    expect(classifySchedulerGroupDisposition([
      { status: "failed", isLockContention: false },
    ])).toBe("continue_with_failures");
  });

  it("defers to the peer on lock contention instead of counting the group done", () => {
    expect(classifySchedulerGroupDisposition([
      { status: "failed", isLockContention: true },
    ])).toBe("defer_peer");
  });

  it("continues after passed or degraded terminal progress", () => {
    expect(classifySchedulerGroupDisposition([
      { status: "passed" },
      { status: "degraded" },
    ])).toBe("continue");
  });

  it("rebuilds the pending frontier in revised route order before closing phases", () => {
    const groups = rebuildPendingPhaseGroups({
      phaseRoute: ["phase_1", "phase_17", "psych_1", "psych_2", "phase_19", "phase_24"],
      disposedPhaseIds: new Set(["phase_1", "phase_17"]),
      prerequisitePhaseIds: new Map<string, readonly string[]>([
        ["psych_1", []],
        ["psych_2", ["psych_1"]],
      ]),
    });

    expect(groups.flat()).toEqual(["psych_1", "psych_2", "phase_19", "phase_24"]);
    expect(groups.flat().indexOf("psych_2")).toBeLessThan(groups.flat().indexOf("phase_19"));
    expect(groups.flat().filter((phaseId) => phaseId === "psych_1")).toHaveLength(1);
  });

  it("fails closed instead of normalizing a duplicate revised route", () => {
    expect(() => rebuildPendingPhaseGroups({
      phaseRoute: ["phase_1", "psych_1", "psych_1", "phase_24"],
      disposedPhaseIds: new Set(["phase_1"]),
    })).toThrow("duplicate or empty phase ID");
  });

  it("opens convergence before closing work, never after final delivery", () => {
    const groups = [
      ["phase_1"],
      ["phase_17"],
      ["phase_19"],
      ["phase_24"],
    ];
    const closingPhaseIds = new Set(["phase_19", "phase_24"]);

    expect(isPreSynthesisSchedulerBoundary({
      groups,
      activeGroupIndex: 1,
      disposedPhaseIds: new Set(["phase_1", "phase_17"]),
      closingPhaseIds,
    })).toBe(true);

    expect(isPreSynthesisSchedulerBoundary({
      groups,
      activeGroupIndex: 3,
      disposedPhaseIds: new Set(groups.flat()),
      closingPhaseIds,
    })).toBe(false);
  });
});
