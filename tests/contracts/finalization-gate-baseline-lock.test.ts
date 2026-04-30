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
