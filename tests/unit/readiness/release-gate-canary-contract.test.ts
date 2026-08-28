import { describe, expect, it } from "vitest";
import { assessValidatedUnifiedBenchmarkManifest } from "../../../scripts/release-gate-canary-contract";
import { authorityHash, sha256, stableJson } from "../../../scripts/benchmarks/unified/durable-state";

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

function validDurableReport() {
  const report: any = validReport();
  report.schemaVersion = "2.1.0";
  report.runId = "unified-durable-test";
  report.manifest = {
    ...report.manifest,
    schemaVersion: "2.1.0",
    runId: report.runId,
    fixtureCatalogHash: "d".repeat(64),
    trackedBenchmarkSourceHashes: {
      "scripts/benchmarks/unified/run.ts": "e".repeat(64),
    },
    methodologyIdentity: {
      version: "1.0.0",
      fixtureCatalogHash: "d".repeat(64),
      selectedModelSet: ["resonance"],
    },
    judgeAuthority: {
      panelIdentity: "panel",
      requestedJudgeA: { requestedProvider: "openai", requestedModel: "judge-a" },
      requestedJudgeB: { requestedProvider: "anthropic", requestedModel: "judge-b" },
    },
    config: {
      ...report.manifest.config,
      models: ["resonance"],
      repetitions: 1,
      sections: ["historical"],
    },
    durability: {
      version: "1.0.0",
      resumed: true,
      completionStatus: "completed",
    },
  };
  report.manifest.authorityHash = authorityHash({
    commitHash: report.manifest.commitHash,
    tree: report.manifest.sourceIdentity.tree,
    sourceFingerprint: report.manifest.sourceIdentity.sourceFingerprint,
    trackedBenchmarkSourceHashes: report.manifest.trackedBenchmarkSourceHashes,
    fixtureCatalogHash: report.manifest.fixtureCatalogHash,
    methodologyIdentity: report.manifest.methodologyIdentity,
    judgeAuthority: report.manifest.judgeAuthority,
    config: report.manifest.config,
    logicalRunId: report.runId,
  });
  report.judgeSummary.totalPanels = 1;
  const completion: any = {
    schemaVersion: "1.0.0",
    runId: report.runId,
    status: "completed",
    ownershipState: "completion_sealed",
    resumed: true,
    authorityHash: report.manifest.authorityHash,
    manifestHash: sha256(stableJson(report.manifest)),
    cellCount: 2,
    completedCellCount: 1,
    judgedPanelCount: 1,
    artifacts: [
      { cellId: "judge-cell", kind: "judge", artifactHash: "1".repeat(64) },
      { cellId: "order-cell", kind: "order", artifactHash: "2".repeat(64) },
    ],
    completionHash: "",
    completedAtIso: new Date(Date.parse(report.generatedAtIso) - 1).toISOString(),
  };
  const { completionHash: _excluded, ...canonical } = completion;
  completion.completionHash = sha256(stableJson(canonical));
  report.durability = completion;
  return report;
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

  it("accepts a completed internally consistent resumed logical run", () => {
    const report = validDurableReport();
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

  it("rejects current reports with corrupt cells, changed authority, or unsealed ownership", () => {
    const report = validDurableReport();
    report.durability.artifacts[0].artifactHash = "corrupt";
    report.durability.ownershipState = "leased";
    report.manifest.config.repetitions = 2;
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
    expect(assessment.errors.join(" ")).toMatch(/unsealed|authority|artifact|completion receipt hash/i);
  });
});
