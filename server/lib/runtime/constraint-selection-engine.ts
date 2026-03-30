import { callModel } from "./providers";
import { logSessionEvent } from "./audit-logger";
import {
  type ConstraintCategory,
  type ConstraintSelectionCandidate,
  type ConstraintEliminationRound,
  type ConstraintSelection,
  type ConstraintSecondaryScores,
  type DecisionState,
  CONSTRAINT_CATEGORY_RANK,
  confidenceLabelToScore,
} from "./decision-state";

interface ClassificationModelEntry {
  constraint: string;
  category: string;
}

const MAX_TOURNAMENT_CANDIDATES = 5;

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

const PAIRWISE_PROMPT = `You are a constraint comparator making a forced binary choice. You will be given two constraints from a decision analysis.

Question: Which constraint, if violated, produces more immediate and irreversible downside?

Rules:
- You MUST pick exactly ONE winner. No ties. No "both are important." No hedging.
- State the winner and give ONE sentence explaining why.
- Focus on: immediacy of harm, irreversibility of consequences, and breadth of impact.

Return ONLY valid JSON:
{"winner": "A" or "B", "reason": "one sentence explanation"}`;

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

async function classifyConstraintsWithModel(
  constraints: string[],
): Promise<ConstraintSelectionCandidate[]> {
  try {
    const result = await callModel({
      provider: "openai",
      model: "gpt-4.1-mini",
      messages: [
        { role: "system", content: CLASSIFICATION_PROMPT },
        { role: "user", content: `Constraints to classify:\n${constraints.map((c, i) => `${i + 1}. ${c}`).join("\n")}` },
      ],
      maxTokens: 800,
      skipInspection: true,
    });

    let parsed: ClassificationModelEntry[];
    try {
      const rawParsed: unknown = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
      if (!Array.isArray(rawParsed)) {
        return constraints.map(c => ({
          constraint: c,
          category: classifyConstraintLocally(c),
          source: "extracted" as const,
        }));
      }
      parsed = rawParsed as ClassificationModelEntry[];
    } catch {
      return constraints.map(c => ({
        constraint: c,
        category: classifyConstraintLocally(c),
        source: "extracted" as const,
      }));
    }

    const validCategories: ConstraintCategory[] = ["survival", "dependency", "time", "irreversibility", "structural", "opportunity"];
    return constraints.map(c => {
      const match = parsed.find((p: ClassificationModelEntry) => p.constraint === c);
      const modelCategory = match?.category?.toLowerCase() as ConstraintCategory | undefined;
      const category: ConstraintCategory = modelCategory && validCategories.includes(modelCategory) ? modelCategory : classifyConstraintLocally(c);
      return { constraint: c, category, source: "extracted" as const };
    });
  } catch {
    return constraints.map(c => ({
      constraint: c,
      category: classifyConstraintLocally(c),
      source: "extracted" as const,
    }));
  }
}

function preFilterCandidates(candidates: ConstraintSelectionCandidate[]): ConstraintSelectionCandidate[] {
  if (candidates.length <= MAX_TOURNAMENT_CANDIDATES) return candidates;

  const sorted = [...candidates].sort((a, b) => {
    return (CONSTRAINT_CATEGORY_RANK[b.category] || 0) - (CONSTRAINT_CATEGORY_RANK[a.category] || 0);
  });

  return sorted.slice(0, MAX_TOURNAMENT_CANDIDATES);
}

async function runPairwiseComparison(
  constraintA: string,
  constraintB: string,
): Promise<{ winner: "A" | "B"; reason: string }> {
  const result = await callModel({
    provider: "openai",
    model: "gpt-4.1-mini",
    messages: [
      { role: "system", content: PAIRWISE_PROMPT },
      { role: "user", content: `Constraint A: ${constraintA}\n\nConstraint B: ${constraintB}` },
    ],
    maxTokens: 200,
    skipInspection: true,
  });

  try {
    const parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
    if (parsed.winner !== "A" && parsed.winner !== "B") {
      throw new Error("Invalid winner value — triggering tie-break");
    }
    const reason = typeof parsed.reason === "string" ? parsed.reason : "Model did not provide a reason";
    return { winner: parsed.winner, reason };
  } catch {
    throw new Error("Pairwise comparison parse failed — tie-break required");
  }
}

const TIE_BREAK_CRITERIA = [
  "non-recoverable dependency",
  "affects others",
  "shorter time-to-impact",
  "irreversible downside",
  "financial survival",
  "removes most options",
];

function constraintMatchesCriterion(constraint: string, criterion: string): boolean {
  const lower = constraint.toLowerCase();
  switch (criterion) {
    case "non-recoverable dependency":
      return /\b(child\s*develop|developmental|formative|school\s*age|behavioral\s*issue|parental\s*(?:attention|involvement|presence)|growing\s*up|adolescen|critical\s*(?:age|stage|window|period|years?)|one[- ]?time\s*window|irreversibl.*(?:child|kid|son|daughter|depend)|non[- ]?recover.*(?:child|kid|depend))/i.test(lower);
    case "affects others":
      return /\b(famil|child|depend|partner|spouse|people|others|team|employee|stakeholder|responsibilit)/i.test(lower);
    case "shorter time-to-impact":
      return /\b(immedia|urgent|days?|weeks?|months?\s+left|runway|deadline|expir|now|ticking)/i.test(lower);
    case "irreversible downside":
      return /\b(irreversibl|permanent|one[- ]way|can'?t\s+(undo|reverse|go\s+back)|forfeit|burn.*bridge|non[- ]?recover)/i.test(lower);
    case "financial survival":
      return /\b(surviv|bankrupt|insolvent|ruin|lose\s+everything|debt|default|foreclos|savings|income\s+loss)/i.test(lower);
    case "removes most options":
      return /\b(lock.*in|eliminat|foreclose|restrict|narrow|non[- ]?compete|no\s+other|only\s+option|close.*door)/i.test(lower);
    default:
      return false;
  }
}

function isDevelopmentalDependency(constraint: string): boolean {
  return /\b(child|kid|son|daughter|adolescen|school|behavioral|parental|develop|formative|growing\s*up|critical\s*(?:age|stage|window|period|years?))/i.test(constraint);
}

function isFinancialDependency(constraint: string): boolean {
  return /\b(income|salary|financial|savings|mortgage|tuition|breadwinner|earner|expense|money|budget|debt|loan|rent|cost)/i.test(constraint);
}

function applyIntraCategoryComparison(
  a: ConstraintSelectionCandidate,
  b: ConstraintSelectionCandidate,
): { winner: ConstraintSelectionCandidate; reason: string } | null {
  if (a.category !== b.category) return null;

  if (a.category === "dependency") {
    const aIsDev = isDevelopmentalDependency(a.constraint);
    const bIsDev = isDevelopmentalDependency(b.constraint);
    const aIsFin = isFinancialDependency(a.constraint);
    const bIsFin = isFinancialDependency(b.constraint);

    if (aIsDev && !bIsDev && bIsFin) {
      return {
        winner: a,
        reason: `Intra-category: developmental dependency outranks financial dependency — developmental windows are irreversible, financial risk is recoverable`,
      };
    }
    if (bIsDev && !aIsDev && aIsFin) {
      return {
        winner: b,
        reason: `Intra-category: developmental dependency outranks financial dependency — developmental windows are irreversible, financial risk is recoverable`,
      };
    }
  }

  return null;
}

function applyTieBreak(
  a: ConstraintSelectionCandidate,
  b: ConstraintSelectionCandidate,
): { winner: ConstraintSelectionCandidate; reason: string } {
  const intraCategoryResult = applyIntraCategoryComparison(a, b);
  if (intraCategoryResult) return intraCategoryResult;

  for (const criterion of TIE_BREAK_CRITERIA) {
    const aMatches = constraintMatchesCriterion(a.constraint, criterion);
    const bMatches = constraintMatchesCriterion(b.constraint, criterion);

    if (aMatches && !bMatches) {
      return {
        winner: a,
        reason: `Tie-break by "${criterion}": "${a.constraint.slice(0, 50)}" matches criterion, opponent does not`,
      };
    }
    if (bMatches && !aMatches) {
      return {
        winner: b,
        reason: `Tie-break by "${criterion}": "${b.constraint.slice(0, 50)}" matches criterion, opponent does not`,
      };
    }
  }

  const rankA = CONSTRAINT_CATEGORY_RANK[a.category] || 0;
  const rankB = CONSTRAINT_CATEGORY_RANK[b.category] || 0;

  if (rankA !== rankB) {
    const winner = rankA > rankB ? a : b;
    return {
      winner,
      reason: `Tie-break fallback by category rank: ${winner.category} (rank ${CONSTRAINT_CATEGORY_RANK[winner.category]}) outranks opponent`,
    };
  }

  return {
    winner: a,
    reason: `Tie-break exhausted — all criteria equal, first candidate selected by position`,
  };
}

function assessAmbiguity(eliminations: ConstraintEliminationRound[]): boolean {
  if (eliminations.length === 0) return false;

  const weakReasons = eliminations.filter(e => {
    const lower = e.reason.toLowerCase();
    return lower.includes("marginal") || lower.includes("slight") || lower.includes("close")
      || lower.includes("difficult to differentiate") || lower.includes("comparable")
      || lower.includes("default") || lower.includes("parse failed");
  });

  return weakReasons.length >= Math.ceil(eliminations.length / 2);
}

export async function extractConstraintsFromPhaseOutputs(
  phaseOutputs: Array<{ phaseId: string; output: string }>,
): Promise<string[]> {
  const constraints: Set<string> = new Set();

  for (const { output } of phaseOutputs) {
    const constraintListMatch = output.match(/(?:ACTIVE CONSTRAINTS|CONSTRAINTS|DOMINANT CONSTRAINT|KEY CONSTRAINTS|GOVERNING CONSTRAINTS)[:\s]*\n((?:\s*[-•\d.]+\s+[^\n]+\n?)+)/i);
    if (constraintListMatch) {
      const items = constraintListMatch[1]
        .split("\n")
        .map(l => l.replace(/^\s*[-•\d.]+\s+/, "").trim())
        .filter(l => l.length > 10);
      items.forEach(i => constraints.add(i));
    }

    const dominantMatch = output.match(/DOMINANT CONSTRAINT[:\s]*\n?\s*(.+?)(?:\n|$)/i);
    if (dominantMatch && dominantMatch[1].trim().length > 10) {
      constraints.add(dominantMatch[1].trim());
    }

    const riskPatterns = [
      /PRIMARY RISK[:\s]*\n?\s*(.+?)(?:\n|$)/i,
      /PRIMARY FAILURE CONDITION[:\s]*\n?\s*(.+?)(?:\n|$)/i,
      /SINGLE POINT OF FAILURE[:\s]*\n?\s*(.+?)(?:\n|$)/i,
    ];
    for (const pattern of riskPatterns) {
      const match = output.match(pattern);
      if (match && match[1].trim().length > 10) {
        constraints.add(match[1].trim());
      }
    }
  }

  if (constraints.size === 0) {
    for (const { output } of phaseOutputs) {
      const sentences = output.match(/[^.!?\n]+(?:risk|constraint|limit|threat|danger|loss|failure|bankrupt|irreversib|depend|obligat)[^.!?\n]*[.!?]/gi);
      if (sentences) {
        for (const s of sentences.slice(0, 3)) {
          const cleaned = s.trim();
          if (cleaned.length > 15 && cleaned.length < 300) {
            constraints.add(cleaned);
          }
        }
      }
    }
  }

  return Array.from(constraints);
}

export async function runConstraintSelectionEngine(
  sessionId: number,
  decisionState: DecisionState,
  phaseOutputs: Array<{ phaseId: string; output: string }>,
  userInput: string,
): Promise<{ constraintSelection: ConstraintSelection; confidenceAdjustment: number | null }> {
  const rawConstraints = await extractConstraintsFromPhaseOutputs(phaseOutputs);

  if (decisionState.activeConstraints.length > 0) {
    for (const ac of decisionState.activeConstraints) {
      if (ac.length > 10 && !rawConstraints.includes(ac)) {
        rawConstraints.push(ac);
      }
    }
  }

  if (decisionState.dominantConstraint && !rawConstraints.includes(decisionState.dominantConstraint)) {
    rawConstraints.push(decisionState.dominantConstraint);
  }

  if (rawConstraints.length === 0) {
    const fallbackConstraint = "General decision uncertainty — no explicit constraints identified";
    const fallbackCandidate: ConstraintSelectionCandidate = {
      constraint: fallbackConstraint,
      category: "opportunity",
      source: "extracted",
    };
    const emptySelection: ConstraintSelection = {
      candidates: [fallbackCandidate],
      eliminations: [],
      dominant: fallbackConstraint,
      selectionReason: "No explicit constraints extracted — weak fallback dominant assigned with Low confidence",
      discarded: [],
      tieBreakUsed: false,
      crossValidationPassed: true,
      reselectionTriggered: false,
      reselectionReason: null,
      originalDominant: null,
      newDominant: null,
    };
    return { constraintSelection: emptySelection, confidenceAdjustment: confidenceLabelToScore("Low") };
  }

  let candidates = await classifyConstraintsWithModel(rawConstraints);
  const allCandidates = [...candidates];

  candidates = preFilterCandidates(candidates);

  if (candidates.length === 1) {
    const sole = candidates[0];
    const isWeakCategory = sole.category === "opportunity" || sole.category === "structural";
    const isShortConstraint = sole.constraint.length < 40;
    const isWeakSoleCandidate = isWeakCategory || isShortConstraint;
    const soleConfidenceAdjustment = isWeakSoleCandidate ? confidenceLabelToScore("Low") : null;

    const selection: ConstraintSelection = {
      candidates: allCandidates,
      eliminations: [],
      dominant: sole.constraint,
      selectionReason: isWeakSoleCandidate
        ? `Sole candidate — "${sole.constraint}" (${sole.category}) is dominant by default — weak dominance, Low confidence`
        : `Sole candidate — "${sole.constraint}" (${sole.category}) is dominant by default`,
      discarded: [],
      tieBreakUsed: false,
      crossValidationPassed: true,
      reselectionTriggered: false,
      reselectionReason: null,
      originalDominant: null,
      newDominant: null,
    };

    await logSessionEvent(sessionId, "constraint_selection_completed", {
      candidateCount: 1,
      dominant: sole.constraint,
      category: sole.category,
      method: "sole_candidate",
      weakDominance: isWeakSoleCandidate,
    });

    return { constraintSelection: selection, confidenceAdjustment: soleConfidenceAdjustment };
  }

  const eliminations: ConstraintEliminationRound[] = [];
  let tieBreakUsed = false;
  let remaining = [...candidates];
  let lastRoundAConstraint = "";
  let lastRoundBConstraint = "";

  for (let round = 1; remaining.length > 1; round++) {
    const a = remaining[0];
    const b = remaining[1];
    lastRoundAConstraint = a.constraint;
    lastRoundBConstraint = b.constraint;

    if (a.category === "opportunity" && b.category !== "opportunity") {
      eliminations.push({
        round,
        winner: b.constraint,
        loser: a.constraint,
        reason: `Opportunity constraint always loses against non-opportunity (${b.category}) — hard priority rule`,
      });
      remaining = [b, ...remaining.slice(2)];
      continue;
    }
    if (b.category === "opportunity" && a.category !== "opportunity") {
      eliminations.push({
        round,
        winner: a.constraint,
        loser: b.constraint,
        reason: `Opportunity constraint always loses against non-opportunity (${a.category}) — hard priority rule`,
      });
      remaining = [a, ...remaining.slice(2)];
      continue;
    }

    try {
      const comparison = await runPairwiseComparison(a.constraint, b.constraint);
      let winner = comparison.winner === "A" ? a : b;
      let loser = comparison.winner === "A" ? b : a;
      let reason = comparison.reason;

      const intraCatOverride = applyIntraCategoryComparison(a, b);
      if (intraCatOverride && intraCatOverride.winner !== winner) {
        winner = intraCatOverride.winner;
        loser = intraCatOverride.winner === a ? b : a;
        reason = `${intraCatOverride.reason} (overrode model choice)`;
      }

      eliminations.push({
        round,
        winner: winner.constraint,
        loser: loser.constraint,
        reason,
      });

      remaining = [winner, ...remaining.slice(2)];
    } catch {
      const tieResult = applyTieBreak(a, b);
      tieBreakUsed = true;
      const loser = tieResult.winner === a ? b : a;

      eliminations.push({
        round,
        winner: tieResult.winner.constraint,
        loser: loser.constraint,
        reason: `Tie-break applied: ${tieResult.reason}`,
      });

      remaining = [tieResult.winner, ...remaining.slice(2)];
    }
  }

  const tournamentWinner = remaining[0];
  const runnerUp = eliminations.length > 0
    ? candidates.find(c => c.constraint === eliminations[eliminations.length - 1].loser) || null
    : null;

  let crossValidationPassed = true;
  if (runnerUp) {
    const winnerWasA = lastRoundAConstraint === tournamentWinner.constraint;

    try {
      const cvA = winnerWasA ? runnerUp.constraint : tournamentWinner.constraint;
      const cvB = winnerWasA ? tournamentWinner.constraint : runnerUp.constraint;
      const reversed = await runPairwiseComparison(cvA, cvB);

      const reversedWinner = reversed.winner === "A" ? cvA : cvB;
      if (reversedWinner !== tournamentWinner.constraint) {
        crossValidationPassed = false;
        console.warn(`[CONSTRAINT-SELECTION] Session ${sessionId}: Cross-validation FAILED — winner flipped on reversal. Accepting original winner with Low confidence.`);

        await logSessionEvent(sessionId, "constraint_selection_cross_validation_failed", {
          originalWinner: tournamentWinner.constraint,
          runnerUp: runnerUp.constraint,
          originalOrder: { A: lastRoundAConstraint.slice(0, 50), B: lastRoundBConstraint.slice(0, 50) },
          reversedOrder: { A: cvA.slice(0, 50), B: cvB.slice(0, 50) },
          reversedResult: "flipped",
        });
      }
    } catch {
      crossValidationPassed = false;
      console.warn(`[CONSTRAINT-SELECTION] Session ${sessionId}: Cross-validation comparison failed — marking as failed (low confidence)`);
    }
  }

  const isAmbiguous = assessAmbiguity(eliminations);

  const tieBreakRounds = eliminations.filter(e => e.reason.startsWith("Tie-break")).length;
  const ambiguityRatio = eliminations.length > 0 ? tieBreakRounds / eliminations.length : 0;
  const uniqueCategories = new Set(allCandidates.map(c => c.category));
  const noClearDominance = isAmbiguous && ambiguityRatio > 0.5 && allCandidates.length >= 3;

  let confidenceAdjustment: number | null = null;
  if (!crossValidationPassed || isAmbiguous || noClearDominance) {
    confidenceAdjustment = confidenceLabelToScore("Low");
  }

  const discarded = allCandidates
    .filter(c => c.constraint !== tournamentWinner.constraint)
    .map(c => c.constraint);

  const lastRound = eliminations[eliminations.length - 1];
  const selectionReason = lastRound
    ? `"${tournamentWinner.constraint}" (${tournamentWinner.category}) won the elimination tournament: ${lastRound.reason}`
    : `"${tournamentWinner.constraint}" (${tournamentWinner.category}) selected as dominant constraint`;

  const secondaryScores: ConstraintSecondaryScores = {
    nonAuthoritative: true,
    ambiguityRatio,
    tieBreakDepth: tieBreakRounds,
    categorySpread: uniqueCategories.size,
  };

  const selection: ConstraintSelection = {
    candidates: allCandidates,
    eliminations,
    dominant: tournamentWinner.constraint,
    selectionReason,
    discarded,
    tieBreakUsed,
    crossValidationPassed,
    reselectionTriggered: false,
    reselectionReason: null,
    originalDominant: null,
    newDominant: null,
    secondaryScores,
  };

  await logSessionEvent(sessionId, "constraint_selection_completed", {
    candidateCount: allCandidates.length,
    tournamentCandidates: candidates.length,
    rounds: eliminations.length,
    dominant: tournamentWinner.constraint,
    category: tournamentWinner.category,
    crossValidationPassed,
    tieBreakUsed,
    isAmbiguous,
    noClearDominance,
    ambiguityRatio,
    method: "pairwise_elimination",
  });

  return { constraintSelection: selection, confidenceAdjustment };
}

export async function runPsychBoundaryGate(
  sessionId: number,
  decisionState: DecisionState,
  psychPhaseOutputs: Array<{ phaseId: string; output: string }>,
  allPhaseOutputs: Array<{ phaseId: string; output: string }>,
  userInput: string,
): Promise<{ constraintSelection: ConstraintSelection; confidenceAdjustment: number | null } | null> {
  if (!decisionState.constraintSelection) return null;
  if (decisionState.constraintSelection.reselectionTriggered) return null;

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
          const candidateWords = candidate.split(/\s+/).filter(w => w.length > 4);
          const inputLower = userInput.toLowerCase();
          const matchingWords = candidateWords.filter(w => inputLower.includes(w.toLowerCase()));
          const groundingRatio = candidateWords.length > 0 ? matchingWords.length / candidateWords.length : 0;
          if (groundingRatio >= 0.3 && matchingWords.length >= 2) {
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

  const newClassified = await classifyConstraintsWithModel(newConstraints);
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

  const result = await runConstraintSelectionEngine(sessionId, expandedState, deduplicatedOutputs, userInput);

  result.constraintSelection.reselectionTriggered = true;
  result.constraintSelection.reselectionReason = `Psych phases surfaced ${qualifyingNew.length} new constraint(s) at or above current dominant's category rank`;
  result.constraintSelection.originalDominant = decisionState.constraintSelection.dominant;
  result.constraintSelection.newDominant = result.constraintSelection.dominant;

  return result;
}

export function validateConstraintSelectionGate(
  decisionState: DecisionState,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!decisionState.constraintSelection) {
    errors.push("constraintSelection is null — selection engine must produce a valid artifact before synthesis");
    return { valid: false, errors };
  }

  const cs = decisionState.constraintSelection;

  if (cs.candidates.length < 1) {
    errors.push("constraintSelection must have at least 1 candidate");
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
    const lastRound = cs.eliminations[cs.eliminations.length - 1];
    if (lastRound.winner !== cs.dominant) {
      errors.push(`constraintSelection.dominant does not match last elimination round winner`);
    }
  }

  return { valid: errors.length === 0, errors };
}
