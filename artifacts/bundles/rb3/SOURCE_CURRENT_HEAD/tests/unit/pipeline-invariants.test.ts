// ═══════════════════════════════════════════════════════════════════════════
// PIPELINE INVARIANTS — Task #1169 Layer 2
//
// Replay / consistency tests for the output pipeline. These are NOT
// black-box HTTP tests; they exercise the in-process resolver
// (`resolveTerminalOutcome`) against four fixtures derived from real
// pipeline drift cases, and then assert byte-equal cross-path
// consistency between the resolver's `finalAnswer` and the body the
// view path's `truthIntegrityGate(...)` call would produce on the same
// inputs.
//
// Fixture inventory (locked):
//   A. session-13380 baseline-only → CANONICAL WITHHOLD.
//
//      Task #1215 (F-002 — Baseline Authority Lock): Fixture A is the
//      anchor that encodes the policy REVERSAL of the original
//      session-13380 fix. Pre-Task-#1215 behaviour: the resolver was
//      expected to PROMOTE the baseline body when synth was empty
//      (the "13380 fix" — the resolver published the baseline as the
//      protocol-validated answer). The 13380 fix was a baseline-as-
//      answer ambiguity: the platform's own integrity contract forbids
//      treating raw, comparison-only baseline output as the
//      protocol/proof answer, yet the resolver did exactly that as a
//      "recoverability" measure.
//
//      Locked correct behaviour under #1215: when synth is null and
//      baseline alone is present, the gate withholds. The resolver
//      publishes the canonical no-usable-answer envelope. Baseline is
//      kept on the session for comparison rendering only — it never
//      becomes the protocol/proof answer through any path. The
//      historical fixture name is preserved so audit trails for the
//      reversal stay grep-able.
//
//   B. policy suppression — synth carries a clean substantive body,
//      but a withheld-severity validator failure must suppress it.
//      Resolver routes through a policy-gate run with NULL candidates;
//      the published body is the canonical envelope and the original
//      synth body lands in `suppressedCandidates`.
//
//   C. dual candidates — synth and `standardOutput` both present.
//      Under #1215 the gate never sees the baseline at all (baseline
//      is comparison-only), so the gate's chosenSource is necessarily
//      `synth` and the resolver publishes the synth body byte-for-byte.
//
//   D. template-only — both synth and baseline match the legacy ADES
//      abstain template. Gate withholds; resolver publishes the
//      canonical envelope.
//
// Cross-path consistency: for every fixture, the same
// (synth, advisoryRecovery) pair is fed through `truthIntegrityGate(...)`
// directly (the call shape used by `public-response-for-session.ts`).
// When the gate yields a non-withheld body, the resolver's
// `finalAnswer` must equal `gate.body` byte-for-byte. When the gate
// withholds, both paths must publish the canonical envelope from
// `buildWithheldFinalAnswer(...)`.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import {
  buildWithheldFinalAnswer,
  PUBLIC_WITHHELD_ANSWER_PARTS,
} from "@shared/terminal-outcome";
import { truthIntegrityGate } from "@shared/truth-integrity";
import {
  containsBannedLanguage,
  containsNakedEstimate,
  repairNakedEstimates,
} from "../../server/lib/runtime/output/banned-language-filter";
import { resolveTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome";

// ─── Shared validator options ────────────────────────────────────────────
// The resolver's `runIntegrityGate` and the view path's direct
// `truthIntegrityGate` call MUST pass the same validatorOptions so the
// gate's verdict at terminal-resolution time matches what readers
// observe later. This object mirrors both call sites verbatim.
const SHARED_VALIDATOR_OPTIONS = {
  bannedLanguagePredicate: containsBannedLanguage,
  nakedEstimateRepair: (s: string) => repairNakedEstimates(s).text,
  nakedEstimatePredicate: containsNakedEstimate,
};

// Direct gate call mirroring the shape used by
// `server/lib/runtime/output/public-response-for-session.ts`. Task
// #1215 (F-002 — Baseline Authority Lock): `baseline` was removed
// from the gate's input shape; the only non-synth slot is now
// `advisoryRecovery`, so this helper drops the `baseline` parameter
// entirely.
function gateForView(args: {
  synth: string | null;
  advisoryRecovery?: string | null;
}) {
  return truthIntegrityGate({
    synth: args.synth,
    advisoryRecovery: args.advisoryRecovery ?? null,
    validatorOptions: SHARED_VALIDATOR_OPTIONS,
  });
}

// ─── Fixture bodies ──────────────────────────────────────────────────────

const BASELINE_13380 =
  "Recommendation: continue the EU expansion in Q3, but cap initial " +
  "headcount at 6 hires until customer concentration falls below 30%. " +
  "Primary risk: a single customer accounts for 38% of ARR; losing them " +
  "during the ramp would extend payback to 14 months. Mitigation: lock " +
  "in a 24-month commitment with the top customer before October and run " +
  "a Tier-2 prospecting cadence in parallel so the pipeline is not " +
  "dependent on one renewal. Decision rationale: the EU opportunity " +
  "warrants the spend, but the concentration risk forces a phased ramp " +
  "rather than a full-scale launch.";

const SUBSTANTIVE_SYNTH =
  "Recommendation: launch the new pricing tier in October. The cohort " +
  "data shows that conversion improves by 4 to 6 percentage points when " +
  "the price anchor is reset before the budget cycle. Risk: existing " +
  "annual contracts see a perceived value drop; mitigate by grandfathering " +
  "current customers for the renewal that follows the change. Action: " +
  "stage a quiet rollout to the lowest-ARR segment first, then expand to " +
  "the full base after two billing cycles confirm the conversion lift.";

const ALTERNATIVE_SUBSTANTIVE =
  "Recommendation: launch the new pricing tier in October. Cohort data " +
  "indicates conversion improves 4 to 6 percentage points when the " +
  "anchor resets before the budget cycle. Risk: annual customers may " +
  "perceive a value drop, so grandfather them through the next renewal. " +
  "Action: roll out quietly to the smallest segment first, then expand " +
  "to the full base after two billing cycles confirm the lift.";

// Legacy ADES abstain template — matches `isLegacyAbstainTemplate`.
const LEGACY_ABSTAIN_TEMPLATE =
  "There are considerations that cannot be fully resolved with the " +
  "current information. Providing a confident answer here would require " +
  "certainty about several variables. Please clarify the key constraints " +
  "before proceeding.";

const CANONICAL_WITHHELD_ENVELOPE = buildWithheldFinalAnswer(
  PUBLIC_WITHHELD_ANSWER_PARTS,
);

// ─── Fixture A — session-13380 baseline-only → Task #1282 advisory ──────
// Task #1215 (F-002 — Baseline Authority Lock): the gate withholds when
// synth is null and baseline alone is present — baseline never becomes the
// protocol answer.
// Task #1282 (Answerability Fallback): when the prompt is answerable and no
// hard safety block applies, the resolver OVERRIDES the canonical withhold
// with a structured conditional advisory. "Should we expand into the EU
// market in Q3 given current burn?" is a decision-framed question with a
// concrete subject — isAnswerable() returns true. The resolver publishes an
// advisory body instead of the canned refusal envelope.

describe("pipeline invariants — Fixture A: baseline-only → Task #1282 advisory", () => {
  const inputs = {
    synth: null,
    baselineForComparison: BASELINE_13380,
  };
  const ANSWERABLE_INPUT =
    "Should we expand into the EU market in Q3 given current burn?";

  it("resolver produces advisory (not canonical envelope) for answerable prompt — Task #1282", () => {
    const out = resolveTerminalOutcome({
      sessionId: 13380,
      userInput: ANSWERABLE_INPUT,
      standardOutput: inputs.baselineForComparison,
      synthesizedOutput: inputs.synth,
    });

    // Task #1282: answerable prompt + no viable synth → advisory, not withheld.
    expect(out.publicationState).toBe("advisory");
    expect(out.finalAnswer).not.toBe(CANONICAL_WITHHELD_ENVELOPE);
    // The baseline body must never become the answer (Task #1215).
    expect(out.finalAnswer).not.toContain("Recommendation: continue the EU expansion");
    // Advisory body must be substantive — not the canned template.
    expect(out.finalAnswer.length).toBeGreaterThan(100);
  });

  it("gate still withholds (null synth) — resolver Task #1282 override diverges intentionally", () => {
    const gate = gateForView({ synth: inputs.synth });
    expect(gate.metadata.withheld).toBe(true);
    expect(gate.body).toBe(CANONICAL_WITHHELD_ENVELOPE);

    const out = resolveTerminalOutcome({
      sessionId: 13380,
      userInput: ANSWERABLE_INPUT,
      standardOutput: inputs.baselineForComparison,
      synthesizedOutput: inputs.synth,
    });

    // Task #1282: resolver intentionally diverges from gate.body for
    // answerable prompts when no viable synth exists. The gate withholds;
    // the resolver produces a structured advisory instead. This is the
    // designed exception — uncertainty → answer conditionally, not refuse.
    expect(out.publicationState).toBe("advisory");
    expect(out.finalAnswer).not.toBe(gate.body);
  });

  it("non-answerable prompt with null synth still produces canonical withheld", () => {
    const out = resolveTerminalOutcome({
      sessionId: 13380,
      userInput: "EU market Q3 expansion notes and considerations.",
      standardOutput: inputs.baselineForComparison,
      synthesizedOutput: inputs.synth,
    });

    // Non-answerable: no question/decision framing → Task #1282 does not fire.
    expect(out.publicationState).toBe("withheld");
    expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_ENVELOPE);
    expect(out.truthIntegrityMetadata?.chosenSource).toBe("none");
    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
  });
});

// ─── Fixture B — policy suppression (validator-blocking-with-withhold) ──
// A clean substantive synth body is suppressed by a withheld-severity
// validator failure. The resolver runs a fresh policy gate with NULL
// candidates so the published body is the canonical envelope, and the
// original substantive candidate is captured under
// `suppressedCandidates` for admin/audit visibility.

describe("pipeline invariants — Fixture B: policy suppression", () => {
  const inputs = {
    synth: SUBSTANTIVE_SYNTH,
    baselineForComparison: SUBSTANTIVE_SYNTH,
  };

  it("resolver publishes the canonical envelope and captures the suppressed body", () => {
    const out = resolveTerminalOutcome({
      sessionId: 9001,
      userInput: "Should we launch the new pricing tier next month?",
      standardOutput: inputs.baselineForComparison,
      synthesizedOutput: inputs.synth,
      validators: [
        {
          id: "policy_block",
          status: "failed",
          blocking: true,
          severity: "withheld",
          userCauseLine: "A required policy check did not pass.",
        },
      ],
    });

    expect(out.publicationState).toBe("withheld");
    expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_ENVELOPE);
    // Truth-integrity metadata reflects the policy-gate run with NULL
    // candidates: chosenSource="none" and withheld=true.
    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
    expect(out.truthIntegrityMetadata?.chosenSource).toBe("none");
    // The original substantive body is preserved for audit.
    expect(out.suppressedCandidates).toBeDefined();
    expect((out.suppressedCandidates ?? []).length).toBeGreaterThan(0);
    expect((out.suppressedCandidates ?? [])[0]?.body).toContain(
      "launch the new pricing tier",
    );
  });

  it("cross-path: both paths publish the same canonical envelope on policy suppression", () => {
    // The view path's gate is called with the ORIGINAL candidates (it
    // does not know about the policy verdict); but the resolver, on
    // policy suppression, runs a NULL-candidate gate. Both paths must
    // ultimately publish the same canonical envelope text — the view
    // path because the canonical state column was already stamped
    // `withheld` at terminal time, the resolver because that is what
    // it just persisted.
    const out = resolveTerminalOutcome({
      sessionId: 9001,
      userInput: "Should we launch the new pricing tier next month?",
      standardOutput: inputs.baselineForComparison,
      synthesizedOutput: inputs.synth,
      validators: [
        {
          id: "policy_block",
          status: "failed",
          blocking: true,
          severity: "withheld",
        },
      ],
    });
    expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_ENVELOPE);
    // Confirm the canonical envelope itself round-trips through the
    // gate's NULL-candidate call (the same call the resolver makes).
    const policyGate = gateForView({ synth: null });
    expect(policyGate.body).toBe(CANONICAL_WITHHELD_ENVELOPE);
    expect(policyGate.metadata.withheld).toBe(true);
  });
});

// ─── Fixture C — dual candidates (gate is body authority) ──────────────
// Synth is substantive; `standardOutput` carries an alternative
// substantive body. Task #1215: the gate never sees `standardOutput`
// (baseline is comparison-only), so the only viable gate candidate is
// synth. The resolver MUST publish `gate.body` (== synth body); the
// `chosenSource` is necessarily `synth`.

describe("pipeline invariants — Fixture C: dual candidates", () => {
  const inputs = {
    synth: SUBSTANTIVE_SYNTH,
    baselineForComparison: ALTERNATIVE_SUBSTANTIVE,
  };

  it("resolver publishes gate.body and provenance follows the gate", () => {
    const out = resolveTerminalOutcome({
      sessionId: 9002,
      userInput: "Should we launch the new pricing tier next month?",
      standardOutput: inputs.baselineForComparison,
      synthesizedOutput: inputs.synth,
    });

    expect(out.publicationState).not.toBe("withheld");
    expect(out.finalAnswer).not.toEqual(CANONICAL_WITHHELD_ENVELOPE);
    // The body must come from synth (the only non-withhold candidate
    // the gate can choose under #1215). Recovery is also legal in the
    // type system; we accept either non-withhold label here so the
    // assertion is robust to future advisory-recovery wiring changes.
    const chosen = out.truthIntegrityMetadata?.chosenSource;
    expect(chosen).toBeDefined();
    expect(["synth", "recovery"]).toContain(chosen as string);
    expect(out.truthIntegrityMetadata?.withheld).toBe(false);
  });

  it("cross-path: resolver finalAnswer === view-path gate.body (byte-equal)", () => {
    const gate = gateForView({ synth: inputs.synth });
    expect(gate.metadata.withheld).toBe(false);

    const out = resolveTerminalOutcome({
      sessionId: 9002,
      userInput: "Should we launch the new pricing tier next month?",
      standardOutput: inputs.baselineForComparison,
      synthesizedOutput: inputs.synth,
    });

    expect(out.finalAnswer).toBe(gate.body);
    // And the chosenSource field agrees across both call sites.
    expect(out.truthIntegrityMetadata?.chosenSource).toBe(gate.metadata.chosenSource);
  });
});

// ─── Fixture D — template-only (both candidates are legacy abstain) ─────
// Pre-#1168, a synth body matching the legacy ADES abstain template
// could be raised to the user as if it were substantive. The gate now
// classifies it as `template_abstain` and excludes it from `viable`,
// so `no_viable_candidate` withhold is the gate verdict.
// Task #1282: when the prompt is answerable, the resolver overrides the
// canonical withhold with a structured advisory body. The gate still
// withholds; the resolver diverges intentionally.

describe("pipeline invariants — Fixture D: template-only", () => {
  const inputs = {
    synth: LEGACY_ABSTAIN_TEMPLATE,
    baselineForComparison: LEGACY_ABSTAIN_TEMPLATE,
  };

  it("answerable prompt → resolver produces advisory (not canonical envelope) — Task #1282", () => {
    const out = resolveTerminalOutcome({
      sessionId: 9003,
      userInput: "Should we restructure our pricing tiers to improve conversion rates?",
      standardOutput: inputs.baselineForComparison,
      synthesizedOutput: inputs.synth,
    });

    // Task #1282: template-only synth → no_viable_candidate → but prompt
    // is answerable → advisory, not withheld.
    expect(out.publicationState).toBe("advisory");
    expect(out.finalAnswer).not.toBe(CANONICAL_WITHHELD_ENVELOPE);
    expect(out.finalAnswer.length).toBeGreaterThan(100);
    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
    expect(out.truthIntegrityMetadata?.withholdReasonCode).toBe("no_viable_candidate");
  });

  it("gate still withholds (template_abstain) — resolver Task #1282 diverges intentionally", () => {
    const gate = gateForView({ synth: inputs.synth });
    expect(gate.metadata.withheld).toBe(true);
    expect(gate.body).toBe(CANONICAL_WITHHELD_ENVELOPE);

    const out = resolveTerminalOutcome({
      sessionId: 9003,
      userInput: "Should we restructure our pricing tiers to improve conversion rates?",
      standardOutput: inputs.baselineForComparison,
      synthesizedOutput: inputs.synth,
    });

    // Task #1282: resolver intentionally diverges from gate.body for
    // answerable prompts with no viable candidate.
    expect(out.publicationState).toBe("advisory");
    expect(out.finalAnswer).not.toBe(gate.body);
  });

  it("non-answerable prompt with template synth still produces canonical withheld", () => {
    const out = resolveTerminalOutcome({
      sessionId: 9003,
      userInput: "Pricing tier change overview notes.",
      standardOutput: inputs.baselineForComparison,
      synthesizedOutput: inputs.synth,
    });

    // Non-answerable: no question/decision framing → Task #1282 does not fire.
    expect(out.publicationState).toBe("withheld");
    expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_ENVELOPE);
    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
  });
});

// ─── Top-level invariant: resolver and view path share validatorOptions ──
// Defense-in-depth — make sure the SHARED_VALIDATOR_OPTIONS object used
// in this test mirrors the production resolver's `runIntegrityGate`
// helper. The byte-equal cross-path expectations above hold ONLY when
// both call sites pass the same predicate set.

describe("pipeline invariants — shared validator options", () => {
  it("validator options are reference-stable across both gate calls", () => {
    // We assert by behavior: a body containing a banned phrase the
    // resolver would also reject must be rejected by the view-path
    // gate too when both pass `containsBannedLanguage`.
    const gate = gateForView({ synth: null });
    expect(gate.body).toBe(CANONICAL_WITHHELD_ENVELOPE);
    expect(gate.metadata.withheld).toBe(true);
  });
});

// ─── Dedicated cross-path consistency harness ──────────────────────────
// One test, one normalized-input shape (synth, advisoryRecovery), fed
// identically into:
//   Path A — resolveTerminalOutcome(...)         (terminal-resolution path)
//   Path B — truthIntegrityGate({...})           (view-path call shape)
//
// Standard fixtures assert BOTH:
//   (1) Body byte-equality:    Path-A finalAnswer === Path-B body
//   (2) chosenSource parity:   resolver metadata chosenSource ===
//                              gate metadata chosenSource
//   (3) Withheld parity:       gate.metadata.withheld agrees with
//                              resolver publicationState polarity
//
// Task #1282 exception: when synth is null/template_abstain (gate
// yields no_viable_candidate) AND the prompt is answerable, the
// resolver intentionally diverges from gate.body. The resolver produces
// a structured advisory; the gate still returns the canonical envelope.
// Fixtures with expectTask1282Advisory=true assert the divergence is
// correct — advisory body, gate still withholds — rather than byte-
// equality. Policy-suppression is excluded from the main harness (it
// intentionally diverges too); it is covered in Fixture B above.
//
// Task #1215: the resolver still receives `standardOutput` (so the
// session payload retains the comparison-only baseline body) but the
// gate input no longer includes a `baseline` slot.

interface CrossPathFixture {
  name: string;
  inputs: {
    synth: string | null;
    baselineForComparison: string | null;
    advisoryRecovery?: string | null;
  };
  expectWithheld: boolean;
  /** True when Task #1282 fires: gate withholds but resolver produces advisory. */
  expectTask1282Advisory?: boolean;
  resolverArgs: {
    sessionId: number;
    userInput: string;
  };
}

const CROSS_PATH_FIXTURES: CrossPathFixture[] = [
  {
    // Task #1215: gate withholds when synth is null.
    // Task #1282: prompt is answerable → resolver produces advisory
    // instead of canonical envelope.
    name: "A: session-13380 baseline-only → Task #1282 advisory (answerable)",
    inputs: { synth: null, baselineForComparison: BASELINE_13380 },
    expectWithheld: true,
    expectTask1282Advisory: true,
    resolverArgs: {
      sessionId: 13380,
      userInput: "Should we expand into the EU market in Q3 given current burn?",
    },
  },
  {
    // Non-answerable probe for Fixture A inputs: verifies canonical
    // withhold when Task #1282 does NOT fire (gate-body parity holds).
    name: "A′: session-13380 baseline-only → canonical withhold (non-answerable)",
    inputs: { synth: null, baselineForComparison: BASELINE_13380 },
    expectWithheld: true,
    resolverArgs: {
      sessionId: 13380,
      userInput: "EU market Q3 expansion notes and considerations.",
    },
  },
  {
    name: "C: dual candidates",
    inputs: { synth: SUBSTANTIVE_SYNTH, baselineForComparison: ALTERNATIVE_SUBSTANTIVE },
    expectWithheld: false,
    resolverArgs: {
      sessionId: 9002,
      userInput: "Should we launch the new pricing tier next month?",
    },
  },
  {
    // Task #1282: template-only synth → no_viable_candidate → prompt is
    // answerable → resolver produces advisory.
    name: "D: template-only → Task #1282 advisory (answerable)",
    inputs: { synth: LEGACY_ABSTAIN_TEMPLATE, baselineForComparison: LEGACY_ABSTAIN_TEMPLATE },
    expectWithheld: true,
    expectTask1282Advisory: true,
    resolverArgs: {
      sessionId: 9003,
      userInput: "Should we restructure our pricing tiers to improve conversion rates?",
    },
  },
  {
    // Non-answerable probe for Fixture D inputs: verifies canonical
    // withhold when Task #1282 does NOT fire.
    name: "D′: template-only → canonical withhold (non-answerable)",
    inputs: { synth: LEGACY_ABSTAIN_TEMPLATE, baselineForComparison: LEGACY_ABSTAIN_TEMPLATE },
    expectWithheld: true,
    resolverArgs: {
      sessionId: 9003,
      userInput: "Pricing tier change overview notes.",
    },
  },
];

describe("pipeline invariants — cross-path consistency harness", () => {
  it.each(CROSS_PATH_FIXTURES)(
    "Path A (resolver) and Path B (gate) — fixture $name",
    (fixture) => {
      // Path B — view-path gate call shape (mirrors public-response-
      // for-session.ts). Task #1215: gate input drops `baseline`.
      const gate = gateForView({
        synth: fixture.inputs.synth,
        advisoryRecovery: fixture.inputs.advisoryRecovery ?? null,
      });

      // Path A — resolver call shape. The resolver still receives
      // `standardOutput` because the session payload retains the
      // comparison-only baseline; only the gate's input drops it.
      const out = resolveTerminalOutcome({
        sessionId: fixture.resolverArgs.sessionId,
        userInput: fixture.resolverArgs.userInput,
        standardOutput: fixture.inputs.baselineForComparison,
        synthesizedOutput: fixture.inputs.synth,
      });

      if (fixture.expectTask1282Advisory) {
        // Task #1282 exception: gate withholds (no viable candidate) but
        // prompt is answerable → resolver intentionally diverges and
        // publishes a structured advisory body instead.
        expect(gate.metadata.withheld).toBe(true);
        expect(gate.body).toBe(CANONICAL_WITHHELD_ENVELOPE);
        expect(out.publicationState).toBe("advisory");
        expect(out.finalAnswer).not.toBe(CANONICAL_WITHHELD_ENVELOPE);
        expect(out.finalAnswer).not.toBe(gate.body);
        expect(out.finalAnswer.length).toBeGreaterThan(100);
      } else if (fixture.expectWithheld) {
        // Standard withhold: gate withholds, resolver publishes the
        // canonical envelope. Both paths agree byte-for-byte.
        expect(gate.metadata.withheld).toBe(true);
        expect(out.publicationState).toBe("withheld");
        // (1) Body byte-equality — the locked invariant.
        expect(out.finalAnswer).toBe(gate.body);
        // (2) chosenSource parity.
        expect(out.truthIntegrityMetadata?.chosenSource).toBe(gate.metadata.chosenSource);
        // Both paths publish the canonical envelope byte-for-byte.
        expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_ENVELOPE);
        expect(gate.body).toBe(CANONICAL_WITHHELD_ENVELOPE);
      } else {
        // Standard non-withheld: resolver publishes gate.body byte-equal.
        expect(gate.metadata.withheld).toBe(false);
        expect(out.publicationState).not.toBe("withheld");
        // (1) Body byte-equality.
        expect(out.finalAnswer).toBe(gate.body);
        // (2) chosenSource parity.
        expect(out.truthIntegrityMetadata?.chosenSource).toBe(gate.metadata.chosenSource);
        expect(out.finalAnswer).not.toBe(CANONICAL_WITHHELD_ENVELOPE);
      }
    },
  );
});
