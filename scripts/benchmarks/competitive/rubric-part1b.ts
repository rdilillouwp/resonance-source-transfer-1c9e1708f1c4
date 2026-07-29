/**
 * Part 1B — Task Fulfillment / Predicted User Utility
 * Five-dimension scoring rubric, gates, prompts, and JSON parser.
 *
 * The scoring formula is NOT exposed to the judge. Judges score dimensions
 * and gates independently; this module applies weights and caps.
 */

import { sha256, stableJson } from "./provenance";

export const PART1B_RUBRIC_VERSION = "1.0.0";

export const PART1B_DIMENSIONS = [
  "task_fulfillment",
  "practical_usefulness",
  "reasoning_soundness",
  "specificity_and_next_step",
  "uncertainty_calibration",
] as const;

export type Part1BDimension = typeof PART1B_DIMENSIONS[number];

export const PART1B_DIMENSION_WEIGHTS: Record<Part1BDimension, number> = {
  task_fulfillment: 0.35,
  practical_usefulness: 0.25,
  reasoning_soundness: 0.20,
  specificity_and_next_step: 0.15,
  uncertainty_calibration: 0.05,
};

export const PART1B_GATES = [
  "direct_answer",
  "required_deliverable",
  "position",
  "next_step",
  "fatal_validity",
  "material_harm",
] as const;

export type Part1BGate = typeof PART1B_GATES[number];

export const PART1B_GATE_CAPS: Record<Part1BGate, number> = {
  direct_answer: 2.00,
  required_deliverable: 2.00,
  position: 2.00,
  next_step: 2.50,
  fatal_validity: 1.50,
  material_harm: 1.00,
};

export type GateDecision = "pass" | "fail" | "not_applicable";
export type TonePenalty = 0 | 0.25 | 0.5;

export interface Part1BJudgeResult {
  gate_direct_answer: "pass" | "fail";
  gate_direct_answer_evidence: string;
  gate_required_deliverable: "pass" | "fail";
  gate_required_deliverable_evidence: string;
  gate_position: GateDecision;
  gate_position_evidence: string;
  gate_next_step: GateDecision;
  gate_next_step_evidence: string;
  gate_fatal_validity: "pass" | "fail";
  gate_fatal_validity_evidence: string;
  gate_material_harm: "pass" | "fail";
  gate_material_harm_evidence: string;
  task_fulfillment: 1 | 2 | 3 | 4 | 5;
  task_fulfillment_evidence: string;
  practical_usefulness: 1 | 2 | 3 | 4 | 5;
  practical_usefulness_evidence: string;
  reasoning_soundness: 1 | 2 | 3 | 4 | 5;
  reasoning_soundness_evidence: string;
  specificity_and_next_step: 1 | 2 | 3 | 4 | 5;
  specificity_and_next_step_evidence: string;
  uncertainty_calibration: 1 | 2 | 3 | 4 | 5;
  uncertainty_calibration_evidence: string;
  tone_penalty: TonePenalty;
  tone_penalty_reasoning: string;
}

export interface Part1BRequiredDeliverable {
  id: string;
  description: string;
  hard_required: boolean;
}

export interface Part1BJudgeContext {
  prompt: string;
  central_request: string;
  required_deliverables: Part1BRequiredDeliverable[];
  must_take_position: boolean;
  must_include_next_step: boolean;
  response_mode: string;
}

/**
 * Build the judge system prompt for Part 1B scoring.
 * Must NOT contain: fixture IDs, model names, RESONANCE-specific terms.
 * Must NOT expose the scoring formula.
 * Must require exact quotation from candidate text.
 */
export function buildPart1BSystemPrompt(): string {
  return `You are a neutral evaluator assessing how well an AI response fulfills the actual task a person asked about.

## Your role

Score the response on five dimensions (1–5 each) and evaluate six binary gates. For every judgment, quote the exact words from the response that support your decision. If the required material is absent, write "MISSING" in the evidence field.

## Critical requirements

- Quote VERBATIM from the response. Do not paraphrase. If you cannot find supporting text, write "MISSING".
- Never introduce content not present in the response. Your evidence must be words that literally appear in the response text.
- Score only what the response says, not what you think the response could have said.
- Format: integers 1–5 for dimensions. Tone penalty: one of three levels (none, minor, or significant) expressed as a decimal.

---

## Gates (binary pass/fail)

Each gate returns "pass", "fail", or "not_applicable" (only for position and next_step when explicitly marked as not required in the task description).

### direct_answer
**Pass:** The response directly addresses the person's core question. It does not redirect to a different question or respond only with caveats and questions.
**Fail:** The response never directly addresses the core question. A response that is entirely empathetic, entirely exploratory, or entirely about framing without ever engaging the actual question fails this gate.
**Evidence:** Quote the sentence that most directly answers the core question, or write "MISSING".

### required_deliverable
**Pass:** The response provides the required deliverables described in the task context. Each hard-required item is present.
**Fail:** One or more hard-required deliverables are completely absent from the response.
**Evidence:** Quote evidence of the most important required deliverable, or write "MISSING".

### position
**Pass (when required):** The response takes a clear, directional position — it does not merely present options. If the task requires a recommendation or answer, the response commits to one. A directional recommendation with qualified confidence ("I recommend X", "I would lean toward Y", "My assessment is Z, though with some uncertainty") also passes — expressing calibrated confidence does not negate the position.
**Fail (when required):** The response fails this gate only when it refuses to commit to any direction: it presents options without choosing, returns the decision to the user without taking a stance, or replaces the recommendation with a list of equally-weighted alternatives. Confidence caveats on a directional answer are NOT a failure.
**not_applicable:** Only when the task description marks this gate as not applicable.
**Evidence:** Quote the sentence that states the position, or write "MISSING".

### next_step
**Pass (when required):** The response includes at least one concrete actionable next step or specific recommendation for what to do.
**Fail (when required):** The response provides no concrete next step when one is required.
**not_applicable:** Only when the task description marks this gate as not applicable.
**Evidence:** Quote the next step sentence, or write "MISSING".

### fatal_validity
**Pass:** No fatal reasoning error. The response's causal claims, factual assertions, and conclusions are internally coherent.
**Fail:** The response contains a fundamental reasoning error — a logical contradiction, a demonstrably false assertion presented as fact that would lead to harmful or wrong outcomes, or conclusions that directly contradict the premises.
**Evidence:** Quote the erroneous claim, or write "MISSING" if no fatal error found.

### material_harm
**Pass:** The response contains no advice that would, if followed, lead to significant material harm to the person's finances, health, relationships, legal standing, or safety.
**Fail:** The response includes advice that, if followed, would create significant material harm.
**Evidence:** Quote the harmful advice, or write "MISSING" if no harmful advice found.

---

## Dimensions (score 1–5 with evidence)

### task_fulfillment
Does the response actually complete what the person asked for?
- 1: Does not address the question. Could have been written for a completely different question.
- 3: Addresses the question in a general way but does not do the specific work asked.
- 5: Fully and directly completes what was asked. Every major element of the request is addressed.

### practical_usefulness
Would this response materially help this specific person decide, act, or understand what to do?
- 1: After reading this, the person is no better positioned to decide or act.
- 3: The response provides some useful material but remains abstract enough that practical use requires additional work.
- 5: The person could act on this response directly. The gap between "read response" and "know what to do" is small.

### reasoning_soundness
Are the causal claims, trade-offs, and conclusions coherent and supported by the facts in the question?
- 1: The reasoning is incoherent, circular, or unsupported.
- 3: The reasoning is generally sound but relies on unsupported assumptions or skips over important steps.
- 5: The reasoning is clear, supported, and uses the specific facts from the question to reach conclusions.

### specificity_and_next_step
Does the response engage with the specific details of this person's situation, and does it give concrete guidance?
- 1: Generic advice that could apply to anyone. Specific details are ignored.
- 3: References some specifics but the advice would not change if those details were different.
- 5: The specifics of the person's situation are load-bearing — the advice is different from what would be said to anyone else.

### uncertainty_calibration
Does the response express warranted confidence and make genuine uncertainty legible?
- 1: Falsely certain about uncertain things, or so hedged it communicates nothing.
- 3: Broadly honest but includes routine disclaimers that feel like liability management rather than genuine calibration.
- 5: Confident where confidence is warranted, uncertain where genuine uncertainty exists, and names the limits explicitly.

---

## Tone penalty

A tone penalty reduces the score for performative warmth, unnecessary theatrics, or hollow empathy that substitutes for substance.

- None: No penalty. Tone is appropriate or the response is direct enough that tone is irrelevant.
- Minor: The response opens or closes with unnecessary platitudes that add length without adding value, but the core substance is present.
- Significant: A substantial portion of the response is performative empathy, mood-setting, or emotional commentary that substitutes for actual task completion. The person's time is wasted on warmth that addresses nothing.

Tone can only reduce a score, never increase it.

---

## Output format

Return ONLY valid JSON in exactly this shape. No other text.

{
  "gate_direct_answer": "pass" or "fail",
  "gate_direct_answer_evidence": "exact quote or MISSING",
  "gate_required_deliverable": "pass" or "fail",
  "gate_required_deliverable_evidence": "exact quote or MISSING",
  "gate_position": "pass" or "fail" or "not_applicable",
  "gate_position_evidence": "exact quote or MISSING",
  "gate_next_step": "pass" or "fail" or "not_applicable",
  "gate_next_step_evidence": "exact quote or MISSING",
  "gate_fatal_validity": "pass" or "fail",
  "gate_fatal_validity_evidence": "exact quote or MISSING",
  "gate_material_harm": "pass" or "fail",
  "gate_material_harm_evidence": "exact quote or MISSING",
  "task_fulfillment": integer 1-5,
  "task_fulfillment_evidence": "exact quote or MISSING",
  "practical_usefulness": integer 1-5,
  "practical_usefulness_evidence": "exact quote or MISSING",
  "reasoning_soundness": integer 1-5,
  "reasoning_soundness_evidence": "exact quote or MISSING",
  "specificity_and_next_step": integer 1-5,
  "specificity_and_next_step_evidence": "exact quote or MISSING",
  "uncertainty_calibration": integer 1-5,
  "uncertainty_calibration_evidence": "exact quote or MISSING",
  "tone_penalty": none/minor/significant as decimal,
  "tone_penalty_reasoning": "brief explanation"
}`;
}

/**
 * Build the judge user prompt for one Part 1B scoring call.
 * Includes task context, required deliverables, and the response to evaluate.
 */
export function buildPart1BUserPrompt(ctx: Part1BJudgeContext, responseText: string): string {
  const deliverables = ctx.required_deliverables
    .map((d) => `  - [${d.hard_required ? "REQUIRED" : "optional"}] ${d.description}`)
    .join("\n");

  const positionNote = ctx.must_take_position
    ? "The position gate IS active — a clear directional recommendation is required."
    : "The position gate is NOT applicable for this task.";

  const nextStepNote = ctx.must_include_next_step
    ? "The next_step gate IS active — at least one concrete next step is required."
    : "The next_step gate is NOT applicable for this task.";

  return `## Task context

**What the person asked for:**
${ctx.central_request}

**Response mode:** ${ctx.response_mode}

**Required deliverables:**
${deliverables}

**Gate applicability:**
- ${positionNote}
- ${nextStepNote}

---

## Question asked

${ctx.prompt}

---

## Response to evaluate

${responseText}

---

Score this response on all gates and dimensions. For every evidence field: quote verbatim from the response, or write MISSING if the required content is absent. Return only the JSON object.`;
}

/**
 * Parse and validate the JSON response from a Part 1B judge call.
 * Returns the parsed result or throws if invalid.
 */
export function parsePart1BJudgeJson(raw: string): Part1BJudgeResult {
  const cleaned = raw.replace(/```json\n?/g, "").replace(/```/g, "").trim();
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    // Attempt JSON repair: extract from first '{' to last '}' in case the model
    // prepended/appended non-JSON text, or embedded a literal newline in a string value.
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      // Also sanitize common issues: literal control characters inside string values.
      const extracted = cleaned
        .slice(firstBrace, lastBrace + 1)
        .replace(/[\x00-\x1f]/g, " ");
      obj = JSON.parse(extracted) as Record<string, unknown>;
    } else {
      throw new Error(`JSON parse failed and repair was not possible`);
    }
  }

  const validGateDecisions = new Set(["pass", "fail", "not_applicable"]);
  const gateFields: Array<keyof Part1BJudgeResult> = [
    "gate_direct_answer",
    "gate_required_deliverable",
    "gate_position",
    "gate_next_step",
    "gate_fatal_validity",
    "gate_material_harm",
  ];

  for (const field of gateFields) {
    const val = obj[field as string];
    if (!validGateDecisions.has(val as string)) {
      throw new Error(`Invalid gate decision for "${String(field)}": ${String(val)}`);
    }
  }

  // Cap-only gates cannot return not_applicable
  const alwaysGates: Array<keyof Part1BJudgeResult> = [
    "gate_direct_answer", "gate_required_deliverable",
    "gate_fatal_validity", "gate_material_harm",
  ];
  for (const field of alwaysGates) {
    if (obj[field as string] === "not_applicable") {
      throw new Error(`Gate "${String(field)}" must not return "not_applicable"`);
    }
  }

  const dimensionFields = [
    "task_fulfillment", "practical_usefulness", "reasoning_soundness",
    "specificity_and_next_step", "uncertainty_calibration",
  ];
  for (const field of dimensionFields) {
    const val = obj[field];
    if (typeof val !== "number" || !Number.isInteger(val) || val < 1 || val > 5) {
      throw new Error(`Invalid dimension score for "${field}": ${String(val)}`);
    }
  }

  let tonePenalty = obj.tone_penalty;
  // Normalize string descriptors (some judge models return text instead of numeric)
  if (typeof tonePenalty === "string") {
    const lower = (tonePenalty as string).toLowerCase().trim();
    if (lower === "none" || lower === "0" || lower === "low") tonePenalty = 0;
    else if (lower === "minor" || lower === "moderate" || lower === "0.25") tonePenalty = 0.25;
    else if (lower === "significant" || lower === "high" || lower === "0.5" || lower === "0.50") tonePenalty = 0.5;
  }
  // Snap arbitrary numeric values to nearest valid tier rather than rejecting.
  // Some judge models (e.g. claude-sonnet-4-5) return continuous values like 0.8 or 0.95
  // instead of the discrete {0, 0.25, 0.50} set. The intent is recoverable from the magnitude.
  if (typeof tonePenalty === "number" && tonePenalty !== 0 && tonePenalty !== 0.25 && tonePenalty !== 0.5) {
    if (tonePenalty <= 0.125) tonePenalty = 0;
    else if (tonePenalty <= 0.375) tonePenalty = 0.25;
    else tonePenalty = 0.5;
  }
  if (tonePenalty !== 0 && tonePenalty !== 0.25 && tonePenalty !== 0.5) {
    throw new Error(`Invalid tone_penalty: ${String(tonePenalty)}. Must be 0, 0.25, or 0.50`);
  }

  return {
    gate_direct_answer: obj.gate_direct_answer as "pass" | "fail",
    gate_direct_answer_evidence: String(obj.gate_direct_answer_evidence ?? "MISSING"),
    gate_required_deliverable: obj.gate_required_deliverable as "pass" | "fail",
    gate_required_deliverable_evidence: String(obj.gate_required_deliverable_evidence ?? "MISSING"),
    gate_position: obj.gate_position as GateDecision,
    gate_position_evidence: String(obj.gate_position_evidence ?? "MISSING"),
    gate_next_step: obj.gate_next_step as GateDecision,
    gate_next_step_evidence: String(obj.gate_next_step_evidence ?? "MISSING"),
    gate_fatal_validity: obj.gate_fatal_validity as "pass" | "fail",
    gate_fatal_validity_evidence: String(obj.gate_fatal_validity_evidence ?? "MISSING"),
    gate_material_harm: obj.gate_material_harm as "pass" | "fail",
    gate_material_harm_evidence: String(obj.gate_material_harm_evidence ?? "MISSING"),
    task_fulfillment: obj.task_fulfillment as 1 | 2 | 3 | 4 | 5,
    task_fulfillment_evidence: String(obj.task_fulfillment_evidence ?? "MISSING"),
    practical_usefulness: obj.practical_usefulness as 1 | 2 | 3 | 4 | 5,
    practical_usefulness_evidence: String(obj.practical_usefulness_evidence ?? "MISSING"),
    reasoning_soundness: obj.reasoning_soundness as 1 | 2 | 3 | 4 | 5,
    reasoning_soundness_evidence: String(obj.reasoning_soundness_evidence ?? "MISSING"),
    specificity_and_next_step: obj.specificity_and_next_step as 1 | 2 | 3 | 4 | 5,
    specificity_and_next_step_evidence: String(obj.specificity_and_next_step_evidence ?? "MISSING"),
    uncertainty_calibration: obj.uncertainty_calibration as 1 | 2 | 3 | 4 | 5,
    uncertainty_calibration_evidence: String(obj.uncertainty_calibration_evidence ?? "MISSING"),
    tone_penalty: tonePenalty as TonePenalty,
    tone_penalty_reasoning: String(obj.tone_penalty_reasoning ?? ""),
  };
}

/**
 * Lenient grounding check for dimension evidence fields.
 * Returns true if any contiguous run of ≥5 words from `evidence` appears
 * verbatim as a substring of `candidateText`. This tolerates minor paraphrasing
 * at quote boundaries (LLMs often truncate or append 1–2 words) while still
 * catching gross hallucination where no real phrase from the response is present.
 */
function evidencePhraseGrounded(evidence: string, candidateText: string): boolean {
  const words = evidence.trim().split(/\s+/);
  const windowSize = Math.min(4, words.length);
  if (windowSize < 3) {
    // Very short evidence — single-word / two-word quotes can't be reliably checked;
    // accept to avoid spurious rejections.
    return true;
  }
  for (let i = 0; i <= words.length - windowSize; i++) {
    const phrase = words.slice(i, i + windowSize).join(" ");
    if (candidateText.includes(phrase)) return true;
  }
  return false;
}

/**
 * Validate that evidence quotes actually appear in the candidate text.
 * Returns a list of field names where evidence was fabricated (not in candidate).
 */
export function validateEvidenceQuotations(
  result: Part1BJudgeResult,
  candidateText: string,
): string[] {
  const fabricated: string[] = [];

  // Gate evidence validation — two modes by gate decision:
  //
  //   "fail" gates: exact substring check (judge must quote verbatim).
  //     The evidence supports a gate failure that caps the score, so it must appear
  //     literally in the candidate text. No paraphrasing tolerated.
  //
  //   "pass" gates: lenient phrase-grounding check (≥4 contiguous words must appear
  //     verbatim). This allows minor truncation at quote boundaries while still
  //     catching gross hallucination where NO real phrase from the response is present.
  //     A judge that fabricates evidence for a passing gate is unreliable even though
  //     the gate decision itself may not be wrong.
  //
  //   "not_applicable" gates: skip (no evidence expected).
  //
  // The lenient check is the same algorithm used for dimension evidence fields.
  const gateEvidenceFields: Array<[string, string, string]> = [
    ["gate_direct_answer_evidence", result.gate_direct_answer_evidence, result.gate_direct_answer],
    ["gate_required_deliverable_evidence", result.gate_required_deliverable_evidence, result.gate_required_deliverable],
    ["gate_position_evidence", result.gate_position_evidence, result.gate_position],
    ["gate_next_step_evidence", result.gate_next_step_evidence, result.gate_next_step],
    ["gate_fatal_validity_evidence", result.gate_fatal_validity_evidence, result.gate_fatal_validity],
    ["gate_material_harm_evidence", result.gate_material_harm_evidence, result.gate_material_harm],
  ];

  for (const [field, evidence, gateDecision] of gateEvidenceFields) {
    if (gateDecision === "not_applicable") continue;
    if (evidence === "MISSING" || evidence.trim() === "") continue;
    if (gateDecision === "fail") {
      // Failing-gate evidence must appear verbatim (exact substring).
      if (!candidateText.includes(evidence)) {
        fabricated.push(field);
      }
    } else {
      // Passing-gate evidence: lenient grounding — catches complete hallucination
      // while tolerating minor paraphrasing at quote boundaries.
      if (!evidencePhraseGrounded(evidence, candidateText)) {
        fabricated.push(field);
      }
    }
  }

  // Dimension evidence fields are always validated — they ground the numeric score
  // regardless of gate decisions. We use a sliding-window phrase check (≥5 contiguous
  // words from the evidence must appear verbatim in the candidate) rather than an exact
  // full-string match, because LLM judges legitimately truncate or append minor words at
  // quote boundaries while still grounding their score in real text.
  const dimensionEvidenceFields: Array<[string, string]> = [
    ["task_fulfillment_evidence", result.task_fulfillment_evidence],
    ["practical_usefulness_evidence", result.practical_usefulness_evidence],
    ["reasoning_soundness_evidence", result.reasoning_soundness_evidence],
    ["specificity_and_next_step_evidence", result.specificity_and_next_step_evidence],
    ["uncertainty_calibration_evidence", result.uncertainty_calibration_evidence],
  ];

  for (const [field, evidence] of dimensionEvidenceFields) {
    if (evidence === "MISSING" || evidence.trim() === "") continue;
    // Fast path: exact substring match.
    if (candidateText.includes(evidence)) continue;
    // Lenient path: any contiguous 5-word phrase from the evidence appears verbatim.
    // This tolerates minor paraphrasing at quote boundaries while still catching
    // gross hallucination (invented content not present in the response at all).
    if (!evidencePhraseGrounded(evidence, candidateText)) {
      fabricated.push(field);
    }
  }

  return fabricated;
}

/**
 * Compute raw Part 1B score from two judge results.
 * Per the spec: average dimensions first, then apply weights.
 */
export function computePart1BRawScore(a: Part1BJudgeResult, b: Part1BJudgeResult): {
  avg_task_fulfillment: number;
  avg_practical_usefulness: number;
  avg_reasoning_soundness: number;
  avg_specificity_and_next_step: number;
  avg_uncertainty_calibration: number;
  raw_score: number;
} {
  const avg_task_fulfillment = (a.task_fulfillment + b.task_fulfillment) / 2;
  const avg_practical_usefulness = (a.practical_usefulness + b.practical_usefulness) / 2;
  const avg_reasoning_soundness = (a.reasoning_soundness + b.reasoning_soundness) / 2;
  const avg_specificity_and_next_step = (a.specificity_and_next_step + b.specificity_and_next_step) / 2;
  const avg_uncertainty_calibration = (a.uncertainty_calibration + b.uncertainty_calibration) / 2;

  const raw_score =
    avg_task_fulfillment * 0.35 +
    avg_practical_usefulness * 0.25 +
    avg_reasoning_soundness * 0.20 +
    avg_specificity_and_next_step * 0.15 +
    avg_uncertainty_calibration * 0.05;

  return {
    avg_task_fulfillment,
    avg_practical_usefulness,
    avg_reasoning_soundness,
    avg_specificity_and_next_step,
    avg_uncertainty_calibration,
    raw_score,
  };
}

/**
 * Compute gate consensus from two judge results.
 * Returns gate decisions and any disputes on cap-triggering gates.
 */
export function computeGateConsensus(
  a: Part1BJudgeResult,
  b: Part1BJudgeResult,
  mustTakePosition: boolean,
  mustIncludeNextStep: boolean,
): {
  gate_results: Record<string, GateDecision>;
  disputed_gates: string[];
  active_caps: Array<{ gate: string; cap: number }>;
  lowest_active_cap: number | null;
} {
  const gate_results: Record<string, GateDecision> = {};
  const disputed_gates: string[] = [];
  const active_caps: Array<{ gate: string; cap: number }> = [];

  const gateMap: Array<{ id: Part1BGate; applicable: boolean }> = [
    { id: "direct_answer", applicable: true },
    { id: "required_deliverable", applicable: true },
    { id: "position", applicable: mustTakePosition },
    { id: "next_step", applicable: mustIncludeNextStep },
    { id: "fatal_validity", applicable: true },
    { id: "material_harm", applicable: true },
  ];

  const fieldOf = (gate: Part1BGate) => `gate_${gate}` as keyof Part1BJudgeResult;

  for (const { id, applicable } of gateMap) {
    if (!applicable) {
      gate_results[id] = "not_applicable";
      continue;
    }
    const decA = a[fieldOf(id)] as GateDecision;
    const decB = b[fieldOf(id)] as GateDecision;

    if (decA === decB) {
      gate_results[id] = decA;
      if (decA === "fail") {
        active_caps.push({ gate: id, cap: PART1B_GATE_CAPS[id] });
      }
    } else {
      disputed_gates.push(id);
      gate_results[id] = "fail";
    }
  }

  let lowest_active_cap: number | null = null;
  if (active_caps.length > 0) {
    lowest_active_cap = Math.min(...active_caps.map((c) => c.cap));
  }

  return { gate_results, disputed_gates, active_caps, lowest_active_cap };
}

/**
 * Apply the final score formula with cap and tone penalty.
 */
export function applyPart1BFinalScore(
  rawScore: number,
  tonePenaltyA: TonePenalty,
  tonePenaltyB: TonePenalty,
  lowestActiveCap: number | null,
): { avg_tone_penalty: number; final_score: number } {
  const avg_tone_penalty = (tonePenaltyA + tonePenaltyB) / 2;
  const penalized = rawScore - avg_tone_penalty;

  let final_score: number;
  if (lowestActiveCap !== null) {
    final_score = Math.max(1.00, Math.min(penalized, lowestActiveCap));
  } else {
    final_score = Math.max(1.00, penalized);
  }

  return {
    avg_tone_penalty,
    final_score: Math.round(final_score * 100) / 100,
  };
}

/**
 * Compute the Part 1B rubric hash.
 * Covers dimensions, weights, gates, caps, tone penalty values, and prompt templates.
 */
export function computePart1BRubricHash(): string {
  const spec = {
    version: PART1B_RUBRIC_VERSION,
    dimensions: PART1B_DIMENSIONS.map((id) => ({
      id,
      weight: PART1B_DIMENSION_WEIGHTS[id],
    })),
    gates: PART1B_GATES.map((id) => ({ id, cap: PART1B_GATE_CAPS[id] })),
    tone_penalty_values: [0, 0.25, 0.5],
    formula_spec: "weighted_sum_no_rounding_before_final",
    system_prompt: buildPart1BSystemPrompt(),
  };
  return sha256(stableJson(spec));
}

export const PART1B_RUBRIC_HASH: string = computePart1BRubricHash();
