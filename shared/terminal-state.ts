// ═══════════════════════════════════════════════════════════════════════════
// TERMINAL STATE — Task #993 (Internal Terminal-State Vocabulary Collapse)
//
// CANONICAL three-value enum surfaced everywhere a completed run lands:
//
//   certified  — substantive answer + full certification path passed
//   advisory   — substantive answer present, but a non-answer-critical
//                check did not fully pass (formerly "PROVISIONAL")
//   withheld   — no substantive answer is being released to the user
//                (covers refusals AND prior "FAILED"/no-usable-answer runs)
//
// PROVISIONAL was renamed to ADVISORY (one user-visible word, one bucket).
// FAILED was demoted to a NON-TERMINAL diagnostic flag — runs that prior
// to this task would have terminated as FAILED now terminate as `withheld`
// with a `technical_failure_code` set on the assessment so admin views can
// still distinguish "system could not produce" from "operator refused".
//
// ── Why lowercase? ─────────────────────────────────────────────────────────
// `sessions.publicationState` is already persisted lowercase. Adopting the
// existing persisted vocabulary as canonical minimizes DB migration risk
// and keeps the locked PUBLICATION_TRUST_COPY keys (Task #854) and the
// Task #992 cross-surface contract test byte-identical.
//
// ── Non-negotiables ────────────────────────────────────────────────────────
// • Exactly ONE terminal-state type lives in shared/. `PublicationState`
//   and `DeliveryTier` are deprecated re-exports of `TerminalState`.
// • Public surface output is byte-identical to the Task #992 contract.
//   Banner copy and trust copy are unchanged; only internal vocabulary
//   collapses.
// • `degraded` is never a terminal state — it survives only as a
//   diagnostic finalStatus marker on the session row.
// ═══════════════════════════════════════════════════════════════════════════

export const TERMINAL_STATES = ["certified", "grounded_certified", "advisory", "withheld"] as const;
export type TerminalState = (typeof TERMINAL_STATES)[number];

export function isTerminalState(s: unknown): s is TerminalState {
  return typeof s === "string" && (TERMINAL_STATES as readonly string[]).includes(s);
}

/**
 * Coerce a legacy / mixed-case terminal-state input to canonical lowercase.
 * Accepts the pre-#993 vocabularies so back-compat reads of persisted
 * JSON (e.g. `adaptiveIntelligence.terminalAssessment.delivery_tier`)
 * keep working until the data migration backfills them.
 *
 *   "CERTIFIED" | "certified"   → "certified"
 *   "PROVISIONAL" | "advisory"  → "advisory"
 *   "FAILED" | "withheld"       → "withheld"
 *
 * Returns null when the input is not recognizable.
 */
export function coerceTerminalState(value: unknown): TerminalState | null {
  if (typeof value !== "string") return null;
  const lower = value.trim().toLowerCase();
  if (lower === "certified") return "certified";
  if (lower === "grounded_certified") return "grounded_certified";
  if (lower === "advisory" || lower === "provisional") return "advisory";
  if (lower === "withheld" || lower === "failed") return "withheld";
  // BUG-017: completed_with_errors is a degraded session status (final_status=degraded,
  // publication_state=advisory). When code uses session.status as a proxy for the
  // publication state (e.g. in legacy reads), coerce it to advisory so the assembler
  // and certificate generator pick the correct mode rather than falling back to null.
  if (lower === "completed_with_errors") return "advisory";
  return null;
}

/** Locked banner copy — keys are the canonical terminal states. The
 *  literal strings are byte-identical to the prior DELIVERY_TIER_BANNERS
 *  table so every UI surface (seal, page banner, PDF, JSON exports)
 *  renders the same wording before and after the vocabulary collapse. */
export interface TerminalStateBanner {
  headline: string;
  explanation: string;
}

export const TERMINAL_STATE_BANNERS: Record<TerminalState, TerminalStateBanner> = {
  certified: {
    headline: "Certified result",
    explanation:
      "A complete answer was reached and passed full protocol validation.",
  },
  grounded_certified: {
    headline: "Grounded certified result",
    explanation:
      "A complete answer was reached, passed full protocol validation, and was confirmed against live web sources.",
  },
  advisory: {
    headline: "Provisional result",
    explanation:
      "A usable answer was reached, but a later certification or validation step did not fully pass. The answer below reflects completed analysis, but it should be treated as informed rather than fully certified.",
  },
  withheld: {
    headline: "Run failed",
    explanation:
      "The system could not reach a reliable answer because core reasoning required for the conclusion did not complete cleanly.",
  },
};

export function getTerminalStateBanner(state: TerminalState): TerminalStateBanner {
  return TERMINAL_STATE_BANNERS[state];
}
