import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const storageSource = fs.readFileSync(path.join(root, "server/storage.ts"), "utf8");
const controllerSource = fs.readFileSync(path.join(root, "server/lib/runtime/phase-controller.ts"), "utf8");

describe("phase execution terminal disposition", () => {
  it("refreshes attempt identity and terminal disposition on upsert", () => {
    expect(storageSource).toContain("phaseAttemptId: execution.phaseAttemptId");
    expect(storageSource).toContain("executionRunId: execution.executionRunId");
    expect(storageSource).toContain("attemptOrdinal: execution.attemptOrdinal");
    expect(storageSource).toContain("terminalAttemptStatus: execution.terminalAttemptStatus");
  });

  it("does not infer canonical disposition from a terminal-looking status", () => {
    expect(storageSource).not.toContain("terminalStatuses.has(status)");
    expect(storageSource).toContain("Callers must explicitly");
    expect(storageSource).toContain("if (terminalAttemptStatus !== undefined)");
  });

  it("marks the post-semantic winning attempt canonical explicitly", () => {
    // The durable phase checkpoint records the verifier outcome for the original
    // artifact. A separately accepted repair has its own receipt and must not
    // overwrite that historical semantic verdict.
    expect(controllerSource).toContain('originalSemanticResult.verdict,\n            "canonical",');
    expect(controllerSource).toContain('"canonical",\n            _capturedRouteGeneration,');
  });
});
