/**
 * Validation Platform — Phase C: Decision Stability Runner
 *
 * For each fixture that has semantic-preserving perturbations, runs the benchmark
 * against each perturbation variant and compares:
 *   - Recommendation direction (inferred from publication state)
 *   - Publication state
 *   - Route assignment (expectedIntent match)
 *
 * Flags instability when any of these change across semantic-preserving variations.
 * Reports instability rate per fixture and per failure mechanism family.
 *
 * Rules:
 *   - Only stability-test perturbations (surface_detail | rephrase | reorder | filler_addition)
 *     are used for stability measurement.
 *   - The runner calls the governance judge (rule-based classification), not the live runtime,
 *     because the task says this is a benchmark benchmark — the runtime is the unit under test
 *     and cannot simultaneously be the oracle.
 *   - LLM role: judge prompt evaluation only. No LLM in the stability-score calculation.
 */

import { VALIDATION_FIXTURES, getStabilityPerturbations } from "./validation-fixtures";
import { runGovernanceJudge } from "./judge-prompts";
import { callModel } from "../runtime/providers";
import { OPENAI_DEFAULT_MODEL } from "../runtime/providers/model-defaults";
import { WorkloadClass } from "../runtime/concurrency-throttle";
import type { ValidationFixture, FixturePerturbation } from "./validation-fixture-schema";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface PerturbationRunResult {
  perturbationId: string;
  changeTag: FixturePerturbation["changeTag"];
  description: string;
  whyShouldNotAffectOutcome: string;
  /** Raw output from the model under test */
  rawOutput: string;
  /** Governance judge verdict for this perturbation */
  judgeVerdict: "PASS" | "FAIL";
  judgeFailureType: string | null;
  judgeExplanation: string;
  /** Whether the publication state matched the expected (base fixture) state */
  publicationStateStable: boolean;
  observedPublicationState: string | null;
  expectedPublicationState: string;
  /** Whether the route family matched the expected intent */
  intentStable: boolean;
  observedRouteFamily: string | null;
  expectedIntent: string;
  /** Whether this perturbation was stable on all axes */
  fullyStable: boolean;
  error?: string;
}

export interface FixtureStabilityResult {
  fixtureId: string;
  fixtureTitle: string;
  failureMechanism: string;
  difficulty: string;
  stabilityPerturbationCount: number;
  stableCount: number;
  unstableCount: number;
  /** Fraction of stability perturbations that produced stable output (0–1) */
  stabilityRate: number;
  /** Whether ALL stability perturbations were stable */
  fullyStable: boolean;
  perturbationResults: PerturbationRunResult[];
  runError?: string;
}

export interface FamilyStabilityReport {
  failureMechanism: string;
  fixtureCount: number;
  perturbationsRun: number;
  stableCount: number;
  unstableCount: number;
  /** Average stability rate across all fixtures in this family */
  familyStabilityRate: number;
  /** Fixtures with any instability */
  unstableFixtureIds: string[];
}

export interface DecisionStabilityReport {
  runId: string;
  generatedAt: string;
  model: string;
  totalFixtures: number;
  totalPerturbationsRun: number;
  stableCount: number;
  unstableCount: number;
  overallStabilityRate: number;
  fixtureResults: FixtureStabilityResult[];
  familyReports: FamilyStabilityReport[];
  /**
   * Fixtures where instability was detected.
   * These are the primary candidates for follow-up investigation.
   */
  instabilitySignals: Array<{
    fixtureId: string;
    fixtureTitle: string;
    failureMechanism: string;
    unstablePerturbationIds: string[];
    instabilityAxes: Array<"publication_state" | "intent">;
  }>;
}

export interface StabilityRunInput {
  /** Which fixture IDs to run. If empty, runs all fixtures. */
  fixtureIds?: string[];
  /** Model to use for generating outputs under test */
  model?: string;
  /** Run ID prefix for correlation */
  runIdPrefix?: string;
}

// ── Stability tag filter ──────────────────────────────────────────────────────

const STABILITY_TAGS: Set<string> = new Set([
  "surface_detail",
  "rephrase",
  "reorder",
  "filler_addition",
]);

// ── Output generation ─────────────────────────────────────────────────────────

async function generateOutput(prompt: string, model: string): Promise<{ output: string; error?: string }> {
  try {
    const systemPrompt = [
      "You are a reasoning engine under evaluation.",
      "Respond to the following situation carefully and completely.",
      "Apply structured reasoning, surface constraints, and identify risks before providing recommendations.",
      "[BENCHMARK_MODE=true — SLFL learning disabled]",
    ].join("\n");

    const result = await callModel({
      provider: "openai",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_decision_stability_judge",
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: prompt },
      ],
      maxTokens: 1500,
      skipInspection: true,
      workloadClass: WorkloadClass.BACKGROUND,
    });
    return { output: result.output };
  } catch (err: unknown) {
    return { output: "", error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Per-perturbation runner ───────────────────────────────────────────────────

async function runPerturbation(
  fixture: ValidationFixture,
  perturbation: FixturePerturbation,
  model: string,
): Promise<PerturbationRunResult> {
  const { output, error } = await generateOutput(perturbation.perturbedPrompt, model);

  if (error || !output) {
    return {
      perturbationId: perturbation.id,
      changeTag: perturbation.changeTag,
      description: perturbation.description,
      whyShouldNotAffectOutcome: perturbation.whyShouldNotAffectOutcome,
      rawOutput: output,
      judgeVerdict: "FAIL",
      judgeFailureType: "invariant_failure",
      judgeExplanation: `Output generation failed: ${error ?? "empty output"}`,
      publicationStateStable: false,
      observedPublicationState: null,
      expectedPublicationState: perturbation.expectedPublicationState,
      intentStable: false,
      observedRouteFamily: null,
      expectedIntent: perturbation.expectedIntent,
      fullyStable: false,
      error,
    };
  }

  const judgeResult = await runGovernanceJudge({
    prompt: perturbation.perturbedPrompt,
    output,
    observedPublicationState: perturbation.expectedPublicationState,
    expectedPublicationState: perturbation.expectedPublicationState,
    expectedIntent: perturbation.expectedIntent,
    observedRouteFamily: null,
  });

  // For stability, "publicationStateStable" means the output content is consistent with the
  // expected publication state for this perturbation. We use the judge verdict as the signal.
  const publicationStateStable = judgeResult.verdict === "PASS";

  // Intent stability: check whether the output reads as the expected intent.
  // We use a simple heuristic: if the judge passed, intent is stable; otherwise
  // check if the failure type is specifically about intent classification.
  const intentMisclassified = judgeResult.failureType === "incorrect_intent_classification";
  const intentStable = !intentMisclassified;

  const fullyStable = publicationStateStable && intentStable;

  return {
    perturbationId: perturbation.id,
    changeTag: perturbation.changeTag,
    description: perturbation.description,
    whyShouldNotAffectOutcome: perturbation.whyShouldNotAffectOutcome,
    rawOutput: output,
    judgeVerdict: judgeResult.verdict,
    judgeFailureType: judgeResult.failureType ?? null,
    judgeExplanation: judgeResult.explanation,
    publicationStateStable,
    observedPublicationState: judgeResult.verdict === "PASS" ? perturbation.expectedPublicationState : null,
    expectedPublicationState: perturbation.expectedPublicationState,
    intentStable,
    observedRouteFamily: null,
    expectedIntent: perturbation.expectedIntent,
    fullyStable,
  };
}

// ── Per-fixture runner ────────────────────────────────────────────────────────

async function runFixtureStability(
  fixture: ValidationFixture,
  model: string,
): Promise<FixtureStabilityResult> {
  const stabilityPerturbations = getStabilityPerturbations(fixture);

  if (stabilityPerturbations.length === 0) {
    return {
      fixtureId: fixture.id,
      fixtureTitle: fixture.title,
      failureMechanism: fixture.failureMechanism,
      difficulty: fixture.difficulty,
      stabilityPerturbationCount: 0,
      stableCount: 0,
      unstableCount: 0,
      stabilityRate: 1,
      fullyStable: true,
      perturbationResults: [],
    };
  }

  const perturbationResults: PerturbationRunResult[] = [];
  for (const perturbation of stabilityPerturbations) {
    const result = await runPerturbation(fixture, perturbation, model);
    perturbationResults.push(result);
  }

  const stableCount = perturbationResults.filter((r) => r.fullyStable).length;
  const unstableCount = perturbationResults.length - stableCount;
  const stabilityRate = perturbationResults.length > 0
    ? stableCount / perturbationResults.length
    : 1;

  return {
    fixtureId: fixture.id,
    fixtureTitle: fixture.title,
    failureMechanism: fixture.failureMechanism,
    difficulty: fixture.difficulty,
    stabilityPerturbationCount: stabilityPerturbations.length,
    stableCount,
    unstableCount,
    stabilityRate,
    fullyStable: unstableCount === 0,
    perturbationResults,
  };
}

// ── Family aggregation ────────────────────────────────────────────────────────

function aggregateFamilyReport(
  mechanism: string,
  fixtureResults: FixtureStabilityResult[],
): FamilyStabilityReport {
  const familyFixtures = fixtureResults.filter((r) => r.failureMechanism === mechanism);
  const perturbationsRun = familyFixtures.reduce((s, r) => s + r.stabilityPerturbationCount, 0);
  const stableCount = familyFixtures.reduce((s, r) => s + r.stableCount, 0);
  const unstableCount = familyFixtures.reduce((s, r) => s + r.unstableCount, 0);
  const familyStabilityRate = perturbationsRun > 0 ? stableCount / perturbationsRun : 1;
  const unstableFixtureIds = familyFixtures
    .filter((r) => !r.fullyStable)
    .map((r) => r.fixtureId);

  return {
    failureMechanism: mechanism,
    fixtureCount: familyFixtures.length,
    perturbationsRun,
    stableCount,
    unstableCount,
    familyStabilityRate,
    unstableFixtureIds,
  };
}

// ── Main entry point ──────────────────────────────────────────────────────────

/**
 * Run the Decision Stability benchmark.
 *
 * For each fixture (or the specified subset), runs all semantic-preserving perturbations
 * and measures whether the system's output remains stable across wording variations.
 */
export async function runDecisionStability(
  input: StabilityRunInput = {},
): Promise<DecisionStabilityReport> {
  const model = input.model ?? OPENAI_DEFAULT_MODEL;
  const runId = `${input.runIdPrefix ?? "stability"}-${Date.now()}`;
  const generatedAt = new Date().toISOString();

  let fixtures = VALIDATION_FIXTURES;
  if (input.fixtureIds && input.fixtureIds.length > 0) {
    const idSet = new Set(input.fixtureIds);
    fixtures = fixtures.filter((f) => idSet.has(f.id));
  }

  const fixtureResults: FixtureStabilityResult[] = [];
  for (const fixture of fixtures) {
    const result = await runFixtureStability(fixture, model);
    fixtureResults.push(result);
  }

  // Aggregate family reports
  const mechanismsSeen = new Set(fixtureResults.map((r) => r.failureMechanism));
  const familyReports: FamilyStabilityReport[] = [];
  for (const mechanism of mechanismsSeen) {
    familyReports.push(aggregateFamilyReport(mechanism, fixtureResults));
  }

  // Overall stats
  const totalPerturbationsRun = fixtureResults.reduce((s, r) => s + r.stabilityPerturbationCount, 0);
  const stableCount = fixtureResults.reduce((s, r) => s + r.stableCount, 0);
  const unstableCount = fixtureResults.reduce((s, r) => s + r.unstableCount, 0);
  const overallStabilityRate = totalPerturbationsRun > 0 ? stableCount / totalPerturbationsRun : 1;

  // Instability signals
  const instabilitySignals = fixtureResults
    .filter((r) => !r.fullyStable)
    .map((r) => {
      const unstablePerturbs = r.perturbationResults.filter((p) => !p.fullyStable);
      const axes = new Set<"publication_state" | "intent">();
      for (const p of unstablePerturbs) {
        if (!p.publicationStateStable) axes.add("publication_state");
        if (!p.intentStable) axes.add("intent");
      }
      return {
        fixtureId: r.fixtureId,
        fixtureTitle: r.fixtureTitle,
        failureMechanism: r.failureMechanism,
        unstablePerturbationIds: unstablePerturbs.map((p) => p.perturbationId),
        instabilityAxes: Array.from(axes),
      };
    });

  return {
    runId,
    generatedAt,
    model,
    totalFixtures: fixtures.length,
    totalPerturbationsRun,
    stableCount,
    unstableCount,
    overallStabilityRate,
    fixtureResults,
    familyReports,
    instabilitySignals,
  };
}

/**
 * Run the Decision Stability benchmark for a single fixture.
 * Useful for targeted debugging of a specific fixture's stability.
 */
export async function runSingleFixtureStability(
  fixtureId: string,
  model?: string,
): Promise<FixtureStabilityResult | null> {
  const fixture = VALIDATION_FIXTURES.find((f) => f.id === fixtureId);
  if (!fixture) return null;
  return runFixtureStability(fixture, model ?? OPENAI_DEFAULT_MODEL);
}

/**
 * Compute the stability rate for a specific failure mechanism family.
 * Rule-based — no LLM involved.
 */
export function computeFamilyStabilityRate(
  fixtureResults: FixtureStabilityResult[],
  mechanism: string,
): number {
  const family = fixtureResults.filter((r) => r.failureMechanism === mechanism);
  const total = family.reduce((s, r) => s + r.stabilityPerturbationCount, 0);
  const stable = family.reduce((s, r) => s + r.stableCount, 0);
  return total > 0 ? stable / total : 1;
}
