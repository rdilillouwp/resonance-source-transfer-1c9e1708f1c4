import { describe, it, expect } from "vitest";
import {
  isStorageTsLedgerCovered,
  STORAGE_TS_TERMINAL_WRITE_LEDGER,
} from "../../scripts/check-terminal-writer-uniqueness";

// Task #2321 rev2 (post-architect-review) regression guard.
//
// The original ledger design covered an entire ledgered METHOD's line span
// (startLine..endLine for the whole method body). That silently exempted
// any brand-new terminal-column write inserted anywhere inside an
// already-ledgered method — including lines that are not part of any
// reviewed write site. This test pins the fix: STORAGE_TS_TERMINAL_WRITE_LEDGER
// entries are now keyed at the precise per-write `sites` level, and
// isStorageTsLedgerCovered must return false for any line that falls
// between two sibling sites of the same method, even though that line is
// still "inside" the method by any naive full-body-range definition.
describe("storage.ts terminal-write ledger — precise site anchors (Task #2321)", () => {
  it("returns true for every declared site's start and end line", () => {
    for (const entry of STORAGE_TS_TERMINAL_WRITE_LEDGER) {
      expect(entry.sites.length).toBeGreaterThan(0);
      for (const site of entry.sites) {
        expect(
          isStorageTsLedgerCovered("server/storage.ts", site.startLine),
          `${entry.method} site [${site.startLine}, ${site.endLine}] startLine should be covered`,
        ).toBe(true);
        expect(
          isStorageTsLedgerCovered("server/storage.ts", site.endLine),
          `${entry.method} site [${site.startLine}, ${site.endLine}] endLine should be covered`,
        ).toBe(true);
      }
    }
  });

  it("does NOT cover a line strictly between two sibling sites of the same ledgered method (regression guard for the pre-rev2 whole-method-range bug)", () => {
    // Find any ledger entry that has at least two sites with a real gap
    // between them, and assert the gap is uncovered. This directly
    // simulates "a new write injected inside an already-ledgered method's
    // body but outside its enumerated sites" without hardcoding a single
    // brittle line number tied to one method.
    const entryWithGap = STORAGE_TS_TERMINAL_WRITE_LEDGER.find((entry) => {
      const sorted = [...entry.sites].sort((a, b) => a.startLine - b.startLine);
      return sorted.some((site, i) => {
        const next = sorted[i + 1];
        return next && next.startLine - site.endLine > 1;
      });
    });

    expect(
      entryWithGap,
      "expected at least one ledger entry with >=2 disjoint sites to exercise the gap guarantee",
    ).toBeDefined();

    const sorted = [...entryWithGap!.sites].sort((a, b) => a.startLine - b.startLine);
    const gapPair = sorted
      .map((site, i) => [site, sorted[i + 1]] as const)
      .find(([site, next]) => next && next.startLine - site.endLine > 1)!;
    const [firstSite, secondSite] = gapPair;

    // Midpoint of the gap between the two sibling sites.
    const gapLine = Math.floor((firstSite.endLine + secondSite.startLine) / 2);
    expect(gapLine).toBeGreaterThan(firstSite.endLine);
    expect(gapLine).toBeLessThan(secondSite.startLine);

    expect(
      isStorageTsLedgerCovered("server/storage.ts", gapLine),
      `${entryWithGap!.method}: line ${gapLine} sits between sites [${firstSite.startLine},${firstSite.endLine}] ` +
        `and [${secondSite.startLine},${secondSite.endLine}] and must NOT be covered — a new write injected ` +
        `there must be flagged, not silently exempted by a broad method range`,
    ).toBe(false);
  });

  it("does not cover an arbitrary line with no ledger entry at all", () => {
    expect(isStorageTsLedgerCovered("server/storage.ts", 1)).toBe(false);
    expect(isStorageTsLedgerCovered("server/storage.ts", 5)).toBe(false);
  });

  it("only applies to server/storage.ts, not other files", () => {
    const [firstEntry] = STORAGE_TS_TERMINAL_WRITE_LEDGER;
    const [firstSite] = firstEntry.sites;
    expect(isStorageTsLedgerCovered("server/other-file.ts", firstSite.startLine)).toBe(false);
  });

  it("every ledger entry has a non-empty justification and testRef citation", () => {
    for (const entry of STORAGE_TS_TERMINAL_WRITE_LEDGER) {
      expect(entry.justification.length).toBeGreaterThan(20);
      expect(entry.testRef.length).toBeGreaterThan(5);
      expect(["canonical-writer-internal", "guarded-legacy-fallback"]).toContain(entry.classification);
    }
  });
});
