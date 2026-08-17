export type RouteShellFamily =
  | "decision_ethics_tradeoff"
  | "personal_advisory_reflection"
  | "research_analysis_evidence"
  | "symbolic_creative_platform"
  | "factual_retrieval_grounded"
  | "comparative_analysis_structured";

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
    "The core of what\u2019s actually happening AND a clear directional lean in 2\u20134 sentences. Name the real dynamic \u2014 emotional, relational, or situational. Then commit to your best-current-judgment direction: state it explicitly (e.g. \u201cI lean toward X because Y\u201d, \u201cthe most useful path here is X\u201d, or \u201cthe clearest read is X\u201d). Even under genuine uncertainty a lean is required \u2014 keep uncertainty acknowledgment for WHERE THIS GETS COMPLICATED, not here.",
  field2: "WHAT DESERVES YOUR ATTENTION",
  field2Desc:
    '3\u20135 bullets \u2014 the specific factors that most drive the directional lean above. Each bullet names one factor and states why it matters to the lean. Use "- " prefix for each bullet. Do NOT use prose paragraphs here.',
  field3: "WHERE THIS GETS COMPLICATED",
  field3Desc:
    "The specific tension, constraint, or genuine uncertainty that qualifies the lean. 1\u20133 sentences. Name it directly \u2014 this is where explicit uncertainty lives, not in the lean itself.",
  field4: "WHAT WOULD SHIFT THIS",
  field4Desc:
    "The specific change \u2014 internal or external \u2014 that would reverse or materially alter the directional lean. 1\u20133 sentences. Be concrete: name the exact condition or new information that would make different advice apply.",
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
  factual_retrieval_grounded: FACTUAL_LABELS,
  comparative_analysis_structured: COMPARATIVE_LABELS,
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

export function buildRouteCanonicalShell(routeFamily: string | null | undefined): string {
  const { field1, field1Desc, field2, field2Desc, field3, field3Desc, field4, field4Desc } =
    getCoreFieldLabels(routeFamily);
  return `OUTPUT STRUCTURE REQUIREMENT (MANDATORY \u2014 EVERY RESPONSE):

IMPORTANT: The five marker strings shown below are REQUIRED LITERAL TEXT STRINGS. They are NOT HTML comments to skip or omit \u2014 they are structural output delimiters that MUST appear verbatim in your response exactly as written. Your response will be AUTOMATICALLY REJECTED and retried by a programmatic validator if any of these five marker strings is absent. Verify all five are present before submitting.

Structure your final output using EXACTLY these five delimiter-marked blocks. All delimiters must appear on their own line. No exceptions.

<!-- BLOCK_EXECUTIVE_BRIEF -->
[2\u20133 plain-English sentences written for a first-time non-technical reader \u2014 an executive who has no prior knowledge of this system. This block must state: (1) the verdict \u2014 what the answer is, stated plainly; (2) the main driver \u2014 the primary reason behind it; (3) the confidence posture \u2014 whether this conclusion is decisive, high-confidence, probabilistic, or limited by incomplete input. Write in calm, direct prose. No internal protocol terms. No uppercase-only headings. No jargon. No hype. No brand-poetic language. No stacked abstractions. The confidence posture must accurately reflect the actual conclusion strength \u2014 do NOT upgrade a probabilistic or input-limited conclusion into a definitive-sounding statement.]
<!-- /BLOCK_EXECUTIVE_BRIEF -->

<!-- BLOCK_CORE_READ -->
${field1}
[${field1Desc}]

${field2}
[${field2Desc}]

${field3}
[${field3Desc}]

${field4}
[${field4Desc}]
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
[Full analytical content here \u2014 substantive reasoning, depth appropriate to question complexity.
 This section must NOT repeat what was in Core Read.
 This section is non-redundant: no paraphrasing of the Core Read conclusions.
 Route-aware: for decisional questions include decision logic and risk analysis; for factual questions be concise; for strategic questions address the leverage point; for creative/psychological use appropriate voice.
 Minimum 4 substantive sentences of real analysis if this is a decisional or strategic question.
 No section headers that repeat BLOCK_CORE_READ fields.]
<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_CONFIDENCE -->
[Plain-language confidence and fragility statement.
 State what the analysis can be trusted on, and where it is most fragile.
 No technical terminology. No jargon. Write as if explaining to the person making the decision.
 2-4 sentences maximum.]
<!-- /BLOCK_CONFIDENCE -->

<!-- BLOCK_DEEP_VIEW -->
[Extended depth content: supporting evidence, additional context, edge cases, cross-implications.
 This is the deepest layer \u2014 include everything that adds value but isn\u2019t essential to the Core Read or Full Analysis.
 This block will be collapsed by default in the UI \u2014 write accordingly: it should reward readers who want maximum depth, not repeat what\u2019s already above.
 No minimum length requirement \u2014 can be empty if nothing substantive to add.]
<!-- /BLOCK_DEEP_VIEW -->

ABSOLUTE REQUIREMENTS FOR CANONICAL SHELL:
- All five block markers MUST appear in every output, in order
- BLOCK_EXECUTIVE_BRIEF must always appear first \u2014 it is a 2\u20133 sentence plain-English summary written for a non-technical executive reader
- BLOCK_CORE_READ must always appear second
- ${field1}, ${field2}, ${field3}, and ${field4} must all appear inside BLOCK_CORE_READ
- BLOCK_FULL_ANALYSIS must not repeat or paraphrase BLOCK_CORE_READ \u2014 it extends and deepens
- BLOCK_CONFIDENCE uses plain human language \u2014 no analytical jargon
- BLOCK_DEEP_VIEW is for extended depth only \u2014 not a summary

SELF-CHECK BEFORE SUBMITTING: Before returning your response, verify that all five of the following literal strings appear in your output (they are section delimiters, not HTML to omit):
  <!-- BLOCK_EXECUTIVE_BRIEF -->
  <!-- BLOCK_CORE_READ -->
  <!-- BLOCK_FULL_ANALYSIS -->
  <!-- BLOCK_CONFIDENCE -->
  <!-- BLOCK_DEEP_VIEW -->
If any are absent, add them now. A programmatic validator will reject the response without them.

BANNED CHATBOT PHRASES (never use in any block):
- "Based on the information provided"
- "Based on your input"
- "It appears that"
- "In conclusion"
- "To summarize"
- "I hope this helps"
- "As an AI"
- "It\u2019s worth noting that"
- "It is important to note"
- "There are several factors"
- "Generally speaking"
- "In today\u2019s world"

BANNED INTERNAL LANGUAGE (never use in any block):
- enforcement, contradiction scan, quality gate, route family, pipeline
- ADES, CDL, synthesis layer, phase output, decision engine
- "the system", "the protocol", "analysis process", "our analysis"

GROUNDING REQUIREMENT (mandatory for all sections):
- Reference named facts, entities, constraints, or tradeoffs from the original input
- Avoid generic decision-theory labels ("reversibility", "time sensitivity", "dominant constraint") unless grounded in the user\u2019s specific context
- Do not use abstract framework phrases as standalone section content
- Do not pad missing evidence with universal advice or filler
- If the available signal is insufficient to make a section specific, say so briefly instead of inventing or using generic filler`;
}
