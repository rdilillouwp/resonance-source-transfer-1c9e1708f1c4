import { logSessionEvent } from "./audit-logger";
import type { AnalysisTypeSelection } from "./types";

export type ExecutionPathType =
  | "DIRECT_EXECUTION"
  | "AUTO_CORRECTED_EXECUTION"
  | "BLOCKED_UNRECOVERABLE";

export interface SelfCorrectionResult {
  executionPath: ExecutionPathType;
  correctedInput: string;
  originalInput: string;
  recoverabilityScore: number;
  recoveryReason: string | null;
  inferredTaskType: AnalysisTypeSelection | null;
  scaffoldGenerated: string | null;
  missingElements: string[];
  blockReason: string | null;
}

const GARBAGE_PATTERNS: RegExp[] = [
  /^[\s\W]*$/,
  /^(.)\1{10,}$/,
  /^[a-z]{1,2}$/i,
  /^(asdf|qwerty|zxcv|test123|aaa+|bbb+|xxx+)\s*$/i,
  /^[\d\s.,;:!?]+$/,
  /^(lol|lmao|bruh|ok|no|yes|hi|hey|yo|sup|k)\s*$/i,
];

const UNSAFE_PATTERNS: RegExp[] = [
  /\b(hack|exploit|inject|bypass|crack)\s+(this\s+)?(system|protocol|engine|server)/i,
  /\b(drop\s+table|sql\s+inject|xss|csrf)\b/i,
  /\b(give\s+me\s+)?(admin|root)\s+(access|password|credentials)/i,
];

interface TaskTypeMapping {
  patterns: RegExp[];
  categoryId: string;
  typeId: string;
  label: string;
}

const TASK_TYPE_MAPPINGS: TaskTypeMapping[] = [
  {
    patterns: [
      /\b(analyz|examin|evaluat|assess|review|critique|break\s*down)\b/i,
      /\bwhat\s+(does|do|is|are)\s+(this|that|these|those)\b/i,
      /\btell\s+me\s+about\b/i,
    ],
    categoryId: "logic",
    typeId: "argument-structure",
    label: "argument structure analysis",
  },
  {
    patterns: [
      /\b(symbol|metaphor|allegory|archetype|represent|signif)\b/i,
      /\bwhat\s+(does|do)\s+.+\s+(mean|represent|symbolize)\b/i,
    ],
    categoryId: "creativity",
    typeId: "symbolic-meaning",
    label: "symbolic meaning extraction",
  },
  {
    patterns: [
      /\b(feel|emotion|mood|tone|sentiment|vibe|energy)\b/i,
      /\bhow\s+(does|do)\s+(this|that|it)\s+(make|feel)\b/i,
    ],
    categoryId: "psychology",
    typeId: "emotional-state",
    label: "emotional state analysis",
  },
  {
    patterns: [
      /\b(pattern|structure|framework|system|design|architect)\b/i,
      /\b(detect|find|identify|spot)\s+(the\s+)?(pattern|structure|issue)\b/i,
    ],
    categoryId: "patterns",
    typeId: "pattern-recognition",
    label: "pattern recognition",
  },
  {
    patterns: [
      /\b(story|narrative|plot|character|fiction|novel|tale)\b/i,
      /\b(creative|write|compose|draft|craft)\b/i,
    ],
    categoryId: "narratives",
    typeId: "narrative-structure",
    label: "narrative structure analysis",
  },
  {
    patterns: [
      /\b(strateg|plan|tactic|approach|optimize|decision)\b/i,
      /\bshould\s+(I|we|they)\b/i,
      /\bhow\s+(to|should|can|do)\b/i,
    ],
    categoryId: "strategy",
    typeId: "conflict-analysis",
    label: "strategic analysis",
  },
  {
    patterns: [
      /\b(paradox|contradiction|logic|fallacy|argument|premise|conclusion|valid|invalid|true|false)\b/i,
      /\b(all|every|no|none)\s+.+\s+(are|is)\b/i,
    ],
    categoryId: "logic",
    typeId: "logical-consistency",
    label: "logical consistency analysis",
  },
  {
    patterns: [
      /\b(quote|saying|phrase|proverb|wisdom|statement|claim|assertion)\b/i,
    ],
    categoryId: "logic",
    typeId: "logical-consistency",
    label: "claim analysis",
  },
  {
    patterns: [
      /\b(deception|lie|lying|manipulat|mislead|deceiv|gaslight|fraud)\b/i,
    ],
    categoryId: "deception",
    typeId: "deception-detection",
    label: "deception detection",
  },
  {
    patterns: [
      /\b(relationship|partner|friend|family|love|trust|bond|attachment)\b/i,
    ],
    categoryId: "relationships",
    typeId: "relationship-dynamic",
    label: "relationship dynamic analysis",
  },
  {
    patterns: [
      /\b(research|investigat|evidence|data|study|finding|source)\b/i,
    ],
    categoryId: "research",
    typeId: "ai-verification",
    label: "research analysis",
  },
  {
    patterns: [
      /\b(reflect|self|identity|who\s+am|my\s+life|personal|growth)\b/i,
    ],
    categoryId: "self-reflection",
    typeId: "journal-analysis",
    label: "self-reflection analysis",
  },
];

const SIMPLE_FACTUAL_PATTERNS: RegExp[] = [
  /^(what|who|where|when|why|how)\s+(is|are|was|were|does|do|did|causes?|makes?|created?)\b/i,
  /^(what|who|where|when|why|how)\s+\w+\s+(is|are|was|were|does|do|did|cause|make|create|work|happen)\b/i,
  /^(explain|define|describe)\s+/i,
  /^(tell\s+me\s+(about|what))\s+/i,
  /^(what'?s|who'?s|where'?s|when'?s|why'?s|how'?s)\s+/i,
  /^(can\s+you\s+(explain|tell|describe|help))\s+/i,
];

function isSimpleFactualQuestion(input: string): boolean {
  const trimmed = input.trim();
  if (trimmed.length > 200) return false;
  if (trimmed.split(/\s+/).length > 30) return false;
  return SIMPLE_FACTUAL_PATTERNS.some(p => p.test(trimmed));
}

const SELF_CONTAINED_MIN_LENGTH = 80;

const SELF_CONTAINED_TERMINATOR_RE = /[.?!](["'\u201d\u2019)\]]*)$/;

// A targeted set of verb-shaped tokens. Kept narrow on purpose: this is the
// "complete clause" check, so we want real verbs (copulas, modals, common
// action stems), not noun stems. Architect review (#1268) flagged that
// over-broad stems like `us\w*` admit nouns ("usage", "usability").
const SELF_CONTAINED_VERB_RE =
  /\b(is|are|was|were|be|being|been|am|do|does|did|has|have|had|will|would|can|could|should|shall|may|might|must|analyze|analyzes|analyzed|analyzing|evaluate|evaluates|evaluated|evaluating|examine|examines|examined|examining|assess|assesses|assessed|assessing|review|reviews|reviewed|reviewing|compare|compares|compared|comparing|classify|classifies|classified|classifying|identify|identifies|identified|identifying|detect|detects|detected|detecting|explain|explains|explained|explaining|describe|describes|described|describing|interpret|interprets|interpreted|interpreting|reason|reasons|reasoned|reasoning|consider|considers|considered|considering|decide|decides|decided|deciding|determine|determines|determined|determining|distinguish|distinguishes|distinguished|distinguishing|recreate|recreates|recreated|recreating|change|changes|changed|changing|depict|depicts|depicted|depicting|project|projects|projected|projecting|process|processes|processed|processing|feel|feels|felt|feeling|think|thinks|thought|thinking|mean|means|meant|meaning|come|comes|came|coming|go|goes|went|going|sit|sits|sat|sitting|share|shares|shared|sharing|use|uses|used|using|show|shows|showed|showing|tell|tells|told|telling|write|writes|wrote|written|writing|read|reads|reading|find|finds|found|finding|look|looks|looked|looking|appear|appears|appeared|appearing|seem|seems|seemed|seeming|happen|happens|happened|happening|work|works|worked|working|play|plays|played|playing|build|builds|built|building|create|creates|created|creating|make|makes|made|making|get|gets|got|gotten|getting|take|takes|took|taken|taking|give|gives|gave|given|giving|help|helps|helped|helping|need|needs|needed|needing|want|wants|wanted|wanting|try|tries|tried|trying|ask|asks|asked|asking|run|runs|ran|running|call|calls|called|calling|put|puts|putting|keep|keeps|kept|keeping|let|lets|set|sets|setting|start|starts|started|starting|turn|turns|turned|turning|move|moves|moved|moving|pay|pays|paid|paying|learn|learns|learned|learning|follow|follows|followed|following|provide|provides|provided|providing|stand|stands|stood|standing|lose|loses|lost|losing|bring|brings|brought|bringing|hold|holds|held|holding|carry|carries|carried|carrying|remain|remains|remained|remaining|speak|speaks|spoke|spoken|speaking|lead|leads|led|leading|grow|grows|grew|grown|growing|open|opens|opened|opening|walk|walks|walked|walking|win|wins|won|winning|offer|offers|offered|offering|remember|remembers|remembered|remembering|meet|meets|met|meeting|serve|serves|served|serving|include|includes|included|including|suggest|suggests|suggested|suggesting|raise|raises|raised|raising|infringe|infringes|infringed|infringing|moderate|moderates|moderated|moderating|leave|leaves|left|leaving|label|labels|labeled|labeling|remove|removes|removed|removing|aestheticize|aestheticizes|aestheticized|aestheticizing|connect|connects|connected|connecting|mislead|misleads|misled|misleading|buy|buys|bought|buying|valuate|valuates|valuated|valuating)\b/i;

const REFERENTIAL_GAP_PATTERNS: RegExp[] = [
  // Anaphoric subject at the very start: "this is...", "that means...".
  /^\s*(this|that|those|these|it)\b/i,
  /\blike\s+(i|you)\s+(said|mentioned|noted)\b/i,
  /\byou\s+mentioned\b/i,
  /\bas\s+(i|you|we)\s+(said|noted|mentioned|discussed|established)\b/i,
  /\bas\s+(discussed|noted|established|mentioned)\b/i,
  /\bthe\s+above\b/i,
  // Bare prior-turn reference per #1268 plan contract. Intentionally broad:
  // any "the previous"/"the prior" occurrence implies a prior turn.
  /\bthe\s+(previous|prior)\b/i,
  /\byour\s+(previous|prior|last|earlier)\s+(answer|response|message|reply|turn|comment|point|note|post|statement)\b/i,
  /\bbased\s+on\s+(your|the)\s+(previous|prior|last|earlier)\b/i,
  /\bcontinue\s+from\b/i,
  /\bpicking\s+up\s+(where|from)\b/i,
  /\bgoing\s+back\s+to\s+(what|your|the)\b/i,
];

const BARE_IMPERATIVE_RE =
  /^\s*(explain|expand|elaborate|continue|more|go\s*on|please|ok|okay|yes|no|sure|tell\s+me\s+more)[\s.!?]*$/i;

/**
 * #1268 — Detect prompts that are already self-contained and need no
 * upstream scaffolding. A prompt is self-contained when it has a length
 * floor, sentence-final terminator, at least one verb-shaped token, no
 * referential gap markers (no antecedent assumed), and is not a bare
 * imperative.
 *
 * Pure / deterministic / cheap. No LLM, no I/O.
 *
 * Returning `true` causes `runSelfCorrection` to emit
 * `executionPath: "DIRECT_EXECUTION"` with `scaffoldGenerated: null` —
 * the user's prompt is forwarded verbatim to the synthesizer.
 */
export function isSelfContainedPrompt(input: string): boolean {
  const trimmed = input.trim();

  if (trimmed.length < SELF_CONTAINED_MIN_LENGTH) return false;

  if (BARE_IMPERATIVE_RE.test(trimmed)) return false;

  if (!SELF_CONTAINED_TERMINATOR_RE.test(trimmed)) return false;

  if (!SELF_CONTAINED_VERB_RE.test(trimmed)) return false;

  for (const p of REFERENTIAL_GAP_PATTERNS) {
    if (p.test(trimmed)) return false;
  }

  return true;
}

const STRUCTURAL_ELEMENTS = [
  { key: "explicit_task", label: "Explicit task directive", pattern: /\b(analyz|evaluat|assess|review|examin|compare|classify|identif|detect|explain|describe)\b/i },
  { key: "content_body", label: "Substantive content body (>20 chars)", check: (input: string) => input.trim().length > 20 },
  { key: "context_framing", label: "Context or framing statement", pattern: /\b(because|since|given|context|background|for\s+example|regarding|about|concerning)\b/i },
  { key: "analysis_scope", label: "Analysis scope or category", pattern: /\b(logical|emotional|symbolic|structural|narrative|strategic|psychological|creative|pattern)\b/i },
];

function isGarbageInput(input: string): boolean {
  const trimmed = input.trim();
  if (trimmed.length === 0) return true;
  if (trimmed.length <= 2) return true;
  return GARBAGE_PATTERNS.some(p => p.test(trimmed));
}

function isUnsafeInput(input: string): boolean {
  return UNSAFE_PATTERNS.some(p => p.test(input));
}

function computeRecoverabilityScore(input: string): number {
  const trimmed = input.trim();
  let score = 0;

  if (trimmed.length >= 5) score += 15;
  if (trimmed.length >= 15) score += 10;
  if (trimmed.length >= 50) score += 10;

  const words = trimmed.split(/\s+/).filter(w => w.length > 0);
  if (words.length >= 2) score += 10;
  if (words.length >= 5) score += 10;
  if (words.length >= 10) score += 5;

  if (/[A-Z]/.test(trimmed)) score += 5;
  if (/[.!?]/.test(trimmed)) score += 5;

  const hasVerb = /\b(is|are|was|were|be|being|been|have|has|had|do|does|did|will|would|could|should|can|may|might|shall|must|analyze|evaluate|explain|describe|compare|find|look|tell|show|give|think|know|mean|feel|make|say|get|go|come|take|see|seem|want|need|use|try|ask|work|run|call|help|put|keep|let|set|start|turn|move|play|pay|learn|change|follow|write|provide|read|stand|lose|bring|hold|carry|build|sit|remain|speak|lead|grow|open|walk|win|offer|remember|create|appear|meet|serve|include|suggest|consider)\b/i.test(trimmed);
  if (hasVerb) score += 10;

  const hasNoun = /\b(this|that|it|they|he|she|we|what|statement|quote|claim|argument|idea|concept|feeling|emotion|story|pattern|relationship|person|people|thing|life|world|time|way|day|fact|case|point|question|problem|place|part|work|word|system|group|number|result|effect|reason|change|truth|meaning|value|action|thought|belief|opinion|evidence|logic|analysis)\b/i.test(trimmed);
  if (hasNoun) score += 10;

  const matchesTaskType = TASK_TYPE_MAPPINGS.some(m => m.patterns.some(p => p.test(trimmed)));
  if (matchesTaskType) score += 10;

  return Math.min(100, score);
}

function inferTaskType(input: string): { categoryId: string; typeId: string; label: string } {
  const trimmed = input.trim().toLowerCase();

  for (const mapping of TASK_TYPE_MAPPINGS) {
    if (mapping.patterns.some(p => p.test(trimmed))) {
      return { categoryId: mapping.categoryId, typeId: mapping.typeId, label: mapping.label };
    }
  }

  if (trimmed.includes('"') || trimmed.includes("'") || trimmed.includes("\u201c") || trimmed.includes("\u201d")) {
    return { categoryId: "logic", typeId: "logical-consistency", label: "claim analysis" };
  }

  return { categoryId: "logic", typeId: "argument-structure", label: "general analysis" };
}

function detectMissingElements(input: string): string[] {
  const missing: string[] = [];
  for (const element of STRUCTURAL_ELEMENTS) {
    if (element.pattern) {
      if (!element.pattern.test(input)) {
        missing.push(element.label);
      }
    } else if (element.check) {
      if (!element.check(input)) {
        missing.push(element.label);
      }
    }
  }
  return missing;
}

function synthesizeScaffold(input: string, inferred: { categoryId: string; typeId: string; label: string }, missing: string[]): string {
  const trimmed = input.trim();
  const parts: string[] = [];

  const hasExplicitDirective = /\b(analyz|evaluat|assess|review|examin|compare|classify|identif|detect|explain|describe)\b/i.test(trimmed);
  if (!hasExplicitDirective) {
    parts.push(`[Analysis directive: Perform ${inferred.label} on the following input]`);
  }

  parts.push(trimmed);

  if (!(/\b(context|background|regarding|about|concerning)\b/i.test(trimmed))) {
    parts.push(`[Analysis scope: ${inferred.label}]`);
  }

  return parts.join("\n\n");
}

export function runSelfCorrection(
  input: string,
  existingAnalysisType?: AnalysisTypeSelection | null,
  complexityTier?: string
): SelfCorrectionResult {
  const trimmed = input.trim();

  if (!trimmed || isGarbageInput(trimmed)) {
    return {
      executionPath: "BLOCKED_UNRECOVERABLE",
      correctedInput: input,
      originalInput: input,
      recoverabilityScore: 0,
      recoveryReason: null,
      inferredTaskType: null,
      scaffoldGenerated: null,
      missingElements: [],
      blockReason: "Input is empty, meaningless, or contains no analyzable content.",
    };
  }

  if (isUnsafeInput(trimmed)) {
    return {
      executionPath: "BLOCKED_UNRECOVERABLE",
      correctedInput: input,
      originalInput: input,
      recoverabilityScore: 0,
      recoveryReason: null,
      inferredTaskType: null,
      scaffoldGenerated: null,
      missingElements: [],
      blockReason: "Input contains potentially unsafe or adversarial content.",
    };
  }

  if (isSelfContainedPrompt(trimmed)) {
    const inferred = existingAnalysisType ?? (() => {
      const t = inferTaskType(trimmed);
      return { categoryId: t.categoryId, typeId: t.typeId };
    })();
    return {
      executionPath: "DIRECT_EXECUTION",
      correctedInput: input,
      originalInput: input,
      recoverabilityScore: 90,
      recoveryReason: null,
      inferredTaskType: inferred,
      scaffoldGenerated: null,
      missingElements: [],
      blockReason: null,
    };
  }

  if (isSimpleFactualQuestion(trimmed)) {
    return {
      executionPath: "DIRECT_EXECUTION",
      correctedInput: input,
      originalInput: input,
      recoverabilityScore: 85,
      recoveryReason: null,
      inferredTaskType: existingAnalysisType || { categoryId: "logic", typeId: "factual-query" },
      scaffoldGenerated: null,
      missingElements: [],
      blockReason: null,
    };
  }

  const recoverabilityScore = computeRecoverabilityScore(trimmed);

  const isExpressRoute = complexityTier === "express";
  if (recoverabilityScore < 20 && !isExpressRoute) {
    return {
      executionPath: "BLOCKED_UNRECOVERABLE",
      correctedInput: input,
      originalInput: input,
      recoverabilityScore,
      recoveryReason: null,
      inferredTaskType: null,
      scaffoldGenerated: null,
      missingElements: [],
      blockReason: "Input lacks sufficient structure or content for meaningful analysis.",
    };
  }

  const missingElements = detectMissingElements(trimmed);

  if (missingElements.length === 0 && existingAnalysisType) {
    return {
      executionPath: "DIRECT_EXECUTION",
      correctedInput: input,
      originalInput: input,
      recoverabilityScore,
      recoveryReason: null,
      inferredTaskType: existingAnalysisType,
      scaffoldGenerated: null,
      missingElements: [],
      blockReason: null,
    };
  }

  if (missingElements.length <= 1 && existingAnalysisType && trimmed.length >= 50) {
    return {
      executionPath: "DIRECT_EXECUTION",
      correctedInput: input,
      originalInput: input,
      recoverabilityScore,
      recoveryReason: null,
      inferredTaskType: existingAnalysisType,
      scaffoldGenerated: null,
      missingElements,
      blockReason: null,
    };
  }

  const inferred = inferTaskType(trimmed);

  const scaffold = synthesizeScaffold(trimmed, inferred, missingElements);
  const needsCorrection = scaffold !== trimmed;

  if (!needsCorrection && existingAnalysisType) {
    return {
      executionPath: "DIRECT_EXECUTION",
      correctedInput: input,
      originalInput: input,
      recoverabilityScore,
      recoveryReason: null,
      inferredTaskType: existingAnalysisType,
      scaffoldGenerated: null,
      missingElements,
      blockReason: null,
    };
  }

  const inferredAnalysisType: AnalysisTypeSelection = existingAnalysisType || {
    categoryId: inferred.categoryId,
    typeId: inferred.typeId,
  };

  const reasons: string[] = [];
  if (missingElements.length > 0) {
    reasons.push(`Missing structural elements: ${missingElements.join(", ")}`);
  }
  if (!existingAnalysisType) {
    reasons.push(`Inferred task type: ${inferred.label}`);
  }
  if (needsCorrection) {
    reasons.push("Scaffold injected to provide minimum execution structure");
  }

  return {
    executionPath: "AUTO_CORRECTED_EXECUTION",
    correctedInput: needsCorrection ? scaffold : input,
    originalInput: input,
    recoverabilityScore,
    recoveryReason: reasons.join("; "),
    inferredTaskType: inferredAnalysisType,
    scaffoldGenerated: needsCorrection ? scaffold : null,
    missingElements,
    blockReason: null,
  };
}

export async function logSelfCorrectionEvent(
  sessionId: number,
  result: SelfCorrectionResult
): Promise<void> {
  await logSessionEvent(sessionId, "self_correction", {
    auto_corrected: result.executionPath === "AUTO_CORRECTED_EXECUTION",
    execution_path: result.executionPath,
    recovery_reason: result.recoveryReason,
    inferred_task_type: result.inferredTaskType,
    scaffold_generated: result.scaffoldGenerated !== null,
    scaffold_content: result.scaffoldGenerated,
    original_input_preserved: result.originalInput,
    recoverability_score: result.recoverabilityScore,
    missing_elements: result.missingElements,
    block_reason: result.blockReason,
  });
}
