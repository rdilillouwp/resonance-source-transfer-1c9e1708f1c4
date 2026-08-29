import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../..");

describe("no-phase-progress watchdog wiring", () => {
  it("requires both a fresh liveness lease and a durable phase attempt before preserving phase 0", () => {
    const source = fs.readFileSync(path.join(REPO_ROOT, "server/routes.ts"), "utf8");
    const branchStart = source.indexOf("// (C) in_progress, phase=0, with no real phase worker");
    const branchEnd = source.indexOf("// Total wall-clock age is intentionally not a terminalization condition.", branchStart);

    expect(branchStart).toBeGreaterThanOrEqual(0);
    expect(branchEnd).toBeGreaterThan(branchStart);

    const branch = source.slice(branchStart, branchEnd);
    expect(branch).toContain("storage.getPhaseExecutions(s.id)");
    expect(branch).toContain("shouldRecoverNoPhaseProgress({");
    expect(branch).toContain("hasFreshLiveness: !_livenessC.shouldTerminate");
    expect(branch).toContain("hasDurablePhaseAttempt: _hasDurablePhaseAttempt");
    expect(branch).toContain("ensureNoPhaseProgressWatchdogTerminalClosure({");
    expect(source).toContain("tryClaimNoPhaseProgressSessionForTerminalization");
  });
});