/**
 * Task #2831 — Route classifier cascade telemetry and systematic empty-output canary guard
 *
 * Tests:
 *   1. Primary valid response → outcome:"success", no cascade event emitted
 *   2. Primary returns unrecognized → outcome:"empty_output", fallback wins, degradedFromPrimary=true
 *   3. Three consecutive primary empty outputs → high-severity log emitted
 *   4. Single provider_error cascade → canary gate does NOT fail on it alone
 *   5. empty_output cascade → canary gate DOES fail (SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT)
 *   6. API call to primary model (gpt-5-mini) uses the `maxTokens` parameter via callModel()
 *      (provider layer translates this to max_completion_tokens — see providers/openai.ts)
 *   7. Timeout fires → route_classifier_attempt event with outcome:"timeout" is emitted
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Mock callModel BEFORE importing the classifier ───────────────────────────
// This ensures the dynamic import picks up the mock rather than the real
// provider which requires live API keys.
const callModelMock = vi.fn();

vi.mock("../../../server/lib/runtime/providers", async () => {
  const actual = await vi.importActual<typeof import("../../../server/lib/runtime/providers")>(
    "../../../server/lib/runtime/providers",
  );
  return {
    ...actual,
    callModel: (...args: unknown[]) => callModelMock(...args),
  };
});

import {
  classifyRouteFamilyWithLLM,
  classifyRouteFamilyWithLLMDetailed,
  _resetPrimaryEmptyOutputCount,
  _getPrimaryEmptyOutputCount,
} from "../../../server/lib/runtime/llm-route-classifier";
import {
  assertCanaryReadyForFullCollection,
  parseCanaryDiagnosticsClassifierFields,
  type CanarySessionData,
} from "../../../scripts/benchmarks/competitive/benchmark-guards";
import { OPENAI_MINI_MODEL, OPENAI_4O_MINI_MODEL } from "../../../server/lib/runtime/providers/model-defaults";

// ── Helper builders ───────────────────────────────────────────────────────────

function makeSuccessCallResult(output: string) {
  return Promise.resolve({ output, model: "gpt-5-mini", provider: "openai", requestId: null });
}

function makeEmptyCallResult() {
  return Promise.resolve({ output: "", model: "gpt-5-mini", provider: "openai", requestId: null });
}

function makeUnrecognizedCallResult() {
  // Returns something that looks like a response but is not a valid family string.
  return Promise.resolve({ output: "I cannot determine the category.", model: "gpt-5-mini", provider: "openai", requestId: null });
}

/** Build a minimal valid CanarySessionData object. All dangerous conditions are off. */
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
    routeClassifierPrimaryModel: OPENAI_MINI_MODEL,
    routeClassifierWinningModel: OPENAI_MINI_MODEL,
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

// ── Test setup ────────────────────────────────────────────────────────────────

beforeEach(() => {
  callModelMock.mockReset();
  _resetPrimaryEmptyOutputCount();
});

afterEach(() => {
  vi.restoreAllMocks();
  _resetPrimaryEmptyOutputCount();
});

// ─────────────────────────────────────────────────────────────────────────────
// 1. Primary valid response → success, no cascade event
// ─────────────────────────────────────────────────────────────────────────────

describe("Primary valid response", () => {
  it("returns the classified family when primary succeeds", async () => {
    callModelMock.mockImplementationOnce(() =>
      makeSuccessCallResult("personal_advisory_reflection"),
    );

    const family = await classifyRouteFamilyWithLLM("Should I quit my job?");
    expect(family).toBe("personal_advisory_reflection");
  });

  it("returns primaryOutcome=success and degradedFromPrimary=false when primary succeeds", async () => {
    callModelMock.mockImplementationOnce(() =>
      makeSuccessCallResult("decision_ethics_tradeoff"),
    );

    const result = await classifyRouteFamilyWithLLMDetailed("Is it ethical to lay off staff?");
    expect(result.family).toBe("decision_ethics_tradeoff");
    expect(result.primaryOutcome).toBe("success");
    expect(result.degradedFromPrimary).toBe(false);
    expect(result.winningModel).toBe(result.primaryModel);
  });

  it("emits route_classifier_attempt with outcome=success and does NOT emit cascade_resolved", async () => {
    callModelMock.mockImplementationOnce(() =>
      makeSuccessCallResult("research_analysis_evidence"),
    );

    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    await classifyRouteFamilyWithLLMDetailed("What does science say about sleep?");

    const infoCalls = infoSpy.mock.calls.map((c) => c[0] as string);
    const attemptEvents = infoCalls.filter((s) => s.includes("route_classifier_attempt"));
    const cascadeEvents = infoCalls.filter((s) => s.includes("route_classifier_cascade_resolved"));

    expect(attemptEvents.length).toBe(1);
    const attempt = JSON.parse(attemptEvents[0].replace(/^\[route_classifier_attempt\] /, ""));
    expect(attempt.outcome).toBe("success");
    expect(attempt.cascadeIndex).toBe(0);

    // No cascade-resolved event when primary wins.
    expect(cascadeEvents.length).toBe(0);
  });

  it("resets primaryEmptyOutputCount to 0 on primary success", async () => {
    // Pre-seed the counter with 2 consecutive empties.
    callModelMock
      .mockImplementationOnce(() => makeUnrecognizedCallResult())
      .mockImplementationOnce(() => makeSuccessCallResult("diagnostic_software_architecture"));
    await classifyRouteFamilyWithLLMDetailed("some input");
    // Counter is 1 after the empty (fallback succeeded, not a primary reset).
    // Now simulate a primary success on the next call.
    _resetPrimaryEmptyOutputCount();
    // Force counter to 2 manually via two empty primary calls.
    callModelMock
      .mockImplementationOnce(() => makeUnrecognizedCallResult())
      .mockImplementationOnce(() => makeSuccessCallResult("symbolic_creative_platform"));
    await classifyRouteFamilyWithLLMDetailed("a");
    callModelMock
      .mockImplementationOnce(() => makeUnrecognizedCallResult())
      .mockImplementationOnce(() => makeSuccessCallResult("symbolic_creative_platform"));
    await classifyRouteFamilyWithLLMDetailed("b");
    expect(_getPrimaryEmptyOutputCount()).toBe(2);

    // Now primary succeeds → counter must reset.
    callModelMock.mockImplementationOnce(() =>
      makeSuccessCallResult("research_analysis_evidence"),
    );
    await classifyRouteFamilyWithLLMDetailed("c");
    expect(_getPrimaryEmptyOutputCount()).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Primary returns empty → empty_output, fallback wins, degradedFromPrimary=true
// ─────────────────────────────────────────────────────────────────────────────

describe("Primary returns empty/unrecognized output", () => {
  it("falls back to the second model and returns its result", async () => {
    callModelMock
      .mockImplementationOnce(() => makeUnrecognizedCallResult())  // primary fails
      .mockImplementationOnce(() => makeSuccessCallResult("decision_ethics_tradeoff")); // fallback wins

    const family = await classifyRouteFamilyWithLLM("Should we acquire that company?");
    expect(family).toBe("decision_ethics_tradeoff");
  });

  it("returns primaryOutcome=empty_output and degradedFromPrimary=true", async () => {
    callModelMock
      .mockImplementationOnce(() => makeUnrecognizedCallResult())
      .mockImplementationOnce(() => makeSuccessCallResult("decision_ethics_tradeoff"));

    const result = await classifyRouteFamilyWithLLMDetailed("Should we acquire that company?");
    expect(result.primaryOutcome).toBe("empty_output");
    expect(result.degradedFromPrimary).toBe(true);
    expect(result.winningModel).toBe(OPENAI_4O_MINI_MODEL);
    expect(result.family).toBe("decision_ethics_tradeoff");
  });

  it("emits route_classifier_cascade_resolved with degradedFromPrimary=true", async () => {
    callModelMock
      .mockImplementationOnce(() => makeUnrecognizedCallResult())
      .mockImplementationOnce(() => makeSuccessCallResult("diagnostic_software_architecture"));

    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    await classifyRouteFamilyWithLLMDetailed("Fix the database deadlock.");

    const infoCalls = infoSpy.mock.calls.map((c) => c[0] as string);
    const cascadeEvents = infoCalls.filter((s) => s.includes("route_classifier_cascade_resolved"));

    expect(cascadeEvents.length).toBe(1);
    const event = JSON.parse(cascadeEvents[0].replace(/^\[route_classifier_cascade_resolved\] /, ""));
    expect(event.degradedFromPrimary).toBe(true);
    expect(event.primaryOutcome).toBe("empty_output");
    expect(event.winningModel).toBe(OPENAI_4O_MINI_MODEL);
    expect(event.primaryModel).toBe(OPENAI_MINI_MODEL);
  });

  it("emits route_classifier_attempt for both the failed primary and the winning fallback", async () => {
    callModelMock
      .mockImplementationOnce(() => makeUnrecognizedCallResult())
      .mockImplementationOnce(() => makeSuccessCallResult("symbolic_creative_platform"));

    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    await classifyRouteFamilyWithLLMDetailed("Write a poem.");

    const infoCalls = infoSpy.mock.calls.map((c) => c[0] as string);
    const attemptEvents = infoCalls
      .filter((s) => s.includes("route_classifier_attempt"))
      .map((s) => JSON.parse(s.replace(/^\[route_classifier_attempt\] /, "")));

    // Two attempt events: index 0 (primary, empty) and index 1 (fallback, success).
    expect(attemptEvents.length).toBe(2);
    const [primaryAttempt, fallbackAttempt] = attemptEvents;
    expect(primaryAttempt.cascadeIndex).toBe(0);
    expect(primaryAttempt.outcome).toBe("empty_output");
    expect(fallbackAttempt.cascadeIndex).toBe(1);
    expect(fallbackAttempt.outcome).toBe("success");
  });

  it("increments primaryEmptyOutputCount on each primary empty", async () => {
    for (let i = 1; i <= 2; i++) {
      callModelMock
        .mockImplementationOnce(() => makeUnrecognizedCallResult())
        .mockImplementationOnce(() => makeSuccessCallResult("research_analysis_evidence"));
      await classifyRouteFamilyWithLLMDetailed("x");
      expect(_getPrimaryEmptyOutputCount()).toBe(i);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Three consecutive primary empty outputs → high-severity log
// ─────────────────────────────────────────────────────────────────────────────

describe("Three consecutive primary empty outputs — high-severity log", () => {
  it("emits a high-severity console.error on the third consecutive primary empty", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    // First two: no high-severity log yet.
    for (let i = 0; i < 2; i++) {
      callModelMock
        .mockImplementationOnce(() => makeUnrecognizedCallResult())
        .mockImplementationOnce(() => makeSuccessCallResult("research_analysis_evidence"));
      await classifyRouteFamilyWithLLMDetailed("q");
    }
    const errCallsBefore = errorSpy.mock.calls.length;

    // Third consecutive empty-output → must fire high-severity log.
    callModelMock
      .mockImplementationOnce(() => makeUnrecognizedCallResult())
      .mockImplementationOnce(() => makeSuccessCallResult("research_analysis_evidence"));
    await classifyRouteFamilyWithLLMDetailed("q");

    const newErrorCalls = errorSpy.mock.calls.slice(errCallsBefore);
    expect(newErrorCalls.length).toBeGreaterThanOrEqual(1);

    const highSeverityCall = newErrorCalls.find(
      (c) => typeof c[0] === "string" && c[0].includes("HIGH-SEVERITY"),
    );
    expect(highSeverityCall).toBeDefined();
    expect(highSeverityCall![0]).toContain("primaryEmptyOutputCount=3");
  });

  it("does NOT stop the session — still returns a family from the fallback", async () => {
    for (let i = 0; i < 2; i++) {
      callModelMock
        .mockImplementationOnce(() => makeUnrecognizedCallResult())
        .mockImplementationOnce(() => makeSuccessCallResult("research_analysis_evidence"));
      await classifyRouteFamilyWithLLMDetailed("q");
    }

    callModelMock
      .mockImplementationOnce(() => makeUnrecognizedCallResult())
      .mockImplementationOnce(() => makeSuccessCallResult("personal_advisory_reflection"));

    const result = await classifyRouteFamilyWithLLMDetailed("q");
    expect(result.family).toBe("personal_advisory_reflection");
    expect(result.degradedFromPrimary).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Single provider_error cascade → canary gate does NOT fail on it alone
// ─────────────────────────────────────────────────────────────────────────────

describe("Single provider_error cascade — canary gate is tolerant", () => {
  it("assertCanaryReadyForFullCollection does not fail for a provider_error cascade session", () => {
    const sessions: CanarySessionData[] = [
      makeOkCanarySession({
        routeClassifierPrimaryOutcome: "provider_error",
        routeClassifierDegradedFromPrimary: true,
        routeClassifierWinningModel: OPENAI_4O_MINI_MODEL,
        // A single provider_error is tolerated — not the systematic empty_output condition.
      }),
    ];

    // Should not throw.
    expect(() => assertCanaryReadyForFullCollection(sessions)).not.toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. empty_output cascade → canary gate DOES fail
// ─────────────────────────────────────────────────────────────────────────────

describe("empty_output cascade — canary gate fires SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT", () => {
  it("assertCanaryReadyForFullCollection throws when degradedFromPrimary=true and primaryOutcome=empty_output", () => {
    const sessions: CanarySessionData[] = [
      makeOkCanarySession({
        routeClassifierPrimaryOutcome: "empty_output",
        routeClassifierDegradedFromPrimary: true,
        routeClassifierWinningModel: OPENAI_4O_MINI_MODEL,
      }),
    ];

    expect(() => assertCanaryReadyForFullCollection(sessions)).toThrow(
      /CANARY GATE FAIL/,
    );
  });

  it("the thrown error names the SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT condition", () => {
    const sessions: CanarySessionData[] = [
      makeOkCanarySession({
        fixture: "fac-dev-03",
        family: "factual_accuracy_claim",
        routeClassifierPrimaryOutcome: "empty_output",
        routeClassifierDegradedFromPrimary: true,
        routeClassifierWinningModel: OPENAI_4O_MINI_MODEL,
      }),
    ];

    let caught: Error | undefined;
    try {
      assertCanaryReadyForFullCollection(sessions);
    } catch (e) {
      caught = e as Error;
    }

    expect(caught).toBeDefined();
    expect(caught!.message).toContain("SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT");
    expect(caught!.message).toContain("fac-dev-03");
  });

  it("does not fire the gate when degradedFromPrimary=false (primary succeeded)", () => {
    const sessions: CanarySessionData[] = [
      makeOkCanarySession({
        routeClassifierPrimaryOutcome: "success",
        routeClassifierDegradedFromPrimary: false,
        routeClassifierWinningModel: OPENAI_MINI_MODEL,
      }),
    ];

    expect(() => assertCanaryReadyForFullCollection(sessions)).not.toThrow();
  });

  it("does not fire the gate when degradedFromPrimary=true but primaryOutcome is provider_error (not empty_output)", () => {
    const sessions: CanarySessionData[] = [
      makeOkCanarySession({
        routeClassifierPrimaryOutcome: "provider_error",
        routeClassifierDegradedFromPrimary: true,
      }),
    ];

    expect(() => assertCanaryReadyForFullCollection(sessions)).not.toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. API compatibility — callModel is called with maxTokens (not raw max_tokens)
//    The provider layer (providers/openai.ts) translates this to max_completion_tokens
//    for gpt-5-mini, so no additional handling is needed in the classifier itself.
// ─────────────────────────────────────────────────────────────────────────────

describe("API compatibility — callModel invoked with maxTokens via correct abstraction", () => {
  it("calls callModel with maxTokens (not a raw max_tokens or max_completion_tokens field)", async () => {
    callModelMock.mockImplementationOnce(() =>
      makeSuccessCallResult("personal_advisory_reflection"),
    );

    await classifyRouteFamilyWithLLMDetailed("Should I take the job offer?");

    expect(callModelMock).toHaveBeenCalledTimes(1);
    const callArgs = callModelMock.mock.calls[0][0];

    // The classifier must use the normalized `maxTokens` field (provider translates to max_completion_tokens).
    expect(callArgs).toHaveProperty("maxTokens");
    expect(typeof callArgs.maxTokens).toBe("number");

    // Must NOT pass a raw max_tokens or max_completion_tokens field at the classifier level —
    // those are internal to the provider and handled by providers/openai.ts normalizeOpenAIParams().
    expect(callArgs).not.toHaveProperty("max_tokens");
    expect(callArgs).not.toHaveProperty("max_completion_tokens");

    // Must use the primary model (gpt-5-mini).
    expect(callArgs.model).toBe(OPENAI_MINI_MODEL);
    expect(callArgs.provider).toBe("openai");
  });

  it("does NOT pass a temperature field to callModel (provider handles suppression for gpt-5-mini)", async () => {
    callModelMock.mockImplementationOnce(() =>
      makeSuccessCallResult("research_analysis_evidence"),
    );

    await classifyRouteFamilyWithLLMDetailed("What causes climate change?");

    const callArgs = callModelMock.mock.calls[0][0];

    // The classifier must not pass temperature — the provider layer handles
    // suppression of temperature for gpt-5-mini via _modelRejectsTemperature().
    // Passing undefined vs not-present is equivalent in JS; both omit the field
    // from the normalized API payload.
    expect(callArgs.temperature).toBeUndefined();
  });

  it("uses skipInspection=true so the provider does not run the cost inspector on these cheap calls", async () => {
    callModelMock.mockImplementationOnce(() =>
      makeSuccessCallResult("symbolic_creative_platform"),
    );

    await classifyRouteFamilyWithLLMDetailed("Write a haiku.");

    const callArgs = callModelMock.mock.calls[0][0];
    expect(callArgs.skipInspection).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. Timeout fires → route_classifier_attempt event with outcome:"timeout" emitted
// ─────────────────────────────────────────────────────────────────────────────

describe("Timeout fires — route_classifier_attempt with outcome:timeout is emitted", () => {
  it("emits a route_classifier_attempt event with outcome=timeout when timeout fires before any model responds", async () => {
    // Never resolve — simulates a model that hangs forever.
    callModelMock.mockImplementation(() => new Promise(() => {}));

    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    // Use a very short timeout (10 ms) so the test does not hang.
    const result = await classifyRouteFamilyWithLLMDetailed("Will this hang?", 10);

    expect(result.family).toBeNull();
    expect(result.primaryOutcome).toBe("timeout");
    expect(result.degradedFromPrimary).toBe(false);

    const infoCalls = infoSpy.mock.calls.map((c) => c[0] as string);
    const timeoutAttempts = infoCalls
      .filter((s) => s.includes("route_classifier_attempt"))
      .map((s) => JSON.parse(s.replace(/^\[route_classifier_attempt\] /, "")))
      .filter((e) => e.outcome === "timeout");

    expect(timeoutAttempts.length).toBe(1);
    expect(timeoutAttempts[0].cascadeIndex).toBe(0);
    expect(timeoutAttempts[0].model).toBe(OPENAI_MINI_MODEL);
  });

  it("does NOT emit route_classifier_cascade_resolved on timeout (no fallback won)", async () => {
    callModelMock.mockImplementation(() => new Promise(() => {}));
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    await classifyRouteFamilyWithLLMDetailed("Will this also hang?", 10);

    const cascadeEvents = infoSpy.mock.calls
      .map((c) => c[0] as string)
      .filter((s) => s.includes("route_classifier_cascade_resolved"));

    expect(cascadeEvents.length).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 8. Endpoint payload → parseCanaryDiagnosticsClassifierFields → canary gate
//
// Exercises the integration chain:
//   GET /api/sessions/:id/canary-diagnostics (response shape)
//   → parseCanaryDiagnosticsClassifierFields (parsing logic used by enrichCanarySessionData)
//   → CanarySessionData
//   → assertCanaryReadyForFullCollection (canary gate condition 10)
//
// This proves that a session whose diagnostics endpoint returns
// degradedFromPrimary=true + primaryOutcome="empty_output" will block
// benchmark collection, and that the field wire-up is complete end-to-end.
// ─────────────────────────────────────────────────────────────────────────────

describe("Endpoint payload → parseCanaryDiagnosticsClassifierFields → canary gate", () => {
  it("parseCanaryDiagnosticsClassifierFields extracts classifier fields from endpoint payload", () => {
    // Simulate the JSON body returned by GET /api/sessions/:id/canary-diagnostics
    const endpointPayload = {
      sessionId: 5001,
      status: "completed",
      publicationState: "advisory",
      synthesisStatus: "completed",
      lockedRouteFamily: "personal_advisory_reflection",
      routeClassifierPrimaryModel: OPENAI_MINI_MODEL,
      routeClassifierWinningModel: OPENAI_4O_MINI_MODEL,
      routeClassifierPrimaryOutcome: "empty_output",
      routeClassifierDegradedFromPrimary: true,
      // other fields that the endpoint also returns
      ecpePipelineError: null,
      phaseDegradations: [],
      phasePassedCount: 8,
      phaseFailedCount: 0,
    };

    const parsed = parseCanaryDiagnosticsClassifierFields(endpointPayload);

    expect(parsed.routeClassifierPrimaryModel).toBe(OPENAI_MINI_MODEL);
    expect(parsed.routeClassifierWinningModel).toBe(OPENAI_4O_MINI_MODEL);
    expect(parsed.routeClassifierPrimaryOutcome).toBe("empty_output");
    expect(parsed.routeClassifierDegradedFromPrimary).toBe(true);
  });

  it("parseCanaryDiagnosticsClassifierFields returns nulls when fields are absent (old session)", () => {
    // Old sessions (before Task #2831) won't have these fields in their AI blob.
    const endpointPayload = {
      sessionId: 5002,
      status: "completed",
      publicationState: "certified",
      // No routeClassifier* fields
    };

    const parsed = parseCanaryDiagnosticsClassifierFields(endpointPayload);

    expect(parsed.routeClassifierPrimaryModel).toBeNull();
    expect(parsed.routeClassifierWinningModel).toBeNull();
    expect(parsed.routeClassifierPrimaryOutcome).toBeNull();
    expect(parsed.routeClassifierDegradedFromPrimary).toBeNull();
  });

  it("canary gate fails SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT when endpoint payload has empty_output degradation", () => {
    // Simulate: endpoint returns payload with systematic degradation signals.
    const endpointPayload = {
      routeClassifierPrimaryModel: OPENAI_MINI_MODEL,
      routeClassifierWinningModel: OPENAI_4O_MINI_MODEL,
      routeClassifierPrimaryOutcome: "empty_output",
      routeClassifierDegradedFromPrimary: true,
    };

    // Apply the same parsing logic that enrichCanarySessionData uses.
    const classifierFields = parseCanaryDiagnosticsClassifierFields(endpointPayload);

    // Build a CanarySessionData as enrichCanarySessionData would, spreading the parsed fields.
    const session = makeOkCanarySession({
      ...classifierFields,
      // All other gate conditions are clean — only the classifier degradation should fire.
    });

    // The canary gate must fire SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT.
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      /SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT/,
    );
  });

  it("canary gate does NOT fail when endpoint payload has provider_error degradation (single tolerated)", () => {
    const endpointPayload = {
      routeClassifierPrimaryModel: OPENAI_MINI_MODEL,
      routeClassifierWinningModel: OPENAI_4O_MINI_MODEL,
      routeClassifierPrimaryOutcome: "provider_error",
      routeClassifierDegradedFromPrimary: true,
    };

    const classifierFields = parseCanaryDiagnosticsClassifierFields(endpointPayload);
    const session = makeOkCanarySession({ ...classifierFields });

    // provider_error cascade is tolerated — gate must not fire.
    expect(() => assertCanaryReadyForFullCollection([session])).not.toThrow();
  });

  it("canary gate does NOT fail when endpoint payload has no degradation (primary won)", () => {
    const endpointPayload = {
      routeClassifierPrimaryModel: OPENAI_MINI_MODEL,
      routeClassifierWinningModel: OPENAI_MINI_MODEL,
      routeClassifierPrimaryOutcome: "success",
      routeClassifierDegradedFromPrimary: false,
    };

    const classifierFields = parseCanaryDiagnosticsClassifierFields(endpointPayload);
    const session = makeOkCanarySession({ ...classifierFields });

    expect(() => assertCanaryReadyForFullCollection([session])).not.toThrow();
  });

  it("canary gate does NOT fail when endpoint payload has null classifier fields (old session — null tolerated)", () => {
    // Old sessions without classifier telemetry must not block collection.
    const endpointPayload = {};
    const classifierFields = parseCanaryDiagnosticsClassifierFields(endpointPayload);

    // Both degradedFromPrimary and primaryOutcome are null — condition 10 requires BOTH
    // degradedFromPrimary===true AND primaryOutcome==="empty_output" to fire.
    const session = makeOkCanarySession({ ...classifierFields });

    expect(() => assertCanaryReadyForFullCollection([session])).not.toThrow();
  });
});
