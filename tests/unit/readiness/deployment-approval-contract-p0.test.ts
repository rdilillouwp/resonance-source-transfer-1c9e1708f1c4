import { describe, expect, it } from "vitest";
import { createDeploymentApprovalReceipt, assessDeploymentApprovalReceipt } from "../../../scripts/readiness/deployment-approval-contract";

const source = { head: "a".repeat(40), tree: "b".repeat(40), sourceFingerprint: "c".repeat(64), dirty: false };
const now = Date.now();
const unifiedBenchmarkManifest = {
  generatedAtIso: new Date(now - 1_000).toISOString(),
  manifest: {
    commitHash: source.head,
    sourceIdentity: { head: source.head, tree: source.tree, sourceFingerprint: source.sourceFingerprint, workingTreeDirty: false },
    openingInspection: { required: true, status: "passed" },
    runtimeContract: { sameRuntimePathForEveryResonanceOrder: true, resonanceEntryPoint: "/api/public/run" },
    config: { baseUrl: "https://x.test" },
  },
  integrity: { allResonanceOrdersUsedNormalRuntimePath: true, authoritativeJudging: true },
  failures: { pre_order: 0, kitchen: 0, judging: 0, reporting: 0 },
  judgeSummary: { diagnosticPanels: 0, failedPanels: 0 },
  historicalComparison: { status: "exact_match" },
};
const unifiedBenchmarkManifestSha256 = "d".repeat(64);
describe("deployment approval authority", () => {
  it("mints only from an exact hash-verified unified benchmark receipt", () => {
    const receipt = createDeploymentApprovalReceipt({ source, generatedAtMs: now, expiresAtMs: now + 1_000, unifiedBenchmarkManifest, unifiedBenchmarkManifestPath: "artifacts/readiness/unified.json", unifiedBenchmarkManifestSha256, unifiedBenchmarkBaseUrl: "https://x.test", unifiedBenchmarkMaxAgeMs: 10_000, maxApprovalLifetimeMs: 10_000 });
    expect(assessDeploymentApprovalReceipt({ receipt, unifiedBenchmarkManifest, actualUnifiedBenchmarkManifestSha256: unifiedBenchmarkManifestSha256, currentSource: source, nowMs: now, maxApprovalLifetimeMs: 10_000, expectedUnifiedBenchmarkMaxAgeMs: 10_000 }).valid).toBe(true);
  });
});