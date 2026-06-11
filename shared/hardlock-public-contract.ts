// Task #888 — Canonical machine-readable truth table for the hardlock /
// incident-receipt public surface. Single source of truth for the
// scenario matrix in `.local/tasks/task-888.md`. Both the
// <RunOutcomeCard> and the Incident Receipt builder read from this file;
// the markdown table is derivative documentation.
//
// IMPORTANT: every `chipLabel` and `subline` value MUST be identical to
// the corresponding entry in PUBLICATION_TRUST_COPY. A module-load
// self-check enforces this; drift here is a compile-time-detectable bug.

import {
  PUBLICATION_TRUST_COPY,
  assertNoOperatorLanguage,
  type PublicationState,
} from "./publication-contract";
import {
  type InternalTerminalState,
  type PublicPublicationState,
} from "./governance-contract";

export type HardlockScenarioId =
  | "A" // VALID_DECISION → certified
  | "B" // DEGRADED_DECISION → advisory (provisional baseline fallback)
  | "C" // DEGRADED_DECISION → advisory (user partial answer)
  | "D" // HARDLOCK → withheld (decision-space contradiction)
  | "E" // HARDLOCK → withheld (cross-phase contradiction)
  | "F" // HARDLOCK → withheld (delivery gate rejected all)
  | "G" // HARDLOCK → withheld (ades diagnostic leak)
  | "H" // HARDLOCK → withheld (ethics contract failure, with partial)
  | "I" // HARDLOCK → withheld (missing required phases)
  | "J" // HARDLOCK → withheld (structural validators failed)
  | "K" // FAILED → withheld (infrastructure failure)
  | "L" // FAILED → withheld (knowledge gap)
  | "M" // FAILED → withheld (user cancellation)
  | "O"; // HARDLOCK → withheld (reviewable gate)
// N (clarification) is non-terminal and intentionally absent.

export type DeliverableType =
  | "validated_public_decision_output"
  | "provisional_baseline_fallback"
  | "user_partial_answer"
  | "withhold_message"
  | "system_error";

export type BandColor = "cyan" | "amber" | "red";

export type ActionRowVariant =
  | "certified"
  | "advisory"
  | "withheld"
  | "withheld_with_retry_only";

export interface HardlockPublicContractRow {
  id: HardlockScenarioId;
  internalTerminalState: InternalTerminalState;
  publicState: PublicPublicationState;
  deliverableType: DeliverableType;
  /** Sourced from PUBLICATION_TRUST_COPY[publicState].badge. */
  chipLabel: string;
  bandColor: BandColor;
  /** Sourced from PUBLICATION_TRUST_COPY[publicState].line. */
  subline: string;
  partialAllowed: boolean;
  scenariosAllowed: boolean;
  nextStepsAllowed: boolean;
  receiptEligible: boolean;
  actionRowVariant: ActionRowVariant;
}

const BAND_BY_PUBLIC_STATE: Record<PublicationState, BandColor> = {
  certified: "cyan",
  grounded_certified: "cyan",
  advisory: "amber",
  withheld: "red",
};

function row(
  id: HardlockScenarioId,
  internal: InternalTerminalState,
  publicState: PublicPublicationState,
  deliverableType: DeliverableType,
  flags: {
    partialAllowed: boolean;
    scenariosAllowed: boolean;
    nextStepsAllowed: boolean;
    receiptEligible: boolean;
    actionRowVariant: ActionRowVariant;
  },
): HardlockPublicContractRow {
  const copy = PUBLICATION_TRUST_COPY[publicState];
  return {
    id,
    internalTerminalState: internal,
    publicState,
    deliverableType,
    chipLabel: copy.badge,
    bandColor: BAND_BY_PUBLIC_STATE[publicState],
    subline: copy.line,
    ...flags,
  };
}

export const HARDLOCK_PUBLIC_CONTRACT: ReadonlyArray<HardlockPublicContractRow> = [
  row("A", "VALID_DECISION", "certified", "validated_public_decision_output", {
    partialAllowed: false,
    scenariosAllowed: false,
    nextStepsAllowed: false,
    receiptEligible: false,
    actionRowVariant: "certified",
  }),
  row("B", "DEGRADED_DECISION", "advisory", "provisional_baseline_fallback", {
    partialAllowed: true,
    scenariosAllowed: true,
    nextStepsAllowed: true,
    receiptEligible: true,
    actionRowVariant: "advisory",
  }),
  row("C", "DEGRADED_DECISION", "advisory", "user_partial_answer", {
    partialAllowed: true,
    scenariosAllowed: true,
    nextStepsAllowed: true,
    receiptEligible: true,
    actionRowVariant: "advisory",
  }),
  row("D", "HARDLOCK", "withheld", "withhold_message", {
    partialAllowed: false,
    scenariosAllowed: true,
    nextStepsAllowed: true,
    receiptEligible: true,
    actionRowVariant: "withheld",
  }),
  row("E", "HARDLOCK", "withheld", "withhold_message", {
    partialAllowed: false,
    scenariosAllowed: true,
    nextStepsAllowed: true,
    receiptEligible: true,
    actionRowVariant: "withheld",
  }),
  row("F", "HARDLOCK", "withheld", "withhold_message", {
    partialAllowed: false,
    scenariosAllowed: false,
    nextStepsAllowed: false,
    receiptEligible: true,
    actionRowVariant: "withheld",
  }),
  row("G", "HARDLOCK", "withheld", "withhold_message", {
    partialAllowed: false,
    scenariosAllowed: false,
    nextStepsAllowed: false,
    receiptEligible: true,
    actionRowVariant: "withheld",
  }),
  row("H", "HARDLOCK", "withheld", "user_partial_answer", {
    partialAllowed: true,
    scenariosAllowed: true,
    nextStepsAllowed: true,
    receiptEligible: true,
    actionRowVariant: "withheld",
  }),
  row("I", "HARDLOCK", "withheld", "withhold_message", {
    partialAllowed: false,
    scenariosAllowed: false,
    nextStepsAllowed: true,
    receiptEligible: true,
    actionRowVariant: "withheld",
  }),
  row("J", "HARDLOCK", "withheld", "withhold_message", {
    partialAllowed: false,
    scenariosAllowed: false,
    nextStepsAllowed: false,
    receiptEligible: true,
    actionRowVariant: "withheld",
  }),
  row("K", "FAILED", "withheld", "system_error", {
    partialAllowed: false,
    scenariosAllowed: false,
    nextStepsAllowed: false,
    receiptEligible: true,
    actionRowVariant: "withheld",
  }),
  row("L", "FAILED", "withheld", "user_partial_answer", {
    partialAllowed: true,
    scenariosAllowed: false,
    nextStepsAllowed: true,
    receiptEligible: true,
    actionRowVariant: "withheld",
  }),
  row("M", "FAILED", "withheld", "system_error", {
    partialAllowed: false,
    scenariosAllowed: false,
    nextStepsAllowed: false,
    receiptEligible: true,
    actionRowVariant: "withheld_with_retry_only",
  }),
  row("O", "HARDLOCK", "withheld", "withhold_message", {
    partialAllowed: false,
    scenariosAllowed: false,
    nextStepsAllowed: true,
    receiptEligible: true,
    actionRowVariant: "withheld",
  }),
];

/**
 * Look up the contract row for a given internal state + deliverable type.
 *
 * Returns null when the pair is unmapped or the deliverable type is not
 * one of the canonical values. Callers MUST treat null as the
 * fail-closed signal (render the withheld-safe Run Outcome card with no
 * partial/scenarios/next-steps).
 */
export function lookupContractRow(
  internal: InternalTerminalState | null | undefined,
  deliverableType: string | null | undefined,
): HardlockPublicContractRow | null {
  if (!internal || !deliverableType) return null;
  for (const r of HARDLOCK_PUBLIC_CONTRACT) {
    if (r.internalTerminalState === internal && r.deliverableType === deliverableType) {
      return r;
    }
  }
  return null;
}

/**
 * The locked fail-closed contract row. Used whenever the upstream payload
 * is missing, inconsistent, or unknown. Identical to a withheld row with
 * every optional block disabled.
 */
export const FAIL_CLOSED_CONTRACT_ROW: HardlockPublicContractRow = row(
  "F", // semantically "delivery gate rejected" — closest match for "we don't know"
  "HARDLOCK",
  "withheld",
  "withhold_message",
  {
    partialAllowed: false,
    scenariosAllowed: false,
    nextStepsAllowed: false,
    receiptEligible: true,
    actionRowVariant: "withheld",
  },
);

// ─── Module-load self-checks ──────────────────────────────────────────
// Drift detection: every chipLabel / subline must equal the
// corresponding PUBLICATION_TRUST_COPY entry, and every row must pass
// the banned-operator-word scanner.

for (const r of HARDLOCK_PUBLIC_CONTRACT) {
  const copy = PUBLICATION_TRUST_COPY[r.publicState];
  if (r.chipLabel !== copy.badge) {
    throw new Error(
      `[hardlock-public-contract] row ${r.id}: chipLabel '${r.chipLabel}' does not match PUBLICATION_TRUST_COPY.${r.publicState}.badge '${copy.badge}'`,
    );
  }
  if (r.subline !== copy.line) {
    throw new Error(
      `[hardlock-public-contract] row ${r.id}: subline does not match PUBLICATION_TRUST_COPY.${r.publicState}.line`,
    );
  }
  assertNoOperatorLanguage(r.chipLabel, `row ${r.id}.chipLabel`);
  assertNoOperatorLanguage(r.subline, `row ${r.id}.subline`);
}
