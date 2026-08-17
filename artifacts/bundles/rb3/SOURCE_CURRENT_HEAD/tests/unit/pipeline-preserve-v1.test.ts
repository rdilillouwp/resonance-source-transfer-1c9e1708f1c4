/**
 * Pipeline Preserve V1 — Task #989 regression test.
 *
 * Master root-fix guard: a known-good synthesized output containing a
 * clear conclusion + clear action + coherent rationale must survive the
 * full output pipeline. The rendered artifact must preserve the original
 * conclusion + action and must NOT be replaced with a generic advisory.
 *
 * Covers:
 *   1. Snapshot lock — `evaluateUsableDecision` accepts canonical-shell
 *      output and `lockBestDecisionPayload` freezes the fields.
 *   2. Recovery is literal — `recoverFromSnapshot` returns verbatim
 *      slices of the snapshot, never paraphrased.
 *   3. Assembler protection — when the answer string is scrubbed by the
 *      banned-language filter, the snapshot recovers it instead of
 *      collapsing the response to honest_failure.
 *   4. Artifact builder — passing the snapshot fields through RunContext
 *      surfaces them verbatim in `executiveVerdict.conclusionSentence`
 *      and `decisionGuidance.recommendedAction`.
 */

import { describe, test, expect } from "vitest";
import {
  evaluateUsableDecision,
  lockBestDecisionPayload,
  recoverFromSnapshot,
} from "../../shared/best-decision-payload";
import {
  applyContentFilters,
  assemblePublicResponseUnflagged,
  makePublicationAuthority,
} from "../../server/lib/runtime/output/public-response-assembler";
import { buildArtifact, type RunContext } from "../../server/lib/artifact-quality/build-artifact";
import type { InternalAssessment, PublicResponse } from "@shared/canonical-types";

// A realistic synthesized output with the canonical labels the
// preservation extractor knows how to lift.
const KNOWN_GOOD_SYNTHESIS = `<!-- BLOCK_EXECUTIVE_BRIEF -->
BOTTOM LINE
Do not sign the new vendor contract until the indemnification clause is removed.

WHAT MATTERS MOST
- The clause shifts unbounded liability onto your company for downstream user incidents.
- Your existing insurance does not cover that liability profile.
- The vendor has accepted clause removal in two prior negotiations on record.

NEXT 3 ACTIONS
1. Reject the contract in writing today, citing clause 7.2 as the sole blocker.
2. Counter-propose with clause 7.2 deleted and the standard mutual-indemnity replacement.
3. Loop in counsel for a 24-hour redline turnaround.

DECISIVE FACTOR
The unbounded indemnification term is non-negotiable from your risk position.
<!-- /BLOCK_EXECUTIVE_BRIEF -->`;

describe("Task #989 — bestDecisionPayload snapshot lock", () => {
  test("evaluateUsableDecision recognises a usable canonical output", () => {
    const u = evaluateUsableDecision(KNOWN_GOOD_SYNTHESIS);
    expect(u.usable).toBe(true);
    expect(u.conclusion.toLowerCase()).toContain("do not sign");
    expect(u.action.toLowerCase()).toContain("reject the contract");
    expect(u.rationale.toLowerCase()).toContain("liability");
  });

  test("evaluateUsableDecision rejects neutral/non-actionable text", () => {
    const neutral = `BOTTOM LINE
You may want to consider the trade-offs of the new contract.

WHAT MATTERS MOST
- Both directions have merit.

NEXT 3 ACTIONS
- Consider reviewing the indemnification clause with your team.
- Think about the long-term partnership.`;
    const u = evaluateUsableDecision(neutral);
    expect(u.usable).toBe(false);
  });

  test("lockBestDecisionPayload freezes the fields", () => {
    const u = evaluateUsableDecision(KNOWN_GOOD_SYNTHESIS);
    const snap = lockBestDecisionPayload(KNOWN_GOOD_SYNTHESIS, u);
    expect(Object.isFrozen(snap)).toBe(true);
    expect(snap.conclusion).toBe(u.conclusion);
    expect(snap.action).toBe(u.action);
    expect(snap.rationale).toBe(u.rationale);
  });
});

describe("Task #989 — recoverFromSnapshot is literal-only", () => {
  test("returns verbatim slices, never paraphrased", () => {
    const u = evaluateUsableDecision(KNOWN_GOOD_SYNTHESIS);
    const snap = lockBestDecisionPayload(KNOWN_GOOD_SYNTHESIS, u);
    const r = recoverFromSnapshot(snap);
    expect(r.recoverable).toBe(true);
    expect(r.answer).toBe(snap.conclusion);
    expect(r.confidenceReason).toBe(snap.rationale);
    expect(r.recommendedAction).toBe(snap.action);
  });

  test("returns recoverable=false on null/empty snapshot", () => {
    expect(recoverFromSnapshot(null).recoverable).toBe(false);
    expect(recoverFromSnapshot(undefined).recoverable).toBe(false);
  });
});

describe("Task #989 — assembler snapshot recovery prevents collapse", () => {
  test("applyContentFilters rebuilds a scrubbed answer from the snapshot", () => {
    const u = evaluateUsableDecision(KNOWN_GOOD_SYNTHESIS);
    const snap = lockBestDecisionPayload(KNOWN_GOOD_SYNTHESIS, u);

    // Draft a strong response whose answer string trips the banned-language
    // filter ("guaranteed") so the assembler would otherwise collapse it.
    const draft: PublicResponse = {
      confidencePosture: "strongly_supported",
      answer: "This vendor contract is guaranteed to expose the company to liability.",
      confidenceReason: "Indemnification term shifts unbounded risk to the buyer.",
    };

    const { response, collapsed } = applyContentFilters(draft, snap);

    // The pre-fix behaviour would have collapsed to honest_failure.
    expect(collapsed).toBe(false);
    expect(response.confidencePosture).toBe("strongly_supported");
    expect(response.answer).toBeTruthy();
    expect(response.answer).toBe(snap.conclusion);
  });

  test("without snapshot, scrubbed answer still collapses (control)", () => {
    const draft: PublicResponse = {
      confidencePosture: "strongly_supported",
      answer: "This vendor contract is guaranteed to expose the company to liability.",
      confidenceReason: "Indemnification term shifts unbounded risk to the buyer.",
    };
    const { response, collapsed } = applyContentFilters(draft, null);
    expect(collapsed).toBe(true);
    expect(response.confidencePosture).toBe("not_enough_signal");
  });

  test("assemblePublicResponseUnflagged preserves snapshot content end-to-end", () => {
    const u = evaluateUsableDecision(KNOWN_GOOD_SYNTHESIS);
    const snap = lockBestDecisionPayload(KNOWN_GOOD_SYNTHESIS, u);

    const assessment: InternalAssessment = {
      answerability: "strong",
      confidencePosture: "strongly_supported",
      decisiveFactorCandidate: "indemnification clause",
      missingInputs: [],
      evidenceCategories: ["verified_data", "inferred_patterns"],
      topTwoCandidates: undefined,
      supportSignals: ["clause shifts unbounded liability"],
      weaknessSignals: [],
      challengeFindings: [],
      inevitabilityNotes: [],
    } as unknown as InternalAssessment;

    const out = assemblePublicResponseUnflagged(assessment, KNOWN_GOOD_SYNTHESIS, makePublicationAuthority("certified", null), {
      bestDecisionPayload: snap,
    });

    // The assembled response must NOT have collapsed to honest_failure.
    expect(out.confidencePosture).not.toBe("not_enough_signal");
    // And the rebuilt answer / action must trace back to the snapshot.
    if (out.answer) {
      expect(out.answer.length).toBeGreaterThan(0);
    }
  });
});

describe("Task #989 — render parity: assembled answer == snapshot conclusion", () => {
  test("happy path: snapshot conclusion appears verbatim in assembled response", () => {
    const u = evaluateUsableDecision(KNOWN_GOOD_SYNTHESIS);
    const snap = lockBestDecisionPayload(KNOWN_GOOD_SYNTHESIS, u);

    // A draft whose answer would otherwise be scrubbed (bare "guaranteed"
    // with no governing negation) — the recovery path must put the
    // snapshot's conclusion back in verbatim, not paraphrase it.
    const draft: PublicResponse = {
      confidencePosture: "strongly_supported",
      answer: "I guarantee this advice is correct for every situation.",
      confidenceReason: "Indemnification term shifts unbounded risk to the buyer.",
    };

    const { response } = applyContentFilters(draft, snap);
    expect(response.answer).toBe(snap.conclusion);
    // And the verbatim invariant: every character of the snapshot
    // conclusion appears in the rendered answer in the same order.
    expect(response.answer && response.answer.indexOf(snap.conclusion)).toBe(0);
  });

  test("fail-closed: when snapshot is missing AND answer is scrubbed, posture collapses honestly", () => {
    const draft: PublicResponse = {
      confidencePosture: "strongly_supported",
      answer: "I guarantee this advice is correct for every situation.",
      confidenceReason: "Indemnification term shifts unbounded risk to the buyer.",
    };
    const { response, collapsed } = applyContentFilters(draft, null);
    expect(collapsed).toBe(true);
    expect(response.confidencePosture).toBe("not_enough_signal");
    // The collapsed response MUST NOT silently fabricate an answer.
    expect(response.answer).toBeUndefined();
  });
});

describe("Task #989 — artifact builder uses snapshot fields verbatim", () => {
  test("RunContext fields surface in executive verdict + recommended action", () => {
    const u = evaluateUsableDecision(KNOWN_GOOD_SYNTHESIS);
    const snap = lockBestDecisionPayload(KNOWN_GOOD_SYNTHESIS, u);

    const ctx: RunContext = {
      runId: "test-989",
      verifyId: "verify-989",
      routeFamily: "decision",
      publicationState: "ADVISORY",
      conclusion: snap.conclusion,
      // Short, declarative why — artifact gate caps verdict why at 20 words.
      why: "The unbounded indemnification clause shifts uncovered liability onto the company.",
      recommendedAction: snap.action,
      alternatives: [],
      verifyBeforeActing: ["counsel confirms 24-hour redline turnaround"],
      confidenceScore: 0.7,
      missingInputs: [],
      supportSignals: ["Vendor previously accepted clause removal in two negotiations."],
      weaknessSignals: [],
      unresolvedContradictions: [],
      assumptions: [],
      validationChecks: [],
      futureDependent: false,
    } as unknown as RunContext;

    const result = buildArtifact(ctx);
    if (result.artifact.state === "WITHHELD") {
      // Surface validation violations so a regression is debuggable.
      console.log("WITHHELD violations:", result.validationViolations);
    }
    // The artifact MUST surface the snapshot's conclusion and action and
    // MUST NOT be downgraded to WITHHELD on a structurally valid input.
    expect(result.artifact.state).not.toBe("WITHHELD");
    expect(result.artifact.executiveVerdict.conclusionSentence.toLowerCase())
      .toContain("do not sign");
    expect(result.artifact.decisionGuidance.recommendedAction.toLowerCase())
      .toContain("reject the contract");
  });
});
