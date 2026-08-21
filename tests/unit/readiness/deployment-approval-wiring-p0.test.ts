import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (relative: string) => readFileSync(resolve(process.cwd(), relative), "utf8");

describe("P0 deployment approval wiring", () => {
  it("keeps publish independent from readiness approval evidence", () => {
    const script = read("scripts/deploy-build.sh");
    expect(script).not.toContain("verify-deployment-approval.ts");
    expect(script).toContain("pre-deploy-schema-check.ts");
    expect(script).toContain("npm run build");
  });

  it("mints the receipt only on fully ready status and revokes the prior receipt first", () => {
    const source = read("scripts/readiness/run-current-head-readiness.ts");
    const contract = read("scripts/readiness/deployment-approval-contract.ts");
    expect(source).toContain("fs.unlinkSync(approvalReceiptPath)");
    expect(source).toContain('overallStatus === "READY_FOR_OWNER_REVIEW"');
    expect(source).toContain("createDeploymentApprovalReceipt");
    expect(source).toContain("releaseGateOutputIsAuthoritativePass");
    expect(contract).toContain("RELEASE_READY_WITH_LIMITATIONS");
    expect(source).toContain("finalProvenance.sourceFingerprint !== provenance.sourceFingerprint");
    expect(source.indexOf("archiveValidation.exitCode !== 0"))
      .toBeLessThan(source.indexOf("const receipt = createDeploymentApprovalReceipt"));
  });

  it("uses one official benchmark receipt rather than a standalone canary or pilot", () => {
    const source = read("scripts/readiness/run-current-head-readiness.ts");
    expect(source).toContain("--validated-official-benchmark-manifest");
    expect(source).toContain("officialBenchmarkReceiptPath");
    expect(source).not.toContain("readiness:canary");
    expect(source).not.toContain("readiness:pilot");
  });

  it("never runs database-mutating suites through the live readiness connection", () => {
    const source = read("scripts/readiness/run-current-head-readiness.ts");
    expect(source).not.toContain('id: "integration_tests"');
    expect(source).not.toContain('id: "quality_gate_persistence"');
    expect(source).toContain("must only");
    expect(source).toContain("disposable test database");
    expect(source).toContain("official benchmark");
  });
});
