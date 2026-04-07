import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
}));

import { callModel } from "../server/lib/runtime/providers";
import {
  runInterPhaseSemanticVerification,
  _resetVerificationCacheForTesting,
  type SemanticVerificationResult,
} from "../server/lib/runtime/semantic-verifier";

const mockCallModel = vi.mocked(callModel);

const PRIOR_SUMMARY = "Prior phase 1 output: the company has strong fundamentals and growing revenue. ".repeat(5);
const USER_INPUT = "Evaluate Acme Corp acquisition opportunity.";
const PHASE_OUTPUT_A = "Phase 16 analysis: based on prior evidence, Acme Corp presents a high-conviction opportunity with 9/10 coherence. Recommend proceed.";
const PHASE_OUTPUT_B = "Phase 16 revised analysis: additional risk factors identified — recommendation changes to conditional proceed, pending regulatory review. This content differs substantially from the original to ensure a distinct output hash.";

function makeModelResponse(verdict: string, score: number, reason: string): ReturnType<typeof callModel> {
  return Promise.resolve({
    output: JSON.stringify({
      coherence_score: score,
      contradiction_detected: false,
      unsupported_inference: false,
      verdict,
      reason,
      failure_context: "",
    }),
    usage: { input_tokens: 100, output_tokens: 50 },
  }) as ReturnType<typeof callModel>;
}

describe("semantic-verifier idempotency guard", () => {
  beforeEach(() => {
    _resetVerificationCacheForTesting();
    vi.clearAllMocks();
  });

  afterEach(() => {
    _resetVerificationCacheForTesting();
  });

  test("runs model exactly once for same session + phase + output on sequential calls", async () => {
    mockCallModel.mockImplementation(() => makeModelResponse("pass", 9, "Consistent."));

    const first: SemanticVerificationResult = await runInterPhaseSemanticVerification(
      73, "phase_16", PHASE_OUTPUT_A, PRIOR_SUMMARY, USER_INPUT, 8,
    );
    const second: SemanticVerificationResult = await runInterPhaseSemanticVerification(
      73, "phase_16", PHASE_OUTPUT_A, PRIOR_SUMMARY, USER_INPUT, 8,
    );

    expect(first.verdict).toBe("pass");
    expect(first.coherenceScore).toBe(9);
    expect(second.verdict).toBe("pass");
    expect(second.coherenceScore).toBe(9);
    expect(mockCallModel).toHaveBeenCalledTimes(1);
  });

  test("duplicate call returns identical result object", async () => {
    mockCallModel.mockImplementation(() => makeModelResponse("pass", 8, "Looks good."));

    const first: SemanticVerificationResult = await runInterPhaseSemanticVerification(
      73, "phase_16", PHASE_OUTPUT_A, PRIOR_SUMMARY, USER_INPUT, 8,
    );
    const second: SemanticVerificationResult = await runInterPhaseSemanticVerification(
      73, "phase_16", PHASE_OUTPUT_A, PRIOR_SUMMARY, USER_INPUT, 8,
    );

    expect(first).toEqual(second);
    expect(mockCallModel).toHaveBeenCalledTimes(1);
  });

  test("concurrent duplicate calls share one Promise and invoke model exactly once", async () => {
    let resolveModel!: (value: Awaited<ReturnType<typeof callModel>>) => void;
    const controlledPromise = new Promise<Awaited<ReturnType<typeof callModel>>>(
      (resolve) => { resolveModel = resolve; },
    ) as ReturnType<typeof callModel>;

    mockCallModel.mockReturnValue(controlledPromise);

    const p1 = runInterPhaseSemanticVerification(73, "phase_16", PHASE_OUTPUT_A, PRIOR_SUMMARY, USER_INPUT, 8);
    const p2 = runInterPhaseSemanticVerification(73, "phase_16", PHASE_OUTPUT_A, PRIOR_SUMMARY, USER_INPUT, 8);
    const p3 = runInterPhaseSemanticVerification(73, "phase_16", PHASE_OUTPUT_A, PRIOR_SUMMARY, USER_INPUT, 8);

    resolveModel({
      output: JSON.stringify({
        coherence_score: 9,
        contradiction_detected: false,
        unsupported_inference: false,
        verdict: "pass",
        reason: "Concurrent consistent.",
        failure_context: "",
      }),
      usage: { input_tokens: 100, output_tokens: 50 },
    } as Awaited<ReturnType<typeof callModel>>);

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);

    expect(r1.verdict).toBe("pass");
    expect(r2.verdict).toBe("pass");
    expect(r3.verdict).toBe("pass");
    expect(mockCallModel).toHaveBeenCalledTimes(1);
  });

  test("phase retry with genuinely new output triggers fresh verification", async () => {
    mockCallModel
      .mockImplementationOnce(() => makeModelResponse("pass", 9, "First output: consistent."))
      .mockImplementationOnce(() => makeModelResponse("pass", 7, "Second output: also consistent."));

    const firstVerification: SemanticVerificationResult = await runInterPhaseSemanticVerification(
      73, "phase_16", PHASE_OUTPUT_A, PRIOR_SUMMARY, USER_INPUT, 8,
    );
    const secondVerification: SemanticVerificationResult = await runInterPhaseSemanticVerification(
      73, "phase_16", PHASE_OUTPUT_B, PRIOR_SUMMARY, USER_INPUT, 8,
    );

    expect(firstVerification.reason).toContain("First output");
    expect(secondVerification.reason).toContain("Second output");
    expect(mockCallModel).toHaveBeenCalledTimes(2);
  });

  test("different sessions with same phase and output are independent verification units", async () => {
    mockCallModel
      .mockImplementationOnce(() => makeModelResponse("pass", 9, "Session 73 result."))
      .mockImplementationOnce(() => makeModelResponse("pass", 8, "Session 74 result."));

    const session73: SemanticVerificationResult = await runInterPhaseSemanticVerification(
      73, "phase_16", PHASE_OUTPUT_A, PRIOR_SUMMARY, USER_INPUT, 8,
    );
    const session74: SemanticVerificationResult = await runInterPhaseSemanticVerification(
      74, "phase_16", PHASE_OUTPUT_A, PRIOR_SUMMARY, USER_INPUT, 8,
    );

    expect(mockCallModel).toHaveBeenCalledTimes(2);
    expect(session73.reason).toContain("Session 73");
    expect(session74.reason).toContain("Session 74");
  });

  test("error/timeout path result is cached so repeated failures do not re-invoke model", async () => {
    mockCallModel.mockImplementation(
      () => Promise.reject(new Error("Semantic verification timed out after 15s")) as ReturnType<typeof callModel>,
    );

    const first: SemanticVerificationResult = await runInterPhaseSemanticVerification(
      73, "phase_16", PHASE_OUTPUT_A, PRIOR_SUMMARY, USER_INPUT, 8,
    );

    expect(first.verdict).toBe("skip");

    const second: SemanticVerificationResult = await runInterPhaseSemanticVerification(
      73, "phase_16", PHASE_OUTPUT_A, PRIOR_SUMMARY, USER_INPUT, 8,
    );

    expect(second.verdict).toBe("skip");
    expect(mockCallModel).toHaveBeenCalledTimes(1);
  });
});
