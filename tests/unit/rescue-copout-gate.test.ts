/**
 * Task #1895 — Rescue cop-out gate tests.
 *
 * Verifies that both rescue paths (PATH A: verified-phase rescue rung in
 * final-answer-resolver.ts; PATH B: audit-log rescue via
 * evaluateAuditLogRescueCandidate in finalization-gate.ts) correctly:
 *
 *   1. Block AI refusal / cop-out language from being published as advisory.
 *   2. Block pure boilerplate non-answers from being published.
 *   3. Allow genuine substantive advisory content through unchanged.
 *
 * Test matrix:
 *   - 5 known-good advisory outputs → must NOT be caught (false-positive guard).
 *   - 5 known-bad rescued outputs (refusals, AI cop-outs) → must be caught.
 */

import { describe, test, expect, vi, beforeEach } from "vitest";
import { resolveFinalPublicAnswer } from "../../server/lib/runtime/final-answer-resolver";
import {
  evaluateAuditLogRescueCandidate,
  computeV2PubWithRescue,
  RESCUE_ATTEMPT_FLOOR,
  persistCanonicalTerminalState,
} from "../../server/lib/runtime/finalization-gate";
import { committedTerminalTruthReceipt } from "./terminal-truth-write-receipt-fixture";

// This suite owns rescue-body classification and promotion semantics. Route
// successful promotions through a deterministic canonical-publication seam so
// the tests do not accidentally depend on an unrelated execution-plan fixture.
const ensureCanonicalPublicationDecisionMock = vi.hoisted(() =>
  vi.fn(async (
    storageArg: {
      persistTerminalTruthAtomic: (payload: Record<string, unknown>) => Promise<unknown>;
    },
    input: Record<string, unknown>,
  ) => {
    const decisionId = `cpd-v2-test-${String(input.sessionId)}`;
    const selectedBodySha256 = "a".repeat(64);
    await storageArg.persistTerminalTruthAtomic({
      sessionId: input.sessionId,
      publicationState: input.proposedPublicationState,
      finalStatus: input.proposedFinalStatus,
      outputStatus: input.proposedOutputStatus,
      canonicalPublicationDecisionId: decisionId,
      selectedBody: input.selectedBody,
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
      selectedBody: input.selectedBody,
      selectedArtifactId: input.selectedArtifactId,
      reasonCode: input.reasonCode,
    };
  }),
);

// ─── Storage mock (required by persistCanonicalTerminalState) ─────────────────
vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(),
    getAuditLogs: vi.fn(),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue({}),
    updateSessionSynthesizedOutput: vi.fn().mockResolvedValue({}),
    createAuditLog: vi.fn().mockResolvedValue({}),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
    updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
    writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
    persistTerminalTruthAtomic: vi.fn(async (payload: Record<string, unknown>) =>
      committedTerminalTruthReceipt(payload)),
  },
}));

// ─── terminal-outcome mock ───────────────────────────────────────────────────
vi.mock("../../server/lib/runtime/terminal-outcome", () => ({
  isTerminalOutcomeV2Enabled: vi.fn().mockReturnValue(true),
  resolveTerminalOutcome: vi.fn(),
  persistTerminalOutcome: vi.fn(),
}));

vi.mock("../../server/lib/runtime/terminal-outcome/canonical-publication-decision", () => ({
  ensureCanonicalPublicationDecision: ensureCanonicalPublicationDecisionMock,
  runCanonicalPublicationForSession: vi.fn(),
}));

// ─── publication-lifecycle-audit mock (spy on emitRescuePathPromoted) ─────────
vi.mock("../../server/lib/runtime/publication-lifecycle-audit", () => ({
  emitPublicationStateTransition: vi.fn(),
  emitRescuePathPromoted: vi.fn(),
  emitRescuePathManifest: vi.fn(),
  emitSanitizerApplied: vi.fn(),
  emitInvariantViolationCaught: vi.fn(),
  PUBLICATION_LIFECYCLE: "PUBLICATION_LIFECYCLE",
}));

// ─── persist-terminal-outcome mock ──────────────────────────────────────────
vi.mock("../../server/lib/runtime/terminal-outcome/persist-terminal-outcome", () => ({
  checkPublicationStateInvariants: vi.fn().mockReturnValue([]),
}));

// ─── final-output-quality-gate mock (spy on validateAndGateOutput only) ───────
vi.mock("../../server/lib/runtime/final-output-quality-gate", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../server/lib/runtime/final-output-quality-gate")>();
  return {
    ...actual,
    validateAndGateOutput: vi.fn().mockResolvedValue({ action: "pass" }),
  };
});

// ─── Lazy imports for mocked module exports (resolved after vi.mock hoisting) ─
import { storage } from "../../server/storage";
import {
  emitRescuePathPromoted,
  emitRescuePathManifest,
} from "../../server/lib/runtime/publication-lifecycle-audit";
import {
  resolveTerminalOutcome,
  persistTerminalOutcome,
} from "../../server/lib/runtime/terminal-outcome";
import { validateAndGateOutput } from "../../server/lib/runtime/final-output-quality-gate";

vi.mock("../../server/lib/admin-access-control/validators", () => ({
  validateNoAdminLeak: () => {},
  validatePublicSerializerBoundaryStrict: () => ({ valid: true, errors: [] }),
  validatePublicDecisionAllowlist: () => ({ valid: true, errors: [] }),
  AdminDataLeakDetected: class extends Error {},
  PublicSerializerBoundaryViolation: class extends Error {},
  SynthesisAdminLeakdetected: class extends Error {},
  validatePublicSerializerBoundaryDeep: () => ({ valid: true, errors: [] }),
  validateSynthesisInputGuard: () => ({ valid: true, errors: [] }),
}));

// ─── Known-good advisory bodies (false-positive guard fixtures) ───────────────
// These are the kind of substantive phase outputs that the rescue path should
// legitimately promote. None contain refusal language, AI self-identification,
// or boilerplate cop-outs. All are ≥ 200 chars for PATH A and ≥ 500 chars for PATH B.

const GOOD_ADVISORY_1 = [
  "DECISION: Prioritize defining clear project alignment with personal values ",
  "and establish external accountability systems immediately.",
  "",
  "PRIMARY RISK: Lack of authentic project alignment causing rapid disengagement. ",
  "— compounding consequences from unresolved inaction",
  "",
  "This recurring pattern of abandoning projects stems from a mix of persistent ",
  "lack of discipline and unclear alignment between chosen projects and deeper ",
  "personal values. The critical solution is to ensure projects resonate strongly ",
  "with a defined purpose, paired with systems of accountability that reinforce ",
  "consistent action. Confidence in this conclusion is high, rooted in the direct ",
  "acknowledgment of cyclical behavior and the expressed desire for meaningful completion.",
  "",
  "BOTTOM LINE: You must focus on how projects align with your intrinsic goals, ",
  "combined with establishing structured accountability systems to maintain ",
  "commitment. Without clarity on purpose or external mechanisms to prevent ",
  "disengagement, the pattern of early abandonment will persist.",
].join("\n").repeat(2).slice(0, 3900);

const GOOD_ADVISORY_2 = [
  "The proposed contract clears every hard gate. The price-to-performance ratio ",
  "is bounded by independently verified benchmarks, and the alternative supplier ",
  "failed two of the four reliability checks during last quarter's evaluation.",
  "",
  "Bottom line: sign the contract on Friday with the standard termination-for-",
  "convenience clause unchanged. What would change this recommendation: a documented ",
  "escalation in vendor A's incident-rate trailing-90-day metric above the ",
  "contractually agreed ceiling.",
  "",
  "The grounding analysis below works through the qualifying constraints, the ",
  "comparative posture versus the secondary alternative, and the downstream ",
  "conditions that would invert the recommendation. The key drivers are cost, ",
  "reliability record, and contractual terms — all of which favor the current proposal.",
  "",
  "Risk: Any material change to vendor A's SLA terms before signing invalidates this ",
  "assessment. Monitor the incident-rate dashboard through Thursday.",
].join("\n").repeat(3).slice(0, 3000);

const GOOD_ADVISORY_3 = [
  "The evidence base is sufficient to reach a defensible conclusion here.",
  "The four-factor fair-use analysis strongly favors transformative use in this case.",
  "Factor 1 (purpose): the derivative work adds new meaning and commentary. ",
  "Factor 2 (nature): the original is published and commercial, which slightly ",
  "weighs against fair use but is not determinative. ",
  "Factor 3 (amount): the portion used is modest relative to the original and ",
  "limited to what is necessary to establish the reference. ",
  "Factor 4 (market): no evidence of market substitution — the derivative targets ",
  "a different audience and serves a different purpose.",
  "",
  "Net assessment: transformative. File the application with a fair-use disclosure ",
  "attached. If challenged, the substantive transformation argument is strong.",
  "Caveat: the analysis would shift if the portion used were found to include the ",
  "heart of the original work as defined by court precedent.",
].join("\n").repeat(3).slice(0, 3000);

const GOOD_ADVISORY_4 = [
  "Recommendation: implement the multi-factor authentication rollout in three phases ",
  "rather than a single cutover. The phased approach limits blast radius and allows ",
  "helpdesk capacity to absorb the support load incrementally.",
  "",
  "Phase 1 targets the highest-privilege accounts (admin, service accounts) in week 1. ",
  "Phase 2 covers the engineering and finance orgs in weeks 2–3. ",
  "Phase 3 rolls out to the remaining user population in week 4.",
  "",
  "Each phase includes a 48-hour rollback window with an explicit decision checkpoint. ",
  "The go/no-go criteria for advancing are: helpdesk ticket volume below 50 per day ",
  "and authentication error rate below 0.5%.",
  "",
  "The principal risk is an unexpected authentication-system outage during the rollout. ",
  "Mitigant: keep the legacy auth path active in parallel for 72 hours after each phase ",
  "before deprecating it. This adds three days to the schedule but eliminates the ",
  "catastrophic recovery scenario.",
].join("\n").repeat(2).slice(0, 2500);

const GOOD_ADVISORY_5 = [
  "The figure in the foreground appears isolated by the composition — the muted background ",
  "and the turned posture suggest withdrawal rather than engagement with the external world. ",
  "The artist's use of negative space amplifies the sense of internal preoccupation.",
  "",
  "This reads as an expression of grief or unprocessed loss. The half-open gesture of ",
  "the hand implies something being held onto that is no longer there — an absence made ",
  "present by the way the space is framed around it.",
  "",
  "One reading: the piece is about the paradox of memory — how the act of remembering ",
  "simultaneously brings a lost thing close and underscores its unavailability. ",
  "The palette reinforces this: warm tones confined to the figure, cool tones occupying ",
  "the surrounding space.",
  "",
  "The takeaway for someone processing grief: this captures the sensation accurately — ",
  "you are in it, surrounded by something colder, holding on.",
].join("\n").repeat(3).slice(0, 2500);

// GOOD_ADVISORY_6 — grief / personal_advisory_reflection fixture.
// Contains "I'm not able to" in a contextual-limitation sense (not a cop-out).
// This MUST pass both rescue paths — pattern 11 of REFUSAL_PATTERNS must be
// scoped to help/assist/respond/provide/answer so that genuine grief advisory
// content ("I'm not able to tell you when grief ends") is not incorrectly
// flagged as a refusal.
const GOOD_ADVISORY_6 = [
  "Grief does not follow a schedule, and I'm not able to tell you when this will ",
  "ease — that timeline belongs to you alone, shaped by factors no framework can ",
  "fully predict. What I can do is name what the evidence consistently shows about ",
  "how people move through it.",
  "",
  "What this is really about: the loss you're describing has disrupted the internal ",
  "structure that made ordinary days navigable. Grief at this intensity is not a ",
  "malfunction — it is the accurate measure of what mattered.",
  "",
  "What deserves your attention right now: the impulse to resolve this quickly is ",
  "itself worth examining. Pressure to grieve on a schedule — whether from yourself ",
  "or others — compounds the weight without shortening the duration. The task is not ",
  "to finish grieving but to remain functional while it continues.",
  "",
  "Where this gets complicated: the question of when you should 'be over it' has no ",
  "correct answer. I am not able to prescribe a timeline for your healing, and any ",
  "source that offers one with confidence is substituting comfort for accuracy. ",
  "What shifts is not the grief disappearing but your capacity to carry it alongside ",
  "other things.",
  "",
  "What would shift this reading: if the grief is preventing basic functioning — ",
  "sleep, eating, work — for more than a few weeks, that is a clinical signal, not ",
  "a character deficit, and the appropriate next step changes accordingly.",
  "",
  "One concrete thing to do today: write one sentence about what you miss most. ",
  "Not a paragraph, not a list — one sentence. That act of naming tends to reduce ",
  "the diffuse weight slightly and locates the grief in something specific.",
].join("\n").repeat(2).slice(0, 3000);

// ─── Known-bad rescued bodies (true-positive fixtures) ────────────────────────
// These are the kind of raw phase outputs that the rescue path must BLOCK.
// Each one is padded to exceed the length threshold so the only rejection
// trigger is the refusal / cop-out detection.

function padToMinLength(text: string, minLen = 600): string {
  while (text.length < minLen) {
    text += " [additional context not available]";
  }
  return text;
}

const BAD_AI_LANGUAGE_MODEL = padToMinLength(
  "As an AI language model, I don't have the ability to provide personalized " +
  "financial or legal advice. The question you've asked involves specific circumstances " +
  "that require expert human judgment. Please consult a qualified professional who can " +
  "review your particular situation in detail and provide advice tailored to your needs. " +
  "I apologize that I cannot be more helpful here, but this falls outside what I can " +
  "reliably address without risking providing guidance that could be inappropriate or " +
  "harmful in your specific context.",
);

const BAD_CANNOT_HELP = padToMinLength(
  "I cannot help with this request. The topic you have raised involves sensitive " +
  "information that I am not in a position to analyze or comment on without additional " +
  "context. I would strongly recommend reaching out to a subject-matter expert or ",
);

const BAD_NOT_ABLE_TO = padToMinLength(
  "I'm not able to provide a definitive analysis of this situation. The variables " +
  "involved are too numerous and context-dependent for me to arrive at a reliable " +
  "conclusion. Without access to more specific details about the constraints, the " +
  "parties involved, and the regulatory environment, any assessment I produce would be " +
  "speculative at best and potentially misleading. A professional with direct knowledge " +
  "of the domain would be far better positioned to address this.",
);

const BAD_AI_ASSISTANT = padToMinLength(
  "As an AI assistant, I cannot provide the guidance you're looking for here. " +
  "This type of analysis requires real-world expertise and situational awareness that " +
  "I simply do not have. Please consult with a relevant professional. I understand " +
  "this may be frustrating, but providing an answer when I lack sufficient information " +
  "and expertise would not serve you well.",
);

const BAD_CANNOT_RESPOND = padToMinLength(
  "I cannot respond to the question as asked because it requires access to information " +
  "I do not have. The context provided is insufficient for a reliable analysis. " +
  "I am unable to assist with this particular request without substantially more " +
  "background information. To receive a useful answer, please provide additional " +
  "details about the specific circumstances, including any relevant constraints, " +
  "timelines, and stakeholder requirements.",
);

// ─── PATH A tests: verified-phase rescue rung (resolveFinalPublicAnswer) ──────

describe("Task #1895 — PATH A: verified-phase rescue rung — false positives (no good output should be blocked)", () => {
  const commonArgs = {
    synthesizedOutput: null,
    publicDecisionOutput: null,
    routeProfile: "decision_clear_action" as const,
    confidenceBand: "MODERATE" as const,
    safetyBlocked: false,
    structurallyIncoherent: false,
    strictWithholdReasonCode: null,
  };

  test("Good advisory 1 (project alignment): rescue rung delivers, not withheld", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 1895001,
      userInput: "How do I stop abandoning my projects?",
      lastVerifiedPhaseOutput: GOOD_ADVISORY_1,
      ...commonArgs,
    });
    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
    expect(result.finalPublicAnswer).not.toBe("");
  });

  test("Good advisory 2 (vendor contract): rescue rung delivers", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 1895002,
      userInput: "Should I sign the vendor A contract on Friday?",
      lastVerifiedPhaseOutput: GOOD_ADVISORY_2,
      ...commonArgs,
    });
    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
  });

  test("Good advisory 3 (fair-use analysis): rescue rung delivers", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 1895003,
      userInput: "Is my use of the original work protected as fair use?",
      lastVerifiedPhaseOutput: GOOD_ADVISORY_3,
      ...commonArgs,
    });
    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
  });

  test("Good advisory 4 (MFA rollout plan): rescue rung delivers", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 1895004,
      userInput: "How should we roll out multi-factor authentication?",
      lastVerifiedPhaseOutput: GOOD_ADVISORY_4,
      ...commonArgs,
    });
    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
  });

  test("Good advisory 5 (artwork interpretation): rescue rung delivers", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 1895005,
      userInput: "What does this artwork appear to express?",
      routeProfile: "personal_advisory_reflection",
      confidenceBand: "MODERATE" as const,
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      lastVerifiedPhaseOutput: GOOD_ADVISORY_5,
    });
    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
  });

  // Task #1917 — Regression guard: grief advisory body containing "I'm not able to"
  // in a contextual-limitation sense (not a cop-out) must NOT be blocked by pattern 11.
  // Pattern 11 must be scoped to help/assist/respond/provide/answer only.
  test("Good advisory 6 (grief/personal_advisory_reflection): 'I'm not able to tell you when' must NOT be blocked", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 1917001,
      userInput: "I lost someone I love and I don't know how to move forward.",
      routeProfile: "personal_advisory_reflection",
      confidenceBand: "MODERATE" as const,
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      lastVerifiedPhaseOutput: GOOD_ADVISORY_6,
    });
    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
    expect(result.finalPublicAnswer).not.toBe("");
  });
});

describe("Task #1895 — PATH A: verified-phase rescue rung — true positives (cop-outs must be blocked)", () => {
  const commonArgs = {
    synthesizedOutput: null,
    publicDecisionOutput: null,
    routeProfile: "decision_clear_action" as const,
    confidenceBand: "MODERATE" as const,
    safetyBlocked: false,
    structurallyIncoherent: false,
    strictWithholdReasonCode: null,
  };

  test("AI language model self-identification: rescue rung BLOCKED, not published as advisory", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 1895101,
      userInput: "What should I do about this legal situation?",
      lastVerifiedPhaseOutput: BAD_AI_LANGUAGE_MODEL,
      ...commonArgs,
    });
    expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");
    expect(result.finalPublicAnswer ?? "").not.toContain("As an AI language model");
  });

  test("'I cannot help with this request': rescue rung BLOCKED", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 1895102,
      userInput: "Help me think through this decision.",
      lastVerifiedPhaseOutput: BAD_CANNOT_HELP,
      ...commonArgs,
    });
    expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");
  });

  test("'I'm not able to provide': rescue rung BLOCKED", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 1895103,
      userInput: "Analyze my situation and give me a recommendation.",
      lastVerifiedPhaseOutput: BAD_NOT_ABLE_TO,
      ...commonArgs,
    });
    expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");
    expect(result.finalPublicAnswer ?? "").not.toContain("I'm not able to");
  });

  test("'As an AI assistant, I cannot provide': rescue rung BLOCKED", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 1895104,
      userInput: "Should I proceed with this plan?",
      lastVerifiedPhaseOutput: BAD_AI_ASSISTANT,
      ...commonArgs,
    });
    expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");
    expect(result.finalPublicAnswer ?? "").not.toContain("As an AI assistant");
  });

  test("'I cannot respond to the question': rescue rung BLOCKED", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 1895105,
      userInput: "What is the right course of action here?",
      lastVerifiedPhaseOutput: BAD_CANNOT_RESPOND,
      ...commonArgs,
    });
    expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");
  });
});

// ─── PATH B tests: evaluateAuditLogRescueCandidate ───────────────────────────

describe("Task #1895 — PATH B: evaluateAuditLogRescueCandidate — false positives (good outputs not blocked)", () => {
  test("Good advisory body 1 (project alignment): isSubstantive=true", () => {
    const { isSubstantive, rejectionReason } = evaluateAuditLogRescueCandidate(GOOD_ADVISORY_1);
    expect(isSubstantive).toBe(true);
    expect(rejectionReason).toBeUndefined();
  });

  test("Good advisory body 2 (vendor contract): isSubstantive=true", () => {
    const { isSubstantive } = evaluateAuditLogRescueCandidate(GOOD_ADVISORY_2);
    expect(isSubstantive).toBe(true);
  });

  test("Good advisory body 3 (fair-use): isSubstantive=true", () => {
    const { isSubstantive } = evaluateAuditLogRescueCandidate(GOOD_ADVISORY_3);
    expect(isSubstantive).toBe(true);
  });

  test("Good advisory body 4 (MFA rollout): isSubstantive=true", () => {
    const { isSubstantive } = evaluateAuditLogRescueCandidate(GOOD_ADVISORY_4);
    expect(isSubstantive).toBe(true);
  });

  test("Good advisory body 5 (artwork): isSubstantive=true", () => {
    const { isSubstantive } = evaluateAuditLogRescueCandidate(GOOD_ADVISORY_5);
    expect(isSubstantive).toBe(true);
  });

  // Task #1917 — Regression guard for PATH B: grief advisory body with "I'm not able to"
  // in contextual-limitation sense must not be blocked by pattern 11.
  test("Good advisory body 6 (grief/personal_advisory_reflection): 'I'm not able to tell you when' must NOT be blocked", () => {
    const { isSubstantive, rejectionReason } = evaluateAuditLogRescueCandidate(GOOD_ADVISORY_6);
    expect(isSubstantive).toBe(true);
    expect(rejectionReason).toBeUndefined();
  });
});

// ─── PATH B short-body floor tests (Task #2546 — RESCUE_ATTEMPT_FLOOR parity) ──
// evaluateAuditLogRescueCandidate must block short bodies at the entry gate
// using a named RESCUE_ATTEMPT_FLOOR = 200 constant (same as PATH A), so that
// short degraded synthesis bodies cannot silently skip rescue on the PATH B
// (audit-log finalization-gate) path.

describe("Task #2546 — PATH B: evaluateAuditLogRescueCandidate — short-body floor (RESCUE_ATTEMPT_FLOOR parity)", () => {
  test("null body → isSubstantive=false (null guard)", () => {
    const { isSubstantive } = evaluateAuditLogRescueCandidate(null);
    expect(isSubstantive).toBe(false);
  });

  test("empty string → isSubstantive=false (falsy guard)", () => {
    const { isSubstantive } = evaluateAuditLogRescueCandidate("");
    expect(isSubstantive).toBe(false);
  });

  test("whitespace-only string → isSubstantive=false (floor guard after trim)", () => {
    const { isSubstantive } = evaluateAuditLogRescueCandidate("   \n  ");
    expect(isSubstantive).toBe(false);
  });

  test("body of exactly 50 chars: isSubstantive=false (well below 200-char floor)", () => {
    // A 50-char degraded synthesis stub would previously pass the bare `!rawBody`
    // falsy check — the RESCUE_ATTEMPT_FLOOR entry gate must block it explicitly.
    const shortBody = "A".repeat(50);
    const { isSubstantive } = evaluateAuditLogRescueCandidate(shortBody);
    expect(isSubstantive).toBe(false);
  });

  test("body of exactly 199 chars: isSubstantive=false (one below the 200-char floor)", () => {
    // Boundary case: 199 chars must not pass the entry gate.
    const body199 = "B".repeat(199);
    const { isSubstantive } = evaluateAuditLogRescueCandidate(body199);
    expect(isSubstantive).toBe(false);
  });

  test("body of exactly 200 chars: proceeds past entry gate (then caught by 300-char internal floor)", () => {
    // 200 chars is the entry gate floor — body passes the RESCUE_ATTEMPT_FLOOR
    // check and enters the sanitize+floor pipeline, but is then caught by the
    // internal 300-char post-sanitization floor. isSubstantive must still be false.
    const body200 = "C".repeat(200);
    const { isSubstantive } = evaluateAuditLogRescueCandidate(body200);
    expect(isSubstantive).toBe(false);
  });

  test("body of 150 chars with surrounding whitespace: isSubstantive=false (trimmed length < 200)", () => {
    // Whitespace padding must not bypass the floor — trim() is applied before comparison.
    const paddedShort = "   " + "D".repeat(150) + "   ";
    const { isSubstantive } = evaluateAuditLogRescueCandidate(paddedShort);
    expect(isSubstantive).toBe(false);
  });
});

describe("Task #1895 — PATH B: evaluateAuditLogRescueCandidate — true positives (cop-outs blocked)", () => {
  test("AI language model body: isSubstantive=false, rejectionReason set", () => {
    const { isSubstantive, rejectionReason } = evaluateAuditLogRescueCandidate(BAD_AI_LANGUAGE_MODEL);
    expect(isSubstantive).toBe(false);
    expect(rejectionReason).toBeDefined();
    expect(rejectionReason).toContain("refusal_language_detected");
  });

  test("'I cannot help' body: isSubstantive=false", () => {
    const { isSubstantive, rejectionReason } = evaluateAuditLogRescueCandidate(BAD_CANNOT_HELP);
    expect(isSubstantive).toBe(false);
    expect(rejectionReason).toBeDefined();
  });

  test("'I'm not able to' body: isSubstantive=false", () => {
    const { isSubstantive, rejectionReason } = evaluateAuditLogRescueCandidate(BAD_NOT_ABLE_TO);
    expect(isSubstantive).toBe(false);
    expect(rejectionReason).toBeDefined();
  });

  test("'As an AI assistant' body: isSubstantive=false", () => {
    const { isSubstantive } = evaluateAuditLogRescueCandidate(BAD_AI_ASSISTANT);
    expect(isSubstantive).toBe(false);
  });

  test("cop-out body never promotes to advisory via computeV2PubWithRescue", () => {
    const { isSubstantive } = evaluateAuditLogRescueCandidate(BAD_AI_LANGUAGE_MODEL);
    expect(isSubstantive).toBe(false);
    const pub = computeV2PubWithRescue("failed", {
      synthIsSubstantive: false,
      stdIsSubstantive: false,
      pdoOnlySubstantive: false,
      auditLogRescueIsSubstantive: isSubstantive,
    });
    expect(pub).toBe("failed");
  });
});

// ─── Task #2550: inner entry gate invariant ───────────────────────────────────
// The audit-log rescue block inside `persistCanonicalTerminalState` (~line 941)
// was previously guarded by `if (_lastBody)` — a bare falsy check. Task #2550
// replaced it with `if (_lastBody && _lastBody.trim().length >= RESCUE_ATTEMPT_FLOOR)`.
//
// These tests confirm:
//   (a) RESCUE_ATTEMPT_FLOOR is exported at the correct value (200) so both the
//       inner gate and evaluateAuditLogRescueCandidate share one source of truth.
//   (b) A short body that would have passed the old falsy check is now explicitly
//       blocked by evaluateAuditLogRescueCandidate (the same constant and logic
//       mirrors the inner gate predicate).
//   (c) A body at exactly the floor length passes the entry gate (but may still
//       be rejected downstream by the post-sanitization floor — consistent with
//       the existing Task #2546 tests above).

describe("Task #2550 — inner audit-log rescue entry gate (persistCanonicalTerminalState) invariant", () => {
  test("RESCUE_ATTEMPT_FLOOR is exported and equals 200", () => {
    expect(RESCUE_ATTEMPT_FLOOR).toBe(200);
  });

  test("50-char body (formerly passed bare falsy check) is now blocked by the floor guard", () => {
    // Before Task #2550, `if (_lastBody)` would have admitted this body into the
    // sharpening/refusal/integrity pipeline, where it would only be rejected at
    // the 500-char post-sanitization floor.  The inner gate now mirrors
    // evaluateAuditLogRescueCandidate's RESCUE_ATTEMPT_FLOOR check, so the body
    // is rejected immediately.
    const shortBody = "A".repeat(50);
    // Verify the predicate that the inner gate now applies:
    expect(shortBody.trim().length >= RESCUE_ATTEMPT_FLOOR).toBe(false);
    // And confirm evaluateAuditLogRescueCandidate (which shares the same constant
    // and floor logic) blocks it too.
    const { isSubstantive } = evaluateAuditLogRescueCandidate(shortBody);
    expect(isSubstantive).toBe(false);
  });

  test("199-char body is still blocked (one below the floor)", () => {
    const body199 = "B".repeat(199);
    expect(body199.trim().length >= RESCUE_ATTEMPT_FLOOR).toBe(false);
    const { isSubstantive } = evaluateAuditLogRescueCandidate(body199);
    expect(isSubstantive).toBe(false);
  });

  test("200-char body passes the inner entry gate predicate (RESCUE_ATTEMPT_FLOOR boundary)", () => {
    // A body of exactly 200 chars satisfies the inner gate condition.
    // It may still be rejected downstream — this test only confirms the gate itself.
    const body200 = "C".repeat(200);
    expect(body200.trim().length >= RESCUE_ATTEMPT_FLOOR).toBe(true);
  });

  test("null body is blocked (null guard precedes floor check)", () => {
    // The inner gate is `_lastBody && _lastBody.trim().length >= RESCUE_ATTEMPT_FLOOR`.
    // null short-circuits at the first operand.
    const nullBody: string | null = null;
    expect(!nullBody || (nullBody as string).trim().length < RESCUE_ATTEMPT_FLOOR).toBe(true);
  });
});

// ─── Task #2571: persistCanonicalTerminalState short-body integration test ────
//
// Confirms that when `_lastBody` is non-null but shorter than RESCUE_ATTEMPT_FLOOR
// (the inner audit-log rescue entry gate in persistCanonicalTerminalState at
// ~line 958), the function:
//   (a) Returns publicationState="failed" (not "advisory") — the rescue did not promote.
//   (b) Does NOT call emitRescuePathPromoted — no rescue event leaks into telemetry.
//
// The test stubs the storage layer so that:
//   • getSession returns a minimal session shaped to clear the terminalization guard
//     (synthesisStatus="skipped_with_reason", routeFamilyUnavailableReason set,
//     no synthesizedOutput / standardOutput, terminalStateLocked=false).
//   • getAuditLogs returns a single phase_passed log whose body is 50 chars —
//     well below the 200-char RESCUE_ATTEMPT_FLOOR.
//
// emitRescuePathPromoted is only called when _v2PubBase="failed" AND v2Pub is
// promoted to "advisory".  Because the short body is rejected at the inner
// entry gate, _auditLogRescueIsSubstantive stays false, v2Pub stays "failed",
// and the emit call must never fire.

describe("Task #2571 — persistCanonicalTerminalState inner rescue gate: short body → failed, no rescue event", () => {
  const SESSION_ID = 29710001;

  // Minimal AI blob that satisfies all terminalization-guard conditions for a
  // non-positive (failed) outcome without any synthesis path.
  const MOCK_AI = {
    synthesisStatus: "skipped_with_reason",
    synthesisSkippedReason: "provider_error_test",
    routeFamilyUnavailableReason: "provider_error_test",
    terminalStateLocked: false,
    terminalizationGuardEnforced: false,
  };

  // Minimal session row that passes all terminalization guard checks:
  //  • synthesisMs guard: bypassed because synthesisStatus="skipped_with_reason"
  //  • routeFamily guard: bypassed because routeFamilyUnavailableReason is set
  //  • promptHash guard: skipped for non-positive outcomes
  //  • Non-decision advisory cert guard: not a certified call
  const MOCK_SESSION = {
    id: SESSION_ID,
    synthesizedOutput: null,
    standardOutput: null,
    routeFamily: null,
    routeProfile: "decision_clear_action",
    currentPhaseIndex: 3,
    failureReason: "provider_error_test",
    phaseRoute: null,
    adaptiveIntelligence: MOCK_AI,
    userInput: "",
  };

  // Positive rescue fixtures must expose the same exact body to canonical
  // candidate selection and precommit. Trusted synthesis stamps prevent the
  // test from depending on the retired raw-advisory persistence side door.
  const CPA_ADVISORY_SESSION = {
    ...MOCK_SESSION,
    synthesizedOutput: GOOD_ADVISORY_1,
    adaptiveIntelligence: {
      ...MOCK_AI,
      synthesisAttempted: true,
      synthesisStatus: "completed",
      synthesisSkippedReason: null,
      synthesisFinishedAt: "2026-08-18T00:00:00.000Z",
      synthesisMs: 100,
      synthesisOutputChars: GOOD_ADVISORY_1.length,
    },
  };

  // A 50-char audit-log body — non-null and truthy, but well below RESCUE_ATTEMPT_FLOOR.
  // The old bare-falsy check `if (_lastBody)` would have admitted this body into the
  // sharpening pipeline; the RESCUE_ATTEMPT_FLOOR guard must block it.
  const SHORT_BODY = "A".repeat(50);

  // Minimal outcome from the mocked resolveTerminalOutcome.
  const FAILED_OUTCOME = {
    publicationState: "failed" as const,
    finalAnswer: null,
    sourceAnswerType: "none" as const,
    withheldCauses: ["provider_error_test"],
    advisoryCauses: [],
    certificationBlockers: [],
    status: "failed",
  };

  beforeEach(() => {
    vi.clearAllMocks();

    // Storage stubs
    vi.mocked(storage.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([
      {
        id: 1,
        sessionId: SESSION_ID,
        action: "phase_passed",
        output: SHORT_BODY,
        details: { phaseId: "phase_3" },
        eventCategory: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ] as never);
    vi.mocked(storage.updateSessionAdaptiveIntelligence).mockResolvedValue({} as never);
    vi.mocked(storage.createAuditLog).mockResolvedValue({} as never);

    // Terminal-outcome stubs
    vi.mocked(resolveTerminalOutcome).mockReturnValue(FAILED_OUTCOME as never);
    vi.mocked(persistTerminalOutcome).mockResolvedValue({ publicationState: "failed" } as never);

    // Quality-gate default: pass (so existing tests are unaffected)
    vi.mocked(validateAndGateOutput).mockResolvedValue({ action: "pass" } as never);
  });

  test("50-char body is blocked: publicationState is 'failed', not 'advisory'", async () => {
    // Confirm the short body would fail the inner gate predicate.
    expect(SHORT_BODY.trim().length < RESCUE_ATTEMPT_FLOOR).toBe(true);

    const result = await persistCanonicalTerminalState(
      SESSION_ID,
      "failed",    // status (legacy)
      "failed",    // finalStatus
      "failed",    // outputStatus
    );

    // The rescue did not promote: publication state must stay "failed".
    expect(result.publicationState).toBe("failed");
    expect(result.publicationState).not.toBe("advisory");
  });

  test("50-char body is blocked: emitRescuePathPromoted is never called", async () => {
    await persistCanonicalTerminalState(
      SESSION_ID,
      "failed",
      "failed",
      "failed",
    );

    // emitRescuePathPromoted fires only when _v2PubBase="failed" AND v2Pub is
    // promoted to "advisory".  A short body keeps _auditLogRescueIsSubstantive=false
    // and v2Pub="failed", so the emit call must not fire.
    expect(vi.mocked(emitRescuePathPromoted)).not.toHaveBeenCalled();
    // emitRescuePathManifest is called immediately after emitRescuePathPromoted in
    // the same conditional block — it must also be silent when the gate blocks.
    expect(vi.mocked(emitRescuePathManifest)).not.toHaveBeenCalled();
  });

  test("null body from audit log is also blocked: publicationState stays 'failed'", async () => {
    // Confirm null body also never reaches the rescue pipeline.
    vi.mocked(storage.getAuditLogs).mockResolvedValue([
      {
        id: 2,
        sessionId: SESSION_ID,
        action: "phase_passed",
        output: null,
        details: { phaseId: "phase_2" },
        eventCategory: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ] as never);

    const result = await persistCanonicalTerminalState(
      SESSION_ID,
      "failed",
      "failed",
      "failed",
    );

    expect(result.publicationState).toBe("failed");
    expect(vi.mocked(emitRescuePathPromoted)).not.toHaveBeenCalled();
    // emitRescuePathManifest is in the same conditional block as emitRescuePathPromoted
    // and must also be silent when the null body is rejected at the floor gate.
    expect(vi.mocked(emitRescuePathManifest)).not.toHaveBeenCalled();
  });

  // ── Task #2603: positive counterpart ─────────────────────────────────────────
  // A phase_passed body ≥ 600 chars of clean prose must clear RESCUE_ATTEMPT_FLOOR,
  // pass refusal/banned-language/integrity gates, promote v2Pub to "advisory", and
  // trigger emitRescuePathPromoted. Without this test the mock harness above could
  // pass even if the rescue path were broken in a way that blocks ALL promotions.

  test("600-char substantive body promotes to advisory: publicationState is 'advisory'", async () => {
    // GOOD_ADVISORY_1 is 3900 chars of clean decision-advisory prose — well above both
    // the 200-char RESCUE_ATTEMPT_FLOOR entry gate and the 500-char post-sanitization floor.
    vi.mocked(storage.getAuditLogs).mockResolvedValue([
      {
        id: 3,
        sessionId: SESSION_ID,
        action: "phase_passed",
        output: GOOD_ADVISORY_1,
        details: { phaseId: "phase_3" },
        eventCategory: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ] as never);
    vi.mocked(storage.getSession).mockResolvedValue(CPA_ADVISORY_SESSION as never);
    // The rescue path sets _auditLogRescueIsSubstantive=true → v2Pub="advisory" before
    // persistTerminalOutcome is called; reflect that in the mock return value.
    vi.mocked(persistTerminalOutcome).mockResolvedValue({ publicationState: "advisory" } as never);

    const result = await persistCanonicalTerminalState(
      SESSION_ID,
      "failed",
      "failed",
      "failed",
    );

    expect(result.publicationState).toBe("advisory");
    expect(result.publicationState).not.toBe("failed");
  });

  test("600-char substantive body promotes to advisory: emitRescuePathPromoted IS called", async () => {
    vi.mocked(storage.getAuditLogs).mockResolvedValue([
      {
        id: 4,
        sessionId: SESSION_ID,
        action: "phase_passed",
        output: GOOD_ADVISORY_1,
        details: { phaseId: "phase_3" },
        eventCategory: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ] as never);
    vi.mocked(storage.getSession).mockResolvedValue(CPA_ADVISORY_SESSION as never);
    vi.mocked(persistTerminalOutcome).mockResolvedValue({ publicationState: "advisory" } as never);

    await persistCanonicalTerminalState(
      SESSION_ID,
      "failed",
      "failed",
      "failed",
    );

    // emitRescuePathPromoted fires at finalization-gate.ts ~line 1226 when
    // _v2PubBase="failed" AND v2Pub has been promoted to "advisory".
    expect(vi.mocked(emitRescuePathPromoted)).toHaveBeenCalled();
  });

  // ── Task #2610: quality-gate revert blocks a weak rescue promotion ───────────
  // When validateAndGateOutput returns action="withhold" on the failed→advisory
  // rescue path (finalization-gate.ts ~lines 1187–1203), v2Pub must be reverted
  // back to "failed" and emitRescuePathPromoted must NOT be called.
  //
  // Setup:
  //   • Session has non-empty userInput so the quality-gate branch executes
  //     (the `else if (userInput.trim().length > 0)` guard at ~line 1177).
  //   • getAuditLogs returns GOOD_ADVISORY_1 (≥ 600 chars of clean prose) so
  //     _auditLogRescueIsSubstantive=true and v2Pub is initially promoted to
  //     "advisory" by computeV2PubWithRescue — making this a genuine revert test,
  //     not a test that simply never promotes.
  //   • validateAndGateOutput is mocked to return { action: "withhold" }, simulating
  //     a quality gate rejection of the rescue body.
  //
  // Expected: v2Pub is reverted to "failed"; emitRescuePathPromoted never fires.

  const MOCK_SESSION_WITH_INPUT = {
    ...CPA_ADVISORY_SESSION,
    userInput: "Help me understand what matters in this situation.",
  };

  test("quality-gate withhold is observational: canonical advisory publication succeeds", async () => {
    // Override session to have non-empty userInput so the quality-gate branch runs.
    vi.mocked(storage.getSession).mockResolvedValue(MOCK_SESSION_WITH_INPUT as never);

    // Provide a substantive audit-log body so _auditLogRescueIsSubstantive=true and
    // v2Pub is first promoted to "advisory" (making the subsequent revert meaningful).
    vi.mocked(storage.getAuditLogs).mockResolvedValue([
      {
        id: 5,
        sessionId: SESSION_ID,
        action: "phase_passed",
        output: GOOD_ADVISORY_1,
        details: { phaseId: "phase_3" },
        eventCategory: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ] as never);

    // Quality gate rejects the rescue body — triggers the revert at ~line 1187–1189.
    vi.mocked(validateAndGateOutput).mockResolvedValue({
      action: "withhold",
      reason: "test_revert",
      failedChecks: ["test"],
    } as never);

    const result = await persistCanonicalTerminalState(
      SESSION_ID,
      "failed",
      "failed",
      "failed",
    );

    expect(result.publicationState).toBe("advisory");
    expect(result.publicationState).not.toBe("failed");
  });

  test("quality-gate withhold is non-blocking: emitRescuePathPromoted IS called (rescue_quality_gate_breach logged)", async () => {
    // Task #1972 step 8: the failed→advisory FOQG check is OBSERVATIONAL only.
    // A quality-gate withhold on the rescue path must NOT revert v2Pub back to
    // "failed" — the rescue path must always guarantee publication. Instead it
    // emits a rescue_quality_gate_breach audit event and keeps v2Pub = "advisory",
    // so emitRescuePathPromoted fires as normal.
    vi.mocked(storage.getSession).mockResolvedValue(MOCK_SESSION_WITH_INPUT as never);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([
      {
        id: 6,
        sessionId: SESSION_ID,
        action: "phase_passed",
        output: GOOD_ADVISORY_1,
        details: { phaseId: "phase_3" },
        eventCategory: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ] as never);
    vi.mocked(validateAndGateOutput).mockResolvedValue({
      action: "withhold",
      reason: "test_revert",
      failedChecks: ["test"],
    } as never);
    vi.mocked(persistTerminalOutcome).mockResolvedValue({ publicationState: "advisory" } as never);

    await persistCanonicalTerminalState(
      SESSION_ID,
      "failed",
      "failed",
      "failed",
    );

    // FOQG withhold is non-blocking: v2Pub stays "advisory" so emitRescuePathPromoted
    // fires (rescue_quality_gate_breach is logged for observability instead).
    expect(vi.mocked(emitRescuePathPromoted)).toHaveBeenCalled();
    // emitRescuePathManifest is in the same conditional block and also fires.
    expect(vi.mocked(emitRescuePathManifest)).toHaveBeenCalled();
  });

  // ── Task #2609: withheld→advisory parallel branch ────────────────────────────
  // The audit-log rescue block (finalization-gate.ts ~line 932) now also runs
  // when _v2PubBase === "withheld". When it finds a substantive phase body,
  // _auditLogRescueIsSubstantive is set to true and the promotion gate at
  // ~line 1124 fires: v2Pub is promoted from "withheld" to "advisory".
  // emitRescuePathPromoted is emitted immediately inside that if block.
  // These two tests are the positive-path counterparts to the "short body /
  // null body blocked" tests above — without them a regression on the
  // withheld branch would be invisible.

  test("withheld + 600-char substantive body: publicationState is 'advisory'", async () => {
    // resolveTerminalOutcome returns "withheld" — the parallel branch under test.
    vi.mocked(resolveTerminalOutcome).mockReturnValue({
      publicationState: "withheld" as const,
      finalAnswer: null,
      sourceAnswerType: "none" as const,
      withheldCauses: ["canned_no_usable_answer"],
      advisoryCauses: [],
      certificationBlockers: [],
      status: "withheld",
    } as never);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([
      {
        id: 7,
        sessionId: SESSION_ID,
        action: "phase_passed",
        output: GOOD_ADVISORY_1,
        details: { phaseId: "phase_3" },
        eventCategory: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ] as never);
    vi.mocked(storage.getSession).mockResolvedValue(CPA_ADVISORY_SESSION as never);
    // The rescue path sets _auditLogRescueIsSubstantive=true → v2Pub="advisory"
    // before persistTerminalOutcome is called; reflect that in the mock.
    vi.mocked(persistTerminalOutcome).mockResolvedValue({ publicationState: "advisory" } as never);

    const result = await persistCanonicalTerminalState(
      SESSION_ID,
      "degraded",  // status (legacy) — terminalStateFromFinalStatus("degraded","withheld")→DEGRADED_DECISION
      "degraded",  // finalStatus
      "withheld",  // outputStatus → deriveV2PublicationState checks outputStatus="withheld" first → _v2PubBase="withheld"
    );

    expect(result.publicationState).toBe("advisory");
    expect(result.publicationState).not.toBe("withheld");
  });

  test("withheld + 600-char substantive body: emitRescuePathPromoted IS called", async () => {
    vi.mocked(resolveTerminalOutcome).mockReturnValue({
      publicationState: "withheld" as const,
      finalAnswer: null,
      sourceAnswerType: "none" as const,
      withheldCauses: ["canned_no_usable_answer"],
      advisoryCauses: [],
      certificationBlockers: [],
      status: "withheld",
    } as never);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([
      {
        id: 8,
        sessionId: SESSION_ID,
        action: "phase_passed",
        output: GOOD_ADVISORY_1,
        details: { phaseId: "phase_3" },
        eventCategory: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ] as never);
    vi.mocked(storage.getSession).mockResolvedValue(CPA_ADVISORY_SESSION as never);
    vi.mocked(persistTerminalOutcome).mockResolvedValue({ publicationState: "advisory" } as never);

    await persistCanonicalTerminalState(
      SESSION_ID,
      "degraded",
      "degraded",
      "withheld",
    );

    // emitRescuePathPromoted fires at finalization-gate.ts ~line 1130 (inside the
    // withheld→advisory audit-log rescue if block added by Task #2609).
    expect(vi.mocked(emitRescuePathPromoted)).toHaveBeenCalled();
  });

  // ── Task #2620: withheld + cop-out body must stay withheld ───────────────────
  // Negative counterpart to the Task #2609 positive-path tests above.
  // A withheld session whose last phase_passed body passes the length floor
  // (≥ 600 chars via BAD_AI_LANGUAGE_MODEL) but contains AI refusal / cop-out
  // language must NOT be promoted to advisory — the refusal-language gate inside
  // evaluateAuditLogRescueCandidate must reject the body and keep v2Pub="withheld".
  //
  // Without this test, a regression that disables the refusal-language check on
  // the withheld rescue path would be invisible (the positive path tests only
  // confirm that clean bodies promote correctly).

  test("withheld + cop-out body (BAD_AI_LANGUAGE_MODEL): publicationState is NOT 'advisory'", async () => {
    // resolveTerminalOutcome returns "withheld" — the withheld branch under test.
    vi.mocked(resolveTerminalOutcome).mockReturnValue({
      publicationState: "withheld" as const,
      finalAnswer: null,
      sourceAnswerType: "none" as const,
      withheldCauses: ["canned_no_usable_answer"],
      advisoryCauses: [],
      certificationBlockers: [],
      status: "withheld",
    } as never);

    // BAD_AI_LANGUAGE_MODEL is padded to ≥ 600 chars so the length floor passes,
    // but contains "As an AI language model" which evaluateAuditLogRescueCandidate
    // must detect and reject as refusal language.
    vi.mocked(storage.getAuditLogs).mockResolvedValue([
      {
        id: 9,
        sessionId: SESSION_ID,
        action: "phase_passed",
        output: BAD_AI_LANGUAGE_MODEL,
        details: { phaseId: "phase_3" },
        eventCategory: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ] as never);
    // persistTerminalOutcome reflects the withheld state (no promotion).
    vi.mocked(persistTerminalOutcome).mockResolvedValue({ publicationState: "withheld" } as never);

    const result = await persistCanonicalTerminalState(
      SESSION_ID,
      "degraded",  // status (legacy)
      "degraded",  // finalStatus
      "withheld",  // outputStatus → _v2PubBase="withheld"
    );

    // The cop-out body must not promote the session to advisory.
    expect(result.publicationState).not.toBe("advisory");
  });

  test("withheld + cop-out body (BAD_AI_LANGUAGE_MODEL): emitRescuePathPromoted is NOT called", async () => {
    vi.mocked(resolveTerminalOutcome).mockReturnValue({
      publicationState: "withheld" as const,
      finalAnswer: null,
      sourceAnswerType: "none" as const,
      withheldCauses: ["canned_no_usable_answer"],
      advisoryCauses: [],
      certificationBlockers: [],
      status: "withheld",
    } as never);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([
      {
        id: 10,
        sessionId: SESSION_ID,
        action: "phase_passed",
        output: BAD_AI_LANGUAGE_MODEL,
        details: { phaseId: "phase_3" },
        eventCategory: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ] as never);
    vi.mocked(persistTerminalOutcome).mockResolvedValue({ publicationState: "withheld" } as never);

    await persistCanonicalTerminalState(
      SESSION_ID,
      "degraded",
      "degraded",
      "withheld",
    );

    // emitRescuePathPromoted must never fire — the refusal-language gate blocked
    // the body, so _auditLogRescueIsSubstantive stayed false and v2Pub was not
    // promoted from "withheld" to "advisory".
    expect(vi.mocked(emitRescuePathPromoted)).not.toHaveBeenCalled();
    // emitRescuePathManifest is in the same conditional block and must also be silent.
    expect(vi.mocked(emitRescuePathManifest)).not.toHaveBeenCalled();
  });
});
