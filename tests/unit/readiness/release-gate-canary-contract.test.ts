import { describe, expect, it } from "vitest";
import { assessValidatedUnifiedBenchmarkManifest } from "../../../scripts/release-gate-canary-contract";

function validReport() {
  const now = Date.now();
  return {
    generatedAtIso: new Date(now - 1_000).toISOString(),
    manifest: {
      commitHash: "a".repeat(40),
      sourceIdentity: {
        head: "a".repeat(40),
        tree: "b".repeat(40),
        sourceFingerprint: "c".repeat(64),
        workingTreeDirty: false,
      },
      openingInspection: { required: true, status: "passed" },
      runtimeContract: {
        sameRuntimePathForEveryResonanceOrder: true,
        resonanceEntryPoint: "/api/public/run",
      },
      config: { baseUrl: "http://127.0.0.1:5000" },
    },
    integrity: {
      allResonanceOrdersUsedNormalRuntimePath: true,
      authoritativeJudging: true,
    },
    failures: { pre_order: 0, kitchen: 0, judging: 0, reporting: 0 },
    judgeSummary: { diagnosticPanels: 0, failedPanels: 0 },
    historicalComparison: { status: "exact_match" },
  };
}

describe("release gate validated unified benchmark contract", () => {
  it("accepts only exact-head, clean, authoritative, failure-free evidence", () => {
    const report = validReport();
    expect(assessValidatedUnifiedBenchmarkManifest({
      receipt: report,
      expectedHead: "a".repeat(40),
      expectedTree: "b".repeat(40),
      expectedSourceFingerprint: "c".repeat(64),
      expectedBaseUrl: "http://127.0.0.1:5000",
      nowMs: Date.now(),
      maxAgeMs: 60_000,
    })).toEqual({ valid: true, errors: [] });
  });

  it("rejects a stale/mismatched/diagnostic benchmark instead of launching a canary", () => {
    const report = validReport();
    report.manifest.commitHash = "wrong";
    report.integrity.authoritativeJudging = false;
    report.failures.kitchen = 1;
    report.historicalComparison.status = "prompt_continuity_only";
    const assessment = assessValidatedUnifiedBenchmarkManifest({
      receipt: report,
      expectedHead: "a".repeat(40),
      expectedTree: "b".repeat(40),
      expectedSourceFingerprint: "c".repeat(64),
      expectedBaseUrl: "http://127.0.0.1:5000",
      nowMs: Date.now(),
      maxAgeMs: 60_000,
    });
    expect(assessment.valid).toBe(false);
    expect(assessment.errors.join(" ")).toMatch(/commit|authoritative|kitchen|methodology/i);
  });
});
