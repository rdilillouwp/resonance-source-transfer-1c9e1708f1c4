// Type declarations for `shared/protocol-answer.js` (Task #1194).
//
// The implementation lives in the sibling `.js` so it can be imported
// uniformly from both TypeScript audit/QA harnesses (via the `@shared/*`
// alias resolved by tsc/vite/vitest) and from plain `.mjs` artifact-writer
// scripts that run under raw Node ESM and cannot consume `.ts` directly.
// Keeping the implementation in one file (not duplicated across `.ts` +
// `.mjs`) is the entire point of this task — see the doc-block on the
// `.js` for the binding source-order contract.

/**
 * Names of the slot the protocol answer was sourced from. The string
 * values are stable identifiers used in QA reports, audit JSON rows, and
 * lodge artifact summaries. `standardOutput` is intentionally absent from
 * the union — the raw baseline must NEVER be reported as a protocol-
 * answer source.
 */
export type ProtocolAnswerSource =
  | "publicResponse.answer"
  | "protocolOutput"
  | "synthesizedOutput"
  | "(none)";

/**
 * Minimal shape of a /view payload (or DB-reconstructed equivalent) that
 * the extractor reads. Callers can pass the full payload — extra fields
 * are ignored.
 */
export interface ProtocolAnswerView {
  publicResponse?: { answer?: string | null } | null;
  protocolOutput?: string | null;
  synthesizedOutput?: string | null;
  /**
   * Accepted on the input shape so callers can pass the entire /view
   * payload without spreading, but NEVER consumed by the extractor. The
   * raw baseline body is published only behind the "Raw Standard AI
   * Output — Unvalidated Comparison" warning and must be captured under
   * its own field by callers that render it.
   */
  standardOutput?: string | null;
}

export interface ProtocolAnswerResult {
  answer: string;
  source: ProtocolAnswerSource;
}

/**
 * Return the canonical protocol answer for a /view-like payload. Returns
 * an empty string when no viable slot is present — callers must treat
 * that as an explicit "no protocol answer" state and MUST NOT fall back
 * to `standardOutput`.
 */
export function extractProtocolAnswer(
  view: ProtocolAnswerView | null | undefined,
): string;

/**
 * Same as `extractProtocolAnswer` but additionally reports which slot
 * the answer came from. Used by QA report writers and lodge summaries
 * that record the source explicitly so downstream readers can audit
 * which path produced the body.
 */
export function extractProtocolAnswerWithSource(
  view: ProtocolAnswerView | null | undefined,
): ProtocolAnswerResult;
