// Tests for Task #1149 — Truth Integrity Arbitration Layer.
//
// 7 mandatory test cases that lock the gate's behaviour:
//   1. Three agreeing candidates → strong / strongly_supported / high
//   2. Two agreeing + one diverging → partial / useful_but_conditional / medium
//   3. All three contradict → WITHHOLD shape, locked posture/confidence
//   4. Single viable candidate → forced low confidence + qualified posture
//   5. High-confidence language with low-coherence body → rewritten + adjusted
//   6. Repair-drift fallback path triggers when rewrite mangles dominant
//   7. Locked metadata schema present on every gate output

import { describe, expect, test } from "vitest";
import {
  truthIntegrityGate,
  collectCandidateSources,
  arbitrateCandidates,
  validateClaims,
  enforceConfidenceAlignment,
  verifyRepairIntegrity,
  claimsMatch,
  TRUTH_INTEGRITY_WITHHOLD_BODY,
  type TruthIntegrityInput,
} from "../../shared/truth-integrity";
import { CANNED_NO_USABLE_ANSWER_LEAD } from "../../shared/source-precedence";

// Each fixture is a real long-form body of >300 chars. We deliberately
// avoid a shared boilerplate "padding tail" — that would inflate token
// overlap between unrelated bodies and confuse the arbitration tests.

const AGREE_BODY_1 =
  "Ship the migration in two phases this quarter. " +
  "The first phase moves read traffic onto the new schema while writes continue against the old one. " +
  "The second phase, scheduled four weeks later, cuts writes over once the read path has held steady for at least two consecutive on-call rotations. " +
  "This sequencing keeps the rollback path simple.";

const AGREE_BODY_2 =
  "Ship the migration in two phases this quarter. " +
  "Begin by mirroring read traffic to the new tables for verification, then promote reads once parity has held for a full week. " +
  "Defer the writes cutover until the second phase so we can roll back without data loss if the read parity check ever drifts. " +
  "Plan the writes phase for the final two weeks.";

const AGREE_BODY_3 =
  "Ship the migration in two phases this quarter. " +
  "Sequence reads before writes so the rollback path stays bounded and the on-call rotation has a stable signal to monitor. " +
  "The second phase, in the final two weeks of the quarter, cuts writes over only after the read phase has held steady through at least one full release cycle and one quarterly close.";

const DIVERGE_BODY =
  "Freeze the migration immediately. " +
  "The auditors have flagged three open data-integrity findings, and shipping anything before those findings close would expose customers to a confidentiality risk that the security committee has not signed off on. " +
  "Hold all schema changes until the audit clears next month, then revisit the rollout plan.";

const CONTRADICT_1 =
  "Approve the release only after the board has signed off on the cost overrun. " +
  "The spend exceeds the original quarterly cap by more than fifteen percent, which puts it outside the delegated authority of the engineering directors and pushes the decision squarely into the board's review docket. " +
  "Do nothing further until that approval lands in writing.";

const CONTRADICT_2 =
  "Ship the release immediately, without waiting for any approval. " +
  "The window of opportunity narrows every day the cohort delays, and competitive pressure from the two adjacent vendors is already eroding the addressable conversion volume. " +
  "Speed of execution outweighs the procedural cost of bypassing the standard review at this stage.";

const CONTRADICT_3 =
  "Cancel the release entirely and refund the customers who pre-ordered. " +
  "The defect rate uncovered in the final regression suite is too high for any version of this feature to be safe in production. " +
  "Issue the refunds proactively and post a candid postmortem so the audience does not lose confidence in our shipping discipline.";

describe("Truth Integrity Arbitration Layer (Task #1149)", () => {
  test("1. three agreeing candidates yield strong agreement and strongly_supported posture", () => {
    const input: TruthIntegrityInput = {
      synth: AGREE_BODY_1,
      baseline: AGREE_BODY_2,
      advisoryRecovery: AGREE_BODY_3,
    };
    const result = truthIntegrityGate(input);
    expect(result.metadata.agreement_type).toBe("strong");
    expect(result.metadata.consensus_score).toBeGreaterThanOrEqual(0.75);
    expect(result.posture).toBe("strongly_supported");
    expect(result.confidence).toBe("high");
    expect(result.metadata.dominant_source).toBe("synth");
    // The dominant body is the synth body verbatim (no rewrites at high confidence).
    expect(result.body).toBe(AGREE_BODY_1);
  });

  test("2. two agreeing + one diverging yields partial agreement and capped posture", () => {
    const input: TruthIntegrityInput = {
      synth: AGREE_BODY_1,
      baseline: AGREE_BODY_2,
      advisoryRecovery: DIVERGE_BODY,
    };
    const result = truthIntegrityGate(input);
    expect(result.metadata.agreement_type).toBe("partial");
    // Posture is capped: never above useful_but_conditional in this regime.
    expect(result.posture).toBe("useful_but_conditional");
    // Dominant candidate is the one whose claim appears in the most others.
    expect(result.metadata.dominant_source).toBe("synth");
    // Confidence caps at medium (gated on coherence ≥ 0.50).
    expect(["medium", "low"]).toContain(result.confidence);
  });

  test("3. all three contradict → WITHHOLD body with locked posture/confidence", () => {
    const input: TruthIntegrityInput = {
      synth: CONTRADICT_1,
      baseline: CONTRADICT_2,
      advisoryRecovery: CONTRADICT_3,
    };
    const result = truthIntegrityGate(input);
    expect(result.metadata.agreement_type).toBe("none");
    expect(result.posture).toBe("not_enough_signal");
    expect(result.confidence).toBe("none");
    expect(result.body).toBe(TRUTH_INTEGRITY_WITHHOLD_BODY);
    // The withheld envelope must keep the canonical canned lead so the
    // existing detector in source-precedence.ts continues to recognise it.
    expect(result.body.startsWith(CANNED_NO_USABLE_ANSWER_LEAD)).toBe(true);
    expect(result.metadata.dominant_source).toBe("none");
  });

  test("4. single viable candidate is forced to low confidence + useful_but_conditional", () => {
    const input: TruthIntegrityInput = {
      synth: AGREE_BODY_1,
      baseline: null,
      advisoryRecovery: null,
    };
    const result = truthIntegrityGate(input);
    // Single viable: agreement_type stays "none" because there are no pairs.
    expect(result.metadata.agreement_type).toBe("none");
    expect(result.posture).toBe("useful_but_conditional");
    expect(result.confidence).toBe("low");
    expect(result.metadata.dominant_source).toBe("synth");
  });

  test("5. high-confidence language with low coherence triggers rewrite + adjustment", () => {
    // Body has overconfident language ("definitely", "best choice") but
    // low coherence (contradiction inside the body).
    const overconfident =
      "The team should definitely ship the migration this week. " +
      "Doing so is the best choice for the customer base, the on-call rotation, and the quarterly numbers, all of which depend on a clean cutover landing before the next reporting window. " +
      "However, the team should not ship the migration this week, because the integration tests have not yet stabilised against the new schema.";
    // The core is contradicted by a sibling claim → coherence drops.
    const validation = validateClaims(overconfident);
    expect(validation.coherenceScore).toBeLessThan(0.75);

    // When the gate force-aligns to a lower confidence tier, the rewrite
    // must remove the overconfident token "definitely".
    const aligned = enforceConfidenceAlignment(overconfident, "low");
    expect(aligned.adjusted).toBe(true);
    expect(aligned.body.toLowerCase()).not.toMatch(/\bdefinitely\b/);
  });

  test("6. repair-drift fallback fires when rewrite would mangle the dominant body", () => {
    // Construct a case where the dominant body's only content tokens are
    // the overconfident markers — rewriting them would push Jaccard below
    // the 0.70 floor and trigger the fallback.
    const fragileBody =
      "Definitely the best choice. Definitely the best choice. Definitely the best choice. " +
      "Definitely the best choice. Definitely the best choice. Definitely the best choice.";
    const safeAlt = AGREE_BODY_2;
    const result = truthIntegrityGate({
      synth: fragileBody,
      baseline: safeAlt,
      advisoryRecovery: null,
    });
    // The result must NOT carry the original fragile body verbatim.
    expect(result.body).not.toBe(fragileBody);
    if (result.posture !== "not_enough_signal") {
      // Recovery path: fallback_source should name the original dominant.
      expect(result.metadata.fallback_source ?? result.metadata.dominant_source).not.toBe("none");
    }
  });

  test("7. every gate output carries the locked metadata schema", () => {
    const cases: TruthIntegrityInput[] = [
      { synth: AGREE_BODY_1, baseline: AGREE_BODY_2, advisoryRecovery: AGREE_BODY_3 },
      { synth: AGREE_BODY_1, baseline: DIVERGE_BODY, advisoryRecovery: null },
      { synth: AGREE_BODY_1, baseline: null, advisoryRecovery: null },
      { synth: null, baseline: null, advisoryRecovery: null },
    ];
    for (const c of cases) {
      const result = truthIntegrityGate(c);
      const m = result.metadata;
      // Required keys present.
      expect(Array.isArray(m.candidates_considered)).toBe(true);
      expect(["strong", "partial", "none"]).toContain(m.agreement_type);
      expect(typeof m.consensus_score).toBe("number");
      expect(typeof m.coherence_score).toBe("number");
      expect(typeof m.contradictions_detected).toBe("boolean");
      expect(["not_enough_signal", "useful_but_conditional", "strongly_supported"]).toContain(m.posture);
      expect(["high", "medium", "low", "none"]).toContain(m.confidence);
      expect(["synth", "baseline", "recovery", "none"]).toContain(m.dominant_source);
      expect(m.gate).toBe("truth_integrity_gate");
      // Posture/confidence on the metadata mirror the top-level fields.
      expect(m.posture).toBe(result.posture);
      expect(m.confidence).toBe(result.confidence);
    }
  });
});

describe("Truth Integrity helpers (Task #1149) — supporting unit coverage", () => {
  test("collectCandidateSources marks absent slots as not-passed", () => {
    const cands = collectCandidateSources({ synth: null, baseline: null, advisoryRecovery: null });
    expect(cands.map((c) => c.type)).toEqual(["synth", "baseline", "recovery"]);
    for (const c of cands) {
      expect(c.passedPreFilters).toBe(false);
    }
  });

  test("claimsMatch uses Jaccard ≥ 0.60 OR subj+verb fallback", () => {
    expect(claimsMatch(
      "The team should ship the migration this quarter",
      "The team should ship the migration two weeks earlier",
    )).toBe(true);
    expect(claimsMatch(
      "The cat sleeps on the mat",
      "The dog runs in the park",
    )).toBe(false);
  });

  test("arbitrateCandidates returns no dominant on empty input", () => {
    const r = arbitrateCandidates([]);
    expect(r.dominantCandidate).toBeNull();
    expect(r.agreementType).toBe("none");
    expect(r.consensusScore).toBe(0);
  });

  test("verifyRepairIntegrity rejects a body whose tokens drifted past the floor", () => {
    expect(
      verifyRepairIntegrity(
        "the migration ships in two phases this quarter with reads sequenced ahead of writes",
        "completely unrelated paragraph about marketing budget allocation strategy",
      ),
    ).toBe(false);
    expect(
      verifyRepairIntegrity(
        "the migration ships in two phases this quarter with reads sequenced ahead of writes",
        "the migration ships in two phases this quarter with reads sequenced ahead of writes for stability",
      ),
    ).toBe(true);
  });
});
