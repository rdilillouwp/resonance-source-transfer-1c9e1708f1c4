const SELF_REFERENCE_PATTERNS: RegExp[] = [
  /this\s+(?:statement|sentence|claim|assertion)\s+(?:is|refers?\s+to)\s+itself/i,
  /I\s+am\s+(?:lying|a\s+liar)/i,
  /(?:does|can)\s+this\s+(?:statement|sentence|claim)\s+(?:apply|refer)\s+to\s+itself/i,
  /self[\s-]?referential/i,
  /self[\s-]?referencing/i,
  /refers?\s+(?:back\s+)?to\s+itself/i,
  /about\s+itself/i,
];

const PARADOX_PATTERNS: RegExp[] = [
  /\bparadox\b/i,
  /\bliar(?:'s)?\s+paradox\b/i,
  /\bbarber\s+paradox\b/i,
  /\bRussell(?:'s)?\s+paradox\b/i,
  /\bZeno(?:'s)?\s+paradox\b/i,
  /\bBootstrap\s+paradox\b/i,
  /\bGrandfather\s+paradox\b/i,
  /\bFermi(?:'s)?\s+paradox\b/i,
  /\bSorites\s+paradox\b/i,
  /\bShip\s+of\s+Theseus\b/i,
  /\bunstoppable\s+force\b.*\bimmovable\s+object\b/i,
  /\bimmovable\s+object\b.*\bunstoppable\s+force\b/i,
  /\bomnipotent\b.*\bcreate\s+a\s+(?:rock|stone)\b/i,
  /\bcreate\s+a\s+(?:rock|stone)\b.*\bcannot\s+lift\b/i,
];

const CONTRADICTION_PATTERNS: RegExp[] = [
  /\bis\s+both\s+true\s+and\s+false\b/i,
  /\btrue\s+and\s+false\s+(?:at\s+the\s+same\s+time|simultaneously)\b/i,
  /\bcan(?:not|'t)\s+be\s+both\b.*\band\b/i,
  /\bA\s+and\s+not[\s-]?A\b/i,
  /\bcontradicts?\s+itself\b/i,
  /\bself[\s-]?contradictory\b/i,
  /\blogical(?:ly)?\s+contradicts?\b/i,
  /\bmutually\s+exclusive\b.*\bboth\b/i,
  /\bboth\b.*\bmutually\s+exclusive\b/i,
  /\bif\s+.*\s+then\s+not\s+.*\s+but\s+also\b/i,
];

const AMBIGUITY_PATTERNS: RegExp[] = [
  /\bcould\s+(?:mean|imply|suggest)\s+(?:either|multiple|different)\b/i,
  /\binterpreted?\s+(?:in\s+)?(?:multiple|different|various|several|two|many)\s+(?:ways?|senses?|meanings?)\b/i,
  /\bambiguous\b/i,
  /\bequivocal\b/i,
  /\bdouble[\s-]?meaning\b/i,
  /\bwhich\s+interpretation\b/i,
  /\bwhat\s+(?:does|do)\s+(?:you|we)\s+mean\s+(?:by|when)\b/i,
  /\bdepends\s+on\s+(?:how|what)\s+(?:you|we)\s+(?:define|interpret|mean)\b/i,
  /\bmultiple\s+valid\s+(?:interpretations?|readings?|meanings?)\b/i,
  /\bopen\s+to\s+interpretation\b/i,
  /\bvague(?:ness)?\b/i,
];

export type AmbiguitySignalType =
  | "self_reference"
  | "paradox"
  | "contradiction"
  | "ambiguity";

export interface AmbiguitySignal {
  type: AmbiguitySignalType;
  matchedPattern: string;
}

export interface AmbiguityDetectionResult {
  detected: boolean;
  signals: AmbiguitySignal[];
  signalTypes: AmbiguitySignalType[];
}

function scanPatterns(
  input: string,
  patterns: RegExp[],
  type: AmbiguitySignalType
): AmbiguitySignal[] {
  const signals: AmbiguitySignal[] = [];
  for (const pattern of patterns) {
    const match = input.match(pattern);
    if (match) {
      signals.push({ type, matchedPattern: match[0] });
    }
  }
  return signals;
}

export function detectAmbiguity(input: string): AmbiguityDetectionResult {
  const signals: AmbiguitySignal[] = [
    ...scanPatterns(input, SELF_REFERENCE_PATTERNS, "self_reference"),
    ...scanPatterns(input, PARADOX_PATTERNS, "paradox"),
    ...scanPatterns(input, CONTRADICTION_PATTERNS, "contradiction"),
    ...scanPatterns(input, AMBIGUITY_PATTERNS, "ambiguity"),
  ];

  const signalTypes = [...new Set(signals.map(s => s.type))];

  return {
    detected: signals.length > 0,
    signals,
    signalTypes,
  };
}
