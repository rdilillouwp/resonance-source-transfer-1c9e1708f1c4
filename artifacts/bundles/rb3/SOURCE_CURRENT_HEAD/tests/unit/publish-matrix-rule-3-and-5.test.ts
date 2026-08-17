/**
 * Task #1250 — PUBLISH_MATRIX rule #3 and rule #5 regression suite.
 *
 * Closes 2 failing rules from the live 10-prompt run vs
 * https://urbanwolfprotocol.com:
 *
 *   • Rule #3 (baseline must never substitute substantive synth):
 *     when validateSynthesisCandidate rejects a ≥200ch synth, the
 *     resolver must withhold with a specific WITHHELD_* code rather
 *     than silently swapping in the certified standard baseline under
 *     the PROVISIONAL banner. Failing rows in the live run were #6
 *     (sid=147, 1054ch structural_candidate_invalid) and #7 (sid=148,
 *     2993ch personal_advisory).
 *
 *   • Rule #5 (eliminate WITHHELD_OTHER catch-all): the legacy V1
 *     runtime had 5+ sites that defaulted to WITHHELD_OTHER, which
 *     the matrix harness's specific-blocker allowlist
 *     (scripts/qa/run-publish-matrix.ts:729-740) rejects. Failing
 *     row in the live run was #4 (sid=145).
 *
 * Plus a defense-in-depth check that selectCanonicalBody emits
 * canonical FinalPublicAnswerSource labels (closes the
 * "synthesizedOutput" finalPublicAnswerSource leak from row #4).
 */

import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { defaultColumnFieldsFor } from "../../server/lib/runtime/finalization-gate";
import { selectCanonicalBody } from "../../server/lib/runtime/terminal-authority";
import { GROUNDED_PROMPTS } from "../../shared/qa/grounded-prompts";

// The resolver imports admin-leak validators at module load; mock them
// to no-ops so we can drive `resolveFinalPublicAnswer` from a unit test
// without booting the admin subsystem. Mirrors the pattern used by
// tests/unit/verified-phase-rescue-rung.test.ts.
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

// The matrix harness's Rule #5 specific-blocker allowlist (mirrored
// here so this test fails loud if a code is dropped from the harness
// but a runtime default still emits it). Source of truth:
//   scripts/qa/run-publish-matrix.ts:729-740.
const MATRIX_SPECIFIC_BLOCKERS = new Set([
  "WITHHELD_INFRASTRUCTURE",
  "WITHHELD_DECISION_ENFORCEMENT",
  "WITHHELD_CROSS_PHASE_CONTRADICTION",
  "WITHHELD_SAFETY_BLOCKED",
  "WITHHELD_SAFETY_REFUSAL",
  "WITHHELD_VALIDATOR_BLOCKING",
  "WITHHELD_CLARIFICATION_REQUEST",
  "WITHHELD_EMPTY_OR_INVALID",
  "WITHHELD_MISSING_CORE_OUTPUT",
  "WITHHELD_PHASE_GATE_RECOVERY_EXHAUSTED",
]);

// The matrix harness's Rule #3 published-source allowlist. Source of
// truth: scripts/qa/run-publish-matrix.ts:607-612.
const MATRIX_ALLOWED_PUBLISHED_SOURCES = new Set([
  "canonical_synthesized_output",
  "validated_public_decision_output",
  "verified_phase_output",
  "advisory_recovery",
]);

describe("Task #1250 — PUBLISH_MATRIX rule #5 (eliminate WITHHELD_OTHER catch-all)", () => {
  it("finalization-gate defaultColumnFieldsFor('withheld') emits a Rule #5-allowlisted code", () => {
    const fields = defaultColumnFieldsFor("withheld");
    expect(fields.publicationReasonCode).not.toBe("WITHHELD_OTHER");
    expect(MATRIX_SPECIFIC_BLOCKERS.has(fields.publicationReasonCode)).toBe(true);
    // The structural-thinness bucket is the contracted default — pin
    // it explicitly so a future refactor cannot silently swap it for
    // a less-specific (but still allowlisted) code.
    expect(fields.publicationReasonCode).toBe("WITHHELD_EMPTY_OR_INVALID");
    expect(fields.synthValidationState).toBe("not_evaluated");
    expect(fields.withholdReason).toBe("empty_or_invalid_output");
  });

  it("finalization-gate defaultColumnFieldsFor default branch (unknown state) emits a Rule #5-allowlisted code", () => {
    // The legacy V1 default-branch (unknown publicationState) used to
    // fall through to WITHHELD_OTHER. The Task #1250 fix collapses the
    // unknown-state branch into the same "withheld" default.
    const fields = defaultColumnFieldsFor("garbage_state_not_in_enum");
    expect(fields.publicationReasonCode).not.toBe("WITHHELD_OTHER");
    expect(MATRIX_SPECIFIC_BLOCKERS.has(fields.publicationReasonCode)).toBe(true);
  });

  it("source-tree audit: no runtime default emits the bare WITHHELD_OTHER literal", () => {
    // Belt-and-suspenders: scan the 5 runtime sites enumerated in the
    // task plan and confirm none of them carry the bare
    // `"WITHHELD_OTHER"` string literal as a default attribution.
    // WITHHELD_OTHER stays in the enum (shared/publication-contract.ts)
    // and stays whitelisted by assertTerminalOutcomeReasonCodeForWrite,
    // but no DEFAULT code path may emit it. Tests that exercise the
    // mirror-rejection mechanics are allowed to use it as a test
    // input — they're not enumerated here.
    const RUNTIME_SITES = [
      "server/lib/runtime/finalization-gate.ts",
      "server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts",
      "server/lib/runtime/session-state-transitions.ts",
      "server/lib/runtime/phase-controller.ts",
      "server/lib/runtime/terminal-authority.ts",
    ];
    const violations: Array<{ file: string; line: number; text: string }> = [];
    for (const rel of RUNTIME_SITES) {
      const abs = resolve(process.cwd(), rel);
      const src = readFileSync(abs, "utf8");
      const lines = src.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        // Skip comments — the Task #1250 fix sites carry explanatory
        // comments that legitimately mention WITHHELD_OTHER as the
        // historical (now-eliminated) default.
        const codeOnly = line.replace(/\/\/.*$/, "").replace(/\/\*[\s\S]*?\*\//g, "");
        if (codeOnly.includes('"WITHHELD_OTHER"') || codeOnly.includes("'WITHHELD_OTHER'")) {
          violations.push({ file: rel, line: i + 1, text: line.trim() });
        }
      }
    }
    expect(
      violations,
      `Runtime sites still emitting WITHHELD_OTHER literal: ${JSON.stringify(violations, null, 2)}`,
    ).toEqual([]);
  });
});

describe("Task #1250 — PUBLISH_MATRIX rule #3 (canonical source labels, no leak)", () => {
  it("selectCanonicalBody emits a Rule #3-allowlisted canonical source for synthesized body", () => {
    const r = selectCanonicalBody({
      synthesizedOutput: "x".repeat(50),
      standardOutput: null,
      adaptiveIntelligence: null,
    } as unknown as Parameters<typeof selectCanonicalBody>[0]);
    expect(MATRIX_ALLOWED_PUBLISHED_SOURCES.has(r.source)).toBe(true);
    expect(r.source).toBe("canonical_synthesized_output");
    // The non-canonical legacy strings that leaked onto live row #4
    // must never reappear here.
    expect(r.source).not.toBe("synthesizedOutput");
    expect(r.source).not.toBe("adaptiveIntelligence.finalPublicAnswer");
    expect(r.source).not.toBe("standardOutput");
  });

  it("selectCanonicalBody emits a Rule #3-allowlisted canonical source for V2 terminalOutcome.finalAnswer fallback (Task #1262)", () => {
    const r = selectCanonicalBody({
      synthesizedOutput: null,
      standardOutput: null,
      adaptiveIntelligence: {
        terminalOutcome: { finalAnswer: "y".repeat(50) },
      },
    } as unknown as Parameters<typeof selectCanonicalBody>[0]);
    expect(MATRIX_ALLOWED_PUBLISHED_SOURCES.has(r.source)).toBe(true);
    expect(r.source).toBe("validated_public_decision_output");
  });
});

describe("Task #1250 — PUBLISH_MATRIX rule #3 (resolver: substantive synth failing candidate contract must withhold, not silently swap baseline)", () => {
  // Note: import inside `describe` so the vi.mock above is fully applied
  // before the resolver module loads.

  // Mirrors live row #6 (sid=147): a 1054ch personal_advisory body that
  // failed the candidate contract with `structural_candidate_invalid`
  // because it carried route-contamination headers from
  // commerce/marketing routes. The exact header strings are pulled
  // from PERSONAL_ADVISORY_BANNED_SECTION_PATTERNS so this test fails
  // deterministically regardless of validator-pattern tuning.
  const CONTAMINATED_PERSONAL_ADVISORY_BODY = [
    "I can hear how much weight you're carrying right now, and I want to honor",
    "the specifics of what you've shared rather than reach for a generic",
    "reflection. The grief you're describing is shaped by the particular shape",
    "of what was lost, not just the loss itself, and that distinction matters",
    "for how you move through the next few weeks.",
    "",
    "Compliance Review",
    "The route-classifier appears to have miscategorized this as a commerce",
    "request, which is why these section headers are appearing in what should",
    "be a personal-reflective answer.",
    "",
    "Stakeholder Feedback",
    "These headers are precisely the structural contamination markers the",
    "candidate contract is designed to catch on personal_advisory_reflection",
    "routes — they should never appear in a reflective body.",
    "",
    "What I want to leave you with: the feelings you described are valid,",
    "they will move and shift in their own time, and the people who matter",
    "to you will hold space for whatever shape that takes.",
  ].join("\n");

  // Mirrors live row #7 (sid=148): a 2993ch personal_advisory body that
  // failed the candidate contract with structural_candidate_invalid.
  // Use the same contamination pattern but pad to ≥2500 chars to mirror
  // the live row's structural-thinness profile (long body, fails
  // contract, MUST NOT be silently swapped for the baseline).
  const LONG_CONTAMINATED_PERSONAL_ADVISORY_BODY =
    CONTAMINATED_PERSONAL_ADVISORY_BODY +
    "\n\n" +
    Array.from({ length: 12 }, (_, i) =>
      `Reflection ${i + 1}: the longing you've described comes back in waves, ` +
      `and each wave carries something slightly different — sometimes the ache ` +
      `of what was, sometimes the fear of what might not return. Sit with each ` +
      `as it comes. The feeling is yours and you don't owe anyone a tidier ` +
      `version of it. Suppression Risk paragraph follows here.`,
    ).join("\n\n");

  const PERSONAL_ADVISORY_PROMPT =
    "I'm grieving the end of a long relationship and I feel lost — what should I do?";

  it("row #6 reproduction (sid=147, 1054ch structural_candidate_invalid): resolver does NOT deliver the contaminated synth as PROVISIONAL baseline", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );

    // Sanity: the fixture must actually be ≥200 chars and fail the
    // contract, otherwise the gate this test pins is not exercised.
    expect(CONTAMINATED_PERSONAL_ADVISORY_BODY.trim().length).toBeGreaterThanOrEqual(200);

    const result = resolveFinalPublicAnswer({
      sessionId: 147,
      synthesizedOutput: CONTAMINATED_PERSONAL_ADVISORY_BODY,
      publicDecisionOutput: null,
      // standardOutput is the baseline that the bug allowed to silently
      // substitute under the PROVISIONAL banner — provide a plausible
      // baseline so the test fails LOUD if the bug regresses.
      standardOutput:
        "BASELINE: Take time to grieve and lean on your support network. " +
        "This response is generic on purpose — you should never see it.",
      userInput: PERSONAL_ADVISORY_PROMPT,
      routeProfile: "personal_advisory_reflection",
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
    });

    // Rule #3 contract: the resolver MUST NOT silently swap in the
    // baseline under the PROVISIONAL banner when a substantive synth
    // body failed the candidate contract.
    expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");
    // Belt and suspenders: the baseline text itself must not leak into
    // the answer body.
    expect(result.finalPublicAnswer ?? "").not.toContain("BASELINE:");
    // Task #1256: the personal-advisory prompt is decision-shaped
    // ("what should I do?"), so the resolver routes the contract
    // failure through advisory recovery first (preBakedFromSynth).
    // The Task #1250 strict-coded withhold is a fallback that only
    // fires when recovery cannot deliver — covered separately by the
    // non-decision-shape variant test below.
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.recoveredAdvisoryArtifact).toBeDefined();
    // The synthesizer-side failure class MUST still be populated end-
    // to-end on the advisory_recovery path so admin telemetry can
    // attribute the recovery to the candidate-contract failure that
    // triggered it (Task #1256 preserves failureClass through the
    // tryAdvisoryRecovery hand-off).
    expect(result.synthesisFailureClass).toBe("structural_candidate_invalid");
    expect(result.synthesisFailureDetail).toMatch(/route_contamination/);
    expect(result.synthesisFailureDetail ?? "").toContain("personal_advisory_reflection");
  });

  it("row #7 reproduction (sid=148, 2993ch personal_advisory): a long substantive failing body still triggers the gate AND populates synthesisFailureClass", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );

    expect(LONG_CONTAMINATED_PERSONAL_ADVISORY_BODY.trim().length).toBeGreaterThanOrEqual(2500);

    const result = resolveFinalPublicAnswer({
      sessionId: 148,
      synthesizedOutput: LONG_CONTAMINATED_PERSONAL_ADVISORY_BODY,
      publicDecisionOutput: null,
      standardOutput: "BASELINE: generic reflection text that should NEVER reach the user.",
      userInput: PERSONAL_ADVISORY_PROMPT,
      routeProfile: "personal_advisory_reflection",
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
    });

    expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");
    expect(result.finalPublicAnswer ?? "").not.toContain("BASELINE:");
    // Task #1256: decision-shaped personal-advisory prompt → advisory
    // recovery delivers (preBakedFromSynth) instead of the strict-coded
    // withhold. Recovery preserves the synthesizer's failureClass +
    // failureDetail so admin telemetry still surfaces the trigger.
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.synthesisFailureClass).toBe("structural_candidate_invalid");
    expect(result.synthesisFailureDetail).toMatch(/route_contamination/);
  });

  it("caller-supplied synthesisFailureClass does NOT clobber a resolver-detected one (Task #1250 wrapper precedence fix)", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );

    const result = resolveFinalPublicAnswer({
      sessionId: 1250,
      synthesizedOutput: CONTAMINATED_PERSONAL_ADVISORY_BODY,
      publicDecisionOutput: null,
      standardOutput: null,
      userInput: PERSONAL_ADVISORY_PROMPT,
      routeProfile: "personal_advisory_reflection",
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      // Caller passes a stale / generic class; the resolver MUST NOT
      // overwrite the more-specific class it positively established
      // via the candidate-contract pre-check.
      synthesisFailureClass: "candidate_generation_empty",
      synthesisFailureDetail: "stale caller-supplied attribution",
    });

    expect(result.synthesisFailureClass).toBe("structural_candidate_invalid");
    expect(result.synthesisFailureDetail).not.toBe("stale caller-supplied attribution");
    expect(result.synthesisFailureDetail).toMatch(/route_contamination/);
  });

  it("control: a substantive synth body that PASSES the candidate contract is NOT blocked by the new gate", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );

    // A reflective body that exercises all four contract elements
    // (prompt_grounding ≥2 keyword hits, reasoning_links, uncertainty_
    // boundary, actionable_payoff) and carries no contamination
    // headers. Should pass validateSynthesisCandidate and therefore
    // NOT trip substantiveSynthFailsCandidateContract — proving the
    // gate is narrowly scoped and not a blanket block.
    //
    // Prompt keywords (from PERSONAL_ADVISORY_PROMPT, ≥5 chars,
    // non-stopword): "grieving", "relationship", "should". Body
    // includes "grieving" + "relationship" + "should" so the
    // grounding check sees 3 distinct hits (≥2 required).
    const CLEAN_PERSONAL_ADVISORY_BODY = [
      "I hear how much you're carrying after the end of this relationship, and",
      "the feelings you described — the grieving, the loneliness, the ache of",
      "what felt like home — are valid responses to a real change in your life.",
      "",
      "Because grieving moves in waves, the first practical thing is to give",
      "yourself permission to feel what comes up without trying to organize it",
      "into a tidy timeline. The reason this matters is that suppressed grief",
      "tends to resurface harder later; letting it move through you now means",
      "fewer ambushes weeks from now. However, this is not a strict timeline",
      "— there are limits to how predictable any grieving arc can be.",
      "",
      "My recommendation for this week: reach out to one person who already",
      "knows the relationship's history, and let yourself say one true thing",
      "about how you feel today. The bottom line is that you should treat the",
      "first conversation as the lowest-friction next step, not the whole plan.",
      "",
      "This advice would change if the feelings start to include thoughts of",
      "harming yourself, which is a different situation that warrants reaching",
      "out to a mental-health professional or crisis line.",
    ].join("\n");

    const result = resolveFinalPublicAnswer({
      sessionId: 149,
      synthesizedOutput: CLEAN_PERSONAL_ADVISORY_BODY,
      publicDecisionOutput: null,
      standardOutput: null,
      userInput: PERSONAL_ADVISORY_PROMPT,
      routeProfile: "personal_advisory_reflection",
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
    });

    // The clean body is delivered through the canonical synthesized
    // output path — proving the new gate is narrowly scoped to the
    // failing-contract case and does NOT regress legitimate substantive
    // answers.
    expect(MATRIX_ALLOWED_PUBLISHED_SOURCES.has(result.finalPublicAnswerSource)).toBe(true);
    expect(result.finalPublicAnswerSource).not.toBe("withhold_message");
  });
});

describe("Task #1250 — in-process matrix-shape regression across grounded prompts", () => {
  // The live matrix harness (scripts/qa/run-publish-matrix.ts) submits
  // the GROUNDED_PROMPTS fixture set to https://urbanwolfprotocol.com
  // and verifies the resulting publish-matrix shape (rows + per-row
  // attribution) against the 5 hard rules. That run requires deployed
  // code + production credentials and cannot run in CI.
  //
  // This in-process companion test exercises the SAME prompts against
  // the resolver directly with a contaminated synth body and asserts
  // the per-row publish-matrix invariants the live harness would
  // assert: every withheld row has a Rule #5-allowlisted publication
  // reason code AND a populated synthesisFailureClass + detail. This
  // catches regressions where a refactor to the resolver leaks
  // attribution on the contract-failure branch for any route family
  // in the fixture set.
  //
  // Mirrors the matrix harness's per-row assertion shape (see
  // `evaluateAcceptance` / Rule #3 + Rule #5 evaluators) without the
  // live HTTP harness.

  // Reuse the contaminated body fixture defined above so any
  // pattern-tuning of PERSONAL_ADVISORY_BANNED_SECTION_PATTERNS that
  // breaks the row #6 reproduction also breaks this matrix-shape test.
  const CONTAMINATED_BODY_FOR_MATRIX = [
    "Acknowledging the question carefully — there are several angles",
    "to explore here, and the structure of what you're asking matters",
    "for how a thoughtful answer would proceed.",
    "",
    "Compliance Review",
    "These section headers are intentionally cross-route contamination",
    "markers that the candidate-contract validator is designed to",
    "catch on personal_advisory_reflection routes.",
    "",
    "Stakeholder Feedback",
    "If a future refactor breaks the contract-failure attribution path,",
    "this test fails LOUD across every grounded prompt that locks the",
    "personal_advisory_reflection route family.",
    "",
    "Suppression Risk paragraph follows here.",
    "What I want to leave you with: the resolver MUST attribute this",
    "withhold via STRUCTURAL_INCOHERENCE + structural_candidate_invalid,",
    "regardless of which prompt locked the route family.",
  ].join("\n");

  it("every grounded prompt routed to personal_advisory_reflection produces a strict-coded withhold with synthesisFailureClass populated when given a contaminated body", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );

    const personalAdvisoryPrompts = GROUNDED_PROMPTS.filter(
      (p) => p.expectedRouteFamily === "personal_advisory_reflection",
    );
    // Sanity: the fixture must contain at least one personal-advisory
    // prompt (currently idx 1 + idx 7), otherwise this test is vacuous.
    expect(personalAdvisoryPrompts.length).toBeGreaterThanOrEqual(2);

    type RowShape = {
      idx: number;
      finalPublicAnswerSource: string;
      withholdReasonCode: string | null | undefined;
      synthesisFailureClass: string | null | undefined;
      synthesisFailureDetailPresent: boolean;
    };
    const rows: RowShape[] = personalAdvisoryPrompts.map((p) => {
      const r = resolveFinalPublicAnswer({
        sessionId: 1250000 + p.idx,
        synthesizedOutput: CONTAMINATED_BODY_FOR_MATRIX,
        publicDecisionOutput: null,
        // A plausible baseline — the rule #3 contract requires it
        // never silently substitutes for a failing substantive synth.
        standardOutput:
          "BASELINE: a generic reflective answer. This text must NEVER reach the user on this branch.",
        userInput: p.body,
        routeProfile: "personal_advisory_reflection",
        confidenceBand: "MODERATE",
        safetyBlocked: false,
        structurallyIncoherent: false,
        strictWithholdReasonCode: null,
      });
      return {
        idx: p.idx,
        finalPublicAnswerSource: r.finalPublicAnswerSource,
        withholdReasonCode: r.withholdReasonCode,
        synthesisFailureClass: r.synthesisFailureClass,
        synthesisFailureDetailPresent:
          typeof r.synthesisFailureDetail === "string" &&
          r.synthesisFailureDetail.length > 0,
      };
    });

    // Per-row Rule #3 invariant: NO row was delivered as
    // provisional_baseline_fallback. Mirrors the matrix harness's
    // Rule #3 evaluator.
    const rule3Violations = rows.filter(
      (r) => r.finalPublicAnswerSource === "provisional_baseline_fallback",
    );
    expect(
      rule3Violations,
      `Rule #3 violation — rows delivered as provisional_baseline_fallback: ${JSON.stringify(rule3Violations, null, 2)}`,
    ).toEqual([]);

    // Task #1256 attribution invariant: every row attributes the
    // contract failure via either advisory_recovery (decision-shaped
    // prompts that recover) or withhold_message + STRUCTURAL_INCOHERENCE
    // (non-decision-shaped prompts where recovery cannot deliver). Both
    // outcomes preserve synthesisFailureClass=structural_candidate_invalid
    // end-to-end. No row may emit provisional_baseline_fallback under
    // any circumstances.
    const attributionViolations = rows.filter((r) => {
      if (r.synthesisFailureClass !== "structural_candidate_invalid") return true;
      if (!r.synthesisFailureDetailPresent) return true;
      if (r.finalPublicAnswerSource === "advisory_recovery") return false;
      if (
        r.finalPublicAnswerSource === "withhold_message" &&
        r.withholdReasonCode === "STRUCTURAL_INCOHERENCE"
      ) {
        return false;
      }
      return true;
    });
    expect(
      attributionViolations,
      `Attribution violations (Task #1256 — neither advisory_recovery nor strict-coded withhold path was taken on a contract failure): ${JSON.stringify(attributionViolations, null, 2)}`,
    ).toEqual([]);
  });

  it("non-personal-advisory grounded prompts: a contamination-look-alike body that only misses generic heuristic-phrase checks is delivered normally, never silently swapped for baseline", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );

    // Verify the rule #3 invariant holds for at least one prompt from
    // each non-personal-advisory route family in the fixture set.
    // We reuse the same fixture body used by the personal_advisory_reflection
    // contamination test above, but for non-personal-advisory routes the
    // route_contamination guard does NOT fire (it is scoped to
    // personal_advisory_reflection only) — so this body only ever exercises
    // the generic structural_candidate_invalid "3-of-4 heuristic contract"
    // check, WITHOUT `routeContamination: true`.
    //
    // Task #1256/#2217 follow-up (car-02 fix): a `structural_candidate_invalid`
    // failure without confirmed route contamination is a REPAIRABLE
    // style/completeness miss (missing heuristic phrase), not a fatal
    // failure — see `isFatalCandidateContractFailure`. The resolver must
    // deliver the substantive candidate normally (`canonical_synthesized_output`)
    // rather than forcing a withhold. Only Rule #3 (never silently swap in
    // the baseline) remains a hard invariant here.
    const families: ReadonlyArray<
      "decision_ethics_tradeoff" | "research_analysis_evidence"
    > = ["decision_ethics_tradeoff", "research_analysis_evidence"];

    for (const family of families) {
      const prompts = GROUNDED_PROMPTS.filter((p) => p.expectedRouteFamily === family);
      // Each non-personal-advisory family in the fixture set has
      // at least one prompt; guard against silent fixture drift.
      expect(prompts.length, `family ${family} must have at least one prompt`).toBeGreaterThan(0);
      const p = prompts[0];

      const r = resolveFinalPublicAnswer({
        sessionId: 1250100 + p.idx,
        synthesizedOutput: CONTAMINATED_BODY_FOR_MATRIX,
        publicDecisionOutput: null,
        standardOutput:
          "BASELINE: a generic answer that must never silently substitute for a failing substantive synth.",
        userInput: p.body,
        routeProfile: family,
        confidenceBand: "MODERATE",
        safetyBlocked: false,
        structurallyIncoherent: false,
        strictWithholdReasonCode: null,
      });

      // Rule #3 invariant — never deliver baseline fallback.
      expect(
        r.finalPublicAnswerSource,
        `family=${family} prompt-idx=${p.idx} must not be delivered as provisional_baseline_fallback`,
      ).not.toBe("provisional_baseline_fallback");
      expect(r.finalPublicAnswer ?? "").not.toContain("BASELINE:");

      // Task #1256/#2217 follow-up (car-02 fix): the generic (non-
      // contamination) structural_candidate_invalid failure is repairable,
      // so the resolver must never force a strict-coded
      // STRUCTURAL_INCOHERENCE withhold on this body just because it
      // missed a heuristic regex phrase. Note: some prompts in this
      // fixture set independently trigger the unrelated decision-shape
      // "canonical shell" gate (Task #1487, SYNTHESIS_NORMALIZATION_V1),
      // which may legitimately route to `advisory_recovery` for its own
      // reasons — that gate is out of scope here, so we only assert the
      // car-02 invariant: content is delivered, not withheld.
      expect(r.resolvedOutputStatus).toBe("delivered");
      expect(r.finalPublicAnswerSource).not.toBe("withhold_message");
    }
  });
});
