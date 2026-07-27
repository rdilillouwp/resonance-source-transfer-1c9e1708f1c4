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

function main() {
  const raw = fs.readFileSync(SITES_JSON, "utf8");
  const sites: DiscardSite[] = JSON.parse(raw);

  // Cache source files to avoid re-reading on every entry.
  const fileCache = new Map<string, string[]>();
  function getLines(relFile: string): string[] {
    if (!fileCache.has(relFile)) fileCache.set(relFile, readSourceLines(relFile));
    return fileCache.get(relFile)!;
  }

  let updated = 0;
  for (const site of sites) {
    const sourceLines = getLines(site.file);
    const contexts: string[] = site.lines.map((lineNo) => {
      // lineNo is 1-based.
      const raw = sourceLines[lineNo - 1];
      return raw !== undefined ? raw.trim() : "";
    });

    const prev = JSON.stringify(site.contexts ?? null);
    const next = JSON.stringify(contexts);
    if (prev !== next) {
      site.contexts = contexts;
      updated++;
    }
  }

  // Serialise with the same indentation as the original file.
  fs.writeFileSync(SITES_JSON, JSON.stringify(sites, null, 2) + "\n", "utf8");
  console.log(`answer-discard-sites-update-contexts: ${updated} entr${updated === 1 ? "y" : "ies"} updated, ${sites.length} total.`);
}

main();
