import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const workflowConfig = readFileSync(resolve(process.cwd(), ".replit"), "utf8");

function workflowCommand(name: string): string {
  const start = workflowConfig.indexOf(`name = "${name}"`);
  expect(start).toBeGreaterThanOrEqual(0);
  const next = workflowConfig.indexOf("[[workflows.workflow]]", start + 1);
  return workflowConfig.slice(start, next === -1 ? undefined : next);
}

describe("development canary workflow", () => {
  it("runs current-head non-live readiness before one source-pinned canary", () => {
    const command = workflowCommand("benchmark-dev-collection");

    expect(command).toContain("HEAD=$(git rev-parse HEAD)");
    expect(command).toContain("RESONANCE_EXPECTED_HEAD=$HEAD");
    expect(command).toContain("run-current-head-readiness.ts --skip-live &&");
    expect(command).toContain("collect-control-pairs.ts");
    expect(command).toContain("--canary-only");
    expect(command).toContain("--expected-git-head $HEAD");
    expect(command).toContain("--expected-deployed-commit $HEAD");
    expect(command).toContain("--invite-codes $BENCHMARK_INVITE_CODES");
    expect(command).not.toContain("readiness:pilot");
    expect(command).not.toContain("run-official-control-benchmark.ts");
  });

  it("keeps standalone current-head readiness non-live and removes the pilot workflow", () => {
    const command = workflowCommand("current-head-readiness");

    expect(command).toContain("HEAD=$(git rev-parse HEAD)");
    expect(command).toContain("RESONANCE_EXPECTED_HEAD=$HEAD");
    expect(command).toContain("run-current-head-readiness.ts --skip-live");
    expect(workflowConfig).not.toContain('name = "benchmark-pilot"');
    expect(workflowConfig).not.toContain("readiness:pilot");
  });
});