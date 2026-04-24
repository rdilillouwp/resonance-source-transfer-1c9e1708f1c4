// terminal-writer-uniqueness-allow-file: Task #1058 — derive-public-outcome
// is a pure projector (read-side); it constructs `publicOutcome` view shapes
// from already-persisted terminal truth. It does NOT write terminal columns.
// Task #992 — server-side helper that maps a session + its already-resolved
// view fields into the canonical `resolvePublicOutcome` input shape.
//
// Centralized so /view, certificate endpoints, and any future surface that
// projects a session into the public outcome share one mapping. Pure: no
// I/O, no DB calls.

import type { Session } from "@shared/schema";
import type { TerminalAssessment } from "@shared/delivery-tier";
import {
  resolvePublicOutcome,
  type PublicOutcome,
  type ResolvePublicOutcomeInput,
} from "@shared/public-outcome";
import type { PublicationState } from "@shared/publication-contract";
import { readBestDecisionPayloadFromUnknown, recoverFromSnapshot } from "@shared/best-decision-payload";

export interface DerivePublicOutcomeArgs {
  session: Session;
  /** Already-resolved canonical assessment for this view. */
  terminalAssessment: TerminalAssessment | null;
  /** The body the user is about to see. */
  finalAnswerBody: string | null;
  /** The resolver's chosen source label. */
  finalPublicAnswerSource: string | null;
  /** Snapshot-first publication state already projected for this view. */
  publicationState: PublicationState | string | null;
}

/**
 * Normalize a body for the literal text-match comparison below.
 * Whitespace-collapse + case-fold so cosmetic re-flowing doesn't defeat
 * the match while still requiring that the snapshot's verbatim
 * conclusion be present in the final body.
 */
function normalizeForMatch(s: string): string {
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Provenance inference (Task #992 — tightened per code review).
 *
 * The snapshot is treated as MATERIALLY USED only when ALL of the
 * following hold:
 *   (1) A recoverable bestDecisionPayload exists.
 *   (2) The resolver landed on a synthesis-derived source label.
 *   (3) The snapshot's verbatim conclusion text is present inside the
 *       final answer body the user is about to see. (Literal match —
 *       no paraphrasing tolerated; mirrors the literal-preservation
 *       contract enforced by `recoverFromSnapshot` itself.)
 *
 * This last clause is the explicit material-recovery evidence the
 * provenance line requires. Without it we would be inferring "snapshot
 * mattered" from heuristics alone, which the task spec forbids — a
 * snapshot may be present and even cosmetically inspected without ever
 * having driven the published body.
 *
 * The body is treated as WOULD-HAVE-BEEN-ABSENT only when (a) the
 * snapshot was materially used by the rule above AND (b) the run did
 * not land on a fully-certified terminal state. The combination is what
 * the task spec calls "outcome-changing" — both halves must hold.
 */
function inferSnapshotProvenance(args: DerivePublicOutcomeArgs): {
  bestDecisionPayloadUsed: boolean;
  finalAnswerWouldBeAbsentWithoutPayload: boolean;
} {
  const ai = (args.session.adaptiveIntelligence as Record<string, unknown> | null) || {};
  const payload = readBestDecisionPayloadFromUnknown(ai.bestDecisionPayload);
  const recovery = recoverFromSnapshot(payload);
  if (!recovery.recoverable || !recovery.answer || !args.finalAnswerBody) {
    return { bestDecisionPayloadUsed: false, finalAnswerWouldBeAbsentWithoutPayload: false };
  }

  const sourceIndicatesSynthesis =
    args.finalPublicAnswerSource === "synthesized_output" ||
    args.finalPublicAnswerSource === "canonical_synthesized_output";
  if (!sourceIndicatesSynthesis) {
    return { bestDecisionPayloadUsed: false, finalAnswerWouldBeAbsentWithoutPayload: false };
  }

  // Explicit material evidence: the snapshot's literal conclusion must
  // appear inside the final body. If it doesn't, the snapshot did not
  // drive the published answer regardless of what other signals say.
  const haystack = normalizeForMatch(args.finalAnswerBody);
  const needle = normalizeForMatch(recovery.answer);
  if (needle.length === 0 || !haystack.includes(needle)) {
    return { bestDecisionPayloadUsed: false, finalAnswerWouldBeAbsentWithoutPayload: false };
  }

  // Snapshot was materially used. Was the run also non-fully-certified?
  // Both halves required for "would-be-absent without it".
  const finalStatus = (args.session.finalStatus as string | null) ?? null;
  const tier = args.terminalAssessment?.delivery_tier;
  const wouldBeAbsent =
    args.publicationState === "advisory" ||
    finalStatus === "degraded" ||
    tier === "advisory";

  return {
    bestDecisionPayloadUsed: true,
    finalAnswerWouldBeAbsentWithoutPayload: wouldBeAbsent,
  };
}

/** Build the canonical PublicOutcome for a session view. */
export function derivePublicOutcomeForSession(
  args: DerivePublicOutcomeArgs,
): PublicOutcome {
  const provenance = inferSnapshotProvenance(args);
  const input: ResolvePublicOutcomeInput = {
    terminalAssessment: args.terminalAssessment,
    publicationState: args.publicationState,
    withholdReason:
      (args.session as { withholdReason?: string | null }).withholdReason ?? null,
    finalAnswerBody: args.finalAnswerBody,
    finalPublicAnswerSource: args.finalPublicAnswerSource,
    bestDecisionPayloadUsed: provenance.bestDecisionPayloadUsed,
    finalAnswerWouldBeAbsentWithoutPayload:
      provenance.finalAnswerWouldBeAbsentWithoutPayload,
    secondaryLayerIncomplete:
      (args.terminalAssessment?.non_answer_critical_failures.length ?? 0) > 0,
  };
  return resolvePublicOutcome(input);
}

/**
 * Withhold-only convenience used by the 403 branch, where the route does
 * not have a resolved terminalAssessment in scope.
 */
export function deriveWithheldOutcomeForSession(
  session: Session,
  withholdReason: string | null,
): PublicOutcome {
  return resolvePublicOutcome({
    terminalAssessment: {
      delivery_tier: "withheld",
      usable_answer_exists: false,
      certification_passed: false,
      answer_critical_failures: [],
      non_answer_critical_failures: [],
      blocking_failures: [],
    },
    publicationState: "withheld",
    withholdReason: withholdReason ?? (session as { withholdReason?: string | null }).withholdReason ?? null,
    finalAnswerBody: null,
    finalPublicAnswerSource: "withhold_message",
  });
}
