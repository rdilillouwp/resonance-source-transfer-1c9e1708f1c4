/**
 * Task #2824 — H2: Benchmark Preflight Round-Trip Self-Test
 *
 * Tests:
 *   - controlled-outputs passes assertRunScopedDirectory (containment)
 *   - scores passes assertBenchmarkRoundTripPaths (containment + leaf)
 *   - judgeADir as scores output fails (wrong leaf)
 *   - path outside run dir fails (containment violation)
 *   - sentinel write/remove helpers
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import {
  assertBenchmarkRoundTripPaths,
  writeBenchmarkRoundTripSentinel,
  removeBenchmarkRoundTripSentinel,
} from "../../../scripts/benchmarks/competitive/preflight-roundtrip";
import { assertRunScopedDirectory } from "../../../server/lib/benchmark-utils";

// ── Fixture: create a temporary fake run directory ─────────────────────────

let tmpRunDir: string;

beforeEach(() => {
  // Use a path structure that looks like a real run dir so containment passes
  tmpRunDir = fs.mkdtempSync(path.join(os.tmpdir(), "bench-run-test-"));
  fs.mkdirSync(path.join(tmpRunDir, "scores"));
  fs.mkdirSync(path.join(tmpRunDir, "controlled-outputs"));
  fs.mkdirSync(path.join(tmpRunDir, "judge-a"));
  fs.mkdirSync(path.join(tmpRunDir, "judge-b"));
});

afterEach(() => {
  fs.rmSync(tmpRunDir, { recursive: true, force: true });
});

// ── assertRunScopedDirectory: controlled-outputs passes ────────────────────

describe("assertRunScopedDirectory — controlled-outputs leaf", () => {
  it("passes for a controlled-outputs path inside a runs/<run-id>/ structure", () => {
    // Create a directory tree that mimics .../runs/<run-id>/controlled-outputs
    const runsBase = path.join(tmpRunDir, "runs", "run-20260101T120000-abc123");
    fs.mkdirSync(path.join(runsBase, "controlled-outputs"), { recursive: true });
    expect(() =>
      assertRunScopedDirectory(
        path.join(runsBase, "controlled-outputs"),
        "controlled-outputs",
      ),
    ).not.toThrow();
  });
});

// ── assertBenchmarkRoundTripPaths ──────────────────────────────────────────

describe("assertBenchmarkRoundTripPaths", () => {
  it("passes when the scores directory is correctly contained within run dir", () => {
    expect(() =>
      assertBenchmarkRoundTripPaths(tmpRunDir, path.join(tmpRunDir, "scores")),
    ).not.toThrow();
  });

  it('fails when judgeADir is passed as the scores output (leaf is "judge-a", not "scores")', () => {
    expect(() =>
      assertBenchmarkRoundTripPaths(tmpRunDir, path.join(tmpRunDir, "judge-a")),
    ).toThrow("[ROUND-TRIP]");
  });

  it('fails when judge-b dir is passed as the scores output (leaf is "judge-b", not "scores")', () => {
    expect(() =>
      assertBenchmarkRoundTripPaths(tmpRunDir, path.join(tmpRunDir, "judge-b")),
    ).toThrow("[ROUND-TRIP]");
  });

  it("fails when path is outside the run dir", () => {
    expect(() =>
      assertBenchmarkRoundTripPaths(tmpRunDir, path.join(os.tmpdir(), "other-run", "scores")),
    ).toThrow("[ROUND-TRIP]");
  });

  it("fails for an absolute path that happens to end in 'scores' but escapes run dir", () => {
    expect(() =>
      assertBenchmarkRoundTripPaths(tmpRunDir, "/tmp/scores"),
    ).toThrow("[ROUND-TRIP]");
  });
});

// ── sentinel write/remove ──────────────────────────────────────────────────

describe("writeBenchmarkRoundTripSentinel + removeBenchmarkRoundTripSentinel", () => {
  it("writeBenchmarkRoundTripSentinel creates a sentinel file in runDir", () => {
    writeBenchmarkRoundTripSentinel(tmpRunDir);
    const sentinelPath = path.join(tmpRunDir, ".benchmark-roundtrip-sentinel");
    expect(fs.existsSync(sentinelPath)).toBe(true);
  });

  it("sentinel file contains valid JSON", () => {
    writeBenchmarkRoundTripSentinel(tmpRunDir);
    const sentinelPath = path.join(tmpRunDir, ".benchmark-roundtrip-sentinel");
    const contents = fs.readFileSync(sentinelPath, "utf8");
    expect(() => JSON.parse(contents)).not.toThrow();
    const obj = JSON.parse(contents);
    expect(typeof obj.written_at).toBe("string");
    expect(obj.purpose).toBe("round-trip-preflight");
  });

  it("removeBenchmarkRoundTripSentinel deletes the sentinel file", () => {
    writeBenchmarkRoundTripSentinel(tmpRunDir);
    removeBenchmarkRoundTripSentinel(tmpRunDir);
    const sentinelPath = path.join(tmpRunDir, ".benchmark-roundtrip-sentinel");
    expect(fs.existsSync(sentinelPath)).toBe(false);
  });

  it("removeBenchmarkRoundTripSentinel throws if sentinel is missing", () => {
    expect(() => removeBenchmarkRoundTripSentinel(tmpRunDir)).toThrow();
  });
});
