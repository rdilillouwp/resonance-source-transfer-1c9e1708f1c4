/**
 * Task #1437 — Regression tests for Fix C and Fix A (Task #1436).
 *
 * Fix C: zero-candidate fallback in constraint-selection-engine.ts.
 * Fix A: advisory+canned-envelope gate-body substitution in persist-terminal-outcome.ts.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

// ─── Fix C mocks ──────────────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/inevitable-decision-mode", () => ({
  getMinimumCandidateCount: vi.fn().mockReturnValue(1),
  createInactiveMode: vi.fn().mockReturnValue({ active: false }),
}));

vi.mock("../../server/lib/runtime/phase-classification", async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>;
  return {
    ...actual,
    parseAtomicConstraints: vi.fn().mockReturnValue([]),
  };
});

// ─── Fix A mocks ──────────────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/terminal-outcome/feature-flag", () => ({
  assertTerminalOutcomeV2Enabled: vi.fn(),
}));

vi.mock("../../server/lib/runtime/output/assert-pipeline-invariants", () => ({
  enforcePipelineInvariants: vi.fn().mockReturnValue({ skipped: true, violations: [] }),
}));

vi.mock("@shared/v2-output-authority", () => ({
  assertV1MirrorMatchesV2: vi.fn().mockReturnValue(true),
  assertSourceLabelInvariants: vi.fn().mockReturnValue(null),
  hasV2TerminalOutcome: vi.fn().mockReturnValue(true),
}));

vi.mock("../../server/lib/runtime/perf-instrumentation-1267", () => ({
  recordSessionAggregate: vi.fn(),
}));

vi.mock("../../server/lib/runtime/feature-flags", () => ({
  featureFlags: { masterCoherenceV1: false },
}));

vi.mock("@shared/output-contract-gate", () => ({
  validateOutputContract: vi.fn().mockReturnValue({ pass: true, failedAssertions: [] }),
  attemptOutputContractRepair: vi.fn().mockReturnValue(""),
  GATE_FAILURE_WITHHOLD_REASON: "WITHHELD_OUTPUT_CONTRACT_GATE_FAILURE",
}));

vi.mock("../../server/lib/runtime/publication-lifecycle-audit", () => ({
  emitRepairPassApplied: vi.fn(),
  emitPublicationStateTransition: vi.fn(),
  emitInvariantViolationCaught: vi.fn(),
}));

// ─── Imports ──────────────────────────────────────────────────────────────────

import { runConstraintSelectionEngine } from "../../server/lib/runtime/constraint-selection-engine";
import { createInitialDecisionState } from "../../server/lib/runtime/decision-state";
import { persistTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";
import { validateOutputContract } from "@shared/output-contract-gate";
import type { TerminalOutcome } from "@shared/terminal-outcome";

// ─── Fixtures — Fix C ─────────────────────────────────────────────────────────

// A personal-reflection prompt that deliberately avoids every pattern checked
// by extractExplicitUserConstraints (no quotes, no "I'm worried about", no
// "biggest risk is", no "I can't/must", no "if I don't", no
// risk/lose/fail/bankrupt/deadline/irreversible/critical/urgent keywords).
// With empty phaseOutputs and no decisionState constraints, extraction returns
// [], which is what triggers the Fix C fallback.
const PERSONAL_INPUT =
  "I feel uncertain about my path forward and want to figure out what matters to me.";

const SHORT_INPUT = "I wonder."; // 9 chars — below the 10-char threshold

// ─── Helper — minimal DecisionState ─────────────────────────────────────────

function makeDecisionState(routeProfile: string) {
  const state = createInitialDecisionState(1, PERSONAL_INPUT, routeProfile);
  state.dominantConstraint = null;
  state.activeConstraints = [];
  state.metadata.routeProfile = routeProfile;
  return state;
}

// ─── Fix C — zero-candidate fallback on personal_advisory_reflection ──────────

describe("Fix C — zero-candidate fallback (personal_advisory_reflection)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("injects exactly one candidate when extraction yields zero results", async () => {
    const result = await runConstraintSelectionEngine(
      1, makeDecisionState("personal_advisory_reflection"), [], PERSONAL_INPUT, "strict",
    );
    expect(result.constraintSelection.candidates).toHaveLength(1);
  });

  it("fallback candidate has extractionSource 'derived_from_prompt'", async () => {
    const result = await runConstraintSelectionEngine(
      1, makeDecisionState("personal_advisory_reflection"), [], PERSONAL_INPUT, "strict",
    );
    expect(result.constraintSelection.candidates[0].extractionSource).toBe("derived_from_prompt");
  });

  it("fallback constraint text is derived from the user input", async () => {
    const result = await runConstraintSelectionEngine(
      1, makeDecisionState("personal_advisory_reflection"), [], PERSONAL_INPUT, "strict",
    );
    const constraint = result.constraintSelection.candidates[0].constraint;
    expect(constraint.length).toBeGreaterThan(0);
    expect(PERSONAL_INPUT).toContain(constraint.replace(/\.\.\.$/, ""));
  });

  it("dominant is set to the fallback candidate's constraint", async () => {
    const result = await runConstraintSelectionEngine(
      1, makeDecisionState("personal_advisory_reflection"), [], PERSONAL_INPUT, "strict",
    );
    const { dominant, candidates } = result.constraintSelection;
    expect(dominant).toBe(candidates[0].constraint);
  });

  it("confidenceAdjustment is Low (25) — caps session ceiling at advisory", async () => {
    const result = await runConstraintSelectionEngine(
      1, makeDecisionState("personal_advisory_reflection"), [], PERSONAL_INPUT, "strict",
    );
    expect(result.confidenceAdjustment).toBe(25);
  });

  it("crossValidationPassed is false — advisory-only guarantee holds", async () => {
    const result = await runConstraintSelectionEngine(
      1, makeDecisionState("personal_advisory_reflection"), [], PERSONAL_INPUT, "strict",
    );
    expect(result.constraintSelection.crossValidationPassed).toBe(false);
  });
});

// ─── Fix C — non-personal route does NOT get the fallback ─────────────────────

describe("Fix C — non-personal route: zero candidates → hard-fail", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns zero candidates on a non-personal route with empty extraction", async () => {
    const result = await runConstraintSelectionEngine(
      2, makeDecisionState("research_analysis_evidence"), [], PERSONAL_INPUT, "strict",
    );
    expect(result.constraintSelection.candidates).toHaveLength(0);
    expect(result.constraintSelection.dominant).toBe("");
  });
});

// ─── Fix C — underflow path: non-empty extracted but all fail isValidConstraintCandidate ───

// Phase output that triggers extraction (contains "DOMINANT CONSTRAINT:" + "risk")
// but produces a candidate with null affectedSystem / failureMode / consequencePath,
// so isValidConstraintCandidate returns false for every candidate.
//
// "general risk of being stuck":
//   - isNonConstraintByKeyword → false ("risk" keyword) → lands in deterministicFiltered,
//     so classifyNonConstraintsWithModel is NOT called (unresolved.length === 0).
//   - extractMeaningfulFailureComponents: no child/family/income/… → affectedSystem null
//                                         no loss-of/collapse/failure/… → failureMode null
//                                         no leading-to/resulting-in/… → consequencePath null
//   - PERSONAL_INPUT also has null for all three, so buildCandidate cannot supplement.
//   → isValidConstraintCandidate(candidate) === false → validCandidates.length === 0 → underflow.
const UNDERFLOW_PHASE_OUTPUT = "DOMINANT CONSTRAINT: general risk of being stuck";

describe("Fix C — underflow path: non-empty candidates, all fail isValidConstraintCandidate", () => {
  beforeEach(() => vi.clearAllMocks());

  const phaseOutputs = [{ phaseId: "phase_analysis", output: UNDERFLOW_PHASE_OUTPUT }];

  it("injects exactly one fallback candidate when all extracted candidates are invalid", async () => {
    const result = await runConstraintSelectionEngine(
      10, makeDecisionState("personal_advisory_reflection"), phaseOutputs, PERSONAL_INPUT, "strict",
    );
    expect(result.constraintSelection.candidates).toHaveLength(1);
  });

  it("fallback candidate has extractionSource 'derived_from_prompt'", async () => {
    const result = await runConstraintSelectionEngine(
      10, makeDecisionState("personal_advisory_reflection"), phaseOutputs, PERSONAL_INPUT, "strict",
    );
    expect(result.constraintSelection.candidates[0].extractionSource).toBe("derived_from_prompt");
  });

  it("confidenceAdjustment is Low (25)", async () => {
    const result = await runConstraintSelectionEngine(
      10, makeDecisionState("personal_advisory_reflection"), phaseOutputs, PERSONAL_INPUT, "strict",
    );
    expect(result.confidenceAdjustment).toBe(25);
  });

  it("dominant is set to the fallback candidate's constraint", async () => {
    const result = await runConstraintSelectionEngine(
      10, makeDecisionState("personal_advisory_reflection"), phaseOutputs, PERSONAL_INPUT, "strict",
    );
    const { dominant, candidates } = result.constraintSelection;
    expect(dominant).toBe(candidates[0].constraint);
  });

  it("crossValidationPassed is false — advisory-only guarantee holds", async () => {
    const result = await runConstraintSelectionEngine(
      10, makeDecisionState("personal_advisory_reflection"), phaseOutputs, PERSONAL_INPUT, "strict",
    );
    expect(result.constraintSelection.crossValidationPassed).toBe(false);
  });

  it("selectionReason identifies the Fix C advisory fallback branch", async () => {
    const result = await runConstraintSelectionEngine(
      10, makeDecisionState("personal_advisory_reflection"), phaseOutputs, PERSONAL_INPUT, "strict",
    );
    expect(result.constraintSelection.selectionReason).toMatch(/Zero-valid-candidate advisory fallback/);
    expect(result.constraintSelection.selectionReason).toMatch(/derived from prompt/);
  });

  it("non-personal route with same phase output takes the hard-fail underflow path, not the advisory fallback", async () => {
    const result = await runConstraintSelectionEngine(
      11, makeDecisionState("research_analysis_evidence"), phaseOutputs, PERSONAL_INPUT, "strict",
    );
    // Non-personal route: no advisory fallback injection.
    // extractedCandidates.slice(0,1) is used as the candidate list (the raw invalid candidate),
    // and selectionReason is the "Extraction contract violated" underflow string.
    expect(result.constraintSelection.selectionReason).toMatch(/Extraction contract violated/);
    expect(result.constraintSelection.crossValidationPassed).toBe(false);
    // Candidate comes from the raw extraction, not derived_from_prompt
    const candidate = result.constraintSelection.candidates[0];
    expect(candidate).toBeDefined();
    expect(candidate.extractionSource).not.toBe("derived_from_prompt");
  });
});

// ─── Fix C — short input (<10 chars) is NOT rescued ──────────────────────────

describe("Fix C — short input below 10-char threshold: fallback not injected", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does NOT inject a fallback when userInput.trim().length < 10", async () => {
    const result = await runConstraintSelectionEngine(
      3, makeDecisionState("personal_advisory_reflection"), [], SHORT_INPUT, "strict",
    );
    expect(result.constraintSelection.candidates).toHaveLength(0);
    expect(result.constraintSelection.dominant).toBe("");
  });
});

// ─── Fix A — behavioral: advisory+canned-envelope → protocolOutput persisted ──
//
// When publicationState="advisory" and finalAnswer starts with the canned
// INSUFFICIENT prefix ("i can't release a reliable answer for this."), the gate
// substitutes protocolOutput as the gate body AND as the persisted answer.
//
// The outcome is crafted so that assertValidPublicationOutcome does NOT throw:
//   - advisoryCauses is non-empty
//   - finalAnswer is non-empty
//   - isCannedNoUsableAnswerEnvelope returns false (the body begins with Fix A's
//     canned lead but is missing the WHY/NEED fragments that the canonical
//     canned-envelope detector requires, simulating the promotion-gate scenario
//     where the resolver promoted the session to advisory while finalAnswer still
//     carries only the partial canned prefix)
//
// Heavy infrastructure (enforcePipelineInvariants, assertV1MirrorMatchesV2, etc.)
// is mocked at module level. We spy on storage.persistTerminalTruthAtomic to
// assert that the value it receives for `finalAnswer` is the protocolOutput, not
// the canned body — proving Fix A's substitution is active.

describe("Fix A — advisory+canned-envelope gate-body substitution (behavioral)", () => {
  // ≥ 750-char substantive body (the advisory publication-collapse floor is 750
  // chars; a body below that floor triggers ADVISORY_OUTPUT_COLLAPSE and the
  // session is re-routed to "failed" by checkPublicationStateInvariants).
  const SUBSTANTIVE_PROTOCOL_OUTPUT =
    "The core tension here is not about choosing a direction — it is about " +
    "resolving the uncertainty that is preventing a choice. Start by separating " +
    "what you know from what you are assuming. Identify the one assumption whose " +
    "falsification would change everything. Test that assumption with a small, " +
    "low-cost experiment before committing to a major path. WHEN THIS CHANGES: " +
    "if external constraints (financial urgency, time pressure, obligations) make " +
    "iterative testing impossible, prioritize the option that resolves the most " +
    "critical constraint first. If not, treat the next 30 days as a structured " +
    "experiment: commit to one direction, observe what you learn, then re-evaluate. " +
    "The one concrete action available today is to write a single sentence identifying " +
    "the assumption you are most afraid to test. That sentence will tell you which " +
    "direction to move in first. Resistance to writing it is itself diagnostic. " +
    "If you feel nothing when you write it, the assumption is not the real constraint. " +
    "If you feel discomfort, you have found the edge worth pushing against. " +
    "Begin there — not with a plan, but with a single honest sentence.";

  // finalAnswer starts with the Fix A canned lead but is missing the canonical
  // WHY fragment ("the run did not produce a usable answer body") and NEED
  // fragment ("successful re-run, or additional context") — so
  // isCannedNoUsableAnswerEnvelope returns false (assertValidPublicationOutcome
  // passes), while Fix A's startsWith check fires.
  const CANNED_LEAD_BODY =
    "I can't release a reliable answer for this. " +
    "This session was promoted to advisory status because trust metrics exceeded " +
    "degradation thresholds, but no substantive synthesis was available in finalAnswer.";

  function makeAdvisoryOutcome(): TerminalOutcome {
    return {
      schemaVersion: "v2",
      sessionId: 99,
      status: "completed_with_errors",
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
      sourceAnswerType: "substantive_answer",
      finalAnswer: CANNED_LEAD_BODY,
      standardOutput: null,
      protocolOutput: SUBSTANTIVE_PROTOCOL_OUTPUT,
      userVisibleTitle: "Advisory Analysis",
      userVisibleSummary: "Analysis with advisory confidence.",
      confidencePosture: "useful_but_conditional",
      validationResult: "ADVISORY",
      advisoryCauses: ["Trust was degraded due to ambiguous input signals."],
      withheldCauses: [],
      failureCause: null,
      integrityScore: null,
      routePhaseCount: null,
      phasesCompleted: null,
      proofHash: null,
      debugTraceId: "trace-fix-a-test",
      completedAt: new Date().toISOString(),
      routeFamily: "personal_advisory_reflection",
      userInput: "What should I do next in my career?",
      truthIntegrityMetadata: null,
    };
  }

  function makeStorage() {
    const persistTerminalTruthAtomic = vi.fn().mockResolvedValue(undefined);
    const getSession = vi.fn(async (_id: number) => null);
    const tryClaimFinalization = vi.fn(async () => true);
    const reclaimStaleFinalization = vi.fn(async () => 0);
    const clearFinalizationClaim = vi.fn(async () => {});
    const mergeRoutingDecisionTrace = vi.fn(async () => {});
    const createAuditLog = vi.fn(async () => {});
    return {
      persistTerminalTruthAtomic,
      getSession,
      tryClaimFinalization,
      reclaimStaleFinalization,
      clearFinalizationClaim,
      mergeRoutingDecisionTrace,
      createAuditLog,
    } as unknown as Parameters<typeof persistTerminalOutcome>[0];
  }

  beforeEach(() => vi.clearAllMocks());

  it("persists protocolOutput as finalAnswer (not the canned lead body)", async () => {
    const storage = makeStorage();
    await persistTerminalOutcome(storage, makeAdvisoryOutcome());

    expect(storage.persistTerminalTruthAtomic).toHaveBeenCalledOnce();
    const payload = (storage.persistTerminalTruthAtomic as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(payload.finalAnswer).toBe(SUBSTANTIVE_PROTOCOL_OUTPUT.trim());
  });

  it("passes protocolOutput as the gate body to validateOutputContract after substitution", async () => {
    const storage = makeStorage();
    await persistTerminalOutcome(storage, makeAdvisoryOutcome());

    const validateMock = validateOutputContract as ReturnType<typeof vi.fn>;
    expect(validateMock).toHaveBeenCalled();
    const gateBody: string = validateMock.mock.calls[0][0];
    expect(gateBody).toBe(SUBSTANTIVE_PROTOCOL_OUTPUT.trim());
  });

  it("does NOT persist the canned lead body as finalAnswer", async () => {
    const storage = makeStorage();
    await persistTerminalOutcome(storage, makeAdvisoryOutcome());

    const payload = (storage.persistTerminalTruthAtomic as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(payload.finalAnswer).not.toContain("i can't release a reliable answer");
  });

  it("returns advisory publicationState (session is not force-withheld)", async () => {
    const storage = makeStorage();
    const result = await persistTerminalOutcome(storage, makeAdvisoryOutcome());
    expect(result.publicationState).toBe("advisory");
  });

  it("substitution is inactive when protocolOutput is absent — protocolOutput never appears as finalAnswer", async () => {
    const storage = makeStorage();
    const outcome = makeAdvisoryOutcome();
    outcome.protocolOutput = null; // no substantive synth → Fix A substitution must NOT fire
    await persistTerminalOutcome(storage, outcome);

    // The canned body (202 chars) fails the 750-char advisory collapse floor so
    // checkPublicationStateInvariants re-routes the session to "failed" and
    // persistTerminalTruthAtomic receives { finalAnswer: null, publicationState: "failed" }.
    // The key assertion is that the SUBSTANTIVE_PROTOCOL_OUTPUT was NOT persisted.
    const payload = (storage.persistTerminalTruthAtomic as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(payload.finalAnswer).not.toBe(SUBSTANTIVE_PROTOCOL_OUTPUT.trim());
    expect(payload.publicationState).toBe("failed");
  });

  it("substitution is inactive when protocolOutput is shorter than 300 chars — protocolOutput never appears as finalAnswer", async () => {
    const storage = makeStorage();
    const outcome = makeAdvisoryOutcome();
    const SHORT_BODY = "Short body — fewer than 300 chars.";
    outcome.protocolOutput = SHORT_BODY; // < 300 → Fix A condition not met
    await persistTerminalOutcome(storage, outcome);

    // Same reroute: canned finalAnswer (202 chars) fails the advisory collapse
    // floor → "failed" with null finalAnswer persisted.
    const payload = (storage.persistTerminalTruthAtomic as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(payload.finalAnswer).not.toBe(SHORT_BODY);
    expect(payload.finalAnswer).not.toBe(SUBSTANTIVE_PROTOCOL_OUTPUT.trim());
    expect(payload.publicationState).toBe("failed");
  });
});
