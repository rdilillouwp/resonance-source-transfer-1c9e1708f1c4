
export type DisplayMode = "QUICK" | "STANDARD" | "DEEP";

// ── T006: Deterministic artifact phrase removal ───────────────────────────────────────────────────

/**
 * LLM-cadence filler phrases that add no signal and inflate word count.
 * Applied deterministically before any structural compression.
 */
const ARTIFACT_PHRASES: Array<{ pattern: RegExp; replacement: string }> = [
  // Throat-clearing openers
  { pattern: /\bIt(?:'s| is) (?:worth noting|important to note|worth mentioning) that\b[,.]?\s*/gi, replacement: "" },
  { pattern: /\bIt (?:should|must|needs? to) be noted that\b[,.]?\s*/gi, replacement: "" },
  { pattern: /\bI(?:'d| would) like to (?:note|point out|highlight) that\b[,.]?\s*/gi, replacement: "" },
  { pattern: /\bAs (?:I )?(?:previously )?mentioned(?: above| earlier| before)?[,.]?\s*/gi, replacement: "" },
  { pattern: /\bAs (?:previously )?(?:discussed|noted|stated|outlined)(?: above| earlier| before)?[,.]?\s*/gi, replacement: "" },
  // Filler transitions
  { pattern: /\bThat being said[,.]?\s*/gi, replacement: "" },
  { pattern: /\bHaving said that[,.]?\s*/gi, replacement: "" },
  { pattern: /\bWith that (?:in mind|said)[,.]?\s*/gi, replacement: "" },
  { pattern: /\bAt the end of the day[,.]?\s*/gi, replacement: "" },
  { pattern: /\bIt goes without saying that\s*/gi, replacement: "" },
  { pattern: /\bNeedless to say[,.]?\s*/gi, replacement: "" },
  // Weak intensifiers (sentence-start only — avoid removing mid-sentence uses)
  { pattern: /^Of course[,.]?\s+/gim, replacement: "" },
  { pattern: /^Obviously[,.]?\s+/gim, replacement: "" },
  { pattern: /^Certainly[,.]?\s+/gim, replacement: "" },
  { pattern: /^Absolutely[,.]?\s+/gim, replacement: "" },
  { pattern: /^Undeniably[,.]?\s+/gim, replacement: "" },
  // Summary openers (when leading a line — headings handle this via section parsing)
  { pattern: /^In (?:conclusion|summary|closing)[,.]?\s*/gim, replacement: "" },
  { pattern: /^To summarize[,.]?\s*/gim, replacement: "" },
  { pattern: /^To conclude[,.]?\s*/gim, replacement: "" },
  // Padding rephrases
  { pattern: /\bIn other words[,.]?\s*/gi, replacement: "" },
  { pattern: /\bTo put it (?:simply|differently|another way)[,.]?\s*/gi, replacement: "" },
  { pattern: /\bSo to speak[,.]?\s*/gi, replacement: "" },
];

export interface CompressToTargetResult {
  text: string;
  wordCount: number;
  compressed: boolean;
  structuralElementsPreserved: boolean;
}

/**
 * Strips deterministic LLM-cadence filler phrases from text.
 * Safe to run on any output — does not alter structural sections or bullets.
 */
export function removeArtifactPhrases(text: string): string {
  if (!text) return text;
  let result = text;
  for (const { pattern, replacement } of ARTIFACT_PHRASES) {
    pattern.lastIndex = 0;
    result = result.replace(pattern, replacement);
  }
  // Clean up artifacts of removal: multiple spaces, dangling punctuation, orphan sentence starts
  result = result
    .replace(/[ \t]{2,}/g, " ")                    // collapse internal whitespace
    .replace(/^\s+$/gm, "")                         // collapse blank-only lines
    .replace(/\n{3,}/g, "\n\n")                     // max one blank line
    .replace(/\. ([a-z])/g, (_, c: string) => `. ${c.toUpperCase()}`) // capitalise sentence starts
    .trim();
  return result;
}

function _countWordsInternal(text: string): number {
  return text.trim().split(/\s+/).filter(w => w.length > 0).length;
}

/**
 * Compresses text to fit within a word-count target band using a purely deterministic
 * two-pass approach:
 *   1. Artifact phrase removal
 *   2. Progressive section condensation (first-sentence retention per paragraph)
 *
 * Structural anchor elements (first two sections, all bullets) are always preserved.
 * If the input is already within [targetMin, targetMax], it is returned unchanged.
 * If below targetMin, it is returned unchanged (expansion is not performed here).
 */
export function compressToWordTarget(
  text: string,
  targetMin: number = 200,
  targetMax: number = 450,
): CompressToTargetResult {
  if (!text) return { text, wordCount: 0, compressed: false, structuralElementsPreserved: true };

  const initial = _countWordsInternal(text);

  if (initial >= targetMin && initial <= targetMax) {
    return { text, wordCount: initial, compressed: false, structuralElementsPreserved: true };
  }
  if (initial < targetMin) {
    // Below minimum — do not compress further; return as-is
    return { text, wordCount: initial, compressed: false, structuralElementsPreserved: true };
  }

  // Pass 1: strip artifact phrases
  let result = removeArtifactPhrases(text);
  const afterPass1 = _countWordsInternal(result);
  if (afterPass1 <= targetMax) {
    return { text: result, wordCount: afterPass1, compressed: true, structuralElementsPreserved: true };
  }

  // Pass 2: progressive section condensation
  const sections = parseSections(result);

  const condensed = sections.map((section, i) => {
    // Always preserve structural anchors: first 2 sections, all internal sections
    if (i < 2 || section.isInternal) return section;

    const lines = section.content.split("\n");
    const keptLines: string[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) { keptLines.push(""); continue; }
      const isBullet = /^[-•*]\s/.test(trimmed) || /^\d+[.)]\s/.test(trimmed);
      if (isBullet) {
        keptLines.push(line); // always keep bullets verbatim
      } else {
        // Keep only the first sentence of prose paragraphs
        const firstSentence = trimmed.match(/^[^.!?]+[.!?]/)?.[0] ?? trimmed;
        keptLines.push(firstSentence);
      }
    }
    return { ...section, content: keptLines.join("\n") };
  });

  const rebuilt = condensed
    .filter(s => !s.isInternal)
    .map(s => [s.heading ? `**${s.heading}**` : "", s.content].filter(Boolean).join("\n"))
    .join("\n\n")
    .trim();

  const finalCount = _countWordsInternal(rebuilt);
  return {
    text: rebuilt,
    wordCount: finalCount,
    compressed: true,
    structuralElementsPreserved: true,
  };
}

export interface DecisiveReasoningElement {
  type: "conclusion" | "tradeoff" | "assumption" | "causal_chain" | "conflict" | "recommendation";
  content: string;
  phase?: string;
  weight: number;
}

export interface CompressionResult {
  renderedOutput: string | null;
  displayMode: DisplayMode;
  renderedCompressionLevel: "NONE" | "LIGHT" | "MODERATE" | "HEAVY";
  hasExpandableDeepView: boolean;
  decisiveReasoningElements: DecisiveReasoningElement[];
  compressionIntegrityPass: boolean;
  compressedSections: string[];
}

const DEEP_REQUEST_PATTERNS = [
  /\bdetailed?\s+breakdown\b/i,
  /\bstep[\s-]*by[\s-]*step\b/i,
  /\bin[\s-]*depth\b/i,
  /\bfull[\s-]*analysis\b/i,
  /\bcomprehensive\b/i,
  /\bexplain[\s-]*everything\b/i,
  /\bthorough(?:ly)?\b/i,
  /\bdeep[\s-]*dive\b/i,
  /\ball[\s-]*details?\b/i,
  /\bexhaustive\b/i,
];

// Matches:
//   ## Markdown headings
//   **Bold title-case headings** (e.g. "**Decision**", "**Why this is the right call**")
//   **BOLD ALL-CAPS HEADINGS**
//   PLAIN ALL-CAPS HEADINGS
const SECTION_HEADING_PATTERN = /^#{1,4}\s+(.+)|^\*\*([A-Za-z][^*\n]{0,80})\*\*$|^([A-Z][A-Z\s_&]{3,}[A-Z])$/;

interface ParsedSection {
  heading: string;
  content: string;
  isInternal: boolean;
}

function parseSections(text: string): ParsedSection[] {
  const lines = text.split("\n");
  const sections: ParsedSection[] = [];
  let currentHeading = "";
  let currentLines: string[] = [];

  const INTERNAL_HEADINGS = [
    /SUPPRESSION/i, /ENFORCEMENT/i, /CORRECTION LOG/i, /PHASE COMPLETION/i,
    /RUNTIME TERMINATION/i, /SESSION ARCHIVE/i, /GAP ANALYSIS/i,
    /INTEGRITY PRE-REPORT/i, /CHANNEL WEIGHTS/i, /MODERATION/i,
    /SAFETY CLASSIFICATION/i, /CONSTRAINT CHECK/i, /VALIDATION MODULE/i,
    /PROCESS DOCUMENTATION/i, /BEHAVIORAL COMMIT/i, /DATA MINIMIZATION/i,
  ];

  function flushSection() {
    if (currentLines.length > 0 || currentHeading) {
      const content = currentLines.join("\n").trim();
      const isInternal = INTERNAL_HEADINGS.some(p => p.test(currentHeading));
      sections.push({ heading: currentHeading, content, isInternal });
    }
  }

  for (const line of lines) {
    const match = line.trim().match(SECTION_HEADING_PATTERN);
    if (match) {
      flushSection();
      currentHeading = (match[1] || match[2] || match[3]).trim();
      currentLines = [];
    } else {
      currentLines.push(line);
    }
  }
  flushSection();

  return sections;
}

function extractDecisiveElements(text: string): DecisiveReasoningElement[] {
  const elements: DecisiveReasoningElement[] = [];
  if (!text) return elements;

  const lines = text.split("\n");

  const conclusionPatterns = [
    /\b(?:conclusion|therefore|thus|in summary|overall|the answer is|verdict)\b/i,
  ];
  const tradeoffPatterns = [
    /\b(?:tradeoff|trade-off|on the other hand|however|alternatively|versus|vs\.?)\b/i,
  ];
  const assumptionPatterns = [
    /\b(?:assuming|assumption|presumes?|given that|if we assume)\b/i,
  ];
  const causalPatterns = [
    /\b(?:because|causes?|leads? to|results? in|consequently|due to)\b/i,
  ];
  const conflictPatterns = [
    /\b(?:conflict|contradiction|inconsistenc|tension between|paradox)\b/i,
  ];
  const recommendPatterns = [
    /\b(?:recommend|suggestion|should|advised?|best approach|optimal)\b/i,
  ];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length < 15) continue;

    if (conclusionPatterns.some(p => p.test(trimmed))) {
      elements.push({ type: "conclusion", content: trimmed.slice(0, 300), weight: 1.0 });
    } else if (recommendPatterns.some(p => p.test(trimmed))) {
      elements.push({ type: "recommendation", content: trimmed.slice(0, 300), weight: 0.9 });
    } else if (tradeoffPatterns.some(p => p.test(trimmed))) {
      elements.push({ type: "tradeoff", content: trimmed.slice(0, 300), weight: 0.7 });
    } else if (conflictPatterns.some(p => p.test(trimmed))) {
      elements.push({ type: "conflict", content: trimmed.slice(0, 300), weight: 0.8 });
    } else if (causalPatterns.some(p => p.test(trimmed))) {
      elements.push({ type: "causal_chain", content: trimmed.slice(0, 300), weight: 0.6 });
    } else if (assumptionPatterns.some(p => p.test(trimmed))) {
      elements.push({ type: "assumption", content: trimmed.slice(0, 300), weight: 0.5 });
    }
  }

  elements.sort((a, b) => b.weight - a.weight);
  return elements.slice(0, 30);
}

function renderQuick(text: string, decisive: DecisiveReasoningElement[]): string {
  const conclusions = decisive.filter(e => e.type === "conclusion");
  const recommendations = decisive.filter(e => e.type === "recommendation");
  const reasons = decisive.filter(e => e.type === "tradeoff" || e.type === "causal_chain");

  const parts: string[] = [];

  if (conclusions.length > 0) {
    parts.push(conclusions[0].content);
  } else {
    const firstParagraph = text.split("\n\n")[0]?.trim();
    if (firstParagraph) parts.push(firstParagraph);
  }

  if (reasons.length > 0) {
    const topReasons = reasons.slice(0, 3);
    parts.push("");
    for (const r of topReasons) {
      parts.push(`• ${r.content}`);
    }
  }

  if (recommendations.length > 0) {
    parts.push("");
    parts.push(recommendations[0].content);
  }

  return parts.join("\n").trim();
}

function renderStandard(text: string, decisive: DecisiveReasoningElement[]): string {
  const sections = parseSections(text);
  const visibleSections = sections.filter(s => !s.isInternal);

  const conclusions = decisive.filter(e => e.type === "conclusion");
  const recommendations = decisive.filter(e => e.type === "recommendation");
  const tradeoffs = decisive.filter(e => e.type === "tradeoff");

  const parts: string[] = [];

  if (conclusions.length > 0) {
    parts.push(conclusions[0].content);
    parts.push("");
  }

  for (const section of visibleSections) {
    if (!section.content || section.content.length < 20) continue;
    const condensed = condenseSection(section.content);
    if (section.heading) {
      parts.push(`**${section.heading}**`);
    }
    parts.push(condensed);
    parts.push("");
  }

  if (tradeoffs.length > 0) {
    parts.push("**Key Tradeoffs**");
    for (const t of tradeoffs.slice(0, 5)) {
      parts.push(`• ${t.content}`);
    }
    parts.push("");
  }

  if (recommendations.length > 0) {
    parts.push("**Recommendation**");
    parts.push(recommendations[0].content);
  }

  return parts.join("\n").trim();
}

function renderDeep(text: string, decisive: DecisiveReasoningElement[]): string {
  const sections = parseSections(text);
  const visibleSections = sections.filter(s => !s.isInternal);

  const parts: string[] = [];

  for (const section of visibleSections) {
    if (section.heading) {
      parts.push(`## ${section.heading}`);
    }
    parts.push(section.content);
    parts.push("");
  }

  const assumptions = decisive.filter(e => e.type === "assumption");
  if (assumptions.length > 0) {
    parts.push("## Assumptions");
    for (const a of assumptions) {
      parts.push(`• ${a.content}`);
    }
    parts.push("");
  }

  const causalChains = decisive.filter(e => e.type === "causal_chain");
  if (causalChains.length > 0) {
    parts.push("## Causal Chains");
    for (const c of causalChains) {
      parts.push(`• ${c.content}`);
    }
    parts.push("");
  }

  const conflicts = decisive.filter(e => e.type === "conflict");
  if (conflicts.length > 0) {
    parts.push("## Conflicts & Tensions");
    for (const c of conflicts) {
      parts.push(`• ${c.content}`);
    }
    parts.push("");
  }

  return parts.join("\n").trim();
}

function condenseSection(text: string): string {
  const lines = text.split("\n").filter(l => l.trim().length > 0);
  if (lines.length <= 6) return text;

  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    const isBullet = /^[-•*]\s/.test(trimmed) || /^\d+[.)]\s/.test(trimmed);
    const isImportant = /\b(key|important|critical|significant|notable|primary|essential)\b/i.test(trimmed);
    if (isBullet || isImportant || kept.length < 3) {
      kept.push(line);
    }
    if (kept.length >= 8) break;
  }

  return kept.join("\n");
}

function verifyCompressionIntegrity(
  original: string,
  rendered: string,
  decisive: DecisiveReasoningElement[]
): boolean {
  if (!original || !rendered) return true;

  const importantElements = decisive.filter(e => e.weight >= 0.8);
  if (importantElements.length === 0) return true;

  const renderedLower = rendered.toLowerCase();
  let preservedCount = 0;

  for (const elem of importantElements) {
    const keywords = elem.content
      .toLowerCase()
      .split(/\s+/)
      .filter(w => w.length > 4)
      .slice(0, 5);

    const matchCount = keywords.filter(kw => renderedLower.includes(kw)).length;
    if (matchCount >= Math.ceil(keywords.length * 0.4)) {
      preservedCount++;
    }
  }

  return preservedCount >= Math.ceil(importantElements.length * 0.6);
}

function determineCompressionLevel(mode: DisplayMode): "NONE" | "LIGHT" | "MODERATE" | "HEAVY" {
  switch (mode) {
    case "DEEP": return "LIGHT";
    case "STANDARD": return "MODERATE";
    case "QUICK": return "HEAVY";
  }
}

function identifyCompressedSections(
  original: string,
  rendered: string,
  mode: DisplayMode
): string[] {
  if (mode === "DEEP") return [];

  const originalSections = parseSections(original);
  const compressed: string[] = [];

  for (const section of originalSections) {
    if (section.isInternal) {
      compressed.push(section.heading || "internal_section");
      continue;
    }
    if (section.heading && section.content.length > 20) {
      if (!rendered.includes(section.heading)) {
        compressed.push(section.heading);
      }
    }
  }

  return compressed;
}

export function compressOutput(
  sanitizedOutput: string | null,
  fullProtocolOutput: string | null,
  mode: DisplayMode,
  _auditData?: Record<string, unknown>
): CompressionResult {
  const rawSourceText = sanitizedOutput || fullProtocolOutput;

  if (!rawSourceText) {
    return {
      renderedOutput: null,
      displayMode: mode,
      renderedCompressionLevel: "NONE",
      hasExpandableDeepView: false,
      decisiveReasoningElements: [],
      compressionIntegrityPass: true,
      compressedSections: [],
    };
  }

  // T006: Deterministic artifact phrase removal pass — runs before structural rendering
  const sourceText = removeArtifactPhrases(rawSourceText);

  const decisive = extractDecisiveElements(sourceText);

  let renderedOutput: string;
  switch (mode) {
    case "QUICK":
      renderedOutput = renderQuick(sourceText, decisive);
      break;
    case "STANDARD":
      renderedOutput = renderStandard(sourceText, decisive);
      break;
    case "DEEP":
      renderedOutput = renderDeep(sourceText, decisive);
      break;
    default:
      renderedOutput = sourceText;
      break;
  }

  const compressionIntegrityPass = verifyCompressionIntegrity(sourceText, renderedOutput, decisive);
  const compressedSections = identifyCompressedSections(sourceText, renderedOutput, mode);

  return {
    renderedOutput,
    displayMode: mode,
    renderedCompressionLevel: determineCompressionLevel(mode),
    hasExpandableDeepView: mode !== "DEEP",
    decisiveReasoningElements: decisive,
    compressionIntegrityPass,
    compressedSections,
  };
}

export function detectDisplayMode(
  userPreference: string | null,
  userInput: string | null
): DisplayMode {
  if (userPreference && isValidDisplayMode(userPreference)) {
    return userPreference as DisplayMode;
  }

  if (userInput) {
    for (const pattern of DEEP_REQUEST_PATTERNS) {
      if (pattern.test(userInput)) return "DEEP";
    }
  }

  return "STANDARD";
}

export function isValidDisplayMode(mode: string): mode is DisplayMode {
  return ["QUICK", "STANDARD", "DEEP"].includes(mode);
}
