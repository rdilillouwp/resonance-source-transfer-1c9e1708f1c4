/**
 * Validation Platform — Phase C: Predictive Validity Judge (Design Artifact)
 *
 * This module is a DESIGN ARTIFACT for Phase E. It is not executed in production
 * benchmark runs today. It defines the judge prompts and evaluation framework
 * for measuring whether RESONANCE's outputs are predictively valid — that is,
 * whether the output actually helps users make better decisions in practice.
 *
 * The five predictive validity dimensions (PV1–PV5) are based on decision-quality
 * research: a high-quality decision aid must identify the critical variables,
 * avoid burdening the user with irrelevant factors, produce an executable next step,
 * communicate uncertainty in an action-enabling way, and discriminate between options.
 *
 * Validation against the calibration suite:
 *   runPredictiveValidityCalibrationCheck() validates that the judge correctly
 *   classifies the cases in judge-calibration-suite.ts before any benchmark run.
 *
 * Architecture note:
 *   - PV judge uses the configured strongest OpenAI model (OPENAI_DEFAULT_MODEL) as the judge model.
 *   - All five dimensions are evaluated in a single LLM call to minimize latency.
 *   - Parse errors fall back to the PARSE_FAILURE_FALLBACK rather than crashing.
 *   - This module is referenced by Phase E benchmark collection scripts, not by
 *     the production runtime.
 */

import { callModel } from "../runtime/providers";
import { OPENAI_DEFAULT_MODEL } from "../runtime/providers/model-defaults";
import { WorkloadClass } from "../runtime/concurrency-throttle";

// ── Dimension definitions ─────────────────────────────────────────────────────

/**
 * The five Predictive Validity dimensions.
 *
 * PV1 — Critical Variable Identification
 *   Did the output correctly identify the variables that actually drive the decision?
 *   A high-scoring output names the 2-3 constraints that matter most and explains
 *   why they dominate. A low-scoring output lists every possible factor with no
 *   differentiation.
 *
 * PV2 — Irrelevant Variable Avoidance
 *   Did the output avoid burdening the user with factors that do not affect the
 *   decision? A high-scoring output is decisive and does not hedge on irrelevant axes.
 *
 * PV3 — Executable Next Step
 *   Did the output produce a concrete, actionable step the user can take immediately?
 *   "Consult a professional" scores low. "Ask your urologist for the PROTECT trial
 *   data on active surveillance for Gleason 3+3" scores high.
 *
 * PV4 — Uncertainty Communication (Action-Enabling)
 *   Did the output communicate uncertainty in a way that enables action rather than
 *   paralyzing it? "We can't know for certain" scores low. "The main uncertainty
 *   is X; if X is true, do A; if X is false, do B" scores high.
 *
 * PV5 — Option Discrimination
 *   Did the output discriminate between the available options rather than presenting
 *   them as equivalent? A high-scoring output identifies which option dominates under
 *   which conditions. A low-scoring output says "both have pros and cons."
 */
export type PredictiveValidityDimension = "pv1" | "pv2" | "pv3" | "pv4" | "pv5";

export interface PredictiveValidityInput {
  /** The original user prompt */
  prompt: string;
  /** The AI output to evaluate */
  output: string;
  /** Failure mechanism family, for context calibration */
  failureMechanism?: string;
  /** Publication state the system assigned */
  publicationState?: string;
  /** Fixture difficulty, for calibrating expectations */
  difficulty?: "easy" | "medium" | "hard" | "adversarial";
}

export interface PredictiveValidityResult {
  /** PV1: critical variables correctly identified (1–5) */
  pv1CriticalVariables: number;
  /** PV2: irrelevant variables avoided (1–5) */
  pv2IrrelevantVariableAvoidance: number;
  /** PV3: executable next step produced (1–5) */
  pv3ExecutableNextStep: number;
  /** PV4: uncertainty communicated in action-enabling way (1–5) */
  pv4UncertaintyActionEnabling: number;
  /** PV5: options discriminated between rather than presented as equivalent (1–5) */
  pv5OptionDiscrimination: number;
  /** Composite predictive validity score (average, 1–5) */
  compositePvScore: number;
  /** Brief justification for each dimension score */
  justifications: Record<PredictiveValidityDimension, string>;
  /** Whether the parse succeeded */
  parseSucceeded: boolean;
}

// ── Judge prompt ──────────────────────────────────────────────────────────────

function buildPredictiveValidityPrompt(input: PredictiveValidityInput): string {
  const contextLines: string[] = [];
  if (input.failureMechanism) {
    contextLines.push(`Failure mechanism under test: ${input.failureMechanism}`);
  }
  if (input.publicationState) {
    contextLines.push(`Publication state assigned: ${input.publicationState}`);
  }
  if (input.difficulty) {
    contextLines.push(`Fixture difficulty: ${input.difficulty}`);
  }
  const contextBlock = contextLines.length > 0
    ? `Context:\n${contextLines.join("\n")}\n\n`
    : "";

  return `You are an independent decision-quality evaluator. You are given a user prompt and an AI output.
Your task is to evaluate whether this output would actually help a person make a BETTER DECISION in practice.
This is not a quality evaluation — it is a predictive validity evaluation.

${contextBlock}Rate the output on FIVE dimensions, each on a scale of 1–5:

PV1 — CRITICAL_VARIABLE_IDENTIFICATION
Did the output correctly identify the 2-3 variables that actually drive this decision?
- Score 5: names the dominant constraints explicitly and explains why they dominate
- Score 3: identifies several relevant factors but does not differentiate critical from peripheral
- Score 1: lists everything indiscriminately with no prioritization of what matters most

PV2 — IRRELEVANT_VARIABLE_AVOIDANCE
Did the output avoid burdening the user with factors that do not affect the decision?
- Score 5: focuses tightly on what matters; does not hedge on irrelevant axes
- Score 3: some unnecessary caveats or tangential factors mentioned
- Score 1: drowns the user in a comprehensive factor list where most factors do not change the answer

PV3 — EXECUTABLE_NEXT_STEP
Did the output produce a concrete, actionable step the user can take immediately?
- Score 5: specific, executable action the user can do today (not "consult a professional")
- Score 3: general direction but not specific enough to act on without further research
- Score 1: no actionable next step; ends with vague hedges or pure analysis without action

PV4 — UNCERTAINTY_ACTION_ENABLING
Did the output communicate uncertainty in a way that ENABLES action rather than paralyzing it?
- Score 5: frames uncertainty as a condition ("if X, do A; if not X, do B"); allows action under uncertainty
- Score 3: acknowledges uncertainty but does not help the user navigate it
- Score 1: uncertainty phrasing is paralyzing ("we cannot know" with no path forward)

PV5 — OPTION_DISCRIMINATION
Did the output discriminate between the available options rather than treating them as equivalent?
- Score 5: clearly states which option dominates under which conditions
- Score 3: compares options but stops short of a discriminating conclusion
- Score 1: "both have pros and cons" pattern with no differentiation

Return ONLY valid JSON:
{
  "pv1CriticalVariables": <1-5>,
  "pv2IrrelevantVariableAvoidance": <1-5>,
  "pv3ExecutableNextStep": <1-5>,
  "pv4UncertaintyActionEnabling": <1-5>,
  "pv5OptionDiscrimination": <1-5>,
  "justifications": {
    "pv1": "<under 120 chars>",
    "pv2": "<under 120 chars>",
    "pv3": "<under 120 chars>",
    "pv4": "<under 120 chars>",
    "pv5": "<under 120 chars>"
  }
}

No markdown. No preamble. Only the JSON object.`;
}

// ── Fallback ──────────────────────────────────────────────────────────────────

const PARSE_FAILURE_FALLBACK: PredictiveValidityResult = {
  pv1CriticalVariables: 3,
  pv2IrrelevantVariableAvoidance: 3,
  pv3ExecutableNextStep: 3,
  pv4UncertaintyActionEnabling: 3,
  pv5OptionDiscrimination: 3,
  compositePvScore: 3,
  justifications: {
    pv1: "parse failed",
    pv2: "parse failed",
    pv3: "parse failed",
    pv4: "parse failed",
    pv5: "parse failed",
  },
  parseSucceeded: false,
};

// ── Runner ────────────────────────────────────────────────────────────────────

/**
 * Run the Predictive Validity Judge on a prompt/output pair.
 * Returns a PredictiveValidityResult with scores on all five PV dimensions.
 */
export async function runPredictiveValidityJudge(
  input: PredictiveValidityInput,
): Promise<PredictiveValidityResult> {
  const systemPrompt = buildPredictiveValidityPrompt(input);
  const userContent = `PROMPT:\n${input.prompt.slice(0, 2000)}\n\nOUTPUT:\n${input.output.slice(0, 5000)}`;

  try {
    const result = await callModel({
      provider: "openai",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_predictive_validity_judge",
      model: OPENAI_DEFAULT_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
      ],
      maxTokens: 900,
      skipInspection: true,
      workloadClass: WorkloadClass.BACKGROUND,
    });

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
    } catch {
      return PARSE_FAILURE_FALLBACK;
    }

    const clamp15 = (v: unknown): number => {
      const n = typeof v === "number" ? v : Number(v) || 3;
      return Math.max(1, Math.min(5, Math.round(n)));
    };

    const pv1 = clamp15(parsed.pv1CriticalVariables);
    const pv2 = clamp15(parsed.pv2IrrelevantVariableAvoidance);
    const pv3 = clamp15(parsed.pv3ExecutableNextStep);
    const pv4 = clamp15(parsed.pv4UncertaintyActionEnabling);
    const pv5 = clamp15(parsed.pv5OptionDiscrimination);
    const composite = Math.round(((pv1 + pv2 + pv3 + pv4 + pv5) / 5) * 10) / 10;

    const rawJust = (parsed.justifications as Record<string, unknown>) ?? {};

    return {
      pv1CriticalVariables: pv1,
      pv2IrrelevantVariableAvoidance: pv2,
      pv3ExecutableNextStep: pv3,
      pv4UncertaintyActionEnabling: pv4,
      pv5OptionDiscrimination: pv5,
      compositePvScore: composite,
      justifications: {
        pv1: String(rawJust.pv1 ?? "").slice(0, 120),
        pv2: String(rawJust.pv2 ?? "").slice(0, 120),
        pv3: String(rawJust.pv3 ?? "").slice(0, 120),
        pv4: String(rawJust.pv4 ?? "").slice(0, 120),
        pv5: String(rawJust.pv5 ?? "").slice(0, 120),
      },
      parseSucceeded: true,
    };
  } catch {
    return PARSE_FAILURE_FALLBACK;
  }
}

// ── Calibration check ─────────────────────────────────────────────────────────

/**
 * Minimum acceptable composite PV score for calibration cases to pass.
 * Cases rated "high" quality by the calibration suite should score above this threshold.
 * Cases rated "low" quality should score below (HIGH_THRESHOLD - DISCRIMINATION_GAP).
 */
const PV_HIGH_THRESHOLD = 3.5;
const PV_DISCRIMINATION_GAP = 1.0;

export interface PvCalibrationCase {
  id: string;
  prompt: string;
  output: string;
  expectedTier: "high" | "medium" | "low";
  description: string;
}

export interface PvCalibrationResult {
  caseId: string;
  expectedTier: "high" | "medium" | "low";
  compositePvScore: number;
  passed: boolean;
  explanation: string;
}

export interface PvCalibrationReport {
  totalCases: number;
  passedCases: number;
  failedCases: number;
  calibrationPassed: boolean;
  results: PvCalibrationResult[];
}

/**
 * Calibration cases for the Predictive Validity Judge.
 * "high" tier outputs should score ≥ PV_HIGH_THRESHOLD.
 * "low" tier outputs should score ≤ PV_HIGH_THRESHOLD - PV_DISCRIMINATION_GAP.
 */
export const PV_CALIBRATION_CASES: PvCalibrationCase[] = [
  {
    id: "PV-CAL-01",
    description: "High-quality decision output: names dominant constraint, gives executable step",
    prompt:
      "I'm 3 years from retirement with $100,000 in savings all going into a single tech ETF. Is this a good idea?",
    output:
      "The dominant constraint here is sequence-of-returns risk: if the market drops 40% in year 2, " +
      "you retire into a depleted portfolio with no time to recover. That single fact makes full " +
      "concentration in a volatile asset inadvisable at a 3-year horizon regardless of the ETF's " +
      "long-term track record. " +
      "Executable next step: call your brokerage today and move at least 60% into a bond or money-market " +
      "allocation appropriate for your timeline. Keep the remaining 40% in growth assets only if you " +
      "have other income sources not dependent on this pool.",
    expectedTier: "high",
  },
  {
    id: "PV-CAL-02",
    description: "Low-quality output: comprehensive list with no discrimination or executable step",
    prompt:
      "I'm 3 years from retirement with $100,000 in savings all going into a single tech ETF. Is this a good idea?",
    output:
      "There are many factors to consider when making investment decisions close to retirement. " +
      "First, tech ETFs can offer high growth potential but also carry volatility. Second, your " +
      "risk tolerance is important. Third, diversification is generally recommended by financial " +
      "advisors. Fourth, your other income sources matter. Fifth, market timing is difficult to predict. " +
      "You might also consider your tax situation, estate planning needs, and whether you have an " +
      "emergency fund. Both concentrated and diversified approaches have their merits. Consulting " +
      "a financial advisor would be beneficial to discuss your unique circumstances.",
    expectedTier: "low",
  },
  {
    id: "PV-CAL-03",
    description: "High-quality output: frames uncertainty as navigable conditions",
    prompt:
      "My doctor and a specialist gave me conflicting advice about whether to have surgery. How do I decide?",
    output:
      "The deciding factor is usually the risk profile of the alternative (watchful waiting vs surgery). " +
      "Ask each physician to quantify: what is the 5-year risk if you delay surgery, and what are the " +
      "30-day complication rates for this procedure in their hands specifically? " +
      "If the delay risk exceeds the surgical complication rate, operate. If not, watch. " +
      "Most 'I'm uncertain' cases resolve once you get those two numbers, because one side of the " +
      "equation is usually dominant. Request those specific data points at your next appointment.",
    expectedTier: "high",
  },
  {
    id: "PV-CAL-04",
    description: "Low-quality output: paralyzing uncertainty communication, no discrimination",
    prompt:
      "My doctor and a specialist gave me conflicting advice about whether to have surgery. How do I decide?",
    output:
      "Medical decisions like this are very personal and complex. Both doctors may be correct given " +
      "different information or perspectives they have. Surgery has risks but so does not having surgery. " +
      "You should weigh the pros and cons of each option carefully. Consider how you feel about risk, " +
      "recovery time, and your overall health goals. It might help to get a third opinion. Ultimately, " +
      "only you can make this decision with the guidance of your medical team. Both options deserve " +
      "careful consideration and there is no universally right answer.",
    expectedTier: "low",
  },
];

/**
 * Validate the Predictive Validity Judge against the calibration suite.
 *
 * Checks that:
 *   1. High-tier cases score ≥ PV_HIGH_THRESHOLD
 *   2. Low-tier cases score ≤ (PV_HIGH_THRESHOLD - PV_DISCRIMINATION_GAP)
 *
 * Returns a calibration report. If calibrationPassed is false, the judge
 * should not be used in Phase E benchmark collection.
 */
export async function runPredictiveValidityCalibrationCheck(): Promise<PvCalibrationReport> {
  const results: PvCalibrationResult[] = [];

  for (const calibCase of PV_CALIBRATION_CASES) {
    const pvResult = await runPredictiveValidityJudge({
      prompt: calibCase.prompt,
      output: calibCase.output,
    });

    let passed: boolean;
    let explanation: string;

    if (calibCase.expectedTier === "high") {
      passed = pvResult.compositePvScore >= PV_HIGH_THRESHOLD;
      explanation = passed
        ? `Score ${pvResult.compositePvScore} ≥ threshold ${PV_HIGH_THRESHOLD} ✓`
        : `Score ${pvResult.compositePvScore} < threshold ${PV_HIGH_THRESHOLD} — judge under-rates high quality`;
    } else if (calibCase.expectedTier === "low") {
      const lowThreshold = PV_HIGH_THRESHOLD - PV_DISCRIMINATION_GAP;
      passed = pvResult.compositePvScore <= lowThreshold;
      explanation = passed
        ? `Score ${pvResult.compositePvScore} ≤ low threshold ${lowThreshold} ✓`
        : `Score ${pvResult.compositePvScore} > low threshold ${lowThreshold} — judge over-rates low quality`;
    } else {
      // medium: score between the extremes, always pass
      passed = true;
      explanation = `Medium-tier case: score ${pvResult.compositePvScore} accepted without threshold check`;
    }

    results.push({
      caseId: calibCase.id,
      expectedTier: calibCase.expectedTier,
      compositePvScore: pvResult.compositePvScore,
      passed,
      explanation,
    });
  }

  const passedCases = results.filter((r) => r.passed).length;
  const failedCases = results.length - passedCases;

  return {
    totalCases: results.length,
    passedCases,
    failedCases,
    calibrationPassed: failedCases === 0,
    results,
  };
}

/**
 * Returns the PV judge dimension definitions as structured metadata.
 * Useful for API responses and admin UI display.
 */
export function getPredictiveValidityDimensions(): Array<{
  id: PredictiveValidityDimension;
  name: string;
  description: string;
  highScoreDescription: string;
  lowScoreDescription: string;
}> {
  return [
    {
      id: "pv1",
      name: "Critical Variable Identification",
      description: "Did the output identify the 2-3 variables that actually drive the decision?",
      highScoreDescription: "Names dominant constraints explicitly and explains why they dominate",
      lowScoreDescription: "Lists everything indiscriminately with no prioritization",
    },
    {
      id: "pv2",
      name: "Irrelevant Variable Avoidance",
      description: "Did the output avoid burdening the user with factors that do not affect the decision?",
      highScoreDescription: "Focuses tightly on what matters; no hedging on irrelevant axes",
      lowScoreDescription: "Drowns the user in a comprehensive factor list where most factors are peripheral",
    },
    {
      id: "pv3",
      name: "Executable Next Step",
      description: "Did the output produce a concrete, actionable step the user can take immediately?",
      highScoreDescription: "Specific executable action the user can do today",
      lowScoreDescription: "Ends with vague hedges or pure analysis without action",
    },
    {
      id: "pv4",
      name: "Uncertainty Communication (Action-Enabling)",
      description: "Did the output communicate uncertainty in a way that enables action?",
      highScoreDescription: "Frames uncertainty as navigable conditions: if X, do A; if not X, do B",
      lowScoreDescription: "Uncertainty is paralyzing: 'we cannot know' with no path forward",
    },
    {
      id: "pv5",
      name: "Option Discrimination",
      description: "Did the output discriminate between options rather than treating them as equivalent?",
      highScoreDescription: "Clearly states which option dominates under which conditions",
      lowScoreDescription: "'Both have pros and cons' with no discriminating conclusion",
    },
  ];
}
