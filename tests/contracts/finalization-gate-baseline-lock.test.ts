/**
 * Contract (Task #1216): Block legacy fallback chain so old answers can never
 * re-publish baselines.
 *
 * Background
 * ----------
 * `server/lib/runtime/finalization-gate.ts` historically maintained its own
 * answer-publication ladder of the form
 *
 *     publicDecisionOutputText || synthesizedOutputText || standardOutputText
 *
 * (lines 1100-1282 in the pre-#1216 source). This was an independent
 * publication path that ran outside the `truthIntegrityGate`'s input shape
 * and could route the raw baseline (`session.standardOutput`) into the
 * candidate set tagged for the artifact-delivery gate, into the
 * post-overwrite `synthesizedOutput` column, and into the
 * `finalOutputText` used downstream by the four-layer / ethics / ADES
 * leak validation surfaces.
 *
 * Task #1215 (F-002 — Baseline Authority Lock) removed the `baseline`
 * slot from `truthIntegrityGate` at the type level. Task #1216 closes
 * the matching residual hole in the finalization-gate so there is
 * exactly one place the runtime can select the published "answer" — and
 * baseline is never one of the answer-bearing inputs at any of those
 * sites. The pre-#1216 chain was acknowledged as a P2 carry-over (it
 * sits outside the F-002 acceptance grep boundary because no string-
 * template path writes `finalAnswer = standardOutput`), but a future
 * change could trivially re-introduce baseline-as-answer here.
 *
 * What this contract pins
 * -----------------------
 *  1. The legacy `standardOutputText` answer-binding is gone — the
 *     identifier no longer appears as a value-bearing token in the
 *     finalization-gate source. (Comments are stripped before scanning
 *     so the historical commentary that documents the fix is not
 *     mistaken for a regression.)
 *  2. The `primaryCandidate` and `fallbackCandidate` ladders bind only
 *     `publicDecisionOutputText` and `synthesizedOutputText`. Baseline
 *     never enters either ladder.
 *  3. The trailing `finalOutputText` fallback no longer carries a
 *     `|| standardOutputText` rung. The terminal fallback is the empty
 *     string (canonical "no answer body" sentinel) — never the raw
 *     baseline.
 *  4. `session.standardOutput` is still readable (it remains the
 *     comparison-only source for `hasStandardOutput` accounting and
 *     for the V2 chokepoint dispatch's `standardOutput: std || null`
 *     forwarding into the resolver). The contract distinguishes
 *     answer-publication chains (forbidden) from comparison/diagnostic
 *     reads (permitted) by scanning ONLY for the chain shapes that
 *     actually publish — not for every mention of the field.
 *
 * How the regression is locked
 * ----------------------------
 * The test reads the live `server/lib/runtime/finalization-gate.ts`
 * source, strips comments and string literals (so the documentation
 * comments above each post-#1216 site do not trip the regex), and
 * fails if it finds any chain that ORs an answer-bearing identifier
 * with `standardOutput` / `standardOutputText`. A re-introduction
 * (e.g. someone adding `|| session.standardOutput` "for safety" or
 * declaring a fresh `standardOutputText = ...` and routing it into
 * the candidate set) trips this contract immediately at the
 * pre-deploy gate.
 *
 * Sibling contracts:
 *   - `tests/contracts/baseline-protocol-separation.test.ts` —
 *     view-time / route-layer baseline separation (Task #1193 / #1215).
 *   - `tests/contracts/protocol-answer-chain-guard.test.ts` —
 *     repo-wide lint guard against inline `publicResponse → protocolOutput`
 *     chains (Task #1196 / #1197).
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";

const FILE_REL = "server/lib/runtime/finalization-gate.ts";
const SRC_PATH = resolve(__dirname, "../..", FILE_REL);

/** Strip JS/TS comments and string literals so docstrings and label
 *  strings that legitimately mention the chain shape (for diagnostics,
 *  audit-row source labels, prose) do not trip the regex. Mirrors the
 *  helper in `protocol-answer-chain-guard.test.ts` so the two guards
 *  share the same scanning semantics. */
function stripCommentsAndStrings(src: string): string {
  let s = src;
  s = s.replace(/\/\*[\s\S]*?\*\//g, " ");
  s = s.replace(/\/\/[^\n]*/g, " ");
  s = s.replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
  s = s.replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
  s = s.replace(/`(?:[^`\\]|\\.)*`/g, "``");
  return s;
}

describe("Contract: Task #1216 — finalization-gate.ts blocks legacy baseline-answer fallback chain", () => {
  const raw = readFileSync(SRC_PATH, "utf-8");
  const stripped = stripCommentsAndStrings(raw);

  it("declares no `standardOutputText` value-bearing identifier in the answer-publication path", () => {
    // The historical declarations were:
    //   const standardOutputText = session.standardOutput && session.standardOutput.length > 10
    //     ? session.standardOutput : null;
    // and any references that consumed `standardOutputText` in answer
    // ladders (`||` / `??` chains feeding the candidate set or the
    // terminal `finalOutputText`). Both forms are forbidden post-#1216.
    expect(
      stripped,
      "finalization-gate.ts must not declare a `standardOutputText` answer-bearing local — Task #1216 removed the third rung of the publication ladder.",
    ).not.toMatch(/\bstandardOutputText\b/);
  });

  it("does not OR an answer-bearing identifier with session.standardOutput in any publication chain", () => {
    // Two regression shapes the lock catches:
    //   primaryCandidate = publicDecisionOutputText || synthesizedOutputText || session.standardOutput
    //   finalOutputText = ... || session.standardOutput || ""
    // Scan for any `|| ... session.standardOutput` or `?? ...
    // session.standardOutput` proximity that would re-introduce the
    // baseline as a falsy-fallback answer source.
    const orChainPattern =
      /(?:\|\||\?\?)\s*(?:[^;\n]{0,80}?)\bsession\.standardOutput\b/g;
    const matches: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = orChainPattern.exec(stripped)) !== null) {
      matches.push(m[0].replace(/\s+/g, " ").trim().slice(0, 160));
    }
    expect(
      matches,
      [
        "Forbidden baseline-as-answer fallback re-introduced in finalization-gate.ts:",
        ...matches.map((s) => `  - ${s}`),
        "",
        "Per Task #1216: `session.standardOutput` (raw baseline) is comparison-only.",
        "It must never be ORed into the publication ladder. Funnel the answer",
        "selection through the candidate set tagged for the artifact-delivery",
        "gate (which carries only publicDecisionOutput and synthesizedOutput",
        "post-#1216) or through the truth-integrity gate (whose input shape,",
        "per Task #1215 F-002, no longer carries a `baseline` slot).",
      ].join("\n"),
    ).toEqual([]);
  });

  it("primaryCandidate and fallbackCandidate bind ONLY publicDecisionOutputText and synthesizedOutputText", () => {
    // Pin the exact post-#1216 ladder shapes. Brittle on purpose —
    // any reformat that legitimately changes the binding must update
    // this test in lockstep, which is what makes the contract binding.
    expect(stripped).toContain(
      "const primaryCandidate = publicDecisionOutputText || synthesizedOutputText",
    );
    expect(stripped).toContain(
      "const fallbackCandidate = publicDecisionOutputText ? synthesizedOutputText : null",
    );

    // Locate the primaryCandidate/fallbackCandidate declarations and
    // assert neither RHS contains `standardOutput` in any form. This
    // catches a future change that keeps the LHS but appends a third
    // rung (e.g. `... || synthesizedOutputText || session.standardOutput`).
    const primaryMatch = stripped.match(
      /const\s+primaryCandidate\s*=\s*([^;]+);/,
    );
    expect(primaryMatch, "primaryCandidate declaration must exist").not.toBeNull();
    expect(
      primaryMatch![1],
      "primaryCandidate RHS must not reference standardOutput",
    ).not.toMatch(/standardOutput/);

    const fallbackMatch = stripped.match(
      /const\s+fallbackCandidate\s*=\s*([^;]+);/,
    );
    expect(fallbackMatch, "fallbackCandidate declaration must exist").not.toBeNull();
    expect(
      fallbackMatch![1],
      "fallbackCandidate RHS must not reference standardOutput",
    ).not.toMatch(/standardOutput/);
  });

  it("finalOutputText terminal fallback is empty string — never standardOutput", () => {
    // The post-#1216 line:
    //   const finalOutputText = postGateSynthesized || publicDecisionOutputText || synthesizedOutputText || "";
    // Pin this shape directly. The pre-#1216 shape carried a fourth
    // `|| standardOutputText` rung between `synthesizedOutputText` and
    // the empty-string sentinel.
    expect(stripped).toContain(
      'const finalOutputText = postGateSynthesized || publicDecisionOutputText || synthesizedOutputText || "";',
    );

    // Forbidden regression shapes — any of the following on the
    // finalOutputText RHS is a re-introduction of the legacy chain:
    //   ... || standardOutputText
    //   ... || session.standardOutput
    const finalMatch = stripped.match(
      /const\s+finalOutputText\s*=\s*([^;]+);/,
    );
    expect(finalMatch, "finalOutputText declaration must exist").not.toBeNull();
    expect(
      finalMatch![1],
      "finalOutputText RHS must not reference standardOutput in any form",
    ).not.toMatch(/standardOutput/);
  });

  it("self-test: comment-stripping does not unmask documentation references to the chain shape", () => {
    // Pin the stripping helper so a future weakening (e.g. dropping
    // template-literal handling) is caught at the contract layer.
    const sample = [
      "// const standardOutputText = session.standardOutput; // historic",
      "/* finalOutputText = a || b || standardOutputText || \"\" */",
      "const label = \"standardOutput is comparison-only\";",
      "const tpl = `forbidden: || standardOutputText`;",
    ].join("\n");
    const cleaned = stripCommentsAndStrings(sample);
    expect(cleaned).not.toMatch(/\bstandardOutputText\b/);
    expect(cleaned).not.toMatch(/standardOutput/);
  });
});

/**
 * Contract (Task #1218): finalization-gate's body-selection path is
 * consolidated through `truthIntegrityGate`.
 *
 * Background
 * ----------
 * Pre-#1218, `server/lib/runtime/finalization-gate.ts` ran a parallel
 * publication ladder of the form
 *
 *     tag(primary, fallback) → runArtifactDeliveryGate /
 *       runRouteFamilyAwareDeliveryGate → selectFinalAnswerBySourceHierarchy
 *
 * which picked between `publicDecisionOutput` and `synthesizedOutput`
 * by "first approved wins" — independently of the canonical
 * `truthIntegrityGate` used by `resolveTerminalOutcome`. The two
 * authorities could disagree (e.g. the truth-integrity gate's claim-
 * overlap arbitration would pick `recovery` while the delivery-gate
 * ladder would pick whichever candidate the field-priority chain
 * surfaced first), creating a dual-authority hole in the publication
 * pipeline.
 *
 * Task #1218 routes the finalization-gate's healing pass through
 * `selectPublishableBodyViaTruthIntegrityGate` (in `ades-containment.ts`),
 * which delegates body arbitration to `truthIntegrityGate` and runs
 * the orthogonal class+ADES-leak filter as defense-in-depth.
 *
 * What this contract pins
 * -----------------------
 *  1. Source-level: the wrapper function exists in `ades-containment.ts`
 *     and the finalization-gate call site uses it (so a future change
 *     that re-introduces the parallel ladder trips the contract).
 *  2. Source-level: the legacy `selectFinalAnswerBySourceHierarchy`
 *     symbol is gone from `ades-containment.ts` (no parallel ladder
 *     can be quietly resurrected).
 *  3. Behavioural: for any candidate pair, the wrapper's chosen body
 *     is byte-identical to `truthIntegrityGate`'s body for the same
 *     inputs (when the post-gate class/leak filter does not reject it).
 *     This is the parity property — it is what makes "consolidated
 *     through the canonical gate" mean the canonical gate's arbitration
 *     is observable end-to-end at the publication boundary.
 */
describe("Contract: Task #1218 — finalization-gate body selection is consolidated through truthIntegrityGate", () => {
  const ADES_PATH = resolve(__dirname, "../..", "server/lib/runtime/ades-containment.ts");
  const adesRaw = readFileSync(ADES_PATH, "utf-8");
  const adesStripped = stripCommentsAndStrings(adesRaw);

  const finalizationRaw = readFileSync(SRC_PATH, "utf-8");
  const finalizationStripped = stripCommentsAndStrings(finalizationRaw);

  it("ades-containment.ts exports the consolidated wrapper", () => {
    // The wrapper is the single entrypoint for body-selection from
    // the finalization-gate. Removing it (or renaming it without
    // updating the call site) trips the source-level lock.
    expect(adesStripped).toMatch(
      /export\s+function\s+selectPublishableBodyViaTruthIntegrityGate\s*\(/,
    );
  });

  it("ades-containment.ts no longer declares selectFinalAnswerBySourceHierarchy", () => {
    // The legacy parallel ladder. Pre-#1218 this was the post-delivery-
    // gate labeller that re-ranked validated/fallback/withheld
    // artifacts independently of the truth-integrity gate. Its removal
    // is the structural guarantee that no second authority can pick
    // the published body.
    expect(
      adesStripped,
      "ades-containment.ts must not redeclare `selectFinalAnswerBySourceHierarchy` — Task #1218 removed the parallel ladder.",
    ).not.toMatch(/\bselectFinalAnswerBySourceHierarchy\b/);
  });

  it("the wrapper internally delegates to truthIntegrityGate", () => {
    // Locate the wrapper body and assert it calls `truthIntegrityGate`.
    // Without this, a future refactor could keep the wrapper symbol
    // but inline a fresh ladder that bypasses the canonical gate.
    const wrapperMatch = adesStripped.match(
      /export\s+function\s+selectPublishableBodyViaTruthIntegrityGate[\s\S]*?\n\}\s*\n/,
    );
    expect(wrapperMatch, "wrapper body must be locatable").not.toBeNull();
    expect(
      wrapperMatch![0],
      "wrapper must delegate body selection to `truthIntegrityGate`",
    ).toMatch(/\btruthIntegrityGate\s*\(/);
  });

  it("finalization-gate.ts uses the wrapper instead of the legacy ladder", () => {
    // Source-level lock at the call site: the finalization-gate must
    // call `selectPublishableBodyViaTruthIntegrityGate` exactly once
    // and must NOT call any of the legacy ladder symbols.
    expect(finalizationStripped).toMatch(
      /\bselectPublishableBodyViaTruthIntegrityGate\s*\(/,
    );
    expect(
      finalizationStripped,
      "finalization-gate.ts must not call `selectFinalAnswerBySourceHierarchy` — Task #1218 consolidated body selection through the canonical gate.",
    ).not.toMatch(/\bselectFinalAnswerBySourceHierarchy\s*\(/);
    expect(
      finalizationStripped,
      "finalization-gate.ts must not directly call the artifact-delivery gates from the body-selection path — that ladder is now encapsulated inside the wrapper.",
    ).not.toMatch(/\b(?:runArtifactDeliveryGate|runRouteFamilyAwareDeliveryGate)\s*\(/);
  });

  it("publication-path byte-parity: wrapper.selectedArtifact.content === truthIntegrityGate(...).body for ALL same-input pairs", async () => {
    // Behavioural lock — the strongest form of the parity property.
    // For ANY candidate pair (including null/empty pairs that drive
    // the gate to withhold), the wrapper's PUBLISHED body — i.e. the
    // bytes that would land in `session.synthesizedOutput` after the
    // finalization-gate's healing pass — must equal what
    // `truthIntegrityGate` produces directly on the same inputs.
    //
    // This pins TWO regression shapes the prior `wrapper.gateBody`
    // assertion missed:
    //   1. On withhold, a future change that re-substitutes the legacy
    //      `buildWithholdArtifact(...)` envelope (ADES
    //      `PLAIN_LANGUAGE_WITHHOLD_MESSAGE`) for the gate's
    //      `buildTruthIntegrityWithholdBody()` envelope — which would
    //      ship a different envelope to the user than the resolver
    //      ships from the same inputs.
    //   2. On approved bodies, the post-gate class/leak filter
    //      rewriting the body (it is contractually a pass/reject
    //      filter and must never paraphrase). This assertion forces
    //      `selectedArtifact.content === gate.body` in the approved
    //      case too.
    const { selectPublishableBodyViaTruthIntegrityGate } = await import(
      "../../server/lib/runtime/ades-containment"
    );
    const { truthIntegrityGate } = await import("../../shared/truth-integrity");

    const cases: Array<{
      name: string;
      synthesizedOutput: string | null;
      publicDecisionOutput: string | null;
      expectWithheld: boolean;
    }> = [
      {
        name: "both candidates present, distinct bodies",
        synthesizedOutput:
          "The synthesizer produced this body. It contains substantive analysis " +
          "of the question's tradeoffs and offers a concrete recommendation grounded " +
          "in the evidence the upstream phases gathered. The conclusion is explicit.",
        publicDecisionOutput:
          "The validated public decision answer is here. It restates the synthesizer's " +
          "conclusion in the validated form, with the same recommendation framed for " +
          "delivery. The conclusion is explicit and aligned with the synthesis above.",
        expectWithheld: false,
      },
      {
        name: "synth only, recovery null",
        synthesizedOutput:
          "Only the synthesizer produced a body in this run. The body is substantive, " +
          "carries an explicit conclusion, and contains no banned-language patterns or " +
          "naked-estimate forms that the validator would flag for repair or rejection.",
        publicDecisionOutput: null,
        expectWithheld: false,
      },
      {
        name: "recovery only, synth null",
        synthesizedOutput: null,
        publicDecisionOutput:
          "Only the validated public decision body is present in this run. It carries an " +
          "explicit recommendation, satisfies the substantive-safe-body validator's " +
          "minimum-length and content-shape checks, and stands alone as the chosen body.",
        expectWithheld: false,
      },
      {
        name: "both null — gate withholds (the bypass-closed case)",
        synthesizedOutput: null,
        publicDecisionOutput: null,
        expectWithheld: true,
      },
      {
        name: "both empty strings — gate withholds",
        synthesizedOutput: "",
        publicDecisionOutput: "",
        expectWithheld: true,
      },
    ];

    for (const c of cases) {
      const wrapped = selectPublishableBodyViaTruthIntegrityGate({
        publicDecisionOutput: c.publicDecisionOutput,
        synthesizedOutput: c.synthesizedOutput,
        candidateClass: "user_final_answer",
        primarySource: "validated_public_decision_output",
        fallbackSource: "canonical_synthesized_output",
        routeFamily: null,
      });
      const direct = truthIntegrityGate({
        synth: c.synthesizedOutput,
        advisoryRecovery: c.publicDecisionOutput,
      });

      // Sanity: gate verdicts agree on whether to withhold.
      expect(
        wrapped.gateMetadata.withheld,
        `[${c.name}] wrapper and direct gate must agree on withhold verdict`,
      ).toBe(direct.metadata.withheld);
      expect(
        direct.metadata.withheld,
        `[${c.name}] expected withheld=${c.expectWithheld}`,
      ).toBe(c.expectWithheld);
      expect(
        wrapped.gateMetadata.chosenSource,
        `[${c.name}] chosenSource parity`,
      ).toBe(direct.metadata.chosenSource);

      // Internal-channel parity (gateBody === gate.body — true by
      // construction in the wrapper, asserted to lock that invariant).
      expect(
        wrapped.gateBody,
        `[${c.name}] wrapper.gateBody must equal truthIntegrityGate(...).body byte-for-byte`,
      ).toBe(direct.body);

      // PUBLICATION-PATH parity — the bytes the user would actually
      // see. Holds for BOTH approved and withheld outcomes:
      //   - approved: post-gate class/leak filter must not rewrite the body
      //   - withheld: wrapper must publish the gate's withhold envelope verbatim,
      //     not the legacy ADES PLAIN_LANGUAGE_WITHHOLD_MESSAGE.
      expect(
        wrapped.selectedArtifact.content,
        `[${c.name}] PUBLISHED body (wrapper.selectedArtifact.content) must equal truthIntegrityGate(...).body — covers withhold-envelope parity and post-gate filter pass-through`,
      ).toBe(direct.body);

      // Wrapper's `withheld` flag must match the gate's verdict
      // (the post-gate class/leak filter can additionally flip it
      // true, but it must never flip it false — so on the gate's
      // withhold verdict the wrapper's flag must also be true).
      if (direct.metadata.withheld) {
        expect(
          wrapped.withheld,
          `[${c.name}] gate withheld → wrapper.withheld must be true`,
        ).toBe(true);
      }
    }
  });

  it("ades-containment.ts withhold-path constructs the withhold artifact from gate.body", () => {
    // Source-level lock backing the publication-path parity property
    // above: when the gate withholds, the wrapper must build its
    // returned artifact FROM `gate.body` (the canonical truth-integrity
    // withhold envelope built by `buildTruthIntegrityWithholdBody`).
    //
    // Note: the wrapper still legitimately calls
    // `buildWithholdArtifact("delivery_gate_rejection")` on the
    // ORTHOGONAL post-gate class/leak rejection path (defense-in-
    // depth — that branch is reached only when the gate APPROVED a
    // body that the class/leak filter then rejected; there is no
    // gate-canonical withhold body to publish in that case). So a
    // blanket "no buildWithholdArtifact in the wrapper" check would
    // be wrong. The positive `tagArtifact(gate.body, ...)` match
    // below is the precise structural lock for the gate-withhold
    // branch.
    const wrapperBlock = adesStripped.match(
      /export\s+function\s+selectPublishableBodyViaTruthIntegrityGate[\s\S]*?\n\}\s*\n/,
    );
    expect(wrapperBlock, "wrapper body must be locatable").not.toBeNull();
    const block = wrapperBlock![0];

    // Required: at least one `tagArtifact(gate.body, "withhold_message", ...)`
    // call so the gate's canonical envelope is what gets shipped on
    // the withhold path. (String literals in the source are normalized
    // to `""` by `stripCommentsAndStrings`, so the regex matches
    // `tagArtifact(gate.body, "", "", )` or any whitespace variant.)
    expect(
      block,
      "wrapper must construct the withhold artifact from `gate.body` so the published envelope matches truthIntegrityGate exactly",
    ).toMatch(/tagArtifact\s*\(\s*gate\.body\s*,\s*""\s*,\s*""\s*,?\s*\)/);
  });

  it("finalization-gate.ts routes EVERY candidate pair through the wrapper (no null/empty bypass)", () => {
    // Source-level lock backing the empty-pair bypass closure: the
    // call site must NOT guard the wrapper invocation behind any
    // `(primaryCandidate || fallbackCandidate)` / `length > 0` /
    // similar predicate. The wrapper itself handles the null/empty
    // case by returning the gate's withhold envelope.
    //
    // We assert this by:
    //   1. Confirming the wrapper is called.
    //   2. Confirming no `if (primaryCandidate || fallbackCandidate)`
    //      / `if (candidateArtifacts.length > 0)` form precedes the
    //      wrapper call in the local context (a forbidden bypass
    //      shape).
    expect(finalizationStripped).toMatch(
      /\bselectPublishableBodyViaTruthIntegrityGate\s*\(/,
    );

    // The legacy `if (candidateArtifacts.length > 0)` guard shape is
    // gone (the variable itself is no longer declared post-#1218).
    expect(
      finalizationStripped,
      "finalization-gate.ts must not declare or test `candidateArtifacts` — Task #1218 absorbed that path into the wrapper",
    ).not.toMatch(/\bcandidateArtifacts\b/);

    // The narrower `(primaryCandidate || fallbackCandidate)` predicate
    // form must not appear as a guard around the wrapper call. Search
    // the file for any `if\s*\(\s*primaryCandidate\s*\|\|\s*fallbackCandidate`.
    expect(
      finalizationStripped,
      "finalization-gate.ts must not guard the wrapper call with `if (primaryCandidate || fallbackCandidate)` — the wrapper handles the empty pair via the gate's withhold envelope",
    ).not.toMatch(/\bif\s*\(\s*primaryCandidate\s*\|\|\s*fallbackCandidate\s*\)/);
  });
});
