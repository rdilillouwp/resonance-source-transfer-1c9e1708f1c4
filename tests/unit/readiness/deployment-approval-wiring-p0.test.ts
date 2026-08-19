import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (relative: string) => readFileSync(resolve(process.cwd(), relative), "utf8");

describe("P0 deployment approval wiring", () => {
  it("makes deploy build validate approval before and after compiling", () => {
    const script = read("scripts/deploy-build.sh");
    const verifierCalls = script.match(/npx tsx scripts\/verify-deployment-approval\.ts/g) ?? [];
    expect(verifierCalls).toHaveLength(2);
    expect(script.indexOf("scripts/verify-deployment-approval.ts"))
      .toBeLessThan(script.indexOf("npm run build"));
    expect(script.lastIndexOf("scripts/verify-deployment-approval.ts"))
      .toBeGreaterThan(script.indexOf("npm run build"));
    expect(script).not.toMatch(/verify-deployment-approval\.ts[^\n]*(?:\|\||;\s*true)/);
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

  it("does not claim wall runtime is irrelevant when the canary enforces an absolute ceiling", () => {
    const source = read("scripts/readiness/run-current-head-canary.ts");
    expect(source).toContain("CANARY_ABSOLUTE_WALL_TIMEOUT");
    expect(source).not.toContain("Total wall-clock runtime is not a failure criterion");
  });

  it("never runs database-mutating suites through the live readiness connection", () => {
    const source = read("scripts/readiness/run-current-head-readiness.ts");
    expect(source).not.toContain('id: "integration_tests"');
    expect(source).not.toContain('id: "quality_gate_persistence"');
    expect(source).toContain("must only");
    expect(source).toContain("disposable test database");
    expect(source).toContain("authenticated canary and release gate");
  });
});
