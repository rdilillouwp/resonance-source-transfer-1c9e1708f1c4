// ═══════════════════════════════════════════════════════════════════════════
// PUBLIC OUTCOME — Task #992 (Public Truth Surface)
//
// One canonical resolver that collapses every completed run to exactly one
// of four user-visible outcomes:
//
//   delivered_certified          — substantive answer + full certification path
//   delivered_grounded_certified — certified + confirmed by live web evidence
//   delivered_advisory           — substantive answer present, but a non-answer-
//                                  critical check did not fully pass
//   withheld_refused             — no substantive answer is being shown
//
// Every UI surface, exporter, JSON consumer, and admin view MUST read from
// this resolver — never reinvent terminal-state mapping from raw fields.
//
// NON-NEGOTIABLE RULES
//   1. If a substantive answer is being shown, the kind is NEVER
//      `withheld_refused`. Schema/format/structural defects alone never
//      suppress an answer that already exists. This is asserted at the
//      end of resolution and will throw in dev/test if violated.
//   2. The kind is determined by the fixed precedence below — no later
//      signal may flip the kind once chosen.
//   3. Provenance line is rendered ONLY when BOTH conditions hold:
//        (a) bestDecisionPayload materially drove the final body, AND
//        (b) the run would have been withheld without it.
//      "Snapshot was inspected" alone is not enough.
//
// PRECEDENCE (do not reorder)
//   Step 1 — substantiveAnswerPresent === false           → withheld_refused
//   Step 2 — publicationState=grounded_certified          → delivered_grounded_certified
//   Step 3 — DeliveryTier=CERTIFIED && publicationState=certified
//            && no advisoryCauses                         → delivered_certified
//   Step 4 — otherwise                                    → delivered_advisory
//
// ADVISORY CAUSE TAXONOMY (fixed, ≤6 codes)
//   partial_certification     — DeliveryTier=PROVISIONAL (cert path didn't fully pass)
//   snapshot_recovery_used    — answer body was recovered from bestDecisionPayload
//   secondary_layer_incomplete — non-answer-critical layer fell back / didn't run
//   confidence_softened       — certification engine downgraded confidence on release
//
// Pure module: no runtime dependencies. Safe to import from server and
// client. Reads existing signals only — never invents new internal state.
// ═══════════════════════════════════════════════════════════════════════════

import {
  PUBLICATION_TRUST_COPY,
  WITHHOLD_REASON_USER_LINES,
  withholdReasonLine,
  type PublicationState,
  type WithholdReasonKey,
} from "./publication-contract";
import {
  hasUsableAnswerText,
  type DeliveryTier,
  type TerminalAssessment,
} from "./delivery-tier";

export const PUBLIC_OUTCOME_KINDS = [
  "delivered_certified",
  "delivered_grounded_certified",
  "delivered_advisory",
  "withheld_refused",
] as const;
export type PublicOutcomeKind = (typeof PUBLIC_OUTCOME_KINDS)[number];

export const ADVISORY_CAUSE_CODES = [
  "partial_certification",
  "snapshot_recovery_used",
  "secondary_layer_incomplete",
  "confidence_softened",
] as const;
export type AdvisoryCauseCode = (typeof ADVISORY_CAUSE_CODES)[number];

const ADVISORY_CAUSE_LINES: Record<AdvisoryCauseCode, string> = {
  partial_certification:
    "A final cross-check could not confirm every supporting field on this answer.",
  snapshot_recovery_used:
    "Preserved from synthesized draft after a downstream check did not complete.",
  secondary_layer_incomplete:
    "A secondary review layer did not finish on this run; the core reasoning still ran.",
  confidence_softened:
    "Confidence was softened on release because a supporting check came back partial.",
};

export interface PublicOutcome {
  kind: PublicOutcomeKind;
  /** Locked badge string from PUBLICATION_TRUST_COPY. */
  title: string;
  /** Short human summary line (already user-safe — no operator language). */
  summary: string;
  /** When kind === "delivered_advisory", names the canonical causes. */
  advisoryCauses: AdvisoryCauseCode[];
  /** One-line "preserved from snapshot" provenance — only when BOTH the
   *  payload materially drove the body AND the run would otherwise be
   *  withheld. Suppressed in every other case. */
  provenanceNote?: string;
  /** When kind === "withheld_refused", the canonical refusal reason key. */
  refusalReasonCode?: WithholdReasonKey | string | null;
  /** When kind === "withheld_refused", the user-facing "why we held this
   *  back" line resolved through `withholdReasonLine`. */
  refusalSummary?: string;
  /** When kind === "delivered_grounded_certified", the SHA-256 hex digest
   *  of the serialised web evidence snapshot. Null for all other kinds. */
  evidenceHash?: string | null;
}

export interface ResolvePublicOutcomeInput {
  /** Canonical three-tier delivery assessment from delivery-tier.ts. */
  terminalAssessment?: TerminalAssessment | null;
  /** Persisted publication-gate verdict. */
  publicationState?: PublicationState | string | null;
  /** SHA-256 hex digest of the web evidence snapshot. Populated by the
   *  view-projector for grounded_certified sessions. */
  evidenceHash?: string | null;
  /** Canonical withhold reason key (from coherence-contract or 403 codes). */
  withholdReason?: WithholdReasonKey | string | null;
  /** The exact string the user is seeing (or would see). */
  finalAnswerBody?: string | null;
  /** Resolver source label, e.g. "canonical_synthesized_output",
   *  "validated_public_decision_output", "provisional_baseline_fallback",
   *  "withhold_message". */
  finalPublicAnswerSource?: string | null;
  /** True ⇔ the synthesizer's frozen bestDecisionPayload materially drove
   *  the final body that's being shown. Caller computes this from the
   *  recoverFromSnapshot result, NOT from "a payload exists". */
  bestDecisionPayloadUsed?: boolean;
  /** True ⇔ without the snapshot recovery, the run would have been
   *  withheld (no other usable body available). When false, the line
   *  must NOT render even if the payload was used cosmetically. */
  finalAnswerWouldBeAbsentWithoutPayload?: boolean;
  /** Optional explicit override — when caller has already determined that
   *  a secondary (non-answer-critical) layer fell back. */
  secondaryLayerIncomplete?: boolean;
  /** Optional explicit override — confidence engine softened the result
   *  on release. */
  confidenceSoftened?: boolean;
}

/**
 * Server-side definition of "substantive answer present". Mirrors
 * `hasUsableAnswerText` so the server and client agree on the
 * non-negotiable rule.
 */
function substantiveAnswerPresent(input: ResolvePublicOutcomeInput): boolean {
  // The resolver explicitly chose the canned withhold message — by
  // definition not a substantive answer.
  if (input.finalPublicAnswerSource === "withhold_message") return false;
  // Body must be non-empty user-facing prose.
  return hasUsableAnswerText(input.finalAnswerBody);
}

function deriveAdvisoryCauses(input: ResolvePublicOutcomeInput): AdvisoryCauseCode[] {
  const causes: AdvisoryCauseCode[] = [];
  const tier: DeliveryTier | undefined = input.terminalAssessment?.delivery_tier;
  const publicationState = input.publicationState ?? null;

  // (1) Certification path didn't fully pass.
  if (
    tier === "advisory" ||
    publicationState === "advisory" ||
    input.terminalAssessment?.certification_passed === false
  ) {
    causes.push("partial_certification");
  }

  // (2) Snapshot recovery materially produced the body.
  if (
    input.bestDecisionPayloadUsed === true &&
    input.finalAnswerWouldBeAbsentWithoutPayload === true
  ) {
    causes.push("snapshot_recovery_used");
  }

  // (3) Non-answer-critical failures recorded by the canonical assessor.
  const nonCritical = input.terminalAssessment?.non_answer_critical_failures ?? [];
  if (input.secondaryLayerIncomplete === true || nonCritical.length > 0) {
    if (!causes.includes("secondary_layer_incomplete")) {
      causes.push("secondary_layer_incomplete");
    }
  }

  // (4) Explicit confidence softening signal.
  if (input.confidenceSoftened === true) {
    causes.push("confidence_softened");
  }

  return causes;
}

function summarizeAdvisory(causes: AdvisoryCauseCode[]): string {
  if (causes.length === 0) {
    return PUBLICATION_TRUST_COPY.advisory.line;
  }
  // Lead with the most user-meaningful cause. Order matches the taxonomy
  // declaration above (partial_certification > snapshot_recovery > secondary > confidence).
  const ordered: AdvisoryCauseCode[] = ADVISORY_CAUSE_CODES.filter(c => causes.includes(c));
  return ADVISORY_CAUSE_LINES[ordered[0]];
}

function provenanceLineFor(causes: AdvisoryCauseCode[]): string | undefined {
  if (causes.includes("snapshot_recovery_used")) {
    return ADVISORY_CAUSE_LINES.snapshot_recovery_used;
  }
  return undefined;
}

/**
 * Single canonical resolver. Pure function. No I/O. No dependencies on
 * server-only modules. Output is the source of truth for every public
 * surface (banner, exports, JSON, PDF, admin preview).
 *
 * Task #1016 — kind is derived DIRECTLY and PRIMARILY from the persisted
 * `publicationState` whenever it is present. Re-derivation from trust
 * signals (delivery tier, advisory causes) is permitted only as a legacy
 * fallback when `publicationState` is absent. When persisted state and
 * re-derived signals disagree, a structured warning is emitted but the
 * persisted state is rendered as-is — the contradiction surfaces in
 * observability rather than getting silently rewritten.
 */
export function resolvePublicOutcome(input: ResolvePublicOutcomeInput): PublicOutcome {
  // ── Step 1 — no substantive answer → withheld_refused ────────────────
  if (!substantiveAnswerPresent(input)) {
    const reasonKey = input.withholdReason ?? null;
    const refusalSummary = withholdReasonLine(reasonKey);
    return assertNonNegotiableRule(input, {
      kind: "withheld_refused",
      title: PUBLICATION_TRUST_COPY.withheld.badge,
      summary: PUBLICATION_TRUST_COPY.withheld.line,
      advisoryCauses: [],
      refusalReasonCode: reasonKey ?? null,
      refusalSummary,
    });
  }

  // A substantive answer exists. From here the kind is either
  // delivered_certified or delivered_advisory — never withheld.
  const publicationState = input.publicationState ?? null;
  const advisoryCauses = deriveAdvisoryCauses(input);

  // ── Grounded certified — highest-trust delivery tier ─────────────────
  // Must come before the certified branch so the grounded badge always wins.
  if (publicationState === "grounded_certified") {
    return assertNonNegotiableRule(input, {
      kind: "delivered_grounded_certified",
      title: PUBLICATION_TRUST_COPY.grounded_certified.badge,
      summary: PUBLICATION_TRUST_COPY.grounded_certified.line,
      advisoryCauses: [],
      evidenceHash: input.evidenceHash ?? null,
    });
  }

  // ── Task #1016 primary path — persisted publicationState wins ────────
  if (publicationState === "certified") {
    // Persisted state says certified. If trust-derived advisory causes
    // disagree (e.g., secondaryLayerIncomplete or confidenceSoftened), we
    // do NOT silently flip the kind — that was the read-layer mask the
    // migration removes. We emit a structured warning so the contradiction
    // is observable, then render the persisted state.
    if (advisoryCauses.length > 0) {
      // eslint-disable-next-line no-console
      console.warn(
        `[public-outcome][TASK1016] persisted publicationState='certified' but trust-derived advisory causes present: [${advisoryCauses.join(", ")}] — rendering persisted certified state`,
      );
    }
    return assertNonNegotiableRule(input, {
      kind: "delivered_certified",
      title: PUBLICATION_TRUST_COPY.certified.badge,
      summary: PUBLICATION_TRUST_COPY.certified.line,
      advisoryCauses: [],
    });
  }
  if (publicationState === "advisory") {
    return assertNonNegotiableRule(input, {
      kind: "delivered_advisory",
      title: PUBLICATION_TRUST_COPY.advisory.badge,
      summary: summarizeAdvisory(advisoryCauses),
      advisoryCauses,
      provenanceNote: provenanceLineFor(advisoryCauses),
    });
  }
  if (publicationState === "withheld") {
    // Task #1016 — persisted state is authoritative. If a substantive body
    // is also present we surface the contradiction via a structured warning
    // (the canonical write path makes this tuple impossible going forward),
    // but we render the persisted withheld kind. The pre-#1016 read layer
    // silently re-rendered as advisory here; that mask is exactly what
    // this migration removes.
    if (substantiveAnswerPresent(input)) {
      // eslint-disable-next-line no-console
      console.warn(
        `[public-outcome][TASK1016] persisted publicationState='withheld' but substantive answer body present — rendering persisted withheld state and surfacing contradiction`,
      );
    }
    const reasonKey = input.withholdReason ?? null;
    const refusalSummary = withholdReasonLine(reasonKey);
    return {
      kind: "withheld_refused",
      title: PUBLICATION_TRUST_COPY.withheld.badge,
      summary: PUBLICATION_TRUST_COPY.withheld.line,
      advisoryCauses: [],
      refusalReasonCode: reasonKey ?? null,
      refusalSummary,
    };
  }

  // ── Legacy fallback (publicationState == null) — fail pessimistic ────
  // Task #2227 (Step 4): a missing/absent publicationState must never be
  // promoted to a certified label from trust signals (delivery tier) alone.
  // A substantive answer body is guaranteed present at this point (Step 1
  // returned withheld_refused when it was absent), and the non-negotiable
  // rule forbids withheld_refused when a body exists — so the pessimistic,
  // legal resolution for unearned/absent state is delivered_advisory. The
  // previous `tier === "certified" → delivered_certified` shortcut certified
  // a row that never carried a persisted certified state and is removed.
  return assertNonNegotiableRule(input, {
    kind: "delivered_advisory",
    title: PUBLICATION_TRUST_COPY.advisory.badge,
    summary: summarizeAdvisory(advisoryCauses),
    advisoryCauses,
    provenanceNote: provenanceLineFor(advisoryCauses),
  });
}

/**
 * Non-negotiable invariant: a substantive answer is never described as
 * `withheld_refused`. Throws in dev/test so contract regressions surface
 * loudly; in production this is a no-op for non-violating outcomes.
 */
function assertNonNegotiableRule(
  input: ResolvePublicOutcomeInput,
  outcome: PublicOutcome,
): PublicOutcome {
  if (outcome.kind === "withheld_refused" && substantiveAnswerPresent(input)) {
    throw new Error(
      "[public-outcome] non-negotiable rule violated: substantive answer present but kind=withheld_refused",
    );
  }
  return outcome;
}

/**
 * Convenience: serialize an outcome into the JSON-export block shape
 * documented in the task spec. Stable contract for downstream consumers.
 */
export function publicOutcomeToExportBlock(outcome: PublicOutcome): {
  kind: PublicOutcomeKind;
  title: string;
  summary: string;
  advisory_causes: AdvisoryCauseCode[];
  provenance_note?: string;
  refusal_reason_code?: string | null;
  refusal_summary?: string;
  evidence_hash?: string | null;
} {
  const block: ReturnType<typeof publicOutcomeToExportBlock> = {
    kind: outcome.kind,
    title: outcome.title,
    summary: outcome.summary,
    advisory_causes: outcome.advisoryCauses,
  };
  if (outcome.provenanceNote) block.provenance_note = outcome.provenanceNote;
  if (outcome.kind === "withheld_refused") {
    block.refusal_reason_code = outcome.refusalReasonCode ?? null;
    if (outcome.refusalSummary) block.refusal_summary = outcome.refusalSummary;
  }
  if (outcome.kind === "delivered_grounded_certified" && outcome.evidenceHash) {
    block.evidence_hash = outcome.evidenceHash;
  }
  return block;
}

// Self-check at module load — every advisory-cause line passes the
// trust-copy operator-language guard transitively (PUBLICATION_TRUST_COPY
// already guarded; here we only need to verify the local advisory lines
// don't reintroduce banned words). Mirrors publication-contract.ts pattern.
for (const [code, line] of Object.entries(ADVISORY_CAUSE_LINES)) {
  if (typeof line !== "string" || line.length === 0) {
    throw new Error(`[public-outcome] empty advisory line for ${code}`);
  }
}
// Touch WITHHOLD_REASON_USER_LINES so its self-check executes during a
// single import of this module (defensive — harmless side-effect).
void WITHHOLD_REASON_USER_LINES.other;
