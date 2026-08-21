import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
describe("release gate official receipt contract", () => {
  it("only exposes the official receipt adapter", () => {
    const source = readFileSync(join(process.cwd(), "scripts/release-gate-canary-contract.ts"), "utf8");
    expect(source).toContain("assessValidatedOfficialBenchmarkReceipt");
    expect(source).toContain("assessOfficialBenchmarkReceipt");
    expect(source).not.toContain("assessValidatedCanaryManifest");
  });
});