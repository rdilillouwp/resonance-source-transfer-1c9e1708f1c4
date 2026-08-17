import { describe, it, expect } from "vitest";
import {
  validateCompletionInvariants,
  evaluateTerminalGuard,
  shouldReclassifyCompletedAsGhost,
  classifyGhostInProgress,
  PROTECTED_TERMINAL_STATUSES,
  NON_TERMINAL_TARGETS,
} from "../../server/lib/runtime/session-state-guards";

describe("validateCompletionInvariants (#726, #799)", () => {
  it("returns no violations for a valid completed session", () => {
    const violations = validateCompletionInvariants({
      status: "completed",
      standardOutput: "This is a valid baseline output with substantive content.",
      synthesizedOutput: "This is a valid synthesized output.",
    });
    expect(violations).toHaveLength(0);
  });

  it("flags empty standardOutput on completed session", () => {
    const violations = validateCompletionInvariants({
      status: "completed",
      standardOutput: "",
      synthesizedOutput: "valid synth",
    });
    expect(violations).toHaveLength(1);
    expect(violations[0].field).toBe("standardOutput");
    expect(violations[0].reason).toContain("cannot be saved as completed");
  });

  it("flags null standardOutput on completed session", () => {
    const violations = validateCompletionInvariants({
      status: "completed",
      standardOutput: null,
      synthesizedOutput: "valid synth",
    });
    expect(violations).toHaveLength(1);
    expect(violations[0].field).toBe("standardOutput");
  });

  it("flags whitespace-only standardOutput", () => {
    const violations = validateCompletionInvariants({
      status: "completed",
      standardOutput: "   \n  \t  ",
      synthesizedOutput: "valid",
    });
    expect(violations).toHaveLength(1);
  });

  it("applies to completed_with_errors status too", () => {
    const violations = validateCompletionInvariants({
      status: "completed_with_errors",
      standardOutput: "",
    });
    expect(violations).toHaveLength(1);
  });

  it("does not apply to non-completed statuses", () => {
    const violations = validateCompletionInvariants({
      status: "in_progress",
      standardOutput: "",
    });
    expect(violations).toHaveLength(0);
  });

  it("does not apply to hardlocked sessions", () => {
    const violations = validateCompletionInvariants({
      status: "hardlocked",
      standardOutput: "",
    });
    expect(violations).toHaveLength(0);
  });
});

describe("evaluateTerminalGuard", () => {
  it("blocks non-terminal targets from overwriting terminal status", () => {
    const result = evaluateTerminalGuard("completed", "in_progress");
    expect(result.updated).toBe(false);
    expect(result.reason).toContain("Blocked");
  });

  it("allows transition when adminOverride is true", () => {
    const result = evaluateTerminalGuard("completed", "in_progress", { adminOverride: true });
    expect(result.updated).toBe(true);
  });

  it("blocks completed → completed_with_errors (completed_with_errors is in NON_TERMINAL_TARGETS)", () => {
    const result = evaluateTerminalGuard("completed", "completed_with_errors");
    expect(result.updated).toBe(false);
  });

  it("blocks completed → completed transition (same terminal state)", () => {
    const result = evaluateTerminalGuard("completed", "completed");
    expect(result.updated).toBe(true);
  });

  it("allows in_progress → completed", () => {
    const result = evaluateTerminalGuard("in_progress", "completed");
    expect(result.updated).toBe(true);
  });
});

describe("shouldReclassifyCompletedAsGhost", () => {
  it("reclassifies when no session input and no phase executions", () => {
    expect(shouldReclassifyCompletedAsGhost({ hasSessionInput: false, phaseExecutionCount: 0 })).toBe(true);
  });

  it("does not reclassify when session has input", () => {
    expect(shouldReclassifyCompletedAsGhost({ hasSessionInput: true, phaseExecutionCount: 0 })).toBe(false);
  });

  it("does not reclassify when session has phase executions", () => {
    expect(shouldReclassifyCompletedAsGhost({ hasSessionInput: false, phaseExecutionCount: 1 })).toBe(false);
  });
});

describe("classifyGhostInProgress", () => {
  it("returns no_input_recorded when session has no input", () => {
    const result = classifyGhostInProgress({
      hasSessionInput: false,
      phaseExecutionCount: 0,
      mostRecentHeartbeatAgeMs: null,
      sessionAgeMs: 90_000,
    });
    expect(result).toBe("no_input_recorded");
  });

  it("returns execution_pipeline_stalled for old sessions without execution", () => {
    const result = classifyGhostInProgress({
      hasSessionInput: true,
      phaseExecutionCount: 0,
      mostRecentHeartbeatAgeMs: null,
      sessionAgeMs: 130_000,
    });
    expect(result).toBe("execution_pipeline_stalled");
  });

  it("returns null for healthy in-progress session", () => {
    const result = classifyGhostInProgress({
      hasSessionInput: true,
      phaseExecutionCount: 3,
      mostRecentHeartbeatAgeMs: 10_000,
      sessionAgeMs: 30_000,
    });
    expect(result).toBeNull();
  });
});

describe("status constants", () => {
  it("PROTECTED_TERMINAL_STATUSES contains expected values", () => {
    expect(PROTECTED_TERMINAL_STATUSES.has("completed")).toBe(true);
    expect(PROTECTED_TERMINAL_STATUSES.has("failed")).toBe(true);
    expect(PROTECTED_TERMINAL_STATUSES.has("hardlocked")).toBe(true);
    expect(PROTECTED_TERMINAL_STATUSES.has("hardlocked_reviewable")).toBe(true);
    expect(PROTECTED_TERMINAL_STATUSES.has("knowledge_gap")).toBe(true);
    expect(PROTECTED_TERMINAL_STATUSES.has("in_progress")).toBe(false);
  });

  it("NON_TERMINAL_TARGETS contains expected values", () => {
    expect(NON_TERMINAL_TARGETS.has("in_progress")).toBe(true);
    expect(NON_TERMINAL_TARGETS.has("running")).toBe(true);
    expect(NON_TERMINAL_TARGETS.has("finalizing")).toBe(true);
    expect(NON_TERMINAL_TARGETS.has("completed")).toBe(false);
  });
});
