/**
 * Task #2540 — populate (or refresh) the `contexts` field in
 * `tests/unit/audits/answer-discard-sites.json`.
 *
 * Each entry in the audit ledger records one or more line numbers in the
 * scanned source file.  When an import is added above those lines, every
 * number shifts by +1 and the exact-key check in the test (`file:lineNo`)
 * silently breaks — the entry is no longer found, and the site registers as
 * "unreviewed", failing CI.
 *
 * This script stores a `contexts` array alongside `lines`: one trimmed
 * source-line string per recorded line number.  The test can then fall back
 * to content matching when an exact line-number match fails, making the
 * baseline tolerant of ±N import-drift shifts without sacrificing safety
 * (a genuine *new* discard site at a completely different location will not
 * share the same trimmed code text as an existing reviewed entry).
 *
 * Usage:
 *   npx tsx scripts/audits/answer-discard-sites-update-contexts.ts
 *
 * Run this after any import is added to a scanned file to re-anchor the
 * context strings to the current source.  Commit the resulting JSON diff.
 *
 * --fix-lines mode (Task #2770):
 *   npx tsx scripts/audits/answer-discard-sites-update-contexts.ts --fix-lines
 *
 * When --fix-lines is passed, the script also searches each source file for
 * the stored context string(s) and updates `lines[]` to the matched line
 * numbers.  Use this after a large insertion (e.g. a 50-line block added
 * before existing sites) causes many entries to drift beyond DRIFT_TOLERANCE.
 *
 * Search strategy:
 *   - Exact trimmed-string match against all source lines.
 *   - When a context string matches multiple lines, the closest match to the
 *     previously-recorded line number is chosen (tie-break: lowest line number).
 *   - Entries with empty or missing context strings cannot be resolved and are
 *     left unchanged (both lines[] and contexts[] are preserved as-is).
 *   - Unresolvable contexts are reported and the script exits with code 1 so
 *     they are not silently ignored.  The old line number and context string
 *     are preserved intact so the entry remains anchored for a future manual
 *     fix or re-run once the context is updated.
 *
 * After running --fix-lines, commit both the updated lines[] and the
 * refreshed contexts[].
 */
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SITES_JSON = path.join(REPO_ROOT, "tests", "unit", "audits", "answer-discard-sites.json");

interface DiscardSite {
  file: string;
  lines: number[];
  contexts?: string[];
  authority: string;
  classification: string;
  justification: string;
}

function readSourceLines(relFile: string): string[] {
  const abs = path.join(REPO_ROOT, relFile);
  if (!fs.existsSync(abs)) return [];
  return fs.readFileSync(abs, "utf8").split("\n");
}

/**
 * For each context string, find the best-matching 1-based line number in
 * `sourceLines`, or null when the string cannot be found.
 *
 * "Best" = closest to the corresponding `hintLineNo` (the previously-recorded
 * line); tie-break: lowest line number.  An empty/missing context string
 * always resolves to null so that entries with no anchor are left unchanged.
 */
function resolveLinesByContext(
  contexts: string[],
  sourceLines: string[],
  hintLineNos: number[],
): (number | null)[] {
  return contexts.map((ctx, i) => {
    if (!ctx.trim()) return null;
    const hint = hintLineNos[i] ?? hintLineNos[hintLineNos.length - 1] ?? 1;
    let bestLine: number | null = null;
    let bestDist = Infinity;
    for (let j = 0; j < sourceLines.length; j++) {
      if (sourceLines[j].trim() === ctx.trim()) {
        const lineNo = j + 1; // 1-based
        const dist = Math.abs(lineNo - hint);
        if (dist < bestDist || (dist === bestDist && lineNo < (bestLine ?? Infinity))) {
          bestDist = dist;
          bestLine = lineNo;
        }
      }
    }
    return bestLine;
  });
}

function main() {
  const args = process.argv.slice(2);
  const fixLines = args.includes("--fix-lines");

  const raw = fs.readFileSync(SITES_JSON, "utf8");
  const sites: DiscardSite[] = JSON.parse(raw);

  // Cache source files to avoid re-reading on every entry.
  const fileCache = new Map<string, string[]>();
  function getSourceLines(relFile: string): string[] {
    if (!fileCache.has(relFile)) fileCache.set(relFile, readSourceLines(relFile));
    return fileCache.get(relFile)!;
  }

  let updatedContexts = 0;
  let updatedLines = 0;
  const unresolvable: string[] = [];

  for (const site of sites) {
    const sourceLines = getSourceLines(site.file);

    // --fix-lines: re-resolve line numbers from stored context strings.
    // Track which indices within this site's lines[] were successfully resolved
    // so that we only re-anchor those contexts below.
    const resolvedIndices = new Set<number>();

    if (fixLines && site.contexts && site.contexts.length === site.lines.length) {
      const resolved = resolveLinesByContext(site.contexts, sourceLines, site.lines);
      const newLines: number[] = [...site.lines];
      let linesChanged = false;

      for (let i = 0; i < resolved.length; i++) {
        const r = resolved[i];
        if (r === null) {
          // Cannot find this context string in the source.  Keep the old line
          // number AND the old context string — do NOT re-anchor from the stale
          // position.  Record the failure so the caller knows.
          const ctx = site.contexts[i];
          if (ctx.trim()) {
            // Non-empty context that still couldn't be found.
            unresolvable.push(
              `  ${site.file}:${site.lines[i]} — context not found in source: "${ctx}"`,
            );
          }
          // Empty context: silently skip (no anchor to work from).
        } else {
          newLines[i] = r;
          resolvedIndices.add(i);
          if (r !== site.lines[i]) linesChanged = true;
        }
      }

      if (linesChanged) {
        site.lines = newLines;
        updatedLines++;
      }
    } else if (fixLines) {
      // No contexts[] stored yet (or length mismatch) — nothing to resolve from.
      // Fall through to the standard context-refresh pass below.
    }

    // Refresh contexts[] from the (possibly updated) line numbers.
    // In --fix-lines mode: only re-anchor positions that were successfully
    // resolved above.  Positions that were unresolvable keep their old context
    // string so the anchor survives for a future run.
    const prevContexts = site.contexts ?? [];
    const newContexts: string[] = site.lines.map((lineNo, i) => {
      if (fixLines && site.contexts && i < site.contexts.length && !resolvedIndices.has(i)) {
        // Unresolvable in this --fix-lines run: preserve the old context.
        return prevContexts[i] ?? "";
      }
      // Normal refresh: read from current source at the (possibly updated) line.
      const srcLine = sourceLines[lineNo - 1];
      return srcLine !== undefined ? srcLine.trim() : "";
    });

    const prevJson = JSON.stringify(site.contexts ?? null);
    const nextJson = JSON.stringify(newContexts);
    if (prevJson !== nextJson) {
      site.contexts = newContexts;
      updatedContexts++;
    }
  }

  // Serialise with the same indentation as the original file.
  fs.writeFileSync(SITES_JSON, JSON.stringify(sites, null, 2) + "\n", "utf8");

  if (fixLines) {
    console.log(
      `answer-discard-sites-update-contexts --fix-lines: ` +
        `${updatedLines} entr${updatedLines === 1 ? "y" : "ies"} had lines[] updated, ` +
        `${updatedContexts} contexts[] refreshed, ` +
        `${sites.length} total.`,
    );
    if (unresolvable.length > 0) {
      console.error(
        `\nERROR: The following context strings could not be found in their source files.\n` +
          `Their old line numbers and context strings have been preserved intact.\n` +
          `Update these entries manually, then re-run this script:\n` +
          unresolvable.join("\n"),
      );
      process.exit(1);
    }
  } else {
    console.log(
      `answer-discard-sites-update-contexts: ${updatedContexts} entr${updatedContexts === 1 ? "y" : "ies"} updated, ${sites.length} total.`,
    );
  }
}

main();
