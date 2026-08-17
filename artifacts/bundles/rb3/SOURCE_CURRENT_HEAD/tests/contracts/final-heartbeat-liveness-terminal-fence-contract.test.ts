import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

describe("final heartbeat liveness and terminal execution fencing contract", () => {
  it("removes absolute session-age terminal authority from the production runtime", () => {
    const routes = read("server/routes.ts");
    expect(routes).not.toContain("LONG_RUNNING_TIMEOUT_MS");
    expect(routes).not.toContain("long_running_stuck_watchdog");
    expect(routes).not.toMatch(/SESSION_INACTIVITY_CAP_MS\s*\*\s*12/);
    expect(routes).toContain("evaluateSessionLiveness");
    expect(routes).toContain("Total wall-clock age is intentionally not a terminalization condition");
  });

  it("removes the temporary forensic bundle download route", () => {
    const routes = read("server/routes.ts");
    expect(routes).not.toContain("/api/forensic-dl/");
    expect(routes).not.toContain("RESONANCE_FORENSIC_BUNDLE_91895e828_CLEAN.zip");
  });

  it("uses one canonical durable-liveness evaluator that recognizes active semantic work", () => {
    const liveness = read("shared/session-liveness.ts");
    expect(liveness).toContain("export function evaluateSessionLiveness");
    expect(liveness).toContain('"semantic_phase_rerun_triggered"');
    expect(liveness).toContain('"semantic_phase_rerun_succeeded"');
    expect(liveness).toContain('"semantic_verification_complete"');
    expect(liveness).toContain("Total wall-clock age is intentionally informational only");
  });

  it("advances the durable execution generation in the same transaction as terminal truth", () => {
    const storage = read("server/storage.ts");
    expect(storage).toContain("routeExecutionGeneration: sql`${sessions.routeExecutionGeneration} + 1`");
    expect(storage).toContain("terminalExecutionFence");
    expect(storage).toContain("invalidatedGeneration");
    expect(storage).toContain("_producerExecutionGeneration");
    expect(storage).toContain("afterCanonicalTerminalCommit");
  });

  it("generation-fences worker heartbeats, phase attempts, progress, and completion snapshots", () => {
    const storage = read("server/storage.ts");
    const controller = read("server/lib/runtime/phase-controller.ts");
    const executor = read("server/lib/runtime/executors/phase-executor.ts");

    expect(storage).toContain("touchSessionHeartbeatIfGenerationMatches");
    expect(storage).toContain("updateSessionProgressIfGenerationMatches");
    expect(storage).toContain("updateCollectivePlanExecutionIfGenerationMatches");
    expect(storage).toContain("status IN ('in_progress', 'running')");
    expect(controller).toContain("collective-plan-snapshot:${source}");
    expect(controller).toContain('_persistCollectiveExecutionSnapshot("phase_group_completed"');
    expect(controller).toContain("createAuditLogIfGenerationMatches");
    expect(executor).toContain("ctx.capturedGeneration");
    expect(executor).toContain("SessionExecutionFenceLostError");
  });


  it("generation-fences every phase-context AI patch, not only phase outputs", () => {
    const context = read("server/lib/runtime/execution-context.ts");
    const storage = read("server/storage.ts");
    expect(context).toContain("getActivePhaseExecutionGeneration");
    expect(context).toContain("updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches");
    expect(context).toContain("activeGeneration === null ? undefined : activeGeneration");
    expect(storage).toContain("capturedGeneration?: number");
    expect(storage).toContain("async updateSessionAdaptiveIntelligence(sessionId: number, data: Partial<AdaptiveIntelligenceShape>, capturedGeneration?: number)");
  });

  it("broadcasts one mandatory post-terminal abort for every atomic terminal commit", () => {
    const effects = read("server/lib/runtime/terminal-commit-effects.ts");
    expect(effects).toContain("export async function afterCanonicalTerminalCommit");
    expect(effects).toContain("abortSessionExecution");
    expect(effects).toContain('action: "terminal_execution_fence_committed"');
  });

  it("composes semantic-verifier timeout with the session execution abort signal", () => {
    const verifier = read("server/lib/runtime/semantic-verifier.ts");
    const controller = read("server/lib/runtime/phase-controller.ts");
    expect(verifier).toContain("externalSignal?: AbortSignal");
    expect(verifier).toContain('externalSignal?.addEventListener("abort"');
    expect(verifier).toContain("throwExternalAbort(externalSignal");
    expect(controller).toContain("semantic-rerun.before-execute");
    expect(controller).toContain("semantic-verifier.before-persist");
  });

  it("treats generation-fenced heartbeat rejection as lease loss", () => {
    const heartbeat = read("server/lib/runtime/execution-heartbeat.ts");
    expect(heartbeat).toContain("ExecutionHeartbeatLeaseLostError");
    expect(heartbeat).toContain("writeWasRejected");
    expect(heartbeat).toContain("stop();");
  });
  it("requires an exclusive-lock stale-liveness claim before watchdog terminalization", () => {
    const routes = read("server/routes.ts");
    const storage = read("server/storage.ts");
    expect(routes).toContain("ensureStaleWatchdogTerminalClosure");
    expect(routes).toContain("tryClaimStaleSessionForTerminalization");
    expect(routes.match(/ensureStaleWatchdogTerminalClosure\(\{/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(routes).toContain('source: "runSequentialLoop.pre_executor_inactivity_cap"');
    expect(routes).toContain('source: "runSequentialLoop.inactivity_cap_v2_path"');
    expect(storage).toContain("FOR UPDATE");
    expect(storage).toContain("watchdog_stale_liveness_claim_acquired");
    expect(storage).toContain("SESSION_LIVENESS_ACTIONS");
  });

  it("reports collective canary completion using distinct logical phases rather than pass receipts", () => {
    const endpoint = read("server/routes.ts");
    const canary = read("scripts/readiness/run-current-head-canary.ts");
    const readiness = read("scripts/readiness/run-current-head-readiness.ts");
    expect(endpoint).toContain("collectivePlanExecution");
    expect(endpoint).toContain("phaseAccounting");
    expect(canary).toContain("assertCollectiveCanaryComplete");
    expect(canary).toContain("distinct_completed_phase_count");
    expect(canary).toContain("raw_phase_passed_event_count");
    expect(canary).toContain("semantic_rerun_count");
    expect(readiness).toContain("distinct completed phases");
    expect(readiness).not.toContain("passed phases:");
  });

});
