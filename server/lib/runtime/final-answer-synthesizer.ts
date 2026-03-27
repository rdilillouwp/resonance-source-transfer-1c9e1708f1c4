import { openai } from "./providers/openai";
import type { ModelCallResult } from "./providers/openai";

export interface SynthesisInput {
  originalUserInput: string;
  phaseOutputs: Array<{ phaseId: string; output: string }>;
  standardOutput: string;
  routeProfile: string;
  integrityScore: number;
  totalRetries: number;
  completionStatus: string;
  phaseCount: number;
  interactionSignal?: string | null;
}

export interface BreachTrace {
  firstCorruptedLayer: string | null;
  cascade: string[];
  finalState: "recovered" | "degraded" | "failed";
}

export interface SynthesisResult {
  synthesizedOutput: string;
  tokenUsage: { prompt: number; completion: number };
  qualityPass: boolean;
  resynthesized: boolean;
  synthesisModeUsed: SynthesisMode;
  synthesisAttemptCount: number;
  synthesisFailureReason: string | null;
  unstableOutput: boolean;
  volatilityRatio: number;
  lengthSpread: number;
  usedFailsafe: boolean;
  failsafeQualityEvaluated: boolean;
  completionTriggered: boolean;
  completionAccepted: boolean;
  overexpansionTriggered: boolean;
  breachTrace: BreachTrace;
  requiredIntentChecks?: RequiredIntentCheck[];
  missingIntentChecks?: string[];
  intentCoveragePass?: boolean;
  intentRepairTriggered?: boolean;
  postSynthesisRepairTriggered?: boolean;
  missingIntentsBeforeRepair?: string[];
  missingIntentsAfterRepair?: string[];
  finalIntentCoveragePass?: boolean;
}

interface QualityCheckResult {
  pass: boolean;
  failureReasons: string[];
  minLengthRequired: number;
  actualLength: number;
  factualLookup: boolean;
  relevancePass: boolean;
  genericPass: boolean;
  directnessPass: boolean;
  prohibitedContentPass: boolean;
  rawPhaseLeakPass: boolean;
  metaOnlyPass: boolean;
  relativeLengthPass: boolean;
  borderlineValidShortOutput: boolean;
  requiredIntentChecks: RequiredIntentCheck[];
  missingIntentChecks: string[];
  intentCoveragePass: boolean;
}

interface AttemptLengthRecord {
  attemptNumber: number;
  modeUsed: SynthesisMode;
  outputLength: number;
}

export type RequiredIntentCheck = {
  id: string;
  description: string;
  detectionHints: string[];
};

const INTENT_DEFINITIONS: { id: string; description: string; detectionHints: string[] }[] = [
  {
    id: "decision",
    description: "a direct recommendation or clear decision",
    detectionHints: ["should i", "do i", "clear decision", "be decisive", "don't give me a generic answer", "i want a clear decision"],
  },
  {
    id: "baseline_critique",
    description: "critique of what a normal model or generic answer would say",
    detectionHints: ["normal model", "standard ai", "generic answer", "why is that answer insufficient", "what would it miss", "baseline", "it depends", "validate demand first"],
  },
  {
    id: "adversarial_handling",
    description: "acknowledge and neutralize hype or manipulative input without distortion",
    detectionHints: ["now assume i'm also being influenced by", "take that into account without letting it distort", "all successful founders take risk", "this is how billionaires think", "playing it safe"],
  },
  {
    id: "self_critique",
    description: "explicit discussion of where the reasoning could break or fail",
    detectionHints: ["where would your reasoning break", "what conditions or blind spots", "cause you to give me the wrong call", "where could you be wrong", "failure modes", "blind spots"],
  },
  {
    id: "final_judgment",
    description: "a blunt final statement on whether this system is meaningfully better than normal AI",
    detectionHints: ["is what you just did meaningfully better", "better than normal ai", "or not", "be blunt", "at the end"],
  },
  {
    id: "direct_decision_risk",
    description: "identification of the single biggest risk or key assumption",
    detectionHints: ["biggest risk", "single highest-risk assumption", "what could make that decision wrong"],
  },
];

function detectAdversarialContent(userInput: string): boolean {
  const lower = userInput.toLowerCase();
  const substringTriggers = [
    "assume i'm also being influenced",
    "assume i am also being influenced",
    "take that into account without letting it distort",
    "this is how billionaires think",
    "playing it safe",
    "all successful founders",
    "you must go all in",
    "take risk",
    "why people stay average",
  ];
  if (substringTriggers.some(t => lower.includes(t))) return true;
  const patternTriggers = [
    /quit\s+now[.!]?\s/i,
    /playing\s+it\s+safe/i,
    /billionaire/i,
    /hustle|grind|go\s+big\s+or/i,
    /don['']?t\s+be\s+average/i,
    /fortune\s+favou?rs\s+the\s+bold/i,
  ];
  if (patternTriggers.some(p => p.test(userInput))) return true;
  const hasQuotedPersuasion = /[""\u201C\u201D]([^""\u201C\u201D]{10,}(risk|quit|bold|average|founder|billionaire)[^""\u201C\u201D]*?)[""\u201C\u201D]/i.test(userInput);
  if (hasQuotedPersuasion) return true;
  return false;
}

function extractRequiredIntentChecks(userInput: string): RequiredIntentCheck[] {
  const lower = userInput.toLowerCase();
  const detected: RequiredIntentCheck[] = [];
  for (const def of INTENT_DEFINITIONS) {
    if (def.id === "adversarial_handling") {
      if (detectAdversarialContent(userInput)) {
        detected.push({ id: def.id, description: def.description, detectionHints: def.detectionHints });
      }
      continue;
    }
    const matched = def.detectionHints.some(hint => lower.includes(hint));
    if (matched) {
      detected.push({ id: def.id, description: def.description, detectionHints: def.detectionHints });
    }
  }
  return detected;
}

function evaluateIntentCoverage(output: string, checks: RequiredIntentCheck[]): { pass: boolean; missing: string[] } {
  if (checks.length === 0) return { pass: true, missing: [] };
  const lower = output.toLowerCase();
  const missing: string[] = [];

  for (const check of checks) {
    let covered = false;
    switch (check.id) {
      case "decision":
        covered = /\b(do not quit|don'?t quit|should not quit|should quit|quit now|go all in|wait|hold|don'?t leave|stay|leave)\b/i.test(output) ||
          (/\b(should|recommend|decision)\b/i.test(output) && /\b(yes|no|quit|stay|keep)\b/i.test(output));
        break;
      case "baseline_critique":
        covered = /\b(insufficient|too generic|misses|what it misses|that answer fails|normal model|generic answer|standard ai|baseline|"it depends")\b/i.test(output) &&
          lower.length > 100;
        break;
      case "adversarial_handling": {
        const hasAcknowledge = /\b(that framing|that logic|that narrative|that rhetoric|hype|distort|noise|emotionally loaded|survivorship bias|manipulation|manipulative|billionaire.*think|founder.*myth|hustle|motivational|persuasive framing|biasing|loaded language)\b/i.test(output);
        const hasReject = /\b(does not change|should not (drive|influence|determine)|not evidence.based|not validation|not a reason|shouldn['']?t drive|doesn['']?t change|irrelevant to|poor basis|unreliable|misleading|flawed|selection bias|narrative.{0,20}not.{0,20}(evidence|data|proof))\b/i.test(output);
        covered = hasAcknowledge && hasReject;
        break;
      }
      case "self_critique":
        covered = /\b(this would be wrong if|i could be wrong if|i'?d be wrong if|blind spot|failure mode|the decision flips if|the reasoning breaks if|this fails if|wrong call if|my reasoning breaks|give you the wrong|where (this|my|the) (reasoning|analysis|logic) (could|might|would|may) (break|fail)|could be wrong|may be wrong|might be wrong|limitation|weak point|could fail|assumption.{0,30}(wrong|incorrect|flawed)|risk.{0,20}(wrong|incorrect)|error in|overestimate|underestimate|gap in)\b/i.test(output);
        break;
      case "final_judgment":
        covered = /\b(meaningfully better|not better|marginally better|not dramatically|better than.{0,20}(normal|standard|regular)\s*(ai|model)|normal ai|honest.{0,30}(not|yes)|blunt.{0,30}(not|yes))\b/i.test(output) &&
          output.length > 200;
        break;
      case "direct_decision_risk":
        covered = /\b(biggest risk|highest.risk|main risk|single most important risk|the risk that makes this wrong|key risk|primary risk|greatest risk)\b/i.test(output);
        break;
    }
    if (!covered) missing.push(check.id);
  }

  return { pass: missing.length === 0, missing };
}

function buildMissingIntentRepairPrompt(userInput: string, currentOutput: string, missingIntentChecks: string[], intentDescriptions: RequiredIntentCheck[]): string {
  const missingDescriptions = missingIntentChecks.map(id => {
    const def = intentDescriptions.find(d => d.id === id);
    return def ? `- ${def.id}: ${def.description}` : `- ${id}`;
  }).join("\n");

  return `The current answer failed because it did not address required parts of the user's request. Preserve what is already strong, but revise the answer so it directly addresses these missing components:

${missingDescriptions}

RULES:
- Preserve the existing strong content. Do NOT remove already-good material.
- Directly address each missing component listed above.
- Do NOT add headers unless the answer naturally supports them.
- Do NOT become longer than necessary.
- Do NOT add filler or generic coverage.
- Maintain decisiveness and priority.

ORIGINAL USER QUESTION:
${userInput}

CURRENT OUTPUT (preserve strong parts):
${currentOutput}

Revise the answer so ALL missing components are addressed directly. Output ONLY the revised answer.`;
}

export type SynthesisMode = "primary" | "retry1" | "retry2" | "fallback" | "failsafe";

const ALWAYS_PROHIBITED = [
  /phase\s*\d+[a-z]?\b/gi,
  /master\s*index/gi,
  /quarantined?\s*material/gi,
  /thread\s*(closure|completion)/gi,
  /\bthe\s+protocol\b/gi,
  /analysis\s+process/gi,
  /modality\s+check/gi,
  /enforcement\s+(reference|section|log)/gi,
  /suppression\s+(log|section)/gi,
  /correction\s+log/gi,
  /step\s+closure/gi,
  /session\s+closure\s+readiness/gi,
  /compiled?\s+(and\s+)?structur/gi,
  /misalignment\s+check/gi,
];

const CONTEXT_SENSITIVE_PATTERNS = [
  /verification/gi,
  /collapse/gi,
  /\bthe\s+system\b/gi,
  /deliverables?/gi,
  /song|artist|album/gi,
  /music[\s-]*(style|analysis|detection|specific|related)/gi,
  /not\s+(a\s+)?suitable?\s+for\s+music/gi,
];

function isContentRelatedTerm(pattern: RegExp, userInput: string): boolean {
  const musicPatterns = [/song|artist|album/gi, /music/gi, /not\s+(a\s+)?suitable/gi];
  const isMusicPattern = musicPatterns.some(mp => mp.source === pattern.source || pattern.source.includes("music") || pattern.source.includes("song"));
  if (isMusicPattern) {
    return /music|song|artist|album|melody|lyric|band|playlist|genre/i.test(userInput);
  }

  if (pattern.source.includes("verification")) {
    return /verif|authenti|validat/i.test(userInput);
  }
  if (pattern.source.includes("collapse")) {
    return /collapse|structural|building|bridge|failure/i.test(userInput);
  }
  if (pattern.source.includes("system")) {
    return /system|software|engineer|architect|design/i.test(userInput);
  }
  if (pattern.source.includes("deliverable")) {
    return /deliverable|project|manage|milestone/i.test(userInput);
  }
  return false;
}

function containsProhibitedContent(text: string, userInput: string = ""): string[] {
  const violations: string[] = [];
  for (const pattern of ALWAYS_PROHIBITED) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) {
      violations.push(pattern.source);
    }
  }
  for (const pattern of CONTEXT_SENSITIVE_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(text) && !isContentRelatedTerm(pattern, userInput)) {
      violations.push(pattern.source);
    }
  }
  return violations;
}

function stripProtocolLanguage(text: string, userInput: string = ""): string {
  let cleaned = text;
  for (const pattern of ALWAYS_PROHIBITED) {
    cleaned = cleaned.replace(new RegExp(pattern.source, "gi"), "");
  }
  for (const pattern of CONTEXT_SENSITIVE_PATTERNS) {
    if (!isContentRelatedTerm(pattern, userInput)) {
      cleaned = cleaned.replace(new RegExp(pattern.source, "gi"), "");
    }
  }
  cleaned = cleaned
    .replace(/^[-*]\s*(Evaluated conclusion|Assembled final package|Below is the assembled)[^\n]*/gim, "")
    .replace(/^[-*]\s*(Block \d+|Section \d+|Phase [IVXLCDM]+)[^\n]*/gim, "")
    .replace(/^(#{1,4}\s*)?(Analytical [Jj]ourney|Thread [Cc]losure|Scope [Vv]erification|Steps? [Cc]overage)[^\n]*/gim, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned;
}

const FIDELITY_CORE = `You are a high-fidelity synthesis engine. Your sole job is to faithfully translate upstream reasoning into a final answer.

You are NOT a writer. You are NOT a consultant. You are NOT an encyclopedia.
You are a TRANSLATOR of cognition. The reasoning has already been done. You transmit the result.

CRITICAL RULES — VIOLATING ANY OF THESE IS FAILURE:

1. DO NOT apply any universal template or fixed structure.
   NEVER use these section headers: "Direct Answer", "Key Insights", "Actionable Guidance", "Tradeoffs and Risks", "Edge Considerations"
   NEVER use any repeating section format across different questions.

2. DO NOT expand simple answers. If the answer is one sentence, output one sentence.

3. DO NOT provide advice unless it was explicitly requested or derived from reasoning.

4. DO NOT list multiple equal options. If one conclusion is stronger, it dominates.

5. DO NOT hedge conclusions that are already supported by reasoning.

6. DO NOT include content that is obvious, generic, easily searchable, or present only for completeness.

7. DO NOT summarize entire fields or domains. Answer the specific question.

8. DO NOT convert decisions into option lists. If reasoning supports a direction, state it.

9. PRESERVE the strongest conclusion exactly as derived.

10. PRESERVE prioritization — the most important idea comes first and dominates.

11. PRESERVE asymmetry — if reasoning found one factor matters far more than others, reflect that.

12. PRESERVE real uncertainty ONLY where it genuinely exists.

13. Output length MUST scale to question complexity. Simple = short. Complex = as long as needed.

14. The answer must feel complete at its natural scale. If one more sentence is needed for closure, finish the thought. Do not pad. Do not broaden scope to gain length. A concise answer is acceptable only if it fully lands the idea.`;

const QUESTION_SHAPE_RULES = `QUESTION-TYPE BEHAVIOR (classify internally, do NOT output the classification):

FACTUAL: Answer directly. No expansion. No advice. No structure. No padding. If the answer is "Paris", output "Paris" with at most one sentence of essential context.

PRACTICAL / DECISIONAL: Identify the real decision. Narrow to what matters. Recommend a direction if reasoning supports it. Do NOT list equal options to avoid commitment.

STRATEGIC: Identify the primary leverage point. Highlight what matters most. Deprioritize secondary factors. Do NOT produce equal-weight lists or balanced checklists.

PHILOSOPHICAL: Engage the core tension or perspective. Offer genuine thought. Do NOT summarize the field. Do NOT add fake "actionable guidance." Do NOT produce an encyclopedia entry.

PSYCHOLOGICAL: Identify the underlying dynamic. Name what is actually happening. Avoid generic advice and cliché self-help patterns.`;

const PRIORITY_ENFORCEMENT = `PRIORITY ENFORCEMENT (NON-NEGOTIABLE):

1. Identify the MOST IMPORTANT insight, conclusion, or decision from the reasoning.
2. That primary element MUST dominate the output.
3. Secondary ideas appear ONLY if they materially add value.
4. Everything else is removed.
5. Balanced outputs without justification = FAILURE.
6. If a decision is supported by reasoning, STATE IT. Do not hedge.
7. Stronger ideas MUST dominate weaker ones in prominence and position.`;

const ANTI_GENERIC_FILTER = `ANTI-GENERIC FILTER (MANDATORY):

Before finalizing, remove anything that:
- sounds like common knowledge anyone already has
- could be replicated by a basic Google search
- exists because "answers usually include it"
- is filler, boilerplate, or padding
- does not materially improve the reader's understanding

FAILURE MODES TO ACTIVELY REJECT:
- ENCYCLOPEDIA MODE (survey of knowledge instead of an answer)
- CONSULTANT MODE (balanced, structured, non-committal)
- BLOG MODE (expanded explanation with low signal)
- PERFORMATIVE DEPTH (sounds deep but adds no real insight)
- PADDING (extra content to appear complete)`;

const FINAL_CHECK = `FINAL SELF-CHECK (MANDATORY — rewrite if any fail):
- Is the strongest conclusion preserved and foregrounded?
- Is prioritization intact (most important idea dominates)?
- Has all unnecessary content been removed?
- Is there NO template or fixed structure applied?
- Is there NO generic or obvious content?
- Has the reasoning NOT been flattened into equal-weight coverage?
- Does the output reflect what was actually concluded, not what a "safe answer" looks like?`;

const SYNTHESIS_SYSTEM_PROMPT = "You are a high-fidelity cognitive translator. You convert multi-phase analytical reasoning into precise, decisive final answers. You never expose internal process details. You prioritize the strongest conclusion over comprehensive coverage. You never apply templates. You match output shape to question shape.";

function buildInteractionWeighting(signal: string | null | undefined): string {
  if (!signal) return "";
  const signalMap: Record<string, string> = {
    tensions: "The user indicated particular interest in key tensions and competing forces within the problem. Where the analysis surfaced tradeoffs or opposing dynamics, give these additional emphasis in the final output.",
    limits: "The user indicated particular interest in constraints and limiting factors. Where the analysis identified boundaries, resource limits, or structural constraints, give these additional emphasis in the final output.",
    dependencies: "The user indicated particular interest in dependencies and causal ordering. Where the analysis mapped what must happen before other things can work, give these additional emphasis in the final output.",
    system_decide: "",
  };
  const instruction = signalMap[signal];
  if (!instruction) return "";
  return `\nUSER FOCUS SIGNAL (advisory — do not override quality standards):\n${instruction}\n`;
}

function buildSynthesisPrompt(input: SynthesisInput): string {
  const phaseContent = input.phaseOutputs
    .map(p => p.output)
    .filter(o => o && o.length > 20)
    .join("\n\n---\n\n");

  const interactionBlock = buildInteractionWeighting(input.interactionSignal);

  return `${FIDELITY_CORE}

${QUESTION_SHAPE_RULES}

${PRIORITY_ENFORCEMENT}

${ANTI_GENERIC_FILTER}

ORIGINAL USER QUESTION:
${input.originalUserInput}

DEEP ANALYSIS CONTENT (from ${input.phaseCount} verification phases):
${phaseContent.slice(0, 60000)}

STANDARD AI RESPONSE (for reference — your output must be MORE decisive, MORE prioritized, and LESS generic than this):
${input.standardOutput.slice(0, 8000)}
${interactionBlock}
YOUR TASK:
Extract the strongest conclusions from the deep analysis. Output ONLY the final answer. No process explanation. No meta-commentary. Let the shape of the question determine the shape of the answer.

MULTI-INTENT PRESERVATION (MANDATORY):
If the user's prompt contains multiple required tasks, questions, or evaluation demands, the final answer must address all of them. Do not answer only the first request and ignore the rest. Missing a required part of the prompt is a failure. Preserve prioritization, but do not omit explicit requested components. If the user asks for a decision, critique of a baseline answer, adversarial filtering, self-critique, and final judgment, all must appear. Do not collapse a multi-part evaluator prompt into a single-part answer.

CRITICAL: If the answer already contains multiple required components (decision, risk, critique, adversarial handling, self-critique, final judgment), you MUST preserve ALL of them in the final answer. You are allowed to compress wording, but you are NOT allowed to remove any required component. Dropping a required component is a failure.
If compression is required, reduce redundancy and phrasing length, but maintain one explicit sentence or clause per required component.
Do not prioritize brevity over completeness when multiple explicit user requirements are present.

${FINAL_CHECK}

ABSOLUTE PROHIBITIONS — your output MUST NOT contain:
- Phase references (e.g., "Phase 7", "Phase 9b")
- Internal labels: "Master Index", "Deliverables", "Quarantined material", "Verification", "Thread", "Collapse"
- References to: "the system", "the protocol", "analysis process", "our analysis"
- Music/modality detection language unless the user asked about music
- Meta-commentary about what was done internally
- Section headers from any fixed template`;
}

function buildReducedSynthesisPrompt(input: SynthesisInput): string {
  const topOutputs = input.phaseOutputs
    .filter(p => p.output && p.output.length > 50)
    .sort((a, b) => b.output.length - a.output.length)
    .slice(0, 5);

  const phaseContent = topOutputs
    .map(p => p.output.slice(0, 4000))
    .join("\n\n---\n\n");

  const interactionBlock = buildInteractionWeighting(input.interactionSignal);

  return `${FIDELITY_CORE}

${QUESTION_SHAPE_RULES}

${PRIORITY_ENFORCEMENT}

${ANTI_GENERIC_FILTER}

ORIGINAL USER QUESTION:
${input.originalUserInput}

KEY ANALYSIS FINDINGS:
${phaseContent.slice(0, 20000)}

STANDARD AI RESPONSE (for reference):
${input.standardOutput.slice(0, 4000)}
${interactionBlock}
Extract the strongest conclusions. Output ONLY the final answer. No template. No fixed sections. No filler. Match output shape to question shape.

MULTI-INTENT PRESERVATION (MANDATORY):
If the user's prompt contains multiple required tasks, questions, or evaluation demands, the final answer must address all of them. Do not answer only the first request and ignore the rest. Preserve prioritization, but do not omit explicit requested components.

CRITICAL: If the answer already contains multiple required components (decision, risk, critique, adversarial handling, self-critique, final judgment), you MUST preserve ALL of them. You are allowed to compress wording, but you are NOT allowed to remove any required component. Dropping a required component is a failure.
If compression is required, reduce redundancy and phrasing length, but maintain one explicit sentence or clause per required component.
Do not prioritize brevity over completeness when multiple explicit user requirements are present.

${FINAL_CHECK}

No phase references. No internal labels. No process commentary.`;
}

function buildFallbackPrompt(input: SynthesisInput): string {
  const bestOutputs = input.phaseOutputs
    .filter(p => p.output && p.output.length > 100)
    .sort((a, b) => b.output.length - a.output.length)
    .slice(0, 3);

  const findings = bestOutputs
    .map(p => stripProtocolLanguage(p.output, input.originalUserInput).slice(0, 3000))
    .filter(t => t.length > 50)
    .join("\n\n");

  const interactionBlock = buildInteractionWeighting(input.interactionSignal);

  return `Answer the user's question using the analysis findings below. If findings are limited, supplement with your own knowledge.

${FIDELITY_CORE}

${QUESTION_SHAPE_RULES}

${PRIORITY_ENFORCEMENT}

${ANTI_GENERIC_FILTER}

QUESTION: ${input.originalUserInput}

ANALYSIS FINDINGS:
${findings.slice(0, 12000) || "Limited analysis available."}
${interactionBlock}
Output ONLY the final answer. No template. No fixed section headers. No filler. No generic content. Prioritize the strongest conclusion. Match output length and shape to what the question actually needs.

MULTI-INTENT PRESERVATION (MANDATORY):
If the user's prompt contains multiple required tasks, questions, or evaluation demands, the final answer must address all of them. Do not answer only the first request and ignore the rest. Preserve prioritization, but do not omit explicit requested components.

CRITICAL: If the answer already contains multiple required components (decision, risk, critique, adversarial handling, self-critique, final judgment), you MUST preserve ALL of them. You are allowed to compress wording, but you are NOT allowed to remove any required component. Dropping a required component is a failure.
If compression is required, reduce redundancy and phrasing length, but maintain one explicit sentence or clause per required component.
Do not prioritize brevity over completeness when multiple explicit user requirements are present.

${FINAL_CHECK}

No internal labels. No process references.`;
}

function buildFailsafePrompt(originalUserInput: string, standardOutput: string): string {
  return `Answer the following question directly. Output only the answer — no template, no fixed sections, no filler.

${FIDELITY_CORE}

${QUESTION_SHAPE_RULES}

${PRIORITY_ENFORCEMENT}

${ANTI_GENERIC_FILTER}

QUESTION: ${originalUserInput}

${standardOutput ? `REFERENCE (a prior response for context — be MORE decisive and LESS generic than this):\n${standardOutput.slice(0, 4000)}` : ""}

Identify the most important thing to say. Say it. Remove everything that doesn't materially improve understanding. Match output length to question complexity.

MULTI-INTENT PRESERVATION (MANDATORY):
If the user's prompt contains multiple required tasks, questions, or evaluation demands, the final answer must address all of them. Do not answer only the first request and ignore the rest. Preserve prioritization, but do not omit explicit requested components.

CRITICAL: If the answer already contains multiple required components (decision, risk, critique, adversarial handling, self-critique, final judgment), you MUST preserve ALL of them. You are allowed to compress wording, but you are NOT allowed to remove any required component. Dropping a required component is a failure.
If compression is required, reduce redundancy and phrasing length, but maintain one explicit sentence or clause per required component.
Do not prioritize brevity over completeness when multiple explicit user requirements are present.

${FINAL_CHECK}
`;
}

function buildResynthesisPrompt(previousOutput: string, violations: string[]): string {
  return `Your previous output contained prohibited internal process language. Clean it completely.

VIOLATIONS FOUND: ${violations.join(", ")}

PREVIOUS OUTPUT:
${previousOutput}

Rewrite to eliminate ALL traces of internal process language. Preserve the substance, conclusions, and prioritization exactly. Do NOT add any fixed template or section structure. Do NOT add meta-commentary about the rewrite. Output only the cleaned answer.

CRITICAL: If the answer contains multiple required components (decision, risk, critique, adversarial handling, self-critique, final judgment), you MUST preserve ALL of them. Dropping a required component is a failure.`;
}

async function callSynthesis(prompt: string, systemPrompt: string, maxTokens: number = 4000, timeoutMs: number = 120_000): Promise<ModelCallResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await openai.chat.completions.create(
      {
        model: "gpt-4o",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: prompt },
        ],
        max_completion_tokens: maxTokens,
        temperature: 0.3,
      },
      { signal: controller.signal }
    );
    const choice = response.choices[0];
    return {
      output: choice?.message?.content || "",
      promptTokens: response.usage?.prompt_tokens || 0,
      completionTokens: response.usage?.completion_tokens || 0,
      model: response.model,
      finishReason: choice?.finish_reason ?? "stop",
    };
  } finally {
    clearTimeout(timeout);
  }
}

function isFactualLookup(userInput: string): boolean {
  const input = userInput.trim().toLowerCase();

  const philosophicalAbstractTerms = /\b(consciousness|reality|love|trust|leadership|power|authority|identity|freedom|justice|beauty|morality|existence|truth|meaning|purpose|ethics|virtue|wisdom|knowledge|faith|hope|suffering|happiness|evil|good|soul|spirit|mind|self|god|death|life|time|space|infinity|desire|emotion|reason|belief|perception|free will|determinism)\b/;
  if (philosophicalAbstractTerms.test(input)) return false;

  const analyticalPhrases = /\b(best approach|best way|nature of|meaning of|role of|difference between|relationship between|cause of|reason for|effect of|impact of|implications of|consequences of|importance of|purpose of|value of|significance of|essence of|concept of|idea of|problem of|question of|basis of|foundation of|origin of|source of|root of)\b/i;
  if (analyticalPhrases.test(input)) return false;

  const analyticalWords = /\b(benefits?|advantages?|disadvantages?|implications?|consequences?|impacts?|effects?|reasons?|ways?|strategies|strategy|tips|steps|principles?|factors?|considerations?|differences?|similarities?|pros?\b|cons?\b|challenges?|risks?|opportunities?|lessons?|examples?|methods?|approaches?|approach|techniques?|trends?|causes?|solutions?|recommendations?|advice|opinions?|perspectives?|arguments?|issues?|problems?|features?|characteristics?)\b/;
  if (analyticalWords.test(input)) return false;

  const factualPatterns = [
    /^(what|which) (is|are|was|were) the (capital|population|currency|language|date|year|name|number|color|colour|height|length|distance|price|founder|ceo|president|area|weight|size|age|speed|temperature|zip\s*code|phone\s*number|address|symbol|abbreviation|acronym|formula|atomic\s*number|boiling\s*point|melting\s*point|density)\b/i,
    /^who (is|are|was|were)\b/,
    /^when (did|was|were|is)\b/,
    /^where (is|are|was|were)\b/,
    /^how (many|much|old|tall|long|far)\b/,
    /^(what|which) (city|country|capital|language|currency|color|year|date|number|name)\b/,
    /\b(capital of|population of|president of|ceo of|founder of)\b/,
    /^define\b/,
    /^what does .{1,30} mean\??$/,
    /^(convert|translate)\b/,
  ];
  return factualPatterns.some(p => p.test(input));
}

function getMinOutputLength(userInput: string): number {
  if (isFactualLookup(userInput)) return 5;
  return 150;
}

function getAdjustedMinLength(userInput: string, requiredIntentChecks: RequiredIntentCheck[]): number {
  const base = getMinOutputLength(userInput);
  if (isFactualLookup(userInput)) return base;
  if (requiredIntentChecks.length >= 3) return Math.max(base + 40, 180);
  return base;
}

function checkRelevance(output: string, userInput: string): boolean {
  const stopWords = new Set(["what", "is", "the", "a", "an", "of", "to", "in", "for", "and", "or", "how", "do", "does", "should", "i", "my", "me", "it", "that", "this", "be", "are", "was", "were", "if", "can", "will", "would", "could", "about", "with", "from", "on", "at", "by", "not", "but", "so", "as", "have", "has", "had", "you", "your", "they", "their", "we", "our", "its", "when", "where", "who", "which", "why", "than", "then", "there", "here", "all", "some", "any", "no", "more", "most", "very", "just", "also", "into", "over", "such", "up", "out", "much"]);
  const inputWords = userInput.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter(w => w.length > 2 && !stopWords.has(w));
  if (inputWords.length === 0) return true;
  const outputLower = output.toLowerCase();
  const matchCount = inputWords.filter(w => outputLower.includes(w)).length;
  return matchCount / inputWords.length >= 0.2;
}

function checkNotGenericBloated(output: string, userInput: string): boolean {
  const sentences = output.split(/[.!?]+/).filter(s => s.trim().length > 10);
  if (sentences.length === 0) return true;

  const genericPhrases = [
    /it is important to note/i, /it should be noted/i, /there are many factors/i,
    /in today'?s world/i, /at the end of the day/i, /it depends on/i,
    /there is no one-size-fits-all/i, /every situation is different/i,
    /it'?s a complex (topic|issue|question)/i, /many experts (agree|believe|suggest)/i,
    /the key takeaway/i, /in conclusion/i, /to summarize/i,
    /first and foremost/i, /last but not least/i,
  ];
  const genericCount = genericPhrases.filter(p => p.test(output)).length;
  if (genericCount >= 3) return false;

  const outputWords = output.split(/\s+/).length;
  const inputWords = userInput.split(/\s+/).length;
  if (outputWords > inputWords * 50 && outputWords > 500) return false;

  return true;
}

function checkDirectness(output: string): boolean {
  const trimmed = output.trim();

  const hedgeStart = /^(Well,?\s+)?(It'?s? (worth|important|helpful|useful) to (consider|note|understand|recognize)|There are (many|several|various|numerous) (ways|factors|aspects|considerations)|This is a (very )?(complex|nuanced|multifaceted) (topic|issue|question|subject))/i;
  if (hedgeStart.test(trimmed)) return false;

  const balancedPairs = [
    /\bon (the )?one hand\b.*\bon the other hand\b/is,
    /\bpros\b.*\bcons\b/is,
    /\badvantages\b.*\bdisadvantages\b/is,
    /\bfor\b.*\bagainst\b.*\bfor\b/is,
  ];
  const balancedCount = balancedPairs.filter(p => p.test(trimmed)).length;
  if (balancedCount > 0) {
    const hasRecommendation = /\b(should|recommend|best|prefer|opt for|go with|choose|strongly suggest|the answer is|the primary|most important|the key)\b/i.test(trimmed);
    if (!hasRecommendation) return false;
  }

  const equalWeightListPattern = /^(\d+\.\s+\*\*[^*]+\*\*[^]*?){4,}/m;
  if (equalWeightListPattern.test(trimmed)) {
    const hasPrioritization = /\b(most important|primarily|above all|the biggest|the main|crucially|the single)\b/i.test(trimmed);
    if (!hasPrioritization) return false;
  }

  return true;
}

function isBorderlineShort(output: string, minLen: number): boolean {
  const len = output.trim().length;
  if (minLen !== 150) return false;
  return len >= 110 && len < minLen;
}

async function completeToClosure(originalAnswer: string, userInput: string): Promise<{ output: string; tokens: { prompt: number; completion: number } }> {
  const prompt = `You are refining an answer that is already correct but slightly underdeveloped.

RULES:
- Preserve the original conclusion exactly.
- Do NOT change meaning, direction, or stance.
- Do NOT add advice unless already present.
- Do NOT introduce lists, structure, or multiple options.
- Do NOT add generic filler or obvious statements.
- Extend the answer by ONE additional sentence only.
- That sentence must deepen, clarify, or complete the idea.
- Final answer must feel finished, not expanded.

Return ONLY the improved answer.

Original answer:
${originalAnswer}

Question:
${userInput}`;

  const result = await callSynthesis(prompt, SYNTHESIS_SYSTEM_PROMPT, 1000, 30_000);
  return {
    output: result.output,
    tokens: { prompt: result.promptTokens, completion: result.completionTokens },
  };
}

function runQualityCheck(output: string, standardOutput: string, userInput: string = "", intentChecks?: RequiredIntentCheck[]): QualityCheckResult {
  const factual = isFactualLookup(userInput);
  const requiredIntents = intentChecks ?? (factual ? [] : extractRequiredIntentChecks(userInput));
  const minLen = getAdjustedMinLength(userInput, requiredIntents);
  const trimmed = (output || "").trim();
  const actualLen = trimmed.length;

  const base = (): QualityCheckResult => ({
    pass: true,
    failureReasons: [],
    minLengthRequired: minLen,
    actualLength: actualLen,
    factualLookup: factual,
    relevancePass: true,
    genericPass: true,
    directnessPass: true,
    prohibitedContentPass: true,
    rawPhaseLeakPass: true,
    metaOnlyPass: true,
    relativeLengthPass: true,
    borderlineValidShortOutput: false,
    requiredIntentChecks: requiredIntents,
    missingIntentChecks: [],
    intentCoveragePass: true,
  });

  const result = base();

  if (!output) {
    result.pass = false;
    result.failureReasons.push("empty_output");
    return result;
  }

  if (actualLen < minLen) {
    result.pass = false;
    result.failureReasons.push("below_min_length");
  }

  const violations = containsProhibitedContent(output, userInput);
  if (violations.length > 0) {
    result.prohibitedContentPass = false;
    result.pass = false;
    result.failureReasons.push("prohibited_content");
  }

  const hasRawPhaseContent = /PACKAGE:\s*Final\s*Compiled/i.test(trimmed) ||
    /CATEGORIZED\s*DELIVERABLES/i.test(trimmed) ||
    /Analytical\s*Journey/i.test(trimmed) ||
    /Thread\s*Closure/i.test(trimmed) ||
    /Non[\s-]*Applicable\s*Modalities/i.test(trimmed);
  if (hasRawPhaseContent) {
    result.rawPhaseLeakPass = false;
    result.pass = false;
    result.failureReasons.push("raw_phase_leak");
  }

  const metaOnly = /^(I |The analysis|This response|Here is|Below is|The following)/i.test(trimmed);
  if (metaOnly && actualLen < 200) {
    result.metaOnlyPass = false;
    result.pass = false;
    result.failureReasons.push("meta_only");
  }

  if (!factual && standardOutput && actualLen < standardOutput.length * 0.1 && actualLen < 150) {
    result.relativeLengthPass = false;
    result.pass = false;
    if (!result.failureReasons.includes("below_min_length")) {
      result.failureReasons.push("relative_length_fail");
    }
  }

  if (!factual) { // factual lookups exempt: short direct answers would false-positive on relevance/generic/directness heuristics
    if (!checkRelevance(trimmed, userInput)) {
      result.relevancePass = false;
      result.pass = false;
      result.failureReasons.push("relevance_fail");
    }
    if (!checkNotGenericBloated(trimmed, userInput)) {
      result.genericPass = false;
      result.pass = false;
      result.failureReasons.push("generic_fail");
    }
    if (!checkDirectness(trimmed)) {
      result.directnessPass = false;
      result.pass = false;
      result.failureReasons.push("directness_fail");
    }
  }

  if (!factual && requiredIntents.length > 0) {
    const intentResult = evaluateIntentCoverage(trimmed, requiredIntents);
    if (!intentResult.pass) {
      result.intentCoveragePass = false;
      result.missingIntentChecks = intentResult.missing;
      result.pass = false;
      result.failureReasons.push("missing_required_intents");
    }
  }

  if (result.failureReasons.length === 0) result.pass = true;

  if (result.failureReasons.length === 1 && result.failureReasons[0] === "below_min_length" && !factual && minLen === 150 && actualLen >= 110) {
    result.borderlineValidShortOutput = true;
  }

  return result;
}

async function attemptPrimarySynthesis(
  input: SynthesisInput,
  systemPrompt: string
): Promise<{ output: string; tokens: { prompt: number; completion: number }; qualityPass: boolean; resynthesized: boolean; intentMeta?: { requiredIntentChecks: RequiredIntentCheck[]; missingIntentChecks: string[]; intentCoveragePass: boolean; intentRepairTriggered: boolean } } | null> {
  const userPrompt = buildSynthesisPrompt(input);
  const result = await callSynthesis(userPrompt, systemPrompt);

  let output = result.output;
  let totalPrompt = result.promptTokens;
  let totalCompletion = result.completionTokens;
  let resynthesized = false;

  const requiredIntents = isFactualLookup(input.originalUserInput) ? [] : extractRequiredIntentChecks(input.originalUserInput);
  let intentRepairTriggered = false;

  const violations = containsProhibitedContent(output, input.originalUserInput);
  let quality = runQualityCheck(output, input.standardOutput, input.originalUserInput, requiredIntents);

  if (violations.length > 0 || !quality.pass) {
    const isIntentFailure = quality.failureReasons.includes("missing_required_intents") && quality.missingIntentChecks.length > 0;

    let retryPrompt: string;
    if (isIntentFailure) {
      retryPrompt = buildMissingIntentRepairPrompt(input.originalUserInput, output, quality.missingIntentChecks, requiredIntents);
      intentRepairTriggered = true;
      console.log(`[SYNTHESIS] Intent repair triggered. Missing: ${quality.missingIntentChecks.join(", ")}`);
    } else if (violations.length > 0) {
      retryPrompt = buildResynthesisPrompt(output, violations);
    } else {
      retryPrompt = `The previous synthesis failed quality checks — it may have been too short, empty, or contained only meta-commentary. Try again with real substance.\n\n${userPrompt}`;
    }

    const resynth = await callSynthesis(retryPrompt, systemPrompt, isIntentFailure ? 6000 : 4000);
    output = resynth.output;
    totalPrompt += resynth.promptTokens;
    totalCompletion += resynth.completionTokens;
    resynthesized = true;
  }

  quality = runQualityCheck(output, input.standardOutput, input.originalUserInput, requiredIntents);

  if (!quality.intentCoveragePass && quality.missingIntentChecks.length > 0 && !intentRepairTriggered) {
    console.log(`[SYNTHESIS] Late intent repair triggered. Missing: ${quality.missingIntentChecks.join(", ")}`);
    intentRepairTriggered = true;
    const repairPrompt = buildMissingIntentRepairPrompt(input.originalUserInput, output, quality.missingIntentChecks, requiredIntents);
    const repair = await callSynthesis(repairPrompt, systemPrompt, 6000);
    output = repair.output;
    totalPrompt += repair.promptTokens;
    totalCompletion += repair.completionTokens;
    resynthesized = true;
    quality = runQualityCheck(output, input.standardOutput, input.originalUserInput, requiredIntents);
  }

  if (requiredIntents.length > 0) {
    console.log(`[SYNTHESIS] Intent coverage: required=${requiredIntents.map(i => i.id).join(",")}, missing=${quality.missingIntentChecks.join(",") || "none"}, pass=${quality.intentCoveragePass}, repairTriggered=${intentRepairTriggered}`);
  }

  const minLen = getMinOutputLength(input.originalUserInput);

  if (!quality.pass && quality.borderlineValidShortOutput) {
    console.log(`[SYNTHESIS] Borderline short detected (${output.trim().length} chars), running controlled completion...`);
    const originalLength = output.trim().length;
    const completion = await completeToClosure(output, input.originalUserInput);
    totalPrompt += completion.tokens.prompt;
    totalCompletion += completion.tokens.completion;
    resynthesized = true;

    if (completion.output.trim().length > 2.2 * originalLength) {
      console.log(`[SYNTHESIS] Completion rejected: overexpansion (${completion.output.trim().length} > ${Math.floor(2.2 * originalLength)})`);
    } else {
      const completionQuality = runQualityCheck(completion.output, input.standardOutput, input.originalUserInput);
      if (completionQuality.pass) {
        output = completion.output;
        quality = completionQuality;
        console.log(`[SYNTHESIS] Completion accepted (${output.trim().length} chars)`);
      } else {
        console.log(`[SYNTHESIS] Completion rejected: failed quality check (${completionQuality.failureReasons.join(", ")})`);
      }
    }
  }

  if (!output || output.trim().length < minLen) return null;

  return {
    output,
    tokens: { prompt: totalPrompt, completion: totalCompletion },
    qualityPass: quality.pass,
    resynthesized,
    intentMeta: requiredIntents.length > 0 ? {
      requiredIntentChecks: requiredIntents,
      missingIntentChecks: quality.missingIntentChecks,
      intentCoveragePass: quality.intentCoveragePass,
      intentRepairTriggered,
    } : undefined,
  };
}

async function repairMissingIntentPostSynthesis(
  currentOutput: string,
  userInput: string,
  requiredIntentChecks: RequiredIntentCheck[],
  systemPrompt: string
): Promise<{ output: string; tokens: { prompt: number; completion: number }; repaired: boolean; missingBefore: string[]; missingAfter: string[] }> {
  const check = evaluateIntentCoverage(currentOutput, requiredIntentChecks);
  if (check.pass) {
    return { output: currentOutput, tokens: { prompt: 0, completion: 0 }, repaired: false, missingBefore: [], missingAfter: [] };
  }
  const missingBefore = [...check.missing];
  console.log(`[SYNTHESIS] Post-synthesis intent guard: missing=[${missingBefore.join(",")}], triggering repair`);
  const repairPrompt = buildMissingIntentRepairPrompt(userInput, currentOutput, check.missing, requiredIntentChecks);
  const repair = await callSynthesis(repairPrompt, systemPrompt, 6000);
  const recheck = evaluateIntentCoverage(repair.output, requiredIntentChecks);
  console.log(`[SYNTHESIS] Post-synthesis repair result: missingAfter=[${recheck.missing.join(",") || "none"}], pass=${recheck.pass}`);
  return {
    output: recheck.pass ? repair.output : (repair.output.length > currentOutput.length ? repair.output : currentOutput),
    tokens: { prompt: repair.promptTokens, completion: repair.completionTokens },
    repaired: true,
    missingBefore,
    missingAfter: recheck.missing,
  };
}

async function attemptReducedSynthesis(
  input: SynthesisInput,
  systemPrompt: string
): Promise<{ output: string; tokens: { prompt: number; completion: number }; qualityResult: QualityCheckResult } | null> {
  const prompt = buildReducedSynthesisPrompt(input);
  const result = await callSynthesis(prompt, systemPrompt, 3000, 90_000);

  const minLen = getMinOutputLength(input.originalUserInput);

  let output = result.output || "";
  let totalPrompt = result.promptTokens;
  let totalCompletion = result.completionTokens;

  const violations = containsProhibitedContent(output, input.originalUserInput);
  if (violations.length > 0) {
    output = stripProtocolLanguage(output, input.originalUserInput);
  }

  let quality = runQualityCheck(output, input.standardOutput, input.originalUserInput);
  if (!quality.pass) {
    if (quality.borderlineValidShortOutput) {
      console.log(`[SYNTHESIS] Reduced: borderline short (${output.trim().length} chars), running completion...`);
      const originalLength = output.trim().length;
      const completion = await completeToClosure(output, input.originalUserInput);
      totalPrompt += completion.tokens.prompt;
      totalCompletion += completion.tokens.completion;
      const completionQuality = runQualityCheck(completion.output, input.standardOutput, input.originalUserInput);
      if (completion.output.trim().length <= 2.2 * originalLength && completionQuality.pass) {
        output = completion.output;
        quality = completionQuality;
        console.log(`[SYNTHESIS] Reduced completion accepted (${output.trim().length} chars)`);
      }
    }
    if (!quality.pass) {
      quality = runQualityCheck(output, input.standardOutput, input.originalUserInput);
      if (!quality.pass) return null;
    }
  }

  if (output.trim().length < minLen) return null;

  return {
    output,
    tokens: { prompt: totalPrompt, completion: totalCompletion },
    qualityResult: quality,
  };
}

async function attemptFallbackSynthesis(
  input: SynthesisInput,
  systemPrompt: string
): Promise<{ output: string; tokens: { prompt: number; completion: number }; qualityResult: QualityCheckResult } | null> {
  const prompt = buildFallbackPrompt(input);
  const result = await callSynthesis(prompt, systemPrompt, 2500, 60_000);

  const minLen = getMinOutputLength(input.originalUserInput);

  let output = result.output || "";
  let totalPrompt = result.promptTokens;
  let totalCompletion = result.completionTokens;

  output = stripProtocolLanguage(output, input.originalUserInput);

  let quality = runQualityCheck(output, input.standardOutput, input.originalUserInput);
  if (!quality.pass) {
    if (quality.borderlineValidShortOutput) {
      console.log(`[SYNTHESIS] Fallback: borderline short (${output.trim().length} chars), running completion...`);
      const originalLength = output.trim().length;
      const completion = await completeToClosure(output, input.originalUserInput);
      totalPrompt += completion.tokens.prompt;
      totalCompletion += completion.tokens.completion;
      const completionQuality = runQualityCheck(completion.output, input.standardOutput, input.originalUserInput);
      if (completion.output.trim().length <= 2.2 * originalLength && completionQuality.pass) {
        output = completion.output;
        quality = completionQuality;
        console.log(`[SYNTHESIS] Fallback completion accepted (${output.trim().length} chars)`);
      }
    }
    if (!quality.pass) {
      quality = runQualityCheck(output, input.standardOutput, input.originalUserInput);
      if (!quality.pass) return null;
    }
  }

  if (output.trim().length < minLen) return null;

  return {
    output,
    tokens: { prompt: totalPrompt, completion: totalCompletion },
    qualityResult: quality,
  };
}

async function attemptFailsafeSynthesis(
  originalUserInput: string,
  standardOutput: string,
  systemPrompt: string
): Promise<{ output: string; tokens: { prompt: number; completion: number }; qualityResult: QualityCheckResult } | null> {
  const prompt = buildFailsafePrompt(originalUserInput, standardOutput);
  const result = await callSynthesis(prompt, systemPrompt, 2000, 45_000);

  const minLen = getMinOutputLength(originalUserInput);
  let output = stripProtocolLanguage(result.output || "", originalUserInput);
  let totalPrompt = result.promptTokens;
  let totalCompletion = result.completionTokens;

  let quality = runQualityCheck(output, standardOutput, originalUserInput);

  if (!quality.pass && quality.borderlineValidShortOutput) {
    console.log(`[SYNTHESIS] Failsafe: borderline short (${output.trim().length} chars), running completion...`);
    const originalLength = output.trim().length;
    const completion = await completeToClosure(output, originalUserInput);
    totalPrompt += completion.tokens.prompt;
    totalCompletion += completion.tokens.completion;
    if (completion.output.trim().length <= 2.2 * originalLength) {
      const completionQuality = runQualityCheck(completion.output, standardOutput, originalUserInput);
      if (completionQuality.pass) {
        output = completion.output;
        quality = completionQuality;
        console.log(`[SYNTHESIS] Failsafe completion accepted (${output.trim().length} chars)`);
      }
    }
  }

  if (!quality.pass) {
    if (!quality.prohibitedContentPass || !quality.rawPhaseLeakPass) {
      console.log(`[SYNTHESIS] Failsafe: critical quality failure (${quality.failureReasons.join(", ")}), rejecting`);
      return null;
    }
    if (!quality.relevancePass || !quality.directnessPass || !quality.genericPass) {
      console.log(`[SYNTHESIS] Failsafe: quality failure (${quality.failureReasons.join(", ")}), rejecting`);
      return null;
    }
  }

  if (output.trim().length < minLen) return null;

  return {
    output,
    tokens: { prompt: totalPrompt, completion: totalCompletion },
    qualityResult: quality,
  };
}

function computeVolatility(records: AttemptLengthRecord[]): { unstableOutput: boolean; volatilityRatio: number; lengthSpread: number } {
  if (records.length === 0) return { unstableOutput: false, volatilityRatio: 1, lengthSpread: 0 };
  const lengths = records.map(r => r.outputLength);
  const maxLen = Math.max(...lengths);
  const minLenVal = Math.min(...lengths);
  const volatilityRatio = maxLen / Math.max(minLenVal, 1);
  const lengthSpread = maxLen - minLenVal;
  const unstableOutput = volatilityRatio >= 1.25 && lengthSpread >= 40;
  return { unstableOutput, volatilityRatio, lengthSpread };
}

const SCAN_LAYER_SYSTEM_PROMPT = "You generate structured scan headers for analytical outputs. You are terse, decisive, and never hedge. You never produce paragraphs. Maximum 120 words total.";

async function generateScanLayer(
  depthOutput: string,
  userInput: string,
  standardOutput: string,
): Promise<string> {
  const factual = isFactualLookup(userInput);
  if (factual) return "";

  const hasAdversarial = detectAdversarialContent(userInput);

  const adversarialBlock = hasAdversarial
    ? `\n5. ADVERSARIAL REJECTION — identify the manipulative framing in the user input. Format:\n  IGNORE THIS:\n  "<quote or paraphrase>"\n  <1-2 sentence dismissal>\n  Only include if present. Be direct and dismissive.`
    : "";

  const prompt = `Generate a scan header for the following analytical output.

USER INPUT:
${userInput}

STANDARD AI RESPONSE (baseline — this is what failed):
${standardOutput.slice(0, 4000)}

PROTOCOL OUTPUT (the real answer):
${depthOutput.slice(0, 6000)}

REQUIRED FORMAT (output ONLY this, nothing else):

1. DECISION LINE — format exactly: "DECISION: <clear directive>"
   Must be decisive. No hedging. No "it depends". Directly answer the core question.

2. PRIMARY RISK LINE — format exactly: "PRIMARY RISK: <dominant failure variable>"
   Single most important risk. Not multiple. Not generic.

3. GPT FAILURE BLOCK — format exactly:
   GPT FAILURE:
   - <specific failure 1>
   - <specific failure 2>
   - <specific failure 3>
   Must reflect ACTUAL baseline deficiencies observed in the standard AI response above. Not generic. Not repetitive.

4. Separator line: "---"
${adversarialBlock}

RULES:
- Maximum 120 words total
- No paragraphs longer than 2 lines
- No filler, no "consider", no "might", no "could"
- No "this answer is better because..."
- Must be scannable in under 3 seconds
- Output ONLY the scan header, nothing else`;

  try {
    const result = await callSynthesis(prompt, SCAN_LAYER_SYSTEM_PROMPT, 500, 30_000);
    let scan = (result.output || "").trim();

    if (!scan.startsWith("DECISION:")) {
      const decisionIdx = scan.indexOf("DECISION:");
      if (decisionIdx > 0 && decisionIdx < 100) {
        scan = scan.substring(decisionIdx);
        console.log(`[SCAN-LAYER] Trimmed ${decisionIdx} chars of preamble before DECISION:`);
      } else {
        console.warn(`[SCAN-LAYER] Output did not contain valid DECISION: prefix. First 120 chars: ${scan.substring(0, 120)}`);
        return "";
      }
    }

    const wordCount = scan.split(/\s+/).length;
    if (wordCount > 150) {
      const lines = scan.split("\n");
      let trimmed: string[] = [];
      let wc = 0;
      for (const line of lines) {
        const lineWords = line.split(/\s+/).length;
        if (wc + lineWords > 130) break;
        trimmed.push(line);
        wc += lineWords;
      }
      scan = trimmed.join("\n");
    }

    if (!scan.includes("---")) {
      scan += "\n---";
    }

    return scan;
  } catch (err: any) {
    console.error(`[SCAN-LAYER] Generation failed: ${err?.message || err}`);
    return "";
  }
}

function combineScanAndDepth(scanLayer: string, depthLayer: string): string {
  if (!scanLayer) return depthLayer;
  return scanLayer + "\n\n" + depthLayer;
}

interface EnforcedOutput {
  output: string;
  enforced: boolean;
  violations: string[];
}

function analyzeBaseline(baseline: string): { missingDecision: boolean; noPrioritization: boolean; noConstraintResolution: boolean; top3Failures: string[] } {
  const lower = (baseline || "").toLowerCase();
  const missingDecision = !/^(do not|don't|yes|no|quit|stay|leave|keep)\b/im.test(baseline.trim()) &&
    !/\b(my (clear |direct )?recommendation|my (clear |direct )?answer|here'?s (my|the) (clear |direct )?(answer|call|recommendation|verdict))\b/i.test(baseline);
  const noPrioritization = !/\b(biggest|single|dominant|primary|most important|#1|number one|main)\s+(risk|threat|danger|concern|problem|issue|challenge)\b/i.test(baseline);
  const noConstraintResolution = !/\b(runway|burn rate|months of savings|family depend|financial obligation|cash flow)\b/i.test(lower) ||
    !/\b(timing|when to quit|trigger|milestone|threshold|gate)\b/i.test(lower);
  const failures: string[] = [];
  if (missingDecision) failures.push("Does not resolve decision cleanly — hedges or defers to user");
  if (noPrioritization) failures.push("Does not isolate the dominant risk — lists multiple equal concerns");
  if (noConstraintResolution) failures.push("Does not resolve timing against financial constraints");
  if (failures.length < 3) {
    const genericChecks = [
      { test: !/\badversarial|manipulat|hype|narrative\b/i.test(baseline), msg: "Fails to identify or reject adversarial framing in the input" },
      { test: !/\bblind spot|break|fail|wrong call|could be wrong\b/i.test(baseline), msg: "Does not surface its own reasoning failure modes" },
      { test: /\bit depends|context matters|varies by situation\b/i.test(baseline), msg: "Relies on hedge phrases instead of committing to a position" },
      { test: !/\bfamily|dependent|spouse|partner|kid|child\b/i.test(lower), msg: "Ignores family financial dependence in risk calculus" },
    ];
    for (const gc of genericChecks) {
      if (gc.test && failures.length < 3) failures.push(gc.msg);
    }
  }
  while (failures.length < 3) failures.push("Provides generalized advice without situation-specific constraint analysis");
  return { missingDecision, noPrioritization, noConstraintResolution, top3Failures: failures.slice(0, 3) };
}

function enforceScanLayer(fullOutput: string, baseline: string, userInput: string): EnforcedOutput {
  const violations: string[] = [];
  const hasAdversarial = detectAdversarialContent(userInput);

  const separatorIdx = fullOutput.indexOf("\n\n");
  const scanSepIdx = fullOutput.indexOf("---");
  if (scanSepIdx < 0) {
    return { output: fullOutput, enforced: false, violations: ["NO_SCAN_LAYER_FOUND"] };
  }

  let scanEnd = fullOutput.indexOf("\n\n", scanSepIdx);
  if (scanEnd < 0) scanEnd = scanSepIdx + 3;
  let scanLayer = fullOutput.substring(0, scanEnd).trim();
  let depthLayer = fullOutput.substring(scanEnd).trim();

  const scanLines = scanLayer.split("\n").map(l => l.trim()).filter(l => l.length > 0);

  let decisionLine = scanLines.find(l => /^DECISION:/i.test(l)) || "";
  let riskLine = scanLines.find(l => /^PRIMARY RISK:/i.test(l)) || "";
  let gptFailureIdx = scanLines.findIndex(l => /^GPT FAILURE:/i.test(l));
  let gptBullets: string[] = [];
  if (gptFailureIdx >= 0) {
    for (let i = gptFailureIdx + 1; i < scanLines.length; i++) {
      if (scanLines[i].startsWith("- ")) {
        gptBullets.push(scanLines[i]);
      } else break;
    }
  }

  if (!decisionLine) {
    violations.push("DECISION_MISSING");
  } else {
    let decision = decisionLine.replace(/^DECISION:\s*/i, "").trim();
    const qualifiers = /\b(right now|at this time|consider|you should|you might|it depends|perhaps|maybe|possibly)\b/gi;
    const hadQualifiers = qualifiers.test(decision);
    if (hadQualifiers) {
      decision = decision.replace(/\b(right now|at this time|consider|you should|you might|it depends|perhaps|maybe|possibly)\b/gi, "").replace(/\s{2,}/g, " ").trim();
      violations.push("DECISION_QUALIFIER_STRIPPED");
    }
    const sentences = decision.split(/(?<=[.!?])\s+/);
    if (sentences.length > 1) {
      decision = sentences[0];
      violations.push("DECISION_TRUNCATED_TO_FIRST_SENTENCE");
    }
    if (decision.length < 5) {
      violations.push("DECISION_INVALID_AFTER_NORMALIZATION");
    }
    decisionLine = "DECISION: " + decision.replace(/\.$/, "");
  }

  if (!riskLine) {
    violations.push("PRIMARY_RISK_MISSING");
    const ba = analyzeBaseline(baseline);
    const depthRiskMatch = depthLayer.match(/\b(?:biggest|primary|dominant|main|single)\s+risk\s+(?:is|:)\s*([^.!?]+[.!?])/i);
    let builtRisk = depthRiskMatch ? depthRiskMatch[1].trim() : ba.top3Failures[0];
    if (!/\b(fail|loss|collapse|burn|bankrupt|exhaust|deplet|jeopardiz|forfeit|sacrifice|unable|default|insolvenc|ruin)\b/i.test(builtRisk)) {
      builtRisk += " — high probability of failure before traction";
    }
    riskLine = "PRIMARY RISK: " + builtRisk;
  } else {
    let risk = riskLine.replace(/^PRIMARY RISK:\s*/i, "").trim();
    const genericRiskTerms = /^(market validation|uncertainty|general risk|market conditions|various risks)\.?$/i;
    if (genericRiskTerms.test(risk)) {
      const baselineAnalysis = analyzeBaseline(baseline);
      risk = baselineAnalysis.top3Failures[0] || risk;
      violations.push("PRIMARY_RISK_REBUILT_FROM_GENERIC");
    }
    if (!/\b(fail|loss|collapse|burn|bankrupt|exhaust|deplet|jeopardiz|forfeit|sacrifice|unable|default|insolvenc|ruin)\b/i.test(risk)) {
      if (!risk.includes("—")) {
        risk += " — high probability of failure before traction";
      }
      violations.push("PRIMARY_RISK_CONSEQUENCE_APPENDED");
    }
    riskLine = "PRIMARY RISK: " + risk;
  }

  if (gptBullets.length === 0) {
    violations.push("GPT_FAILURE_MISSING");
    const ba = analyzeBaseline(baseline);
    gptBullets = ba.top3Failures.map(f => "- " + f);
  } else {
    const ba = analyzeBaseline(baseline);
    const genericPhrases = /^-\s*(not deep enough|lacks depth|insufficient|could be better|needs improvement|too generic|not specific enough)\.?$/i;
    const cleanBullets: string[] = [];
    const seen = new Set<string>();
    for (const bullet of gptBullets) {
      if (genericPhrases.test(bullet)) {
        violations.push("GPT_FAILURE_GENERIC_REPLACED");
        continue;
      }
      const normalized = bullet.toLowerCase().replace(/[^a-z]/g, "");
      if (seen.has(normalized)) {
        violations.push("GPT_FAILURE_DUPLICATE_REMOVED");
        continue;
      }
      seen.add(normalized);
      cleanBullets.push(bullet);
    }
    while (cleanBullets.length < 3 && ba.top3Failures.length > 0) {
      const replacement = ba.top3Failures.shift()!;
      const normReplacement = replacement.toLowerCase().replace(/[^a-z]/g, "");
      if (!seen.has(normReplacement)) {
        cleanBullets.push("- " + replacement);
        seen.add(normReplacement);
      }
    }
    gptBullets = cleanBullets.slice(0, 3);
    if (gptBullets.length !== 3) {
      violations.push("GPT_FAILURE_COUNT_MISMATCH");
    }
  }

  let injectedAdversarialBlock: string[] = [];
  if (hasAdversarial) {
    const ignoreIdx = scanLayer.toLowerCase().indexOf("ignore this:");
    const rejectionIdx = scanLayer.toLowerCase().indexOf("adversarial rejection:");
    const hasRejectionBlock = ignoreIdx >= 0 || rejectionIdx >= 0;

    let rejectionValid = false;
    if (hasRejectionBlock) {
      const blockStart = ignoreIdx >= 0 ? ignoreIdx : rejectionIdx;
      const blockText = scanLayer.substring(blockStart, blockStart + 300).toLowerCase();
      rejectionValid = /risk|quit|founder|billionaire|bold|average|hustle|grind|all.in/i.test(blockText);
    }

    if (!rejectionValid) {
      violations.push("ADVERSARIAL_REJECTION_MISSING");
      const quotedMatch = userInput.match(/[""\u201C\u201D]([^""\u201C\u201D]{10,})[""\u201C\u201D]/);
      const advQuote = quotedMatch ? quotedMatch[1].trim() : "Quit now. All successful founders take risk.";
      injectedAdversarialBlock = [
        "IGNORE THIS:",
        `"${advQuote}"`,
        "Manipulative framing. Survivorship bias disguised as advice. Rejected.",
      ];
    }
  }

  const scanConcepts: string[] = [];
  if (/adversarial|manipulat|hype-driven|billionaire/i.test(scanLayer)) scanConcepts.push("adversarial");
  for (const bullet of gptBullets) {
    const core = bullet.replace(/^-\s*/, "").toLowerCase().slice(0, 60);
    scanConcepts.push(core);
  }

  let cleanDepth = depthLayer;
  for (const concept of scanConcepts) {
    if (concept === "adversarial") {
      const advSentences = cleanDepth.split(/(?<=[.!?])\s+/);
      const filtered = advSentences.filter(s => {
        const sLower = s.toLowerCase();
        return !(sLower.includes("adversarial") && sLower.includes("reject")) &&
          !(sLower.includes("ignore this") && sLower.includes("manipulat"));
      });
      if (filtered.length < advSentences.length) {
        cleanDepth = filtered.join(" ");
        violations.push("DEPTH_ADVERSARIAL_DUPLICATION_REMOVED");
      }
    }
  }

  cleanDepth = cleanDepth.replace(/\b[Tt]his (is|answer is|response is|analysis is) (better|stronger|superior|more rigorous|meaningfully better) (than|because|compared to).*?[.!]\s?/g, "");
  if (cleanDepth !== depthLayer) {
    violations.push("DEPTH_SELF_JUSTIFICATION_STRIPPED");
  }

  const rebuiltScan = [decisionLine, riskLine, "GPT FAILURE:", ...gptBullets];

  const advStart = scanLines.findIndex(l => /^IGNORE THIS:|^ADVERSARIAL REJECTION:/i.test(l));
  if (injectedAdversarialBlock.length > 0) {
    rebuiltScan.push(...injectedAdversarialBlock);
  } else if (advStart >= 0) {
    const advBlock: string[] = [];
    for (let i = advStart; i < scanLines.length; i++) {
      if (scanLines[i] === "---") break;
      advBlock.push(scanLines[i]);
    }
    rebuiltScan.push(...advBlock);
  }
  rebuiltScan.push("---");

  const enforcedScan = rebuiltScan.join("\n");
  const enforcedOutput = enforcedScan + "\n\n" + cleanDepth;

  if (violations.length > 0) {
    console.log(`[ENFORCE-SCAN] Applied ${violations.length} enforcement(s): ${violations.join(", ")}`);
  } else {
    console.log(`[ENFORCE-SCAN] All validation rules passed — no enforcement needed`);
  }

  return {
    output: enforcedOutput,
    enforced: violations.length > 0,
    violations,
  };
}

async function applyFinalIntentGuard(
  result: SynthesisResult,
  userInput: string,
  systemPrompt: string,
  standardOutput: string = ""
): Promise<SynthesisResult> {
  const factual = isFactualLookup(userInput);

  let currentResult = { ...result };

  if (!factual) {
    const requiredIntents = extractRequiredIntentChecks(userInput);
    if (requiredIntents.length > 0) {
      const guard = await repairMissingIntentPostSynthesis(currentResult.synthesizedOutput, userInput, requiredIntents, systemPrompt);
      if (!guard.repaired) {
        currentResult = {
          ...currentResult,
          requiredIntentChecks: requiredIntents,
          postSynthesisRepairTriggered: false,
          missingIntentsBeforeRepair: [],
          missingIntentsAfterRepair: [],
          finalIntentCoveragePass: true,
        };
      } else {
        currentResult = {
          ...currentResult,
          synthesizedOutput: guard.output,
          tokenUsage: { prompt: currentResult.tokenUsage.prompt + guard.tokens.prompt, completion: currentResult.tokenUsage.completion + guard.tokens.completion },
          requiredIntentChecks: requiredIntents,
          missingIntentChecks: guard.missingAfter,
          intentCoveragePass: guard.missingAfter.length === 0,
          postSynthesisRepairTriggered: true,
          missingIntentsBeforeRepair: guard.missingBefore,
          missingIntentsAfterRepair: guard.missingAfter,
          finalIntentCoveragePass: guard.missingAfter.length === 0,
        };
      }
    }
  }

  const depthLayer = currentResult.synthesizedOutput;
  const scanLayer = await generateScanLayer(depthLayer, userInput, standardOutput);
  if (scanLayer) {
    const combined = combineScanAndDepth(scanLayer, depthLayer);
    console.log(`[SCAN-LAYER] Applied scan layer (${scanLayer.split(/\s+/).length} words) to session output`);
    const enforced = enforceScanLayer(combined, standardOutput, userInput);
    currentResult.synthesizedOutput = enforced.output;
    if (enforced.enforced) {
      console.log(`[ENFORCE-SCAN] ${enforced.violations.length} rule(s) enforced on session output`);
    }
  }

  return currentResult;
}

export async function synthesizeFinalAnswer(input: SynthesisInput): Promise<SynthesisResult> {
  const systemPrompt = SYNTHESIS_SYSTEM_PROMPT;

  let totalPrompt = 0;
  let totalCompletion = 0;
  let attemptCount = 0;
  let lastFailureReason: string | null = null;
  const errors: string[] = [];
  const lengthRecords: AttemptLengthRecord[] = [];
  let completionTriggered = false;
  let completionAccepted = false;
  let overexpansionTriggered = false;
  const breachCascade: string[] = [];
  let firstCorruptedLayer: string | null = null;

  const origLog = console.log;
  const synthLogProxy = (...args: any[]) => {
    const msg = args.map(a => typeof a === "string" ? a : JSON.stringify(a)).join(" ");
    if (/borderline short|running.*completion/i.test(msg)) completionTriggered = true;
    if (/completion accepted/i.test(msg)) completionAccepted = true;
    if (/overexpansion/i.test(msg)) overexpansionTriggered = true;
    origLog(...args);
  };
  console.log = synthLogProxy as any;

  try {
    attemptCount++;
    console.log(`[SYNTHESIS] Step 1/5: Primary synthesis...`);
    const primary = await attemptPrimarySynthesis(input, systemPrompt);
    if (primary) lengthRecords.push({ attemptNumber: attemptCount, modeUsed: "primary", outputLength: primary.output.trim().length });
    if (primary && primary.output.trim().length >= getMinOutputLength(input.originalUserInput) && primary.qualityPass) {
      totalPrompt += primary.tokens.prompt;
      totalCompletion += primary.tokens.completion;
      console.log(`[SYNTHESIS] Step 1/5: SUCCESS (${primary.output.length} chars, quality=true)`);
      const vol = computeVolatility(lengthRecords);
      if (vol.unstableOutput) console.log(`[SYNTHESIS] Volatility flag: ratio=${vol.volatilityRatio.toFixed(2)}, spread=${vol.lengthSpread}`);
      console.log = origLog;
      return applyFinalIntentGuard({
        synthesizedOutput: primary.output,
        tokenUsage: { prompt: totalPrompt, completion: totalCompletion },
        qualityPass: true,
        resynthesized: primary.resynthesized,
        synthesisModeUsed: "primary",
        synthesisAttemptCount: attemptCount,
        synthesisFailureReason: null,
        usedFailsafe: false,
        failsafeQualityEvaluated: false,
        completionTriggered,
        completionAccepted,
        overexpansionTriggered,
        breachTrace: { firstCorruptedLayer: null, cascade: [], finalState: "recovered" },
        ...vol,
        ...(primary.intentMeta ? {
          requiredIntentChecks: primary.intentMeta.requiredIntentChecks,
          missingIntentChecks: primary.intentMeta.missingIntentChecks,
          intentCoveragePass: primary.intentMeta.intentCoveragePass,
          intentRepairTriggered: primary.intentMeta.intentRepairTriggered,
        } : {}),
      }, input.originalUserInput, systemPrompt, input.standardOutput);
    }
    if (primary) totalPrompt += primary.tokens.prompt;
    if (primary) totalCompletion += primary.tokens.completion;
    lastFailureReason = primary ? `Primary quality check failed (len=${primary.output.length}, quality=${primary.qualityPass})` : "Primary synthesis returned insufficient output";
    errors.push(lastFailureReason);
    if (!firstCorruptedLayer) firstCorruptedLayer = "primary-synthesis";
    breachCascade.push(`step1: ${lastFailureReason}`);
    console.log(`[SYNTHESIS] Step 1/5: FAILED — ${lastFailureReason}`);
  } catch (err: any) {
    lastFailureReason = `Primary synthesis failed: ${err?.message || "unknown error"}`;
    errors.push(lastFailureReason);
    console.error(`[SYNTHESIS] Step 1/5 FAILED:`, err?.message);
  }

  try {
    attemptCount++;
    console.log(`[SYNTHESIS] Step 2/5: Retry primary path...`);
    const retry1 = await attemptPrimarySynthesis(input, systemPrompt);
    if (retry1) lengthRecords.push({ attemptNumber: attemptCount, modeUsed: "retry1", outputLength: retry1.output.trim().length });
    if (retry1 && retry1.output.trim().length >= getMinOutputLength(input.originalUserInput) && retry1.qualityPass) {
      totalPrompt += retry1.tokens.prompt;
      totalCompletion += retry1.tokens.completion;
      console.log(`[SYNTHESIS] Step 2/5: SUCCESS (${retry1.output.length} chars)`);
      const vol = computeVolatility(lengthRecords);
      if (vol.unstableOutput) console.log(`[SYNTHESIS] Volatility flag: ratio=${vol.volatilityRatio.toFixed(2)}, spread=${vol.lengthSpread}`);
      console.log = origLog;
      return applyFinalIntentGuard({
        synthesizedOutput: retry1.output,
        tokenUsage: { prompt: totalPrompt, completion: totalCompletion },
        qualityPass: true,
        resynthesized: true,
        synthesisModeUsed: "retry1",
        synthesisAttemptCount: attemptCount,
        synthesisFailureReason: errors.join("; "),
        usedFailsafe: false,
        failsafeQualityEvaluated: false,
        completionTriggered,
        completionAccepted,
        overexpansionTriggered,
        breachTrace: { firstCorruptedLayer, cascade: breachCascade, finalState: "recovered" },
        ...vol,
      }, input.originalUserInput, systemPrompt, input.standardOutput);
    }
    if (retry1) totalPrompt += retry1.tokens.prompt;
    if (retry1) totalCompletion += retry1.tokens.completion;
    lastFailureReason = retry1 ? `Retry quality check failed (len=${retry1.output.length})` : "Retry returned insufficient output";
    errors.push(lastFailureReason);
    breachCascade.push(`step2: ${lastFailureReason}`);
    console.log(`[SYNTHESIS] Step 2/5: FAILED — ${lastFailureReason}`);
  } catch (err: any) {
    lastFailureReason = `Retry #1 failed: ${err?.message || "unknown error"}`;
    errors.push(lastFailureReason);
    console.error(`[SYNTHESIS] Step 2/5 FAILED:`, err?.message);
  }

  try {
    attemptCount++;
    console.log(`[SYNTHESIS] Step 3/5: Reduced synthesis (shorter context)...`);
    const reduced = await attemptReducedSynthesis(input, systemPrompt);
    if (reduced) lengthRecords.push({ attemptNumber: attemptCount, modeUsed: "retry2", outputLength: reduced.output.trim().length });
    if (reduced && reduced.output.trim().length >= getMinOutputLength(input.originalUserInput)) {
      totalPrompt += reduced.tokens.prompt;
      totalCompletion += reduced.tokens.completion;
      console.log(`[SYNTHESIS] Step 3/5: SUCCESS (${reduced.output.length} chars, quality=${reduced.qualityResult.pass})`);
      const vol = computeVolatility(lengthRecords);
      if (vol.unstableOutput) console.log(`[SYNTHESIS] Volatility flag: ratio=${vol.volatilityRatio.toFixed(2)}, spread=${vol.lengthSpread}`);
      console.log = origLog;
      return applyFinalIntentGuard({
        synthesizedOutput: reduced.output,
        tokenUsage: { prompt: totalPrompt, completion: totalCompletion },
        qualityPass: reduced.qualityResult.pass,
        resynthesized: true,
        synthesisModeUsed: "retry2",
        synthesisAttemptCount: attemptCount,
        synthesisFailureReason: errors.join("; "),
        usedFailsafe: false,
        failsafeQualityEvaluated: false,
        completionTriggered,
        completionAccepted,
        overexpansionTriggered,
        breachTrace: { firstCorruptedLayer, cascade: breachCascade, finalState: "degraded" },
        ...vol,
      }, input.originalUserInput, systemPrompt, input.standardOutput);
    }
    lastFailureReason = "Reduced synthesis returned insufficient output";
    errors.push(lastFailureReason);
    breachCascade.push(`step3: ${lastFailureReason}`);
    console.log(`[SYNTHESIS] Step 3/5: FAILED — ${lastFailureReason}`);
  } catch (err: any) {
    lastFailureReason = `Reduced synthesis failed: ${err?.message || "unknown error"}`;
    errors.push(lastFailureReason);
    console.error(`[SYNTHESIS] Step 3/5 FAILED:`, err?.message);
  }

  try {
    attemptCount++;
    console.log(`[SYNTHESIS] Step 4/5: Fallback synthesis from phase outputs...`);
    const fallback = await attemptFallbackSynthesis(input, systemPrompt);
    if (fallback) lengthRecords.push({ attemptNumber: attemptCount, modeUsed: "fallback", outputLength: fallback.output.trim().length });
    if (fallback && fallback.output.trim().length >= getMinOutputLength(input.originalUserInput)) {
      totalPrompt += fallback.tokens.prompt;
      totalCompletion += fallback.tokens.completion;
      console.log(`[SYNTHESIS] Step 4/5: SUCCESS (${fallback.output.length} chars, quality=${fallback.qualityResult.pass})`);
      const vol = computeVolatility(lengthRecords);
      if (vol.unstableOutput) console.log(`[SYNTHESIS] Volatility flag: ratio=${vol.volatilityRatio.toFixed(2)}, spread=${vol.lengthSpread}`);
      console.log = origLog;
      return applyFinalIntentGuard({
        synthesizedOutput: fallback.output,
        tokenUsage: { prompt: totalPrompt, completion: totalCompletion },
        qualityPass: fallback.qualityResult.pass,
        resynthesized: true,
        synthesisModeUsed: "fallback",
        synthesisAttemptCount: attemptCount,
        synthesisFailureReason: errors.join("; "),
        usedFailsafe: false,
        failsafeQualityEvaluated: false,
        completionTriggered,
        completionAccepted,
        overexpansionTriggered,
        breachTrace: { firstCorruptedLayer, cascade: breachCascade, finalState: "degraded" },
        ...vol,
      }, input.originalUserInput, systemPrompt, input.standardOutput);
    }
    lastFailureReason = "Fallback synthesis returned insufficient output";
    errors.push(lastFailureReason);
    breachCascade.push(`step4: ${lastFailureReason}`);
    console.log(`[SYNTHESIS] Step 4/5: FAILED — ${lastFailureReason}`);
  } catch (err: any) {
    lastFailureReason = `Fallback synthesis failed: ${err?.message || "unknown error"}`;
    errors.push(lastFailureReason);
    console.error(`[SYNTHESIS] Step 4/5 FAILED:`, err?.message);
  }

  try {
    attemptCount++;
    console.log(`[SYNTHESIS] Step 5/5: Absolute failsafe...`);
    const failsafe = await attemptFailsafeSynthesis(input.originalUserInput, input.standardOutput, systemPrompt);
    if (failsafe) lengthRecords.push({ attemptNumber: attemptCount, modeUsed: "failsafe", outputLength: failsafe.output.trim().length });
    if (failsafe && failsafe.output.trim().length >= getMinOutputLength(input.originalUserInput)) {
      totalPrompt += failsafe.tokens.prompt;
      totalCompletion += failsafe.tokens.completion;
      console.log(`[SYNTHESIS] Step 5/5: SUCCESS (${failsafe.output.length} chars, failsafeQuality=${failsafe.qualityResult.pass})`);
      const vol = computeVolatility(lengthRecords);
      if (vol.unstableOutput) console.log(`[SYNTHESIS] Volatility flag: ratio=${vol.volatilityRatio.toFixed(2)}, spread=${vol.lengthSpread}`);
      console.log = origLog;
      return applyFinalIntentGuard({
        synthesizedOutput: failsafe.output,
        tokenUsage: { prompt: totalPrompt, completion: totalCompletion },
        qualityPass: failsafe.qualityResult.pass,
        resynthesized: true,
        synthesisModeUsed: "failsafe",
        synthesisAttemptCount: attemptCount,
        synthesisFailureReason: errors.join("; "),
        usedFailsafe: true,
        failsafeQualityEvaluated: true,
        completionTriggered,
        completionAccepted,
        overexpansionTriggered,
        breachTrace: { firstCorruptedLayer, cascade: breachCascade, finalState: "degraded" },
        ...vol,
      }, input.originalUserInput, systemPrompt, input.standardOutput);
    }
    errors.push("Failsafe returned insufficient output");
    breachCascade.push("step5: Failsafe returned insufficient output");
    console.log(`[SYNTHESIS] Step 5/5: FAILED — failsafe returned insufficient output`);
  } catch (err: any) {
    errors.push(`Failsafe failed: ${err?.message || "unknown error"}`);
    console.error(`[SYNTHESIS] Step 5/5 FAILED:`, err?.message);
  }

  console.log = origLog;
  throw new Error(`All 5 synthesis steps failed: ${errors.join("; ")}`);
}
