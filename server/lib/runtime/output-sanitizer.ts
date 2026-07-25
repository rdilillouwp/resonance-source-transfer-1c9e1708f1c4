// ═══════════════════════════════════════════════════════════════════════════
// RUNTIME OUTPUT SANITIZER — Task #2455 (Final public-answer boundary)
//
// Provides `stripPublicBodyScaffold`, a thin wrapper over the full
// `finalizePublicAnswerCandidate` boundary from server/lib/output-sanitizer.ts
// that returns a plain string | null instead of a structured result.
//
// Two call sites:
//   1. finalization-gate.ts rescue-body assembly (minLength = 200):
//      ensures no scaffold-containing or sub-200-char body is promoted to
//      advisory publication via the failed→advisory rescue path.
//   2. decision-recovery.ts sanitize() (minLength = 0):
//      strips scaffold markers from short advisory-body fragments without
//      applying a length floor (fragments are short by design).
// ═══════════════════════════════════════════════════════════════════════════

import { finalizePublicAnswerCandidate } from "../output-sanitizer";

/**
 * Apply the full public-answer boundary to a candidate body and return the
 * cleaned string, or null when the body should be rejected.
 *
 * The boundary handles three marker categories (delegated to
 * `finalizePublicAnswerCandidate`):
 *   A. HTML comment block wrappers (<!-- BLOCK_* -->) — stripped, interior
 *      content preserved.
 *   B. Internal scaffold section headers (GPT FAILURE, WHAT NORMAL AI WOULD
 *      DO, WHAT THIS SYSTEM DID DIFFERENTLY, etc.) — header + section body
 *      removed through next public heading.
 *   C. Terminal section breaks (SESSION ARCHIVE, RUNTIME TERMINATION LOG,
 *      ════ + DIAGNOSTIC REPORT) — everything from the first marker onward
 *      removed.
 *
 * Returns null when:
 *   • the input is empty or not a string
 *   • the sanitized result is "rejected" (scaffold-only or too short per the
 *     internal 30-char floor inside finalizePublicAnswerCandidate)
 *   • the cleaned text length is below `minLength`
 *
 * @param text      Candidate body to sanitize.
 * @param minLength Minimum character length required for a non-null return.
 *                  Defaults to 200 (rescue-body floor for finalization-gate).
 *                  Pass 0 to disable the length check for short fragments
 *                  (decision-recovery.ts sanitize() use case).
 */
export function stripPublicBodyScaffold(text: string, minLength = 200): string | null {
  if (!text || typeof text !== "string") return null;
  const result = finalizePublicAnswerCandidate(text);
  if (result.status === "rejected") return null;
  const cleaned = result.publicText;
  if (cleaned.length < minLength) return null;
  return cleaned;
}
