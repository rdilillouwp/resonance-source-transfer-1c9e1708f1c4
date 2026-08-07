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
 *     Task #2773 — import-drift tolerance: when an exact file:line:column:name
 *     key misses (because an import or block was inserted above shifting line
 *     numbers), the test falls back to a file:column:name:context match.  A
 *     genuine new site at a completely different location will not share the
 *     same trimmed source-line text (160 chars) as an existing reviewed entry,
 *     so the safety invariant is preserved.  When many sites drift beyond the
 *     context fallback (e.g. a large block insertion shifts columns or rewrites
 *     the source line), run the update-contexts script with --fix-lines and
 *     re-run `--write` to regenerate the baseline.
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
 * Task #2773 — context-based fallback key that omits the line number.
 * When a line shifts due to an import or block insertion, the exact siteKey
 * no longer matches, but file:column:name:context still uniquely identifies
 * the physical site (160-char trimmed source-line text is stable across pure
 * line-shift drift).
 *
 * This key is only safe to use for fallback when it is UNIQUE in both the
 * live scan and the baseline — any duplicate makes the match ambiguous and
 * the site must be reported as new.  The drift is also bounded by
 * DRIFT_TOLERANCE lines so a genuine new site introduced far from any
 * existing reviewed entry is never silently absorbed.
 */
function siteContextKey(s: { file: string; column: number; name: string; context: string }): string {
  return `${s.file}:${s.column}:${s.name}:${s.context}`;
}

/**
 * Maximum line-number shift (in either direction) that the context-based
 * fallback will accept as drift rather than a new site.  Matches the
 * answer-discard-sites audit (Task #2770).
 *
 * Safety argument: a genuine new routeProfile read introduced at a completely
 * different location in the same file will be separated from every existing
 * reviewed entry by far more than 12 lines (the scanner finds hundreds of
 * sites spread across tens of thousands of lines).  Import drift — the only
 * shift this fallback is designed to absorb — moves every line in a file by
 * the same small constant (1 for a single import, 5–10 for a moderate
 * insertion).  Any site that drifts more than 12 lines requires an explicit
 * `--write` re-baseline rather than silent acceptance.
 */
const DRIFT_TOLERANCE = 12;

/**
 * Match unmatched live sites to unmatched baseline sites using the context
 * key with full safety guards:
 *   1. Both the live and baseline context keys must be unique (no duplicates
 *      in either set — ambiguous keys are rejected, not silently absorbed).
 *   2. Line distance must be ≤ DRIFT_TOLERANCE.
 *   3. One-to-one: each baseline entry is consumed at most once.
 *
 * Returns:
 *   claimedBaselineKeys — baseline siteKeys consumed by a fallback match.
 *   claimedLiveKeys     — live siteKeys absorbed by a fallback match.
 * Populates `reclassified` with any bucket changes found via fallback.
 */
function applyContextFallback(
  unmatchedLive: ScanSite[],
  unmatchedBaselineMap: Map<string, ScanSite>,
  reclassified: string[],
): { claimedBaselineKeys: Set<string>; claimedLiveKeys: Set<string> } {
  // Build context-key frequency counts for both sides.
  const liveCtxCount = new Map<string, number>();
  for (const s of unmatchedLive) {
    const ck = siteContextKey(s);
    liveCtxCount.set(ck, (liveCtxCount.get(ck) ?? 0) + 1);
  }
  const baselineCtxCount = new Map<string, number>();
  for (const s of unmatchedBaselineMap.values()) {
    const ck = siteContextKey(s);
    baselineCtxCount.set(ck, (baselineCtxCount.get(ck) ?? 0) + 1);
  }
  // Index: context key → baseline site, only for context keys unique in baseline.
  const uniqueBaselineByCtx = new Map<string, ScanSite>();
  for (const s of unmatchedBaselineMap.values()) {
    if (baselineCtxCount.get(siteContextKey(s)) === 1) {
      uniqueBaselineByCtx.set(siteContextKey(s), s);
    }
  }

  const claimedBaselineKeys = new Set<string>();
  const claimedLiveKeys = new Set<string>();

  for (const liveSite of unmatchedLive) {
    const ck = siteContextKey(liveSite);
    // Guard 1: context key must be unique on the live side too.
    if ((liveCtxCount.get(ck) ?? 0) > 1) continue; // ambiguous — report as new
    const bSite = uniqueBaselineByCtx.get(ck);
    if (!bSite) continue; // no unique baseline match — report as new
    // Guard 2: line distance bound.
    if (Math.abs(liveSite.line - bSite.line) > DRIFT_TOLERANCE) continue;
    const bKey = siteKey(bSite);
    // Guard 3: one-to-one — each baseline entry claimed at most once.
    if (claimedBaselineKeys.has(bKey)) continue;
    claimedBaselineKeys.add(bKey);
    claimedLiveKeys.add(siteKey(liveSite));
    if (bSite.bucket !== liveSite.bucket) {
      reclassified.push(
        `${siteKey(liveSite)} [drift-matched, line shifted ${liveSite.line - bSite.line > 0 ? "+" : ""}${liveSite.line - bSite.line}]: ${bSite.bucket} -> ${liveSite.bucket}`,
      );
    }
  }

  return { claimedBaselineKeys, claimedLiveKeys };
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
    const liveMap = new Map(liveSites.map((s) => [siteKey(s), s]));
    const baselineMap = new Map(baselineSites.map((s) => [siteKey(s), s]));

    const added: string[] = [];
    const removed: string[] = [];
    const reclassified: string[] = [];

    // Phase 1: exact-key pass.
    const exactlyMatchedLiveKeys = new Set<string>();
    for (const [key, liveSite] of liveMap) {
      if (baselineMap.has(key)) {
        exactlyMatchedLiveKeys.add(key);
        if (baselineMap.get(key)!.bucket !== liveSite.bucket) {
          reclassified.push(`${key}: ${baselineMap.get(key)!.bucket} -> ${liveSite.bucket}`);
        }
      }
    }
    const exactlyMatchedBaselineKeys = new Set(
      [...liveMap.keys()].filter((k) => baselineMap.has(k)),
    );

    // Phase 2: context-fallback pass for unmatched sites only.
    // applyContextFallback enforces uniqueness, line-distance bound, and
    // one-to-one matching — see its doc comment for the full safety argument.
    const unmatchedLive = liveSites.filter((s) => !exactlyMatchedLiveKeys.has(siteKey(s)));
    const unmatchedBaselineMap = new Map(
      [...baselineMap.entries()].filter(([k]) => !exactlyMatchedBaselineKeys.has(k)),
    );
    const { claimedBaselineKeys, claimedLiveKeys } = applyContextFallback(
      unmatchedLive,
      unmatchedBaselineMap,
      reclassified,
    );

    // Anything still unmatched after both passes is genuinely new or removed.
    for (const s of unmatchedLive) {
      if (!claimedLiveKeys.has(siteKey(s))) {
        added.push(`${siteKey(s)} (${s.bucket})`);
      }
    }
    for (const [key] of unmatchedBaselineMap) {
      if (!claimedBaselineKeys.has(key)) {
        removed.push(key);
      }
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

// ---------------------------------------------------------------------------
// Task #2773 — Regression tests for the drift-tolerance fallback safety guards
//
// These tests exercise applyContextFallback with synthetic data to prove that
// the three safety properties hold:
//   (A) A new site that is outside DRIFT_TOLERANCE of every baseline entry is
//       reported as new, not silently absorbed.
//   (B) A new site whose context key is ambiguous (shared by multiple baseline
//       entries) is reported as new, not silently absorbed.
//   (C) Two new sites whose context keys collide with each other (duplicate on
//       the live side) are both reported as new.
// ---------------------------------------------------------------------------

function makeSite(
  line: number,
  context: string,
  column = 10,
  name = "routeProfile",
  bucket: ScanSite["bucket"] = "guarded",
  file = "server/routes.ts",
): ScanSite {
  return { file, line, column, name, bucket, context };
}

describe("applyContextFallback safety guards (Task #2773)", () => {
  it("(A) site outside DRIFT_TOLERANCE is reported as new, not silently absorbed", () => {
    const baselineSite = makeSite(100, "const routeProfile = session.routeProfile;");
    // Live site has same context key but line differs by DRIFT_TOLERANCE + 1.
    const liveSite = makeSite(100 + DRIFT_TOLERANCE + 1, "const routeProfile = session.routeProfile;");

    const reclassified: string[] = [];
    const bMap = new Map([[siteKey(baselineSite), baselineSite]]);
    const { claimedBaselineKeys, claimedLiveKeys } = applyContextFallback([liveSite], bMap, reclassified);

    expect(claimedLiveKeys.size, "live site should NOT be absorbed — line drift too large").toBe(0);
    expect(claimedBaselineKeys.size).toBe(0);
    expect(reclassified).toHaveLength(0);
  });

  it("(A) site within DRIFT_TOLERANCE IS silently absorbed", () => {
    const baselineSite = makeSite(100, "const routeProfile = session.routeProfile;");
    const liveSite = makeSite(100 + DRIFT_TOLERANCE, "const routeProfile = session.routeProfile;");

    const reclassified: string[] = [];
    const bMap = new Map([[siteKey(baselineSite), baselineSite]]);
    const { claimedBaselineKeys, claimedLiveKeys } = applyContextFallback([liveSite], bMap, reclassified);

    expect(claimedLiveKeys.size, "live site within tolerance SHOULD be absorbed").toBe(1);
    expect(claimedBaselineKeys.size).toBe(1);
    expect(reclassified).toHaveLength(0);
  });

  it("(B) ambiguous baseline context key — multiple baseline entries share the key — both live candidates reported as new", () => {
    // Two baseline entries with identical context keys (same file:col:name:context).
    const b1 = makeSite(100, "if (routeProfile === 'PAR') {");
    const b2 = makeSite(200, "if (routeProfile === 'PAR') {");
    // Live site matches the context but context key is ambiguous in baseline.
    const liveSite = makeSite(105, "if (routeProfile === 'PAR') {");

    const reclassified: string[] = [];
    const bMap = new Map([
      [siteKey(b1), b1],
      [siteKey(b2), b2],
    ]);
    const { claimedLiveKeys } = applyContextFallback([liveSite], bMap, reclassified);

    expect(claimedLiveKeys.size, "ambiguous baseline key — live site must NOT be absorbed").toBe(0);
  });

  it("(C) duplicate context key on live side — both live sites reported as new", () => {
    const baselineSite = makeSite(100, "return routeProfile ?? 'standard';");
    // Two live sites share the same context key — the match is ambiguous on
    // the live side and neither must be silently absorbed.
    const live1 = makeSite(103, "return routeProfile ?? 'standard';");
    const live2 = makeSite(104, "return routeProfile ?? 'standard';");

    const reclassified: string[] = [];
    const bMap = new Map([[siteKey(baselineSite), baselineSite]]);
    const { claimedLiveKeys } = applyContextFallback([live1, live2], bMap, reclassified);

    expect(claimedLiveKeys.size, "ambiguous live context key — neither site must be absorbed").toBe(0);
  });

  it("(one-to-one) second live site with same unique context key is not doubly absorbed", () => {
    // Edge case: two live sites appear to match the same unique baseline entry;
    // only the first (closest) should be claimed.
    const baselineSite = makeSite(100, "resolveRouteProfilePrecedence(lrf, routeProfile)");
    const live1 = makeSite(102, "resolveRouteProfilePrecedence(lrf, routeProfile)");
    // live2 would also match but live1 is closer AND live side is not unique → both blocked.
    // Make live side have two entries with same key → ambiguous → neither absorbed.
    const live2 = makeSite(103, "resolveRouteProfilePrecedence(lrf, routeProfile)");

    const reclassified: string[] = [];
    const bMap = new Map([[siteKey(baselineSite), baselineSite]]);
    const { claimedLiveKeys } = applyContextFallback([live1, live2], bMap, reclassified);

    // Both have duplicate live context key → ambiguous → 0 absorbed.
    expect(claimedLiveKeys.size).toBe(0);
  });
});
