import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { computePayloadRanges, hasAllowMarker } from "../../scripts/check-terminal-writer-uniqueness";

// Fixtures must live under a marker-honored prefix (`tests/`) so that
// `hasAllowMarker` exercises its real code path. After Task #1058 rev10,
// markers are no longer honored for arbitrary file paths — only for
// shared/, tests/, scripts/, server/lib/benchmark/, and
// server/lib/runtime/efdl-stress-test.ts. Placing fixtures under
// `tests/.tmp-marker-scope/` keeps them honored while still isolated
// from real test files.
let tmpDir: string;

beforeAll(() => {
  const fixtureRoot = resolve(__dirname, "..", ".tmp-marker-scope");
  mkdirSync(fixtureRoot, { recursive: true });
  tmpDir = mkdtempSync(join(fixtureRoot, "case-"));
});

afterAll(() => {
  rmSync(resolve(__dirname, "..", ".tmp-marker-scope"), { recursive: true, force: true });
});

function fixture(name: string, content: string): string {
  const path = join(tmpDir, name);
  writeFileSync(path, content);
  return path;
}

describe("terminal-writer marker scope (Task #1058 rev9)", () => {
  it("`.set(` payload range is bounded to its own bracket-balanced scope", () => {
    const file = fixture(
      "set-scope.ts",
      [
        "db.update(sessions).set({", // line 1
        "  publicationState: 'delivered_certified',",
        "  publicationReasonCode: 'ok',",
        "});",
        "",
        "const unrelated = { publicationState: 'noop' };", // line 6 (must NOT be inside)
      ].join("\n"),
    );
    const ranges = computePayloadRanges(file, [1], ".set(");
    expect(ranges).toHaveLength(1);
    const [start, end] = ranges[0];
    expect(start).toBe(1);
    expect(end).toBe(4);
    expect(end).toBeLessThan(6);
  });

  it("scanner advances past `db.update(...)` when `.set(` marker is provided", () => {
    const file = fixture(
      "chained.ts",
      [
        "await db.update(sessions).set({ publicationState: 'x' });",
      ].join("\n"),
    );
    const ranges = computePayloadRanges(file, [1], ".set(");
    expect(ranges).toHaveLength(1);
    const [start, end] = ranges[0];
    expect(start).toBe(1);
    expect(end).toBe(1);
  });

  it("without a marker, the scanner takes the FIRST `(` (default behavior)", () => {
    const file = fixture(
      "default-paren.ts",
      [
        "storage.updateSessionPublicationState(sessionId, {", // line 1
        "  publicationState: 'delivered_certified',",
        "});",
      ].join("\n"),
    );
    const ranges = computePayloadRanges(file, [1]);
    expect(ranges).toHaveLength(1);
    const [start, end] = ranges[0];
    expect(start).toBe(1);
    expect(end).toBe(3);
  });

  it("a marker outside a sibling `.set(` payload cannot extend its scope", () => {
    // Two independent `.set(` calls. A marker on or near the first
    // call's payload must NOT bleed into the second call's payload.
    const file = fixture(
      "two-sets.ts",
      [
        "db.update(sessions).set({ publicationState: 'a' }); // terminal-write-allow: rev9-test", // 1
        "db.update(sessions).set({ publicationState: 'b' });", // 2 — must remain its own scope
      ].join("\n"),
    );
    const ranges = computePayloadRanges(file, [1, 2], ".set(");
    expect(ranges).toHaveLength(2);
    expect(ranges[0]).toEqual([1, 1]);
    expect(ranges[1]).toEqual([2, 2]);
    // The two payload windows are disjoint — proving a marker on one
    // line cannot suppress hits in the sibling `.set(` window.
    expect(ranges[0][1]).toBeLessThan(ranges[1][0]);
  });

  it("multi-line `.set(` payload still terminates at its closing `)`", () => {
    const file = fixture(
      "multi-line-set.ts",
      [
        "await db", // 1
        "  .update(sessions)", // 2
        "  .set({", // 3 — `.set(` here
        "    publicationState: 'delivered_certified',",
        "    publicationReasonCode: 'ok',",
        "  });", // 6 — closes the `.set(` payload
        "const after = { publicationState: 'unrelated' };", // 7
      ].join("\n"),
    );
    const ranges = computePayloadRanges(file, [3], ".set(");
    expect(ranges).toHaveLength(1);
    const [start, end] = ranges[0];
    expect(start).toBe(3);
    expect(end).toBe(6);
    expect(end).toBeLessThan(7);
  });

  it("hasAllowMarker honors only same-line and immediate previous line", () => {
    const file = fixture(
      "marker-window.ts",
      [
        "// terminal-write-allow: marker on line 1",      // 1 — marker
        "noise();",                                          // 2
        "noise();",                                          // 3
        "callOnLine4();",                                    // 4 — outside 2-line window
        "// terminal-write-allow: marker on line 5",      // 5 — marker
        "callOnLine6();",                                    // 6 — within window
        "callOnLine7(); // terminal-write-allow: same-line",// 7 — same-line marker
      ].join("\n"),
    );
    // line 4 must NOT see the line-1 marker (3 lines back; over-broad lookback bug fix)
    expect(hasAllowMarker(file, 4)).toBe(false);
    // line 6 sees line-5 marker (immediately preceding)
    expect(hasAllowMarker(file, 6)).toBe(true);
    // line 7 sees its own same-line marker
    expect(hasAllowMarker(file, 7)).toBe(true);
    // line 5 itself carries the marker text (covered by same-line check)
    expect(hasAllowMarker(file, 5)).toBe(true);
  });

  it("end-to-end: marker on a non-adjacent line cannot suppress payloads >1 line away", () => {
    // The over-broad-lookback bug allowed a marker on line N to suppress
    // hits on line N+2/N+3. With the rev9 fix (only same-line + 1
    // preceding) markers cannot reach that far.
    const file = fixture(
      "non-adjacent.ts",
      [
        "// terminal-write-allow: rev9 — should NOT cover the .set( below", // 1
        "noise(); // padding",                                                  // 2
        "noise(); // padding",                                                  // 3
        "db.update(sessions).set({ publicationState: 'b' });",                  // 4
      ].join("\n"),
    );
    const ranges = computePayloadRanges(file, [4], ".set(");
    expect(ranges).toEqual([[4, 4]]);
    // Marker on line 1 is 3 lines before the call — must NOT suppress.
    expect(hasAllowMarker(file, ranges[0][0])).toBe(false);
  });

  it("string and comment contents inside the payload do not break bracket counting", () => {
    const file = fixture(
      "comments-strings.ts",
      [
        "db.update(sessions).set({", // 1
        "  // ) ) ) — these parens in a comment must not close the payload",
        "  reason: 'string with )(){}[] in it',",
        "  publicationState: 'delivered_certified',",
        "});", // 5
      ].join("\n"),
    );
    const ranges = computePayloadRanges(file, [1], ".set(");
    expect(ranges).toHaveLength(1);
    expect(ranges[0]).toEqual([1, 5]);
  });
});
