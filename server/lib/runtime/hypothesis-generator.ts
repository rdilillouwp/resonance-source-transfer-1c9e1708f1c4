import { callModel } from "./providers";
import type { ProblemModel } from "./cognitive-model-builder";
import { COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS } from "./cognitive-timeout-resolver";

export interface Hypothesis {
  id: string;
  label: string;
  summary: string;
  supportingEvidence: string[];
  keyAssumptions: string[];
  mainRisk: string;
  whatWouldDisconfirmIt: string;
  relativeStrengthInitial: "strong" | "moderate" | "weak";
}

// Task #856: cryptographic provider receipt(s) for the upstream model call(s)
// that produced these hypotheses. Empty when generation took the deterministic
// fallback path (createDegradedResult).
export interface HypothesisGenerationResult {
  providerReceipts?: string[];
  hypotheses: Hypothesis[];
  generationReason: string;
  selectedLeading: string;
  selectionLogic: string;
  generatedAt: number;
  cardinalityMet: boolean;
  requiredMinimum: number;
}

interface RawHypothesisResponse {
  hypotheses?: unknown[];
  leading_hypothesis_label?: unknown;
  selection_logic?: unknown;
}

interface RawHypothesis {
  label?: unknown;
  summary?: unknown;
  supporting_evidence?: unknown;
  key_assumptions?: unknown;
  main_risk?: unknown;
  what_would_disconfirm_it?: unknown;
  relative_strength_initial?: unknown;
}

const STRENGTH_LEVELS = new Set(["strong", "moderate", "weak"]);

const HYPOTHESIS_GENERATION_PROMPT = `You are a multi-hypothesis reasoning engine. Given a user's problem and its structured model, generate 2-4 materially distinct candidate hypotheses about the best course of action or the most accurate interpretation.

Each hypothesis must be genuinely different — not variations of the same conclusion. They must represent different analytical frames, priorities, or assumptions about the problem.

For each hypothesis provide:
- label: Short identifier (e.g., "Conservative Path", "Growth Priority", "Risk Mitigation First")
- summary: 1-2 sentence description of the hypothesis
- supporting_evidence: 2-4 pieces of evidence from the input that support this hypothesis
- key_assumptions: 1-3 assumptions this hypothesis relies on
- main_risk: The single biggest risk if this hypothesis is wrong
- what_would_disconfirm_it: What evidence or outcome would prove this hypothesis wrong
- relative_strength_initial: How strong this hypothesis appears before adversarial testing (strong/moderate/weak)

Also identify which hypothesis appears strongest initially and explain why.

Return ONLY valid JSON:
{
  "hypotheses": [
    {
      "label": "...",
      "summary": "...",
      "supporting_evidence": ["..."],
      "key_assumptions": ["..."],
      "main_risk": "...",
      "what_would_disconfirm_it": "...",
      "relative_strength_initial": "strong|moderate|weak"
    }
  ],
  "leading_hypothesis_label": "...",
  "selection_logic": "One sentence explaining why this hypothesis leads"
}`;

function validateHypothesis(raw: unknown, index: number): Hypothesis | null {
  if (!raw || typeof raw !== "object") return null;
  const h = raw as RawHypothesis;
  if (typeof h.summary !== "string" || h.summary.length < 5) return null;

  return {
    id: `hyp_${index + 1}`,
    label: typeof h.label === "string" ? h.label : `Hypothesis ${index + 1}`,
    summary: h.summary,
    supportingEvidence: extractStringArray(h.supporting_evidence),
    keyAssumptions: extractStringArray(h.key_assumptions),
    mainRisk: typeof h.main_risk === "string" ? h.main_risk : "Unknown",
    whatWouldDisconfirmIt: typeof h.what_would_disconfirm_it === "string" ? h.what_would_disconfirm_it : "Unknown",
    relativeStrengthInitial: typeof h.relative_strength_initial === "string" && STRENGTH_LEVELS.has(h.relative_strength_initial)
      ? h.relative_strength_initial as Hypothesis["relativeStrengthInitial"]
      : "moderate",
  };
}

export async function generateHypotheses(
  userInput: string,
  problemModel: ProblemModel,
  maxHypotheses: number,
  signal?: AbortSignal,
): Promise<HypothesisGenerationResult> {
  const requiredMinimum = Math.max(2, Math.min(maxHypotheses, 4));
  const modelContext = [
    `Entities: ${problemModel.entities.join(", ")}`,
    `Goals: ${problemModel.goals.join("; ")}`,
    `Constraints: ${problemModel.constraints.join("; ")}`,
    `Known Facts: ${problemModel.knownFacts.join("; ")}`,
    `Unknowns: ${problemModel.unknowns.join("; ")}`,
    `Decision Axes: ${problemModel.decisionAxes.join("; ")}`,
    `Failure Modes: ${problemModel.failureModes.join("; ")}`,
  ].filter(l => !l.endsWith(": ")).join("\n");

  const userContent = `USER INPUT:\n${userInput.slice(0, 3000)}\n\nSTRUCTURED PROBLEM MODEL:\n${modelContext}\n\nGenerate ${requiredMinimum} materially distinct hypotheses. You MUST produce at least ${requiredMinimum} hypotheses.`;

  const result = await callModel({
    provider: "openai",
    role: "hypothesis_generator",
    messages: [
      { role: "system", content: HYPOTHESIS_GENERATION_PROMPT },
      { role: "user", content: userContent },
    ],
    maxTokens: 3000,
    skipInspection: true,
    signal,
    progressWatchdog: COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS,
  });

  // Task #856: capture provider receipt up-front so it survives every
  // downstream degraded-fallback branch (parse failure, empty array, or
  // insufficient validated hypotheses) — a real upstream call still occurred.
  const callReceipts: string[] = result.providerRequestId ? [result.providerRequestId] : [];

  let parsed: RawHypothesisResponse;
  try {
    const cleaned = result.output.replace(/```json\n?|```/g, "").trim();
    parsed = JSON.parse(cleaned) as RawHypothesisResponse;
  } catch {
    console.warn("[hypothesis-generator] JSON parse failed, returning degraded result");
    return createDegradedResult(requiredMinimum, callReceipts);
  }

  if (!Array.isArray(parsed.hypotheses) || parsed.hypotheses.length === 0) {
    return createDegradedResult(requiredMinimum, callReceipts);
  }

  const hypotheses: Hypothesis[] = parsed.hypotheses
    .slice(0, maxHypotheses)
    .map((h, i) => validateHypothesis(h, i))
    .filter((h): h is Hypothesis => h !== null);

  if (hypotheses.length < 2) {
    return createDegradedResult(requiredMinimum, callReceipts);
  }

  const cardinalityMet = hypotheses.length >= requiredMinimum;

  const leadingLabel = typeof parsed.leading_hypothesis_label === "string"
    ? parsed.leading_hypothesis_label
    : hypotheses[0]?.label || "";
  const selectedLeading = hypotheses.find(h => h.label === leadingLabel)?.id || hypotheses[0]?.id || "hyp_1";
  const selectionLogic = typeof parsed.selection_logic === "string"
    ? parsed.selection_logic
    : "Selected as initially strongest based on evidence alignment";

  return {
    providerReceipts: result.providerRequestId ? [result.providerRequestId] : [],
    hypotheses,
    generationReason: `Generated ${hypotheses.length} materially distinct hypotheses from problem model`,
    selectedLeading,
    selectionLogic,
    generatedAt: Date.now(),
    cardinalityMet,
    requiredMinimum,
  };
}

function createDegradedResult(requiredMinimum: number, providerReceipts: string[] = []): HypothesisGenerationResult {
  return {
    providerReceipts,
    hypotheses: [],
    generationReason: "DEGRADED: Hypothesis generation failed to produce minimum required hypotheses",
    selectedLeading: "",
    selectionLogic: "No valid hypotheses produced — cognitive layer degraded",
    generatedAt: Date.now(),
    cardinalityMet: false,
    requiredMinimum,
  };
}

function extractStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v: unknown) => typeof v === "string" && (v as string).trim().length > 0).slice(0, 10) as string[];
}

export function formatHypothesesForContext(result: HypothesisGenerationResult): string {
  if (result.hypotheses.length === 0) {
    return "COMPETING HYPOTHESES:\n[DEGRADED — hypothesis generation failed. Minimum cardinality not met.]\n";
  }

  const lines: string[] = [
    "COMPETING HYPOTHESES:",
    "",
  ];

  if (!result.cardinalityMet) {
    lines.push(`[WARNING: Only ${result.hypotheses.length} hypotheses produced, ${result.requiredMinimum} required — results may be incomplete]`);
    lines.push("");
  }

  for (const h of result.hypotheses) {
    const isLeading = h.id === result.selectedLeading;
    lines.push(`[${h.id}] ${h.label}${isLeading ? " ★ LEADING" : ""} (initial: ${h.relativeStrengthInitial})`);
    lines.push(`  Summary: ${h.summary}`);
    if (h.supportingEvidence.length > 0) {
      lines.push(`  Evidence: ${h.supportingEvidence.join("; ")}`);
    }
    if (h.keyAssumptions.length > 0) {
      lines.push(`  Assumptions: ${h.keyAssumptions.join("; ")}`);
    }
    lines.push(`  Main Risk: ${h.mainRisk}`);
    lines.push(`  Disconfirmation: ${h.whatWouldDisconfirmIt}`);
    lines.push("");
  }

  lines.push(`SELECTION: ${result.selectedLeading} — ${result.selectionLogic}`);
  lines.push("");

  return lines.join("\n");
}
