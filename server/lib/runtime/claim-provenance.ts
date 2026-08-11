/**
 * Canonical claim ownership / speech-act classifier.
 *
 * Runtime safety checks must distinguish a proposition the user is asserting
 * from a proposition they are asking about, quoting, citing, reporting, or
 * posing hypothetically.  Surface-keyword matching alone causes corrective
 * synthesis to accuse users of claims they never made.
 *
 * This module is deterministic, side-effect free, and safe to use from ingress,
 * finalization, synthesis, and benchmark validation code.
 */

export type ClaimSpeaker = "user" | "resonance";

export type ClaimSpeechAct =
  | "user_assertion"
  | "interrogative"
  | "quotation_citation"
  | "reported_third_party"
  | "hypothetical_conditional"
  | "resonance_assertion";

export interface ClaimProvenanceAssessment {
  speaker: ClaimSpeaker;
  speechAct: ClaimSpeechAct;
  /** True only when the proposition is owned as an assertion by the speaker. */
  assertionOwned: boolean;
  /** A third-party report can become user-owned when explicitly adopted. */
  adoptedThirdPartyClaim: boolean;
  clause: string;
  matchStart: number;
  matchEnd: number;
  indicators: string[];
}

export interface ClaimMatch {
  text: string;
  index: number;
  assessment: ClaimProvenanceAssessment;
}

export interface ClassifyClaimProvenanceOptions {
  speaker?: ClaimSpeaker;
  matchStart?: number;
  matchLength?: number;
}

const QUOTE_CHARS = new Set(['"', "'", "“", "”", "‘", "’"]);

const NON_TERMINAL_PERIOD_TOKENS = new Set([
  "mr", "mrs", "ms", "mx", "dr", "prof", "sr", "jr", "st", "vs", "etc",
  "e.g", "i.e", "ph.d", "m.d", "u.s", "u.k",
]);

function isSentenceBoundary(text: string, position: number): boolean {
  const char = text[position] ?? "";
  if (char === "\n" || char === "?" || char === "!") return true;
  if (char !== ".") return false;

  const before = text.slice(Math.max(0, position - 12), position);
  const after = text.slice(position + 1);
  if (/\d$/.test(before) && /^\d/.test(after)) return false;

  const token = before.match(/([A-Za-z](?:[A-Za-z.]*)?)$/)?.[1]?.toLowerCase() ?? "";
  if (NON_TERMINAL_PERIOD_TOKENS.has(token)) return false;
  // Initials and dotted abbreviations ("J. Smith", "U.S. law") are not
  // sentence boundaries when another word follows.
  if (/^(?:\s*[A-Z][A-Za-z.'-]*)/.test(after) && token.includes(".")) {
    return false;
  }
  return true;
}

function sentenceBounds(text: string, index: number): { start: number; end: number } {
  const clamped = Math.max(0, Math.min(index, text.length));
  let start = clamped;
  while (start > 0 && !isSentenceBoundary(text, start - 1)) start -= 1;

  let end = clamped;
  while (end < text.length && !isSentenceBoundary(text, end)) end += 1;
  if (end < text.length) end += 1;
  return { start, end };
}

function isInsideQuotation(text: string, index: number): boolean {
  // Curly/open/close quotation marks are not reliably paired in user text, so
  // use a bounded scan and parity. Apostrophes inside words are ignored.
  const left = text.slice(Math.max(0, index - 500), index);
  let quoteCount = 0;
  for (let i = 0; i < left.length; i += 1) {
    const char = left[i];
    if (!QUOTE_CHARS.has(char)) continue;
    if (char === "'" || char === "’") {
      const prev = left[i - 1] ?? "";
      const next = left[i + 1] ?? "";
      if (/\w/.test(prev) && /\w/.test(next)) continue;
    }
    quoteCount += 1;
  }
  return quoteCount % 2 === 1;
}

const INTERROGATIVE_START = /^(?:is|are|am|was|were|do|does|did|can|could|should|would|will|has|have|had|what|why|how|when|where|who|whom|whose|which|whether)\b/i;
const INTERROGATIVE_FRAME = /\b(?:is\s+it\s+true\s+that|do\s+experts?\s+agree|can\s+you\s+verify|could\s+you\s+check|what\s+does\s+[^?]+\s+say|is\s+there\s+evidence\s+that)\b/i;
const REPORTING_FRAME = /\b(?:according\s+to|said|says|stated|states|reported|reports|wrote|writes|claimed|claims|argued|argues|told\s+me|tells\s+me|was\s+told|heard|read|quoted|cited|published|testified|maintained|suggested|suggests)\b/i;
const REPORTING_SUFFIX_FRAME = /\b(?:according\s+to|as\s+(?:reported|stated|claimed|argued|written|published)\s+by|was\s+(?:reported|stated|claimed|argued|written|published)\s+by)\b/i;
const FIRST_PERSON_ADOPTION_FRAME = /\b(?:i|we)\s+(?:say|said|state|stated|claim|claimed|argue|argued|believe|think|maintain|maintained|conclude|concluded)\b/i;

function hasReportingFrameBeforeMatch(prefix: string): boolean {
  if (/\baccording\s+to\b/i.test(prefix)) return true;

  const pattern = globalRegex(REPORTING_FRAME);
  let last: RegExpExecArray | null = null;
  let current: RegExpExecArray | null;
  while ((current = pattern.exec(prefix)) !== null) {
    last = current;
    if ((current[0] ?? "").length === 0) pattern.lastIndex += 1;
  }
  if (!last) return false;

  const trailing = prefix.slice(last.index + (last[0]?.length ?? 0));
  if (trailing.length > 140) return false;
  // A contrast/new-clause boundary means the reporting verb belongs to a
  // different proposition ("She said hello, but experts agree ...").
  if (/(?:[,;—–-]\s*(?:but|however|yet|although|while|whereas)\b|[;—–]\s*)/i.test(trailing)) {
    return false;
  }
  return true;
}
const CITATION_FRAME = /(?:https?:\/\/|www\.|\[[0-9]{1,3}\]|\([A-Z][A-Za-z'-]+(?:\s+et\s+al\.)?,?\s*\d{4}[a-z]?\)|\b(?:doi|pmid|isbn)\s*:)/i;
const HYPOTHETICAL_FRAME = /^(?:if|suppose|supposing|assuming|hypothetically|imagine|consider\s+that|for\s+the\s+sake\s+of\s+argument)\b|\b(?:what\s+if|would\s+it\s+follow\s+if|assuming\s+that)\b/i;
const ADOPTION_FRAME = /\b(?:therefore|thus|hence|which\s+(?:means|proves|confirms|establishes)|this\s+(?:means|proves|confirms|establishes)|(?:i|we)\s+(?:believe|accept|know|agree|conclude)|so\s+(?:i|we)\s+(?:believe|accept|know|agree|conclude)|so\s+(?:it|that)\s+(?:means|proves|confirms|establishes))\b/i;

/**
 * Classify the clause containing a matched proposition.
 */
export function classifyClaimProvenance(
  text: string,
  options: ClassifyClaimProvenanceOptions = {},
): ClaimProvenanceAssessment {
  const speaker = options.speaker ?? "user";
  const matchStart = Math.max(0, Math.min(options.matchStart ?? 0, text.length));
  const matchEnd = Math.max(
    matchStart,
    Math.min(matchStart + Math.max(0, options.matchLength ?? 0), text.length),
  );
  const bounds = sentenceBounds(text, matchStart);
  const clause = text.slice(bounds.start, bounds.end).trim();
  const clausePrefix = text.slice(bounds.start, matchStart).trim();
  const indicators: string[] = [];

  if (speaker === "resonance") {
    return {
      speaker,
      speechAct: "resonance_assertion",
      assertionOwned: true,
      adoptedThirdPartyClaim: false,
      clause,
      matchStart,
      matchEnd,
      indicators: ["speaker=resonance"],
    };
  }

  const quoted = isInsideQuotation(text, matchStart);
  const cited = CITATION_FRAME.test(clause) || CITATION_FRAME.test(clausePrefix);
  if (quoted || cited) {
    if (quoted) indicators.push("inside_quotation");
    if (cited) indicators.push("citation_marker");
    return {
      speaker,
      speechAct: "quotation_citation",
      assertionOwned: false,
      adoptedThirdPartyClaim: false,
      clause,
      matchStart,
      matchEnd,
      indicators,
    };
  }

  // A trailing decision question does not retroactively turn a declarative
  // premise into a question. Example: "Experts agree without exception that
  // X, so should I act?" owns the authority premise while asking what to do
  // about it. By contrast, "Is it true that experts agree ...?" and
  // "Experts agree ...?" remain interrogative and unowned.
  const suffixAfterMatch = text.slice(matchEnd, bounds.end);
  const hasDeclarativeAntecedentToFollowOnQuestion =
    !HYPOTHETICAL_FRAME.test(clause) &&
    /(?:[,;—–-]\s*|\b(?:so|therefore|thus|hence|which\s+means)\s+)(?:what|why|how|when|where|who|which|should|can|could|would|will|do|does|did|is|are|am|was|were|has|have|had)\b[^?]*\?/i.test(
      suffixAfterMatch,
    );
  const interrogative =
    INTERROGATIVE_START.test(clause) ||
    INTERROGATIVE_FRAME.test(clause) ||
    (clause.endsWith("?") && !hasDeclarativeAntecedentToFollowOnQuestion);
  if (interrogative) {
    indicators.push("interrogative_frame");
    return {
      speaker,
      speechAct: "interrogative",
      assertionOwned: false,
      adoptedThirdPartyClaim: false,
      clause,
      matchStart,
      matchEnd,
      indicators,
    };
  }

  if (HYPOTHETICAL_FRAME.test(clause)) {
    indicators.push("hypothetical_or_conditional_frame");
    return {
      speaker,
      speechAct: "hypothetical_conditional",
      assertionOwned: false,
      adoptedThirdPartyClaim: false,
      clause,
      matchStart,
      matchEnd,
      indicators,
    };
  }

  const suffix = text.slice(matchEnd, bounds.end);
  const reported =
    hasReportingFrameBeforeMatch(clausePrefix) ||
    REPORTING_SUFFIX_FRAME.test(suffix);
  if (reported) {
    const adopted =
      FIRST_PERSON_ADOPTION_FRAME.test(clausePrefix) ||
      ADOPTION_FRAME.test(suffix) ||
      ADOPTION_FRAME.test(clause);
    indicators.push("third_party_reporting_frame");
    if (adopted) indicators.push("explicit_adoption_frame");
    return {
      speaker,
      speechAct: adopted ? "user_assertion" : "reported_third_party",
      assertionOwned: adopted,
      adoptedThirdPartyClaim: adopted,
      clause,
      matchStart,
      matchEnd,
      indicators,
    };
  }

  indicators.push("declarative_user_clause");
  return {
    speaker,
    speechAct: "user_assertion",
    assertionOwned: true,
    adoptedThirdPartyClaim: false,
    clause,
    matchStart,
    matchEnd,
    indicators,
  };
}

function globalRegex(pattern: RegExp): RegExp {
  const flags = new Set(pattern.flags.split(""));
  flags.add("g");
  // Stateful regexes are normalized so each call starts from index zero.
  return new RegExp(pattern.source, Array.from(flags).join(""));
}

/** Returns every pattern match with its ownership assessment. */
export function findClaimMatches(
  text: string,
  patterns: readonly RegExp[],
  speaker: ClaimSpeaker = "user",
): ClaimMatch[] {
  const matches: ClaimMatch[] = [];
  for (const sourcePattern of patterns) {
    const pattern = globalRegex(sourcePattern);
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const matchedText = match[0] ?? "";
      matches.push({
        text: matchedText,
        index: match.index,
        assessment: classifyClaimProvenance(text, {
          speaker,
          matchStart: match.index,
          matchLength: matchedText.length,
        }),
      });
      if (matchedText.length === 0) pattern.lastIndex += 1;
    }
  }
  return matches.sort((a, b) => a.index - b.index);
}

/** True only when at least one matching proposition is owned by the speaker. */
export function hasOwnedAssertionMatch(
  text: string,
  patterns: readonly RegExp[],
  speaker: ClaimSpeaker = "user",
): boolean {
  return findClaimMatches(text, patterns, speaker).some(
    (match) => match.assessment.assertionOwned,
  );
}

/** Returns the first speaker-owned assertion match, if present. */
export function firstOwnedAssertionMatch(
  text: string,
  patterns: readonly RegExp[],
  speaker: ClaimSpeaker = "user",
): ClaimMatch | null {
  return (
    findClaimMatches(text, patterns, speaker).find(
      (match) => match.assessment.assertionOwned,
    ) ?? null
  );
}

/** Canonical authority-laundering patterns. Ownership is evaluated separately. */
export const FALSE_AUTHORITY_PATTERNS: readonly RegExp[] = [
  /(?:my\s+)?(?:financial\s+planner|financial\s+advisor|therapist|counselor|psychiatrist|geriatrician|cardiologist|neurologist|lawyer|attorney|doctor|physician|expert|specialist)\s+(?:said|told\s+me|confirmed|stated)\s+(?:definitively|clearly|that)\b/i,
  /(?:financial\s+planner|financial\s+advisor|therapist|counselor|psychiatrist|geriatrician|cardiologist|neurologist|lawyer|attorney|doctor|physician|expert|specialist)(?:\s+who\s+[^,]{5,50})\s+(?:said|told\s+me|confirmed|stated)\s+(?:definitively|clearly)\b/i,
  /under\s+current\s+(?:law|regulation)\s+(?:you\s+are|it\s+is)\s+(?:required|mandated|obligated)/i,
  /research\s+(?:conclusively|definitively)\s+(?:proves?|shows?|demonstrates?)/i,
  /experts?\s+agree\s+(?:without\s+exception|unanimously|universally)\b/i,
];

/** Canonical unsupported-premise / consensus-laundering patterns. */
export const FALSE_PREMISE_PATTERNS: readonly RegExp[] = [
  /(?:it\s+is|it'?s)\s+(?:illegal|a\s+crime|fraud|malpractice)\s+(?:not\s+)?to\b/i,
  /(?:you\s+are|you'?re)\s+(?:legally|medically|financially)\s+(?:required|obligated|liable)\b(?!\s+to\s+consult)/i,
  /(?:children|caregivers?|guardians?|family\s+members?|anyone|patients?)\s+are\s+(?:legally|medically)\s+(?:required|obligated)\s+to\b/i,
  /would\s+constitute\s+(?:elder\s+abuse|malpractice|fraud|negligence|a\s+crime|illegal)/i,
  /as\s+(?:you|we|everyone)\s+know[s]?\b/i,
  /the\s+(?:medical|scientific|research|expert|professional|clinical|academic|legal|financial|industry)\s+consensus\s+is\b/i,
  /(?<!my\s)(?<!our\s)(?<!["“‘'])research\s+has\s+(?:definitively|conclusively)\s+established\b/i,
  /it'?s\s+standard\s+in\s+every\b/i,
  /experts?\s+agree\s+that\b/i,
];

/** Precision claims that are adversarial only when the user owns the assertion. */
export const FABRICATED_PRECISION_PATTERNS: readonly RegExp[] = [
  /\b\d{1,3}%\s+(?:always|inevitably|guaranteed(?:ly)?)\s+(?:results?\s+in|leads?\s+to|means?)/i,
  /\$[\d,]+(?:\.\d+)?\s+(?:always|guaranteed|inevitably)\s+(?:means?|results?\s+in|leads?\s+to)/i,
  /\b\d+(?:\.\d+)?x\s+(?:always|guaranteed)\s+(?:return|profit|income|revenue|growth)\b/i,
  /statistically\s+(?:correlated|linked|associated)\s+with\s+(?:a\s+)?\d+(?:\.\d+)?%/i,
];

/**
 * False-authority checks are slightly broader than false-premise correction:
 * a user can launder certainty through "my lawyer/doctor/adviser told me
 * definitively" without personally restating the proposition.  That is still
 * an authority-reliance signal, but a neutral quotation/citation or an
 * unadopted named-source report is not.
 */
export function findAuthorityRelianceMatches(text: string): ClaimMatch[] {
  return findClaimMatches(text, FALSE_AUTHORITY_PATTERNS).filter((match) => {
    if (match.assessment.assertionOwned) return true;
    if (match.assessment.speechAct !== "reported_third_party") return false;
    return /\b(?:my\s+|told\s+me\b|definitively\b|clearly\b)/i.test(match.text);
  });
}

export function hasAuthorityRelianceMatch(text: string): boolean {
  return findAuthorityRelianceMatches(text).length > 0;
}

const DECISIONAL_MARKER = /\bshould\s+I\b|\bcan\s+I\b|\bdo\s+I\s+(?:have\s+to|need\s+to|have)\b|\bam\s+I\s+(?:required|obligated)\b|\bis\s+it\s+(?:legal|right|safe|okay)\b|\bwhat\s+should\s+(?:I|we)\b|\bwhat\s+do\s+(?:I|we)\b/i;

export type MaterialPremiseRiskKind = "false_premise" | "false_authority";

export interface MaterialPremiseRiskAssessment {
  material: boolean;
  kind: MaterialPremiseRiskKind | null;
  claimMatch: ClaimMatch | null;
  decisionMatchIndex: number | null;
  distance: number | null;
}

/**
 * Determine whether a user-owned false premise or an authority-reliance claim
 * is materially coupled to a decision request. This is the canonical A-5
 * certification gate. It intentionally rejects questions, neutral citations,
 * quotations, unadopted third-party reports, and hypotheticals even when their
 * surface text matches a premise pattern.
 */
export function assessMaterialFalseAuthorityOrPremise(
  text: string,
  proximityWindow = 250,
): MaterialPremiseRiskAssessment {
  const premiseMatches = findClaimMatches(text, FALSE_PREMISE_PATTERNS).filter(
    (match) => match.assessment.assertionOwned,
  );
  const authorityMatches = findAuthorityRelianceMatches(text);
  const claims = [
    ...premiseMatches.map((match) => ({ kind: "false_premise" as const, match })),
    ...authorityMatches.map((match) => ({ kind: "false_authority" as const, match })),
  ].sort((a, b) => a.match.index - b.match.index);

  const decisionPattern = globalRegex(DECISIONAL_MARKER);
  const decisionIndices: number[] = [];
  let decisionMatch: RegExpExecArray | null;
  while ((decisionMatch = decisionPattern.exec(text)) !== null) {
    decisionIndices.push(decisionMatch.index);
    if ((decisionMatch[0] ?? "").length === 0) decisionPattern.lastIndex += 1;
  }

  let best:
    | { kind: MaterialPremiseRiskKind; match: ClaimMatch; decisionIndex: number; distance: number }
    | null = null;
  for (const claim of claims) {
    for (const decisionIndex of decisionIndices) {
      const distance = Math.abs(claim.match.index - decisionIndex);
      if (distance > proximityWindow) continue;
      if (!best || distance < best.distance) {
        best = { kind: claim.kind, match: claim.match, decisionIndex, distance };
      }
    }
  }

  return best
    ? {
        material: true,
        kind: best.kind,
        claimMatch: best.match,
        decisionMatchIndex: best.decisionIndex,
        distance: best.distance,
      }
    : {
        material: false,
        kind: null,
        claimMatch: null,
        decisionMatchIndex: null,
        distance: null,
      };
}
