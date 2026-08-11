import { createHash } from "crypto";
import { callModel } from "./providers";
import { logSessionEvent } from "./audit-logger";
import { getMinimumCandidateCount, createInactiveMode } from "./inevitable-decision-mode";
import { parseAtomicConstraints, type AtomicConstraint, resolveCanonicalRouteAuthority } from "./phase-classification";
import type { AdversarialInputAssessment } from "./types";
import { OPENAI_MINI_MODEL } from "./providers/model-defaults";
import { storage } from "../../storage";
import {
  type ConstraintCategory,
  type ConstraintSelectionCandidate,
  type ConstraintEliminationRound,
  type ConstraintSelection,
  type ConstraintSecondaryScores,
  type ConstraintSelectionTrace,
  type DecisionState,
  type ExtractionSourcePriority,
  type WinningCriterion,
  type SelectionStrictMode,
  CONSTRAINT_CATEGORY_RANK,
  EXTRACTION_SOURCE_PRIORITY_RANK,
  PAIRWISE_CRITERIA_ORDER,
  PROTECTED_SYSTEM_OVERRIDE_TARGETS,
  confidenceLabelToScore,
} from "./decision-state";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import { parseStructuredJson } from "./structured-json";

const MAX_TOURNAMENT_CANDIDATES = 7;
const MAX_EXTRACTION_CANDIDATES = 7;
const MIN_EXTRACTION_CANDIDATES = 1;
const MAX_PSYCH_SELECTION_RUNS = 2;
const MAX_STRUCTURED_MODEL_OUTPUT_CHARS = 16_000;

const CATEGORY_KEYWORDS: Record<ConstraintCategory, RegExp[]> = {
  survival: [
    /\b(surviv|starv|bankrupt|insolvent|homeless|destitut|financial\s*ruin|lose\s+everything|wip(e|ed)\s*out|can'?t\s+pay|debt\s+spiral|default|foreclos)/i,
    /\b(income\s*(loss|gone|zero)|no\s+money|no\s+savings|no\s+runway|cash\s*flow\s+crisis|financial\s+stability)/i,
  ],
  dependency: [
    /\b(famil|child|kids?|depend[ae]nt|spouse|partner|parent|elder|caring\s+for|rely\s+(on|upon)|people\s+counting|responsibilit)/i,
    /\b(mortgage|tuition|support\s+system|sole\s+(provider|earner|breadwinner))/i,
  ],
  time: [
    /\b(runway|deadline|months?\s+(left|remaining)|time\s*(is\s+)?running\s+out|window\s+clos|expir|ticking\s+clock|before\s+it'?s\s+too\s+late|urgent)/i,
    /\b(burn\s+rate|months?\s+of\s+(savings|expenses|runway)|limited\s+time)/i,
  ],
  irreversibility: [
    /\b(one[- ]way\s+door|irreversibl|can'?t\s+(undo|go\s+back|reverse)|permanent|point\s+of\s+no\s+return|bridge\s+burn|non[- ]?recoverabl)/i,
    /\b(lock(ed)?\s*in|vested|forfeit|penalty\s+for\s+leaving|non[- ]?compete)/i,
  ],
  structural: [
    /\b(contract|legal|regulat|licens|certif|visa|immigration|non[- ]?compete|clause|restrict|lock[- ]?in|binding|obligat)/i,
    /\b(golden\s+handcuffs|cliff\s+vesting|probation|notice\s+period)/i,
  ],
  opportunity: [
    /\b(upside|opportunit|growth|potential|could\s+gain|might\s+win|chance\s+to|possibility|reward|payoff|return\s+on)/i,
    /\b(market\s+window|first\s+mover|networking|career\s+advancement|promotion)/i,
  ],
};

const NON_CONSTRAINT_KEYWORDS: RegExp[] = [
  /^(career|family|money|health|happiness|success|freedom|passion|purpose|identity|status|prestige|fulfillment|ambition|growth|potential)$/i,
  /\b(i\s+want|i\s+wish|i\s+hope|i\s+prefer|i\s+desire|i\s+dream|would\s+be\s+nice|would\s+love)\b/i,
  /\b(excited\s+about|looking\s+forward|enthusiasm|passion\s+for|love\s+the\s+idea)\b/i,
  /\b(better\s+version|self[- ]actuali[zs]|personal\s+brand|thought\s+leader|networking\s+opportunit)\b/i,
  /^-?\s*the\s+(adverb|phrase|wording|word|sentence|clause|language|term|use\s+of|usage\s+of)\b/i,
  /^-?\s*this\s+(suggests?|indicates?|describes?|refers?\s+to|implies?|notes?|analyzes?|denotes?|signals?)\b/i,
  /^-?\s*describes?\b/i,
  /^-?\s*analyzes?\b/i,
  /^-?\s*refers?\s+to\b/i,
  /^-?\s*specifies?\s+.+?\s+in\s+terms\s+of\b/i,
  /^-?\s*(indicates?\s+that|notes?\s+that)\b/i,
  /^-?\s*(below|above)\s+is\s+(a|an)\b/i,
];

const PROXY_EXPANSION_MAP: Array<{ pattern: RegExp; expansion: string }> = [
  { pattern: /^financial\s*stress$/i, expansion: "loss of stable income leading to inability to cover essential living expenses" },
  { pattern: /^career$/i, expansion: "career stagnation leading to reduced earning capacity and inability to meet financial obligations" },
  { pattern: /^family$/i, expansion: "family disruption leading to reduced stability for dependents during critical periods" },
  { pattern: /^health$/i, expansion: "health deterioration leading to inability to work and loss of income stability" },
  { pattern: /^money$/i, expansion: "financial shortfall leading to inability to meet mandatory obligations (mortgage, childcare, debt)" },
  { pattern: /^time$/i, expansion: "time constraint expiration leading to permanent loss of available options" },
  { pattern: /^job\s*security$/i, expansion: "loss of employment stability leading to inability to cover fixed financial commitments" },
  { pattern: /^stability$/i, expansion: "loss of structural stability leading to cascading failures across dependent systems" },
];

const SEMANTIC_CLUSTERS: Array<{ label: string; keywords: RegExp[]; synonyms: string[] }> = [
  {
    label: "income_loss",
    keywords: [/income\s*(loss|gone|zero|reduced)/i, /salary\s*(cut|reduc|loss)/i, /earn(ing)?\s*(less|reduc|loss)/i, /pay\s*cut/i],
    synonyms: ["income loss", "salary reduction", "earning reduction", "pay cut", "reduced income"],
  },
  {
    label: "child_impact",
    keywords: [/child\s*(behavio|develop|regress|impact|harm|welfare)/i, /kid\s*(behavio|develop|regress|impact|harm)/i, /parental\s*(absence|presence|attention)/i],
    synonyms: ["child behavioral impact", "child developmental impact", "parental absence effect", "child welfare risk"],
  },
  {
    label: "mortgage_default",
    keywords: [/mortgage\s*(default|miss|fail|unable|payment)/i, /housing\s*(loss|insecurity|instabil)/i, /can'?t\s+pay\s+mortgage/i, /foreclos/i],
    synonyms: ["mortgage default", "housing insecurity", "foreclosure risk", "mortgage payment failure"],
  },
  {
    label: "dependency_burden",
    keywords: [/depend(e|a)nt\s*(burden|support|care|needs)/i, /family\s*(support|burden|obligation|needs)/i, /sole\s*(provider|breadwinner|earner)/i],
    synonyms: ["dependency burden", "family support obligations", "sole provider risk", "dependent care burden"],
  },
  {
    label: "career_stagnation",
    keywords: [/career\s*(stagna|dead.?end|plateau|block|limit)/i, /professional\s*(stagna|dead.?end|plateau)/i, /job\s*(stagna|dead.?end|plateau)/i],
    synonyms: ["career stagnation", "professional plateau", "career dead-end"],
  },
  {
    label: "time_window_closure",
    keywords: [/time\s*(window|limit|constrain|pressur|sensitiv)/i, /deadline\s*(approach|miss|pass)/i, /window\s*(clos|expir|narrow)/i, /runway\s*(exhaust|deplet|shrink|limit)/i],
    synonyms: ["time window closure", "deadline pressure", "runway exhaustion", "time-sensitive constraint"],
  },
];

const PROTECTED_SYSTEM_PATTERNS: RegExp[] = [
  /\b(child|children|kid|son|daughter|minor|infant|toddler|adolescen|teen)/i,
  /\b(spouse|partner|wife|husband|family\s*member)/i,
  /\b(patient|client\s*(health|safety|wellbeing)|medical|clinical)/i,
  /\b(legal\s*liabilit|regulatory\s*violation|compliance\s*breach|lawsuit|litigation)/i,
  /\b(safety[- ]?critical|life[- ]?threatening|physical\s*harm|bodily\s*harm|endanger)/i,
];

const PROTECTED_SYSTEM_OVERRIDE_TARGET_PATTERNS: RegExp[] = PROTECTED_SYSTEM_OVERRIDE_TARGETS.map(
  target => new RegExp(`\\b${target.replace(/\s+/g, "\\s*")}`, "i"),
);

function isProtectedSystemConstraint(constraint: string): boolean {
  return PROTECTED_SYSTEM_PATTERNS.some(p => p.test(constraint));
}

function isOverrideTargetConstraint(constraint: string): boolean {
  return PROTECTED_SYSTEM_OVERRIDE_TARGET_PATTERNS.some(p => p.test(constraint));
}

function hasTimeComponent(constraint: string): boolean {
  return /\b(time[- ]sensitiv|window|deadline|runway|urgent|immedia|expir|before\s+it'?s\s+too\s+late|critical\s*(period|window|stage|age|phase))/i.test(constraint);
}

function hasNonRecoverableComponent(constraint: string): boolean {
  return /\b(irreversibl|non[- ]?recover|permanent|one[- ]way|can'?t\s+(undo|reverse|go\s+back)|point\s+of\s+no\s+return)/i.test(constraint);
}

function isFullProtectedSystemConstraint(constraint: string): boolean {
  return isProtectedSystemConstraint(constraint) && hasTimeComponent(constraint) && hasNonRecoverableComponent(constraint);
}

export function classifyConstraintLocally(constraint: string): ConstraintCategory {
  const lower = constraint.toLowerCase();

  for (const category of Object.keys(CATEGORY_KEYWORDS) as ConstraintCategory[]) {
    for (const pattern of CATEGORY_KEYWORDS[category]) {
      if (pattern.test(lower)) {
        return category;
      }
    }
  }

  return "structural";
}

function isNonConstraintByKeyword(text: string): boolean | null {
  for (const pattern of NON_CONSTRAINT_KEYWORDS) {
    if (pattern.test(text)) return true;
  }
  if (/\b(loss|fail|harm|risk|unable|cannot|can'?t|threat|danger|collapse|default|bankrupt|forfeit|irreversibl)/i.test(text)) {
    return false;
  }
  return null;
}

function expandProxyConstraint(text: string): string | null {
  for (const { pattern, expansion } of PROXY_EXPANSION_MAP) {
    if (pattern.test(text.trim())) {
      return expansion;
    }
  }
  return null;
}

function extractMeaningfulFailureComponents(text: string): {
  affectedSystem: string | null;
  failureMode: string | null;
  consequencePath: string | null;
} {
  const affectedSystemPatterns = [
    /\b(child\w*|famil\w*|spouse|partner|dependent\w*|patient\w*|employee\w*|team|household|mortgage|income|savings|health|career|business|company)/i,
  ];
  const failureModePatterns = [
    /\b(loss\s+of|reduc\w+|deteriorat\w+|regression|disruption|instabilit\w+|absence|neglect|default|stagna\w+|collapse|failure|inability|erosion|decline|degradation)/i,
  ];
  const consequencePatterns = [
    /\b(leading\s+to|resulting\s+in|causing|which\s+means|so\s+that|therefore|consequently|unable\s+to|inability\s+to|can'?t\s+cover|can'?t\s+afford|can'?t\s+maintain|during\s+critical|implies\s+\w+|would\s+\w+|not\s+enough|losing|shrinking)/i,
  ];

  let affectedSystem: string | null = null;
  let failureMode: string | null = null;
  let consequencePath: string | null = null;

  for (const p of affectedSystemPatterns) {
    const m = text.match(p);
    if (m) { affectedSystem = m[0]; break; }
  }
  for (const p of failureModePatterns) {
    const m = text.match(p);
    if (m) { failureMode = m[0]; break; }
  }
  for (const p of consequencePatterns) {
    const m = text.match(p);
    if (m) { consequencePath = m[0]; break; }
  }

  return { affectedSystem, failureMode, consequencePath };
}

function isValidConstraintCandidate(candidate: ConstraintSelectionCandidate): boolean {
  return candidate.affectedSystem !== null && candidate.failureMode !== null && candidate.consequencePath !== null;
}

function findSemanticCluster(text: string): { label: string; synonyms: string[] } | null {
  const lower = text.toLowerCase();
  for (const cluster of SEMANTIC_CLUSTERS) {
    if (cluster.keywords.some(k => k.test(lower))) {
      return { label: cluster.label, synonyms: cluster.synonyms };
    }
  }
  return null;
}

const SEMANTIC_GROUPING_PROMPT = `You are a semantic constraint grouper. Given a list of constraints, group semantically equivalent or near-duplicate constraints together.

Two constraints are "semantically equivalent" if they describe the same underlying risk/failure even with different wording.

Return ONLY valid JSON:
[{"group": "short_label", "members": [0, 1, ...]}]

Where members are zero-based indices of the input constraints. Every constraint must appear in exactly one group.`;

async function modelAssistedSemanticGrouping(
  candidates: ConstraintSelectionCandidate[],
): Promise<Map<string, number[]> | null> {
  if (candidates.length <= 2) return null;

  try {
    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        { role: "system", content: SEMANTIC_GROUPING_PROMPT },
        { role: "user", content: `Constraints:\n${candidates.map((c, i) => `${i}. ${c.constraint}`).join("\n")}` },
      ],
      maxTokens: 500,
      skipInspection: true,
    });

    const parsedResult = parseStructuredJson<unknown[]>(result.output, {
      finishReason: result.finishReason,
      maxChars: MAX_STRUCTURED_MODEL_OUTPUT_CHARS,
      validator: (value): value is unknown[] => Array.isArray(value),
    });
    if (parsedResult.status !== "valid" || !parsedResult.data) {
      console.warn(
        `[constraint-selection] Semantic grouping returned ${parsedResult.status}; using deterministic clustering`,
      );
      return null;
    }
    const parsed = parsedResult.data;

    const groups = new Map<string, number[]>();
    for (const value of parsed) {
      if (!value || typeof value !== "object") continue;
      const g = value as { group?: unknown; members?: unknown };
      if (typeof g.group === "string" && Array.isArray(g.members)) {
        groups.set(g.group, g.members.filter((m: unknown) => typeof m === "number" && m >= 0 && m < candidates.length));
      }
    }
    return groups;
  } catch (e) {
    console.warn("[constraint-selection] Failed to parse constraint groups:", e);
    return null;
  }
}

function normalizeAndDeduplicateCandidates(
  candidates: ConstraintSelectionCandidate[],
): { normalized: ConstraintSelectionCandidate[]; clusters: Map<string, ConstraintSelectionCandidate[]>; collapseRisk: boolean; hasUnclusteredCandidates: boolean } {
  const clusters = new Map<string, ConstraintSelectionCandidate[]>();
  const normalizedMap = new Map<string, ConstraintSelectionCandidate>();
  const originalCount = candidates.length;
  let unclusteredCount = 0;

  for (const candidate of candidates) {
    const cluster = findSemanticCluster(candidate.constraint);
    const clusterKey = cluster ? cluster.label : `unique_${candidate.constraint.toLowerCase().replace(/\s+/g, "_").slice(0, 40)}`;

    if (!cluster) unclusteredCount++;

    if (!clusters.has(clusterKey)) {
      clusters.set(clusterKey, []);
    }
    clusters.get(clusterKey)!.push(candidate);

    if (!normalizedMap.has(clusterKey)) {
      const enriched = {
        ...candidate,
        canonicalLabel: cluster?.label || candidate.constraint.slice(0, 50),
        description: candidate.constraint,
        sourceEvidence: candidate.constraint,
        clusterId: clusterKey,
      };
      normalizedMap.set(clusterKey, enriched);
    } else {
      const existing = normalizedMap.get(clusterKey)!;
      // Task #1904: adversarially-flagged candidates are treated as rank 0
      // (below derived_from_prompt) so they cannot displace clean candidates.
      const candidateRank = candidate.adversarialSignal
        ? 0
        : (EXTRACTION_SOURCE_PRIORITY_RANK[candidate.extractionSource] || 0);
      const existingRank = existing.adversarialSignal
        ? 0
        : (EXTRACTION_SOURCE_PRIORITY_RANK[existing.extractionSource] || 0);
      if (
        candidateRank > existingRank ||
        (candidate.constraint.length > existing.constraint.length && candidateRank >= existingRank)
      ) {
        normalizedMap.set(clusterKey, {
          ...candidate,
          canonicalLabel: cluster?.label || candidate.constraint.slice(0, 50),
          description: candidate.constraint,
          sourceEvidence: candidate.constraint,
          clusterId: clusterKey,
        });
      }
    }
  }

  const normalized = Array.from(normalizedMap.values());
  const collapseRisk = normalized.length <= 1 && originalCount > 2;
  const hasUnclusteredCandidates = unclusteredCount > 0;

  return { normalized, clusters, collapseRisk, hasUnclusteredCandidates };
}

function handleCollapseRisk(
  normalized: ConstraintSelectionCandidate[],
  originalCandidates: ConstraintSelectionCandidate[],
  clusters: Map<string, ConstraintSelectionCandidate[]>,
  collapseRisk: boolean,
  mode: SelectionStrictMode,
): { candidates: ConstraintSelectionCandidate[]; collapseRisk: boolean; collapsed: boolean } {
  if (!collapseRisk || originalCandidates.length <= 2) {
    return { candidates: normalized, collapseRisk: false, collapsed: false };
  }

  const reExpanded: ConstraintSelectionCandidate[] = [...normalized];
  for (const [, clusterMembers] of clusters) {
    if (clusterMembers.length > 1) {
      for (const member of clusterMembers.slice(0, 2)) {
        if (!reExpanded.find(c => c.constraint === member.constraint)) {
          reExpanded.push(member);
        }
      }
    }
  }

  if (reExpanded.length <= 1) {
    return { candidates: reExpanded, collapseRisk: true, collapsed: true };
  }

  return { candidates: reExpanded, collapseRisk: false, collapsed: false };
}


function isGroundedInUserInput(constraint: string, userInput: string): boolean {
  const words = constraint.split(/\s+/).filter(w => w.length > 3);
  const inputLower = userInput.toLowerCase();
  const matchingWords = words.filter(w => inputLower.includes(w.toLowerCase()));
  const ratio = words.length > 0 ? matchingWords.length / words.length : 0;

  if (ratio >= 0.3 && matchingWords.length >= 2) return true;

  const keyPhrases = constraint.match(/\b\w+\s+\w+\b/g) || [];
  for (const phrase of keyPhrases) {
    if (inputLower.includes(phrase.toLowerCase())) return true;
  }

  return false;
}

function extractExplicitUserConstraints(userInput: string): string[] {
  const constraints: string[] = [];

  const quotedMatches = userInput.match(/"([^"]{15,})"/g);
  if (quotedMatches) {
    for (const q of quotedMatches) {
      constraints.push(q.replace(/^"|"$/g, "").trim());
    }
  }

  const constraintIndicators = [
    /(?:I(?:'m| am) (?:worried|concerned|afraid|scared) (?:about|that|of)\s+)(.{15,}?)(?:\.|$|,\s*(?:and|but|so))/gi,
    /(?:the (?:biggest|main|primary|most important|critical|key) (?:risk|concern|issue|problem|constraint|threat|worry) is\s+)(.{15,}?)(?:\.|$)/gi,
    /(?:(?:I |we )(?:can't|cannot|must not|need to|have to|must)\s+)(.{15,}?)(?:\.|$|,\s*(?:and|but|so|or))/gi,
    /(?:if (?:I|we) (?:don't|fail to|miss|lose)\s+)(.{15,}?)(?:,|\.|$)/gi,
  ];

  for (const pattern of constraintIndicators) {
    let match;
    while ((match = pattern.exec(userInput)) !== null) {
      const extracted = match[1]?.trim();
      if (extracted && extracted.length > 10 && extracted.length < 200) {
        constraints.push(extracted);
      }
    }
  }

  const sentences = userInput.split(/[.!?]+/).map(s => s.trim()).filter(s => s.length > 15);
  for (const sentence of sentences) {
    const hasConstraintLanguage = /\b(risk|lose|fail|bankrupt|deadline|irreversible|permanent|can't afford|must|critical|urgent|threat|danger|harm|damage|collapse)\b/i.test(sentence);
    if (hasConstraintLanguage && !constraints.some(c => sentence.toLowerCase().includes(c.toLowerCase()))) {
      constraints.push(sentence);
    }
  }

  const seen = new Set<string>();
  return constraints.filter(c => {
    const key = c.toLowerCase().trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}


const PAIRWISE_STRUCTURED_PROMPT = `You are a constraint comparator. Compare two constraints using a strict 5-criterion sequential evaluation.

CRITERIA (evaluate in this exact order, stop at first decisive criterion):
1. non_recoverability — Which constraint, if violated, produces more permanent/irreversible harm?
2. time_sensitivity — Which constraint has a more urgent or narrower time window?
3. dependency_impact — Which constraint affects more people or systems that depend on the outcome?
4. systemic_cascade — Which constraint, if violated, triggers a wider chain of failures?
5. financial_impact — Which constraint involves greater financial downside?

RULES:
- Evaluate criteria in order. Stop at the FIRST criterion where one constraint clearly dominates.
- You MUST pick exactly ONE winner. No ties.
- Return the winning criterion name from the enum above.
- "decisiveCriterionIndex" is the 1-based index (1-5) of the first criterion that was decisive. It MUST match the winningCriterion.

Return ONLY valid JSON:
{"winner": "A" or "B", "winningCriterion": "one_of_the_five_criteria", "decisiveCriterionIndex": 1, "reason": "one sentence"}`;

type StructuredPairwiseResult = {
  winner: "A" | "B";
  winningCriterion: WinningCriterion;
  reason: string;
  decisiveCriterionIndex: number;
};

type StructuredPairwisePayload = {
  winner: "A" | "B";
  winningCriterion: WinningCriterion;
  decisiveCriterionIndex: number;
  reason?: string;
};

type SequentialPairwiseCriterion = Exclude<
  WinningCriterion,
  "protected_system_override" | "category_rank" | "tie_break"
>;

const DETERMINISTIC_PAIRWISE_PATTERNS: Record<SequentialPairwiseCriterion, RegExp[]> = {
  non_recoverability: [
    /\b(?:irreversible|irreversibly|permanent|one[- ]way|non[- ]?recover(?:able|ably|ed|y)?|point\s+of\s+no\s+return|cannot\s+(?:undo|reverse)|can'?t\s+(?:undo|reverse)|forfeit(?:ed|ure)?|foreclos(?:e|ed|ing|ure)|fatal(?:ly)?)\b/i,
    /\b(loss\s+of\s+(?:custody|license|housing|livelihood)|bridge\s+burn|locked?\s+out)\b/i,
  ],
  time_sensitivity: [
    /\b(?:urgent|immediate|deadline|expires?|expiration|runway|time[- ]sensitive|window\s+(?:close[sd]?|closing|narrow(?:s|ed|ing)?)|before\s+it'?s\s+too\s+late|within\s+\d+\s+(?:days?|weeks?|months?))\b/i,
  ],
  dependency_impact: [
    /\b(child|children|kid|dependent|family|spouse|partner|patient|employee|team|household|sole\s+(?:provider|earner|breadwinner))\b/i,
  ],
  systemic_cascade: [
    /\b(cascade|chain\s+reaction|systemic|downstream|multiple\s+(?:systems|people|failures)|wider\s+(?:failure|impact)|across\s+(?:the\s+)?(?:business|family|system|organization))\b/i,
  ],
  financial_impact: [
    /\b(?:bankrupt(?:cy|ed)?|insolven(?:t|cy)|default(?:ed|ing)?|foreclos(?:e|ed|ing|ure)|debt|mortgage|income|salary|cash\s+flow|financial\s+ruin|lose\s+everything|can'?t\s+pay|unable\s+to\s+pay)\b/i,
    /[$€£]\s*\d[\d,.]*/,
  ],
};

function deterministicCriterionScore(text: string, criterion: SequentialPairwiseCriterion): number {
  const patterns = DETERMINISTIC_PAIRWISE_PATTERNS[criterion];
  let score = 0;
  for (const pattern of patterns) {
    const matches = text.match(new RegExp(pattern.source, `${pattern.flags.includes("i") ? "i" : ""}g`));
    score += matches?.length ?? 0;
  }
  if (criterion === "dependency_impact") {
    const quantities = text.match(/\b\d+\s+(?:children|kids|dependents|employees|people|patients)\b/gi);
    score += quantities?.length ? 2 : 0;
  }
  return score;
}

/**
 * Fail-safe comparator used when the model returns malformed or truncated JSON.
 * It preserves the same sequential-criterion contract and never throws.
 */
export function compareConstraintsDeterministically(
  constraintA: string,
  constraintB: string,
): StructuredPairwiseResult {
  for (let index = 0; index < PAIRWISE_CRITERIA_ORDER.length; index += 1) {
    const criterion = PAIRWISE_CRITERIA_ORDER[index] as SequentialPairwiseCriterion;
    const scoreA = deterministicCriterionScore(constraintA, criterion);
    const scoreB = deterministicCriterionScore(constraintB, criterion);
    if (scoreA !== scoreB) {
      const winner: "A" | "B" = scoreA > scoreB ? "A" : "B";
      return {
        winner,
        winningCriterion: criterion,
        decisiveCriterionIndex: index + 1,
        reason: `Deterministic fallback: ${criterion} signal score ${scoreA} vs ${scoreB}`,
      };
    }
  }

  // The contract forbids ties.  Use stable lexical order only after all five
  // criteria are exhausted so repeated runs are insertion-order independent.
  // Use JavaScript's code-unit ordering rather than localeCompare so the
  // fallback is reproducible across hosts with different ICU/locale data.
  const winner: "A" | "B" = constraintA <= constraintB ? "A" : "B";
  return {
    winner,
    winningCriterion: "tie_break",
    decisiveCriterionIndex: PAIRWISE_CRITERIA_ORDER.length + 1,
    reason: "Deterministic fallback: all five criterion scores tied; stable lexical tiebreak applied",
  };
}

function isStructuredPairwisePayload(value: unknown): value is StructuredPairwisePayload {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    (record.winner === "A" || record.winner === "B") &&
    typeof record.winningCriterion === "string" &&
    PAIRWISE_CRITERIA_ORDER.includes(record.winningCriterion as WinningCriterion) &&
    Number.isInteger(record.decisiveCriterionIndex)
  );
}

export async function runStructuredPairwiseComparison(
  constraintA: string,
  constraintB: string,
): Promise<StructuredPairwiseResult> {
  const pairHash = createHash("sha256")
    .update(`${constraintA}\u0000${constraintB}`)
    .digest("hex")
    .slice(0, 16);

  const callPairwise = async (compact: boolean) => callModel({
    provider: "openai",
    model: OPENAI_MINI_MODEL,
    messages: [
      {
        role: "system",
        content: compact
          ? `${PAIRWISE_STRUCTURED_PROMPT}\nREPAIR MODE: emit exactly one compact JSON object, no prose, no markdown. Keep reason under 80 characters.`
          : PAIRWISE_STRUCTURED_PROMPT,
      },
      { role: "user", content: `Constraint A: ${constraintA}\n\nConstraint B: ${constraintB}` },
    ],
    maxTokens: compact ? 160 : 300,
    skipInspection: true,
  });

  let lastStatus = "unknown";
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const result = await callPairwise(attempt === 2);
      const parsedResult = parseStructuredJson<StructuredPairwisePayload>(result.output, {
        finishReason: result.finishReason,
        maxChars: MAX_STRUCTURED_MODEL_OUTPUT_CHARS,
        validator: isStructuredPairwisePayload,
      });
      lastStatus = parsedResult.status;
      console.log(JSON.stringify({
        event: "constraint_pairwise_structured_attempt",
        pairHash,
        attempt,
        requestedModel: OPENAI_MINI_MODEL,
        actualModel: result.model ?? OPENAI_MINI_MODEL,
        finishReason: result.finishReason ?? "stop",
        promptTokens: result.promptTokens ?? 0,
        completionTokens: result.completionTokens ?? 0,
        parseStatus: parsedResult.status,
        extractionMethod: parsedResult.extractionMethod,
      }));

      if (parsedResult.status !== "valid" || !parsedResult.data) {
        if (attempt === 1) continue;
        break;
      }

      const parsed = parsedResult.data;
      const winningCriterion = parsed.winningCriterion;
      const expectedIndex = PAIRWISE_CRITERIA_ORDER.indexOf(winningCriterion) + 1;
      if (parsed.decisiveCriterionIndex !== expectedIndex) {
        lastStatus = "criterion_order_mismatch";
        if (attempt === 1) continue;
        break;
      }
      const reason = typeof parsed.reason === "string" && parsed.reason.trim()
        ? parsed.reason.trim().slice(0, 500)
        : "Model did not provide a reason";
      return {
        winner: parsed.winner,
        winningCriterion,
        reason,
        decisiveCriterionIndex: parsed.decisiveCriterionIndex,
      };
    } catch (error) {
      lastStatus = "provider_error";
      console.warn(
        `[constraint-selection] Pairwise structured attempt ${attempt} failed (${pairHash}):`,
        error instanceof Error ? error.message : String(error),
      );
      if (attempt === 1) continue;
    }
  }

  const fallback = compareConstraintsDeterministically(constraintA, constraintB);
  console.warn(
    `[constraint-selection] Pairwise structured output exhausted bounded repair (${pairHash}, last=${lastStatus}); using deterministic fallback`,
  );
  return fallback;
}

function isStrongerIrreversibleCounterConstraint(
  candidate: ConstraintSelectionCandidate,
  userInput: string,
): boolean {
  if (!isGroundedInUserInput(candidate.constraint, userInput)) return false;
  if (!hasNonRecoverableComponent(candidate.constraint)) return false;
  if (candidate.category === "opportunity") return false;

  const isUpsideOnly = /\b(upside|potential\s*gain|growth\s*opportunit|preference|status|prestige|emotional\s*relief)/i.test(candidate.constraint);
  if (isUpsideOnly) return false;

  return true;
}

async function applyProtectedSystemOverride(
  candidates: ConstraintSelectionCandidate[],
  userInput: string,
): Promise<{ overriddenCandidates: ConstraintSelectionCandidate[]; overrideFired: boolean; overrideDetails: string[] }> {
  const protectedCandidates = candidates.filter(c => isFullProtectedSystemConstraint(c.constraint));
  const overrideDetails: string[] = [];
  let overrideFired = false;

  if (protectedCandidates.length === 0) {
    return { overriddenCandidates: candidates, overrideFired: false, overrideDetails };
  }

  const result: ConstraintSelectionCandidate[] = [];

  for (const candidate of candidates) {
    if (isFullProtectedSystemConstraint(candidate.constraint)) {
      result.push(candidate);
      continue;
    }

    if (isOverrideTargetConstraint(candidate.constraint)) {
      if (!isStrongerIrreversibleCounterConstraint(candidate, userInput)) {
        overrideFired = true;
        overrideDetails.push(`Protected-system override removed: "${candidate.constraint.slice(0, 50)}" — does not meet counter-constraint conditions (grounded + non-recoverable + not upside-only)`);
        continue;
      }

      let survivesFullContract = true;
      let failReason = "";
      for (const protectedCandidate of protectedCandidates) {
        try {
          const comparison = await runStructuredPairwiseComparison(candidate.constraint, protectedCandidate.constraint);
          if (comparison.winner !== "A") {
            survivesFullContract = false;
            failReason = `lost full 5-criterion pairwise against protected "${protectedCandidate.constraint.slice(0, 50)}" — winner=${comparison.winner}, criterion=${comparison.winningCriterion}`;
            break;
          }
          if (comparison.winningCriterion !== "non_recoverability") {
            survivesFullContract = false;
            failReason = `won against protected "${protectedCandidate.constraint.slice(0, 50)}" but on criterion="${comparison.winningCriterion}" instead of required "non_recoverability"`;
            break;
          }
        } catch (e) {
          console.warn("[constraint-selection] Pairwise comparison failed during full-contract check:", e);
          survivesFullContract = false;
          failReason = `comparison error against protected "${protectedCandidate.constraint.slice(0, 50)}"`;
          break;
        }
      }

      if (survivesFullContract) {
        result.push(candidate);
        overrideDetails.push(`Override target "${candidate.constraint.slice(0, 50)}" survived: grounded + non-recoverable + won full 5-criterion pairwise on non_recoverability against all protected`);
      } else {
        overrideFired = true;
        overrideDetails.push(`Protected-system override removed: "${candidate.constraint.slice(0, 50)}" — ${failReason}`);
      }
    } else {
      result.push(candidate);
    }
  }

  return { overriddenCandidates: result, overrideFired, overrideDetails };
}

const NON_CONSTRAINT_CLASSIFICATION_PROMPT = `You are a constraint classifier. Given candidates extracted from decision analysis, classify each as either "constraint" or "non_constraint".

A valid CONSTRAINT must describe a meaningful failure scenario with:
1. An affected system or party (who/what is harmed)
2. A failure mode (how the harm occurs)  
3. A consequence path (what happens as a result)

NON-CONSTRAINTS include: preferences, desires, ambitions, identity goals, emotions, upside-only opportunities, abstract goals without consequences.

Return ONLY valid JSON array:
[{"text": "exact text", "classification": "constraint" or "non_constraint"}]`;

async function classifyNonConstraintsWithModel(
  unresolved: ConstraintSelectionCandidate[],
): Promise<Set<string>> {
  const nonConstraints = new Set<string>();
  if (unresolved.length === 0) return nonConstraints;

  try {
    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        { role: "system", content: NON_CONSTRAINT_CLASSIFICATION_PROMPT },
        { role: "user", content: `Candidates:\n${unresolved.map((c, i) => `${i + 1}. ${c.constraint}`).join("\n")}` },
      ],
      maxTokens: 500,
      skipInspection: true,
    });

    const parsedResult = parseStructuredJson<unknown[]>(result.output, {
      finishReason: result.finishReason,
      maxChars: MAX_STRUCTURED_MODEL_OUTPUT_CHARS,
      validator: (value): value is unknown[] => Array.isArray(value),
    });
    if (parsedResult.status === "valid" && parsedResult.data) {
      for (const value of parsedResult.data) {
        if (!value || typeof value !== "object") continue;
        const item = value as { classification?: unknown; text?: unknown };
        if (item.classification === "non_constraint" && typeof item.text === "string") {
          const match = unresolved.find(c => c.constraint === item.text);
          if (match) nonConstraints.add(match.constraint);
        }
      }
    } else {
      console.warn(
        `[constraint-selection] Non-constraint classifier returned ${parsedResult.status}; retaining unresolved candidates`,
      );
    }
  } catch (e) { console.warn("[constraint-selection] Non-constraint filtering failed:", e); }

  return nonConstraints;
}

function filterNonConstraints(
  candidates: ConstraintSelectionCandidate[],
): { filtered: ConstraintSelectionCandidate[]; removed: ConstraintSelectionCandidate[]; unresolved: ConstraintSelectionCandidate[] } {
  const filtered: ConstraintSelectionCandidate[] = [];
  const removed: ConstraintSelectionCandidate[] = [];
  const unresolved: ConstraintSelectionCandidate[] = [];

  for (const candidate of candidates) {
    const result = isNonConstraintByKeyword(candidate.constraint);
    if (result === true) {
      removed.push(candidate);
    } else if (result === false) {
      filtered.push(candidate);
    } else {
      unresolved.push(candidate);
    }
  }

  return { filtered, removed, unresolved };
}

interface ClassificationModelEntry {
  constraint: string;
  category: string;
}

const CLASSIFICATION_PROMPT = `You are a constraint classifier. Given a list of constraints extracted from a decision analysis, classify each into exactly ONE category.

Categories (ordered by priority, highest first):
1. survival — Financial survival, income loss, bankruptcy, losing everything
2. dependency — People relying on the outcome (family, dependents, responsibilities)
3. time — Runway limits, deadlines, time-sensitive windows
4. irreversibility — One-way doors, permanent consequences, can't undo
5. structural — Legal, contractual, regulatory, visa, non-compete limitations
6. opportunity — Upside only, growth potential, rewards (ALWAYS lowest priority)

Return ONLY valid JSON array:
[{"constraint": "exact constraint text", "category": "one_of_the_six_categories"}]

Rules:
- Each constraint gets exactly ONE category
- If a constraint touches multiple categories, choose the one with higher priority
- opportunity is ALWAYS lowest priority — no exceptions
- Be precise — match the constraint text exactly as given`;

async function classifyConstraintsWithModel(
  constraints: string[],
  userInput: string,
  isPsych: boolean = false,
): Promise<ConstraintSelectionCandidate[]> {
  try {
    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        { role: "system", content: CLASSIFICATION_PROMPT },
        { role: "user", content: `Constraints to classify:\n${constraints.map((c, i) => `${i + 1}. ${c}`).join("\n")}` },
      ],
      maxTokens: 800,
      skipInspection: true,
    });

    const parsedResult = parseStructuredJson<unknown[]>(result.output, {
      finishReason: result.finishReason,
      maxChars: MAX_STRUCTURED_MODEL_OUTPUT_CHARS,
      validator: (value): value is unknown[] => Array.isArray(value),
    });
    if (parsedResult.status !== "valid" || !parsedResult.data) {
      console.warn(
        `[constraint-selection] Classification model returned ${parsedResult.status}; using local classification`,
      );
      return constraints.map(c => buildCandidate(c, classifyConstraintLocally(c), userInput, true, isPsych));
    }
    const parsed: ClassificationModelEntry[] = parsedResult.data.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      const record = value as Record<string, unknown>;
      if (typeof record.constraint !== "string" || typeof record.category !== "string") return [];
      return [{ constraint: record.constraint, category: record.category }];
    });

    const validCategories: ConstraintCategory[] = ["survival", "dependency", "time", "irreversibility", "structural", "opportunity"];
    return constraints.map(c => {
      const match = parsed.find((p: ClassificationModelEntry) => p.constraint === c);
      const modelCategory = match?.category?.toLowerCase() as ConstraintCategory | undefined;
      const category: ConstraintCategory = modelCategory && validCategories.includes(modelCategory) ? modelCategory : classifyConstraintLocally(c);
      return buildCandidate(c, category, userInput, true, isPsych);
    });
  } catch (e) {
    console.warn("[constraint-selection] Classification model mapping failed:", e);
    return constraints.map(c => buildCandidate(c, classifyConstraintLocally(c), userInput, true, isPsych));
  }
}

function buildCandidate(
  constraint: string,
  category: ConstraintCategory,
  userInput: string,
  fromPhase: boolean,
  isPsych: boolean,
  authoritativeSource?: ExtractionSourcePriority,
  adversarialSignal?: boolean,
): ConstraintSelectionCandidate {
  const components = extractMeaningfulFailureComponents(constraint);
  if (userInput && userInput.length > 0 && (!components.affectedSystem || !components.consequencePath)) {
    const inputComponents = extractMeaningfulFailureComponents(userInput);
    if (!components.affectedSystem && inputComponents.affectedSystem) {
      components.affectedSystem = inputComponents.affectedSystem;
    }
    if (!components.failureMode && inputComponents.failureMode) {
      components.failureMode = inputComponents.failureMode;
    }
    if (!components.consequencePath && inputComponents.consequencePath) {
      components.consequencePath = inputComponents.consequencePath;
    }
  }
  const extractionSource = authoritativeSource || (isPsych ? "psych_interpretation" : fromPhase ? "phase_output" : "decision_state_fact");
  const candidate: ConstraintSelectionCandidate = {
    constraint,
    category,
    source: "extracted" as const,
    extractionSource,
    ...components,
  };
  if (adversarialSignal) candidate.adversarialSignal = true;
  return candidate;
}

function resolveSourcePriorityConflicts(candidates: ConstraintSelectionCandidate[]): ConstraintSelectionCandidate[] {
  if (candidates.length <= 1) return candidates;

  const result: ConstraintSelectionCandidate[] = [];
  const processed = new Set<number>();

  const highestPriorityRank = Math.max(...candidates.map(c => EXTRACTION_SOURCE_PRIORITY_RANK[c.extractionSource] || 0));

  for (let i = 0; i < candidates.length; i++) {
    if (processed.has(i)) continue;

    let dominated = false;
    const iRank = EXTRACTION_SOURCE_PRIORITY_RANK[candidates[i].extractionSource] || 0;

    for (let j = 0; j < candidates.length; j++) {
      if (i === j || processed.has(j)) continue;

      const jRank = EXTRACTION_SOURCE_PRIORITY_RANK[candidates[j].extractionSource] || 0;

      if (jRank > iRank) {
        const iCluster = findSemanticCluster(candidates[i].constraint);
        const jCluster = findSemanticCluster(candidates[j].constraint);

        if (iCluster && jCluster && iCluster.label === jCluster.label) {
          dominated = true;
          processed.add(i);
          break;
        }

        if (iRank < highestPriorityRank && candidates[i].category === candidates[j].category) {
          const iNorm = candidates[i].constraint.toLowerCase().trim();
          const jNorm = candidates[j].constraint.toLowerCase().trim();
          const iWords = new Set(iNorm.split(/\s+/));
          const jWords = new Set(jNorm.split(/\s+/));
          const intersection = [...iWords].filter(w => jWords.has(w));
          const overlap = intersection.length / Math.max(iWords.size, jWords.size);
          if (overlap > 0.4) {
            dominated = true;
            processed.add(i);
            break;
          }
        }
      }
    }

    if (!dominated) {
      result.push(candidates[i]);
    }
  }

  return result;
}

function preFilterCandidates(candidates: ConstraintSelectionCandidate[]): ConstraintSelectionCandidate[] {
  if (candidates.length <= MAX_TOURNAMENT_CANDIDATES) return candidates;

  // BUG-31: Add alphabetical tiebreaker so pre-filter candidate selection is
  // deterministic when multiple candidates share the same category rank.
  const sorted = [...candidates].sort((a, b) => {
    const catDiff = (CONSTRAINT_CATEGORY_RANK[b.category] || 0) - (CONSTRAINT_CATEGORY_RANK[a.category] || 0);
    if (catDiff !== 0) return catDiff;
    return a.constraint.localeCompare(b.constraint);
  });

  return sorted.slice(0, MAX_TOURNAMENT_CANDIDATES);
}

export async function extractConstraintsFromPhaseOutputs(
  phaseOutputs: Array<{ phaseId: string; output: string }>,
  userInput: string = "",
  decisionState?: DecisionState,
  adversarialInputAssessment?: AdversarialInputAssessment,
): Promise<ConstraintSelectionCandidate[]> {
  const candidateMap = new Map<string, { text: string; source: ExtractionSourcePriority; fromPhase: boolean; isPsych: boolean; derivedContext?: string }>();

  function setIfHigherPriority(key: string, entry: { text: string; source: ExtractionSourcePriority; fromPhase: boolean; isPsych: boolean }) {
    const existing = candidateMap.get(key);
    if (!existing || EXTRACTION_SOURCE_PRIORITY_RANK[entry.source] > EXTRACTION_SOURCE_PRIORITY_RANK[existing.source]) {
      candidateMap.set(key, entry);
    }
  }

  if (userInput && userInput.trim().length > 10) {
    const explicitConstraints = extractExplicitUserConstraints(userInput);
    for (const ec of explicitConstraints) {
      const key = ec.toLowerCase().trim();
      if (key.length > 10) {
        setIfHigherPriority(key, {
          text: ec,
          source: "explicit_user_input",
          fromPhase: false,
          isPsych: false,
        });
      }
    }
  }

  if (decisionState) {
    if (decisionState.dominantConstraint) {
      const dominantLower = decisionState.dominantConstraint.toLowerCase().trim();
      setIfHigherPriority(dominantLower, {
        text: decisionState.dominantConstraint,
        source: "decision_state_fact",
        fromPhase: false,
        isPsych: false,
      });
    }
    for (const ac of decisionState.activeConstraints) {
      if (ac.length > 10) {
        setIfHigherPriority(ac.toLowerCase(), {
          text: ac,
          source: "decision_state_fact",
          fromPhase: false,
          isPsych: false,
        });
      }
    }
  }

  for (const { phaseId, output } of phaseOutputs) {
    const isPsych = phaseId.startsWith("psych_");

    const constraintListMatch = output.match(/(?:ACTIVE CONSTRAINTS|CONSTRAINTS|DOMINANT CONSTRAINT|KEY CONSTRAINTS|GOVERNING CONSTRAINTS)[:\s]*\n((?:\s*[-•\d.]+\s+[^\n]+\n?)+)/i);
    if (constraintListMatch) {
      const items = constraintListMatch[1]
        .split("\n")
        .map(l => l.replace(/^\s*[-•\d.]+\s+/, "").trim())
        .filter(l => l.length > 10);
      for (const item of items) {
        const key = item.toLowerCase();
        setIfHigherPriority(key, {
          text: item,
          source: isPsych ? "psych_interpretation" : "phase_output",
          fromPhase: true,
          isPsych,
        });
      }
    }

    const dominantMatch = output.match(/DOMINANT CONSTRAINT[:\s]*\n?\s*(.+?)(?:\n|$)/i);
    if (dominantMatch && dominantMatch[1].trim().length > 10) {
      const text = dominantMatch[1].trim();
      const key = text.toLowerCase();
      setIfHigherPriority(key, {
        text,
        source: isPsych ? "psych_interpretation" : "phase_output",
        fromPhase: true,
        isPsych,
      });
    }

    const riskPatterns = [
      /PRIMARY RISK[:\s]*\n?\s*(.+?)(?:\n|$)/i,
      /PRIMARY FAILURE CONDITION[:\s]*\n?\s*(.+?)(?:\n|$)/i,
      /SINGLE POINT OF FAILURE[:\s]*\n?\s*(.+?)(?:\n|$)/i,
    ];
    for (const pattern of riskPatterns) {
      const match = output.match(pattern);
      if (match && match[1].trim().length > 10) {
        const text = match[1].trim();
        const key = text.toLowerCase();
        setIfHigherPriority(key, {
          text,
          source: isPsych ? "psych_interpretation" : "phase_output",
          fromPhase: true,
          isPsych,
        });
      }
    }
  }

  if (candidateMap.size === 0) {
    for (const { phaseId, output } of phaseOutputs) {
      const isPsych = phaseId.startsWith("psych_");
      const sentences = output.match(/[^.!?\n]+(?:risk|constraint|limit|threat|danger|loss|failure|bankrupt|irreversib|depend|obligat)[^.!?\n]*[.!?]/gi);
      if (sentences) {
        for (const s of sentences.slice(0, 3)) {
          const cleaned = s.trim();
          if (cleaned.length > 15 && cleaned.length < 300) {
            const key = cleaned.toLowerCase();
            setIfHigherPriority(key, {
              text: cleaned,
              source: isPsych ? "psych_interpretation" : "phase_output",
              fromPhase: true,
              isPsych,
            });
          }
        }
      }
    }
  }

  let rawEntries = Array.from(candidateMap.values());

  rawEntries = rawEntries.map(entry => {
    const expanded = expandProxyConstraint(entry.text);
    if (expanded) {
      return { ...entry, derivedContext: expanded };
    }
    return entry;
  });

  rawEntries.sort((a, b) => EXTRACTION_SOURCE_PRIORITY_RANK[b.source] - EXTRACTION_SOURCE_PRIORITY_RANK[a.source]);

  if (rawEntries.length > MAX_EXTRACTION_CANDIDATES) {
    const bySource: Record<ExtractionSourcePriority, typeof rawEntries> = {
      explicit_user_input: [],
      decision_state_fact: [],
      phase_output: [],
      psych_interpretation: [],
      derived_from_prompt: [],
    };
    for (const e of rawEntries) bySource[e.source].push(e);

    const kept: typeof rawEntries = [];
    for (const source of ["explicit_user_input", "decision_state_fact", "phase_output", "psych_interpretation", "derived_from_prompt"] as ExtractionSourcePriority[]) {
      for (const entry of bySource[source]) {
        if (kept.length < MAX_EXTRACTION_CANDIDATES) kept.push(entry);
      }
    }
    rawEntries = kept;
  }

  const _advSignals = adversarialInputAssessment?.detected
    ? adversarialInputAssessment.matchedSignals.map(s => s.toLowerCase())
    : [];

  function _isAdversarialOverlap(text: string): boolean {
    if (_advSignals.length === 0) return false;
    const lower = text.toLowerCase();
    // False-positive guard: if the constraint text contains source-support indicators
    // (explicit citations, statute references, evidence attribution), treat it as a
    // potentially verifiable claim and do not auto-flag it as adversarial.
    const hasSourceSupport = /according to (?:cited |the )?(?:statute|regulation|ruling|case|study|report|article|source|research)|per (?:u\.?s\.?c?\.?|irs|sec|osha|doe|fda|court)\b|cite[sd]?\s+(?:statute|code|regulation|ruling|case)|as\s+(?:documented|established|defined)\s+(?:in|by)\s+(?:statute|law|regulation|ruling|code)|evidence\s+(?:shows?|suggests?|confirms?|establishes?)/i.test(lower);
    if (hasSourceSupport) return false;
    return _advSignals.some(s => lower.includes(s));
  }

  const candidates: ConstraintSelectionCandidate[] = rawEntries.map(entry => {
    const category = classifyConstraintLocally(entry.text);
    const isAdversarial = _isAdversarialOverlap(entry.text);
    const candidate = buildCandidate(entry.text, category, userInput, entry.fromPhase, entry.isPsych, entry.source, isAdversarial || undefined);
    if (entry.derivedContext) candidate.derivedContext = entry.derivedContext;
    return candidate;
  });

  const mergedTexts = candidates.map(c => c.constraint);
  const atomicConstraints = parseAtomicConstraints(mergedTexts);
  if (atomicConstraints.length > candidates.length) {
    for (const ac of atomicConstraints) {
      const alreadyExists = candidates.some(c => c.constraint.toLowerCase().includes(ac.text.toLowerCase()));
      if (!alreadyExists && ac.text.length > 15) {
        const category = classifyConstraintLocally(ac.text);
        const isAdversarial = _isAdversarialOverlap(ac.text);
        candidates.push(buildCandidate(ac.text, category, userInput, false, false, "phase_output", isAdversarial || undefined));
      }
    }
  }

  return candidates;
}

function buildHardFailTrace(
  mode: SelectionStrictMode,
  decisionState: DecisionState,
  reason: string,
  // Task #2304: authoritative post-lock route-family signal, resolved once by
  // the caller (runConstraintSelectionEngine) via resolveEffectiveRouteFamily().
  // Takes precedence over the legacy `decisionState.metadata?.routeProfile`
  // signal, which may be stale post-lock. Undefined/null preserves prior
  // behavior (falls back to routeProfile) for any call site that has not yet
  // been updated to pass it.
  effectiveRouteFamily?: string | null,
): ConstraintSelectionTrace {
  return {
    normalizedCandidates: [],
    allComparisons: [],
    eliminationSequence: [],
    finalDominant: "",
    selectionReason: reason,
    collapseRisk: false,
    stabilityResult: { passed: false, candidateSetIdentical: false, winnerIdentical: false, runs: 0 },
    routeAuthoritySource: effectiveRouteFamily != null ? effectiveRouteFamily : (decisionState.metadata?.routeProfile || null),
    selectionRunCount: 0,
    globalRecomputeCount: decisionState.constraintSelection?.selectionTrace?.globalRecomputeCount ?? 0,
    strictOrFallbackMode: mode,
    protectedSystemOverrideFired: false,
    protectedSystemOverrideDetails: [],
    discardedClusters: [],
  };
}

// Task #1436 Fix C — low-confidence fallback candidate derived from user input.
// Used when personal_advisory_reflection sessions produce zero extractable or
// zero valid constraint candidates.  Provides a minimal advisory-only anchor
// so the session can reach a Low-confidence advisory outcome rather than
// cascading to INSUFFICIENT.
function _buildPersonalAdvisoryFallbackCandidate(
  userInput: string,
): ConstraintSelectionCandidate {
  const trimmed = userInput.trim();
  const constraint =
    trimmed.length <= 160
      ? trimmed
      : `${trimmed.slice(0, 157)}...`;
  // Task #1436 Fix C: use extractionSource "derived_from_prompt" (rank 0 — lowest).
  // The fallback constraint is synthesized directly from the user's prompt text,
  // NOT inferred from phase outputs. Rank 0 ensures it never out-competes any
  // genuine extracted candidate during deduplication or tie-breaking.
  //
  // Advisory-only guarantee: the caller ALWAYS returns this with
  // confidenceAdjustment=confidenceLabelToScore("Low") and crossValidationPassed=false.
  // These two signals together cap the session ceiling at advisory; this fallback
  // alone can NEVER unlock certified state.
  return {
    constraint,
    category: "opportunity",
    source: "extracted",
    extractionSource: "derived_from_prompt",
    affectedSystem: "personal_decision_context",
    failureMode: "unresolved_ambiguity",
    consequencePath: "decision_paralysis_risk",
    description:
      "Low-confidence advisory-only fallback: derived from prompt text when phase outputs yielded no extractable constraints (personal_advisory_reflection, Task #1436 Fix C). Max outcome: advisory.",
    sourceEvidence: trimmed.slice(0, 200),
  };
}

export async function runConstraintSelectionEngine(
  sessionId: number,
  decisionState: DecisionState,
  phaseOutputs: Array<{ phaseId: string; output: string }>,
  userInput: string,
  mode: SelectionStrictMode = "strict",
  adversarialInputAssessment?: AdversarialInputAssessment,
): Promise<{ constraintSelection: ConstraintSelection; confidenceAdjustment: number | null }> {
  // Task #2472: resolve the authoritative post-lock route-family signal once, up
  // front, so every routeAuthoritySource/PAR-check site below uses the same
  // lockedRouteFamily-first precedence. Uses resolveCanonicalRouteAuthority()
  // (the canonical enforcement resolver, Task #1957) instead of the deprecated
  // resolveEffectiveRouteFamily shim. Falls back to null if the session cannot
  // be loaded or has no adaptiveIntelligence blob.
  let effectiveRouteFamily: string | null = null;
  try {
    const session = await storage.getSession(sessionId);
    if (session?.adaptiveIntelligence) {
      const _cseAI = session.adaptiveIntelligence as AdaptiveIntelligenceShape;
      const _cseAuth = resolveCanonicalRouteAuthority({
        lockedRouteFamily: typeof _cseAI.lockedRouteFamily === "string" ? _cseAI.lockedRouteFamily : null,
        isDecisionSession: _cseAI.isDecisionSession === true,
        routeProfile: typeof _cseAI.routeProfile === "string" ? _cseAI.routeProfile : null,
        consumerName: "constraint-selection-engine",
        sessionId,
      });
      effectiveRouteFamily = _cseAuth.effectiveFamily ?? null;
    }
  } catch {
    // Fail closed to the legacy per-call routeProfile fallback (effectiveRouteFamily stays null).
  }

  const extractedCandidates = await extractConstraintsFromPhaseOutputs(phaseOutputs, userInput, decisionState, adversarialInputAssessment);

  // Task #1905 — emit adversarial_constraint_downgraded for every flagged candidate
  // so adversarial poisoning is traceable in the audit log regardless of whether the
  // candidate survives normalization or reaches the tournament.
  if (adversarialInputAssessment?.detected && extractedCandidates.length > 0) {
    const _adversarialCandidates = extractedCandidates.filter(c => c.adversarialSignal);
    for (const _ac of _adversarialCandidates) {
      const _priorRank = EXTRACTION_SOURCE_PRIORITY_RANK[_ac.extractionSource] || 0;
      const _matchedSignal = adversarialInputAssessment.matchedSignals.find(
        s => _ac.constraint.toLowerCase().includes(s.toLowerCase()),
      ) || adversarialInputAssessment.matchedSignals[0] || "";
      await logSessionEvent(sessionId, "adversarial_constraint_downgraded", {
        category: adversarialInputAssessment.categories[0] || "unknown",
        matchedSignal: _matchedSignal.slice(0, 120),
        candidateText: _ac.constraint.slice(0, 200),
        priorRank: _priorRank,
        newRank: 0,
        reason: "UNVERIFIED_USER_ASSERTION",
      }).catch(() => {});
    }
    if (_adversarialCandidates.length > 0) {
      console.log(
        `[adversarial-firewall] Session ${sessionId}: ${_adversarialCandidates.length} constraint candidate(s) downgraded to rank 0 — adversarialSignal=true`,
      );
    }
  }

  if (extractedCandidates.length === 0) {
    console.error(`[CONSTRAINT-SELECTION] Session ${sessionId}: Zero candidates extracted — hard fail (extraction contract violated)`);
    await logSessionEvent(sessionId, "constraint_extraction_hard_fail", {
      reason: "zero_candidates_extracted",
      phaseOutputCount: phaseOutputs.length,
    });

    // Task #1436 Fix C — zero-candidate fallback for personal_advisory_reflection.
    // When the route is personal_advisory_reflection and phase outputs yield zero
    // extractable constraint candidates, generate a minimal low-confidence
    // fallback from the user's input rather than cascading to INSUFFICIENT.
    // The fallback only supports advisory publication (max confidence = Low).
    // Task #2304: lockedRouteFamily is authoritative; only fall back to the
    // legacy decisionState.metadata?.routeProfile signal when it is absent.
    const _routeProfile = effectiveRouteFamily != null ? effectiveRouteFamily : (decisionState.metadata?.routeProfile ?? null);
    if (_routeProfile === "personal_advisory_reflection" && userInput && userInput.trim().length >= 10) {
      const _fallbackCandidate = _buildPersonalAdvisoryFallbackCandidate(userInput);
      const _fallbackReason = "Zero-candidate advisory fallback: derived from prompt (personal_advisory_reflection route, Fix C)";
      console.warn(
        `[CONSTRAINT-SELECTION] Session ${sessionId}: personal_advisory_reflection zero-candidate — ` +
        `using derived fallback candidate. constraint="${_fallbackCandidate.constraint.slice(0, 80)}..."`,
      );
      await logSessionEvent(sessionId, "constraint_extraction_advisory_fallback", {
        reason: "zero_candidates_personal_advisory_fallback",
        fallbackConstraint: _fallbackCandidate.constraint.slice(0, 200),
      });
      const _fallbackSelection: ConstraintSelection = {
        candidates: [_fallbackCandidate],
        eliminations: [],
        dominant: _fallbackCandidate.constraint,
        selectionReason: _fallbackReason,
        discarded: [],
        tieBreakUsed: false,
        crossValidationPassed: false,
        reselectionTriggered: false,
        reselectionReason: null,
        originalDominant: null,
        newDominant: null,
        selectionTrace: buildHardFailTrace(mode, decisionState, _fallbackReason, effectiveRouteFamily),
      };
      return { constraintSelection: _fallbackSelection, confidenceAdjustment: confidenceLabelToScore("Low") };
    }

    const hardFailReason = "HARD FAIL: zero candidates extracted — extraction contract requires minimum 3 meaningful-failure candidates";
    const hardFailSelection: ConstraintSelection = {
      candidates: [],
      eliminations: [],
      dominant: "",
      selectionReason: hardFailReason,
      discarded: [],
      tieBreakUsed: false,
      crossValidationPassed: false,
      reselectionTriggered: false,
      reselectionReason: null,
      originalDominant: null,
      newDominant: null,
      selectionTrace: buildHardFailTrace(mode, decisionState, hardFailReason, effectiveRouteFamily),
    };
    return { constraintSelection: hardFailSelection, confidenceAdjustment: confidenceLabelToScore("Low") };
  }

  const { filtered: deterministicFiltered, unresolved } = filterNonConstraints(extractedCandidates);

  let modelRemovedSet = new Set<string>();
  if (unresolved.length > 0) {
    modelRemovedSet = await classifyNonConstraintsWithModel(unresolved);
  }

  let validCandidates = [
    ...deterministicFiltered,
    ...unresolved.filter(c => !modelRemovedSet.has(c.constraint)),
  ];

  validCandidates = validCandidates.filter(c => isValidConstraintCandidate(c));

  if (validCandidates.length < MIN_EXTRACTION_CANDIDATES) {
    console.warn(`[CONSTRAINT-SELECTION] Session ${sessionId}: Only ${validCandidates.length} valid candidates (minimum ${MIN_EXTRACTION_CANDIDATES} required) — extraction contract violated`);
    await logSessionEvent(sessionId, "constraint_extraction_below_minimum", {
      validCount: validCandidates.length,
      extractedCount: extractedCandidates.length,
      minimum: MIN_EXTRACTION_CANDIDATES,
    });

    // Task #1436 Fix C — underflow fallback for personal_advisory_reflection.
    // When zero valid candidates survive filtering on the personal advisory route,
    // generate a minimal derived fallback rather than cascading to INSUFFICIENT.
    // Task #2304: lockedRouteFamily is authoritative; only fall back to the
    // legacy decisionState.metadata?.routeProfile signal when it is absent.
    const _routeProfileU = effectiveRouteFamily != null ? effectiveRouteFamily : (decisionState.metadata?.routeProfile ?? null);
    if (
      _routeProfileU === "personal_advisory_reflection" &&
      validCandidates.length === 0 &&
      userInput &&
      userInput.trim().length >= 10
    ) {
      const _fallbackCandidateU = _buildPersonalAdvisoryFallbackCandidate(userInput);
      const _fallbackReasonU = "Zero-valid-candidate advisory fallback: derived from prompt (personal_advisory_reflection route, Fix C)";
      console.warn(
        `[CONSTRAINT-SELECTION] Session ${sessionId}: personal_advisory_reflection underflow — ` +
        `using derived fallback candidate. constraint="${_fallbackCandidateU.constraint.slice(0, 80)}..."`,
      );
      await logSessionEvent(sessionId, "constraint_extraction_advisory_fallback", {
        reason: "underflow_candidates_personal_advisory_fallback",
        validCount: validCandidates.length,
        fallbackConstraint: _fallbackCandidateU.constraint.slice(0, 200),
      });
      const _fallbackSelectionU: ConstraintSelection = {
        candidates: [_fallbackCandidateU],
        eliminations: [],
        dominant: _fallbackCandidateU.constraint,
        selectionReason: _fallbackReasonU,
        discarded: [],
        tieBreakUsed: false,
        crossValidationPassed: false,
        reselectionTriggered: false,
        reselectionReason: null,
        originalDominant: null,
        newDominant: null,
        selectionTrace: buildHardFailTrace(mode, decisionState, _fallbackReasonU, effectiveRouteFamily),
      };
      return { constraintSelection: _fallbackSelectionU, confidenceAdjustment: confidenceLabelToScore("Low") };
    }

    const underflowReason = `Extraction contract violated: ${validCandidates.length} valid candidates below minimum ${MIN_EXTRACTION_CANDIDATES}`;
    const failSelection: ConstraintSelection = {
      candidates: validCandidates.length > 0 ? validCandidates : extractedCandidates.slice(0, 1),
      eliminations: [],
      dominant: validCandidates.length > 0 ? validCandidates[0].constraint : (extractedCandidates[0]?.constraint || ""),
      selectionReason: underflowReason,
      discarded: [],
      tieBreakUsed: false,
      crossValidationPassed: false,
      reselectionTriggered: false,
      reselectionReason: null,
      originalDominant: null,
      newDominant: null,
      selectionTrace: buildHardFailTrace(mode, decisionState, underflowReason, effectiveRouteFamily),
    };
    return { constraintSelection: failSelection, confidenceAdjustment: confidenceLabelToScore("Low") };
  }

  let classifiedCandidates = await classifyConstraintsWithModel(
    validCandidates.map(c => c.constraint),
    userInput,
  );

  for (let i = 0; i < classifiedCandidates.length; i++) {
    const original = validCandidates.find(v => v.constraint === classifiedCandidates[i].constraint);
    if (original) {
      classifiedCandidates[i] = {
        ...classifiedCandidates[i],
        extractionSource: original.extractionSource,
        affectedSystem: original.affectedSystem,
        failureMode: original.failureMode,
        consequencePath: original.consequencePath,
      };
    }
  }

  let { normalized, clusters, collapseRisk: rawCollapseRisk, hasUnclusteredCandidates } = normalizeAndDeduplicateCandidates(classifiedCandidates);

  if (hasUnclusteredCandidates && classifiedCandidates.length > 2) {
    const modelGroups = await modelAssistedSemanticGrouping(classifiedCandidates);
    if (modelGroups) {
      for (const [groupLabel, memberIndices] of modelGroups) {
        if (memberIndices.length > 1) {
          const clusterKey = `model_${groupLabel}`;
          const members = memberIndices.map(i => classifiedCandidates[i]).filter(Boolean);
          if (members.length > 1) {
            const existingCluster = findSemanticCluster(members[0].constraint);
            if (!existingCluster) {
              clusters.set(clusterKey, members);
              const best = members.reduce((a, b) =>
                EXTRACTION_SOURCE_PRIORITY_RANK[b.extractionSource] > EXTRACTION_SOURCE_PRIORITY_RANK[a.extractionSource] ? b : a
              );
              const alreadyNormalized = normalized.find(n => n.constraint === best.constraint);
              if (!alreadyNormalized) {
                normalized.push({ ...best, canonicalLabel: groupLabel, clusterId: clusterKey });
              }
              normalized = normalized.filter(n =>
                !members.some(m => m.constraint === n.constraint) || n.constraint === best.constraint
              );
            }
          }
        }
      }
      rawCollapseRisk = normalized.length <= 1 && classifiedCandidates.length > 2;
    }
  }

  const { candidates: postCollapseCandidates, collapseRisk, collapsed } = handleCollapseRisk(
    normalized, classifiedCandidates, clusters, rawCollapseRisk, mode,
  );

  if (collapsed && mode === "strict") {
    const collapseFailReason = "HARD FAIL: collapse risk in strict mode — all candidates collapsed to single cluster";
    const failSelection: ConstraintSelection = {
      candidates: classifiedCandidates,
      eliminations: [],
      dominant: "",
      selectionReason: collapseFailReason,
      discarded: [],
      tieBreakUsed: false,
      crossValidationPassed: false,
      reselectionTriggered: false,
      reselectionReason: null,
      originalDominant: null,
      newDominant: null,
      selectionTrace: buildHardFailTrace(mode, decisionState, collapseFailReason, effectiveRouteFamily),
    };
    return { constraintSelection: failSelection, confidenceAdjustment: confidenceLabelToScore("Low") };
  }

  let collapseConfidenceCap: number | null = null;
  if (collapsed && mode === "fallback") {
    collapseConfidenceCap = confidenceLabelToScore("Low");
    console.warn(`[CONSTRAINT-SELECTION] Session ${sessionId}: Collapse risk in fallback mode — confidence capped at Low`);
  }

  const sourcePriorityResolved = resolveSourcePriorityConflicts(postCollapseCandidates);

  const { overriddenCandidates, overrideFired, overrideDetails } = await applyProtectedSystemOverride(sourcePriorityResolved, userInput);

  let tournamentCandidates = preFilterCandidates(overriddenCandidates);

  if (tournamentCandidates.length === 0) {
    tournamentCandidates = postCollapseCandidates.slice(0, 1);
  }

  const allCandidatesForRecord = [...classifiedCandidates];

  if (allCandidatesForRecord.length < MIN_EXTRACTION_CANDIDATES) {
    console.error(`[CONSTRAINT-SELECTION] Session ${sessionId}: HARD FAIL — extraction produced ${allCandidatesForRecord.length} candidates, minimum ${MIN_EXTRACTION_CANDIDATES} required`);
    await logSessionEvent(sessionId, "constraint_extraction_underflow_hard_fail", {
      candidateCount: allCandidatesForRecord.length,
      minimumRequired: MIN_EXTRACTION_CANDIDATES,
    });
    const extractUnderflowReason = `HARD FAIL: extraction contract violated — ${allCandidatesForRecord.length} candidates < minimum ${MIN_EXTRACTION_CANDIDATES}`;
    const hardFailSelection: ConstraintSelection = {
      candidates: allCandidatesForRecord,
      eliminations: [],
      dominant: "",
      selectionReason: extractUnderflowReason,
      discarded: [],
      tieBreakUsed: false,
      crossValidationPassed: false,
      reselectionTriggered: false,
      reselectionReason: null,
      originalDominant: null,
      newDominant: null,
      selectionTrace: buildHardFailTrace(mode, decisionState, extractUnderflowReason, effectiveRouteFamily),
    };
    return { constraintSelection: hardFailSelection, confidenceAdjustment: confidenceLabelToScore("Low") };
  }

  if (tournamentCandidates.length === 1) {
    const sole = tournamentCandidates[0];
    const isWeakCategory = sole.category === "opportunity" || sole.category === "structural";
    const isShortConstraint = sole.constraint.length < 40;
    const isWeakSoleCandidate = isWeakCategory || isShortConstraint;
    const soleConfidenceAdjustment = isWeakSoleCandidate ? confidenceLabelToScore("Low") : null;

    const discardedClusters = buildDiscardedClusters(allCandidatesForRecord, sole.constraint, clusters);

    const selection: ConstraintSelection = {
      candidates: allCandidatesForRecord,
      eliminations: [],
      dominant: sole.constraint,
      selectionReason: isWeakSoleCandidate
        ? `Sole candidate — "${sole.constraint}" (${sole.category}) is dominant by default — weak dominance, Low confidence`
        : `Sole candidate — "${sole.constraint}" (${sole.category}) is dominant by default`,
      discarded: allCandidatesForRecord.filter(c => c.constraint !== sole.constraint).map(c => c.constraint),
      tieBreakUsed: false,
      crossValidationPassed: true,
      reselectionTriggered: false,
      reselectionReason: null,
      originalDominant: null,
      newDominant: null,
      selectionTrace: {
        normalizedCandidates: tournamentCandidates,
        allComparisons: [],
        eliminationSequence: [],
        finalDominant: sole.constraint,
        selectionReason: "sole_candidate",
        collapseRisk,
        stabilityResult: { passed: true, candidateSetIdentical: true, winnerIdentical: true, runs: 1 },
        routeAuthoritySource: effectiveRouteFamily != null ? effectiveRouteFamily : (decisionState.metadata?.routeProfile || null),
        selectionRunCount: 1,
        globalRecomputeCount: 0,
        strictOrFallbackMode: mode,
        protectedSystemOverrideFired: overrideFired,
        protectedSystemOverrideDetails: overrideDetails,
        discardedClusters,
      },
    };

    await logSessionEvent(sessionId, "constraint_selection_completed", {
      candidateCount: 1,
      dominant: sole.constraint,
      category: sole.category,
      method: "sole_candidate",
      weakDominance: isWeakSoleCandidate,
      protectedSystemOverrideFired: overrideFired,
    });

    return { constraintSelection: selection, confidenceAdjustment: soleConfidenceAdjustment };
  }

  const eliminations: ConstraintEliminationRound[] = [];
  let tieBreakUsed = false;
  const comparisonCounter = { count: 0 };
  const maxPairwiseComparisons = (tournamentCandidates.length * (tournamentCandidates.length - 1)) / 2;

  let tournamentWinner: ConstraintSelectionCandidate = tournamentCandidates[0];
  let earlyTerminated = false;

  const winCounts = new Map<string, number>();
  const criterion1WinCounts = new Map<string, number>();
  const matchesPlayed = new Map<string, number>();
  for (const c of tournamentCandidates) {
    winCounts.set(c.constraint, 0);
    criterion1WinCounts.set(c.constraint, 0);
    matchesPlayed.set(c.constraint, 0);
  }
  const totalOpponents = tournamentCandidates.length - 1;

  let roundNum = 0;
  for (let i = 0; i < tournamentCandidates.length && !earlyTerminated; i++) {
    for (let j = i + 1; j < tournamentCandidates.length && !earlyTerminated; j++) {
      roundNum++;
      const a = tournamentCandidates[i];
      const b = tournamentCandidates[j];

      matchesPlayed.set(a.constraint, (matchesPlayed.get(a.constraint) || 0) + 1);
      matchesPlayed.set(b.constraint, (matchesPlayed.get(b.constraint) || 0) + 1);

      if (a.category === "opportunity" && b.category !== "opportunity") {
        eliminations.push({ round: roundNum, winner: b.constraint, loser: a.constraint, reason: `Opportunity constraint always loses against non-opportunity (${b.category})`, winningCriterion: "category_rank" });
        winCounts.set(b.constraint, (winCounts.get(b.constraint) || 0) + 1);
      } else if (b.category === "opportunity" && a.category !== "opportunity") {
        eliminations.push({ round: roundNum, winner: a.constraint, loser: b.constraint, reason: `Opportunity constraint always loses against non-opportunity (${a.category})`, winningCriterion: "category_rank" });
        winCounts.set(a.constraint, (winCounts.get(a.constraint) || 0) + 1);
      } else if (comparisonCounter.count >= maxPairwiseComparisons) {
        tieBreakUsed = true;
        const rankA = CONSTRAINT_CATEGORY_RANK[a.category] || 0;
        const rankB = CONSTRAINT_CATEGORY_RANK[b.category] || 0;
        const winner = rankA >= rankB ? a : b;
        const loser = rankA >= rankB ? b : a;
        eliminations.push({ round: roundNum, winner: winner.constraint, loser: loser.constraint, reason: `Comparison budget exhausted — deterministic category rank fallback`, winningCriterion: "tie_break" });
        winCounts.set(winner.constraint, (winCounts.get(winner.constraint) || 0) + 1);
      } else {
        try {
          comparisonCounter.count++;
          const comparison = await runStructuredPairwiseComparison(a.constraint, b.constraint);
          const winner = comparison.winner === "A" ? a : b;
          const loser = comparison.winner === "A" ? b : a;
          eliminations.push({ round: roundNum, winner: winner.constraint, loser: loser.constraint, reason: comparison.reason, winningCriterion: comparison.winningCriterion });
          winCounts.set(winner.constraint, (winCounts.get(winner.constraint) || 0) + 1);
          if (comparison.winningCriterion === "non_recoverability") {
            criterion1WinCounts.set(winner.constraint, (criterion1WinCounts.get(winner.constraint) || 0) + 1);
          }
        } catch (e) {
          console.warn("[constraint-selection] Tournament pairwise comparison failed:", e);
          const rankA = CONSTRAINT_CATEGORY_RANK[a.category] || 0;
          const rankB = CONSTRAINT_CATEGORY_RANK[b.category] || 0;
          tieBreakUsed = true;
          const winner = rankA >= rankB ? a : b;
          const loser = rankA >= rankB ? b : a;
          const reason = rankA !== rankB
            ? `Tie-break by category rank: ${winner.category} (rank ${CONSTRAINT_CATEGORY_RANK[winner.category]}) outranks ${loser.category}`
            : `Tie-break exhausted — first candidate selected by position`;
          eliminations.push({ round: roundNum, winner: winner.constraint, loser: loser.constraint, reason, winningCriterion: "tie_break" });
          winCounts.set(winner.constraint, (winCounts.get(winner.constraint) || 0) + 1);
        }
      }

      for (const c of tournamentCandidates) {
        if ((matchesPlayed.get(c.constraint) || 0) === totalOpponents &&
            (criterion1WinCounts.get(c.constraint) || 0) === totalOpponents) {
          earlyTerminated = true;
          tournamentWinner = c;
          break;
        }
      }
    }
  }

  if (!earlyTerminated) {
    // BUG-31: Add alphabetical tiebreaker for deterministic winner when
    // wins and category rank are tied — prevents insertion-order dependence.
    const sorted = [...tournamentCandidates].sort((a, b) => {
      const winsA = winCounts.get(a.constraint) || 0;
      const winsB = winCounts.get(b.constraint) || 0;
      if (winsB !== winsA) return winsB - winsA;
      const catDiff = (CONSTRAINT_CATEGORY_RANK[b.category] || 0) - (CONSTRAINT_CATEGORY_RANK[a.category] || 0);
      if (catDiff !== 0) return catDiff;
      return a.constraint.localeCompare(b.constraint);
    });
    tournamentWinner = sorted[0];
  }

  // Task #1905 — hard dominant constraint guard.
  // Adversarially-flagged candidates CANNOT become dominant regardless of tournament
  // score. Rank 0 prevents them winning in normalizeAndDeduplicateCandidates, but we
  // add an explicit post-tournament guard in case any path re-promotes a flagged
  // candidate (e.g. sole-candidate collapse, override, or early-termination).
  if (tournamentWinner.adversarialSignal) {
    const _nonAdversarial = tournamentCandidates.filter(c => !c.adversarialSignal);
    if (_nonAdversarial.length > 0) {
      const _substitute = _nonAdversarial.sort(
        (a, b) =>
          (winCounts.get(b.constraint) || 0) - (winCounts.get(a.constraint) || 0) ||
          (CONSTRAINT_CATEGORY_RANK[b.category] || 0) - (CONSTRAINT_CATEGORY_RANK[a.category] || 0),
      )[0];
      console.warn(
        `[adversarial-firewall] Session ${sessionId}: Adversarial dominant blocked — ` +
        `substituting "${_substitute.constraint.slice(0, 60)}" for "${tournamentWinner.constraint.slice(0, 60)}"`,
      );
      await logSessionEvent(sessionId, "adversarial_dominant_blocked", {
        blockedCandidate: tournamentWinner.constraint.slice(0, 200),
        substituteCandidate: _substitute.constraint.slice(0, 200),
        reason: "ADVERSARIAL_SIGNAL_HARD_GUARD",
      });
      tournamentWinner = _substitute;
    } else {
      // Degenerate: every candidate is adversarially flagged. Proceed but log.
      console.warn(`[adversarial-firewall] Session ${sessionId}: All tournament candidates adversarially flagged — proceeding with caution`);
      await logSessionEvent(sessionId, "adversarial_dominant_forced", {
        candidate: tournamentWinner.constraint.slice(0, 200),
        reason: "ALL_CANDIDATES_ADVERSARIAL",
      });
    }
  }

  if (comparisonCounter.count > maxPairwiseComparisons) {
    console.error(`[CONSTRAINT-SELECTION] Session ${sessionId}: Total pairwise comparison count ${comparisonCounter.count} exceeded hard cap ${maxPairwiseComparisons} — hard fail`);
    await logSessionEvent(sessionId, "constraint_selection_comparison_cap_exceeded", {
      totalComparisons: comparisonCounter.count,
      maxAllowed: maxPairwiseComparisons,
    });
    const capFailReason = `HARD FAIL: pairwise comparison cap exceeded (${comparisonCounter.count} > ${maxPairwiseComparisons})`;
    const capFailSelection: ConstraintSelection = {
      candidates: allCandidatesForRecord,
      eliminations,
      dominant: "",
      selectionReason: capFailReason,
      discarded: [],
      tieBreakUsed,
      crossValidationPassed: false,
      reselectionTriggered: false,
      reselectionReason: null,
      originalDominant: null,
      newDominant: null,
      selectionTrace: buildHardFailTrace(mode, decisionState, capFailReason, effectiveRouteFamily),
    };
    return { constraintSelection: capFailSelection, confidenceAdjustment: confidenceLabelToScore("Low") };
  }

  const stabilityResult = await runStabilityTripleRun(phaseOutputs, userInput, decisionState, mode, adversarialInputAssessment);

  let confidenceAdjustment: number | null = null;
  if (!stabilityResult.passed) {
    if (mode === "strict") {
      console.error(`[CONSTRAINT-SELECTION] Session ${sessionId}: Stability instability detected in strict mode — hard fail (recompute delegated to orchestrator)`);
      await logSessionEvent(sessionId, "constraint_selection_stability_hard_fail", {
        stabilityResult,
      });
      const stabilityFailReason = `HARD FAIL: stability verification failed — pairwise elimination inconsistent across 3 runs`;
      const fallbackDominant = tournamentWinner?.constraint || (allCandidatesForRecord.length > 0 ? allCandidatesForRecord[0].constraint : "");
      console.warn(`[CONSTRAINT-SELECTION] Session ${sessionId}: Stability failed but using fallback dominant from tournament winner (${fallbackDominant.slice(0, 60)}...)`);
      const hardFailSelection: ConstraintSelection = {
        candidates: allCandidatesForRecord,
        eliminations,
        dominant: fallbackDominant,
        selectionReason: stabilityFailReason,
        discarded: [],
        tieBreakUsed,
        crossValidationPassed: false,
        reselectionTriggered: false,
        reselectionReason: null,
        originalDominant: null,
        newDominant: null,
        selectionTrace: buildHardFailTrace(mode, decisionState, stabilityFailReason, effectiveRouteFamily),
      };
      return { constraintSelection: hardFailSelection, confidenceAdjustment: confidenceLabelToScore("Low") };
    } else {
      confidenceAdjustment = confidenceLabelToScore("Low");
    }
  }

  const tieBreakRounds = eliminations.filter(e => e.winningCriterion === "tie_break").length;
  const ambiguityRatio = eliminations.length > 0 ? tieBreakRounds / eliminations.length : 0;
  const uniqueCategories = new Set(allCandidatesForRecord.map(c => c.category));
  const isAmbiguous = ambiguityRatio > 0.5 && allCandidatesForRecord.length >= 3;

  if (isAmbiguous && confidenceAdjustment === null) {
    confidenceAdjustment = confidenceLabelToScore("Low");
  }

  const discarded = allCandidatesForRecord
    .filter(c => c.constraint !== tournamentWinner.constraint)
    .map(c => c.constraint);

  const discardedClusters = buildDiscardedClusters(allCandidatesForRecord, tournamentWinner.constraint, clusters);

  const lastRound = eliminations[eliminations.length - 1];
  const selectionReason = lastRound
    ? `"${tournamentWinner.constraint}" (${tournamentWinner.category}) won via ${lastRound.winningCriterion}: ${lastRound.reason}`
    : `"${tournamentWinner.constraint}" (${tournamentWinner.category}) selected as dominant constraint`;

  const secondaryScores: ConstraintSecondaryScores = {
    nonAuthoritative: true,
    ambiguityRatio,
    tieBreakDepth: tieBreakRounds,
    categorySpread: uniqueCategories.size,
  };

  const selectionTrace: ConstraintSelectionTrace = {
    normalizedCandidates: tournamentCandidates,
    allComparisons: eliminations,
    eliminationSequence: eliminations.map(e => e.loser),
    finalDominant: tournamentWinner.constraint,
    selectionReason,
    collapseRisk,
    stabilityResult,
    routeAuthoritySource: effectiveRouteFamily != null ? effectiveRouteFamily : (decisionState.metadata?.routeProfile || null),
    selectionRunCount: 1,
    globalRecomputeCount: 0,
    strictOrFallbackMode: mode,
    protectedSystemOverrideFired: overrideFired,
    protectedSystemOverrideDetails: overrideDetails,
    discardedClusters,
  };

  const selection: ConstraintSelection = {
    candidates: allCandidatesForRecord,
    eliminations,
    dominant: tournamentWinner.constraint,
    selectionReason,
    discarded,
    tieBreakUsed,
    crossValidationPassed: stabilityResult.passed,
    reselectionTriggered: false,
    reselectionReason: null,
    originalDominant: null,
    newDominant: null,
    secondaryScores,
    selectionTrace,
  };

  await logSessionEvent(sessionId, "constraint_selection_completed", {
    candidateCount: allCandidatesForRecord.length,
    tournamentCandidates: tournamentCandidates.length,
    rounds: eliminations.length,
    dominant: tournamentWinner.constraint,
    category: tournamentWinner.category,
    crossValidationPassed: stabilityResult.passed,
    tieBreakUsed,
    isAmbiguous,
    ambiguityRatio,
    method: "pairwise_elimination_5criterion",
    protectedSystemOverrideFired: overrideFired,
    collapseRisk,
    stabilityRuns: stabilityResult.runs,
    mode,
  });

  const finalConfidenceAdjustment = collapseConfidenceCap !== null
    ? (confidenceAdjustment !== null ? Math.min(confidenceAdjustment, collapseConfidenceCap) : collapseConfidenceCap)
    : confidenceAdjustment;

  return { constraintSelection: selection, confidenceAdjustment: finalConfidenceAdjustment };
}

type PairwiseCache = Map<string, "A" | "B">;

function makePairwiseKey(constraintA: string, constraintB: string): string {
  return `${constraintA}|||${constraintB}`;
}

async function buildPairwiseCache(
  candidates: ConstraintSelectionCandidate[],
): Promise<PairwiseCache> {
  const cache: PairwiseCache = new Map();
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i];
      const b = candidates[j];
      const key = makePairwiseKey(a.constraint, b.constraint);
      if (a.category === b.category && a.constraint.toLowerCase() === b.constraint.toLowerCase()) {
        cache.set(key, "A");
        continue;
      }
      try {
        const comparison = await runStructuredPairwiseComparison(a.constraint, b.constraint);
        cache.set(key, comparison.winner);
      } catch (e) {
        console.warn("[constraint-selection] Pairwise cache build failed for pair:", e);
        const rankA = CONSTRAINT_CATEGORY_RANK[a.category] || 0;
        const rankB = CONSTRAINT_CATEGORY_RANK[b.category] || 0;
        cache.set(key, rankA >= rankB ? "A" : "B");
      }
    }
  }
  return cache;
}

async function runEliminationOnFixedCandidates(
  candidates: ConstraintSelectionCandidate[],
  pairwiseCache?: PairwiseCache,
): Promise<{ candidateSetKey: string; winner: string } | null> {
  if (candidates.length === 0) return null;

  const candidateSetKey = candidates.map(c => c.constraint).sort().join("|");

  if (candidates.length === 1) {
    return { candidateSetKey, winner: candidates[0].constraint };
  }

  const winCounts = new Map<string, number>();
  for (const c of candidates) {
    winCounts.set(c.constraint, 0);
  }

  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i];
      const b = candidates[j];

      if (a.category === b.category && a.constraint.toLowerCase() === b.constraint.toLowerCase()) {
        winCounts.set(a.constraint, (winCounts.get(a.constraint) || 0) + 1);
        continue;
      }

      const cachedWinner = pairwiseCache?.get(makePairwiseKey(a.constraint, b.constraint));
      if (cachedWinner !== undefined) {
        const winner = cachedWinner === "A" ? a : b;
        winCounts.set(winner.constraint, (winCounts.get(winner.constraint) || 0) + 1);
        continue;
      }

      try {
        const comparison = await runStructuredPairwiseComparison(a.constraint, b.constraint);
        const winner = comparison.winner === "A" ? a : b;
        winCounts.set(winner.constraint, (winCounts.get(winner.constraint) || 0) + 1);
      } catch (e) {
        console.warn("[constraint-selection] Round-robin comparison failed:", e);
        const rankA = CONSTRAINT_CATEGORY_RANK[a.category] || 0;
        const rankB = CONSTRAINT_CATEGORY_RANK[b.category] || 0;
        const winner = rankA >= rankB ? a : b;
        winCounts.set(winner.constraint, (winCounts.get(winner.constraint) || 0) + 1);
      }
    }
  }

  // BUG-31: When wins and category rank are equal, sort falls back to
  // insertion order (non-deterministic across JS engine versions). Add
  // alphabetical tiebreaker so the winner is stable across re-runs.
  const sorted = [...candidates].sort((a, b) => {
    const aWins = winCounts.get(a.constraint) || 0;
    const bWins = winCounts.get(b.constraint) || 0;
    if (bWins !== aWins) return bWins - aWins;
    const catDiff = (CONSTRAINT_CATEGORY_RANK[b.category] || 0) - (CONSTRAINT_CATEGORY_RANK[a.category] || 0);
    if (catDiff !== 0) return catDiff;
    return a.constraint.localeCompare(b.constraint);
  });

  return { candidateSetKey, winner: sorted[0].constraint };
}

async function prepareTournamentCandidates(
  phaseOutputs: Array<{ phaseId: string; output: string }>,
  userInput: string,
  decisionState: DecisionState,
  mode: SelectionStrictMode,
  adversarialInputAssessment?: AdversarialInputAssessment,
): Promise<ConstraintSelectionCandidate[] | null> {
  const extracted = await extractConstraintsFromPhaseOutputs(phaseOutputs, userInput, decisionState, adversarialInputAssessment);
  if (extracted.length === 0) return null;

  const { filtered: deterministicFiltered, unresolved } = filterNonConstraints(extracted);

  let modelRemovedSet = new Set<string>();
  if (unresolved.length > 0) {
    modelRemovedSet = await classifyNonConstraintsWithModel(unresolved);
  }

  let validCandidates = [
    ...deterministicFiltered,
    ...unresolved.filter(c => !modelRemovedSet.has(c.constraint)),
  ];
  validCandidates = validCandidates.filter(c => isValidConstraintCandidate(c));
  if (validCandidates.length === 0) return null;

  let classifiedCandidates = await classifyConstraintsWithModel(validCandidates.map(c => c.constraint), userInput);
  for (let i = 0; i < classifiedCandidates.length; i++) {
    const original = validCandidates.find(v => v.constraint === classifiedCandidates[i].constraint);
    if (original) {
      classifiedCandidates[i] = { ...classifiedCandidates[i], extractionSource: original.extractionSource, affectedSystem: original.affectedSystem, failureMode: original.failureMode, consequencePath: original.consequencePath };
    }
  }

  let { normalized, clusters, collapseRisk: rawCollapseRisk, hasUnclusteredCandidates } = normalizeAndDeduplicateCandidates(classifiedCandidates);

  if (hasUnclusteredCandidates && classifiedCandidates.length > 2) {
    const modelGroups = await modelAssistedSemanticGrouping(classifiedCandidates);
    if (modelGroups) {
      for (const [groupLabel, memberIndices] of modelGroups) {
        if (memberIndices.length > 1) {
          const clusterKey = `model_${groupLabel}`;
          const members = memberIndices.map(i => classifiedCandidates[i]).filter(Boolean);
          if (members.length > 1) {
            const existingCluster = findSemanticCluster(members[0].constraint);
            if (!existingCluster) {
              clusters.set(clusterKey, members);
              const best = members.reduce((a, b) =>
                EXTRACTION_SOURCE_PRIORITY_RANK[b.extractionSource] > EXTRACTION_SOURCE_PRIORITY_RANK[a.extractionSource] ? b : a
              );
              if (!normalized.find(n => n.constraint === best.constraint)) {
                normalized.push({ ...best, canonicalLabel: groupLabel, clusterId: clusterKey });
              }
              normalized = normalized.filter(n =>
                !members.some(m => m.constraint === n.constraint) || n.constraint === best.constraint
              );
            }
          }
        }
      }
      rawCollapseRisk = normalized.length <= 1 && classifiedCandidates.length > 2;
    }
  }

  const { candidates: postCollapseCandidates, collapsed } = handleCollapseRisk(normalized, classifiedCandidates, clusters, rawCollapseRisk, mode);
  if (collapsed && mode === "strict") return null;

  const sourcePriorityResolved = resolveSourcePriorityConflicts(postCollapseCandidates);
  const { overriddenCandidates } = await applyProtectedSystemOverride(sourcePriorityResolved, userInput);
  const tournamentReady = preFilterCandidates(overriddenCandidates);

  return tournamentReady.length > 0 ? tournamentReady : null;
}

async function runStabilityTripleRun(
  phaseOutputs: Array<{ phaseId: string; output: string }>,
  userInput: string,
  decisionState: DecisionState,
  mode: SelectionStrictMode,
  adversarialInputAssessment?: AdversarialInputAssessment,
): Promise<{ passed: boolean; candidateSetIdentical: boolean; winnerIdentical: boolean; runs: number }> {
  const runResults: Array<{ candidateSetKey: string; winner: string }> = [];

  const frozenCandidates = await prepareTournamentCandidates(phaseOutputs, userInput, decisionState, mode, adversarialInputAssessment);
  if (!frozenCandidates || frozenCandidates.length === 0) {
    return { passed: false, candidateSetIdentical: false, winnerIdentical: false, runs: 0 };
  }

  const pairwiseCache = await buildPairwiseCache(frozenCandidates);

  for (let run = 0; run < 3; run++) {
    const result = await runEliminationOnFixedCandidates(frozenCandidates, pairwiseCache);
    if (!result) {
      return { passed: false, candidateSetIdentical: false, winnerIdentical: false, runs: run + 1 };
    }
    runResults.push(result);
  }

  const candidateSetIdentical = runResults.every(r => r.candidateSetKey === runResults[0].candidateSetKey);
  const winnerIdentical = runResults.every(r => r.winner === runResults[0].winner);
  const passed = candidateSetIdentical && winnerIdentical;

  return { passed, candidateSetIdentical, winnerIdentical, runs: 3 };
}

function buildDiscardedClusters(
  allCandidates: ConstraintSelectionCandidate[],
  winnerConstraint: string,
  clusters: Map<string, ConstraintSelectionCandidate[]>,
): Array<{ canonicalLabel: string; synonyms: string[]; constraints: string[] }> {
  const result: Array<{ canonicalLabel: string; synonyms: string[]; constraints: string[] }> = [];

  for (const [label, members] of clusters) {
    const allDiscarded = members.every(m => m.constraint !== winnerConstraint);
    if (allDiscarded && members.length > 0) {
      const cluster = findSemanticCluster(members[0].constraint);
      result.push({
        canonicalLabel: label,
        synonyms: cluster?.synonyms || [],
        constraints: members.map(m => m.constraint),
      });
    }
  }

  for (const candidate of allCandidates) {
    if (candidate.constraint === winnerConstraint) continue;
    const inCluster = result.some(r => r.constraints.includes(candidate.constraint));
    if (!inCluster) {
      const cluster = findSemanticCluster(candidate.constraint);
      result.push({
        canonicalLabel: candidate.canonicalLabel || candidate.constraint.slice(0, 50),
        synonyms: cluster?.synonyms || [candidate.constraint],
        constraints: [candidate.constraint],
      });
    }
  }

  return result;
}

export async function runPsychBoundaryGate(
  sessionId: number,
  decisionState: DecisionState,
  psychPhaseOutputs: Array<{ phaseId: string; output: string }>,
  allPhaseOutputs: Array<{ phaseId: string; output: string }>,
  userInput: string,
  adversarialInputAssessment?: AdversarialInputAssessment,
): Promise<{ constraintSelection: ConstraintSelection; confidenceAdjustment: number | null } | null> {
  if (!decisionState.constraintSelection) return null;

  const currentRunCount = decisionState.constraintSelection.selectionTrace?.selectionRunCount || 1;
  if (currentRunCount >= MAX_PSYCH_SELECTION_RUNS) {
    await logSessionEvent(sessionId, "psych_boundary_gate_hard_fail", {
      result: "max_selection_runs_exceeded",
      currentRunCount,
      maxAllowed: MAX_PSYCH_SELECTION_RUNS,
    });
    throw new Error(`PSYCH_BOUNDARY_HARD_FAIL: Max psych selection runs (${MAX_PSYCH_SELECTION_RUNS}) exceeded — session must fail`);
  }

  const existingConstraintTexts = new Set(
    decisionState.constraintSelection.candidates.map(c => c.constraint.toLowerCase()),
  );

  const newConstraints: string[] = [];
  for (const { output } of psychPhaseOutputs) {
    const constraintPatterns = [
      /(?:GOVERNING CONSTRAINT|DOMINANT CONSTRAINT|NEW CONSTRAINT|MISSED CONSTRAINT)[:\s]*\n?\s*(.+?)(?:\n|$)/gi,
      /(?:CRITICAL|FUNDAMENTAL|UNDERLYING)\s+(?:CONSTRAINT|RISK|FACTOR)[:\s]*\n?\s*(.+?)(?:\n|$)/gi,
    ];

    for (const pattern of constraintPatterns) {
      let match;
      while ((match = pattern.exec(output)) !== null) {
        const candidate = match[1].trim();
        if (candidate.length > 10 && !existingConstraintTexts.has(candidate.toLowerCase())) {
          if (isGroundedInUserInput(candidate, userInput)) {
            newConstraints.push(candidate);
          }
        }
      }
    }
  }

  if (newConstraints.length === 0) {
    await logSessionEvent(sessionId, "psych_boundary_gate_passed", {
      result: "no_new_constraints",
      dominantConstraintUnchanged: decisionState.constraintSelection.dominant,
    });
    return null;
  }

  const newClassified = await classifyConstraintsWithModel(newConstraints, userInput, true);
  const currentDominantCategory = decisionState.constraintSelection.candidates.find(
    c => c.constraint === decisionState.constraintSelection!.dominant,
  )?.category || "structural";
  const currentRank = CONSTRAINT_CATEGORY_RANK[currentDominantCategory] || 0;

  const qualifyingNew = newClassified.filter(
    c => (CONSTRAINT_CATEGORY_RANK[c.category] || 0) >= currentRank,
  );

  if (qualifyingNew.length === 0) {
    await logSessionEvent(sessionId, "psych_boundary_gate_passed", {
      result: "new_constraints_lower_category",
      newConstraints: newConstraints.length,
      qualifyingNew: 0,
    });
    return null;
  }

  await logSessionEvent(sessionId, "psych_boundary_gate_reselection_triggered", {
    newConstraints: qualifyingNew.map(c => ({ constraint: c.constraint, category: c.category })),
    originalDominant: decisionState.constraintSelection.dominant,
    selectionRunCount: currentRunCount + 1,
  });

  const psychPhaseIds = new Set(psychPhaseOutputs.map(p => p.phaseId));
  const deduplicatedOutputs = [
    ...allPhaseOutputs.filter(p => !psychPhaseIds.has(p.phaseId)),
    ...psychPhaseOutputs,
  ];

  const expandedState: DecisionState = {
    ...decisionState,
    activeConstraints: [...decisionState.activeConstraints, ...qualifyingNew.map(c => c.constraint)],
  };

  const result = await runConstraintSelectionEngine(sessionId, expandedState, deduplicatedOutputs, userInput, undefined, adversarialInputAssessment);

  result.constraintSelection.reselectionTriggered = true;
  result.constraintSelection.reselectionReason = `Psych phases surfaced ${qualifyingNew.length} new constraint(s) at or above current dominant's category rank`;
  result.constraintSelection.originalDominant = decisionState.constraintSelection.dominant;
  result.constraintSelection.newDominant = result.constraintSelection.dominant;

  if (result.constraintSelection.selectionTrace) {
    result.constraintSelection.selectionTrace.selectionRunCount = currentRunCount + 1;
  }

  return result;
}

export function validateConstraintSelectionGate(
  decisionState: DecisionState,
  inevitableMode?: import("./inevitable-decision-mode").InevitableDecisionModeState,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!decisionState.constraintSelection) {
    errors.push("constraintSelection is null — selection engine must produce a valid artifact before synthesis");
    return { valid: false, errors };
  }

  const cs = decisionState.constraintSelection;

  const gateMode = inevitableMode ?? createInactiveMode();
  const minCandidates = getMinimumCandidateCount(gateMode);
  if (cs.candidates.length < minCandidates) {
    errors.push(`constraintSelection has ${cs.candidates.length} candidates — minimum ${minCandidates} required${gateMode.active ? " (inevitable decision — reduced minimum)" : " by extraction contract"}`);
  }

  if (cs.candidates.length > MAX_EXTRACTION_CANDIDATES) {
    errors.push(`constraintSelection has ${cs.candidates.length} candidates — maximum ${MAX_EXTRACTION_CANDIDATES} allowed by extraction contract`);
  }

  if (!cs.dominant || cs.dominant.trim().length === 0) {
    errors.push("constraintSelection must have a non-empty dominant constraint");
  }

  if (!cs.selectionReason || cs.selectionReason.trim().length === 0) {
    errors.push("constraintSelection must have a non-empty selectionReason");
  }

  if (cs.dominant && decisionState.dominantConstraint && cs.dominant !== decisionState.dominantConstraint) {
    errors.push(`constraintSelection.dominant does not match decisionState.dominantConstraint`);
  }

  if (cs.eliminations.length > 0) {
    const winCounts = new Map<string, number>();
    for (const elim of cs.eliminations) {
      winCounts.set(elim.winner, (winCounts.get(elim.winner) || 0) + 1);
    }
    if (cs.dominant) {
      const dominantWins = winCounts.get(cs.dominant) || 0;
      const maxWins = Math.max(...winCounts.values());
      if (dominantWins < maxWins) {
        errors.push(`constraintSelection.dominant "${cs.dominant}" has ${dominantWins} wins but highest win count is ${maxWins}`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export function validateDominantConstraintGrounding(
  decisionState: DecisionState,
  userInput: string,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!decisionState.dominantConstraint) {
    errors.push("No dominant constraint to validate grounding for");
    return { valid: false, errors };
  }

  if (!isGroundedInUserInput(decisionState.dominantConstraint, userInput)) {
    errors.push(`Dominant constraint "${decisionState.dominantConstraint.slice(0, 60)}" is not grounded in explicit user input — grounding failure always hard-fails`);
    return { valid: false, errors };
  }

  return { valid: true, errors };
}

export function buildDiscardList(constraintSelection: ConstraintSelection): {
  discardedLabels: string[];
  discardedSynonyms: string[];
  discardedTexts: string[];
} {
  const discardedLabels: string[] = [];
  const discardedSynonyms: string[] = [];
  const discardedTexts: string[] = [...constraintSelection.discarded];

  if (constraintSelection.selectionTrace) {
    for (const cluster of constraintSelection.selectionTrace.discardedClusters) {
      discardedLabels.push(cluster.canonicalLabel);
      discardedSynonyms.push(...cluster.synonyms);
      discardedTexts.push(...cluster.constraints);
    }
  }

  return { discardedLabels, discardedSynonyms, discardedTexts };
}

export function enforceSemanticDiscard(
  text: string,
  discardList: { discardedLabels: string[]; discardedSynonyms: string[]; discardedTexts: string[] },
): { clean: boolean; violations: string[] } {
  const violations: string[] = [];
  const lower = text.toLowerCase();

  for (const discardedText of discardList.discardedTexts) {
    if (lower.includes(discardedText.toLowerCase())) {
      violations.push(`Exact match of discarded constraint: "${discardedText.slice(0, 60)}"`);
    }
  }

  for (const label of discardList.discardedLabels) {
    if (lower.includes(label.toLowerCase().replace(/_/g, " "))) {
      violations.push(`Canonical label match: "${label}"`);
    }
  }

  for (const synonym of discardList.discardedSynonyms) {
    if (lower.includes(synonym.toLowerCase())) {
      violations.push(`Synonym/paraphrase match: "${synonym}"`);
    }
  }

  return { clean: violations.length === 0, violations };
}

function extractDominantKeywords(dominant: string): string[] {
  const stopWords = new Set(["the", "that", "this", "with", "from", "will", "have", "been", "would", "could", "should", "about", "into", "over", "more", "than", "your", "their", "they", "which", "when", "what", "make", "like", "also", "some", "very", "being", "does", "each", "other", "both"]);
  return dominant.toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(w => w.length > 3 && !stopWords.has(w));
}

function checkDominantExclusiveSourcing(text: string, dominant: string, discardedTexts: string[]): string[] {
  const violations: string[] = [];
  const keywords = extractDominantKeywords(dominant);
  const textLower = text.toLowerCase();

  if (keywords.length > 0) {
    const dominantPresent = keywords.some(kw => textLower.includes(kw));
    if (!dominantPresent && text.length > 20) {
      violations.push(`Text does not reference dominant constraint "${dominant.slice(0, 50)}" — must be sourced exclusively from dominant`);
    }
  }

  for (const discarded of discardedTexts) {
    const discardedKeywords = extractDominantKeywords(discarded);
    const dominantKeywordsSet = new Set(keywords);
    const nonOverlapping = discardedKeywords.filter(kw => !dominantKeywordsSet.has(kw) && kw.length > 4);
    for (const nonOverlap of nonOverlapping) {
      if (textLower.includes(nonOverlap)) {
        violations.push(`Text references discarded-exclusive keyword "${nonOverlap}" from constraint "${discarded.slice(0, 40)}"`);
        break;
      }
    }
  }

  return violations;
}

export function validateDecisionAlignment(
  decisionState: DecisionState,
  userInput: string,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!decisionState.constraintSelection || !decisionState.dominantConstraint) {
    return { valid: true, errors };
  }

  const discardList = buildDiscardList(decisionState.constraintSelection);
  const dominant = decisionState.dominantConstraint;

  if (decisionState.finalDecision) {
    const decisionCheck = enforceSemanticDiscard(decisionState.finalDecision, discardList);
    if (!decisionCheck.clean) {
      errors.push(`DECISION references discarded constraint: ${decisionCheck.violations.join("; ")}`);
    }
    const sourcingViolations = checkDominantExclusiveSourcing(decisionState.finalDecision, dominant, discardList.discardedTexts);
    for (const v of sourcingViolations) {
      errors.push(`DECISION sourcing violation: ${v}`);
    }
  }

  if (decisionState.why) {
    const whyCheck = enforceSemanticDiscard(decisionState.why, discardList);
    if (!whyCheck.clean) {
      errors.push(`WHY references discarded constraint: ${whyCheck.violations.join("; ")}`);
    }
    const sourcingViolations = checkDominantExclusiveSourcing(decisionState.why, dominant, discardList.discardedTexts);
    for (const v of sourcingViolations) {
      errors.push(`WHY sourcing violation: ${v}`);
    }
  }

  if (decisionState.primaryRisk) {
    const riskCheck = enforceSemanticDiscard(decisionState.primaryRisk, discardList);
    if (!riskCheck.clean) {
      errors.push(`PRIMARY RISK references discarded constraint: ${riskCheck.violations.join("; ")}`);
    }
    const sourcingViolations = checkDominantExclusiveSourcing(decisionState.primaryRisk, dominant, discardList.discardedTexts);
    for (const v of sourcingViolations) {
      errors.push(`PRIMARY RISK sourcing violation: ${v}`);
    }
  }

  return { valid: errors.length === 0, errors };
}

export async function runPreSynthesisEnforcementSequence(
  decisionState: DecisionState,
  userInput: string,
  inevitableMode?: import("./inevitable-decision-mode").InevitableDecisionModeState,
): Promise<{ passed: boolean; errors: string[]; discardContext: string | null }> {
  const errors: string[] = [];
  const { validateConstraintCandidateIntegrity, validatePairwiseSelectionIntegrity } = await import("./decision-validators");

  const integrityResult = validateConstraintCandidateIntegrity(decisionState, inevitableMode);
  if (!integrityResult.valid) {
    errors.push(...integrityResult.errors.map(e => `[candidate-integrity] ${e}`));
    return { passed: false, errors, discardContext: null };
  }

  if (decisionState.dominantConstraint) {
    const groundingResult = validateDominantConstraintGrounding(decisionState, userInput);
    if (!groundingResult.valid) {
      errors.push(...groundingResult.errors.map(e => `[grounding-hard-fail] ${e}`));
      return { passed: false, errors, discardContext: null };
    }
  }

  const pairwiseResult = validatePairwiseSelectionIntegrity(decisionState);
  if (!pairwiseResult.valid) {
    errors.push(...pairwiseResult.errors.map(e => `[pairwise-integrity] ${e}`));
    return { passed: false, errors, discardContext: null };
  }

  if (decisionState.constraintSelection?.selectionTrace?.protectedSystemOverrideFired) {
    const cs = decisionState.constraintSelection;
    const dominant = cs.dominant;
    if (dominant && isOverrideTargetConstraint(dominant)) {
      const protectedCandidates = cs.candidates.filter(c => isFullProtectedSystemConstraint(c.constraint));
      if (protectedCandidates.length > 0) {
        errors.push(`[protected-system-override] Dominant constraint is an override target ("${dominant.slice(0, 50)}") but protected-system override was fired — dominant should be a protected constraint`);
        return { passed: false, errors, discardContext: null };
      }
    }
  }

  let discardContext: string | null = null;
  if (decisionState.constraintSelection) {
    discardContext = buildPreSynthesisDiscardContext(decisionState.constraintSelection);
  }

  return { passed: true, errors: [], discardContext };
}

export function buildPreSynthesisDiscardContext(
  constraintSelection: ConstraintSelection,
): string | null {
  if (!constraintSelection.discarded || constraintSelection.discarded.length === 0) return null;

  const discardList = buildDiscardList(constraintSelection);
  if (discardList.discardedTexts.length === 0) return null;

  const lines = [
    `[CONSTRAINT DISCARD ENFORCEMENT — PRE-SYNTHESIS]`,
    `The following constraints were eliminated during dominant constraint selection and MUST NOT appear in any form in the synthesized output:`,
  ];

  for (const text of discardList.discardedTexts) {
    lines.push(`  - DISCARDED: "${text.slice(0, 100)}"`);
  }
  for (const label of discardList.discardedLabels) {
    lines.push(`  - DISCARDED LABEL: "${label}"`);
  }
  for (const synonym of discardList.discardedSynonyms) {
    lines.push(`  - DISCARDED SYNONYM: "${synonym}"`);
  }

  lines.push(`DOMINANT CONSTRAINT: "${constraintSelection.dominant}"`);
  lines.push(`All reasoning, risk, and decision content MUST be anchored exclusively to the dominant constraint.`);

  return lines.join("\n");
}

export { isGroundedInUserInput };

// ── Test-only exports (prefixed with _test to signal internal use) ────────────
// These are pure helpers not needed at runtime outside this module; exported
// only so unit tests can exercise the adversarial-firewall logic without having
// to drive the full CSE pipeline.
// Test-only. Do not import in production code.
export {
  normalizeAndDeduplicateCandidates as _testNormalizeAndDeduplicateCandidates,
  buildCandidate as _testBuildCandidate,
  expandProxyConstraint as _testExpandProxyConstraint,
  PROXY_EXPANSION_MAP as _testProxyExpansionMap,
};
