import { callModel, PROVIDER_DEFAULT_MODELS } from "./lib/runtime/providers";

export type VerdictClass = "PROTOCOL_WIN" | "BASELINE_WIN" | "TIE_OUTCOME_PROTOCOL_WIN_PROCESS" | "TRUE_TIE" | "INCONCLUSIVE";

export interface ProcessMetricScore {
  key: string;
  name: string;
  baselineScore: number;
  protocolScore: number;
  winner: "baseline" | "protocol" | "tie";
  justification: string;
}

export interface OutcomeScore {
  conclusionQuality: number;
  relevance: number;
  clarity: number;
  usefulness: number;
  internalConsistency: number;
  composite: number;
}

export interface ProcessScore {
  metrics: ProcessMetricScore[];
  composite: number;
}

export interface ObjectiveScoreResult {
  baseline: { outcome: OutcomeScore; process: ProcessScore; composite: number | null };
  protocol: { outcome: OutcomeScore; process: ProcessScore; composite: number | null };
  verdict: VerdictClass;
  outcomeMargin: number | null;
  processMargin: number | null;
  compositeMargin: number | null;
  decisiveFactors: string[];
  hasInvalidMetrics?: boolean;
}

// Task #2233 step 4 — publication-truth gate for comparative verdicts.
// A session whose locked publication outcome is withheld or failed must never
// render a positive comparative verdict (PROTOCOL_WIN or the tie-with-process-win
// variant) on any surface. This is a PURE function: it does not read the DB and
// callers must pass the locked `sessions.publication_state` value.
const POSITIVE_COMPARATIVE_VERDICTS: ReadonlySet<string> = new Set([
  "PROTOCOL_WIN",
  "TIE_OUTCOME_PROTOCOL_WIN_PROCESS",
]);

export function isPositiveComparativeVerdict(verdict: string | null | undefined): boolean {
  return typeof verdict === "string" && POSITIVE_COMPARATIVE_VERDICTS.has(verdict);
}

export function gateObjectiveScoresForPublication<T extends { verdict?: VerdictClass | string | null }>(
  scores: T,
  publicationState: string | null | undefined,
): T {
  if (
    (publicationState === "withheld" || publicationState === "failed") &&
    isPositiveComparativeVerdict(typeof scores.verdict === "string" ? scores.verdict : null)
  ) {
    return { ...scores, verdict: "INCONCLUSIVE" } as T;
  }
  return scores;
}

const OUTCOME_WEIGHT = 0.4;
const PROCESS_WEIGHT = 0.6;

const PROCESS_METRIC_KEYS = [
  { key: "reasoningDepth", name: "Reasoning Depth" },
  { key: "causalChainCompleteness", name: "Causal Chain Completeness" },
  { key: "formalization", name: "Formalization" },
  { key: "assumptionExplicitness", name: "Assumption Explicitness" },
  { key: "alternativeHypothesisHandling", name: "Alternative Hypothesis Handling" },
  { key: "contradictionResolution", name: "Contradiction Resolution" },
  { key: "selfCorrection", name: "Self-Correction" },
  { key: "structuralDiscipline", name: "Structural Discipline" },
  { key: "phaseCoherence", name: "Phase Coherence" },
  { key: "traceability", name: "Traceability" },
  { key: "promptIndependence", name: "Prompt Independence" },
  { key: "enforcement", name: "Enforcement" },
] as const;

async function evaluateWithAI(input: string, baselineOutput: string, protocolOutput: string): Promise<{
  baselineOutcome: OutcomeScore;
  protocolOutcome: OutcomeScore;
  processMetrics: ProcessMetricScore[];
  decisiveFactors: string[];
  parseQualityLow: boolean;
}> {
  const prompt = `You are an expert reasoning-quality evaluator. You must compare two AI outputs for the same input and evaluate them on TWO separate dimensions: Outcome Quality and Process Quality.

OUTCOME QUALITY (rate each 0-100 for both outputs):
- conclusionQuality: Does the output reach a sound, well-supported conclusion?
- relevance: How well does the output address the actual input?
- clarity: Is the output clear, well-organized, and easy to follow?
- usefulness: How actionable and practically valuable is the output?
- internalConsistency: Are claims internally consistent without contradictions?

PROCESS QUALITY (rate each 0-100 for both outputs, compare reasoning methodology):
- reasoningDepth: How many layers of analysis does the reasoning traverse?
- causalChainCompleteness: Are cause-effect relationships fully traced?
- formalization: Does the output use structured frameworks, taxonomies, or formal reasoning patterns?
- assumptionExplicitness: Are assumptions stated rather than hidden?
- alternativeHypothesisHandling: Does it consider competing explanations?
- contradictionResolution: When tensions arise, are they explicitly resolved?
- selfCorrection: Does the output revise or refine earlier claims?
- structuralDiscipline: Is there a disciplined analytical structure (not just prose)?
- phaseCoherence: Do sections build on each other logically?
- traceability: Can you trace how each conclusion was derived?
- promptIndependence: Does the output go beyond surface-level prompt echoing?
- enforcement: Does the output enforce its own standards and constraints?

Return ONLY valid JSON with this exact structure:
{
  "baselineOutcome": { "conclusionQuality": <0-100>, "relevance": <0-100>, "clarity": <0-100>, "usefulness": <0-100>, "internalConsistency": <0-100> },
  "protocolOutcome": { "conclusionQuality": <0-100>, "relevance": <0-100>, "clarity": <0-100>, "usefulness": <0-100>, "internalConsistency": <0-100> },
  "processMetrics": [
    { "key": "reasoningDepth", "baselineScore": <0-100>, "protocolScore": <0-100>, "justification": "<brief reason>" },
    { "key": "causalChainCompleteness", "baselineScore": <0-100>, "protocolScore": <0-100>, "justification": "<brief reason>" },
    { "key": "formalization", "baselineScore": <0-100>, "protocolScore": <0-100>, "justification": "<brief reason>" },
    { "key": "assumptionExplicitness", "baselineScore": <0-100>, "protocolScore": <0-100>, "justification": "<brief reason>" },
    { "key": "alternativeHypothesisHandling", "baselineScore": <0-100>, "protocolScore": <0-100>, "justification": "<brief reason>" },
    { "key": "contradictionResolution", "baselineScore": <0-100>, "protocolScore": <0-100>, "justification": "<brief reason>" },
    { "key": "selfCorrection", "baselineScore": <0-100>, "protocolScore": <0-100>, "justification": "<brief reason>" },
    { "key": "structuralDiscipline", "baselineScore": <0-100>, "protocolScore": <0-100>, "justification": "<brief reason>" },
    { "key": "phaseCoherence", "baselineScore": <0-100>, "protocolScore": <0-100>, "justification": "<brief reason>" },
    { "key": "traceability", "baselineScore": <0-100>, "protocolScore": <0-100>, "justification": "<brief reason>" },
    { "key": "promptIndependence", "baselineScore": <0-100>, "protocolScore": <0-100>, "justification": "<brief reason>" },
    { "key": "enforcement", "baselineScore": <0-100>, "protocolScore": <0-100>, "justification": "<brief reason>" }
  ],
  "decisiveFactors": ["<factor 1>", "<factor 2>", "<factor 3>"]
}

Rules:
- Score honestly. If both outputs are genuinely equal on a metric, give equal scores.
- Decisive factors should name the 2-4 most impactful differentiators between the outputs.
- Each justification must be under 100 characters.
- Each decisive factor must be under 120 characters.
- No markdown, no explanation, just the JSON object.`;

  const result = await callModel({
    provider: "openai",
    model: PROVIDER_DEFAULT_MODELS.openai,
    modelSelectionMode: "exact",
    providerFallback: false,
    role: "objective_scoring_judge",
    messages: [
      { role: "system", content: prompt },
      {
        role: "user",
        content: `INPUT:\n${input.slice(0, 3000)}\n\nBASELINE OUTPUT:\n${baselineOutput.slice(0, 6000)}\n\nPROTOCOL OUTPUT:\n${protocolOutput.slice(0, 6000)}`,
      },
    ],
    maxTokens: 3000,
    skipInspection: true,
  });

  let parsed: any;
  let parseQualityLow = false;
  try {
    parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
  } catch (e) {
    console.warn("[objective-scoring] JSON parse failed:", e);
    parsed = {};
    parseQualityLow = true;
  }

  if (!parsed.baselineOutcome) { parsed.baselineOutcome = {}; parseQualityLow = true; }
  if (!parsed.protocolOutcome) { parsed.protocolOutcome = {}; parseQualityLow = true; }
  if (!Array.isArray(parsed.processMetrics) || parsed.processMetrics.length === 0) {
    parsed.processMetrics = [];
    parseQualityLow = true;
  }
  if (!Array.isArray(parsed.decisiveFactors)) parsed.decisiveFactors = [];

  const baselineOutcome: OutcomeScore = {
    conclusionQuality: clamp(parsed.baselineOutcome.conclusionQuality),
    relevance: clamp(parsed.baselineOutcome.relevance),
    clarity: clamp(parsed.baselineOutcome.clarity),
    usefulness: clamp(parsed.baselineOutcome.usefulness),
    internalConsistency: clamp(parsed.baselineOutcome.internalConsistency),
    composite: 0,
  };
  baselineOutcome.composite = Math.round(
    (baselineOutcome.conclusionQuality + baselineOutcome.relevance + baselineOutcome.clarity + baselineOutcome.usefulness + baselineOutcome.internalConsistency) / 5
  );

  const protocolOutcome: OutcomeScore = {
    conclusionQuality: clamp(parsed.protocolOutcome.conclusionQuality),
    relevance: clamp(parsed.protocolOutcome.relevance),
    clarity: clamp(parsed.protocolOutcome.clarity),
    usefulness: clamp(parsed.protocolOutcome.usefulness),
    internalConsistency: clamp(parsed.protocolOutcome.internalConsistency),
    composite: 0,
  };
  protocolOutcome.composite = Math.round(
    (protocolOutcome.conclusionQuality + protocolOutcome.relevance + protocolOutcome.clarity + protocolOutcome.usefulness + protocolOutcome.internalConsistency) / 5
  );

  const processMetrics: ProcessMetricScore[] = PROCESS_METRIC_KEYS.map((mk) => {
    const found = parsed.processMetrics?.find((pm: any) => pm.key === mk.key);
    const bScore = clamp(found?.baselineScore ?? 50);
    const pScore = clamp(found?.protocolScore ?? 50);
    const diff = pScore - bScore;
    return {
      key: mk.key,
      name: mk.name,
      baselineScore: bScore,
      protocolScore: pScore,
      winner: Math.abs(diff) <= 3 ? "tie" as const : diff > 0 ? "protocol" as const : "baseline" as const,
      justification: (found?.justification || "").slice(0, 100),
    };
  });

  const decisiveFactors = (parsed.decisiveFactors || [])
    .filter((f: any) => typeof f === "string")
    .slice(0, 4)
    .map((f: string) => f.slice(0, 120));

  return { baselineOutcome, protocolOutcome, processMetrics, decisiveFactors, parseQualityLow };
}

function clamp(v: any): number {
  const n = typeof v === "number" ? v : Number(v) || 50;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function sanitizeNumeric(v: any): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.round(n);
}

function computeProcessComposite(metrics: ProcessMetricScore[], side: "baseline" | "protocol"): number {
  if (metrics.length === 0) return 50;
  const sum = metrics.reduce((acc, m) => acc + (side === "baseline" ? m.baselineScore : m.protocolScore), 0);
  return Math.round(sum / metrics.length);
}

function determineVerdict(
  baselineOutcomeComposite: number,
  protocolOutcomeComposite: number,
  baselineProcessComposite: number,
  protocolProcessComposite: number,
  processMetrics: ProcessMetricScore[]
): VerdictClass {
  const outcomeMargin = protocolOutcomeComposite - baselineOutcomeComposite;
  const processMargin = protocolProcessComposite - baselineProcessComposite;

  const outcomeThreshold = 5;
  const processThreshold = 5;

  const outcomeTied = Math.abs(outcomeMargin) <= outcomeThreshold;
  const processTied = Math.abs(processMargin) <= processThreshold;

  const protocolProcessWins = processMetrics.filter(m => m.winner === "protocol").length;
  const baselineProcessWins = processMetrics.filter(m => m.winner === "baseline").length;

  const strongProcessSignals = ["selfCorrection", "traceability", "reasoningDepth", "causalChainCompleteness"];
  const protocolStrongWins = processMetrics.filter(
    m => strongProcessSignals.includes(m.key) && m.winner === "protocol"
  ).length;

  if (!outcomeTied && !processTied) {
    if (outcomeMargin > 0 && processMargin > 0) return "PROTOCOL_WIN";
    if (outcomeMargin < 0 && processMargin < 0) return "BASELINE_WIN";
    if (processMargin > outcomeThreshold * 2 || protocolProcessWins >= 8) return "PROTOCOL_WIN";
    if (processMargin < -outcomeThreshold * 2 || baselineProcessWins >= 8) return "BASELINE_WIN";
    return "INCONCLUSIVE";
  }

  if (outcomeTied && processTied) {
    if (protocolStrongWins >= 1 || protocolProcessWins >= 6) {
      return "TIE_OUTCOME_PROTOCOL_WIN_PROCESS";
    }
    if (baselineProcessWins >= 6) {
      return "BASELINE_WIN";
    }
    const anyMaterialProtocolAdvantage = processMetrics.some(
      m => strongProcessSignals.includes(m.key) && m.protocolScore - m.baselineScore > 5
    );
    if (anyMaterialProtocolAdvantage) {
      return "TIE_OUTCOME_PROTOCOL_WIN_PROCESS";
    }
    const anyMaterialBaselineAdvantage = processMetrics.some(
      m => strongProcessSignals.includes(m.key) && m.baselineScore - m.protocolScore > 5
    );
    if (anyMaterialBaselineAdvantage) {
      return "BASELINE_WIN";
    }
    return "TRUE_TIE";
  }

  if (outcomeTied && !processTied) {
    if (processMargin > 0 || protocolStrongWins >= 1) {
      return "TIE_OUTCOME_PROTOCOL_WIN_PROCESS";
    }
    return "BASELINE_WIN";
  }

  if (outcomeMargin > 0) {
    return "PROTOCOL_WIN";
  }
  if (outcomeMargin < 0) {
    if (processMargin > outcomeThreshold * 2 || protocolStrongWins >= 3) {
      return "TIE_OUTCOME_PROTOCOL_WIN_PROCESS";
    }
    return "BASELINE_WIN";
  }

  return "INCONCLUSIVE";
}

export async function computeObjectiveScores(input: string, baselineOutput: string, protocolOutput: string): Promise<ObjectiveScoreResult> {
  const { baselineOutcome, protocolOutcome, processMetrics, decisiveFactors, parseQualityLow } = await evaluateWithAI(input, baselineOutput, protocolOutput);

  const baselineProcessComposite = computeProcessComposite(processMetrics, "baseline");
  const protocolProcessComposite = computeProcessComposite(processMetrics, "protocol");

  const baselineCompositeRaw = baselineOutcome.composite * OUTCOME_WEIGHT + baselineProcessComposite * PROCESS_WEIGHT;
  const protocolCompositeRaw = protocolOutcome.composite * OUTCOME_WEIGHT + protocolProcessComposite * PROCESS_WEIGHT;

  const baselineComposite = sanitizeNumeric(baselineCompositeRaw);
  const protocolComposite = sanitizeNumeric(protocolCompositeRaw);

  const verdict = parseQualityLow
    ? "INCONCLUSIVE" as VerdictClass
    : determineVerdict(
        baselineOutcome.composite,
        protocolOutcome.composite,
        baselineProcessComposite,
        protocolProcessComposite,
        processMetrics
      );

  const outcomeMarginRaw = protocolOutcome.composite - baselineOutcome.composite;
  const processMarginRaw = protocolProcessComposite - baselineProcessComposite;
  const compositeMarginRaw = protocolComposite !== null && baselineComposite !== null
    ? protocolComposite - baselineComposite
    : null;

  const hasInvalidMetrics = parseQualityLow
    || baselineComposite === null
    || protocolComposite === null
    || !Number.isFinite(outcomeMarginRaw)
    || !Number.isFinite(processMarginRaw);

  return {
    baseline: {
      outcome: baselineOutcome,
      process: { metrics: processMetrics, composite: baselineProcessComposite },
      composite: baselineComposite,
    },
    protocol: {
      outcome: protocolOutcome,
      process: { metrics: processMetrics, composite: protocolProcessComposite },
      composite: protocolComposite,
    },
    verdict,
    outcomeMargin: sanitizeNumeric(outcomeMarginRaw),
    processMargin: sanitizeNumeric(processMarginRaw),
    compositeMargin: sanitizeNumeric(compositeMarginRaw),
    decisiveFactors,
    hasInvalidMetrics,
  };
}
