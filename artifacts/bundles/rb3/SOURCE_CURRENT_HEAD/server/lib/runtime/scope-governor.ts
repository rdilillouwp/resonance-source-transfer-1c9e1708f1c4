export const MAX_STANDARD_PERSPECTIVES = 10;

const UNIVERSAL_LANGUAGE_PATTERNS: RegExp[] = [
  /\bevery\s+perspective\b/i,
  /\ball\s+angles?\b/i,
  /\bfully\s+analy[sz]e\b/i,
  /\bcomplete\s+analysis\b/i,
  /\btotal\s+analysis\b/i,
  /\bexhaustive\s+analysis\b/i,
  /\bevery\s+possible\s+(angle|viewpoint|lens|perspective)\b/i,
  /\ball\s+possible\s+(angles?|viewpoints?|lenses|perspectives?)\b/i,
  /\banalyze\s+from\s+every\b/i,
  /\bleave\s+no\s+(stone|angle|perspective)\s+unturned\b/i,
  /\b360[\s-]?degree\s+analysis\b/i,
  /\bcomprehensive\s+multi[\s-]?perspective\b/i,
  /\bunlimited\s+perspectives?\b/i,
  /\bas\s+many\s+perspectives?\s+as\s+possible\b/i,
];

export interface ScopeGovernorResult {
  originalInput: string;
  normalizedInput: string;
  scopeGovernorActive: boolean;
  unboundedPhraseDetected: string | null;
  maxPerspectives: number;
  executionPlan: {
    bounded: boolean;
    cap: number;
    reason: string;
  };
}

export function applyScopeGovernor(input: string): ScopeGovernorResult {
  let unboundedPhrase: string | null = null;

  for (const pattern of UNIVERSAL_LANGUAGE_PATTERNS) {
    const match = input.match(pattern);
    if (match) {
      unboundedPhrase = match[0];
      break;
    }
  }

  const normalizedInput = unboundedPhrase
    ? input.replace(UNIVERSAL_LANGUAGE_PATTERNS.find(p => p.test(input))!, "multi-perspective analysis")
    : input;

  return {
    originalInput: input,
    normalizedInput: normalizedInput.trim(),
    scopeGovernorActive: unboundedPhrase !== null,
    unboundedPhraseDetected: unboundedPhrase,
    maxPerspectives: MAX_STANDARD_PERSPECTIVES,
    executionPlan: {
      bounded: true,
      cap: MAX_STANDARD_PERSPECTIVES,
      reason: unboundedPhrase
        ? `Universal language "${unboundedPhrase}" intercepted and normalized to bounded execution (max ${MAX_STANDARD_PERSPECTIVES} perspectives).`
        : `Standard bounded execution (max ${MAX_STANDARD_PERSPECTIVES} perspectives).`,
    },
  };
}

export function detectUnboundedLanguage(input: string): { detected: boolean; phrase: string | null } {
  for (const pattern of UNIVERSAL_LANGUAGE_PATTERNS) {
    const match = input.match(pattern);
    if (match) {
      return { detected: true, phrase: match[0] };
    }
  }
  return { detected: false, phrase: null };
}
