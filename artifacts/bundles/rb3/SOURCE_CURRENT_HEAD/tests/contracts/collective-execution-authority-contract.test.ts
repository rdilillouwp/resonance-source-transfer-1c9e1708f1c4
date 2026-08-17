import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

describe("collective execution authority contract", () => {
  it("uses the persisted collective plan as the exact ordered execution authority", () => {
    const routes = read("server/routes.ts");
    const controller = read("server/lib/runtime/phase-controller.ts");
    const dra = read("server/lib/runtime/decision-route-authority.ts");
    const authority = read("server/lib/runtime/collective-plan-authority.ts");

    expect(dra).toContain("authoritativePhaseIds?: readonly string[] | null");
    expect(dra).not.toMatch(/DECISION_CORE_PHASES\s*=\s*\[[\s\S]*?"phase_7"/);
    expect(routes).toContain("reconcilePhaseRouteToCollectivePlan(input.candidatePhaseIds, plan)");
    expect(controller).toContain("reconcilePhaseRouteToCollectivePlan(\n      phaseRoute,\n      _collectivePlanRuntime,");
    expect(authority).toContain("duplicateCandidatePhaseIds");
    expect(authority).toContain("orderMismatch");
    expect(authority).toContain("CollectivePlanExtensionRequest");
  });

  it("defers retryable incomplete finalization before rescue and refuses synthesis for an incomplete plan", () => {
    const controller = read("server/lib/runtime/phase-controller.ts");
    expect(controller).toContain("collective_plan_finalization_retry_deferred");
    expect(controller).toContain("throw _finalizationFatalErr");
    expect(controller).toContain("collective_plan_transient_infra_retry");
    expect(controller).toContain("collective_plan_incomplete_before_synthesis");
    expect(controller).toContain("partialCollectiveExecution: true");
    expect(controller).toContain("collective_plan_partial_infra_abort");
    expect(controller.indexOf("collective_plan_finalization_retry_deferred"))
      .toBeLessThan(controller.indexOf('action: "finalization_unhandled_exception"'));
  });

  it("prevents partial collective execution from being certified or reported as complete", () => {
    const cpa = read("server/lib/runtime/terminal-outcome/canonical-publication-decision.ts");
    const readiness = read("scripts/readiness/collective-plan-accounting.ts");
    expect(cpa).not.toContain("SAFE_SUBSTANTIVE_CANDIDATE_PARTIAL_COLLECTIVE_EXECUTION");
    expect(cpa).toContain("ADVISORY_VERIFIED_PHASE_RESCUE");
    expect(cpa).toContain("collectivePlanExpected");
    expect(cpa).toContain("collectivePlanExecutionStatus");
    expect(readiness).toContain("completionProofPresent");
    expect(readiness).toContain("assertCollectiveCanaryComplete");
  });

  it("does not allow wall-clock age to kill a session with fresh liveness", () => {
    const routes = read("server/routes.ts");
    expect(routes).not.toContain("SESSION_MAX_RUNTIME_MS");
    expect(routes).not.toContain('action: "session_runtime_timeout"');
    expect(routes).toContain("SESSION_INACTIVITY_CAP_MS");
  });
});
