#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const failures = [];
const assert = (condition, message) => { if (!condition) failures.push(message); };

const plannerPath = "server/lib/runtime/collective-phase-plan.ts";
assert(fs.existsSync(path.join(root, plannerPath)), "collective-phase-plan.ts is missing");
if (failures.length === 0) {
  const planner = read(plannerPath);
  const routes = read("server/routes.ts");
  const detection = read("server/lib/runtime/route-detection.ts");
  const governor = read("server/lib/runtime/execution-governor.ts");
  const decision = read("server/lib/runtime/decision-route-authority.ts");
  const inevitability = read("server/lib/runtime/inevitability-evaluator.ts");
  const inevitableMode = read("server/lib/runtime/inevitable-decision-mode.ts");
  const executionPlan = read("server/lib/runtime/session-execution-plan.ts");
  const routeFamilies = read("server/lib/runtime/route-families.ts");
  const deepShield = read("server/lib/runtime/deep-shield.ts");
  const ethics = read("server/lib/runtime/ethics-phase-graph.ts");
  const featureFlags = read("server/lib/runtime/feature-flags.ts");
  const phaseController = read("server/lib/runtime/phase-controller.ts");
  const synthesis = read("server/lib/runtime/final-answer-synthesizer.ts");

  assert(planner.includes("COLLECTIVE_REQUIRED_BASE_PHASES"), "required collective base missing");
  assert(planner.includes("isRequiredPhase"), "canonical required-phase registry is not used");
  assert(planner.includes("isStrictAtomicAnswer"), "strict express gate missing");
  assert(planner.includes("isProtectedCategory"), "protected-category express guard missing");
  assert(planner.includes("\"not_material\""), "explicit phase-omission rationale missing");
  assert(detection.includes("buildCollectivePhasePlan"), "route detection does not use collective planner");
  assert(detection.includes("const filteredTail = remainingTail"), "route adaptation can still remove selected phases");
  assert(routes.includes("Advisory LLM disagreed with deterministic output contract"), "LLM route classifier is not explicitly advisory");
  assert(!/_lockedRouteFamily\s*=\s*_llmFamily/.test(routes), "LLM classifier can overwrite the deterministic output contract");
  assert(routes.includes("User requested EXPRESS presentation, but the prompt was not strictly atomic"), "user express mode can still force cognition shedding");
  assert(routes.includes("collectivePlanApplied: _collectivePlan?.isExpress !== true"), "sealed execution plan lacks collective marker");
  assert(decision.includes("FORBIDDEN_FAMILIES_FOR_DECISION: Set<PhaseFamily> = new Set()"), "decision route still forbids phase families");
  assert(decision.includes("originalRouteDiscarded: false") || inevitability.includes("originalRouteDiscarded: false"), "route preservation telemetry missing");
  assert(inevitability.includes("INEVITABILITY_FORBIDDEN_FAMILIES: Set<PhaseFamily> = new Set()"), "inevitability still forbids families");
  assert(inevitability.includes("skippedPhaseIds: []"), "inevitability still records skipped material phases");
  for (const fn of [
    "shouldSkipGoalValidation",
    "shouldSkipEcpe",
    "shouldSkipEcpeIntake",
    "shouldSkipSpineExtraction",
    "shouldSkipRouteAdaptation",
    "shouldSkipInvariantStructure",
    "shouldSkipPreExecutionTransforms",
    "shouldEnforceForbiddenFamilies",
  ]) {
    const rx = new RegExp(`export function ${fn}[^]*?return false;`);
    assert(rx.test(inevitableMode), `${fn} is still a cognition bypass`);
  }
  assert(!routes.includes("originalRouteDiscarded: true"), "routes.ts still persists originalRouteDiscarded=true");
  assert(!/hardExcludedPhaseCategories:\s*\[\s*["']/.test(routeFamilies), "route family still hard-excludes phase categories");
  assert(deepShield.includes("PACKAGING_PHASE_SUPPRESSED_FOR_ETHICS: string[] = []"), "ethics still suppresses packaging phases by route label");
  assert(ethics.includes("ETHICS_HARD_EXCLUDED_PHASE_CATEGORIES = new Set<string>()"), "ethics graph still hard-excludes categories");
  assert(/get additiveCapabilityCompositionV1\(\): boolean \{\s*return true;/s.test(featureFlags), "collective composition remains kill-switchable");
  assert(/const eligibility:[^=]+= collectivePlanApplied\s*\? \"required\"/s.test(executionPlan), "collective-selected phases are not sealed required");
  assert(executionPlan.includes("if (collectivePlanApplied)"), "aggregate budget can still shed collective phases");
  assert(governor.includes("second-pass route skip suppressed"), "governor can still prune planner-selected phases");
  assert(phaseController.includes("collective_route_budget_expanded"), "newly material phases can still be rejected by nominal budget");
  assert(synthesis.includes("COLLECTIVE COGNITION CONTRACT"), "synthesis does not reconcile all phase perspectives");
}

if (failures.length > 0) {
  console.error("COLLECTIVE ROUTING CONTRACT: FAIL");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log("COLLECTIVE ROUTING CONTRACT: PASS");
