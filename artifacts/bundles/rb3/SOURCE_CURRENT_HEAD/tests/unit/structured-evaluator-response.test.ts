/**
 * Task #2446 — Regression tests for the structured evaluator response pipeline.
 *
 * Twelve cases covering:
 *   1.  valid status on clean JSON with passing schema validator
 *   2.  empty_response status on empty output
 *   3.  truncated_response status when finishReason === "length" (before JSON.parse)
 *   4.  json_not_found status when output has no JSON object
 *   5.  json_parse_error status on malformed JSON (not length-truncated)
 *   6.  schema_validation_error status on valid JSON that fails schema validator
 *   7.  fenced JSON extraction (```json{...}```)
 *   8.  prose prefix extraction (text before `{...}`)
 *   9.  compact retry succeeds after truncated_response
 *  10.  non-decision route prompt does not contain Q1-Q10 text
 *  11.  decision route prompt retains Q1-Q10 text
 *  12.  degradation remains advisory-compatible after truncation: runQualityGate
 *       returns passed:false with degradedEvaluation set
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  PROVIDER_DEFAULT_MODELS: { openai: "gpt-4o" },
}));

vi.mock("../../server/lib/runtime/feature-flags", () => ({
  featureFlags: { failedChecksConsequencesV1: true },
}));

vi.mock("../../server/lib/runtime/transient-error-classifier", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../server/lib/runtime/transient-error-classifier")>();
  return { ...actual, runCheckWithTransientRetry: vi.fn() };
});

// ─── Imports ──────────────────────────────────────────────────────────────────

import {
  runStructuredEvaluator,
  parseStructuredEvaluatorResponse,
  extractBalancedJsonObject,
} from "../../server/lib/runtime/structured-evaluator-response";
import type { ModelCallResult } from "../../server/lib/runtime/providers/openai";
import {
  buildBaseEvaluatorPrompt,
  buildDecisionExtensionPrompt,
  buildQualityGatePrompt,
  runQualityGate,
} from "../../server/lib/runtime/quality-gate";
import { runCheckWithTransientRetry } from "../../server/lib/runtime/transient-error-classifier";

const mockRetry = runCheckWithTransientRetry as ReturnType<typeof vi.fn>;

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makeModelResult(overrides: Partial<ModelCallResult> = {}): ModelCallResult {
  return {
    output: '{"passed":true,"issues":[]}',
    promptTokens: 100,
    completionTokens: 50,
    model: "gpt-5-mini",
    finishReason: "stop",
    ...overrides,
  };
}

interface SimpleSchema {
  passed: boolean;
  issues: string[];
}

function isSimpleSchema(data: unknown): data is SimpleSchema {
  if (typeof data !== "object" || data === null) return false;
  const d = data as Record<string, unknown>;
  return typeof d.passed === "boolean" && Array.isArray(d.issues);
}

const EVALUATOR_OPTS = {
  evaluatorType: "test_evaluator",
  requestedModel: "gpt-5-mini",
};

const PROTOCOL_OUTPUT =
  "This is a substantive protocol output longer than ten characters with meaningful analytical content.";
const USER_INPUT = "Should I accept this job offer?";

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── Case 1: valid status on clean JSON ────────────────────────────────────────

describe("Case 1 — valid status on clean JSON with matching schema", () => {
  it("returns status=valid and data when finishReason=stop and JSON parses correctly", async () => {
    const result = await runStructuredEvaluator<SimpleSchema>({
      result: makeModelResult({ output: '{"passed":true,"issues":["ok"]}' }),
      schemaValidator: isSimpleSchema,
      ...EVALUATOR_OPTS,
    });
    expect(result.status).toBe("valid");
    expect(result.data).toEqual({ passed: true, issues: ["ok"] });
    expect(result.diagnostics.finalClassification).toBe("valid");
    expect(result.diagnostics.parseResult).toBe("ok");
    expect(result.diagnostics.schemaResult).toBe("ok");
  });
});

// ─── Case 2: empty_response ─────────────────────────────────────────────────

describe("Case 2 — empty_response when output is empty", () => {
  it("returns status=empty_response on empty string", async () => {
    const result = await runStructuredEvaluator({
      result: makeModelResult({ output: "" }),
      ...EVALUATOR_OPTS,
    });
    expect(result.status).toBe("empty_response");
    expect(result.data).toBeUndefined();
    expect(result.diagnostics.parseResult).toBe("skipped");
  });

  it("returns status=empty_response on whitespace-only output", async () => {
    const result = await runStructuredEvaluator({
      result: makeModelResult({ output: "   \n\t  " }),
      ...EVALUATOR_OPTS,
    });
    expect(result.status).toBe("empty_response");
  });
});

// ─── Case 3: truncated_response before JSON.parse ───────────────────────────

describe("Case 3 — truncated_response detected before JSON.parse when finishReason=length", () => {
  it("returns status=truncated_response and does NOT attempt JSON.parse", async () => {
    const truncatedOutput = '{"passed":true,"issues":["...';
    const result = await runStructuredEvaluator({
      result: makeModelResult({ output: truncatedOutput, finishReason: "length" }),
      ...EVALUATOR_OPTS,
    });
    expect(result.status).toBe("truncated_response");
    expect(result.data).toBeUndefined();
    expect(result.diagnostics.finishReason).toBe("length");
    expect(result.diagnostics.parseResult).toBe("skipped");
    expect(result.diagnostics.finalClassification).toBe("truncated_response");
  });

  it("does NOT classify as truncated when finishReason=stop even if JSON is malformed", async () => {
    const result = await runStructuredEvaluator({
      // Balanced braces but invalid JSON content — parse fails, NOT truncated
      result: makeModelResult({ output: "{bad: json content}", finishReason: "stop" }),
      ...EVALUATOR_OPTS,
    });
    // Malformed JSON with stop reason → json_parse_error (not truncated_response)
    expect(result.status).toBe("json_parse_error");
  });
});

// ─── Case 4: json_not_found ─────────────────────────────────────────────────

describe("Case 4 — json_not_found when no JSON object in response", () => {
  it("returns status=json_not_found on plain text with no braces", async () => {
    const result = await runStructuredEvaluator({
      result: makeModelResult({ output: "The evaluation is complete. The output looks good." }),
      ...EVALUATOR_OPTS,
    });
    expect(result.status).toBe("json_not_found");
    expect(result.diagnostics.extractionMethod).toBe("none");
  });
});

// ─── Case 5: json_parse_error ───────────────────────────────────────────────

describe("Case 5 — json_parse_error on malformed JSON (not truncated)", () => {
  it("returns status=json_parse_error when extraction finds text but parse fails", async () => {
    const result = await runStructuredEvaluator({
      result: makeModelResult({ output: "{passed: true, issues: []}", finishReason: "stop" }),
      ...EVALUATOR_OPTS,
    });
    expect(result.status).toBe("json_parse_error");
    expect(result.diagnostics.parseResult).toBe("failed");
    expect(result.diagnostics.schemaResult).toBe("skipped");
  });
});

// ─── Case 6: schema_validation_error ────────────────────────────────────────

describe("Case 6 — schema_validation_error on valid JSON that fails schema", () => {
  it("returns status=schema_validation_error when validator returns false", async () => {
    function strictValidator(data: unknown): data is { required: string } {
      return (
        typeof data === "object" &&
        data !== null &&
        typeof (data as Record<string, unknown>).required === "string"
      );
    }
    const result = await runStructuredEvaluator<{ required: string }>({
      result: makeModelResult({ output: '{"passed":true,"issues":[]}' }),
      schemaValidator: strictValidator,
      ...EVALUATOR_OPTS,
    });
    expect(result.status).toBe("schema_validation_error");
    expect(result.diagnostics.parseResult).toBe("ok");
    expect(result.diagnostics.schemaResult).toBe("failed");
    expect(result.validationError).toBeDefined();
  });
});

// ─── Case 7: fenced JSON extraction ─────────────────────────────────────────

describe("Case 7 — fenced JSON extraction (```json...```)", () => {
  it("extracts JSON from a fenced code block and returns valid status", async () => {
    const fencedOutput = "Here is the evaluation:\n```json\n{\"passed\":true,\"issues\":[]}\n```\nDone.";
    const result = await runStructuredEvaluator<SimpleSchema>({
      result: makeModelResult({ output: fencedOutput }),
      schemaValidator: isSimpleSchema,
      ...EVALUATOR_OPTS,
    });
    expect(result.status).toBe("valid");
    expect(result.data).toEqual({ passed: true, issues: [] });
    expect(result.diagnostics.extractionMethod).toBe("fenced_json");
  });

  it("extractBalancedJsonObject returns fenced_json method for ``` blocks", () => {
    const text = "Result:\n```json\n{\"x\":1}\n```";
    const extracted = extractBalancedJsonObject(text);
    expect(extracted).not.toBeNull();
    expect(extracted!.method).toBe("fenced_json");
    expect(extracted!.json).toBe('{"x":1}');
  });
});

// ─── Case 8: prose prefix extraction ────────────────────────────────────────

describe("Case 8 — prose prefix extraction (text before `{...}`)", () => {
  it("extracts JSON when there is a short prose prefix before the object", async () => {
    const prosePrefixOutput = 'Here is my evaluation result: {"passed":false,"issues":["too generic"]}';
    const result = await runStructuredEvaluator<SimpleSchema>({
      result: makeModelResult({ output: prosePrefixOutput }),
      schemaValidator: isSimpleSchema,
      ...EVALUATOR_OPTS,
    });
    expect(result.status).toBe("valid");
    expect(result.data).toEqual({ passed: false, issues: ["too generic"] });
    expect(result.diagnostics.extractionMethod).toBe("balanced_extraction");
  });

  it("extractBalancedJsonObject uses balanced_extraction for prose-prefixed JSON", () => {
    const text = "The evaluation result is: {\"score\": 7}";
    const extracted = extractBalancedJsonObject(text);
    expect(extracted).not.toBeNull();
    expect(extracted!.method).toBe("balanced_extraction");
  });

  it("extractBalancedJsonObject uses raw method when text starts with {", () => {
    const text = '{"score": 7}';
    const extracted = extractBalancedJsonObject(text);
    expect(extracted).not.toBeNull();
    expect(extracted!.method).toBe("raw");
  });
});

// ─── Case 9: compact retry succeeds after truncation ────────────────────────

describe("Case 9 — compact retry call succeeds after truncated_response", () => {
  it("returns valid data from the compact retry when primary is truncated", async () => {
    const primaryResult = makeModelResult({
      output: '{"passed":true,"issues":["...',
      finishReason: "length",
    });
    const compactResult = makeModelResult({
      output: '{"passed":true,"issues":[]}',
      finishReason: "stop",
    });

    const compactRetryCall = vi.fn().mockResolvedValue(compactResult);

    const result = await runStructuredEvaluator<SimpleSchema>({
      result: primaryResult,
      schemaValidator: isSimpleSchema,
      compactRetryCall,
      ...EVALUATOR_OPTS,
    });

    expect(result.status).toBe("valid");
    expect(result.data).toEqual({ passed: true, issues: [] });
    expect(compactRetryCall).toHaveBeenCalledOnce();
    expect(result.diagnostics.attempt).toBe(2);
    expect(result.diagnostics.retryLineage).toContain("attempt_1:truncated_response");
  });

  it("returns truncated_response when compact retry call also fails to parse", async () => {
    const primaryResult = makeModelResult({ output: '{"passed":', finishReason: "length" });
    const compactResult = makeModelResult({ output: '{"bad":}', finishReason: "stop" });

    const compactRetryCall = vi.fn().mockResolvedValue(compactResult);

    const result = await runStructuredEvaluator({
      result: primaryResult,
      compactRetryCall,
      ...EVALUATOR_OPTS,
    });

    expect(result.status).toBe("json_parse_error");
    expect(compactRetryCall).toHaveBeenCalledOnce();
  });

  it("returns truncated_response with retry failure noted when compact retry call throws", async () => {
    const primaryResult = makeModelResult({ output: '{"passed":', finishReason: "length" });

    const compactRetryCall = vi.fn().mockRejectedValue(new Error("provider timeout"));

    const result = await runStructuredEvaluator({
      result: primaryResult,
      compactRetryCall,
      ...EVALUATOR_OPTS,
    });

    expect(result.status).toBe("truncated_response");
    expect(result.diagnostics.retryLineage.some(l => l.includes("retry_call_failed"))).toBe(true);
  });
});

// ─── Case 10: non-decision route prompt does NOT include Q1-Q10 ─────────────

describe("Case 10 — non-decision route prompt omits Q1-Q10", () => {
  it("buildBaseEvaluatorPrompt does not contain Q1 through Q10", () => {
    const prompt = buildBaseEvaluatorPrompt();
    expect(prompt).not.toContain("Q1");
    expect(prompt).not.toContain("Q10");
    expect(prompt).not.toContain("CONSTRAINT INTEGRITY");
    expect(prompt).not.toContain("EXPANSION VERIFIER");
    expect(prompt).not.toContain("hardValidation");
  });

  it("buildQualityGatePrompt(false) for non-decision route omits Q1-Q10", () => {
    const prompt = buildQualityGatePrompt(false);
    expect(prompt).not.toContain("Q1 —");
    expect(prompt).not.toContain("Q10 —");
    expect(prompt).not.toContain("hardValidation");
    expect(prompt).not.toContain("HARD VALIDATION");
  });

  it("non-decision prompt contains standard quality fields", () => {
    const prompt = buildQualityGatePrompt(false);
    expect(prompt).toContain("contradictions");
    expect(prompt).toContain("synthesisAligned");
    expect(prompt).toContain("reasoningComplete");
  });
});

// ─── Case 11: decision route prompt retains Q1-Q10 ─────────────────────────

describe("Case 11 — decision route prompt retains Q1-Q10", () => {
  it("buildDecisionExtensionPrompt contains Q1 through Q10", () => {
    const ext = buildDecisionExtensionPrompt();
    for (const q of ["Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "Q7", "Q8", "Q9", "Q10"]) {
      expect(ext).toContain(q);
    }
    expect(ext).toContain("hardValidation");
    expect(ext).toContain("CONSTRAINT INTEGRITY");
    expect(ext).toContain("EXPANSION VERIFIER");
  });

  it("buildQualityGatePrompt(true) for decision route contains Q1-Q10", () => {
    const prompt = buildQualityGatePrompt(true);
    expect(prompt).toContain("Q1 —");
    expect(prompt).toContain("Q10 —");
    expect(prompt).toContain("hardValidation");
    expect(prompt).toContain("HARD VALIDATION");
  });

  it("decision prompt also contains all standard base fields", () => {
    const prompt = buildQualityGatePrompt(true);
    expect(prompt).toContain("contradictions");
    expect(prompt).toContain("synthesisAligned");
    expect(prompt).toContain("reasoningComplete");
  });
});

// ─── Case 12: degradation remains advisory-compatible ───────────────────────

describe("Case 12 — degradation remains advisory-compatible after evaluator failure", () => {
  it("runQualityGate returns passed:false with degradedEvaluation when response is truncated", async () => {
    mockRetry.mockResolvedValue({
      ok: true,
      value: makeModelResult({
        output: '{"passed":true,"issues":["...',
        finishReason: "length",
      }),
      attempts: 1,
    });

    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT);

    expect(result.passed).toBe(false);
    expect(result.degradedEvaluation).toBeDefined();
    expect(result.degradedEvaluation!.recommendedAction).toBe("degrade");
    // Certification semantics: evaluator degradation must not auto-certify.
    // passed:false → finalization-gate treats this as qualityGateDegraded → advisory.
    const qualityGateDegraded = result.passed === false;
    expect(qualityGateDegraded).toBe(true);
  });

  it("runQualityGate returns passed:false with degradedEvaluation when response is json_not_found", async () => {
    mockRetry.mockResolvedValue({
      ok: true,
      value: makeModelResult({ output: "The evaluation is complete. Looks good overall." }),
      attempts: 1,
    });

    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT);

    expect(result.passed).toBe(false);
    expect(result.degradedEvaluation).toBeDefined();
    expect(result.failureReason).toBe("evaluator_response_unparseable");
  });

  it("runQualityGate returns passed:false with degradedEvaluation when response is empty", async () => {
    mockRetry.mockResolvedValue({
      ok: true,
      value: makeModelResult({ output: "" }),
      attempts: 1,
    });

    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT);

    expect(result.passed).toBe(false);
    expect(result.degradedEvaluation).toBeDefined();
  });
});

// ─── parseStructuredEvaluatorResponse: direct unit coverage ────────────────

describe("parseStructuredEvaluatorResponse — direct unit tests", () => {
  const opts = {
    evaluatorType: "test",
    requestedModel: "gpt-5-mini",
    attempt: 1,
    retryLineage: [] as string[],
    requestHash: "abc123",
  };

  it("returns valid on clean JSON with no validator", () => {
    const r = parseStructuredEvaluatorResponse(
      makeModelResult({ output: '{"x":1}' }),
      opts,
    );
    expect(r.status).toBe("valid");
    expect(r.data).toEqual({ x: 1 });
  });

  it("sets actualModel from result.model", () => {
    const r = parseStructuredEvaluatorResponse(
      makeModelResult({ output: '{"x":1}', model: "custom-model" }),
      opts,
    );
    expect(r.diagnostics.actualModel).toBe("custom-model");
  });

  it("carries promptTokens and completionTokens in diagnostics", () => {
    const r = parseStructuredEvaluatorResponse(
      makeModelResult({ output: '{"x":1}', promptTokens: 200, completionTokens: 75 }),
      opts,
    );
    expect(r.diagnostics.promptTokens).toBe(200);
    expect(r.diagnostics.completionTokens).toBe(75);
  });
});
