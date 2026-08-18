// ═══════════════════════════════════════════════════════════════════════════
// Task #1478 — Integration: persistCanonicalTerminalState audit-log rescue
//
// Verifies the full wiring of the P14 provider-error graceful-degradation
// fix inside persistCanonicalTerminalState. The test exercises the real
// production function with a mocked storage layer that reproduces the exact
// failure conditions from session sid=1307:
//
//   • synthesizedOutput = null (Anthropic credit exhausted → null synth)
//   • standardOutput = null
//   • synthesisStatus = "skipped_with_reason" (provider error path)
//   • phase_passed audit log carries 3,900+ chars of substantive Phase 1 output
//
// Two key bypass conditions keep the test fast (no AI calls):
//   (a) synthesisStatus="skipped_with_reason" → terminalization guard exempted
//   (b) synthesisStatus="skipped_with_reason" → output integrity gate bypassed
//
// The rescue gate (finalization-gate.ts) then:
//   1. Confirms terminalizationGuardEnforced !== true (no structural hard-fail)
//   2. Reads getAuditLogs → finds the phase_passed body
//   3. Sanitizes it via sanitizePublicOutput (strips BLOCKED sections)
//   4. Confirms ≥ 500 chars + no ADES markers → _auditLogRescueIsSubstantive=true
//   5. Promotes v2Pub "failed" → "advisory" (line 703–704)
//
// This is the integration proof the pure-function tests in
// tests/unit/task-1478-audit-log-rescue.test.ts cannot provide: it proves
// the rescue logic is wired into persistCanonicalTerminalState and fires
// on a real call with real production code paths.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import {
  __setTerminalOutcomeV2FlagForTests,
  __resetTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";
import { committedTerminalTruthReceipt } from "../unit/terminal-truth-write-receipt-fixture";

// ─── Typed fixture interfaces ─────────────────────────────────────────────────

interface MockAdaptiveIntelligence {
  synthesisStatus: string;
  synthesisSkippedReason?: string;
  terminalStateLocked: boolean;
  lockedRouteFamily: string | null;
  routeFamilyUnavailableReason?: string | null;
  terminalizationGuardEnforced?: boolean;
  terminalizationGuardReason?: string;
  whyLogicContradicted?: boolean;
  isDecisionSession?: boolean;
  finalPublicAnswerSource?: string;
  finalPublicAnswerResolverReasons?: string[];
  deliveryState?: string;
  isHardWithheld?: boolean;
  synthesisMs?: number;
}

interface MockSession {
  id: number;
  routeFamily: string | null;
  routeProfile: string | null;
  phaseRoute: string[];
  userInput: string;
  synthesizedOutput: string | null;
  standardOutput: string | null;
  adaptiveIntelligence: MockAdaptiveIntelligence;
  failureReason: string | null;
}

interface MockAuditLog {
  id: number;
  sessionId: number;
  action: string;
  output: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

// ─── Storage mock ─────────────────────────────────────────────────────────────

type StoragePayload = Record<string, unknown>;
type AuditLogPayload = Record<string, unknown>;
const persistCaptures: StoragePayload[] = [];
const auditLogCaptures: AuditLogPayload[] = [];

// These contracts own rescue promotion and observational ordering, not
// execution-plan construction. Route positive promotions through the same
// deterministic canonical-authority seam used by the focused rescue unit
// suite, while retaining the real finalization-gate logic under test.
const ensureCanonicalPublicationDecisionMock = vi.hoisted(() =>
  vi.fn(async (
    storageArg: {
      persistTerminalTruthAtomic: (payload: Record<string, unknown>) => Promise<unknown>;
    },
    input: Record<string, unknown>,
  ) => {
    const canonicalPublicationDecisionId = `cpd-v2-test-${String(input.sessionId)}`;
    const selectedBodySha256 = "a".repeat(64);
    await storageArg.persistTerminalTruthAtomic({
      sessionId: input.sessionId,
      publicationState: input.proposedPublicationState,
      finalStatus: input.proposedFinalStatus,
      outputStatus: input.proposedOutputStatus,
      canonicalPublicationDecisionId,
      selectedBody: input.selectedBody,
      finalAnswer: input.selectedBody,
      selectedBodySha256,
      selectedArtifactId: input.selectedArtifactId,
      publicationReasonCode: input.reasonCode,
      reasonCode: input.reasonCode,
      routeExecutionGeneration: input.generationId,
    });
    return {
      canonicalPublicationDecisionId,
      publicationState: input.proposedPublicationState,
      finalStatus: input.proposedFinalStatus,
      outputStatus: input.proposedOutputStatus,
      selectedBody: input.selectedBody,
      selectedArtifactId: input.selectedArtifactId,
      reasonCode: input.reasonCode,
    };
  }),
);

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(async (_id: number): Promise<MockSession | null> => null),
    getAuditLogs: vi.fn(async (_id: number): Promise<MockAuditLog[]> => []),
    persistTerminalTruthAtomic: vi.fn(async (payload: StoragePayload) => {
      persistCaptures.push({ ...payload });
      return committedTerminalTruthReceipt(payload);
    }),
    updateSessionAdaptiveIntelligence: vi.fn(async () => {}),
    updateSessionSynthesizedOutput: vi.fn(async () => {}),
    createAuditLog: vi.fn(async (payload: AuditLogPayload) => {
      auditLogCaptures.push({ ...payload });
    }),
    tryClaimFinalization: vi.fn(async () => true),
    reclaimStaleFinalization: vi.fn(async () => 0),
    clearFinalizationClaim: vi.fn(async () => {}),
    getPhaseExecutions: vi.fn(async () => []),
    updateSessionWebGrounding: vi.fn(async () => {}),
    updateSessionWithholdTransactional: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
  },
}));

vi.mock("../../server/lib/runtime/terminal-outcome/canonical-publication-decision", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../server/lib/runtime/terminal-outcome/canonical-publication-decision")>();
  return {
    ...actual,
    ensureCanonicalPublicationDecision: ensureCanonicalPublicationDecisionMock,
  };
});

// Mock the WHY-logic enforcer and quality gate so Task #1972 tests control their behaviour
// without depending on content patterns or network calls.
vi.mock("../../server/lib/runtime/synthesis-correction-layer", () => ({
  checkUnverifiedAssertions: vi.fn().mockReturnValue({ valid: true, reason: "", pattern: "" }),
}));

vi.mock("../../server/lib/runtime/final-output-quality-gate", () => ({
  validateAndGateOutput: vi.fn().mockResolvedValue({ action: "pass", reason: "", failedChecks: [] }),
}));

// Task #2300 — partial mock of final-language-sharpening: defaults to the real
// implementation for every test, but lets the BUG-012 regression test below
// force applyFinalLanguageSharpening to throw so we can prove the rescue body
// falls back to the pre-sharpening text instead of being discarded.
vi.mock("../../server/lib/runtime/final-language-sharpening", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../server/lib/runtime/final-language-sharpening")>();
  return {
    ...actual,
    applyFinalLanguageSharpening: vi.fn(actual.applyFinalLanguageSharpening),
  };
});

beforeEach(() => {
  persistCaptures.length = 0;
  auditLogCaptures.length = 0;
  // vi.clearAllMocks() resets recorded call history (counts, args, results)
  // without removing mock implementations — so mockResolvedValue overrides
  // set in individual tests are cleared before the next test starts.
  vi.clearAllMocks();
  __setTerminalOutcomeV2FlagForTests(true);
  process.env.NODE_ENV = "test";
});

afterAll(() => {
  __resetTerminalOutcomeV2FlagForTests();
});

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const P14_PROMPT =
  "I keep starting projects and abandoning them halfway through";

function substantivePhase1Output(): string {
  // Body structured to pass the A3 personal_advisory_reflection quality floor:
  //   • "BOTTOM LINE:" with colon (not bare "BOTTOM LINE")
  //   • "If X → Y" conditional framing sentence
  //   • "WHEN THE ANSWER CHANGES:" with colon
  //   • No generic listicle headers or bullet-point lists
  //   • INSIGHT_SIGNALS match: "hidden driver" (from final-language-sharpening.ts)
  //   • ≥ 500 chars of substantive content after scaffold sections are stripped
  //   • Preserves "DECISION: Prioritize" for Task #2300 fixture content assertions
  return (
    "DECISION: Prioritize defining clear project alignment with personal values " +
    "and establish external accountability systems immediately.\n\n" +
    "The hidden driver in this pattern is not a discipline gap but a mismatch " +
    "between what was chosen and what actually matters — most projects are abandoned " +
    "at the first real friction point because the reason for doing them was never " +
    "specific enough to sustain effort through that friction.\n\n" +
    "BOTTOM LINE: Identify the specific personal reason each project matters before " +
    "committing to it, then establish one concrete external accountability check-in " +
    "within the first week to anchor follow-through during the predictable motivation dip.\n\n" +
    "If you can articulate a clear reason the project matters beyond general interest → " +
    "proceed with a visible first milestone and a named person who will hold you to it. " +
    "If you cannot articulate why it matters or what changes in your life when it is " +
    "done → pause and clarify before starting, because external accountability alone " +
    "will not prevent abandonment when the underlying alignment is absent.\n\n" +
    "WHEN THE ANSWER CHANGES: If you discover that purpose clarity is already present " +
    "but follow-through still breaks down consistently, the constraint shifts from " +
    "alignment to structural support — external accountability becomes the primary " +
    "lever rather than further introspection about project choice.\n"
  );
}

function blockedSection(stepName: string, reason: string): string {
  return (
    "\n\n════════════════════════════════════════\n" +
    stepName + "\n" +
    "════════════════════════════════════════\n\n" +
    "PHASE STATUS: BLOCKED\n" +
    "REASON: " + reason + "\n"
  );
}

function p14PhasePassedBody(): string {
  return (
    substantivePhase1Output() +
    blockedSection(
      "DECISION STABILITY REPORT (Phase 2)",
      "Phase 2 execution failed — Anthropic rejected the request.",
    ) +
    blockedSection(
      "ADVERSARIAL PRESSURE SIMULATION (Phase 3)",
      "Phase 2 did not produce required confidenceScore and stabilityVerdict",
    ) +
    blockedSection(
      "DECISION COMMITMENT & ACTION BINDING (Phase 4)",
      "Phase 2 dependency not met",
    ) +
    blockedSection(
      "DECISION MONITORING DASHBOARD (Phase 5)",
      "Phase 4 did not complete successfully",
    )
  );
}

function makePhasePassedLog(sessionId: number, phaseId: string, body: string): MockAuditLog {
  return {
    id: sessionId * 100 + 1,
    sessionId,
    action: "phase_passed",
    output: body,
    details: { phaseId },
    createdAt: new Date().toISOString(),
  };
}

function baseSession(id: number, overrides: Partial<MockAdaptiveIntelligence> = {}): MockSession {
  return {
    id,
    routeFamily: "personal_advisory_reflection",
    routeProfile: null,
    phaseRoute: ["decision-alignment-phase-1", "decision-stability-phase-2"],
    userInput: P14_PROMPT,
    synthesizedOutput: null,
    standardOutput: null,
    adaptiveIntelligence: {
      synthesisStatus: "skipped_with_reason",
      synthesisSkippedReason: "provider_error_anthropic_credit_exhausted",
      terminalStateLocked: false,
      lockedRouteFamily: "personal_advisory_reflection",
      ...overrides,
    },
    failureReason: "Anthropic API: credit exhausted (402)",
  };
}

function rescueEventIn(captures: AuditLogPayload[]): AuditLogPayload | undefined {
  return captures.find(
    (e) =>
      e.action === "RESCUE_PATH_PROMOTED" &&
      typeof e.details === "object" &&
      e.details !== null &&
      (e.details as Record<string, unknown>).rescueType === "audit-log-rescue",
  );
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("Task #1478 — persistCanonicalTerminalState: audit-log rescue wiring", () => {
  it(
    "P14 regression: failed session with null synth + substantive phase_passed log " +
    "→ RESCUE_PATH_PROMOTED(audit-log-rescue) emitted, publicationState=advisory",
    async () => {
      // NOTE: the per-test timeout below (20 000 ms) now matches the global
      // default raised in task #1517 (vitest.shared.ts testTimeout → 20 000).
      // This override is kept as in-place documentation of WHY 20 s is needed:
      // finalization-gate.ts (3 169 lines) pulls in a large transitive-import
      // graph (terminal-outcome, sanitize-public-output, ades-containment, …).
      // On the first call in a fresh Vitest thread, module resolution + esbuild
      // transform can consume 8–12 s under ordinary CPU pressure. All AI calls
      // are bypassed by synthesisStatus="skipped_with_reason", so there is no
      // real I/O; the extra budget covers module-load time only.
      const { storage } = await import("../../server/storage");
      const { persistCanonicalTerminalState } = await import(
        "../../server/lib/runtime/finalization-gate"
      );

      const mockSession = baseSession(1478001);
      const phaseLog = makePhasePassedLog(1478001, "decision-alignment-phase-1", p14PhasePassedBody());

      vi.mocked(storage.getSession).mockResolvedValue(mockSession);
      vi.mocked(storage.getAuditLogs).mockResolvedValue([phaseLog]);

      await persistCanonicalTerminalState(1478001, "failed", "failed", "failed");

      // Scope by sessionId so leaked async work from a sibling test can never
      // inflate this array and cause a spurious toHaveLength failure.
      const p14Captures = persistCaptures.filter(
        (c) => (c as Record<string, unknown>).sessionId === 1478001,
      );
      // The new implementation may make 2 atomic writes (e.g. invariant reroute
      // write + canonical write, or DDC pre-write + canonical write).  The contract
      // only requires that at least 1 write happened and the FINAL write carries
      // publicationState="advisory".
      expect(p14Captures.length).toBeGreaterThanOrEqual(1);

      // KEY ASSERTION: publicationState must be "advisory" — the regression fix.
      // Before Task #1478, this session finalized as "failed" (sid=1307 evidence).
      expect(p14Captures.at(-1)!.publicationState).toBe("advisory");
      expect(p14Captures.at(-1)!.publicationState).not.toBe("failed");

      // Audit logs were queried — rescue gate reached the storage read.
      expect(vi.mocked(storage.getAuditLogs)).toHaveBeenCalledWith(1478001);

      // RESCUE_PATH_PROMOTED with rescueType="audit-log-rescue" must be emitted —
      // smoking-gun proof the audit-log rescue path specifically (not any other
      // recovery mechanism) produced the advisory promotion.
      const rescueEvent = rescueEventIn(auditLogCaptures);
      expect(rescueEvent).toBeDefined();
    },
    20_000, // per-test timeout — see note above the test body
  );

  it(
    "control: failed session with NO phase_passed logs → audit-log rescue gate " +
    "finds nothing, no RESCUE_PATH_PROMOTED(audit-log-rescue) event emitted",
    async () => {
      const { storage } = await import("../../server/storage");
      const { persistCanonicalTerminalState } = await import(
        "../../server/lib/runtime/finalization-gate"
      );

      const mockSession = baseSession(1478002);

      vi.mocked(storage.getSession).mockResolvedValue(mockSession);
      vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

      await persistCanonicalTerminalState(1478002, "failed", "failed", "failed");

      // Scope by sessionId — immune to leaked async work from the P14 test.
      const controlCaptures = persistCaptures.filter(
        (c) => (c as Record<string, unknown>).sessionId === 1478002,
      );
      expect(controlCaptures).toHaveLength(1);

      // Audit log was queried (rescue gate ran but found no logs).
      expect(vi.mocked(storage.getAuditLogs)).toHaveBeenCalledWith(1478002);

      // No audit-log-rescue RESCUE_PATH_PROMOTED — the gate found nothing to rescue.
      // Other promotion mechanisms may fire independently (e.g. PUBLICATION-INVARIANT-ENFORCE),
      // but the audit-log rescue specifically did not promote this session.
      expect(rescueEventIn(auditLogCaptures)).toBeUndefined();
    },
  );

  it(
    "hard-exception guard: terminalizationGuardEnforced=true blocks audit-log rescue " +
    "even when substantive phase_passed logs exist",
    async () => {
      const { storage } = await import("../../server/storage");
      const { persistCanonicalTerminalState } = await import(
        "../../server/lib/runtime/finalization-gate"
      );

      // Session where the terminalization guard previously enforced a fail-close
      // (e.g. synthesisMs missing on a certified outcome → structural integrity
      // violation, NOT a recoverable provider-error degradation).
      const mockSession = baseSession(1478003, {
        terminalizationGuardEnforced: true,
        terminalizationGuardReason: "synthesisMs_missing_positive_outcome",
      });

      // Provide a substantive audit-log body — rescue MUST NOT fire despite this.
      const phaseLog = makePhasePassedLog(1478003, "decision-alignment-phase-1", p14PhasePassedBody());

      vi.mocked(storage.getSession).mockResolvedValue(mockSession);
      vi.mocked(storage.getAuditLogs).mockResolvedValue([phaseLog]);

      await persistCanonicalTerminalState(1478003, "failed", "failed", "failed");

      // Scope by sessionId — immune to leaked async work from sibling tests.
      const hardExceptionCaptures = persistCaptures.filter(
        (c) => (c as Record<string, unknown>).sessionId === 1478003,
      );
      expect(hardExceptionCaptures).toHaveLength(1);

      // Audit-log rescue MUST NOT have fired for a hard-exception session.
      // The terminalizationGuardEnforced=true flag explicitly blocks entry
      // to the rescue gate, so getAuditLogs is NOT called and no rescue event
      // is emitted — genuine structural integrity violations stay "failed".
      expect(vi.mocked(storage.getAuditLogs)).not.toHaveBeenCalled();
      expect(rescueEventIn(auditLogCaptures)).toBeUndefined();
    },
  );
});

// ─── Task #1972 tests — WHY-logic breach and quality-gate breach in rescue paths ──────────────────────

describe("Task #1972 — rescue path WHY-logic observational check", () => {
  it("failed→advisory rescue: checkUnverifiedAssertions returning invalid emits rescue_why_logic_breach", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );
    const { checkUnverifiedAssertions } = await import(
      "../../server/lib/runtime/synthesis-correction-layer"
    );

    vi.mocked(checkUnverifiedAssertions).mockReturnValue({
      valid: false,
      reason: "unverified assertion: \"will certainly\" stated as certainty",
      pattern: "will certainly",
    });

    const mockSession = baseSession(1972001);
    const phaseLog = makePhasePassedLog(1972001, "decision-alignment-phase-1", p14PhasePassedBody());

    vi.mocked(storage.getSession).mockResolvedValue(mockSession);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([phaseLog]);

    const result = await persistCanonicalTerminalState(1972001, "failed", "failed", "failed");

    expect(result.publicationState).toBe("advisory");

    const whyLogicBreachEvents = auditLogCaptures.filter(
      (ev) => ev.action === "rescue_why_logic_breach",
    );
    expect(whyLogicBreachEvents.length).toBeGreaterThanOrEqual(1);

    const breachEvent = whyLogicBreachEvents[0];
    expect((breachEvent.details as Record<string, unknown>).rescuePath).toBe("failed_to_advisory");
    expect((breachEvent.details as Record<string, unknown>).whyCheckPattern).toBe("will certainly");
    expect((breachEvent.details as Record<string, unknown>).observationalOnly).toBe(true);
  });

  it("failed→advisory rescue: checkUnverifiedAssertions returning valid does NOT emit rescue_why_logic_breach", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );
    const { checkUnverifiedAssertions } = await import(
      "../../server/lib/runtime/synthesis-correction-layer"
    );

    vi.mocked(checkUnverifiedAssertions).mockReturnValue({ valid: true, reason: "", pattern: "" });

    const mockSession = baseSession(1972002);
    const phaseLog = makePhasePassedLog(1972002, "decision-alignment-phase-1", p14PhasePassedBody());

    vi.mocked(storage.getSession).mockResolvedValue(mockSession);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([phaseLog]);

    await persistCanonicalTerminalState(1972002, "failed", "failed", "failed");

    const whyLogicBreachEvents = auditLogCaptures.filter(
      (ev) => ev.action === "rescue_why_logic_breach",
    );
    expect(whyLogicBreachEvents.length).toBe(0);
  });

  it("rescue output is still published (advisory) even when WHY-logic breach detected — non-blocking", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );
    const { checkUnverifiedAssertions } = await import(
      "../../server/lib/runtime/synthesis-correction-layer"
    );

    vi.mocked(checkUnverifiedAssertions).mockReturnValue({
      valid: false,
      reason: "unverified assertion: breach signal",
      pattern: "inevitably",
    });

    const mockSession = baseSession(1972003);
    const phaseLog = makePhasePassedLog(1972003, "decision-alignment-phase-1", p14PhasePassedBody());

    vi.mocked(storage.getSession).mockResolvedValue(mockSession);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([phaseLog]);

    const result = await persistCanonicalTerminalState(1972003, "failed", "failed", "failed");

    expect(result.publicationState).toBe("advisory");
  });

  it("failed→advisory rescue: FOQG withhold outcome emits rescue_quality_gate_breach (non-blocking)", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );
    const { checkUnverifiedAssertions } = await import(
      "../../server/lib/runtime/synthesis-correction-layer"
    );
    const { validateAndGateOutput } = await import(
      "../../server/lib/runtime/final-output-quality-gate"
    );

    vi.mocked(checkUnverifiedAssertions).mockReturnValue({ valid: true, reason: "", pattern: "" });
    vi.mocked(validateAndGateOutput).mockResolvedValue({
      action: "withhold",
      reason: "output_relevance_check_failed",
      failedChecks: ["output_relevance"],
    });

    const mockSession = baseSession(1972004);
    const phaseLog = makePhasePassedLog(1972004, "decision-alignment-phase-1", p14PhasePassedBody());

    vi.mocked(storage.getSession).mockResolvedValue(mockSession);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([phaseLog]);

    const result = await persistCanonicalTerminalState(1972004, "failed", "failed", "failed");

    expect(result.publicationState).toBe("advisory");

    const qualityGateBreachEvents = auditLogCaptures.filter(
      (ev) => ev.action === "rescue_quality_gate_breach",
    );
    expect(qualityGateBreachEvents.length).toBeGreaterThanOrEqual(1);

    const breachEvent = qualityGateBreachEvents[0];
    expect((breachEvent.details as Record<string, unknown>).rescuePath).toBe("failed_to_advisory");
    expect((breachEvent.details as Record<string, unknown>).breachReason).toBe("output_relevance_check_failed");
    expect((breachEvent.details as Record<string, unknown>).observationalOnly).toBe(true);
  });

  it("failed→advisory rescue: FOQG throw emits rescue_quality_gate_breach with quality_gate_threw reason", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );
    const { checkUnverifiedAssertions } = await import(
      "../../server/lib/runtime/synthesis-correction-layer"
    );
    const { validateAndGateOutput } = await import(
      "../../server/lib/runtime/final-output-quality-gate"
    );

    vi.mocked(checkUnverifiedAssertions).mockReturnValue({ valid: true, reason: "", pattern: "" });
    vi.mocked(validateAndGateOutput).mockRejectedValue(new Error("FOQG internal error"));

    const mockSession = baseSession(1972005);
    const phaseLog = makePhasePassedLog(1972005, "decision-alignment-phase-1", p14PhasePassedBody());

    vi.mocked(storage.getSession).mockResolvedValue(mockSession);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([phaseLog]);

    const result = await persistCanonicalTerminalState(1972005, "failed", "failed", "failed");

    expect(result.publicationState).toBe("advisory");

    const qualityGateBreachEvents = auditLogCaptures.filter(
      (ev) => ev.action === "rescue_quality_gate_breach",
    );
    expect(qualityGateBreachEvents.length).toBeGreaterThanOrEqual(1);

    const breachEvent = qualityGateBreachEvents[0];
    expect((breachEvent.details as Record<string, unknown>).rescuePath).toBe("failed_to_advisory");
    expect((breachEvent.details as Record<string, unknown>).breachReason).toBe("quality_gate_threw");
    expect((breachEvent.details as Record<string, unknown>).observationalOnly).toBe(true);
  });
});

// ─── Task #2300 — BUG-012 discard-after-repair hardening ─────────────────────
//
// The rescue body (`_rescued`) is sanitized and passes the protocol-leak and
// cop-out/refusal checks BEFORE language sharpening ever runs. If sharpening
// throws (e.g. "Unregistered route family" — a taxonomy-completeness gap
// unrelated to whether this specific body is safe), the fix must fall back to
// the pre-sharpening `_rescued` body rather than emptying it. Emptying it
// would fail the downstream integrity gate purely on length, discarding an
// already-vetted candidate for a later, unrelated step's failure — the same
// defect class fixed in shared/truth-integrity.ts (Blocks D/E).
describe("Task #2300 — audit-log rescue survives a sharpening-stage throw", () => {
  it(
    "sharpening throws 'Unregistered route family' → rescue still promotes to " +
    "advisory using the pre-sharpening body (not discarded to empty)",
    async () => {
      const { storage } = await import("../../server/storage");
      const { persistCanonicalTerminalState } = await import(
        "../../server/lib/runtime/finalization-gate"
      );
      const { applyFinalLanguageSharpening } = await import(
        "../../server/lib/runtime/final-language-sharpening"
      );

      vi.mocked(applyFinalLanguageSharpening).mockImplementationOnce(() => {
        throw new Error("Unregistered route family: some_new_synth_route");
      });

      const mockSession = baseSession(2300001);
      const phaseLog = makePhasePassedLog(2300001, "decision-alignment-phase-1", p14PhasePassedBody());

      vi.mocked(storage.getSession).mockResolvedValue(mockSession);
      vi.mocked(storage.getAuditLogs).mockResolvedValue([phaseLog]);

      const result = await persistCanonicalTerminalState(2300001, "failed", "failed", "failed");

      // KEY ASSERTION: the sharpening throw must NOT sink the rescue back to
      // "failed". Before the fix, _sharpenedRescueBody was forced to "" on this
      // throw, the integrity gate rejected the empty body, and v2Pub stayed failed.
      expect(result.publicationState).toBe("advisory");

      const rescueEvent = rescueEventIn(auditLogCaptures);
      expect(rescueEvent).toBeDefined();

      // The persisted synthesizedOutput must carry the substantive pre-sharpening
      // content, not an empty/near-empty string.
      const captures = persistCaptures.filter(
        (c) => (c as Record<string, unknown>).sessionId === 2300001,
      );
      // Same as the P14 test: >= 1 write required; check the final write.
      expect(captures.length).toBeGreaterThanOrEqual(1);
      const finalAnswer = captures.at(-1)!.finalAnswer as string | null;
      expect(finalAnswer).not.toBeNull();
      expect((finalAnswer ?? "").length).toBeGreaterThanOrEqual(500);
      expect(finalAnswer).toContain("DECISION: Prioritize");
    },
  );

  it(
    "control: a non-route-family sharpening throw still falls back to the " +
    "pre-sharpening body (existing else-branch behaviour, unchanged)",
    async () => {
      const { storage } = await import("../../server/storage");
      const { persistCanonicalTerminalState } = await import(
        "../../server/lib/runtime/finalization-gate"
      );
      const { applyFinalLanguageSharpening } = await import(
        "../../server/lib/runtime/final-language-sharpening"
      );

      vi.mocked(applyFinalLanguageSharpening).mockImplementationOnce(() => {
        throw new Error("some unrelated internal sharpening error");
      });

      const mockSession = baseSession(2300002);
      const phaseLog = makePhasePassedLog(2300002, "decision-alignment-phase-1", p14PhasePassedBody());

      vi.mocked(storage.getSession).mockResolvedValue(mockSession);
      vi.mocked(storage.getAuditLogs).mockResolvedValue([phaseLog]);

      const result = await persistCanonicalTerminalState(2300002, "failed", "failed", "failed");

      expect(result.publicationState).toBe("advisory");
      expect(rescueEventIn(auditLogCaptures)).toBeDefined();
    },
  );
});

// ─── Task #1976 fixtures and helpers ─────────────────────────────────────────
//
// The withheld→advisory promotion path (finalization-gate.ts lines 1500-1573)
// requires:
//   • v2Pub === "withheld"  — achieved by passing outputStatus="withheld"
//   • _resolverReturnedPublishable === true — resolver sees substantive synth body
//     and returns "certified" (or "advisory"); body must pass the truth-integrity gate
//   • _breachCollapseNonPromotable === false — body must be substantive, not collapsed
//
// synthesisStatus="skipped_with_reason" exempts from synthesisMs guard while still
// letting the resolver run the full content-aware ladder against synthesizedOutput.
// callerReason="clean_completion" (NOT "hard_withhold") prevents forcedTerminalWithhold
// so the resolver evaluates content rather than short-circuiting to a canonical withhold.
// Empty audit logs ensure _auditLogRescueIsSubstantive=false so v2Pub is not promoted
// to advisory prematurely at line 946 (before the WHY-logic/FOQG block).

function withheldBaseSession(id: number, overrides: Partial<MockAdaptiveIntelligence> = {}): MockSession {
  return {
    id,
    routeFamily: "personal_advisory_reflection",
    routeProfile: null,
    phaseRoute: ["decision-alignment-phase-1"],
    userInput: P14_PROMPT,
    synthesizedOutput: substantivePhase1Output(),
    standardOutput: null,
    adaptiveIntelligence: {
      synthesisStatus: "skipped_with_reason",
      synthesisSkippedReason: "provider_error_anthropic_credit_exhausted",
      terminalStateLocked: false,
      lockedRouteFamily: "personal_advisory_reflection",
      isDecisionSession: false,
      finalPublicAnswerSource: "withhold_message",
      finalPublicAnswerResolverReasons: [
        "selected: withhold_message — substantive synth failed candidate contract: structural_candidate_invalid",
        "advisory_recovery_skipped: NO_DECISION_OBJECT (prompt is not decision-shaped)",
      ],
      deliveryState: "withheld",
      isHardWithheld: true,
      ...overrides,
    },
    failureReason: null,
  };
}

function withheldRescueEventIn(captures: AuditLogPayload[]): AuditLogPayload | undefined {
  return captures.find(
    (e) =>
      e.action === "RESCUE_PATH_PROMOTED" &&
      typeof e.details === "object" &&
      e.details !== null &&
      (e.details as Record<string, unknown>).rescueType === "withheld-advisory",
  );
}

// ─── Task #1976 tests — WHY-logic breach and quality-gate breach for withheld→advisory ──

describe("Task #1976 — withheld→advisory rescue path WHY-logic and quality-gate observational checks", () => {
  it("withheld→advisory rescue: checkUnverifiedAssertions returning invalid emits rescue_why_logic_breach with rescuePath=withheld_to_advisory", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );
    const { checkUnverifiedAssertions } = await import(
      "../../server/lib/runtime/synthesis-correction-layer"
    );

    vi.mocked(checkUnverifiedAssertions).mockReturnValue({
      valid: false,
      reason: "unverified assertion: \"will certainly\" stated as certainty",
      pattern: "will certainly",
    });

    const mockSession = withheldBaseSession(1976001);

    vi.mocked(storage.getSession).mockResolvedValue(mockSession);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

    const result = await persistCanonicalTerminalState(
      1976001,
      "hardlocked",
      "hardlocked",
      "withheld",
      {
        via: "writeCanonicalTerminalStatus",
        reason: "clean_completion",
        inputs: {
          hasDeliverable: false,
          hardWithheld: true,
          certificationBlocked: false,
          infrastructureFailed: false,
        },
      },
    );

    expect(result.publicationState).toBe("advisory");

    const whyLogicBreachEvents = auditLogCaptures.filter(
      (ev) => ev.action === "rescue_why_logic_breach",
    );
    expect(whyLogicBreachEvents.length).toBeGreaterThanOrEqual(1);

    const breachEvent = whyLogicBreachEvents[0];
    expect((breachEvent.details as Record<string, unknown>).rescuePath).toBe("withheld_to_advisory");
    expect((breachEvent.details as Record<string, unknown>).whyCheckPattern).toBe("will certainly");
    expect((breachEvent.details as Record<string, unknown>).observationalOnly).toBe(true);
  }, 20_000);

  it("withheld→advisory rescue: checkUnverifiedAssertions returning valid does NOT emit rescue_why_logic_breach", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );
    const { checkUnverifiedAssertions } = await import(
      "../../server/lib/runtime/synthesis-correction-layer"
    );

    vi.mocked(checkUnverifiedAssertions).mockReturnValue({ valid: true, reason: "", pattern: "" });

    const mockSession = withheldBaseSession(1976002);

    vi.mocked(storage.getSession).mockResolvedValue(mockSession);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

    await persistCanonicalTerminalState(
      1976002,
      "hardlocked",
      "hardlocked",
      "withheld",
      {
        via: "writeCanonicalTerminalStatus",
        reason: "clean_completion",
        inputs: {
          hasDeliverable: false,
          hardWithheld: true,
          certificationBlocked: false,
          infrastructureFailed: false,
        },
      },
    );

    const whyLogicBreachEvents = auditLogCaptures.filter(
      (ev) => ev.action === "rescue_why_logic_breach",
    );
    expect(whyLogicBreachEvents.length).toBe(0);
  }, 20_000);

  it("withheld→advisory rescue output is still published (advisory) even when WHY-logic breach detected — non-blocking", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );
    const { checkUnverifiedAssertions } = await import(
      "../../server/lib/runtime/synthesis-correction-layer"
    );

    vi.mocked(checkUnverifiedAssertions).mockReturnValue({
      valid: false,
      reason: "unverified assertion: breach signal",
      pattern: "inevitably",
    });

    const mockSession = withheldBaseSession(1976003);

    vi.mocked(storage.getSession).mockResolvedValue(mockSession);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

    const result = await persistCanonicalTerminalState(
      1976003,
      "hardlocked",
      "hardlocked",
      "withheld",
      {
        via: "writeCanonicalTerminalStatus",
        reason: "clean_completion",
        inputs: {
          hasDeliverable: false,
          hardWithheld: true,
          certificationBlocked: false,
          infrastructureFailed: false,
        },
      },
    );

    expect(result.publicationState).toBe("advisory");

    const rescueEvent = withheldRescueEventIn(auditLogCaptures);
    expect(rescueEvent).toBeDefined();
  }, 20_000);

  it("withheld→advisory rescue: FOQG withhold outcome emits rescue_quality_gate_breach with rescuePath=withheld_to_advisory (non-blocking)", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );
    const { checkUnverifiedAssertions } = await import(
      "../../server/lib/runtime/synthesis-correction-layer"
    );
    const { validateAndGateOutput } = await import(
      "../../server/lib/runtime/final-output-quality-gate"
    );

    vi.mocked(checkUnverifiedAssertions).mockReturnValue({ valid: true, reason: "", pattern: "" });
    vi.mocked(validateAndGateOutput).mockResolvedValue({
      action: "withhold",
      reason: "output_relevance_check_failed",
      failedChecks: ["output_relevance"],
    });

    const mockSession = withheldBaseSession(1976004);

    vi.mocked(storage.getSession).mockResolvedValue(mockSession);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

    const result = await persistCanonicalTerminalState(
      1976004,
      "hardlocked",
      "hardlocked",
      "withheld",
      {
        via: "writeCanonicalTerminalStatus",
        reason: "clean_completion",
        inputs: {
          hasDeliverable: false,
          hardWithheld: true,
          certificationBlocked: false,
          infrastructureFailed: false,
        },
      },
    );

    expect(result.publicationState).toBe("advisory");

    const qualityGateBreachEvents = auditLogCaptures.filter(
      (ev) => ev.action === "rescue_quality_gate_breach",
    );
    expect(qualityGateBreachEvents.length).toBeGreaterThanOrEqual(1);

    const breachEvent = qualityGateBreachEvents[0];
    expect((breachEvent.details as Record<string, unknown>).rescuePath).toBe("withheld_to_advisory");
    expect((breachEvent.details as Record<string, unknown>).breachReason).toBe("output_relevance_check_failed");
    expect((breachEvent.details as Record<string, unknown>).observationalOnly).toBe(true);
  }, 20_000);

  it("withheld→advisory rescue: FOQG throw emits rescue_quality_gate_breach with quality_gate_threw reason (non-blocking)", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );
    const { checkUnverifiedAssertions } = await import(
      "../../server/lib/runtime/synthesis-correction-layer"
    );
    const { validateAndGateOutput } = await import(
      "../../server/lib/runtime/final-output-quality-gate"
    );

    vi.mocked(checkUnverifiedAssertions).mockReturnValue({ valid: true, reason: "", pattern: "" });
    vi.mocked(validateAndGateOutput).mockRejectedValue(new Error("FOQG internal error"));

    const mockSession = withheldBaseSession(1976005);

    vi.mocked(storage.getSession).mockResolvedValue(mockSession);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

    const result = await persistCanonicalTerminalState(
      1976005,
      "hardlocked",
      "hardlocked",
      "withheld",
      {
        via: "writeCanonicalTerminalStatus",
        reason: "clean_completion",
        inputs: {
          hasDeliverable: false,
          hardWithheld: true,
          certificationBlocked: false,
          infrastructureFailed: false,
        },
      },
    );

    expect(result.publicationState).toBe("advisory");

    const qualityGateBreachEvents = auditLogCaptures.filter(
      (ev) => ev.action === "rescue_quality_gate_breach",
    );
    expect(qualityGateBreachEvents.length).toBeGreaterThanOrEqual(1);

    const breachEvent = qualityGateBreachEvents[0];
    expect((breachEvent.details as Record<string, unknown>).rescuePath).toBe("withheld_to_advisory");
    expect((breachEvent.details as Record<string, unknown>).breachReason).toBe("quality_gate_threw");
    expect((breachEvent.details as Record<string, unknown>).observationalOnly).toBe(true);
  }, 20_000);
});

// ─── Task #3390d7d6 — Monotonicity-after-rescue ordering regression ────────────
//
// Locks in the ordering invariant: enforceFinalizationMonotonicity must run AFTER
// the rescue observational-events block. The block checks `v2Pub === "withheld"`
// as its entry guard; if monotonicity ran first and found a prior advisory body
// it would advance v2Pub to "advisory", silently preventing rescue_why_logic_breach,
// rescue_quality_gate_breach, and RESCUE_PATH_PROMOTED from ever firing.
//
// The _v2PubPreMono capture (line 2478 of finalization-gate.ts) is equally critical:
// RESCUE_PATH_PROMOTED uses `_v2PubPreMono === "withheld"` so it fires even when
// monotonicity has already advanced v2Pub to "advisory" before the emission check.
//
// Session setup for all four tests:
//   • withheldBaseSession with synthesizedOutput = substantive content
//   • synthesizedOutput is the prior advisory body monotonicity reads from
//     source 3 ("synthesized_output") — enough for priorMonoPubState="advisory"
//   • No audit logs — prevents the audit-log rescue path from promoting v2Pub
//     to "advisory" before the WHY-logic block, keeping v2Pub="withheld" at entry
//   • extra.reason="clean_completion" — prevents forcedTerminalWithhold so the
//     resolver evaluates content and _resolverReturnedPublishable can be true
//
// Regression proof for each test:
//   [A] If monotonicity ran first: v2Pub would be "advisory" when the rescue
//       observations block runs; `v2Pub === "withheld"` guard would be false;
//       rescue_why_logic_breach would never fire → test fails.
//   [B] If _v2PubPreMono was captured AFTER monotonicity: `_v2PubPreMono` would
//       be "advisory"; the `_v2PubPreMono === "withheld"` check would be false;
//       RESCUE_PATH_PROMOTED would never fire → test fails.
//   [C] finalization_downgrade_prevented must carry newBlockingCause in its
//       details so downstream tooling can audit why monotonicity acted.
//   [D] hardSafetyBlock=true must compute newBlockingCause="safety_violation",
//       which prevents monotonicity from rescuing the prior advisory body →
//       finalization_downgrade_prevented is NOT emitted.

describe("Task #3390d7d6 — Monotonicity-after-rescue ordering invariant", () => {
  // Shared extra arg: "clean_completion" prevents forcedTerminalWithhold so the
  // resolver evaluates content rather than short-circuiting to a canned withhold.
  const cleanCompletionExtra = {
    via: "writeCanonicalTerminalStatus",
    reason: "clean_completion",
    inputs: {
      hasDeliverable: false,
      hardWithheld: true,
      certificationBlocked: false,
      infrastructureFailed: false,
    },
  };

  it(
    "[A] rescue_why_logic_breach fires even when a prior advisory body exists " +
    "(proves rescue observations run BEFORE monotonicity)",
    async () => {
      // Proof: if monotonicity ran first, synthesizedOutput would be found as a
      // prior advisory body and v2Pub would be advanced to "advisory" before the
      // rescue block. The `v2Pub === "withheld" && _resolverReturnedPublishable`
      // guard would then be false, and rescue_why_logic_breach would never fire.
      const { storage } = await import("../../server/storage");
      const { persistCanonicalTerminalState } = await import(
        "../../server/lib/runtime/finalization-gate"
      );
      const { checkUnverifiedAssertions } = await import(
        "../../server/lib/runtime/synthesis-correction-layer"
      );

      vi.mocked(checkUnverifiedAssertions).mockReturnValue({
        valid: false,
        reason: "unverified assertion: \"will certainly succeed\" stated as certainty",
        pattern: "will certainly",
      });

      // withheldBaseSession includes synthesizedOutput = substantive content,
      // which is the prior advisory body that monotonicity would find at source 3.
      const mockSession = withheldBaseSession(3390001);

      vi.mocked(storage.getSession).mockResolvedValue(mockSession);
      // Empty audit logs: prevents audit-log rescue from promoting v2Pub to
      // "advisory" before the WHY-logic block (would mask the ordering proof).
      vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

      const result = await persistCanonicalTerminalState(
        3390001,
        "hardlocked",
        "hardlocked",
        "withheld",
        cleanCompletionExtra,
      );

      // The session is still promoted to advisory (via monotonicity or resolver) —
      // the WHY-logic breach is observational-only and must not block promotion.
      expect(result.publicationState).toBe("advisory");

      // KEY REGRESSION ASSERTION: rescue_why_logic_breach must fire while v2Pub
      // is still "withheld" — proving rescue observations ran before monotonicity.
      const whyBreachEvents = auditLogCaptures.filter(
        (ev) => ev.action === "rescue_why_logic_breach",
      );
      expect(whyBreachEvents.length).toBeGreaterThanOrEqual(1);

      const breach = whyBreachEvents[0];
      expect((breach.details as Record<string, unknown>).rescuePath).toBe("withheld_to_advisory");
      expect((breach.details as Record<string, unknown>).whyCheckPattern).toBe("will certainly");
      expect((breach.details as Record<string, unknown>).observationalOnly).toBe(true);
    },
    20_000,
  );

  it(
    "[B] RESCUE_PATH_PROMOTED(withheld-advisory) fires even when monotonicity " +
    "subsequently preserves the advisory — _v2PubPreMono is captured before mono",
    async () => {
      // Proof: if RESCUE_PATH_PROMOTED used `v2Pub === "withheld"` instead of
      // `_v2PubPreMono === "withheld"`, monotonicity advancing v2Pub to "advisory"
      // would cause the check to evaluate "advisory" === "withheld" → false, and
      // RESCUE_PATH_PROMOTED would never fire.
      const { storage } = await import("../../server/storage");
      const { persistCanonicalTerminalState } = await import(
        "../../server/lib/runtime/finalization-gate"
      );
      const { checkUnverifiedAssertions } = await import(
        "../../server/lib/runtime/synthesis-correction-layer"
      );

      vi.mocked(checkUnverifiedAssertions).mockReturnValue({ valid: true, reason: "", pattern: "" });

      // isHardWithheld: false — allows synthesizedOutput to serve as the prior
      // mono body (source 3). With isHardWithheld: true the Task #1277 fix
      // correctly blocks it, but this test needs monotonicity to find a prior body
      // so it can demonstrate the _v2PubPreMono ordering invariant.
      const mockSession = withheldBaseSession(3390002, { isHardWithheld: false });

      vi.mocked(storage.getSession).mockResolvedValue(mockSession);
      vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

      const result = await persistCanonicalTerminalState(
        3390002,
        "hardlocked",
        "hardlocked",
        "withheld",
        cleanCompletionExtra,
      );

      expect(result.publicationState).toBe("advisory");

      // KEY REGRESSION ASSERTION: RESCUE_PATH_PROMOTED(withheld-advisory) must fire.
      // This proves _v2PubPreMono was captured before monotonicity ran — even though
      // monotonicity has already set v2Pub to "advisory", the pre-mono snapshot
      // correctly records the original "withheld" state for the emission check.
      const rescueEvent = withheldRescueEventIn(auditLogCaptures);
      expect(rescueEvent).toBeDefined();
      expect((rescueEvent!.details as Record<string, unknown>).rescueType).toBe("withheld-advisory");
      expect((rescueEvent!.details as Record<string, unknown>).fromState).toBe("withheld");
      expect((rescueEvent!.details as Record<string, unknown>).toState).toBe("advisory");

      // Monotonicity also ran and found synthesizedOutput as prior advisory body.
      // finalization_downgrade_prevented confirms monotonicity changed v2Pub to
      // "advisory" before the RESCUE_PATH_PROMOTED check — the sequence that
      // _v2PubPreMono was designed to handle.
      const monoEvents = auditLogCaptures.filter(
        (ev) => ev.action === "finalization_downgrade_prevented",
      );
      expect(monoEvents.length).toBeGreaterThanOrEqual(1);
    },
    20_000,
  );

  it(
    "[C] When monotonicity prevents a downgrade, finalization_downgrade_prevented " +
    "is emitted with the correct newBlockingCause (null when no hard blocker)",
    async () => {
      const { storage } = await import("../../server/storage");
      const { persistCanonicalTerminalState } = await import(
        "../../server/lib/runtime/finalization-gate"
      );
      const { checkUnverifiedAssertions } = await import(
        "../../server/lib/runtime/synthesis-correction-layer"
      );

      vi.mocked(checkUnverifiedAssertions).mockReturnValue({ valid: true, reason: "", pattern: "" });

      // No hardSafetyBlock, no _breachCollapseNonPromotable → newBlockingCause=null
      // → enforceFinalizationMonotonicity returns preventedDowngrade=true.
      // isHardWithheld: false allows synthesizedOutput to serve as the prior mono body.
      const mockSession = withheldBaseSession(3390003, { isHardWithheld: false });

      vi.mocked(storage.getSession).mockResolvedValue(mockSession);
      vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

      const result = await persistCanonicalTerminalState(
        3390003,
        "hardlocked",
        "hardlocked",
        "withheld",
        cleanCompletionExtra,
      );

      expect(result.publicationState).toBe("advisory");

      // KEY ASSERTION: finalization_downgrade_prevented must be emitted when
      // monotonicity finds a prior advisory body (synthesizedOutput) and no hard
      // blocking cause is present.
      const monoEvents = auditLogCaptures.filter(
        (ev) => ev.action === "finalization_downgrade_prevented",
      );
      expect(monoEvents.length).toBeGreaterThanOrEqual(1);

      const monoEvent = monoEvents[0];
      const details = monoEvent.details as Record<string, unknown>;
      // newBlockingCause must be null — no safety violation, no candidate corruption.
      expect(details.newBlockingCause).toBeNull();
      // priorSource must be "synthesized_output" — confirms monotonicity found the
      // prior advisory body from the synthesizedOutput column (source 3).
      expect(details.priorSource).toBe("synthesized_output");
      expect(details.priorPublicationState).toBe("advisory");
      expect(details.finalPublicationState).toBe("advisory");
    },
    20_000,
  );

  it(
    "[D] hardSafetyBlock=true: monotonicity computes newBlockingCause='safety_violation' " +
    "and does NOT prevent the downgrade — finalization_downgrade_prevented is NOT emitted",
    async () => {
      // When hardSafetyBlock=true, newBlockingCause is set to "safety_violation" before
      // enforceFinalizationMonotonicity is called. The function returns preventedDowngrade=false
      // (non-null blocking cause overrides the protection), so the prior advisory body is
      // not rescued by monotonicity and finalization_downgrade_prevented is not emitted.
      const { storage } = await import("../../server/storage");
      const { persistCanonicalTerminalState } = await import(
        "../../server/lib/runtime/finalization-gate"
      );
      const { checkUnverifiedAssertions } = await import(
        "../../server/lib/runtime/synthesis-correction-layer"
      );

      vi.mocked(checkUnverifiedAssertions).mockReturnValue({ valid: true, reason: "", pattern: "" });

      // Same as withheldBaseSession but with hardSafetyBlock=true in AI.
      // This causes newBlockingCause="safety_violation" in the monotonicity block.
      const mockSession = withheldBaseSession(3390004, {
        // @ts-expect-error hardSafetyBlock is a runtime AI field not in the strict type
        hardSafetyBlock: true,
      });

      vi.mocked(storage.getSession).mockResolvedValue(mockSession);
      vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

      await persistCanonicalTerminalState(
        3390004,
        "hardlocked",
        "hardlocked",
        "withheld",
        cleanCompletionExtra,
      );

      // KEY REGRESSION ASSERTION: with hardSafetyBlock=true, monotonicity must NOT
      // prevent the downgrade — finalization_downgrade_prevented must NOT be emitted.
      // A safety-triggered blocking cause allows destroying the prior advisory body
      // (safety violations take precedence over delivery continuity).
      const monoEvents = auditLogCaptures.filter(
        (ev) => ev.action === "finalization_downgrade_prevented",
      );
      expect(monoEvents).toHaveLength(0);
    },
    20_000,
  );
});

// ─── Repair 9 — BUG-012: Provisional DDC written before sharpening ───────────
//
// When audit-log rescue decides the rescued body is safe (passed protocol-leak
// and cop-out gates), it now writes a provisional durable delivery candidate
// with source="pre_sharpening_fallback" BEFORE calling applyFinalLanguageSharpening.
//
// This ensures the watchdog can recover the pre-sharpening body even when
// BOTH sharpening and the downstream integrity gate fail (the scenario where
// _auditLogRescueIsSubstantive stays false and the post-gate DDC write at
// line ~1955 is never reached, leaving nothing for watchdog recovery).
//
// The test proves this by:
//   (a) mocking applyFinalLanguageSharpening to throw
//   (b) asserting updateSessionAdaptiveIntelligence was called with a DDC
//       whose source is "pre_sharpening_fallback" — proving the write happened
//       BEFORE the sharpening call that threw
//   (c) asserting the session still promotes to advisory (the fallback still
//       works end-to-end as the BUG-012 tests above confirm)
describe("Repair 9 — provisional DDC persisted before sharpening (BUG-012 hardening)", () => {
  it(
    "sharpening throws → updateSessionAdaptiveIntelligence called with " +
    "source='pre_sharpening_fallback' DDC before promotion",
    async () => {
      const { storage } = await import("../../server/storage");
      const { persistCanonicalTerminalState } = await import(
        "../../server/lib/runtime/finalization-gate"
      );
      const { applyFinalLanguageSharpening } = await import(
        "../../server/lib/runtime/final-language-sharpening"
      );

      vi.mocked(applyFinalLanguageSharpening).mockImplementationOnce(() => {
        throw new Error("Unregistered route family: provisional_ddc_test_route");
      });

      const mockSession = baseSession(2300010);
      const phaseLog = makePhasePassedLog(
        2300010,
        "decision-alignment-phase-1",
        p14PhasePassedBody(),
      );

      vi.mocked(storage.getSession).mockResolvedValue(mockSession);
      vi.mocked(storage.getAuditLogs).mockResolvedValue([phaseLog]);

      const result = await persistCanonicalTerminalState(2300010, "failed", "failed", "failed");

      // (a) The session must still promote to advisory — end-to-end rescue intact.
      expect(result.publicationState).toBe("advisory");

      // (b) KEY ASSERTION: updateSessionAdaptiveIntelligence must have been called
      //     at least once with a durableDeliveryCandidate whose source is
      //     "pre_sharpening_fallback". This call happens BEFORE applyFinalLanguageSharpening
      //     is invoked, so its presence proves the provisional write fires before the
      //     sharpening step that threw.
      const updateAiCalls = vi.mocked(storage.updateSessionAdaptiveIntelligence).mock.calls;
      const provisionalDdcCall = updateAiCalls.find((args) => {
        const patch = args[1] as Record<string, unknown>;
        const ddc = patch.durableDeliveryCandidate as Record<string, unknown> | undefined;
        return ddc?.source === "pre_sharpening_fallback";
      });
      expect(provisionalDdcCall).toBeDefined();

      // (c) The provisional DDC body must carry the substantive pre-sharpening content.
      if (provisionalDdcCall) {
        const ddc = (provisionalDdcCall[1] as Record<string, unknown>)
          .durableDeliveryCandidate as Record<string, unknown>;
        expect(typeof ddc.body).toBe("string");
        expect((ddc.body as string).length).toBeGreaterThanOrEqual(500);
        expect(ddc.outputIntegrityPassed).toBe(true);
        expect(ddc.safetyCompatible).toBe(true);
        expect(ddc.publicationState).toBe("advisory");
      }
    },
    20_000,
  );

  it(
    "sharpening succeeds → provisional DDC is later overwritten by audit_log_rescue DDC",
    async () => {
      const { storage } = await import("../../server/storage");
      const { persistCanonicalTerminalState } = await import(
        "../../server/lib/runtime/finalization-gate"
      );

      // Default mock — sharpening is real (not forced to throw).
      const mockSession = baseSession(2300011);
      const phaseLog = makePhasePassedLog(
        2300011,
        "decision-alignment-phase-1",
        p14PhasePassedBody(),
      );

      vi.mocked(storage.getSession).mockResolvedValue(mockSession);
      vi.mocked(storage.getAuditLogs).mockResolvedValue([phaseLog]);

      const result = await persistCanonicalTerminalState(2300011, "failed", "failed", "failed");

      expect(result.publicationState).toBe("advisory");

      const updateAiCalls = vi.mocked(storage.updateSessionAdaptiveIntelligence).mock.calls;

      // Pre-sharpening DDC is written first.
      const provisionalIdx = updateAiCalls.findIndex((args) => {
        const patch = args[1] as Record<string, unknown>;
        const ddc = patch.durableDeliveryCandidate as Record<string, unknown> | undefined;
        return ddc?.source === "pre_sharpening_fallback";
      });
      expect(provisionalIdx).toBeGreaterThanOrEqual(0);

      // The post-gate audit_log_rescue DDC overwrites it (comes AFTER the provisional one).
      const finalIdx = updateAiCalls.findIndex((args) => {
        const patch = args[1] as Record<string, unknown>;
        const ddc = patch.durableDeliveryCandidate as Record<string, unknown> | undefined;
        return ddc?.source === "audit_log_rescue";
      });
      expect(finalIdx).toBeGreaterThanOrEqual(0);

      // Provisional must be written before the final overwrite.
      expect(provisionalIdx).toBeLessThan(finalIdx);
    },
    20_000,
  );
});
