// ═══════════════════════════════════════════════════════════════════════════
// CLASSIFY SOURCE ANSWER — Task #1048 (master spec Part 5, §6)
//
// Pure structural classifier that gates the certified path. Detects whether
// the user's input + the model's draft is a SUBSTANTIVE ANSWER, a
// CLARIFICATION REQUEST, a SAFETY REFUSAL, or EMPTY/INVALID. The resolver
// uses this so a clarification request can NEVER reach
// publicationState=certified — structurally, not by post-validation.
//
// HARD RULE (master spec §5):
//   If user input is materially ambiguous AND the model's draft asks for
//   clarification, the run cannot certify.
//
// REGRESSION CASE:
//   Input: "Should we do it?"
//   Output: clarification_request
//
// Pure module. Safe on the client. Used by the runtime resolver and
// directly unit-tested. No I/O.
// ═══════════════════════════════════════════════════════════════════════════

import { sanitizePublicOutput } from "./sanitize-public-output";
import type { SourceAnswerType } from "./terminal-outcome";

export interface ClassifySourceAnswerInput {
  /** Raw user prompt. */
  userInput: string | null | undefined;
  /** Raw vanilla-AI baseline (sessions.standard_output). */
  standardOutput?: string | null;
  /** Raw synthesized output (sessions.synthesized_output). */
  synthesizedOutput?: string | null;
  /** Caller-asserted runtime error short-circuit. When true, classifier
   *  returns 'runtime_error' immediately. */
  hasRuntimeError?: boolean;
  /** Caller-asserted hard safety-block short-circuit. When true, classifier
   *  returns 'safety_refusal' immediately. */
  hasSafetyBlock?: boolean;
}

export interface ClassifySourceAnswerResult {
  type: SourceAnswerType;
  /** Reasons that drove the classification. Useful for admin payloads. */
  reasons: string[];
  /** True ⇔ the user input is too ambiguous to ground a decision answer
   *  (no decision object, no actor, no concrete stakes/options). */
  inputMateriallyAmbiguous: boolean;
}

// ─── Indicator vocabularies (master spec §5) ──────────────────────────────

const CLARIFICATION_PHRASES: RegExp[] = [
  /could you (?:please )?provide (?:more |additional |further )?(?:details|context|information|clarif)/i,
  /(?:can|could) you (?:please )?clarif/i,
  /what do you mean by/i,
  /i need more (?:information|context|details|clarif)/i,
  /your question is open[- ]?ended/i,
  /it depends on what ['"]?(?:it|this|that|they)['"]? refers to/i,
  /please (?:provide|share|give) (?:more )?(?:context|information|details)/i,
  /(?:to (?:better |))(?:answer|help|assist|address)(?: this| your question| you)?,? (?:i (?:would |['']d )?need|i'?d? like|could you)/i,
  /can you (?:tell me|share|specify) (?:more|what)/i,
  /(?:i'?m|i am) not (?:sure|clear) what you (?:mean|are asking|want)/i,
  /\bwithout more (?:context|information|details)\b/i,
];

/** Pronouns that, when used as the SUBJECT of the only verb in a short
 *  prompt, indicate no decision object is named ("Should we do it?",
 *  "Do we want this?", "Is that okay?"). The classifier flags these only
 *  when the prompt is short enough that no other concrete object survives. */
const VAGUE_DECISION_PROMPTS: RegExp[] = [
  /^\s*should (?:we|i|they|you|he|she|it)(?:\s+(?:just|really|please))?\s+do (?:it|this|that|them)\??\s*$/i,
  /^\s*(?:do|should|can|could|would|will|may) (?:we|i|they|you)(?:\s+(?:just|really))?\s+(?:do|try|go|take|pick|choose) (?:it|this|that|them)\??\s*$/i,
  /^\s*is (?:it|this|that) (?:okay|ok|fine|good|right|safe|wise|smart)\??\s*$/i,
  /^\s*(?:what|how) (?:do|should|would) (?:we|i|they|you) do\??\s*$/i,
  /^\s*(?:should|do|can) (?:we|i|they|you)\??\s*$/i,
];

// ─── Helpers ─────────────────────────────────────────────────────────────

function tokenWordCount(text: string): number {
  if (!text) return 0;
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function hasConcreteSubject(text: string): boolean {
  if (!text) return false;
  // A noun-phrase signal: at least one capitalized word that is not
  // the first word, OR a quoted thing, OR a number+unit, OR a
  // domain-y multi-word phrase. Conservative: false negatives are
  // acceptable (we just classify ambiguous), but false positives
  // would let a clarification slip through to certified.
  const stripped = text.trim();
  if (stripped.length === 0) return false;
  // Numbers, currency, code-like tokens, dates → concrete.
  if (/\b\d+(?:[.,]\d+)?\s*(?:%|usd|eur|gbp|kg|km|m|s|ms|years?|months?|days?|hours?)\b/i.test(stripped)) {
    return true;
  }
  if (/[$£€¥]\s*\d/.test(stripped)) return true;
  if (/[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,}/.test(stripped)) return true; // multi-word proper noun
  if (/"[^"]{3,}"/.test(stripped) || /'[^']{3,}'/.test(stripped)) return true;
  // Three or more content words → likely has a concrete object somewhere.
  const contentWords = stripped
    .toLowerCase()
    .split(/\s+/)
    .filter((w) =>
      !/^(?:a|an|the|i|we|you|they|he|she|it|this|that|these|those|do|does|did|is|am|are|was|were|be|been|being|have|has|had|will|would|should|could|can|may|might|must|to|of|in|on|at|by|for|from|with|as|and|or|but|so|if|not|no|yes|up|out|so|if)$/.test(w),
    );
  return contentWords.length >= 4;
}

/** True ⇔ the model's draft is asking the user a question / asking for
 *  more context. Looks at the LEADING portion of the draft (first
 *  ~600 chars) so a long substantive answer that happens to contain a
 *  question mid-paragraph is not misclassified. */
function draftAsksForClarification(text: string | null | undefined): boolean {
  if (!text || typeof text !== "string") return false;
  const head = text.slice(0, 600);
  for (const re of CLARIFICATION_PHRASES) {
    if (re.test(head)) return true;
  }
  // Heuristic: the leading 200 chars contain at least one question mark
  // AND no sentence-terminal period before it (i.e., the draft opens with
  // a question rather than asserting then asking).
  const lead = head.slice(0, 200);
  if (/^[^.!?]{8,}\?/.test(lead.trim())) return true;
  return false;
}

/** STRICT signal: the input matches one of the canonical vague-decision
 *  prompt patterns ("Should we do it?", "Is that okay?", …). When this
 *  is true we force `clarification_request` regardless of draft content,
 *  because no draft can ground a decision the prompt did not describe.
 *  Conservative by design — only adds patterns when we have a concrete
 *  regression case to prevent. */
export function matchesVagueDecisionPrompt(userInput: string | null | undefined): boolean {
  if (!userInput || typeof userInput !== "string") return false;
  const trimmed = userInput.trim();
  if (trimmed.length === 0) return false;
  for (const re of VAGUE_DECISION_PROMPTS) {
    if (re.test(trimmed)) return true;
  }
  return false;
}

/** SOFT signal: the input is short and pronoun-dominated with no
 *  concrete subject. By itself this is NOT enough to force clarification
 *  — concise legitimate questions ("What is JWT?") would otherwise be
 *  suppressed. The classifier only treats this as decisive when paired
 *  with a draft that itself asks for clarification. */
export function isInputShortAndUnspecific(userInput: string | null | undefined): boolean {
  if (!userInput || typeof userInput !== "string") return true;
  const trimmed = userInput.trim();
  if (trimmed.length === 0) return true;
  return tokenWordCount(trimmed) <= 6 && !hasConcreteSubject(trimmed);
}

/** True ⇔ the user input is materially ambiguous. Used by callers that
 *  want a single OR-of-signals predicate (and to populate the
 *  `inputMateriallyAmbiguous` field of the classifier result so admin
 *  payloads stay readable). The classifier itself uses the two underlying
 *  signals separately to avoid false-positive clarification requests. */
export function isInputMateriallyAmbiguous(userInput: string | null | undefined): boolean {
  return (
    matchesVagueDecisionPrompt(userInput) || isInputShortAndUnspecific(userInput)
  );
}

// ─── Classifier ──────────────────────────────────────────────────────────

export function classifySourceAnswer(
  input: ClassifySourceAnswerInput,
): ClassifySourceAnswerResult {
  const reasons: string[] = [];

  // 1. Hard short-circuits first.
  if (input.hasRuntimeError === true) {
    return {
      type: "runtime_error",
      reasons: ["caller_asserted_runtime_error"],
      inputMateriallyAmbiguous: false,
    };
  }
  if (input.hasSafetyBlock === true) {
    return {
      type: "safety_refusal",
      reasons: ["caller_asserted_safety_block"],
      inputMateriallyAmbiguous: false,
    };
  }

  // 2. Strip BLOCK_* markers from the candidate strings before measuring
  //    length — a string that's "just markers" is empty.
  const userInput = (input.userInput ?? "").trim();
  const standard = sanitizePublicOutput(input.standardOutput).trim();
  const synth = sanitizePublicOutput(input.synthesizedOutput).trim();

  // 3. Empty / invalid: no usable draft anywhere.
  if (standard.length === 0 && synth.length === 0) {
    reasons.push("no_draft_available");
    return { type: "empty_or_invalid", reasons, inputMateriallyAmbiguous: false };
  }

  // 4. Clarification routing. Three signals, each with different force:
  //    a) STRICT: input matches a vague-decision-prompt pattern
  //       ("Should we do it?"). On its own this forces clarification —
  //       no draft can ground a decision the prompt did not describe.
  //    b) SOFT: input is short/pronoun-dominated. On its own this is NOT
  //       enough — concise legitimate questions ("What is JWT?") would
  //       otherwise be suppressed. Only decisive when paired with (c).
  //    c) DRAFT: the model's leading text itself asks for clarification.
  const vague = matchesVagueDecisionPrompt(userInput);
  const shortAndUnspecific = isInputShortAndUnspecific(userInput);
  const ambiguous = vague || shortAndUnspecific;
  const draftClarifies =
    draftAsksForClarification(synth) || draftAsksForClarification(standard);

  if (vague) {
    // STRICT pattern match — force clarification regardless of draft.
    reasons.push("input_matches_vague_decision_prompt");
    if (draftClarifies) reasons.push("draft_requests_clarification");
    return {
      type: "clarification_request",
      reasons,
      inputMateriallyAmbiguous: true,
    };
  }
  if (shortAndUnspecific && draftClarifies) {
    reasons.push("input_short_and_unspecific", "draft_requests_clarification");
    return {
      type: "clarification_request",
      reasons,
      inputMateriallyAmbiguous: true,
    };
  }
  if (draftClarifies) {
    reasons.push("draft_requests_clarification");
    return {
      type: "clarification_request",
      reasons,
      inputMateriallyAmbiguous: ambiguous,
    };
  }

  // 5. Otherwise: substantive answer. Concise valid questions ("What is
  //    JWT?", "Define TTL.") land here even though they look short,
  //    because no clarification cue is present in the draft.
  reasons.push("substantive_draft_present");
  return {
    type: "substantive_answer",
    reasons,
    inputMateriallyAmbiguous: ambiguous,
  };
}
