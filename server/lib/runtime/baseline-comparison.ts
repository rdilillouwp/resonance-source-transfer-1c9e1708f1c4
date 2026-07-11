export type DiffReason = "OVERCONFIDENCE" | "UNKNOWN" | "CONTRADICTION" | "STRUCTURE";

export interface SentenceDiffEntry {
  type: "unchanged" | "removed" | "added" | "modified";
  baseline: string | null;
  resonance: string | null;
  reason: DiffReason | null;
}

export interface BaselineComparison {
  hasBaseline: boolean;
  hasResonance: boolean;
  baseline: {
    wordCount: number;
    charCount: number;
    sourceType: string | null;
    opener: string | null;
  } | null;
  resonance: {
    wordCount: number;
    charCount: number;
    stale: boolean;
    opener: string | null;
  } | null;
  signals: {
    lengthRatioPercent: number | null;
    qualificationsBaseline: number;
    qualificationsResonance: number;
    unknownsBaseline: number;
    unknownsResonance: number;
    contradictionMarkersBaseline: number;
    contradictionMarkersResonance: number;
    structureSectionsBaseline: number;
    structureSectionsResonance: number;
    hedgesAddedByResonance: number;
    unknownsAddedByResonance: number;
    contradictionsAddedByResonance: number;
    structureAddedByResonance: number;
  } | null;
  sentenceDiff: SentenceDiffEntry[] | null;
}

const QUALIFICATION_PATTERNS = [
  /\bmay\b/gi,
  /\bmight\b/gi,
  /\bcould\b/gi,
  /\bpossibly\b/gi,
  /\bperhaps\b/gi,
  /\bprobably\b/gi,
  /\bseems\b/gi,
  /\bappears\b/gi,
  /\bsuggests\b/gi,
  /\blikely\b/gi,
  /\bunlikely\b/gi,
  /\bapproximately\b/gi,
  /\boften\b/gi,
  /\btypically\b/gi,
  /\bgenerally\b/gi,
  /\bsomewhat\b/gi,
  /\bpartially\b/gi,
  /\bconditionally\b/gi,
  /\bsubject to\b/gi,
  /\bdepend(?:s|ing)?\b/gi,
];

const UNKNOWN_PATTERNS = [
  /\bunknown\b/gi,
  /\bunclear\b/gi,
  /\buncertain\b/gi,
  /\bcannot (?:determine|confirm|verify|assess)\b/gi,
  /\bno (?:data|information|evidence) (?:available|found|provided)\b/gi,
  /\bnot (?:specified|stated|disclosed|available|confirmed|verified)\b/gi,
  /\blimited (?:data|information|evidence)\b/gi,
  /\binsufficient (?:data|information|evidence)\b/gi,
  /\bwithout (?:further|more|additional) (?:information|data|context)\b/gi,
  /\bcannot be (?:determined|confirmed|verified|established)\b/gi,
];

const CONTRADICTION_PATTERNS = [
  /\bhowever\b/gi,
  /\bnevertheless\b/gi,
  /\bnonetheless\b/gi,
  /\bon the other hand\b/gi,
  /\bconversely\b/gi,
  /\bin contrast\b/gi,
  /\bdespite\b/gi,
  /\balthough\b/gi,
  /\bwhereas\b/gi,
  /\bwhile\b/gi,
  /\bbut\b/gi,
  /\byet\b/gi,
  /\bstill\b/gi,
  /\bcontradicts\b/gi,
  /\bconflicts with\b/gi,
  /\btension between\b/gi,
];

const SECTION_PATTERN = /^#{1,3}\s+.+$/gm;

const MAX_SENTENCES_PER_TEXT = 150;
const MODIFY_SIMILARITY_THRESHOLD = 0.35;
const MAX_DIFF_ENTRIES = 300;

function countMatches(text: string, patterns: RegExp[]): number {
  return patterns.reduce((total, pattern) => {
    const fresh = new RegExp(pattern.source, pattern.flags);
    const matches = text.match(fresh);
    return total + (matches ? matches.length : 0);
  }, 0);
}

function countSections(text: string): number {
  const fresh = new RegExp(SECTION_PATTERN.source, SECTION_PATTERN.flags);
  return (text.match(fresh) ?? []).length;
}

function detectReason(
  type: "removed" | "added" | "modified",
  baseline: string | null,
  resonance: string | null
): DiffReason | null {
  const base = baseline ?? "";
  const reso = resonance ?? "";

  if (type === "modified") {
    const unknAdded = countMatches(reso, UNKNOWN_PATTERNS) - countMatches(base, UNKNOWN_PATTERNS);
    const qualAdded = countMatches(reso, QUALIFICATION_PATTERNS) - countMatches(base, QUALIFICATION_PATTERNS);
    const contrAdded = countMatches(reso, CONTRADICTION_PATTERNS) - countMatches(base, CONTRADICTION_PATTERNS);
    const baseIsHeader = /^#{1,3}\s+/.test(base);
    const resoIsHeader = /^#{1,3}\s+/.test(reso);
    if (unknAdded > 0) return "UNKNOWN";
    if (qualAdded > 0) return "OVERCONFIDENCE";
    if (contrAdded > 0) return "CONTRADICTION";
    if (baseIsHeader || resoIsHeader) return "STRUCTURE";
    return null;
  }

  if (type === "added") {
    if (countMatches(reso, UNKNOWN_PATTERNS) > 0) return "UNKNOWN";
    if (countMatches(reso, QUALIFICATION_PATTERNS) > 0) return "OVERCONFIDENCE";
    if (countMatches(reso, CONTRADICTION_PATTERNS) > 0) return "CONTRADICTION";
    if (/^#{1,3}\s+/.test(reso)) return "STRUCTURE";
    return null;
  }

  if (type === "removed") {
    if (countMatches(base, UNKNOWN_PATTERNS) > 0) return "UNKNOWN";
    if (countMatches(base, CONTRADICTION_PATTERNS) > 0) return "CONTRADICTION";
    if (/^#{1,3}\s+/.test(base)) return "STRUCTURE";
    if (countMatches(base, QUALIFICATION_PATTERNS) === 0 && base.length > 40) return "OVERCONFIDENCE";
    return null;
  }

  return null;
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function opener(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= 280) return trimmed;
  const clip = trimmed.slice(0, 280);
  const lastSpace = clip.lastIndexOf(" ");
  return (lastSpace > 180 ? clip.slice(0, lastSpace) : clip) + "…";
}

function splitSentences(text: string): string[] {
  const lines = text.split(/\n+/);
  const sentences: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Headers, bullets, and blockquotes: treat each line as its own sentence unit
    if (
      trimmed.startsWith("#") ||
      trimmed.startsWith("- ") ||
      trimmed.startsWith("* ") ||
      trimmed.startsWith("> ") ||
      trimmed.startsWith("**") ||
      trimmed.length < 60
    ) {
      sentences.push(trimmed);
      continue;
    }

    // Split prose at sentence-ending punctuation followed by whitespace
    // Using a simple split+rejoin rather than lookbehind for broader compat
    const parts = trimmed.split(/([.!?]+)\s+/);
    let current = "";
    for (let idx = 0; idx < parts.length; idx++) {
      current += parts[idx];
      // Every even segment after idx=0 is punctuation from the split
      if (idx % 2 === 1) {
        const s = current.trim();
        if (s.length > 0) sentences.push(s);
        current = "";
      }
    }
    if (current.trim().length > 0) sentences.push(current.trim());
  }

  return sentences.slice(0, MAX_SENTENCES_PER_TEXT);
}

function sentenceSimilarity(a: string, b: string): number {
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\w\s]/g, "")
      .split(/\s+/)
      .filter(Boolean);

  const aWords = normalize(a);
  const bWords = normalize(b);
  if (aWords.length === 0 && bWords.length === 0) return 1;
  if (aWords.length === 0 || bWords.length === 0) return 0;

  const aSet = new Set(aWords);
  const bSet = new Set(bWords);
  let intersection = 0;
  for (const w of aSet) {
    if (bSet.has(w)) intersection++;
  }
  const union = aSet.size + bSet.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function computeSentenceDiff(
  baseText: string,
  resoText: string
): SentenceDiffEntry[] {
  const baseSentences = splitSentences(baseText);
  const resoSentences = splitSentences(resoText);

  const n = baseSentences.length;
  const m = resoSentences.length;

  // Pre-compute pairwise similarity to avoid recomputing in LCS + backtrack
  // Only compute where the sentence lengths are plausibly similar
  const simCache: Map<string, number> = new Map();
  const getSim = (bi: number, ri: number): number => {
    const key = `${bi}:${ri}`;
    let v = simCache.get(key);
    if (v === undefined) {
      v = sentenceSimilarity(baseSentences[bi], resoSentences[ri]);
      simCache.set(key, v);
    }
    return v;
  };

  // Build LCS table treating both exact matches AND near-matches as "matching"
  // This ensures sentences that were rewritten maintain their positional order
  // in the diff output rather than being classified as unrelated removes/adds.
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array(m + 1).fill(0)
  );

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const exact = baseSentences[i - 1] === resoSentences[j - 1];
      const similar =
        !exact && getSim(i - 1, j - 1) >= MODIFY_SIMILARITY_THRESHOLD;
      if (exact || similar) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  // Backtrack: classify each matched pair as unchanged or modified based on
  // whether the two sentences are identical or merely similar.
  type RawOp =
    | { type: "unchanged"; bi: number; ri: number }
    | { type: "modified"; bi: number; ri: number }
    | { type: "baseline_only"; bi: number }
    | { type: "resonance_only"; ri: number };

  const ops: RawOp[] = [];
  let i = n;
  let j = m;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const exact = baseSentences[i - 1] === resoSentences[j - 1];
      const similar =
        !exact && getSim(i - 1, j - 1) >= MODIFY_SIMILARITY_THRESHOLD;
      if (exact || similar) {
        ops.unshift(
          exact
            ? { type: "unchanged", bi: i - 1, ri: j - 1 }
            : { type: "modified", bi: i - 1, ri: j - 1 }
        );
        i--;
        j--;
        continue;
      }
    }
    if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      ops.unshift({ type: "resonance_only", ri: j - 1 });
      j--;
    } else {
      ops.unshift({ type: "baseline_only", bi: i - 1 });
      i--;
    }
  }

  // Convert raw ops to final diff entries
  const result: SentenceDiffEntry[] = [];

  for (const op of ops) {
    if (op.type === "unchanged") {
      result.push({
        type: "unchanged",
        baseline: baseSentences[op.bi],
        resonance: resoSentences[op.ri],
        reason: null,
      });
    } else if (op.type === "modified") {
      const base = baseSentences[op.bi];
      const reso = resoSentences[op.ri];
      result.push({
        type: "modified",
        baseline: base,
        resonance: reso,
        reason: detectReason("modified", base, reso),
      });
    } else if (op.type === "baseline_only") {
      const base = baseSentences[op.bi];
      result.push({
        type: "removed",
        baseline: base,
        resonance: null,
        reason: detectReason("removed", base, null),
      });
    } else {
      const reso = resoSentences[(op as { type: "resonance_only"; ri: number }).ri];
      result.push({
        type: "added",
        baseline: null,
        resonance: reso,
        reason: detectReason("added", null, reso),
      });
    }
  }

  return result.slice(0, MAX_DIFF_ENTRIES);
}

export function computeBaselineComparison(session: {
  standardOutput: string | null | undefined;
  synthesizedOutput: string | null | undefined;
  baselineSourceType: string | null | undefined;
  synthesizedOutputStale: boolean;
}): BaselineComparison {
  const baseText = (session.standardOutput ?? "").trim();
  const resoText = (session.synthesizedOutput ?? "").trim();

  const hasBaseline = baseText.length > 0;
  const hasResonance = resoText.length > 0;

  if (!hasBaseline && !hasResonance) {
    return { hasBaseline: false, hasResonance: false, baseline: null, resonance: null, signals: null, sentenceDiff: null };
  }

  const baselineInfo = hasBaseline
    ? {
        wordCount: wordCount(baseText),
        charCount: baseText.length,
        sourceType: session.baselineSourceType ?? null,
        opener: opener(baseText),
      }
    : null;

  const resonanceInfo = hasResonance
    ? {
        wordCount: wordCount(resoText),
        charCount: resoText.length,
        stale: session.synthesizedOutputStale,
        opener: opener(resoText),
      }
    : null;

  if (!hasBaseline || !hasResonance) {
    return { hasBaseline, hasResonance, baseline: baselineInfo, resonance: resonanceInfo, signals: null, sentenceDiff: null };
  }

  const qualBase = countMatches(baseText, QUALIFICATION_PATTERNS);
  const qualReso = countMatches(resoText, QUALIFICATION_PATTERNS);
  const unknBase = countMatches(baseText, UNKNOWN_PATTERNS);
  const unknReso = countMatches(resoText, UNKNOWN_PATTERNS);
  const contrBase = countMatches(baseText, CONTRADICTION_PATTERNS);
  const contrReso = countMatches(resoText, CONTRADICTION_PATTERNS);
  const sectBase = countSections(baseText);
  const sectReso = countSections(resoText);
  const lengthRatio = Math.round((resoText.length / baseText.length) * 100);

  const sentenceDiff = computeSentenceDiff(baseText, resoText);

  return {
    hasBaseline,
    hasResonance,
    baseline: baselineInfo,
    resonance: resonanceInfo,
    signals: {
      lengthRatioPercent: lengthRatio,
      qualificationsBaseline: qualBase,
      qualificationsResonance: qualReso,
      unknownsBaseline: unknBase,
      unknownsResonance: unknReso,
      contradictionMarkersBaseline: contrBase,
      contradictionMarkersResonance: contrReso,
      structureSectionsBaseline: sectBase,
      structureSectionsResonance: sectReso,
      hedgesAddedByResonance: qualReso - qualBase,
      unknownsAddedByResonance: unknReso - unknBase,
      contradictionsAddedByResonance: contrReso - contrBase,
      structureAddedByResonance: sectReso - sectBase,
    },
    sentenceDiff,
  };
}
