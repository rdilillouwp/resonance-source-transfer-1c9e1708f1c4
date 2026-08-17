import { callModel } from "./providers";
import { logSessionEvent } from "./audit-logger";
import { storage } from "../../storage";
import type { GovernorTier } from "./execution-governor";

export interface ProblemModel {
  entities: string[];
  goals: string[];
  constraints: string[];
  known_facts: string[];
  unknowns: string[];
  assumptions: string[];
  causal_links: string[];
  decision_axes: string[];
  failure_modes: string[];
}

export interface HypothesisScores {
  evidence_support: number;
  assumption_fragility: number;
  explanatory_power: number;
  constraint_fit: number;
}

export interface AdversarialResult {
  contradiction: boolean;
  unsupported_assumption: boolean;
  inferior_explanation: boolean;
  scenario_failure: boolean;
  verdict: "pass" | "conditional" | "fail";
  fragilitySignals: string[];
}

/**
 * Structured adversarial outcome used by downstream consumers that need
 * the full verdict context (verdict + fragility signals + contradiction flag).
 */
export interface AdversarialOutcome {
  verdict: "pass" | "conditional" | "fail";
  fragilitySignals: string[];
  contradictionDetected: boolean;
}

export interface Hypothesis {
  id: string;
  summary: string;
  assumptions: string[];
  supporting_evidence: string[];
  risk: string;
  disconfirmers: string[];
  scores: HypothesisScores;
  adversarial_result: AdversarialResult;
  composite_score: number;
}

export interface UncertaintyMap {
  supported_claims: string[];
  assumptions: string[];
  critical_unknowns: string[];
  fragile_points: string[];
  confidence_level: "high" | "medium" | "low";
}

export type SelectionMode =
  | "single_hypothesis_selected"
  | "meta_conclusion_selected"
  | "multi_outcome_unresolved"
  | "selection_failed"
  | "best_available_conditional";

export interface SelectionState {
  selected_hypothesis_id: string | null;
  competing_hypothesis_ids: string[];
  selection_reason: string;
  forced_multi_outcome: boolean;
  selection_mode: SelectionMode;
  selected_object_type: "hypothesis" | "meta_conclusion" | "none";
  selection_blockers: string[];
  meta_conclusion?: string;
}

export type CognitionOutputStatus = "certified" | "advisory" | "degraded";

export type TrustState = "trusted" | "tentative" | "untrusted";

export interface TrustStateMap {
  trust_level: TrustState;
  fragility_score: number;
  degradation_reasons: string[];
}

export interface DeterministicCognitionState {
  problem_model: ProblemModel;
  hypotheses: Hypothesis[];
  uncertainty_map: UncertaintyMap;
  selection_state: SelectionState;
  trust_state: TrustStateMap;
  output_status: CognitionOutputStatus;
  execution_step_log: number[];
  session_valid: boolean;
  failure_reason: string | null;
  revision_used: boolean;
  anti_rationalization_locked: boolean;
}

export interface CognitionPipelineResult {
  state: DeterministicCognitionState;
  final_output: string;
  bypassed: boolean;
}

const EXPECTED_STEP_ORDER = [1, 2, 3, 4, 5, 6, 7, 8, 9];

function validateStepOrder(steps: number[]): { valid: boolean; reason: string | null } {
  if (steps.length !== EXPECTED_STEP_ORDER.length) {
    return { valid: false, reason: `Expected ${EXPECTED_STEP_ORDER.length} steps but got ${steps.length}` };
  }
  for (let i = 0; i < steps.length; i++) {
    if (steps[i] !== EXPECTED_STEP_ORDER[i]) {
      return { valid: false, reason: `Step ${i + 1} expected ${EXPECTED_STEP_ORDER[i]} but got ${steps[i]}` };
    }
  }
  return { valid: true, reason: null };
}

export function computeCompositeScore(scores: HypothesisScores): number {
  return (
    scores.evidence_support * 0.35 +
    (10 - scores.assumption_fragility) * 0.25 +
    scores.explanatory_power * 0.20 +
    scores.constraint_fit * 0.20
  );
}

/**
 * DETERMINISTIC RULE: An assumption is critical if its removal causes the hypothesis
 * to reverse, collapse, or become non-actionable.
 *
 * Implementation: A hypothesis's assumption is critical when the hypothesis has ZERO
 * supporting evidence. With no independent evidence base, the entire hypothesis rests on
 * the assumption; removing it leaves nothing standing. When any supporting evidence
 * exists, the hypothesis has an independent foundation and survives the removal of the
 * assumption (weakened but not collapsed → conditional rather than fatal).
 *
 * Why: This is deterministic and auditable — no LLM judgment required. The evidence
 * array is the ground truth for "does this hypothesis have a foundation independent
 * of the assumption?".
 */
export function isCriticalAssumption(hypothesis: Pick<Hypothesis, "supporting_evidence">): boolean {
  return hypothesis.supporting_evidence.length === 0;
}

/**
 * Generate human-readable fragility signals from adversarial flags and hypothesis context.
 * These describe WHY the hypothesis is conditional (not a hard failure) so downstream
 * consumers can surface them as transparency notes rather than blocking verdicts.
 * Returns empty array for "pass" and "fail" verdicts — signals only apply to "conditional".
 */
export function computeFragilitySignals(
  result: Pick<AdversarialResult, "contradiction" | "unsupported_assumption" | "inferior_explanation" | "scenario_failure">,
  verdict: AdversarialResult["verdict"],
  hypothesis: Pick<Hypothesis, "risk" | "assumptions">,
): string[] {
  if (verdict !== "conditional") return [];

  const signals: string[] = [];
  if (result.scenario_failure) {
    signals.push(hypothesis.risk
      ? `Scenario fragility: ${hypothesis.risk}`
      : "This hypothesis may fail under adversarial real-world conditions");
  }
  if (result.unsupported_assumption) {
    if (hypothesis.assumptions.length > 0) {
      signals.push(`Assumption fragility: relies on "${hypothesis.assumptions[0]}" without verified evidence`);
    } else {
      signals.push("Assumption fragility: relies on an assumption without verified evidence");
    }
  }
  return signals;
}

/**
 * Determine the adversarial verdict for a hypothesis.
 *
 * PASS/CONDITIONAL/FAIL semantics (v2):
 * - FAIL: structural invalidity — contradiction detected, or a clearly inferior explanation
 *   exists, or the hypothesis relies on a CRITICAL assumption with no evidence base at all.
 * - CONDITIONAL: hypothesis is viable but fragile — it may fail under real-world pressure
 *   (scenario_failure) or relies on a non-critical unsupported assumption (one where some
 *   independent evidence still supports the hypothesis even without the assumption).
 * - PASS: no disqualifying flags.
 *
 * @param hypothesis — optional; needed for critical-assumption classification.
 *   When omitted, any unsupported_assumption is treated as critical (safe default).
 */
export function determineAdversarialVerdict(
  result: Pick<AdversarialResult, "contradiction" | "unsupported_assumption" | "inferior_explanation" | "scenario_failure">,
  hypothesis?: Pick<Hypothesis, "supporting_evidence">,
): AdversarialResult["verdict"] {
  // Hard disqualifiers: structural invalidity that cannot be conditionally accepted
  if (result.contradiction) return "fail";
  if (result.inferior_explanation) return "fail";

  // Critical-assumption check: only a hard fail when no independent evidence supports
  // the hypothesis. Non-critical unsupported assumptions weaken to "conditional".
  if (result.unsupported_assumption) {
    if (!hypothesis || isCriticalAssumption(hypothesis)) return "fail";
  }

  // Fragility signals: hypothesis is viable but conditional under real-world pressure
  if (result.scenario_failure || result.unsupported_assumption) return "conditional";

  return "pass";
}

export function runDeterministicSelection(hypotheses: Hypothesis[]): SelectionState {
  const sorted = [...hypotheses].sort((a, b) => b.composite_score - a.composite_score);

  const passHypotheses = sorted.filter(h => h.adversarial_result.verdict === "pass");
  const conditionalHypotheses = sorted.filter(h => h.adversarial_result.verdict === "conditional");

  // True selection failure: no viable hypothesis at any tier
  if (passHypotheses.length === 0 && conditionalHypotheses.length === 0) {
    return {
      selected_hypothesis_id: null,
      competing_hypothesis_ids: sorted.map(h => h.id),
      selection_reason: "All hypotheses failed adversarial evaluation — no viable hypothesis exists",
      forced_multi_outcome: false,
      selection_mode: "selection_failed",
      selected_object_type: "none",
      selection_blockers: ["all_hypotheses_failed_adversarial"],
    };
  }

  // Prefer PASS hypotheses. Fall back to CONDITIONAL only when no PASS hypotheses exist.
  const viableHypotheses = passHypotheses.length > 0 ? passHypotheses : conditionalHypotheses;
  const isBestAvailableConditional = passHypotheses.length === 0;

  const top = viableHypotheses[0];

  // Gap check for meta-conclusion applies ONLY to PASS hypotheses. When we are in
  // best_available_conditional mode we always select the top-scoring viable hypothesis —
  // forcing a meta-conclusion when no PASS exists would produce an unhelpful stalemate.
  if (!isBestAvailableConditional && viableHypotheses.length > 1) {
    const second = viableHypotheses[1];
    const gap = top.composite_score - second.composite_score;
    if (gap < 1.0) {
      const metaConclusion = `Evidence is insufficient to select a single hypothesis. ${viableHypotheses.length} hypotheses remain viable with score gap ${gap.toFixed(2)}. Remaining: ${viableHypotheses.map(h => `${h.id} (${h.composite_score.toFixed(2)})`).join(", ")}`;
      return {
        selected_hypothesis_id: null,
        competing_hypothesis_ids: viableHypotheses.map(h => h.id),
        selection_reason: `Score gap ${gap.toFixed(2)} < 1.0 between top hypotheses — meta-conclusion selected`,
        forced_multi_outcome: true,
        selection_mode: "meta_conclusion_selected",
        selected_object_type: "meta_conclusion",
        selection_blockers: [`score_gap_insufficient: ${gap.toFixed(2)}`],
        meta_conclusion: metaConclusion,
      };
    }
  }

  return {
    selected_hypothesis_id: top.id,
    competing_hypothesis_ids: viableHypotheses.filter(h => h.id !== top.id).map(h => h.id),
    selection_reason: isBestAvailableConditional
      ? `Hypothesis ${top.id} selected as best available conditional (score: ${top.composite_score.toFixed(2)}) — all hypotheses had conditional adversarial verdicts`
      : `Hypothesis ${top.id} selected with composite score ${top.composite_score.toFixed(2)}`,
    forced_multi_outcome: false,
    selection_mode: isBestAvailableConditional ? "best_available_conditional" : "single_hypothesis_selected",
    selected_object_type: "hypothesis",
    selection_blockers: [],
  };
}

export function computeConfidenceLevel(
  selectionState: SelectionState,
  hypotheses: Hypothesis[],
): "high" | "medium" | "low" {
  if (selectionState.forced_multi_outcome) {
    return "low";
  }

  if (selectionState.selection_mode === "selection_failed") {
    return "low";
  }

  if (!selectionState.selected_hypothesis_id) {
    return "low";
  }

  const selected = hypotheses.find(h => h.id === selectionState.selected_hypothesis_id);
  if (!selected) return "low";

  // best_available_conditional: ceiling is "medium" — the hypothesis survived adversarial
  // evaluation but is fragile; we cap confidence to avoid overclaiming certainty.
  if (selectionState.selection_mode === "best_available_conditional") {
    const fragility = selected.scores.assumption_fragility;
    if (fragility >= 7) return "low";
    return "medium";
  }

  const fragility = selected.scores.assumption_fragility;
  if (fragility >= 7) return "low";
  if (fragility >= 4) return "medium";
  return "high";
}

export function computeTrustState(
  selectionState: SelectionState,
  hypotheses: Hypothesis[],
  uncertaintyMap: UncertaintyMap,
): TrustStateMap {
  const degradation_reasons: string[] = [];
  const selected = hypotheses.find(h => h.id === selectionState.selected_hypothesis_id);
  const fragility_score = selected ? selected.scores.assumption_fragility : 10;

  if (selectionState.forced_multi_outcome) degradation_reasons.push("forced_multi_outcome");
  if (selectionState.selection_mode === "selection_failed") degradation_reasons.push("selection_failed");
  if (!selected && selectionState.selection_mode !== "selection_failed") degradation_reasons.push("no_selected_hypothesis");
  if (selected && selected.adversarial_result.verdict === "fail") degradation_reasons.push("adversarial_fail");
  if (selected && selected.adversarial_result.verdict === "conditional") degradation_reasons.push("adversarial_conditional");
  if (uncertaintyMap.confidence_level === "low") degradation_reasons.push("low_confidence");
  if (fragility_score >= 7) degradation_reasons.push("high_fragility");

  let trust_level: TrustState;
  if (degradation_reasons.length === 0 && fragility_score < 4) {
    trust_level = "trusted";
  } else if (degradation_reasons.length <= 1 && fragility_score < 7) {
    trust_level = "tentative";
  } else {
    trust_level = "untrusted";
  }

  return { trust_level, fragility_score, degradation_reasons };
}

export function computeOutputStatus(
  selectionState: SelectionState,
  hypotheses: Hypothesis[],
): CognitionOutputStatus {
  if (selectionState.forced_multi_outcome) return "degraded";

  if (selectionState.selection_mode === "selection_failed") return "degraded";

  const selected = hypotheses.find(h => h.id === selectionState.selected_hypothesis_id);
  if (!selected) return "degraded";

  // best_available_conditional: hypothesis was selected despite conditional verdict —
  // output is advisory (not certified, not degraded) because a viable selection was made
  if (selectionState.selection_mode === "best_available_conditional") return "advisory";

  if (selected.scores.assumption_fragility >= 7) return "degraded";
  if (selected.adversarial_result.verdict !== "pass") return "degraded";

  return "certified";
}

export function isLowComplexity(tier: GovernorTier): boolean {
  return tier === "LOW";
}

const PROBLEM_MODEL_PROMPT = `You are a structured problem decomposition engine. Given the user's input, extract a problem model.

Return ONLY valid JSON with this exact structure:
{
  "entities": ["list of key entities/actors mentioned"],
  "goals": ["list of goals or desired outcomes"],
  "constraints": ["list of constraints or limitations"],
  "known_facts": ["list of established facts"],
  "unknowns": ["list of unknowns or uncertainties"],
  "assumptions": ["list of assumptions being made"],
  "causal_links": ["list of cause-effect relationships"],
  "decision_axes": ["list of dimensions along which decisions vary"],
  "failure_modes": ["list of ways the situation could fail"]
}

Extract from the user's actual input. Do not invent. If a field has no entries, use an empty array.`;

const HYPOTHESIS_GENERATION_PROMPT = `You are a hypothesis generation engine. Given a problem model and the original user input, generate 2-4 distinct hypotheses that could answer or address the problem.

Each hypothesis must be a genuinely different approach or conclusion, not minor variations.

Return ONLY valid JSON array:
[
  {
    "id": "h1",
    "summary": "one sentence summary",
    "assumptions": ["assumptions this hypothesis depends on"],
    "supporting_evidence": ["evidence supporting this hypothesis"],
    "risk": "primary risk of this hypothesis",
    "disconfirmers": ["what would disprove this hypothesis"]
  }
]

Generate 2-4 hypotheses. Each must have all fields populated.`;

const SCORING_PROMPT = `You are a hypothesis scoring engine. Score each hypothesis on exactly four dimensions using integer scores 0-10.

Scoring rules (strict):
- evidence_support: 0-3 weak/missing evidence, 4-6 partial evidence, 7-10 strong evidence
- assumption_fragility: 0-3 minimal assumptions, 4-6 moderate assumptions, 7-10 highly fragile/many assumptions
- explanatory_power: 0-3 poor explanation, 4-6 partial explanation, 7-10 strong explanation
- constraint_fit: 0-3 violates constraints, 4-6 partial fit, 7-10 strong fit

Return ONLY valid JSON array matching hypothesis order:
[
  {
    "id": "h1",
    "evidence_support": 7,
    "assumption_fragility": 3,
    "explanatory_power": 8,
    "constraint_fit": 6
  }
]`;

const ADVERSARIAL_PROMPT = `You are an adversarial testing engine. For each hypothesis, determine if it fails under any of these boolean conditions:

1. contradiction: Does the hypothesis contradict established facts or internal logic?
2. unsupported_assumption: Does the hypothesis rely on a critical assumption with no evidence?
3. inferior_explanation: Is there clearly a better explanation that this hypothesis ignores?
4. scenario_failure: Does this hypothesis fail under a plausible real-world scenario?

Return ONLY valid JSON array:
[
  {
    "id": "h1",
    "contradiction": false,
    "unsupported_assumption": false,
    "inferior_explanation": false,
    "scenario_failure": false
  }
]

Be rigorous. If ANY condition is true, mark it true.`;

function parseJsonFromLLM(raw: string): any {
  let cleaned = raw.replace(/```json\n?|```/g, "").trim();
  const firstBrace = cleaned.indexOf("{");
  const firstBracket = cleaned.indexOf("[");

  let startChar: string;
  let endChar: string;
  let startPos: number;

  if (firstBracket >= 0 && (firstBrace < 0 || firstBracket < firstBrace)) {
    startChar = "[";
    endChar = "]";
    startPos = firstBracket;
  } else if (firstBrace >= 0) {
    startChar = "{";
    endChar = "}";
    startPos = firstBrace;
  } else {
    throw new Error("No JSON structure found in LLM output");
  }

  let depth = 0;
  let endPos = -1;
  let inString = false;
  let escape = false;

  for (let i = startPos; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (escape) { escape = false; continue; }
    if (ch === "\\") { escape = true; continue; }
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (ch === startChar || ch === "{" || ch === "[") depth++;
    if (ch === endChar || ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) { endPos = i; break; }
    }
  }

  if (endPos > startPos) {
    cleaned = cleaned.substring(startPos, endPos + 1);
  }

  cleaned = cleaned.replace(/,\s*}/g, "}").replace(/,\s*]/g, "]");
  return JSON.parse(cleaned);
}

// ── Structured output schemas for deterministic cognition steps 1–4 ───────────
// These schemas are passed to callModel(structuredOutputSchema) so OpenAI
// enforces the response shape at the API level, eliminating JSON extraction
// errors from prose-wrapped or malformed outputs. parseJsonFromLLM remains
// as a robust fallback for providers that don't support structured outputs.

const PROBLEM_MODEL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["entities","goals","constraints","known_facts","unknowns","assumptions","causal_links","decision_axes","failure_modes"],
  properties: {
    entities:      { type: "array", items: { type: "string" } },
    goals:         { type: "array", items: { type: "string" } },
    constraints:   { type: "array", items: { type: "string" } },
    known_facts:   { type: "array", items: { type: "string" } },
    unknowns:      { type: "array", items: { type: "string" } },
    assumptions:   { type: "array", items: { type: "string" } },
    causal_links:  { type: "array", items: { type: "string" } },
    decision_axes: { type: "array", items: { type: "string" } },
    failure_modes: { type: "array", items: { type: "string" } },
  },
} as const;

const HYPOTHESES_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["hypotheses"],
  properties: {
    hypotheses: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "summary", "assumptions", "supporting_evidence", "risk", "disconfirmers"],
        properties: {
          id:                 { type: "string" },
          summary:            { type: "string" },
          assumptions:        { type: "array", items: { type: "string" } },
          supporting_evidence:{ type: "array", items: { type: "string" } },
          risk:               { type: "string" },
          disconfirmers:      { type: "array", items: { type: "string" } },
        },
      },
    },
  },
} as const;

const SCORES_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["scores"],
  properties: {
    scores: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "evidence_support", "assumption_fragility", "explanatory_power", "constraint_fit"],
        properties: {
          id:                  { type: "string" },
          evidence_support:    { type: "number" },
          assumption_fragility:{ type: "number" },
          explanatory_power:   { type: "number" },
          constraint_fit:      { type: "number" },
        },
      },
    },
  },
} as const;

const ADVERSARIAL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["results"],
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "contradiction", "unsupported_assumption", "inferior_explanation", "scenario_failure"],
        properties: {
          id:                     { type: "string" },
          contradiction:          { type: "boolean" },
          unsupported_assumption: { type: "boolean" },
          inferior_explanation:   { type: "boolean" },
          scenario_failure:       { type: "boolean" },
        },
      },
    },
  },
} as const;

async function step1BuildProblemModel(userInput: string): Promise<ProblemModel> {
  const result = await callModel({
    provider: "openai",
    role: "deterministic_problem_model",
    messages: [
      { role: "system", content: PROBLEM_MODEL_PROMPT },
      { role: "user", content: userInput },
    ],
    maxTokens: 1500,
    skipInspection: true,
    structuredOutputSchema: {
      name: "deterministic_problem_model",
      description: "Structured deterministic cognition problem model",
      schema: PROBLEM_MODEL_SCHEMA,
    },
  });

  const parsed = parseJsonFromLLM(result.output);
  return {
    entities: Array.isArray(parsed.entities) ? parsed.entities : [],
    goals: Array.isArray(parsed.goals) ? parsed.goals : [],
    constraints: Array.isArray(parsed.constraints) ? parsed.constraints : [],
    known_facts: Array.isArray(parsed.known_facts) ? parsed.known_facts : [],
    unknowns: Array.isArray(parsed.unknowns) ? parsed.unknowns : [],
    assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions : [],
    causal_links: Array.isArray(parsed.causal_links) ? parsed.causal_links : [],
    decision_axes: Array.isArray(parsed.decision_axes) ? parsed.decision_axes : [],
    failure_modes: Array.isArray(parsed.failure_modes) ? parsed.failure_modes : [],
  };
}

async function step2GenerateHypotheses(
  userInput: string,
  problemModel: ProblemModel,
): Promise<Hypothesis[]> {
  const problemContext = JSON.stringify(problemModel, null, 2);

  const result = await callModel({
    provider: "openai",
    role: "deterministic_hypotheses",
    messages: [
      { role: "system", content: HYPOTHESIS_GENERATION_PROMPT },
      { role: "user", content: `PROBLEM MODEL:\n${problemContext}\n\nORIGINAL INPUT:\n${userInput}` },
    ],
    maxTokens: 2000,
    skipInspection: true,
    structuredOutputSchema: {
      name: "deterministic_hypotheses",
      description: "Structured hypothesis generation result wrapped in hypotheses array",
      schema: HYPOTHESES_SCHEMA,
    },
  });

  // Structured output returns {hypotheses: [...]}; fallback (older prompt, non-schema provider)
  // may return a raw array. Accept both shapes for backward compatibility.
  const rawParsed = parseJsonFromLLM(result.output);
  const parsed = Array.isArray(rawParsed)
    ? rawParsed
    : Array.isArray((rawParsed as Record<string, unknown>)?.hypotheses)
      ? (rawParsed as Record<string, unknown[]>).hypotheses
      : rawParsed;
  if (!Array.isArray(parsed) || parsed.length < 2) {
    throw new Error(`Hypothesis generation produced ${Array.isArray(parsed) ? parsed.length : 0} hypotheses — minimum 2 required`);
  }

  const hypotheses: Hypothesis[] = parsed.slice(0, 4).map((h: any, i: number) => ({
    id: h.id || `h${i + 1}`,
    summary: h.summary || "",
    assumptions: Array.isArray(h.assumptions) ? h.assumptions : [],
    supporting_evidence: Array.isArray(h.supporting_evidence) ? h.supporting_evidence : [],
    risk: h.risk || "",
    disconfirmers: Array.isArray(h.disconfirmers) ? h.disconfirmers : [],
    scores: { evidence_support: 0, assumption_fragility: 0, explanatory_power: 0, constraint_fit: 0 },
    adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false, verdict: "pass" as const, fragilitySignals: [] },
    composite_score: 0,
  }));

  return hypotheses;
}

async function step3ScoreHypotheses(
  userInput: string,
  problemModel: ProblemModel,
  hypotheses: Hypothesis[],
): Promise<Hypothesis[]> {
  const context = hypotheses.map(h => `${h.id}: ${h.summary}\nAssumptions: ${h.assumptions.join("; ")}\nEvidence: ${h.supporting_evidence.join("; ")}`).join("\n\n");

  const result = await callModel({
    provider: "openai",
    role: "deterministic_hypothesis_scoring",
    messages: [
      { role: "system", content: SCORING_PROMPT },
      {
        role: "user",
        // BUG-39: Guard against empty arrays producing blank sections. When a field
        // is absent the LLM must see "[NONE]" so it does not hallucinate constraints
        // or known-facts to fill the gap.
        content: `PROBLEM CONSTRAINTS: ${(problemModel.constraints ?? []).length > 0 ? (problemModel.constraints ?? []).join("; ") : "[NONE]"}\nKNOWN FACTS: ${(problemModel.known_facts ?? []).length > 0 ? (problemModel.known_facts ?? []).join("; ") : "[NONE]"}\n\nHYPOTHESES:\n${context}\n\nORIGINAL INPUT:\n${userInput}`,
      },
    ],
    maxTokens: 1000,
    skipInspection: true,
    structuredOutputSchema: {
      name: "deterministic_scores",
      description: "Structured hypothesis scoring result wrapped in scores array",
      schema: SCORES_SCHEMA,
    },
  });

  // Structured output returns {scores: [...]}; fallback may return a raw array.
  const rawParsed = parseJsonFromLLM(result.output);
  const parsed = Array.isArray(rawParsed)
    ? rawParsed
    : Array.isArray((rawParsed as Record<string, unknown>)?.scores)
      ? (rawParsed as Record<string, unknown[]>).scores
      : rawParsed;
  if (!Array.isArray(parsed)) {
    throw new Error("Scoring did not produce an array");
  }

  const scoreMap = new Map<string, any>();
  for (const s of parsed) {
    if (s.id) scoreMap.set(s.id, s);
  }

  return hypotheses.map(h => {
    const s = scoreMap.get(h.id);
    if (s) {
      const clamp = (v: any) => Math.max(0, Math.min(10, typeof v === "number" ? Math.round(v) : 5));
      h.scores = {
        evidence_support: clamp(s.evidence_support),
        assumption_fragility: clamp(s.assumption_fragility),
        explanatory_power: clamp(s.explanatory_power),
        constraint_fit: clamp(s.constraint_fit),
      };
    }
    return h;
  });
}

async function step4RunAdversarial(
  userInput: string,
  problemModel: ProblemModel,
  hypotheses: Hypothesis[],
): Promise<Hypothesis[]> {
  const context = hypotheses.map(h =>
    `${h.id}: ${h.summary}\nAssumptions: ${h.assumptions.join("; ")}\nEvidence: ${h.supporting_evidence.join("; ")}\nRisk: ${h.risk}`
  ).join("\n\n");

  const result = await callModel({
    provider: "openai",
    role: "deterministic_adversarial",
    messages: [
      { role: "system", content: ADVERSARIAL_PROMPT },
      {
        role: "user",
        // BUG-39: Guard against empty arrays producing blank sections (same fix as step3).
        // Also adds ?. null-safety in case state reconstruction produces a null problemModel.
        content: `PROBLEM CONSTRAINTS: ${(problemModel?.constraints ?? []).length > 0 ? (problemModel.constraints ?? []).join("; ") : "[NONE]"}\nKNOWN FACTS: ${(problemModel?.known_facts ?? []).length > 0 ? (problemModel.known_facts ?? []).join("; ") : "[NONE]"}\nFAILURE MODES: ${(problemModel?.failure_modes ?? []).length > 0 ? (problemModel.failure_modes ?? []).join("; ") : "[NONE]"}\n\nHYPOTHESES:\n${context}\n\nORIGINAL INPUT:\n${userInput}`,
      },
    ],
    maxTokens: 1000,
    skipInspection: true,
    structuredOutputSchema: {
      name: "deterministic_adversarial",
      description: "Structured adversarial evaluation result wrapped in results array",
      schema: ADVERSARIAL_SCHEMA,
    },
  });

  // Structured output returns {results: [...]}; fallback may return a raw array.
  const rawParsed = parseJsonFromLLM(result.output);
  const parsed = Array.isArray(rawParsed)
    ? rawParsed
    : Array.isArray((rawParsed as Record<string, unknown>)?.results)
      ? (rawParsed as Record<string, unknown[]>).results
      : rawParsed;
  if (!Array.isArray(parsed)) {
    throw new Error("Adversarial evaluation did not produce an array");
  }

  const advMap = new Map<string, any>();
  for (const a of parsed) {
    if (a.id) advMap.set(a.id, a);
  }

  return hypotheses.map(h => {
    const a = advMap.get(h.id);
    if (a) {
      const rawResult = {
        contradiction: !!a.contradiction,
        unsupported_assumption: !!a.unsupported_assumption,
        inferior_explanation: !!a.inferior_explanation,
        scenario_failure: !!a.scenario_failure,
      };
      const verdict = determineAdversarialVerdict(rawResult, h);
      const fragilitySignals = computeFragilitySignals(rawResult, verdict, h);
      h.adversarial_result = {
        ...rawResult,
        verdict,
        fragilitySignals,
      };
    }
    return h;
  });
}

function step5UpdateScoresAfterAdversarial(hypotheses: Hypothesis[]): Hypothesis[] {
  return hypotheses;
}

function step6ComputeCompositeScores(hypotheses: Hypothesis[]): Hypothesis[] {
  return hypotheses.map(h => {
    h.composite_score = computeCompositeScore(h.scores);
    return h;
  });
}

function step7Select(hypotheses: Hypothesis[]): SelectionState {
  return runDeterministicSelection(hypotheses);
}

function step8BuildUncertaintyMap(
  selectionState: SelectionState,
  hypotheses: Hypothesis[],
  problemModel: ProblemModel,
): UncertaintyMap {
  const selected = hypotheses.find(h => h.id === selectionState.selected_hypothesis_id);
  const confidenceLevel = computeConfidenceLevel(selectionState, hypotheses);

  const supportedClaims: string[] = [];
  const assumptionsList: string[] = [];
  const criticalUnknowns: string[] = [];
  const fragilePoints: string[] = [];

  if (selected) {
    supportedClaims.push(...selected.supporting_evidence);
    assumptionsList.push(...selected.assumptions);
    fragilePoints.push(selected.risk);
    if (selected.disconfirmers.length > 0) {
      criticalUnknowns.push(...selected.disconfirmers);
    }
  } else {
    for (const h of hypotheses) {
      assumptionsList.push(...h.assumptions);
      fragilePoints.push(h.risk);
    }
  }

  criticalUnknowns.push(...problemModel.unknowns);

  return {
    supported_claims: supportedClaims,
    assumptions: [...new Set(assumptionsList)],
    critical_unknowns: [...new Set(criticalUnknowns)],
    fragile_points: [...new Set(fragilePoints)],
    confidence_level: confidenceLevel,
  };
}

function step9ConstructFinalOutput(
  selectionState: SelectionState,
  hypotheses: Hypothesis[],
  uncertaintyMap: UncertaintyMap,
  outputStatus: CognitionOutputStatus,
): string {
  const lines: string[] = [];

  lines.push(`[SELECTION_MODE: ${selectionState.selection_mode}]`);

  if (selectionState.selection_mode === "meta_conclusion_selected") {
    lines.push(`[META-CONCLUSION — ${outputStatus.toUpperCase()}]`);
    lines.push("");
    lines.push("SYSTEM IS SELECTING A META-CONCLUSION: Evidence is insufficient for singular hypothesis selection.");
    lines.push("");
    if (selectionState.meta_conclusion) {
      lines.push(selectionState.meta_conclusion);
      lines.push("");
    }
    lines.push("Remaining viable hypotheses:");
    for (const hId of selectionState.competing_hypothesis_ids) {
      const h = hypotheses.find(x => x.id === hId);
      if (h) {
        lines.push(`- ${h.id} (score: ${h.composite_score.toFixed(2)}, verdict: ${h.adversarial_result.verdict}): ${h.summary}`);
      }
    }
    lines.push("");
    lines.push(`Reason: ${selectionState.selection_reason}`);
  } else if (selectionState.forced_multi_outcome) {
    lines.push(`[MULTI-OUTCOME — ${outputStatus.toUpperCase()}]`);
    lines.push("");
    lines.push("Multiple hypotheses remain viable. No single hypothesis can be selected with confidence.");
    lines.push("");
    lines.push("Competing hypotheses:");
    for (const hId of selectionState.competing_hypothesis_ids) {
      const h = hypotheses.find(x => x.id === hId);
      if (h) {
        lines.push(`- ${h.id} (score: ${h.composite_score.toFixed(2)}, verdict: ${h.adversarial_result.verdict}): ${h.summary}`);
      }
    }
    lines.push("");
    lines.push(`Reason: ${selectionState.selection_reason}`);
  } else if (selectionState.selection_mode === "selection_failed") {
    lines.push(`[NO VIABLE HYPOTHESIS — ${outputStatus.toUpperCase()}]`);
    lines.push("");
    lines.push("All hypotheses failed adversarial evaluation. No viable hypothesis can be selected.");
    lines.push("");
    lines.push(`Reason: ${selectionState.selection_reason}`);
  } else {
    const selected = hypotheses.find(h => h.id === selectionState.selected_hypothesis_id);
    if (selected) {
      lines.push(`[SELECTED — ${outputStatus.toUpperCase()}]`);
      lines.push("");
      lines.push(selected.summary);
      lines.push("");
      lines.push(`Composite Score: ${selected.composite_score.toFixed(2)}`);
      lines.push(`Adversarial Verdict: ${selected.adversarial_result.verdict}`);
      lines.push(`Primary Risk: ${selected.risk}`);
      if (selectionState.selection_mode === "best_available_conditional" && selected.adversarial_result.fragilitySignals.length > 0) {
        lines.push("");
        lines.push("Fragility Conditions:");
        for (const signal of selected.adversarial_result.fragilitySignals) {
          lines.push(`- ${signal}`);
        }
      }
    }
  }

  lines.push("");
  lines.push(`Confidence: ${uncertaintyMap.confidence_level}`);

  if (uncertaintyMap.critical_unknowns.length > 0) {
    lines.push("");
    lines.push("Critical Unknowns:");
    for (const u of uncertaintyMap.critical_unknowns.slice(0, 5)) {
      lines.push(`- ${u}`);
    }
  }

  if (uncertaintyMap.fragile_points.length > 0) {
    lines.push("");
    lines.push("Fragile Points:");
    for (const f of uncertaintyMap.fragile_points.slice(0, 5)) {
      lines.push(`- ${f}`);
    }
  }

  return lines.join("\n");
}

function applyRevision(
  hypotheses: Hypothesis[],
  selectionState: SelectionState,
): { hypotheses: Hypothesis[]; selectionState: SelectionState; revised: boolean } {
  if (!selectionState.forced_multi_outcome) {
    return { hypotheses, selectionState, revised: false };
  }

  const sorted = [...hypotheses].sort((a, b) => b.composite_score - a.composite_score);
  const topFailed = sorted.find(h => h.adversarial_result.verdict === "fail");

  if (!topFailed) {
    return { hypotheses, selectionState, revised: false };
  }

  const nextPassing = sorted.find(h => h.adversarial_result.verdict !== "fail" && h.id !== topFailed.id);
  if (nextPassing) {
    const newSelection = runDeterministicSelection(hypotheses.filter(h => h.id !== topFailed.id));
    return { hypotheses, selectionState: newSelection, revised: true };
  }

  return { hypotheses, selectionState, revised: false };
}

function validateAntiRationalization(
  selectionState: SelectionState,
  finalOutput: string,
  hypotheses: Hypothesis[],
): { valid: boolean; reason: string | null } {
  if (selectionState.forced_multi_outcome) {
    return { valid: true, reason: null };
  }

  const selected = hypotheses.find(h => h.id === selectionState.selected_hypothesis_id);
  if (!selected) {
    return { valid: false, reason: "Selected hypothesis not found in hypotheses array" };
  }

  if (!finalOutput.includes(selected.summary.slice(0, 50))) {
    return { valid: false, reason: "Final output does not reference selected hypothesis summary — potential post-selection modification" };
  }

  return { valid: true, reason: null };
}

export async function runDeterministicCognitionPipeline(
  sessionId: number,
  userInput: string,
  tier: GovernorTier,
): Promise<CognitionPipelineResult> {
  if (isLowComplexity(tier)) {
    await logSessionEvent(sessionId, "deterministic_cognition_bypass", {
      reason: "LOW complexity tier — skipping hypothesis system",
      tier,
    });
    return {
      state: createEmptyState(),
      final_output: "",
      bypassed: true,
    };
  }

  const state: DeterministicCognitionState = createEmptyState();
  state.session_valid = true;

  try {
    state.execution_step_log.push(1);
    state.problem_model = await step1BuildProblemModel(userInput);
    await logSessionEvent(sessionId, "deterministic_cognition_step", { step: 1, name: "build_problem_model", entities: state.problem_model.entities.length, constraints: state.problem_model.constraints.length });

    state.execution_step_log.push(2);
    state.hypotheses = await step2GenerateHypotheses(userInput, state.problem_model);
    await logSessionEvent(sessionId, "deterministic_cognition_step", { step: 2, name: "generate_hypotheses", count: state.hypotheses.length });

    state.execution_step_log.push(3);
    state.hypotheses = await step3ScoreHypotheses(userInput, state.problem_model, state.hypotheses);
    await logSessionEvent(sessionId, "deterministic_cognition_step", { step: 3, name: "score_hypotheses", scores: state.hypotheses.map(h => ({ id: h.id, scores: h.scores })) });

    state.execution_step_log.push(4);
    state.hypotheses = await step4RunAdversarial(userInput, state.problem_model, state.hypotheses);
    const step4Counts = {
      pass: state.hypotheses.filter(h => h.adversarial_result.verdict === "pass").length,
      conditional: state.hypotheses.filter(h => h.adversarial_result.verdict === "conditional").length,
      fail: state.hypotheses.filter(h => h.adversarial_result.verdict === "fail").length,
    };
    await logSessionEvent(sessionId, "deterministic_cognition_step", { step: 4, name: "adversarial_evaluation", verdictCounts: step4Counts, deterministicCognitionVersion: "v2", results: state.hypotheses.map(h => ({ id: h.id, verdict: h.adversarial_result.verdict, fragilitySignals: h.adversarial_result.fragilitySignals })) });

    state.execution_step_log.push(5);
    state.hypotheses = step5UpdateScoresAfterAdversarial(state.hypotheses);
    await logSessionEvent(sessionId, "deterministic_cognition_step", { step: 5, name: "update_scores" });

    state.execution_step_log.push(6);
    state.hypotheses = step6ComputeCompositeScores(state.hypotheses);
    await logSessionEvent(sessionId, "deterministic_cognition_step", { step: 6, name: "compute_composite", scores: state.hypotheses.map(h => ({ id: h.id, composite: h.composite_score })) });

    state.execution_step_log.push(7);
    state.selection_state = step7Select(state.hypotheses);

    const revision = applyRevision(state.hypotheses, state.selection_state);
    if (revision.revised) {
      state.selection_state = revision.selectionState;
      state.revision_used = true;
    }

    await logSessionEvent(sessionId, "deterministic_cognition_step", {
      step: 7, name: "selection",
      selected: state.selection_state.selected_hypothesis_id,
      forced_multi: state.selection_state.forced_multi_outcome,
      revision_used: state.revision_used,
    });

    // Step 8 propagation guard: a conditional hypothesis must carry at least one
    // fragilitySignal by the time synthesis runs. An empty fragilitySignals array on a
    // conditional verdict indicates a defect in computeFragilitySignals or adversarial
    // result construction — not a session data error.
    //
    // "Pipeline error:" prefix causes classifyDeterministicCognitionFailure to treat this
    // as an infrastructure fault (graceful bypass), allowing the phase pipeline to continue
    // while surfacing the gap in audit logs and session_valid for post-hoc investigation.
    if (
      state.selection_state.selection_mode === "best_available_conditional" &&
      state.selection_state.selected_hypothesis_id
    ) {
      const _selectedConditional = state.hypotheses.find(
        h => h.id === state.selection_state.selected_hypothesis_id
      );
      if (
        _selectedConditional &&
        _selectedConditional.adversarial_result.verdict === "conditional" &&
        _selectedConditional.adversarial_result.fragilitySignals.length === 0
      ) {
        state.session_valid = false;
        state.failure_reason =
          `Pipeline error: fragility signal propagation failure — hypothesis ` +
          `${_selectedConditional.id} carries verdict=conditional but has no fragilitySignals; ` +
          `this indicates a defect in computeFragilitySignals or adversarial result construction`;
        await logSessionEvent(sessionId, "deterministic_cognition_fragility_propagation_failure", {
          hypothesis_id: _selectedConditional.id,
          verdict: _selectedConditional.adversarial_result.verdict,
          fragilitySignals: [],
        }).catch((err: unknown) => console.warn('[DETERMINISTIC-COGNITION] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
      }
    }

    state.execution_step_log.push(8);
    state.uncertainty_map = step8BuildUncertaintyMap(state.selection_state, state.hypotheses, state.problem_model);
    state.output_status = computeOutputStatus(state.selection_state, state.hypotheses);
    state.trust_state = computeTrustState(state.selection_state, state.hypotheses, state.uncertainty_map);
    await logSessionEvent(sessionId, "deterministic_cognition_step", {
      step: 8, name: "uncertainty_and_trust",
      confidence: state.uncertainty_map.confidence_level,
      output_status: state.output_status,
      trust_level: state.trust_state.trust_level,
      fragility_score: state.trust_state.fragility_score,
    });

    state.execution_step_log.push(9);
    const finalOutput = step9ConstructFinalOutput(
      state.selection_state,
      state.hypotheses,
      state.uncertainty_map,
      state.output_status,
    );

    state.anti_rationalization_locked = true;
    const antiRatCheck = validateAntiRationalization(state.selection_state, finalOutput, state.hypotheses);
    if (!antiRatCheck.valid) {
      state.session_valid = false;
      state.failure_reason = `Anti-rationalization violation: ${antiRatCheck.reason}`;
      await logSessionEvent(sessionId, "deterministic_cognition_anti_rationalization_fail", {
        reason: antiRatCheck.reason,
      });
    }

    await logSessionEvent(sessionId, "deterministic_cognition_step", { step: 9, name: "construct_output", output_length: finalOutput.length });

    const orderCheck = validateStepOrder(state.execution_step_log);
    if (!orderCheck.valid) {
      state.session_valid = false;
      state.failure_reason = `Execution order violation: ${orderCheck.reason}`;
      await logSessionEvent(sessionId, "deterministic_cognition_order_violation", {
        expected: EXPECTED_STEP_ORDER,
        actual: state.execution_step_log,
        reason: orderCheck.reason,
      });
    }

    await persistCognitionState(sessionId, state);

    await logSessionEvent(sessionId, "deterministic_cognition_complete", {
      session_valid: state.session_valid,
      output_status: state.output_status,
      selected_hypothesis: state.selection_state.selected_hypothesis_id,
      selection_mode: state.selection_state.selection_mode,
      forced_multi_outcome: state.selection_state.forced_multi_outcome,
      confidence: state.uncertainty_map.confidence_level,
      step_count: state.execution_step_log.length,
      revision_used: state.revision_used,
      failure_reason: state.failure_reason,
      deterministicCognitionVersion: "v2",
      adversarial_pass_count: state.hypotheses.filter(h => h.adversarial_result.verdict === "pass").length,
      adversarial_conditional_count: state.hypotheses.filter(h => h.adversarial_result.verdict === "conditional").length,
      adversarial_fail_count: state.hypotheses.filter(h => h.adversarial_result.verdict === "fail").length,
    });

    return {
      state,
      final_output: finalOutput,
      bypassed: false,
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    state.session_valid = false;
    state.failure_reason = `Pipeline error: ${errMsg}`;

    await logSessionEvent(sessionId, "deterministic_cognition_error", {
      error: errMsg,
      steps_completed: state.execution_step_log,
    }).catch((err: unknown) => console.warn('[DETERMINISTIC-COGNITION] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));

    await persistCognitionState(sessionId, state).catch(err => {
      console.warn(`[DETERMINISTIC-COGNITION] Session ${sessionId}: persistCognitionState failed in error handler (phase=pipeline_error) — state may not be persisted:`, err instanceof Error ? err.message : String(err));
    });

    return {
      state,
      final_output: "",
      bypassed: false,
    };
  }
}

function createEmptyState(): DeterministicCognitionState {
  return {
    problem_model: {
      entities: [], goals: [], constraints: [], known_facts: [],
      unknowns: [], assumptions: [], causal_links: [], decision_axes: [], failure_modes: [],
    },
    hypotheses: [],
    uncertainty_map: {
      supported_claims: [], assumptions: [], critical_unknowns: [],
      fragile_points: [], confidence_level: "low",
    },
    selection_state: {
      selected_hypothesis_id: null, competing_hypothesis_ids: [],
      selection_reason: "", forced_multi_outcome: false,
      selection_mode: "selection_failed", selected_object_type: "none",
      selection_blockers: ["uninitialized"],
    },
    trust_state: {
      trust_level: "untrusted", fragility_score: 10, degradation_reasons: ["uninitialized"],
    },
    output_status: "degraded",
    execution_step_log: [],
    session_valid: false,
    failure_reason: null,
    revision_used: false,
    anti_rationalization_locked: false,
  };
}

async function persistCognitionState(sessionId: number, state: DeterministicCognitionState): Promise<void> {
  const passCount = state.hypotheses.filter(h => h.adversarial_result.verdict === "pass").length;
  const conditionalCount = state.hypotheses.filter(h => h.adversarial_result.verdict === "conditional").length;
  const failCount = state.hypotheses.filter(h => h.adversarial_result.verdict === "fail").length;
  const totalFragilitySignals = state.hypotheses.reduce((n, h) => n + h.adversarial_result.fragilitySignals.length, 0);
  try {
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      deterministicCognition: {
        problem_model: state.problem_model,
        hypotheses: state.hypotheses,
        uncertainty_map: state.uncertainty_map,
        selection_state: state.selection_state,
        trust_state: state.trust_state,
        output_status: state.output_status,
        execution_step_log: state.execution_step_log,
        session_valid: state.session_valid,
        failure_reason: state.failure_reason,
        revision_used: state.revision_used,
        anti_rationalization_locked: state.anti_rationalization_locked,
        selection_mode: state.selection_state.selection_mode,
        selected_object_type: state.selection_state.selected_object_type,
        meta_conclusion: state.selection_state.meta_conclusion || null,
        deterministicCognitionVersion: "v2",
        adversarial_pass_count: passCount,
        adversarial_conditional_count: conditionalCount,
        adversarial_fail_count: failCount,
        total_fragility_signals: totalFragilitySignals,
      },
      selectionRecord: {
        selection_mode: state.selection_state.selection_mode,
        selected_object_id: state.selection_state.selected_hypothesis_id,
        selected_object_type: state.selection_state.selected_object_type,
        selection_reason: state.selection_state.selection_reason,
        selection_competitors: state.selection_state.competing_hypothesis_ids,
        selection_blockers: state.selection_state.selection_blockers,
      },
    });
  } catch (err) {
    console.error(`[DETERMINISTIC-COGNITION] Failed to persist state for session ${sessionId}:`, err);
  }
}

export function validateCognitionStateIntegrity(state: DeterministicCognitionState): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (!state.problem_model || state.problem_model.entities.length === 0 && state.problem_model.goals.length === 0) {
    errors.push("problem_model is empty or missing");
  }

  if (!Array.isArray(state.hypotheses) || state.hypotheses.length < 2) {
    errors.push(`hypotheses array has ${state.hypotheses?.length ?? 0} items — minimum 2 required`);
  }

  for (const h of state.hypotheses) {
    if (h.composite_score === 0 && h.scores.evidence_support === 0 && h.scores.explanatory_power === 0) {
      errors.push(`hypothesis ${h.id} has all-zero scores — scoring was skipped`);
    }
    {
      const expectedVerdict = determineAdversarialVerdict(h.adversarial_result, h);
      if (h.adversarial_result.verdict !== expectedVerdict) {
        errors.push(`hypothesis ${h.id} verdict mismatch: expected ${expectedVerdict} got ${h.adversarial_result.verdict}`);
      }
    }

    const expectedComposite = computeCompositeScore(h.scores);
    if (Math.abs(h.composite_score - expectedComposite) > 0.01) {
      errors.push(`hypothesis ${h.id} composite_score mismatch: expected ${expectedComposite.toFixed(2)} got ${h.composite_score.toFixed(2)}`);
    }
  }

  if (!state.uncertainty_map) {
    errors.push("uncertainty_map is missing");
  } else if (!["high", "medium", "low"].includes(state.uncertainty_map.confidence_level)) {
    errors.push(`invalid confidence_level: ${state.uncertainty_map.confidence_level}`);
  }

  if (!state.selection_state) {
    errors.push("selection_state is missing");
  } else {
    if (!state.selection_state.forced_multi_outcome
        && !state.selection_state.selected_hypothesis_id
        && state.selection_state.selection_mode !== "selection_failed") {
      errors.push("selection_state has no selected hypothesis, is not multi-outcome, and is not selection_failed");
    }
  }

  const orderCheck = validateStepOrder(state.execution_step_log);
  if (!orderCheck.valid) {
    errors.push(`execution order violation: ${orderCheck.reason}`);
  }

  return { valid: errors.length === 0, errors };
}
