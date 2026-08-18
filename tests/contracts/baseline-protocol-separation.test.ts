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
import {
  buildWithheldFinalAnswer,
  PUBLIC_WITHHELD_ANSWER_PARTS,
} from "@shared/terminal-outcome";
import { resolveTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome";
import { isAnswerable } from "@shared/answerability";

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

  describe("truthIntegrityGate + resolver: baseline never becomes the published body (Task #1215 — F-002)", () => {
    // Task #1215 (F-002 — Baseline Authority Lock) inverts what this
    // suite enforces. Before #1215 the gate accepted a `baseline`
    // slot and could surface the baseline body as a Block-E repair-
    // drift fallback (under chosenSource="baseline"). The locked
    // post-#1215 contract is stricter: baseline is never a gate
    // input. The published body comes from synth or recovery (or the
    // canonical withhold envelope). We re-prove the original
    // separation guarantees here through the resolver, which is the
    // surface that still receives `standardOutput` so the leak-path
    // tests remain meaningful.
    const SYNTH_BODY =
      "Recommendation: ship the smaller pilot in Q3 contingent on legal sign-off. The dominant constraint is the regulatory deadline. Escalate within 48 hours if the pilot exceeds two hundred users in week one.";
    const BASELINE_BODY =
      "Suggestion: launch the broader rollout in Q3 once legal review concludes. The primary constraint is the regulatory milestone. Reassess within forty-eight hours if user counts exceed two hundred during the first week.";
    const RECOVERY_BODY =
      "Recommendation: stage the smaller pilot in Q3 once legal sign-off lands. The dominant constraint is the regulatory deadline. Escalate within forty-eight hours if the pilot grows past two hundred users during week one.";
    const VALIDATOR_OPTIONS = {
      bannedLanguagePredicate: containsBannedLanguage,
      nakedEstimateRepair: (s: string) => repairNakedEstimates(s).text,
      nakedEstimatePredicate: containsNakedEstimate,
    };
    const CANONICAL_WITHHOLD = buildWithheldFinalAnswer(PUBLIC_WITHHELD_ANSWER_PARTS);

    it("returns the synth body when synth is viable (gate input has no baseline slot)", () => {
      const result = truthIntegrityGate({
        synth: SYNTH_BODY,
        advisoryRecovery: null,
        validatorOptions: VALIDATOR_OPTIONS,
      });
      // chosenSource is `synth` (the only viable candidate); body is
      // byte-identical to the synth input.
      expect(result.body).toBe(SYNTH_BODY);
      expect(result.metadata?.chosenSource).toBe("synth");
    });

    it("Case C: synth unsafe + baseline substantive → resolver WITHHOLDS (baseline never substitutes)", () => {
      // The original 13380 fix used to promote baseline here. Under
      // Task #1215 the gate cannot see baseline — only synth is
      // viable, and a too-short / unsafe synth fails pre-filters. The
      // resolver MUST publish the canonical withhold envelope; the
      // raw `BASELINE_BODY` body must not surface anywhere on the
      // public payload.
      // Guard: the fixture userInput must stay non-answerable. If isAnswerable()
      // ever returns true for this string, #1282 fires and the resolver produces
      // advisory instead of withheld — breaking the F-002 invariant this test locks.
      expect(isAnswerable("Q3 rollout baseline comparison data.")).toBe(false);
      const out = resolveTerminalOutcome({
        sessionId: 921501,
        userInput: "Q3 rollout baseline comparison data.",
        standardOutput: BASELINE_BODY, // present on session, comparison-only
        synthesizedOutput: "ok",        // unsafe / too short → fails pre-filter
      });
      expect(out.publicationState).toBe("withheld");
      expect(out.finalAnswer).toBe(CANONICAL_WITHHOLD);
      // F-002 invariant: baseline body must never surface on the public payload.
      expect(out.finalAnswer).not.toContain("Suggestion: launch the broader rollout");
      expect(out.truthIntegrityMetadata?.chosenSource).toBe("none");
      expect(out.truthIntegrityMetadata?.withheld).toBe(true);
    });

    it("Case D: synth null + recovery valid + baseline present → answer = recovery", () => {
      // The recovery slot remains the only legitimate non-synth gate
      // candidate. When synth is null but `advisoryRecovery` carries
      // a substantive body — and `standardOutput` is also present on
      // the session as a comparison body — the gate must publish the
      // recovery body and NEVER the baseline.
      const result = truthIntegrityGate({
        synth: null,
        advisoryRecovery: RECOVERY_BODY,
        validatorOptions: VALIDATOR_OPTIONS,
      });
      expect(result.body).toBe(RECOVERY_BODY);
      expect(result.metadata?.chosenSource).toBe("recovery");
      expect(result.metadata?.withheld).toBe(false);
      // The body MUST NOT carry the baseline body's distinguishing
      // wording even though the session-level baseline existed.
      expect(result.body).not.toContain("Suggestion: launch the broader rollout");
    });

    it("withhold/no-viable-body: when synth is null, gate emits the canonical envelope and chosenSource='none'", () => {
      const result = truthIntegrityGate({
        synth: null,
        advisoryRecovery: null,
        validatorOptions: VALIDATOR_OPTIONS,
      });
      expect(result.metadata?.chosenSource).toBe("none");
      expect(result.body).toBe(CANONICAL_WITHHOLD);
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

    it("public status delivery sources answer from the canonical publication only", () => {
      // CPA-V1 removed the legacy synthesized-output passthrough entirely.
      // Public callers must now receive the exact active-publication bytes.
      expect(routesSrc).toContain("const delivery = statusPublicDelivery!;");
      expect(routesSrc).toContain("protocolOutput = delivery.body;");
    });

    it("public protocolOutput cannot fall back to standardOutput", () => {
      const protocolAnchor = routesSrc.indexOf("let protocolOutput: string | null = null;");
      const publicBranchStart = routesSrc.lastIndexOf("if (!isAdmin) {", protocolAnchor);
      const adminBranchStart = routesSrc.indexOf("} else if (isTerminal) {", publicBranchStart);
      expect(protocolAnchor).toBeGreaterThanOrEqual(0);
      expect(publicBranchStart).toBeGreaterThanOrEqual(0);
      expect(adminBranchStart).toBeGreaterThan(publicBranchStart);
      const publicBranch = routesSrc.slice(publicBranchStart, adminBranchStart);
      expect(publicBranch).toContain("protocolOutput = delivery.body;");
      expect(publicBranch).not.toMatch(/protocolOutput\s*=\s*[^;]*standardOutput/);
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

    it("verification-share protocol output uses exact canonical-publication bytes", () => {
      // CPA-V1 removed every verification-share synthesis fallback. The route
      // must resolve one canonical delivery and expose its body unchanged.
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
      expect(block).toContain("const publicDelivery = await resolveCanonicalRoutePublicDelivery(matchedSession);");
      expect(block).toContain("const protocolOutput: string = publicDelivery.body;");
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
