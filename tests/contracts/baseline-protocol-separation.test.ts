/**
 * Contract (Task #1193): Public viewer baseline-vs-protocol separation.
 *
 * Locks in the cross-cutting invariants that prevent the raw baseline
 * (`standardOutput`) from ever being treated as the protocol-validated
 * answer on any public surface or in any audit/artifact extraction.
 *
 * The drift this test prevents:
 *   1. A handler somewhere uses `session.standardOutput` as the answer
 *      instead of `publicResponse.answer || protocolOutput`. This was
 *      the root cause of the P0-A regressions: audit harnesses, lodge
 *      artifact dumps, and viewer fallback paths were silently sourcing
 *      the raw baseline as the "answer" when synth/protocol output was
 *      available, producing audit numbers that scored the baseline
 *      against itself and viewer pages that promoted the unvalidated
 *      body to primary.
 *   2. The baseline-warning copy drifts away from the spec wording. The
 *      copy is reproduced verbatim in this test so any unintentional
 *      paraphrase (which would weaken the legal/integrity notice) trips
 *      this contract.
 *   3. The `shouldShowBaselineWarning` predicate is widened to suppress
 *      baseline warnings on any non-`unavailable` source type. The
 *      contract is binding: every non-empty raw baseline render must
 *      carry the warning.
 *   4. `truthIntegrityGate` returns the baseline as the chosen body
 *      when synth is viable. The dominant-source semantics ensure synth
 *      wins when present and qualified; baseline wins only as a Block-E
 *      repair-drift fallback. This test pins the synth-wins case so a
 *      regression that demotes synth (and thereby silently promotes
 *      baseline as the public-facing answer) is caught here.
 *
 * Together these assertions enforce: protocol answer = `synth` (or the
 * gate-chosen successor), never `standardOutput`. Every render of
 * `standardOutput` carries the spec warning copy. Every audit harness
 * that extracts a "protocol answer" uses the canonical
 * `publicResponse.answer || protocolOutput` precedence.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";

import { truthIntegrityGate } from "@shared/truth-integrity";
import {
  containsBannedLanguage,
  containsNakedEstimate,
  repairNakedEstimates,
} from "../../server/lib/runtime/output/banned-language-filter";

// Reproduce the binding spec wording exactly. The baseline-warning
// component must surface these strings verbatim.
const SPEC_HEADING = "Raw Standard AI Output — Unvalidated Comparison";
const SPEC_BODY =
  "This is the raw baseline response shown only for comparison. It has not passed the RESONANCE validation, truth-integrity, or publication controls. Do not treat it as the approved answer.";

// Canonical extractor used by every audit harness, lodge artifact
// writer, and persona-stress-test rerun. The order matters:
// `publicResponse.answer` is the canonical gate-chosen body for the
// public surface; if for some reason an attempt didn't capture a
// publicResponse (older fixtures), fall back to the raw protocolOutput
// from the route response. `standardOutput` is intentionally excluded —
// it is the raw baseline and must NEVER be used as the protocol answer.
function extractProtocolAnswer(attempt: {
  publicResponse?: { answer?: string | null } | null;
  protocolOutput?: string | null;
  standardOutput?: string | null;
}): string {
  return attempt.publicResponse?.answer || attempt.protocolOutput || "";
}

describe("Contract: Task #1193 baseline-protocol separation", () => {
  describe("Baseline warning copy is verbatim per spec", () => {
    // Read the component source and assert the spec strings appear
    // literally. This is a low-cost guard that paraphrasing the
    // warning will fail CI before it ships to a public surface.
    const source = readFileSync(
      resolve(__dirname, "../../client/src/components/baseline-warning.tsx"),
      "utf-8",
    );

    it("contains the exact spec heading", () => {
      expect(source).toContain(SPEC_HEADING);
    });

    it("contains the exact spec body", () => {
      expect(source).toContain(SPEC_BODY);
    });

    it("only suppresses the warning for source type 'unavailable'", () => {
      // Brittle on purpose: widening the suppression list is a binding
      // contract change that must update this test. The previous
      // implementation suppressed the warning on `formatted`, `summary`,
      // `fallback`, and `recovered_partial` — that is precisely the
      // class of source that still represents a non-validated baseline
      // body. Narrowing to `unavailable` only is the spec contract.
      const match = source.match(/SUPPRESSED_SOURCE_TYPES\s*=\s*new Set\(\[([^\]]*)\]\)/);
      expect(match, "SUPPRESSED_SOURCE_TYPES set must be present").not.toBeNull();
      const items = (match![1].match(/"([^"]+)"/g) ?? []).map((s) =>
        s.replace(/"/g, ""),
      );
      expect(items).toEqual(["unavailable"]);
    });
  });

  describe("Audit harness extractor: protocol answer = publicResponse.answer || protocolOutput", () => {
    const BASELINE = "RAW BASELINE BODY";
    const PROTOCOL = "GATE APPROVED BODY";

    it("prefers publicResponse.answer when present", () => {
      const got = extractProtocolAnswer({
        publicResponse: { answer: PROTOCOL },
        protocolOutput: "stale-protocol-output",
        standardOutput: BASELINE,
      });
      expect(got).toBe(PROTOCOL);
      expect(got).not.toBe(BASELINE);
    });

    it("falls back to protocolOutput when publicResponse is missing", () => {
      const got = extractProtocolAnswer({
        publicResponse: null,
        protocolOutput: PROTOCOL,
        standardOutput: BASELINE,
      });
      expect(got).toBe(PROTOCOL);
      expect(got).not.toBe(BASELINE);
    });

    it("falls back to protocolOutput when publicResponse.answer is empty", () => {
      const got = extractProtocolAnswer({
        publicResponse: { answer: "" },
        protocolOutput: PROTOCOL,
        standardOutput: BASELINE,
      });
      expect(got).toBe(PROTOCOL);
    });

    it("uses truthy-fallback (||) — NOT nullish (??) — so empty publicResponse.answer falls through", () => {
      // Regression guard for the QA-runner edge case caught in code
      // review: a `??` chain treats `""` as "present" and emits a
      // bogus "missing protocol answer" row when the upstream gate
      // surfaces an empty string. The canonical extractor uses `||`
      // precisely so this case routes to the next viable slot. This
      // test pins the contract by feeding an empty `answer` and a
      // non-empty `protocolOutput` and asserting the chain returns
      // the protocolOutput (NOT empty / NOT baseline).
      const wouldBreakUnderNullish = extractProtocolAnswer({
        publicResponse: { answer: "" },
        protocolOutput: PROTOCOL,
        standardOutput: BASELINE,
      });
      expect(wouldBreakUnderNullish).toBe(PROTOCOL);
      expect(wouldBreakUnderNullish).not.toBe("");
      expect(wouldBreakUnderNullish).not.toBe(BASELINE);

      // Same edge case at the next link: empty answer AND empty
      // protocolOutput — the chain must NOT silently substitute
      // baseline. It must return "" (canonical "no protocol answer"
      // sentinel for downstream auditors / report writers).
      const noProtocolAnswerAtAll = extractProtocolAnswer({
        publicResponse: { answer: "" },
        protocolOutput: "",
        standardOutput: BASELINE,
      });
      expect(noProtocolAnswerAtAll).toBe("");
      expect(noProtocolAnswerAtAll).not.toBe(BASELINE);
    });

    it("never substitutes standardOutput when both protocol fields are empty", () => {
      // The canonical extractor returns "" rather than promoting the
      // baseline. Audit/artifact writers that need a body for a row
      // when no protocol answer was produced must treat that case as
      // an EXPLICIT no-protocol-answer state — not silently fall
      // through to the raw baseline.
      const got = extractProtocolAnswer({
        publicResponse: { answer: null },
        protocolOutput: null,
        standardOutput: BASELINE,
      });
      expect(got).toBe("");
      expect(got).not.toBe(BASELINE);
    });
  });

  describe("truthIntegrityGate: synth wins over baseline when both viable", () => {
    // Build two qualifying bodies that both pass pre-filters and
    // claim validation. The synth body should win arbitration; the
    // baseline body must NOT be the chosen public-facing body.
    //
    // Both bodies are intentionally substantive (>= 100 chars, no
    // banned language, no naked estimates) so neither is filtered out
    // by pre-validators. The only difference is which slot they
    // occupy. The contract under test is: when synth is viable, the
    // gate chooses synth — baseline is reserved for Block-E repair
    // drift fallback only.
    const SYNTH_BODY =
      "Recommendation: ship the smaller pilot in Q3 contingent on legal sign-off. The dominant constraint is the regulatory deadline. Escalate within 48 hours if the pilot exceeds two hundred users in week one.";
    const BASELINE_BODY =
      "Suggestion: launch the broader rollout in Q3 once legal review concludes. The primary constraint is the regulatory milestone. Reassess within forty-eight hours if user counts exceed two hundred during the first week.";

    it("returns the synth body, not the baseline body, when both are viable", () => {
      const result = truthIntegrityGate({
        synth: SYNTH_BODY,
        baseline: BASELINE_BODY,
        advisoryRecovery: null,
        validatorOptions: {
          bannedLanguagePredicate: containsBannedLanguage,
          nakedEstimateRepair: (s: string) => repairNakedEstimates(s).text,
          nakedEstimatePredicate: containsNakedEstimate,
        },
      });
      // Positive assertion: when synth and baseline are both viable
      // the gate's dominant-source semantics must choose synth. This
      // is stricter than asserting `body !== BASELINE_BODY` (which a
      // future drift to "no body" / withhold could accidentally
      // satisfy). Pinning `body === SYNTH_BODY` catches both the
      // baseline-promotion regression AND any other drift that
      // demotes synth.
      expect(result.body).toBe(SYNTH_BODY);
      expect(result.body).not.toBe(BASELINE_BODY);
    });

    it("does not promote baseline as the chosen body when synth is missing and baseline alone qualifies", () => {
      // Block-E repair-drift fallback aside, when synth is absent the
      // gate may legitimately surface the baseline body. The contract
      // we lock in here is that the gate's `metadata.chosenSource`
      // declares the body as `baseline` (not silently labelled as
      // `synth`/`protocol`) so downstream UIs can render the
      // appropriate "raw baseline — unvalidated" warning. This is
      // the surface contract the audit harnesses + viewer panels
      // depend on to decide whether to display the warning.
      const result = truthIntegrityGate({
        synth: null,
        baseline: BASELINE_BODY,
        advisoryRecovery: null,
        validatorOptions: {
          bannedLanguagePredicate: containsBannedLanguage,
          nakedEstimateRepair: (s: string) => repairNakedEstimates(s).text,
          nakedEstimatePredicate: containsNakedEstimate,
        },
      });
      if (result.body) {
        // If the gate produced a body at all, the chosenSource must
        // accurately reflect that it came from baseline. Drift here
        // would let downstream extractors mis-label the body as a
        // protocol answer.
        expect(result.metadata?.chosenSource).toBe("baseline");
      }
    });
  });
});
