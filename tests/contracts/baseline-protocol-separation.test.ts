/**
 * Contract (Task #1193): Public viewer baseline-vs-protocol separation.
 *
 * Locks in the cross-cutting invariants that prevent the raw baseline
 * (`standardOutput`) from ever being treated as the protocol-validated
 * answer on any public surface or in any audit/artifact extraction.
 *
 * The drift this test prevents:
 *   1. A handler somewhere uses `session.standardOutput` as the answer
 *      instead of the canonical
 *      `publicResponse.answer || protocolOutput || synthesizedOutput`
 *      precedence (the 3-slot chain implemented by the shared
 *      `extractProtocolAnswer` helper — Task #1194). This was the root
 *      cause of the P0-A regressions: audit harnesses, lodge artifact
 *      dumps, and viewer fallback paths were silently sourcing the raw
 *      baseline as the "answer" when synth/protocol output was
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
 * `publicResponse.answer || protocolOutput || synthesizedOutput`
 * precedence — implemented by the shared `extractProtocolAnswer`
 * helper imported below (Task #1194).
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

// Task #1194 — the contract test now imports the REAL canonical helper
// instead of carrying its own local copy. Previously the local copy and
// every audit harness/artifact writer/QA runner each kept their own
// inlined chain (Task #1193 aligned them but did not centralize them);
// the next surface that needed the protocol answer was one copy-paste
// mistake away from re-introducing the P0-A regression. Importing the
// real helper here is what binds the contract: every assertion below
// runs against the exact extractor that ships in production extraction
// paths, so any future drift in the helper source order trips this
// contract immediately.
import { extractProtocolAnswer } from "@shared/protocol-answer";

// Reproduce the binding spec wording exactly. The baseline-warning
// component must surface these strings verbatim.
const SPEC_HEADING = "Raw Standard AI Output — Unvalidated Comparison";
const SPEC_BODY =
  "This is the raw baseline response shown only for comparison. It has not passed the RESONANCE validation, truth-integrity, or publication controls. Do not treat it as the approved answer.";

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

  describe("Audit harness extractor: protocol answer = publicResponse.answer || protocolOutput || synthesizedOutput (Task #1194)", () => {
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

    it("chosenSource→body coupling: when chosenSource is non-baseline, body MUST equal that source's body (not baseline string)", () => {
      // Stronger coupling assertion: it is not enough that synth is
      // chosen; the returned `body` must be byte-identical to the
      // synth input (modulo gate-applied repair). A regression that
      // labelled the chosen source as `synth` while silently emitting
      // the baseline string would defeat all downstream warnings —
      // the warning suppression keys on chosenSource, so a mismatched
      // body+source pair would render the baseline body without the
      // "unvalidated" warning. We pin both sides of the equality.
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
      expect(result.body).toBe(SYNTH_BODY);
      expect(result.metadata?.chosenSource).not.toBe("baseline");
      // The body must NOT contain the baseline body's distinguishing
      // tokens. (The two bodies share generic phrasing but differ in
      // distinctive wording — this catches a partial-substitution
      // regression that tries to splice baseline content into a
      // synth-labelled response.)
      expect(result.body).not.toContain("Suggestion: launch the broader rollout");
    });

    it("withhold/no-viable-body: when both synth and baseline are null/empty, gate MUST NOT label result as a synth/protocol answer", () => {
      // The withheld-state primary-body invariant. When neither synth
      // nor baseline is viable the gate emits a canonical withhold
      // sentinel ("I can't release a reliable answer …") in `body` so
      // the UI has a body to render in the withhold panel. The CRITICAL
      // contract under #1193 is that this body is NOT labelled as a
      // validated protocol answer (chosenSource must not be `synth`)
      // and is NOT silently sourced from a leaked baseline string. A
      // regression that filled the body with a real baseline answer
      // and labelled it `synth` would re-introduce the P0 the task
      // fixes.
      const result = truthIntegrityGate({
        synth: null,
        baseline: null,
        advisoryRecovery: null,
        validatorOptions: {
          bannedLanguagePredicate: containsBannedLanguage,
          nakedEstimateRepair: (s: string) => repairNakedEstimates(s).text,
          nakedEstimatePredicate: containsNakedEstimate,
        },
      });
      // chosenSource MUST NOT falsely claim the empty/withhold body is
      // a validated protocol answer.
      expect(result.metadata?.chosenSource ?? null).not.toBe("synth");
      // The body is either empty (legacy gate behavior) or a canonical
      // withhold sentinel (current gate behavior). Either is fine —
      // both render correctly in the withhold panel. What is NOT fine
      // is the body containing distinguishing baseline content. We
      // pin the sentinel marker so any drift away from the canonical
      // withhold string (which would mean a real answer slipped in)
      // trips the test.
      const body = result.body || "";
      const isEmpty = body === "";
      const isWithholdSentinel = /can'?t release a reliable answer/i.test(body);
      expect(
        isEmpty || isWithholdSentinel,
        `body must be empty or withhold sentinel; got: ${body.slice(0, 120)}`,
      ).toBe(true);
    });
  });

  describe("Route resolver: V2 fallback chain MUST NOT include standardOutput", () => {
    // Lock the routes.ts contract by inspecting the source. The
    // V2-no-envelope passthrough branch was the documented carrier for
    // the P0 regression where `viewFinalPublicAnswer` could land on
    // `session.standardOutput` (raw baseline) when synth was absent.
    // The post-#1193 contract: that branch reads ONLY `synthesizedOutput`
    // (or empty → withhold). We grep for the regression pattern here so
    // any future edit that re-introduces `|| session.standardOutput` in
    // the public-answer chain trips this contract immediately.
    const routesSrc = readFileSync(
      resolve(__dirname, "../../server/routes.ts"),
      "utf-8",
    );

    it("does not assign session.standardOutput to viewFinalPublicAnswer", () => {
      // Look for the canonical regression pattern: assignment of a
      // chain that includes `session.standardOutput` to
      // `viewFinalPublicAnswer`. The fixed version reads
      // `(session.synthesizedOutput || "") as string`.
      const regressionPattern =
        /viewFinalPublicAnswer\s*=\s*\([^)]*session\.standardOutput[^)]*\)/;
      expect(routesSrc).not.toMatch(regressionPattern);
    });

    it("V2 passthrough branch sources answer from synthesizedOutput only (not standardOutput)", () => {
      // The post-fix branch must read synthesizedOutput WITHOUT a
      // baseline fallback. Pin the exact assignment so future drift
      // (e.g. re-adding `|| session.standardOutput` "for safety") is
      // caught at the contract layer rather than in production.
      expect(routesSrc).toContain(
        'viewFinalPublicAnswer = (session.synthesizedOutput || "") as string;',
      );
    });

    it("protocolOutput slot is sourced from viewFinalPublicAnswer (single source of truth)", () => {
      // The /view payload exposes `protocolOutput` and (via the
      // attached PublicResponse) `publicResponse.answer`. Both must
      // resolve from the same canonical variable so audit harnesses
      // that read either field get an identical answer. This pin
      // ensures the route does not accidentally split the two sources.
      expect(routesSrc).toContain(
        "let protocolOutput: string | null = viewFinalPublicAnswer;",
      );
    });
  });

  describe("Verification-share route: /api/public/v/:verificationId protocol extraction", () => {
    // The verification-share endpoint powers the public /v/{id} page —
    // an unauthenticated surface that publishes the protocol answer
    // alongside the raw baseline for comparison. Pre-#1193 the legacy
    // resolver fallback here passed `standardOutput` into
    // `resolveFinalPublicAnswerV2`, which on legacy rows whose synth
    // never persisted would derive the protocol body from the raw
    // baseline — silently promoting an unvalidated answer onto the
    // most-shared public surface in the product. The post-fix
    // contract: the legacy fallback receives `standardOutput: null`
    // so the resolver cannot select the baseline as a protocol
    // answer; the V2 paths read native → envelope → synth only and
    // never include `standardOutput` in the chain.
    const routesSrc = readFileSync(
      resolve(__dirname, "../../server/routes.ts"),
      "utf-8",
    );

    it("verification-share legacy resolver call passes standardOutput: null (#1193)", () => {
      // Locate the verify-share route block and assert that within
      // its bounds the legacy resolver is invoked with `standardOutput:
      // null`. Slice the route block by its opening route marker so
      // this assertion is local to the right code path.
      const start = routesSrc.indexOf('app.get("/api/public/v/:verificationId"');
      expect(start, "verify-share route handler must exist").toBeGreaterThan(0);
      // End at the next top-level `app.get(` or `app.post(` registration
      // — robust against future additions inside this handler.
      const afterStart = routesSrc.slice(start + 1);
      const nextRouteRel = afterStart.search(/\n\s*app\.(get|post|put|patch|delete)\(/);
      const end = nextRouteRel >= 0 ? start + 1 + nextRouteRel : routesSrc.length;
      const block = routesSrc.slice(start, end);
      // Either no legacy resolver call remains in this block (V2 path
      // collapsed it away) OR the call must explicitly pass
      // `standardOutput: null`. Both satisfy the contract; the
      // forbidden state is `standardOutput: matchedSession.standardOutput`.
      const hasLegacyCall = /resolveFinalPublicAnswerV2\(/.test(block);
      if (hasLegacyCall) {
        expect(block).toContain("standardOutput: null");
        expect(block).not.toMatch(
          /standardOutput:\s*matchedSession\.standardOutput/,
        );
      }
    });

    it("verification-share V2 fallback sources answer from synthesizedOutput only (no standardOutput)", () => {
      // Lock the V2-no-envelope branch on the verify-share route.
      // The post-fix branch reads `matchedSession.synthesizedOutput || null`.
      // The forbidden regression is any expression that ORs with
      // `matchedSession.standardOutput` here.
      const start = routesSrc.indexOf('app.get("/api/public/v/:verificationId"');
      const afterStart = routesSrc.slice(start + 1);
      const nextRouteRel = afterStart.search(/\n\s*app\.(get|post|put|patch|delete)\(/);
      const end = nextRouteRel >= 0 ? start + 1 + nextRouteRel : routesSrc.length;
      const block = routesSrc.slice(start, end);
      // Forbidden pattern: any assignment that ORs synth with
      // standardOutput inside the verify-share handler.
      expect(block).not.toMatch(
        /matchedSession\.synthesizedOutput\s*\|\|\s*matchedSession\.standardOutput/,
      );
      // Confirm the V2 passthrough branch is present.
      expect(block).toContain(
        "protocolOutput = matchedSession.synthesizedOutput || null;",
      );
    });

    it("verification-share payload exposes baseline as a SEPARATE field (not as protocol answer)", () => {
      // The payload must keep the raw baseline reachable for
      // comparison rendering (which the public viewer wraps in the
      // canonical unvalidated-baseline warning), but it must live in
      // a distinct `standardOutput` slot — never as the value of
      // `protocolOutput`. The presence of the assignment
      //   `let standardOutput: string | null = matchedSession.standardOutput || null;`
      // alongside the protocol-answer branch above proves the two
      // fields are sourced independently.
      const start = routesSrc.indexOf('app.get("/api/public/v/:verificationId"');
      const afterStart = routesSrc.slice(start + 1);
      const nextRouteRel = afterStart.search(/\n\s*app\.(get|post|put|patch|delete)\(/);
      const end = nextRouteRel >= 0 ? start + 1 + nextRouteRel : routesSrc.length;
      const block = routesSrc.slice(start, end);
      expect(block).toContain(
        "let standardOutput: string | null = matchedSession.standardOutput || null;",
      );
    });
  });
});
