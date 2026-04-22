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
 * Inference rule for `bestDecisionPayloadUsed` and
 * `finalAnswerWouldBeAbsentWithoutPayload`. We do NOT have an explicit
 * persisted "snapshot was the source" flag; instead we apply the
 * task-spec definition:
 *
 *   - The snapshot was MATERIALLY USED iff a recoverable bestDecisionPayload
 *     exists AND the resolver landed on a synthesis-derived source label.
 *   - The body WOULD HAVE BEEN ABSENT iff the publication gate did not
 *     fully certify (advisory / degraded final_status).
 *
 * This mirrors the conservative "show provenance only when it materially
 * mattered" rule from the task spec.
 */
function inferSnapshotProvenance(args: DerivePublicOutcomeArgs): {
  bestDecisionPayloadUsed: boolean;
  finalAnswerWouldBeAbsentWithoutPayload: boolean;
} {
  const ai = (args.session.adaptiveIntelligence as Record<string, unknown> | null) || {};
  const payload = readBestDecisionPayloadFromUnknown(ai.bestDecisionPayload);
  const recovery = recoverFromSnapshot(payload);
  if (!recovery.recoverable) {
    return { bestDecisionPayloadUsed: false, finalAnswerWouldBeAbsentWithoutPayload: false };
  }

  const sourceIndicatesSynthesis =
    args.finalPublicAnswerSource === "synthesized_output" ||
    args.finalPublicAnswerSource === "canonical_synthesized_output";

  // The snapshot is "materially used" when the body the user sees came
  // from a synthesis-derived source AND a recoverable payload exists.
  const used = sourceIndicatesSynthesis;

  // The body would have been absent iff the run did not land on a fully
  // certified terminal state — i.e. publication state is advisory / not
  // certified, or terminal tier is PROVISIONAL/FAILED.
  const finalStatus = (args.session.finalStatus as string | null) ?? null;
  const tier = args.terminalAssessment?.delivery_tier;
  const wouldBeAbsent =
    used && (
      args.publicationState === "advisory" ||
      finalStatus === "degraded" ||
      tier === "PROVISIONAL"
    );

  return {
    bestDecisionPayloadUsed: used,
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
      delivery_tier: "FAILED",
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
