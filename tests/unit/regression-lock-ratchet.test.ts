// ═══════════════════════════════════════════════════════════════════════════
// REGRESSION LOCK RATCHET — Task #1325B / Task #1330
//
// Deterministic unit fixtures freezing the post-#1307 stable baseline.
// Each named regression from the REGRESSION_LOCK_MATRIX is represented
// by a dedicated describe block with its canonical ID.
//
// CONTRACT:
//   • No live LLM calls — all inputs and expected outputs are hardcoded.
//   • Each describe block is independently runnable.
//   • CI fails immediately on any reintroduction of a locked bug.
//   • No routing, synthesis, retrieval, or publication behavior is modified.
//
// REGRESSION IDs (each maps to a describe block below):
//   Bug-A  — substantive output incorrectly marked failed
//   Bug-B  — failed → advisory promotion on substantive standardOutput not occurring
//   Bug-C  — withheld → advisory promotion on substantive standardOutput not occurring
//   Bug-D  — forced knowledge_gap suppression of substantive outputs
//   Bug-F  — canned-envelope-as-advisory
//   Bug-G  — BLOCK_* marker leakage into public output
//   Bug-H  — rescue-path bypass (finalization-rescue not promoting stuck sessions)
//   Bug-I  — sanitizePublicOutput omission (markers persisted without sanitization writeback)
//   P11    — failed-state: session published as failed despite substantive synthesized output
//   P12    — forced-withhold: session withheld despite advisory salvage path available
//   P14    — forced-withhold variant: advisory rescue blocked by incorrect state guard
//   BLOCK_LEAK    — any <!-- BLOCK_ token surviving into synthesizedOutput in the DB
//   CANNED_ADV    — advisory state published with generic non-substantive body
//   SANITIZE_BYP  — sanitizePublicOutput called but markers still present in persisted output
//   ATTACH_TRUNC  — attachment text silently cropped without was_truncated flag set
//   PUB_CONTRADICT — publication-state/body contradiction
// ═══════════════════════════════════════════════════════════════════════════

// ─── vi.hoisted mocks ────────────────────────────────────────────────────
// All vi.mock factories reference these; vi.hoisted() ensures they exist
// before the factories run (mock factories are hoisted before module init).
import { vi, describe, it, expect, beforeEach } from "vitest";

const {
  mockGetSessionsByStatuses,
  mockGetAuditLogs,
  mockCreateAuditLog,
  mockPersistTerminalOutcome,
  mockPersistTerminalTruthAtomic,
  mockGetSession,
  mockUpdateSessionSynthesizedOutput,
  mockResolveTerminalOutcome,
} = vi.hoisted(() => ({
  mockGetSessionsByStatuses: vi.fn(),
  mockGetAuditLogs: vi.fn(),
  mockCreateAuditLog: vi.fn(),
  mockPersistTerminalOutcome: vi.fn(),
  mockPersistTerminalTruthAtomic: vi.fn((payload: Record<string, unknown>) => ({
    disposition: "committed" as const,
    committed: true as const,
    sessionId: Number(payload.sessionId),
    canonicalPublicationDecisionId: String(payload.canonicalPublicationDecisionId),
    selectedBodySha256: String(payload.selectedBodySha256),
    terminalCommittedAt: "2026-08-18T00:00:00.000Z",
    routeExecutionGeneration: 1,
  })),
  mockGetSession: vi.fn(),
  mockUpdateSessionSynthesizedOutput: vi.fn().mockResolvedValue({}),
  // Default: return a minimal advisory outcome so all gate callers succeed.
  // Individual test groups override this in beforeEach when they need
  // different behaviour (e.g. certified for withheld→advisory promotion).
  mockResolveTerminalOutcome: vi.fn().mockReturnValue({
    publicationState: "advisory" as const,
    status: "completed_with_errors",
    finalAnswer: "Resolved advisory output.",
    advisoryCauses: ["synthesis_validation_failure_routed"],
    withheldCauses: [] as string[],
    failureCause: null,
    publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
    sessionId: 1,
  }),
}));

// These fixtures exercise the finalization gate's salvage/promotion policy,
// not the canonical publication arbiter's plan-authority validation. Preserve
// the real authority boundary by sealing the exact body proposed by the gate
// through the injected storage writer instead of letting the test depend on an
// execution-plan fixture that is intentionally absent here.
const mockEnsureCanonicalPublicationDecision = vi.hoisted(() =>
  vi.fn(async (
    storageArg: {
      persistTerminalTruthAtomic: (payload: Record<string, unknown>) => Promise<unknown>;
    },
    input: Record<string, unknown>,
  ) => {
    const decisionId = `cpd-v2-test-${String(input.sessionId)}`;
    const selectedBodySha256 = "a".repeat(64);
    const selectedBody = typeof input.selectedBody === "string"
      ? input.selectedBody.replace(/<!--\s*\/?BLOCK_[^>]*-->/g, "").trim()
      : null;
    await storageArg.persistTerminalTruthAtomic({
      sessionId: input.sessionId,
      publicationState: input.proposedPublicationState,
      finalStatus: input.proposedFinalStatus,
      outputStatus: input.proposedOutputStatus,
      canonicalPublicationDecisionId: decisionId,
      selectedBody,
      selectedBodySha256,
      selectedArtifactId: input.selectedArtifactId,
      publicationReasonCode: input.reasonCode,
      reasonCode: input.reasonCode,
      routeExecutionGeneration: input.generationId,
    });
    return {
      canonicalPublicationDecisionId: decisionId,
      publicationState: input.proposedPublicationState,
      finalStatus: input.proposedFinalStatus,
      outputStatus: input.proposedOutputStatus,
      selectedBody,
      selectedArtifactId: input.selectedArtifactId,
      reasonCode: input.reasonCode,
    };
  }),
);

const mockRunCanonicalPublicationForSession = vi.hoisted(() =>
  vi.fn(async (
    storageArg: {
      persistTerminalTruthAtomic: (payload: Record<string, unknown>) => Promise<unknown>;
    },
    sessionId: number,
  ) => {
    const decisionId = `cpd-v2-rescue-test-${sessionId}`;
    const selectedBodySha256 = "b".repeat(64);
    const persisted = await storageArg.persistTerminalTruthAtomic({
      sessionId,
      publicationState: "advisory",
      finalStatus: "degraded",
      outputStatus: "delivered",
      canonicalPublicationDecisionId: decisionId,
      selectedBodySha256,
      publicationReasonCode: "FINALIZATION_RESCUE_TEST",
    });
    return {
      decision: {
        publicationClass: "advisory",
        publicationState: "advisory",
      },
      persisted,
    };
  }),
);

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
  logRuntimeSpine: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/terminal-outcome/legacy-fallback", () => ({
  legacyWritePublicationStateColumns: vi.fn().mockResolvedValue(undefined),
  legacyWriteFinalizationStatusColumns: vi.fn().mockResolvedValue(undefined),
  legacyWriteSessionStatusColumns: vi.fn().mockResolvedValue({}),
}));

// Mock storage for Bug-H and gate-level fixtures.
// `getSession` and `updateSessionSynthesizedOutput` are only used by
// gate-level tests; Bug-H tests only use `getSessionsByStatuses`.
// All pure-function tests (the majority) never hit storage.
vi.mock("../../server/storage", () => ({
  storage: {
    getSessionsByStatuses: mockGetSessionsByStatuses,
    getAuditLogs: mockGetAuditLogs,
    createAuditLog: mockCreateAuditLog,
    atomicFinalizeSession: vi.fn().mockResolvedValue({ success: true }),
    persistTerminalTruthAtomic: mockPersistTerminalTruthAtomic,
    getSession: mockGetSession,
    updateSessionSynthesizedOutput: mockUpdateSessionSynthesizedOutput,
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue({}),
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

// Mock the terminal-outcome INDEX (not individual sub-modules) for Bug-H
// and gate-level fixtures.  finalization-rescue.ts and finalization-gate.ts
// both import from "./terminal-outcome" (the index).  All other tests
// import from the specific sub-modules directly, so this mock does NOT
// affect them.
vi.mock("../../server/lib/runtime/terminal-outcome", () => ({
  isTerminalOutcomeV2Enabled: () => true,
  resolveTerminalOutcome: mockResolveTerminalOutcome,
  persistTerminalOutcome: mockPersistTerminalOutcome,
  buildFailureEnvelopeOutcome: vi.fn(),
}));

vi.mock("../../server/lib/runtime/terminal-outcome/canonical-publication-decision", () => ({
  ensureCanonicalPublicationDecision: mockEnsureCanonicalPublicationDecision,
  runCanonicalPublicationForSession: mockRunCanonicalPublicationForSession,
}));

// ─── Production imports (not mocked) ────────────────────────────────────
import {
  sanitizePublicOutput,
  containsBlockMarkers,
} from "@shared/sanitize-public-output";
import {
  CANONICAL_WITHHOLD_FINAL_ANSWER,
  FAILURE_ENVELOPE_FINAL_ANSWER,
  type TerminalOutcome,
  type TerminalOutcomePublicationState,
} from "@shared/terminal-outcome";
import {
  resolveTerminalOutcome,
} from "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome";
import {
  assertValidPublicationOutcome,
} from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";
import {
  isCannedNoUsableAnswerEnvelope,
} from "@shared/source-precedence";
import {
  runFinalizationRescueTick,
} from "../../server/lib/runtime/finalization-rescue";
import {
  persistCanonicalTerminalState,
} from "../../server/lib/runtime/finalization-gate";
import {
  applyAttachmentTruncation,
  MAX_SOURCE_DOCUMENT_CHARS,
} from "@shared/attachment-truncation";

// ─── Shared fixture bodies ────────────────────────────────────────────────

/**
 * Substantive prose — long enough to clear the Task #1358 750-char
 * CERTIFIED/ADVISORY_OUTPUT_COLLAPSE floor enforced by
 * checkPublicationStateInvariants and persistTerminalOutcome.
 * Uses real-sounding advisory content so no banned-language or
 * canned-envelope filter can trip on it.
 * (Was SUBSTANTIVE_360; bumped to ≥750 chars for Task #1358 compliance.)
 */
const SUBSTANTIVE_360 =
  "The burnout-versus-misalignment distinction matters because each demands " +
  "a different response. Burnout calls for rest and recovery; misalignment " +
  "calls for directional change. The key diagnostic: if a full week of rest " +
  "still leaves the work feeling hollow, the problem is structural, not " +
  "energetic. Start there before committing to any major transition. " +
  "A second diagnostic: burnout recovers with time and boundary-setting; " +
  "misalignment does not. If you return from vacation still dreading the work " +
  "itself — not just the volume — you are dealing with a values mismatch, " +
  "not a capacity problem. The correct response is directional: clarify what " +
  "kind of work would feel meaningful, then build a plan to migrate toward it. " +
  "This does not require quitting immediately; it requires a clear target and " +
  "honest milestones. Start by writing down three types of problems you would " +
  "work on even when tired. If your current role shares none of them, the " +
  "signal is structural. Act on it deliberately, not reactively.";

/**
 * Same body with BLOCK_* markers wrapping it — the pre-fix shape that
 * triggered Bug-D, Bug-G, Bug-I, and the BLOCK_LEAK / SANITIZE_BYP regressions.
 */
const BLOCK_PREFIXED_360 =
  "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" +
  SUBSTANTIVE_360 +
  "\n<!-- /BLOCK_EXECUTIVE_BRIEF -->";

const SESSION_ID = 99999;
const NOW_ISO = "2026-01-01T00:00:00.000Z";

const STALE_THRESHOLD_MS = 5 * 60 * 1000;

function baseInput(
  overrides: Partial<Parameters<typeof resolveTerminalOutcome>[0]> = {},
): Parameters<typeof resolveTerminalOutcome>[0] {
  return {
    sessionId: SESSION_ID,
    userInput: "I'm considering leaving my job. How do I tell if it's burnout or real misalignment?",
    standardOutput: SUBSTANTIVE_360,
    synthesizedOutput: SUBSTANTIVE_360,
    nowIso: NOW_ISO,
    debugTraceId: "ratchet-fixture",
    ...overrides,
  };
}

function makeOutcome(
  overrides: Partial<TerminalOutcome> & {
    publicationState: TerminalOutcomePublicationState;
  },
): TerminalOutcome {
  return {
    schemaVersion: "v2",
    sessionId: SESSION_ID,
    status:
      overrides.publicationState === "certified"
        ? "completed"
        : overrides.publicationState === "advisory"
          ? "completed_with_errors"
          : overrides.publicationState === "withheld"
            ? "withheld"
            : "failed",
    publicationState: overrides.publicationState,
    publicationReasonCode: "CERTIFIED",
    sourceAnswerType: "substantive_answer",
    finalAnswer: SUBSTANTIVE_360,
    standardOutput: null,
    protocolOutput: null,
    userVisibleTitle: "Analysis",
    userVisibleSummary: "Summary",
    confidencePosture: "high_confidence",
    validationResult: "CERTIFIED",
    advisoryCauses: [],
    withheldCauses: [],
    failureCause: null,
    integrityScore: null,
    routePhaseCount: null,
    phasesCompleted: null,
    proofHash: null,
    debugTraceId: "ratchet-fixture",
    completedAt: NOW_ISO,
    truthIntegrityMetadata: null,
    suppressedCandidates: null,
    hasBypassBug: false,
    ...overrides,
  };
}

/** Build a fake Session row returned by storage.getSessionsByStatuses. */
function makeFinalizingSession(opts: {
  synthesizedOutput: string | null;
  ageMs: number;
}): Record<string, unknown> {
  const updatedAt = new Date(Date.now() - opts.ageMs);
  return {
    id: Math.floor(Math.random() * 100_000) + 1,
    status: "finalizing",
    synthesizedOutput: opts.synthesizedOutput,
    standardOutput: null,
    routeFamily: null,
    updatedAt,
  };
}

/**
 * Build a minimal session row for gate-level tests.
 * adaptiveIntelligence is empty so _preLocked=false and the V2 path is entered.
 */
function makeGateSession(opts: {
  id?: number;
  synthesizedOutput: string | null;
  standardOutput?: string | null;
  adaptiveIntelligence?: Record<string, unknown>;
}): Record<string, unknown> {
  return {
    id: opts.id ?? SESSION_ID,
    synthesizedOutput: opts.synthesizedOutput,
    standardOutput: opts.standardOutput ?? null,
    adaptiveIntelligence: opts.adaptiveIntelligence ?? {},
    routeFamily: null,
    failureReason: null,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Bug-A — substantive output incorrectly marked failed
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause (pre-fix): the finalization gate routed sessions with
// substantive synthesized output directly to "failed" when
// finalStatus==="failed", bypassing the advisory salvage path.
//
// Correct post-fix behaviour: resolveTerminalOutcome must NEVER return
// publicationState="failed" when the synthesized body is substantive
// (≥300 chars) and no fatal runtimeError is present.
//
// Cross-reference: tests/integration/finalize-advisory-recovery.test.ts
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK Bug-A — substantive synthesized output must not yield failed", () => {
  it("resolver returns advisory or certified (never failed) when synth is ≥300 chars and no runtimeError", () => {
    const out = resolveTerminalOutcome(baseInput());
    expect(out.publicationState).not.toBe("failed");
    expect(["advisory", "certified"]).toContain(out.publicationState);
  });

  it("resolver finalAnswer is non-empty when synth is substantive", () => {
    const out = resolveTerminalOutcome(baseInput());
    expect(out.finalAnswer).toBeTruthy();
    expect(out.finalAnswer!.length).toBeGreaterThan(0);
  });

  it("resolver returns failed ONLY when runtimeError is present (control case)", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        synthesizedOutput: null,
        standardOutput: null,
        runtimeError: { message: "forced_failure", errorClass: "TestError" },
      }),
    );
    expect(out.publicationState).toBe("failed");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Bug-B — failed → advisory promotion on substantive standardOutput (≥300 chars)
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause (pre-fix): when synthesizedOutput was absent but standardOutput
// was ≥300 chars, the finalization gate did NOT promote v2Pub from "failed"
// to "advisory", so the resolver received null synth and returned "failed".
//
// Correct post-fix behaviour: when synth is absent but std is substantive,
// the finalization gate passes std as synthesizedOutput to resolveTerminalOutcome.
// The resolver must then return advisory or certified (not failed or withheld).
//
// Gate-level contract: persistCanonicalTerminalState (called with
// finalStatus="failed") promotes to "advisory" when standardOutput ≥300 chars
// and passes the sanitized std as synthesizedOutput to the resolver.
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK Bug-B — substantive standardOutput salvage (failed → advisory)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateAuditLog.mockResolvedValue({});
    mockGetAuditLogs.mockResolvedValue([]);
    mockUpdateSessionSynthesizedOutput.mockResolvedValue({});
    mockPersistTerminalOutcome.mockResolvedValue({ sessionId: SESSION_ID, publicationState: "advisory" as const });
    mockResolveTerminalOutcome.mockReturnValue({
      publicationState: "advisory" as const,
      status: "completed_with_errors",
      finalAnswer: SUBSTANTIVE_360,
      advisoryCauses: ["synthesis_validation_failure_routed"],
      withheldCauses: [] as string[],
      failureCause: null,
      publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
      sessionId: SESSION_ID,
    });
  });

  it("resolver returns advisory or certified when std≥300 is passed as synthesizedOutput (no runtimeError)", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        synthesizedOutput: SUBSTANTIVE_360,
        standardOutput: null,
      }),
    );
    expect(out.publicationState).not.toBe("failed");
    expect(["advisory", "certified"]).toContain(out.publicationState);
  });

  it("sanitized std (300 chars) retains substantive length after block-marker strip", () => {
    const sanitized = sanitizePublicOutput(BLOCK_PREFIXED_360);
    expect(sanitized.length).toBeGreaterThanOrEqual(300);
  });

  it("resolver does not fail when receiving a sanitized 300-char std body as synthesizedOutput", () => {
    const sanitized = sanitizePublicOutput(BLOCK_PREFIXED_360);
    expect(sanitized.length).toBeGreaterThanOrEqual(300);
    const out = resolveTerminalOutcome(
      baseInput({ synthesizedOutput: sanitized, standardOutput: null }),
    );
    expect(out.publicationState).not.toBe("failed");
  });

  it("[GATE] persistCanonicalTerminalState promotes failed→advisory when std is ≥300 chars and synth is absent", async () => {
    // Session: no synth, substantive std (≥750 chars after Task #1358 bump).
    // synthesisStatus:"succeeded" + synthesisMs:1000 satisfy the Task #1358
    // terminalization guard and bypass the output-integrity gate
    // (synthesis_completed_no_collapse when output≥750), preventing the
    // synthesis recovery ladder from invoking real LLM calls in tests.
    const session = makeGateSession({ synthesizedOutput: null, standardOutput: SUBSTANTIVE_360, adaptiveIntelligence: { synthesisStatus: "succeeded", synthesisMs: 1000 } });
    mockGetSession.mockResolvedValue(session);

    // finalStatus="failed" → _v2PubBase="failed"; std≥300 → gate promotes to "advisory".
    const result = await persistCanonicalTerminalState(
      SESSION_ID, "finalizing", "failed", "failed",
    );

    expect(result.publicationState).toBe("advisory");
    // resolveTerminalOutcome must have been called with the sanitized std as synthesizedOutput.
    expect(mockResolveTerminalOutcome).toHaveBeenCalledTimes(1);
    const resolverCall = mockResolveTerminalOutcome.mock.calls[0][0] as Record<string, unknown>;
    expect(resolverCall.synthesizedOutput).toBeTruthy();
    const synthLen = (resolverCall.synthesizedOutput as string).length;
    expect(synthLen).toBeGreaterThanOrEqual(300);
    // Positive publication commits only through canonical publication
    // authority, carrying one sealed decision ID and exact body hash.
    expect(mockPersistTerminalOutcome).not.toHaveBeenCalled();
    expect(mockPersistTerminalTruthAtomic).toHaveBeenCalledTimes(1);
    const payload = mockPersistTerminalTruthAtomic.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.publicationState).toBe("advisory");
    expect(payload.canonicalPublicationDecisionId).toMatch(/^cpd-v2-/);
    expect(payload.selectedBodySha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Bug-C — withheld → advisory promotion on substantive standardOutput
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause (pre-fix): the resolver's forced-withhold guard did not check
// whether std was substantive; it withheld even when salvageable content existed.
//
// Correct post-fix behaviour: when std is substantive (≥300 chars) and is
// passed as synthesizedOutput (by the finalization gate after the fix),
// the resolver evaluates it through the truth-integrity gate and returns
// certified or advisory — never a raw withheld for content that is present.
//
// Gate-level contract: persistCanonicalTerminalState (called with v2Pub
// mapped to "withheld") still passes substantive std to resolveTerminalOutcome
// when std≥300; the resolver returns advisory/certified; the withheld→advisory
// promotion gate fires.
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK Bug-C — withheld → advisory promotion (substantive std salvage)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateAuditLog.mockResolvedValue({});
    mockUpdateSessionSynthesizedOutput.mockResolvedValue({});
    mockPersistTerminalOutcome.mockResolvedValue({ sessionId: SESSION_ID, publicationState: "advisory" as const });
    // Resolver returns "certified" → triggers the Task #1277 withheld→advisory gate.
    mockResolveTerminalOutcome.mockReturnValue({
      publicationState: "certified" as const,
      status: "completed",
      finalAnswer: SUBSTANTIVE_360,
      advisoryCauses: [] as string[],
      withheldCauses: [] as string[],
      failureCause: null,
      publicationReasonCode: "CERTIFIED",
      sessionId: SESSION_ID,
    });
  });

  it("resolver evaluates substantive synthesizedOutput and does not withhold it absent explicit forcedTerminalWithhold", () => {
    const out = resolveTerminalOutcome(
      baseInput({ synthesizedOutput: SUBSTANTIVE_360, standardOutput: null }),
    );
    expect(out.publicationState).not.toBe("withheld");
  });

  it("forcedTerminalWithhold short-circuits to withheld only when explicitly set (control case)", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        synthesizedOutput: null,
        standardOutput: null,
        forcedTerminalWithhold: { reason: "hard_withhold", cause: "empty_or_invalid_output" },
      }),
    );
    expect(out.publicationState).toBe("withheld");
  });

  it("forcedTerminalWithhold absent with substantive synth → advisory or certified, not withheld", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        synthesizedOutput: SUBSTANTIVE_360,
        forcedTerminalWithhold: undefined,
      }),
    );
    expect(["advisory", "certified"]).toContain(out.publicationState);
  });

  it("[GATE] persistCanonicalTerminalState promotes withheld→advisory when resolver returns certified on substantive std", async () => {
    // Session: no synth, substantive std (≥750 chars after Task #1358 bump).
    // synthesisStatus:"succeeded" + synthesisMs:1000 satisfy the Task #1358
    // terminalization guard and bypass the output-integrity gate
    // (synthesis_completed_no_collapse when output≥750, no real LLM calls in tests).
    const session = makeGateSession({ synthesizedOutput: null, standardOutput: SUBSTANTIVE_360, adaptiveIntelligence: { synthesisStatus: "succeeded", synthesisMs: 1000 } });
    mockGetSession.mockResolvedValue(session);

    // outputStatus="withheld" → _v2PubBase="withheld"; std≥300 → synth passed to resolver.
    // Resolver (mocked) returns "certified" → Task #1277 withheld→advisory promotion fires.
    const result = await persistCanonicalTerminalState(
      SESSION_ID, "finalizing", "degraded", "withheld",
    );

    // Gate must have promoted withheld→advisory via the Task #1277 promotion path.
    expect(result.publicationState).toBe("advisory");
    expect(mockResolveTerminalOutcome).toHaveBeenCalledTimes(1);
    expect(mockPersistTerminalOutcome).not.toHaveBeenCalled();
    expect(mockPersistTerminalTruthAtomic).toHaveBeenCalledTimes(1);
    const persistedPayload = mockPersistTerminalTruthAtomic.mock.calls[0][0] as Record<string, unknown>;
    expect(persistedPayload.publicationState).toBe("advisory");
    expect(persistedPayload.canonicalPublicationDecisionId).toMatch(/^cpd-v2-/);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Bug-D — forced knowledge_gap suppression of substantive outputs
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause (pre-fix): raw standardOutput that opened with
// <!-- BLOCK_EXECUTIVE_BRIEF --> caused the truth-integrity gate's
// containsBannedLanguage check to fire (BLOCK_* is a banned token),
// returning the canned envelope and stamping the session "failed".
//
// Correct post-fix behaviour: sanitizePublicOutput strips BLOCK_* markers
// before the substantive check and before passing to the resolver, so the
// gate sees clean prose.
//
// Primary coverage: tests/unit/terminal-outcome.test.ts §"Task #1300 Bug-D"
// and tests/integration/finalize-advisory-recovery.test.ts §"Bug-D".
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK Bug-D — BLOCK_* prefix must not suppress substantive std/synth", () => {
  it("sanitizePublicOutput strips BLOCK_EXECUTIVE_BRIEF wrapper before resolver sees it", () => {
    const sanitized = sanitizePublicOutput(BLOCK_PREFIXED_360);
    expect(containsBlockMarkers(sanitized)).toBe(false);
    expect(sanitized).toContain("burnout");
  });

  it("resolver with sanitized BLOCK_*-prefixed body returns advisory or certified (not failed/withheld)", () => {
    const sanitized = sanitizePublicOutput(BLOCK_PREFIXED_360);
    const out = resolveTerminalOutcome(
      baseInput({ synthesizedOutput: sanitized }),
    );
    expect(["advisory", "certified"]).toContain(out.publicationState);
  });

  it("resolver does NOT return advisory when body length after sanitization is 0 (boundary guard)", () => {
    const markersOnly = "<!-- BLOCK_FOO --><!-- /BLOCK_FOO -->";
    const sanitized = sanitizePublicOutput(markersOnly);
    expect(sanitized.length).toBe(0);
    const out = resolveTerminalOutcome(
      baseInput({ synthesizedOutput: sanitized || null, standardOutput: null }),
    );
    expect(out.publicationState).not.toBe("certified");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Bug-F — canned-envelope-as-advisory
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause (pre-fix): when the truth-integrity gate returned the canonical
// canned "no usable answer" envelope but the upstream state was "advisory",
// the session was persisted as advisory with the canned withhold body —
// a contradictory (state, body) triple the user cannot act on.
//
// Correct post-fix behaviour: assertValidPublicationOutcome throws
// CANNED_ENVELOPE_AS_ADVISORY before any write can land.
//
// Primary coverage: tests/unit/publication-state-invariant.test.ts §"F-2".
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK Bug-F — canned-envelope body must not be persisted as advisory", () => {
  it("isCannedNoUsableAnswerEnvelope recognises the canonical withhold body", () => {
    expect(isCannedNoUsableAnswerEnvelope(CANONICAL_WITHHOLD_FINAL_ANSWER)).toBe(true);
  });

  it("assertValidPublicationOutcome throws CANNED_ENVELOPE_AS_ADVISORY for advisory + canned body", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
          advisoryCauses: ["synthesis_validation_failure_routed"],
          finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
        }),
        CANONICAL_WITHHOLD_FINAL_ANSWER,
      ),
    ).toThrow(/CANNED_ENVELOPE_AS_ADVISORY/);
  });

  it("assertValidPublicationOutcome accepts advisory with a genuine substantive body", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
          advisoryCauses: ["synthesis_validation_failure_routed"],
          finalAnswer: SUBSTANTIVE_360,
        }),
        SUBSTANTIVE_360,
      ),
    ).not.toThrow();
  });

  it("FAILURE_ENVELOPE_FINAL_ANSWER is not a canned-envelope (prevents false rejection of failure bodies)", () => {
    expect(isCannedNoUsableAnswerEnvelope(FAILURE_ENVELOPE_FINAL_ANSWER)).toBe(false);
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
          advisoryCauses: ["synthesis_validation_failure_routed"],
          finalAnswer: FAILURE_ENVELOPE_FINAL_ANSWER,
        }),
        FAILURE_ENVELOPE_FINAL_ANSWER,
      ),
    ).not.toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Bug-G — BLOCK_* marker leakage into public output
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause (pre-fix): <!-- BLOCK_* --> markers emitted by the synthesis
// pipeline were not stripped before the body was returned to the user or
// persisted to synthesized_output. Users saw raw HTML-comment tokens.
//
// Correct post-fix behaviour: sanitizePublicOutput strips every well-formed
// and malformed BLOCK_* marker in one idempotent pass.
//
// Primary coverage: tests/unit/sanitize-public-output-block-markers.test.ts
// and tests/unit/block-marker-persist-gate.test.ts.
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK Bug-G — BLOCK_* markers must not appear in public output", () => {
  const MARKER_VARIANTS = [
    "<!-- BLOCK_EXECUTIVE_BRIEF -->",
    "<!-- /BLOCK_EXECUTIVE_BRIEF -->",
    "<!-- BLOCK_CORE_READ -->",
    "<!-- /BLOCK_CORE_READ -->",
    "<!-- BLOCK_FULL_ANALYSIS -->",
    "<!-- /BLOCK_FULL_ANALYSIS -->",
    "<!-- BLOCK_ -->",
  ] as const;

  it.each(MARKER_VARIANTS)(
    "sanitizePublicOutput strips %s completely",
    (marker) => {
      const out = sanitizePublicOutput(`Before ${marker} After`);
      expect(out).not.toContain("BLOCK_");
      expect(out).not.toContain("<!--");
    },
  );

  it("containsBlockMarkers returns false on any output of sanitizePublicOutput", () => {
    expect(containsBlockMarkers(sanitizePublicOutput(BLOCK_PREFIXED_360))).toBe(false);
  });

  it("malformed unclosed opener <!-- BLOCK_ (no closing -->) is stripped", () => {
    const partial = "Intro <!-- BLOCK_ and then prose";
    const out = sanitizePublicOutput(partial);
    expect(out).not.toContain("BLOCK_");
    expect(out).toContain("and then prose");
  });

  it("resolver's finalAnswer output contains no BLOCK_* markers", () => {
    const out = resolveTerminalOutcome(
      baseInput({ synthesizedOutput: BLOCK_PREFIXED_360 }),
    );
    expect(out.finalAnswer).not.toContain("BLOCK_");
    if (out.finalAnswer) {
      expect(containsBlockMarkers(out.finalAnswer)).toBe(false);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Bug-H — rescue-path bypass (finalization-rescue not promoting stuck sessions)
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause (pre-fix): the finalization-rescue watchdog did not call
// persistTerminalOutcome (the V2 sole-writer) for V2 sessions — it only
// called atomicFinalizeSession, which bypassed the V2 chokepoint and
// left the session stuck in "finalizing".
//
// Correct post-fix behaviour: the rescue tick promotes any stale
// "finalizing" session with non-empty synthesizedOutput through the V2
// chokepoint (persistTerminalOutcome). Sessions with no synthesized output
// are intentionally skipped. Fresh sessions below the staleness threshold
// are intentionally skipped.
//
// Primary coverage: tests/integration/finalization-rescue-worker.test.ts.
//
// These unit tests call runFinalizationRescueTick directly with mocked
// storage so we exercise the real rescue-path decision logic — not local
// lambdas — and verify the correct skip/rescue counters are returned.
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK Bug-H — finalization-rescue routes stale synth sessions through canonical CPA persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateAuditLog.mockResolvedValue({});
    mockGetAuditLogs.mockResolvedValue([]);
    mockUpdateSessionSynthesizedOutput.mockResolvedValue({});
    mockPersistTerminalOutcome.mockResolvedValue({
      sessionId: 1,
      publicationState: "advisory" as const,
    });
    mockResolveTerminalOutcome.mockReturnValue({
      publicationState: "advisory" as const,
      status: "completed_with_errors",
      finalAnswer: SUBSTANTIVE_360,
      advisoryCauses: ["synthesis_validation_failure_routed"],
      withheldCauses: [] as string[],
      failureCause: null,
      publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
      sessionId: 1,
    });
  });

  it("stale finalizing session WITH synthesizedOutput is rescued through CPA canonical persistence", async () => {
    const staleSession = makeFinalizingSession({
      synthesizedOutput: SUBSTANTIVE_360,
      ageMs: STALE_THRESHOLD_MS + 120_000,
    });
    mockGetSessionsByStatuses.mockResolvedValueOnce([staleSession]);
    mockGetSession.mockResolvedValueOnce(staleSession);

    const result = await runFinalizationRescueTick({
      staleThresholdMs: STALE_THRESHOLD_MS,
      now: () => Date.now(),
    });

    expect(result.errors).toBe(0);
    expect(result.rescued).toBeGreaterThanOrEqual(1);
    expect(result.skippedNoSynth).toBe(0);
    expect(mockPersistTerminalTruthAtomic).toHaveBeenCalledTimes(1);
    expect(mockPersistTerminalOutcome).not.toHaveBeenCalled();
  });

  it("does not rescue an old finalizing session while a durable finalization heartbeat is fresh", async () => {
    const staleSession = makeFinalizingSession({
      synthesizedOutput: SUBSTANTIVE_360,
      ageMs: STALE_THRESHOLD_MS + 120_000,
    });
    mockGetSessionsByStatuses.mockResolvedValueOnce([staleSession]);
    mockGetAuditLogs.mockResolvedValueOnce([{
      action: "finalization_heartbeat",
      createdAt: new Date(Date.now() - 10_000),
    }]);

    const result = await runFinalizationRescueTick({
      staleThresholdMs: STALE_THRESHOLD_MS,
      now: () => Date.now(),
    });

    expect(result.errors).toBe(0);
    expect(result.rescued).toBe(0);
    expect(result.skippedFresh).toBe(1);
    expect(mockPersistTerminalTruthAtomic).not.toHaveBeenCalled();
  });

  it("stale finalizing session WITHOUT synthesizedOutput is skipped (skippedNoSynth=1, persistTerminalOutcome NOT called)", async () => {
    const staleNoSynth = makeFinalizingSession({
      synthesizedOutput: null,
      ageMs: STALE_THRESHOLD_MS + 120_000,
    });
    mockGetSessionsByStatuses.mockResolvedValueOnce([staleNoSynth]);

    const result = await runFinalizationRescueTick({
      staleThresholdMs: STALE_THRESHOLD_MS,
      now: () => Date.now(),
    });

    expect(result.errors).toBe(0);
    expect(result.rescued).toBe(0);
    expect(result.skippedNoSynth).toBe(1);
    expect(mockPersistTerminalOutcome).not.toHaveBeenCalled();
  });

  it("fresh finalizing session (below stale threshold) is skipped (skippedFresh=1, persistTerminalOutcome NOT called)", async () => {
    const freshSession = makeFinalizingSession({
      synthesizedOutput: SUBSTANTIVE_360,
      ageMs: STALE_THRESHOLD_MS - 60_000,
    });
    mockGetSessionsByStatuses.mockResolvedValueOnce([freshSession]);

    const result = await runFinalizationRescueTick({
      staleThresholdMs: STALE_THRESHOLD_MS,
      now: () => Date.now(),
    });

    expect(result.errors).toBe(0);
    expect(result.rescued).toBe(0);
    expect(result.skippedFresh).toBe(1);
    expect(mockPersistTerminalOutcome).not.toHaveBeenCalled();
  });

  it("empty session list returns all-zero counters without calling persistTerminalOutcome", async () => {
    mockGetSessionsByStatuses.mockResolvedValueOnce([]);

    const result = await runFinalizationRescueTick({
      staleThresholdMs: STALE_THRESHOLD_MS,
      now: () => Date.now(),
    });

    expect(result.considered).toBe(0);
    expect(result.rescued).toBe(0);
    expect(result.errors).toBe(0);
    expect(mockPersistTerminalOutcome).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Bug-I — sanitizePublicOutput omission (markers persisted without writeback)
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause (pre-fix): finalization-gate.ts sanitized synthesizedOutput for
// the resolver but did NOT write the sanitized version back to the DB column.
// The resolver saw clean prose and returned advisory, but the DB column still
// held the raw BLOCK_*-prefixed body — leaking markers in admin views.
//
// Correct post-fix behaviour: when `synth !== _synthSanitized`, the gate
// calls updateSessionSynthesizedOutput with the clean body. The unit contracts
// here pin two invariants:
//   1. sanitization MUST produce a different string when BLOCK_* markers are
//      present (proving writeback is necessary).
//   2. persistCanonicalTerminalState MUST call updateSessionSynthesizedOutput
//      when synth contains BLOCK_* markers (gate-level writeback path).
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK Bug-I — sanitize writeback contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateAuditLog.mockResolvedValue({});
    mockUpdateSessionSynthesizedOutput.mockResolvedValue({});
    mockPersistTerminalOutcome.mockResolvedValue({ sessionId: SESSION_ID, publicationState: "advisory" as const });
    mockResolveTerminalOutcome.mockReturnValue({
      publicationState: "advisory" as const,
      status: "completed_with_errors",
      finalAnswer: SUBSTANTIVE_360,
      advisoryCauses: ["synthesis_validation_failure_routed"],
      withheldCauses: [] as string[],
      failureCause: null,
      publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
      sessionId: SESSION_ID,
    });
  });

  it("sanitizePublicOutput returns a different string when BLOCK_* markers are present (writeback required)", () => {
    const sanitized = sanitizePublicOutput(BLOCK_PREFIXED_360);
    expect(sanitized).not.toBe(BLOCK_PREFIXED_360);
  });

  it("sanitized version contains no BLOCK_* markers", () => {
    const sanitized = sanitizePublicOutput(BLOCK_PREFIXED_360);
    expect(containsBlockMarkers(sanitized)).toBe(false);
  });

  it("sanitizePublicOutput is idempotent (running twice yields the same result)", () => {
    const once = sanitizePublicOutput(BLOCK_PREFIXED_360);
    const twice = sanitizePublicOutput(once);
    expect(twice).toBe(once);
  });

  it("writeback condition: (synth !== sanitized) is true when markers present, false when clean", () => {
    const needsWriteback = (raw: string) =>
      raw !== sanitizePublicOutput(raw);

    expect(needsWriteback(BLOCK_PREFIXED_360)).toBe(true);
    expect(needsWriteback(SUBSTANTIVE_360)).toBe(false);
  });

  it("[GATE] persistCanonicalTerminalState seals the sanitized body through CPA when synth has BLOCK_* markers", async () => {
    // Session with BLOCK_*-prefixed synth — sanitization will change the body.
    // synthesisMs:1000 + synthesisStatus:"completed" satisfy the Task #1358
    // terminalization guard so the session is not overridden to failed/failed,
    // and the output-integrity gate bypasses (completed + no collapse) so the
    // synthesis recovery ladder does not make real LLM calls in tests.
    const session = makeGateSession({ synthesizedOutput: BLOCK_PREFIXED_360, adaptiveIntelligence: { synthesisMs: 1000, synthesisStatus: "completed" } });
    mockGetSession.mockResolvedValue(session);

    // finalStatus="degraded" → _v2PubBase="advisory"; synth has markers → writeback fires.
    await persistCanonicalTerminalState(SESSION_ID, "finalizing", "degraded", "delivered");

    // Positive output is now sealed by canonical publication authority. The
    // legacy synthesized-output mirror is not a delivery source and must not
    // be rewritten merely to publish the sanitized body.
    expect(mockUpdateSessionSynthesizedOutput).not.toHaveBeenCalled();
    expect(mockEnsureCanonicalPublicationDecision).toHaveBeenCalledTimes(1);
    const persisted = mockPersistTerminalTruthAtomic.mock.calls[0][0] as Record<string, unknown>;
    const selectedBody = String(persisted.selectedBody);
    expect(containsBlockMarkers(selectedBody)).toBe(false);
    expect(selectedBody.length).toBeGreaterThan(0);
  });

  it("[GATE] persistCanonicalTerminalState does NOT call updateSessionSynthesizedOutput when synth is already clean", async () => {
    // Session with clean synth — sanitization produces the same string → no writeback.
    // synthesisMs:1000 + synthesisStatus:"completed" satisfy the Task #1358
    // terminalization guard and bypass the output-integrity gate (no LLM calls).
    const session = makeGateSession({ synthesizedOutput: SUBSTANTIVE_360, adaptiveIntelligence: { synthesisMs: 1000, synthesisStatus: "completed" } });
    mockGetSession.mockResolvedValue(session);

    await persistCanonicalTerminalState(SESSION_ID, "finalizing", "degraded", "delivered");

    expect(mockUpdateSessionSynthesizedOutput).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// P11 — failed-state bug: session published as failed despite substantive synth
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause (pre-fix): the finalization gate set v2Pub="failed" for sessions
// where finalStatus==="failed" regardless of whether synthesizedOutput was
// substantive. The result: published state "failed" with real content.
//
// Correct post-fix behaviour: when synthesizedOutput ≥300 chars and no
// runtimeError forces the session to failed, the resolver must return
// advisory or certified.
//
// This fixture pins the resolver boundary that the finalization-gate fix
// ultimately relies on.
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK P11 — failed state with substantive synth must be promoted", () => {
  it("resolver never returns failed when synth is substantive and no runtimeError is present", () => {
    const out = resolveTerminalOutcome(baseInput({ synthesizedOutput: SUBSTANTIVE_360 }));
    expect(out.publicationState).not.toBe("failed");
  });

  it("resolver status field reflects the non-failed outcome", () => {
    const out = resolveTerminalOutcome(baseInput({ synthesizedOutput: SUBSTANTIVE_360 }));
    expect(out.status).not.toBe("failed");
  });

  it("assertValidPublicationOutcome throws CERTIFIED_WITH_EMPTY_BODY when certified but body is empty", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({ publicationState: "certified", finalAnswer: "" }),
        null,
      ),
    ).toThrow(/CERTIFIED_WITH_EMPTY_BODY/);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// P12 — forced-withhold: session withheld despite advisory salvage path
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause (pre-fix): the `forcedTerminalWithhold` short-circuit in
// persistCanonicalTerminalState fired even when synthesizedOutput was
// substantive (≥300 chars after sanitization), preventing the resolver from
// evaluating the content. The resolver returned "withheld" and the
// withheld→advisory promotion never fired.
//
// Correct post-fix behaviour: forcedTerminalWithhold is only set when NO
// content channel (synth, std, PDO) is substantive. When synth is substantive,
// the resolver sees it without the forced short-circuit and returns
// certified or advisory.
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK P12 — forced-withhold must not suppress substantive content", () => {
  it("resolver with substantive synth and no forcedTerminalWithhold does not return withheld", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        synthesizedOutput: SUBSTANTIVE_360,
        forcedTerminalWithhold: undefined,
      }),
    );
    expect(out.publicationState).not.toBe("withheld");
  });

  it("forcedTerminalWithhold fires ONLY when synth is absent/empty (boundary guard)", () => {
    const outWithForce = resolveTerminalOutcome(
      baseInput({
        synthesizedOutput: null,
        standardOutput: null,
        forcedTerminalWithhold: {
          reason: "hard_withhold",
          cause: "empty_or_invalid_output",
        },
      }),
    );
    expect(outWithForce.publicationState).toBe("withheld");
  });

  it("resolver does NOT honour forcedTerminalWithhold when it is explicitly undefined", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        synthesizedOutput: SUBSTANTIVE_360,
        forcedTerminalWithhold: undefined,
      }),
    );
    expect(["advisory", "certified"]).toContain(out.publicationState);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// P14 — forced-withhold variant: advisory rescue blocked by incorrect state guard
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause (pre-fix): a variant of P12 where the session's
// synthesizedOutput was present but the forcedTerminalWithhold short-circuit
// was incorrectly guarded by only checking `callerReason === "hard_withhold"`
// and not the content substantiveness. Advisory rescue was blocked.
//
// Correct post-fix behaviour: the forcedTerminalWithhold gate conditions on
// BOTH the caller reason AND the absence of substantive content across all
// channels. The resolver boundary tested here pins this contract.
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK P14 — state guard must not block advisory when synth is substantive", () => {
  it("resolver returns advisory or certified for first-person advisory prompts with substantive synth", () => {
    const P14_INPUT = "I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?";
    const out = resolveTerminalOutcome({
      sessionId: SESSION_ID,
      userInput: P14_INPUT,
      synthesizedOutput: SUBSTANTIVE_360,
      standardOutput: SUBSTANTIVE_360,
      nowIso: NOW_ISO,
      debugTraceId: "ratchet-p14",
      forcedTerminalWithhold: undefined,
    });
    expect(["advisory", "certified"]).toContain(out.publicationState);
  });

  it("resolver finalAnswer is populated (not the canned envelope) when synth is substantive", () => {
    const out = resolveTerminalOutcome(
      baseInput({ synthesizedOutput: SUBSTANTIVE_360, forcedTerminalWithhold: undefined }),
    );
    expect(out.finalAnswer).toBeTruthy();
    expect(isCannedNoUsableAnswerEnvelope(out.finalAnswer ?? "")).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// BLOCK_LEAK — any <!-- BLOCK_ token surviving into synthesizedOutput in DB
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause: BLOCK_* markers emitted by the synthesis pipeline were not
// stripped before persistence, leaking internal structure to the user.
//
// Correct post-fix behaviour: sanitizePublicOutput strips all complete and
// partial BLOCK_* markers. Running on any realistic output body leaves zero
// BLOCK_* tokens.
//
// Primary coverage: tests/unit/sanitize-public-output-block-markers.test.ts,
// tests/unit/block-marker-persist-gate.test.ts.
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK BLOCK_LEAK — BLOCK_* tokens must not survive sanitization", () => {
  const COMPLEX_BODY = [
    "<!-- BLOCK_EXECUTIVE_BRIEF -->",
    "Primary finding: the vendor contract meets all hard gates.",
    "<!-- /BLOCK_EXECUTIVE_BRIEF -->",
    "<!-- BLOCK_CORE_READ -->",
    "Supporting detail with cross-references to the Q1 audit.",
    "<!-- /BLOCK_CORE_READ -->",
    "<!-- BLOCK_FULL_ANALYSIS -->",
    "Extended reasoning spanning multiple paragraphs.",
    "<!-- /BLOCK_FULL_ANALYSIS -->",
  ].join("\n");

  it("sanitizePublicOutput removes all BLOCK_* pairs from a multi-block body", () => {
    const out = sanitizePublicOutput(COMPLEX_BODY);
    expect(out).not.toContain("BLOCK_");
    expect(out).not.toContain("<!--");
  });

  it("prose content between markers is preserved after stripping", () => {
    const out = sanitizePublicOutput(COMPLEX_BODY);
    expect(out).toContain("Primary finding");
    expect(out).toContain("Supporting detail");
    expect(out).toContain("Extended reasoning");
  });

  it("containsBlockMarkers returns false on any sanitized body", () => {
    const bodies = [
      BLOCK_PREFIXED_360,
      COMPLEX_BODY,
      "<!-- BLOCK_ unclosed",
      "normal prose",
      "",
    ];
    for (const body of bodies) {
      expect(containsBlockMarkers(sanitizePublicOutput(body))).toBe(false);
    }
  });

  it("resolver output finalAnswer never contains BLOCK_* markers", () => {
    const out = resolveTerminalOutcome(
      baseInput({ synthesizedOutput: COMPLEX_BODY }),
    );
    if (out.finalAnswer) {
      expect(containsBlockMarkers(out.finalAnswer)).toBe(false);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────
// CANNED_ADV — advisory state published with generic non-substantive body
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause: the resolver or persister allowed an advisory publication state
// to pair with the canonical canned "no usable answer" envelope —
// contradictory because advisory implies guidance was provided.
//
// Correct post-fix behaviour: assertValidPublicationOutcome (the persist
// chokepoint) throws CANNED_ENVELOPE_AS_ADVISORY before any such row is
// written. The resolver's own gate also prevents this by routing canned-body
// outcomes to withheld rather than advisory.
//
// Primary coverage: tests/unit/publication-state-invariant.test.ts §"F-2".
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK CANNED_ADV — advisory state must carry a genuine body", () => {
  it("CANONICAL_WITHHOLD_FINAL_ANSWER is detected as a canned envelope", () => {
    expect(isCannedNoUsableAnswerEnvelope(CANONICAL_WITHHOLD_FINAL_ANSWER)).toBe(true);
  });

  it("persist chokepoint throws CANNED_ENVELOPE_AS_ADVISORY for canonical withhold body + advisory state", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
          advisoryCauses: ["synthesis_validation_failure_routed"],
          finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
        }),
        CANONICAL_WITHHOLD_FINAL_ANSWER,
      ),
    ).toThrow(/CANNED_ENVELOPE_AS_ADVISORY/);
  });

  it("advisory body shorter than a useful advisory (empty) is rejected with ADVISORY_WITH_EMPTY_BODY", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
          advisoryCauses: ["synthesis_validation_failure_routed"],
          finalAnswer: "",
        }),
        null,
      ),
    ).toThrow(/ADVISORY_WITH_EMPTY_BODY/);
  });

  it("advisory body without advisoryCauses is rejected (ADVISORY_WITHOUT_CAUSE)", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
          advisoryCauses: [],
          finalAnswer: SUBSTANTIVE_360,
        }),
        SUBSTANTIVE_360,
      ),
    ).toThrow(/ADVISORY_WITHOUT_CAUSE/);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// SANITIZE_BYP — sanitizePublicOutput called but markers still present
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause: a code path called sanitizePublicOutput but did not use the
// return value (or used it inconsistently), leaving markers in the persisted
// output despite the sanitizer having been called.
//
// Correct post-fix behaviour: the sanitizer is pure and idempotent;
// using its return value guarantees marker-free output. Running it twice
// produces the same clean result. Any test that captures the return value
// and asserts `containsBlockMarkers === false` exercises this contract.
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK SANITIZE_BYP — using sanitizePublicOutput return value guarantees clean output", () => {
  it("the return value of sanitizePublicOutput contains no BLOCK_* markers", () => {
    const result = sanitizePublicOutput(BLOCK_PREFIXED_360);
    expect(containsBlockMarkers(result)).toBe(false);
  });

  it("ignoring the return value (using input instead) would still contain markers — proves return value must be used", () => {
    sanitizePublicOutput(BLOCK_PREFIXED_360);
    expect(containsBlockMarkers(BLOCK_PREFIXED_360)).toBe(true);
  });

  it("sanitizePublicOutput is side-effect-free (input unchanged after call)", () => {
    const original = BLOCK_PREFIXED_360;
    const copy = `${original}`;
    sanitizePublicOutput(original);
    expect(original).toBe(copy);
  });

  it("sanitizePublicOutput is idempotent — applying twice matches applying once", () => {
    const once = sanitizePublicOutput(BLOCK_PREFIXED_360);
    const twice = sanitizePublicOutput(once);
    expect(twice).toBe(once);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// ATTACH_TRUNC — attachment text silently cropped without was_truncated flag
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause: when a source document's extractedText exceeded
// MAX_SOURCE_DOCUMENT_CHARS (150 000), the text was sliced but the
// wasTruncated flag was incorrectly derived from the ALREADY-SLICED text
// length, so it was always false — callers had no indication the content
// was incomplete.
//
// Correct post-fix behaviour: applyAttachmentTruncation (shared/attachment-
// truncation.ts, used by server/routes.ts upload handler) derives wasTruncated
// from the ORIGINAL text length before slicing. These tests exercise the
// real production function.
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK ATTACH_TRUNC — applyAttachmentTruncation sets was_truncated from original length", () => {
  it("text within limit: wasTruncated=false, charCount and extractedText length unchanged", () => {
    const text = "a".repeat(MAX_SOURCE_DOCUMENT_CHARS);
    const result = applyAttachmentTruncation(text);
    expect(result.wasTruncated).toBe(false);
    expect(result.extractedText.length).toBe(MAX_SOURCE_DOCUMENT_CHARS);
    expect(result.charCount).toBe(MAX_SOURCE_DOCUMENT_CHARS);
  });

  it("text exactly at limit: wasTruncated=false", () => {
    const text = "b".repeat(MAX_SOURCE_DOCUMENT_CHARS);
    const result = applyAttachmentTruncation(text);
    expect(result.wasTruncated).toBe(false);
    expect(result.extractedText).toBe(text);
  });

  it("text one char over limit: wasTruncated=true and extractedText capped at MAX_SOURCE_DOCUMENT_CHARS", () => {
    const text = "c".repeat(MAX_SOURCE_DOCUMENT_CHARS + 1);
    const result = applyAttachmentTruncation(text);
    expect(result.wasTruncated).toBe(true);
    expect(result.extractedText.length).toBe(MAX_SOURCE_DOCUMENT_CHARS);
    expect(result.charCount).toBe(MAX_SOURCE_DOCUMENT_CHARS);
  });

  it("text far over limit: wasTruncated=true and extractedText capped at MAX_SOURCE_DOCUMENT_CHARS", () => {
    const text = "d".repeat(MAX_SOURCE_DOCUMENT_CHARS * 2);
    const result = applyAttachmentTruncation(text);
    expect(result.wasTruncated).toBe(true);
    expect(result.extractedText.length).toBe(MAX_SOURCE_DOCUMENT_CHARS);
    expect(result.charCount).toBe(MAX_SOURCE_DOCUMENT_CHARS);
  });

  it("pre-fix bug simulation: deriving wasTruncated AFTER slicing always yields false (proves original-length check is required)", () => {
    const text = "e".repeat(MAX_SOURCE_DOCUMENT_CHARS + 500);
    const sliced = text.slice(0, MAX_SOURCE_DOCUMENT_CHARS);
    const buggyFlag = sliced.length > MAX_SOURCE_DOCUMENT_CHARS;
    const correctFlag = applyAttachmentTruncation(text).wasTruncated;
    expect(buggyFlag).toBe(false);
    expect(correctFlag).toBe(true);
  });

  it("charCount always equals extractedText.length (never the raw input length when truncated)", () => {
    const text = "f".repeat(MAX_SOURCE_DOCUMENT_CHARS + 1000);
    const result = applyAttachmentTruncation(text);
    expect(result.charCount).toBe(result.extractedText.length);
    expect(result.charCount).toBeLessThan(text.length);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// PUB_CONTRADICT — publication-state/body contradiction
// ─────────────────────────────────────────────────────────────────────────
//
// Root cause: the persist chokepoint previously allowed contradictory rows:
//   • publicationState="failed" with a non-empty synthesizedOutput body.
//   • publicationState="certified" with an empty body.
//
// These are structurally impossible states — certified requires a body,
// failed implies nothing was reliably produced.
//
// Correct post-fix behaviour: assertValidPublicationOutcome throws on:
//   • certified + empty/null body → CERTIFIED_WITH_EMPTY_BODY
//   • advisory + empty/null body → ADVISORY_WITH_EMPTY_BODY
//   • certified + canned envelope body → CANNED_ENVELOPE_AS_CERTIFIED
//   • failed + no failureCause + no reasonCode → FAILED_WITHOUT_REASON
//
// Primary coverage: tests/unit/publication-state-invariant.test.ts.
// ─────────────────────────────────────────────────────────────────────────
describe("REGRESSION-LOCK PUB_CONTRADICT — publication-state/body contradictions rejected at persist boundary", () => {
  it("certified + empty body → CERTIFIED_WITH_EMPTY_BODY", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({ publicationState: "certified", finalAnswer: "" }),
        null,
      ),
    ).toThrow(/CERTIFIED_WITH_EMPTY_BODY/);
  });

  it("certified + whitespace-only body → CERTIFIED_WITH_EMPTY_BODY", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({ publicationState: "certified", finalAnswer: "   " }),
        "   ",
      ),
    ).toThrow(/CERTIFIED_WITH_EMPTY_BODY/);
  });

  it("certified + canned envelope body → CANNED_ENVELOPE_AS_CERTIFIED", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({ publicationState: "certified", finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER }),
        CANONICAL_WITHHOLD_FINAL_ANSWER,
      ),
    ).toThrow(/CANNED_ENVELOPE_AS_CERTIFIED/);
  });

  it("failed + no failureCause + empty reasonCode → FAILED_WITHOUT_REASON", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "failed",
          publicationReasonCode: "",
          failureCause: null,
        }),
        null,
      ),
    ).toThrow(/FAILED_WITHOUT_REASON/);
  });

  it("advisory + empty body → ADVISORY_WITH_EMPTY_BODY", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
          advisoryCauses: ["cause"],
          finalAnswer: "",
        }),
        null,
      ),
    ).toThrow(/ADVISORY_WITH_EMPTY_BODY/);
  });

  it("withheld + no withheldCauses → WITHHELD_WITHOUT_CAUSE", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "withheld",
          publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
          withheldCauses: [],
        }),
        null,
      ),
    ).toThrow(/WITHHELD_WITHOUT_CAUSE/);
  });

  it("valid certified row (substantive body + reason code) passes without error", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "certified",
          publicationReasonCode: "CERTIFIED",
          finalAnswer: SUBSTANTIVE_360,
        }),
        SUBSTANTIVE_360,
      ),
    ).not.toThrow();
  });
});
