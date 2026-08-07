/**
 * Task #1336 — Phase-controller integration-ish unit tests for per-phase
 * attachment retrieval (introduced in Task #1325E).
 *
 * This file imports and exercises the REAL `advanceSession` from phase-controller
 * with heavy mock coverage so the retriever spy is the only live dependency.
 *
 * Goal: prove the retrieval block inside `advanceSessionInner` runs once per
 * `advanceSession` invocation (i.e., per phase), not once per session.
 * A regression that hoists `retrieveChunksForPhase` outside the per-phase
 * dispatch loop would reduce the spy count from 2 → 1 across two sequential
 * `advanceSession` calls and break T2 / T4.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── 0. Hoisted mocks ──────────────────────────────────────────────────────────
// vi.mock() factories are hoisted to the top of the compiled module; every
// variable they close over must also be hoisted, or a TDZ ReferenceError fires.

const {
  retrieveChunksForPhaseSpy,
  isRetrievalFailureStub,
  logSessionEventSpy,
  executePhaseStub,
  getCachedSessionStub,
} = vi.hoisted(() => {
  return {
    retrieveChunksForPhaseSpy: vi.fn(),
    isRetrievalFailureStub: vi.fn(
      (r: unknown) =>
        typeof r === "object" && r !== null && "error" in (r as object),
    ),
    logSessionEventSpy: vi.fn().mockResolvedValue(undefined),
    executePhaseStub: vi.fn().mockResolvedValue({
      status: "passed",
      output: "Stub phase output.",
    }),
    getCachedSessionStub: vi.fn(),
  };
});

// ── 1. Attachment retriever ───────────────────────────────────────────────────
// vi.mock intercepts dynamic `await import(…)` in the same module registry,
// so this also covers the `await import("../attachment/retriever")` call inside
// advanceSessionInner.

vi.mock("../../server/lib/attachment/retriever", () => ({
  retrieveChunksForPhase: (...a: unknown[]) => retrieveChunksForPhaseSpy(...a),
  isRetrievalFailure: (r: unknown) => isRetrievalFailureStub(r),
}));

// ── 2. Audit-logger ───────────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: (...a: unknown[]) => logSessionEventSpy(...a),
  logRuntimeSpine: vi.fn().mockResolvedValue(undefined),
}));

// ── 3. Phase executor (no real LLM calls) ─────────────────────────────────────

vi.mock("../../server/lib/runtime/executors/phase-executor", () => ({
  executePhase: (...a: unknown[]) => executePhaseStub(...a),
  getPreviousStepHash: vi.fn().mockResolvedValue("0000000000000000"),
}));

// ── 4. Execution-context ──────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/execution-context", () => ({
  getCachedSession: (...a: unknown[]) => getCachedSessionStub(...a),
  runWithPhaseContext: vi
    .fn()
    .mockImplementation((_id: unknown, _snap: unknown, fn: () => unknown) =>
      fn(),
    ),
  patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
  invalidatePhaseSnapshot: vi.fn(),
  bumpDbReadCounter: vi.fn(),
}));

// ── 5. Storage ────────────────────────────────────────────────────────────────

vi.mock("../../server/storage", () => ({
  storage: {
    tryAcquireSessionLock: vi.fn().mockResolvedValue(true),
    releaseSessionLock: vi.fn().mockResolvedValue(undefined),
    getAuditLogs: vi.fn().mockResolvedValue([]),
    createAuditLog: vi.fn().mockResolvedValue({ id: 1 }),
    getPhaseExecutions: vi.fn().mockResolvedValue([]),
    createPhaseExecution: vi.fn().mockResolvedValue({ id: 1 }),
    updatePhaseExecution: vi.fn().mockResolvedValue(undefined),
    touchSessionHeartbeat: vi.fn().mockResolvedValue(undefined),
    getGoalValidationResult: vi.fn().mockResolvedValue(null),
    createGoalValidationResult: vi.fn().mockResolvedValue({ id: 1 }),
    getUserSessionById: vi.fn().mockResolvedValue(null),
    getSession: vi.fn().mockResolvedValue(null),
    updateSession: vi.fn().mockResolvedValue(undefined),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
    updateSessionCurrentPhase: vi.fn().mockResolvedValue(undefined),
    getSourceDocument: vi.fn().mockResolvedValue(null),
    getChunksBySourceDocument: vi.fn().mockResolvedValue([]),
    getEvidenceItemsBySession: vi.fn().mockResolvedValue([]),
  tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
  reclaimStaleFinalization: vi.fn(async () => 0),
  touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
  updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
  updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
  writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
    },
}));

// ── 6. Session lifecycle ──────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/session-state-transitions", () => ({
  setSessionStatusTracked: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/session-tracker", () => ({
  incrementActiveSessions: vi.fn(),
  decrementActiveSessions: vi.fn(),
}));

// ── 7. Observation-schema adapter ─────────────────────────────────────────────
// CRITICAL: must NOT return null — phase-controller crashes on
// `adapterResult.rejected` before reaching the retrieval block.

vi.mock("../../server/lib/runtime/observation-schema-adapter", () => ({
  runObservationAdapter: vi
    .fn()
    .mockImplementation((_sid: unknown, _phaseId: unknown, input: string) =>
      Promise.resolve({
        rejected: false,
        processedInput: input,
        wasTranslated: false,
        rejectionReason: null,
      }),
    ),
}));

// ── 8. Attribution / perf ─────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/attribution-recorder", () => ({
  recordPhaseStart: vi.fn(),
  recordPhaseEnd: vi.fn(),
  finalizeAndPersist: vi.fn().mockResolvedValue(undefined),
  recordTier: vi.fn(),
}));

vi.mock("../../server/lib/runtime/attribution-context", () => ({
  runInAttributionContext: vi
    .fn()
    .mockImplementation((_ctx: unknown, fn: () => unknown) => fn()),
}));

vi.mock("../../server/lib/runtime/perf-instrumentation-1267", () => ({
  isPerfInstrumentation1267Enabled: vi.fn().mockReturnValue(false),
  recordPhase: vi.fn(),
}));

// ── 9. Feature flags ──────────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/feature-flags", () => ({
  benchKillSwitches: { phaseReuse: false },
  featureFlags: { runtimeAttributionEnabled: false },
  isRuntimeAttributionEnabled: vi.fn().mockReturnValue(false),
}));

// ── 10. Phase reuse cache ─────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/phase-reuse-cache", () => ({
  getCachedPhaseResult: vi.fn().mockResolvedValue(null),
  cachePhaseResult: vi.fn().mockResolvedValue(undefined),
  invalidateReuseCascade: vi.fn(),
  markReused: vi.fn(),
}));

// ── 11. Snapshot events ───────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/snapshot-events", () => ({
  snapshotEvents: { emit: vi.fn() },
}));

// ── 12. Dynamically-imported helpers ──────────────────────────────────────────

vi.mock("../../server/lib/runtime/failure-hardening-engine", () => ({
  getPreRunHardeningContext: vi.fn().mockResolvedValue({
    rulesApplied: [],
    contextBlock: null,
  }),
}));

vi.mock("../../server/lib/runtime/ecpe/pipeline-hook", () => ({
  runEcpeInterception: vi.fn().mockResolvedValue({
    interceptionTriggered: false,
    hardlocked: false,
    withheld: false,
    advisory: false,
  }),
}));

vi.mock("../../server/lib/runtime/ethics-phase-graph", () => ({
  isLegacyPhaseBlockedForEthics: vi.fn().mockReturnValue(false),
}));

vi.mock("../../server/lib/runtime/route-families", () => ({
  isHardExcludedPhaseCategory: vi.fn().mockReturnValue(false),
}));

vi.mock("../../server/lib/runtime/finalization-gate", () => ({
  applyFinalizationGate: vi.fn().mockResolvedValue({
    finalStatus: "certified",
    outputStatus: "certified",
  }),
  extractTrustInputsFromAI: vi.fn().mockReturnValue({}),
}));

vi.mock("../../server/lib/runtime/phase-degradation-tracker", () => ({
  recordPhaseDegradation: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/semantic-coherence-checker", () => ({
  checkInterPhaseCoherence: vi.fn().mockResolvedValue({ coherent: true }),
}));

// ── 13. Static imports that run before the retrieval block ────────────────────

vi.mock("../../server/lib/memory-gate", () => ({
  getMemoryContext: vi.fn().mockResolvedValue(null),
}));

vi.mock("../../server/lib/runtime/runtime-layer-classifier", () => ({
  classifySessionLayers: vi.fn().mockReturnValue([]),
}));

vi.mock("../../server/lib/runtime/intelligence-pipeline-trigger", () => ({
  runPostSessionIntelligencePipelines: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/goal-validation-engine", () => ({
  runGoalValidation: vi.fn().mockResolvedValue(null),
  shouldSkipGoalValidation: vi.fn().mockReturnValue(true),
}));

vi.mock("../../server/lib/runtime/decision-recovery", () => ({
  recoverDecisionUnderUncertainty: vi.fn().mockResolvedValue(null),
  DecisionRecoveryValidationError: class extends Error {},
  buildDecisionRecoveryLog: vi.fn().mockReturnValue(""),
}));

// ── Import the real advanceSession AFTER all mocks ────────────────────────────

import { advanceSession } from "../../server/lib/runtime/phase-controller";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const SESSION_ID = 9901;
const ATTACH_DOC_ID = 42;

const MOCK_RETRIEVAL_SUCCESS = {
  documentId: String(ATTACH_DOC_ID),
  documentName: "attachment.txt",
  chunks: [
    {
      chunkIndex: 0,
      content: "Renewable energy includes solar, wind, and hydro sources.",
      documentId: String(ATTACH_DOC_ID),
      documentName: "attachment.txt",
      label: "attachment.txt §1",
    },
  ],
  chunksAvailable: 1,
  chunksSelected: 1,
  chunksExcluded: 0,
  tokenBudgetConsumed: 60,
  charBudgetConsumed: 200,
  selectionStrategy: "bm25" as const,
  selectedChunkRefs: ["attachment.txt §1"],
  excludedChunkRefs: [],
};

const MOCK_PROTOCOL = {
  id: 1,
  name: "Retrieval Integration Test Protocol",
  version: "1.0",
  definition: {
    phases: [
      {
        id: "phase_test_attach",
        name: "Test Attach Phase",
        systemPrompt: "Analyze the attached content and answer the question.",
        description: "Integration test phase.",
        order: 0,
      },
    ],
  },
};

function buildMockSession() {
  return {
    id: SESSION_ID,
    status: "in_progress" as const,
    currentPhaseIndex: 0,
    adaptiveIntelligence: {},
    phaseRoute: null,
    routeProfile: "standard",
    provider: "openai",
    protocolId: 1,
    userInput: "test",
    standardOutput: null,
    standardError: null,
    baselineSourceType: null,
    baselineRequest: null,
    synthesizedOutput: null,
    verificationId: null,
    executionMode: "user",
    displayMode: "STANDARD",
    internalExecutionDepth: "FULL_PROTOCOL",
    renderedCompressionLevel: "NONE",
    hasExpandableDeepView: false,
    decisiveReasoningElements: null,
    compressionIntegrityPass: null,
    hasUserInput: true,
    runMode: null,
    executionPath: null,
    finalStatus: null,
    outputStatus: null,
    terminalTruthSnapshot: null,
    snapshotStatus: null,
    terminalAssessment: null,
    runtimeLayers: null,
    comparisonGroupId: null,
    inviteCodeId: null,
    userSessionId: null,
    analysisType: null,
    priorSessionId: null,
    priorContext: null,
    symbolStack: null,
    toneCode: null,
    archetypePrediction: null,
    behavioralSignals: null,
    researchCitations: null,
    deviceInfo: null,
    engagementScore: null,
    conversionScore: null,
    resonanceRating: null,
    objectiveScores: null,
    routeFamily: null,
    routeFamilyConfidence: null,
    routeFamilySignalsMatched: null,
    routeFamilyClassifierVersion: null,
    executionVersion: null,
    protocolVersion: null,
    lastPhaseCompletedAt: null,
    failureReason: null,
    clarificationQuestion: null,
    clarificationDeadline: null,
    notifyEmail: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function retrievalDecisionCalls() {
  return logSessionEventSpy.mock.calls.filter(
    (c) => c[1] === "RETRIEVAL_DECISION",
  );
}
function retrievalFailureCalls() {
  return logSessionEventSpy.mock.calls.filter(
    (c) => c[1] === "RETRIEVAL_FAILURE",
  );
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("phase-controller per-phase attachment retrieval — integration", () => {
  beforeEach(() => {
    retrieveChunksForPhaseSpy.mockReset();
    logSessionEventSpy.mockReset();
    logSessionEventSpy.mockResolvedValue(undefined);
    executePhaseStub.mockReset();
    executePhaseStub.mockResolvedValue({
      status: "passed",
      output: "Stub phase output.",
    });
    getCachedSessionStub.mockReset();
    getCachedSessionStub.mockImplementation(() =>
      Promise.resolve(buildMockSession()),
    );
  });

  // ── T1: one advanceSession call → exactly one retriever invocation ──────────

  it("T1: single advanceSession call with attachmentDocumentId invokes retrieveChunksForPhase exactly once", async () => {
    retrieveChunksForPhaseSpy.mockResolvedValue(MOCK_RETRIEVAL_SUCCESS);

    await advanceSession(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof advanceSession>[1],
      "What are renewable energy sources?",
      "openai",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      ATTACH_DOC_ID,
    ).catch(() => {});

    expect(retrieveChunksForPhaseSpy).toHaveBeenCalledTimes(1);
    expect(retrieveChunksForPhaseSpy).toHaveBeenCalledWith(
      expect.any(String),
      ATTACH_DOC_ID,
      "openai",
    );
  });

  // ── T2: two sequential calls → two independent retriever invocations ─────────

  it("T2: two sequential advanceSession calls each trigger an independent retrieveChunksForPhase call (per-phase, not per-session)", async () => {
    retrieveChunksForPhaseSpy.mockResolvedValue(MOCK_RETRIEVAL_SUCCESS);

    await advanceSession(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof advanceSession>[1],
      "Explain solar energy.",
      "openai",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      ATTACH_DOC_ID,
    ).catch(() => {});

    expect(retrieveChunksForPhaseSpy).toHaveBeenCalledTimes(1);
    const firstQuery = retrieveChunksForPhaseSpy.mock.calls[0][0];

    await advanceSession(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof advanceSession>[1],
      "Explain wind energy.",
      "openai",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      ATTACH_DOC_ID,
    ).catch(() => {});

    // If retrieval were hoisted to session-level the spy would see 1 call total.
    expect(retrieveChunksForPhaseSpy).toHaveBeenCalledTimes(2);
    const secondQuery = retrieveChunksForPhaseSpy.mock.calls[1][0];

    // Different prompts → different retrieval queries.
    expect(firstQuery).not.toBe(secondQuery);
    // Same document ID both times.
    expect(retrieveChunksForPhaseSpy.mock.calls[0][1]).toBe(ATTACH_DOC_ID);
    expect(retrieveChunksForPhaseSpy.mock.calls[1][1]).toBe(ATTACH_DOC_ID);
  });

  // ── T3: RETRIEVAL_DECISION audit event emitted per advanceSession call ───────

  it("T3: RETRIEVAL_DECISION audit event is emitted via logSessionEvent once per successful advanceSession call", async () => {
    retrieveChunksForPhaseSpy.mockResolvedValue(MOCK_RETRIEVAL_SUCCESS);

    await advanceSession(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof advanceSession>[1],
      "What is renewable energy?",
      "openai",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      ATTACH_DOC_ID,
    ).catch(() => {});

    const decisions = retrievalDecisionCalls();
    expect(decisions).toHaveLength(1);

    const payload = decisions[0][2] as Record<string, unknown>;
    expect(decisions[0][0]).toBe(SESSION_ID);
    expect(payload.documentId).toBe(String(ATTACH_DOC_ID));
    expect(payload.phaseId).toBe("phase_test_attach");
    expect(payload.chunksSelected).toBe(1);
    expect(payload.selectionStrategy).toBe("bm25");
  });

  // ── T4: two calls → two RETRIEVAL_DECISION events ────────────────────────────

  it("T4: two advanceSession calls emit two separate RETRIEVAL_DECISION audit events", async () => {
    retrieveChunksForPhaseSpy.mockResolvedValue(MOCK_RETRIEVAL_SUCCESS);

    await advanceSession(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof advanceSession>[1],
      "Solar power question.",
      "openai",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      ATTACH_DOC_ID,
    ).catch(() => {});

    await advanceSession(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof advanceSession>[1],
      "Wind power question.",
      "openai",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      ATTACH_DOC_ID,
    ).catch(() => {});

    const decisions = retrievalDecisionCalls();
    expect(decisions).toHaveLength(2);
    for (const call of decisions) {
      const payload = call[2] as Record<string, unknown>;
      expect(payload.documentId).toBe(String(ATTACH_DOC_ID));
    }
  });

  // ── T5: no attachmentDocumentId → zero retriever calls ───────────────────────

  it("T5: omitting attachmentDocumentId causes zero retrieveChunksForPhase calls and zero RETRIEVAL_DECISION events", async () => {
    retrieveChunksForPhaseSpy.mockResolvedValue(MOCK_RETRIEVAL_SUCCESS);

    await advanceSession(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof advanceSession>[1],
      "What is solar energy?",
      "openai",
    ).catch(() => {});

    expect(retrieveChunksForPhaseSpy).toHaveBeenCalledTimes(0);
    expect(retrievalDecisionCalls()).toHaveLength(0);
  });

  // ── T6: retriever failure → RETRIEVAL_FAILURE not RETRIEVAL_DECISION ─────────

  it("T6: when retrieveChunksForPhase returns a failure, RETRIEVAL_FAILURE is emitted (not RETRIEVAL_DECISION)", async () => {
    retrieveChunksForPhaseSpy.mockResolvedValue({
      error: "Document not found",
      documentId: String(ATTACH_DOC_ID),
    });

    await advanceSession(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof advanceSession>[1],
      "What is renewable energy?",
      "openai",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      ATTACH_DOC_ID,
    ).catch(() => {});

    expect(retrieveChunksForPhaseSpy).toHaveBeenCalledTimes(1);
    expect(retrievalDecisionCalls()).toHaveLength(0);
    expect(retrievalFailureCalls()).toHaveLength(1);
  });
});
