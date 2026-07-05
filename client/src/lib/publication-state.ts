/**
 * publication-state.ts (Task #1082 / Task #1736)
 *
 * Pure presentation-only mapper. Reads the canonical fields the
 * /api/public/session/:id/view projector already returns and produces a
 * deterministic view-model for the publication-state banner.
 *
 * Task #1736 — full reframe:
 *   - Labels: "Decision Support" (advisory), "Strongly Supported" (certified),
 *     "More Information Needed" / "Insufficient Basis" (withheld)
 *   - Result summary header leads every state display
 *   - Strength bars (High/Moderate/Limited) derived from confidence/integrity scores
 *   - Unknown vs unknowable split in advisory expandable section
 *   - Recommended next step as always-visible final element
 *   - Withheld soft vs serious split driven by reason code
 *
 * **Read-only.** This module never mutates, recomputes, or re-derives
 * `publicationState` or `publicationReasonCode` on the client — it
 * consumes them as the source of truth.
 */

import {
  isTerminalOutcomePublicationState,
  type TerminalOutcomePublicationState,
} from "@shared/terminal-outcome";
// Task #2273: the certified label must be reconciled to the single
// canonical badge string instead of re-deriving its own hardcoded copy,
// so it stays in agreement with the hedged CERTIFIED_DEFINITION fine
// print and every other surface (email, verify page, incident receipts)
// that already sources this same constant.
import { PUBLICATION_TRUST_COPY } from "@shared/publication-contract";

export type PublicationStateView =
  | "certified"
  | "advisory"
  | "withheld"
  | "failed";

export type WithheldVariant = "soft" | "serious";

export type StrengthLevel = "High" | "Moderate" | "Limited";

export interface StrengthBars {
  /** null when confidenceScore was not provided — bar is suppressed. */
  reasoningStrength: StrengthLevel | null;
  /** null when integrityScore was not provided — bar is suppressed. */
  realWorldPredictability: StrengthLevel | null;
}

export interface PublicationStateInput {
  publicationState?: string | null;
  publicationReasonCode?: string | null;
  /** Optional — used to render Reasoning Strength bar (advisory only). */
  confidenceScore?: number | null;
  /** Optional — used to render Real-World Predictability bar (advisory only). */
  integrityScore?: number | null;
}

export interface PublicationStateAdvisoryReason {
  /** What the analysis is confident about (specific to the content). */
  whatsGrounded: string;
  /** Things the user could potentially resolve — could change with more info. */
  unknownItems: string;
  /** Future events, human behavior, market conditions — cannot be known. */
  unknowableItems: string;
  /** Specific inputs that would improve the analysis. */
  whatWouldStrengthen: string;
  /** Plain action guidance. */
  howToUseThis: string;
  /** The exact code these lines were resolved from (for QA). */
  resolvedCode: string;
}

export interface PublicationStateBannerData {
  state: PublicationStateView;
  /** null for non-withheld states. */
  withheldVariant: WithheldVariant | null;
  /** Short label shown on the badge pill. */
  label: string;
  /** 2–3 sentence plain-language summary rendered above the badge. */
  resultSummaryHeader: string;
  /** One-sentence microcopy always visible directly under the badge. */
  summaryMicrocopy: string;
  /**
   * Additional caption for withheld states shown below summaryMicrocopy.
   * Soft: "never blame the user" framing sentence.
   * Serious: the primary explanation (summaryMicrocopy is empty-ish).
   * Null for non-withheld.
   */
  captionText: string | null;
  /** High/Moderate/Limited bars from score thresholds. Only populated for advisory. */
  strengthBars: StrengthBars | null;
  /** Expandable detail. Only populated for advisory. */
  advisoryReason: PublicationStateAdvisoryReason | null;
  /** Always-visible action guidance at the bottom. Null for serious withheld and failed. */
  recommendedNextStep: string | null;
}

// ─── State derivation ─────────────────────────────────────────────────────

/**
 * Collapse the canonical 5-state publication enum into the banner's 4 visual
 * states. `grounded_certified` is a certified subtype — the web-grounded
 * distinction is surfaced by the dedicated web-evidence panel, so the banner
 * renders it as `certified`. The exhaustive switch (with `assertNever` default)
 * guarantees any future canonical state must be mapped explicitly here at
 * compile time, instead of silently falling through to `advisory`.
 */
function canonicalToView(
  state: TerminalOutcomePublicationState,
): PublicationStateView {
  switch (state) {
    case "certified":
    case "grounded_certified":
      return "certified";
    case "advisory":
      return "advisory";
    case "withheld":
      return "withheld";
    case "failed":
      return "failed";
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

export function derivePublicationState(
  input: PublicationStateInput,
): PublicationStateView {
  const ps = (input.publicationState ?? "").toLowerCase();
  if (isTerminalOutcomePublicationState(ps)) {
    return canonicalToView(ps);
  }
  // Non-canonical / unknown / absent → conservative advisory default.
  return "advisory";
}

// ─── Withheld variant ─────────────────────────────────────────────────────

// Soft: more context would help — the gap belongs to the situation.
const SOFT_WITHHELD_CODES: ReadonlySet<string> = new Set([
  "WITHHELD_CLARIFICATION_REQUEST",
  "WITHHELD_EMPTY_OR_INVALID",
  "WITHHELD_MISSING_CORE_OUTPUT",
]);

export function deriveWithheldVariant(
  code: string | null | undefined,
): WithheldVariant {
  if (code && SOFT_WITHHELD_CODES.has(code)) return "soft";
  return "serious";
}

// ─── Strength bars ────────────────────────────────────────────────────────

function scoreToLevel(score: number | null | undefined): StrengthLevel | null {
  if (score == null) return null;
  if (score >= 70) return "High";
  if (score >= 40) return "Moderate";
  return "Limited";
}

function deriveStrengthBars(input: PublicationStateInput): StrengthBars | null {
  const reasoning = scoreToLevel(input.confidenceScore);
  const predictability = scoreToLevel(input.integrityScore);
  if (!reasoning && !predictability) return null;
  return {
    // null means "score not available" — bar is suppressed in the UI.
    reasoningStrength: reasoning,
    realWorldPredictability: predictability,
  };
}

// ─── Labels ───────────────────────────────────────────────────────────────

function deriveLabel(
  state: PublicationStateView,
  variant: WithheldVariant | null,
): string {
  switch (state) {
    case "certified":
      return PUBLICATION_TRUST_COPY.certified.badge;
    case "advisory":
      return "Decision Support";
    case "withheld":
      return variant === "soft" ? "More Information Needed" : "Insufficient Basis";
    case "failed":
      return "Run incomplete";
  }
}

// ─── Result summary headers ───────────────────────────────────────────────

function deriveSummaryHeader(
  state: PublicationStateView,
  variant: WithheldVariant | null,
): string {
  switch (state) {
    case "certified":
      return "Available evidence strongly favors a specific conclusion. Apply judgment if new information emerges.";
    case "advisory":
      return "The reasoning is strong. The outcome depends on factors that cannot be known in advance — not limitations of the analysis.";
    case "withheld":
      return variant === "soft"
        ? "Some important factors about this situation remain unknown. The gap belongs to the situation, not the question you asked."
        : "This question involves factors the system cannot reliably assess. The analysis was not completed.";
    case "failed":
      return "This run did not complete. No analysis was produced.";
  }
}

// ─── Microcopy ────────────────────────────────────────────────────────────

function deriveMicrocopy(
  state: PublicationStateView,
  variant: WithheldVariant | null,
): string {
  switch (state) {
    case "certified":
      return "Available evidence strongly favors a specific conclusion.";
    case "advisory":
      return "The reasoning is strong, but multiple outcomes remain plausible.";
    case "withheld":
      return variant === "soft"
        ? "Some important factors about this situation remain unknown."
        : "The system could not produce a result it could stand behind for this question.";
    case "failed":
      return "This run did not produce an analysis.";
  }
}

// ─── Withheld caption ────────────────────────────────────────────────────

function deriveCaption(
  state: PublicationStateView,
  variant: WithheldVariant | null,
): string | null {
  if (state !== "withheld") return null;
  return variant === "soft"
    ? "The available information does not yet support a reliable conclusion. This is about the situation, not the question."
    : null;
}

// ─── Recommended next step ────────────────────────────────────────────────

function deriveRecommendedNextStep(
  state: PublicationStateView,
  variant: WithheldVariant | null,
): string | null {
  switch (state) {
    case "certified":
      return "You can act on this conclusion. Verify independently if the stakes are high or new information emerges.";
    case "advisory":
      return "Compare your options using the reasoning above. Test your key assumptions before acting.";
    case "withheld":
      // Soft withheld means "more context would help" — retry guidance is
      // honest there. Serious withheld (safety refusal, insufficient basis,
      // cross-phase contradiction) is a deliberate non-answer: suggesting
      // "rephrase and run again" would falsely imply the user can re-roll a
      // refusal into an answer, so the next-step line is suppressed.
      return variant === "soft"
        ? "Add the specific details that are still unknown, then re-analyze."
        : null;
    case "failed":
      // A failed run produced no analysis. The product intent is silence
      // rather than a "re-running typically succeeds" promise the system
      // cannot stand behind. The functional retry button (when wired by the
      // host) still gives the user a way to re-run.
      return null;
  }
}

// ─── Advisory reason lines ────────────────────────────────────────────────

interface AdvisoryReasonContent {
  whatsGrounded: string;
  unknownItems: string;
  unknowableItems: string;
  whatWouldStrengthen: string;
  howToUseThis: string;
}

const ADVISORY_REASON_LINES: Record<string, AdvisoryReasonContent> = {
  ADVISORY_AMBIGUITY_ROUTED: {
    whatsGrounded:
      "The core framework and the tradeoffs in this situation are well-established.",
    unknownItems:
      "The specific factors you haven't yet decided on — constraints, priorities, or which option you prefer.",
    unknowableItems:
      "How the situation will evolve once a decision is made.",
    whatWouldStrengthen:
      "Adding the missing context — numbers, constraints, or which option you lean toward — would significantly strengthen the conclusion.",
    howToUseThis:
      "Use the framework and tradeoffs as a structured way to think it through. Test your key assumptions before acting.",
  },
  ADVISORY_VALIDATOR_DOWNGRADED: {
    whatsGrounded:
      "The core reasoning ran end-to-end and is intact.",
    unknownItems:
      "Whether one supporting cross-check would land differently with a fresh attempt.",
    unknowableItems:
      "How the situation changes between now and when you act.",
    whatWouldStrengthen:
      "Re-running with sharper inputs, or providing the missing detail explicitly, would let every cross-check complete.",
    howToUseThis:
      "Treat this as a strong working draft rather than a final verdict. The reasoning is sound.",
  },
  ADVISORY_CLARIFICATION_REQUEST: {
    whatsGrounded:
      "The structure of the question and the factors that drive it are clear.",
    unknownItems:
      "The specific detail the system identified as the swing factor in this situation.",
    unknowableItems:
      "How the answer would change once that detail is resolved.",
    whatWouldStrengthen:
      "Answering the clarification question, or restating with the missing detail inline.",
    howToUseThis:
      "Use the structure of the response to identify which detail matters most. Resolve that first.",
  },
  ADVISORY_PARTIAL_GROUNDING: {
    whatsGrounded:
      "The reasoning that was grounded completed cleanly — those parts are solid.",
    unknownItems:
      "Concrete inputs the system could not verify: numbers, dates, or specifics of the situation.",
    unknowableItems:
      "How the ungrounded assumptions will hold in practice.",
    whatWouldStrengthen:
      "Providing more concrete inputs — specific numbers, dates, or details of the situation — gives the analysis more to ground on.",
    howToUseThis:
      "The parts marked as certain are solid. Treat the parts marked as uncertain as your open questions.",
  },
  ADVISORY_TRUST_DEGRADED: {
    whatsGrounded:
      "The analysis body itself is intact and reflects the model's best read of the situation.",
    unknownItems:
      "Whether a fresh run with the same input would fully complete all internal checks.",
    unknowableItems:
      "How the situation changes between the analysis and when you act.",
    whatWouldStrengthen:
      "Re-running the question with the same or cleaner inputs would let every internal check complete.",
    howToUseThis:
      "Treat this as guidance, not a sealed conclusion. The answer body is trustworthy — apply it with awareness.",
  },
  ADVISORY_R6_FIELD_PROJECTION_GAP: {
    whatsGrounded:
      "The core reasoning ran cleanly.",
    unknownItems:
      "Whether a supporting cross-check layer would complete on a fresh attempt.",
    unknowableItems:
      "How the conclusion holds as the situation evolves.",
    whatWouldStrengthen:
      "Re-running this question would typically finish the missing layer.",
    howToUseThis:
      "What's missing is a supporting cross-check, not the answer itself. The reasoning is sound.",
  },
  ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED: {
    whatsGrounded:
      "The recovered answer is preserved — the reasoning that completed is intact.",
    unknownItems:
      "Whether a fresh run would complete all steps without recovery.",
    unknowableItems:
      "How the conclusion holds as circumstances evolve.",
    whatWouldStrengthen:
      "Re-running the question gives the analysis a fresh path without recovery constraints.",
    howToUseThis:
      "Use this as a working draft. The reasoning is the model's best read — treat it as guidance.",
  },
};

const GENERIC_ADVISORY: AdvisoryReasonContent = {
  whatsGrounded:
    "The core reasoning ran and is intact.",
  unknownItems:
    "Specific context that would have let every part of the analysis complete.",
  unknowableItems:
    "How the situation changes between the analysis and when you act.",
  whatWouldStrengthen:
    "Sharper inputs, more context, or a re-run usually lets every check complete.",
  howToUseThis:
    "The reasoning in the answer is intact — treat the parts marked uncertain as your open questions.",
};

function resolveAdvisoryReason(
  input: PublicationStateInput,
): PublicationStateAdvisoryReason {
  const code = input.publicationReasonCode;
  const specific = code ? ADVISORY_REASON_LINES[code] : undefined;
  const content = specific ?? GENERIC_ADVISORY;
  return {
    ...content,
    resolvedCode: specific ? (code as string) : "ADVISORY_GENERIC",
  };
}

// ─── Top-level builder ────────────────────────────────────────────────────

export function derivePublicationStateView(
  input: PublicationStateInput,
): PublicationStateBannerData {
  const state = derivePublicationState(input);
  const withheldVariant = state === "withheld"
    ? deriveWithheldVariant(input.publicationReasonCode)
    : null;

  return {
    state,
    withheldVariant,
    label: deriveLabel(state, withheldVariant),
    resultSummaryHeader: deriveSummaryHeader(state, withheldVariant),
    summaryMicrocopy: deriveMicrocopy(state, withheldVariant),
    captionText: deriveCaption(state, withheldVariant),
    strengthBars: state === "advisory" ? deriveStrengthBars(input) : null,
    advisoryReason: state === "advisory" ? resolveAdvisoryReason(input) : null,
    recommendedNextStep: deriveRecommendedNextStep(state, withheldVariant),
  };
}

// ─── Tone classifier ──────────────────────────────────────────────────────

export type ToneMode = "analytic" | "reflective" | "supportive";

export interface ToneInput {
  routeProfile?: string | null;
}

export function classifyTone(input: ToneInput): ToneMode {
  const route = (input.routeProfile ?? "").toLowerCase();
  if (route.startsWith("safety")) return "supportive";
  return "analytic";
}
