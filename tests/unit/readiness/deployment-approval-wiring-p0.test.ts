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

  it("keeps current-head readiness independent from deployment approval", () => {
    const source = read("scripts/readiness/run-current-head-readiness.ts");
    expect(source).toContain('"READY_FOR_DEVELOPMENT_CANARY"');
    expect(source).toContain('verification_scope: "non_live_only"');
    expect(source).not.toContain("createDeploymentApprovalReceipt");
    expect(source).not.toContain("releaseGateOutputIsAuthoritativePass");
  });

  it("never launches a benchmark, pilot, or release gate", () => {
    const source = read("scripts/readiness/run-current-head-readiness.ts");
    expect(source).not.toContain("benchmark:control:official");
    expect(source).not.toContain("readiness:pilot");
    expect(source).not.toContain("release-gate.ts");
  });

  it("never runs database-mutating suites through the live readiness connection", () => {
    const source = read("scripts/readiness/run-current-head-readiness.ts");
    expect(source).not.toContain('id: "integration_tests"');
    expect(source).not.toContain('id: "quality_gate_persistence"');
    expect(source).toContain("must only");
    expect(source).toContain("disposable test database");
    expect(source).toContain("non-live");
  });
});
