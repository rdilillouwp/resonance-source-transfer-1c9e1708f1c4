/**
 * Task #1336 — Regression coverage for per-phase attachment retrieval
 * (introduced in Task #1325E).
 *
 * These tests verify:
 *   1. Every `executeWithRetry` call always has a non-null `contextAssembly`
 *      with at least an empty `attachedChunks` array (back-fill guard).
 *   2. No `sourceDocumentText` field exists on `PhaseExecutionContext` at
 *      runtime — the per-phase retrieval path fully replaces the old
 *      whole-document injection scalar.
 *   3. Contract: when `attachedChunks` are present, the system message
 *      content forwarded to `callModel` includes `[CONTEXT DOCUMENTS]` and
 *      the per-chunk source labels produced by `formatAttachedChunksBlock`.
 *   4. When `attachedChunks` is empty, no `[CONTEXT DOCUMENTS]` header is
 *      injected into the system message.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mock declarations (must be hoisted above imports) ────────────────────────

const callModelMock = vi.fn();
const validatePhaseOutputMock = vi.fn();
const checkHardlockConditionsMock = vi.fn();
const logSessionEventMock = vi.fn().mockResolvedValue(undefined);
const logTelemetryEventMock = vi.fn().mockResolvedValue(undefined);
const logRetryMock = vi.fn().mockResolvedValue(undefined);
const logSecurityViolationMock = vi.fn().mockResolvedValue(undefined);
const storageGetSessionMock = vi.fn().mockResolvedValue(null);
const storageUpdatePhaseExecutionMock = vi.fn().mockResolvedValue(undefined);
const buildDeepShieldPromptMock = vi.fn();

vi.mock("../../server/lib/runtime/providers", async () => {
  const actual = await vi.importActual<typeof import("../../server/lib/runtime/providers")>(
    "../../server/lib/runtime/providers",
  );
  return {
    ...actual,
    callModel: (...args: unknown[]) => callModelMock(...args),
    getFailoverProviders: vi.fn().mockReturnValue(["openai"]),
    isRetryableProviderError: vi.fn().mockReturnValue(false),
  };
});

vi.mock("../../server/lib/runtime/validators", async () => {
  const actual = await vi.importActual<typeof import("../../server/lib/runtime/validators")>(
    "../../server/lib/runtime/validators",
  );
  return {
    ...actual,
    validatePhaseOutput: (...args: unknown[]) => validatePhaseOutputMock(...args),
  };
});

vi.mock("../../server/lib/runtime/hardlock-manager", () => ({
  checkHardlockConditions: (...args: unknown[]) => checkHardlockConditionsMock(...args),
}));

vi.mock("../../server/lib/runtime/audit-logger", async () => {
  const actual = await vi.importActual<typeof import("../../server/lib/runtime/audit-logger")>(
    "../../server/lib/runtime/audit-logger",
  );
  return {
    ...actual,
    logRetry: (...args: unknown[]) => logRetryMock(...args),
    logSecurityViolation: (...args: unknown[]) => logSecurityViolationMock(...args),
    logTelemetryEvent: (...args: unknown[]) => logTelemetryEventMock(...args),
    logSessionEvent: (...args: unknown[]) => logSessionEventMock(...args),
  };
});

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: (...args: unknown[]) => storageGetSessionMock(...args),
    updatePhaseExecution: (...args: unknown[]) => storageUpdatePhaseExecutionMock(...args),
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

vi.mock("../../server/lib/runtime/deep-shield", async () => {
  const actual = await vi.importActual<typeof import("../../server/lib/runtime/deep-shield")>(
    "../../server/lib/runtime/deep-shield",
  );
  return {
    ...actual,
    buildDeepShieldPrompt: (...args: unknown[]) => buildDeepShieldPromptMock(...args),
  };
});

// ── Module under test ────────────────────────────────────────────────────────

import { executeWithRetry } from "../../server/lib/runtime/retry-manager";
import type { PhaseDefinition, PhaseExecutionContext } from "../../server/lib/runtime/types";
import type { ContextAssembly } from "../../shared/types/context-assembly";

// ── Helpers ──────────────────────────────────────────────────────────────────

function makePhase(overrides: Partial<PhaseDefinition> = {}): PhaseDefinition {
  return {
    id: "phase_1",
    name: "Test Phase",
    order: 1,
    description: "test",
    requiredInputs: [],
    requiredOutputs: [],
    requiredHeadings: [],
    forbiddenPatterns: [],
    repassTriggers: [],
    retryLimit: 0,
    retryStrategy: "rehydrate_then_repair",
    moduleType: "cognition",
    moduleOwner: "model",
    retryPolicy: { maxAttempts: 1, strategy: "rehydrate_then_repair" },
    hardlockTriggers: [],
    validators: [],
    nextPhaseIds: [],
    ...overrides,
  };
}

function makeCtx(
  phase: PhaseDefinition,
  assembly?: ContextAssembly,
): PhaseExecutionContext {
  return {
    sessionId: 777_001,
    phaseDefinition: phase,
    phaseIndex: 0,
    provider: "openai",
    model: "gpt-test",
    userInput: "What is the capital of France?",
    priorOutputs: {},
    inputContentType: "factual",
    routeProfile: "express",
    ...(assembly !== undefined ? { contextAssembly: assembly } : {}),
  };
}

const HAPPY_MODEL_RESPONSE = {
  output: JSON.stringify({
    phaseOutput: "The capital of France is **Paris**.",
    cognitiveAssessment: {
      status: "unavailable",
      reasonCode: "NOT_REQUESTED",
      dimensions: [],
    },
  }),
  promptTokens: 10,
  completionTokens: 8,
  model: "gpt-test",
  provider: "openai" as const,
  finishReason: "stop",
  providerRequestId: "req_test_1",
};

const PASS_VALIDATION = {
  phaseId: "phase_1",
  passed: true,
  hardlocked: false,
  rules: [],
  summary: "ok",
  corrections: [],
};

// ── Setup ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  callModelMock.mockReset();
  validatePhaseOutputMock.mockReset();
  checkHardlockConditionsMock.mockReset();
  logSessionEventMock.mockClear();
  logTelemetryEventMock.mockClear();
  logRetryMock.mockClear();
  storageGetSessionMock.mockReset().mockResolvedValue(null);
  storageUpdatePhaseExecutionMock.mockReset().mockResolvedValue(undefined);

  buildDeepShieldPromptMock.mockReturnValue([
    { role: "system", content: "Phase system instructions." },
    { role: "user", content: "What is the capital of France?" },
  ]);
  validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);
  checkHardlockConditionsMock.mockReturnValue({ shouldHardlock: false });
  callModelMock.mockResolvedValue(HAPPY_MODEL_RESPONSE);
});

// ── Tests: contextAssembly guard ─────────────────────────────────────────────

describe("executeWithRetry — Task #1325E contextAssembly guard", () => {
  it("back-fills a missing contextAssembly so it is always non-null with an empty attachedChunks array", async () => {
    const phase = makePhase();
    // Deliberately omit contextAssembly (simulates a pre-1325E caller or
    // backward-compat referee re-run that builds a ctx without it).
    const ctx = makeCtx(phase);
    expect(ctx.contextAssembly).toBeUndefined();

    await executeWithRetry(ctx, 1);

    // After the call, contextAssembly must be back-filled on the ctx object.
    expect(ctx.contextAssembly).not.toBeNull();
    expect(ctx.contextAssembly).toBeDefined();
    expect(Array.isArray(ctx.contextAssembly!.attachedChunks)).toBe(true);
    expect(ctx.contextAssembly!.attachedChunks).toHaveLength(0);
    expect(typeof ctx.contextAssembly!.userPrompt).toBe("string");
  });

  it("preserves a pre-built contextAssembly provided by the caller (no replacement)", async () => {
    const phase = makePhase();
    const assembly: ContextAssembly = {
      userPrompt: "What is the capital of France?",
      attachedChunks: [],
      phaseSystemPrompt: "",
    };
    const ctx = makeCtx(phase, assembly);

    await executeWithRetry(ctx, 2);

    // The same assembly object identity must be preserved on ctx.
    expect(ctx.contextAssembly).toBe(assembly);
    expect(ctx.contextAssembly!.attachedChunks).toHaveLength(0);
  });

  it("ctx without contextAssembly still produces a successful phase result", async () => {
    const phase = makePhase();
    const ctx = makeCtx(phase);

    const { result } = await executeWithRetry(ctx, 3);

    expect(result.status).toBe("passed");
    expect(callModelMock).toHaveBeenCalledTimes(1);
  });

  it("back-filled contextAssembly carries the userInput as its userPrompt", async () => {
    const phase = makePhase();
    const ctx = makeCtx(phase);
    ctx.userInput = "Unique sentinel prompt for this test";

    await executeWithRetry(ctx, 4);

    expect(ctx.contextAssembly!.userPrompt).toBe("Unique sentinel prompt for this test");
  });
});

// ── Tests: no sourceDocumentText on PhaseExecutionContext ────────────────────

describe("PhaseExecutionContext — no sourceDocumentText field (Task #1325E removal)", () => {
  it("a newly constructed PhaseExecutionContext has no sourceDocumentText property", () => {
    const ctx: PhaseExecutionContext = {
      sessionId: 1,
      phaseDefinition: makePhase(),
      phaseIndex: 0,
      provider: "openai",
      model: "gpt-test",
      userInput: "test",
      priorOutputs: {},
    };
    // The old whole-document injection scalar must not exist at runtime.
    expect("sourceDocumentText" in ctx).toBe(false);
    expect((ctx as Record<string, unknown>).sourceDocumentText).toBeUndefined();
  });

  it("ctx with a contextAssembly also has no sourceDocumentText property", () => {
    const assembly: ContextAssembly = {
      userPrompt: "test",
      attachedChunks: [],
      phaseSystemPrompt: "",
    };
    const ctx: PhaseExecutionContext = {
      sessionId: 2,
      phaseDefinition: makePhase(),
      phaseIndex: 0,
      provider: "openai",
      model: "gpt-test",
      userInput: "test",
      priorOutputs: {},
      contextAssembly: assembly,
    };
    expect("sourceDocumentText" in ctx).toBe(false);
    expect((ctx as Record<string, unknown>).sourceDocumentText).toBeUndefined();
  });
});

// ── Tests: referee rerun path — contextAssembly is always provided ────────────

describe("executeWithRetry — referee rerun path (Task #1325E, phase-controller lines 452–467)", () => {
  it("referee ctx with empty attachedChunks preserves the assembly — no back-fill or replacement occurs", async () => {
    const phase = makePhase();
    // The referee path in phase-controller always builds a ContextAssembly
    // with attachedChunks: [] before constructing ctx. This simulates that.
    const refereeAssembly: ContextAssembly = {
      userPrompt: "[CROSS-PHASE REFEREE REPAIR DIRECTIVES]\n...\nOriginal question",
      attachedChunks: [],   // referee never injects attachment chunks
      phaseSystemPrompt: "",
    };
    const ctx = makeCtx(phase, refereeAssembly);

    await executeWithRetry(ctx, 20);

    // The referee's assembly object must not be replaced.
    expect(ctx.contextAssembly).toBe(refereeAssembly);
    // Chunks remain empty — referee runs with prompt-only context.
    expect(ctx.contextAssembly!.attachedChunks).toHaveLength(0);
  });

  it("referee path produces a successful result with an empty-chunk assembly", async () => {
    const phase = makePhase();
    const refereeAssembly: ContextAssembly = {
      userPrompt: "[CROSS-PHASE REFEREE REPAIR DIRECTIVES]\nOriginal: test question",
      attachedChunks: [],
      phaseSystemPrompt: "",
    };
    const ctx = makeCtx(phase, refereeAssembly);

    const { result } = await executeWithRetry(ctx, 21);

    expect(result.status).toBe("passed");
    expect(callModelMock).toHaveBeenCalledTimes(1);
  });

  it("referee path: callModel receives a system message WITHOUT [CONTEXT DOCUMENTS] (no chunks injected)", async () => {
    const phase = makePhase();
    const refereeAssembly: ContextAssembly = {
      userPrompt: "[CROSS-PHASE REFEREE REPAIR DIRECTIVES]\nOriginal: test question",
      attachedChunks: [],
      phaseSystemPrompt: "",
    };
    const ctx = makeCtx(phase, refereeAssembly);

    await executeWithRetry(ctx, 22);

    expect(callModelMock).toHaveBeenCalledTimes(1);
    const [callArgs] = callModelMock.mock.calls[0] as [{ messages: { role: string; content: string }[] }];
    const systemMsg = callArgs.messages.find((m) => m.role === "system");
    expect(systemMsg).toBeDefined();
    // No context document block must appear in the referee's system message.
    expect(systemMsg!.content).not.toContain("[CONTEXT DOCUMENTS]");
  });

  it("referee path: phaseSystemPrompt is populated from the built messages just like the normal path", async () => {
    const phase = makePhase();
    const refereeAssembly: ContextAssembly = {
      userPrompt: "[CROSS-PHASE REFEREE REPAIR DIRECTIVES]\nOriginal: test question",
      attachedChunks: [],
      phaseSystemPrompt: "",
    };
    const ctx = makeCtx(phase, refereeAssembly);

    await executeWithRetry(ctx, 23);

    // phaseSystemPrompt must be extracted and stored on the assembly.
    expect(ctx.contextAssembly!.phaseSystemPrompt).toBe("Phase system instructions.");
  });
});

// ── Tests: chunk label injection contract ────────────────────────────────────

describe("executeWithRetry — Task #1325E chunk label injection contract", () => {
  it("system message passed to callModel includes [CONTEXT DOCUMENTS] and per-chunk source labels when attachedChunks are present", async () => {
    const phase = makePhase();
    const assembly: ContextAssembly = {
      userPrompt: "What is the capital of France?",
      attachedChunks: [
        {
          documentId: "42",
          documentName: "geography.txt",
          chunkIndex: 0,
          byteRangeStart: 0,
          byteRangeEnd: 500,
          content: "France is a country in Western Europe. Its capital is Paris.",
          relevanceScore: 3.5,
        },
        {
          documentId: "42",
          documentName: "geography.txt",
          chunkIndex: 1,
          byteRangeStart: 501,
          byteRangeEnd: 1000,
          content: "Paris has been the capital of France since the 10th century.",
          relevanceScore: 2.1,
        },
      ],
      phaseSystemPrompt: "",
    };
    const ctx = makeCtx(phase, assembly);

    await executeWithRetry(ctx, 10);

    expect(callModelMock).toHaveBeenCalledTimes(1);
    const [callArgs] = callModelMock.mock.calls[0] as [{ messages: { role: string; content: string }[] }];
    const systemMsg = callArgs.messages.find((m) => m.role === "system");
    expect(systemMsg).toBeDefined();
    const content = systemMsg!.content;

    // The formatted context block must be present.
    expect(content).toContain("[CONTEXT DOCUMENTS]");
    expect(content).toContain("[END CONTEXT DOCUMENTS]");

    // Each chunk must have its label in the system message.
    expect(content).toContain("[Source: geography.txt, Chunk 0, Bytes 0–500]");
    expect(content).toContain("[Source: geography.txt, Chunk 1, Bytes 501–1000]");

    // The actual chunk content must be injected.
    expect(content).toContain("France is a country in Western Europe.");
    expect(content).toContain("Paris has been the capital of France since the 10th century.");

    // The original phase system instructions must follow the context block.
    expect(content).toContain("Phase system instructions.");
    // Context block must appear BEFORE the phase instructions (priority order).
    const contextIdx = content.indexOf("[CONTEXT DOCUMENTS]");
    const phaseInstructionsIdx = content.indexOf("Phase system instructions.");
    expect(contextIdx).toBeLessThan(phaseInstructionsIdx);
  });

  it("system message is NOT modified with [CONTEXT DOCUMENTS] when attachedChunks is empty", async () => {
    const phase = makePhase();
    const assembly: ContextAssembly = {
      userPrompt: "What is the capital of France?",
      attachedChunks: [],
      phaseSystemPrompt: "",
    };
    const ctx = makeCtx(phase, assembly);

    await executeWithRetry(ctx, 11);

    expect(callModelMock).toHaveBeenCalledTimes(1);
    const [callArgs] = callModelMock.mock.calls[0] as [{ messages: { role: string; content: string }[] }];
    const systemMsg = callArgs.messages.find((m) => m.role === "system");
    expect(systemMsg).toBeDefined();
    expect(systemMsg!.content).not.toContain("[CONTEXT DOCUMENTS]");
    // Original phase instructions must still be intact.
    expect(systemMsg!.content).toContain("Phase system instructions.");
  });

  it("system message with chunks also populates contextAssembly.phaseSystemPrompt", async () => {
    const phase = makePhase();
    const assembly: ContextAssembly = {
      userPrompt: "What is the capital of France?",
      attachedChunks: [
        {
          documentId: "1",
          documentName: "doc.txt",
          chunkIndex: 0,
          byteRangeStart: 0,
          byteRangeEnd: 100,
          content: "Some relevant content.",
          relevanceScore: 1.0,
        },
      ],
      phaseSystemPrompt: "",
    };
    const ctx = makeCtx(phase, assembly);

    await executeWithRetry(ctx, 12);

    // retry-manager must extract the built system prompt and write it back
    // onto the assembly so the assembly is the authoritative record.
    expect(ctx.contextAssembly!.phaseSystemPrompt).toBe("Phase system instructions.");
  });
});

// ── Tests: retry-path chunk identity contract (Task #1340) ───────────────────

/**
 * Contract: `ctx.contextAssembly.attachedChunks` is set once by the
 * phase-controller via `retrieveChunksForPhase` before `executeWithRetry` is
 * called. The retry manager has no retrieval callback; it reuses the same
 * array reference on every attempt. This is an intentional design choice —
 * the chunk set is stable (frozen) for the entire lifetime of a single
 * `executeWithRetry` call.
 *
 * These tests verify that contract:
 *   1. The `attachedChunks` array reference is identical before and after a
 *      retry, regardless of whether chunks are present or absent.
 *   2. The system message passed to `callModel` on a retry attempt contains
 *      the same chunk content as on the initial attempt.
 *   3. An empty-chunks session remains empty-chunks across retries — no
 *      phantom chunks are injected by the retry path.
 */
describe("executeWithRetry — Task #1340 retry-path chunk identity contract", () => {
  const FAIL_VALIDATION_NON_PHRASE = {
    phaseId: "phase_1",
    passed: false,
    hardlocked: false,
    rules: [],
    summary: "failed",
    // Non-phrase-only correction: triggers the standard repair prompt path
    // so the model is called again on the retry attempt.
    corrections: ["Missing required headings: ## Analysis"],
  };

  it("ctx.contextAssembly.attachedChunks is the exact same array reference after a retry (chunks present)", async () => {
    const chunks = [
      {
        documentId: "55",
        documentName: "atlas.txt",
        chunkIndex: 0,
        byteRangeStart: 0,
        byteRangeEnd: 400,
        content: "France is in Western Europe.",
        relevanceScore: 4.0,
      },
    ];
    const assembly: ContextAssembly = {
      userPrompt: "What is the capital of France?",
      attachedChunks: chunks,
      phaseSystemPrompt: "",
    };
    // retryLimit: 1 allows one retry attempt (two total model calls).
    const phase = makePhase({ retryLimit: 1 });
    const ctx = makeCtx(phase, assembly);

    // Fail on the first validation, pass on the second.
    validatePhaseOutputMock
      .mockReturnValueOnce(FAIL_VALIDATION_NON_PHRASE)
      .mockReturnValueOnce({ ...FAIL_VALIDATION_NON_PHRASE, passed: true, corrections: [] });
    callModelMock.mockResolvedValue(HAPPY_MODEL_RESPONSE);

    // Capture the array reference BEFORE the call.
    const chunksBefore = ctx.contextAssembly!.attachedChunks;

    await executeWithRetry(ctx, 30);

    // The reference must be identical — no replacement or copy was made.
    expect(ctx.contextAssembly!.attachedChunks).toBe(chunksBefore);
    // Content is the original chunk set (no additions or removals).
    expect(ctx.contextAssembly!.attachedChunks).toHaveLength(1);
    expect(ctx.contextAssembly!.attachedChunks[0].documentId).toBe("55");
    // Two model calls: initial attempt + one retry.
    expect(callModelMock).toHaveBeenCalledTimes(2);
  });

  it("the retry attempt injects the same chunk content into the system message as the initial attempt", async () => {
    const assembly: ContextAssembly = {
      userPrompt: "What is the capital of France?",
      attachedChunks: [
        {
          documentId: "77",
          documentName: "europe.txt",
          chunkIndex: 2,
          byteRangeStart: 200,
          byteRangeEnd: 600,
          content: "The capital of France is Paris.",
          relevanceScore: 5.0,
        },
      ],
      phaseSystemPrompt: "",
    };
    const phase = makePhase({ retryLimit: 1 });
    const ctx = makeCtx(phase, assembly);

    validatePhaseOutputMock
      .mockReturnValueOnce(FAIL_VALIDATION_NON_PHRASE)
      .mockReturnValueOnce({ ...FAIL_VALIDATION_NON_PHRASE, passed: true, corrections: [] });
    callModelMock.mockResolvedValue(HAPPY_MODEL_RESPONSE);

    await executeWithRetry(ctx, 31);

    expect(callModelMock).toHaveBeenCalledTimes(2);

    // Both calls must carry the same [CONTEXT DOCUMENTS] block in their
    // system message — the retry does not produce a different chunk set.
    const systemMsgForAttempt = (callIdx: number): string => {
      const [callArgs] = callModelMock.mock.calls[callIdx] as [{ messages: { role: string; content: string }[] }];
      const sysMsg = callArgs.messages.find((m) => m.role === "system");
      expect(sysMsg).toBeDefined();
      return sysMsg!.content;
    };

    const initialSystemMsg = systemMsgForAttempt(0);
    const retrySystemMsg = systemMsgForAttempt(1);

    // Both messages must contain the chunk content.
    expect(initialSystemMsg).toContain("The capital of France is Paris.");
    expect(retrySystemMsg).toContain("The capital of France is Paris.");

    // Both messages must carry the [CONTEXT DOCUMENTS] wrapper.
    expect(initialSystemMsg).toContain("[CONTEXT DOCUMENTS]");
    expect(retrySystemMsg).toContain("[CONTEXT DOCUMENTS]");

    // The chunk source label must appear in both calls.
    expect(initialSystemMsg).toContain("[Source: europe.txt, Chunk 2, Bytes 200–600]");
    expect(retrySystemMsg).toContain("[Source: europe.txt, Chunk 2, Bytes 200–600]");
  });

  it("empty-chunks session remains chunk-free across a retry — no phantom chunks injected", async () => {
    const assembly: ContextAssembly = {
      userPrompt: "What is the capital of France?",
      attachedChunks: [],
      phaseSystemPrompt: "",
    };
    const phase = makePhase({ retryLimit: 1 });
    const ctx = makeCtx(phase, assembly);

    validatePhaseOutputMock
      .mockReturnValueOnce(FAIL_VALIDATION_NON_PHRASE)
      .mockReturnValueOnce({ ...FAIL_VALIDATION_NON_PHRASE, passed: true, corrections: [] });
    callModelMock.mockResolvedValue(HAPPY_MODEL_RESPONSE);

    const chunksBefore = ctx.contextAssembly!.attachedChunks;

    await executeWithRetry(ctx, 32);

    // Array reference and length are both unchanged.
    expect(ctx.contextAssembly!.attachedChunks).toBe(chunksBefore);
    expect(ctx.contextAssembly!.attachedChunks).toHaveLength(0);

    // Neither model call should have received a [CONTEXT DOCUMENTS] block.
    for (let i = 0; i < callModelMock.mock.calls.length; i++) {
      const [callArgs] = callModelMock.mock.calls[i] as [{ messages: { role: string; content: string }[] }];
      const sysMsg = callArgs.messages.find((m) => m.role === "system");
      expect(sysMsg).toBeDefined();
      expect(sysMsg!.content).not.toContain("[CONTEXT DOCUMENTS]");
    }
  });

  it("attachedChunks array length is unchanged after a retry (known-stable contract)", async () => {
    const multiChunkAssembly: ContextAssembly = {
      userPrompt: "Summarize the document.",
      attachedChunks: [
        {
          documentId: "10",
          documentName: "report.txt",
          chunkIndex: 0,
          byteRangeStart: 0,
          byteRangeEnd: 250,
          content: "First section content.",
          relevanceScore: 3.2,
        },
        {
          documentId: "10",
          documentName: "report.txt",
          chunkIndex: 1,
          byteRangeStart: 251,
          byteRangeEnd: 500,
          content: "Second section content.",
          relevanceScore: 2.8,
        },
        {
          documentId: "10",
          documentName: "report.txt",
          chunkIndex: 2,
          byteRangeStart: 501,
          byteRangeEnd: 750,
          content: "Third section content.",
          relevanceScore: 2.1,
        },
      ],
      phaseSystemPrompt: "",
    };
    const phase = makePhase({ retryLimit: 1 });
    const ctx = makeCtx(phase, multiChunkAssembly);

    validatePhaseOutputMock
      .mockReturnValueOnce(FAIL_VALIDATION_NON_PHRASE)
      .mockReturnValueOnce({ ...FAIL_VALIDATION_NON_PHRASE, passed: true, corrections: [] });
    callModelMock.mockResolvedValue(HAPPY_MODEL_RESPONSE);

    await executeWithRetry(ctx, 33);

    // All three chunks must still be present — the retry did not trim or
    // augment the chunk list.
    expect(ctx.contextAssembly!.attachedChunks).toHaveLength(3);
    expect(ctx.contextAssembly!.attachedChunks[0].chunkIndex).toBe(0);
    expect(ctx.contextAssembly!.attachedChunks[1].chunkIndex).toBe(1);
    expect(ctx.contextAssembly!.attachedChunks[2].chunkIndex).toBe(2);
  });
});
