export interface StructureBlock {
  id: string;
  title: string;
  content: string;
  status: "active" | "locked";
  timestamp: number;
}

const sessionStructureBlocks = new Map<number, { blocks: StructureBlock[]; lastAccess: number }>();

const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const TTL_MS = 30 * 60 * 1000;

setInterval(() => {
  const now = Date.now();
  for (const [sid, entry] of sessionStructureBlocks) {
    if (now - entry.lastAccess > TTL_MS) {
      sessionStructureBlocks.delete(sid);
    }
  }
}, CLEANUP_INTERVAL_MS);

export function getStructureBlocks(sessionId: number): StructureBlock[] {
  const entry = sessionStructureBlocks.get(sessionId);
  if (entry) {
    entry.lastAccess = Date.now();
    return entry.blocks;
  }
  return [];
}

export function addStructureBlock(sessionId: number, block: StructureBlock): void {
  const entry = sessionStructureBlocks.get(sessionId) || { blocks: [], lastAccess: Date.now() };
  entry.blocks.push(block);
  entry.lastAccess = Date.now();
  sessionStructureBlocks.set(sessionId, entry);
}

export function lockAllBlocks(sessionId: number): void {
  const entry = sessionStructureBlocks.get(sessionId);
  if (entry) {
    for (const block of entry.blocks) {
      block.status = "locked";
    }
  }
}

export function clearStructureBlocks(sessionId: number): void {
  sessionStructureBlocks.delete(sessionId);
}

export function scheduleCleanup(sessionId: number): void {
  setTimeout(() => {
    sessionStructureBlocks.delete(sessionId);
    sessionInteractionSignals.delete(sessionId);
  }, 5 * 60 * 1000);
}

const sessionInteractionSignals = new Map<number, string>();

export function setInteractionSignal(sessionId: number, signal: string): void {
  sessionInteractionSignals.set(sessionId, signal);
}

export function getInteractionSignal(sessionId: number): string | null {
  return sessionInteractionSignals.get(sessionId) ?? null;
}

const PROBLEM_FRAME_PATTERNS = [
  /\b(tradeoff|trade-off)\b.*?\b(between|vs\.?)\b\s+(.+?)(?:\.|$)/i,
  /\b(tension|conflict)\b.*?\b(between|vs\.?)\b\s+(.+?)(?:\.|$)/i,
  /\b(balance|balancing)\b\s+(.+?)\s+(?:with|against|and)\s+(.+?)(?:\.|$)/i,
];

const CONSTRAINT_PATTERNS = [
  /\b(limited|finite|scarce|constrained)\s+(budget|resources?|time|runway|capital|bandwidth|capacity)/i,
  /\b(deadline|timeline|urgency|time.?sensitive|time.?critical)/i,
  /\b(regulatory|compliance|legal|policy)\s+(constraint|requirement|restriction|limitation)/i,
  /\b(risk|exposure|vulnerability|downside)\b/i,
];

const DEPENDENCY_PATTERNS = [
  /\b(depends?\s+on|contingent\s+on|conditional\s+on|hinges\s+on|driven\s+by)\s+(.+?)(?:\.|$)/i,
  /\b(requires?|necessitates?|needs?)\s+(.+?)\s+(before|first|prior)/i,
  /\b(if\s+.+?\s+then|assuming|given\s+that)\s+(.+?)(?:\.|$)/i,
];

const VARIABLE_PATTERNS = [
  /\b(key\s+(?:variable|factor|driver|metric|indicator)|critical\s+(?:factor|variable|metric))\b[:\s]+(.+?)(?:\.|$)/i,
  /\b(CAC|LTV|churn|retention|conversion|margin|revenue|burn\s+rate|runway|growth\s+rate|unit\s+economics)\b/i,
  /\b(market\s+(?:size|demand|fit|share)|customer\s+(?:acquisition|lifetime|retention))\b/i,
];

const CONFLICT_PATTERNS = [
  /\b(conflicting|competing|opposing|contradictory|inconsistent)\s+(goals?|priorities|objectives?|demands?|forces?|pressures?)/i,
  /\b(short.?term)\b.*?\b(long.?term)\b/i,
  /\b(growth)\b.*?\b(profitability|sustainability|stability)\b/i,
  /\b(speed)\b.*?\b(quality|thoroughness|accuracy)\b/i,
];

const EVALUATION_PATTERNS = [
  /\b(criteria|metrics?|benchmarks?|measures?|standards?)\s+(for|to|of)\s+(evaluating|assessing|measuring|judging|determining)/i,
  /\b(success\s+(?:looks?\s+like|means?|requires?|depends?))/i,
  /\b(consider|weigh|evaluate|assess)\s+(.+?)\s+(against|versus|vs)\s+(.+?)(?:\.|$)/i,
];

const INTERNAL_MARKERS = /\b(phase|module|protocol|pipeline|synthesis|executor|runtime|orchestrat|validator|hardlock|spine|prompt|token|checkpoint|auditor|compliance\s+layer|enforcement|section\s*\d|system\s+prompt|instruction|system\s+message|api\s+call|LLM|GPT|Claude|model\s+output|neural|inference|embeddings?|temperature|sampling|beam\s+search|chain.of.thought)\b/i;

function containsInternalMarkers(text: string): boolean {
  return INTERNAL_MARKERS.test(text);
}

function sanitizeContent(text: string): string {
  return text
    .replace(INTERNAL_MARKERS, "")
    .replace(/\b(recommend|should|must|advise|suggest|likely|probably|lean|conclude|verdict)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function isInvariant(text: string): boolean {
  const conclusionSignals = /\b(therefore|conclusion|recommend|should|verdict|best\s+option|the\s+answer\s+is|this\s+means|in\s+summary)\b/i;
  const predictionSignals = /\b(will\s+likely|probably|most\s+likely|expected\s+to|predict|forecast)\b/i;
  const speculative = /\b(might|could|perhaps|possibly|it\s+seems|appears?\s+to\s+be)\b/i;
  if (conclusionSignals.test(text)) return false;
  if (predictionSignals.test(text)) return false;
  if (speculative.test(text)) return false;
  return true;
}

function extractFromText(text: string): { title: string; content: string }[] {
  const results: { title: string; content: string }[] = [];
  const sentences = text.split(/[.!?]\s+/).filter(s => s.trim().length > 20);

  for (const sentence of sentences) {
    if (!isInvariant(sentence)) continue;
    if (containsInternalMarkers(sentence)) continue;

    for (const pat of PROBLEM_FRAME_PATTERNS) {
      const m = sentence.match(pat);
      if (m) {
        const content = sanitizeContent(sentence);
        if (content.length > 15 && content.length < 200) {
          results.push({ title: "Problem Structure Identified", content: content + "." });
        }
        break;
      }
    }

    for (const pat of CONFLICT_PATTERNS) {
      const m = sentence.match(pat);
      if (m) {
        const content = sanitizeContent(sentence);
        if (content.length > 15 && content.length < 200) {
          results.push({ title: "Key Tension Detected", content: content + "." });
        }
        break;
      }
    }

    for (const pat of CONSTRAINT_PATTERNS) {
      const m = sentence.match(pat);
      if (m) {
        const content = sanitizeContent(sentence);
        if (content.length > 15 && content.length < 200) {
          results.push({ title: "Constraint Identified", content: content + "." });
        }
        break;
      }
    }

    for (const pat of DEPENDENCY_PATTERNS) {
      const m = sentence.match(pat);
      if (m) {
        const content = sanitizeContent(sentence);
        if (content.length > 15 && content.length < 200) {
          results.push({ title: "Dependency Mapped", content: content + "." });
        }
        break;
      }
    }

    for (const pat of VARIABLE_PATTERNS) {
      const m = sentence.match(pat);
      if (m) {
        const content = sanitizeContent(sentence);
        if (content.length > 15 && content.length < 200) {
          results.push({ title: "Critical Variable", content: content + "." });
        }
        break;
      }
    }

    for (const pat of EVALUATION_PATTERNS) {
      const m = sentence.match(pat);
      if (m) {
        const content = sanitizeContent(sentence);
        if (content.length > 15 && content.length < 200) {
          results.push({ title: "Evaluation Factor", content: content + "." });
        }
        break;
      }
    }
  }

  return results;
}

export function extractInvariantStructure(
  sessionId: number,
  phaseId: string,
  phaseOutput: string,
  userInput: string,
  phaseIndex: number,
  totalPhases: number
): void {
  const existing = getStructureBlocks(sessionId);

  if (phaseIndex === 0 && existing.length === 0) {
    const inputBlock = generateInputFrameBlock(userInput);
    if (inputBlock) {
      addStructureBlock(sessionId, {
        id: `sb-${sessionId}-input`,
        ...inputBlock,
        status: "locked",
        timestamp: Date.now(),
      });
    }
  }

  for (const block of existing) {
    if (block.status === "active") {
      block.status = "locked";
    }
  }

  const extracted = extractFromText(phaseOutput);
  const existingTitles = new Set(existing.map(b => b.title + b.content));

  let addedCount = 0;
  for (const item of extracted) {
    if (addedCount >= 2) break;
    const key = item.title + item.content;
    if (existingTitles.has(key)) continue;
    addStructureBlock(sessionId, {
      id: `sb-${sessionId}-${phaseIndex}-${addedCount}`,
      title: item.title,
      content: item.content,
      status: "active",
      timestamp: Date.now(),
    });
    existingTitles.add(key);
    addedCount++;
  }

  if (addedCount === 0 && phaseIndex > 0) {
    const progressBlock = getProgressBlock(phaseIndex, totalPhases, userInput);
    if (progressBlock && !existingTitles.has(progressBlock.title + progressBlock.content)) {
      addStructureBlock(sessionId, {
        id: `sb-${sessionId}-prog-${phaseIndex}`,
        ...progressBlock,
        status: "active",
        timestamp: Date.now(),
      });
    }
  }
}

function generateInputFrameBlock(userInput: string): { title: string; content: string } | null {
  const lower = userInput.toLowerCase();

  if (/\b(should\s+i|should\s+we|pivot|double\s+down|choose\s+between|decision)\b/i.test(lower)) {
    return { title: "Decision Structure Detected", content: "This involves weighing competing options under constraints." };
  }
  if (/\b(strategy|strategic|go.?to.?market|pricing|compete|competitive)\b/i.test(lower)) {
    return { title: "Strategic Analysis Required", content: "Multiple interdependent variables affect the outcome." };
  }
  if (/\b(feel|emotion|grief|sad|anxious|afraid|scared|angry|hurt|pain|trauma|die|died|death)\b/i.test(lower)) {
    return { title: "Emotional Context Recognized", content: "Response requires sensitivity to personal experience." };
  }
  if (/\b(ethic|moral|right|wrong|fair|justice|harm)\b/i.test(lower)) {
    return { title: "Ethical Dimensions Present", content: "This involves competing values and normative considerations." };
  }
  if (/\b(explain|how\s+does|what\s+is|teach|understand)\b/i.test(lower)) {
    return { title: "Explanatory Frame Set", content: "Core concepts need clear articulation for understanding." };
  }
  if (/\b(write|draft|email|letter|message|pitch|persuade)\b/i.test(lower)) {
    return { title: "Communication Task Identified", content: "Audience, tone, and objective shape the output." };
  }

  if (lower.length > 50) {
    return { title: "Analysis Scope Established", content: "Evaluating the problem structure and key dependencies." };
  }

  return null;
}

function getProgressBlock(phaseIndex: number, totalPhases: number, userInput: string): { title: string; content: string } | null {
  const ratio = phaseIndex / Math.max(totalPhases, 1);
  if (ratio < 0.3) {
    return { title: "Gathering Evidence", content: "Identifying relevant factors and constraints." };
  }
  if (ratio < 0.6) {
    return { title: "Cross-Referencing Factors", content: "Checking internal consistency across identified variables." };
  }
  if (ratio < 0.85) {
    return { title: "Validating Coherence", content: "Ensuring all identified factors align without contradiction." };
  }
  return { title: "Final Verification", content: "Confirming structural integrity before synthesis." };
}
