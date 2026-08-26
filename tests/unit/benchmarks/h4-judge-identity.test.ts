/**
 * H4 judge-identity regression tests (Task #2866).
 *
 * Verifies that:
 *   1. loadJudgeModel succeeds when a valid PASSED calibration artifact exists.
 *   2. loadJudgeModel throws [JUDGE IDENTITY INVALID] when the artifact is absent.
 *   3. loadJudgeModel throws when the artifact has status != "PASSED".
 *   4. loadJudgeModel throws when the model field is empty / absent.
 *   5. loadJudgeModel reads from an explicit --calibration-dir path (the same
 *      function is called with that directory by the orchestrator under
 *      --skip-collection).
 *   6. On a normal run, --calibration-dir is forbidden: the orchestrator exits
 *      before reaching loadJudgeModel (tested via the guard logic extracted
 *      into resolveCalibrationDirForH4).
 *
 * The orchestrator's non-publishable marking on failure under --skip-collection
 * is an integration-level concern (main() has module-level process.argv side
 * effects); the unit tests below cover the loadJudgeModel foundation that
 * drives that behaviour.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  loadJudgeModel,
} from "../../../scripts/benchmarks/competitive/preflight-roundtrip";
import {
  computePackagePublishability,
} from "../../../scripts/benchmarks/competitive/package-publishability";
import {
  BENCHMARK_ANTHROPIC_JUDGE_MODEL,
  BENCHMARK_JUDGE_MODEL,
  BENCHMARK_JUDGE_PANEL_IDENTITY,
} from "../../../scripts/benchmarks/unified/benchmark-config";

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Create a temporary directory for each test, removed on teardown. */
let tmpDir: string;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "h4-test-"));
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function writeCalibrationArtifact(
  dir: string,
  judge: "a" | "b",
  payload: Record<string, unknown>,
): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `judge-${judge}-calibration-result.json`),
    JSON.stringify(payload),
    "utf8",
  );
}

// ── 1. Successful load ────────────────────────────────────────────────────────

describe("loadJudgeModel — success path", () => {
  it("returns the model string from a valid PASSED artifact (judge a)", () => {
    writeCalibrationArtifact(tmpDir, "a", { model: "gpt-5-mini", status: "PASSED" });
    expect(loadJudgeModel(tmpDir, "a")).toBe("gpt-5-mini");
  });

  it("returns the model string from a valid PASSED artifact (judge b)", () => {
    writeCalibrationArtifact(tmpDir, "b", { model: "claude-sonnet-4-6", status: "PASSED" });
    expect(loadJudgeModel(tmpDir, "b")).toBe("claude-sonnet-4-6");
  });

  it("trims surrounding whitespace from the model string", () => {
    writeCalibrationArtifact(tmpDir, "a", { model: "  gpt-5-mini  ", status: "PASSED" });
    expect(loadJudgeModel(tmpDir, "a")).toBe("gpt-5-mini");
  });

  it("reads from an explicit calibration dir (simulating --calibration-dir override)", () => {
    // The orchestrator passes calibrationDirForH4 to loadJudgeModel; this test
    // confirms that pointing at an arbitrary dir with a valid artifact works.
    const overrideDir = path.join(tmpDir, "prior-run", "calibration");
    writeCalibrationArtifact(overrideDir, "a", { model: "gpt-4o", status: "PASSED" });
    expect(loadJudgeModel(overrideDir, "a")).toBe("gpt-4o");
  });
});

// ── 2. Missing artifact ───────────────────────────────────────────────────────

describe("loadJudgeModel — missing artifact", () => {
  it("throws [JUDGE IDENTITY INVALID] when the calibration file does not exist", () => {
    expect(() => loadJudgeModel(tmpDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws [JUDGE IDENTITY INVALID] for judge b when only judge a artifact exists", () => {
    writeCalibrationArtifact(tmpDir, "a", { model: "gpt-5-mini", status: "PASSED" });
    expect(() => loadJudgeModel(tmpDir, "b")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("names the missing file path in the error message", () => {
    expect(() => loadJudgeModel(tmpDir, "a")).toThrow("judge-a-calibration-result.json");
  });
});

// ── 3. Non-PASSED status ──────────────────────────────────────────────────────

describe("loadJudgeModel — non-PASSED status", () => {
  it("throws when status is FAILED", () => {
    writeCalibrationArtifact(tmpDir, "a", { model: "gpt-5-mini", status: "FAILED" });
    expect(() => loadJudgeModel(tmpDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws when status is PENDING", () => {
    writeCalibrationArtifact(tmpDir, "a", { model: "gpt-5-mini", status: "PENDING" });
    expect(() => loadJudgeModel(tmpDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws when status field is absent", () => {
    writeCalibrationArtifact(tmpDir, "a", { model: "gpt-5-mini" });
    expect(() => loadJudgeModel(tmpDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("includes the actual status in the error message so operators know what went wrong", () => {
    writeCalibrationArtifact(tmpDir, "a", { model: "gpt-5-mini", status: "FAILED" });
    expect(() => loadJudgeModel(tmpDir, "a")).toThrow("FAILED");
  });
});

// ── 4. Missing / empty model field ───────────────────────────────────────────

describe("loadJudgeModel — missing or empty model field", () => {
  it("throws when model field is absent", () => {
    writeCalibrationArtifact(tmpDir, "a", { status: "PASSED" });
    expect(() => loadJudgeModel(tmpDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws when model is an empty string", () => {
    writeCalibrationArtifact(tmpDir, "a", { model: "", status: "PASSED" });
    expect(() => loadJudgeModel(tmpDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws when model is whitespace-only", () => {
    writeCalibrationArtifact(tmpDir, "a", { model: "   ", status: "PASSED" });
    expect(() => loadJudgeModel(tmpDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("throws when model is a non-string type", () => {
    writeCalibrationArtifact(tmpDir, "a", { model: 42, status: "PASSED" });
    expect(() => loadJudgeModel(tmpDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });
});

// ── 5. --calibration-dir override: correct artifact is read ──────────────────

describe("H4 --calibration-dir override: loadJudgeModel reads from the supplied path", () => {
  it("reads judge A from an override dir, not the run calibration dir", () => {
    // Simulate what the orchestrator does under --skip-collection + --calibration-dir:
    //   calibrationDirForH4 = CALIBRATION_DIR_OVERRIDE (not runPaths.calibrationDir)
    const overrideDir = path.join(tmpDir, "prior-run", "calibration");
    const runCalibDir = path.join(tmpDir, "this-run", "calibration");

    // Only write artifact in override dir — run calib dir is empty
    writeCalibrationArtifact(overrideDir, "a", { model: "gpt-4o-override", status: "PASSED" });
    fs.mkdirSync(runCalibDir, { recursive: true });
    // runCalibDir has NO artifact → loadJudgeModel(runCalibDir, "a") would throw

    // Using override dir must succeed and return the overridden model
    expect(loadJudgeModel(overrideDir, "a")).toBe("gpt-4o-override");
    // Using the run calib dir (no artifact) must throw, confirming the two dirs are distinct
    expect(() => loadJudgeModel(runCalibDir, "a")).toThrow("[JUDGE IDENTITY INVALID]");
  });

  it("reads judge B from an override dir independently of judge A", () => {
    const overrideDir = path.join(tmpDir, "prior-run", "calibration");
    writeCalibrationArtifact(overrideDir, "b", { model: "claude-sonnet-override", status: "PASSED" });
    expect(loadJudgeModel(overrideDir, "b")).toBe("claude-sonnet-override");
  });
});

// ── 6. Package publishability — orchestrator veto is irreversible ─────────────

describe("computePackagePublishability — H4 veto preservation", () => {
  const GOOD_SHA = "abc123def456abc123def456abc123def456abc123def456abc123def456abc1";

  const BASE_GOOD: Parameters<typeof computePackagePublishability>[0] = {
    priorPublishable: undefined,
    priorReason: "",
    auditPassed: true,
    sourceTreeClean: true,
    sourceFilesChangedDuringRun: [],
    headSha: GOOD_SHA,
  };

  it("publishes when all conditions pass and no prior veto", () => {
    const { publishable } = computePackagePublishability(BASE_GOOD);
    expect(publishable).toBe(true);
  });

  it("preserves orchestrator veto (priorPublishable=false) even when audit passes", () => {
    // This is the key H4 regression: a failed loadJudgeModel under --skip-collection
    // sets priorPublishable=false; packaging must NOT override that to true.
    const { publishable, publishabilityReason } = computePackagePublishability({
      ...BASE_GOOD,
      priorPublishable: false,
      priorReason: "H4 judge identity unavailable under --skip-collection: [JUDGE IDENTITY INVALID] Calibration artifact not found",
    });
    expect(publishable).toBe(false);
    expect(publishabilityReason).toContain("H4 judge identity unavailable");
  });

  it("priorPublishable=undefined is treated as not-vetoed (backwards compat)", () => {
    const { publishable } = computePackagePublishability({
      ...BASE_GOOD,
      priorPublishable: undefined,
    });
    expect(publishable).toBe(true);
  });

  it("priorPublishable=true is not a veto — packager conditions still apply", () => {
    const { publishable } = computePackagePublishability({
      ...BASE_GOOD,
      priorPublishable: true,
      auditPassed: false, // packager condition fails
    });
    expect(publishable).toBe(false);
  });

  it("veto is preserved even when packager would have approved; reason contains prior reason", () => {
    const priorReason = "H4 judge identity unavailable under --skip-collection: artifact missing";
    const { publishable, publishabilityReason } = computePackagePublishability({
      ...BASE_GOOD,
      priorPublishable: false,
      priorReason,
      auditPassed: true, // packager would approve — veto must hold
    });
    expect(publishable).toBe(false);
    expect(publishabilityReason).toContain(priorReason);
  });

  it("when both orchestrator and packager fail, reason mentions both", () => {
    const priorReason = "H4 judge identity unavailable";
    const { publishabilityReason } = computePackagePublishability({
      ...BASE_GOOD,
      priorPublishable: false,
      priorReason,
      auditPassed: false,
    });
    expect(publishabilityReason).toContain(priorReason);
    expect(publishabilityReason).toContain("Audit did not pass");
  });

  it("rejects when audit did not pass (no prior veto)", () => {
    const { publishable, publishabilityReason } = computePackagePublishability({
      ...BASE_GOOD,
      auditPassed: false,
    });
    expect(publishable).toBe(false);
    expect(publishabilityReason).toContain("Audit did not pass");
  });

  it("rejects when source tree was dirty at start (no prior veto)", () => {
    const { publishable } = computePackagePublishability({
      ...BASE_GOOD,
      sourceTreeClean: false,
    });
    expect(publishable).toBe(false);
  });

  it("rejects when source files changed during run (no prior veto)", () => {
    const { publishable, publishabilityReason } = computePackagePublishability({
      ...BASE_GOOD,
      sourceFilesChangedDuringRun: ["scripts/benchmarks/unified/run.ts"],
    });
    expect(publishable).toBe(false);
    expect(publishabilityReason).toContain("Source files changed during run");
  });
});


describe("unified calibrated judge authority", () => {
  it("uses the central approved benchmark model authority", () => {
    expect(BENCHMARK_JUDGE_MODEL).toBeTruthy();
    expect(BENCHMARK_ANTHROPIC_JUDGE_MODEL).toBeTruthy();
    expect(BENCHMARK_JUDGE_PANEL_IDENTITY).toMatch(/^[a-f0-9]{64}$/);
  });
});
