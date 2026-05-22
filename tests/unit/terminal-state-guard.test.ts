import { describe, it, expect } from "vitest";
import {
  PROTECTED_TERMINAL_STATUSES,
  NON_TERMINAL_TARGETS,
  evaluateTerminalGuard,
} from "../../server/lib/runtime/session-state-guards";

describe("Terminal-state guard (Task #764 critical path)", () => {
  it("allows transitions when current status is non-terminal", () => {
    const r = evaluateTerminalGuard("in_progress", "completed");
    expect(r).toEqual({ updated: true });
  });

  for (const protectedStatus of PROTECTED_TERMINAL_STATUSES) {
    for (const target of NON_TERMINAL_TARGETS) {
      it(`blocks ${protectedStatus} → ${target} with structured reason`, () => {
        const r = evaluateTerminalGuard(protectedStatus, target);
        expect(r.updated).toBe(false);
        expect(r.reason).toMatch(/atomic guard|terminal state/);
        expect(r.reason).toContain(protectedStatus);
        expect(r.reason).toContain(target);
      });
    }
  }

  for (const protectedStatus of PROTECTED_TERMINAL_STATUSES) {
    if (protectedStatus === "failed") continue;
    it(`blocks failed from overwriting ${protectedStatus}`, () => {
      const r = evaluateTerminalGuard(protectedStatus, "failed");
      expect(r.updated).toBe(false);
      expect(r.reason).toMatch(/Blocked failed transition/);
      expect(r.reason).toContain(protectedStatus);
    });
  }

  it("admin override bypasses the guard", () => {
    const r = evaluateTerminalGuard("completed", "in_progress", { adminOverride: true });
    expect(r).toEqual({ updated: true });
  });

  it("PROTECTED_TERMINAL_STATUSES is the canonical, frozen set", () => {
    // Task #1639: completed_with_errors added — it is a fully terminal advisory
    // state that must not be downgraded by infrastructure paths.
    expect([...PROTECTED_TERMINAL_STATUSES].sort()).toEqual([
      "completed",
      "completed_with_errors",
      "failed",
      "hardlocked",
      "hardlocked_reviewable",
      "knowledge_gap",
    ]);
  });
});
