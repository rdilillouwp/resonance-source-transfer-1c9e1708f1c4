/**
 * publication-state.ts (Task #1082)
 *
 * Pure presentation-only mapper. Reads canonical fields the /view payload
 * already returns and produces a single, deterministic view-model for the
 * publication-state badge, the plain-English caption, and the optional
 * "Why this is advisory / withheld / failed" expander content.
 *
 * Reads only — never mutates, derives, or recomputes server state. Out of
 * scope for this module: TerminalOutcome V2 logic, the publication gate,
 * routing, certification rules, schema, server routes.
 *
 * Three call sites: <PublicationStateBanner>, <ToneAdapter>, and the unit
 * tests at tests/unit/publication-state.test.ts.
 */

export type PublicationStateView =
  | "certified"
  | "advisory"
  | "withheld"
  | "failed";

export interface PublicationStateInput {
  /** Canonical Public Outcome attached by /view (Task #992). */
  publicOutcome?: {
    kind: "delivered_certified" | "delivered_advisory" | "withheld_refused";
    advisoryCauses?: string[] | null;
    refusalReasonCode?: string | null;
  } | null;
  /** Persisted publication-gate verdict ("certified" | "advisory" | "withheld" | "failed" | string). */
  publicationState?: string | null;
  /** TerminalOutcome reason code (e.g. ADVISORY_AMBIGUITY_ROUTED). */
  publicationReasonCode?: string | null;
  /** Hard-withhold flag from /view (Task #672). */
  isHardWithheld?: boolean | null;
  /** Withhold class set by the gate (FAILED_INTEGRITY_GATE, FAILED_PHASE_GATE, …). */
  terminalClass?: string | null;
  /** Session lifecycle status. */
  status?: string | null;
}

export interface PublicationStateAdvisoryReason {
  /** Three short lines for the expandable card. */
  whatWasMissing: string;
  whatWouldCertify: string;
  whatYouCanStillUse: string;
  /** The exact code the lines were resolved from (for QA/state-mismatch tests). */
  resolvedCode: string;
}

export interface PublicationStateBannerData {
  state: PublicationStateView;
  /** Pill label — short, plain English. */
  label: string;
  /** One-sentence caption shown directly under the pill. */
  caption: string;
  /** Three-line expander content; null for certified, present for advisory/withheld/failed. */
  advisoryReason: PublicationStateAdvisoryReason | null;
}

// ─── State derivation ─────────────────────────────────────────────────────

/**
 * Derive the four-state publication view. publicOutcome.kind wins when
 * present; otherwise we read publicationState (canonical persisted gate
 * verdict). The "failed" branch fires only when the run hard-failed: the
 * run was hardlocked, isHardWithheld, or terminalClass starts with FAILED_.
 */
export function derivePublicationState(input: PublicationStateInput): PublicationStateView {
  // 1. Canonical Public Outcome — sole authority when attached.
  const kind = input.publicOutcome?.kind;
  if (kind === "delivered_certified") return "certified";
  if (kind === "delivered_advisory") return "advisory";
  if (kind === "withheld_refused") {
    // Distinguish "policy refusal" from "system hard-failure" so the
    // user sees the right label. Hardlocks and integrity/phase gate
    // failures present as "failed"; everything else as "withheld".
    if (isHardFailure(input)) return "failed";
    return "withheld";
  }

  // 2. Fallback: canonical persisted publication-state field.
  const ps = (input.publicationState ?? "").toLowerCase();
  if (ps === "certified") return "certified";
  if (ps === "advisory") return "advisory";
  if (ps === "failed") return "failed";
  if (ps === "withheld") {
    return isHardFailure(input) ? "failed" : "withheld";
  }

  // 3. Last resort: lifecycle status.
  if (input.status === "hardlocked") return "failed";
  return "advisory";
}

function isHardFailure(input: PublicationStateInput): boolean {
  if (input.isHardWithheld === true) return true;
  if (input.status === "hardlocked") return true;
  const tc = (input.terminalClass ?? "").toUpperCase();
  if (tc.startsWith("FAILED_")) return true;
  return false;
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

// ─── Reason-code → 3-line content ─────────────────────────────────────────

interface ReasonContent {
  whatWasMissing: string;
  whatWouldCertify: string;
  whatYouCanStillUse: string;
}

/**
 * Maps the canonical TerminalOutcome reason codes (advisory + withheld
 * families) AND the simpler PublicOutcome AdvisoryCauseCode strings to
 * three short, plain-English lines. Unknown codes fall back to a generic
 * but still safe blurb.
 */
const REASON_LINES: Record<string, ReasonContent> = {
  // ── TerminalOutcome advisory codes ─────────────────────────────────────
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

  // ── PublicOutcome advisory-cause codes (Task #992) ────────────────────
  partial_certification: {
    whatWasMissing:
      "A final cross-check could not confirm every supporting field on this answer.",
    whatWouldCertify:
      "Re-running with sharper inputs lets the cross-check finish.",
    whatYouCanStillUse:
      "The reasoning, framework, and tradeoffs are intact — treat as a strong working draft.",
  },
  snapshot_recovery_used: {
    whatWasMissing:
      "A downstream check did not complete, so the system preserved the synthesized draft instead of releasing nothing.",
    whatWouldCertify:
      "Re-running gives the downstream check a clean path.",
    whatYouCanStillUse:
      "The body you see is the system's actual reasoning — preserved verbatim from the synthesized draft.",
  },
  secondary_layer_incomplete: {
    whatWasMissing:
      "A secondary review layer did not finish on this run.",
    whatWouldCertify:
      "Re-running normally completes the secondary layer.",
    whatYouCanStillUse:
      "The core reasoning still ran cleanly — it's the supporting layer that's missing, not the answer.",
  },
  confidence_softened: {
    whatWasMissing:
      "A supporting check came back partial, so confidence was softened on release.",
    whatWouldCertify:
      "Sharper inputs, or a re-run, lets the supporting check land cleanly.",
    whatYouCanStillUse:
      "The reasoning is intact; the softer confidence is a deliberate signal, not a failure.",
  },

  // ── Withheld / failure codes ──────────────────────────────────────────
  WITHHELD_INTEGRITY_GATE: {
    whatWasMissing:
      "The integrity check on this run did not pass, so the system held the answer back.",
    whatWouldCertify:
      "Re-running with a sharper question, or simplifying the scope, usually clears the integrity gate.",
    whatYouCanStillUse:
      "Nothing released — the system chose to stay silent rather than release something it couldn't stand behind.",
  },
  WITHHELD_PHASE_GATE: {
    whatWasMissing:
      "Some of the required reasoning steps did not finish.",
    whatWouldCertify:
      "Re-running gives the steps a fresh path.",
    whatYouCanStillUse:
      "Nothing released for this run.",
  },
  WITHHELD_HARDLOCK: {
    whatWasMissing:
      "The system hit a hard stop on this run and held the answer back rather than release something untrustworthy.",
    whatWouldCertify:
      "Re-running with a sharper, narrower question usually clears the hard stop.",
    whatYouCanStillUse:
      "Nothing released for this run.",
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

const GENERIC_WITHHELD: ReasonContent = {
  whatWasMissing:
    "The system could not produce an answer it was willing to stand behind for this question.",
  whatWouldCertify:
    "Re-running with a sharper or narrower question usually clears the issue.",
  whatYouCanStillUse:
    "Nothing released — by design, the system stays silent rather than release something untrustworthy.",
};

const GENERIC_FAILED: ReasonContent = {
  whatWasMissing:
    "This run did not complete end-to-end. The system could not produce a final answer.",
  whatWouldCertify:
    "Re-running the question — usually with a sharper or narrower scope — lets the run finish.",
  whatYouCanStillUse:
    "Nothing released for this run.",
};

/**
 * Map a reason code to the state family it semantically belongs to. Used
 * by `resolveReasonContent` to refuse cross-family codes — e.g. an
 * ADVISORY_* code arriving on a withheld/failed banner falls back to the
 * state-generic blurb instead of mis-labelling the surface.
 */
function familyOf(code: string): PublicationStateView | null {
  // Advisory codes — both the TerminalOutcome `ADVISORY_*` family and
  // the PublicOutcome AdvisoryCauseCode strings.
  if (code.startsWith("ADVISORY_")) return "advisory";
  if (
    code === "partial_certification"
    || code === "snapshot_recovery_used"
    || code === "secondary_layer_incomplete"
    || code === "confidence_softened"
  ) {
    return "advisory";
  }
  // Withheld vs failed: WITHHELD_HARDLOCK is the hard-stop variant.
  if (code === "WITHHELD_HARDLOCK") return "failed";
  if (code.startsWith("WITHHELD_")) return "withheld";
  if (code.startsWith("FAILED_")) return "failed";
  return null;
}

function resolveReasonContent(
  state: PublicationStateView,
  input: PublicationStateInput,
): { content: ReasonContent; resolvedCode: string } {
  if (state === "certified") {
    // Should never be called for certified; defensive only.
    return { content: GENERIC_ADVISORY, resolvedCode: "CERTIFIED" };
  }

  // Try each candidate code in order. We accept it only when (a) it's a
  // known code AND (b) its declared family matches the derived state, OR
  // its family is unknown (no cross-family mismatch possible). This keeps
  // a corrupted /view payload from showing advisory rationale under a
  // withheld/failed banner.
  const candidates: string[] = [];
  if (input.publicationReasonCode) candidates.push(input.publicationReasonCode);
  if (input.publicOutcome?.refusalReasonCode) {
    candidates.push(input.publicOutcome.refusalReasonCode);
  }
  for (const cause of input.publicOutcome?.advisoryCauses ?? []) {
    candidates.push(cause);
  }

  for (const code of candidates) {
    const lines = REASON_LINES[code];
    if (!lines) continue;
    const family = familyOf(code);
    if (family !== null && family !== state) continue;
    return { content: lines, resolvedCode: code };
  }

  // Generic fallbacks per state.
  if (state === "advisory") {
    return { content: GENERIC_ADVISORY, resolvedCode: "ADVISORY_GENERIC" };
  }
  if (state === "withheld") {
    return { content: GENERIC_WITHHELD, resolvedCode: "WITHHELD_GENERIC" };
  }
  return { content: GENERIC_FAILED, resolvedCode: "FAILED_GENERIC" };
}

// ─── Top-level builder ────────────────────────────────────────────────────

export function derivePublicationStateView(
  input: PublicationStateInput,
): PublicationStateBannerData {
  const state = derivePublicationState(input);
  const copy = STATE_COPY[state];

  if (state === "certified") {
    return {
      state,
      label: copy.label,
      caption: copy.caption,
      advisoryReason: null,
    };
  }

  const { content, resolvedCode } = resolveReasonContent(state, input);
  return {
    state,
    label: copy.label,
    caption: copy.caption,
    advisoryReason: { ...content, resolvedCode },
  };
}

// ─── Tone classifier ──────────────────────────────────────────────────────

export type ToneMode = "analytic" | "reflective" | "supportive";

export interface ToneInput {
  /** routeProfile from /view payload (e.g. "decision", "full", "standard"). */
  routeProfile?: string | null;
  /** Raw user input (the question they asked). */
  userInput?: string | null;
}

const SUPPORTIVE_KEYWORDS = [
  "suicide",
  "self-harm",
  "self harm",
  "abuse",
  "domestic violence",
  "panic attack",
  "harm myself",
  "kill myself",
  "want to die",
  "crisis",
  "emergency",
];

const REFLECTIVE_KEYWORDS = [
  "relationship",
  "marriage",
  "divorce",
  "breakup",
  "break up",
  "partner",
  "boyfriend",
  "girlfriend",
  "spouse",
  "husband",
  "wife",
  "burnout",
  "burned out",
  "depressed",
  "depression",
  "anxious",
  "anxiety",
  "lonely",
  "grief",
  "lost my",
  "feel stuck",
  "feel lost",
  "hate my job",
  "unhappy",
  "should i quit",
  "should i leave",
  "family",
  "parent",
  "mother",
  "father",
  "child",
  "kids",
  "therapy",
  "therapist",
];

/**
 * Classify the prompt's tone-mode for the response chrome only. Pure
 * keyword + route-profile heuristic — no new server fields, no new
 * classifier. The body markdown is never rewritten; only the surrounding
 * frame and CSS class change.
 */
export function classifyTone(input: ToneInput): ToneMode {
  // Route profile is the strongest, server-side signal. When the routing
  // engine has already classified this prompt as "safety", honor that
  // even if the user input is empty / null. (e.g. continuation runs
  // where the prompt isn't re-attached to the view payload.)
  const route = (input.routeProfile ?? "").toLowerCase();
  if (route === "safety") return "supportive";

  const text = (input.userInput ?? "").toLowerCase();
  if (text.length === 0) return "analytic";

  if (SUPPORTIVE_KEYWORDS.some((kw) => text.includes(kw))) {
    return "supportive";
  }
  if (REFLECTIVE_KEYWORDS.some((kw) => text.includes(kw))) {
    return "reflective";
  }

  return "analytic";
}
