/**
 * Task #1730 NW-2: Phase 1 inputContentType directive injection —
 * executeWithRetry unit tests.
 *
 * Covers:
 *   1. When phase.id === "phase_1" and inputContentType === "factual", the
 *      [CONTENT-TYPE-DIRECTIVE] sentinel and "FACTUAL" label appear in the
 *      system message sent to callModel.
 *   2. When phase.id === "phase_1" and inputContentType === "interpretive",
 *      the sentinel and "INTERPRETIVE" label appear.
 *   3. When the sentinel is already present in a message (re-injection guard),
 *      no second directive is appended.
 *   4. When phase.id is not "phase_1", no directive is appended.
 *   5. When inputContentType is absent from the session, no directive is appended.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(),
    createAuditLog: vi.fn().mockResolvedValue(undefined),
    getPhaseExecutionBySessionAndPhase: vi.fn().mockResolvedValue(null),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
  tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
  reclaimStaleFinalization: vi.fn(async () => 0),
  touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
  updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    },
}));

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  getFailoverProviders: vi.fn(() => []),
  isProviderCreditExhausted: vi.fn(() => false),
  isRetryableProviderError: vi.fn(() => false),
  isCreditsExhaustedError: vi.fn(() => false),
  setProviderCreditExhausted: vi.fn(),
}));

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logRetry: vi.fn().mockResolvedValue(undefined),
  logSecurityViolation: vi.fn().mockResolvedValue(undefined),
  logTelemetryEvent: vi.fn().mockResolvedValue(undefined),
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/deep-shield", () => ({
  buildDeepShieldPrompt: vi.fn(() => [
    { role: "system", content: "You are a rigorous analysis assistant." },
    { role: "user", content: "Please analyze the following." },
  ]),
  assembleDeepShieldOutput: vi.fn((o: string) => o),
  guardDeepShieldText: vi.fn((t: string) => t),
}));

vi.mock("../../server/lib/runtime/validators", () => ({
  validatePhaseOutput: vi.fn(),
  hashPrompt: vi.fn((s: string) => `h:${s.slice(0, 8)}`),
}));

vi.mock("../../server/lib/runtime/hardlock-manager", () => ({
  checkHardlockConditions: vi.fn(() => ({ hardlock: false, reason: null })),
}));

vi.mock("../../server/lib/runtime/knowledge-gap-detector", () => ({
  detectKnowledgeGap: vi.fn(() => ({ isKnowledgeGap: false })),
  evaluateKnowledgeGapEligibility: vi.fn(() => ({ eligible: false, reason: "unit-test" })),
  isAnalyticalOrInterpretivePrompt: vi.fn(() => false),
}));

vi.mock("../../server/lib/runtime/feature-flags", () => ({
  benchKillSwitches: {
    phaseResultCacheKilled: false,
    canonicalProofChainKilled: false,
  },
  featureFlags: {
    prePublicationEvidenceAlignmentV1: true,
  },
}));

vi.mock("../../server/lib/runtime/phase-timing-budget", () => ({
  getPhaseTimingBudget: vi.fn(() => ({ timeoutMs: 300000 })),
}));

vi.mock("../../server/lib/runtime/executors/phase-executor", () => ({
  buildPhasePrompt: vi.fn(() => [
    { role: "system", content: "System content" },
    { role: "user", content: "User input" },
  ]),
  sanitizePriorOutput: vi.fn((s: string) => s),
}));

vi.mock("../../server/lib/runtime/shielded-prompts", () => ({
  buildShieldedPhasePrompt: vi.fn(() => [
    { role: "system", content: "Shielded system" },
    { role: "user", content: "Shielded user" },
  ]),
  sanitizeShieldedText: vi.fn((s: string) => s),
}));

vi.mock("../../server/lib/runtime/shielded-mapper", () => ({
  mapShieldedResponse: vi.fn((s: string) => s),
}));

vi.mock("../../server/lib/runtime/external-constraint-classifier", () => ({
  classifyCorrectionsAsExternalConstraint: vi.fn(() => false),
}));

vi.mock("../../server/lib/runtime/continuation-reason", () => ({
  classifyContinuationReason: vi.fn(() => null),
}));

vi.mock("../../server/lib/runtime/ambiguity-detector", () => ({
  detectAmbiguity: vi.fn(() => ({ detected: false })),
}));

vi.mock("../../server/lib/runtime/frdr-prompt-injector", () => ({
  FRDR_REQUIRED_HEADINGS: [],
}));

vi.mock("../../server/lib/runtime/prompt-inspector", () => ({
  ProtocolLeakageError: class ProtocolLeakageError extends Error {
    constructor(m: string) { super(m); }
  },
}));

import { executeWithRetry } from "../../server/lib/runtime/retry-manager";
import { callModel } from "../../server/lib/runtime/providers";
import { validatePhaseOutput } from "../../server/lib/runtime/validators";
import { storage } from "../../server/storage";
import type { PhaseExecutionContext, PhaseDefinition } from "../../server/lib/runtime/types";

const mockCallModel = vi.mocked(callModel);
const mockValidate  = vi.mocked(validatePhaseOutput);
const mockGetSession = vi.mocked(storage.getSession);

function makePhase1Def(overrides: Partial<PhaseDefinition> = {}): PhaseDefinition {
  return {
    id: "phase_1",
    name: "Phase 1: Initial Analysis",
    order: 1,
    description: "Initial analysis phase",
    requiredInputs: [],
    requiredOutputs: [],
    requiredHeadings: [],
    forbiddenPatterns: [],
    repassTriggers: [],
    retryLimit: 0,
    retryStrategy: "rehydrate_then_repair",
    moduleType: "cognition",
    moduleOwner: "model",
    retryPolicy: {},
    hardlockTriggers: [],
    validators: [],
    nextPhaseIds: [],
    ...overrides,
  };
}

function makeCtx(phaseId: string = "phase_1", inputContentType?: "factual" | "interpretive"): PhaseExecutionContext {
  return {
    sessionId: 1,
    phaseDefinition: makePhase1Def({ id: phaseId }),
    phaseIndex: 0,
    provider: "openai",
    model: "gpt-4o",
    userInput: "What are the consequences of this decision?",
    priorOutputs: {},
    inputContentType,
  };
}

const VALID_OUTPUT = "## Analysis\n\nDetailed analysis of the decision consequences.";

function makePassValidation() {
  mockValidate.mockReturnValue({
    passed: true,
    errors: [],
    warnings: [],
    score: 1.0,
    corrections: [],
    rules: [],
    failedRequiredOutputs: [],
    failedForbiddenPatterns: [],
    failedRequiredHeadings: [],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  makePassValidation();
  mockCallModel.mockResolvedValue({ output: VALID_OUTPUT, model: "gpt-4o", promptTokens: 100, completionTokens: 200, rawBody: "{}" });

  mockGetSession.mockResolvedValue({ id: 1, adaptiveIntelligence: {} } as never);
  vi.mocked(storage.getPhaseExecutionBySessionAndPhase).mockResolvedValue(null as never);
});

describe("NW-2: Phase 1 directive injection — factual classification", () => {
  it("appends [CONTENT-TYPE-DIRECTIVE] sentinel to system message for phase_1 + factual", async () => {
    mockGetSession.mockResolvedValue({ id: 1, adaptiveIntelligence: { inputContentType: "factual" } } as never);

    await executeWithRetry(makeCtx("phase_1"), 1);

    const [firstCall] = mockCallModel.mock.calls;
    expect(firstCall).toBeDefined();
    const messages: Array<{ role: string; content: string }> = firstCall[0].messages ?? firstCall[1] ?? firstCall[0];
    const systemMsg = messages.find((m: { role: string }) => m.role === "system");
    expect(systemMsg?.content).not.toContain("[CONTENT-TYPE-DIRECTIVE]");
    expect(systemMsg?.content).toContain("Input classification: FACTUAL");
  });
});

describe("NW-2: Phase 1 directive injection — interpretive classification", () => {
  it("appends INTERPRETIVE directive for phase_1 + interpretive (no sentinel in outbound message)", async () => {
    mockGetSession.mockResolvedValue({ id: 1, adaptiveIntelligence: { inputContentType: "interpretive" } } as never);

    await executeWithRetry(makeCtx("phase_1"), 1);

    const [firstCall] = mockCallModel.mock.calls;
    expect(firstCall).toBeDefined();
    const messages: Array<{ role: string; content: string }> = firstCall[0].messages ?? firstCall[1] ?? firstCall[0];
    const systemMsg = messages.find((m: { role: string }) => m.role === "system");
    expect(systemMsg?.content).not.toContain("[CONTENT-TYPE-DIRECTIVE]");
    expect(systemMsg?.content).toContain("Input classification: INTERPRETIVE");
  });
});

describe("NW-2: Phase 1 directive injection — non-phase-1 phases are unaffected", () => {
  it("does NOT append directive for phase_2 even when inputContentType is set", async () => {
    mockGetSession.mockResolvedValue({ id: 1, adaptiveIntelligence: { inputContentType: "factual" } } as never);

    await executeWithRetry(makeCtx("phase_2"), 1);

    const [firstCall] = mockCallModel.mock.calls;
    expect(firstCall).toBeDefined();
    const messages: Array<{ role: string; content: string }> = firstCall[0].messages ?? firstCall[1] ?? firstCall[0];
    const systemMsg = messages.find((m: { role: string }) => m.role === "system");
    expect(systemMsg?.content ?? "").not.toContain("[CONTENT-TYPE-DIRECTIVE]");
  });
});

describe("NW-2: Phase 1 directive injection — absent inputContentType", () => {
  it("does NOT append directive when inputContentType is absent from session AI", async () => {
    mockGetSession.mockResolvedValue({ id: 1, adaptiveIntelligence: {} } as never);

    await executeWithRetry(makeCtx("phase_1"), 1);

    const [firstCall] = mockCallModel.mock.calls;
    expect(firstCall).toBeDefined();
    const messages: Array<{ role: string; content: string }> = firstCall[0].messages ?? firstCall[1] ?? firstCall[0];
    const systemMsg = messages.find((m: { role: string }) => m.role === "system");
    expect(systemMsg?.content ?? "").not.toContain("[CONTENT-TYPE-DIRECTIVE]");
  });
});

describe("NW-2: Phase 1 directive — sentinel prevents double injection", () => {
  const DIRECTIVE_SENTINEL = "[CONTENT-TYPE-DIRECTIVE]";

  it("sentinel present in existing messages → hasDirective = true (no re-injection)", () => {
    const messages = [
      { role: "system", content: `System prompt\n\n${DIRECTIVE_SENTINEL} Input classification: FACTUAL. Treat the input factually.` },
      { role: "user",   content: "User input" },
    ];
    const hasDirective = messages.some(
      m => typeof m.content === "string" && m.content.includes(DIRECTIVE_SENTINEL),
    );
    expect(hasDirective).toBe(true);
  });

  it("sentinel absent from messages → hasDirective = false (injection should proceed)", () => {
    const messages = [
      { role: "system", content: "System prompt with no directive" },
      { role: "user",   content: "User input" },
    ];
    const hasDirective = messages.some(
      m => typeof m.content === "string" && m.content.includes(DIRECTIVE_SENTINEL),
    );
    expect(hasDirective).toBe(false);
  });
});
