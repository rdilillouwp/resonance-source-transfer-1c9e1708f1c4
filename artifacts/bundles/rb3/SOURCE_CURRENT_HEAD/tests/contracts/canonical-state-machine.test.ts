/**
 * Contract: the canonical session state machine.
 *
 * Encodes the complete set of allowed transitions and the immutability
 * of terminal states. Drift in storage.updateSessionStatus() against
 * these invariants surfaces here, before deploy.
 */

import { describe, it, expect } from "vitest";
import {
  PROTECTED_TERMINAL_STATUSES,
  NON_TERMINAL_TARGETS,
  evaluateTerminalGuard,
} from "../../server/lib/runtime/session-state-guards";
import {
  computeReportState,
} from "../../server/lib/runtime/report-state";

describe("Contract: canonical state machine", () => {
  it("the protected terminal set is the single source of truth", () => {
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

  it("the non-terminal target set is the single source of truth", () => {
    expect([...NON_TERMINAL_TARGETS].sort()).toEqual([
      "completed_with_errors",
      "finalizing",
      "in_progress",
      "running",
    ]);
  });

  it("every protected terminal × non-terminal target transition is blocked", () => {
    for (const t of PROTECTED_TERMINAL_STATUSES) {
      for (const tgt of NON_TERMINAL_TARGETS) {
        expect(evaluateTerminalGuard(t, tgt).updated).toBe(false);
      }
    }
  });

  it("admin override unlocks every transition", () => {
    for (const t of PROTECTED_TERMINAL_STATUSES) {
      for (const tgt of NON_TERMINAL_TARGETS) {
        expect(
          evaluateTerminalGuard(t, tgt, { adminOverride: true }).updated,
        ).toBe(true);
      }
    }
  });

  it("computeReportState maps every canonical status to a defined runStatus", () => {
    const allStatuses = [
      "completed",
      "completed_with_errors",
      "hardlocked_reviewable",
      "knowledge_gap",
      "degraded",
      "hardlocked",
      "failed",
      "in_progress",
      "running",
      "finalizing",
      "pending",
    ];
    for (const s of allStatuses) {
      const r = computeReportState(s, null, null, 80, null);
      expect(r.runStatus).toMatch(/completed|hardlocked|failed|running|pending/);
    }
  });

  it("knowledge_gap is a deliberate terminal state, never a failure", () => {
    // Direct guard: failed must not overwrite knowledge_gap.
    const r = evaluateTerminalGuard("knowledge_gap", "failed");
    expect(r.updated).toBe(false);
    expect(r.reason).toMatch(/protected terminal state/);
  });
});
