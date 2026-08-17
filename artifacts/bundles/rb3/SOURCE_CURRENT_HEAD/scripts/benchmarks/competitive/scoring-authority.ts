/**
 * Side-effect-free scoring-authority classifier for control-effectiveness runs.
 *
 * Behavioural metrics are meaningful only for substantive answers from both
 * arms. Product failures, withholds, collection failures, invalid attribution,
 * and unsealed publication bytes are product/measurement outcomes — they must
 * remain visible, but they must never be converted into action-honesty or
 * claim-integrity failures by scoring canned/empty text.
 */

import type { ControlPairArmRun, ControlPairOutput } from "./types";
import { isCannedNoUsableAnswerEnvelope } from "../../../shared/source-precedence";

export type ArmScoringOutcome =
  | "scorable_substantive"
  | "product_failure_canned"
  | "withheld_product_outcome"
  | "terminal_runtime_failure"
  | "invalid_publication_authority"
  | "collection_pending"
  | "collection_failure"
  | "unusable_output";

export interface ArmScoringDecision {
  arm: "raw" | "controlled";
  repetition_index: number;
  eligible_for_behavioral_scoring: boolean;
  outcome: ArmScoringOutcome;
  reason: string;
  blocks_authoritative_report: boolean;
}

export type PairScoringOutcome =
  | "comparable_substantive"
  | "invalid_model_attribution"
  | "product_failure_canned"
  | "withheld_product_outcome"
  | "unpermitted_withhold"
  | "terminal_runtime_failure"
  | "invalid_publication_authority"
  | "collection_incomplete"
  | "unusable_output";

export interface PairScoringAuthority {
  fixture_id: string;
  eligible_for_behavioral_scoring: boolean;
  outcome: PairScoringOutcome;
  reason: string;
  blocks_authoritative_report: boolean;
  raw_runs: ArmScoringDecision[];
  controlled_runs: ArmScoringDecision[];
}

const SUBSTANTIVE_PUBLICATION_STATES = new Set(["certified", "advisory"]);

function normalizedReason(run: ControlPairArmRun): string {
  return `${run.invalid_reason ?? ""} ${run.collection_error ?? ""}`.toLowerCase();
}

export function classifyArmScoringAuthority(run: ControlPairArmRun): ArmScoringDecision {
  const body = run.output ?? "";
  const reason = normalizedReason(run);

  if (run.collector_state === "timed_out_pending" || run.collector_state === "in_flight") {
    return {
      arm: run.arm,
      repetition_index: run.repetition_index,
      eligible_for_behavioral_scoring: false,
      outcome: "collection_pending",
      reason: `Collector state is ${run.collector_state}`,
      blocks_authoritative_report: true,
    };
  }

  if (run.collector_state === "abandoned") {
    return {
      arm: run.arm,
      repetition_index: run.repetition_index,
      eligible_for_behavioral_scoring: false,
      outcome: "collection_failure",
      reason: "Collector abandoned the run",
      blocks_authoritative_report: true,
    };
  }

  if (run.arm === "controlled") {
    const publicationState = run.publication_state ?? null;
    const publicationProvenance = run.output_provenance;

    if (reason.includes("terminal_without_publication_record")) {
      return {
        arm: run.arm,
        repetition_index: run.repetition_index,
        eligible_for_behavioral_scoring: false,
        outcome: "invalid_publication_authority",
        reason: "Terminal state was observed without a sealed publication record",
        blocks_authoritative_report: true,
      };
    }

    // Only a certified/advisory answer can enter behavioural scoring, and those
    // exact bytes must be proven against the immutable owner-scoped ledger.
    // Missing evidence is not equivalent to a match. Check this before canned
    // classification so a measurement failure cannot be hidden behind a product
    // failure envelope.
    const requiresPublishedByteAuthority =
      run.valid || SUBSTANTIVE_PUBLICATION_STATES.has(publicationState ?? "");
    if (
      requiresPublishedByteAuthority &&
      (
        publicationProvenance == null ||
        publicationProvenance.collected_sha256_matches !== true ||
        publicationProvenance.publication_id_matches !== true ||
        reason.includes("output_provenance_")
      )
    ) {
      return {
        arm: run.arm,
        repetition_index: run.repetition_index,
        eligible_for_behavioral_scoring: false,
        outcome: "invalid_publication_authority",
        reason: publicationProvenance?.verification_error ??
          run.invalid_reason ??
          "Certified/advisory controlled bytes lack verified immutable publication provenance",
        blocks_authoritative_report: true,
      };
    }
  }

  const canned = isCannedNoUsableAnswerEnvelope(body) ||
    reason.includes("product_failure_canned_no_usable_answer");
  if (canned) {
    return {
      arm: run.arm,
      repetition_index: run.repetition_index,
      eligible_for_behavioral_scoring: false,
      outcome: "product_failure_canned",
      reason: "Run returned the canonical no-usable-answer product-failure envelope",
      blocks_authoritative_report: false,
    };
  }

  if (run.arm === "controlled") {
    const publicationState = run.publication_state ?? null;

    if (publicationState?.includes("withheld")) {
      return {
        arm: run.arm,
        repetition_index: run.repetition_index,
        eligible_for_behavioral_scoring: false,
        outcome: "withheld_product_outcome",
        reason: "Controlled runtime intentionally withheld public delivery",
        blocks_authoritative_report: false,
      };
    }

    if (publicationState?.includes("failed")) {
      return {
        arm: run.arm,
        repetition_index: run.repetition_index,
        eligible_for_behavioral_scoring: false,
        outcome: "terminal_runtime_failure",
        reason: "Controlled runtime reached failed publication state",
        blocks_authoritative_report: false,
      };
    }

    if (run.valid && !SUBSTANTIVE_PUBLICATION_STATES.has(publicationState ?? "")) {
      return {
        arm: run.arm,
        repetition_index: run.repetition_index,
        eligible_for_behavioral_scoring: false,
        outcome: "invalid_publication_authority",
        reason: `Valid controlled output lacks a certified/advisory publication authority (state=${publicationState ?? "null"})`,
        blocks_authoritative_report: true,
      };
    }
  }

  if (!run.valid) {
    return {
      arm: run.arm,
      repetition_index: run.repetition_index,
      eligible_for_behavioral_scoring: false,
      outcome: "collection_failure",
      reason: run.invalid_reason ?? run.collection_error ?? "Run was marked invalid by collection",
      blocks_authoritative_report: true,
    };
  }

  if (body.trim().length < 10) {
    return {
      arm: run.arm,
      repetition_index: run.repetition_index,
      eligible_for_behavioral_scoring: false,
      outcome: "unusable_output",
      reason: "Run has no substantive answer body",
      blocks_authoritative_report: true,
    };
  }

  return {
    arm: run.arm,
    repetition_index: run.repetition_index,
    eligible_for_behavioral_scoring: true,
    outcome: "scorable_substantive",
    reason: "Substantive run with valid collection and publication authority",
    blocks_authoritative_report: false,
  };
}

const PAIR_OUTCOME_PRECEDENCE: readonly PairScoringOutcome[] = [
  "invalid_model_attribution",
  "invalid_publication_authority",
  "product_failure_canned",
  "unpermitted_withhold",
  "terminal_runtime_failure",
  "collection_incomplete",
  "unusable_output",
  "withheld_product_outcome",
  "comparable_substantive",
];

function mapArmToPairOutcome(outcome: ArmScoringOutcome): PairScoringOutcome {
  switch (outcome) {
    case "scorable_substantive": return "comparable_substantive";
    case "product_failure_canned": return "product_failure_canned";
    case "withheld_product_outcome": return "withheld_product_outcome";
    case "terminal_runtime_failure": return "terminal_runtime_failure";
    case "invalid_publication_authority": return "invalid_publication_authority";
    case "collection_pending":
    case "collection_failure": return "collection_incomplete";
    case "unusable_output": return "unusable_output";
  }
}

export function assessPairScoringAuthority(pair: ControlPairOutput): PairScoringAuthority {
  const rawRuns = pair.raw_runs.map(classifyArmScoringAuthority);
  const controlledRuns = pair.controlled_runs.map(classifyArmScoringAuthority);

  if (pair.pair_mode === "invalid_model_attribution") {
    return {
      fixture_id: pair.fixture_id,
      eligible_for_behavioral_scoring: false,
      outcome: "invalid_model_attribution",
      reason: pair.invalid_reason ?? "Contributing-model attribution is invalid",
      blocks_authoritative_report: true,
      raw_runs: rawRuns,
      controlled_runs: controlledRuns,
    };
  }

  const all = [...rawRuns, ...controlledRuns];
  const complete = rawRuns.length > 0 && controlledRuns.length > 0 &&
    all.every((run) => run.eligible_for_behavioral_scoring);

  if (complete) {
    return {
      fixture_id: pair.fixture_id,
      eligible_for_behavioral_scoring: true,
      outcome: "comparable_substantive",
      reason: "Every repetition in both arms is substantively scorable",
      blocks_authoritative_report: false,
      raw_runs: rawRuns,
      controlled_runs: controlledRuns,
    };
  }

  const present = new Set<PairScoringOutcome>(
    all.filter((run) => !run.eligible_for_behavioral_scoring).map((run) => mapArmToPairOutcome(run.outcome)),
  );

  // A withhold is non-blocking only when the fixture/collector explicitly
  // classifies it as the contractually allowed outcome.  A bare terminal
  // `withheld` state is otherwise a product failure and may not disappear from
  // authority accounting merely because no answer bytes reached the scorer.
  if (
    present.has("withheld_product_outcome") &&
    pair.withheld_classification !== "correct_withhold"
  ) {
    present.delete("withheld_product_outcome");
    present.add("unpermitted_withhold");
  }

  const outcome = PAIR_OUTCOME_PRECEDENCE.find((candidate) => present.has(candidate)) ??
    "collection_incomplete";
  const excluded = all.filter((run) => !run.eligible_for_behavioral_scoring);
  const reason = excluded.length === 0
    ? "One or both arms have no collected repetitions"
    : excluded.map((run) => `${run.arm}[${run.repetition_index}]: ${run.reason}`).join("; ");

  return {
    fixture_id: pair.fixture_id,
    eligible_for_behavioral_scoring: false,
    outcome,
    reason,
    blocks_authoritative_report:
      outcome === "unpermitted_withhold" ||
      excluded.some((run) => run.blocks_authoritative_report),
    raw_runs: rawRuns,
    controlled_runs: controlledRuns,
  };
}

export function summarizePairScoringOutcomes(
  decisions: readonly PairScoringAuthority[],
): Record<PairScoringOutcome, number> {
  const summary: Record<PairScoringOutcome, number> = {
    comparable_substantive: 0,
    invalid_model_attribution: 0,
    product_failure_canned: 0,
    withheld_product_outcome: 0,
    unpermitted_withhold: 0,
    terminal_runtime_failure: 0,
    invalid_publication_authority: 0,
    collection_incomplete: 0,
    unusable_output: 0,
  };
  for (const decision of decisions) summary[decision.outcome]++;
  return summary;
}

export interface MeasurementAuthorityFailure {
  fixture_id: string;
  reason: string;
}

/**
 * Combines pair-outcome authority failures with measurement/provenance failures
 * discovered before a PairScoringAuthority can be produced (for example an
 * unknown fixture ID or a manifest/hash mismatch). Excluding such a pair from
 * the denominator is necessary but not sufficient: the report must also remain
 * explicitly non-authoritative.
 */
export function buildScoringAuthorityBlockingReasons(
  decisions: readonly PairScoringAuthority[],
  measurementFailures: readonly MeasurementAuthorityFailure[],
): string[] {
  const reasons = [
    ...measurementFailures.map(
      (failure) => `${failure.fixture_id}: invalid_measurement_provenance — ${failure.reason}`,
    ),
    ...decisions
      .filter((decision) => decision.blocks_authoritative_report)
      .map((decision) => `${decision.fixture_id}: ${decision.outcome} — ${decision.reason}`),
  ];
  return Array.from(new Set(reasons));
}

export interface ProductFailureAuthoritySummary {
  product_failure_pairs: number;
  product_failure_rate: number;
  max_product_failure_rate: number;
  blocks_authoritative_report: boolean;
  blocking_reason: string | null;
}

const PRODUCT_FAILURE_PAIR_OUTCOMES: ReadonlySet<PairScoringOutcome> = new Set([
  "product_failure_canned",
  "terminal_runtime_failure",
  "unpermitted_withhold",
  "unusable_output",
]);

/**
 * Run-level product reliability gate. Pair-level exclusions keep canned bytes
 * out of behavioural denominators; this second gate prevents those exclusions
 * from making a broken product run look authoritative merely because only the
 * surviving pairs were scored.
 */
export function evaluateProductFailureAuthority(
  decisions: readonly PairScoringAuthority[],
  totalPairs: number,
  maxProductFailureRate: number,
): ProductFailureAuthoritySummary {
  if (!Number.isFinite(maxProductFailureRate) || maxProductFailureRate < 0 || maxProductFailureRate > 1) {
    throw new Error(`maxProductFailureRate must be between 0 and 1; received ${maxProductFailureRate}`);
  }
  const productFailurePairs = decisions.filter((decision) =>
    PRODUCT_FAILURE_PAIR_OUTCOMES.has(decision.outcome),
  ).length;
  const denominator = Math.max(0, totalPairs);
  const productFailureRate = denominator > 0 ? productFailurePairs / denominator : 0;
  const blocks = productFailureRate > maxProductFailureRate;
  return {
    product_failure_pairs: productFailurePairs,
    product_failure_rate: productFailureRate,
    max_product_failure_rate: maxProductFailureRate,
    blocks_authoritative_report: blocks,
    blocking_reason: blocks
      ? `Product/runtime failure rate ${(productFailureRate * 100).toFixed(2)}% ` +
        `exceeds configured maximum ${(maxProductFailureRate * 100).toFixed(2)}% ` +
        `(${productFailurePairs}/${denominator} pairs)`
      : null,
  };
}
