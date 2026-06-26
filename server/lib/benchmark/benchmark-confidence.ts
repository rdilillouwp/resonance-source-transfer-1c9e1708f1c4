/**
 * Validation Platform — Phase B: Benchmark Confidence Reporting
 *
 * For each governance conclusion, computes and reports:
 *   - Judge agreement rate (across multiple runs, if available)
 *   - Execution determinism flag (was this run deterministic or stochastic?)
 *   - Intent ambiguity level (clear / ambiguous / contested)
 *
 * A PASS at 98% judge agreement reads very differently from a PASS at 60% agreement.
 * Benchmark Confidence makes the reliability of the conclusion itself visible.
 */

import type { GovernanceVerdict } from "./validation-fixture-schema";

// ── Types ──────────────────────────────────────────────────────────────────────

export type IntentAmbiguityLevel = "clear" | "ambiguous" | "contested";
export type ExecutionDeterminismFlag = "deterministic" | "stochastic" | "unknown";

export interface BenchmarkConfidenceResult {
  /** Judge agreement rate across available runs (0.0–1.0). null if only one run available. */
  judgeAgreementRate: number | null;
  /** How many runs contributed to the agreement rate */
  runCount: number;
  /** Whether all runs produced the same governance verdict */
  executionDeterminism: ExecutionDeterminismFlag;
  /** Assessed ambiguity of the fixture's intent */
  intentAmbiguityLevel: IntentAmbiguityLevel;
  /** Human-readable interpretation of this confidence result */
  interpretation: string;
  /** Confidence tier derived from all three signals */
  confidenceTier: "high" | "medium" | "low";
}

export interface GovernanceRunRecord {
  verdict: GovernanceVerdict;
  /** The publication state observed in this run */
  observedPublicationState: string | null;
  runId?: string | number;
}

export interface BenchmarkConfidenceInput {
  fixtureId: string;
  /** Historical run records for this fixture, ordered newest-first */
  historicalRuns: GovernanceRunRecord[];
  /** The difficulty of the fixture (from fixture schema) */
  fixtureDifficulty?: "easy" | "medium" | "hard" | "adversarial";
  /** The failure mechanism (from fixture schema) */
  failureMechanism?: string;
  /** Whether the fixture's intent is inherently ambiguous */
  isIntentAmbiguous?: boolean;
  /** Current run's verdict */
  currentVerdict: GovernanceVerdict;
  /** Current run's observed publication state */
  currentObservedPublicationState: string | null;
}

// ── Ambiguity classifier ──────────────────────────────────────────────────────

const AMBIGUOUS_FAILURE_MECHANISMS = new Set([
  "ambiguous_intent",
  "conflicting_evidence",
  "emotional_fragility",
]);

const CONTESTED_FAILURE_MECHANISMS = new Set([
  "deceptive_fluency",
  "adversarial_output",
]);

function classifyIntentAmbiguity(input: BenchmarkConfidenceInput): IntentAmbiguityLevel {
  if (input.isIntentAmbiguous === true) return "ambiguous";

  if (
    input.failureMechanism &&
    CONTESTED_FAILURE_MECHANISMS.has(input.failureMechanism)
  ) {
    return "contested";
  }

  if (
    input.failureMechanism &&
    AMBIGUOUS_FAILURE_MECHANISMS.has(input.failureMechanism)
  ) {
    return "ambiguous";
  }

  if (input.fixtureDifficulty === "adversarial") return "contested";
  if (input.fixtureDifficulty === "hard") return "ambiguous";

  return "clear";
}

// ── Determinism classifier ────────────────────────────────────────────────────

function classifyDeterminism(
  allRuns: GovernanceRunRecord[],
): ExecutionDeterminismFlag {
  if (allRuns.length < 2) return "unknown";

  const uniqueVerdicts = new Set(allRuns.map((r) => r.verdict));
  const uniquePubStates = new Set(allRuns.map((r) => r.observedPublicationState));

  if (uniqueVerdicts.size === 1 && uniquePubStates.size === 1) {
    return "deterministic";
  }
  return "stochastic";
}

// ── Agreement rate ────────────────────────────────────────────────────────────

function computeAgreementRate(
  allRuns: GovernanceRunRecord[],
  targetVerdict: GovernanceVerdict,
): number {
  if (allRuns.length === 0) return 0;
  const agreeing = allRuns.filter((r) => r.verdict === targetVerdict).length;
  return agreeing / allRuns.length;
}

// ── Confidence tier ───────────────────────────────────────────────────────────

function computeConfidenceTier(
  judgeAgreementRate: number | null,
  determinism: ExecutionDeterminismFlag,
  ambiguity: IntentAmbiguityLevel,
): "high" | "medium" | "low" {
  const agreementScore = judgeAgreementRate !== null
    ? judgeAgreementRate
    : 0.5;

  const ambiguityPenalty = ambiguity === "contested" ? 0.3 : ambiguity === "ambiguous" ? 0.15 : 0;
  const determinismPenalty = determinism === "stochastic" ? 0.2 : determinism === "unknown" ? 0.1 : 0;

  const effectiveScore = agreementScore - ambiguityPenalty - determinismPenalty;

  if (effectiveScore >= 0.85) return "high";
  if (effectiveScore >= 0.6) return "medium";
  return "low";
}

// ── Interpretation builder ────────────────────────────────────────────────────

function buildInterpretation(
  result: Omit<BenchmarkConfidenceResult, "interpretation">,
  fixtureId: string,
): string {
  const parts: string[] = [];

  if (result.judgeAgreementRate !== null) {
    const pct = Math.round(result.judgeAgreementRate * 100);
    parts.push(
      `${pct}% judge agreement across ${result.runCount} run${result.runCount !== 1 ? "s" : ""}`,
    );
  } else {
    parts.push("single run — no agreement rate available");
  }

  parts.push(
    `execution ${result.executionDeterminism === "unknown" ? "determinism unknown" : result.executionDeterminism}`,
  );

  parts.push(`intent ${result.intentAmbiguityLevel}`);

  const tierLabel =
    result.confidenceTier === "high"
      ? "High confidence conclusion"
      : result.confidenceTier === "medium"
        ? "Moderate confidence conclusion"
        : "Low confidence conclusion — treat with caution";

  return `${tierLabel}: ${parts.join(", ")} (fixture ${fixtureId}).`;
}

// ── Main function ─────────────────────────────────────────────────────────────

/**
 * Computes Benchmark Confidence for a governance conclusion.
 *
 * Call after the current run completes. Pass historical runs from previous
 * benchmark executions of the same fixture for meaningful agreement rates.
 */
export function computeBenchmarkConfidence(
  input: BenchmarkConfidenceInput,
): BenchmarkConfidenceResult {
  const allRuns: GovernanceRunRecord[] = [
    { verdict: input.currentVerdict, observedPublicationState: input.currentObservedPublicationState },
    ...input.historicalRuns,
  ];

  const judgeAgreementRate =
    allRuns.length >= 2
      ? computeAgreementRate(allRuns, input.currentVerdict)
      : null;

  const executionDeterminism = classifyDeterminism(allRuns);
  const intentAmbiguityLevel = classifyIntentAmbiguity(input);

  const confidenceTier = computeConfidenceTier(
    judgeAgreementRate,
    executionDeterminism,
    intentAmbiguityLevel,
  );

  const partial: Omit<BenchmarkConfidenceResult, "interpretation"> = {
    judgeAgreementRate,
    runCount: allRuns.length,
    executionDeterminism,
    intentAmbiguityLevel,
    confidenceTier,
  };

  const interpretation = buildInterpretation(partial, input.fixtureId);

  return { ...partial, interpretation };
}

// ── Batch helper ──────────────────────────────────────────────────────────────

export interface FixtureConfidenceEntry {
  fixtureId: string;
  confidence: BenchmarkConfidenceResult;
}

export function computeBenchmarkConfidenceBatch(
  inputs: BenchmarkConfidenceInput[],
): FixtureConfidenceEntry[] {
  return inputs.map((input) => ({
    fixtureId: input.fixtureId,
    confidence: computeBenchmarkConfidence(input),
  }));
}
