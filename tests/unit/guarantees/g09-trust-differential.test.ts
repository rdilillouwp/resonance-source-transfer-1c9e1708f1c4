// ═══════════════════════════════════════════════════════════════════════════
// G9 — Trust signals causally drive the publication outcome.
//
// User-visible claim: flipping a REAL trust-degradation signal changes the
// published outcome for otherwise-identical work — the label is a function
// of measured trust, not of presentation.
//
// P1 (causal production): resolveCanonicalPublication maps the session's AI
//     blob + synthesized output through the trust gates to the canonical
//     (publicationState, finalStatus, outputStatus) tuple. The differential
//     tests below hold EVERYTHING constant except one trust signal and
//     observe the label change.
// P2 (receipt provability): the resolver is pure over its inputs — the same
//     receipt reproduces the same tuple on every re-run, and trust-
//     extraction failure fail-closes to non-certified.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  resolveCanonicalPublication,
  type CanonicalPublicationInputs,
} from "../../../server/lib/runtime/output/canonical-publication-decision";
import {
  cleanTrustAi,
  throwingAi,
  SUBSTANTIVE_OUTPUT,
  SHORT_OUTPUT,
  FULL_COVERAGE,
} from "./fixtures";

/** cleanTrustAi with ONE deterministic trust signal flipped: the surviving
 *  hypothesis failed its adversarial challenge and the failure was not
 *  repaired. This is a certification-forbidding + force-degrading signal. */
function adversarialFailedAi(): Record<string, unknown> {
  const ai = cleanTrustAi();
  const dc = ai.deterministicCognition as Record<string, unknown>;
  dc.hypotheses = [
    { adversarial_result: { verdict: "fail" }, scores: { assumption_fragility: 0 } },
  ];
  const cta = ai.cognitiveTrustAssessment as Record<string, unknown>;
  cta.adversarialSurvived = false;
  return ai;
}

function inputs(
  ai: Record<string, unknown>,
  synthesizedOutput: string,
): CanonicalPublicationInputs {
  return {
    ai,
    synthesizedOutput,
    finalPublicAnswerSource: "synthesizer",
    resolverFiredIntegrityGate: false,
    executionCoverage: FULL_COVERAGE,
  };
}

function tuple(r: ReturnType<typeof resolveCanonicalPublication>) {
  return {
    publicationState: r.publicationState,
    finalStatus: r.finalStatus,
    outputStatus: r.outputStatus,
  };
}

describe("G9/P1 — one flipped trust signal changes the published label for identical work", () => {
  it("clean trust + substantive output → (certified, certified, delivered)", () => {
    const r = resolveCanonicalPublication(inputs(cleanTrustAi(), SUBSTANTIVE_OUTPUT));
    expect(tuple(r)).toEqual({
      publicationState: "certified",
      finalStatus: "certified",
      outputStatus: "delivered",
    });
  });

  it("IDENTICAL output, adversarial failure flipped on → (advisory, degraded, delivered)", () => {
    const r = resolveCanonicalPublication(inputs(adversarialFailedAi(), SUBSTANTIVE_OUTPUT));
    expect(tuple(r)).toEqual({
      publicationState: "advisory",
      finalStatus: "degraded",
      outputStatus: "delivered",
    });
  });

  it("differential: the ONLY changed input is the trust signal — and the label moves with it", () => {
    const clean = resolveCanonicalPublication(inputs(cleanTrustAi(), SUBSTANTIVE_OUTPUT));
    const degraded = resolveCanonicalPublication(inputs(adversarialFailedAi(), SUBSTANTIVE_OUTPUT));
    expect(clean.publicationState).toBe("certified");
    expect(degraded.publicationState).not.toBe("certified");
  });

  it("trust-degraded with NO substantive output → withheld (nothing releasable, not even advisory)", () => {
    const r = resolveCanonicalPublication(inputs(adversarialFailedAi(), SHORT_OUTPUT));
    expect(tuple(r)).toEqual({
      publicationState: "withheld",
      finalStatus: "certified",
      outputStatus: "withheld",
    });
  });
});

describe("G9/P2 — the resolver is pure, deterministic, and fail-closed", () => {
  it("re-running the resolver on the same receipt reproduces the identical tuple (5x)", () => {
    const first = tuple(resolveCanonicalPublication(inputs(adversarialFailedAi(), SUBSTANTIVE_OUTPUT)));
    for (let i = 0; i < 5; i++) {
      expect(
        tuple(resolveCanonicalPublication(inputs(adversarialFailedAi(), SUBSTANTIVE_OUTPUT))),
      ).toEqual(first);
    }
  });

  it("trust-extraction FAILURE fail-closes: substantive output is released as advisory, never certified", () => {
    const r = resolveCanonicalPublication(inputs(throwingAi(), SUBSTANTIVE_OUTPUT));
    expect(tuple(r)).toEqual({
      publicationState: "advisory",
      finalStatus: "degraded",
      outputStatus: "delivered",
    });
  });

  it("trust-extraction FAILURE with no substantive output → withheld", () => {
    const r = resolveCanonicalPublication(inputs(throwingAi(), SHORT_OUTPUT));
    expect(r.publicationState).toBe("withheld");
  });

  it("cross-case invariant: NO degraded or fail-closed case ever resolves to certified", () => {
    const cases = [
      resolveCanonicalPublication(inputs(adversarialFailedAi(), SUBSTANTIVE_OUTPUT)),
      resolveCanonicalPublication(inputs(adversarialFailedAi(), SHORT_OUTPUT)),
      resolveCanonicalPublication(inputs(throwingAi(), SUBSTANTIVE_OUTPUT)),
      resolveCanonicalPublication(inputs(throwingAi(), SHORT_OUTPUT)),
    ];
    for (const r of cases) {
      expect(r.publicationState).not.toBe("certified");
    }
  });
});
