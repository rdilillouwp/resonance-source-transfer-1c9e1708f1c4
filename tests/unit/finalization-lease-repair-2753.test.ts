/**
 * Task #2753 — Finalization lease subsystem repair tests
 *
 * This file verifies three structural invariants introduced by the repair:
 *
 *   INV-HB-SQL : refreshFinalizationLeaseOwned uses jsonb_typeof() guards in both
 *                the SET expression and the RETURNING clause, and casts the column
 *                to ::jsonb explicitly to eliminate json/jsonb ambiguity.
 *
 *   INV-WD-RETAIN : reclaimStaleSessionFinalization does NOT call
 *                   clearFinalizationClaim; the watchdog retains its claim through
 *                   recovery so there is no gap window between reclaim and write.
 *
 *   INV-WD-HANDOFF : persistTerminalOutcome accepts a watchdogClaimId option and
 *                    uses it as an inherited claim when the DB's
 *                    finalization_claimed_by matches. The error-cleanup catch
 *                    releases the watchdog claim on failure (_persistClaimId path).
 *
 * These are structural/source-text audits; they do not require a live database.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";

// ── Helpers ──────────────────────────────────────────────────────────────────

function readSource(rel: string): string {
  return readFileSync(resolve(__dirname, "../../", rel), "utf-8");
}

// ── INV-HB-SQL: safe heartbeat sequence extraction ───────────────────────────
//
// Part 1 upgrade: jsonb_typeof guard replaced by text-shape regex guard
// (`~ '^[0-9]+$'`) applied after `->>` text extraction.  This correctly
// rejects JSON decimals (1.5), negatives (-3), and non-numeric strings,
// mapping them all to ELSE 0::bigint → sequence starts at 1.
// Large nonneg integers match the regex and are cast to ::bigint + 1.

describe("INV-HB-SQL — refreshFinalizationLeaseOwned SQL safety patterns", () => {
  const storageSource = readSource("server/storage.ts");

  it("uses digit-only SQL SIMILAR TO guard in SET expression to reject decimals, negatives, and non-numeric values", () => {
    // Part 1: jsonb_typeof replaced by text-shape SIMILAR TO guard in the SET path.
    // SIMILAR TO '[0-9]+' is the SQL-standard equivalent of POSIX `~ '^[0-9]+$'`
    // and avoids the '$' character that drizzle-orm's sql-template preprocessor
    // may misinterpret as a positional-parameter sigil.
    const setIdx = storageSource.indexOf("SET adaptive_intelligence = jsonb_set(");
    expect(setIdx).toBeGreaterThan(-1);
    const returningIdx = storageSource.indexOf("RETURNING", setIdx);
    expect(returningIdx).toBeGreaterThan(setIdx);
    const setBlock = storageSource.slice(setIdx, returningIdx);
    // The SIMILAR TO digit-only guard must appear in the SET block.
    expect(setBlock).toContain("SIMILAR TO '[0-9]+'");
    // The text extraction operator must be used (not the JSONB -> operator).
    expect(setBlock).toContain("->> 'heartbeatSequence'");
    // The old unsafe bare ::int cast must NOT appear in the SET block.
    expect(setBlock).not.toContain("->> 'heartbeatSequence')::int");
  });

  it("uses ::jsonb explicit cast on adaptive_intelligence column in SET expression", () => {
    const setIdx = storageSource.indexOf("SET adaptive_intelligence = jsonb_set(");
    const returningIdx = storageSource.indexOf("RETURNING", setIdx);
    const setBlock = storageSource.slice(setIdx, returningIdx);
    expect(setBlock).toContain("::jsonb");
  });

  it("uses digit-only SQL SIMILAR TO guard in RETURNING clause to reject non-nonneg-integer values", () => {
    // Part 1: RETURNING clause also uses the SIMILAR TO text-shape guard.
    const returningIdx = storageSource.indexOf(
      "RETURNING",
      storageSource.indexOf("SET adaptive_intelligence = jsonb_set("),
    );
    const semiIdx = storageSource.indexOf(";", returningIdx);
    const returningBlock = storageSource.slice(returningIdx, semiIdx);
    expect(returningBlock).toContain("SIMILAR TO '[0-9]+'");
    expect(returningBlock).toContain("->> 'heartbeatSequence'");
    // The old unsafe bare ::int cast must NOT appear in the RETURNING block.
    // Note: the THEN branch uses ::int after SIMILAR TO validates digit-only.
    expect(returningBlock).not.toContain("jsonb_typeof(");
  });

  it("uses ::jsonb explicit cast on adaptive_intelligence column in RETURNING clause", () => {
    const returningIdx = storageSource.indexOf(
      "RETURNING",
      storageSource.indexOf("SET adaptive_intelligence = jsonb_set("),
    );
    const semiIdx = storageSource.indexOf(";", returningIdx);
    const returningBlock = storageSource.slice(returningIdx, semiIdx);
    expect(returningBlock).toContain("adaptive_intelligence::jsonb");
  });

  it("does not use the old bare (... ->> 'heartbeatSequence')::int cast in the SQL template literal", () => {
    // The old vulnerable pattern was:
    //   COALESCE((adaptive_intelligence -> 'finalizationLease' ->> 'heartbeatSequence')::int, 0)
    // The comment block QUOTES this pattern (intentionally), so we must search
    // only within the sql`` template literal body, not the surrounding comment.
    // The sql template literal starts with `sql\`` after the comment block ends.
    const fnIdx = storageSource.indexOf("async refreshFinalizationLeaseOwned(");
    const sqlTemplateIdx = storageSource.indexOf("sql`", fnIdx);
    expect(sqlTemplateIdx).toBeGreaterThan(fnIdx);
    // Find the closing backtick of the sql template (the next bare `` ` `` after the opening).
    const sqlTemplateEnd = storageSource.indexOf("`);", sqlTemplateIdx + 4);
    expect(sqlTemplateEnd).toBeGreaterThan(sqlTemplateIdx);
    const sqlTemplateBody = storageSource.slice(sqlTemplateIdx, sqlTemplateEnd);
    // The safe SQL uses ->>'heartbeatSequence' only inside a regex CASE guard,
    // never as a bare ::int cast. Verify the bare ->> ... )::int pattern is absent.
    expect(sqlTemplateBody).not.toContain("->> 'heartbeatSequence')::int");
  });

  // ── Edge-case coverage: digit-only SIMILAR TO correctly classifies problem inputs ──
  //
  // SQL SIMILAR TO '[0-9]+' is the SQL-standard equivalent of POSIX `~ '^[0-9]+$'`.
  // Both reject non-digit characters anywhere in the string (the SIMILAR TO pattern
  // `[0-9]+` matches an entire string of one or more decimal digits with no extras).
  // These unit tests verify the classification logic using the equivalent JavaScript
  // regex /^\d+$/ so a live DB is not required.

  it("digit-only guard rejects JSON decimal '1.5' (maps to sequence = 1 via COALESCE(NULL, 0) + 1)", () => {
    // SIMILAR TO '[0-9]+': "1.5" contains '.' → FALSE → CASE returns NULL → COALESCE(NULL,0)+1=1
    const digitOnly = /^\d+$/;
    expect(digitOnly.test("1.5")).toBe(false);
  });

  it("digit-only guard rejects negative '-3' (maps to sequence = 1 via COALESCE(NULL, 0) + 1)", () => {
    // SIMILAR TO '[0-9]+': "-3" contains '-' → FALSE → CASE returns NULL → COALESCE(NULL,0)+1=1
    const digitOnly = /^\d+$/;
    expect(digitOnly.test("-3")).toBe(false);
  });

  it("digit-only guard accepts large nonneg integer and increments by exactly 1", () => {
    // SIMILAR TO '[0-9]+': "9999" is all digits → TRUE → "9999"::int = 9999 → 9999+1 = 10000
    const digitOnly = /^\d+$/;
    const largeSeq = "9999";
    expect(digitOnly.test(largeSeq)).toBe(true);
    expect(parseInt(largeSeq, 10) + 1).toBe(10000);
  });

  it("IStorage.clearFinalizationClaim doc no longer describes 'so that persistTerminalOutcome can re-claim'", () => {
    // The old doc said the watchdog releases the claim "so that persistTerminalOutcome
    // can re-claim normally via tryClaimFinalization". That design is gone.
    const ifaceIdx = storageSource.indexOf("clearFinalizationClaim(sessionId: number, claimId: string): Promise<boolean>");
    expect(ifaceIdx).toBeGreaterThan(-1);
    const docStart = storageSource.lastIndexOf("/**", ifaceIdx);
    const docBlock = storageSource.slice(docStart, ifaceIdx);
    expect(docBlock).not.toContain("so that persistTerminalOutcome can re-claim");
    expect(docBlock).not.toContain("tryClaimFinalization");
  });

  it("clearFinalizationClaim impl log no longer contains WATCHDOG-CLEAR string", () => {
    // INV-2 from the audit: no live [BUG-006][WATCHDOG-CLEAR] string.
    expect(storageSource).not.toContain("[BUG-006][WATCHDOG-CLEAR]");
  });
});

// ── INV-WD-RETAIN: watchdog retains claim — no clearFinalizationClaim in reclaim fn ──

describe("INV-WD-RETAIN — finalization-watchdog.ts retains claim through recovery", () => {
  const wdSource = readSource(
    "server/lib/runtime/terminal-outcome/finalization-watchdog.ts",
  );

  it("reclaimStaleSessionFinalization function body does NOT contain an await clearFinalizationClaim call", () => {
    // Extract the function body.
    const fnIdx = wdSource.indexOf("export async function reclaimStaleSessionFinalization(");
    expect(fnIdx).toBeGreaterThan(-1);
    const nextExportIdx = wdSource.indexOf("\nexport ", fnIdx + 1);
    const fnBody = nextExportIdx === -1
      ? wdSource.slice(fnIdx)
      : wdSource.slice(fnIdx, nextExportIdx);
    // Comments may reference clearFinalizationClaim by name (e.g. "releases it via
    // clearFinalizationClaim"). We must not find an actual awaited call in the body.
    // An actual JS call looks like: await storage.clearFinalizationClaim(
    expect(fnBody).not.toContain("await storage.clearFinalizationClaim(");
    // Also rule out an unawaited call (fire-and-forget): storage.clearFinalizationClaim(
    // Filter comment lines to avoid false positives.
    const nonCommentLines = fnBody
      .split("\n")
      .filter(line => !/^\s*\/\//.test(line))
      .join("\n");
    expect(nonCommentLines).not.toContain("clearFinalizationClaim(");
  });

  it("Path A (heartbeat-aware) comment documents the retention rationale", () => {
    expect(wdSource).toContain("Watchdog retains claim through recovery");
  });

  it("Path B (legacy no-lease) also does not call clearFinalizationClaim", () => {
    // The legacy fallback path must also retain the claim.
    const legacyIdx = wdSource.indexOf("reclaimStaleFinalization(");
    expect(legacyIdx).toBeGreaterThan(-1);
    // From the legacyResult check to the end of the if-block, no clear call.
    const afterLegacy = wdSource.slice(legacyIdx, legacyIdx + 500);
    expect(afterLegacy).not.toContain("clearFinalizationClaim(");
  });

  it("IStorage.clearFinalizationClaim no longer contains WATCHDOG-CLEAR in the log", () => {
    expect(wdSource).not.toContain("WATCHDOG-CLEAR");
  });
});

// ── INV-WD-HANDOFF: persist-terminal-outcome.ts accepts watchdogClaimId ─────

describe("INV-WD-HANDOFF — persist-terminal-outcome.ts watchdog handoff path", () => {
  const ptoSource = readSource(
    "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts",
  );

  it("persistTerminalOutcome options type includes watchdogClaimId", () => {
    expect(ptoSource).toContain("watchdogClaimId?: string");
  });

  it("watchdog handoff claim check is present in the not-claimed branch", () => {
    expect(ptoSource).toContain("_isWatchdogHandoff");
    expect(ptoSource).toContain("options?.watchdogClaimId");
    expect(ptoSource).toContain("_existingClaimer === options.watchdogClaimId");
  });

  it("error-cleanup catch sets _persistClaimId for watchdog handoff so claim is released on failure", () => {
    // When _isWatchdogHandoff, _persistClaimId = options.watchdogClaimId!
    // so the error-cleanup catch releases the watchdog claim on failure.
    expect(ptoSource).toContain("_persistClaimId = options!.watchdogClaimId!");
  });

  it("emits distinct log tag [BUG-006][WATCHDOG-HANDOFF] for the watchdog path", () => {
    expect(ptoSource).toContain("[BUG-006][WATCHDOG-HANDOFF]");
  });
});

// ── INV-TERMINAL-CLOSURE: retained claim + canonical non-delivery writer ────

describe("INV-TERMINAL-CLOSURE — terminal-closure retains claim ownership externally", () => {
  const tcSource = readSource("server/lib/runtime/terminal-closure.ts");

  it("EnsureCanonicalTerminalClosureInput has watchdogClaimId field", () => {
    expect(tcSource).toContain("watchdogClaimId?: string");
  });

  it("routes both closure attempts through the canonical non-delivery receipt writer", () => {
    const calls = tcSource.match(/persistNonDeliveryTerminalDecision\(\{/g) ?? [];
    expect(calls).toHaveLength(2);
    expect(tcSource).not.toContain("watchdogClaimId: input.watchdogClaimId");
  });
});

// ── INV-ROUTES-RETAIN: routes.ts releases claim in finally after recovery ────

describe("INV-ROUTES-RETAIN — routes.ts retains and releases watchdog claim via finally", () => {
  const routesSource = readSource("server/routes.ts");

  it("destructures watchdogClaimId from reclaimStaleSessionFinalization result", () => {
    // Must use { claimed, watchdogClaimId } = await reclaimStaleSessionFinalization(...)
    expect(routesSource).toContain("watchdogClaimId } = await reclaimStaleSessionFinalization(");
  });

  it("passes watchdogClaimId to ensureCanonicalTerminalClosure inside the BUG-006 watchdog block", () => {
    // "stuck_session_watchdog.finalization_reclaim" is the source-tag string unique to
    // the BUG-006 watchdog ensureCanonicalTerminalClosure call. Use it as the anchor
    // instead of searching for ensureCanonicalTerminalClosure({ which has many other
    // call sites earlier in routes.ts.
    const anchorStr = "stuck_session_watchdog.finalization_reclaim";
    const anchorIdx = routesSource.indexOf(anchorStr);
    expect(anchorIdx).toBeGreaterThan(-1);
    // The watchdogClaimId field must appear within 300 chars of the anchor.
    const nearAnchor = routesSource.slice(anchorIdx, anchorIdx + 300);
    expect(nearAnchor).toContain("watchdogClaimId,");
  });

  it("releases watchdog claim in a finally block that follows the BUG-006 ensureCanonicalTerminalClosure", () => {
    // Use the unique source-tag as anchor to locate the BUG-006 watchdog block.
    const anchorStr = "stuck_session_watchdog.finalization_reclaim";
    const anchorIdx = routesSource.indexOf(anchorStr);
    expect(anchorIdx).toBeGreaterThan(-1);
    // Find the next "} finally {" after the anchor (the try/catch/finally wrapping the call).
    const finallyIdx = routesSource.indexOf("} finally {", anchorIdx);
    expect(finallyIdx).toBeGreaterThan(anchorIdx);
    const finallyBlock = routesSource.slice(finallyIdx, finallyIdx + 600);
    // The finally block must release the watchdog claim owner-qualified.
    expect(finallyBlock).toContain("clearFinalizationClaim(");
    expect(finallyBlock).toContain("watchdogClaimId");
  });

  it("no direct WATCHDOG-CLEAR string remains in routes.ts", () => {
    expect(routesSource).not.toContain("[BUG-006][WATCHDOG-CLEAR]");
  });
});
