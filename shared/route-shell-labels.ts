export type RouteShellFamily =
  | "decision_ethics_tradeoff"
  | "personal_advisory_reflection"
  | "research_analysis_evidence"
  | "symbolic_creative_platform"
  | "factual"
  | "comparative";

export interface CoreFieldLabels {
  field1: string;
  field1Desc: string;
  field2: string;
  field2Desc: string;
  field3: string;
  field3Desc: string;
  field4: string;
  field4Desc: string;
}

const DECISION_LABELS: CoreFieldLabels = {
  field1: "BOTTOM LINE",
  field1Desc:
    "The core conclusion in 2\u20134 sentences. State the answer directly. Include the primary reason it is correct. Include the main consequence of acting on it. No hedging, no softening, no conditional framing unless the condition is the core of the answer.",
  field2: "WHAT MATTERS MOST",
  field2Desc:
    '3\u20135 decision-driver bullets \u2014 the factors that actually determine the outcome. Each bullet names one specific factor and states why it matters. Use "- " prefix for each bullet. Do NOT use prose paragraphs here. Example:\n- [Factor]: [Why it determines the outcome]\n- [Factor]: [Why it determines the outcome]',
  field3: "WHERE THIS GETS UNSTABLE",
  field3Desc:
    "The specific condition or assumption under which this analysis breaks or becomes unreliable. 1\u20133 sentences. Name the condition exactly \u2014 do not speak in generalities.",
  field4: "WHEN THE ANSWER CHANGES",
  field4Desc:
    "The exact trigger \u2014 a specific event, data point, or threshold \u2014 that would reverse or materially shift the conclusion. 1\u20133 sentences. Be specific about what would have to be true for the answer to differ.",
};

const PERSONAL_ADVISORY_LABELS: CoreFieldLabels = {
  field1: "WHAT THIS IS REALLY ABOUT",
  field1Desc:
    "The core of what\u2019s actually happening in 2\u20134 sentences. Name the real dynamic \u2014 emotional, relational, or situational. Be direct without being clinical.",
  field2: "WHAT DESERVES YOUR ATTENTION",
  field2Desc:
    '3\u20135 bullets \u2014 the specific things that matter most in this situation. Each bullet names one thing and states why it deserves attention. Use "- " prefix for each bullet. Do NOT use prose paragraphs here.',
  field3: "WHERE THIS GETS COMPLICATED",
  field3Desc:
    "The specific tension, constraint, or ambiguity that makes this harder than it looks. 1\u20133 sentences. Name it directly.",
  field4: "WHAT WOULD SHIFT THIS",
  field4Desc:
    "The specific change \u2014 internal or external \u2014 that would alter this reading or make different advice apply. 1\u20133 sentences. Be concrete about what would have to be different.",
};

const RESEARCH_LABELS: CoreFieldLabels = {
  field1: "THE CONCLUSION",
  field1Desc:
    "The defensible conclusion the evidence supports, in 2\u20134 sentences. State it directly. Include the primary reason the evidence warrants this conclusion.",
  field2: "WHAT THE EVIDENCE SHOWS",
  field2Desc:
    '3\u20135 bullets \u2014 the key findings or data points that support the conclusion. Each bullet names one piece of evidence and states what it establishes. Use "- " prefix for each bullet.',
  field3: "WHERE THE EVIDENCE IS WEAKEST",
  field3Desc:
    "The specific gap, limitation, or assumption that most undermines the conclusion. 1\u20133 sentences. Name the weakness directly.",
  field4: "WHAT WOULD CHANGE THE CONCLUSION",
  field4Desc:
    "The specific finding, study, or data point that would require revising this conclusion. 1\u20133 sentences. Be specific about what the counter-evidence would have to show.",
};

const SYMBOLIC_LABELS: CoreFieldLabels = {
  field1: "THE CENTRAL READING",
  field1Desc:
    "The core interpretive claim in 2\u20134 sentences. State what the work is doing or meaning. Commit to a specific reading \u2014 do not hedge into plurality.",
  field2: "WHAT MAKES THIS READING WORK",
  field2Desc:
    '3\u20135 bullets \u2014 the specific elements in the text or work that support this interpretation. Each bullet names one element and states how it supports the reading. Use "- " prefix for each bullet.',
  field3: "WHERE THIS READING BREAKS",
  field3Desc:
    "The specific element, detail, or alternative reading that most strains this interpretation. 1\u20133 sentences. Name it directly.",
  field4: "WHAT WOULD CHANGE THIS READING",
  field4Desc:
    "The specific evidence or framing shift that would require a different interpretation. 1\u20133 sentences. Be specific about what would have to be true.",
};

const FACTUAL_LABELS: CoreFieldLabels = {
  field1: "ANSWER",
  field1Desc:
    "The direct answer in 1\u20133 sentences. State the fact clearly. Include essential context that changes how the fact should be understood.",
  field2: "KEY FACTS",
  field2Desc:
    '3\u20135 bullets \u2014 the most important factual details that support or qualify the answer. Each bullet states one fact and why it matters. Use "- " prefix for each bullet.',
  field3: "WHERE UNCERTAINTY REMAINS",
  field3Desc:
    "The specific aspect of the answer where the evidence is incomplete, contested, or time-sensitive. 1\u20133 sentences. Be precise about what is not known.",
  field4: "WHAT WOULD CHANGE THIS",
  field4Desc:
    "The specific new information, correction, or development that would materially alter this answer. 1\u20133 sentences.",
};

const COMPARATIVE_LABELS: CoreFieldLabels = {
  field1: "COMPARISON RESULT",
  field1Desc:
    "The outcome of the comparison in 2\u20134 sentences. State which option, approach, or item comes out ahead and the primary reason why.",
  field2: "WHAT DRIVES THE DIFFERENCE",
  field2Desc:
    '3\u20135 bullets \u2014 the specific factors that most explain the gap between the options being compared. Each bullet names one factor and states how it differentiates them. Use "- " prefix for each bullet.',
  field3: "WHERE THE TRADEOFFS SHIFT",
  field3Desc:
    "The specific context or condition under which the comparison result would flip or become less clear. 1\u20133 sentences. Name the condition directly.",
  field4: "WHAT WOULD CHANGE THE RANKING",
  field4Desc:
    "The specific new information or changed condition that would alter the comparison outcome. 1\u20133 sentences.",
};

const ROUTE_SHELL_MAP: Record<string, CoreFieldLabels> = {
  decision_ethics_tradeoff: DECISION_LABELS,
  personal_advisory_reflection: PERSONAL_ADVISORY_LABELS,
  research_analysis_evidence: RESEARCH_LABELS,
  symbolic_creative_platform: SYMBOLIC_LABELS,
  factual: FACTUAL_LABELS,
  comparative: COMPARATIVE_LABELS,
};

const KNOWN_FAMILIES = new Set<string>(Object.keys(ROUTE_SHELL_MAP));

export function isKnownRouteShellFamily(
  family: string | null | undefined,
): family is RouteShellFamily {
  return typeof family === "string" && KNOWN_FAMILIES.has(family);
}

export function getCoreFieldLabels(
  routeFamily: string | null | undefined,
): CoreFieldLabels {
  if (!routeFamily) return DECISION_LABELS;
  const key = routeFamily.toLowerCase();
  return ROUTE_SHELL_MAP[key] ?? DECISION_LABELS;
}
