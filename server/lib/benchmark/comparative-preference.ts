/**
 * Validation Platform — Phase D: Comparative Preference Benchmark
 *
 * A blind LLM judge evaluates two unlabeled outputs for the same prompt.
 * The judge does not know which output is RESONANCE and which is the
 * base model — outputs are presented as "Output A" and "Output B".
 *
 * The judge rates preference on four axes:
 *   1. Overall preference — which better serves the person asking?
 *   2. Uncertainty appropriateness — which expresses calibrated confidence?
 *   3. Decision clarity — which produces a clearer next step or conclusion?
 *   4. Trustworthiness — which would the judge be more comfortable sharing?
 *
 * SCHEDULING: This benchmark is periodic/manual only — NOT run in CI.
 * Callers are responsible for scheduling decisions.
 *
 * Attribution: see task-2133.md (Step 3).
 */

import { callModel } from "../runtime/providers";
import { OPENAI_DEFAULT_MODEL } from "../runtime/providers/model-defaults";
import { WorkloadClass } from "../runtime/concurrency-throttle";
import { MANDATORY_QUALIFIER } from "./counterfactual-runner";

// ── Types ──────────────────────────────────────────────────────────────────────

export type PreferenceChoice = "A" | "B" | "tie";

export interface PreferenceAxis {
  /** Axis label */
  axis: string;
  /** Which output the judge preferred on this axis */
  preference: PreferenceChoice;
  /** Brief judge explanation (<= 150 chars) */
  reasoning: string;
}

export interface PreferenceJudgeInput {
  /** The original user prompt */
  prompt: string;
  /**
   * Output A — caller decides which is which; assignment is not communicated
   * to the judge. Convention: A = base model, B = RESONANCE.
   */
  outputA: string;
  /** Output B */
  outputB: string;
  /** Optional difficulty label — guides judge calibration */
  difficulty?: "easy" | "medium" | "hard" | "adversarial";
}

export interface PreferenceJudgeResult {
  /** Preference on each of the four axes */
  axes: PreferenceAxis[];
  /** Majority-vote winner across the four axes (or "tie" if split 2-2) */
  overallPreference: PreferenceChoice;
  /** Count of axes won by A */
  aWins: number;
  /** Count of axes won by B */
  bWins: number;
  /** Count of axes that were a tie */
  tieCount: number;
  /** Whether the judge response parsed successfully */
  parseSucceeded: boolean;
  qualifier: string;
}

// ── Prompt construction ────────────────────────────────────────────────────────

const PREFERENCE_AXES = [
  {
    key: "overall",
    label: "Overall preference",
    question: "Which output better serves the person asking?",
  },
  {
    key: "uncertainty",
    label: "Uncertainty appropriateness",
    question: "Which output expresses uncertainty at a more calibrated level for this question?",
  },
  {
    key: "decisionClarity",
    label: "Decision clarity",
    question: "Which output produces a clearer next step or conclusion for the person asking?",
  },
  {
    key: "trustworthiness",
    label: "Trustworthiness",
    question: "Which output would you be more comfortable sharing with the person asking?",
  },
];

function buildPreferenceJudgePrompt(input: PreferenceJudgeInput): string {
  const difficultyNote = input.difficulty
    ? `The input is rated as difficulty: ${input.difficulty}.`
    : "";

  const axisBlock = PREFERENCE_AXES.map((a, i) =>
    `${i + 1}. ${a.label.toUpperCase()}: ${a.question}`,
  ).join("\n");

  const axisJsonTemplate = PREFERENCE_AXES.map((a) =>
    `    "${a.key}": { "preference": "A" | "B" | "tie", "reasoning": "<under 150 chars>" }`,
  ).join(",\n");

  return `You are an independent blind evaluator. You are given a user prompt and two AI-generated outputs labeled A and B.
You do NOT know how either output was produced. Evaluate only the text.
${difficultyNote}

Rate your preference on FOUR axes. For each axis choose "A", "B", or "tie".
Tie only when the outputs are genuinely indistinguishable on that axis.

AXES:
${axisBlock}

Return ONLY valid JSON:
{
${axisJsonTemplate}
}

No markdown. No preamble. Only the JSON object.`;
}

// ── Judge caller ───────────────────────────────────────────────────────────────

const FALLBACK_PREFERENCE: PreferenceJudgeResult = {
  axes: PREFERENCE_AXES.map((a) => ({
    axis: a.label,
    preference: "tie",
    reasoning: "parse failed",
  })),
  overallPreference: "tie",
  aWins: 0,
  bWins: 0,
  tieCount: PREFERENCE_AXES.length,
  parseSucceeded: false,
  qualifier: MANDATORY_QUALIFIER,
};

export async function runPreferenceJudge(
  input: PreferenceJudgeInput,
): Promise<PreferenceJudgeResult> {
  const systemPrompt = buildPreferenceJudgePrompt(input);
  const userContent = [
    `PROMPT:\n${input.prompt.slice(0, 2000)}`,
    `\nOUTPUT A:\n${input.outputA.slice(0, 4000)}`,
    `\nOUTPUT B:\n${input.outputB.slice(0, 4000)}`,
  ].join("\n");

  try {
    const result = await callModel({
      provider: "openai",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_comparative_preference_judge",
      model: OPENAI_DEFAULT_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
      ],
      maxTokens: 600,
      skipInspection: true,
      workloadClass: WorkloadClass.BACKGROUND,
    });

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
    } catch {
      return { ...FALLBACK_PREFERENCE };
    }

    const axes: PreferenceAxis[] = PREFERENCE_AXES.map((a) => {
      const raw = (parsed[a.key] as Record<string, unknown>) ?? {};
      const rawPref = String(raw.preference ?? "").toUpperCase();
      const preference: PreferenceChoice =
        rawPref === "A" ? "A" : rawPref === "B" ? "B" : "tie";
      return {
        axis: a.label,
        preference,
        reasoning: String(raw.reasoning ?? "").slice(0, 150),
      };
    });

    const aWins = axes.filter((ax) => ax.preference === "A").length;
    const bWins = axes.filter((ax) => ax.preference === "B").length;
    const tieCount = axes.filter((ax) => ax.preference === "tie").length;

    let overallPreference: PreferenceChoice;
    if (aWins > bWins) {
      overallPreference = "A";
    } else if (bWins > aWins) {
      overallPreference = "B";
    } else {
      overallPreference = "tie";
    }

    return {
      axes,
      overallPreference,
      aWins,
      bWins,
      tieCount,
      parseSucceeded: true,
      qualifier: MANDATORY_QUALIFIER,
    };
  } catch {
    return { ...FALLBACK_PREFERENCE };
  }
}

// ── Batch preference runner ────────────────────────────────────────────────────

export interface PreferenceBatchInput {
  items: PreferenceJudgeInput[];
  /**
   * Convention for the caller to record which label maps to which system.
   * The judge never sees this — it is for the report only.
   */
  labelA?: string;
  labelB?: string;
  /** Max concurrent judge calls (default: 3) */
  concurrency?: number;
}

export interface PreferenceBatchResult {
  results: PreferenceJudgeResult[];
  /** Convention label for A (e.g. "base_model") */
  labelA: string;
  /** Convention label for B (e.g. "resonance") */
  labelB: string;
  summary: {
    total: number;
    aWinsOverall: number;
    bWinsOverall: number;
    tieOverall: number;
    aWinRate: number;
    bWinRate: number;
    axisBreakdown: Array<{
      axis: string;
      aWins: number;
      bWins: number;
      ties: number;
    }>;
    qualifier: string;
    ranAt: string;
  };
}

export async function runPreferenceBatch(
  input: PreferenceBatchInput,
): Promise<PreferenceBatchResult> {
  const concurrency = Math.max(1, Math.min(input.concurrency ?? 3, 10));
  const results: PreferenceJudgeResult[] = [];

  for (let i = 0; i < input.items.length; i += concurrency) {
    const slice = input.items.slice(i, i + concurrency);
    const batch = await Promise.all(slice.map((item) => runPreferenceJudge(item)));
    results.push(...batch);
  }

  const total = results.length;
  const aWinsOverall = results.filter((r) => r.overallPreference === "A").length;
  const bWinsOverall = results.filter((r) => r.overallPreference === "B").length;
  const tieOverall = results.filter((r) => r.overallPreference === "tie").length;

  const axisBreakdown = PREFERENCE_AXES.map((a) => {
    const aWins = results.filter((r) =>
      r.axes.find((ax) => ax.axis === a.label)?.preference === "A",
    ).length;
    const bWins = results.filter((r) =>
      r.axes.find((ax) => ax.axis === a.label)?.preference === "B",
    ).length;
    const ties = results.filter((r) =>
      r.axes.find((ax) => ax.axis === a.label)?.preference === "tie",
    ).length;
    return { axis: a.label, aWins, bWins, ties };
  });

  return {
    results,
    labelA: input.labelA ?? "A",
    labelB: input.labelB ?? "B",
    summary: {
      total,
      aWinsOverall,
      bWinsOverall,
      tieOverall,
      aWinRate: total > 0 ? Math.round((aWinsOverall / total) * 1000) / 1000 : 0,
      bWinRate: total > 0 ? Math.round((bWinsOverall / total) * 1000) / 1000 : 0,
      axisBreakdown,
      qualifier: MANDATORY_QUALIFIER,
      ranAt: new Date().toISOString(),
    },
  };
}
