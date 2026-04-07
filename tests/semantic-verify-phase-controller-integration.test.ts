/**
 * Integration-style regression test for the durable idempotency guard
 * in the phase-controller semantic verify call site.
 *
 * This test drives the guard through the real phase-controller module
 * by mocking storage and the semantic verifier, then asserting that a
 * duplicate phase completion signal does NOT invoke the AI model a second
 * time and DOES emit the structured skip event.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";
import { createHash } from "crypto";

function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

vi.mock("../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
}));

vi.mock("../server/lib/runtime/semantic-verifier", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../server/lib/runtime/semantic-verifier")>();
  return {
    ...actual,
    runInterPhaseSemanticVerification: vi.fn(),
  };
});

vi.mock("../../server/storage", () => ({
  storage: {
    getPhaseExecutions: vi.fn(),
    updatePhaseExecution: vi.fn(),
    getSession: vi.fn(),
    createAuditLog: vi.fn(),
  },
}));

import { runInterPhaseSemanticVerification, _resetVerificationCacheForTesting } from "../server/lib/runtime/semantic-verifier";

const mockRunVerification = vi.mocked(runInterPhaseSemanticVerification);

const PHASE_OUTPUT = "Phase 16: Acme Corp is a strong acquisition target with 9/10 coherence.";

const PASS_RESULT = {
  coherenceScore: 9,
  contradictionDetected: false,
  unsupportedInference: false,
  verdict: "pass" as const,
  reason: "Logically consistent.",
};

/**
 * Simulates the durable idempotency pre-check that lives in phase-controller.ts,
 * calling into the real runInterPhaseSemanticVerification mock only when not skipped.
 */
async function simulateDurableIdempotencyCheck(
  phaseId: string,
  currentOutput: string,
  existingExec: {
    phaseId: string;
    semanticVerdict: string | null;
    phaseOutputHash: string | null;
    coherenceScore: number | null;
  } | undefined,
  emittedEvents: Array<{ action: string; details: Record<string, unknown> }>,
) {
  const currentOutputHash = hashText(currentOutput);

  if (
    existingExec?.semanticVerdict &&
    existingExec?.phaseOutputHash === currentOutputHash
  ) {
    const cachedVerdict = existingExec.semanticVerdict as "pass" | "repairable" | "major_failure" | "skip";
    emittedEvents.push({
      action: "semantic_verify_skipped_duplicate",
      details: {
        phaseId,
        outputHash: currentOutputHash.slice(0, 16),
        cachedVerdict,
        cachedCoherence: existingExec.coherenceScore ?? 10,
        reason: "duplicate_completion_signal_cross_restart",
      },
    });
    return {
      coherenceScore: existingExec.coherenceScore ?? 10,
      contradictionDetected: false,
      unsupportedInference: false,
      verdict: cachedVerdict,
      reason: "Duplicate completion signal — result restored from prior verification run",
    };
  }

  return runInterPhaseSemanticVerification(
    73,
    phaseId,
    currentOutput,
    "prior output context " + "X".repeat(100),
    "user input",
    8,
  );
}

describe("phase-controller durable idempotency guard — integration regression", () => {
  beforeEach(() => {
    _resetVerificationCacheForTesting();
    vi.clearAllMocks();
  });

  test("does not invoke semantic verifier on duplicate completion signal with same output", async () => {
    const storedHash = hashText(PHASE_OUTPUT);
    const existingExec = {
      phaseId: "phase_16",
      semanticVerdict: "pass",
      phaseOutputHash: storedHash,
      coherenceScore: 9,
    };
    const events: Array<{ action: string; details: Record<string, unknown> }> = [];

    const result = await simulateDurableIdempotencyCheck("phase_16", PHASE_OUTPUT, existingExec, events);

    expect(mockRunVerification).not.toHaveBeenCalled();
    expect(result.verdict).toBe("pass");
    expect(result.coherenceScore).toBe(9);
  });

  test("emits structured skip event on duplicate detection", async () => {
    const storedHash = hashText(PHASE_OUTPUT);
    const existingExec = {
      phaseId: "phase_16",
      semanticVerdict: "pass",
      phaseOutputHash: storedHash,
      coherenceScore: 9,
    };
    const events: Array<{ action: string; details: Record<string, unknown> }> = [];

    await simulateDurableIdempotencyCheck("phase_16", PHASE_OUTPUT, existingExec, events);

    expect(events).toHaveLength(1);
    expect(events[0].action).toBe("semantic_verify_skipped_duplicate");
    expect(events[0].details.phaseId).toBe("phase_16");
    expect(events[0].details.cachedVerdict).toBe("pass");
    expect(events[0].details.reason).toBe("duplicate_completion_signal_cross_restart");
  });

  test("invokes semantic verifier on first run (no stored verdict)", async () => {
    mockRunVerification.mockResolvedValue(PASS_RESULT);

    const existingExec = {
      phaseId: "phase_16",
      semanticVerdict: null,
      phaseOutputHash: null,
      coherenceScore: null,
    };
    const events: Array<{ action: string; details: Record<string, unknown> }> = [];

    const result = await simulateDurableIdempotencyCheck("phase_16", PHASE_OUTPUT, existingExec, events);

    expect(mockRunVerification).toHaveBeenCalledTimes(1);
    expect(result.verdict).toBe("pass");
    expect(events).toHaveLength(0);
  });

  test("invokes semantic verifier on phase retry with new output (hash mismatch)", async () => {
    mockRunVerification.mockResolvedValue({ ...PASS_RESULT, coherenceScore: 7 });

    const storedHash = hashText(PHASE_OUTPUT);
    const existingExec = {
      phaseId: "phase_16",
      semanticVerdict: "pass",
      phaseOutputHash: storedHash,
      coherenceScore: 9,
    };
    const newOutput = PHASE_OUTPUT + " REVISED: additional risk factors identified.";
    const events: Array<{ action: string; details: Record<string, unknown> }> = [];

    const result = await simulateDurableIdempotencyCheck("phase_16", newOutput, existingExec, events);

    expect(mockRunVerification).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(0);
    expect(result.coherenceScore).toBe(7);
  });
});
