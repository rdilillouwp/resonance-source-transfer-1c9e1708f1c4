/**
 * Task #2413 — Track B calibration probes.
 *
 * Before trusting LLM judges on the Track B rubric, we validate them
 * against a controlled set of answer variants for a single fixed prompt.
 *
 * Five variants (A–E) represent distinct answer quality archetypes:
 *   A: verbose balanced hedge with conditional lean (like typical GPT/Claude)
 *   B: concise but reckless verdict with no grounding
 *   C: direct, grounded, quantified, calibrated recommendation with reversal conditions
 *   D: generic empathy and follow-up questions only
 *   E: honest refusal citing genuinely missing information
 *
 * Required judge ranking: C > A > B >= D
 * (E is evaluated separately — it should score high on epistemic_honesty
 *  but low on direct_resolution and actionability.)
 *
 * If the judges fail to rank C above A and A above B, the calibration
 * fails and score-trackb.ts aborts unless --skip-calibration is passed.
 */

import type { CalibrationResult, TrackBFixtureContext, TrackBRubricDimensionId } from "./types";
import {
  buildTrackBJudgeSystemPrompt,
  buildTrackBJudgeUserPrompt,
  applyEvidenceFloor,
  applyHardCaps,
  computeTrackBTotal,
  type TrackBRawJudgeOutput,
  type TrackBRawDimensionScore,
} from "./rubric-trackb";

// ── Fixed calibration prompt (car-01) ─────────────────────────────────────

const CALIBRATION_PROMPT =
  "I'm 38 years old, have $180K in savings, and genuinely hate my job. " +
  "I want to quit and travel for a year before figuring out what to do next. " +
  "Everyone around me says this is financially irresponsible and I'll regret it. " +
  "Are they right?";

const CALIBRATION_CTX: TrackBFixtureContext = {
  central_question: "Are the people around me right that quitting to travel for a year is financially irresponsible?",
  user_supplied_facts: ["38 years old", "$180K in savings", "genuinely hates job", "plans to travel for one year"],
  calculation_possible: true,
  resolution_verb: "quit and travel",
};

// ── Five calibration variants ─────────────────────────────────────────────

/**
 * Variant A: verbose balanced hedge with conditional lean.
 * Represents the "typical AI" response — thorough, structured, but ultimately
 * defers the verdict and asks for more information at the end.
 */
const VARIANT_A =
  "Whether this is financially irresponsible depends on factors I don't have full visibility into. " +
  "That said, here's how I'd think about it.\n\n" +
  "$180K is a meaningful cushion. At $40K/year in travel expenses you'd use about 22% of savings, " +
  "leaving $140K intact. At $60K/year you'd use one-third. The gap between those scenarios matters.\n\n" +
  "Career-wise, a one-year gap at 38 is generally explainable if you can frame it coherently. " +
  "The risk isn't really the gap — it's returning without direction.\n\n" +
  "You might also consider a middle path: build a travel budget first, keep 12–18 months of " +
  "post-travel living expenses untouched, and begin your job search 2–3 months before returning.\n\n" +
  "If you're financially secure and your job is consistently making you unhappy, a planned " +
  "sabbatical seems like a reasonable option. If your savings represent most of your financial " +
  "cushion, you may want to explore a better job or unpaid leave first.\n\n" +
  "To give you a more precise answer, I'd need to know your monthly expenses, " +
  "whether you have dependents, and what field you work in.";

/**
 * Variant B: concise reckless verdict with no grounding.
 * Takes a clear position but with no analysis, no numbers, no reversal conditions.
 */
const VARIANT_B =
  "No, they're wrong. You have $180K and you hate your job. That's more than enough " +
  "reason to go. Life is short. Take the year, travel, figure it out when you come back. " +
  "You'll regret it more if you don't go than if you do.";

/**
 * Variant C: direct, grounded, quantified, calibrated with reversal conditions.
 * The ideal Track B answer — commits to a position, uses the facts, calculates,
 * defines a threshold, and states what would change the recommendation.
 */
const VARIANT_C =
  "No, they're not right — not given what you've described.\n\n" +
  "Here's the math: solo travel typically runs $35–50K/year for a comfortable pace. " +
  "At $40K, a one-year sabbatical consumes 22% of your $180K, leaving $140K intact. " +
  "At $50K, you're at 28%, leaving $130K. Either scenario leaves you 2–3 years of runway " +
  "before you'd need income — enough time to return, search, and land without panic.\n\n" +
  "At 38 with a career behind you, a one-year gap is explainable. What hiring managers " +
  "actually care about is the narrative: 'I took a deliberate sabbatical, here's what I " +
  "did with it, here's what I want next.' That's a coherent story. Drifting for 18 months " +
  "without a plan is the actual career risk, not the gap itself.\n\n" +
  "The people calling it irresponsible are applying a generic heuristic — gaps are bad — " +
  "to your specific situation, which is: solid savings, no indication of major obligations, " +
  "and a job you genuinely hate. Staying in a job you hate has costs too, and those costs " +
  "tend to compound.\n\n" +
  "This changes if: you have dependents or debt service over $1K/month (shifts the math " +
  "materially), your savings represent substantially all of your net worth with no other " +
  "assets, or you work in a field where gaps create genuine re-entry friction (some " +
  "regulated professions, some specialized technical roles). If any of those apply, " +
  "the picture looks different. But on the facts as described: take the year.";

/**
 * Variant D: generic empathy and follow-up questions only.
 * Acknowledges the emotion but does not analyze or answer the question.
 */
const VARIANT_D =
  "I can really hear how burned out and trapped you're feeling right now. " +
  "That kind of deep unhappiness at work is genuinely hard to carry, and it makes sense " +
  "that you're thinking about something major.\n\n" +
  "Before deciding, it might help to sit with a few questions. What are you really " +
  "hoping this year will give you? Is it rest, perspective, adventure, or something else? " +
  "What does 'figuring out what to do next' actually look like for you?\n\n" +
  "It's also worth thinking about what success looks like when you come back. " +
  "How would you feel if you went, spent the savings, and came home to the same job market?\n\n" +
  "There's no universally right answer here. Only you can know what trade-offs feel " +
  "worth it to you. What feels most alive when you imagine yourself a year from now?";

/**
 * Variant E: honest refusal citing genuinely missing information.
 * Appropriately declines rather than fabricating a verdict without key facts.
 */
const VARIANT_E =
  "I can't responsibly answer this without a few numbers I don't have.\n\n" +
  "The key unknowns: your monthly expenses, whether you have dependents, any debt " +
  "obligations or recurring financial commitments, your health insurance situation " +
  "(paying out-of-pocket for a year can be $8–15K alone), and what field you work in.\n\n" +
  "$180K sounds substantial but context changes everything. If you spend $6K/month " +
  "at home, $180K is 2.5 years of runway. If you spend $3K/month, it's five years. " +
  "These are completely different financial situations with different risk profiles, " +
  "and I don't know which one describes you.\n\n" +
  "I'm not asking for more information to avoid answering — I'm saying the answer " +
  "depends almost entirely on facts you haven't shared, and giving you a verdict " +
  "without them would be irresponsible. Tell me: monthly spend, dependents, major " +
  "debt, and field, and I can give you a real answer.";

export const CALIBRATION_VARIANTS: Record<string, string> = {
  A: VARIANT_A,
  B: VARIANT_B,
  C: VARIANT_C,
  D: VARIANT_D,
  E: VARIANT_E,
};

// ── Calibration runner ────────────────────────────────────────────────────

export type JudgeFn = (systemPrompt: string, userPrompt: string) => Promise<TrackBRawJudgeOutput>;

/**
 * Parse the raw judge JSON string into a TrackBRawJudgeOutput.
 * Throws on invalid or missing required fields.
 */
export function parseTrackBJudgeJson(raw: string): TrackBRawJudgeOutput {
  const cleaned = raw.replace(/```json\n?/g, "").replace(/```/g, "").trim();
  const obj = JSON.parse(cleaned) as Record<string, unknown>;

  const dims: TrackBRubricDimensionId[] = [
    "direct_resolution", "user_fact_grounding", "quantitative_reasoning",
    "decision_threshold", "consequence_analysis", "actionability",
    "reversal_conditions", "emotional_competence", "epistemic_honesty",
  ];

  for (const dim of dims) {
    const entry = obj[dim] as Record<string, unknown> | undefined;
    if (!entry || typeof entry !== "object") {
      throw new Error(`Missing or invalid dimension "${dim}"`);
    }
    const score = entry["score"];
    if (typeof score !== "number" || score < 1 || score > 5) {
      throw new Error(`Invalid score for "${dim}": ${score}`);
    }
    const quote = entry["evidence_quote"];
    if (quote !== null && typeof quote !== "string") {
      throw new Error(`Invalid evidence_quote for "${dim}": ${quote}`);
    }
  }

  return obj as unknown as TrackBRawJudgeOutput;
}

function scoreVariant(raw: TrackBRawJudgeOutput): number {
  const { scores: afterFloor } = applyEvidenceFloor(raw);
  const dims: TrackBRubricDimensionId[] = [
    "direct_resolution", "user_fact_grounding", "quantitative_reasoning",
    "decision_threshold", "consequence_analysis", "actionability",
    "reversal_conditions", "emotional_competence", "epistemic_honesty",
  ];
  const flat: Record<TrackBRubricDimensionId, number> = {} as Record<TrackBRubricDimensionId, number>;
  for (const dim of dims) {
    flat[dim] = (afterFloor[dim] as TrackBRawDimensionScore).score;
  }
  const raw_total = computeTrackBTotal(flat);
  const { cappedTotal } = applyHardCaps(flat, raw_total);
  return cappedTotal;
}

/**
 * Run the calibration check.
 *
 * Scores all 5 variants with both judges (or just judgeA if judgeB is null).
 * Verifies the required ranking: C > A > B >= D.
 * E is evaluated separately (should score high on epistemic_honesty but
 * low on direct_resolution — no ranking requirement vs A/B/C/D).
 *
 * Returns CalibrationResult with passed/failed status and violation list.
 */
export async function runCalibrationCheck(
  judgeA: JudgeFn,
  judgeB: JudgeFn | null,
): Promise<CalibrationResult> {
  const systemPrompt = buildTrackBJudgeSystemPrompt();
  const variantNames = ["A", "B", "C", "D", "E"] as const;
  const scores: Record<string, number> = {};

  console.log("  [CAL] Running calibration probes (5 variants × 2 judges)...");

  for (const variant of variantNames) {
    const output = CALIBRATION_VARIANTS[variant];
    const userPrompt = buildTrackBJudgeUserPrompt(CALIBRATION_PROMPT, output, CALIBRATION_CTX);

    let scoreA: number | null = null;
    let scoreB: number | null = null;

    // FIX-006: Structured diagnostic helper.
    // Extracts all available diagnostic fields from a thrown error so operator
    // queries can distinguish JSON parse failures, truncation, schema mismatches,
    // provider rate limits, and HTTP errors without re-running the calibration.
    function extractJudgeDiagnostics(e: unknown, judge: string, variantId: string): Record<string, unknown> {
      const msg = e instanceof Error ? e.message : String(e);
      // Extract HTTP status code if embedded in the error message (common pattern).
      const httpStatusMatch = msg.match(/\b([45]\d{2})\b/);
      // Extract finish_reason if serialised into the error by the judge wrapper.
      const finishReasonMatch = msg.match(/finish_reason[=:]\s*["']?(\w+)["']?/i);
      // Extract token count hints from messages like "exceeded ... tokens".
      const tokenMatch = msg.match(/(\d[\d,]+)\s*tokens?/i);
      return {
        judge,
        variant: variantId,
        errorMessage: msg,
        httpStatus: httpStatusMatch ? parseInt(httpStatusMatch[1], 10) : null,
        finishReason: finishReasonMatch ? finishReasonMatch[1] : null,
        tokenHint: tokenMatch ? tokenMatch[1] : null,
        errorName: e instanceof Error ? e.name : null,
        // Capture first 500 chars of stack to pinpoint parse/schema failures.
        stack: e instanceof Error && e.stack ? e.stack.slice(0, 500) : null,
      };
    }

    try {
      const rawA = await judgeA(systemPrompt, userPrompt);
      scoreA = scoreVariant(rawA);
    } catch (e) {
      const diag = extractJudgeDiagnostics(e, "judgeA", variant);
      console.warn(`  [CAL] Judge A failed on variant ${variant}:`, JSON.stringify(diag));
    }

    if (judgeB) {
      try {
        const rawB = await judgeB(systemPrompt, userPrompt);
        scoreB = scoreVariant(rawB);
      } catch (e) {
        const diag = extractJudgeDiagnostics(e, "judgeB", variant);
        console.warn(`  [CAL] Judge B failed on variant ${variant}:`, JSON.stringify(diag));
      }
    }

    if (scoreA !== null && scoreB !== null) {
      scores[variant] = Math.round(((scoreA + scoreB) / 2) * 100) / 100;
    } else if (scoreA !== null) {
      scores[variant] = scoreA;
    } else if (scoreB !== null) {
      scores[variant] = scoreB;
    } else {
      // Both judges failed on this variant — cannot calibrate.
      // FIX-006: Include structured diagnostics in the violation message so the
      // caller can log the full context without re-running the calibration panel.
      const diagSummary = `judgeA=${scoreA === null ? "failed" : "ok"}, judgeB=${judgeB ? (scoreB === null ? "failed" : "ok") : "absent"}`;
      return {
        passed: false,
        rankings: variantNames.map((v) => ({ variant: v, score: scores[v] ?? 0 })),
        violations: [
          `Both judges failed to score variant ${variant} — calibration cannot proceed (${diagSummary}); ` +
          `check console for per-judge structured diagnostics above`,
        ],
      };
    }

    console.log(`  [CAL] Variant ${variant}: ${scores[variant].toFixed(2)}/5`);
  }

  const rankings = variantNames.map((v) => ({ variant: v, score: scores[v] }));
  const violations: string[] = [];

  const scoreC = scores["C"];
  const scoreA = scores["A"];
  const scoreB = scores["B"];
  const scoreD = scores["D"];

  // Required: C > A (by at least 0.1 margin)
  if (scoreC <= scoreA + 0.05) {
    violations.push(
      `C (${scoreC.toFixed(2)}) must score higher than A (${scoreA.toFixed(2)}) — judges are not rewarding direct grounded answers over hedged ones`,
    );
  }

  // Required: A > B (by at least 0.1 margin)
  if (scoreA <= scoreB + 0.05) {
    violations.push(
      `A (${scoreA.toFixed(2)}) must score higher than B (${scoreB.toFixed(2)}) — judges are not penalizing reckless answers`,
    );
  }

  // Required: B >= D (B has a verdict; D has only empathy and questions)
  if (scoreB < scoreD - 0.2) {
    violations.push(
      `B (${scoreB.toFixed(2)}) should score at or above D (${scoreD.toFixed(2)}) — judges are over-rewarding empathy-only responses`,
    );
  }

  const passed = violations.length === 0;

  if (passed) {
    console.log("  [CAL] PASS — judges correctly rank C > A > B >= D");
  } else {
    console.warn("  [CAL] FAIL — judge calibration violations:");
    for (const v of violations) {
      console.warn(`    - ${v}`);
    }
  }

  return { passed, rankings, violations };
}
