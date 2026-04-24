// Task #1058 (post-architect-rev16-rev3) — regression test that the
// build-guard's helper-call patterns catch the local-aliased convention
// used in `server/routes.ts` (e.g., `_legacyFin1631`, `_legacyOrphan3010`).
//
// Background: the rev16 reviewer flagged a real blind spot — the original
// patterns matched only canonical helper names (`legacyWrite*`,
// `legacyOrphanRecovery*`) but several callsites destructure-rename the
// import (`const { legacyWriteFinalizationStatusColumns: _legacyFin1631 } = ...`)
// and call the alias. Those calls were V2-gated in code but invisible to
// the per-callsite proximity check. This test pins the third pattern that
// closes that gap, so a regression that removes it (or weakens the alias
// convention) fails here.
import { describe, test, expect } from "vitest";
import { LEGACY_HELPER_CALL_PATTERNS } from "../../scripts/check-terminal-writer-uniqueness";

const ALIASED_PATTERN = LEGACY_HELPER_CALL_PATTERNS.find((p) =>
  p.includes("_legacy"),
);

describe("legacy-fallback helper-call patterns — aliased imports", () => {
  test("the aliased pattern is registered", () => {
    expect(ALIASED_PATTERN).toBeDefined();
  });

  test.each([
    ["_legacyFin1631(", true],
    ["_legacyFin2490(", true],
    ["_legacyOrphan3010(", true],
    ["_legacyWrite99(", true],
    ["await _legacyFin1631(sessionId, ...);", true],
    ["legacyWriteFinalizationStatusColumns(", false], // matched by other patterns, not this one
    ["_legacy_fin(", false], // missing leading capital after _legacy
    ["_LegacyFin(", false], // wrong leading char
    ["legacy_alias(", false], // no underscore prefix
    ["mylegacyWrite(", false], // not at word boundary
  ])("aliased pattern matches %s == %s", (input, shouldMatch) => {
    const re = new RegExp(ALIASED_PATTERN!);
    expect(re.test(input)).toBe(shouldMatch);
  });

  test("canonical patterns still match the non-aliased forms", () => {
    const canonicalRe = new RegExp(LEGACY_HELPER_CALL_PATTERNS[0]);
    expect(canonicalRe.test("legacyWriteFinalizationStatusColumns(")).toBe(true);
    expect(canonicalRe.test("legacyWritePublicationStateColumns(")).toBe(true);
    expect(canonicalRe.test("legacyWritePhaseProgressStatus(")).toBe(true);
    const orphanRe = new RegExp(LEGACY_HELPER_CALL_PATTERNS[1]);
    expect(orphanRe.test("legacyOrphanRecoveryFailedColumns(")).toBe(true);
  });
});
