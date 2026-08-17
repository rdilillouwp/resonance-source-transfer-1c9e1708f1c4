/**
 * Task #2824 — H4: Judge Identity Invariant
 *
 * Tests:
 *   - loadJudgeModel: valid calibrated models pass
 *   - loadJudgeModel: missing artifact throws [JUDGE IDENTITY INVALID]
 *   - loadJudgeModel: missing model field throws [JUDGE IDENTITY INVALID]
 *   - assertOfficialFullJudgeArgs: official_full without --judge-a throws [TRACK1]
 *   - assertOfficialFullJudgeArgs: official_full without --judge-b throws [TRACK1]
 *   - assertOfficialFullJudgeArgs: diagnostic_smoke passes without judge args
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import {
  loadJudgeModel,
  assertOfficialFullJudgeArgs,
} from "../../../scripts/benchmarks/competitive/preflight-roundtrip";

// ── Fixture ────────────────────────────────────────────────────────────────

let tmpDir: string;
let calibrationDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "judge-calib-test-"));
  calibrationDir = path.join(tmpDir, "calibration");
  fs.mkdirSync(calibrationDir);
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function writeCalibrationArtifact(
  judge: "a" | "b",
  payload: Record<string, unknown>,
): void {
  fs.writeFileSync(
    path.join(calibrationDir, `judge-${judge}-calibration-result.json`),
    JSON.stringify(payload),
  );
}

// ── loadJudgeModel ─────────────────────────────────────────────────────────

describe("loadJudgeModel", () => {
  it("returns the model string when both calibration artifacts are valid", () => {
    writeCalibrationArtifact("a", { judge: "judge_a", model: "gpt-4o-2024-11-20", status: "PASSED" });
    writeCalibrationArtifact("b", { judge: "judge_b", model: "claude-sonnet-4-6", status: "PASSED" });

    expect(loadJudgeModel(calibrationDir, "a")).toBe("gpt-4o-2024-11-20");
    expect(loadJudgeModel(calibrationDir, "b")).toBe("claude-sonnet-4-6");
  });

  it("throws [JUDGE IDENTITY INVALID] when judge-a artifact is missing", () => {
    // Do not write judge-a artifact
    writeCalibrationArtifact("b", { judge: "judge_b", model: "claude-sonnet-4-6", status: "PASSED" });

    expect(() => loadJudgeModel(calibrationDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws [JUDGE IDENTITY INVALID] when judge-b artifact is missing", () => {
    writeCalibrationArtifact("a", { judge: "judge_a", model: "gpt-4o-2024-11-20", status: "PASSED" });

    expect(() => loadJudgeModel(calibrationDir, "b")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws [JUDGE IDENTITY INVALID] when model field is absent", () => {
    writeCalibrationArtifact("a", { judge: "judge_a", status: "PASSED" }); // no model field

    expect(() => loadJudgeModel(calibrationDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws [JUDGE IDENTITY INVALID] when model field is an empty string", () => {
    writeCalibrationArtifact("a", { judge: "judge_a", model: "", status: "PASSED" });

    expect(() => loadJudgeModel(calibrationDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws [JUDGE IDENTITY INVALID] when model field is not a string", () => {
    writeCalibrationArtifact("a", { judge: "judge_a", model: 42, status: "PASSED" });

    expect(() => loadJudgeModel(calibrationDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws [JUDGE IDENTITY INVALID] when the artifact is not valid JSON", () => {
    fs.writeFileSync(
      path.join(calibrationDir, "judge-a-calibration-result.json"),
      "not json {{{",
    );

    expect(() => loadJudgeModel(calibrationDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws [JUDGE IDENTITY INVALID] when status is FAILED (stale/failed calibration)", () => {
    writeCalibrationArtifact("a", { judge: "judge_a", model: "gpt-4o-2024-11-20", status: "FAILED" });

    expect(() => loadJudgeModel(calibrationDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws [JUDGE IDENTITY INVALID] when status field is absent", () => {
    // Artifact has a valid model but no status — must be rejected (not assumed PASSED)
    writeCalibrationArtifact("a", { judge: "judge_a", model: "gpt-4o-2024-11-20" });

    expect(() => loadJudgeModel(calibrationDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws [JUDGE IDENTITY INVALID] when status is an unexpected value", () => {
    writeCalibrationArtifact("a", { judge: "judge_a", model: "gpt-4o-2024-11-20", status: "SKIPPED" });

    expect(() => loadJudgeModel(calibrationDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });
});

// ── assertOfficialFullJudgeArgs ────────────────────────────────────────────

describe("assertOfficialFullJudgeArgs", () => {
  it("passes when both --judge-a and --judge-b are provided for official_full", () => {
    expect(() =>
      assertOfficialFullJudgeArgs("official_full", "gpt-4o-2024-11-20", "claude-sonnet-4-6"),
    ).not.toThrow();
  });

  it("passes for diagnostic_smoke even without any judge args", () => {
    expect(() =>
      assertOfficialFullJudgeArgs("diagnostic_smoke", undefined, undefined),
    ).not.toThrow();
  });

  it("passes for diagnostic_smoke with only one judge arg", () => {
    expect(() =>
      assertOfficialFullJudgeArgs("diagnostic_smoke", "gpt-4o-2024-11-20", undefined),
    ).not.toThrow();
  });

  it("throws [TRACK1] for official_full missing --judge-a", () => {
    expect(() =>
      assertOfficialFullJudgeArgs("official_full", undefined, "claude-sonnet-4-6"),
    ).toThrow("[TRACK1]");
  });

  it("throws [TRACK1] for official_full missing --judge-b", () => {
    expect(() =>
      assertOfficialFullJudgeArgs("official_full", "gpt-4o-2024-11-20", undefined),
    ).toThrow("[TRACK1]");
  });

  it("throws [TRACK1] for official_full missing both judge args", () => {
    expect(() =>
      assertOfficialFullJudgeArgs("official_full", undefined, undefined),
    ).toThrow("[TRACK1]");
  });

  it("throws [TRACK1] for official_full with empty-string --judge-a", () => {
    expect(() =>
      assertOfficialFullJudgeArgs("official_full", "", "claude-sonnet-4-6"),
    ).toThrow("[TRACK1]");
  });
});
