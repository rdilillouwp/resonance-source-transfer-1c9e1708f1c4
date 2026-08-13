import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const phaseController = fs.readFileSync(
  path.join(root, "server/lib/runtime/phase-controller.ts"),
  "utf8",
);
const routes = fs.readFileSync(path.join(root, "server/routes.ts"), "utf8");

describe("pre-phase liveness contract", () => {
  it("runs the group heartbeat and guard before parallel phase dispatch", () => {
    const heartbeat = phaseController.indexOf("await opts.onGroupHeartbeat(_effectiveGroup, _effectiveGroupStart)");
    const guard = phaseController.indexOf("if (opts.prePhaseGuard)", heartbeat);
    const parallelDispatch = phaseController.indexOf("if (useParallel)", guard);
    const advanceParallel = phaseController.indexOf("return runOneParallel", parallelDispatch);

    expect(heartbeat).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(heartbeat);
    expect(parallelDispatch).toBeGreaterThan(guard);
    expect(advanceParallel).toBeGreaterThan(parallelDispatch);
  });

  it("starts the durable execution heartbeat in the canonical wrapper", () => {
    const wrapper = phaseController.indexOf("export async function runSessionToCompletion(");
    const heartbeat = phaseController.indexOf("startExecutionHeartbeat(", wrapper);
    const inner = phaseController.indexOf("runSessionToCompletionInner(", heartbeat);

    expect(wrapper).toBeGreaterThan(-1);
    expect(heartbeat).toBeGreaterThan(wrapper);
    expect(inner).toBeGreaterThan(heartbeat);
  });

  it("uses the shared 30s heartbeat cadence for active phase liveness", () => {
    expect(phaseController).toContain(
      "const HEARTBEAT_INTERVAL_MS = EXECUTION_HEARTBEAT_INTERVAL_MS",
    );
  });

  it("marks the public execution pipeline started before invoking the canonical engine", () => {
    const marker = routes.indexOf("executionPipelinePhaseStarted = true;\n            const _execResult = await _runExec(");
    expect(marker).toBeGreaterThan(-1);
  });
});
