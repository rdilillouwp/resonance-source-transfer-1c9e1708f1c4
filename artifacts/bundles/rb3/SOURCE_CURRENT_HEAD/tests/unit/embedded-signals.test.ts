/**
 * Unit tests for the task-#965 artifact-intelligence embedded signals.
 *
 * Coverage (per spec, step 10):
 *   - vague-decisive-factor rejection
 *   - decisive-factor causality check
 *   - scope-boundary suppression in factual / low-variance contexts
 *   - scope-boundary presence in assumption-dependent / misuse-prone contexts
 *   - evidence-basis vs confidence-posture coherence (assumptions-only
 *     authority constraint downgrades High/Strong)
 *   - honest-reversibility omission when the action is ambiguous
 *   - no-forced-answer downgrade behavior
 *   - falsifiability quality-gate rejection (trivial / extreme-unlikely /
 *     non-material)
 *   - falsifiability structured-storage round-trip when accepted
 *   - sanitization suppression
 *   - signal-priority rendering (verdict + action remain anchors)
 *   - no new top-level sections introduced
 */

import { describe, test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import type {
  InternalAssessment,
  PublicResponse,
} from "../../shared/canonical-types";
import {
  validateDecisiveFactor,
  validateScopeBoundary,
  applyEvidenceBasis,
  validateReversibility,
  validateFalsifiability,
  formatFalsifiabilitySentence,
  passesNoForcedAnswer,
  hasCoherentAction,
} from "../../server/lib/runtime/output/embedded-signals";
import { assemblePublicResponseUnflagged, makePublicationAuthority } from "../../server/lib/runtime/output/public-response-assembler";
import { PublicResponseCard } from "../../client/src/components/PublicResponseCard";
import { PUBLIC_RESPONSE_FIXTURES } from "../../client/src/lib/public-response-fixtures";

function baseAssessment(overrides: Partial<InternalAssessment> = {}): InternalAssessment {
  return {
    complexity: "moderate",
    answerability: "qualified",
    supportSignals: ["Evidence base is partially grounded"],
    weaknessSignals: [],
    missingInputs: [],
    challengeFindings: [],
    ...overrides,
  };
}

// ─── Decisive factor ──────────────────────────────────────────────────────

describe("validateDecisiveFactor — vague rejection", () => {
  for (const vague of [
    "Stronger overall",
    "Better overall in most cases",
    "Several reasons drove the call",
    "Various factors mattered most here",
    "It depends on context",
    "Generally the right move",
  ]) {
    test(`rejects: ${vague}`, () => {
      expect(validateDecisiveFactor(vague)).toBeUndefined();
    });
  }

  test("rejects multi-driver chains", () => {
    expect(
      validateDecisiveFactor(
        "Cash runway is short, churn is rising, and the renewal is uncertain",
      ),
    ).toBeUndefined();
  });

  test("accepts a singular, specific driver", () => {
    expect(
      validateDecisiveFactor(
        "Unverified supplier cost risk outweighs revenue stability.",
      ),
    ).toBe("Unverified supplier cost risk outweighs revenue stability.");
  });
});

describe("validateDecisiveFactor — causality", () => {
  test("suppresses when changing the factor would not change the decision", () => {
    expect(
      validateDecisiveFactor(
        "Unverified supplier cost risk outweighs revenue stability.",
        { causallyLinked: false },
      ),
    ).toBeUndefined();
  });
  test("retains when causally linked", () => {
    expect(
      validateDecisiveFactor(
        "Unverified supplier cost risk outweighs revenue stability.",
        { causallyLinked: true },
      ),
    ).toBeTruthy();
  });
});

// ─── Scope boundary ───────────────────────────────────────────────────────

describe("validateScopeBoundary", () => {
  const sentence =
    "This applies to the current renewal cycle; it does not account for a parallel offer.";

  test("suppresses when boundary not required (factual / low-variance)", () => {
    expect(
      validateScopeBoundary(sentence, { boundaryRequired: false }),
    ).toBeUndefined();
  });

  test("emits when boundary is required (assumption-dependent / misuse-prone)", () => {
    expect(
      validateScopeBoundary(sentence, { boundaryRequired: true }),
    ).toBe(sentence);
  });

  test("rejects empty / too-short candidate even when required", () => {
    expect(validateScopeBoundary("nope", { boundaryRequired: true })).toBeUndefined();
  });
});

// ─── Evidence basis vs posture ────────────────────────────────────────────

describe("applyEvidenceBasis — authority constraint", () => {
  test("downgrades strongly_supported when only assumptions/inferred are present", () => {
    const r = applyEvidenceBasis(["assumptions", "inferred_patterns"], "strongly_supported");
    expect(r.posture).toBe("useful_but_conditional");
    expect(r.downgraded).toBe(true);
    expect(r.evidenceBasis).toEqual(["assumptions", "inferred_patterns"]);
  });

  test("retains strongly_supported when verified data is present", () => {
    const r = applyEvidenceBasis(["verified_data", "assumptions"], "strongly_supported");
    expect(r.posture).toBe("strongly_supported");
    expect(r.downgraded).toBe(false);
    expect(r.evidenceBasis).toEqual(["verified_data", "assumptions"]);
  });

  test("returns no signal when no categories are present", () => {
    const r = applyEvidenceBasis(undefined, "useful_but_conditional");
    expect(r.evidenceBasis).toBeUndefined();
    expect(r.downgraded).toBe(false);
  });

  test("normalizes to canonical order and deduplicates", () => {
    const r = applyEvidenceBasis(
      ["inferred_patterns", "verified_data", "verified_data", "assumptions"],
      "useful_but_conditional",
    );
    expect(r.evidenceBasis).toEqual(["verified_data", "assumptions", "inferred_patterns"]);
  });
});

// ─── Reversibility ────────────────────────────────────────────────────────

describe("validateReversibility", () => {
  test("omits when ambiguous (null)", () => {
    expect(validateReversibility(null)).toBeUndefined();
  });
  test("omits when undefined", () => {
    expect(validateReversibility(undefined)).toBeUndefined();
  });
  test("passes through valid class", () => {
    expect(validateReversibility("irreversible")).toBe("irreversible");
  });
});

// ─── Falsifiability ───────────────────────────────────────────────────────

describe("validateFalsifiability — quality gate", () => {
  test("rejects trivial conditions", () => {
    expect(
      validateFalsifiability({
        condition: "if conditions change",
        timeframe: "soon",
        expectedImpact: "the call flips",
      }),
    ).toBeUndefined();
  });

  test("rejects extreme-unlikely conditions", () => {
    expect(
      validateFalsifiability({
        condition: "a black swan event hits the supply chain",
        timeframe: "next quarter",
        expectedImpact: "the recommendation collapses",
      }),
    ).toBeUndefined();
  });

  test("rejects non-material expectedImpact", () => {
    expect(
      validateFalsifiability({
        condition: "the supplier raises unit price by more than 12 percent",
        timeframe: "next 30 days",
        expectedImpact: "no real impact on the call",
      }),
    ).toBeUndefined();
  });

  test("accepts a specific, observable, material condition", () => {
    const accepted = validateFalsifiability({
      condition: "the supplier issues a 30-day termination notice",
      timeframe: "next 14 days",
      expectedImpact: "the negotiation closes and the recommendation flips to exit-planning",
    });
    expect(accepted).toBeTruthy();
    // Round-trip: structured fields preserved.
    expect(accepted!.condition.length).toBeGreaterThan(0);
    expect(accepted!.timeframe).toBe("next 14 days");
    expect(accepted!.expectedImpact.length).toBeGreaterThan(0);
  });

  test("formatted sentence matches the spec template", () => {
    const r = {
      condition: "the supplier issues a termination notice",
      timeframe: "the next 14 days",
      expectedImpact: "the negotiation path closes",
    };
    expect(formatFalsifiabilitySentence(r)).toBe(
      "This conclusion would likely be wrong if the supplier issues a termination notice occurs within the next 14 days.",
    );
  });
});

// ─── No-forced-answer rule ────────────────────────────────────────────────

describe("passesNoForcedAnswer", () => {
  const okResponse: PublicResponse = {
    confidencePosture: "useful_but_conditional",
    confidenceReason: "ok",
    answer: "Negotiate the renewal first; do not walk yet.",
    decisiveFactor: "The renewal opportunity is still open.",
  };

  test("passes when answer + decisive factor + action verb are present", () => {
    expect(passesNoForcedAnswer(okResponse).ok).toBe(true);
  });

  test("fails when no answer is present", () => {
    expect(passesNoForcedAnswer({ ...okResponse, answer: undefined }).ok).toBe(false);
  });

  test("fails when no decisive factor is present", () => {
    expect(passesNoForcedAnswer({ ...okResponse, decisiveFactor: undefined }).ok).toBe(false);
  });

  test("fails when answer carries no coherent action", () => {
    expect(
      passesNoForcedAnswer({
        ...okResponse,
        answer: "The situation is interesting and worth thinking about further.",
      }).ok,
    ).toBe(false);
  });

  test("always passes for honest_failure (already downgraded)", () => {
    expect(
      passesNoForcedAnswer({
        confidencePosture: "not_enough_signal",
        confidenceReason: "no signal",
      }).ok,
    ).toBe(true);
  });

  test("hasCoherentAction recognizes imperative verbs", () => {
    expect(hasCoherentAction("Negotiate first.")).toBe(true);
    expect(hasCoherentAction("Stabilize cash before deciding.")).toBe(true);
    expect(hasCoherentAction("It is what it is.")).toBe(false);
  });
});

// ─── Assembler integration: downgrade + coherence ─────────────────────────

describe("assembler — no-forced-answer downgrade", () => {
  test("downgrades qualified to honest_failure when decisive factor is missing", () => {
    const r = assemblePublicResponseUnflagged(
      // engaging artifact-intelligence by supplying a candidate that fails
      baseAssessment({
        // Intentionally vague so it gets rejected and we end up missing it.
        decisiveFactorCandidate: "stronger overall",
        boundaryRequired: false,
      }),
      "Negotiate first; walking is the wrong default move.",
      makePublicationAuthority(null, null),
    );
    expect(r.confidencePosture).toBe("not_enough_signal");
    expect(r.answer).toBeUndefined();
  });

  test("preserves qualified when all required signals are present + valid", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({
        decisiveFactorCandidate:
          "The renewal opportunity is still open and no replacement counterparty is queued.",
        recommendedActionReversibility: "costly_to_reverse",
      }),
      "Negotiate first; walking is the wrong default move.",
      makePublicationAuthority("advisory", null),
    );
    expect(r.confidencePosture).toBe("useful_but_conditional");
    expect(r.decisiveFactor).toBeTruthy();
    expect(r.reversibility).toBe("costly_to_reverse");
  });
});

describe("assembler — evidence-vs-posture coherence", () => {
  test("downgrades strongly_supported posture when only assumptions are present", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({
        answerability: "strong",
        evidenceCategories: ["assumptions", "inferred_patterns"],
        decisiveFactorCandidate:
          "Strong evidence supports leaning toward immediate negotiation over delay.",
      }),
      "Negotiate now to lock terms.",
      makePublicationAuthority("certified", null),
    );
    // Coherence drops strongly_supported → useful_but_conditional.
    expect(r.confidencePosture).toBe("useful_but_conditional");
    expect(r.evidenceBasis).toEqual(["assumptions", "inferred_patterns"]);
  });
});

describe("assembler — sanitization suppression of embedded signals", () => {
  test("strips decisive factor when it carries banned language", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({
        decisiveFactorCandidate: "The flawless renewal opportunity drives this.",
        recommendedActionReversibility: "reversible",
      }),
      "Negotiate first; do not walk yet.",
      makePublicationAuthority(null, null),
    );
    expect(r.decisiveFactor).toBeUndefined();
    // Once decisive factor is stripped, no-forced-answer downgrades the run.
    expect(r.confidencePosture).toBe("not_enough_signal");
  });
});

// ─── Render-time invariants ───────────────────────────────────────────────

describe("PublicResponseCard — embedded signals rendering", () => {
  const fixture = PUBLIC_RESPONSE_FIXTURES.find(f => f.id === "edge-embedded-signals")!;

  test("renders decisive factor inside the answer block", () => {
    const html = renderToStaticMarkup(createElement(PublicResponseCard, { response: fixture.response }));
    expect(html).toContain('data-testid="text-decisive-factor"');
    expect(html).toContain('data-testid="text-reversibility"');
    expect(html).toContain('data-testid="text-falsifiability"');
    expect(html).toContain('data-testid="text-evidence-basis"');
    expect(html).toContain('data-testid="text-scope-boundary"');
  });

  test("does NOT introduce new top-level sections — embedded only", () => {
    const html = renderToStaticMarkup(createElement(PublicResponseCard, { response: fixture.response }));
    // The seven canonical block test ids are the only top-level <section>s
    // the card may emit. New embedded signals must NOT appear as their own
    // block-* test ids.
    // We're checking only top-level block roots (block-foo), not their nested
    // -title / -body suffix children which are part of the parent block.
    const blockMatches = Array.from(
      html.matchAll(/data-testid="(block-[a-z-]+)"/g),
    ).map(m => m[1]);
    const allowed = new Set([
      "block-answer",
      "block-answer-title",
      "block-confidence-posture",
      "block-why",
      "block-why-title",
      "block-weakens",
      "block-weakens-title",
      "block-challenge",
      "block-challenge-title",
      "block-change",
      "block-change-title",
      "block-next",
      "block-next-title",
      "block-failure-frame",
      "block-failure-frame-title",
    ]);
    for (const m of blockMatches) {
      expect(allowed.has(m)).toBe(true);
    }
  });

  test("artifacts without embedded signals look unchanged", () => {
    const legacy = PUBLIC_RESPONSE_FIXTURES.find(f => f.id === "qualified-business")!;
    const html = renderToStaticMarkup(createElement(PublicResponseCard, { response: legacy.response }));
    expect(html).not.toContain("text-decisive-factor");
    expect(html).not.toContain("text-reversibility");
    expect(html).not.toContain("text-falsifiability");
    expect(html).not.toContain("text-evidence-basis");
    expect(html).not.toContain("text-scope-boundary");
  });

  test("signal-priority: verdict + action guidance remain the visual anchors", () => {
    // The answer block (verdict + action) must appear before any embedded
    // confidence-block signals (evidence basis / scope boundary) in DOM
    // order. This is the meta rule: embedded signals support, never compete.
    const html = renderToStaticMarkup(createElement(PublicResponseCard, { response: fixture.response }));
    const answerIdx = html.indexOf('data-testid="block-answer"');
    const confIdx = html.indexOf('data-testid="block-confidence-posture"');
    const evidenceIdx = html.indexOf('data-testid="text-evidence-basis"');
    const scopeIdx = html.indexOf('data-testid="text-scope-boundary"');
    expect(answerIdx).toBeGreaterThan(-1);
    expect(answerIdx).toBeLessThan(confIdx);
    expect(confIdx).toBeLessThan(evidenceIdx);
    expect(confIdx).toBeLessThan(scopeIdx);
  });
});
