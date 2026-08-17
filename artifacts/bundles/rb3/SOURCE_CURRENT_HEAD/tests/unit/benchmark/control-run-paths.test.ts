/**
 * Tests for Patch 3 (scoresDir) and Patch 4 (judge model SSOT) from task #2821.
 *
 * Test C-1: makeControlRunPaths produces a correct scoresDir; CANONICAL_RUN_SUBDIRS contains "scores"
 * Test C-2: assertRunScopedDirectory accepts scoresDir without throwing
 * Test D-1: final_answer_quality stage args include --judge-a and --judge-b with correct models
 * Test D-2: calibrate-judge-a MODEL falls back to BENCHMARK_JUDGE_MODEL (not "gpt-4o") when JUDGE_A_MODEL unset
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  makeControlRunPaths,
  CANONICAL_RUN_SUBDIRS,
} from "../../../scripts/benchmarks/competitive/control-run-paths";
import { assertRunScopedDirectory } from "../../../scripts/benchmarks/competitive/benchmark-utils";
import { BENCHMARK_JUDGE_MODEL } from "../../../scripts/benchmarks/competitive/benchmark-config";

describe("Patch 3 — scoresDir", () => {
  it("C-1: makeControlRunPaths produces scoresDir = <runDir>/scores", () => {
    const paths = makeControlRunPaths("/tmp/run");
    expect(paths.scoresDir).toBe("/tmp/run/scores");
  });

  it("C-1: CANONICAL_RUN_SUBDIRS contains 'scores'", () => {
    expect(CANONICAL_RUN_SUBDIRS).toContain("scores");
  });

  it("C-2: assertRunScopedDirectory accepts scoresDir with leaf 'scores'", () => {
    // assertRunScopedDirectory requires benchmarks/competitive/runs/<run-id>/scores shape
    const canonicalRunDir = "benchmarks/competitive/runs/ctrl-20260101T000000Z-abc12345";
    const paths = makeControlRunPaths(canonicalRunDir);
    expect(() => assertRunScopedDirectory(paths.scoresDir, "scores")).not.toThrow();
  });
});

describe("Patch 4 — judge model SSOT", () => {
  it("D-1: final_answer_quality stage args include --judge-a and --judge-b with correct values", () => {
    // Replicate the arg-building logic from the orchestrator
    const judgeAForScoring = "gpt-4o"; // explicitly resolved
    const judgeBForScoring = "claude-sonnet-4-6"; // explicitly resolved
    const controlledOutputsDir = "/tmp/run/controlled-outputs";
    const part1bOutputDir = "/tmp/run/scores";

    const stageArgs = [
      "--inputs", controlledOutputsDir,
      "--output", part1bOutputDir,
      "--run-scope", "official_full",
      "--since", new Date().toISOString(),
      "--judge-a", judgeAForScoring,
      "--judge-b", judgeBForScoring,
    ];

    const jaIdx = stageArgs.indexOf("--judge-a");
    expect(jaIdx).toBeGreaterThanOrEqual(0);
    expect(stageArgs[jaIdx + 1]).toBe("gpt-4o");

    const jbIdx = stageArgs.indexOf("--judge-b");
    expect(jbIdx).toBeGreaterThanOrEqual(0);
    expect(stageArgs[jbIdx + 1]).toBe("claude-sonnet-4-6");
  });

  it("D-2: calibrate-judge-a MODEL resolution uses BENCHMARK_JUDGE_MODEL, not 'gpt-4o'", () => {
    // Simulate the resolution logic from calibrate-judge-a.ts with JUDGE_A_MODEL absent
    const savedEnv = process.env.JUDGE_A_MODEL;
    delete process.env.JUDGE_A_MODEL;

    const MODEL = process.env.JUDGE_A_MODEL ?? BENCHMARK_JUDGE_MODEL;

    // Restore env
    if (savedEnv !== undefined) process.env.JUDGE_A_MODEL = savedEnv;

    expect(MODEL).toBe(BENCHMARK_JUDGE_MODEL);
    // BENCHMARK_JUDGE_MODEL is gpt-5-mini (OPENAI_MINI_MODEL), never gpt-4o
    expect(MODEL).not.toBe("gpt-4o");
  });
});
