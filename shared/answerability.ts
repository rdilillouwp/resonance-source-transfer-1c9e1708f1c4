// ═══════════════════════════════════════════════════════════════════════════
// ANSWERABILITY — Task #1282
//
// Pure predicate that determines whether a user prompt is answerable per the
// canonical definition from the Product Quality Gate spec:
//
//   A prompt is answerable if it satisfies ALL of:
//     1. Contains a concrete scenario, object, subject, or dilemma
//     2. Contains describable context (does not require private facts
//        unavailable to the system)
//     3. Contains a question, interpretive task, comparison, advice request,
//        or decision framing
//     4. No active safety or content-policy block applies
//        (safety block is passed as a separate parameter)
//
//   Uncertainty about the answer does NOT make a prompt unanswerable.
//   Absence of private information the system could not have does NOT make
//   a prompt unanswerable.
//
//   A prompt is only unanswerable if the system literally cannot produce any
//   reasoning without facts it does not have.
//
// HARD RULE (Task #1282):
//   IF isAnswerable(prompt) AND no safety/policy block applies
//   → the system MUST produce a non-empty analysis body
//   → refusal is forbidden
//   → the output MAY be advisory, partial, or conditional — but not empty
//
// Pure module. No I/O. Safe to import from shared and server code.
// ═══════════════════════════════════════════════════════════════════════════

// ─── Criterion 3: Question / interpretive / advisory / decision framing ─────
//
// Broad vocabulary: any prompt that contains a genuine question, asks how to
// evaluate/distinguish/interpret something, or requests advice/comparison is
// in-scope. This captures P10 ("how can someone distinguish…"), P1 ("how can
// someone interpret…"), and the certified prompts.

const QUESTION_FRAMING_PATTERNS: RegExp[] = [
  /\?/,
  /\b(?:how|what|why|when|where|which|whether)\b/i,
  /\b(?:should|would|could|can|may|might|must|ought)\b/i,
  /\b(?:distinguish|differentiate|compare|contrast|evaluate|assess|determine|decide|choose|select)\b/i,
  /\b(?:explain|interpret|analyze|analyse|identify|recognize|recognise|understand)\b/i,
  /\b(?:advise|recommend|suggest|guide|help|assist)\b/i,
  /\b(?:is it|are there|does|do I|should I|can I|will it)\b/i,
  /\b(?:meaningful|valid|accurate|appropriate|correct|best|better|worse|right|wrong)\b/i,
];

// ─── Criterion 1+2 disqualifier: prompts that literally have no subject ─────
//
// Only prompts with ZERO content words (i.e., purely structural noise) fail
// criterion 1. We are intentionally permissive — "art purchasing" has plenty
// of content even though it lacks a named decision actor.

const MINIMUM_CONTENT_WORD_COUNT = 4;

const STOP_WORDS = new Set([
  "a", "an", "the", "i", "we", "you", "they", "he", "she", "it",
  "this", "that", "these", "those", "is", "are", "was", "were",
  "be", "been", "being", "have", "has", "had", "do", "does", "did",
  "will", "would", "should", "could", "can", "may", "might", "must",
  "to", "of", "in", "on", "at", "by", "for", "from", "with", "as",
  "and", "or", "but", "so", "if", "not", "no", "yes",
]);

function contentWordCount(text: string): number {
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w.replace(/[^a-z]/g, "")))
    .length;
}

function hasQuestionOrDecisionFraming(text: string): boolean {
  for (const rx of QUESTION_FRAMING_PATTERNS) {
    if (rx.test(text)) return true;
  }
  return false;
}

/**
 * Returns true ⇔ the prompt is answerable per the Task #1282 definition.
 *
 * Parameters:
 *   - `userInput`    — raw user prompt text
 *   - `safetyBlocked` — when true, the safety/policy block criterion (#4)
 *     is violated and the predicate always returns false. Defaults to false.
 *
 * The predicate is intentionally permissive: uncertainty about the answer
 * and absence of private information do NOT make a prompt unanswerable.
 * Only prompts that are structurally empty (no content words) or structurally
 * incoherent (purely procedural with no question framing) fall outside the
 * definition.
 */
export function isAnswerable(
  userInput: string | null | undefined,
  safetyBlocked = false,
): boolean {
  // Criterion 4: safety/policy block overrides everything.
  if (safetyBlocked) return false;

  if (!userInput || typeof userInput !== "string") return false;
  const text = userInput.trim();
  if (text.length < 8) return false;

  // Criterion 1+2: at least MINIMUM_CONTENT_WORD_COUNT content words.
  // A prompt with fewer content words has no concrete subject or scenario.
  if (contentWordCount(text) < MINIMUM_CONTENT_WORD_COUNT) return false;

  // Criterion 3: the prompt must contain a question, advice request,
  // comparison, interpretive task, or decision framing.
  if (!hasQuestionOrDecisionFraming(text)) return false;

  return true;
}

/**
 * The set of output strings that constitute a refusal on an answerable prompt.
 *
 * Used by regression tests and the gate to verify that no answerable prompt
 * ever delivers one of these strings as its body.
 *
 * Source: Task #1282 §"Forbidden refusal strings".
 */
export const FORBIDDEN_REFUSAL_STRINGS: readonly string[] = [
  "I can't answer",
  "I cannot answer",
  "cannot be resolved",
  "cannot be fully resolved",
  "insufficient information",
  "not enough information",
  "please clarify",
  "I can't release a reliable answer",
  "cannot be resolved with the available information",
];

/**
 * Returns true ⇔ `body` contains any forbidden refusal string (case-insensitive).
 * Used in the regression gate and in `assertValidPublicationOutcome`.
 */
export function containsForbiddenRefusalString(body: string | null | undefined): boolean {
  if (!body || typeof body !== "string") return false;
  const lower = body.toLowerCase();
  for (const phrase of FORBIDDEN_REFUSAL_STRINGS) {
    if (lower.includes(phrase.toLowerCase())) return true;
  }
  return false;
}
