/**
 * T004 — Regression tests for the car-02 publication-authority fix
 * (T001 fatal-vs-repairable classification, T002 retry preservation
 * invariant, T003 universal targeted retry + quantitative hint).
 *
 * car-02 root cause: heuristic style-quality failures (missing
 * regex-recognized phrases such as a hedge opener) were treated as
 * fatal, discarding a coherent answer and replacing it with a canned
 * STRUCTURAL_INCOHERENCE withhold. T003 fixed this by building a
 * defect-specific correction hint (`_buildUniversalGateFailureHint`)
 * and a quantitative-materiality directive (`_buildQuantitativeReasoningDirective`)
 * and prepending them to the Step2 retry prompt so the model can repair
 * the *specific* defect instead of the session being exhausted into a
 * withhold.
 *
 * This file covers:
 *   1. Pure-function coverage of every category branch in
 *      `_buildUniversalGateFailureHint` (exact return text, priority
 *      order, and the dimCheck structural-fallback branch).
 *   2. Pure-function coverage of `_buildQuantitativeReasoningDirective`
 *      firing/not-firing on the 2-signal materiality threshold.
 *   3. One end-to-end wiring test proving that when Step1's own two
 *      attempts both fail on a heuristic (directness) defect, the
 *      Step2 retry prompt actually contains the universal gate-failure
 *      hint text, and the session delivers the recovered, coherent
 *      answer rather than discarding it.
 *
 * Note: the resolver-layer car-02 regression (that
 * `resolveFinalPublicAnswer` delivers a "repairable" heuristic-fail
 * body instead of withholding with a canned STRUCTURAL_INCOHERENCE
 * message) is already covered by the T001 test added to
 * `tests/unit/publish-matrix-rule-3-and-5.test.ts` — not duplicated here.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Mocks — must be declared before any dynamic import of the module ────────
// (mirrors tests/telemetry/synthesis-concurrency.test.ts's mocking template)

vi.mock("../../server/lib/runtime/providers/openai", () => {
  const callOpenAI = vi.fn();
  return {
    callOpenAI,
    PROVIDER_DEFAULT_MODELS: { openai: "gpt-4o" },
    isTransientError: () => false,
    getErrStatusCode: () => null,
  };
});

vi.mock("../../server/lib/runtime/providers/anthropic", () => ({
  callAnthropic: vi.fn().mockResolvedValue({
    output: "",
    promptTokens: 0,
    completionTokens: 0,
    model: "claude-3-opus",
    finishReason: "stop",
  }),
}));

vi.mock("../../server/lib/runtime/providers", () => ({
  PROVIDER_DEFAULT_MODELS: { openai: "gpt-4o" },
  resolveServerApiKey: vi.fn().mockReturnValue("test-key"),
  isRetryableProviderError: vi.fn().mockReturnValue(false),
}));

vi.mock("../../server/lib/runtime/providers/model-defaults", () => ({
  OPENAI_MINI_MODEL: "gpt-4o-mini",
  OPENAI_DEFAULT_MODEL: "gpt-4o",
}));

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
  logRuntimeSpine: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/synthesis-progress", () => ({
  beginSynthesisStep: vi.fn(),
  completeSynthesisStep: vi.fn(),
  failSynthesisStep: vi.fn(),
  updateSynthesisStepProgress: vi.fn(),
}));

vi.mock("../../server/lib/runtime/concurrency-throttle", () => ({
  WorkloadClass: {
    SYNTHESIS: 1,
    REPAIR: 2,
    PHASE: 3,
    ENRICHMENT: 4,
    BACKGROUND: 5,
  },
  withConcurrencyThrottle: vi.fn().mockImplementation((fn: () => unknown) => fn()),
  // Task #2690 — provider-first dispatch calls acquireProviderSlot before withConcurrencyThrottle.
  acquireProviderSlot: vi.fn().mockResolvedValue(() => {}),
}));

vi.mock("../../server/lib/runtime/perf-instrumentation-1267", () => ({
  isPerfInstrumentation1267Enabled: vi.fn().mockReturnValue(false),
  recordSynthAttempt: vi.fn(),
  recordSynthSummary: vi.fn(),
}));

vi.mock("../../server/lib/runtime/mutation-tracer", () => ({
  isMutationTraceEnabled: vi.fn().mockReturnValue(false),
  recordMutationTrace: vi.fn(),
  diffSectionHeaders: vi.fn().mockReturnValue([]),
}));

vi.mock("../../server/lib/runtime/feature-flags", () => ({
  featureFlags: new Proxy({}, { get: () => false }),
  benchKillSwitches: new Proxy({}, { get: () => false }),
}));

vi.mock("../../server/lib/runtime/personal-advisory-quality-gate", () => ({
  runPersonalAdvisoryQualityGate: vi.fn().mockResolvedValue({ pass: true, failureReasons: [] }),
}));

vi.mock("../../server/lib/runtime/symbolic-quality-gate", () => ({
  runSymbolicQualityGate: vi.fn().mockResolvedValue({ pass: true, failureReasons: [] }),
}));

vi.mock("../../server/lib/runtime/safety-referral", () => ({
  classifySafetyReferralSeverity: vi.fn().mockResolvedValue("none"),
  buildSafetyReferralBlock: vi.fn().mockReturnValue(""),
}));

vi.mock("../../server/lib/runtime/phase-degradation-tracker", () => ({
  recordPhaseDegradation: vi.fn().mockResolvedValue(undefined),
}));

// ─── Imports after mocks ──────────────────────────────────────────────────────

import {
  synthesizeFinalAnswer,
  _buildUniversalGateFailureHint,
  _buildQuantitativeReasoningDirective,
} from "../../server/lib/runtime/final-answer-synthesizer";
import { callOpenAI } from "../../server/lib/runtime/providers/openai";
import type { SynthesisInput } from "../../server/lib/runtime/final-answer-synthesizer";

function makeMinimalSynthesisInput(overrides: Partial<SynthesisInput> = {}): SynthesisInput {
  return {
    originalUserInput: "Should I choose option A or option B for my project?",
    phaseOutputs: [
      { phaseId: "phase_1", output: "Phase 1 completed: initial analysis confirms option A superiority." },
      { phaseId: "phase_2", output: "Phase 2 completed: evidence grounding validates the direction." },
    ],
    standardOutput: "Standard AI output: option A appears stronger based on available data.",
    routeProfile: "standard",
    integrityScore: 0.85,
    totalRetries: 0,
    completionStatus: "completed",
    phaseCount: 2,
    governorTier: "HIGH",
    ...overrides,
  };
}

// ─── 1. _buildUniversalGateFailureHint — pure-function category coverage ─────

describe("_buildUniversalGateFailureHint", () => {
  const userInput = "Explain the main economic drivers behind the recent rise in inflation and how interest rate policy typically responds to it.";

  it("returns the too-short-or-empty hint when candidateOutput is null", () => {
    const hint = _buildUniversalGateFailureHint(null, ["directness_fail"], null, userInput);
    expect(hint).toContain("Your previous response was too short or empty");
    expect(hint).toContain("do not truncate the response");
  });

  it("returns the too-short-or-empty hint when candidateOutput is an empty string", () => {
    const hint = _buildUniversalGateFailureHint("", [], null, userInput);
    expect(hint).toContain("Your previous response was too short or empty");
  });

  it("returns the too-short-or-empty hint when candidateOutput is whitespace-only", () => {
    const hint = _buildUniversalGateFailureHint("   \n\t  ", [], null, userInput);
    expect(hint).toContain("Your previous response was too short or empty");
  });

  it("returns the directness hint for directness_fail", () => {
    const hint = _buildUniversalGateFailureHint(
      "A substantive but hedging candidate body of sufficient length to pass the empty-candidate guard clause here.",
      ["directness_fail"],
      null,
      userInput,
    );
    expect(hint).toBe(
      "Your previous response hedged or listed options without committing to a clear " +
      "recommendation or conclusion. You MUST commit to one specific position or course of " +
      "action as your primary answer, and explain why it is the right one — do not leave " +
      "the decision unresolved for the reader.",
    );
  });

  it("returns the relevance hint for relevance_fail", () => {
    const hint = _buildUniversalGateFailureHint(
      "A substantive candidate body of sufficient length to pass the empty-candidate guard clause here.",
      ["relevance_fail"],
      null,
      userInput,
    );
    expect(hint).toBe(
      "Your previous response did not sufficiently engage with the specific details of this " +
      "prompt. Reference the concrete facts, numbers, constraints, and circumstances actually " +
      "described in the question rather than giving a general-purpose answer that could apply " +
      "to a different situation.",
    );
  });

  it("returns the generic hint for generic_fail", () => {
    const hint = _buildUniversalGateFailureHint(
      "A substantive candidate body of sufficient length to pass the empty-candidate guard clause here.",
      ["generic_fail"],
      null,
      userInput,
    );
    expect(hint).toBe(
      "Your previous response was too generic — it relied on language that could apply to " +
      "almost any situation rather than this one. Be specific to the actual details, entities, " +
      "and circumstances in this prompt; avoid boilerplate advisory phrasing.",
    );
  });

  it("returns the missing-intents hint for missing_required_intents", () => {
    const hint = _buildUniversalGateFailureHint(
      "A substantive candidate body of sufficient length to pass the empty-candidate guard clause here.",
      ["missing_required_intents"],
      null,
      userInput,
    );
    expect(hint).toBe(
      "Your previous response did not address one or more things the user actually asked. " +
      "Re-read the prompt carefully and make sure every distinct question or requirement in " +
      "it is answered.",
    );
  });

  it("returns the too-short-given-complexity hint for below_min_length", () => {
    const hint = _buildUniversalGateFailureHint(
      "A substantive candidate body of sufficient length to pass the empty-candidate guard clause here.",
      ["below_min_length"],
      null,
      userInput,
    );
    expect(hint).toBe(
      "Your previous response was too short given the complexity of this question. Provide a " +
      "fuller, more complete answer with real substantive reasoning rather than a brief summary.",
    );
  });

  it("returns the identical too-short-given-complexity hint for relative_length_fail", () => {
    const belowMinHint = _buildUniversalGateFailureHint(
      "A substantive candidate body of sufficient length to pass the empty-candidate guard clause here.",
      ["below_min_length"],
      null,
      userInput,
    );
    const relativeLengthHint = _buildUniversalGateFailureHint(
      "A substantive candidate body of sufficient length to pass the empty-candidate guard clause here.",
      ["relative_length_fail"],
      null,
      userInput,
    );
    expect(relativeLengthHint).toBe(belowMinHint);
  });

  it("prioritizes directness_fail over relevance_fail when both reasons are present", () => {
    const hint = _buildUniversalGateFailureHint(
      "A substantive candidate body of sufficient length to pass the empty-candidate guard clause here.",
      ["relevance_fail", "directness_fail"],
      null,
      userInput,
    );
    expect(hint).toContain("You MUST commit to one specific position or course of action");
  });

  it("prioritizes relevance_fail over generic_fail when both reasons are present", () => {
    const hint = _buildUniversalGateFailureHint(
      "A substantive candidate body of sufficient length to pass the empty-candidate guard clause here.",
      ["generic_fail", "relevance_fail"],
      null,
      userInput,
    );
    expect(hint).toContain("did not sufficiently engage with the specific details");
  });

  it("prioritizes generic_fail over missing_required_intents when both reasons are present", () => {
    const hint = _buildUniversalGateFailureHint(
      "A substantive candidate body of sufficient length to pass the empty-candidate guard clause here.",
      ["missing_required_intents", "generic_fail"],
      null,
      userInput,
    );
    expect(hint).toContain("too generic");
  });

  it("prioritizes missing_required_intents over below_min_length when both reasons are present", () => {
    const hint = _buildUniversalGateFailureHint(
      "A substantive candidate body of sufficient length to pass the empty-candidate guard clause here.",
      ["below_min_length", "missing_required_intents"],
      null,
      userInput,
    );
    expect(hint).toContain("did not address one or more things the user actually asked");
  });

  it("falls back to the structural reasoning_links dimension hint when no failureReasons category matched", () => {
    // No lexical reasoning connectors ("because"/"since"/etc.) and no lexical
    // overlap with the prompt's keywords — reasoning_links and prompt_grounding
    // both fail, so passingStructural=2 (<3) and missingDims includes
    // "reasoning_links" (checked first in the dimCheck fallback).
    const candidate =
      "There are many paths forward here. However, the right choice really depends on your " +
      "broader financial picture and comfort with risk over the coming years. My recommendation " +
      "is to prioritize whichever option strengthens long-term security the most, as stability " +
      "matters more than either individual choice on its own for most people in this kind of " +
      "situation overall. On the other hand, some people simply value comfort now over security " +
      "later, and that is a valid position too, with its own tradeoffs to weigh carefully before " +
      "deciding anything at all.";
    const hint = _buildUniversalGateFailureHint(candidate, [], null, userInput);
    expect(hint).toBe(
      "Your previous response stated conclusions without showing the reasoning that connects " +
      "the specific facts in this prompt to those conclusions. Explicitly connect facts to " +
      "your conclusion (e.g. 'because X, therefore Y') rather than asserting the conclusion " +
      "on its own.",
    );
  });

  it("falls back to the structural uncertainty_boundary dimension hint when reasoning_links passes but uncertainty_boundary fails", () => {
    // Reasoning connectors ("because") are present, so reasoning_links passes
    // and does not shadow the uncertainty_boundary branch — the candidate
    // never states assumptions or conditions under which it would change, so
    // dimCheck.missingDims includes "uncertainty_boundary" and the
    // uncertainty_boundary-specific hint (checked ahead of the generic
    // catch-all) is what the function actually returns.
    const candidate =
      "There are many paths forward here. Some people find that spending now brings more day-to-day " +
      "satisfaction, because comfort has its own lasting value over time. Others find that waiting " +
      "brings a greater sense of security later, because compounding has its own quiet power over " +
      "long stretches of time. Either path carries real costs and real benefits worth sitting with " +
      "honestly before moving forward with anything at all in this kind of situation.";
    const hint = _buildUniversalGateFailureHint(candidate, [], null, userInput);
    expect(hint).toBe(
      "Your previous response did not acknowledge the limits or uncertainty of its own " +
      "recommendation. State the key assumptions you are making and the conditions under " +
      "which your recommendation would change.",
    );
  });
});

// ─── 2. _buildQuantitativeReasoningDirective — pure-function coverage ────────

describe("_buildQuantitativeReasoningDirective", () => {
  it("returns null when the prompt has zero quantity signals", () => {
    expect(_buildQuantitativeReasoningDirective("Should I take this new job offer?")).toBeNull();
  });

  it("returns null when the prompt has exactly one quantity signal (below the 2-signal materiality threshold)", () => {
    expect(
      _buildQuantitativeReasoningDirective("I have $5,000 saved up, what should I do with it?"),
    ).toBeNull();
  });

  it("fires and returns the compute/apply directive when the prompt has two or more quantity signals", () => {
    const directive = _buildQuantitativeReasoningDirective(
      "I have a $5,000 budget and want to aim for a 20% return this year.",
    );
    expect(directive).toBe(
      "This prompt provides specific quantities that appear materially relevant to the " +
      "decision or analysis. Where a quantity is actually relevant to the answer, compute or " +
      "apply it (e.g. totals, differences, rates, comparisons, projections) instead of merely " +
      "restating it. Do not perform arithmetic on numbers that are incidental to the decision, " +
      "and do not invent numbers or facts that were not provided in the prompt.",
    );
  });

  it("counts currency, percentage, and number+unit signals independently toward the threshold", () => {
    const directive = _buildQuantitativeReasoningDirective(
      "The lease runs for 18 months and the deposit is $2,400.",
    );
    expect(directive).not.toBeNull();
  });
});

// ─── 3. End-to-end wiring — Step2 retry prompt carries the hint (car-02) ──────

describe("T003 wiring — Step2 retry receives the universal gate-failure hint and recovers a coherent answer", () => {
  const DIRECTNESS_HINT_MARKER = "You MUST commit to one specific position or course of action";

  // Fails ONLY checkDirectness (hedgeStart opener) — passes relevance,
  // generic, and length checks, and has zero required-intent triggers for
  // this userInput, so runQualityCheck's single failure reason is
  // "directness_fail".
  const FAILING_TEXT =
    "There are several factors to consider when examining the recent rise in inflation. " +
    "Economic drivers behind this trend include supply chain disruptions, elevated demand " +
    "relative to available goods, and shifts in monetary policy. Interest rate policy typically " +
    "responds to these dynamics by tightening credit conditions when inflation runs persistently " +
    "above target levels. Central banks weigh tradeoffs carefully, and the appropriate rate path " +
    "hinges heavily on how quickly price pressures ease across different sectors of the broader " +
    "economy over the coming months.";

  // SUCCESS_TEXT must satisfy the downstream canonical-shell post-commit
  // check (applyFinalIntentGuard) in addition to passing runQualityCheck —
  // that check runs unconditionally on any non-empty synthesizedOutput
  // (independent of route/question-shape) and, if the five BLOCK_* markers
  // and BLOCK_CORE_READ's four fields are absent, sets canonicalShellValid
  // false and FIG-downgrades the "success" back into a fallthrough — which
  // would mask the Step2 hint-recovery this test exists to prove. FAILING_TEXT
  // does not need this wrapping because it never reaches applyFinalIntentGuard:
  // it already fails at the earlier runQualityCheck (directness_fail) stage.
  const SUCCESS_TEXT =
    "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" +
    "Inflation has risen mainly due to uneven supply-chain recovery, strong consumer demand, and " +
    "elevated wage growth. Interest rate policy responds by holding rates higher for longer rather " +
    "than cutting quickly. This conclusion is high-confidence given current data trends.\n" +
    "<!-- /BLOCK_EXECUTIVE_BRIEF -->\n\n" +
    "<!-- BLOCK_CORE_READ -->\n" +
    "BOTTOM LINE\n" +
    "Inflation over the past two years has been driven primarily by uneven supply chain recovery, " +
    "persistently strong consumer demand, and elevated wage growth; interest rate policy typically " +
    "responds by holding rates higher for longer rather than cutting quickly, because premature " +
    "easing risks reigniting price pressures before they are fully anchored.\n\n" +
    "WHAT MATTERS MOST\n" +
    "- Supply chain constraints: easing unevenly across sectors, keeping some goods prices elevated longer than others\n" +
    "- Consumer demand: pent-up savings kept spending strong even as prices rose\n" +
    "- Wage growth: labor market tightness kept wages elevated, sustaining services inflation\n" +
    "- Central bank lever: short-term borrowing costs ripple through mortgages, business loans, and credit cards\n\n" +
    "WHERE THIS GETS UNSTABLE\n" +
    "This reading breaks if wage growth decelerates faster than expected while goods prices " +
    "re-accelerate, muddying the disinflation signal the central bank relies on.\n\n" +
    "WHEN THE ANSWER CHANGES\n" +
    "A sustained drop in core services inflation for two consecutive quarters would materially " +
    "shift this toward an earlier easing cycle.\n" +
    "<!-- /BLOCK_CORE_READ -->\n\n" +
    "<!-- BLOCK_FULL_ANALYSIS -->\n" +
    "The central bank's primary lever is short-term borrowing costs, which ripple through " +
    "mortgages, business loans, and credit card rates, slowing spending just enough to bring " +
    "inflation back toward target without triggering a sharp downturn. A cautious, data-dependent " +
    "approach to further rate increases is the most defensible path forward, since premature " +
    "declarations of victory over inflation have historically preceded renewed price pressure. " +
    "Sector-level data, particularly shelter and services costs, remain the clearest signal of " +
    "whether disinflation is durable or temporary.\n" +
    "<!-- /BLOCK_FULL_ANALYSIS -->\n\n" +
    "<!-- BLOCK_CONFIDENCE -->\n" +
    "This read can be trusted on the broad direction of policy: rates staying higher for longer. " +
    "It is most fragile on timing, since exactly when the first cut happens depends on data that " +
    "has not yet arrived.\n" +
    "<!-- /BLOCK_CONFIDENCE -->\n\n" +
    "<!-- BLOCK_DEEP_VIEW -->\n" +
    "<!-- /BLOCK_DEEP_VIEW -->";

  const userInput =
    "Explain the main economic drivers behind the recent rise in inflation and how interest " +
    "rate policy typically responds to it.";

  beforeEach(() => {
    vi.mocked(callOpenAI).mockImplementation(async (messages: unknown) => {
      const userContent = Array.isArray(messages)
        ? (messages.find((m: { role: string }) => m.role === "user") as { content: string } | undefined)?.content ?? ""
        : "";
      const receivedHint = userContent.includes(DIRECTNESS_HINT_MARKER);
      return {
        output: receivedHint ? SUCCESS_TEXT : FAILING_TEXT,
        promptTokens: 120,
        completionTokens: 320,
        model: "gpt-4o",
        finishReason: "stop",
      };
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("delivers the recovered coherent answer instead of exhausting into a withhold, and the retry prompt that produced it contains the universal gate-failure hint", async () => {
    const input = makeMinimalSynthesisInput({
      originalUserInput: userInput,
      standardOutput: "Standard AI output about inflation causes and interest rate policy.",
      sessionId: 9001,
    });

    const result = await synthesizeFinalAnswer(input);

    expect(result).toBeDefined();
    expect(typeof result.synthesizedOutput).toBe("string");

    // The delivered body is the recovered SUCCESS_TEXT, not the repeatedly
    // failing FAILING_TEXT and not a canned incoherence withhold — this is
    // the car-02 regression: a coherent answer must not be discarded.
    expect(result.synthesizedOutput).toContain("cautious, data-dependent approach");
    expect(result.synthesizedOutput).not.toContain("There are several factors to consider");
    expect(result.synthesizedOutput.toLowerCase()).not.toContain("structural_incoherence");

    // At least one real callOpenAI invocation actually received the
    // universal gate-failure hint text prepended to its prompt — proving
    // the Step2 wiring (not just the final output) is correct.
    const calls = vi.mocked(callOpenAI).mock.calls;
    const sawHintedCall = calls.some(([messages]) => {
      const msgs = messages as Array<{ role: string; content: string }>;
      const userMsg = msgs.find((m) => m.role === "user");
      return !!userMsg && userMsg.content.includes(DIRECTNESS_HINT_MARKER);
    });
    expect(sawHintedCall).toBe(true);

    // The very first call must NOT already contain the hint — it is only
    // injected after a real Step1 failure, never speculatively.
    const firstUserMsg = (calls[0]?.[0] as Array<{ role: string; content: string }>).find(
      (m) => m.role === "user",
    );
    expect(firstUserMsg?.content.includes(DIRECTNESS_HINT_MARKER)).toBe(false);

    // At least two calls failed on the heuristic defect before the hinted
    // retry recovered — i.e. Step1's own initial attempt + internal retry
    // both surfaced the same directness defect.
    const failingCalls = calls.filter(([messages]) => {
      const msgs = messages as Array<{ role: string; content: string }>;
      const userMsg = msgs.find((m) => m.role === "user");
      return !!userMsg && !userMsg.content.includes(DIRECTNESS_HINT_MARKER);
    });
    expect(failingCalls.length).toBeGreaterThanOrEqual(2);
  });
});

// ─── 4. _shouldAdoptRetryCandidate — T002 retry-preservation invariant ───────
//
// Direct behavioral coverage of the T002 gate itself (previously only
// exercised indirectly via containment-regression-1597.test.ts, which
// covers detectBoilerplate/size-guard/substitutionSuspected but never
// calls this predicate). Confirms the three required regression paths
// named in the task: an empty retry never adopts, a contaminated/boilerplate
// retry never adopts, and a genuinely improved retry does adopt.

import { _shouldAdoptRetryCandidate } from "../../server/lib/runtime/final-answer-synthesizer";
import type { SynthesisResult } from "../../server/lib/runtime/final-answer-synthesizer";
import { validateSynthesisCandidate } from "../../shared/synthesis-failure";

function makeMinimalSynthesisResult(overrides: Partial<SynthesisResult> = {}): SynthesisResult {
  return {
    synthesizedOutput: "",
    tokenUsage: { prompt: 0, completion: 0 },
    qualityPass: true,
    resynthesized: false,
    synthesisModeUsed: "primary",
    synthesisAttemptCount: 1,
    synthesisFailureReason: null,
    unstableOutput: false,
    volatilityRatio: 0,
    lengthSpread: 0,
    usedFailsafe: false,
    failsafeQualityEvaluated: false,
    completionTriggered: false,
    completionAccepted: false,
    overexpansionTriggered: false,
    breachTrace: { firstCorruptedLayer: null, cascade: [], finalState: "recovered" },
    ...overrides,
  };
}

describe("_shouldAdoptRetryCandidate — T002 retry-preservation invariant", () => {
  const promptInput = makeMinimalSynthesisInput({
    originalUserInput:
      "Explain the main economic drivers behind the recent rise in inflation and how interest " +
      "rate policy typically responds to it.",
  });

  // A coherent, if unspecific, pre-retry snapshot — the primary answer that
  // must be preserved whenever the retry fails to clear the adoption gate.
  const primary = makeMinimalSynthesisResult({
    synthesizedOutput:
      "There are many factors that influence economic outcomes, and the right approach can " +
      "vary substantially depending on circumstances.",
  });

  it("empty-retry-falls-back: an empty retry body is never adopted", () => {
    const retry = makeMinimalSynthesisResult({ synthesizedOutput: "" });
    expect(_shouldAdoptRetryCandidate(primary, retry, promptInput)).toBe(false);
  });

  it("empty-retry-falls-back: a whitespace-only retry body is never adopted", () => {
    const retry = makeMinimalSynthesisResult({ synthesizedOutput: "   \n\t  " });
    expect(_shouldAdoptRetryCandidate(primary, retry, promptInput)).toBe(false);
  });

  it("contaminated-retry-falls-back: a boilerplate/banned-phrase retry is never adopted even though it is long", () => {
    const retry = makeMinimalSynthesisResult({
      synthesizedOutput:
        "This situation is genuinely complex and cannot be fully resolved without additional " +
        "context from the parties involved. There are many competing considerations at play " +
        "here that make a single clear answer difficult to provide with full confidence in " +
        "every case, and further detail would be required before any firm position could be " +
        "taken on the matter at hand.",
    });
    expect(_shouldAdoptRetryCandidate(primary, retry, promptInput)).toBe(false);
  });

  it("contaminated-retry-falls-back: a retry that fails the fatal candidate contract (empty-equivalent, <200 chars) is never adopted", () => {
    // 150-199 chars: clears the local 150-char floor but is still fatally
    // short under validateSynthesisCandidate's 200-char floor
    // (candidate_generation_empty) — must still be rejected.
    const shortBody = "A brief reply that clears the retry floor length check here but remains under the two-hundred character candidate contract minimum required for real substance.";
    expect(shortBody.length).toBeGreaterThanOrEqual(150);
    expect(shortBody.length).toBeLessThan(200);
    const retry = makeMinimalSynthesisResult({ synthesizedOutput: shortBody });
    expect(_shouldAdoptRetryCandidate(primary, retry, promptInput)).toBe(false);
  });

  it("improved-retry-replaces-original: a longer, more specific, contract-passing retry is adopted", () => {
    const retry = makeMinimalSynthesisResult({
      synthesizedOutput:
        "On balance, the central bank should maintain a cautious, data-dependent posture " +
        "toward interest rate policy. This suggests that inflation dynamics are still " +
        "adjusting, however forecasts remain uncertain given mixed signals in recent data. " +
        "The bottom line is that further tightening is not yet warranted, but officials " +
        "should stay ready to respond quickly if inflation reaccelerates.",
    });
    expect(_shouldAdoptRetryCandidate(primary, retry, promptInput)).toBe(true);
  });

  it("improved-retry-replaces-original: a retry under half the primary's length is never adopted even if otherwise valid", () => {
    const longPrimary = makeMinimalSynthesisResult({
      synthesizedOutput:
        "On balance, the central bank should maintain a cautious, data-dependent posture " +
        "toward interest rate policy across the coming quarters. This suggests that inflation " +
        "dynamics are still adjusting to the prior tightening cycle, however forecasts remain " +
        "uncertain given mixed signals in recent data across several sectors of the broader " +
        "economy. The bottom line is that further tightening is not yet warranted, but " +
        "officials should stay ready to respond quickly if inflation reaccelerates over the " +
        "next few reporting periods.",
    });
    // A shorter retry that still individually clears every other gate
    // (>=150-char floor, >=200-char non-fatal candidate contract per
    // validateSynthesisCandidate, specificity overlap) but is well under
    // 0.5x the primary's length must still be rejected — i.e. this test
    // must isolate the length-ratio branch specifically, not merely
    // re-hit the fatal-contract floor that test 4 already covers.
    const shortButValidRetry = makeMinimalSynthesisResult({
      synthesizedOutput:
        "On balance, interest rate policy should stay cautious for now. This suggests " +
        "inflation pressures are still adjusting, however incoming data remains genuinely " +
        "mixed across sectors this quarter. Confidence remains limited for now.",
    });
    const retryLen = shortButValidRetry.synthesizedOutput.trim().length;
    const primaryLen = longPrimary.synthesizedOutput.trim().length;
    // Independently confirms this candidate clears validateSynthesisCandidate's
    // own 200-char floor and contract checks non-fatally, so the false verdict
    // below is provably attributable to the 0.5x-length branch, not the fatal
    // candidate-contract branch already covered by test 4.
    const contractVerdict = validateSynthesisCandidate({
      originalUserInput: promptInput.originalUserInput,
      candidate: shortButValidRetry.synthesizedOutput,
      routeFamily: null,
    });
    expect(contractVerdict.pass).toBe(true);
    expect(retryLen).toBeGreaterThanOrEqual(200);
    expect(retryLen).toBeLessThan(primaryLen * 0.5);
    expect(
      _shouldAdoptRetryCandidate(longPrimary, shortButValidRetry, promptInput),
    ).toBe(false);
  });
});
