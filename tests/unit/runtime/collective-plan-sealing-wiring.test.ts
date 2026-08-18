import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const routesSource = readFileSync(join(process.cwd(), "server/routes.ts"), "utf8");
const controllerSource = readFileSync(join(process.cwd(), "server/lib/runtime/phase-controller.ts"), "utf8");
const authoritySource = readFileSync(join(process.cwd(), "server/lib/runtime/collective-plan-authority.ts"), "utf8");

describe("collective plan sealing and cognitive isolation wiring", () => {
  it("persists plan, plan ID, seal, and initial accounting in the creation transaction", () => {
    expect(routesSource).toContain("adaptiveIntelligence: _initialAdaptiveIntelligence");
    expect(routesSource).toContain("collectivePhasePlan: _collectivePlan");
    expect(routesSource).toContain("collectivePlanId: _collectivePlanSeal.planId");
    expect(routesSource).toContain("collectivePlanSeal: _collectivePlanSeal");
    expect(routesSource).toContain("collectivePlanRequired: true");
    expect(routesSource).toContain("collectivePlanExecution: _initialCollectivePlanExecution");
    expect(routesSource).toContain("collectivePlanExecutionStatus: _initialCollectivePlanExecution.status");
    expect(routesSource).not.toContain("collectivePhasePlan: (detected as { collectivePhasePlan?: unknown }).collectivePhasePlan ?? null");
  });

  it("verifies exact plan authority before phase execution", () => {
    expect(controllerSource).toContain("collective_plan_preexecution_blocked");
    expect(controllerSource).toContain("verifyCollectivePlanSeal(_collectivePlanRuntime, _collectivePlanSeal)");
    expect(controllerSource).toContain("_suppliedRouteReconciliation = reconcilePhaseRouteToCollectivePlan");
    expect(controllerSource).toContain("_persistedRouteReconciliation = reconcilePhaseRouteToCollectivePlan");
    expect(controllerSource).toContain("required_execution_plan_missing_invalid_or_stale");
    expect(controllerSource).toContain("validateExecutionPlanHash(_executionPlanRuntime)");
    expect(controllerSource).toContain("collective_plan_id_mismatch");
    expect(controllerSource).toContain("requires a sealed collective plan, but none was persisted");
  });

  it("fails durable setup when the required initial execution plan is not persisted", () => {
    expect(routesSource).toContain("_requiredExecutionPlanReady = true");
    expect(routesSource).toContain("if (!_requiredExecutionPlanReady)");
    expect(routesSource).toContain('"required_execution_plan_initialization_failed"');
    expect(routesSource).toContain("await closeDurableSetupFailure(");
    expect(routesSource).not.toContain("execution plan build failed (non-fatal)");
  });

  it("re-seals explicit runtime materiality extensions", () => {
    expect(controllerSource).toContain("createCollectivePlanSeal(");
    expect(controllerSource).toContain('"runtime_materiality_extension"');
    expect(controllerSource).toContain("collectivePlanId: nextSeal.planId");
    expect(controllerSource).toContain("collectivePlanSeal: nextSeal");
    expect(controllerSource).toContain("resealExecutionPlanForRouteExtension");
    expect(controllerSource).toContain("executionPlan: nextExecutionPlan");
    expect(controllerSource).toContain("_rebuildPendingSchedulerFrontier()");
    expect(controllerSource).toContain("runSessionToCompletionInner_dual_seal_recovery");
    expect(controllerSource).toContain("updateSessionPhaseRouteIfGenerationMatches");
    expect(controllerSource).toContain("phase-route-revision:${source}");
    expect(controllerSource).toContain("isPreSynthesisSchedulerBoundary");
    expect(controllerSource).toContain("_disposedClosingPhaseId");
    expect(controllerSource).toContain("_closingPhaseIds.has(_r.phaseId)");
    expect(controllerSource).toContain("collectivePlanApplied: !nextPlan.isExpress");
    expect(controllerSource).not.toContain("groups.push([_newPid])");
  });

  it("runs cognitive modeling under one session-level owner", () => {
    expect(controllerSource).toContain("acquireCognitiveModelingSingleflight(sessionId)");
    expect(controllerSource).toContain('action: "cognitive_modeling_singleflight_joined"');
    expect(controllerSource).toContain("await _cognitiveLease.wait()");
  });

  it("repairs a stale route projection only behind matching collective and execution-plan proofs", () => {
    expect(controllerSource).toContain("if (_collectivePlanRequired && !_executionPlanValid)");
    expect(controllerSource).toContain("_executionPlanRouteMatches");
    expect(controllerSource).toContain("runSessionToCompletionInner_dual_seal_recovery");
    expect(controllerSource).toContain("if (!_persistedRouteReconciliation.exactMatch)");
    expect(controllerSource).toContain('await _writePhaseRouteForGeneration(phaseRoute, "dual_seal_projection_recovery")');
  });


  it("invalidates the AsyncLocalStorage session snapshot before durable plan/cognitive rereads", () => {
    expect(controllerSource).toContain("invalidatePhaseSnapshot(sessionId)");
    expect(controllerSource).toContain('const _sessionAtLoopStart = await _readExecutionSession("phase_loop_start")');
    expect(controllerSource).toContain("const _cognitiveOwnerSession = await getCachedSession(sessionId)");
    expect(controllerSource).toContain("const latestAIAfterCog = (await getCachedSession(sessionId))?.adaptiveIntelligence");
  });

  it("records one cognitive timeout event and continues the sealed plan", () => {
    const timeoutActionCount = (controllerSource.match(/logSessionEvent\(sessionId, "cognitive_modeling_timed_out"/g) ?? []).length;
    expect(timeoutActionCount).toBe(1);
    expect(controllerSource).not.toContain('logSessionEvent(sessionId, "phase_timeout"');
    expect(controllerSource).toContain("executionContinues: true");
    expect(controllerSource).toContain('if (cogToken.winner === "timeout")');
    expect(controllerSource).toContain("cognitiveAbortController.abort(_cognitiveTimeoutError)");
    expect(controllerSource).toContain('_cognitiveTimeoutError.name = "AbortError"');
    expect(controllerSource).toContain("!sessionAI.collectivePlanId");
    expect(controllerSource).toContain("!sessionAI.collectivePhasePlan");
  });


  it("threads the cognitive timeout abort signal through every provider-bearing substage", () => {
    expect(controllerSource).toContain("buildProblemModel(userInput, cognitiveAbortController.signal)");
    expect(controllerSource).toContain("generateHypotheses(userInput, problemModel, cognitiveRouting.maxHypotheses, cognitiveAbortController.signal)");
    expect(controllerSource).toContain("runAdversarialChallenge(userInput, problemModel, hypothesisResult, cognitiveAbortController.signal)");
    expect(controllerSource).toContain("generateConsequenceSimulation(userInput, problemModel, hypothesisResult, metaConclusionText, cognitiveAbortController.signal)");
    expect(controllerSource).toContain("verifyClaimsAgainstSources(rawRegistry, sessionId, cognitiveAbortController.signal)");
  });

  it("does not silently normalize duplicate phase membership", () => {
    expect(authoritySource).toContain("contains duplicate phase ID(s)");
    expect(authoritySource).toContain("phaseIdsSha256 mismatch");
    expect(authoritySource).toContain("planId mismatch");
  });
});
