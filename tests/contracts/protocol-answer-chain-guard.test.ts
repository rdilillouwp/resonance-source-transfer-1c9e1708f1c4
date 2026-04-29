/**
 * Contract (Task #1196): Lint guard against raw-baseline drift via inline
 * protocol-answer precedence chains.
 *
 * Background
 * ----------
 * Task #1194 collapsed every audit harness, artifact writer, and QA runner
 * onto a single canonical extractor — `extractProtocolAnswer` /
 * `extractProtocolAnswerWithSource` in `shared/protocol-answer.js`. The
 * extractor pins the binding source order
 *
 *   publicResponse.answer  →  protocolOutput  →  synthesizedOutput
 *
 * and INTENTIONALLY excludes `standardOutput` (the raw baseline) so that
 * the P0-A regression — audit numbers scoring the baseline against itself,
 * lodge artifact dumps publishing the unvalidated body as the approved
 * answer, QA reports labelling the raw baseline as gate-chosen — cannot
 * recur via a misrouted extractor.
 *
 * The drift this guard prevents
 * -----------------------------
 * The contract test in `baseline-protocol-separation.test.ts` pins the
 * helper's behaviour, but a contributor adding a new audit script,
 * artifact writer, or QA runner under `scripts/` or `tests/` could still
 * hand-roll the precedence chain inline (the same way the codebase did
 * pre-#1194) without realising the helper exists. The next misordered
 * copy-paste — say a four-slot chain that silently appends
 * `standardOutput` "for safety" — would re-introduce the regression on a
 * surface the centralisation cannot reach.
 *
 * What this test does
 * -------------------
 * Walks every `.ts`, `.mjs`, `.js` file under `scripts/` and `tests/`,
 * strips comments and string literals (so docstrings and label strings
 * referencing the chain do not trip the guard), and fails if any file
 * contains a literal precedence chain matching
 *
 *   publicResponse(?.|.)answer  (||/??)  …  protocolOutput
 *
 * within a short proximity. The actionable failure message points the
 * contributor at `shared/protocol-answer.js`.
 *
 * Exemptions
 * ----------
 *  - `shared/protocol-answer.js` / `.d.ts` — the helper itself defines
 *    the chain. (Already excluded by virtue of living outside the scan
 *    roots.)
 *  - `tests/contracts/baseline-protocol-separation.test.ts` — the
 *    contract test that pins the helper's behaviour. Currently uses
 *    object-literal property access (which does NOT match the regex),
 *    but is exempted explicitly so future test additions can mention
 *    the chain in code form (e.g. as a regression fixture) without
 *    breaking CI.
 *  - This guard file itself — it must reference the regex string and the
 *    chain shape in its own source.
 */

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { extname, join, relative, resolve } from "path";

const ROOT = resolve(__dirname, "../..");
const SCAN_DIRS = ["scripts", "tests"];
const SCAN_EXTS = new Set([".ts", ".mjs", ".js"]);

// Files that are allowed to contain references to the chain shape.
// Paths are relative to the repo root, normalised with forward slashes.
const EXEMPT_FILES = new Set<string>([
  "tests/contracts/baseline-protocol-separation.test.ts",
  "tests/contracts/protocol-answer-chain-guard.test.ts",
]);

// Directories under the scan roots that we never want to walk into.
const EXEMPT_DIR_NAMES = new Set<string>(["node_modules", "dist", ".git"]);

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (EXEMPT_DIR_NAMES.has(entry)) continue;
    const full = join(dir, entry);
    let s;
    try {
      s = statSync(full);
    } catch {
      continue;
    }
    if (s.isDirectory()) {
      walk(full, out);
    } else if (SCAN_EXTS.has(extname(entry))) {
      out.push(full);
    }
  }
  return out;
}

// Strip JS/TS comments and string literals so docstrings and label
// strings that legitimately mention the chain shape (for diagnostics,
// audit-row source labels, prose) do not trip the regex.
function stripCommentsAndStrings(src: string): string {
  let s = src;
  // Block comments
  s = s.replace(/\/\*[\s\S]*?\*\//g, " ");
  // Line comments (must come AFTER block-comment stripping so we do not
  // greedily eat the contents of a `// /* ... */ // foo` line).
  s = s.replace(/\/\/[^\n]*/g, " ");
  // String literals — single, double, and template. These regexes are
  // intentionally simple (no template-expression handling) because the
  // chain shape we look for has no reason to appear inside a `${}`
  // expression in any production code path.
  s = s.replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
  s = s.replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
  s = s.replace(/`(?:[^`\\]|\\.)*`/g, "``");
  return s;
}

// Detect the canonical inline chain. Requires a literal `.answer` after
// `publicResponse` (so object-literal property syntax `publicResponse:
// { answer: ... }` does NOT match), joined by `||` or `??` to a
// `protocolOutput` token within a short proximity that does not cross a
// statement boundary (`;`).
const CHAIN_PATTERN =
  /publicResponse\s*\??\s*\.\s*answer\b\s*(?:\|\||\?\?)\s*[^;]{0,80}?\bprotocolOutput\b/;

function findOffenders(): { file: string; snippet: string }[] {
  const offenders: { file: string; snippet: string }[] = [];
  for (const dir of SCAN_DIRS) {
    const root = resolve(ROOT, dir);
    const files = walk(root);
    for (const file of files) {
      const rel = relative(ROOT, file).split("\\").join("/");
      if (EXEMPT_FILES.has(rel)) continue;
      let raw: string;
      try {
        raw = readFileSync(file, "utf8");
      } catch {
        continue;
      }
      const stripped = stripCommentsAndStrings(raw);
      const match = stripped.match(CHAIN_PATTERN);
      if (match) {
        const snippet = match[0]
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 120);
        offenders.push({ file: rel, snippet });
      }
    }
  }
  return offenders;
}

describe("Contract: Task #1196 — lint guard against inline protocol-answer chains", () => {
  it("no .ts/.mjs/.js file under scripts/ or tests/ inlines the publicResponse → protocolOutput chain", () => {
    const offenders = findOffenders();
    const message =
      offenders.length === 0
        ? ""
        : [
            "Inline protocol-answer precedence chain detected. The chain",
            "  publicResponse(?.|.)answer || ... protocolOutput",
            "must NOT be hand-rolled — use the canonical helper instead:",
            "",
            "  import { extractProtocolAnswer } from \"@shared/protocol-answer\";",
            "  // or for source labelling:",
            "  import { extractProtocolAnswerWithSource } from \"@shared/protocol-answer\";",
            "",
            "The helper centralises the binding source order",
            "  publicResponse.answer → protocolOutput → synthesizedOutput",
            "and INTENTIONALLY excludes standardOutput (raw baseline) so the",
            "P0-A regression cannot recur via a misrouted extractor (Task",
            "#1194 / #1196). See `shared/protocol-answer.js` for the contract.",
            "",
            "Offending files:",
            ...offenders.map((o) => `  - ${o.file}: ${o.snippet}`),
          ].join("\n");
    expect(offenders, message).toEqual([]);
  });

  it("guard self-test: regex matches the canonical chain shape", () => {
    // Pin the regex behaviour itself so a future weakening of the
    // pattern (e.g. accidentally requiring whitespace where there is
    // none, or dropping the `??` alternative) is caught at the contract
    // layer rather than silently letting drift through.
    const positives = [
      "publicResponse?.answer || protocolOutput",
      "publicResponse.answer || protocolOutput || synthesizedOutput",
      "view.publicResponse?.answer ?? view.protocolOutput",
      "x = publicResponse . answer || y.protocolOutput",
    ];
    for (const sample of positives) {
      expect(
        CHAIN_PATTERN.test(sample),
        `regex must match canonical chain: ${sample}`,
      ).toBe(true);
    }

    // And confirm it does NOT match shapes that legitimately appear in
    // existing files (object literals, separate length probes, helper
    // calls, etc.).
    const negatives = [
      "extractProtocolAnswer({ publicResponse: { answer: X }, protocolOutput: Y })",
      "publicResponseAnswerLength: (view.publicResponse?.answer || \"\").length",
      "session.protocolOutput || synthesizedOutput",
      "const { answer } = publicResponse; const p = protocolOutput;",
    ];
    for (const sample of negatives) {
      const stripped = stripCommentsAndStrings(sample);
      expect(
        CHAIN_PATTERN.test(stripped),
        `regex must NOT match benign shape: ${sample}`,
      ).toBe(false);
    }
  });
});
