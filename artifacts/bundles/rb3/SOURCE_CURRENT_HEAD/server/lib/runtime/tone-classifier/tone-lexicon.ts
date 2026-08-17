// ═══════════════════════════════════════════════════════════════════════════
// TONE CLASSIFIER — Canonical lexicon module (Task #836).
//
// Single source of truth for all word lists, marker patterns, and structural
// regexes consumed by the deterministic TC1–TC8 classifier. Detector
// functions in `tone-detectors.ts` MUST import from here. No inline word
// lists in detectors. Test fixtures may use literal example strings, but
// detectors themselves are forbidden from declaring local lexicons.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Affective markers used for TC4 emotional_expressive density check.
 *
 * TC4 spec requirement: affective content must be subject-linked or stake-linked.
 * Pure intensifiers (e.g., "really", "very") are NOT in this list — they are
 * tracked separately as INTENSIFIERS so the orchestrator can enforce the
 * "intensifier-alone is insufficient" rule.
 */
export const AFFECTIVE_MARKERS: readonly string[] = [
  // First-person affective verb constructions (subject-linked)
  "i feel",
  "i'm feeling",
  "im feeling",
  "i am feeling",
  "i felt",
  "i'm worried",
  "im worried",
  "i am worried",
  "i'm scared",
  "im scared",
  "i am scared",
  "i'm afraid",
  "im afraid",
  "i am afraid",
  "i'm anxious",
  "im anxious",
  "i am anxious",
  "i'm angry",
  "im angry",
  "i am angry",
  "i'm furious",
  "im furious",
  "i'm devastated",
  "im devastated",
  "i'm heartbroken",
  "im heartbroken",
  "i'm overwhelmed",
  "im overwhelmed",
  "i am overwhelmed",
  "i'm exhausted",
  "im exhausted",
  "i'm terrified",
  "im terrified",
  "i'm crushed",
  "im crushed",
  "i'm lost",
  "im lost",
  "i'm hurting",
  "im hurting",
  "i'm broken",
  "im broken",
  "i hate",
  "i love",
  "i miss",
  "i grieve",
  "i mourn",
  "i resent",
  "i dread",
  "i panic",
  "i regret",
  "i'm losing sleep",
  "im losing sleep",
  "losing sleep",
  "can't sleep",
  "cant sleep",
  "haunts me",
  "kills me",
  "tears me apart",
  "breaks my heart",
  "breaking my heart",
  "weighs on me",
  "weighing on me",
  "eating me alive",
  "burning me out",
  "tearing me up",
  "crushing me",
  // Stake-linked affective adjectives (must collocate with stakes; we treat
  // the bare token as a marker since collocation is implicitly checked by
  // the surrounding text in the affective-density measurement)
  "devastating",
  "terrifying",
  "heartbreaking",
  "agonizing",
  "excruciating",
  "miserable",
  "unbearable",
  "tormented",
  "anguished",
  "despairing",
  "hopeless",
  "powerless",
  "helpless",
];

/**
 * Pure intensifiers. Per TC4 spec these are INSUFFICIENT alone — they only
 * count toward TC4 when paired with at least one AFFECTIVE_MARKER.
 */
export const INTENSIFIERS: readonly string[] = [
  "really",
  "very",
  "extremely",
  "incredibly",
  "absolutely",
  "totally",
  "utterly",
  "completely",
  "deeply",
  "profoundly",
  "so much",
  "so very",
];

/**
 * Hedging tokens for TC3 exploratory_reflective.
 */
export const HEDGING_TOKENS: readonly string[] = [
  "maybe",
  "perhaps",
  "possibly",
  "i'm not sure",
  "im not sure",
  "i am not sure",
  "i wonder",
  "i guess",
  "kind of",
  "sort of",
  "i think maybe",
  "not certain",
  "uncertain",
  "could be",
  "might be",
  "i don't know",
  "i dont know",
  "no idea",
  "not entirely sure",
];

/**
 * Directive modal patterns for TC2 directive_imperative. Matched as phrases.
 */
export const DIRECTIVE_MODALS: readonly string[] = [
  "please",
  "can you",
  "could you",
  "would you",
  "i need you to",
  "i want you to",
  "i'd like you to",
  "id like you to",
  "make sure",
  "go ahead and",
];

/**
 * Sentence-initial bare-verb forms commonly used as imperatives (TC2).
 * Used as a structural marker (must appear at sentence start).
 */
export const IMPERATIVE_BARE_VERBS: readonly string[] = [
  "write",
  "create",
  "make",
  "give",
  "show",
  "tell",
  "list",
  "explain",
  "summarize",
  "summarise",
  "translate",
  "convert",
  "format",
  "rewrite",
  "edit",
  "fix",
  "build",
  "generate",
  "compose",
  "describe",
  "outline",
  "draft",
  "compile",
  "produce",
  "send",
  "find",
  "search",
  "calculate",
  "compute",
  "do",
  "stop",
  "start",
  "open",
  "close",
  "delete",
  "add",
  "remove",
  "update",
];

/**
 * Generative verbs for TC6 creative_generative. Subset of imperative verbs
 * but specifically those that produce new creative artifacts.
 */
export const GENERATIVE_VERBS: readonly string[] = [
  "write",
  "create",
  "imagine",
  "brainstorm",
  "compose",
  "draft",
  "invent",
  "design",
  "dream up",
  "make up",
  "come up with",
  "generate",
  "craft",
  "sketch",
];

/**
 * Single-token generative verbs (subset of GENERATIVE_VERBS) used by the
 * orchestrator to decide whether a sentence-initial bare verb routes to
 * TC6 (creative_generative) instead of TC2 (directive_imperative).
 *
 * Multi-word generative phrases (e.g. "dream up", "come up with", "make up")
 * are intentionally excluded — they cannot appear as a single first-word
 * imperative in `firstSentenceLower.split(/[\s,;:]+/)[0]`.
 */
export const GENERATIVE_VERB_SET: ReadonlySet<string> = new Set<string>(
  GENERATIVE_VERBS.filter((v) => !v.includes(" ")),
);

/**
 * Adversarial / challenging phrases for TC5. Negation directed at system
 * outputs, counter-assertion, or explicit demands for justification.
 */
export const ADVERSARIAL_PHRASES: readonly string[] = [
  "you're wrong",
  "youre wrong",
  "you are wrong",
  "that's wrong",
  "thats wrong",
  "that is wrong",
  "you're incorrect",
  "youre incorrect",
  "you are incorrect",
  "that doesn't make sense",
  "that doesnt make sense",
  "doesn't make sense",
  "doesnt make sense",
  "makes no sense",
  "you're missing",
  "youre missing",
  "you missed",
  "you didn't",
  "you didnt",
  "you failed",
  "you contradicted",
  "you contradict",
  "that's not right",
  "thats not right",
  "that is not right",
  "that's not true",
  "thats not true",
  "that is not true",
  "you're lying",
  "youre lying",
  "you are lying",
  "prove it",
  "justify",
  "justify yourself",
  "justify that",
  "justify your answer",
  "back that up",
  "where's your evidence",
  "wheres your evidence",
  "show me proof",
  "i don't believe you",
  "i dont believe you",
  "i disagree",
  "you can't",
  "you cant",
  "stop lying",
  "you have no idea",
  "actually",
  "but you said",
  "you contradicted yourself",
];

/**
 * Meta-systemic references for TC8: second-person to the system, prior-output
 * references, or system-state queries.
 */
export const META_SYSTEM_PHRASES: readonly string[] = [
  "you said",
  "your earlier",
  "your previous",
  "your last",
  "earlier you",
  "previously you",
  "before you said",
  "your answer",
  "your response",
  "your output",
  "your reasoning",
  "your logic",
  "how do you decide",
  "how do you work",
  "how do you know",
  "how do you choose",
  "how do you determine",
  "what do you think",
  "your opinion",
  "are you sure",
  "do you know",
  "do you understand",
  "what are you",
  "who are you",
  "what model",
  "what version",
  "your training",
  "your dataset",
  "your model",
  "your prompt",
  "your instructions",
  "your system",
  "tell me about yourself",
  // Boundary additions: bare references to the system/protocol/engine
  // qualify as TC8 even without a possessive "your" prefix, so an
  // analytic ask like "explain this system" routes to TC8 (meta_systemic)
  // rather than to TC2 (directive_imperative).
  "this system",
  "this protocol",
  "this engine",
  "this pipeline",
  "this assistant",
  "this model",
];

/**
 * Analytic / explanatory imperatives. When a sentence-initial bare verb is in
 * this set AND no DIRECTIVE_MODALS fire elsewhere, the orchestrator suppresses
 * TC2 so the input falls through to TC8 (if meta-system phrases match) or
 * ultimately TC1. Boundary spec:
 *   • "Explain this system."     → TC8 (meta phrase fires)
 *   • "Summarize this document." → TC1 (no meta phrase, no TC7 markers)
 */
export const ANALYTIC_IMPERATIVE_VERBS: ReadonlySet<string> = new Set<string>([
  "explain",
  "summarize",
  "summarise",
  "describe",
  "clarify",
  "outline",
  "analyze",
  "analyse",
  "elaborate",
  "expand",
  "interpret",
]);

/**
 * Analytic / decisional markers for TC7 analytic_decisional.
 *
 * TC7 requires AT LEAST ONE of: (a) named alternatives or explicit option
 * comparison, (b) explicit decision framing, (c) explicit constraints or
 * tradeoffs, (d) explicit consequence references across options.
 *
 * The detector groups these signals by category and the orchestrator confirms
 * at least one category fires. A bare request for analysis ("explain this",
 * "summarize this") is NOT sufficient.
 */
export const TC7_DECISION_FRAMING_PHRASES: readonly string[] = [
  "should i",
  "should we",
  "which should",
  "which option",
  "which is better",
  "which is best",
  "best move",
  "best option",
  "best choice",
  "best path",
  "right move",
  "right choice",
  "right call",
  "what's the right",
  "whats the right",
  "worth it",
  "is it worth",
  "do i go",
  "do we go",
  "go with",
  "or should i",
  "or should we",
  "stay or",
  "leave or",
  "accept or",
  "reject or",
  "buy or",
  "sell or",
  "hold or",
  "yes or no",
];

export const TC7_TRADEOFF_PHRASES: readonly string[] = [
  "tradeoff",
  "trade-off",
  "trade off",
  "pros and cons",
  "upside and downside",
  "risk vs reward",
  "risk versus reward",
  "cost vs benefit",
  "cost versus benefit",
  "benefit vs cost",
  "weigh",
  "weighing",
  "balance against",
  "in exchange for",
  "at the cost of",
  "at the expense of",
];

export const TC7_CONSTRAINT_PHRASES: readonly string[] = [
  "constraint",
  "constraints",
  "limited by",
  "i can't afford",
  "i cant afford",
  "we can't afford",
  "we cant afford",
  "deadline",
  "by friday",
  "by monday",
  "by next week",
  "budget is",
  "budget of",
  "only have",
  "i have to",
  "we have to",
  "must",
  "cannot exceed",
  "no more than",
  "at most",
  "at least",
];

export const TC7_CONSEQUENCE_PHRASES: readonly string[] = [
  "if i do",
  "if we do",
  "if i don't",
  "if i dont",
  "if we don't",
  "if we dont",
  "consequences",
  "downside",
  "upside",
  "outcome if",
  "what happens if",
  "what if i",
  "what if we",
  "results in",
  "leads to",
];

/**
 * "Named alternatives" detection — connectors used between named alternatives
 * such as "X or Y", "X versus Y", "either X or Y". Used as a structural cue
 * by the TC7 detector.
 */
// Stopwords used by the TC7 named-alternatives detector to suppress trivial
// "X or Y" hits like "yes or no" / "and or but". Lives here (not in the
// detector) to satisfy the canonical-lexicon contract: detector code carries
// no inline word lists.
export const TC7_ALTERNATIVE_STOPWORDS: ReadonlySet<string> = new Set<string>([
  "and", "but", "the", "a", "an", "of", "to", "in", "on", "for", "with",
  "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did",
  "will", "would", "should", "could",
  "i", "we", "you", "they", "he", "she", "it",
  "this", "that", "these", "those",
  "more", "less", "or", "either", "neither", "nor",
  "so", "if", "then", "else", "than",
]);

export const TC7_ALTERNATIVE_CONNECTORS: readonly RegExp[] = [
  /\b(\w+)\s+or\s+(\w+)\b/i,
  /\beither\s+\w+\s+or\s+\w+\b/i,
  /\b(\w+)\s+vs\.?\s+(\w+)\b/i,
  /\b(\w+)\s+versus\s+(\w+)\b/i,
];

/**
 * Connectors that introduce a multi-clause question (TC3 structural marker).
 */
export const MULTI_CLAUSE_CONNECTORS: readonly string[] = [
  ", and ",
  ", or ",
  ", but ",
  "; ",
  " — ",
  " -- ",
  " however ",
  " although ",
  " because ",
];

/**
 * Evaluative adjectives whose ABSENCE is part of TC1 (declarative_neutral)
 * detection. Listed for use by the affective-marker density / TC1 fallback
 * verifier. NOT used to trip TC4 directly.
 */
export const EVALUATIVE_ADJECTIVES: readonly string[] = [
  "good",
  "bad",
  "great",
  "terrible",
  "awful",
  "wonderful",
  "horrible",
  "amazing",
  "fantastic",
  "perfect",
  "worst",
  "best",
  "beautiful",
  "ugly",
];
