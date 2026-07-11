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
    return { hasBaseline: false, hasResonance: false, baseline: null, resonance: null, signals: null };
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
    return { hasBaseline, hasResonance, baseline: baselineInfo, resonance: resonanceInfo, signals: null };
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
  };
}
