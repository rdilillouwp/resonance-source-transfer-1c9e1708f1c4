/**
 * Task #2368 — PAR Prompt Obligation Model: Prompt Obligation Extractor
 *
 * Deterministic extraction of reasoning obligations from a user's personal advisory
 * prompt. Builds a structured AdvisoryPromptObligations object that is injected into
 * the synthesis prompt before any LLM call runs, and validated against the output
 * after synthesis.
 *
 * Extraction is regex-first; no LLM calls. Falls back gracefully to an empty
 * obligation set (no obligations injected) so the normal synthesis path is
 * never blocked by a missing obligation object.
 */

export interface AdvisoryMaterialFact {
  id: string;
  kind: "money" | "duration" | "age" | "relationship" | "event" | "quoted_explanation" | "goal" | "constraint";
  text: string;
  critical: boolean;
}

export type AdvisoryReasoningOperation =
  | "calculation"
  | "scenario_analysis"
  | "causal_analysis"
  | "tradeoff_analysis"
  | "comparison"
  | "relationship_state_analysis"
  | "accountability_analysis"
  | "decision_boundary"
  | "risk_analysis"
  | "action_plan"
  | "uncertainty_analysis";

export interface AdvisoryPromptObligations {
  primaryQuestion: string;
  materialFacts: AdvisoryMaterialFact[];
  reasoningOperations: AdvisoryReasoningOperation[];
  requiredDistinctions: string[];
  requiredCalculations: string[];
  missingInformationToAcknowledge: string[];
}

// ─── Extraction patterns ───────────────────────────────────────────────────────

const MONEY_RX = /\$[\d,]+(?:\.\d+)?[kmb]?\b|\b[\d,]+(?:\.\d+)?[km]?\s*(?:thousand|million|billion)?\s*(?:dollars?|USD)\b|\b[\d,]+[km]\s*(?:salary|savings?|income)\b/gi;

const DURATION_RX = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\s+(?:years?|months?|weeks?|days?)\b|\ba\s+year\b|\bone\s+year\b/gi;

const BETRAYAL_RX = /\b(betrayed?|betrayal|forgiv|forgave|broke?\s+(?:my|our|the)?\s*trust|cheated?|affair|infidelity|lied?\s+to\s+me|kept\s+(?:this|it|that|a\s+secret)\s+from\s+me|didn['']t\s+tell\s+me|never\s+told\s+me|apologiz|breach\s+of\s+trust|secret\s+from\s+me|didn['']t\s+realize\s+i\s+was)\b/i;

const BINARY_CHOICE_RX = /\bshould\s+I\s+(?:\w+\s+){0,4}or\b|\bstay\s+or\s+leave\b|\bleave\s+or\s+stay\b|\bquit\s+or\b|\baccept\s+or\b|\bgo\s+or\s+(?:not|stay)\b|\bdo\s+(?:this|it)\s+or\s+(?:not|don['']t)\b/i;

// ─── Fact extractors ───────────────────────────────────────────────────────────

function extractMoney(userInput: string): AdvisoryMaterialFact[] {
  const facts: AdvisoryMaterialFact[] = [];
  const matches = Array.from(userInput.matchAll(MONEY_RX));
  const seen = new Set<string>();
  for (const m of matches) {
    const text = m[0].trim();
    if (!seen.has(text)) {
      seen.add(text);
      facts.push({ id: `money_${facts.length}`, kind: "money", text, critical: true });
    }
  }
  return facts;
}

function extractDurations(userInput: string): AdvisoryMaterialFact[] {
  const facts: AdvisoryMaterialFact[] = [];
  const matches = Array.from(userInput.matchAll(DURATION_RX));
  const seen = new Set<string>();
  for (const m of matches) {
    const text = m[0].trim();
    if (!seen.has(text)) {
      seen.add(text);
      facts.push({ id: `duration_${facts.length}`, kind: "duration", text, critical: true });
    }
  }
  return facts;
}

function extractAge(userInput: string): AdvisoryMaterialFact[] {
  const ageMatch = userInput.match(/\bI(?:'m| am| was)\s+(\d{2})\b/i);
  if (ageMatch) {
    return [{ id: "age_0", kind: "age", text: `age ${ageMatch[1]}`, critical: false }];
  }
  return [];
}

// ─── Main extractor ────────────────────────────────────────────────────────────

/**
 * Deterministic obligation extraction from a user's personal advisory prompt.
 *
 * @param userInput - The raw user prompt text.
 * @param domain    - The detected domain subtype string (accepts PersonalAdvisoryDomainSubtype values).
 *                    Typed as `string` to avoid a circular import with final-answer-synthesizer.ts.
 */
export function extractAdvisoryPromptObligations(
  userInput: string,
  domain: string,
): AdvisoryPromptObligations {
  if (!userInput || userInput.trim().length < 10) {
    return {
      primaryQuestion: "",
      materialFacts: [],
      reasoningOperations: [],
      requiredDistinctions: [],
      requiredCalculations: [],
      missingInformationToAcknowledge: [],
    };
  }

  const materialFacts: AdvisoryMaterialFact[] = [];
  const ops = new Set<AdvisoryReasoningOperation>();
  const requiredDistinctions: string[] = [];
  const requiredCalculations: string[] = [];
  const missingInformationToAcknowledge: string[] = [];

  const moneyFacts = extractMoney(userInput);
  const durationFacts = extractDurations(userInput);
  const ageFacts = extractAge(userInput);
  materialFacts.push(...moneyFacts, ...durationFacts, ...ageFacts);

  // Rule 1: Money + duration present → arithmetic obligation
  if (moneyFacts.length > 0 && durationFacts.length > 0) {
    ops.add("calculation");
    ops.add("scenario_analysis");
    ops.add("risk_analysis");
    ops.add("decision_boundary");
    const moneyText = moneyFacts.map(f => f.text).join(", ");
    const durationText = durationFacts.map(f => f.text).join(", ");
    requiredCalculations.push(
      `Perform at least one explicit arithmetic scenario using the supplied amount (${moneyText}) and duration (${durationText}) — e.g. "at $X annual spend, $Y remains after N months"`,
    );
    missingInformationToAcknowledge.push(
      "Variables unknown without user providing them: monthly expenses, fixed obligations, health insurance costs, tax obligations, re-entry timeline/probability — name these explicitly as gaps rather than assuming defaults",
    );
    if (domain === "career_financial") {
      requiredCalculations.push(
        "State a conditional go/no-go threshold derived from the calculation (e.g. 'if monthly burn exceeds $X, the math does not support this timeline')",
      );
    }
  } else if (moneyFacts.length > 0) {
    ops.add("tradeoff_analysis");
  }

  // Rule 2: Betrayal/breach/forgiveness → relationship state analysis
  if (BETRAYAL_RX.test(userInput)) {
    ops.add("causal_analysis");
    ops.add("relationship_state_analysis");
    ops.add("accountability_analysis");
    requiredDistinctions.push(
      "Distinguish internal forgiveness from restored trust — these are separate decisions with separate timelines",
      "Distinguish apology given from accountability demonstrated — name which this situation has and what the difference means here",
    );
    if (domain === "relationship_interpersonal") {
      requiredDistinctions.push(
        "Distinguish between: (a) internal forgiveness, (b) continued friendship, (c) restored trust, (d) restored prior level of access — these are four separate decisions",
      );
    }
  }

  // Rule 3: Binary choice → tradeoff + decision boundary
  if (BINARY_CHOICE_RX.test(userInput)) {
    ops.add("tradeoff_analysis");
    ops.add("comparison");
    ops.add("decision_boundary");
  }

  // Primary question extraction (last question sentence or opening clause)
  const questionEnd = userInput.indexOf("?");
  const primaryQuestion =
    questionEnd !== -1
      ? userInput.slice(Math.max(0, questionEnd - 150), questionEnd + 1).trim()
      : userInput.trim().slice(0, 150);

  return {
    primaryQuestion,
    materialFacts,
    reasoningOperations: [...ops] as AdvisoryReasoningOperation[],
    requiredDistinctions: [...new Set(requiredDistinctions)],
    requiredCalculations,
    missingInformationToAcknowledge,
  };
}

// ─── Prompt renderer ───────────────────────────────────────────────────────────

/**
 * Render the obligation object as a mandatory "PROMPT-SPECIFIC REASONING OBLIGATIONS"
 * block for injection into the synthesis prompt BEFORE the domain delivery contract.
 *
 * Returns an empty string when there are no obligations — no obligation block injected
 * in that case, so general advisory prompts remain unaffected.
 */
export function renderAdvisoryObligations(obligations: AdvisoryPromptObligations): string {
  const {
    primaryQuestion,
    materialFacts,
    reasoningOperations,
    requiredDistinctions,
    requiredCalculations,
    missingInformationToAcknowledge,
  } = obligations;

  if (
    materialFacts.length === 0 &&
    reasoningOperations.length === 0 &&
    requiredDistinctions.length === 0 &&
    requiredCalculations.length === 0
  ) {
    return "";
  }

  const lines: string[] = [
    "PROMPT-SPECIFIC REASONING OBLIGATIONS — MANDATORY:",
    "The following obligations were extracted from this specific prompt. A polished generic answer is a failed answer. Headings, empathy, length, and repeated references to the prompt do not satisfy these obligations. You must perform the actual reasoning operations listed below.",
    "",
  ];

  if (primaryQuestion) {
    lines.push(`PRIMARY QUESTION: ${primaryQuestion}`);
    lines.push("");
  }

  if (materialFacts.length > 0) {
    lines.push("MATERIAL FACTS (must be used with causal reasoning — not just mentioned):");
    for (const f of materialFacts) {
      const marker = f.critical ? "[CRITICAL]" : "[SUPPORTING]";
      lines.push(`  ${marker} ${f.text} (${f.kind})`);
    }
    lines.push("");
  }

  if (reasoningOperations.length > 0) {
    lines.push(`REQUIRED REASONING OPERATIONS: ${reasoningOperations.join(", ")}`);
    lines.push("");
  }

  if (requiredCalculations.length > 0) {
    lines.push("REQUIRED CALCULATIONS:");
    for (const c of requiredCalculations) {
      lines.push(`  - ${c}`);
    }
    lines.push("");
  }

  if (requiredDistinctions.length > 0) {
    lines.push("REQUIRED DISTINCTIONS (these must appear in the output — not merely acknowledged):");
    for (const d of requiredDistinctions) {
      lines.push(`  - ${d}`);
    }
    lines.push("");
  }

  if (missingInformationToAcknowledge.length > 0) {
    lines.push("MISSING INFORMATION TO ACKNOWLEDGE EXPLICITLY (do not assume defaults):");
    for (const m of missingInformationToAcknowledge) {
      lines.push(`  - ${m}`);
    }
    lines.push("");
  }

  lines.push("END PROMPT-SPECIFIC REASONING OBLIGATIONS");

  return lines.join("\n");
}
