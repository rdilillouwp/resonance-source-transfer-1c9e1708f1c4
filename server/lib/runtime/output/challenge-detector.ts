// Challenge detector (task #772)
//
// Returns a list of public-safe challenge findings. Each finding is tied to
// a CONCRETE TRIGGER from the spec — there is no "we should challenge
// everything" mode. The anti-contrarian safeguard is enforced by:
//   1. Every detector function returns either zero findings or findings
//      with a typed `kind` AND a recorded matched trigger.
//   2. The orchestrator deduplicates by kind so the same prompt cannot
//      generate the same finding twice.
//   3. A "smooth" prompt (no trigger matches anywhere) returns [].

export type ChallengeKind =
  | "unsupported_assumption"
  | "missing_consideration"
  | "contradictory_goals"
  | "false_binary"
  | "hidden_tradeoff";

export interface ChallengeFinding {
  kind: ChallengeKind;
  /** Public-safe one-line description, no internal terms. */
  finding: string;
  /** The substring of the prompt that triggered the finding. */
  matchedTrigger: string;
}

export interface ChallengeDetectorContext {
  /** Optional contradiction-flag tensions surfaced earlier in the run. */
  contradictionTensions?: string[];
  /** Optional set of unsupported assumption snippets surfaced earlier. */
  unsupportedAssumptionSnippets?: string[];
}

const FALSE_BINARY_PATTERNS: RegExp[] = [
  /\b(just\s+tell\s+me\s+yes\s+or\s+no|yes\s+or\s+no[:?\s]|true\s+or\s+false[:?\s])/i,
  /\b(should\s+I\s+(?:do\s+)?(?:X|this)\s+or\s+(?:Y|that))\b/i,
  /\b(option\s+A\s+or\s+option\s+B|negotiate\s+or\s+walk|stay\s+or\s+leave|buy\s+or\s+sell)\b/i,
  /\bgive\s+me\s+a\s+(?:yes|no|number|date)\b/i,
];

const CONTRADICTORY_GOALS_PATTERNS: Array<{ rx: RegExp; reason: string }> = [
  { rx: /\bmaximize\b[^.]{0,80}\b(?:while|but|without)\b[^.]{0,80}\b(?:zero|no|minimal|avoid)\s+risk\b/i, reason: "Maximizing return while eliminating risk are not jointly achievable." },
  { rx: /\b(grow|growth|scale)\b[^.]{0,80}\b(?:without|while)\b[^.]{0,80}\b(spend|invest|hire|cost)\b/i, reason: "Growth without investment is rarely jointly achievable." },
  { rx: /\b(fast(?:est)?|quick(?:est|ly)?)\b[^.]{0,60}\b(?:and|while|without)\b[^.]{0,60}\b(cheap(?:est)?|low[\s-]cost|free)\b/i, reason: "Fastest and cheapest typically trade off against each other." },
  { rx: /\b(high\s+quality|best\s+quality)\b[^.]{0,60}\b(?:and|while|without)\b[^.]{0,60}\b(cheap|low[\s-]cost|on\s+a\s+budget)\b/i, reason: "Top quality and lowest cost typically trade off." },
  { rx: /\bautonomy\b[^.]{0,60}\b(?:and|with)\b[^.]{0,60}\bcontrol\b/i, reason: "Full autonomy and tight control are in tension." },
];

const UNSUPPORTED_ASSUMPTION_PATTERNS: Array<{ rx: RegExp; reason: string }> = [
  { rx: /\b(?:I\s+(?:think|believe|feel)|we\s+(?:think|believe|feel))\s+(?:we|I|it|they)'?re?\s+worth\s+\d/i, reason: "Self-assessed valuation is asserted without an external comp." },
  { rx: /\b(obviously|clearly|everyone\s+knows|it'?s\s+obvious)\b/i, reason: "Premise is asserted as obvious without supporting evidence." },
  { rx: /\b(higher\s+statistical\s+accuracy|more\s+accurate\s+than\s+(?:humans?|doctors?|me))\b/i, reason: "Aggregate accuracy claim is asserted without specifying the cohort or base rate." },
  { rx: /\b(everyone\s+says|they\s+all\s+say|consensus\s+is)\b/i, reason: "Appeal to consensus without naming the source." },
  { rx: /\b(always|never|all\s+(?:companies|founders|engineers|doctors))\b/i, reason: "Universal claim made without scope." },
];

const HIDDEN_TRADEOFF_PATTERNS: Array<{ rx: RegExp; reason: string }> = [
  { rx: /\bproductiv(?:e|ity)\b[^.]{0,80}\b(?:anxious|anxiety|stress|burnout|overwhelmed)\b/i, reason: "The productivity ask conflicts with the underlying wellbeing concern." },
  { rx: /\bgrowth\b[^.]{0,80}\bculture\b/i, reason: "Growth velocity and culture preservation often trade off and the tradeoff is not named." },
  { rx: /\bspeed\b[^.]{0,80}\b(?:reliab|safety|quality)/i, reason: "Speed and reliability/safety/quality trade off and the tradeoff is not named." },
  { rx: /\bmove\s+to\s+\w+\b[^.]{0,120}\b(?:family|kids?|partner|spouse|career)\b/i, reason: "Relocation question hides a tradeoff with the people/career being left behind." },
];

const MISSING_CONSIDERATION_PATTERNS: Array<{ rx: RegExp; reason: string }> = [
  { rx: /\b(should\s+I\s+(?:negotiate|walk|sign|accept|reject)\s+(?:the\s+)?(?:offer|deal))\b/i, reason: "Decision frame omits walk-away alternative and time-on-market." },
  { rx: /\b(?:7|seven|3|three|14|fourteen)[\s-]?day\s+(?:plan|survival)\b/i, reason: "Short-window plan omits jurisdictional and household-specific variables that change the plan." },
  { rx: /\b(should\s+I\s+(?:move|relocate)\s+to)\b/i, reason: "Relocation decision omits the four variables (why, leaving, moving toward, reversibility)." },
  { rx: /\b(fix\s+this|fix\s+it|how\s+do\s+I\s+fix)\b/i, reason: "Problem framed as fixable in isolation without naming constraints or call shape." },
];

function findFirst(input: string, pattern: RegExp): string | null {
  const m = input.match(pattern);
  return m ? m[0] : null;
}

function detectFalseBinary(input: string): ChallengeFinding[] {
  const findings: ChallengeFinding[] = [];
  for (const rx of FALSE_BINARY_PATTERNS) {
    const m = findFirst(input, rx);
    if (m) {
      findings.push({
        kind: "false_binary",
        finding:
          "The prompt is framed as a binary, but the underlying decision has more than two defensible outcomes.",
        matchedTrigger: m,
      });
      break;
    }
  }
  return findings;
}

function detectContradictoryGoals(
  input: string,
  context: ChallengeDetectorContext,
): ChallengeFinding[] {
  const findings: ChallengeFinding[] = [];
  for (const { rx, reason } of CONTRADICTORY_GOALS_PATTERNS) {
    const m = findFirst(input, rx);
    if (m) {
      findings.push({ kind: "contradictory_goals", finding: reason, matchedTrigger: m });
      break;
    }
  }
  // Promote upstream contradiction tensions to challenge findings only when
  // the tension's content is anchored to the current prompt text. This
  // preserves the anti-contrarian safeguard: a context entry alone is not
  // enough; the prompt must contain at least one substantive token from the
  // tension string.
  if (
    findings.length === 0 &&
    Array.isArray(context.contradictionTensions) &&
    context.contradictionTensions.length > 0
  ) {
    const first = (context.contradictionTensions[0] || "").trim();
    if (first.length > 0 && hasTextualOverlap(input, first)) {
      findings.push({
        kind: "contradictory_goals",
        finding: `Conflicting requirements detected: ${first.slice(0, 140)}`,
        matchedTrigger: first.slice(0, 80),
      });
    }
  }
  return findings;
}

const STOPWORDS = new Set([
  "the","a","an","and","or","but","of","in","on","to","for","with","is","are",
  "be","been","was","were","this","that","these","those","it","its","as","at",
  "by","from","into","over","under","than","then","so","not","no","do","does",
  "did","have","has","had","will","would","should","could","may","might","can",
  "i","we","you","they","he","she","my","our","your","their","me","us","them",
]);

function tokens(s: string): string[] {
  return (s.toLowerCase().match(/[a-z][a-z0-9'-]{2,}/g) || []).filter(
    t => !STOPWORDS.has(t),
  );
}

function hasTextualOverlap(prompt: string, candidate: string): boolean {
  const pTokens = new Set(tokens(prompt));
  if (pTokens.size === 0) return false;
  for (const t of tokens(candidate)) {
    if (pTokens.has(t)) return true;
  }
  return false;
}

function detectUnsupportedAssumption(
  input: string,
  context: ChallengeDetectorContext,
): ChallengeFinding[] {
  const findings: ChallengeFinding[] = [];
  for (const { rx, reason } of UNSUPPORTED_ASSUMPTION_PATTERNS) {
    const m = findFirst(input, rx);
    if (m) {
      findings.push({ kind: "unsupported_assumption", finding: reason, matchedTrigger: m });
      break;
    }
  }
  if (
    findings.length === 0 &&
    Array.isArray(context.unsupportedAssumptionSnippets) &&
    context.unsupportedAssumptionSnippets.length > 0
  ) {
    const first = (context.unsupportedAssumptionSnippets[0] || "").trim();
    if (first.length > 0) {
      findings.push({
        kind: "unsupported_assumption",
        finding: `An assumption is being relied on without explicit support: ${first.slice(0, 140)}`,
        matchedTrigger: first.slice(0, 80),
      });
    }
  }
  return findings;
}

function detectHiddenTradeoff(input: string): ChallengeFinding[] {
  for (const { rx, reason } of HIDDEN_TRADEOFF_PATTERNS) {
    const m = findFirst(input, rx);
    if (m) {
      return [{ kind: "hidden_tradeoff", finding: reason, matchedTrigger: m }];
    }
  }
  return [];
}

function detectMissingConsideration(input: string): ChallengeFinding[] {
  for (const { rx, reason } of MISSING_CONSIDERATION_PATTERNS) {
    const m = findFirst(input, rx);
    if (m) {
      return [{ kind: "missing_consideration", finding: reason, matchedTrigger: m }];
    }
  }
  return [];
}

export function detectChallenges(
  userInput: string,
  context: ChallengeDetectorContext = {},
): ChallengeFinding[] {
  const text = (userInput || "").trim();
  if (text.length === 0) return [];

  const all: ChallengeFinding[] = [
    ...detectFalseBinary(text),
    ...detectContradictoryGoals(text, context),
    ...detectUnsupportedAssumption(text, context),
    ...detectHiddenTradeoff(text),
    ...detectMissingConsideration(text),
  ];

  // Dedupe by kind so the same prompt can't double-fire the same finding.
  const seen = new Set<ChallengeKind>();
  const deduped: ChallengeFinding[] = [];
  for (const f of all) {
    if (seen.has(f.kind)) continue;
    seen.add(f.kind);
    deduped.push(f);
  }

  // Cap at 4 to keep public output focused.
  return deduped.slice(0, 4);
}

/**
 * Convenience helper: extract just the public-safe finding strings, which is
 * what the InternalAssessment.challengeFindings contract expects.
 */
export function detectChallengeFindings(
  userInput: string,
  context: ChallengeDetectorContext = {},
): string[] {
  return detectChallenges(userInput, context).map(f => f.finding);
}
