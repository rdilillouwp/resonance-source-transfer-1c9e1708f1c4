/**
 * Task #2304 — structural proof (test) for the route-precedence defect
 * class: "a route-precedence site reads the stale `routeProfile` signal
 * directly instead of deferring to the authoritative `lockedRouteFamily`".
 *
 * This test re-runs the AST scanner (`scripts/audits/route-profile-precedence-scan.ts`)
 * against the live `server/` and `shared/` trees and asserts two things:
 *
 *  1. The live scan result is byte-identical (per-site bucket) to the
 *     checked-in baseline `route-profile-read-sites.json`. Any new
 *     `routeProfile` read, any site that moves file/line, or any site that
 *     silently reclassifies bucket (e.g. "guarded" -> "unguarded") fails
 *     this test — so a future edit cannot quietly reintroduce a precedence
 *     bug without a reviewer explicitly re-running `--write` and looking at
 *     the diff.
 *
 *  2. Every site the scanner currently classifies "unguarded" has a
 *     corresponding entry in the checked-in `route-profile-reviewed-exceptions.json`
 *     with a non-empty justification. A brand-new "unguarded" site that has
 *     no matching reviewed exception fails the test — this is the actual
 *     enforcement mechanism: it is not possible to introduce a fresh
 *     unguarded enforcement read without either (a) fixing it, or (b)
 *     explicitly adding a reviewed, checked-in justification for it.
 */
import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { scan, type ScanSite } from "../../../scripts/audits/route-profile-precedence-scan";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ReviewedException {
  file: string;
  line: number;
  column: number;
  context: string;
  category: string;
  note: string;
}

function loadJson<T>(relPath: string): T {
  const abs = path.join(__dirname, relPath);
  return JSON.parse(fs.readFileSync(abs, "utf8"));
}

function siteKey(s: { file: string; line: number; column: number; name: string }): string {
  return `${s.file}:${s.line}:${s.column}:${s.name}`;
}

/**
 * Closed set of categories a reviewed exception is allowed to declare.
 *
 * "do-not-touch-file" is intentionally excluded: a bare do-not-touch-file
 * justification only records that a file was off-limits to a *different*
 * task — it says nothing about why the specific site is safe to leave
 * unguarded, and it does not survive the file later becoming editable.
 * Every exception must instead state the concrete reason the site is not
 * a genuine precedence defect (e.g. it's a display/report/telemetry read,
 * or it's a literal legacy-mode token comparison unrelated to route-family
 * routing).
 */
const VALID_EXCEPTION_CATEGORIES = new Set([
  "display-report-or-non-enforcement",
  "legacy-execution-mode-value",
  "precedence-pattern-not-regex-recognized",
]);

describe("route-profile precedence structural proof (Task #2304)", () => {
  const liveSites: ScanSite[] = scan();
  const baselineSites: ScanSite[] = loadJson("route-profile-read-sites.json");
  const exceptions: ReviewedException[] = loadJson("route-profile-reviewed-exceptions.json");

  it("live scan matches the checked-in, reviewed baseline exactly", () => {
    const liveMap = new Map(liveSites.map((s) => [siteKey(s), s.bucket]));
    const baselineMap = new Map(baselineSites.map((s) => [siteKey(s), s.bucket]));

    const added: string[] = [];
    const removed: string[] = [];
    const reclassified: string[] = [];

    for (const [key, bucket] of liveMap) {
      if (!baselineMap.has(key)) {
        added.push(`${key} (${bucket})`);
      } else if (baselineMap.get(key) !== bucket) {
        reclassified.push(`${key}: ${baselineMap.get(key)} -> ${bucket}`);
      }
    }
    for (const key of baselineMap.keys()) {
      if (!liveMap.has(key)) removed.push(key);
    }

    const diffSummary = [
      added.length ? `NEW sites not in baseline (run --write and review):\n  ${added.join("\n  ")}` : "",
      removed.length ? `Sites removed from live code but still in baseline (re-run --write):\n  ${removed.join("\n  ")}` : "",
      reclassified.length ? `Sites that changed bucket classification:\n  ${reclassified.join("\n  ")}` : "",
    ].filter(Boolean).join("\n\n");

    expect(diffSummary, diffSummary).toBe("");
  });

  it("every unguarded enforcement read has a reviewed, justified exception on file", () => {
    const unguarded = liveSites.filter((s) => s.bucket === "unguarded");
    const exceptionMap = new Map(exceptions.map((e) => [siteKey(e as unknown as ScanSite), e]));
    // Task #2540 — context-based fallback so import-drift (±1 line from an
    // added import) does not invalidate an otherwise-valid exception entry.
    // The scanner records a `context` string (the source line text) alongside
    // each site; the exceptions file mirrors it.  When the line number shifts
    // the exact key no longer matches, but `file:context` will still pair the
    // same physical site with its reviewed justification.
    const exceptionByFileContext = new Map(
      exceptions.map((e) => [`${e.file}:${e.context}`, e])
    );

    const unreviewed: string[] = [];
    for (const s of unguarded) {
      const key = siteKey(s);
      const ex = exceptionMap.get(key) ?? exceptionByFileContext.get(`${s.file}:${s.context}`);
      if (!ex || !ex.note || ex.note.trim().length === 0) {
        unreviewed.push(`${key} — ${s.context}`);
      }
    }

    const message = unreviewed.length
      ? `The following unguarded routeProfile reads have no reviewed justification in ` +
        `route-profile-reviewed-exceptions.json. Either fix the precedence bug (prefer ` +
        `lockedRouteFamily over routeProfile) or, if it is genuinely out of scope, add a ` +
        `reviewed entry explaining why:\n  ${unreviewed.join("\n  ")}`
      : "";

    expect(message, message).toBe("");
  });

  it("every reviewed exception declares a category from the closed, non-'do-not-touch-file' set", () => {
    const invalid: string[] = [];
    for (const e of exceptions) {
      if (!VALID_EXCEPTION_CATEGORIES.has(e.category)) {
        invalid.push(`${e.file}:${e.line}:${e.column} — category "${e.category}"`);
      }
    }
    const message = invalid.length
      ? `The following reviewed exceptions declare an invalid or disallowed category. ` +
        `A bare "do-not-touch-file" category is no longer accepted — every exception must state ` +
        `a concrete, site-specific reason it is not a genuine precedence defect ` +
        `(one of: ${Array.from(VALID_EXCEPTION_CATEGORIES).join(", ")}):\n  ${invalid.join("\n  ")}`
      : "";
    expect(message, message).toBe("");
  });

  it("every reviewed exception still corresponds to a live unguarded site (no stale exceptions)", () => {
    const unguardedKeys = new Set(liveSites.filter((s) => s.bucket === "unguarded").map(siteKey));
    // Task #2540 — context-based fallback: when a line drifts by ±1 (import
    // added above), the exact key no longer matches a live unguarded site but
    // the `file:context` pair still does.  Use it to avoid falsely flagging
    // a valid exception as stale.
    const unguardedByFileContext = new Set(
      liveSites.filter((s) => s.bucket === "unguarded").map((s) => `${s.file}:${s.context}`)
    );
    const stale = exceptions.filter(
      (e) =>
        !unguardedKeys.has(siteKey(e as unknown as ScanSite)) &&
        !unguardedByFileContext.has(`${e.file}:${e.context}`)
    );
    const message = stale.length
      ? `The following reviewed exceptions no longer correspond to an unguarded site (site was ` +
        `fixed, moved, or removed) — remove the stale exception entry:\n  ` +
        stale.map((e) => `${e.file}:${e.line}:${e.column}`).join("\n  ")
      : "";
    expect(message, message).toBe("");
  });
});
