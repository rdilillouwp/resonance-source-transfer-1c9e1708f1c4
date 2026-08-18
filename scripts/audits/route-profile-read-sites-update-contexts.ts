/**
 * Task #2773 — populate (or refresh) the `context` field in
 * `tests/unit/audits/route-profile-read-sites.json`.
 *
 * Each entry in the baseline records a line number in the scanned source
 * file.  When an import or block is added above those lines, every number
 * shifts by +N and the exact-key check in the test (`file:line:column:name`)
 * silently breaks — the site is no longer found, and the baseline diff
 * registers phantom "added" / "removed" pairs, failing CI.
 *
 * The scanner already stores a `context` string (trimmed source-line text,
 * up to 160 chars) alongside each recorded site.  The test can fall back to
 * `file:column:name:context` matching when an exact line-number match fails,
 * making the baseline tolerant of ±N import-drift shifts without sacrificing
 * safety (a genuine *new* site at a completely different location will not
 * share the same trimmed code text as an existing reviewed entry).
 *
 * This script re-anchors those `context` strings after any source edit so
 * they reflect the current line content at each recorded position.
 *
 * Usage:
 *   npx tsx scripts/audits/route-profile-read-sites-update-contexts.ts
 *
 * Run this after any import is added to a scanned file to re-anchor the
 * context strings to the current source.  Commit the resulting JSON diff.
 *
 * --fix-lines mode (Task #2773):
 *   npx tsx scripts/audits/route-profile-read-sites-update-contexts.ts --fix-lines
 *
 * When --fix-lines is passed, the script also searches each source file for
 * the stored context string and updates `line` to the matched line number.
 * Use this after a large insertion (e.g. a 50-line block added before
 * existing sites) causes many entries to drift so far that the test's
 * context fallback can no longer tolerate them (i.e. the column or source
 * line text itself changed).
 *
 * Search strategy:
 *   - Exact match against the scanner's canonical context form: the first
 *     160 characters of each trimmed source line.
 *   - When a context string matches multiple lines, the closest match to the
 *     previously-recorded line number is chosen (tie-break: lowest line number).
 *   - Entries with empty or missing context strings cannot be resolved and
 *     are left unchanged (both `line` and `context` are preserved as-is).
 *   - Unresolvable contexts are reported and the script exits with code 1
 *     so they are not silently ignored.  The old line number and context
 *     string are preserved intact so the entry remains anchored for a future
 *     manual fix or re-run once the context is updated.
 *
 * After running --fix-lines, re-run the precedence scanner with --write to
 * regenerate the full baseline (column numbers may also have shifted), then
 * commit the result.
 */
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SITES_JSON = path.join(
  REPO_ROOT,
  "tests",
  "unit",
  "audits",
  "route-profile-read-sites.json",
);

interface ScanSite {
  file: string;
  line: number;
  column: number;
  name: string;
  bucket: string;
  context: string;
}

function readSourceLines(relFile: string): string[] {
  const abs = path.join(REPO_ROOT, relFile);
  if (!fs.existsSync(abs)) return [];
  return fs.readFileSync(abs, "utf8").split("\n");
}

/**
 * Find the best-matching 1-based line number in `sourceLines` for the given
 * context string, or null when the string cannot be found.
 *
 * "Best" = closest to `hintLineNo` (the previously-recorded line number);
 * tie-break: lowest line number.  An empty/missing context always resolves
 * to null so that entries with no anchor are left unchanged.
 */
function resolveLineByContext(
  context: string,
  sourceLines: string[],
  hintLineNo: number,
): number | null {
  if (!context.trim()) return null;
  let bestLine: number | null = null;
  let bestDist = Infinity;
  for (let j = 0; j < sourceLines.length; j++) {
    if (sourceLines[j].trim().slice(0, 160).trim() === context.trim()) {
      const lineNo = j + 1; // 1-based
      const dist = Math.abs(lineNo - hintLineNo);
      if (dist < bestDist || (dist === bestDist && lineNo < (bestLine ?? Infinity))) {
        bestDist = dist;
        bestLine = lineNo;
      }
    }
  }
  return bestLine;
}

function main() {
  const args = process.argv.slice(2);
  const fixLines = args.includes("--fix-lines");

  const raw = fs.readFileSync(SITES_JSON, "utf8");
  const sites: ScanSite[] = JSON.parse(raw);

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

    // --fix-lines: re-resolve line number from stored context string.
    if (fixLines) {
      if (site.context && site.context.trim()) {
        const resolved = resolveLineByContext(site.context, sourceLines, site.line);
        if (resolved === null) {
          unresolvable.push(
            `  ${site.file}:${site.line} — context not found in source: "${site.context}"`,
          );
          // Preserve old line + context intact; do NOT re-anchor from stale position.
        } else if (resolved !== site.line) {
          site.line = resolved;
          updatedLines++;
        }
        // else: already at the correct line — no change needed.
      }
      // Empty context: silently skip (no anchor to work from).
    }

    // Refresh context from the (possibly updated) line number.
    const srcLine = sourceLines[site.line - 1];
    const freshContext = srcLine !== undefined ? srcLine.trim().slice(0, 160) : "";
    if (freshContext !== site.context) {
      site.context = freshContext;
      updatedContexts++;
    }
  }

  // Serialise with the same indentation as the original file.
  fs.writeFileSync(SITES_JSON, JSON.stringify(sites, null, 2) + "\n", "utf8");

  if (fixLines) {
    console.log(
      `route-profile-read-sites-update-contexts --fix-lines: ` +
        `${updatedLines} entr${updatedLines === 1 ? "y" : "ies"} had line updated, ` +
        `${updatedContexts} contexts refreshed, ` +
        `${sites.length} total.`,
    );
    if (unresolvable.length > 0) {
      console.error(
        `\nERROR: The following context strings could not be found in their source files.\n` +
          `Their old line numbers and context strings have been preserved intact.\n` +
          `Update these entries manually or re-run the precedence scanner with --write,\n` +
          `then re-run this script:\n` +
          unresolvable.join("\n"),
      );
      process.exit(1);
    }
  } else {
    console.log(
      `route-profile-read-sites-update-contexts: ${updatedContexts} entr${updatedContexts === 1 ? "y" : "ies"} updated, ${sites.length} total.`,
    );
  }
}

main();
