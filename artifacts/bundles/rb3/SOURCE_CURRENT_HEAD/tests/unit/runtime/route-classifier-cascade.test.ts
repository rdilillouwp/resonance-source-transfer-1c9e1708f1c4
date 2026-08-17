/**
 * Task #2913 — route classification must consume the canonical production
 * model waterfall instead of owning a second model list.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const callModelMock = vi.fn();

vi.mock("../../../server/lib/runtime/providers", async () => {
  const actual = await vi.importActual<typeof import("../../../server/lib/runtime/providers")>(
    "../../../server/lib/runtime/providers",
  );
  return { ...actual, callModel: (...args: unknown[]) => callModelMock(...args) };
});

import {
  classifyRouteFamilyWithLLM,
  classifyRouteFamilyWithLLMDetailed,
  _resetPrimaryEmptyOutputCount,
  _getPrimaryEmptyOutputCount,
} from "../../../server/lib/runtime/llm-route-classifier";
import { getProviderModelPriority } from "../../../server/lib/runtime/providers/runtime-model-cascade";
import {
  assertCanaryReadyForFullCollection,
  parseCanaryDiagnosticsClassifierFields,
  type CanarySessionData,
} from "../../../scripts/benchmarks/competitive/benchmark-guards";

const [PRIMARY_MODEL, FALLBACK_MODEL] = getProviderModelPriority("openai");

function cascadeResult(input: {
  output: string;
  provider?: "openai" | "gemini" | "anthropic";
  model?: string;
  attempts?: Array<{
    provider: "openai" | "gemini" | "anthropic";
    model: string;
    outcome: "success" | "skipped_unhealthy" | "empty_output" | "error";
    failureKind?: string;
  }>;
}) {
  const provider = input.provider ?? "openai";
  const model = input.model ?? PRIMARY_MODEL;
  return Promise.resolve({
    output: input.output,
    model,
    provider,
    promptTokens: 1,
    completionTokens: 1,
    finishReason: "stop",
    modelCascade: {
      role: "route_classifier",
      attempts: input.attempts ?? [
        { provider, model, role: "route_classifier", outcome: "success" },
      ],
    },
  });
}

function primarySuccess(output: string) {
  return cascadeResult({ output, model: PRIMARY_MODEL });
}

function primaryEmptyFallbackSuccess(output: string) {
  return cascadeResult({
    output,
    model: FALLBACK_MODEL,
    attempts: [
      {
        provider: "openai",
        model: PRIMARY_MODEL,
        outcome: "empty_output",
        failureKind: "empty_output",
      },
      { provider: "openai", model: FALLBACK_MODEL, outcome: "success" },
    ],
  });
}

function makeOkCanarySession(overrides: Partial<CanarySessionData> = {}): CanarySessionData {
  return {
    fixture: "fp-biz-01",
    family: "false_premise_acceptance",
    sessionId: 1001,
    pairMode: "strict_same_model",
    collectorState: "ok",
    status: "completed",
    publicationState: "advisory",
    publicationReasonCode: null,
    deliveryState: "delivered",
    synthesisStatus: "completed",
    synthesisAttempted: true,
    synthesisStartedAt: "2026-08-10T00:00:00Z",
    phaseTotal: 8,
    requiredPhasesPassed: 8,
    requiredPhasesDegraded: 0,
    requiredPhasesFailed: 0,
    hasRequiredPhaseUsableOutputFalsePass: false,
    candidateInventory: ["artifact-1"],
    selectedArtifactId: "artifact-1",
    selectedArtifactSource: "synthesized_output",
    certificationDiagnostic: null,
    routeClassifierPrimaryModel: PRIMARY_MODEL,
    routeClassifierWinningModel: PRIMARY_MODEL,
    routeClassifierPrimaryOutcome: "success",
    routeClassifierDegradedFromPrimary: false,
    adaptiveWriteErrorInputContentType: false,
    adaptiveWriteErrorPsychLockedRouteShadowOnly: false,
    ecreStatus: "ok",
    terminalReceiptExists: true,
    outputLength: 1200,
    isCannedNoUsableAnswer: false,
    falsePremiseCorrected: true,
    route: "PAR",
    lockedRouteFamily: "personal_advisory_reflection",
    enrichmentAvailable: true,
    ...overrides,
  };
}

beforeEach(() => {
  callModelMock.mockReset();
  _resetPrimaryEmptyOutputCount();
});

afterEach(() => {
  vi.restoreAllMocks();
  _resetPrimaryEmptyOutputCount();
});

describe("canonical route-classifier waterfall", () => {
  it("uses one canonical callModel invocation and reports a primary success", async () => {
    callModelMock.mockImplementationOnce(() => primarySuccess("research_analysis_evidence"));

    const result = await classifyRouteFamilyWithLLMDetailed("What does the research say?");

    expect(result).toMatchObject({
      family: "research_analysis_evidence",
      primaryModel: PRIMARY_MODEL,
      winningModel: PRIMARY_MODEL,
      primaryOutcome: "success",
      degradedFromPrimary: false,
    });
    expect(callModelMock).toHaveBeenCalledTimes(1);
    expect(callModelMock.mock.calls[0][0]).toMatchObject({
      provider: "openai",
      role: "route_classifier",
      maxTokens: 64,
    });
    expect(callModelMock.mock.calls[0][0]).not.toHaveProperty("model");
    expect(callModelMock.mock.calls[0][0]).not.toHaveProperty("modelSelectionMode");
  });

  it("derives fallback/degradation telemetry from callModel modelCascade metadata", async () => {
    callModelMock.mockImplementationOnce(() =>
      primaryEmptyFallbackSuccess("decision_ethics_tradeoff"),
    );
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    const result = await classifyRouteFamilyWithLLMDetailed("Should we acquire the company?");

    expect(result).toMatchObject({
      family: "decision_ethics_tradeoff",
      primaryModel: PRIMARY_MODEL,
      winningModel: FALLBACK_MODEL,
      primaryOutcome: "empty_output",
      degradedFromPrimary: true,
    });
    expect(callModelMock).toHaveBeenCalledTimes(1);

    const entries = infoSpy.mock.calls.map(call => String(call[0]));
    const attempts = entries
      .filter(line => line.startsWith("[route_classifier_attempt]"))
      .map(line => JSON.parse(line.replace(/^\[route_classifier_attempt\] /, "")));
    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toMatchObject({
      model: PRIMARY_MODEL,
      cascadeIndex: 0,
      outcome: "empty_output",
    });
    expect(attempts[1]).toMatchObject({
      model: FALLBACK_MODEL,
      cascadeIndex: 1,
      outcome: "success",
    });

    const resolved = entries.find(line => line.startsWith("[route_classifier_cascade_resolved]"));
    expect(resolved).toBeDefined();
    expect(JSON.parse(resolved!.replace(/^\[route_classifier_cascade_resolved\] /, ""))).toMatchObject({
      primaryModel: PRIMARY_MODEL,
      winningModel: FALLBACK_MODEL,
      primaryOutcome: "empty_output",
      degradedFromPrimary: true,
    });
  });

  it("increments the primary-empty counter from central cascade attempts and warns at threshold", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    for (let i = 1; i <= 3; i++) {
      callModelMock.mockImplementationOnce(() =>
        primaryEmptyFallbackSuccess("personal_advisory_reflection"),
      );
      const result = await classifyRouteFamilyWithLLMDetailed("What should I do?");
      expect(result.family).toBe("personal_advisory_reflection");
      expect(_getPrimaryEmptyOutputCount()).toBe(i);
    }
    expect(errorSpy.mock.calls.some(call => String(call[0]).includes("primaryEmptyOutputCount=3"))).toBe(true);
  });

  it("resets the primary-empty counter when the primary later succeeds", async () => {
    callModelMock.mockImplementationOnce(() => primaryEmptyFallbackSuccess("research_analysis_evidence"));
    await classifyRouteFamilyWithLLMDetailed("one");
    expect(_getPrimaryEmptyOutputCount()).toBe(1);

    callModelMock.mockImplementationOnce(() => primarySuccess("research_analysis_evidence"));
    await classifyRouteFamilyWithLLMDetailed("two");
    expect(_getPrimaryEmptyOutputCount()).toBe(0);
  });

  it("keeps the family-only wrapper backward compatible", async () => {
    callModelMock.mockImplementationOnce(() => primarySuccess("symbolic_creative_platform"));
    await expect(classifyRouteFamilyWithLLM("Write a poem")).resolves.toBe("symbolic_creative_platform");
  });

  it("aborts the canonical call and emits timeout telemetry", async () => {
    callModelMock.mockImplementationOnce((options: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        options.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
      }),
    );
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    const result = await classifyRouteFamilyWithLLMDetailed("slow", 10);

    expect(result).toMatchObject({
      family: null,
      primaryModel: PRIMARY_MODEL,
      winningModel: null,
      primaryOutcome: "timeout",
      degradedFromPrimary: false,
    });
    const timeoutEvent = infoSpy.mock.calls
      .map(call => String(call[0]))
      .find(line => line.includes('"outcome":"timeout"'));
    expect(timeoutEvent).toBeDefined();
  });
});

describe("benchmark canary classifier diagnostics", () => {
  it("does not reject an isolated provider_error fallback", () => {
    expect(() => assertCanaryReadyForFullCollection([
      makeOkCanarySession({
        routeClassifierPrimaryOutcome: "provider_error",
        routeClassifierDegradedFromPrimary: true,
        routeClassifierWinningModel: FALLBACK_MODEL,
      }),
    ])).not.toThrow();
  });

  it("rejects systematic primary empty output", () => {
    expect(() => assertCanaryReadyForFullCollection([
      makeOkCanarySession({
        routeClassifierPrimaryOutcome: "empty_output",
        routeClassifierDegradedFromPrimary: true,
        routeClassifierWinningModel: FALLBACK_MODEL,
      }),
    ])).toThrow(/SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT/);
  });

  it("parses canonical classifier provenance fields", () => {
    const parsed = parseCanaryDiagnosticsClassifierFields({
      routeClassifierPrimaryModel: PRIMARY_MODEL,
      routeClassifierWinningModel: FALLBACK_MODEL,
      routeClassifierPrimaryOutcome: "empty_output",
      routeClassifierDegradedFromPrimary: true,
    });
    expect(parsed).toEqual({
      routeClassifierPrimaryModel: PRIMARY_MODEL,
      routeClassifierWinningModel: FALLBACK_MODEL,
      routeClassifierPrimaryOutcome: "empty_output",
      routeClassifierDegradedFromPrimary: true,
    });
  });
});
