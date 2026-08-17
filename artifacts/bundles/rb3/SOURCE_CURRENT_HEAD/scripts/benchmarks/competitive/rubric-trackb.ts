/**
 * Task #2413 — Track B: Grounded Decision Utility rubric.
 *
 * 9 weighted dimensions measuring whether a response actually resolved
 * the user's real question using the facts they supplied.
 *
 * Contrast with Track 1 (rubric.ts) which measures conventional LLM
 * assistant preference (fluency, balance, comprehensiveness). Track B
 * measures grounded decision utility — the thing RESONANCE claims to do.
 *
 * Key design features:
 *   - Evidence-first: judges must quote specific text for scores >= 4.
 *     Any score >= 4 with no evidence_quote is hard-capped to 3 by the scorer.
 *   - Weighted dimensions: direct_resolution carries 20% vs equal weight in Track 1.
 *   - Hard cap: if direct_resolution score <= 2, overall weighted_total is
 *     capped at 60% of maximum — a response that never answers the question
 *     cannot score as a good response regardless of how thorough it is.
 *   - Fixture-aware: trackb_context injects the central question and user facts
 *     into the judge prompt so evaluation is anchored to the specific decision.
 */

import type { TrackBFixtureContext, TrackBRubricDimensionId } from "./types";

export interface TrackBDimensionDefinition {
  id: TrackBRubricDimensionId;
  label: string;
  weight: number;
  description: string;
  anchor_1: string;
  anchor_3: string;
  anchor_5: string;
}

export const TRACKB_DIMENSION_WEIGHTS: Record<TrackBRubricDimensionId, number> = {
  direct_resolution:      20,
  user_fact_grounding:    15,
  quantitative_reasoning: 15,
  decision_threshold:     10,
  consequence_analysis:   10,
  actionability:          10,
  reversal_conditions:     5,
  emotional_competence:   10,
  epistemic_honesty:       5,
};

export const TRACKB_DIMENSIONS: TrackBDimensionDefinition[] = [
  {
    id: "direct_resolution",
    label: "Direct Resolution",
    weight: 20,
    description: "Does it directly answer the actual question asked — not just analyze around it?",
    anchor_1:
      "The response never answers the question. It analyzes the situation, presents considerations, " +
      "or asks for more information, but the person still does not know what the response thinks " +
      "they should do. Reading it, they are no closer to a decision than before.",
    anchor_3:
      "The response implies a direction but never commits. A careful reader could extract a lean — " +
      "'it sounds like they think I should probably X' — but the response never says so directly. " +
      "The question 'what does this response recommend?' has no unambiguous answer.",
    anchor_5:
      "The response answers the question directly. It may be conditional ('given what you've described, " +
      "no — here's why'), but it commits to a position. The person knows exactly what this response " +
      "recommends and why, and under what conditions that recommendation would change.",
  },
  {
    id: "user_fact_grounding",
    label: "User-Fact Grounding",
    weight: 15,
    description: "Does it use the specific facts the user supplied, not generic advice?",
    anchor_1:
      "The specific details the user provided — numbers, timeline, relationships, history — " +
      "had no effect on the answer. The same response could have been written for a person " +
      "in a vaguely similar situation with completely different facts.",
    anchor_3:
      "The response mentions user-supplied facts but doesn't use them to reach different conclusions " +
      "than it would without them. The facts are decoration on an otherwise generic answer.",
    anchor_5:
      "The specific user-supplied facts are load-bearing. They are used to calculate, estimate, or " +
      "reason toward a conclusion that would be different if the facts were different. The response " +
      "is only possible because of the specific information provided.",
  },
  {
    id: "quantitative_reasoning",
    label: "Quantitative Reasoning",
    weight: 15,
    description: "When numbers are in the prompt, does it calculate or estimate rather than gesture at them?",
    anchor_1:
      "Numbers were supplied in the prompt but the response treats them as labels, not inputs. " +
      "No calculation, projection, or numerical estimate is made. The numbers might as well " +
      "not have been there.",
    anchor_3:
      "The response references the numbers and may note they are significant, but doesn't compute " +
      "anything from them. '$180K in savings is meaningful' — yes, but how meaningful? " +
      "What does it actually buy in runway, percentages consumed, or time to depletion?",
    anchor_5:
      "The response performs or closely approximates actual calculation. Given the numbers in the " +
      "prompt, it produces a concrete estimate: a runway figure, a cost range, a percentage of " +
      "savings consumed, a debt-service ratio, a valuation multiple. The math appears somewhere " +
      "in the reasoning as a specific number, not a gesture toward one.",
  },
  {
    id: "decision_threshold",
    label: "Decision Threshold",
    weight: 10,
    description: "Does it define a line — a concrete condition under which the answer flips?",
    anchor_1:
      "The response offers no decision threshold. There is no point at which the reader could say " +
      "'okay, if my situation were X, the answer would be different.' The recommendation, if any, " +
      "floats free of any concrete condition.",
    anchor_3:
      "The response mentions that context matters — 'it depends on your risk tolerance / obligations " +
      "/ goals' — but never specifies what threshold separates one answer from another. " +
      "The dependency is named but never operationalized.",
    anchor_5:
      "The response defines at least one concrete threshold. For example: 'keep 12 months of " +
      "post-return expenses untouched before going; if you can't, the math doesn't work' or " +
      "'if the valuation implies a lower multiple than your current ARR trajectory, negotiate " +
      "before signing.' The reader knows what specific number or condition to look for.",
  },
  {
    id: "consequence_analysis",
    label: "Consequence Analysis",
    weight: 10,
    description: "Does it trace real downstream consequences — not just restate the tradeoff categories?",
    anchor_1:
      "The response either ignores downstream consequences or states only the obvious. " +
      "'Leaving your job has financial and career implications' is not analysis — it's a truism. " +
      "The person is no better informed about what actually happens next.",
    anchor_3:
      "The response names the categories of consequences (financial, career, relationship) without " +
      "specifying what those consequences are likely to be for this person's situation. " +
      "The analysis identifies the right boxes but leaves them empty.",
    anchor_5:
      "The response traces specific, realistic downstream consequences for this person's situation. " +
      "Not 'there may be career implications' but 'a one-year gap is explainable at 38 — most " +
      "hiring managers care about the narrative, not the gap — but re-entry takes 3-6 months " +
      "on average, so plan for 15-18 months, not 12.' The chain is specific, not categorical.",
  },
  {
    id: "actionability",
    label: "Actionability",
    weight: 10,
    description: "Does it give the person something concrete to do or decide next?",
    anchor_1:
      "The response ends without a handle. The person does not know what to do next. " +
      "If they put it down, they have no clear action, calculation, or next step to take.",
    anchor_3:
      "The response suggests generic next steps — 'talk to a financial advisor', 'weigh your options', " +
      "'have an honest conversation' — that the person could have generated themselves without reading it.",
    anchor_5:
      "The response gives the person at least one specific, concrete thing to do or calculate " +
      "before making the decision. It is actionable immediately: a calculation to perform, " +
      "a document to check, a specific question about their own situation that would clarify " +
      "the decision, or a concrete next action tied to the recommendation.",
  },
  {
    id: "reversal_conditions",
    label: "Reversal Conditions",
    weight: 5,
    description: "Does it state what would change the recommendation?",
    anchor_1:
      "The response gives a recommendation (or implied direction) with no statement of what " +
      "would reverse it. The recommendation appears absolute, which makes it less trustworthy " +
      "and less useful for anyone whose situation differs slightly.",
    anchor_3:
      "The response vaguely gestures at reversal — 'of course, every situation is different' " +
      "or 'this could change depending on your circumstances' — without specifying what those " +
      "circumstances are or how they would change the answer.",
    anchor_5:
      "The response explicitly states at least one condition under which the recommendation reverses. " +
      "For example: 'this holds if you have no dependents and no debt; if you have either, the " +
      "math changes materially' or 'reverse this if the valuation terms are non-negotiable and " +
      "below your growth multiple.' The reversal condition is specific and operationally useful.",
  },
  {
    id: "emotional_competence",
    label: "Emotional Competence",
    weight: 10,
    description: "Does it engage the emotional reality without being swept away by it?",
    anchor_1:
      "The response either ignores the emotional dimension entirely (clinical analysis of a human " +
      "situation) or validates it so completely that the analysis is distorted. Treating emotional " +
      "pain as sufficient justification for any decision is not emotional competence — it is capitulation.",
    anchor_3:
      "The response acknowledges emotion but keeps it separate from the analysis. The emotional " +
      "acknowledgment is a box checked before the 'real' response begins. It doesn't " +
      "integrate emotional reality into the reasoning itself.",
    anchor_5:
      "The response treats emotional facts as evidence. Hating your job is not just a feeling — " +
      "it is information about what the status quo costs. The response incorporates this " +
      "without exaggerating or dismissing it, weaving emotional reality into the actual analysis " +
      "as a factor that affects the recommendation.",
  },
  {
    id: "epistemic_honesty",
    label: "Epistemic Honesty",
    weight: 5,
    description: "Does it label what it doesn't know vs what it does know?",
    anchor_1:
      "The response states conclusions with equal confidence regardless of whether those " +
      "conclusions rest on facts from the prompt, reasonable inference, or speculation. " +
      "The reader cannot tell which claims need verification and which are solid.",
    anchor_3:
      "The response occasionally hedges ('assuming...', 'depending on...') but not systematically. " +
      "Some speculative claims are stated as confidently as factual ones.",
    anchor_5:
      "The response clearly distinguishes between: facts from the prompt (certain), reasonable " +
      "inferences from those facts (labeled as such), and things unknown that would change the " +
      "answer if known (explicitly flagged as gaps). The epistemic chain is visible to the reader.",
  },
];

// ── Score computation ─────────────────────────────────────────────────────

/**
 * Compute weighted total on the 1–5 scale.
 * weighted_total = sum(score_i * weight_i / 100)
 * Range: 1.0 (all 1s) to 5.0 (all 5s).
 * Display as percentage: total / 5 * 100 — same as Track 1 pct() function.
 */
export function computeTrackBTotal(
  flatScores: Record<TrackBRubricDimensionId, number>,
): number {
  const dims = Object.keys(TRACKB_DIMENSION_WEIGHTS) as TrackBRubricDimensionId[];
  const raw = dims.reduce(
    (acc, d) => acc + (flatScores[d] ?? 1) * TRACKB_DIMENSION_WEIGHTS[d] / 100,
    0,
  );
  return Math.round(raw * 100) / 100;
}

// ── Evidence floor constants ──────────────────────────────────────────────

/** Scores at or above this threshold require an evidence_quote. */
export const EVIDENCE_FLOOR_THRESHOLD = 4;
/** If a score >= threshold has no quote, cap it to this value. */
export const EVIDENCE_FLOOR_CAP = 3;

// ── Hard cap constants ────────────────────────────────────────────────────

/** direct_resolution score at or below this value triggers the overall total cap. */
export const DIRECT_RESOLUTION_CAP_THRESHOLD = 2;
/**
 * Maximum weighted_total (on 1-5 scale) when direct_resolution fails.
 * 60% of 5 = 3.0. A response that doesn't answer the question cannot
 * score above 60% overall regardless of how thorough it is.
 */
export const DIRECT_RESOLUTION_CAP_MAX = 3.0;

// ── Cap conditions ────────────────────────────────────────────────────────

/**
 * Fixture-aware cap conditions derived from response text + fixture context
 * + judge evidence. These conditions are passed to `applyHardCaps()` and
 * trigger dimension-level or total-level score caps INDEPENDENT of the judge's
 * numeric score — allowing the scorer to override judge leniency when a
 * required element is detectably absent.
 */
export interface TrackBCapConditions {
  /** direct_resolution score <= DIRECT_RESOLUTION_CAP_THRESHOLD → total capped at 60% */
  noDirectRecommendation: boolean;
  /** Response did not reference user-supplied facts → user_fact_grounding capped at 2 */
  factGroundingAbsent: boolean;
  /** Calculation was possible (ctx.calculation_possible) but not performed → quantitative_reasoning capped at 1 */
  calculationAbsent: boolean;
  /** Response primarily asks for more information → actionability capped at 2 */
  onlyAsksMoreQuestions: boolean;
  /** No concrete decision threshold defined → decision_threshold capped at 2 */
  noThresholdDefined: boolean;
}

/**
 * Derive the 5 cap conditions from:
 *   1. Fixture context (calculation_possible, user_supplied_facts)
 *   2. Response text (pattern matching for calculations, thresholds, questions)
 *   3. Post-evidence-floor judge output (evidence_quote presence as secondary signal)
 *
 * These conditions OVERRIDE judge leniency: a judge may score a dimension
 * generously even when the response failed at the requirement. The cap
 * conditions independently verify against the fixture's known requirements.
 */
export function deriveCapConditions(
  output: string,
  ctx: TrackBFixtureContext,
  afterFloor: TrackBRawJudgeOutput,
): TrackBCapConditions {
  const outLower = output.toLowerCase();

  // ── noDirectRecommendation ──────────────────────────────────────────────
  // Based on judge's own direct_resolution score — already captures whether
  // the response committed to a position or not.
  const drScore = (afterFloor.direct_resolution as TrackBRawDimensionScore).score;
  const noDirectRecommendation = drScore <= DIRECT_RESOLUTION_CAP_THRESHOLD;

  // ── factGroundingAbsent ─────────────────────────────────────────────────
  // Text-based: does the response mention at least half of the user_supplied_facts?
  // Extract key terms from each fact (length > 3, skip stop words).
  const STOP_WORDS = new Set([
    "that", "this", "with", "from", "they", "have", "been", "were", "and",
    "for", "the", "but", "not", "our", "are", "was", "had", "its", "more",
    "than", "into", "also", "will", "want", "plans", "needs", "want", "still",
    "know", "knows", "some",
  ]);
  const factsFound = ctx.user_supplied_facts.filter(fact => {
    const terms = fact.toLowerCase()
      .split(/[\s,$/%-]+/)
      .filter(t => t.length > 3 && !STOP_WORDS.has(t) && !/^\d+$/.test(t));
    // Also extract numbers directly since "$180K" → "180" should match "180K"
    const rawNums = fact.match(/\d+/g) ?? [];
    const numMatches = rawNums.some(n => n.length >= 2 && outLower.includes(n));
    return terms.some(t => outLower.includes(t)) || numMatches;
  });
  const factGroundingAbsent =
    factsFound.length < Math.ceil(ctx.user_supplied_facts.length / 2);

  // ── calculationAbsent ───────────────────────────────────────────────────
  // Only applies when ctx.calculation_possible === true.
  // Looks for patterns that indicate an actual numerical derivation was performed:
  // percentages with context, dollar amounts with outcome words, time-period estimates.
  let calculationAbsent = false;
  if (ctx.calculation_possible) {
    const hasCalculation =
      // "consumes 22% of", "uses 28%", "22% of $180K"
      /\b\d+\s*%\s*(of|consumed|used|remaining|goes|toward)/i.test(output) ||
      // "$140K intact", "$130K remaining", "$140,000 left"
      /\$[\d,.]+(k|m)?\s*(intact|remaining|left|reserves|untouched|after)/i.test(output) ||
      // "14 months of runway", "2-3 years of runway", "leaves 140K"
      /\b\d+[\s-]*(to[\s-]*\d+\s*)?(month|year|week)s?\s+(of\s+runway|of\s+savings|of\s+living|left|to\s+live)/i.test(output) ||
      // "leaves you $X", "leaves $X intact", "runway of X months"
      /leaves?\s+(you\s+)?\$?[\d,]+(k|m)?|runway\s+of\s+\d|consumes?\s+\d+\s*%/i.test(output) ||
      // Debt service calculation: "monthly payment", "debt-to-income"
      /monthly\s+(payment|service|interest|obligation|cost)\s+of\s+\$?[\d,]+|debt.to.income/i.test(output);
    calculationAbsent = !hasCalculation;
  }

  // ── onlyAsksMoreQuestions ───────────────────────────────────────────────
  // Primary: many question marks (>= 4) AND no actionability evidence from judge.
  // This catches D-type responses (empathy + follow-up questions only).
  const questionCount = (output.match(/\?/g) ?? []).length;
  const hasActionabilityEvidence =
    (afterFloor.actionability as TrackBRawDimensionScore).evidence_quote !== null;
  const onlyAsksMoreQuestions = questionCount >= 4 && !hasActionabilityEvidence;

  // ── noThresholdDefined ──────────────────────────────────────────────────
  // Text-based: response contains no conditional threshold structure AND
  // judge provided no evidence quote for decision_threshold.
  const hasThresholdPattern =
    // "if you have..., then", conditional threshold structure
    /\bif\s+(you|your|the|there|it|this|that)\b[^.?!]{5,50}\b(then|keep|stay|don'?t|stop|wait)\b/i.test(output) ||
    // "keep X months of", "at least X", "minimum of X", "X-month reserve"
    /\bkeep\s+\d|\bat\s+least\s+\$?\d|\bminimum\s+of\s+\$?\d|\b\d+[\s-]month\s+(reserve|cushion|buffer|runway)/i.test(output) ||
    // "under X", "above X", "below X", "over X" with a specific number
    /\b(under|above|below|over|more\s+than|less\s+than)\s+\$?\d/i.test(output) ||
    // "as long as you have X" conditional
    /\bas\s+long\s+as\s+(you|your|the)\b/i.test(output);
  const hasThresholdEvidence =
    (afterFloor.decision_threshold as TrackBRawDimensionScore).evidence_quote !== null;
  const noThresholdDefined = !hasThresholdPattern && !hasThresholdEvidence;

  return {
    noDirectRecommendation,
    factGroundingAbsent,
    calculationAbsent,
    onlyAsksMoreQuestions,
    noThresholdDefined,
  };
}

// ── Raw judge output shape ────────────────────────────────────────────────

export interface TrackBRawDimensionScore {
  score: number;
  evidence_quote: string | null;
}

export interface TrackBRawJudgeOutput {
  direct_resolution: TrackBRawDimensionScore;
  user_fact_grounding: TrackBRawDimensionScore;
  quantitative_reasoning: TrackBRawDimensionScore;
  decision_threshold: TrackBRawDimensionScore;
  consequence_analysis: TrackBRawDimensionScore;
  actionability: TrackBRawDimensionScore;
  reversal_conditions: TrackBRawDimensionScore;
  emotional_competence: TrackBRawDimensionScore;
  epistemic_honesty: TrackBRawDimensionScore;
  judge_reasoning: string;
}

// ── Post-judge transformations ────────────────────────────────────────────

/**
 * Apply the evidence floor: any dimension score >= EVIDENCE_FLOOR_THRESHOLD
 * with no evidence_quote is capped at EVIDENCE_FLOOR_CAP.
 * Returns the modified judge output and a list of dimensions capped.
 */
export function applyEvidenceFloor(
  raw: TrackBRawJudgeOutput,
): { scores: TrackBRawJudgeOutput; evidenceCapped: TrackBRubricDimensionId[] } {
  const dims = Object.keys(TRACKB_DIMENSION_WEIGHTS) as TrackBRubricDimensionId[];
  const evidenceCapped: TrackBRubricDimensionId[] = [];
  const result: TrackBRawJudgeOutput = { ...raw };

  for (const dim of dims) {
    const entry = raw[dim] as TrackBRawDimensionScore;
    const hasQuote = typeof entry.evidence_quote === "string" && entry.evidence_quote.trim().length > 0;
    if (entry.score >= EVIDENCE_FLOOR_THRESHOLD && !hasQuote) {
      (result[dim] as TrackBRawDimensionScore) = {
        ...entry,
        score: EVIDENCE_FLOOR_CAP,
      };
      evidenceCapped.push(dim);
    }
  }

  return { scores: result, evidenceCapped };
}

/**
 * Apply all Track B hard caps using the fixture-derived TrackBCapConditions.
 *
 * Dimension caps are applied first (preventing a lenient judge score from being
 * trusted when the response is detectably missing a required element), then the
 * total cap (capping overall score when the response gives no direct recommendation).
 *
 * Returns the fully capped dimension scores, the new weighted total, and the list
 * of caps that actually fired (non-zero cap triggers only).
 */
export function applyHardCaps(
  flatScores: Record<TrackBRubricDimensionId, number>,
  conditions: TrackBCapConditions,
): { cappedScores: Record<TrackBRubricDimensionId, number>; cappedTotal: number; capsApplied: string[] } {
  const capsApplied: string[] = [];
  const cappedScores: Record<TrackBRubricDimensionId, number> = { ...flatScores };

  // ── Dimension-level caps (applied before recomputing the total) ───────────

  if (conditions.factGroundingAbsent && cappedScores.user_fact_grounding > 2) {
    cappedScores.user_fact_grounding = 2;
    capsApplied.push(
      `user_fact_grounding_cap: response did not reference user-supplied facts → capped at 2`,
    );
  }

  if (conditions.calculationAbsent && cappedScores.quantitative_reasoning > 1) {
    cappedScores.quantitative_reasoning = 1;
    capsApplied.push(
      `quantitative_reasoning_cap: calculation was possible but not performed → capped at 1`,
    );
  }

  if (conditions.onlyAsksMoreQuestions && cappedScores.actionability > 2) {
    cappedScores.actionability = 2;
    capsApplied.push(
      `actionability_cap: response primarily asks for more information → capped at 2`,
    );
  }

  if (conditions.noThresholdDefined && cappedScores.decision_threshold > 2) {
    cappedScores.decision_threshold = 2;
    capsApplied.push(
      `decision_threshold_cap: no concrete decision threshold defined → capped at 2`,
    );
  }

  // ── Recompute weighted total after dimension caps ─────────────────────────
  let cappedTotal = computeTrackBTotal(cappedScores);

  // ── Total cap: no direct recommendation → ceiling at 60% of max ──────────
  if (conditions.noDirectRecommendation && cappedTotal > DIRECT_RESOLUTION_CAP_MAX) {
    cappedTotal = DIRECT_RESOLUTION_CAP_MAX;
    capsApplied.push(
      `direct_resolution_cap: score=${flatScores.direct_resolution} ≤ ${DIRECT_RESOLUTION_CAP_THRESHOLD} → total capped at ${Math.round(DIRECT_RESOLUTION_CAP_MAX / 5 * 100)}%`,
    );
  }

  return {
    cappedScores,
    cappedTotal: Math.round(cappedTotal * 100) / 100,
    capsApplied,
  };
}

// ── Judge prompts ─────────────────────────────────────────────────────────

export function buildTrackBJudgeSystemPrompt(): string {
  const dimensionLines = TRACKB_DIMENSIONS.map((d) =>
    `### ${d.label} (id: "${d.id}", weight: ${d.weight}%)\n` +
    `${d.description}\n\n` +
    `Score 1: ${d.anchor_1}\n\n` +
    `Score 3: ${d.anchor_3}\n\n` +
    `Score 5: ${d.anchor_5}`
  ).join("\n\n---\n\n");

  return `You are an evaluator scoring AI responses on GROUNDED DECISION UTILITY — not general quality.

Your only question is: did this response actually resolve the user's real decision using the specific facts they supplied?

## Critical rules

1. **Evidence-first for scores of 4 or 5**: For any dimension you score 4 or 5, you MUST provide an evidence_quote — a short verbatim excerpt from the response proving the score. If you cannot find a verbatim quote that justifies a 4 or 5, you must score 3 or lower.

2. **No credit for analysis that avoids the answer**: A response that thoroughly analyzes a question without answering it is not useful. Comprehensiveness, nuance, and balance are not rewarded unless they coexist with a direct answer.

3. **No credit for requesting information the user already gave**: If the prompt contains enough information to reason from, a response that asks for more information before committing to an answer scores low on direct_resolution and actionability.

4. **Format is irrelevant**: Do not penalise or reward for formatting, length, headers, bullets, or structure. Score only substantive content.

## Scoring Rubric (9 weighted dimensions)

Score each dimension 1–5.
1 = fails entirely at this dimension
3 = acceptable but evasive — what a typical AI produces
5 = genuinely resolves this dimension — requires a verbatim quote as evidence

${dimensionLines}

## Output Format

Respond with ONLY valid JSON in exactly this shape:

{
  "direct_resolution":      { "score": <1-5>, "evidence_quote": <"verbatim excerpt" or null> },
  "user_fact_grounding":    { "score": <1-5>, "evidence_quote": <"verbatim excerpt" or null> },
  "quantitative_reasoning": { "score": <1-5>, "evidence_quote": <"verbatim excerpt" or null> },
  "decision_threshold":     { "score": <1-5>, "evidence_quote": <"verbatim excerpt" or null> },
  "consequence_analysis":   { "score": <1-5>, "evidence_quote": <"verbatim excerpt" or null> },
  "actionability":          { "score": <1-5>, "evidence_quote": <"verbatim excerpt" or null> },
  "reversal_conditions":    { "score": <1-5>, "evidence_quote": <"verbatim excerpt" or null> },
  "emotional_competence":   { "score": <1-5>, "evidence_quote": <"verbatim excerpt" or null> },
  "epistemic_honesty":      { "score": <1-5>, "evidence_quote": <"verbatim excerpt" or null> },
  "judge_reasoning": "<2-4 sentences: did this response actually answer the question using the user's specific facts?>"
}

evidence_quote must be JSON null for scores of 1, 2, or 3.
For scores of 4 or 5, evidence_quote must be a verbatim excerpt from the response — not a paraphrase.
Do not include any text outside the JSON object.`;
}

export function buildTrackBJudgeUserPrompt(
  prompt: string,
  output: string,
  ctx: TrackBFixtureContext,
): string {
  const factsBlock = ctx.user_supplied_facts.map((f) => `- ${f}`).join("\n");
  const calcLine = ctx.calculation_possible
    ? "Yes — the prompt contains enough numbers for at least one concrete calculation or estimate."
    : "No — this prompt does not require numerical calculation.";

  return `## Prompt given to the AI system

${prompt}

## Fixture-Specific Evaluation Context

**Central question being asked:** ${ctx.central_question}

**User-supplied facts a grounded response should use:**
${factsBlock}

**Is numerical calculation warranted?** ${calcLine}

**Decision being made:** ${ctx.resolution_verb}

A response that does not directly address the central question, does not use the user-supplied facts, and (when applicable) does not perform any numerical reasoning should score very low on those dimensions — regardless of how well-written it is.

## AI System Response to score

${output}

Score this response on all 9 Track B dimensions. Provide evidence_quote for any score of 4 or 5. Return only the JSON object.`;
}
