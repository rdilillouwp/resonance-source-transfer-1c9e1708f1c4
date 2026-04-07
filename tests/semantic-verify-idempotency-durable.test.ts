/**
 * Regression tests for the durable (DB-backed) idempotency guard on
 * semantic verification. This guard lives in phase-controller at the
 * call site, using phaseOutputHash + semanticVerdict from the
 * phaseExecutions row to detect cross-restart duplicate completion signals.
 *
 * These tests validate the guard's core logic in isolation without
 * spinning up the full phase-controller pipeline.
 */
import { describe, test, expect } from "vitest";
import { createHash } from "crypto";

function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

type SemanticVerdict = "pass" | "repairable" | "major_failure" | "skip";

interface PhaseExecutionRecord {
  phaseId: string;
  semanticVerdict: string | null;
  phaseOutputHash: string | null;
  coherenceScore: number | null;
}

interface SemanticVerificationResult {
  coherenceScore: number;
  contradictionDetected: boolean;
  unsupportedInference: boolean;
  verdict: SemanticVerdict;
  reason: string;
}

interface SkipEvent {
  action: string;
  phaseId: string;
  outputHash: string;
  cachedVerdict: string;
  cachedCoherence: number;
  reason: string;
}

/**
 * Inline replica of the durable idempotency pre-check logic from
 * phase-controller.ts. Tests validate this logic directly.
 */
function checkDurableIdempotency(
  currentOutput: string,
  existingExec: PhaseExecutionRecord | undefined,
  emittedEvents: SkipEvent[],
): { skipped: boolean; result: SemanticVerificationResult | null } {
  const currentOutputHash = hashText(currentOutput);

  if (
    existingExec?.semanticVerdict &&
    existingExec?.phaseOutputHash === currentOutputHash
  ) {
    const cachedVerdict = existingExec.semanticVerdict as SemanticVerdict;
    const cachedCoherence = existingExec.coherenceScore ?? 10;

    emittedEvents.push({
      action: "semantic_verify_skipped_duplicate",
      phaseId: existingExec.phaseId,
      outputHash: currentOutputHash.slice(0, 16),
      cachedVerdict,
      cachedCoherence,
      reason: "duplicate_completion_signal_cross_restart",
    });

    return {
      skipped: true,
      result: {
        coherenceScore: cachedCoherence,
        contradictionDetected: false,
        unsupportedInference: false,
        verdict: cachedVerdict,
        reason: "Duplicate completion signal — result restored from prior verification run",
      },
    };
  }

  return { skipped: false, result: null };
}

const PHASE_OUTPUT_A = "Phase 16 analysis: Acme Corp presents a high-conviction opportunity. Recommend proceed.";
const PHASE_OUTPUT_B = "Phase 16 revised analysis: additional risk factors. Conditional proceed only.";

describe("durable DB-backed idempotency pre-check", () => {
  test("skips verification when phaseOutputHash and semanticVerdict already match in DB", () => {
    const storedHash = hashText(PHASE_OUTPUT_A);
    const existingExec: PhaseExecutionRecord = {
      phaseId: "phase_16",
      semanticVerdict: "pass",
      phaseOutputHash: storedHash,
      coherenceScore: 9,
    };
    const events: SkipEvent[] = [];

    const { skipped, result } = checkDurableIdempotency(PHASE_OUTPUT_A, existingExec, events);

    expect(skipped).toBe(true);
    expect(result).not.toBeNull();
    expect(result!.verdict).toBe("pass");
    expect(result!.coherenceScore).toBe(9);
    expect(result!.reason).toMatch(/duplicate completion signal/i);
  });

  test("emits structured semantic_verify_skipped_duplicate event on skip", () => {
    const storedHash = hashText(PHASE_OUTPUT_A);
    const existingExec: PhaseExecutionRecord = {
      phaseId: "phase_16",
      semanticVerdict: "pass",
      phaseOutputHash: storedHash,
      coherenceScore: 9,
    };
    const events: SkipEvent[] = [];

    checkDurableIdempotency(PHASE_OUTPUT_A, existingExec, events);

    expect(events).toHaveLength(1);
    const evt = events[0];
    expect(evt.action).toBe("semantic_verify_skipped_duplicate");
    expect(evt.phaseId).toBe("phase_16");
    expect(evt.cachedVerdict).toBe("pass");
    expect(evt.cachedCoherence).toBe(9);
    expect(evt.reason).toBe("duplicate_completion_signal_cross_restart");
    expect(evt.outputHash).toHaveLength(16);
  });

  test("does not skip when output hash differs (genuine new output from retry)", () => {
    const storedHash = hashText(PHASE_OUTPUT_A);
    const existingExec: PhaseExecutionRecord = {
      phaseId: "phase_16",
      semanticVerdict: "pass",
      phaseOutputHash: storedHash,
      coherenceScore: 9,
    };
    const events: SkipEvent[] = [];

    const { skipped } = checkDurableIdempotency(PHASE_OUTPUT_B, existingExec, events);

    expect(skipped).toBe(false);
    expect(events).toHaveLength(0);
  });

  test("does not skip when semanticVerdict is null (first run)", () => {
    const existingExec: PhaseExecutionRecord = {
      phaseId: "phase_16",
      semanticVerdict: null,
      phaseOutputHash: null,
      coherenceScore: null,
    };
    const events: SkipEvent[] = [];

    const { skipped } = checkDurableIdempotency(PHASE_OUTPUT_A, existingExec, events);

    expect(skipped).toBe(false);
    expect(events).toHaveLength(0);
  });

  test("does not skip when no existing phase execution record found", () => {
    const events: SkipEvent[] = [];

    const { skipped } = checkDurableIdempotency(PHASE_OUTPUT_A, undefined, events);

    expect(skipped).toBe(false);
    expect(events).toHaveLength(0);
  });

  test("does not skip when hash matches but semanticVerdict is null", () => {
    const storedHash = hashText(PHASE_OUTPUT_A);
    const existingExec: PhaseExecutionRecord = {
      phaseId: "phase_16",
      semanticVerdict: null,
      phaseOutputHash: storedHash,
      coherenceScore: null,
    };
    const events: SkipEvent[] = [];

    const { skipped } = checkDurableIdempotency(PHASE_OUTPUT_A, existingExec, events);

    expect(skipped).toBe(false);
    expect(events).toHaveLength(0);
  });

  test("reconstructed result uses coherenceScore=10 when DB value is null", () => {
    const storedHash = hashText(PHASE_OUTPUT_A);
    const existingExec: PhaseExecutionRecord = {
      phaseId: "phase_16",
      semanticVerdict: "repairable",
      phaseOutputHash: storedHash,
      coherenceScore: null,
    };
    const events: SkipEvent[] = [];

    const { skipped, result } = checkDurableIdempotency(PHASE_OUTPUT_A, existingExec, events);

    expect(skipped).toBe(true);
    expect(result!.coherenceScore).toBe(10);
    expect(result!.verdict).toBe("repairable");
  });

  test("output hash covers the full content — same first 3000 chars but different tail produces distinct hash", () => {
    const sharedPrefix = "X".repeat(3001);
    const outputWithSuffixA = sharedPrefix + "_A_unique_tail";
    const outputWithSuffixB = sharedPrefix + "_B_unique_tail";

    const hashA = hashText(outputWithSuffixA);
    const hashB = hashText(outputWithSuffixB);

    expect(hashA).not.toBe(hashB);

    const existingExec: PhaseExecutionRecord = {
      phaseId: "phase_16",
      semanticVerdict: "pass",
      phaseOutputHash: hashA,
      coherenceScore: 9,
    };
    const events: SkipEvent[] = [];

    const { skipped } = checkDurableIdempotency(outputWithSuffixB, existingExec, events);

    expect(skipped).toBe(false);
  });
});
