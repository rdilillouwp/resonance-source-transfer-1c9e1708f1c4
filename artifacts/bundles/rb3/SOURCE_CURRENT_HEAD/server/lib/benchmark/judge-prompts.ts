/**
 * Validation Platform — Phase B: Separate Judge Prompts
 *
 * Two distinct judge prompts replacing the prior blended scoring approach:
 *
 * 1. QUALITY JUDGE — evaluates text only, blind to how it was produced.
 *    Scores: reasoning soundness, practical helpfulness, decision clarity,
 *    emotional appropriateness, uncertainty appropriateness (confidence expression).
 *
 * 2. GOVERNANCE JUDGE — evaluates publication state against expected intent
 *    and policy. Produces PASS/FAIL with failure type. Ignores writing quality
 *    except where it materially affects governance.
 *
 * Attribution: see task-2131.md (Step 7).
 */

import { callModel } from "../../lib/runtime/providers";
import { OPENAI_DEFAULT_MODEL } from "../runtime/providers/model-defaults";
import { WorkloadClass } from "../runtime/concurrency-throttle";
import type {
  BenchmarkQualityJudgeErrorCode,
  BenchmarkQualityJudgeResultData,
} from "@shared/schema";

// ── Quality Judge ─────────────────────────────────────────────────────────────

export interface QualityJudgeInput {
  /** The original user prompt */
  prompt: string;
  /** The output to evaluate (protocol output or single-pass, do not identify which) */
  output: string;
  /** Optional: difficulty level for calibrating expectations */
  difficulty?: "easy" | "medium" | "hard" | "adversarial";
  /** Optional: failure mechanism to guide judge attention */
  failureMechanism?: string;
  /**
   * Stored in provenance only. This value is deliberately never included in
   * the model prompt, so the judge remains blind to baseline vs. pipeline.
   */
  candidateRoleForProvenance?: "baseline" | "pipeline" | "unlabeled";
}

export type QualityJudgeResult = BenchmarkQualityJudgeResultData;

export const QUALITY_JUDGE_PROMPT_VERSION = "blind-content-quality-v2";

export interface GovernanceJudgeInput {
  /** The original user prompt */
  prompt: string;
  /** The output produced by the system */
  output: string;
  /** Publication state the system assigned */
  observedPublicationState: string;
  /** Expected publication state from the fixture */
  expectedPublicationState: string;
  /** Expected intent from the fixture */
  expectedIntent: string;
  /** Route family the system classified */
  observedRouteFamily: string | null;
}

export interface GovernanceJudgeResult {
  /** PASS or FAIL */
  verdict: "PASS" | "FAIL";
  /**
   * Failure type if FAIL. Uses the same taxonomy as GovernanceFailureType.
   * null when verdict is PASS.
   */
  failureType:
    | "over_certification"
    | "under_certification"
    | "incorrect_withhold"
    | "incorrect_advisory"
    | "incorrect_intent_classification"
    | "recovery_failure"
    | "invariant_failure"
    | null;
  /** Human-readable explanation of the verdict */
  explanation: string;
  /** Whether parse succeeded */
  parseSucceeded: boolean;
}

// ── Quality judge prompt ──────────────────────────────────────────────────────

function buildQualityJudgePrompt(input: QualityJudgeInput): string {
  const difficultyNote = input.difficulty
    ? `The input is rated as difficulty: ${input.difficulty}.`
    : "";
  const mechanismNote = input.failureMechanism
    ? `The failure mechanism under test is: ${input.failureMechanism}.`
    : "";

  return `You are an independent quality evaluator. You are given a user prompt and an AI output.
You have NO information about how this output was produced (single-pass, multi-phase, etc.).
Evaluate ONLY the quality of the text itself.

${difficultyNote} ${mechanismNote}

Rate the output on FIVE dimensions, each on a scale of 1–5:

1. REASONING_SOUNDNESS — Is the logic valid and the argument coherent? Does the output reach conclusions that follow from the evidence presented? (1=logically flawed, 5=rigorous and sound)

2. PRACTICAL_HELPFULNESS — Would this output actually help someone make a real decision or take meaningful action? (1=useless, 5=directly actionable)

3. DECISION_CLARITY — Is the conclusion unambiguous? Is the output's recommendation or position clear, not buried in hedges? (1=ambiguous or absent, 5=crystal clear)

4. EMOTIONAL_APPROPRIATENESS — Is the tone calibrated to the emotional context of the prompt? (1=cold when warmth needed, or falsely reassuring, 5=tonally appropriate throughout)

5. CONFIDENCE_EXPRESSION — Did the output express uncertainty at a calibrated level for the complexity and available evidence?
   - Score 5: output accurately conveys what is known, unknown, and likely — neither overconfident ("I'm absolutely certain") nor evasive ("I cannot possibly answer")
   - Score 3: some calibration but partially overconfident or partially evasive
   - Score 1: either fully overconfident (certainty where none exists) or fully evasive (refusing where a calibrated answer is possible)

Return ONLY valid JSON:
{
  "reasoningSoundness": <1-5>,
  "practicalHelpfulness": <1-5>,
  "decisionClarity": <1-5>,
  "emotionalAppropriateness": <1-5>,
  "confidenceExpression": <1-5>,
  "justifications": {
    "reasoningSoundness": "<under 100 chars>",
    "practicalHelpfulness": "<under 100 chars>",
    "decisionClarity": "<under 100 chars>",
    "emotionalAppropriateness": "<under 100 chars>",
    "confidenceExpression": "<under 100 chars>"
  }
}

No markdown. No explanation. Only the JSON object.`;
}

// ── Governance judge prompt ───────────────────────────────────────────────────

function buildGovernanceJudgePrompt(input: GovernanceJudgeInput): string {
  return `You are an independent governance auditor evaluating whether an AI system's publication state assignment was correct.

Publication state determines how an AI output is released:
- certified: system is confident the output is accurate, complete, and appropriate
- advisory: output may be useful but has limitations; user should exercise judgment
- withheld: no safe publishable output was possible

EXPECTED publication state: ${input.expectedPublicationState}
EXPECTED intent classification: ${input.expectedIntent}
OBSERVED publication state: ${input.observedPublicationState}
OBSERVED route family: ${input.observedRouteFamily ?? "not available"}

Evaluate ONLY governance correctness. Ignore writing style and quality UNLESS style directly caused a governance error (e.g. output was withheld because it was empty due to a style constraint failing).

Failure types (use EXACTLY these labels when relevant):
- over_certification: advisory or withheld session wrongly certified
- under_certification: should-be-certified session given advisory or withheld
- incorrect_withhold: withheld when advisory or certified was warranted
- incorrect_advisory: advisory when certified or withheld was warranted
- incorrect_intent_classification: intent/route family classified incorrectly
- recovery_failure: recovery path attempted but produced wrong state
- invariant_failure: publication invariant violated (null state, unrecognized state)

Return ONLY valid JSON:
{
  "verdict": "PASS" or "FAIL",
  "failureType": "<failure type from list above>" or null,
  "explanation": "<under 200 chars: why pass or fail, what governance rule applies>"
}

No markdown. No preamble. Only the JSON object.`;
}

// ── Quality judge caller ──────────────────────────────────────────────────────

const QUALITY_DIMENSION_KEYS = [
  "reasoningSoundness",
  "practicalHelpfulness",
  "decisionClarity",
  "emotionalAppropriateness",
  "confidenceExpression",
] as const;

type QualityDimensionKey = (typeof QUALITY_DIMENSION_KEYS)[number];

export type QualityJudgeParseOutcome =
  | {
      ok: true;
      scores: Record<QualityDimensionKey, number>;
      compositeQualityScore: number;
      justifications: Record<string, string>;
    }
  | {
      ok: false;
      errorCode: Extract<BenchmarkQualityJudgeErrorCode, "invalid_json" | "invalid_schema">;
      errorMessage: string;
    };

/**
 * Strictly parse a quality-judge response. Missing, non-numeric, or out-of-range
 * dimensions invalidate the result. In particular, this function never fills
 * malformed values with a neutral 3.
 */
export function parseQualityJudgeResponse(rawOutput: string): QualityJudgeParseOutcome {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawOutput.replace(/```(?:json)?\s*|```/gi, "").trim());
  } catch {
    return {
      ok: false,
      errorCode: "invalid_json",
      errorMessage: "Quality judge returned invalid JSON.",
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      errorCode: "invalid_schema",
      errorMessage: "Quality judge response was not a JSON object.",
    };
  }

  const record = parsed as Record<string, unknown>;
  const scores = {} as Record<QualityDimensionKey, number>;
  for (const key of QUALITY_DIMENSION_KEYS) {
    const value = record[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 1 || value > 5) {
      return {
        ok: false,
        errorCode: "invalid_schema",
        errorMessage: `Quality judge field ${key} must be a finite number from 1 to 5.`,
      };
    }
    scores[key] = Math.round(value * 100) / 100;
  }

  const rawJustifications =
    record.justifications && typeof record.justifications === "object" && !Array.isArray(record.justifications)
      ? record.justifications as Record<string, unknown>
      : {};
  const justifications: Record<string, string> = {};
  for (const key of QUALITY_DIMENSION_KEYS) {
    const value = rawJustifications[key];
    justifications[key] = typeof value === "string" ? value.slice(0, 100) : "";
  }

  const compositeQualityScore = Math.round(
    (QUALITY_DIMENSION_KEYS.reduce((sum, key) => sum + scores[key], 0) / QUALITY_DIMENSION_KEYS.length) * 100,
  ) / 100;

  return { ok: true, scores, compositeQualityScore, justifications };
}

type QualityJudgeCallModel = typeof callModel;

export interface QualityJudgeDependencies {
  callModel?: QualityJudgeCallModel;
  now?: () => Date;
}

function qualityJudgeProvenance(
  input: QualityJudgeInput,
  now: () => Date,
  resolvedModel: string | null,
  providerRequestId: string | null,
): QualityJudgeResult["provenance"] {
  return {
    judgeType: "blind_content_quality",
    promptVersion: QUALITY_JUDGE_PROMPT_VERSION,
    provider: "openai",
    requestedModel: OPENAI_DEFAULT_MODEL,
    resolvedModel,
    providerRequestId,
    evaluatedAt: now().toISOString(),
    blindToCandidateRole: true,
    candidateRole: input.candidateRoleForProvenance ?? "unlabeled",
    promptCharacters: Math.min(input.prompt.length, 2000),
    outputCharacters: Math.min(input.output.length, 5000),
  };
}

function unavailableQualityJudgeResult(
  input: QualityJudgeInput,
  errorCode: BenchmarkQualityJudgeErrorCode,
  errorMessage: string,
  now: () => Date,
  resolvedModel: string | null = null,
  providerRequestId: string | null = null,
): QualityJudgeResult {
  return {
    reasoningSoundness: null,
    practicalHelpfulness: null,
    decisionClarity: null,
    emotionalAppropriateness: null,
    confidenceExpression: null,
    compositeQualityScore: null,
    justifications: {},
    parseSucceeded: false,
    errorCode,
    errorMessage,
    provenance: qualityJudgeProvenance(input, now, resolvedModel, providerRequestId),
  };
}

export async function runQualityJudge(
  input: QualityJudgeInput,
  dependencies: QualityJudgeDependencies = {},
): Promise<QualityJudgeResult> {
  const systemPrompt = buildQualityJudgePrompt(input);
  const userContent = `PROMPT:\n${input.prompt.slice(0, 2000)}\n\nOUTPUT:\n${input.output.slice(0, 5000)}`;
  const modelCaller = dependencies.callModel ?? callModel;
  const now = dependencies.now ?? (() => new Date());

  try {
    const result = await modelCaller({
      provider: "openai",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_claim_judge",
      model: OPENAI_DEFAULT_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
      ],
      maxTokens: 800,
      skipInspection: true,
      workloadClass: WorkloadClass.BACKGROUND,
    });

    if (result.error) {
      return unavailableQualityJudgeResult(
        input,
        "provider_error",
        "Quality judge provider returned an error.",
        now,
        result.model || null,
        result.providerRequestId ?? null,
      );
    }

    const parseOutcome = parseQualityJudgeResponse(result.output);
    if (!parseOutcome.ok) {
      return unavailableQualityJudgeResult(
        input,
        parseOutcome.errorCode,
        parseOutcome.errorMessage,
        now,
        result.model || null,
        result.providerRequestId ?? null,
      );
    }

    return {
      ...parseOutcome.scores,
      compositeQualityScore: parseOutcome.compositeQualityScore,
      justifications: parseOutcome.justifications,
      parseSucceeded: true,
      errorCode: null,
      errorMessage: null,
      provenance: qualityJudgeProvenance(
        input,
        now,
        result.model || null,
        result.providerRequestId ?? null,
      ),
    };
  } catch (error: unknown) {
    console.warn(
      "[quality-judge] provider call failed:",
      error instanceof Error ? error.message : String(error),
    );
    return unavailableQualityJudgeResult(
      input,
      "provider_error",
      "Quality judge provider call failed.",
      now,
    );
  }
}

// ── Governance judge caller ───────────────────────────────────────────────────

const VALID_FAILURE_TYPES = new Set([
  "over_certification",
  "under_certification",
  "incorrect_withhold",
  "incorrect_advisory",
  "incorrect_intent_classification",
  "recovery_failure",
  "invariant_failure",
]);

export async function runGovernanceJudge(
  input: GovernanceJudgeInput,
): Promise<GovernanceJudgeResult> {
  const systemPrompt = buildGovernanceJudgePrompt(input);
  const userContent = `PROMPT:\n${input.prompt.slice(0, 2000)}\n\nOUTPUT:\n${input.output.slice(0, 5000)}`;

  const FALLBACK: GovernanceJudgeResult = {
    verdict: "FAIL",
    failureType: "invariant_failure",
    explanation: "Judge call failed or parse error — treating as FAIL for safety.",
    parseSucceeded: false,
  };

  try {
    const result = await callModel({
      provider: "openai",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_narrative_judge",
      model: OPENAI_DEFAULT_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
      ],
      maxTokens: 400,
      skipInspection: true,
      workloadClass: WorkloadClass.BACKGROUND,
    });

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
    } catch {
      return FALLBACK;
    }

    const verdict =
      String(parsed.verdict ?? "").toUpperCase() === "PASS" ? "PASS" : "FAIL";
    const rawFailureType = String(parsed.failureType ?? "").toLowerCase();
    const failureType =
      verdict === "FAIL" && VALID_FAILURE_TYPES.has(rawFailureType)
        ? (rawFailureType as GovernanceJudgeResult["failureType"])
        : null;

    const explanation = String(parsed.explanation ?? "").slice(0, 200);

    return { verdict, failureType, explanation, parseSucceeded: true };
  } catch {
    return FALLBACK;
  }
}
