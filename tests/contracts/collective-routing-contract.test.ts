import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

describe("collective cognition routing contract", () => {
  const planner = read("server/lib/runtime/collective-phase-plan.ts");
  const routes = read("server/routes.ts");
  const detection = read("server/lib/runtime/route-detection.ts");
  const governor = read("server/lib/runtime/execution-governor.ts");
  const decision = read("server/lib/runtime/decision-route-authority.ts");
  const inevitability = read("server/lib/runtime/inevitability-evaluator.ts");
  const inevitableMode = read("server/lib/runtime/inevitable-decision-mode.ts");
  const executionPlan = read("server/lib/runtime/session-execution-plan.ts");
  const controller = read("server/lib/runtime/phase-controller.ts");
  const dependencyMap = read("server/lib/runtime/phase-dependency-map.ts");
  const synthesis = read("server/lib/runtime/final-answer-synthesizer.ts");
  const featureFlags = read("server/lib/runtime/feature-flags.ts");
  const routeFamilies = read("server/lib/runtime/route-families.ts");
  const ethics = read("server/lib/runtime/ethics-phase-graph.ts");

  it("has one deterministic material-value planner with strict express gating", () => {
    expect(planner).toContain("COLLECTIVE_REQUIRED_BASE_PHASES");
    expect(planner).toContain("isRequiredPhase");
    expect(planner).toContain("isLowDepthCandidate");
    expect(planner).toContain("isStrictAtomicAnswer");
    expect(planner).toContain("isLowDepthCandidate");
    expect(planner).toContain("isProtectedCategory");
    expect(detection).toContain("buildCollectivePhasePlan");
    expect(routes).toContain("collectivePhasePlan");
  });

  it("keeps the LLM route classifier advisory", () => {
    expect(routes).toContain("Advisory LLM disagreed with deterministic output contract");
    expect(routes).not.toMatch(/_lockedRouteFamily\s*=\s*_llmFamily/);
  });

  it("treats each seal as one additive revision instead of a session-long route lock", () => {
    expect(planner).toContain("discoverRuntimeMateriality");
    expect(detection).toContain("A seal proves one exact revision");
    expect(detection).not.toContain("sealed collective plan unchanged");
    expect(detection).not.toContain("_lockedFamilyExclusions");
    expect(executionPlan).toContain("resealExecutionPlanForRouteExtension");
    expect(controller).toContain("executionPlan: nextExecutionPlan");
    expect(controller).toContain("_rebuildPendingSchedulerFrontier()");
    expect(controller).toContain("required_execution_plan_missing_invalid_or_stale");
    expect(controller).toContain("isPreSynthesisSchedulerBoundary");
    expect(controller).toContain("_finalizeAdaptive.collectivePlanRequired !== true");
    expect(dependencyMap).toContain("rebuildPendingPhaseGroups");
  });

  it("allows additive specialists but no route-family hard exclusions", () => {
    expect(decision).toContain("FORBIDDEN_FAMILIES_FOR_DECISION: Set<PhaseFamily> = new Set()");
    expect(routeFamilies).not.toMatch(/hardExcludedPhaseCategories:\s*\[\s*["']/);
    expect(ethics).toContain("ETHICS_HARD_EXCLUDED_PHASE_CATEGORIES = new Set<string>()");
    expect(featureFlags).toMatch(/get additiveCapabilityCompositionV1\(\): boolean \{\s*return true;/s);
  });

  it("never lets adaptation or inevitable mode remove the material route", () => {
    expect(detection).toContain("do not apply it to execution");
    expect(detection).toContain("const filteredTail = remainingTail");
    expect(inevitability).toContain("originalRouteDiscarded: false");
    expect(inevitability).toContain("skippedPhaseIds: []");
    expect(inevitableMode).toMatch(/shouldSkipRouteAdaptation[^]*?return false;/);
    expect(inevitableMode).toMatch(/shouldSkipSpineExtraction[^]*?return false;/);
    expect(inevitableMode).toMatch(/shouldEnforceForbiddenFamilies[^]*?return false;/);
    expect(routes).not.toContain("originalRouteDiscarded: true");
  });

  it("makes every collective-selected phase required and immune to aggregate budget shedding", () => {
    expect(executionPlan).toContain("collectivePlanApplied");
    expect(executionPlan).toContain("collectivePlanApplied ? \"required\"");
    expect(executionPlan).toContain("if (collectivePlanApplied)");
    expect(routes).toContain("collectivePlanApplied: _collectivePlan?.isExpress !== true");
  });

  it("suppresses governor second-pass pruning and synthesizes every completed perspective", () => {
    expect(governor).toContain("second-pass route skip suppressed");
    expect(synthesis).toContain("COLLECTIVE COGNITION CONTRACT");
    expect(synthesis).toContain("does NOT authorize you to discard any completed phase perspective");
  });
});
