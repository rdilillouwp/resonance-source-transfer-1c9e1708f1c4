export interface RuntimeSpine {
  phaseId: string;
  phaseName: string;
  locks: {
    tonePrimary?: string;
    identityTier?: string;
    legalTier?: string;
  };
  keyFindings: string;
  reloadTriggers: string[];
  mustConsult: string[];
  entityOverlapScore: number;
}

export function extractSpineFromOutput(
  phaseId: string,
  phaseName: string,
  output: string,
  validatorFailures: string[],
  priorPhaseIds: string[],
  userInput?: string
): RuntimeSpine {
  const keyFindings = extractKeyFindings(output);
  const overlapScore = userInput ? computeEntityOverlap(keyFindings, userInput) : 1.0;

  if (overlapScore < 0.15 && userInput) {
    const structuredFallback = extractStructuredFallback(output);
    const fallbackOverlap = computeEntityOverlap(structuredFallback, userInput);
    if (fallbackOverlap > overlapScore) {
      return {
        phaseId,
        phaseName,
        locks: extractLocks(output),
        keyFindings: structuredFallback,
        reloadTriggers: [...deriveReloadTriggers(validatorFailures, output), "spine_entity_fallback"],
        mustConsult: priorPhaseIds,
        entityOverlapScore: fallbackOverlap,
      };
    }
  }

  return {
    phaseId,
    phaseName,
    locks: extractLocks(output),
    keyFindings,
    reloadTriggers: deriveReloadTriggers(validatorFailures, output),
    mustConsult: priorPhaseIds,
    entityOverlapScore: overlapScore,
  };
}

function extractKeyFindings(output: string): string {
  const headingPattern = /^#{1,3}\s*(conclusion|verdict|key\s+finding|summary|assessment|finding|result|determination|risk\s+assessment|final\s+assessment|core\s+finding|primary\s+finding|analytical\s+verdict)s?\s*:?\s*$/im;

  const match = output.match(headingPattern);
  if (match && match.index !== undefined) {
    const afterHeading = output.slice(match.index + match[0].length).trim();
    const nextHeadingOffset = afterHeading.search(/^#{1,3}\s+\w/m);
    const content = nextHeadingOffset > 0
      ? afterHeading.slice(0, nextHeadingOffset)
      : afterHeading.slice(0, 3000);
    if (content.trim().length > 80) {
      return content.trim();
    }
  }

  return extractStructuredFallback(output);
}

function extractStructuredFallback(output: string): string {
  const sections = output.split(/^#{1,3}\s+/m);
  const sentences: string[] = [];

  for (const section of sections) {
    const trimmed = section.trim();
    if (!trimmed) continue;
    const firstSentence = trimmed.match(/^[^.!?\n]+[.!?]/);
    if (firstSentence && firstSentence[0].length > 20) {
      sentences.push(firstSentence[0].trim());
    }
  }

  if (sentences.length > 0) {
    return sentences.slice(0, 10).join("\n");
  }

  const paragraphs = output.split(/\n\n+/);
  const firstSubstantive = paragraphs.find(p => p.trim().length > 50);
  if (firstSubstantive) {
    return firstSubstantive.trim().slice(0, 2000);
  }

  return output.slice(0, 2000).trim();
}

function computeEntityOverlap(spineText: string, userInput: string): number {
  const inputWords = extractSignificantWords(userInput);
  if (inputWords.length === 0) return 1.0;

  let hits = 0;
  const spineLower = spineText.toLowerCase();
  for (const word of inputWords) {
    if (spineLower.includes(word)) hits++;
  }

  return hits / inputWords.length;
}

function extractSignificantWords(text: string): string[] {
  const stopWords = new Set([
    "the", "a", "an", "is", "are", "was", "were", "be", "been", "being",
    "have", "has", "had", "do", "does", "did", "will", "would", "could",
    "should", "may", "might", "shall", "can", "need", "dare", "ought",
    "used", "to", "of", "in", "for", "on", "with", "at", "by", "from",
    "as", "into", "through", "during", "before", "after", "above", "below",
    "between", "out", "off", "over", "under", "again", "further", "then",
    "once", "here", "there", "when", "where", "why", "how", "all", "both",
    "each", "few", "more", "most", "other", "some", "such", "no", "nor",
    "not", "only", "own", "same", "so", "than", "too", "very", "just",
    "because", "but", "and", "or", "if", "while", "about", "this", "that",
    "these", "those", "i", "me", "my", "we", "our", "you", "your", "it",
    "its", "they", "them", "their", "what", "which", "who", "whom",
  ]);

  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(w => w.length > 2 && !stopWords.has(w));
}

function extractLocks(output: string): RuntimeSpine["locks"] {
  const locks: RuntimeSpine["locks"] = {};

  const toneMatch = output.match(/\b(G[1-9])\b/);
  if (toneMatch) locks.tonePrimary = toneMatch[1];

  const tierMatch = output.match(/\b(T[1-3]|Tier\s+[1-3])\b/i);
  if (tierMatch) locks.identityTier = tierMatch[1];

  const legalMatch = output.match(/\b(Green|Yellow|Orange|Red)\s+(tier|flag|level|rating|zone)/i);
  if (legalMatch) locks.legalTier = legalMatch[1];

  return locks;
}

function deriveReloadTriggers(validatorFailures: string[], output: string): string[] {
  const triggers: string[] = [];

  if (validatorFailures.length > 0) triggers.push("validation_failure");

  if (/\b(uncertain|unclear|ambiguous|cannot\s+determine|insufficient\s+information|unable\s+to\s+assess)\b/i.test(output)) {
    triggers.push("low_confidence");
  }

  if (/\b(contradiction|conflicts?\s+with|inconsistent\s+with|however\s+this\s+contradicts?)\b/i.test(output)) {
    triggers.push("potential_contradiction");
  }

  if (/\b(tone\s+shift|register\s+change|unexpected\s+tone|tone\s+drift)\b/i.test(output)) {
    triggers.push("tone_drift");
  }

  return triggers;
}

export function formatSpineForContext(spine: RuntimeSpine, index: number): string {
  const lockParts = Object.entries(spine.locks)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`);

  const lines: string[] = [
    `--- Prior Analysis Block ${index + 1} [${spine.phaseName}] ---`,
  ];

  if (lockParts.length > 0) {
    lines.push(`LOCKS: ${lockParts.join(" | ")}`);
  }

  if (spine.reloadTriggers.length > 0) {
    lines.push(`SIGNALS: ${spine.reloadTriggers.join(", ")}`);
  }

  if (spine.entityOverlapScore < 1.0) {
    lines.push(`ENTITY_OVERLAP: ${(spine.entityOverlapScore * 100).toFixed(0)}%`);
  }

  lines.push("KEY FINDINGS:");
  lines.push(spine.keyFindings);
  lines.push("");

  return lines.join("\n");
}
