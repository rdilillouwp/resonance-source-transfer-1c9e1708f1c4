import { describe, expect, it } from "vitest";
import {
  classifySchedulerGroupDisposition,
  classifySchedulerPhaseResult,
  isSatisfiedPrerequisiteAuditAction,
  isSatisfiedPrerequisiteAuditEvent,
} from "../../../server/lib/runtime/phase-scheduler-semantics";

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
});
