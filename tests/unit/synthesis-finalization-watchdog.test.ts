import { describe, expect, it } from "vitest";
import {
  DEFAULT_SYNTHESIS_FINALIZATION_GRACE_MS,
  evaluateSynthesisCompleteNotFinalizedRecovery,
  resolveSynthesisFinalizationAnchor,
} from "../../server/lib/runtime/synthesis-finalization-watchdog";

const MINUTE = 60_000;
const NOW = Date.parse("2026-08-13T21:19:08.000Z");

function iso(msAgo: number): string {
  return new Date(NOW - msAgo).toISOString();
}

describe("synthesis-complete watchdog finalization handoff", () => {
  it("does NOT recover a 23-minute session when synthesis finished only 35 seconds ago", () => {
    const decision = evaluateSynthesisCompleteNotFinalizedRecovery({
      status: "in_progress",
      hasSynthesizedOutput: true,
      terminalStateLocked: false,
      synthesisFinishedAt: iso(35_000),
      updatedAt: iso(30_000),
      nowMs: NOW,
    });

    expect(decision.shouldRecover).toBe(false);
    expect(decision.reason).toBe("within_grace_window");
    expect(decision.synthesisAgeMs).toBe(35_000);
    expect(decision.anchorSource).toBe("synthesisFinishedAt");
  });

  it("recovers only after synthesis itself has been stale longer than the grace window", () => {
    const decision = evaluateSynthesisCompleteNotFinalizedRecovery({
      status: "in_progress",
      hasSynthesizedOutput: true,
      terminalStateLocked: false,
      synthesisFinishedAt: iso(DEFAULT_SYNTHESIS_FINALIZATION_GRACE_MS + MINUTE),
      updatedAt: iso(5_000),
      nowMs: NOW,
    });

    expect(decision.shouldRecover).toBe(true);
    expect(decision.reason).toBe("eligible");
    expect(decision.synthesisAgeMs).toBe(DEFAULT_SYNTHESIS_FINALIZATION_GRACE_MS + MINUTE);
  });

  it("never recovers a session that has already moved to finalizing", () => {
    const decision = evaluateSynthesisCompleteNotFinalizedRecovery({
      status: "finalizing",
      hasSynthesizedOutput: true,
      terminalStateLocked: false,
      synthesisFinishedAt: iso(25 * MINUTE),
      nowMs: NOW,
    });

    expect(decision.shouldRecover).toBe(false);
    expect(decision.reason).toBe("not_in_progress");
  });

  it("never recovers a terminal failed session", () => {
    const decision = evaluateSynthesisCompleteNotFinalizedRecovery({
      status: "failed",
      hasSynthesizedOutput: true,
      terminalStateLocked: false,
      synthesisFinishedAt: iso(25 * MINUTE),
      nowMs: NOW,
    });

    expect(decision.shouldRecover).toBe(false);
    expect(decision.reason).toBe("not_in_progress");
  });

  it("never races a canonical terminal lock", () => {
    const decision = evaluateSynthesisCompleteNotFinalizedRecovery({
      status: "in_progress",
      hasSynthesizedOutput: true,
      terminalStateLocked: true,
      synthesisFinishedAt: iso(25 * MINUTE),
      nowMs: NOW,
    });

    expect(decision.shouldRecover).toBe(false);
    expect(decision.reason).toBe("terminal_state_locked");
  });

  it("requires a synthesized artifact", () => {
    const decision = evaluateSynthesisCompleteNotFinalizedRecovery({
      status: "in_progress",
      hasSynthesizedOutput: false,
      terminalStateLocked: false,
      synthesisFinishedAt: iso(25 * MINUTE),
      nowMs: NOW,
    });

    expect(decision.shouldRecover).toBe(false);
    expect(decision.reason).toBe("no_synthesized_output");
  });

  it("uses final_synthesis_completed as the legacy fallback when synthesisFinishedAt is absent", () => {
    const anchor = resolveSynthesisFinalizationAnchor({
      synthesisFinishedAt: null,
      finalSynthesisCompletedAt: iso(11 * MINUTE),
      updatedAt: iso(30 * MINUTE),
    });

    expect(anchor.anchorMs).toBe(NOW - 11 * MINUTE);
    expect(anchor.anchorSource).toBe("final_synthesis_completed");
  });

  it("uses updatedAt only as the final conservative legacy fallback", () => {
    const anchor = resolveSynthesisFinalizationAnchor({
      synthesisFinishedAt: null,
      finalSynthesisCompletedAt: null,
      updatedAt: iso(7 * MINUTE),
    });

    expect(anchor.anchorMs).toBe(NOW - 7 * MINUTE);
    expect(anchor.anchorSource).toBe("updatedAt");
  });

  it("refuses recovery when no valid completion anchor exists", () => {
    const decision = evaluateSynthesisCompleteNotFinalizedRecovery({
      status: "in_progress",
      hasSynthesizedOutput: true,
      terminalStateLocked: false,
      synthesisFinishedAt: "not-a-date",
      finalSynthesisCompletedAt: "also-not-a-date",
      updatedAt: null,
      nowMs: NOW,
    });

    expect(decision.shouldRecover).toBe(false);
    expect(decision.reason).toBe("missing_completion_anchor");
  });
});
