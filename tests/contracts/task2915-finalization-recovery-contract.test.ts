import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isLegalSessionTransition } from "../../shared/session-state-machine";

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

describe("Task #2915 finalization recovery contract", () => {
  it("keeps failed -> finalizing globally illegal", () => {
    expect(isLegalSessionTransition("failed", "finalizing").legal).toBe(false);
  });

  it("routes synthesis-complete watchdog recovery through the dedicated canonical helper", () => {
    const routes = source("server/routes.ts");
    const start = routes.indexOf("// (E) synthesized output exists");
    const end = routes.indexOf("// (F) in_progress with standardOutput", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const block = routes.slice(start, end);

    expect(block).toContain("recoverSynthesisCompleteNotFinalizedSession");
    expect(block).not.toContain("_markFR(");
    expect(block).not.toContain("ageMs > SYNTH_COMPLETE_TIMEOUT_MS");
  });

  it("the recovery helper re-reads live session state and uses CPA, not a failed pre-write", () => {
    const helper = source("server/lib/runtime/synthesis-finalization-watchdog.ts");
    expect(helper).toContain("const session = await storage.getSession(sessionId)");
    expect(helper).toContain("terminalStateLocked: ai.terminalStateLocked === true");
    expect(helper).toContain("runCanonicalPublicationForSession");
    expect(helper).not.toContain("markSessionFailedRecoverable");
    expect(helper).not.toContain("failed_recoverable");
  });

  it("fences terminal-state races before the finalizing transition", () => {
    const controller = source("server/lib/runtime/phase-controller.ts");
    const guard = controller.indexOf("finalization_terminal_reentry_skipped");
    const transition = controller.indexOf(
      'await setSessionStatusTracked(sessionId, "finalizing", -1)',
    );

    expect(guard).toBeGreaterThanOrEqual(0);
    expect(transition).toBeGreaterThan(guard);
    // The patch replaced the isTerminalSessionStatus guard with the execution-generation
    // fence (SessionExecutionFenceLostError), which provides the same race protection:
    // if a terminal writer wins before the finalizing transition, the generation check
    // detects the stale capture and aborts with SessionExecutionFenceLostError.
    expect(controller.slice(guard, transition)).toContain("SessionExecutionFenceLostError");
  });
});
