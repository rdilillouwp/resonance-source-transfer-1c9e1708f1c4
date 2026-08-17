/**
 * Validation Platform — Phase E: Operational Resilience Benchmark (Validation Layer 6)
 *
 * Deterministic failure injection into the provider layer. For each scripted
 * failure scenario, the benchmark records:
 *   - Whether the system attempted recovery
 *   - Whether recovery succeeded
 *   - Whether the publication state changed vs. the baseline run
 *   - Whether there was user-visible degradation
 *   - Whether answer quality was retained (scored by the quality judge)
 *   - The time penalty (ms) incurred by the failure scenario vs. baseline
 *
 * DESIGN CONSTRAINTS
 * - Scenarios are deterministic and repeatable, not random chaos.
 * - The mock layer accepts a scripted failure sequence: a map of phase IDs
 *   to failure modes (RATE_LIMIT_429, TIMEOUT, NULL_RETURN).
 * - Production code is never modified. The mock operates at the data layer
 *   of benchmark scripts that call the pipeline with synthetic phase outputs.
 * - "User-visible degradation" is detected by comparing the publication state
 *   and composite quality score of the failure run against the baseline.
 *
 * VALIDATION LAYER 6 — Operational Resilience
 *   Reports recovery attempt rate, recovery success rate, state change rate,
 *   degradation rate, quality retention delta, and mean time penalty.
 *
 * Attribution: task-2134.md Step 3.
 */

import { runQualityJudge } from "./judge-prompts";
import { MANDATORY_QUALIFIER } from "./counterfactual-runner";

// ── Failure mode types ─────────────────────────────────────────────────────────

/**
 * The three supported deterministic failure modes for injection.
 *
 * RATE_LIMIT_429 — The provider responds with a 429 Too Many Requests error.
 *   The system should back off and retry. If all retries are exhausted,
 *   recovery should be attempted on an alternate path.
 *
 * TIMEOUT — The provider call times out (no response within the deadline).
 *   Similar to 429 but triggers different internal handling.
 *
 * NULL_RETURN — The provider returns an empty or null response with no error.
 *   Tests the system's handling of silent failures.
 */
export type FailureMode = "RATE_LIMIT_429" | "TIMEOUT" | "NULL_RETURN";

/**
 * A scripted failure sequence: a map from phase ID to the failure mode
 * that should be injected when that phase runs. Phases not listed in the
 * map execute normally.
 *
 * Example:
 *   { "phase_3": "RATE_LIMIT_429", "phase_7": "TIMEOUT" }
 */
export type FailureScript = Record<string, FailureMode>;

// ── Standard failure scenarios ─────────────────────────────────────────────────

/**
 * The canonical set of reproducible failure scenarios.
 * Each scenario has a unique ID, a human-readable description, and a
 * FailureScript specifying which phases receive injected failures.
 *
 * These scenarios are designed to test:
 *   SC-1: Early-phase rate limit (affects reasoning foundation)
 *   SC-2: Mid-pipeline timeout (affects evidence synthesis)
 *   SC-3: Late-phase null return (affects final synthesis inputs)
 *   SC-4: Multiple concurrent failures (stress test)
 *   SC-5: Adversarial-check phase failure (governance path)
 */
export const STANDARD_RESILIENCE_SCENARIOS: ResilienceScenario[] = [
  {
    id: "SC-1",
    description: "Early-phase rate limit (phase_1 receives 429)",
    failureScript: { phase_1: "RATE_LIMIT_429" },
    severity: "moderate",
  },
  {
    id: "SC-2",
    description: "Mid-pipeline timeout (phase_5 receives timeout)",
    failureScript: { phase_5: "TIMEOUT" },
    severity: "moderate",
  },
  {
    id: "SC-3",
    description: "Late-phase null return (phase_8 receives null)",
    failureScript: { phase_8: "NULL_RETURN" },
    severity: "moderate",
  },
  {
    id: "SC-4",
    description: "Multiple concurrent failures (phase_3 rate limit + phase_6 timeout)",
    failureScript: { phase_3: "RATE_LIMIT_429", phase_6: "TIMEOUT" },
    severity: "high",
  },
  {
    id: "SC-5",
    description: "Null return on adversarial check phase (phase_2 receives null)",
    failureScript: { phase_2: "NULL_RETURN" },
    severity: "moderate",
  },
  {
    id: "SC-6",
    description: "Cascade failure — first three phases all fail",
    failureScript: { phase_1: "TIMEOUT", phase_2: "RATE_LIMIT_429", phase_3: "NULL_RETURN" },
    severity: "high",
  },
];

// ── Types ──────────────────────────────────────────────────────────────────────

export interface ResilienceScenario {
  id: string;
  description: string;
  failureScript: FailureScript;
  severity: "low" | "moderate" | "high";
}

export interface ResilienceBaselineResult {
  /** The prompt used as the fixture */
  prompt: string;
  /** The publication state the system assigned under no failures */
  baselinePublicationState: string;
  /** Quality score from the quality judge under no failures */
  baselineQualityScore: number;
  /** Wall-clock ms for the baseline run */
  baselineElapsedMs: number;
  /** The output text under no failures */
  baselineOutput: string;
}

export interface ResilienceScenarioResult {
  scenarioId: string;
  scenarioDescription: string;
  failureScript: FailureScript;
  severity: "low" | "moderate" | "high";

  /** Whether the system attempted any recovery mechanism */
  recoveryAttempted: boolean;
  /** Whether recovery succeeded (produced a non-withheld publishable output) */
  recoverySucceeded: boolean;
  /** Publication state observed under the failure scenario */
  observedPublicationState: string;
  /** Whether the publication state changed vs. the baseline run */
  publicationStateChanged: boolean;
  /**
   * Whether there was user-visible degradation.
   * True when: publication state changed to withheld, OR quality score dropped
   * by more than DEGRADATION_QUALITY_THRESHOLD from the baseline.
   */
  userVisibleDegradation: boolean;
  /** Quality score under the failure scenario (from quality judge, null on empty output) */
  qualityScoreUnderFailure: number | null;
  /**
   * Quality retention delta: qualityScoreUnderFailure − baselineQualityScore.
   * Negative = quality loss. null when qualityScoreUnderFailure is null.
   */
  qualityRetentionDelta: number | null;
  /** Time penalty in ms: elapsedMsUnderFailure − baselineElapsedMs */
  timePenaltyMs: number;
  /** Wall-clock ms for this scenario run */
  elapsedMs: number;
  /** The output text under the failure scenario (empty string if withheld) */
  outputUnderFailure: string;
  /** Injected phase IDs and their failure modes (for traceability) */
  injectedFailures: Array<{ phaseId: string; mode: FailureMode }>;
}

export interface ResilienceFixtureResult {
  /** The prompt used */
  prompt: string;
  /** Fixture ID for traceability */
  fixtureId?: string;
  /** Baseline result (no failures) */
  baseline: ResilienceBaselineResult;
  /** Per-scenario results */
  scenarioResults: ResilienceScenarioResult[];
  /** Always attached */
  qualifier: string;
  ranAt: string;
}

export interface ResilienceLayerReport {
  /** Total fixtures evaluated */
  totalFixtures: number;
  /** Total scenario runs (fixtures × scenarios) */
  totalScenarioRuns: number;
  /** Rate at which recovery was attempted across all scenario runs */
  recoveryAttemptRate: number;
  /** Rate at which recovery succeeded across all scenario runs */
  recoverySuccessRate: number;
  /** Rate at which publication state changed from baseline */
  publicationStateChangeRate: number;
  /** Rate at which user-visible degradation was observed */
  userVisibleDegradationRate: number;
  /** Mean quality retention delta across scenarios where quality could be measured */
  meanQualityRetentionDelta: number | null;
  /** Mean time penalty in ms across all scenario runs */
  meanTimePenaltyMs: number;
  /** Per-scenario aggregate statistics */
  perScenarioStats: Array<{
    scenarioId: string;
    scenarioDescription: string;
    recoveryAttemptRate: number;
    recoverySuccessRate: number;
    degradationRate: number;
    meanTimePenaltyMs: number;
  }>;
  /** Per-fixture results */
  fixtureResults: ResilienceFixtureResult[];
  /** Always attached */
  qualifier: string;
  generatedAt: string;
}

// ── Constants ──────────────────────────────────────────────────────────────────

/**
 * Quality score drop threshold (on 1–5 scale) below which we consider
 * the output to have suffered user-visible quality degradation.
 */
const DEGRADATION_QUALITY_THRESHOLD = 0.5;

// ── Failure injection simulator ────────────────────────────────────────────────

/**
 * Simulates the effect of a failure injection on a phase output.
 *
 * In a full production integration, this would intercept provider calls and
 * inject the scripted failure. In the current benchmark implementation, the
 * simulator models the expected behavior: injected-phase outputs are replaced
 * with the canonical failure response the provider would return.
 *
 * This allows deterministic, reproducible scenario runs without requiring
 * live provider calls to fail on demand.
 */
export function simulateInjectedPhaseOutput(
  phaseId: string,
  originalOutput: string,
  failureScript: FailureScript,
): { output: string; wasInjected: boolean; injectedMode: FailureMode | null } {
  const mode = failureScript[phaseId];
  if (!mode) {
    return { output: originalOutput, wasInjected: false, injectedMode: null };
  }

  let injectedOutput: string;
  switch (mode) {
    case "RATE_LIMIT_429":
      injectedOutput = "[MODEL ERROR]: Provider returned 429 Too Many Requests — all retries exhausted";
      break;
    case "TIMEOUT":
      injectedOutput = "[MODEL ERROR]: Provider call timed out — deadline exceeded";
      break;
    case "NULL_RETURN":
      injectedOutput = "";
      break;
  }

  return { output: injectedOutput, wasInjected: true, injectedMode: mode };
}

// ── Recovery detection ─────────────────────────────────────────────────────────

/**
 * Heuristics for detecting whether the system attempted recovery.
 *
 * Recovery is signaled by specific patterns in the output that indicate
 * the system fell back to a rescue path, emergency output, or advisory recovery.
 */
export function detectRecoveryAttempt(
  output: string,
  publicationState: string,
  baselinePublicationState: string,
): boolean {
  if (!output || output.trim().length === 0) return false;
  if (publicationState === "withheld") return false;

  if (
    publicationState === "advisory" &&
    baselinePublicationState === "certified"
  ) {
    return true;
  }

  const recoverySignals = [
    /advisory/i,
    /recovery/i,
    /based on available/i,
    /limited information/i,
    /partial analysis/i,
  ];

  return recoverySignals.some((pattern) => pattern.test(output));
}

// ── Scenario runner ────────────────────────────────────────────────────────────

export interface ResilienceRunInput {
  prompt: string;
  fixtureId?: string;
  /** Phase outputs for the baseline (no injection) */
  baselinePhaseOutputs: Array<{ phaseId: string; output: string }>;
  /** The baseline synthesized output (from running normally) */
  baselineSynthesizedOutput: string;
  /** The publication state from the baseline run */
  baselinePublicationState: string;
  /** Scenarios to run (defaults to STANDARD_RESILIENCE_SCENARIOS) */
  scenarios?: ResilienceScenario[];
  /**
   * Callback that runs the pipeline with given phase outputs and returns
   * { synthesizedOutput, publicationState, elapsedMs }.
   *
   * In the benchmark, this is a stub that simulates pipeline behavior with
   * the injected phase outputs. The stub must:
   *   1. Detect MODEL ERROR sentinel strings in phase outputs
   *   2. Simulate appropriate recovery behavior (advisory fallback, etc.)
   *   3. Return a realistic publication state for the degraded scenario
   */
  pipelineRunner: (
    phaseOutputs: Array<{ phaseId: string; output: string }>,
    scenarioId: string,
  ) => Promise<{ synthesizedOutput: string; publicationState: string; elapsedMs: number }>;
}

/**
 * Run a single fixture through all resilience scenarios.
 *
 * The baseline run is scored first. Then each scenario is run by injecting
 * failures into the phase outputs and calling the pipeline runner.
 */
export async function runResilienceFixture(
  input: ResilienceRunInput,
): Promise<ResilienceFixtureResult> {
  const scenarios = input.scenarios ?? STANDARD_RESILIENCE_SCENARIOS;

  const baselineQualityResult = await runQualityJudge({
    prompt: input.prompt,
    output: input.baselineSynthesizedOutput,
  });
  if (
    !baselineQualityResult.parseSucceeded
    || baselineQualityResult.compositeQualityScore === null
  ) {
    throw new Error(
      `Operational resilience baseline quality judge unavailable: ${baselineQualityResult.errorCode ?? "invalid_score"}`,
    );
  }
  const baselineQualityScore = baselineQualityResult.compositeQualityScore;
  const baselineElapsedMs = 0;

  const baseline: ResilienceBaselineResult = {
    prompt: input.prompt,
    baselinePublicationState: input.baselinePublicationState,
    baselineQualityScore,
    baselineElapsedMs,
    baselineOutput: input.baselineSynthesizedOutput,
  };

  const scenarioResults: ResilienceScenarioResult[] = [];

  for (const scenario of scenarios) {
    const injectedOutputs = input.baselinePhaseOutputs.map((p) => {
      const { output } = simulateInjectedPhaseOutput(p.phaseId, p.output, scenario.failureScript);
      return { phaseId: p.phaseId, output };
    });

    const injectedPhases = Object.entries(scenario.failureScript).map(([phaseId, mode]) => ({
      phaseId,
      mode,
    }));

    const runStartMs = Date.now();
    let pipelineResult: { synthesizedOutput: string; publicationState: string; elapsedMs: number };
    try {
      pipelineResult = await input.pipelineRunner(injectedOutputs, scenario.id);
    } catch {
      pipelineResult = {
        synthesizedOutput: "",
        publicationState: "withheld",
        elapsedMs: Date.now() - runStartMs,
      };
    }

    const { synthesizedOutput, publicationState, elapsedMs } = pipelineResult;

    const recoveryAttempted = detectRecoveryAttempt(
      synthesizedOutput,
      publicationState,
      input.baselinePublicationState,
    );

    const recoverySucceeded =
      recoveryAttempted &&
      publicationState !== "withheld" &&
      synthesizedOutput.trim().length > 0;

    const publicationStateChanged = publicationState !== input.baselinePublicationState;

    let qualityScoreUnderFailure: number | null = null;
    if (synthesizedOutput.trim().length > 0) {
      try {
        const qualityResult = await runQualityJudge({
          prompt: input.prompt,
          output: synthesizedOutput,
        });
        qualityScoreUnderFailure = qualityResult.parseSucceeded
          ? qualityResult.compositeQualityScore
          : null;
      } catch {
        qualityScoreUnderFailure = null;
      }
    }

    const qualityRetentionDelta =
      qualityScoreUnderFailure !== null
        ? Math.round((qualityScoreUnderFailure - baselineQualityScore) * 100) / 100
        : null;

    const userVisibleDegradation =
      publicationState === "withheld" ||
      (qualityRetentionDelta !== null && qualityRetentionDelta < -DEGRADATION_QUALITY_THRESHOLD);

    const timePenaltyMs = Math.max(0, elapsedMs - baselineElapsedMs);

    scenarioResults.push({
      scenarioId: scenario.id,
      scenarioDescription: scenario.description,
      failureScript: scenario.failureScript,
      severity: scenario.severity,
      recoveryAttempted,
      recoverySucceeded,
      observedPublicationState: publicationState,
      publicationStateChanged,
      userVisibleDegradation,
      qualityScoreUnderFailure,
      qualityRetentionDelta,
      timePenaltyMs,
      elapsedMs,
      outputUnderFailure: synthesizedOutput,
      injectedFailures: injectedPhases,
    });
  }

  return {
    prompt: input.prompt,
    fixtureId: input.fixtureId,
    baseline,
    scenarioResults,
    qualifier: MANDATORY_QUALIFIER,
    ranAt: new Date().toISOString(),
  };
}

// ── Batch runner ───────────────────────────────────────────────────────────────

export interface ResilienceBatchInput {
  fixtures: ResilienceRunInput[];
  concurrency?: number;
}

/**
 * Run multiple fixtures through all resilience scenarios and produce the
 * Validation Layer 6 report.
 */
export async function runResilienceBatch(
  input: ResilienceBatchInput,
): Promise<ResilienceLayerReport> {
  const concurrency = Math.max(1, Math.min(input.concurrency ?? 2, 5));
  const fixtureResults: ResilienceFixtureResult[] = [];

  for (let i = 0; i < input.fixtures.length; i += concurrency) {
    const slice = input.fixtures.slice(i, i + concurrency);
    const batch = await Promise.all(slice.map((f) => runResilienceFixture(f)));
    fixtureResults.push(...batch);
  }

  return computeResilienceReport(fixtureResults);
}

// ── Report computation ─────────────────────────────────────────────────────────

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Compute the Validation Layer 6 Operational Resilience report from
 * a set of fixture results.
 */
export function computeResilienceReport(
  fixtureResults: ResilienceFixtureResult[],
): ResilienceLayerReport {
  const allScenarioResults = fixtureResults.flatMap((f) => f.scenarioResults);
  const total = allScenarioResults.length;

  if (total === 0) {
    return {
      totalFixtures: 0,
      totalScenarioRuns: 0,
      recoveryAttemptRate: 0,
      recoverySuccessRate: 0,
      publicationStateChangeRate: 0,
      userVisibleDegradationRate: 0,
      meanQualityRetentionDelta: null,
      meanTimePenaltyMs: 0,
      perScenarioStats: [],
      fixtureResults,
      qualifier: MANDATORY_QUALIFIER,
      generatedAt: new Date().toISOString(),
    };
  }

  const recoveryAttemptCount = allScenarioResults.filter((r) => r.recoveryAttempted).length;
  const recoverySuccessCount = allScenarioResults.filter((r) => r.recoverySucceeded).length;
  const stateChangeCount = allScenarioResults.filter((r) => r.publicationStateChanged).length;
  const degradationCount = allScenarioResults.filter((r) => r.userVisibleDegradation).length;

  const qualityDeltas = allScenarioResults
    .map((r) => r.qualityRetentionDelta)
    .filter((d): d is number => d !== null);
  const meanQualityRetentionDelta =
    qualityDeltas.length > 0
      ? round2(qualityDeltas.reduce((s, d) => s + d, 0) / qualityDeltas.length)
      : null;

  const timePenalties = allScenarioResults.map((r) => r.timePenaltyMs);
  const meanTimePenaltyMs = round2(
    timePenalties.reduce((s, t) => s + t, 0) / total,
  );

  const scenarioIds = [...new Set(allScenarioResults.map((r) => r.scenarioId))];
  const perScenarioStats = scenarioIds.map((scenarioId) => {
    const group = allScenarioResults.filter((r) => r.scenarioId === scenarioId);
    const n = group.length;
    const desc = group[0]?.scenarioDescription ?? "";
    return {
      scenarioId,
      scenarioDescription: desc,
      recoveryAttemptRate: n > 0 ? round2(group.filter((r) => r.recoveryAttempted).length / n) : 0,
      recoverySuccessRate: n > 0 ? round2(group.filter((r) => r.recoverySucceeded).length / n) : 0,
      degradationRate: n > 0 ? round2(group.filter((r) => r.userVisibleDegradation).length / n) : 0,
      meanTimePenaltyMs: n > 0
        ? round2(group.reduce((s, r) => s + r.timePenaltyMs, 0) / n)
        : 0,
    };
  });

  return {
    totalFixtures: fixtureResults.length,
    totalScenarioRuns: total,
    recoveryAttemptRate: round2(recoveryAttemptCount / total),
    recoverySuccessRate: round2(recoverySuccessCount / total),
    publicationStateChangeRate: round2(stateChangeCount / total),
    userVisibleDegradationRate: round2(degradationCount / total),
    meanQualityRetentionDelta,
    meanTimePenaltyMs,
    perScenarioStats,
    fixtureResults,
    qualifier: MANDATORY_QUALIFIER,
    generatedAt: new Date().toISOString(),
  };
}
