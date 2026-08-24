import { callModel } from "./providers";
import { COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS } from "./cognitive-timeout-resolver";

export interface ProblemModel {
  entities: string[];
  goals: string[];
  constraints: string[];
  knownFacts: string[];
  unknowns: string[];
  assumptions: ProblemAssumption[];
  causalLinks: CausalLink[];
  decisionAxes: string[];
  failureModes: string[];
  confidenceNotes: string[];
  modelHash: string;
  generatedAt: number;
  // Task #856: cryptographic provider receipt(s) for the upstream model call(s)
  // that produced this problem model. Empty when the model was synthesized via
  // the deterministic fallback path (createMinimalModel).
  _providerReceipts?: string[];
}

export interface ProblemAssumption {
  text: string;
  type: "explicit" | "inferred" | "implicit";
  fragility: "solid" | "moderate" | "fragile";
  supportedBy: string | null;
}

export interface CausalLink {
  from: string;
  to: string;
  strength: "strong" | "moderate" | "weak";
  reversible: boolean;
}

interface RawProblemModelResponse {
  entities?: unknown;
  goals?: unknown;
  constraints?: unknown;
  known_facts?: unknown;
  unknowns?: unknown;
  assumptions?: unknown[];
  causal_links?: unknown[];
  decision_axes?: unknown;
  failure_modes?: unknown;
  confidence_notes?: unknown;
}

interface RawAssumption {
  text?: unknown;
  type?: unknown;
  fragility?: unknown;
  supported_by?: unknown;
}

interface RawCausalLink {
  from?: unknown;
  to?: unknown;
  strength?: unknown;
  reversible?: unknown;
}

const ASSUMPTION_TYPES = new Set(["explicit", "inferred", "implicit"]);
const FRAGILITY_LEVELS = new Set(["solid", "moderate", "fragile"]);
const CAUSAL_STRENGTHS = new Set(["strong", "moderate", "weak"]);

const PROBLEM_MODEL_PROMPT = `You are a structured problem model builder. Given a user's input, extract a comprehensive problem model capturing the structural elements of the problem.

Extract EXACTLY these fields:
- entities: Named actors, organizations, systems, or objects involved
- goals: What the user wants to achieve or resolve
- constraints: Hard limits, requirements, obligations, or restrictions
- known_facts: Explicitly stated facts or numbers from the input
- unknowns: Information not provided but relevant to the decision/analysis
- assumptions: Beliefs the user or analysis must rely on (each with type: explicit/inferred/implicit and fragility: solid/moderate/fragile)
- causal_links: Cause-effect relationships between entities/constraints (each with from, to, strength: strong/moderate/weak, reversible: true/false)
- decision_axes: The key dimensions along which the decision varies
- failure_modes: Ways the situation could go wrong
- confidence_notes: Reasons to be more or less confident in this model

Return ONLY valid JSON:
{
  "entities": ["entity1", "entity2"],
  "goals": ["goal1"],
  "constraints": ["constraint1"],
  "known_facts": ["fact1"],
  "unknowns": ["unknown1"],
  "assumptions": [{"text": "...", "type": "explicit|inferred|implicit", "fragility": "solid|moderate|fragile", "supported_by": "fact or null"}],
  "causal_links": [{"from": "entity/constraint", "to": "outcome", "strength": "strong|moderate|weak", "reversible": true}],
  "decision_axes": ["axis1"],
  "failure_modes": ["mode1"],
  "confidence_notes": ["note1"]
}`;

function hashModel(model: Omit<ProblemModel, "modelHash" | "generatedAt">): string {
  const content = JSON.stringify({
    entities: model.entities.sort(),
    goals: model.goals.sort(),
    constraints: model.constraints.sort(),
  });
  let hash = 0;
  for (let i = 0; i < content.length; i++) {
    const char = content.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return `pm_${Math.abs(hash).toString(36)}`;
}

function validateAssumption(raw: unknown): ProblemAssumption | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as RawAssumption;
  const text = typeof a.text === "string" ? a.text : (typeof raw === "string" ? raw as string : null);
  if (!text) return null;
  return {
    text,
    type: typeof a.type === "string" && ASSUMPTION_TYPES.has(a.type) ? a.type as ProblemAssumption["type"] : "inferred",
    fragility: typeof a.fragility === "string" && FRAGILITY_LEVELS.has(a.fragility) ? a.fragility as ProblemAssumption["fragility"] : "moderate",
    supportedBy: typeof a.supported_by === "string" ? a.supported_by : null,
  };
}

function validateCausalLink(raw: unknown): CausalLink | null {
  if (!raw || typeof raw !== "object") return null;
  const l = raw as RawCausalLink;
  if (typeof l.from !== "string" || typeof l.to !== "string") return null;
  return {
    from: l.from,
    to: l.to,
    strength: typeof l.strength === "string" && CAUSAL_STRENGTHS.has(l.strength) ? l.strength as CausalLink["strength"] : "moderate",
    reversible: typeof l.reversible === "boolean" ? l.reversible : true,
  };
}

export async function buildProblemModel(userInput: string, signal?: AbortSignal): Promise<ProblemModel> {
  const truncatedInput = userInput.slice(0, 4000);

  const result = await callModel({
    provider: "openai",
    role: "cognitive_problem_model_builder",
    messages: [
      { role: "system", content: PROBLEM_MODEL_PROMPT },
      { role: "user", content: truncatedInput },
    ],
    maxTokens: 2000,
    skipInspection: true,
    signal,
    progressWatchdog: COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS,
  });

  let parsed: RawProblemModelResponse;
  try {
    const cleaned = result.output.replace(/```json\n?|```/g, "").trim();
    parsed = JSON.parse(cleaned) as RawProblemModelResponse;
  } catch {
    console.warn("[cognitive-model-builder] JSON parse failed, returning minimal model");
    // Task #856: preserve provider receipt even when downstream JSON parse
    // fails — a real upstream call still occurred and must be attestable.
    const minimal = createMinimalModel(userInput);
    if (result.providerRequestId) minimal._providerReceipts = [result.providerRequestId];
    return minimal;
  }

  const entities = extractStringArray(parsed.entities, 20);
  const goals = extractStringArray(parsed.goals, 10);
  const constraints = extractStringArray(parsed.constraints, 15);
  const knownFacts = extractStringArray(parsed.known_facts, 20);
  const unknowns = extractStringArray(parsed.unknowns, 15);
  const decisionAxes = extractStringArray(parsed.decision_axes, 10);
  const failureModes = extractStringArray(parsed.failure_modes, 10);
  const confidenceNotes = extractStringArray(parsed.confidence_notes, 10);

  const assumptions: ProblemAssumption[] = Array.isArray(parsed.assumptions)
    ? parsed.assumptions.slice(0, 15).map(validateAssumption).filter((a): a is ProblemAssumption => a !== null)
    : [];

  const causalLinks: CausalLink[] = Array.isArray(parsed.causal_links)
    ? parsed.causal_links.slice(0, 15).map(validateCausalLink).filter((l): l is CausalLink => l !== null)
    : [];

  const model = { entities, goals, constraints, knownFacts, unknowns, assumptions, causalLinks, decisionAxes, failureModes, confidenceNotes };

  return {
    ...model,
    modelHash: hashModel(model),
    generatedAt: Date.now(),
    _providerReceipts: result.providerRequestId ? [result.providerRequestId] : [],
  };
}

function createMinimalModel(userInput: string): ProblemModel {
  const words = userInput.trim().split(/\s+/);
  const model = {
    entities: [],
    goals: ["Resolve the user's stated question or problem"],
    constraints: [],
    knownFacts: [],
    unknowns: ["Full context not extractable from input"],
    assumptions: [{ text: "User input is complete and representative", type: "implicit" as const, fragility: "moderate" as const, supportedBy: null }],
    causalLinks: [],
    decisionAxes: [],
    failureModes: ["Insufficient information for comprehensive model"],
    confidenceNotes: [`Model derived from ${words.length}-word input — may be incomplete`],
  };
  return { ...model, modelHash: hashModel(model), generatedAt: Date.now() };
}

function extractStringArray(value: unknown, maxItems: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v: unknown) => typeof v === "string" && (v as string).trim().length > 0)
    .slice(0, maxItems) as string[];
}

export function formatProblemModelForContext(model: ProblemModel): string {
  const lines: string[] = [
    "STRUCTURED PROBLEM MODEL:",
    "",
  ];

  if (model.entities.length > 0) {
    lines.push(`ENTITIES: ${model.entities.join(", ")}`);
  }
  if (model.goals.length > 0) {
    lines.push(`GOALS: ${model.goals.join("; ")}`);
  }
  if (model.constraints.length > 0) {
    lines.push(`CONSTRAINTS: ${model.constraints.join("; ")}`);
  }
  if (model.knownFacts.length > 0) {
    lines.push(`KNOWN FACTS: ${model.knownFacts.join("; ")}`);
  }
  if (model.unknowns.length > 0) {
    lines.push(`UNKNOWNS: ${model.unknowns.join("; ")}`);
  }
  if (model.assumptions.length > 0) {
    lines.push("ASSUMPTIONS:");
    for (const a of model.assumptions) {
      lines.push(`  [${a.type}/${a.fragility}] ${a.text}${a.supportedBy ? ` (supported by: ${a.supportedBy})` : ""}`);
    }
  }
  if (model.causalLinks.length > 0) {
    lines.push("CAUSAL LINKS:");
    for (const l of model.causalLinks) {
      lines.push(`  ${l.from} → ${l.to} [${l.strength}${l.reversible ? "" : ", irreversible"}]`);
    }
  }
  if (model.decisionAxes.length > 0) {
    lines.push(`DECISION AXES: ${model.decisionAxes.join("; ")}`);
  }
  if (model.failureModes.length > 0) {
    lines.push(`FAILURE MODES: ${model.failureModes.join("; ")}`);
  }
  if (model.confidenceNotes.length > 0) {
    lines.push(`CONFIDENCE NOTES: ${model.confidenceNotes.join("; ")}`);
  }

  lines.push("");
  return lines.join("\n");
}
