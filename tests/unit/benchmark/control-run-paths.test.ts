/**
 * Task #2661 — Tests for makeControlRunPaths and CANONICAL_RUN_SUBDIRS
 * from control-run-paths.ts
 */

import { describe, it, expect } from "vitest";
import {
  makeControlRunPaths,
  CANONICAL_RUN_SUBDIRS,
  type ControlRunPaths,
} from "../../../scripts/benchmarks/competitive/control-run-paths";

describe("makeControlRunPaths", () => {
  const paths = makeControlRunPaths("/tmp/run");

  it("returns object with root === /tmp/run", () => {
    expect(paths.root).toBe("/tmp/run");
  });

  it("rawOutputsDir === /tmp/run/raw-outputs", () => {
    expect(paths.rawOutputsDir).toBe("/tmp/run/raw-outputs");
  });

  it("controlledOutputsDir === /tmp/run/controlled-outputs", () => {
    expect(paths.controlledOutputsDir).toBe("/tmp/run/controlled-outputs");
  });

  it("judgeADir === /tmp/run/judge-a", () => {
    expect(paths.judgeADir).toBe("/tmp/run/judge-a");
  });

  it("judgeBDir === /tmp/run/judge-b", () => {
    expect(paths.judgeBDir).toBe("/tmp/run/judge-b");
  });

  it("judgeConsensusDir === /tmp/run/judge-consensus", () => {
    expect(paths.judgeConsensusDir).toBe("/tmp/run/judge-consensus");
  });

  it("reportsDir === /tmp/run/reports", () => {
    expect(paths.reportsDir).toBe("/tmp/run/reports");
  });

  it("controlEffectivenessSummaryPath === /tmp/run/control-effectiveness/control-effectiveness-summary.json", () => {
    expect(paths.controlEffectivenessSummaryPath).toBe(
      "/tmp/run/control-effectiveness/control-effectiveness-summary.json",
    );
  });

  it("all values in ControlRunPaths are non-empty strings", () => {
    for (const [key, value] of Object.entries(paths)) {
      expect(typeof value, `${key} should be a string`).toBe("string");
      expect((value as string).length, `${key} should be non-empty`).toBeGreaterThan(0);
    }
  });
});

describe("CANONICAL_RUN_SUBDIRS", () => {
  it("has length >= 20", () => {
    expect(CANONICAL_RUN_SUBDIRS.length).toBeGreaterThanOrEqual(20);
  });

  it('does NOT contain legacy names like "outputs/raw", "outputs/controlled", "report", "consensus", "judge-results/judge-a"', () => {
    const legacyNames = [
      "outputs/raw",
      "outputs/controlled",
      "report",
      "consensus",
      "judge-results/judge-a",
    ];
    for (const legacy of legacyNames) {
      expect(
        CANONICAL_RUN_SUBDIRS,
        `CANONICAL_RUN_SUBDIRS should not contain "${legacy}"`,
      ).not.toContain(legacy);
    }
  });
});
