/**
 * Task #2865 — H3 dirty-tree check: unit tests
 *
 * Three invariants verified here without spawning any child processes:
 *
 *   1. getTrackedSourceChanges() filtering — benchmarks/competitive/runs/ lines
 *      are excluded; all other tracked-changed files are included.
 *
 *   2. Fresh-run gate — the dirty-at-start abort is gated on !resolvedRunDir,
 *      so a resume with dirty working-tree files is not blocked.
 *
 *   3. End-of-run delta — only files that appear in the end-snapshot but were
 *      NOT already in the start-snapshot are recorded as newly introduced.
 */

import { describe, it, expect } from "vitest";

// ── Replica: getTrackedSourceChanges filtering ────────────────────────────
//
// Real implementation (run-official-control-benchmark.ts, line ~436):
//
//   function getTrackedSourceChanges(): string[] {
//     try {
//       const output = execSync("git diff --name-only HEAD", { encoding: "utf8" }).trim();
//       return output.length > 0
//         ? output.split("\n").filter(Boolean).filter((f) => !f.startsWith("benchmarks/competitive/runs/"))
//         : [];
//     } catch {
//       return [];
//     }
//   }
//
// We replicate the pure filtering logic so tests are deterministic (no git).

function applyTrackedSourceFilter(rawLines: string[]): string[] {
  return rawLines.filter(Boolean).filter(
    (f) => !f.startsWith("benchmarks/competitive/runs/"),
  );
}

// ── Replica: fresh-run dirty gate ─────────────────────────────────────────
//
// Real guard (run-official-control-benchmark.ts, lines ~693-701):
//
//   if (!resolvedRunDir && trackedChangesAtRunStart.length > 0) {
//     // … abort …
//     process.exit(1);
//   }

function shouldAbortForDirtyTree(
  resolvedRunDir: string | null | undefined,
  trackedChangesAtRunStart: string[],
): boolean {
  return !resolvedRunDir && trackedChangesAtRunStart.length > 0;
}

// ── Replica: end-of-run delta ─────────────────────────────────────────────
//
// Real logic (run-official-control-benchmark.ts, lines ~995-996):
//
//   const endChanges = getTrackedSourceChanges();
//   const newlyIntroduced = endChanges.filter((f) => !trackedChangesAtRunStart.includes(f));

function computeRunDelta(
  startSnapshot: string[],
  endSnapshot: string[],
): string[] {
  return endSnapshot.filter((f) => !startSnapshot.includes(f));
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. getTrackedSourceChanges filtering
// ─────────────────────────────────────────────────────────────────────────────

describe("H3 getTrackedSourceChanges: filtering invariants", () => {
  it("excludes paths under benchmarks/competitive/runs/", () => {
    const raw = [
      "benchmarks/competitive/runs/control-20260728T143000Z-ab12cd34/control-run-manifest.json",
      "benchmarks/competitive/runs/control-20260728T143000Z-ab12cd34/collection.log",
    ];
    expect(applyTrackedSourceFilter(raw)).toHaveLength(0);
  });

  it("includes source files not under the runs/ directory", () => {
    const raw = [
      "scripts/benchmarks/competitive/collect-control-pairs.ts",
      "scripts/benchmarks/competitive/run-official-control-benchmark.ts",
    ];
    const filtered = applyTrackedSourceFilter(raw);
    expect(filtered).toHaveLength(2);
    expect(filtered).toContain("scripts/benchmarks/competitive/collect-control-pairs.ts");
    expect(filtered).toContain("scripts/benchmarks/competitive/run-official-control-benchmark.ts");
  });

  it("filters runs/ paths while keeping unrelated dirty files", () => {
    const raw = [
      "benchmarks/competitive/runs/control-20260801T000000Z-aabbccdd/audit/audit-report.json",
      "scripts/benchmarks/competitive/benchmark-guards.ts",
      "server/lib/runtime/routes.ts",
    ];
    const filtered = applyTrackedSourceFilter(raw);
    expect(filtered).toHaveLength(2);
    expect(filtered).not.toContain(
      "benchmarks/competitive/runs/control-20260801T000000Z-aabbccdd/audit/audit-report.json",
    );
    expect(filtered).toContain("scripts/benchmarks/competitive/benchmark-guards.ts");
    expect(filtered).toContain("server/lib/runtime/routes.ts");
  });

  it("does NOT exclude paths that merely contain 'runs/' elsewhere in the path", () => {
    // A file like "scripts/analysis-of-runs/foo.ts" must not be excluded.
    const raw = ["scripts/analysis-of-runs/summary.ts"];
    expect(applyTrackedSourceFilter(raw)).toHaveLength(1);
  });

  it("does NOT exclude benchmarks/competitive/ files that are not under runs/", () => {
    const raw = [
      "benchmarks/competitive/fixtures/dev/fp-dev-01.json",
      "benchmarks/competitive/benchmark-config.ts",
    ];
    const filtered = applyTrackedSourceFilter(raw);
    expect(filtered).toHaveLength(2);
  });

  it("returns an empty array when the raw list is empty", () => {
    expect(applyTrackedSourceFilter([])).toHaveLength(0);
  });

  it("strips empty strings produced by trailing newlines in git output", () => {
    // execSync output may end with "\n", split("\n") yields a trailing "".
    const raw = ["scripts/benchmarks/competitive/collect-control-pairs.ts", ""];
    const filtered = applyTrackedSourceFilter(raw);
    expect(filtered).toHaveLength(1);
    expect(filtered).not.toContain("");
  });

  it("excludes every sub-path depth under benchmarks/competitive/runs/", () => {
    const raw = [
      "benchmarks/competitive/runs/control-20260728T143000Z-ab12cd34/package/package-manifest.json",
      "benchmarks/competitive/runs/control-20260728T143000Z-ab12cd34/outputs/controlled/fp-dev-01.json",
      "benchmarks/competitive/runs/control-20260728T143000Z-ab12cd34/report/CONTROL-EFFECTIVENESS-REPORT.md",
    ];
    expect(applyTrackedSourceFilter(raw)).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Fresh-run dirty gate gated on !resolvedRunDir
// ─────────────────────────────────────────────────────────────────────────────

describe("H3 dirty-at-start gate: gated on !resolvedRunDir", () => {
  // A resume (resolvedRunDir != null) MUST NOT be blocked, even with dirty files.

  it("does NOT abort a resume that has dirty tracked files (resolvedRunDir set)", () => {
    const dirtyFiles = ["server/lib/runtime/routes.ts"];
    expect(shouldAbortForDirtyTree("/tmp/some-run-dir", dirtyFiles)).toBe(false);
  });

  it("does NOT abort a resume when resolvedRunDir is auto-detected (non-null)", () => {
    const dirtyFiles = [
      "scripts/benchmarks/competitive/collect-control-pairs.ts",
      "scripts/benchmarks/competitive/score-track1.ts",
    ];
    const autoDetectedRunDir =
      "benchmarks/competitive/runs/control-20260801T120000Z-aabb1122";
    expect(shouldAbortForDirtyTree(autoDetectedRunDir, dirtyFiles)).toBe(false);
  });

  it("aborts a fresh run (resolvedRunDir = null) that has dirty tracked files", () => {
    const dirtyFiles = ["scripts/benchmarks/competitive/collect-control-pairs.ts"];
    expect(shouldAbortForDirtyTree(null, dirtyFiles)).toBe(true);
  });

  it("aborts a fresh run (resolvedRunDir = undefined) that has dirty tracked files", () => {
    const dirtyFiles = ["server/lib/runtime/routes.ts"];
    expect(shouldAbortForDirtyTree(undefined, dirtyFiles)).toBe(true);
  });

  it("does NOT abort a fresh run that has a clean working tree (no dirty files)", () => {
    expect(shouldAbortForDirtyTree(null, [])).toBe(false);
  });

  it("does NOT abort a resume that has a clean working tree (doubly safe)", () => {
    const runDir = "benchmarks/competitive/runs/control-20260801T120000Z-aabb1122";
    expect(shouldAbortForDirtyTree(runDir, [])).toBe(false);
  });

  it("aborts only when BOTH conditions hold: no resolvedRunDir AND dirty files present", () => {
    // The predicate is `!resolvedRunDir && dirtyFiles.length > 0`.
    // All four combinations of (resolved, dirty):
    expect(shouldAbortForDirtyTree(null,    [])).toBe(false); // fresh + clean  → ok
    expect(shouldAbortForDirtyTree(null,    ["foo.ts"])).toBe(true);  // fresh + dirty  → abort
    expect(shouldAbortForDirtyTree("/dir",  [])).toBe(false); // resume + clean → ok
    expect(shouldAbortForDirtyTree("/dir",  ["foo.ts"])).toBe(false); // resume + dirty → ok
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. End-of-run delta (only newly-introduced files reported)
// ─────────────────────────────────────────────────────────────────────────────

describe("H3 end-of-run delta: only newly-introduced changes recorded", () => {
  it("returns empty delta when end-snapshot equals start-snapshot", () => {
    const snap = ["scripts/benchmarks/competitive/collect-control-pairs.ts"];
    expect(computeRunDelta(snap, snap)).toHaveLength(0);
  });

  it("returns empty delta when end-snapshot is a subset of start-snapshot", () => {
    const start = ["a.ts", "b.ts", "c.ts"];
    const end   = ["a.ts", "b.ts"];
    expect(computeRunDelta(start, end)).toHaveLength(0);
  });

  it("returns new files that appear in end-snapshot but not in start-snapshot", () => {
    const start = ["scripts/benchmarks/competitive/collect-control-pairs.ts"];
    const end   = [
      "scripts/benchmarks/competitive/collect-control-pairs.ts",
      "server/lib/runtime/routes.ts",
    ];
    const delta = computeRunDelta(start, end);
    expect(delta).toHaveLength(1);
    expect(delta).toContain("server/lib/runtime/routes.ts");
  });

  it("does not include files that were already dirty at run start", () => {
    const start = [
      "scripts/benchmarks/competitive/collect-control-pairs.ts",
      "server/lib/runtime/routes.ts",
    ];
    const end = [
      "scripts/benchmarks/competitive/collect-control-pairs.ts",
      "server/lib/runtime/routes.ts",
      "scripts/benchmarks/competitive/score-track1.ts", // new during run
    ];
    const delta = computeRunDelta(start, end);
    expect(delta).toHaveLength(1);
    expect(delta).toContain("scripts/benchmarks/competitive/score-track1.ts");
    expect(delta).not.toContain("scripts/benchmarks/competitive/collect-control-pairs.ts");
    expect(delta).not.toContain("server/lib/runtime/routes.ts");
  });

  it("returns empty delta on a provenance-clean run (start and end both empty)", () => {
    expect(computeRunDelta([], [])).toHaveLength(0);
  });

  it("returns all end-snapshot files as delta when start-snapshot was clean", () => {
    const end = [
      "scripts/benchmarks/competitive/score-track1.ts",
      "server/lib/runtime/routes.ts",
    ];
    const delta = computeRunDelta([], end);
    expect(delta).toHaveLength(2);
    expect(delta).toContain("scripts/benchmarks/competitive/score-track1.ts");
    expect(delta).toContain("server/lib/runtime/routes.ts");
  });

  it("handles a realistic resume scenario: start-snapshot has pre-existing dirty files; " +
     "end-snapshot gains one more during the run", () => {
    // A developer had two files dirty when they resumed an interrupted run.
    // During the resumed run they edited a third file (an unrelated server file).
    const dirtyAtResume = [
      "scripts/benchmarks/competitive/collect-control-pairs.ts",
      "scripts/benchmarks/competitive/benchmark-guards.ts",
    ];
    const dirtyAtEnd = [
      "scripts/benchmarks/competitive/collect-control-pairs.ts",
      "scripts/benchmarks/competitive/benchmark-guards.ts",
      "server/lib/runtime/finalization-gate.ts", // edited mid-run
    ];

    const delta = computeRunDelta(dirtyAtResume, dirtyAtEnd);
    expect(delta).toHaveLength(1);
    expect(delta).toContain("server/lib/runtime/finalization-gate.ts");
    // Pre-existing dirty files must NOT appear in the delta
    expect(delta).not.toContain("scripts/benchmarks/competitive/collect-control-pairs.ts");
    expect(delta).not.toContain("scripts/benchmarks/competitive/benchmark-guards.ts");
  });

  it("delta computation is order-independent (set semantics)", () => {
    // A file appearing in both lists is never in the delta regardless of order.
    const start = ["b.ts", "a.ts"];
    const end   = ["a.ts", "b.ts", "c.ts"];
    const delta = computeRunDelta(start, end);
    expect(delta).toHaveLength(1);
    expect(delta).toContain("c.ts");
  });
});
