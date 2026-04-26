/**
 * publication-state.ts (Task #1082)
 *
 * Pure presentation-only mapper. Reads the canonical fields the
 * /api/public/session/:id/view projector already returns and produces a
 * deterministic view-model for the publication-state badge, the
 * plain-English caption, and the (advisory-only) "Why this is advisory"
 * expander content.
 *
 * **Read-only.** Per the Task #1082 critical constraints, this module
 * never mutates, recomputes, or re-derives `publicationState` or
 * `publicationReasonCode` on the client — it consumes them as the source
 * of truth.
 *
 * Out of scope: TerminalOutcome V2 logic, the publication gate, routing,
 * certification rules, schema, server routes.
 */

export type PublicationStateView =
  | "certified"
  | "advisory"
  | "withheld"
  | "failed";

export interface PublicationStateInput {
  /**
   * Canonical persisted publication-state. The /view projector returns
   * one of "certified" | "advisory" | "withheld" | "failed". Any other
   * value (or null) falls back to "advisory" so the user always sees the
   * safer caption rather than a misleading certified pill.
   */
  publicationState?: string | null;
  /** TerminalOutcome reason code (e.g. ADVISORY_AMBIGUITY_ROUTED). */
  publicationReasonCode?: string | null;
}

export interface PublicationStateAdvisoryReason {
  /** Three short lines for the expandable card. */
  whatWasMissing: string;
  whatWouldCertify: string;
  whatYouCanStillUse: string;
  /** The exact code the lines were resolved from (for QA / state-mismatch tests). */
  resolvedCode: string;
}

export interface PublicationStateBannerData {
  state: PublicationStateView;
  /** Pill label — short, plain English. */
  label: string;
  /** One-sentence caption shown directly under the pill. */
  caption: string;
  /**
   * Three-line expander content. Per spec step 2, present **only** when
   * `state === "advisory"`. Always null for certified / withheld / failed.
   */
  advisoryReason: PublicationStateAdvisoryReason | null;
}

// ─── State derivation ─────────────────────────────────────────────────────

const VALID_STATES: ReadonlySet<PublicationStateView> = new Set([
  "certified",
  "advisory",
  "withheld",
  "failed",
]);

/**
 * Read the canonical persisted `publicationState` field directly. If the
 * field is missing or not one of the four canonical states we fall back
 * to "advisory" — the safer choice (a guidance caption is always
 * defensible, a certified pill on an unknown row would not be).
 */
export function derivePublicationState(
  input: PublicationStateInput,
): PublicationStateView {
  const ps = (input.publicationState ?? "").toLowerCase();
  if (VALID_STATES.has(ps as PublicationStateView)) {
    return ps as PublicationStateView;
  }
  return "advisory";
}

// ─── Plain-English copy ───────────────────────────────────────────────────

const STATE_COPY: Record<PublicationStateView, { label: string; caption: string }> = {
  certified: {
    label: "Certified · Verified analysis",
    caption:
      "This answer passed every protocol check. The reasoning, validation, and final review all completed cleanly.",
  },
  advisory: {
    label: "Advisory · Released as guidance",
    caption:
      "This answer is guidance because the system needed more information or could not fully certify the decision.",
  },
  withheld: {
    label: "Withheld · Not released",
    caption:
      "The system held this answer back rather than release something it couldn't stand behind.",
  },
  failed: {
    label: "Failed · Run failed",
    caption:
      "This run did not complete. The system could not produce a trustworthy answer for this question.",
  },
};

// ─── Reason-code → 3-line content (advisory only) ─────────────────────────

interface ReasonContent {
  whatWasMissing: string;
  whatWouldCertify: string;
  whatYouCanStillUse: string;
}

/**
 * Maps the canonical TerminalOutcome advisory reason codes to three short,
 * plain-English lines. Unknown codes fall back to a generic but still safe
 * blurb. **Only advisory codes are mapped here** — withheld / failed do
 * not surface an expander, per spec step 2.
 */
const ADVISORY_REASON_LINES: Record<string, ReasonContent> = {
  ADVISORY_AMBIGUITY_ROUTED: {
    whatWasMissing:
      "The question was open enough that more than one reasonable answer was on the table.",
    whatWouldCertify:
      "Adding the missing context (numbers, constraints, or which option you are leaning toward) lets the system commit to a single recommendation.",
    whatYouCanStillUse:
      "The framework, tradeoffs, and questions inside the answer are still safe to use as a structured way to think it through.",
  },
  ADVISORY_VALIDATOR_DOWNGRADED: {
    whatWasMissing:
      "A final cross-check could not confirm every supporting field on this answer.",
    whatWouldCertify:
      "Re-running with sharper inputs, or letting the system request a clarification, would let the validator finish.",
    whatYouCanStillUse:
      "The core reasoning ran end-to-end — treat it as a strong working draft rather than a final verdict.",
  },
  ADVISORY_CLARIFICATION_REQUEST: {
    whatWasMissing:
      "The system needed a clarifying answer from you to commit to a single recommendation.",
    whatWouldCertify:
      "Answering the clarification, or restating the question with the missing detail inline, would let the system certify.",
    whatYouCanStillUse:
      "The structure of the response shows you which detail is the swing factor.",
  },
  ADVISORY_PARTIAL_GROUNDING: {
    whatWasMissing:
      "Some of the supporting evidence the system normally uses to certify wasn't available for this question.",
    whatWouldCertify:
      "Providing more concrete inputs — numbers, dates, or specifics of the situation — gives the system more to ground on.",
    whatYouCanStillUse:
      "The reasoning that did ground completed; the parts marked as uncertain are explicit.",
  },
  ADVISORY_TRUST_DEGRADED: {
    whatWasMissing:
      "One of the required-trust checks downgraded on this run.",
    whatWouldCertify:
      "Re-running the question, or running it with cleaner inputs, lets the trust check complete.",
    whatYouCanStillUse:
      "The answer body itself is intact; treat it as guidance, not as a sealed certification.",
  },
  ADVISORY_R6_FIELD_PROJECTION_GAP: {
    whatWasMissing:
      "A secondary review layer didn't fully complete, so the answer didn't reach full certification.",
    whatWouldCertify:
      "Re-running this question would normally finish the missing layer.",
    whatYouCanStillUse:
      "The core reasoning ran cleanly — what's missing is a supporting cross-check, not the answer itself.",
  },
  ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED: {
    whatWasMissing:
      "The system had to recover from a stuck step and ran out of safe retries before fully certifying.",
    whatWouldCertify:
      "Re-running the question gives the gate a fresh path.",
    whatYouCanStillUse:
      "The recovered answer is preserved as guidance — use it as a working draft, not a final verdict.",
  },
};

const GENERIC_ADVISORY: ReasonContent = {
  whatWasMissing:
    "The system could not fully certify this answer end-to-end.",
  whatWouldCertify:
    "Sharper inputs, more context, or a re-run usually lets every check complete.",
  whatYouCanStillUse:
    "The reasoning in the answer is intact — treat it as guidance and the parts marked uncertain as explicit caveats.",
};

function resolveAdvisoryReason(
  input: PublicationStateInput,
): PublicationStateAdvisoryReason {
  const code = input.publicationReasonCode;
  if (code && ADVISORY_REASON_LINES[code]) {
    return { ...ADVISORY_REASON_LINES[code], resolvedCode: code };
  }
  return { ...GENERIC_ADVISORY, resolvedCode: "ADVISORY_GENERIC" };
}

// ─── Top-level builder ────────────────────────────────────────────────────

export function derivePublicationStateView(
  input: PublicationStateInput,
): PublicationStateBannerData {
  const state = derivePublicationState(input);
  const copy = STATE_COPY[state];

  // Spec step 2: the expander is rendered ONLY for advisory.
  if (state !== "advisory") {
    return {
      state,
      label: copy.label,
      caption: copy.caption,
      advisoryReason: null,
    };
  }

  return {
    state,
    label: copy.label,
    caption: copy.caption,
    advisoryReason: resolveAdvisoryReason(input),
  };
}

// ─── Tone classifier ──────────────────────────────────────────────────────

export type ToneMode = "analytic" | "reflective" | "supportive";

export interface ToneInput {
  /**
   * The existing `routeProfile` field already on the /view payload —
   * one of the three prompt-classification fields the task spec names
   * (`route_family`, `route_profile`, `archetype_prediction`). Of those
   * three, `routeProfile` is the only one currently exposed on the
   * public view payload; surfacing the other two would require adding
   * a new server field, which the task's critical constraints forbid.
   * Observed values include "Standard Analysis", "Deep", "Quick", and
   * "safety".
   */
  routeProfile?: string | null;
}

/**
 * Classify the prompt's tone-mode for the response chrome only.
 *
 * Decision table (uses ONLY existing prompt-classification fields, per
 * the task spec — currently just `routeProfile`):
 *   route_profile starts with "safety"  → supportive
 *   otherwise                           → analytic (default — no visual
 *     change vs the previous result page)
 *
 * The `reflective` mode is intentionally unreachable until either
 * `route_family` or `archetype_prediction` is added to the public /view
 * payload (called out as a memory follow-up in the task report). Until
 * then we keep the safer default rather than guess.
 *
 * The body markdown itself is never rewritten. Only the surrounding
 * frame and CSS class change.
 */
export function classifyTone(input: ToneInput): ToneMode {
  const route = (input.routeProfile ?? "").toLowerCase();
  if (route.startsWith("safety")) return "supportive";
  return "analytic";
}
