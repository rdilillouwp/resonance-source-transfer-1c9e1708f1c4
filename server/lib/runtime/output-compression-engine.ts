
export type DisplayMode = "QUICK" | "STANDARD" | "DEEP" | "ADMIN";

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

const SECTION_HEADING_PATTERN = /^#{1,4}\s+(.+)|^\*\*([A-Z][A-Z\s&]+)\*\*$|^([A-Z][A-Z\s_&]{3,}[A-Z])$/;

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

function renderAdmin(
  text: string,
  decisive: DecisiveReasoningElement[],
  fullOutput: string | null,
  auditData?: {
    executionPath?: string;
    corrections?: number;
    hardlocks?: number;
    selfCorrectionDetails?: Array<{ phase: string; attempt: number; reason: string }>;
    hardlockDiagnostics?: Array<{ phase: string; reason: string; severity: string }>;
    auditTrail?: Array<{ timestamp: string; event: string; detail: string }>;
    scoring?: { finalScore?: number; phaseScores?: Record<string, number>; confidence?: number };
  }
): string {
  const parts: string[] = [];

  parts.push("## Full Protocol Output");
  parts.push(fullOutput || text);
  parts.push("");

  if (auditData) {
    parts.push("## Execution Metadata");
    if (auditData.executionPath) parts.push(`Execution Path: ${auditData.executionPath}`);
    if (auditData.corrections !== undefined) parts.push(`Corrections Applied: ${auditData.corrections}`);
    if (auditData.hardlocks !== undefined) parts.push(`Hardlock Events: ${auditData.hardlocks}`);
    parts.push("");

    if (auditData.scoring) {
      parts.push("## Scoring Details");
      if (auditData.scoring.finalScore !== undefined) parts.push(`Final Score: ${auditData.scoring.finalScore}`);
      if (auditData.scoring.confidence !== undefined) parts.push(`Confidence: ${(auditData.scoring.confidence * 100).toFixed(1)}%`);
      if (auditData.scoring.phaseScores) {
        parts.push("Phase Scores:");
        for (const [phase, score] of Object.entries(auditData.scoring.phaseScores)) {
          parts.push(`  ${phase}: ${score}`);
        }
      }
      parts.push("");
    }

    if (auditData.selfCorrectionDetails && auditData.selfCorrectionDetails.length > 0) {
      parts.push("## Self-Correction History");
      for (const sc of auditData.selfCorrectionDetails) {
        parts.push(`• Phase "${sc.phase}" (attempt ${sc.attempt}): ${sc.reason}`);
      }
      parts.push("");
    }

    if (auditData.hardlockDiagnostics && auditData.hardlockDiagnostics.length > 0) {
      parts.push("## Hardlock Diagnostics");
      for (const hl of auditData.hardlockDiagnostics) {
        parts.push(`• [${hl.severity.toUpperCase()}] Phase "${hl.phase}": ${hl.reason}`);
      }
      parts.push("");
    }

    if (auditData.auditTrail && auditData.auditTrail.length > 0) {
      parts.push("## Audit Trail");
      for (const entry of auditData.auditTrail) {
        parts.push(`[${entry.timestamp}] ${entry.event}: ${entry.detail}`);
      }
      parts.push("");
    }
  }

  if (decisive.length > 0) {
    parts.push("## Decisive Reasoning Elements");
    for (const d of decisive) {
      parts.push(`[${d.type.toUpperCase()}] (weight: ${d.weight}) ${d.content}`);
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
    case "ADMIN": return "NONE";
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
  if (mode === "ADMIN") return [];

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
  auditData?: {
    executionPath?: string;
    corrections?: number;
    hardlocks?: number;
    selfCorrectionDetails?: Array<{ phase: string; attempt: number; reason: string }>;
    hardlockDiagnostics?: Array<{ phase: string; reason: string; severity: string }>;
    auditTrail?: Array<{ timestamp: string; event: string; detail: string }>;
    scoring?: { finalScore?: number; phaseScores?: Record<string, number>; confidence?: number };
  }
): CompressionResult {
  const sourceText = sanitizedOutput || fullProtocolOutput;

  if (!sourceText) {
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
    case "ADMIN":
      renderedOutput = renderAdmin(sourceText, decisive, fullProtocolOutput, auditData);
      break;
  }

  const compressionIntegrityPass = verifyCompressionIntegrity(sourceText, renderedOutput, decisive);
  const compressedSections = identifyCompressedSections(sourceText, renderedOutput, mode);

  return {
    renderedOutput,
    displayMode: mode,
    renderedCompressionLevel: determineCompressionLevel(mode),
    hasExpandableDeepView: mode !== "ADMIN" && mode !== "DEEP",
    decisiveReasoningElements: decisive,
    compressionIntegrityPass,
    compressedSections,
  };
}

export function detectDisplayMode(
  executionMode: string,
  userPreference: string | null,
  userInput: string | null
): DisplayMode {
  if (executionMode === "admin") return "ADMIN";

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
  return ["QUICK", "STANDARD", "DEEP", "ADMIN"].includes(mode);
}
