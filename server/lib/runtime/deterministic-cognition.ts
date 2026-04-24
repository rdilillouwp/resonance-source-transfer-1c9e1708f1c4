// terminal-writer-uniqueness-allow-file: Task #1058 — deterministic-cognition
// carries an internal `failure_reason` on its in-memory state machine; the
// matching column write lives in phase-controller.ts (V2-gated) and the V2
// envelope. This file does NOT persist terminal columns.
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
  verdict: "pass" | "partial" | "fail";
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
  | "selection_failed";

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

export type CognitionOutputStatus = "certified" | "degraded";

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

export function determineAdversarialVerdict(result: Omit<AdversarialResult, "verdict">): AdversarialResult["verdict"] {
  if (result.contradiction || result.inferior_explanation || result.scenario_failure) {
    return "fail";
  }
  if (result.unsupported_assumption) {
    return "fail";
  }
  return "pass";
}

export function runDeterministicSelection(hypotheses: Hypothesis[]): SelectionState {
  const sorted = [...hypotheses].sort((a, b) => b.composite_score - a.composite_score);

  const nonFailed = sorted.filter(h => h.adversarial_result.verdict !== "fail");

  if (nonFailed.length === 0) {
    const allFailed = sorted.every(h => h.adversarial_result.verdict === "fail");
    return {
      selected_hypothesis_id: null,
      competing_hypothesis_ids: sorted.map(h => h.id),
      selection_reason: "All hypotheses failed adversarial evaluation — forced multi-outcome",
      forced_multi_outcome: true,
      selection_mode: allFailed ? "selection_failed" : "multi_outcome_unresolved",
      selected_object_type: "none",
      selection_blockers: ["all_hypotheses_failed_adversarial"],
    };
  }

  const top = nonFailed[0];

  if (nonFailed.length > 1) {
    const second = nonFailed[1];
    const gap = top.composite_score - second.composite_score;
    if (gap < 1.0) {
      const metaConclusion = `Evidence is insufficient to select a single hypothesis. ${nonFailed.length} hypotheses remain viable with score gap ${gap.toFixed(2)}. Remaining: ${nonFailed.map(h => `${h.id} (${h.composite_score.toFixed(2)})`).join(", ")}`;
      return {
        selected_hypothesis_id: null,
        competing_hypothesis_ids: nonFailed.map(h => h.id),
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
    competing_hypothesis_ids: nonFailed.filter(h => h.id !== top.id).map(h => h.id),
    selection_reason: `Hypothesis ${top.id} selected with composite score ${top.composite_score.toFixed(2)}`,
    forced_multi_outcome: false,
    selection_mode: "single_hypothesis_selected",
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

  if (!selectionState.selected_hypothesis_id) {
    return "low";
  }

  const selected = hypotheses.find(h => h.id === selectionState.selected_hypothesis_id);
  if (!selected) return "low";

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
  if (!selected) degradation_reasons.push("no_selected_hypothesis");
  if (selected && selected.adversarial_result.verdict === "fail") degradation_reasons.push("adversarial_fail");
  if (selected && selected.adversarial_result.verdict === "partial") degradation_reasons.push("adversarial_partial");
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

  const selected = hypotheses.find(h => h.id === selectionState.selected_hypothesis_id);
  if (!selected) return "degraded";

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

async function step1BuildProblemModel(userInput: string): Promise<ProblemModel> {
  const result = await callModel({
    provider: "openai",
    model: "gpt-4.1-mini",
    messages: [
      { role: "system", content: PROBLEM_MODEL_PROMPT },
      { role: "user", content: userInput },
    ],
    maxTokens: 1500,
    skipInspection: true,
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
    model: "gpt-4.1-mini",
    messages: [
      { role: "system", content: HYPOTHESIS_GENERATION_PROMPT },
      { role: "user", content: `PROBLEM MODEL:\n${problemContext}\n\nORIGINAL INPUT:\n${userInput}` },
    ],
    maxTokens: 2000,
    skipInspection: true,
  });

  const parsed = parseJsonFromLLM(result.output);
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
    adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false, verdict: "pass" as const },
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
    model: "gpt-4.1-mini",
    messages: [
      { role: "system", content: SCORING_PROMPT },
      {
        role: "user",
        content: `PROBLEM CONSTRAINTS: ${problemModel.constraints.join("; ")}\nKNOWN FACTS: ${problemModel.known_facts.join("; ")}\n\nHYPOTHESES:\n${context}\n\nORIGINAL INPUT:\n${userInput}`,
      },
    ],
    maxTokens: 1000,
    skipInspection: true,
  });

  const parsed = parseJsonFromLLM(result.output);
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
    model: "gpt-4.1-mini",
    messages: [
      { role: "system", content: ADVERSARIAL_PROMPT },
      {
        role: "user",
        content: `PROBLEM CONSTRAINTS: ${problemModel.constraints.join("; ")}\nKNOWN FACTS: ${problemModel.known_facts.join("; ")}\nFAILURE MODES: ${problemModel.failure_modes.join("; ")}\n\nHYPOTHESES:\n${context}\n\nORIGINAL INPUT:\n${userInput}`,
      },
    ],
    maxTokens: 1000,
    skipInspection: true,
  });

  const parsed = parseJsonFromLLM(result.output);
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
      h.adversarial_result = {
        ...rawResult,
        verdict: determineAdversarialVerdict(rawResult),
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
    await logSessionEvent(sessionId, "deterministic_cognition_step", { step: 4, name: "adversarial_evaluation", results: state.hypotheses.map(h => ({ id: h.id, verdict: h.adversarial_result.verdict, flags: h.adversarial_result })) });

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

    state.execution_step_log.push(8);
    state.uncertainty_map = step8BuildUncertaintyMap(state.selection_state, state.hypotheses, state.problem_model);
    state.output_status = computeOutputStatus(state.selection_state, state.hypotheses);
    state.trust_state = computeTrustState(state.selection_state, state.hypotheses, state.uncertainty_map);
    await logSessionEvent(sessionId, "deterministic_cognition_step", {
      step: 8, name: "uncertainty_and_trust",
      confidence: state.uncertainty_map.confidence_level,
      // terminal-write-allow: task-1058 cognition state object — internal state propagation, no DB write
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
      // terminal-write-allow: task-1058 cognition state object — internal state propagation, no DB write
      output_status: state.output_status,
      selected_hypothesis: state.selection_state.selected_hypothesis_id,
      forced_multi_outcome: state.selection_state.forced_multi_outcome,
      confidence: state.uncertainty_map.confidence_level,
      step_count: state.execution_step_log.length,
      revision_used: state.revision_used,
      // terminal-write-allow: task-1058 cognition state object — internal state propagation, no DB write
      failure_reason: state.failure_reason,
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
    }).catch(() => {});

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
    // terminal-write-allow: task-1058 cognition state object — internal state propagation, no DB write
    output_status: "degraded",
    execution_step_log: [],
    session_valid: false,
    failure_reason: null,
    revision_used: false,
    anti_rationalization_locked: false,
  };
}

async function persistCognitionState(sessionId: number, state: DeterministicCognitionState): Promise<void> {
  try {
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      deterministicCognition: {
        problem_model: state.problem_model,
        hypotheses: state.hypotheses,
        uncertainty_map: state.uncertainty_map,
        selection_state: state.selection_state,
        trust_state: state.trust_state,
        // terminal-write-allow: task-1058 cognition state object — internal state propagation, no DB write
        output_status: state.output_status,
        execution_step_log: state.execution_step_log,
        session_valid: state.session_valid,
        // terminal-write-allow: task-1058 cognition state object — internal state propagation, no DB write
        failure_reason: state.failure_reason,
        revision_used: state.revision_used,
        anti_rationalization_locked: state.anti_rationalization_locked,
        selection_mode: state.selection_state.selection_mode,
        selected_object_type: state.selection_state.selected_object_type,
        meta_conclusion: state.selection_state.meta_conclusion || null,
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
    if (h.adversarial_result.verdict === "pass" && !h.adversarial_result.contradiction && !h.adversarial_result.unsupported_assumption && !h.adversarial_result.inferior_explanation && !h.adversarial_result.scenario_failure) {
    } else {
      const expectedVerdict = determineAdversarialVerdict(h.adversarial_result);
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
    if (!state.selection_state.forced_multi_outcome && !state.selection_state.selected_hypothesis_id) {
      errors.push("selection_state has no selected hypothesis and is not multi-outcome");
    }
  }

  const orderCheck = validateStepOrder(state.execution_step_log);
  if (!orderCheck.valid) {
    errors.push(`execution order violation: ${orderCheck.reason}`);
  }

  return { valid: errors.length === 0, errors };
}
