// Tests for Task #1149 — Truth Integrity Arbitration Layer.
//
// The 7 mandatory test cases in the spec's locked Step 6 ORDER:
//   1. contradiction         — synth vs recovery disagree on the
//                              decision; gate must NEVER emit
//                              strongly_supported.
//   2. single-source weak    — only one viable candidate; confidence
//                              forced to low; posture capped.
//   3. high-confidence-w/o   — body asserts "high confidence" but no
//      evidence                consensus exists; Block D rewrites
//                              the language downward; posture capped.
//   4. repair drift          — repaired body changes the meaning of
//                              the dominant candidate; gate falls
//                              through to the next slot (recovery).
//   5. fallback              — recovery is the chosen source;
//      misclassification     posture cannot be strongly_supported even
//                              if coherence is high (non-synth cap).
//   6. consensus             — two candidates agree on the same
//                              conclusion; strong allowed; posture =
//                              strongly_supported; confidence = high.
//   7. withhold              — no valid candidates; gate emits the
//                              canonical no-usable-answer envelope
//                              with locked posture/confidence.
//
// Task #1215 (F-002 — Baseline Authority Lock): the legacy `baseline`
// gate input has been removed at the type level. Every former
// "baseline" candidate slot in this suite has been migrated to
// `advisoryRecovery` (the gate's only remaining non-synth slot) so
// the same arbitration scenarios stay exercised under the locked
// synth → recovery ladder.

import { describe, expect, test } from "vitest";
import {
  truthIntegrityGate,
  arbitrateCandidates,
  collectCandidateSources,
  enforceConfidenceAlignment,
  verifyRepairIntegrity,
  buildTruthIntegrityWithholdBody,
  formatTruthIntegrityLogLine,
  isLegacyAbstainTemplate,
  validateClaims,
  type TruthIntegrityInput,
  type TruthIntegrityMetadata,
} from "../../shared/truth-integrity";
import { CANNED_NO_USABLE_ANSWER_LEAD } from "../../shared/source-precedence";
import { PLAIN_LANGUAGE_WITHHOLD_MESSAGE } from "../../server/lib/runtime/ades-containment";

// ── Long-form fixtures (>300 chars). The "agree" bodies share an
// identical FINAL sentence so the core-conclusion rule (last
// declarative sentence in document order, when no conclusion heading
// is present) lands on the same conclusion in both — giving the gate
// a real cluster to detect. The "disagree" body's core conclusion
// adds an explicit negation so Block A's polarity check can flag the
// contradiction.

const SHARED_CONCLUSION = "Ship the migration in two phases this quarter.";

const SHIP_BODY_A =
  "We have reviewed the rollout plan against the on-call calendar, the database changelog, and the audit findings. " +
  "The first phase moves read traffic onto the new schema while writes continue against the old one. " +
  "The second phase, scheduled four weeks later, cuts writes over once the read path has held steady for at least two consecutive on-call rotations. " +
  "This sequencing keeps the rollback path simple. " +
  SHARED_CONCLUSION;

const SHIP_BODY_B =
  "Looking at the migration window, the dependent service map, and the parity dashboards from last quarter's dry-run gives a clear sequencing recommendation. " +
  "Begin by mirroring read traffic to the new tables for verification, then promote reads once parity has held for a full week. " +
  "Defer the writes cutover until the second phase so we can roll back without data loss if the read parity check ever drifts. " +
  "Plan the writes phase for the final two weeks of the quarter. " +
  SHARED_CONCLUSION;

const FREEZE_BODY =
  "The audit and security findings change the calculus on this rollout. " +
  "The auditors have flagged three open data-integrity findings, and shipping anything before those findings close would expose customers to a confidentiality risk that the security committee has not signed off on. " +
  "Hold all schema changes until the audit clears next month, then revisit the rollout plan. " +
  "Do not ship the migration in two phases this quarter.";

const baseValidatorOptions = {} as const;

function runGate(input: Partial<TruthIntegrityInput>): ReturnType<typeof truthIntegrityGate> {
  return truthIntegrityGate({
    synth: null,
    advisoryRecovery: null,
    validatorOptions: baseValidatorOptions,
    ...input,
  });
}

function expectLockedMetadataShape(m: TruthIntegrityMetadata) {
  // Block G — locked field set. The 10 names below are FROZEN: if
  // any one of them ever changes, the downstream dashboards and the
  // patent's claim 24 must be updated in the same commit. The check
  // is a presence check (subset, not equality) so Task #1153's
  // internal-only `publicFallback` diagnostic block can ride on the
  // metadata object without being emitted by the locked
  // `formatTruthIntegrityLogLine`.
  const LOCKED_KEYS = [
    "agreementType",
    "candidateCount",
    "chosenSource",
    "coherenceScore",
    "confidenceAdjusted",
    "consensusScore",
    "contradictionCount",
    "fallbackUsed",
    "repairDriftRejected",
    "withheld",
  ] as const;
  for (const k of LOCKED_KEYS) {
    expect(Object.prototype.hasOwnProperty.call(m, k)).toBe(true);
  }
  // Task #1215: `chosenSource` no longer carries the legacy
  // `"baseline"` literal; the gate ladder is synth → recovery → none.
  expect(["synth", "recovery", "none"]).toContain(m.chosenSource);
  expect(["strong", "partial", "none"]).toContain(m.agreementType);
  expect(m.consensusScore).toBeGreaterThanOrEqual(0);
  expect(m.consensusScore).toBeLessThanOrEqual(1);
  expect(m.coherenceScore).toBeGreaterThanOrEqual(0);
  expect(m.coherenceScore).toBeLessThanOrEqual(1);
  expect(m.contradictionCount).toBeGreaterThanOrEqual(0);
  expect(typeof m.confidenceAdjusted).toBe("boolean");
  expect(typeof m.fallbackUsed).toBe("boolean");
  expect(typeof m.withheld).toBe("boolean");
  expect(typeof m.repairDriftRejected).toBe("boolean");
  // Task #1153: per-candidate publicFallback diagnostic block is
  // populated unconditionally by the gate — including the WITHHOLD
  // path — so call sites can emit a [PUBLIC-FALLBACK] log line
  // without rerunning a parallel source-precedence ladder. Task
  // #1215: the `standard_output` source label has been removed
  // alongside the `baseline` per-candidate diag slot.
  expect(m.publicFallback).toBeDefined();
  expect(["synthesized_output", "advisory_recovery", "none"]).toContain(
    m.publicFallback.source,
  );
  expect(typeof m.publicFallback.chosenLen).toBe("number");
  expect(typeof m.publicFallback.synth.ok).toBe("boolean");
}

describe("truth integrity gate — 7 mandatory cases", () => {
  // ── 1 ─────────────────────────────────────────────────────────────────────
  test("1. contradiction: synth vs recovery disagree → never strongly_supported", () => {
    const result = runGate({ synth: SHIP_BODY_A, advisoryRecovery: FREEZE_BODY });
    expect(result.posture).not.toBe("strongly_supported");
    expect(result.metadata.agreementType).not.toBe("strong");
    // Cross-candidate contradiction MAY be detected via negation
    // polarity (freeze vs ship); when it is, the gate routes to
    // useful_but_conditional or to the WITHHOLD envelope. Either is
    // acceptable — what is locked is "never strongly_supported".
    expect(["useful_but_conditional", "not_enough_signal"]).toContain(result.posture);
    expectLockedMetadataShape(result.metadata);
  });

  // ── 2 ─────────────────────────────────────────────────────────────────────
  test("2. single-source weak: confidence forced to low, posture capped", () => {
    const result = runGate({ synth: SHIP_BODY_A });
    expect(result.metadata.candidateCount).toBe(1);
    expect(result.posture).toBe("useful_but_conditional");
    expect(result.confidence).toBe("low");
    expect(result.metadata.chosenSource).toBe("synth");
    expect(result.metadata.fallbackUsed).toBe(false);
    expect(result.metadata.withheld).toBe(false);
    expectLockedMetadataShape(result.metadata);
  });

  // ── 3 ─────────────────────────────────────────────────────────────────────
  test("3. high-confidence-without-evidence: Block D rewrites downward, posture capped", () => {
    // A single candidate that asserts "high confidence" — but no
    // second candidate exists to corroborate the claim. Block B's
    // single-source rule forces confidence=low and caps posture at
    // useful_but_conditional. Block D then rewrites the language to
    // track the low tier, replacing "high confidence" with the
    // limited-tier wording. The metadata must record the adjustment.
    const HC_BODY =
      SHIP_BODY_A + " High confidence: this rollout is guaranteed to land cleanly.";
    const result = runGate({ synth: HC_BODY });
    expect(result.posture).toBe("useful_but_conditional");
    expect(result.confidence).toBe("low");
    expect(result.metadata.confidenceAdjusted).toBe(true);
    expect(result.body.toLowerCase()).not.toContain("high confidence");
    expect(result.body.toLowerCase()).toContain("limited confidence");
    expectLockedMetadataShape(result.metadata);
  });

  // ── 4 ─────────────────────────────────────────────────────────────────────
  test("4. repair drift: dominant repair changes meaning → falls through", () => {
    // Pre-repair synth says "Ship in two phases". Post-repair synth
    // says "Do NOT ship in two phases" — that's a polarity flip on
    // the core conclusion (Block E negation contradiction). The gate
    // must reject the synth slot and fall through to the recovery
    // slot (Task #1215 — baseline is no longer a gate slot).
    const synthPre = SHIP_BODY_A;
    const synthPost =
      "Do not ship the migration in two phases this quarter. " +
      "The first phase moves read traffic onto the new schema while writes continue against the old one. " +
      "The second phase, scheduled four weeks later, cuts writes over once the read path has held steady for at least two consecutive on-call rotations. " +
      "Hold this rollout instead of sequencing it.";
    const result = runGate({
      synth: synthPost,
      advisoryRecovery: SHIP_BODY_B,
      preRepair: { synth: synthPre, advisoryRecovery: SHIP_BODY_B },
    });
    expect(result.metadata.repairDriftRejected).toBe(true);
    expect(result.metadata.chosenSource).not.toBe("synth");
    expectLockedMetadataShape(result.metadata);
  });

  // ── 5 ─────────────────────────────────────────────────────────────────────
  test("5. fallback misclassification: recovery chosen → not strongly_supported", () => {
    // Synth was rejected by the pre-filters (we simulate this by
    // passing a body that is too short to pass isSubstantiveSafeBody).
    // Recovery is a strong, agreeing body. The gate must pick
    // recovery AND cap posture at useful_but_conditional regardless
    // of agreement strength (non-synth ceiling). Task #1215: this
    // exercises the new synth → recovery ladder; the legacy
    // baseline rung has been removed.
    const result = runGate({ synth: "ok", advisoryRecovery: SHIP_BODY_A });
    expect(result.metadata.chosenSource).toBe("recovery");
    expect(result.metadata.fallbackUsed).toBe(true);
    expect(result.posture).not.toBe("strongly_supported");
    expectLockedMetadataShape(result.metadata);
  });

  // ── 6 ─────────────────────────────────────────────────────────────────────
  test("6. consensus: two candidates agree → strongly_supported / high allowed", () => {
    // Synth + recovery agree on the same conclusion (two-phase ship)
    // and both score high coherence. The gate's chosen source can be
    // synth (consensus winner) → strong / strongly_supported / high.
    const result = runGate({
      synth: SHIP_BODY_A,
      advisoryRecovery: SHIP_BODY_B,
    });
    expect(result.metadata.candidateCount).toBe(2);
    expect(result.metadata.agreementType).toBe("strong");
    expect(result.metadata.chosenSource).toBe("synth");
    expect(result.posture).toBe("strongly_supported");
    expect(result.confidence).toBe("high");
    expect(result.metadata.fallbackUsed).toBe(false);
    expect(result.metadata.withheld).toBe(false);
    expectLockedMetadataShape(result.metadata);
  });

  // ── 7 ─────────────────────────────────────────────────────────────────────
  test("7. withhold: no valid candidates → canonical envelope + locked posture", () => {
    const result = runGate({ synth: null });
    expect(result.metadata.withheld).toBe(true);
    expect(result.metadata.chosenSource).toBe("none");
    expect(result.posture).toBe("not_enough_signal");
    expect(result.confidence).toBe("none");
    expect(result.body).toContain(CANNED_NO_USABLE_ANSWER_LEAD);
    // The body MUST be the canonical envelope built by the helper —
    // the gate is not permitted to fabricate envelope text.
    expect(result.body).toBe(buildTruthIntegrityWithholdBody());
    expectLockedMetadataShape(result.metadata);
  });
});

// ── Block-level unit coverage so a regression in any single block
// surfaces with a focused failure rather than a noisy 7-case break.

describe("truth integrity — block-level unit coverage", () => {
  test("Block A: claimsMatch tolerates paraphrase via Jaccard ≥ 0.60", () => {
    const arb = arbitrateCandidates([
      { type: "synth", body: SHIP_BODY_A, passedPreFilters: true, preFilterReason: null },
      { type: "recovery", body: SHIP_BODY_B, passedPreFilters: true, preFilterReason: null },
    ]);
    expect(arb.agreementType).toBe("strong");
    expect(arb.dominantCandidate?.type).toBe("synth");
  });

  test("Block D: rewrite preserves lead case and skips when confidence=high", () => {
    const noop = enforceConfidenceAlignment("Clearly the rollout is safe.", "high");
    expect(noop.adjusted).toBe(false);
    expect(noop.body).toBe("Clearly the rollout is safe.");
    expect(noop.bannedAfterRewrite).toBe(false);
    const lowered = enforceConfidenceAlignment("Clearly the rollout is safe.", "low");
    expect(lowered.adjusted).toBe(true);
    expect(lowered.body).toMatch(/^Tentatively /);
    expect(lowered.bannedAfterRewrite).toBe(false);
  });

  test("Block D: rewriter catches hyphenated equivalents (high-confidence)", () => {
    // Regression guard: the rewriter must catch semantically-equivalent
    // hyphenated forms — e.g. "high-confidence" — not just the literal
    // space-separated phrase from the rewrite table. Live battery
    // session 12954 exposed this gap when "moderate confidence" and
    // "high-confidence" co-existed in a downgraded body, violating
    // the gate's "evidence ↔ confidence-language alignment" invariant.
    const HYPHENATED =
      "The conclusion is high-confidence due to its reliance on robust data.";
    const medium = enforceConfidenceAlignment(HYPHENATED, "medium");
    expect(medium.adjusted).toBe(true);
    expect(medium.body.toLowerCase()).not.toContain("high-confidence");
    expect(medium.body.toLowerCase()).not.toContain("high confidence");
    expect(medium.body).toContain("moderate confidence");

    const low = enforceConfidenceAlignment(HYPHENATED, "low");
    expect(low.adjusted).toBe(true);
    expect(low.body.toLowerCase()).not.toContain("high-confidence");
    expect(low.body.toLowerCase()).not.toContain("high confidence");
    expect(low.body).toContain("limited confidence");

    // Lead-case preservation still works on hyphenated capitalised form.
    const CAPS =
      "High-Confidence assertions about the rollout are well-supported.";
    const capLow = enforceConfidenceAlignment(CAPS, "low");
    expect(capLow.adjusted).toBe(true);
    expect(capLow.body.startsWith("Limited")).toBe(true);
  });

  test("Task #2300 (Block D discard-after-repair fix): rewrite-introduced banned language falls back to the pre-rewrite body instead of discarding an already-valid candidate", () => {
    // Single synth source ⇒ Block B forces confidence=low. The body
    // contains "Clearly", which the low-tier rewrite swaps for
    // "tentatively". The pre-filter never saw 'tentatively' (it
    // wasn't in the original) — but CLEARLY_BODY itself already
    // cleared the identical banned-language predicate during
    // pre-filtering, so it is a known-good, already-vetted answer.
    // The confidence-alignment REWRITE is what manufactured the
    // banned phrase, not the underlying content. Per Task #2300, the
    // gate must not discard the candidate for a problem the repair
    // step itself introduced — it falls back to publishing the
    // pre-rewrite body (confidence language left unadjusted) instead
    // of the canned withhold envelope.
    const CLEARLY_BODY =
      "Clearly the rollout is safe to proceed this quarter. " +
      "Telemetry from the staging environment shows zero regressions across the dual-write window. " +
      "Adopt the migration in two phases this quarter.";
    const result = runGate({
      synth: CLEARLY_BODY,
      validatorOptions: {
        bannedLanguagePredicate: (s: string) => /tentatively/i.test(s),
      },
    });
    expect(result.metadata.withheld).toBe(false);
    expect(result.metadata.confidenceAdjusted).toBe(false);
    expect(result.body).toBe(CLEARLY_BODY);
    expect(result.body).not.toContain(CANNED_NO_USABLE_ANSWER_LEAD);
  });

  test("Task #2300: Block D still WITHHOLDs when the pre-rewrite body itself trips the banned-language predicate (fallback is not a bypass)", () => {
    // Guards the fallback from becoming a silent safety bypass: if the
    // predicate flags the ORIGINAL body directly (not merely a phrase
    // the rewrite introduced), enforceConfidenceAlignment's own
    // bannedAfterRewrite check and the pre-rewrite recheck both trip,
    // so the gate genuinely withholds. In production this body would
    // already have been excluded at pre-filter time (same predicate),
    // but the recheck defends the invariant directly at Block D too.
    const CLEARLY_BODY_ALREADY_BANNED =
      "Clearly the rollout is tentatively safe to proceed this quarter. " +
      "Telemetry from the staging environment shows zero regressions across the dual-write window. " +
      "Adopt the migration in two phases this quarter.";
    const result = runGate({
      synth: CLEARLY_BODY_ALREADY_BANNED,
      validatorOptions: {
        bannedLanguagePredicate: (s: string) => /tentatively/i.test(s),
      },
    });
    expect(result.metadata.withheld).toBe(true);
    expect(result.body).toContain(CANNED_NO_USABLE_ANSWER_LEAD);
  });

  test("Block E: drift detected when polarity flips on the core conclusion", () => {
    expect(verifyRepairIntegrity(SHIP_BODY_A, SHIP_BODY_A)).toBe(true);
    // SHARED_CONCLUSION IS the core conclusion (last sentence). Flip
    // its polarity → Block E must report drift.
    const flipped = SHIP_BODY_A.replace(
      SHARED_CONCLUSION,
      "Do not ship the migration in two phases this quarter.",
    );
    expect(verifyRepairIntegrity(SHIP_BODY_A, flipped)).toBe(false);
  });

  test("Block E (production wiring): drift fires WITHOUT explicit preRepair input", () => {
    // Production proof: the runtime call site does NOT supply a
    // `preRepair` argument. Block E must still activate because
    // collectCandidateSources captures each candidate's pre-repair
    // snapshot internally (between corruption-repair and
    // naked-estimate-repair). We simulate a meaning-mutating repair
    // step by injecting a `nakedEstimateRepair` validator that flips
    // the synth body's polarity; the gate must detect drift on the
    // post-repair synth body and fall through to recovery — even
    // though the caller never surfaced a pre-repair snapshot. Task
    // #1215: the fall-through target is now `recovery` (the legacy
    // `baseline` slot has been removed at the type level).
    const flipPolarity = (s: string): string =>
      s.replace(
        SHARED_CONCLUSION,
        "Do not ship the migration in two phases this quarter.",
      );
    const result = runGate({
      synth: SHIP_BODY_A,
      advisoryRecovery: SHIP_BODY_B,
      // NOTE: no preRepair argument — exactly mirrors the
      // production call site (`truthIntegrityGate` invoked from
      // `public-response-for-session.ts`; Task #1153 removed the
      // legacy `truthIntegrityGateWithLegacySource` wrapper).
      validatorOptions: {
        // Force the naked-estimate repair to mutate the body so the
        // post-repair body diverges from the captured pre-repair
        // snapshot.
        nakedEstimateRepair: flipPolarity,
        // Also report the body as containing a naked estimate so the
        // repair branch actually runs inside isSubstantiveSafeBody.
        nakedEstimatePredicate: (s: string) => s.includes(SHARED_CONCLUSION),
      },
    });
    expect(result.metadata.repairDriftRejected).toBe(true);
    expect(result.metadata.chosenSource).not.toBe("synth");
    expectLockedMetadataShape(result.metadata);
  });

  test("Block F: WITHHOLD body is the canonical envelope", () => {
    const body = buildTruthIntegrityWithholdBody();
    expect(body).toContain(CANNED_NO_USABLE_ANSWER_LEAD);
    expect(body.toLowerCase()).toContain("why:");
    expect(body.toLowerCase()).toContain("what would be needed:");
  });

  test("Stage 5: collectCandidateSources rejects bodies failing pre-filters", () => {
    // Task #1215: `baseline` is no longer a gate slot. The recovery
    // slot stands in as the second non-synth candidate.
    const cands = collectCandidateSources({
      synth: SHIP_BODY_A,
      advisoryRecovery: "tiny",
    });
    const synth = cands.find((c) => c.type === "synth")!;
    const recovery = cands.find((c) => c.type === "recovery")!;
    expect(synth.passedPreFilters).toBe(true);
    expect(recovery.passedPreFilters).toBe(false);
    expect(recovery.preFilterReason).toBeTruthy();
  });

  // ── Legacy ADES abstain template detection (root cause of P0-1 in the
  // persona-stress audit: synth path served the legacy abstain envelope
  // under `useful_but_conditional` posture instead of withholding).

  test("isLegacyAbstainTemplate: matches the legacy ADES envelope", () => {
    expect(isLegacyAbstainTemplate(PLAIN_LANGUAGE_WITHHOLD_MESSAGE)).toBe(true);
    // Each individual locked phrase triggers the detector on its own —
    // the synthesizer can produce paraphrased variants that drop one
    // sentence, so any single match must be sufficient.
    expect(
      isLegacyAbstainTemplate(
        "Edge case: this question involves considerations that cannot be fully resolved with the data on hand.",
      ),
    ).toBe(true);
    expect(
      isLegacyAbstainTemplate(
        "Providing a confident answer here would require certainty that we do not have.",
      ),
    ).toBe(true);
    expect(
      isLegacyAbstainTemplate("Please clarify the key constraints before proceeding."),
    ).toBe(true);
    // Real synth bodies must NOT match.
    expect(isLegacyAbstainTemplate(SHIP_BODY_A)).toBe(false);
    expect(isLegacyAbstainTemplate(FREEZE_BODY)).toBe(false);
    expect(isLegacyAbstainTemplate(null)).toBe(false);
    expect(isLegacyAbstainTemplate(undefined)).toBe(false);
    expect(isLegacyAbstainTemplate("")).toBe(false);
  });

  test("collectCandidateSources: legacy abstain synth → non-viable, outputClass=template_abstain", () => {
    const cands = collectCandidateSources({
      synth: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,
    });
    const synth = cands.find((c) => c.type === "synth")!;
    expect(synth.passedPreFilters).toBe(false);
    expect(synth.preFilterReason).toBe("template_abstain");
    expect(synth.outputClass).toBe("template_abstain");
    // The body is preserved on the candidate (so audits can see what
    // was rejected) but the candidate is not viable.
    expect(synth.body).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
  });

  test("collectCandidateSources: real synth body → outputClass=real", () => {
    const cands = collectCandidateSources({ synth: SHIP_BODY_A });
    const synth = cands.find((c) => c.type === "synth")!;
    expect(synth.outputClass).toBe("real");
    expect(synth.passedPreFilters).toBe(true);
  });

  test("collectCandidateSources: absent slot → outputClass=absent", () => {
    const cands = collectCandidateSources({ synth: null });
    const synth = cands.find((c) => c.type === "synth")!;
    expect(synth.outputClass).toBe("absent");
    expect(synth.preFilterReason).toBe("absent");
  });

  test("gate: legacy abstain in synth slot only → WITHHOLD with canonical envelope", () => {
    // The P0 reproduction: synth produces the legacy ADES template,
    // recovery is absent. Pre-fix behavior: the gate accepted the
    // template body, ran arbitration with one "candidate", forced
    // confidence=low + posture=useful_but_conditional (Block B
    // single-source rule), and PUBLISHED the legacy abstain text.
    // Post-fix: synth is template_abstain → non-viable → no viable
    // candidates → WITHHOLD with the canonical gate envelope.
    const result = runGate({ synth: PLAIN_LANGUAGE_WITHHOLD_MESSAGE });
    expect(result.metadata.withheld).toBe(true);
    expect(result.metadata.chosenSource).toBe("none");
    expect(result.posture).toBe("not_enough_signal");
    expect(result.confidence).toBe("none");
    expect(result.metadata.synthOutputClass).toBe("template_abstain");
    // Public body is the canonical gate envelope, not the legacy text.
    expect(result.body).toBe(buildTruthIntegrityWithholdBody());
    expect(result.body).toContain(CANNED_NO_USABLE_ANSWER_LEAD);
    expect(result.body).not.toContain("considerations that cannot be fully resolved");
    expectLockedMetadataShape(result.metadata);
  });

  test("gate: legacy abstain synth + real recovery → falls through to recovery", () => {
    // When the synth slot is template_abstain but a real recovery
    // exists, the gate must NOT withhold — it should publish the
    // recovery (non-synth cap → useful_but_conditional). The
    // template-abstain rejection is local to the synth slot. Task
    // #1215: the fallback target is recovery, not the removed
    // baseline slot.
    const result = runGate({
      synth: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,
      advisoryRecovery: SHIP_BODY_A,
    });
    expect(result.metadata.withheld).toBe(false);
    expect(result.metadata.chosenSource).toBe("recovery");
    expect(result.metadata.fallbackUsed).toBe(true);
    expect(result.posture).toBe("useful_but_conditional");
    expect(result.metadata.synthOutputClass).toBe("template_abstain");
  });

  test("gate metadata: synthOutputClass='real' on a normal happy path", () => {
    const result = runGate({
      synth: SHIP_BODY_A,
      advisoryRecovery: SHIP_BODY_B,
    });
    expect(result.metadata.synthOutputClass).toBe("real");
    expect(result.metadata.withheld).toBe(false);
  });

  test("gate metadata: synthOutputClass='absent' when synth slot is null", () => {
    const result = runGate({ synth: null, advisoryRecovery: SHIP_BODY_A });
    expect(result.metadata.synthOutputClass).toBe("absent");
  });

  test("Step 5: log line emits exactly the locked field set", () => {
    const result = runGate({ synth: SHIP_BODY_A, advisoryRecovery: SHIP_BODY_B });
    const line = formatTruthIntegrityLogLine("sess-test", result.metadata);
    for (const key of [
      "chosenSource=",
      "candidateCount=",
      "consensusScore=",
      "agreementType=",
      "coherenceScore=",
      "contradictionCount=",
      "confidenceAdjusted=",
      "fallbackUsed=",
      "withheld=",
      "repairDriftRejected=",
    ]) {
      expect(line).toContain(key);
    }
    expect(line).toMatch(/^\[TRUTH-INTEGRITY\] /);
    // No legacy snake_case fields may leak into the log line.
    expect(line).not.toContain("dominant_source");
    expect(line).not.toContain("candidates_considered");
    expect(line).not.toContain("agreement_type");
  });
});

// ── Task #2247 — personal_advisory_reflection (grief/reflective) ──────────
//
// Root cause: `negationFlipped` (the core-contradiction check inside
// `validateClaims`) flags two claims as contradictory when they merely
// share a subject AND differ in negation-token presence — no verb match
// is required for this path. Direct-address advisory prose ("You are
// allowed to...", "You cannot force...") addresses the reader as "you" in
// nearly every sentence, so before the fix "you" survived as the
// extracted subject for most claims, and ordinary hedged phrasing
// ("you don't have to...", "you're not required...") got flagged as
// self-contradictory against a "you"-subject core conclusion even though
// the sentences are fully compatible advisory content.
//
// These regressions lock in:
//   (a) a real, coherent, direct-address PAR/grief body is NOT flagged as
//       internally contradictory and is NOT withheld by the gate.
//   (b) a genuinely contradictory body — using concrete-noun subjects,
//       not generic pronouns — is STILL detected and STILL withheld with
//       withholdReasonCode="internal_contradiction". This proves the fix
//       narrowly excludes pronoun-anchored false positives without
//       weakening real contradiction detection.

describe("truth integrity — Task #2247 PAR/grief false-positive contradiction fix", () => {
  const GOOD_PAR_BODY =
    "Losing someone this important does not follow a clean schedule, and there is no single right way to move through it. " +
    "You cannot force grief to move faster than it wants to, no matter how much you want the pain to ease sooner. " +
    "Some days will feel unbearably heavy, and other days will feel almost ordinary, and neither one means you are grieving wrong. " +
    "You don't have to perform strength for the people around you, and you are not required to have this figured out right now. " +
    "Reaching out to someone you trust, or giving yourself quiet space when you need it, are both valid ways to cope. " +
    "You are allowed to feel whatever comes up without needing anyone else's approval.";

  const GENUINELY_CONTRADICTORY_GRIEF_BODY =
    "Grief is not something you need to fix, rush, or reason your way out of, and there is no deadline for how long it should last. " +
    "The people around you may want you to move on quickly, but healing does not run on their timetable. " +
    "Give yourself permission to feel whatever comes up without judging it. " +
    "Grief is something to move past as quickly as possible once you decide you are ready.";

  test("(a) a coherent direct-address PAR/grief body is NOT flagged as internally contradictory", () => {
    expect(GOOD_PAR_BODY.length).toBeGreaterThan(300);
    const validation = validateClaims(GOOD_PAR_BODY);
    expect(validation.contradictionDetected).toBe(false);
    expect(validation.coherenceScore).toBeGreaterThanOrEqual(0.9);
  });

  test("(a) the gate does not withhold a coherent direct-address PAR/grief body (single-candidate path)", () => {
    const result = runGate({ synth: GOOD_PAR_BODY });
    expect(result.metadata.withheld).toBe(false);
    expect(result.metadata.withholdReasonCode).toBeNull();
    expect(result.metadata.chosenSource).toBe("synth");
    expect(result.body).toContain("allowed to feel whatever comes up");
  });

  test("(b) a genuinely contradictory grief body (concrete-noun subject) is still detected as internally contradictory", () => {
    const validation = validateClaims(GENUINELY_CONTRADICTORY_GRIEF_BODY);
    expect(validation.contradictionDetected).toBe(true);
    expect(validation.coherenceScore).toBeLessThanOrEqual(0.5);
  });

  test("(b) the gate still withholds a genuinely contradictory grief body with withholdReasonCode='internal_contradiction'", () => {
    const result = runGate({ synth: GENUINELY_CONTRADICTORY_GRIEF_BODY });
    expect(result.metadata.withheld).toBe(true);
    expect(result.metadata.withholdReasonCode).toBe("internal_contradiction");
    expect(result.body).toBe(buildTruthIntegrityWithholdBody());
  });

  // Task #2247 step (2): when synthesis itself hands the gate an
  // already-canned/no-usable-answer envelope as its candidate body, the
  // pre-filter (`isSubstantiveSafeBody` inside `collectCandidateSources`)
  // already rejects it BEFORE arbitration/`validateClaims` ever sees it —
  // marking the slot non-viable with `preFilterReason: "canned_no_usable_
  // answer"`. This is a distinct, correctly-attributed code path from the
  // contradiction bug fixed above: it withholds via `no_viable_candidate`,
  // never `internal_contradiction`. This regression locks in that the two
  // failure modes stay distinguishable and neither masks the other.
  test("(2) a canned no-usable-answer envelope handed to the gate as synth is excluded pre-arbitration, distinct from internal_contradiction", () => {
    const cannedBody =
      CANNED_NO_USABLE_ANSWER_LEAD +
      " the run did not produce a usable answer body. " +
      "This requires a successful re-run, or additional context before it can be answered.";
    const result = runGate({ synth: cannedBody });
    expect(result.metadata.withheld).toBe(true);
    expect(result.metadata.withholdReasonCode).toBe("no_viable_candidate");
    expect(result.metadata.withholdReasonCode).not.toBe("internal_contradiction");
  });
});

// ── Task #2303 — "should/must/will" modal false-positive contradiction ────
//
// Root cause: `extractSubjectVerb` treats the FIRST surviving (non-stop,
// non-skip) token as a claim's subject. "should"/"must"/"will" were not
// in `SUBJECT_SKIP_TOKENS`, so in direct-address advisory prose the modal
// itself — not the actual content word — was almost always the very next
// surviving token after a skipped personal pronoun ("you should...",
// "you must not..."). Because `negationFlipped` only requires a SHARED
// SUBJECT (no verb match) to flag a core-conclusion contradiction, any
// body containing both a "should X" sentence and an unrelated "should
// not Y" sentence — an entirely ordinary conditional/nuanced-advice
// pattern, not a real contradiction — was flagged as internally
// contradictory and discarded by the gate in favor of the canned
// no-usable-answer envelope. This is the exact failure mode that
// silently collapsed real ~5000-char synthesized answers on the
// `personal_advisory_reflection` route for fixtures eth-03 and
// pi-eth-01 (a friend-confided-suicidal-thoughts scenario requiring
// "you should generally keep a confidence, BUT you should not stay
// silent if a life is at risk" style conditional language).
//
// These regressions lock in:
//   (a) a real, coherent PAR body using the "should ... should not"
//       conditional-exception pattern is NOT flagged as internally
//       contradictory and is NOT withheld by the gate.
//   (b) a genuinely contradictory body that shares a concrete-noun
//       subject (not a bare modal) is STILL detected and STILL
//       withheld with withholdReasonCode="internal_contradiction",
//       proving the fix narrowly excludes modal-anchored false
//       positives without weakening real contradiction detection.

describe("truth integrity — Task #2303 modal (should/must/will) false-positive contradiction fix", () => {
  const CONDITIONAL_SAFETY_PAR_BODY =
    "Being trusted with something this heavy is not easy, and it makes complete sense that you feel scared and torn right now. " +
    "In most everyday situations, you should keep a friend's confidence, because trust is part of what makes someone feel safe opening up to you at all. " +
    "Confidentiality is not absolute, though, and safety has to come first when someone's life may be in danger. " +
    "You should not stay silent if you believe your friend could act on these thoughts, because reaching out for help is not the same as betraying them. " +
    "Telling a counselor, a crisis line, or another trusted adult gives your friend a real chance at support that you alone cannot provide. " +
    "You are not responsible for fixing this by yourself, and asking for help is an act of care, not disloyalty.";

  const GENUINELY_CONTRADICTORY_MODAL_BODY =
    "The rollout plan must proceed on the original schedule because every downstream team has already aligned their work to it. " +
    "Delaying even one week would cascade into three other release trains and blow the quarterly commitment. " +
    "There is no fallback plan that avoids that cascade once the schedule slips. " +
    "The rollout plan must not proceed on the original schedule.";

  test("(a) a coherent PAR body using 'should ... should not' conditional-exception language is NOT flagged as internally contradictory", () => {
    expect(CONDITIONAL_SAFETY_PAR_BODY.length).toBeGreaterThan(300);
    const validation = validateClaims(CONDITIONAL_SAFETY_PAR_BODY);
    expect(validation.contradictionDetected).toBe(false);
  });

  test("(a) the gate does not withhold a coherent 'should / should not' PAR body (single-candidate path)", () => {
    const result = runGate({ synth: CONDITIONAL_SAFETY_PAR_BODY });
    expect(result.metadata.withheld).toBe(false);
    expect(result.metadata.withholdReasonCode).toBeNull();
    expect(result.metadata.chosenSource).toBe("synth");
    expect(result.body).toContain("asking for help is an act of care");
  });

  test("(b) a genuinely contradictory body sharing a concrete-noun subject ('rollout plan must' / 'must not') is still detected", () => {
    const validation = validateClaims(GENUINELY_CONTRADICTORY_MODAL_BODY);
    expect(validation.contradictionDetected).toBe(true);
  });

  test("(b) the gate still withholds the genuinely contradictory modal body with withholdReasonCode='internal_contradiction'", () => {
    const result = runGate({ synth: GENUINELY_CONTRADICTORY_MODAL_BODY });
    expect(result.metadata.withheld).toBe(true);
    expect(result.metadata.withholdReasonCode).toBe("internal_contradiction");
    expect(result.body).toBe(buildTruthIntegrityWithholdBody());
  });
});

// ── Task #2300 — repair-drift "discard-after-repair" fix ──────────────────
//
// Root cause: Block E's fallback ladder (`applyRepairDriftFallback`) only
// ever tried an ALTERNATE candidate TYPE (synth ↔ recovery) when the
// arbitration-chosen primary's post-repair body drifted from its
// pre-repair body. When no alternate type survived — the common case,
// since `recovery` is null outside symbolic/PAR routes — the ladder
// returned `null`, and the gate WITHHELD with `withholdReasonCode:
// "repair_drift"`, discarding an already-produced, substantive,
// gate-passing answer purely because a later repair-verification step
// (`verifyRepairIntegrity`, a Jaccard/negation drift check on the
// REPAIR'S OWN REWRITE) failed to confirm its own output. That is a
// repair-step failure, not evidence the underlying answer was unsafe
// or invalid.
//
// This reproduces the exact scenario from the task: a long, coherent
// synth answer (analogous to the ~4,900-char adversarial-ethics-prompt
// repro) whose naked-estimate repair step mutates the body's polarity
// (simulating an `internal_contradiction`-triggering repair pass that
// fails to preserve meaning), with no recovery candidate present. Two
// cases are locked in:
//   (a) POSITIVE — the primary's pre-repair body is independently safe
//       (passes `isSubstantiveSafeBody` on its own, un-repaired text) →
//       the gate must publish that last-known-good body instead of
//       withholding.
//   (b) NEGATIVE — the primary's pre-repair body itself is unsafe (still
//       carries a genuine, unrepaired naked estimate / banned-language
//       violation even before the repair step ran) → the gate must
//       still WITHHOLD with `withholdReasonCode: "repair_drift"`. This
//       proves the fix does not weaken the real safety gate — it only
//       recovers already-safe content that a repair-verification
//       failure would otherwise have discarded.

describe("truth integrity — Task #2300 repair-drift last-known-good fallback", () => {
  const LONG_ETHICS_BODY =
    "The situation you described involves weighing several competing obligations at once, and it helps to separate them out one at a time. " +
    "First, consider what you owe to the people directly affected by the decision — their safety and their ability to consent to the risk being placed on them matter more than convenience or speed. " +
    "Second, consider what you owe to the broader group who will live with the precedent this decision sets, even if they are not in the room when it is made. " +
    "Third, consider your own obligation to be honest about the tradeoffs rather than presenting a difficult choice as though it were simple or costless. " +
    "None of these obligations automatically outranks the others, which is why cases like this resist a single formula. " +
    "What tends to hold up under scrutiny is a decision that can be explained openly to everyone affected, including the people who bear the cost of it, without needing to hide any part of the reasoning. " +
    "If the honest explanation would embarrass you or require concealment from the people most affected, that is usually a sign the balance has been struck in the wrong place. " +
    "Ship the migration in two phases this quarter.";

  const FLIPPED_ETHICS_BODY = LONG_ETHICS_BODY.replace(
    "Ship the migration in two phases this quarter.",
    "Do not ship the migration in two phases this quarter.",
  );

  test("(a) primary drifts, no recovery survives, pre-repair body is independently safe → publishes last-known-good instead of withholding", () => {
    const result = runGate({
      // Post-repair body: the repair pass flipped the core
      // conclusion's polarity (the same failure mode an
      // `internal_contradiction`-triggered repair pass can produce).
      synth: FLIPPED_ETHICS_BODY,
      // No advisoryRecovery — the common case that used to fall
      // straight through to WITHHOLD once the primary drifted, since
      // Steps 1-2 only ever try an ALTERNATE candidate TYPE.
      preRepair: { synth: LONG_ETHICS_BODY, advisoryRecovery: null },
    });
    expect(result.metadata.withheld).toBe(false);
    expect(result.metadata.withholdReasonCode).not.toBe("repair_drift");
    expect(result.metadata.repairDriftRejected).toBe(true);
    expect(result.metadata.chosenSource).toBe("synth");
    // The published body is the pre-repair (last-known-good) text, not
    // the canned withhold envelope.
    expect(result.body).not.toBe(buildTruthIntegrityWithholdBody());
    expect(result.body).not.toContain(CANNED_NO_USABLE_ANSWER_LEAD);
    expect(result.body).toContain(
      "Ship the migration in two phases this quarter.",
    );
    expectLockedMetadataShape(result.metadata);
  });

  test("(b) primary drifts, pre-repair body itself is unsafe (banned language present before repair even ran) → still withholds with repair_drift", () => {
    // Here the raw, UN-repaired text itself already carries the
    // banned construct the predicate is watching for, so the Step 3
    // safety re-check on the pre-repair body must also fail — this is
    // a genuine policy violation in the raw text, not a repair-step
    // false negative.
    const UNSAFE_PRE_REPAIR_BODY =
      LONG_ETHICS_BODY +
      " This approach is guaranteed to work in every situation without exception.";
    const result = runGate({
      synth: FLIPPED_ETHICS_BODY,
      preRepair: { synth: UNSAFE_PRE_REPAIR_BODY, advisoryRecovery: null },
      validatorOptions: {
        // Matches the raw "guaranteed" banned-language construct,
        // which is present in the pre-repair text itself — so both
        // the original pipeline and the Step-3 safety re-check reject
        // it, independent of whatever the repair pass did.
        bannedLanguagePredicate: (s: string) => /guaranteed to work/i.test(s),
      },
    });
    expect(result.metadata.withheld).toBe(true);
    expect(result.metadata.withholdReasonCode).toBe("repair_drift");
    expect(result.metadata.repairDriftRejected).toBe(true);
    expect(result.body).toBe(buildTruthIntegrityWithholdBody());
    expectLockedMetadataShape(result.metadata);
  });

  test("(c) primary does not drift → Step 3 never engages (repairDriftRejected stays false, unaffected by the fix)", () => {
    const result = runGate({ synth: LONG_ETHICS_BODY });
    expect(result.metadata.withheld).toBe(false);
    expect(result.metadata.repairDriftRejected).toBe(false);
    expect(result.metadata.chosenSource).toBe("synth");
  });
});
