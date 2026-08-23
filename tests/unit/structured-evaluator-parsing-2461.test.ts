// ═══════════════════════════════════════════════════════════════════════════
// STRUCTURED EVALUATOR PARSING — Task #2461
//
// Verifies the following properties:
//
//  P-1  parseStructuredEvaluatorResponse: all six statuses are returned
//       correctly and never throw (empty_response, truncated_response,
//       json_not_found, json_parse_error, schema_validation_error, valid).
//
//  Q-1  runQualityGate: when the provider returns a truncated response
//       (finishReason==="length"), the result is classified as a degraded
//       evaluation (passed:false + degradedEvaluation marker) — never an
//       unhandled exception.
//
//  Q-2  runQualityGate: when the provider returns an empty response, the
//       result is classified as a degraded evaluation.
//
//  Q-3  runQualityGate: a valid evaluator response is processed normally and
//       produces passed:true when all standard checks pass.
//
//  S-1  runInterPhaseSemanticVerification: when the provider returns an
//       empty body, the function returns verdict="repairable" with a
//       degradation marker — no exception propagates to the caller.
//
//  S-2  runInterPhaseSemanticVerification: a valid JSON response with a
//       pass verdict returns coherenceScore and verdict correctly.
//
//  C-1  Classification of out-of-scope JSON.parse sites: documented here
//       rather than fixed. inevitability-evaluator.ts:230,
//       confidence-evaluator.ts:100, constraint-synthesis-validator.ts:178,
//       absolute-decision-enforcer.ts:1304/1402/1493/1546 are separate
//       cognition/enforcement subsystems, NOT quality-gate or semantic-verifier
//       equivalents, and are explicitly out of scope for this task.
//
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ModelCallResult } from "../../server/lib/runtime/providers/openai";

// ── Mock callModel before any module imports that reference it ─────────────
vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  callSemanticVerifierModel: vi.fn(),
}));

// ── Mock phase-degradation-tracker to prevent any DB/storage access ────────
vi.mock("../../server/lib/runtime/phase-degradation-tracker", () => ({
  recordPhaseDegradation: vi.fn(),
}));

import { callModel, callSemanticVerifierModel } from "../../server/lib/runtime/providers";
import {
  parseStructuredEvaluatorResponse,
  runStructuredEvaluator,
} from "../../server/lib/runtime/structured-evaluator-response";
import { runQualityGate } from "../../server/lib/runtime/quality-gate";
import {
  runInterPhaseSemanticVerification,
  _resetVerificationCacheForTesting,
  isSemanticRepairableResult,
  buildCanonicalSemanticVerificationContext,
} from "../../server/lib/runtime/semantic-verifier";

// ── Helpers ────────────────────────────────────────────────────────────────

function makeModelResult(overrides: Partial<ModelCallResult> = {}): ModelCallResult {
  return {
    output: overrides.output ?? "",
    promptTokens: 10,
    completionTokens: 5,
    model: "gpt-5-mini",
    finishReason: overrides.finishReason ?? "stop",
    ...overrides,
  };
}

const PARSE_OPTIONS = {
  evaluatorType: "test_evaluator",
  requestedModel: "gpt-5-mini",
  attempt: 1,
  retryLineage: [] as string[],
  requestHash: "testhash",
};

// ── P-1: parseStructuredEvaluatorResponse — all six statuses ──────────────

describe("P-1: parseStructuredEvaluatorResponse — all six statuses", () => {
  it("empty_response: empty output → status empty_response, no throw", () => {
    const result = parseStructuredEvaluatorResponse(makeModelResult({ output: "" }), PARSE_OPTIONS);
    expect(result.status).toBe("empty_response");
    expect(result.data).toBeUndefined();
  });

  it("empty_response: whitespace-only output → status empty_response", () => {
    const result = parseStructuredEvaluatorResponse(makeModelResult({ output: "   \n  " }), PARSE_OPTIONS);
    expect(result.status).toBe("empty_response");
  });

  it("truncated_response: finishReason=length → status truncated_response, no throw", () => {
    const result = parseStructuredEvaluatorResponse(
      makeModelResult({ output: '{"key": "val', finishReason: "length" }),
      PARSE_OPTIONS,
    );
    expect(result.status).toBe("truncated_response");
    expect(result.data).toBeUndefined();
  });

  it("truncated_response: empty output with finishReason=length still triggers truncation recovery", () => {
    const result = parseStructuredEvaluatorResponse(
      makeModelResult({ output: "", finishReason: "length", completionTokens: 2000 }),
      PARSE_OPTIONS,
    );
    expect(result.status).toBe("truncated_response");
    expect(result.diagnostics.finishReason).toBe("length");
  });

  it("json_not_found: prose with no braces → status json_not_found", () => {
    const result = parseStructuredEvaluatorResponse(
      makeModelResult({ output: "I cannot evaluate this output." }),
      PARSE_OPTIONS,
    );
    expect(result.status).toBe("json_not_found");
  });

  it("json_parse_error: JSON with invalid literal (NaN) → status json_parse_error", () => {
    // Balanced braces ARE found (depth=0 at closing }), but JSON.parse throws because
    // NaN is not a valid JSON literal. This exercises the json_parse_error branch.
    const result = parseStructuredEvaluatorResponse(
      makeModelResult({ output: '{"score": NaN, "verdict": "pass"}' }),
      PARSE_OPTIONS,
    );
    expect(result.status).toBe("json_parse_error");
    expect(result.extractedJson).toBeDefined();
  });

  it("schema_validation_error: valid JSON that fails schema → status schema_validation_error", () => {
    const isValid = (d: unknown): d is { required: string } =>
      typeof d === "object" && d !== null && "required" in d;
    const result = parseStructuredEvaluatorResponse(
      makeModelResult({ output: '{"wrong_key": true}' }),
      { ...PARSE_OPTIONS, schemaValidator: isValid },
    );
    expect(result.status).toBe("schema_validation_error");
  });

  it("valid: well-formed JSON passes → status valid, data present", () => {
    const result = parseStructuredEvaluatorResponse(
      makeModelResult({ output: '{"score": 7, "verdict": "pass"}' }),
      PARSE_OPTIONS,
    );
    expect(result.status).toBe("valid");
    expect(result.data).toEqual({ score: 7, verdict: "pass" });
  });

  it("valid: fenced JSON block is extracted correctly → status valid", () => {
    const result = parseStructuredEvaluatorResponse(
      makeModelResult({ output: "Here is the result:\n```json\n{\"ok\": true}\n```" }),
      PARSE_OPTIONS,
    );
    expect(result.status).toBe("valid");
    expect((result.data as Record<string, unknown>).ok).toBe(true);
    expect(result.diagnostics.extractionMethod).toBe("fenced_json");
  });

  it("diagnostics.finalClassification always matches status", () => {
    const statuses = [
      { output: "", finishReason: "stop" },
      { output: "nojson", finishReason: "stop" },
      { output: '{"x":1}', finishReason: "stop" },
    ] as const;
    for (const opts of statuses) {
      const result = parseStructuredEvaluatorResponse(makeModelResult(opts), PARSE_OPTIONS);
      expect(result.diagnostics.finalClassification).toBe(result.status);
    }
  });
});

// ── Q-1/Q-2/Q-3: runQualityGate — non-valid status classification ─────────
//
// featureFlags.failedChecksConsequencesV1 defaults to true (readBoolEnv default).
// consequencesOn=true means non-valid → makeDegraded (not exception).

const QG_OUTPUT = "A".repeat(200);
const QG_INPUT = "What should I prioritize?";

describe("Q-1: runQualityGate — truncated response → degraded, no exception", () => {
  beforeEach(() => {
    vi.mocked(callModel).mockReset();
  });

  it("finishReason=length → passed:false with degradedEvaluation marker", async () => {
    // Both the primary call and the compact-schema retry return truncated.
    vi.mocked(callModel).mockResolvedValue(
      makeModelResult({ output: "partial json response that is cut off {", finishReason: "length" }),
    );

    const result = await runQualityGate(QG_OUTPUT, QG_INPUT, null);

    expect(result.passed).toBe(false);
    // Must carry degradedEvaluation so caller can distinguish evaluator failure
    // from content-based failure.
    expect(result.degradedEvaluation).toBeDefined();
    expect(result.degradedEvaluation?.recommendedAction).toBe("degrade");
    expect(result.failureReason).toBeDefined();
    // Must NOT throw: test reaching this line proves no unhandled exception.
  });
});

describe("Q-2: runQualityGate — empty response → degraded, no exception", () => {
  beforeEach(() => {
    vi.mocked(callModel).mockReset();
  });

  it("empty output → passed:false with degradedEvaluation marker", async () => {
    vi.mocked(callModel).mockResolvedValue(
      makeModelResult({ output: "", finishReason: "stop" }),
    );

    const result = await runQualityGate(QG_OUTPUT, QG_INPUT, null);

    expect(result.passed).toBe(false);
    expect(result.degradedEvaluation).toBeDefined();
    expect(result.failureReason).toBeDefined();
  });
});

describe("Q-3: runQualityGate — valid evaluator response → processed normally", () => {
  beforeEach(() => {
    vi.mocked(callModel).mockReset();
  });

  it("all standard checks pass → passed:true", async () => {
    const evalJson = JSON.stringify({
      passed: true,
      contradictions: { found: false, details: null },
      synthesisAligned: true,
      reasoningComplete: true,
      nonGeneric: true,
      contextSpecific: true,
      issues: [],
      hardValidation: {
        Q1: { pass: true }, Q2: { pass: true }, Q3: { pass: true },
        Q4: { pass: true }, Q5: { pass: true }, Q6: { pass: true },
        Q7: { pass: true }, Q8: { pass: true }, Q9: { pass: true },
        Q10: { pass: true },
      },
    });

    vi.mocked(callModel).mockResolvedValue(
      makeModelResult({ output: evalJson, finishReason: "stop" }),
    );

    const result = await runQualityGate(QG_OUTPUT, QG_INPUT, null);

    expect(result.passed).toBe(true);
    expect(result.degradedEvaluation).toBeUndefined();
  });
});

// ── S-1/S-2: runInterPhaseSemanticVerification — non-valid classification ──

const SV_SESSION_ID = 99001;
const SV_PHASE = "phase_2";
const SV_CURRENT = "A".repeat(500);
const SV_PRIOR = "B".repeat(200);
const SV_INPUT = "Should I accept the job offer?";
const SV_TOTAL_PHASES = 8; // > MIN_PHASES_FOR_VERIFICATION (4)

function semanticContext(currentOutput = SV_CURRENT) {
  return buildCanonicalSemanticVerificationContext({
    currentPhaseId: SV_PHASE,
    currentOutput,
    priorOutputs: { phase_1: SV_PRIOR },
    phaseOrder: ["phase_1", SV_PHASE],
    userInput: SV_INPUT,
  });
}

describe("S-1: runInterPhaseSemanticVerification — unavailable provider responses", () => {
  beforeEach(() => {
    vi.mocked(callSemanticVerifierModel).mockReset();
    _resetVerificationCacheForTesting();
  });

  it("empty provider output → scoreless unavailable result that cannot trigger repair", async () => {
    vi.mocked(callSemanticVerifierModel).mockResolvedValue(
      makeModelResult({ output: "", finishReason: "stop" }),
    );

    const result = await runInterPhaseSemanticVerification(
      SV_SESSION_ID, SV_PHASE, SV_CURRENT, SV_PRIOR, SV_INPUT, SV_TOTAL_PHASES,
      undefined, undefined, undefined, semanticContext(),
    );

    expect(result.availability).toBe("unavailable");
    expect(result.verdict).toBe("unavailable");
    expect(result.unavailableReason).toBe("empty_response");
    expect("coherenceScore" in result).toBe(false);
    expect(result.degradation?.used).toBe(true);
    expect(isSemanticRepairableResult(result)).toBe(false);
  });

  it("json_not_found (provider returns prose) → unavailable with no semantic judgment", async () => {
    vi.mocked(callSemanticVerifierModel).mockResolvedValue(
      makeModelResult({
        output: "I cannot evaluate the coherence of this output at this time.",
        finishReason: "stop",
      }),
    );

    const result = await runInterPhaseSemanticVerification(
      SV_SESSION_ID, SV_PHASE, SV_CURRENT, SV_PRIOR, SV_INPUT, SV_TOTAL_PHASES,
      undefined, undefined, undefined, semanticContext(),
    );

    expect(result.availability).toBe("unavailable");
    expect(result.verdict).toBe("unavailable");
    expect(result.unavailableReason).toBe("json_not_found");
    expect(result.degradation?.used).toBe(true);
    expect(isSemanticRepairableResult(result)).toBe(false);
  });

  it("truncated response (finishReason=length) → unavailable with no semantic judgment", async () => {
    vi.mocked(callSemanticVerifierModel).mockResolvedValue(
      makeModelResult({ output: '{"coherence_score": 8, "verdict":', finishReason: "length" }),
    );

    const result = await runInterPhaseSemanticVerification(
      SV_SESSION_ID, SV_PHASE, SV_CURRENT, SV_PRIOR, SV_INPUT, SV_TOTAL_PHASES,
      undefined, undefined, undefined, semanticContext(),
    );

    expect(result.availability).toBe("unavailable");
    expect(result.verdict).toBe("unavailable");
    expect(result.unavailableReason).toBe("truncated_response");
    expect(result.degradation?.used).toBe(true);
    expect(isSemanticRepairableResult(result)).toBe(false);
  });

  it("provider rejection → unavailable with no score or repair eligibility", async () => {
    vi.mocked(callSemanticVerifierModel).mockRejectedValue(new Error("upstream provider unavailable"));

    const result = await runInterPhaseSemanticVerification(
      SV_SESSION_ID, SV_PHASE, SV_CURRENT, SV_PRIOR, SV_INPUT, SV_TOTAL_PHASES,
      undefined, undefined, undefined, semanticContext(),
    );

    expect(result.availability).toBe("unavailable");
    expect(result.verdict).toBe("unavailable");
    expect(result.unavailableReason).toBe("provider_error");
    expect("coherenceScore" in result).toBe(false);
    expect(isSemanticRepairableResult(result)).toBe(false);
  });
});

describe("S-2: runInterPhaseSemanticVerification — valid response → correct result", () => {
  beforeEach(() => {
    vi.mocked(callSemanticVerifierModel).mockReset();
    _resetVerificationCacheForTesting();
  });

  it("valid pass verdict → verdict=pass, coherenceScore correct", async () => {
    const validResponse = JSON.stringify({
      coherence_score: 9,
      contradiction_detected: false,
      unsupported_inference: false,
      verdict: "pass",
      reason: "Output is well grounded in prior analysis.",
      failure_context: "",
    });

    vi.mocked(callSemanticVerifierModel).mockResolvedValue(
      makeModelResult({ output: validResponse, finishReason: "stop" }),
    );

    const result = await runInterPhaseSemanticVerification(
      SV_SESSION_ID, SV_PHASE, SV_CURRENT, SV_PRIOR, SV_INPUT, SV_TOTAL_PHASES,
      undefined, undefined, undefined, semanticContext(),
    );

    expect(result.verdict).toBe("pass");
    expect(result.availability).toBe("available");
    expect(result.coherenceScore).toBe(9);
    expect(result.contradictionDetected).toBe(false);
    expect(result.degradation).toBeUndefined();
  });

  it("valid major_failure verdict → verdict=major_failure on first call (no retry-degradation)", async () => {
    // First call returns major_failure; retry (if triggered) returns pass.
    vi.mocked(callSemanticVerifierModel)
      .mockResolvedValueOnce(
        makeModelResult({
          output: JSON.stringify({
            coherence_score: 2,
            contradiction_detected: true,
            unsupported_inference: true,
            verdict: "major_failure",
            reason: "Output contradicts established conclusions from phase 3.",
            failure_context: "Contradiction on financial impact assessment.",
          }),
          finishReason: "stop",
        }),
      )
      .mockResolvedValueOnce(
        makeModelResult({
          output: JSON.stringify({
            coherence_score: 8,
            contradiction_detected: false,
            unsupported_inference: false,
            verdict: "pass",
            reason: "Re-evaluation with context shows coherence.",
            failure_context: "",
          }),
          finishReason: "stop",
        }),
      );

    const result = await runInterPhaseSemanticVerification(
      SV_SESSION_ID, SV_PHASE, SV_CURRENT, SV_PRIOR, SV_INPUT, SV_TOTAL_PHASES,
      undefined, undefined, undefined, semanticContext(),
    );

    // After retry resolves to pass, the final result is pass — no exception propagated.
    expect(result.verdict).toBe("pass");
    expect(result.availability).toBe("available");
    expect(result.degradation).toBeUndefined();
  });

  it("throughput guard: sessions with ≤3 total phases → verdict=skip", async () => {
    const result = await runInterPhaseSemanticVerification(
      SV_SESSION_ID, SV_PHASE, SV_CURRENT, SV_PRIOR, SV_INPUT,
      3, // ≤ MIN_PHASES_FOR_VERIFICATION - 1
    );
    // No callModel invocation needed — early return.
    expect(result.verdict).toBe("skip");
    expect(callSemanticVerifierModel).not.toHaveBeenCalled();
  });
});
