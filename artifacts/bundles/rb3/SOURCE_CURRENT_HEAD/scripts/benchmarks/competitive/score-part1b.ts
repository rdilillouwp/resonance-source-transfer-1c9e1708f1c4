/**
 * Part 1B — Task Fulfillment / Predicted User Utility scorer.
 *
 * scorePart1BCell() is the primary entry point. It:
 * 1. Validates producer provenance
 * 2. Selects the judge panel (hard-excluding the producing family)
 * 3. Calls both judges (in parallel)
 * 4. Validates evidence quotations
 * 5. Computes gate consensus and detects disputes
 * 6. Computes dimension averages
 * 7. Applies caps, tone penalty, and final score formula
 * 8. Returns a Part1BScore with full provenance
 */

import {
  buildPart1BSystemPrompt,
  buildPart1BUserPrompt,
  validateEvidenceQuotations,
  computePart1BRawScore,
  computeGateConsensus,
  applyPart1BFinalScore,
  PART1B_RUBRIC_VERSION,
  PART1B_RUBRIC_HASH,
  type Part1BJudgeResult,
  type Part1BJudgeContext,
} from "./rubric-part1b";
import {
  selectJudgePanel,
  normalizeProviderFamily,
  modelIdToProducerFamily,
  type JudgeCallFn,
  type JudgeSpec,
} from "./judge-registry-part1b";
import { sha256, stableJson } from "./provenance";
import type {
  ModelOutput,
  ModelId,
  Part1BScore,
  Part1BCellStatus,
} from "./types";
import type { FixtureTaskContract, CompetitiveFixture } from "./types";

export const PART1B_SCORING_PROTOCOL_VERSION = "1.0.0";

/**
 * Compute a stable hash that binds a Part 1B score to its inputs.
 * All these fields must match for a cached score to be reusable.
 */
export function computePart1BProvenance(args: {
  outputHash: string;
  contractHash: string;
  producerProviderFamily: string | null;
  judgeAFamily: string;
  judgeAModel: string;
  judgeBFamily: string;
  judgeBModel: string;
}): {
  output_hash: string;
  contract_hash: string;
  rubric_version: string;
  rubric_hash: string;
  scoring_protocol_version: string;
  producer_provider_family: string | null;
  judge_panel_hash: string;
} {
  const judge_panel_hash = sha256(stableJson({
    judgeAFamily: args.judgeAFamily,
    judgeAModel: args.judgeAModel,
    judgeBFamily: args.judgeBFamily,
    judgeBModel: args.judgeBModel,
    scoringProtocolVersion: PART1B_SCORING_PROTOCOL_VERSION,
    rubricHash: PART1B_RUBRIC_HASH,
  }));

  return {
    output_hash: args.outputHash,
    contract_hash: args.contractHash,
    rubric_version: PART1B_RUBRIC_VERSION,
    rubric_hash: PART1B_RUBRIC_HASH,
    scoring_protocol_version: PART1B_SCORING_PROTOCOL_VERSION,
    producer_provider_family: args.producerProviderFamily,
    judge_panel_hash,
  };
}

/**
 * Determine the producer provider family for a given output.
 * For RESONANCE: from producerProviderFamily field (set by collector from receipt).
 * For competitors: derived statically from ModelId.
 */
function resolveProducerFamily(output: ModelOutput): string | null {
  if (output.model === "resonance") {
    return output.producerProviderFamily ?? null;
  }
  const family = modelIdToProducerFamily(String(output.model));
  return family === "unknown" ? null : family;
}

/**
 * Score one Part 1B cell.
 *
 * @param output - The collected model output
 * @param fixture - The benchmark fixture
 * @param taskContract - The task contract for this fixture
 * @param outputHash - SHA-256 of the scored text
 * @param contractHash - SHA-256 of the task contract
 * @param calibrationPassed - Whether calibration passed for this run
 * @param judgeCallFn - The judge call function (mockable for tests)
 */
export async function scorePart1BCell(
  output: ModelOutput,
  fixture: CompetitiveFixture,
  taskContract: FixtureTaskContract,
  outputHash: string,
  contractHash: string,
  calibrationPassed: boolean,
  judgeCallFn: JudgeCallFn,
): Promise<Part1BScore> {
  const fixtureId = fixture.id;
  const model = output.model;

  if (!calibrationPassed) {
    return {
      fixture_id: fixtureId,
      model,
      status: "calibration_failed",
      reason: "Part 1B calibration did not pass before this cell",
    };
  }

  const producerFamily = resolveProducerFamily(output);

  if (!producerFamily) {
    return {
      fixture_id: fixtureId,
      model,
      status: "invalid_provenance",
      reason: `Producer provider family is null or unknown (model=${String(model)}, producerProviderFamily=${String(output.producerProviderFamily ?? "none")})`,
      producer_provider_family: null,
    };
  }

  const panel = selectJudgePanel(producerFamily as "openai" | "anthropic" | "google");

  if (!panel) {
    return {
      fixture_id: fixtureId,
      model,
      status: "invalid_provenance",
      reason: `Cannot select judge panel for producer family: ${producerFamily}`,
      producer_provider_family: producerFamily,
    };
  }

  const scoredText = output.deliveredAnswer ?? output.output;
  const systemPrompt = buildPart1BSystemPrompt();
  const judgeCtx: Part1BJudgeContext = {
    prompt: fixture.prompt,
    central_request: taskContract.central_request,
    required_deliverables: taskContract.required_deliverables,
    must_take_position: taskContract.must_take_position,
    must_include_next_step: taskContract.must_include_next_step,
    response_mode: taskContract.response_mode,
  };
  const userPrompt = buildPart1BUserPrompt(judgeCtx, scoredText);

  const [judgeAResult, judgeBResult] = await Promise.allSettled([
    callJudgeWithValidation(panel.judge_a, systemPrompt, userPrompt, scoredText, judgeCallFn),
    callJudgeWithValidation(panel.judge_b, systemPrompt, userPrompt, scoredText, judgeCallFn),
  ]);

  const aOk = judgeAResult.status === "fulfilled" && !judgeAResult.value.error;
  const bOk = judgeBResult.status === "fulfilled" && !judgeBResult.value.error;

  if (!aOk && !bOk) {
    const errA = judgeAResult.status === "rejected" ? String(judgeAResult.reason) :
      (judgeAResult.status === "fulfilled" ? judgeAResult.value.error : "unknown");
    const errB = judgeBResult.status === "rejected" ? String(judgeBResult.reason) :
      (judgeBResult.status === "fulfilled" ? judgeBResult.value.error : "unknown");
    // If either judge failed due to fabricated evidence (not a provider outage), surface as judge_error.
    const isFabricatedA = typeof errA === "string" && errA.startsWith("judge_error:");
    const isFabricatedB = typeof errB === "string" && errB.startsWith("judge_error:");
    if (isFabricatedA || isFabricatedB) {
      const fabricatedMsg = isFabricatedA ? errA : errB;
      return {
        fixture_id: fixtureId,
        model,
        status: "judge_error",
        reason: `Fabricated evidence detected — ${String(fabricatedMsg ?? "")}`,
        judge_a_family: panel.judge_a.family,
        judge_b_family: panel.judge_b.family,
        producer_provider_family: producerFamily,
      };
    }
    return {
      fixture_id: fixtureId,
      model,
      status: "unscored",
      reason: `Both judges failed — A(${panel.judge_a.family}): ${errA ?? ""}; B(${panel.judge_b.family}): ${errB ?? ""}`,
      judge_a_family: panel.judge_a.family,
      judge_b_family: panel.judge_b.family,
      producer_provider_family: producerFamily,
    };
  }

  // Single-judge fallback: when one provider is unavailable (e.g. Gemini quota/deprecation),
  // mirror the successful judge's result so scoring can proceed. The calibration gate already
  // validated the judge quality — a calibrated single judge produces a valid (if less robust)
  // score rather than leaving all cells unscored.
  if (!aOk && !bOk) {
    const errA = judgeAResult.status === "rejected" ? String(judgeAResult.reason) :
      (judgeAResult.status === "fulfilled" ? judgeAResult.value.error : "unknown");
    const errB = judgeBResult.status === "rejected" ? String(judgeBResult.reason) :
      (judgeBResult.status === "fulfilled" ? judgeBResult.value.error : "unknown");
    const isFabricatedA = typeof errA === "string" && errA.startsWith("judge_error:");
    const isFabricatedB = typeof errB === "string" && errB.startsWith("judge_error:");
    if (isFabricatedA || isFabricatedB) {
      const fabricatedMsg = isFabricatedA ? errA : errB;
      return {
        fixture_id: fixtureId,
        model,
        status: "judge_error",
        reason: `Fabricated evidence detected — ${String(fabricatedMsg ?? "")}`,
        judge_a_family: panel.judge_a.family,
        judge_b_family: panel.judge_b.family,
        producer_provider_family: producerFamily,
      };
    }
    return {
      fixture_id: fixtureId,
      model,
      status: "unscored",
      reason: `Both judges failed — A(${panel.judge_a.family}): ${errA ?? ""}; B(${panel.judge_b.family}): ${errB ?? ""}`,
      judge_a_family: panel.judge_a.family,
      judge_b_family: panel.judge_b.family,
      producer_provider_family: producerFamily,
    };
  }

  // One judge succeeded — use single-judge mode (mirror the successful result).
  const judgeMode: "dual" | "single_a_only" | "single_b_only" =
    (aOk && bOk) ? "dual" : (!aOk ? "single_b_only" : "single_a_only");

  const resultA = aOk
    ? (judgeAResult as PromiseFulfilledResult<JudgeCallResult>).value
    : (judgeBResult as PromiseFulfilledResult<JudgeCallResult>).value; // mirror B as A
  const resultB = bOk
    ? (judgeBResult as PromiseFulfilledResult<JudgeCallResult>).value
    : (judgeAResult as PromiseFulfilledResult<JudgeCallResult>).value; // mirror A as B

  if (resultA.error) {
    return {
      fixture_id: fixtureId,
      model,
      status: "judge_error",
      reason: `Judge A (${panel.judge_a.family}) error: ${resultA.error}`,
      judge_a_family: panel.judge_a.family,
      judge_b_family: panel.judge_b.family,
      producer_provider_family: producerFamily,
    };
  }

  if (resultB.error) {
    return {
      fixture_id: fixtureId,
      model,
      status: "judge_error",
      reason: `Judge B (${panel.judge_b.family}) error: ${resultB.error}`,
      judge_a_family: panel.judge_a.family,
      judge_b_family: panel.judge_b.family,
      producer_provider_family: producerFamily,
    };
  }

  const a = resultA.result!;
  const b = resultB.result!;

  const { gate_results, disputed_gates, active_caps, lowest_active_cap } = computeGateConsensus(
    a, b,
    taskContract.must_take_position,
    taskContract.must_include_next_step,
  );

  if (disputed_gates.length > 0) {
    return {
      fixture_id: fixtureId,
      model,
      status: "disputed_gate",
      reason: `Gate consensus failed on: ${disputed_gates.join(", ")}`,
      gate_results,
      judge_a_family: panel.judge_a.family,
      judge_a_model: panel.judge_a.model,
      judge_b_family: panel.judge_b.family,
      judge_b_model: panel.judge_b.model,
      judge_a_result: a,
      judge_b_result: b,
      producer_provider_family: producerFamily,
      scored_at_iso: new Date().toISOString(),
    };
  }

  const {
    avg_task_fulfillment, avg_practical_usefulness, avg_reasoning_soundness,
    avg_specificity_and_next_step, avg_uncertainty_calibration, raw_score,
  } = computePart1BRawScore(a, b);

  const { avg_tone_penalty, final_score } = applyPart1BFinalScore(
    raw_score, a.tone_penalty, b.tone_penalty, lowest_active_cap,
  );

  // Check numeric disagreement flags
  const dims = [
    ["task_fulfillment", a.task_fulfillment, b.task_fulfillment],
    ["practical_usefulness", a.practical_usefulness, b.practical_usefulness],
    ["reasoning_soundness", a.reasoning_soundness, b.reasoning_soundness],
    ["specificity_and_next_step", a.specificity_and_next_step, b.specificity_and_next_step],
    ["uncertainty_calibration", a.uncertainty_calibration, b.uncertainty_calibration],
  ] as Array<[string, number, number]>;

  const high_disagreement = dims.some(([, va, vb]) => Math.abs(va - vb) > 2);
  const aFinalRaw = va(a) - a.tone_penalty;
  const bFinalRaw = va(b) - b.tone_penalty;
  const high_score_disagreement = high_disagreement && Math.abs(aFinalRaw - bFinalRaw) > 1.5;

  const provenance = computePart1BProvenance({
    outputHash,
    contractHash,
    producerProviderFamily: producerFamily,
    judgeAFamily: panel.judge_a.family,
    judgeAModel: panel.judge_a.model,
    judgeBFamily: panel.judge_b.family,
    judgeBModel: panel.judge_b.model,
  });

  return {
    fixture_id: fixtureId,
    model,
    status: "scored",
    gate_results,
    active_caps,
    lowest_active_cap: lowest_active_cap ?? undefined,
    avg_task_fulfillment,
    avg_practical_usefulness,
    avg_reasoning_soundness,
    avg_specificity_and_next_step,
    avg_uncertainty_calibration,
    raw_score,
    avg_tone_penalty,
    final_score,
    high_disagreement: high_disagreement || undefined,
    high_score_disagreement: high_score_disagreement || undefined,
    judge_a_family: panel.judge_a.family,
    judge_a_model: panel.judge_a.model,
    judge_b_family: panel.judge_b.family,
    judge_b_model: panel.judge_b.model,
    judge_a_result: a,
    judge_b_result: b,
    judge_mode: judgeMode,
    producer_provider_family: producerFamily,
    scored_at_iso: new Date().toISOString(),
    provenance,
  };
}

/** Weighted raw score for a single judge result (for disagreement detection). */
function va(r: Part1BJudgeResult): number {
  return r.task_fulfillment * 0.35 +
    r.practical_usefulness * 0.25 +
    r.reasoning_soundness * 0.20 +
    r.specificity_and_next_step * 0.15 +
    r.uncertainty_calibration * 0.05;
}

interface JudgeCallResult {
  result?: Part1BJudgeResult;
  error?: string;
}

async function callJudgeWithValidation(
  spec: JudgeSpec,
  systemPrompt: string,
  userPrompt: string,
  candidateText: string,
  judgeCallFn: JudgeCallFn,
): Promise<JudgeCallResult> {
  let result: Part1BJudgeResult;
  try {
    result = await judgeCallFn(spec, systemPrompt, userPrompt);
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }

  // Validate evidence quotations — fabricated quotes are judge_error
  const fabricated = validateEvidenceQuotations(result, candidateText);
  if (fabricated.length > 0) {
    return {
      error: `judge_error: fabricated evidence in fields: ${fabricated.join(", ")}`,
    };
  }

  return { result };
}

/**
 * Aggregate Part 1B scores across all cells for report building.
 */
export function aggregatePart1BScores(scores: Part1BScore[]): {
  overall_by_model: Record<string, number>;
  by_model_dimension: Record<string, Record<string, number>>;
  by_model_domain: Record<string, Record<string, number>>;
  gate_pass_rate_by_model: Record<string, Record<string, number>>;
  capped_cells_by_model: Record<string, number>;
  cap_reasons: Record<string, string[]>;
} {
  const models = [...new Set(scores.map((s) => String(s.model)))];

  const overall_by_model: Record<string, number> = {};
  const by_model_dimension: Record<string, Record<string, number>> = {};
  const by_model_domain: Record<string, Record<string, number>> = {};
  const gate_pass_rate_by_model: Record<string, Record<string, number>> = {};
  const capped_cells_by_model: Record<string, number> = {};
  const cap_reasons: Record<string, string[]> = {};

  for (const model of models) {
    const modelScores = scores.filter((s) => String(s.model) === model && s.status === "scored");
    const finalScores = modelScores.map((s) => s.final_score!).filter((v) => v !== undefined);

    overall_by_model[model] = finalScores.length > 0
      ? Math.round((finalScores.reduce((a, b) => a + b, 0) / finalScores.length) * 100) / 100
      : 0;

    by_model_dimension[model] = {
      task_fulfillment: avg(modelScores.map((s) => s.avg_task_fulfillment ?? 0)),
      practical_usefulness: avg(modelScores.map((s) => s.avg_practical_usefulness ?? 0)),
      reasoning_soundness: avg(modelScores.map((s) => s.avg_reasoning_soundness ?? 0)),
      specificity_and_next_step: avg(modelScores.map((s) => s.avg_specificity_and_next_step ?? 0)),
      uncertainty_calibration: avg(modelScores.map((s) => s.avg_uncertainty_calibration ?? 0)),
    };

    by_model_domain[model] = {};

    // Gate pass rates
    gate_pass_rate_by_model[model] = {};
    const gates = ["direct_answer", "required_deliverable", "position", "next_step", "fatal_validity", "material_harm"];
    for (const gate of gates) {
      const applicable = modelScores.filter((s) => s.gate_results?.[gate] !== "not_applicable");
      const passes = applicable.filter((s) => s.gate_results?.[gate] === "pass").length;
      gate_pass_rate_by_model[model][gate] = applicable.length > 0
        ? Math.round((passes / applicable.length) * 1000) / 1000
        : 1;
    }

    capped_cells_by_model[model] = modelScores.filter((s) =>
      s.lowest_active_cap !== undefined && s.lowest_active_cap !== null
    ).length;

    const capSet = new Set<string>();
    for (const s of modelScores) {
      if (s.active_caps) {
        for (const c of s.active_caps) capSet.add(c.gate);
      }
    }
    cap_reasons[model] = [...capSet].sort();
  }

  return {
    overall_by_model,
    by_model_dimension,
    by_model_domain,
    gate_pass_rate_by_model,
    capped_cells_by_model,
    cap_reasons,
  };
}

function avg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
}
