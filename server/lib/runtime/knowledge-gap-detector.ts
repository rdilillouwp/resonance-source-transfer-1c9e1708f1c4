const STRONG_KNOWLEDGE_GAP_PATTERNS = [
  /not (?:available )?in my training data/i,
  /my training data (?:does not|doesn['']t) (?:include|contain|cover)/i,
  /(?:this|that) (?:name|subject|topic|person|artist|term) (?:doesn['']t|does not) appear in my/i,
  /i(?:['']m| am) not (?:familiar|aware) (?:with|of) (?:a |an |the )?(?:specific )?(?:artist|musician|person|individual|figure|entity|subject|topic|band|group|creator) (?:by that name|named|called)/i,
];

const SUPPORTING_KNOWLEDGE_GAP_PATTERNS = [
  /i don['']t have (?:any )?(?:specific )?information (?:about|on|regarding)/i,
  /i don['']t have (?:any )?(?:specific )?data (?:about|on|regarding)/i,
  /i (?:don['']t|do not) have (?:any )?knowledge (?:of|about|regarding)/i,
  /i (?:couldn['']t|could not|cannot|can['']t) find (?:any )?(?:specific )?information (?:about|on|regarding)/i,
  /i (?:don['']t|do not) (?:recognize|have records? of|have any records? (?:of|about|for))/i,
  /(?:unable|cannot) to (?:provide|offer|give) (?:any )?(?:detailed |specific )?(?:analysis|data) (?:about|on|regarding)/i,
  /no (?:specific )?data (?:is )?available (?:about|on|for|regarding)/i,
  /i (?:was|am) unable to (?:locate|find|identify) (?:any )?(?:information|data|details) (?:about|on|for|regarding)/i,
  /(?:there is|there['']s) no (?:available|known|verified) (?:information|data|record) (?:about|on|for|regarding)/i,
];

const KNOWLEDGE_GAP_SUGGESTION_PATTERNS = [
  /(?:did you mean|could you mean|perhaps you meant|you might be thinking of)/i,
  /(?:check the spelling|verify the spelling|double.check the name)/i,
  /(?:try (?:searching|looking) for|you (?:could|might|may) (?:try|want to))/i,
  /(?:here are some (?:suggestions|alternatives|similar)|similar (?:names|artists|subjects))/i,
  /(?:provide (?:more|additional) context|give me more (?:details|information))/i,
];

const FALSE_POSITIVE_GUARDS = [
  /(?:however|but|that said|nonetheless),?\s+(?:i can|here is|let me|based on)/i,
  /(?:while i|although i) (?:don['']t|do not) have .{0,60}(?:i can|here is|let me|based on)/i,
  /(?:although|while|though) .{0,80}(?:limited|no specific) .{0,40}(?:i can|here is|let me|i'll|i will)/i,
  // Task #1300/#1302 Bug-G: broader advisory-content guards.
  // When the model acknowledges situational limits but immediately provides substantive
  // guidance, the output is conditional advisory reasoning — not a true knowledge gap.
  /(?:that said|with that said|still|even so),?\s+(?:here|you|your|the|based|let)/i,
  /(?:without (?:knowing|access to)|given (?:the|your|what)|despite (?:this|limited|the lack))[^.]{0,100}(?:you (?:can|may|might|should|could)|i (?:recommend|suggest|would|can))/i,
];

// Strips narrow situational-hedge clauses ("I don't have information about your
// specific situation") from an output before measuring how much substantive advisory
// content remains. Only matches the hedge phrase itself, not surrounding advice.
const UNCERTAINTY_HEDGE_RE =
  /I (?:don['']t|do not) have (?:any )?(?:specific )?(?:information|data|knowledge|context|details?) (?:about|on|regarding)[^.!?]*[.!?]\s*/gi;

// If the output — after stripping uncertainty hedge phrases — still contains at least
// this many characters, the model DID produce useful advisory reasoning and the gap
// detection should be suppressed. Only applies when no STRONG pattern fired.
const MIN_SUBSTANTIVE_CONTENT_AFTER_HEDGE = 400;

const MIN_OUTPUT_LENGTH_FOR_GAP = 30;
const MAX_OUTPUT_LENGTH_FOR_GAP = 3000;

export interface KnowledgeGapResult {
  isKnowledgeGap: boolean;
  confidence: "high" | "medium" | "low";
  matchedPatterns: string[];
  hasSuggestions: boolean;
}

export function detectKnowledgeGap(output: string): KnowledgeGapResult {
  if (output.length < MIN_OUTPUT_LENGTH_FOR_GAP) {
    return { isKnowledgeGap: false, confidence: "low", matchedPatterns: [], hasSuggestions: false };
  }

  if (output.length > MAX_OUTPUT_LENGTH_FOR_GAP) {
    return { isKnowledgeGap: false, confidence: "low", matchedPatterns: [], hasSuggestions: false };
  }

  const matchedStrong: string[] = [];
  const matchedSupporting: string[] = [];

  for (const pattern of STRONG_KNOWLEDGE_GAP_PATTERNS) {
    if (pattern.test(output)) {
      matchedStrong.push(pattern.source);
    }
  }

  for (const pattern of SUPPORTING_KNOWLEDGE_GAP_PATTERNS) {
    if (pattern.test(output)) {
      matchedSupporting.push(pattern.source);
    }
  }

  const allMatched = [...matchedStrong, ...matchedSupporting];

  if (allMatched.length === 0) {
    return { isKnowledgeGap: false, confidence: "low", matchedPatterns: [], hasSuggestions: false };
  }

  // FALSE_POSITIVE_GUARDS only apply when no STRONG pattern fired.
  // If a STRONG pattern is present ("not available in my training data"),
  // advisory connectives in the same output (e.g. "However, based on what
  // you've said, I can offer...") do NOT make it less of a knowledge gap —
  // the named-entity gap is still real. Suppress only SUPPORTING-only matches.
  if (matchedStrong.length === 0) {
    for (const guard of FALSE_POSITIVE_GUARDS) {
      if (guard.test(output)) {
        const substantiveContentAfterGuard = output.split(guard).slice(1).join("").trim();
        if (substantiveContentAfterGuard.length > 150) {
          return { isKnowledgeGap: false, confidence: "low", matchedPatterns: allMatched, hasSuggestions: false };
        }
      }
    }
  }

  // Task #1300/#1302 Bug-G: substantive advisory content guard.
  //
  // When the model outputs a situational hedge ("I don't have information about your
  // specific situation") followed by substantial advisory content, only SUPPORTING
  // patterns fire — not STRONG ones. In that case, if the output after stripping the
  // hedge clauses is still >= MIN_SUBSTANTIVE_CONTENT_AFTER_HEDGE chars, the model
  // clearly produced useful reasoning. Treat as false positive so the session routes
  // to advisory delivery rather than knowledge_gap withholding.
  //
  // STRONG patterns are intentionally excluded: they indicate the model explicitly
  // states the subject is absent from its training data, which is a genuine gap
  // regardless of surrounding prose length.
  if (matchedStrong.length === 0 && matchedSupporting.length > 0) {
    const strippedOutput = output.replace(UNCERTAINTY_HEDGE_RE, "").trim();
    if (strippedOutput.length >= MIN_SUBSTANTIVE_CONTENT_AFTER_HEDGE) {
      return { isKnowledgeGap: false, confidence: "low", matchedPatterns: allMatched, hasSuggestions: false };
    }
  }

  const hasSuggestions = KNOWLEDGE_GAP_SUGGESTION_PATTERNS.some(p => p.test(output));

  let confidence: "high" | "medium" | "low" = "low";

  if (matchedStrong.length >= 1 && matchedSupporting.length >= 1) {
    confidence = "high";
  } else if (matchedStrong.length >= 1 && hasSuggestions) {
    confidence = "high";
  } else if (matchedStrong.length >= 1) {
    confidence = "medium";
  } else if (matchedSupporting.length >= 2 && hasSuggestions) {
    confidence = "medium";
  } else if (matchedSupporting.length >= 2) {
    confidence = "medium";
  }

  return {
    isKnowledgeGap: confidence === "high" || confidence === "medium",
    confidence,
    matchedPatterns: allMatched,
    hasSuggestions,
  };
}

/**
 * Returns true if the user input is a general analytical or interpretive prompt
 * that does not require specific named-entity training data. Such prompts should
 * never trigger an early knowledge_gap exit on phase_1 attempt 0 — the model
 * may output uncertainty hedges ("I don't have specific information about...")
 * in response to open-ended questions, but that does not mean the question is
 * unanswerable. Force synthesis-first policy for these inputs.
 *
 * Positive: "When art portrays trauma...", "How should platforms handle graphic
 *           war imagery...", "Is it possible to definitively determine..."
 *           "I'm considering leaving my job, but I can't tell if it's burnout
 *           or a real need for change. How do I make that decision responsibly?"
 *           "I keep starting projects and abandoning them halfway through.
 *           How do I actually follow through on something meaningful?"
 * Negative: "Tell me about artist [unknown name]", "Who is [unknown figure]"
 *
 * Task #1300/#1302 Bug-F: expanded to cover three additional prompt shapes that
 * are always answerable with conditional advisory reasoning:
 *
 *   1. First-person advisory/behavioral leads — prompts starting with "I'm",
 *      "I keep", "I feel", "I've", "I want", etc. These ask for guidance about
 *      the user's own situation or decisions; they NEVER require named-entity
 *      training data. The model can always respond with conditional reasoning
 *      ("Based on what you've described...", "If this is burnout, then...").
 *
 *   2. "How do I [verb]..." — first-person execution questions. The user asks
 *      how to navigate a personal challenge. Always answerable conditionally.
 *      Matched anywhere in the prompt so "...How do I make that decision?" works.
 *
 *   3. "Is this X or Y?" — interpretive discrimination questions. The user asks
 *      the model to distinguish between two possible interpretations of their
 *      situation. Always answerable by reasoning about each possibility in turn.
 */
export function isAnalyticalOrInterpretivePrompt(userInput: string): boolean {
  const t = userInput.trim();
  if (t.length < 30) return false;

  // Analytical/interpretive lead-ins — general questions without a specific entity anchor
  const ANALYTICAL_LEADS = /^(?:how\b|what\b|when\b|should\b|does\b|can\b|is it\b|why\b|to what extent\b|in what way\b|if (?:someone|a person|an artist|art|we|they)\b)/i;
  if (ANALYTICAL_LEADS.test(t)) return true;

  // Scenario framing — describes a general situation or concept rather than a named entity
  const SCENARIO_PATTERNS: RegExp[] = [
    /\b(?:a piece of|a work of|an artwork|a painting|a photograph|an image)\b/i,
    /\bwhen (?:art|someone|a person|people|an artist|platforms?|companies?)\b/i,
    /\bhow (?:can|should|do|might) (?:someone|we|platforms?|people|viewers?|artists?)\b/i,
    /\bwhat (?:are the|is the|would be the)\b/i,
    /\bshould (?:platforms?|people|someone|we|companies?|artists?|viewers?)\b/i,
    /\bis it possible\b/i,
    /\bdoes (?:this|that|art|beauty|violence|trauma|war|imagery)\b/i,
    /\b(?:trauma|grief|violence|war imagery|graphic imagery)\b.{0,80}\b(?:risk|help|accessible|minimizing|ethical|moral|portray)/i,
  ];
  if (SCENARIO_PATTERNS.some(p => p.test(t))) return true;

  // Task #1300/#1302 Bug-F — first-person advisory/behavioral prompts.
  //
  // These prompts ask for guidance, interpretation, or judgment about the user's
  // own situation, behaviour, or decisions. They never require named-entity training
  // data — the model can always respond with conditional advisory reasoning.
  //
  // Anchored at start-of-string so only genuine first-person leads match; avoids
  // false positives on "Explain how I might..." (already caught by ANALYTICAL_LEADS).
  // Task #2331 Fix 1a: added investigative/situational past-tense verbs that
  // describe concrete scenarios the user is living (e.g. "I discovered my employer
  // is underpaying women"). These never require named-entity training data and
  // always belong to the skip-knowledge-gap class. Past-tense forms are listed
  // explicitly because the base-form alternatives (notice/realize) carry a word-
  // boundary anchor (\b) that does not match the inflected form (noticed/realized).
  const FIRST_PERSON_ADVISORY_LEADS =
    /^(?:i'?m\b|i'?ve\b|i'?d\b|i\s+(?:keep|always|never|tend|often|sometimes|struggle|find\s+myself|feel|notice|can'?t|cannot|don'?t|want|need|think|wonder|worry|am|was|have|had|get|got|seem|like|love|hate|wish|hope|fear|expect|understand|remember|forget|start|stop|avoid|manage|fail|succeed|continue|begin|try|tried|know|knew|believe|realize|discovered|found|noticed|realized|learned|uncovered|caught|heard|saw|received)\b)/i;
  if (FIRST_PERSON_ADVISORY_LEADS.test(t)) return true;

  // Task #1300/#1302 Bug-F — "How do I [verb]..." questions.
  //
  // First-person execution questions requesting guidance on a personal challenge.
  // Matched anywhere in the prompt because these often appear as a trailing
  // clause: "I'm considering X. How do I make that decision?"
  if (/\bhow do i\b/i.test(t)) return true;

  // Task #1300/#1302 Bug-F — "Is this X or Y?" interpretive discrimination.
  //
  // The user asks to distinguish between two possible explanations of their
  // situation. Always answerable with conditional reasoning about each branch.
  if (/\bis (?:this|that|it)\b.{0,100}\bor\b/i.test(t)) return true;

  return false;
}

// ─── Universal knowledge_gap eligibility gate ────────────────────────────────
//
// Every terminal producer of `knowledge_gap` in the runtime MUST call this
// function and honour `eligible === false` before setting the terminal state.
//
// `knowledge_gap` is only a legitimate terminal state when the session has
// genuinely no synthesis path available: no training data for a specific
// named entity, no phase output produced, no bounded-synthesis budget remains,
// and the prompt itself is not a general analytical / advisory / interpretive
// request (which the model can always answer conditionally).
//
// Classifier disagreement (e.g. route-family mismatch between the domain
// classifier and the LLM route classifier) is NOT evidence of missing
// information and must NEVER by itself make a session knowledge_gap-eligible.
// ─────────────────────────────────────────────────────────────────────────────

export interface KnowledgeGapEligibilityInput {
  /** Raw user input text for the session. */
  userInput: string;
  /** True when at least one phase produced a substantive, non-canned candidate. */
  hasSubstantiveCandidate?: boolean;
  /** True when at least one phase passed with non-trivial content already verified. */
  hasVerifiedPhaseOutputs?: boolean;
  /** True when any phase produced a quantitative artifact (financial projections, numeric data). */
  hasQuantitativeArtifact?: boolean;
  /** True when budget capacity remains for a bounded-synthesis call. */
  canConstructBoundedAnswer?: boolean;
  /** True when the session could reasonably issue a clarification request to get a better answer. */
  canAskUsefulClarification?: boolean;
  /**
   * List of concrete named-entity or factual gaps that prevent any form of answer
   * (e.g. unknown ticker symbol, unrecognised named person with no training data).
   * Empty list means no genuine information gap exists.
   */
  missingCriticalInputs?: string[];
}

export interface KnowledgeGapEligibilityResult {
  /** True only if knowledge_gap is a legitimate terminal state for this session. */
  eligible: boolean;
  /** Machine-readable reason code suitable for structured logging. */
  reason: string;
  /** Every individual blocker that prevented knowledge_gap eligibility. */
  blockers: string[];
}

/**
 * Central eligibility gate for the `knowledge_gap` terminal state.
 *
 * Returns `{ eligible: false }` whenever ANY of the following holds:
 *
 *   1. The prompt is an analytical / interpretive / first-person advisory input
 *      (the model can always reason conditionally without named-entity data).
 *   2. A substantive, non-canned candidate already exists — bounded selection
 *      or advisory delivery is always possible.
 *   3. One or more phases produced verified output — bounded synthesis can
 *      reconstruct a partial but honest answer from confirmed phase artifacts.
 *   4. A quantitative artifact exists (financial projections, numeric scenario
 *      data) — scenario math is always constructible even when named-entity
 *      lookup fails.
 *   5. Protected synthesis budget capacity remains — a bounded-synthesis call
 *      can still run and produce a partial but useful answer.
 *   6. Clarification is the better path — the session has enough context to
 *      ask a useful follow-up rather than claiming total ignorance.
 */
export function evaluateKnowledgeGapEligibility(
  input: KnowledgeGapEligibilityInput,
): KnowledgeGapEligibilityResult {
  const blockers: string[] = [];

  // 1. Analytical / interpretive / first-person advisory prompts are never
  //    knowledge_gap-eligible. The model can always respond conditionally.
  if (isAnalyticalOrInterpretivePrompt(input.userInput)) {
    blockers.push("analytical_or_interpretive_prompt");
  }

  // 2. A substantive, non-canned candidate already exists.
  if (input.hasSubstantiveCandidate) {
    blockers.push("has_substantive_candidate");
  }

  // 3. One or more phases produced verified output — bounded synthesis path open.
  if (input.hasVerifiedPhaseOutputs) {
    blockers.push("has_verified_phase_outputs");
  }

  // 4. A quantitative artifact exists — scenario math is always constructible.
  if (input.hasQuantitativeArtifact) {
    blockers.push("has_quantitative_artifact");
  }

  // 5. Protected synthesis budget capacity remains — bounded-synthesis feasible.
  if (input.canConstructBoundedAnswer) {
    blockers.push("can_construct_bounded_answer");
  }

  // 6. Clarification is the better path over claiming ignorance.
  if (input.canAskUsefulClarification) {
    blockers.push("can_ask_useful_clarification");
  }

  const eligible = blockers.length === 0;
  return {
    eligible,
    reason: eligible ? "no_synthesis_path_available" : `blocked_by:${blockers.join(",")}`,
    blockers,
  };
}
