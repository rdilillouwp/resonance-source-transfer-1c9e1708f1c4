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

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(async (_id: number): Promise<MockSession | null> => null),
    getAuditLogs: vi.fn(async (_id: number): Promise<MockAuditLog[]> => []),
    persistTerminalTruthAtomic: vi.fn(async (payload: StoragePayload) => {
      persistCaptures.push({ ...payload });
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
  const core =
    "DECISION: Prioritize defining clear project alignment with personal values " +
    "and establish external accountability systems immediately.\n" +
    "PRIMARY RISK: Lack of authentic project alignment causing rapid disengagement. " +
    "— compounding consequences from unresolved inaction\n\n" +
    "This recurring pattern of abandoning projects stems from a mix of persistent " +
    "lack of discipline and unclear alignment between chosen projects and deeper " +
    "personal values. The critical solution is to ensure projects resonate strongly " +
    "with a defined purpose, paired with systems of accountability that reinforce " +
    "consistent action. Confidence in this conclusion is high, rooted in the direct " +
    "acknowledgment of cyclical behavior and the expressed desire for meaningful completion.\n\n" +
    "BOTTOM LINE You must focus on how projects align with your intrinsic goals, " +
    "combined with establishing structured accountability systems to maintain " +
    "commitment. Without clarity on purpose or external mechanisms to prevent " +
    "disengagement, the pattern of early abandonment will persist.\n\n" +
    "WHAT MATTERS MOST\n" +
    "- Clarity of Meaning: Projects need a defined 'why' to emotionally and " +
    "intellectually justify sustained effort.\n" +
    "- Accountability Systems: External markers such as deadlines, social " +
    "commitments, or feedback loops hold you accountable when motivation dips.\n" +
    "- Incremental Goals: Smaller, trackable milestones prevent overwhelm and " +
    "build momentum toward completion.\n" +
    "- Pattern Recognition: Address cycles of excitement followed by discouragement " +
    "to anticipate and counteract abandonment tendencies.\n\n" +
    "WHERE THIS GETS UNSTABLE\n" +
    "This depends on accurately identifying which projects feel meaningful. If the " +
    "sense of purpose is forced or unclear, external accountability may fail, and " +
    "the cycle may repeat.\n\n" +
    "WHEN THE ANSWER CHANGES\n" +
    "Should a more pressing intrinsic factor surface — such as major life constraints " +
    "or revelations about your actual values — projects might need realignment or " +
    "reprioritization. If external accountability mechanisms are misaligned with your " +
    "patterns, their efficacy could diminish.\n";
  return core.repeat(2).slice(0, 3900);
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
      expect(p14Captures).toHaveLength(1);

      // KEY ASSERTION: publicationState must be "advisory" — the regression fix.
      // Before Task #1478, this session finalized as "failed" (sid=1307 evidence).
      expect(p14Captures[0].publicationState).toBe("advisory");
      expect(p14Captures[0].publicationState).not.toBe("failed");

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
      expect(captures).toHaveLength(1);
      const finalAnswer = captures[0].finalAnswer as string | null;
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
