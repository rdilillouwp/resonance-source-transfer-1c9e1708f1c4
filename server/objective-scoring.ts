const STOPWORDS = new Set([
  "the", "and", "for", "are", "but", "not", "you", "all", "can", "her", "was", "one", "our", "out",
  "has", "had", "its", "his", "how", "may", "who", "did", "get", "got", "let", "say", "she", "too",
  "use", "way", "each", "make", "like", "long", "look", "many", "some", "than", "them", "then",
  "this", "that", "what", "when", "will", "with", "been", "have", "from", "into", "more", "over",
  "such", "take", "than", "them", "very", "just", "also", "about", "after", "being", "could",
  "every", "first", "found", "given", "going", "great", "these", "thing", "think", "those",
  "three", "through", "would", "where", "which", "while", "their", "there", "other", "should",
  "still", "under", "using", "well", "does", "most", "much", "must", "need", "only", "same",
  "here", "both", "come", "made", "want", "know", "work", "part", "even", "back", "they",
  "a", "an", "in", "on", "at", "to", "of", "is", "it", "be", "as", "do", "so", "we", "he",
  "by", "or", "no", "if", "up", "my", "me", "us",
]);

const TRANSITION_PHRASES = [
  "however", "moreover", "furthermore", "in addition", "consequently",
  "therefore", "nevertheless", "on the other hand", "in contrast",
  "as a result", "for example", "for instance", "in conclusion",
  "to summarize", "first", "second", "third", "finally", "next",
  "additionally", "similarly", "likewise", "meanwhile", "subsequently",
  "in particular", "specifically", "notably", "importantly",
];

function tokenize(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\s'-]/g, " ").split(/\s+/).filter(w => w.length > 0);
}

function meaningfulTokens(tokens: string[]): string[] {
  return tokens.filter(w => w.length > 2 && !STOPWORDS.has(w));
}

function stem(word: string): string {
  let w = word.toLowerCase();
  if (w.endsWith("tion") || w.endsWith("sion")) return w.slice(0, -3);
  if (w.endsWith("ness")) return w.slice(0, -4);
  if (w.endsWith("ment")) return w.slice(0, -4);
  if (w.endsWith("able") || w.endsWith("ible")) return w.slice(0, -4);
  if (w.endsWith("ous") || w.endsWith("ive")) return w.slice(0, -3);
  if (w.endsWith("ing") && w.length > 5) return w.slice(0, -3);
  if (w.endsWith("ly") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("ed") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("es") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) return w.slice(0, -1);
  return w;
}

function computePromptRelevance(input: string, output: string): number {
  const inputTokens = meaningfulTokens(tokenize(input));
  if (inputTokens.length === 0) return 50;

  const inputStems = new Set(inputTokens.map(stem));
  const outputTokens = meaningfulTokens(tokenize(output));
  const outputStems = new Set(outputTokens.map(stem));

  let matchCount = 0;
  for (const s of inputStems) {
    if (outputStems.has(s)) matchCount++;
  }

  const rawScore = (matchCount / inputStems.size) * 100;
  return Math.min(100, Math.round(rawScore));
}

function computeInformationDensity(output: string): number {
  const tokens = tokenize(output);
  if (tokens.length === 0) return 0;

  const meaningful = meaningfulTokens(tokens);
  const uniqueMeaningful = new Set(meaningful);

  const rawRatio = (uniqueMeaningful.size / tokens.length) * 100;
  return Math.min(100, Math.round(rawRatio * 1.5));
}

function computeLexicalDiversity(output: string): number {
  const tokens = tokenize(output);
  if (tokens.length < 2) return 0;

  const uniqueTokens = new Set(tokens);
  const rootTTR = uniqueTokens.size / Math.sqrt(tokens.length);
  const normalized = Math.min(100, Math.round((rootTTR / 12) * 100));
  return normalized;
}

function computeStructuralCompleteness(output: string): number {
  const lines = output.split("\n");
  let score = 0;

  const headingPatterns = [
    /^#{1,6}\s+/,
    /^\*\*[^*]+\*\*\s*$/,
    /^\d+\.\s+\*\*/,
    /^[A-Z][A-Z ]{3,}[A-Z]$/,
  ];

  let headingCount = 0;
  let paragraphCount = 0;
  let listItemCount = 0;
  let inParagraph = false;

  for (const line of lines) {
    const trimmed = line.trim();

    if (headingPatterns.some(p => p.test(trimmed))) {
      headingCount++;
    }

    if (trimmed.length > 0) {
      if (!inParagraph) {
        paragraphCount++;
        inParagraph = true;
      }
    } else {
      inParagraph = false;
    }

    if (/^[-•*]\s+/.test(trimmed) || /^\d+[.)]\s+/.test(trimmed)) {
      listItemCount++;
    }
  }

  const lower = output.toLowerCase();
  let transitionCount = 0;
  for (const phrase of TRANSITION_PHRASES) {
    const regex = new RegExp(`\\b${phrase.replace(/\s+/g, "\\s+")}\\b`, "gi");
    const matches = lower.match(regex);
    if (matches) transitionCount += matches.length;
  }

  if (headingCount >= 3) score += 30;
  else if (headingCount >= 1) score += headingCount * 10;

  if (paragraphCount >= 4) score += 25;
  else if (paragraphCount >= 2) score += paragraphCount * 6;

  if (listItemCount >= 3) score += 25;
  else if (listItemCount >= 1) score += listItemCount * 8;

  if (transitionCount >= 4) score += 20;
  else if (transitionCount >= 1) score += transitionCount * 5;

  return Math.min(100, score);
}

function computeSpecificityIndex(output: string): number {
  const tokens = tokenize(output);
  const contentTokens = meaningfulTokens(tokens);
  if (contentTokens.length === 0) return 0;

  const originalWords = output.split(/\s+/).filter(w => w.length > 0);

  let concreteCount = 0;

  for (const word of originalWords) {
    const cleaned = word.replace(/[^a-zA-Z0-9'-]/g, "");
    if (cleaned.length <= 2) continue;
    if (STOPWORDS.has(cleaned.toLowerCase())) continue;

    if (/\d/.test(cleaned)) {
      concreteCount++;
      continue;
    }
    if (/^[A-Z][a-z]/.test(cleaned)) {
      concreteCount++;
      continue;
    }
  }

  const numberMatches = output.match(/\b\d[\d,.]*%?\b/g) || [];
  const dateMatches = output.match(/\b\d{4}\b|\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\b/gi) || [];
  const measurementMatches = output.match(/\b\d+\s*(?:cm|mm|km|kg|lb|oz|ml|mg|gb|mb|px|ms|mph|kph|ft|in)\b/gi) || [];
  const quotedMatches = output.match(/"[^"]{3,}"/g) || [];

  const extraConcrete = numberMatches.length + dateMatches.length + measurementMatches.length + quotedMatches.length;
  concreteCount += extraConcrete;

  const rawRatio = (concreteCount / contentTokens.length) * 100;
  return Math.min(100, Math.round(rawRatio * 3));
}

function computeRedundancyPenalty(output: string): number {
  const tokens = tokenize(output);
  if (tokens.length < 10) return 100;

  const ngramSize = 4;
  const ngrams: string[] = [];
  for (let i = 0; i <= tokens.length - ngramSize; i++) {
    ngrams.push(tokens.slice(i, i + ngramSize).join(" "));
  }

  if (ngrams.length === 0) return 100;

  const seen = new Map<string, number>();
  let duplicateCount = 0;

  for (const ng of ngrams) {
    const count = (seen.get(ng) || 0) + 1;
    seen.set(ng, count);
    if (count > 1) duplicateCount++;
  }

  const redundancyRatio = duplicateCount / ngrams.length;
  const score = Math.max(0, Math.round(100 - redundancyRatio * 300));
  return score;
}

export interface MetricScore {
  name: string;
  key: string;
  value: number;
  weight: number;
}

export interface OutputScore {
  metrics: MetricScore[];
  composite: number;
}

export interface ObjectiveScoreResult {
  baseline: OutputScore;
  protocol: OutputScore;
  verdict: "baseline" | "protocol" | "tie";
  margin: number;
}

function scoreOutput(input: string, output: string): OutputScore {
  const metrics: MetricScore[] = [
    { name: "Prompt Relevance", key: "promptRelevance", value: computePromptRelevance(input, output), weight: 0.25 },
    { name: "Information Density", key: "informationDensity", value: computeInformationDensity(output), weight: 0.20 },
    { name: "Lexical Diversity", key: "lexicalDiversity", value: computeLexicalDiversity(output), weight: 0.15 },
    { name: "Structural Completeness", key: "structuralCompleteness", value: computeStructuralCompleteness(output), weight: 0.15 },
    { name: "Specificity Index", key: "specificityIndex", value: computeSpecificityIndex(output), weight: 0.15 },
    { name: "Redundancy Penalty", key: "redundancyPenalty", value: computeRedundancyPenalty(output), weight: 0.10 },
  ];

  const composite = Math.round(
    metrics.reduce((sum, m) => sum + m.value * m.weight, 0)
  );

  return { metrics, composite };
}

export function computeObjectiveScores(input: string, baselineOutput: string, protocolOutput: string): ObjectiveScoreResult {
  const baseline = scoreOutput(input, baselineOutput);
  const protocol = scoreOutput(input, protocolOutput);

  const margin = protocol.composite - baseline.composite;
  let verdict: "baseline" | "protocol" | "tie";
  if (Math.abs(margin) <= 3) {
    verdict = "tie";
  } else if (margin > 0) {
    verdict = "protocol";
  } else {
    verdict = "baseline";
  }

  return { baseline, protocol, verdict, margin };
}
