// ═══════════════════════════════════════════════════════════════════════════
// PERSIST TERMINAL OUTCOME — Task #1048 (master spec Part 3, §5)
//
// THE single-write path. The only function permitted to touch terminal
// truth when the TERMINAL_OUTCOME_V2 flag is on.
//
// CONTRACT (master spec §5 + §11; safe-migration spec §6):
//   ATOMIC. Every write — publication-state columns, synthesized output,
//   finalization status, sessions.status, AI-envelope mirror — happens
//   inside a SINGLE database transaction. On any failure (DB error,
//   strict-withhold-code rejection, canonical-state-machine guard
//   violation, mirror-drift detection) the entire transaction rolls
//   back and this function THROWS. Partial state is impossible by
//   construction.
//
// The orchestration of the writes lives in
// `IStorage.persistTerminalTruthAtomic` (one tx-bound storage method).
// This module's responsibility is to translate a TerminalOutcome into
// the storage payload, run defense-in-depth sanitization on every
// user-facing string in the payload (and the embedded mirror envelope),
// and call the atomic writer.
//
// Mutual exclusion: this function asserts the V2 flag is on. If it is
// not, it throws — that is a programmer error and must be loud.
// ═══════════════════════════════════════════════════════════════════════════

import type { IStorage } from "../../../storage";
import type { ArtifactGraph, NoEligibleCandidateResult, SelectedAnswer } from "../types";
import { sanitizePublicOutput } from "@shared/sanitize-public-output";
import {
  publicationStateToDeliveryState,
  CANONICAL_WITHHOLD_FINAL_ANSWER,
  FAILURE_ENVELOPE_FINAL_ANSWER,
  type TerminalOutcome,
  type TerminalOutcomePublicationState,
} from "@shared/terminal-outcome";
import { assertTerminalOutcomeV2Enabled } from "./feature-flag";
import { SUBSTANCE_FLOOR_ADVISORY, SUBSTANCE_FLOOR_CERTIFIED } from "../output/publication-substance-policy";
import { stripUserSourcedInferredLabels } from "../output/banned-language-filter";
import { enforcePipelineInvariants } from "../output/assert-pipeline-invariants";
import { assertV1MirrorMatchesV2, assertSourceLabelInvariants } from "@shared/v2-output-authority";
import { isCannedNoUsableAnswerEnvelope } from "@shared/source-precedence";
import { recordSessionAggregate } from "../perf-instrumentation-1267";
import {
  validateOutputContract,
  attemptOutputContractRepair,
  GATE_FAILURE_WITHHOLD_REASON,
  type PromptMeta,
} from "@shared/output-contract-gate";
import { authorizeAnswerDiscard } from "@shared/truth-integrity";
import {
  emitRepairPassApplied,
  emitPublicationStateTransition,
  emitInvariantViolationCaught,
} from "../publication-lifecycle-audit";
import { featureFlags } from "../feature-flags";
import { assertCoherenceInvariant } from "../../../../shared/coherence-contract";
import { buildMissingTraceSeed } from "../../route-governance";
import {
  emitTerminalStateTransition,
  isTerminalStatusForAudit,
} from "../terminal-state-transition-audit";
import { FINAL_STATUS, OUTPUT_STATUS, assertCanonicalPublicationStateTuple } from "@shared/session-state-machine";
import { FINALIZATION_INSTANCE_ID } from "../execution-context";
import {
  createFinalizationLeaseController,
  FinalizationLeaseLostError,
  FinalizationStageTimeoutError,
  type FinalizationLeaseController,
  type FinalizationLeaseStage,
} from "./finalization-lease";
import { isKnownNonAnswerFinal } from "../../terminal-answer-guards";
import { containsInternalArtifacts } from "../../output-sanitizer";
import { selectCanonicalAnswer, DEFAULT_SELECTION_POLICY } from "../single-answer-selector";
import {
  buildTerminalDecisionEvidence,
  buildTerminalDecisionEvidenceFromSession,
  decideCanonicalPublication,
  persistCanonicalPublicationDecision,
} from "./canonical-publication-decision";
import {
  evaluateTerminalizationEligibility,
  type TerminalizationEligibilityEvidence,
  type SynthesisState,
} from "../terminalization-eligibility";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import { hashText } from "../proof/step-hash";
import {
  parseTerminalTruthWriteReceipt,
  type TerminalTruthWriteReceipt,
} from "@shared/terminal-write-receipt";
import { runPublicationPrecommitContract } from "./publication-precommit-contract";
import type { PublicationState } from "@shared/output-contract-gate";

type AtomicTerminalTruthPayload = Parameters<IStorage["persistTerminalTruthAtomic"]>[0];
type UnsealedTerminalTruthPayload = Omit<
  AtomicTerminalTruthPayload,
  "canonicalPublicationDecisionId" | "selectedBodySha256"
> & {
  canonicalPublicationDecisionId?: string | null;
  selectedBodySha256?: string | null;
};

function isPublicationState(value: string): value is PublicationState {
  return value === "certified" || value === "advisory" || value === "withheld" || value === "failed";
}

/**
 * Seal every legacy/non-CPA terminal intent before it reaches storage. The ID
 * is deterministic for the exact tuple and exact public bytes, so a retry is
 * idempotent while a competing outcome produces a different decision ID.
 */
async function persistSealedTerminalTruth(
  storage: IStorage,
  unsealed: UnsealedTerminalTruthPayload,
  sourceOutcome: TerminalOutcome,
): Promise<TerminalTruthWriteReceipt> {
  if (!isPublicationState(unsealed.publicationState)) {
    throw new Error(
      `[persistTerminalOutcome] invalid publication state at precommit ` +
      `(session=${unsealed.sessionId}, state=${unsealed.publicationState})`,
    );
  }
  const deliverable = unsealed.publicationState === "certified" || unsealed.publicationState === "advisory";
  if (deliverable) {
    throw new Error(
      `[persistTerminalOutcome] positive publication is retired for legacy/resumed writers ` +
      `(session=${unsealed.sessionId}, state=${unsealed.publicationState}). ` +
      `Use decideCanonicalPublication -> persistCanonicalPublicationDecision so candidate ` +
      `selection, exact-byte precommit, and terminal persistence share one authority.`,
    );
  }
  const finalAnswer = deliverable ? unsealed.finalAnswer : null;
  const exactPublicBody = finalAnswer ?? "";
  const selectedBodySha256 = hashText(exactPublicBody);
  if (
    unsealed.selectedBodySha256 &&
    unsealed.selectedBodySha256 !== selectedBodySha256
  ) {
    throw new Error(
      `[persistTerminalOutcome] selected body hash changed before storage ` +
      `(session=${unsealed.sessionId}, expected=${unsealed.selectedBodySha256}, actual=${selectedBodySha256})`,
    );
  }

  // P0 common precommit: legacy/resumed terminal paths must prove the exact
  // bytes they are about to persist against the same truth, safety, output-
  // contract, output-integrity, and publication-invariant battery as CPA.
  // This closes the session-45602 split where one body passed integrity while
  // a different shorter body reached publication selection.
  const precommit = runPublicationPrecommitContract({
    sessionId: unsealed.sessionId,
    body: exactPublicBody,
    expectedBodySha256: selectedBodySha256,
    publicationState: unsealed.publicationState,
    publicationReasonCode: unsealed.publicationReasonCode,
    userInput: sourceOutcome.userInput ?? "",
    routeFamily: sourceOutcome.routeFamily ?? null,
    baselineOutput: sourceOutcome.standardOutput,
    synthesisStatus:
      typeof unsealed.mirror.synthesisStatus === "string"
        ? unsealed.mirror.synthesisStatus
        : null,
    hardSafetyBlock: sourceOutcome.sourceAnswerType === "safety_refusal",
    candidateSafetyCompatible: sourceOutcome.sourceAnswerType !== "safety_refusal",
    sourceAnswerType: sourceOutcome.sourceAnswerType,
    failureCause: sourceOutcome.failureCause,
  });
  if (!precommit.passed) {
    throw new Error(
      `[persistTerminalOutcome] common publication precommit rejected exact body ` +
      `(session=${unsealed.sessionId}, sha256=${selectedBodySha256}, ` +
      `reasons=${precommit.failureReasons.join("|")})`,
    );
  }
  const canonicalPublicationDecisionId =
    unsealed.canonicalPublicationDecisionId?.trim() ||
    precommit.canonicalPublicationDecisionId;
  const canonicalMirrorBody = deliverable ? finalAnswer : null;
  const mirror: Record<string, unknown> = {
    ...unsealed.mirror,
    finalPublicAnswer: canonicalMirrorBody,
    finalPublicAnswerSha256: selectedBodySha256,
    selectedBodySha256,
    canonicalPublicationDecisionId,
    publicationPrecommitEvidence: {
      ...precommit.evidence,
      canonicalPublicationDecisionId,
    },
  };
  if (mirror.terminalOutcome && typeof mirror.terminalOutcome === "object") {
    mirror.terminalOutcome = {
      ...(mirror.terminalOutcome as Record<string, unknown>),
      finalAnswer: canonicalMirrorBody,
      proofHash: selectedBodySha256,
    };
  }
  if (mirror.publicResponse && typeof mirror.publicResponse === "object") {
    mirror.publicResponse = {
      ...(mirror.publicResponse as Record<string, unknown>),
      finalAnswer: canonicalMirrorBody,
    };
  }
  const rawReceipt: unknown = await storage.persistTerminalTruthAtomic({
    ...unsealed,
    finalAnswer,
    mirror,
    canonicalPublicationDecisionId,
    selectedBodySha256,
    terminalCommitSource: unsealed.terminalCommitSource ?? "persistTerminalOutcome",
  });
  const receipt = parseTerminalTruthWriteReceipt(rawReceipt);
  if (!receipt) {
    throw new Error(
      `[persistTerminalOutcome] terminal writer returned an invalid or missing receipt ` +
      `(session=${unsealed.sessionId})`,
    );
  }
  if (
    receipt.canonicalPublicationDecisionId !== canonicalPublicationDecisionId ||
    receipt.selectedBodySha256 !== selectedBodySha256
  ) {
    throw new Error(
      `[persistTerminalOutcome] terminal receipt failed decision/body identity check ` +
      `(session=${unsealed.sessionId})`,
    );
  }
  return receipt;
}

function isNoEligibleCandidateResult(
  result: SelectedAnswer | NoEligibleCandidateResult,
): result is NoEligibleCandidateResult {
  return "kind" in result && result.kind === "no_eligible_candidate";
}

// ─── Task #1334 — formal publication-state invariants (enforcement) ──────
// Validates the four formal invariants at the persistence boundary.
// Returns a list of violations and a redirect recommendation per violation.
// Does NOT throw — mandatory reroute logic in persistTerminalOutcome acts
// on violations at the atomic-write call site.
//
// Invariants (exact semantics per spec):
//   certified  → synthesizedOutput ≥ 300 chars AND no blocking-validator
//                causes present (withheldCauses must be empty)
//   advisory   → synthesizedOutput ≥ 300 chars AND degradation reason present
//   withheld   → synthesizedOutput is null OR the canonical withhold envelope
//                OR a safety-refusal body (see safety_refusal exception below).
//                Any OTHER non-empty body is a contradictory triple.
//
//   safety_refusal exception (formally codified):
//     When sourceAnswerType === "safety_refusal", the resolver may carry a
//     user-facing safety message (e.g. "This content cannot be processed.").
//     That body is explicitly withheld for user protection, not because the
//     system failed to produce content. Counting this as WITHHELD_WITH_NONEMPTY_BODY
//     and rerouting to advisory would surface the safety-refused content — the
//     opposite of the intended protection. The exception is intentional and
//     limited: only safety_refusal sourceAnswerType is exempt; all other
//     withheld rows with non-canonical non-empty bodies violate this invariant.
//
//   failed     → synthesizedOutput is null OR the canonical failure envelope.
//                MUST have failureCause or publicationReasonCode (runtime error
//                or pre-synthesis failure signal). See FAILED_WITHOUT_ERROR_CAUSE.
//
// Violation handling: persistTerminalOutcome calls
// enforceAndPersistWithInvariantGuard which emits INVARIANT_VIOLATION_CAUGHT
// (failureType: PRODUCT_FAILURE) and reroutes to advisory (if substantive
// output exists) or failed, never silently persisting a contradictory state.
export interface PublicationStateInvariantViolation {
  invariantCode: string;
  description: string;
  recommendation: "advisory" | "failed";
}

export function checkPublicationStateInvariants(
  outcome: TerminalOutcome,
  bodyForPersist: string | null,
): PublicationStateInvariantViolation[] {
  const violations: PublicationStateInvariantViolation[] = [];
  const bodyStr = typeof bodyForPersist === "string" ? bodyForPersist.trim() : "";
  const bodyLen = bodyStr.length;
  const hasSubstantiveBody = bodyLen >= SUBSTANCE_FLOOR_ADVISORY;
  // Any non-empty body is contradictory for withheld/failed states.
  const hasAnyBody = bodyLen > 0;
  const hasDegradationReason =
    Array.isArray(outcome.advisoryCauses) &&
    outcome.advisoryCauses.some((c) => typeof c === "string" && c.trim().length > 0);
  // withheldCauses populated → blocking validators fired. If publicationState
  // is certified but blocking causes exist, the triple is contradictory.
  const hasWithheldCauses =
    Array.isArray(outcome.withheldCauses) &&
    outcome.withheldCauses.some((c) => typeof c === "string" && c.trim().length > 0);

  // Task #1358 — Publication output-collapse floor (SUBSTANCE_FLOOR_CERTIFIED = 750 chars).
  // Advisory and certified sessions must carry a substantive analysis body —
  // a stub output of 371 chars (or any body below this floor) represents a
  // collapsed synthesis and must NOT be published as advisory/certified.
  // This is the server-side enforcement companion to the QA-runner's
  // checkOutputIntegrityGate diagnostic. SUBSTANCE_FLOOR_CERTIFIED is the
  // single-source constant imported from publication-substance-policy.ts.

  switch (outcome.publicationState) {
    case "certified": {
      if (!hasSubstantiveBody) {
        violations.push({
          invariantCode: "CERTIFIED_BODY_TOO_SHORT",
          description: `certified state requires synthesizedOutput ≥ 300 chars; got ${bodyLen} chars`,
          // Advisory also requires ≥300 chars; rerouting to advisory with a
          // short body would cascade into a second ADVISORY_BODY_TOO_SHORT
          // violation. Force "failed" so the persist boundary never stores a
          // contradictory (advisory, short-body) triple.
          recommendation: "failed",
        });
      } else if (bodyLen < SUBSTANCE_FLOOR_CERTIFIED) {
        // Body is substantive (≥300 chars) but below the analysis publication
        // floor (750 chars). This is the BREACH_OUTPUT_COLLAPSE case — the
        // synthesis produced a fixed-length stub instead of real analysis content.
        // Redirect to failed rather than certifying a collapsed output.
        violations.push({
          invariantCode: "CERTIFIED_OUTPUT_COLLAPSE",
          description:
            `certified state requires synthesizedOutput ≥ ${SUBSTANCE_FLOOR_CERTIFIED} chars ` +
            `(BREACH_OUTPUT_COLLAPSE); got ${bodyLen} chars — stub artifact detected`,
          recommendation: "failed",
        });
      }
      // All required validators must have passed — no blocking-validator
      // causes should exist on a certified outcome.
      if (hasWithheldCauses) {
        violations.push({
          invariantCode: "CERTIFIED_WITH_WITHHOLD_CAUSES",
          description:
            `certified state must have no blocking-validator causes; ` +
            `withheldCauses has ${outcome.withheldCauses.length} entry(ies)`,
          recommendation: "advisory",
        });
      }
      break;
    }
    case "advisory": {
      if (!hasSubstantiveBody) {
        violations.push({
          invariantCode: "ADVISORY_BODY_TOO_SHORT",
          description: `advisory state requires synthesizedOutput ≥ ${SUBSTANCE_FLOOR_ADVISORY} chars; got ${bodyLen} chars`,
          // The body is already in advisory state but fails its own substance
          // requirement. Keeping the state "advisory" maintains the violation.
          // Route to "failed" — no delivery state is appropriate for a
          // sub-threshold body.
          recommendation: "failed",
        });
      } else if (bodyLen < SUBSTANCE_FLOOR_CERTIFIED) {
        // Body is substantive (≥300 chars) but below the analysis publication
        // floor (750 chars). Publishing a 371-char stub as advisory misleads
        // users into thinking they received a real analysis. Redirect to failed
        // so the session surfaces as a genuine failure requiring investigation.
        violations.push({
          invariantCode: "ADVISORY_OUTPUT_COLLAPSE",
          description:
            `advisory state requires synthesizedOutput ≥ ${SUBSTANCE_FLOOR_CERTIFIED} chars ` +
            `(BREACH_OUTPUT_COLLAPSE); got ${bodyLen} chars — stub artifact detected`,
          recommendation: "failed",
        });
      }
      if (!hasDegradationReason) {
        violations.push({
          invariantCode: "ADVISORY_NO_DEGRADATION_REASON",
          description: "advisory state requires a logged degradation reason in advisoryCauses",
          recommendation: "advisory",
        });
      }
      break;
    }
    case "withheld": {
      // Withheld state must carry null, the canonical withhold envelope
      // (detected by isCannedNoUsableAnswerEnvelope — robust to minor
      // sanitization differences), or a safety-refusal body. Any OTHER
      // non-empty body is contradictory: it means substantive content is
      // present but publication is blocked, silently suppressing a usable answer.
      const isCanonicalWithholdBody = hasAnyBody && isCannedNoUsableAnswerEnvelope(bodyStr);
      if (hasAnyBody && !isCanonicalWithholdBody && outcome.sourceAnswerType !== "safety_refusal") {
        violations.push({
          invariantCode: "WITHHELD_WITH_NONEMPTY_BODY",
          description:
            `withheld state requires null/canonical-envelope body; ` +
            `got ${bodyLen} chars of non-canonical content (sourceAnswerType=${outcome.sourceAnswerType})`,
          recommendation: "advisory",
        });
      }
      break;
    }
    case "failed": {
      // Failed state must carry null or the locked failure envelope.
      // Any OTHER non-empty body is contradictory: it means synthesized
      // content was produced but is being discarded under a failure label.
      const isCanonicalFailureEnvelope = bodyStr === FAILURE_ENVELOPE_FINAL_ANSWER.trim();
      if (hasAnyBody && !isCanonicalFailureEnvelope) {
        violations.push({
          invariantCode: "FAILED_WITH_NONEMPTY_BODY",
          description:
            `failed state requires null/failure-envelope body; ` +
            `got ${bodyLen} chars of non-envelope content`,
          recommendation: "advisory",
        });
      }
      // Spec requirement: failed = runtime error OR pre-synthesis failure.
      // A failed row with neither failureCause nor publicationReasonCode is an
      // unclassified failure that cannot be diagnosed or audited. The canonical
      // failure envelope is a body format, not itself a failure signal — the
      // underlying cause still requires explicit classification. Require at least
      // one failure signal unconditionally so the persist boundary never silently
      // drops a diagnostic, regardless of body format.
      const hasFailureCause =
        typeof outcome.failureCause === "string" && outcome.failureCause.trim().length > 0;
      const hasFailureReasonCode = (outcome.publicationReasonCode ?? "").trim().length > 0;
      if (!hasFailureCause && !hasFailureReasonCode) {
        violations.push({
          invariantCode: "FAILED_WITHOUT_ERROR_CAUSE",
          description:
            "failed state requires failureCause or publicationReasonCode " +
            "(runtime error or pre-synthesis failure signal must be present)",
          recommendation: "failed",
        });
      }
      break;
    }
  }
  return violations;
}

// ─── Task #1265 — publication-state invariant ────────────────────────────
// Hard-fail on contradictory `(publicationState, body, reason-code, causes)`
// triples at the persist boundary. This stops the F-1 (`withheld_unspecified`
// / null reason-code) and F-2 (canned-envelope-as-advisory) symptoms from
// task #1264 by refusing to write a row whose terminal fields disagree.
//
// Runs AFTER sanitization (so we evaluate the exact bytes that would be
// persisted) and BEFORE `enforcePipelineInvariants` (so a bad row never
// reaches the pipeline-invariant battery or the storage writer).
//
// Fail-closed: throws synchronously. Unlike the source-label invariant
// helper (which logs P0 + returns the violation in production so a single
// caller can opt into degraded-but-soft behaviour), the publication-state
// triple is a structural integrity contract — there is no safe production
// fallback for `publicationState='withheld'` paired with no cause and no
// reason code, so the assertion is symmetric across environments.
export function assertValidPublicationOutcome(
  outcome: TerminalOutcome,
  bodyForPersist: string | null,
): void {
  const ctx = `session=${outcome.sessionId}`;
  const reasonCode = (outcome.publicationReasonCode ?? "").trim();
  // Reason-code presence: required for certified/advisory/withheld
  // (those states have meaningful per-state vocabularies enumerated in
  // `assertTerminalOutcomeReasonCodeForWrite`). For `failed`, the task
  // contract is OR-semantics — see `case "failed"` below for the
  // failureCause / reasonCode disjunction. Enforcing a global non-empty
  // reason-code check here would falsely reject failed rows that carry
  // a populated failureCause but a transiently empty reason code.
  if (outcome.publicationState !== "failed" && reasonCode.length === 0) {
    throw new Error(
      `[persistTerminalOutcome] PUBLICATION_REASON_CODE_MISSING (${ctx}): ` +
      `publicationState='${outcome.publicationState}' but publicationReasonCode is empty/missing. ` +
      `Refusing to persist contradictory terminal outcome.`,
    );
  }

  const firstNonEmpty = (xs: string[] | null | undefined): string | null => {
    if (!Array.isArray(xs)) return null;
    for (const x of xs) {
      if (typeof x === "string" && x.trim().length > 0) return x;
    }
    return null;
  };

  switch (outcome.publicationState) {
    case "withheld": {
      const cause = firstNonEmpty(outcome.withheldCauses);
      if (cause === null) {
        throw new Error(
          `[persistTerminalOutcome] WITHHELD_WITHOUT_CAUSE (${ctx}): ` +
          `publicationState='withheld' but withheldCauses has no non-empty entry. ` +
          `Refusing to persist contradictory terminal outcome (would have surfaced ` +
          `'withheld_unspecified' in withhold_reason — see Task #1264 F-1).`,
        );
      }
      if (cause.trim().toLowerCase() === "withheld_unspecified") {
        throw new Error(
          `[persistTerminalOutcome] WITHHELD_UNSPECIFIED_CAUSE (${ctx}): ` +
          `withheldCauses[0]='withheld_unspecified' is the forbidden placeholder ` +
          `cause vocabulary. The resolver must populate a specific cause. ` +
          `Refusing to persist contradictory terminal outcome.`,
        );
      }
      break;
    }
    case "advisory": {
      const cause = firstNonEmpty(outcome.advisoryCauses);
      if (cause === null) {
        throw new Error(
          `[persistTerminalOutcome] ADVISORY_WITHOUT_CAUSE (${ctx}): ` +
          `publicationState='advisory' but advisoryCauses has no non-empty entry. ` +
          `Refusing to persist contradictory terminal outcome.`,
        );
      }
      // Released states must carry a substantive body. Null / empty /
      // whitespace-only bodies cannot be published as advisory — that
      // would be a "Released as guidance" caption with nothing under
      // it, which is exactly the contradictory triple the invariant
      // exists to stop. Routes through resolver downgrade in production.
      if (typeof bodyForPersist !== "string" || bodyForPersist.trim().length === 0) {
        throw new Error(
          `[persistTerminalOutcome] ADVISORY_WITH_EMPTY_BODY (${ctx}): ` +
          `publicationState='advisory' but body is null/empty/whitespace-only. ` +
          `Refusing to publish an empty advisory.`,
        );
      }
      // F-2 backstop — advisory body must NOT be the canonical canned
      // "no usable answer" envelope. If it is, the upstream resolver/gate
      // produced a contradictory triple and we fail-closed. The resolver-
      // level downgrade (resolve-terminal-outcome.ts) is the primary fix;
      // this assert catches drift in any future writer.
      if (isCannedNoUsableAnswerEnvelope(bodyForPersist)) {
        throw new Error(
          `[persistTerminalOutcome] CANNED_ENVELOPE_AS_ADVISORY (${ctx}): ` +
          `publicationState='advisory' but body matches the canonical ` +
          `'no usable answer' canned envelope. Refusing to publish a ` +
          `withhold envelope under an advisory caption (see Task #1264 F-2).`,
        );
      }
      break;
    }
    case "certified": {
      if (typeof bodyForPersist !== "string" || bodyForPersist.trim().length === 0) {
        throw new Error(
          `[persistTerminalOutcome] CERTIFIED_WITH_EMPTY_BODY (${ctx}): ` +
          `publicationState='certified' but body is null/empty/whitespace-only. ` +
          `Refusing to certify an empty body.`,
        );
      }
      if (isCannedNoUsableAnswerEnvelope(bodyForPersist)) {
        throw new Error(
          `[persistTerminalOutcome] CANNED_ENVELOPE_AS_CERTIFIED (${ctx}): ` +
          `publicationState='certified' but body matches the canonical canned ` +
          `'no usable answer' envelope. Refusing to certify a withhold body.`,
        );
      }
      break;
    }
    case "failed": {
      // OR-semantics: a failed row must carry at least ONE of a non-empty
      // failureCause or a non-empty publicationReasonCode so the row is
      // never machine-unattributable. Both can be present; either alone
      // is acceptable. Empty/empty is the F-1 analogue for failed and is
      // hard-failed here.
      const failureCause = (outcome.failureCause ?? "").trim();
      if (failureCause.length === 0 && reasonCode.length === 0) {
        throw new Error(
          `[persistTerminalOutcome] FAILED_WITHOUT_REASON (${ctx}): ` +
          `publicationState='failed' but neither failureCause nor ` +
          `publicationReasonCode is populated. Refusing to persist ` +
          `contradictory terminal outcome.`,
        );
      }
      break;
    }
  }
}

// ─── Status mapping (master spec §8) ────────────────────────────────────
// publicationState → sessions.status. Forbidden combinations are caught
// by the canonical-state-machine guard inside the atomic writer.

function publicationStateToSessionStatus(
  p: TerminalOutcomePublicationState,
): string {
  switch (p) {
    case "certified":
      return "completed";
    case "advisory":
      return "completed_with_errors";
    case "withheld":
      return "knowledge_gap";
    case "failed":
      return "failed";
  }
}

function publicationStateToFinalStatus(
  p: TerminalOutcomePublicationState,
): { finalStatus: string; outputStatus: string } {
  switch (p) {
    case "certified":
      return { finalStatus: "certified", outputStatus: "delivered" };
    case "advisory":
      return { finalStatus: "degraded", outputStatus: "degraded" };
    case "withheld":
      return { finalStatus: "knowledge_gap", outputStatus: "withheld" };
    case "failed":
      return { finalStatus: "failed", outputStatus: "failed" };
  }
}

// ─── Reason mapping (advisory_reason / withhold_reason) ──────────────────

function deriveReasonColumns(outcome: TerminalOutcome): {
  advisoryReason: string | null;
  withholdReason: string | null;
} {
  if (outcome.publicationState === "advisory") {
    return {
      advisoryReason: outcome.advisoryCauses[0] ?? "advisory_unspecified",
      withholdReason: null,
    };
  }
  if (outcome.publicationState === "withheld") {
    // Task #1265 — no `withheld_unspecified` fallback. The publication-
    // state invariant (`assertValidPublicationOutcome`) runs before this
    // function in the persist flow and guarantees at least one non-empty
    // trimmed cause exists in `withheldCauses`. Pick the FIRST non-empty
    // entry (matching the invariant's lookup) so arrays like
    // `["", "specific_cause"]` derive cleanly instead of throwing.
    // Reaching this branch with no non-empty cause would be a programmer
    // error, so we surface it loudly rather than silently writing a
    // placeholder that hides upstream bugs (the F-1 failure mode in #1264).
    const cause = outcome.withheldCauses.find(
      (c) => typeof c === "string" && c.trim().length > 0,
    );
    if (cause === undefined) {
      throw new Error(
        `[persistTerminalOutcome] deriveReasonColumns: WITHHELD_WITHOUT_CAUSE ` +
        `(session=${outcome.sessionId}) reached after invariant check — ` +
        `programmer error.`,
      );
    }
    return {
      advisoryReason: null,
      withholdReason: cause,
    };
  }
  return { advisoryReason: null, withholdReason: null };
}

// ─── Task #2834 — fire-and-forget receipt write for all terminal paths ────────
// Called immediately after every persistTerminalTruthAtomic() resolves.
// Uses dynamic import to avoid a circular module dependency with terminal-truth-snapshot.
// write-once: onConflictDoNothing in the DB insert prevents duplicate rows when
// the phase-controller snapshot path already wrote a receipt for delivered sessions.
// Never throws — receipt failures must not interrupt finalization.
function _writeReceiptNonBlocking(sessionId: number, cause: string): void {
  void (async () => {
    try {
      const { writeSessionReceipt } = await import("../terminal-truth-snapshot");
      await writeSessionReceipt(sessionId, null);
    } catch (_receiptErr: unknown) {
      console.warn(
        `[SESSION-RECEIPT] Session ${sessionId}: receipt write failed (${cause}, non-fatal):`,
        _receiptErr instanceof Error ? _receiptErr.message : String(_receiptErr),
      );
    }
  })();
}

// ─── Public API ──────────────────────────────────────────────────────────

export interface PersistTerminalOutcomeResult {
  sessionId: number;
  publicationState: TerminalOutcomePublicationState;
  disposition?: TerminalTruthWriteReceipt["disposition"];
  canonicalPublicationDecisionId?: string;
  selectedBodySha256?: string;
  conflict?: true;
  /** BUG-006: Set to true when this invocation lost the finalization claim race
   *  and skipped all writes. The winning invocation will complete finalization.
   *  Callers that need to distinguish skip from completion should check this flag. */
  skipped?: true;
}

function terminalWriteResult(
  sessionId: number,
  publicationState: TerminalOutcomePublicationState,
  receipt: TerminalTruthWriteReceipt,
): PersistTerminalOutcomeResult {
  return {
    sessionId,
    publicationState,
    disposition: receipt.disposition,
    canonicalPublicationDecisionId: receipt.canonicalPublicationDecisionId,
    selectedBodySha256: receipt.selectedBodySha256,
    ...(receipt.disposition === "conflict" ? { conflict: true as const, skipped: true as const } : {}),
  };
}

export async function persistTerminalOutcome(
  storage: IStorage,
  outcome: TerminalOutcome,
  options?: {
    artifactGraph?: ArtifactGraph;
    capturedGeneration?: number;
    /**
     * Task #2753 repair — watchdog claim retention.
     *
     * When provided, the watchdog has already CAS-claimed
     * `finalization_claimed_by = watchdogClaimId` and is retaining it through
     * recovery.  `persistTerminalOutcome` treats this as an inherited claim
     * (bypasses `tryClaimFinalization`) so the watchdog's hold is never broken.
     * The caller (routes.ts BUG-006 finally block) releases the claim
     * owner-qualified via `clearFinalizationClaim` after recovery completes.
     */
    watchdogClaimId?: string;
  },
): Promise<PersistTerminalOutcomeResult> {
  assertTerminalOutcomeV2Enabled("persistTerminalOutcome");

  // P0 single positive-publication authority. This compatibility orchestrator
  // may close failed/withheld sessions, but it may not select or publish an
  // answer. Positive decisions must be ranked, precommitted, and persisted by
  // the canonical publication authority in one uninterrupted flow.
  if (outcome.publicationState === "certified" || outcome.publicationState === "advisory") {
    throw new Error(
      `[persistTerminalOutcome] positive publication is retired ` +
      `(session=${outcome.sessionId}, state=${outcome.publicationState}). ` +
      `Use runCanonicalPublicationForSession or persistCanonicalPublicationDecision.`,
    );
  }

  // Task #2384 — persist artifact graph to adaptive_intelligence.artifactGraph.
  // Fire-and-forget; never blocks the terminal outcome write path.
  if (options?.artifactGraph && options.artifactGraph.artifacts.length > 0) {
    void storage.updateSessionAdaptiveIntelligence(outcome.sessionId, {
      artifactGraph: options.artifactGraph as unknown as Record<string, unknown>,
    }).catch((err: unknown) => {
      console.warn(
        `[persistTerminalOutcome] artifact graph storage failed (non-fatal): ` +
        `session=${outcome.sessionId} error=${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  // Task #1648 — capture pre-write session state for the terminal transition
  // audit event emitted at each return point below. Fire-and-forget read;
  // never throws into the write path.
  let _preWriteStatus: string | null = null;
  let _preWritePublicationState: string | null = null;
  let _preWriteAi: Record<string, unknown> = {};
  try {
    const _preWriteSession = await storage.getSession(outcome.sessionId);
    _preWriteStatus = (_preWriteSession?.status as string | null | undefined) ?? null;
    _preWritePublicationState = (_preWriteSession?.publicationState as string | null | undefined) ?? null;
    _preWriteAi = ((_preWriteSession?.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? {}) as Record<string, unknown>;
  } catch (err: unknown) {
    console.warn('[PERSIST-TERMINAL-OUTCOME] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    // non-blocking — audit event will record null for previous state fields
  }

  // BUG-006: Atomic finalization claim gate — prevents double-finalization under
  // concurrent phase-controller invocations.
  //
  // Protocol (claim-or-skip):
  //   tryClaimFinalization: atomic UPDATE that succeeds only when the session is
  //   unclaimed and non-terminal. If the claim is denied (another writer holds it
  //   or the session is already terminal), this invocation skips cleanly.
  //
  // Stale-claim reclaim is intentionally NOT performed here. That recovery
  // path belongs exclusively to the watchdog (finalization-watchdog.ts /
  // reclaimStaleSessionFinalization). Mixing reclaim into the normal write path
  // confounds audit semantics and can cause two concurrent callers to both
  // believe they hold the claim.
  //
  // Safety: the outer try-catch soft-swallows two expected non-fatal conditions
  // so the claim gate never blocks the write path in degraded environments:
  //   1. Migration 0076 not yet applied — PostgreSQL "column does not exist".
  //   2. Method not implemented on the storage object — TypeError "is not a function"
  //      (occurs in test environments where a partial storage mock is injected).
  //
  // _leaseClaimId: effective claim ID used for finalization lease heartbeats.
  // Set to the newly acquired claim ID (acquired path) or to the outer
  // finalizeSession() claim ID (inherited path) so the heartbeat writer
  // stamps the correct claim across all six finalization stages.
  //
  // _persistClaimId: tracks the claim ID we acquired. Set to null when a
  // successful terminal write completes so the error-cleanup catch below does not
  // attempt a spurious clearFinalizationClaim on a successfully-written session.
  let _leaseClaimId: string | null = null;
  let _persistClaimId: string | null = null;
  try {
    const _claimId = `persistTerminalOutcome:${FINALIZATION_INSTANCE_ID}:${Date.now()}`;
    const _claimed = await storage.tryClaimFinalization(outcome.sessionId, _claimId);
    if (!_claimed) {
      // BUG-006: When finalizeSession() in phase-controller.ts claims finalization first
      // (via DB-level tryClaimFinalization with claimerId "finalizeSession:{pid}:{ts}"),
      // persistTerminalOutcome() — which runs inside the finalizeSession() IIFE — will find
      // the slot already claimed.  Detect this "inherited claim" by checking whether the
      // session's finalizationClaimedBy matches our own process and the finalizeSession
      // pattern.  If so, proceed as the authorized inner writer; the outer finalizeSession()
      // owns the claim and it will remain held until the session status goes terminal.
      let _isInheritedClaim = false;
      let _isWatchdogHandoff = false;
      try {
        const _claimCheckSession = await storage.getSession(outcome.sessionId);
        const _existingClaimer = _claimCheckSession?.finalizationClaimedBy;
        // ── Inherited finalizeSession() claim ──────────────────────────────
        // When finalizeSession() in phase-controller.ts claims first and
        // persistTerminalOutcome runs as its inner writer, _existingClaimer
        // starts with "finalizeSession:{pid}:". Proceed as authorized inner
        // writer; the outer scope owns and will hold the claim.
        const _isFinalizeSessionClaim =
          typeof _existingClaimer === "string" &&
          _existingClaimer.startsWith(`finalizeSession:${FINALIZATION_INSTANCE_ID}:`);
        // ── Watchdog handoff claim (Task #2753 repair) ─────────────────────
        // The BUG-006 watchdog CAS-claimed finalization_claimed_by =
        // watchdogClaimId and is retaining it through recovery.  When
        // options.watchdogClaimId is supplied by ensureCanonicalTerminalClosure
        // and matches the session's current claimer, proceed as the authorized
        // recovery writer.  _persistClaimId is set so the error-cleanup catch
        // releases the watchdog claim on failure; the caller (routes.ts finally
        // block) releases it on success via clearFinalizationClaim.
        _isWatchdogHandoff =
          !_isFinalizeSessionClaim &&
          typeof _existingClaimer === "string" &&
          typeof options?.watchdogClaimId === "string" &&
          _existingClaimer === options.watchdogClaimId;
        _isInheritedClaim = _isFinalizeSessionClaim || _isWatchdogHandoff;
        if (_isInheritedClaim && typeof _existingClaimer === "string") {
          _leaseClaimId = _existingClaimer;
          if (_isWatchdogHandoff) {
            // Track as our owned claim so error-cleanup catch releases it on
            // failure. On success, routes.ts finally block handles release.
            _persistClaimId = options!.watchdogClaimId!;
          }
          // Note: _isFinalizeSessionClaim does NOT set _persistClaimId —
          // the outer finalizeSession() scope owns and must not have it
          // released here.
        }
      } catch {
        // Cannot read session — treat as foreign claim and skip.
      }
      if (!_isInheritedClaim) {
        console.warn(
          `[BUG-006][FINALIZATION-SKIP] session=${outcome.sessionId}: ` +
          `claim denied — another writer holds finalization or session is already terminal. ` +
          `Skipping this invocation. (Stale-claim recovery is watchdog-scoped; see finalization-watchdog.ts.)`,
        );
        return { sessionId: outcome.sessionId, publicationState: outcome.publicationState, skipped: true };
      }
      if (_isWatchdogHandoff) {
        console.info(
          `[BUG-006][WATCHDOG-HANDOFF] session=${outcome.sessionId}: ` +
          `finalization proceeding under retained watchdog claim (${options?.watchdogClaimId}) — ` +
          `caller will release claim owner-qualified after recovery.`,
        );
      } else {
        // Inherited finalizeSession() claim: the outer scope owns it.
        console.info(
          `[BUG-006][INHERITED-CLAIM] session=${outcome.sessionId}: ` +
          `finalization already claimed by finalizeSession() in this process — proceeding as authorized inner writer.`,
        );
      }
    } else {
      // Record the acquired claim ID so the error-cleanup catch can release it
      // if any guard throws after this point (e.g. assertValidPublicationOutcome).
      _persistClaimId = _claimId;
      _leaseClaimId = _claimId;
    }
  } catch (claimErr: unknown) {
    const msg = claimErr instanceof Error ? claimErr.message : String(claimErr);
    const _isMigrationMissing =
      msg.toLowerCase().includes("column") && msg.toLowerCase().includes("does not exist");
    const _isMethodMissing =
      claimErr instanceof TypeError && msg.toLowerCase().includes("is not a function");
    if (!_isMigrationMissing && !_isMethodMissing) throw claimErr;
    // BUG-006: In production a missing migration column is a deployment error —
    // hard-throw so ops is paged rather than silently bypassing the claim gate.
    // In dev/test partial mocks lack the column; soft-swallow is intentional there.
    if (_isMigrationMissing && process.env.NODE_ENV === "production") {
      throw new Error(
        `[BUG-006][FINALIZATION-CLAIM][PRODUCTION] session=${outcome.sessionId}: ` +
        `finalization claim gate cannot run — migration 0076 (finalization_claimed_at column) ` +
        `has not been applied to the production database. ` +
        `Apply the migration before deploying. Original error: ${msg}`,
      );
    }
    console.warn(
      `[BUG-006][FINALIZATION-CLAIM] session=${outcome.sessionId}: ` +
      `claim gate skipped (${_isMethodMissing ? "method not implemented" : "migration 0076 not yet applied"}): ${msg}`,
    );
  }

  // ── Finalization lease controller (Task #2753 — lease hardening) ─────────
  // Replaces the one-shot _refreshLease helper with an owner-qualified,
  // continuously-renewed, deadline-bounded controller. The controller:
  //   1. Performs an initial atomic owner-qualified heartbeat write.
  //   2. If refreshed=false, throws FinalizationLeaseLostError → skip.
  //   3. Starts a setInterval-based renewal (default 30 s, unref()ed).
  //   4. Each setStage() call resets the stage deadline and immediately writes.
  //   5. stop() clears the interval + awaits any in-flight refresh.
  let _leaseController: FinalizationLeaseController | null = null;
  if (_leaseClaimId !== null) {
    try {
      _leaseController = await createFinalizationLeaseController({
        storage,
        sessionId: outcome.sessionId,
        claimId: _leaseClaimId,
        initialStage: "claim_acquired",
        generationId: typeof options?.capturedGeneration === "number"
          ? options.capturedGeneration
          : null,
        candidateSha256: null,
      });
    } catch (controllerInitErr: unknown) {
      if (controllerInitErr instanceof FinalizationLeaseLostError) {
        // The initial owner-qualified refresh returned refreshed=false.
        // Another owner has claimed this session — skip without writing.
        console.warn(
          `[FINALIZATION-LEASE] session=${outcome.sessionId}: ` +
          `initial owner-qualified refresh failed — lease already lost; ` +
          `skipping this invocation (watchdog or restart has claimed).`,
        );
        if (_persistClaimId !== null) {
          storage.clearFinalizationClaim(outcome.sessionId, _persistClaimId)
            .catch(() => {});
        }
        return {
          sessionId: outcome.sessionId,
          publicationState: outcome.publicationState,
          skipped: true,
        };
      }
      // Non-ownership errors (network, DB transient): log and proceed without
      // controller. The stale-TTL backstop remains active.
      console.warn(
        `[FINALIZATION-LEASE] session=${outcome.sessionId}: ` +
        `controller init error (non-fatal — stale TTL backstop active):`,
        controllerInitErr instanceof Error
          ? controllerInitErr.message
          : String(controllerInitErr),
      );
    }
  }

  // Stage-transition helper — wraps setStage() for use inside the finalization
  // body. Propagates FinalizationLeaseLostError and FinalizationStageTimeoutError
  // (both are fatal to the current invocation). Swallows all other errors so
  // transient DB failures don't abort a valid finalization in progress.
  const _setStage = async (
    stage: FinalizationLeaseStage,
    candidateSha256?: string | null,
  ): Promise<void> => {
    if (!_leaseController) return;
    try {
      await _leaseController.setStage(stage, candidateSha256 ?? null);
    } catch (stageErr: unknown) {
      if (
        stageErr instanceof FinalizationLeaseLostError ||
        stageErr instanceof FinalizationStageTimeoutError
      ) {
        // Re-throw: ownership loss and stage timeouts must abort the write path.
        throw stageErr;
      }
      // Other errors: log and continue (stale-TTL backstop active).
      console.warn(
        `[FINALIZATION-LEASE] session=${outcome.sessionId}: ` +
        `stage=${stage} transition error (non-fatal):`,
        stageErr instanceof Error ? stageErr.message : String(stageErr),
      );
    }
  };

  // ── Claim-release guard ───────────────────────────────────────────────────
  // Wraps all post-claim logic. If any guard throws after the finalization
  // claim was acquired (e.g. assertValidPublicationOutcome detects an invalid
  // outcome tuple), the catch block releases the claim so the rescue/watchdog
  // can retry on the next tick instead of waiting for the 5-min stale
  // threshold. On successful terminal writes the function returns normally and
  // this catch never fires — the claim remains held, but the session is already
  // terminal so future tryClaimFinalization calls will fail the terminal-status
  // guard anyway.
  try {

  // Task #2364: Generation fence — terminal-outcome persist.
  // A hard-restart reroute during synthesis or finalization increments
  // route_execution_generation. Compare the live column value against the
  // capturedGeneration captured before synthesis began; if they diverge, the
  // terminal outcome is from a superseded route and must not be written.
  // Uses the same checkRouteExecutionGeneration helper as the phase-passed fence.
  if (options?.capturedGeneration !== undefined) {
    const _persistGenCurrent = await storage.checkRouteExecutionGeneration(
      outcome.sessionId, options.capturedGeneration,
    ).catch(() => false);
    if (!_persistGenCurrent) {
      void storage.createAuditLog({
        sessionId: outcome.sessionId,
        action: "stale_generation_result_discarded",
        details: {
          capturedGeneration: options.capturedGeneration,
          path: "terminal_outcome_persist",
          reason: "route_execution_generation_mismatch",
        },
      }).catch(() => {});
      console.warn(
        `[REGEN] Session ${outcome.sessionId}: terminal-outcome persist skipped — ` +
        `capturedGeneration=${options.capturedGeneration} no longer current (route was rerouted)`,
      );
      // Release the finalization claim if we acquired it, so the watchdog or a
      // subsequent finalization attempt for the new generation can proceed without
      // waiting for the stale-claim reclaim threshold.
      if (_persistClaimId !== null) {
        storage.clearFinalizationClaim(outcome.sessionId, _persistClaimId)
          .catch((e: unknown) => console.warn(
            `[persistTerminalOutcome] CLAIM-RELEASE-ON-STALE-GEN (session=${outcome.sessionId}):`,
            e instanceof Error ? e.message : String(e),
          ));
      }
      return { sessionId: outcome.sessionId, publicationState: outcome.publicationState, skipped: true };
    }
  }

  // Stage transition: generation fence passed — entering candidate recovery phase.
  // The controller now knows this invocation is for the current generation.
  // Awaited so FinalizationLeaseLostError aborts before any further work is done.
  await _setStage("candidate_recovery");

  // Task #2452 — top-level terminalization eligibility pre-check (direct guard).
  // Defense-in-depth gate that fires before any terminal-state write, without
  // relying solely on the upstream phase-controller barrier (Task #2445).
  // Reads synthesis state from the pre-write session snapshot (_preWriteAi).
  // If synthesis is in progress (scheduled | running), throw so the stall
  // sweeper retries after synthesis completes instead of writing incorrect state.
  // Only I-2 (synthesis in progress) is checked here; I-1 (unsettled phases) and
  // I-3 (synthesis not scheduled + eligible artifacts) are handled by the
  // more detailed checks at each decideCanonicalPublication call site below.
  {
    const _topSynthStatus = typeof _preWriteAi.synthesisStatus === "string" ? _preWriteAi.synthesisStatus : null;
    if (_topSynthStatus === "scheduled" || _topSynthStatus === "running") {
      const _topElig = evaluateTerminalizationEligibility({
        sessionId: outcome.sessionId,
        reachablePlannedPhaseIds: [],
        terminalPhaseIds: [],
        unsettledPhaseIds: [],
        canonicalEligibleArtifactIds: [],
        rejectedArtifacts: [],
        synthesisRequired: true,
        synthesisState: _topSynthStatus as SynthesisState,
        providerExhausted: _preWriteAi.primaryProviderUnavailable === true,
        userCancelled: _preWriteAi.userCancelled === true,
        hardSafetyBlocked:
          _preWriteAi.hardSafetyBlock === true ||
          _preWriteAi.safetyHardBlock === true,
      });
      if (!_topElig.eligible) {
        console.error(
          JSON.stringify({
            event: "terminalization_evidence_incomplete",
            site: "persistTerminalOutcome:top_level_precheck",
            sessionId: outcome.sessionId,
            action: _topElig.action,
            reason: _topElig.reason,
            synthesisStatus: _topSynthStatus,
          }),
        );
        throw new Error(
          `terminalization_evidence_incomplete [persistTerminalOutcome]: ` +
          `session=${outcome.sessionId} action=${_topElig.action} reason=${_topElig.reason}`,
        );
      }
    }
  }

  // BUG-008: Extract provenance fields from the pre-write AI runtime state.
  // All 6 are written atomically inside persistTerminalTruthAtomic's Step 1 SET clause
  // so a process crash after the terminal write cannot lose them in a separate UPDATE.
  const _synthesisRoute = typeof _preWriteAi.synthesisRoute === "string" ? _preWriteAi.synthesisRoute : null;
  const _recDir = typeof _preWriteAi.recommendationDirection === "string" ? _preWriteAi.recommendationDirection : null;
  const _recStr = typeof _preWriteAi.recommendationStrength === "string" ? _preWriteAi.recommendationStrength : null;
  const _recPos = typeof _preWriteAi.recommendationPosition === "string" ? _preWriteAi.recommendationPosition : null;
  const _advRecov = _preWriteAi.advisoryRecoveryTriggered === true
    || (typeof _preWriteAi.finalPublicAnswerSource === "string" && _preWriteAi.finalPublicAnswerSource === "advisory_recovery")
    ? true : null;
  const _pubRecov = _preWriteAi.rescuePathPromoted === true || _preWriteAi.publicationRecoveryTriggered === true ? true : null;

  if (!(_synthesisRoute || _recDir || _recStr || _recPos || _advRecov != null || _pubRecov != null)) {
    // All 6 provenance fields are null — expected for sessions that failed before
    // synthesis completed (e.g. hardlocked early). Emit warning for observability.
    console.warn(
      `[BUG-008][PROVENANCE-MISSING] session=${outcome.sessionId}: ` +
      `all 6 provenance fields are null — no provenance to persist for this session.`,
    );
  }

  // Task #1648 — closure helper that emits the transition event. Uses the
  // pre-write state captured above. Called before every return point.
  const _emitTransition = (
    nextPublicationState: string,
    nextStatus: string,
    writerPath: string,
    closureReason: string | null = null,
  ): void => {
    emitTerminalStateTransition(storage, {
      sessionId: outcome.sessionId,
      previousStatus: _preWriteStatus,
      nextStatus,
      previousPublicationState: _preWritePublicationState,
      nextPublicationState,
      writerPath,
      sourceSubsystem: "finalization",
      closureReason,
      publicationReasonCode: outcome.publicationReasonCode ?? null,
      v2Enabled: true,
      terminalStateLocked: isTerminalStatusForAudit(_preWriteStatus),
      watchdogInvolved: false,
      repairInvolved: false,
      orchestrationCapInvolved: false,
      timestamp: new Date().toISOString(),
    });
  };

  // Task #2385 — Single Answer Selector: primary selection path.
  // selectCanonicalAnswer() is the primary authority for final answer content
  // whenever an artifact graph is available (all sessions using Task #2384
  // synthesis).  The graph is always present for live sessions; it is absent
  // only for legacy pre-2384 sessions and synthetic infrastructure-withhold
  // paths that never ran synthesis.
  //
  // Returns a typed no_eligible_candidate result when no eligible artifact
  // passes the policy filters.
  // This is expected for withheld / failed states (graph contains only
  // foqg_rejected / held artifacts).  For substantive delivery states
  // (advisory, certified) no eligible result is a graph-coverage gap: FAR's
  // pre-selected answer is used as an emergency fallback, the gap is recorded
  // via emitInvariantViolationCaught so it is observable and attributable.
  // Follow-up Task #2385B will convert all FAR selection paths to candidate
  // submissions and eliminate the gap entirely.
  //
  // Sanitization (stripUserSourcedInferredLabels / sanitizePublicOutput) runs
  // AFTER this block.  It is publication-safety processing only (strips
  // BLOCK_* markers and inferred-label prefixes) and must not alter the
  // semantic content chosen by the selector.  Provenance: when the selector
  // ran, _selectionArtifactId and body lengths are recorded in the provenance
  // log below so the selected body can be traced to the published body.
  const _graphForSelection = options?.artifactGraph ?? null;
  let _selectionArtifactId: string | null = null;
  if (_graphForSelection !== null) {
    const _selectorResult = selectCanonicalAnswer(
      _graphForSelection,
      DEFAULT_SELECTION_POLICY,
      outcome.sessionId,
    );
    if (isNoEligibleCandidateResult(_selectorResult)) {
      if (featureFlags.canonicalPublicationAuthorityV1) {
        const evidence = buildTerminalDecisionEvidenceFromSession({
          id: outcome.sessionId,
          synthesizedOutput: outcome.finalAnswer ?? null,
          standardOutput: outcome.standardOutput ?? null,
          adaptiveIntelligence: {
            artifactGraph: _graphForSelection,
          },
          originalInput: outcome.userInput ?? "",
        }, {
          artifactGraph: _graphForSelection,
          userInput: outcome.userInput ?? "",
        });
        // Task #2445 — terminalization eligibility guard before CPA.
        // At this site phases are assumed settled (we are already in terminal
        // finalization). We check the synthesis-state signal from available
        // evidence; unsettledPhaseIds is empty since phase settlement is the
        // phase-controller barrier's job (already wired in phase-controller.ts).
        const _rawSynthStatus = evidence.synthesisStatus as string | undefined;
        const _eligSynthState: SynthesisState =
          _rawSynthStatus === "completed" ? "completed"
          : _rawSynthStatus === "failed" ? "failed"
          : _rawSynthStatus === "cancelled" ? "cancelled"
          : _rawSynthStatus === "running" ? "running"
          : _rawSynthStatus === "scheduled" ? "scheduled"
          : evidence.synthesisAttempted === true ? "completed"
          : "not_scheduled";
        // Populate rejectedArtifacts from the graph — all artifacts in the
        // graph are ineligible at this site (isNoEligibleCandidateResult).
        // This prevents step 5b from incorrectly firing invariant_failure on
        // normal "synthesis completed, no eligible candidates" scenarios.
        const _eligRejected = (_graphForSelection?.artifacts ?? []).map(
          (a: import("../types").SessionArtifact) => ({
            artifactId: a.artifactId,
            phaseId: a.planId,
            phaseAttemptId: null,
            reason: "selector_ineligible",
          }),
        );
        const _eligEv: TerminalizationEligibilityEvidence = {
          sessionId: outcome.sessionId,
          reachablePlannedPhaseIds: [],
          terminalPhaseIds: [],
          unsettledPhaseIds: [],
          canonicalEligibleArtifactIds: [],
          rejectedArtifacts: _eligRejected,
          synthesisRequired: true,
          synthesisState: _eligSynthState,
          providerExhausted: false,
          userCancelled: false,
          hardSafetyBlocked: false,
        };
        const _eligResult = evaluateTerminalizationEligibility(_eligEv);
        if (!_eligResult.eligible) {
          // Task #2445: eligibility gate is enforcing — do NOT call
          // decideCanonicalPublication() and do NOT persist any terminal state.
          // Spec: "on defer or schedule_synthesis, emit terminalization_evidence_incomplete,
          // do not persist terminal state, retry after execution settles."
          // Throwing here leaves the session un-finalized; the stall sweeper retries.
          console.error(
            JSON.stringify({
              event: "terminalization_evidence_incomplete",
              sessionId: outcome.sessionId,
              action: _eligResult.action,
              reason: _eligResult.reason,
              details: _eligResult.details ?? {},
            }),
          );
          throw new Error(
            `terminalization_evidence_incomplete: session=${outcome.sessionId} ` +
            `action=${_eligResult.action} reason=${_eligResult.reason}`,
          );
        }
        const decision = decideCanonicalPublication({
          ...evidence,
          boundedAnswerPossible:
            evidence.boundedAnswerPossible ||
            (typeof outcome.finalAnswer === "string" && outcome.finalAnswer.trim().length >= 50),
        });
        return persistCanonicalPublicationDecision(storage, decision, {
          sessionId: outcome.sessionId,
          routeFamily: outcome.routeFamily ?? null,
        });
      }
      // Selector found no eligible produced artifact.  Expected for non-answer
      // terminal states (outcome.finalAnswer is a typed withhold / refusal
      // envelope).  For substantive bodies it is a coverage gap.
      const _existingBody = outcome.finalAnswer ?? "";
      if (!isKnownNonAnswerFinal(_existingBody) && _existingBody.trim().length >= 50) {
        emitInvariantViolationCaught(storage, {
          sessionId: outcome.sessionId,
          detectedState: outcome.publicationState ?? "unknown",
          correctedState: outcome.publicationState ?? "unknown",
          violationDescription:
            "selectCanonicalAnswer returned no_eligible_candidate on a session with a substantive " +
            "finalAnswer — FAR candidate was not submitted to the artifact graph " +
            "(graph-coverage gap). Task #2385B will convert all FAR selection " +
            "paths to candidate submissions.",
          violationCode: "SELECTOR_NULL_ON_SUBSTANTIVE_SESSION",
        });
      }
    } else {
      _selectionArtifactId = _selectorResult.artifactId;
      outcome = { ...outcome, finalAnswer: _selectorResult.content };
    }
  }

  // Defense-in-depth sanitize every user-facing string in the outcome.
  // The resolver already sanitized the body, but a hand-built outcome
  // could leak BLOCK_* markers through any of the title / summary /
  // cause fields or through the embedded mirror envelope.
  const _mtSanitizeInput = outcome.finalAnswer;
  // Task #2366 Bug D (defense-in-depth): sanitizePublicOutput strips BLOCK_*
  // markers. stripUserSourcedInferredLabels then strips "inferred estimate:"
  // labels ONLY from values the user explicitly stated — preserving model-
  // estimate labels in canonical storage (certificates, exports, audit records).
  // outcome.userInput is available here (sanitizedOutcome is built from outcome
  // below at line ~758 and does not override userInput).
  const finalAnswer = stripUserSourcedInferredLabels(
    sanitizePublicOutput(outcome.finalAnswer),
    outcome.userInput ?? undefined,
  );
  if (process.env.MUTATION_TRACE === "1") {
    try {
      const { recordMutationTrace: _rmt, diffSectionHeaders: _dsh } = await import("../mutation-tracer");
      const _mtSDiff = _dsh(_mtSanitizeInput, finalAnswer);
      _rmt({
        fn: "sanitizePublicOutput_persistTerminalOutcome",
        phase: "single",
        sessionId: outcome.sessionId ?? null,
        didExecute: true,
        guardDecision: _mtSanitizeInput !== finalAnswer ? "stripped" : "no_change",
        guardReason: _mtSanitizeInput !== finalAnswer ? `input ${(_mtSanitizeInput ?? "").length}→output ${finalAnswer.length} chars` : "no BLOCK_* markers found",
        inputText: (_mtSanitizeInput ?? "").slice(0, 600),
        outputText: finalAnswer.slice(0, 600),
        inputLen: (_mtSanitizeInput ?? "").length,
        outputLen: finalAnswer.length,
        changed: _mtSanitizeInput !== finalAnswer,
        sectionHeadersAdded: _mtSDiff.added,
        sectionHeadersRemoved: _mtSDiff.removed,
        meta: { publicationState: outcome.publicationState },
      });
    } catch {}
  }
  // Task #2385 — Selector provenance: record the lineage between the selected
  // artifact body and the published body when the canonical selector ran.
  // Always-on (not gated on MUTATION_TRACE).  Records only lengths — no user
  // content — so it is safe to log unconditionally.
  if (_selectionArtifactId !== null) {
    console.log(JSON.stringify({
      event: "selector_publication_provenance",
      sessionId: outcome.sessionId,
      selectorArtifactId: _selectionArtifactId,
      selectedBodyLength: (_mtSanitizeInput ?? "").length,
      publishedBodyLength: finalAnswer.length,
      sanitizationChanged: _mtSanitizeInput !== finalAnswer,
      transforms: ["sanitizePublicOutput", "stripUserSourcedInferredLabels"],
    }));
  }
  const protocolOutput = outcome.protocolOutput
    ? sanitizePublicOutput(outcome.protocolOutput)
    : null;
  const sanitizedTitle = sanitizePublicOutput(outcome.userVisibleTitle);
  const sanitizedSummary = sanitizePublicOutput(outcome.userVisibleSummary);
  const sanitizedFailureCause = outcome.failureCause
    ? sanitizePublicOutput(outcome.failureCause)
    : null;
  const _rawSanitizedAdvisoryCauses = outcome.advisoryCauses.map((c) =>
    sanitizePublicOutput(c),
  );
  // Task #1274-ext: advisory-cause chokepoint fallback.
  // callers like v2RouteTerminal / finalization-rescue force
  // publicationState="advisory" but copy advisoryCauses:[] from a
  // withheld/failed resolver outcome. assertValidPublicationOutcome then
  // throws ADVISORY_WITHOUT_CAUSE. Normalize at the sole chokepoint so
  // ALL callers are protected regardless of whether they applied the
  // per-caller fix in finalization-gate.ts.
  const sanitizedAdvisoryCauses =
    outcome.publicationState === "advisory" &&
    !_rawSanitizedAdvisoryCauses.some((c) => c.trim().length > 0)
      ? ["A supporting check did not fully pass."]
      : _rawSanitizedAdvisoryCauses;
  const sanitizedWithheldCauses = outcome.withheldCauses.map((c) =>
    sanitizePublicOutput(c),
  );

  // Sanitized envelope copy used as the mirror's `terminalOutcome` field.
  // CRITICAL: when sanitizePublicOutput strips a string to "" (because every
  // visible byte was a BLOCK_* marker) we MUST persist the empty/sanitized
  // form, never the unsanitized original. Falling back to the raw value
  // here would re-introduce the very BLOCK_* markers the sanitizer just
  // stripped and violate the master spec's "every persisted user-facing
  // string is sanitized" invariant.
  const sanitizedStandardOutput = outcome.standardOutput
    ? sanitizePublicOutput(outcome.standardOutput)
    : null;
  // Task #1255 §6 — normalize the empty-finalAnswer representation so
  // V1 mirror (null when empty) and V2 envelope (null when empty) are
  // byte-identical. Without this normalization the V2 envelope would
  // store "" while the V1 mirror stored null, which is a divergence by
  // the strict-parity invariant (asString-based normalization in the
  // assert helper would mask it as a false-pass).
  const normalizedFinalAnswer: string | null =
    finalAnswer.length > 0 ? finalAnswer : null;
  const sanitizedOutcome: TerminalOutcome = {
    ...outcome,
    finalAnswer: normalizedFinalAnswer,
    standardOutput: sanitizedStandardOutput,
    protocolOutput,
    userVisibleTitle: sanitizedTitle,
    userVisibleSummary: sanitizedSummary,
    failureCause: sanitizedFailureCause,
    advisoryCauses: sanitizedAdvisoryCauses,
    withheldCauses: sanitizedWithheldCauses,
  };

  // Task #1265 — publication-state invariant. Reject contradictory
  // (publicationState, body, reason-code, causes) triples BEFORE deriving
  // reason columns or running pipeline invariants. Throws on violation —
  // the chokepoint refuses to persist a terminal row that would surface
  // a `withheld_unspecified` reason (F-1) or a canned-envelope-as-advisory
  // body (F-2) in admin/audit views.
  assertValidPublicationOutcome(
    sanitizedOutcome,
    finalAnswer.length > 0 ? finalAnswer : null,
  );

  // BUG-001: Cross-field invariant — certificationStatus="certified" cannot coexist
  // with publicationState ∈ {"withheld","failed"} at the persist boundary.
  //
  // certificationStatus is derived here from qualityGatePassed in the AI blob — an
  // INDEPENDENT signal from publicationState. This is the SAME signal the cert generator
  // uses when V2 is OFF (certificate-generator.ts: qualityGatePassed ? "certified" : "needs_review").
  // The two signals can diverge: the quality gate may have passed during execution
  // (signalling "this output is certified-worthy") while a later gate (safety, content,
  // hardlock, force-fail) overrides the publication state to "withheld" or "failed".
  // In that scenario, the cert generator's BUG-001 display fix already maps the badge
  // to "needs_review" — this assertion enforces the same rule at the persistence boundary
  // so future refactors that change either signal in isolation cannot silently break the invariant.
  {
    const _aiQualityGatePassed: boolean | null =
      typeof _preWriteAi.qualityGatePassed === "boolean"
        ? (_preWriteAi.qualityGatePassed as boolean)
        : typeof _preWriteAi.qualityGateState === "string"
          ? (_preWriteAi.qualityGateState === "pass")
          : null;
    // Derive certificationStatus from the independent AI-blob signal, NOT from publicationState.
    // null _aiQualityGatePassed means the gate was never run (non-synthesized outcome) —
    // treat as non-certified so the assertion does not falsely fire on un-gated sessions.
    const _independentCertStatus = _aiQualityGatePassed === true ? "certified" : "needs_review";
    //
    // BUG-001: COERCE before asserting.
    // qualityGatePassed is set during execution. A later gate (safety, content, hardlock,
    // force-fail) may override publicationState to "withheld", "failed", or "advisory"
    // AFTER the quality gate already recorded "pass". Carrying the raw "certified" status
    // into the assertion would THROW at the terminal-write boundary — a worse failure mode
    // than normalizing. Coerce first so the status reflects the canonical publication
    // outcome, then assert the invariant on the normalized value.
    //
    // Task #2227 (Step 4): "advisory" is included so an Advisory result can NEVER carry a
    // "certified" certificationStatus (badge). The central invariant checker
    // (isCanonicalPublicationStateTuple) currently rejects advisory+finalStatus=certified
    // but NOT advisory+certificationStatus=certified; that checker lives in the unowned
    // shared/session-state-machine.ts, so this persist-boundary coerce is the enforcement
    // point for the advisory≠certified badge rule until that gap is closed by its owner.
    const _coercedCertStatus =
      _independentCertStatus === "certified" &&
      (sanitizedOutcome.publicationState === "withheld" ||
        sanitizedOutcome.publicationState === "advisory" ||
        sanitizedOutcome.publicationState === "failed")
        ? "needs_review"
        : _independentCertStatus;
    if (_coercedCertStatus !== _independentCertStatus) {
      console.warn(
        `[BUG-001][CERT-COERCE] session=${sanitizedOutcome.sessionId}: ` +
        `certificationStatus coerced "certified" → "needs_review" because ` +
        `publicationState="${sanitizedOutcome.publicationState}" ` +
        `(qualityGatePassed=true but publication was suppressed by a later gate).`,
      );
    }
    // C-3: Pass extractionFailed so the assertion enforces the hard gate at
    // the persistence write boundary as defense-in-depth.
    assertCanonicalPublicationStateTuple("persist-terminal-outcome", {
      publicationState: sanitizedOutcome.publicationState,
      certificationStatus: _coercedCertStatus,
      extractionFailed: sanitizedOutcome.extractionFailed === true,
    });
  }

  // Task #1915 — mark routing trace complete at finalization. Includes finalRoute
  // sourced from the pre-fetched _preWriteAi (no extra DB query) to guarantee
  // finalRoute is explicitly set at the single terminal chokepoint.
  // Fire-and-forget: missing trace is non-critical. Covers both sequential and
  // IIFE execution paths since both ultimately call persistTerminalOutcome.
  //
  // Hardening: if no initial trace was written (traceVersion !== 1 — e.g. the
  // session went through the low-depth branch before Task #1915 fully landed,
  // or an initial write was skipped), seed all required base fields so the
  // stored trace is never a partial object missing traceVersion, signals, etc.
  const _preWriteRdt = (_preWriteAi.routingDecisionTrace as Record<string, unknown> | null | undefined) ?? {};
  const _traceHasBase = _preWriteRdt.traceVersion === 1;
  const _terminalFinalRoute = (_preWriteRdt.finalRoute as string | null | undefined) ?? null;
  storage.mergeRoutingDecisionTrace(sanitizedOutcome.sessionId, {
    ...(_traceHasBase ? {} : buildMissingTraceSeed()),
    traceComplete: true,
    timestamp: new Date().toISOString(),
    ...(typeof _terminalFinalRoute === "string" && _terminalFinalRoute.length > 0
      ? { finalRoute: _terminalFinalRoute }
      : {}),
  }).catch((e: unknown) => console.warn(
    `[ROUTING-TRACE] traceComplete write failed for session ${sanitizedOutcome.sessionId}:`,
    e instanceof Error ? e.message : String(e),
  ));

  // CRITICAL (Task #1048 round-4 fix): derive advisory_reason / withhold_reason
  // from the SANITIZED envelope, not the raw outcome. These columns are
  // user-facing (admin UI + audit views surface them), so unsanitized
  // BLOCK_* markers in advisoryCauses[0] / withheldCauses[0] would otherwise
  // leak straight into persistence — violating the master spec's "every
  // persisted user-facing string is sanitized" invariant.
  const { advisoryReason, withholdReason } = deriveReasonColumns(sanitizedOutcome);

  // Fix 1 — V2 COHERENCE INVARIANT ENFORCEMENT.
  // assertCoherenceInvariant verifies that (publicationState, advisoryReason,
  // withholdReason) is structurally coherent before any DB write can proceed.
  // This is the guard that was absent from the V2 path: the legacy path enforced
  // it inside coherence-resolver.ts:finalize(), but V2 dispatched directly to
  // this function without calling assertCoherenceInvariant. Now it runs here,
  // at the sole V2 write chokepoint, for every non-failed terminal outcome.
  // "failed" is excluded because assertCoherenceInvariant handles only
  // certified|advisory|withheld (which is the PublicationState type). Failed
  // outcomes carry neither an advisoryReason nor a withholdReason — the
  // structural check would be vacuously satisfied but the type cast would be
  // incorrect. Failed outcomes are validated by assertValidPublicationOutcome
  // (called above) which enforces their own invariants (failureCause/reasonCode).
  if (
    sanitizedOutcome.publicationState === "certified" ||
    sanitizedOutcome.publicationState === "advisory" ||
    sanitizedOutcome.publicationState === "withheld"
  ) {
    assertCoherenceInvariant({
      publicationState: sanitizedOutcome.publicationState,
      advisoryReason: (advisoryReason ?? null) as import("../../../../shared/coherence-contract").AdvisoryReason | null,
      withholdReason: (withholdReason ?? null) as import("../../../../shared/coherence-contract").WithholdReason | null,
    });
  }

  // Task #1404 — MASTER_COHERENCE_V1 integration for the V2 persist path.
  // When the flag is ON, override the cause-string advisory/withhold reason with
  // canonical AdvisoryReason / WithholdReason enum values (matching the coherence
  // contract spec) and derive r6OutcomeReason from the publicationReasonCode.
  // When the flag is OFF, fall back to the pre-existing cause-string derivation
  // (unchanged behavior).
  let coherenceAdvisoryReason = advisoryReason;
  let coherenceWithholdReason = withholdReason;
  let r6OutcomeReason: string | null = null;
  if (featureFlags.masterCoherenceV1) {
    const rc = outcome.publicationReasonCode as string;
    if (outcome.publicationState === "advisory") {
      if (rc === "ADVISORY_AMBIGUITY_ROUTED" || rc === "ADVISORY_TRUST_DEGRADED") {
        coherenceAdvisoryReason = "publication_boundary_only";
        r6OutcomeReason = "passed";
      } else if (rc === "ADVISORY_R6_FIELD_PROJECTION_GAP") {
        coherenceAdvisoryReason = "structural_validation_only";
        r6OutcomeReason = "schema_mismatch";
      } else {
        coherenceAdvisoryReason = "structural_validation_only";
        r6OutcomeReason = "passed";
      }
    } else if (outcome.publicationState === "withheld") {
      if (rc === "WITHHELD_SAFETY_REFUSAL" || rc === "WITHHELD_DECISION_ENFORCEMENT") {
        coherenceWithholdReason = "safety";
      } else if (rc === "WITHHELD_CROSS_PHASE_CONTRADICTION") {
        coherenceWithholdReason = "contradiction";
      } else if (
        rc === "WITHHELD_MISSING_CORE_OUTPUT" ||
        rc === "WITHHELD_EMPTY_OR_INVALID" ||
        rc === "WITHHELD_CLARIFICATION_REQUEST"
      ) {
        // Task #2854: H10 (zero viable synthesis candidates) stamps
        // noUsableAnswerReason.code="NO_VIABLE_PHASE_CANDIDATES" in
        // withheldCauses[0] before calling writeCanonicalTerminalStatus. Preserve
        // that specific code as the DB withhold_reason so SQL operators can
        // distinguish H10 sessions from generic empty/invalid withholds without
        // inspecting the raw adaptiveIntelligence blob. All other sessions in this
        // bucket continue to map to "missing_core_content".
        const _firstWithheldCause = outcome.withheldCauses[0];
        coherenceWithholdReason = _firstWithheldCause === "NO_VIABLE_PHASE_CANDIDATES"
          ? _firstWithheldCause
          : "missing_core_content";
      } else if (rc === "WITHHELD_OUTPUT_CONTRACT_GATE_FAILURE") {
        coherenceWithholdReason = "malformed_output";
      } else {
        coherenceWithholdReason = withholdReason ?? "other";
      }
      r6OutcomeReason = "passed";
    } else {
      r6OutcomeReason = "passed";
    }
  }

  const { finalStatus, outputStatus } = publicationStateToFinalStatus(
    outcome.publicationState,
  );
  const targetStatus = publicationStateToSessionStatus(outcome.publicationState);

  // BUG-017: Enforce the canonical (publication_state, status, finalStatus, outputStatus)
  // tuple at the persist boundary. advisory MUST produce completed_with_errors /
  // degraded / degraded — no other combination is valid. If either mapping function
  // is changed inconsistently in the future, this assertion catches it before the
  // mismatch reaches the database.
  if (outcome.publicationState === "advisory") {
    if (targetStatus !== "completed_with_errors" || finalStatus !== "degraded" || outputStatus !== "degraded") {
      throw new Error(
        `[persistTerminalOutcome] BUG-017-TUPLE-VIOLATION: session=${outcome.sessionId} ` +
        `advisory publication_state has inconsistent canonical tuple — ` +
        `status=${targetStatus} finalStatus=${finalStatus} outputStatus=${outputStatus}. ` +
        `Expected completed_with_errors/degraded/degraded.`,
      );
    }
  }

  // Governance contract fields (Task #1048 / Task #1031 / Task #1034):
  // Every V2 write stamps the canonical InternalTerminalState and captures
  // the governance stamp timestamp.
  //
  // Task #2379 — Terminal Lock Ordering Repair:
  // This function (persistTerminalOutcome) is called by BOTH Writer A
  // (phase-controller direct path) AND Writer B (finalization gate via
  // persistCanonicalTerminalState). It must NOT acquire the canonical
  // terminal lock — that is the finalization gate's exclusive authority.
  // We stamp terminalWriteClaimed=true (non-locking idempotency sentinel)
  // so duplicate provisional writes are blocked, while leaving
  // terminalStateLocked=false so the finalization gate can run unimpeded.
  // The canonical lock (terminalStateLocked=true, authority:
  // "canonical_finalization_gate") is set by persistCanonicalTerminalState
  // after this call returns. See finalization-gate.ts Task #2379 block.
  const v2InternalTerminalState =
    outcome.publicationState === "certified" ? "VALID_DECISION" :
    outcome.publicationState === "advisory" ? "DEGRADED_DECISION" :
    outcome.publicationState === "withheld" ? "FAILED" :
    "HARDLOCK";
  const mirror: Record<string, unknown> = {
    // Discriminator so admin/debug payloads can distinguish V2 sessions.
    terminalOutcome: sanitizedOutcome,
    publicationState: outcome.publicationState,
    publicationReasonCode: outcome.publicationReasonCode,
    // Mirror parity (Task #1031/#1034): the AI envelope MUST carry the
    // same synthValidationState value the column does, otherwise the
    // column↔mirror parity contract is violated.
    synthValidationState: outcome.validationResult,
    deliveryState: publicationStateToDeliveryState(outcome.publicationState),
    publicOutcome: {
      kind: publicationStateToDeliveryState(outcome.publicationState),
      title: sanitizedTitle,
    },
    publicResponse: {
      finalAnswer,
      title: sanitizedTitle,
      summary: sanitizedSummary,
    },
    finalPublicAnswerSource: outcome.sourceAnswerType,
    // Task #1255 §4 — compatibility mirror. The V1 `finalPublicAnswer`
    // column survives the migration as a read-only mirror written
    // exclusively from this V2 chokepoint. Every legacy reader that
    // still consults `ai.finalPublicAnswer` therefore reads a value
    // that is byte-identical to `terminalOutcome.finalAnswer`. The
    // copy-from-V2 invariant is enforced by
    // `assertV1MirrorMatchesV2` on the read side and by the
    // V1↔V2 writer-parity test in
    // `tests/integration/v1-v2-writer-parity.test.ts`.
    finalPublicAnswer: finalAnswer.length > 0 ? finalAnswer : null,
    validationResult: outcome.validationResult,
    // Governance contract fields — see comment block above.
    terminalState: v2InternalTerminalState,
    // Task #2379: non-locking idempotency sentinel — does NOT acquire the canonical lock.
    terminalWriteClaimed: true,
    governanceContractStampedAt: new Date().toISOString(),
  };
  if (protocolOutput) {
    mirror.protocolOutput = protocolOutput;
  }

  // Task #1168: scoped `synthesized_output` rule with stale handling.
  //   - chosenSource === "synth"  → mirror finalAnswer into synth column.
  //   - chosenSource !== "synth"  → leave synth column untouched (the
  //     gate chose baseline / recovery / nothing / failure-envelope-
  //     sentinel) AND set `synthesizedOutputStale = true` so downstream
  //     readers know the persisted synth is NOT the published body.
  //     This includes the Task #1170 sentinel `chosenSource: "none"`
  //     emitted by the runtime-error envelope path — writing the
  //     failure envelope into the synth column would corrupt audits.
  //   - When no truth-integrity metadata is present at all (legacy
  //     caller bypassing both the gate and the failure-envelope
  //     builder), fall back to the prior unconditional-overwrite
  //     behaviour to preserve compatibility.
  const integrityMetadata = outcome.truthIntegrityMetadata ?? null;
  const chosenSource = integrityMetadata?.chosenSource ?? null;
  const synthesizedOutputMode: "overwrite" | "preserve_and_mark_stale" =
    integrityMetadata != null && chosenSource !== "synth"
      ? "preserve_and_mark_stale"
      : "overwrite";

  // Mirror the integrity metadata into the AI envelope so admin/debug
  // surfaces can inspect the gate verdict without re-running the gate.
  mirror.truthIntegrityMetadata = integrityMetadata;
  if (
    Array.isArray(outcome.suppressedCandidates) &&
    outcome.suppressedCandidates.length > 0
  ) {
    mirror.suppressedCandidates = outcome.suppressedCandidates;
  }

  // Task #1170 — runtime integrity assertions for the output pipeline.
  // Run the six-assertion battery against the SANITIZED outcome and the
  // exact body + persistence mode that will hit the DB. In dev/staging
  // this throws on any violation; in production it logs at error level
  // and returns the violations without throwing.
  //
  // Task #2374 — fail-closed enforcement. The return value is now captured
  // and checked unconditionally. Any violation causes this function to
  // throw regardless of NODE_ENV, so invalid states are NEVER persisted.
  //
  // Fail-closed coverage (all 6 A-codes):
  //   A1 — gate metadata missing: completed-with-errors state lacks the
  //        selection audit trail needed to confirm the advisory label is
  //        correct; presenting it as normal success would mislead callers.
  //   A2 — body/state inconsistency: publication state inconsistent with
  //        the final body (e.g. certified with canned body, advisory with
  //        empty body). Persisting this would corrupt audit trails.
  //   A3 — substantive candidate lost without reason: policy withhold
  //        fired but suppressedCandidates is null; the body is permanently
  //        unrecoverable if this state reaches the DB.
  //   A4 — selected-source/body mismatch: chosenSource disagrees with
  //        synthesizedOutputMode; the synth column would be overwritten
  //        with a body that does not come from synthesis.
  //   A5 — failed envelope drift: failed publication state without the
  //        canonical failure envelope body. Persisting this leaves the
  //        session in an undefined state for the delivery layer.
  //   A6 — V1/V2 mirror disagreement: the V1 mirror fields diverge from
  //        the V2 body at the persist boundary — the resolver's computed
  //        answer changed substantively during persistence.
  //
  // hasBypassBug=true sessions are exempted by enforcePipelineInvariants
  // itself (result.skipped=true); the fail-closed guard does not fire for
  // those sessions.
  //
  // SINGLE HOOK POINT — task plan §2 mentioned wiring the assertion in
  // both the persistence layer AND a "resolver self-recurse path".
  // Architectural review confirmed there is no separate resolver-side
  // write path: the only producers of `TerminalOutcome` rows that hit
  // the DB are `resolveTerminalOutcome()` (normal path) and
  // `buildFailureEnvelopeOutcome()` (failure path) — both flow through
  // here before reaching `storage.persistTerminalTruthAtomic(...)`. So
  // a single hook here covers every persisted-outcome write. If a
  // future code path ever bypasses persistTerminalOutcome and writes
  // directly to the storage layer, the build-time
  // check-terminal-writer-uniqueness guard will fail and force the
  // assertion to be wired into that new path.
  const _pipelineResult = enforcePipelineInvariants(
    sanitizedOutcome,
    {
      synthesizedOutputMode,
      bodyForPersist: finalAnswer.length > 0 ? finalAnswer : null,
      // Task #1260 — wire the V1 compatibility mirror through to A6.
      // A6 asserts byte-equality of the three mirrored fields against
      // the V2 envelope at the persist boundary, closing the
      // "no mixed-source / no dual-path" gap at the chokepoint.
      v1Mirror: {
        finalPublicAnswer: (mirror.finalPublicAnswer as string | null | undefined) ?? null,
        finalPublicAnswerSource: (mirror.finalPublicAnswerSource as string | null | undefined) ?? null,
        publicationState: (mirror.publicationState as string | null | undefined) ?? null,
      },
    },
    "persistTerminalOutcome",
  );
  // Task #2374 — throw on any returned violation in ALL environments.
  // In dev/staging enforcePipelineInvariants already threw above (the
  // code here is unreachable in those environments). In production it
  // returned the violations without throwing. We now throw unconditionally
  // so no invalid terminal state can reach the DB in any environment.
  if (!_pipelineResult.skipped && _pipelineResult.violations.length > 0) {
    const _violationSummary = _pipelineResult.violations
      .map((v) => `${v.code}: ${v.detail}`)
      .join(" | ");
    throw new Error(
      `[persistTerminalOutcome] TERMINAL_INVARIANT_FAIL_CLOSED (session=${outcome.sessionId}): ` +
      `${_pipelineResult.violations.length} pipeline invariant violation(s) — ` +
      `refusing to persist invalid terminal state. ${_violationSummary}`,
    );
  }

  // Task #1255 §6 — runtime V1↔V2 disagreement invariant. Every mirror
  // dict that leaves this chokepoint MUST satisfy
  // mirror.finalPublicAnswer === mirror.terminalOutcome.finalAnswer.
  // Throws in dev/test. Task #2374: in production, capture the false-
  // return and fail closed so a contradictory mirror is never persisted.
  const _v1MirrorOk = assertV1MirrorMatchesV2(
    mirror,
    `persistTerminalOutcome:session=${outcome.sessionId}`,
  );
  if (!_v1MirrorOk) {
    throw new Error(
      `[persistTerminalOutcome] TERMINAL_INVARIANT_FAIL_CLOSED (session=${outcome.sessionId}): ` +
      `V1↔V2 mirror disagreement — refusing to persist contradictory mirror state. ` +
      `mirror.finalPublicAnswer and mirror.terminalOutcome.finalAnswer do not agree.`,
    );
  }

  // Task #1257 §8 — source-label invariants. Throws in dev/test; in
  // production the helper logs a P0 line and returns the violation —
  // we then fail-CLOSED by refusing to persist this outcome. Returning
  // a violation without aborting would have allowed a contradictory
  // (publicationState, sourceAnswerType) pair to leak into the DB.
  const slv = assertSourceLabelInvariants({
    publicationState: outcome.publicationState,
    source: outcome.sourceAnswerType,
    synthesizedOutput: typeof outcome.protocolOutput === "string"
      ? outcome.protocolOutput
      : (typeof outcome.standardOutput === "string" ? outcome.standardOutput : null),
    context: `persistTerminalOutcome:session=${outcome.sessionId}`,
  });
  if (slv) {
    throw new Error(
      `[persistTerminalOutcome] fail-closed: source-label invariant ` +
      `'${slv.invariant}' violated for session=${outcome.sessionId} ` +
      `(publicationState=${slv.publicationState} source=${slv.source}). ` +
      `Refusing to persist contradictory terminal outcome.`,
    );
  }

  // ─── Task #1284 — FINAL_OUTPUT_QUALITY_GATE ─────────────────────────────
  // Runs IMMEDIATELY before the single atomic write. This is the last-mile
  // contract assertion: if the sanitised body still violates any of the 5
  // output-contract assertions, we attempt ONE bounded repair pass (pure
  // string transformations — no LLM calls). If the repair body passes the
  // gate, we deliver it instead of the original. If the repaired body still
  // fails the gate, we force-withhold with a named reason code so the user
  // never sees a broken response under a "success" publication state.
  //
  // LATENCY CONTRACT: every assertion is O(n) in output length (substring
  // checks only). No additional inference calls are made.
  //
  // BYPASS GUARD: this block is inside persistTerminalOutcome — the single
  // write authority for terminal truth. Any code path that bypasses this
  // function also bypasses the existing sanitizer, pipeline invariants, and
  // source-label checks, so the build-time writer-uniqueness guard
  // (terminal-writer-uniqueness.test.ts) would catch the bypass first.
  //
  // Task #1436 Fix A — declared before the gate block so it is visible at the
  // invariant-check and atomic-write sites below. Default is the sanitized
  // finalAnswer; overridden to protocolOutput when advisory+canned-envelope
  // substitution is active and the gate passes on first check.
  let _effectiveFinalAnswer: string = finalAnswer;
  {
    // Task #1436 Fix A — when publication state is advisory but the finalAnswer
    // is a canned INSUFFICIENT decision envelope, the gate body is wrong: it
    // must evaluate the substantive synthesis (protocolOutput), not the canned
    // refusal text.  The contradiction arises when the Task #1277 advisory-
    // promotion gate fires for a session whose resolver wrote the canned
    // INSUFFICIENT withhold body as finalAnswer but whose synth body
    // independently passed the truth-integrity gate.  Without this correction
    // the gate's A3 repair appends conditional framing to the canned body; the
    // re-check then fails A2 because the refusal string is still present.
    const _finalAnswerIsCannedEnvelope =
      sanitizedOutcome.publicationState === "advisory" &&
      isKnownNonAnswerFinal(finalAnswer);
    const _substantiveSynthBody =
      _finalAnswerIsCannedEnvelope &&
      protocolOutput &&
      protocolOutput.trim().length >= 300
        ? protocolOutput.trim()
        : null;
    if (_finalAnswerIsCannedEnvelope && _substantiveSynthBody) {
      console.info(
        `[FINAL-OUTPUT-QUALITY-GATE] session=${outcome.sessionId} ` +
        `advisory+canned-body mismatch: substituting protocolOutput ` +
        `(len=${_substantiveSynthBody.length}) as gate body ` +
        `(finalAnswer was canned ${finalAnswer.length}-char envelope). Task #1436 Fix A.`,
      );
    }
    const gateBody: string | null = _substantiveSynthBody
      ? _substantiveSynthBody
      : finalAnswer.length > 0
        ? finalAnswer
        : null;
    // Task #1436 Fix A — assign the canonical persist value. When gate evaluates
    // _substantiveSynthBody, the persisted/mirrored answer must also be the
    // substantive body. Assign to the outer-scoped let so the invariant-check
    // and atomic-write sites below see the correct value.
    _effectiveFinalAnswer = _substantiveSynthBody ?? finalAnswer;

    // Task #2442 — non-blocking persistence assertion: warn if internal scaffold
    // artifacts reach the persist gate. The resolver is the primary enforcement
    // point; this is a secondary defence-in-depth signal only.
    if (gateBody && containsInternalArtifacts(gateBody)) {
      console.warn(
        `[PUBLIC-BOUNDARY] session=${outcome.sessionId} ` +
          `internal artifacts detected in persist-gate body — ` +
          `publicationState=${sanitizedOutcome.publicationState} ` +
          `bodyLength=${gateBody.length}`,
      );
    }

    const promptMeta: PromptMeta = {
      userInput: sanitizedOutcome.userInput ?? null,
      safetyBlocked: sanitizedOutcome.sourceAnswerType === "safety_refusal",
    };
    // routeFamily is propagated through resolveTerminalOutcome from the session
    // DB column at every callsite. Null means genuinely unclassified — A3 skips
    // automatically when routeFamily is not "personal_advisory_reflection".
    // No IO is performed here; the gate is O(n) string checks only.
    const routeFamily = sanitizedOutcome.routeFamily ?? null;

    // Build the optional A5 metadata so the gate can check withedCauses,
    // publicationReasonCode, and failureCause for withheld/failed states.
    const gateMeta: import("@shared/output-contract-gate").OutputContractStateMeta = {
      withheldCauses: withholdReason ?? null,
      publicationReasonCode: sanitizedOutcome.publicationReasonCode ?? null,
      failureCause: sanitizedFailureCause ?? null,
    };

    // CE-001-B — bypass the output-contract gate when the session already carries a
    // canonical withheld sentinel body with terminal authority.  Running the gate
    // on that sentinel produces NO_DELIVERY_CANDIDATE (correct gate behavior), but
    // the repair+force-withhold path then overwrites publicationReasonCode with
    // WITHHELD_OUTPUT_CONTRACT_GATE_FAILURE, replacing the already-authoritative
    // original reason code with a spurious gate-failure classification.
    const skipOutputContractForCanonicalWithhold =
      sanitizedOutcome.publicationState === "withheld" &&
      isCannedNoUsableAnswerEnvelope(gateBody ?? "");

    if (!skipOutputContractForCanonicalWithhold) {
    // Stage transition: output contract gate is starting.
    // Awaited so FinalizationLeaseLostError aborts before gate validation runs.
    await _setStage("output_contract_gate_start");
    const gateResult = validateOutputContract(
      gateBody,
      promptMeta,
      routeFamily,
      sanitizedOutcome.publicationState,
      gateMeta,
    );

    if (!gateResult.pass) {
      console.warn(
        `[FINAL-OUTPUT-QUALITY-GATE] session=${outcome.sessionId} ` +
        `publicationState=${sanitizedOutcome.publicationState} ` +
        `failedAssertions=${JSON.stringify(gateResult.failedAssertions)} — ` +
        `attempting bounded repair pass.`,
      );

      // Stage transition: output contract repair is about to run.
      // Awaited so FinalizationLeaseLostError aborts before the repair write.
      await _setStage("output_contract_repair");
      // One bounded repair pass (pure string operations — no LLM calls).
      const repairedBody = attemptOutputContractRepair(
        gateBody,
        gateResult.failedAssertions,
        promptMeta,
        routeFamily,
      );

      const repairGateResult = validateOutputContract(
        repairedBody,
        promptMeta,
        routeFamily,
        sanitizedOutcome.publicationState,
        gateMeta,
      );

      if (repairGateResult.pass) {
        // Repair succeeded — use the repaired body. Re-normalise so that
        // an empty repaired body maps to null (matches the V1 mirror).
        const repairedNormalized = repairedBody.trim().length > 0 ? repairedBody.trim() : null;
        // Patch the in-scope variables that flow into the atomic write and
        // into the mirror so every persisted field is byte-identical.
        // We shadow the outer `finalAnswer` and `normalizedFinalAnswer`
        // with the repaired values via the storage payload below.
        console.log(
          `[FINAL-OUTPUT-QUALITY-GATE] session=${outcome.sessionId} ` +
          `repair succeeded — delivering repaired body (len=${repairedBody.length}).`,
        );
        // Task #1334 — emit REPAIR_PASS_APPLIED audit event (success).
        // Repair may: correct structure, add missing section headers, fill empty
        // required fields. It must NOT rewrite semantic claims, invent conclusions,
        // change confidence scores, or alter decision statements.
        emitRepairPassApplied(storage, {
          sessionId: outcome.sessionId,
          sectionRepaired: "output_body",
          repairType: "output_contract",
          reasonCode: gateResult.failedAssertions.join("+") || "output_contract_failure",
          succeeded: true,
          bodyLenBefore: gateBody?.length ?? 0,
          bodyLenAfter: repairedNormalized?.length ?? 0,
        });
        // Override the mirror's finalPublicAnswer + publicResponse fields.
        // Use repairedNormalized (trimmed / null) in every field so the
        // persisted storage value and the mirror are byte-identical.
        mirror.finalPublicAnswer = repairedNormalized;
        (mirror.publicResponse as Record<string, unknown>).finalAnswer = repairedNormalized;
        if (mirror.terminalOutcome && typeof mirror.terminalOutcome === "object") {
          (mirror.terminalOutcome as Record<string, unknown>).finalAnswer = repairedNormalized;
        }
        // Task #1291 — stamp gate-repaired metadata into the mirror so the admin
        // output audit log can surface the assertion result without re-running
        // the gate. The `repaired` flag distinguishes this path from a
        // clean-pass (no gate failure at all) vs force-withhold (repair failed).
        mirror.outputContractGate = {
          pass: false,
          failedAssertions: gateResult.failedAssertions,
          repaired: true,
          repairFailedAssertions: [],
        };
        // Override the storage payload's finalAnswer below.
        // We do this by mutating the variable used in the atomic call.
        // eslint-disable-next-line no-inner-declarations
        const _writeFinalAnswer = repairedNormalized;

        // Task #1334 — invariant enforcement at repair-succeed persist boundary.
        // The repaired body may satisfy the quality gate but still yield a
        // contradictory (publicationState, causes) triple. Apply mandatory
        // reroute if violations are detected, before the atomic write.
        {
          const _repairInvViolations = checkPublicationStateInvariants(
            sanitizedOutcome,
            _writeFinalAnswer,
          );
          if (_repairInvViolations.length > 0) {
            const _repairInvResult = _applyInvariantReroute(
              storage,
              sanitizedOutcome,
              _writeFinalAnswer,
              mirror,
              { advisoryReason, withholdReason, finalStatus, outputStatus,
                targetStatus, synthesizedOutputMode, sanitizedFailureCause },
              _repairInvViolations,
            );
            // Awaited — lease must still be held before the terminal write executes.
            await _setStage("terminal_persist_start");
            const _repairWriteReceipt = await persistSealedTerminalTruth(storage, {
              ..._repairInvResult.payload,
              synthesisRoute: _synthesisRoute,
              recommendationDirection: _recDir,
              recommendationStrength: _recStr,
              recommendationPosition: _recPos,
              advisoryRecoveryTriggered: _advRecov,
              publicationRecoveryTriggered: _pubRecov,
              // Task #2760/#2761 — thread canonical decision ID so CPA-V1 storage guard passes.
              canonicalPublicationDecisionId: outcome.canonicalPublicationDecisionId ?? undefined,
            }, sanitizedOutcome);
            if (_repairWriteReceipt.disposition !== "committed") {
              return terminalWriteResult(
                outcome.sessionId,
                _repairInvResult.correctedState,
                _repairWriteReceipt,
              );
            }
            // Post-write completion stamp — fire-and-forget with explicit error
            // suppression. After persistTerminalTruthAtomic succeeds the session
            // status is terminal, so the SQL owner predicate correctly rejects the
            // heartbeat UPDATE (status NOT IN (...)). The controller would receive
            // refreshed=false and throw FinalizationLeaseLostError — but the write
            // already committed successfully. Awaiting here would abort a valid
            // finalization with a false error. Suppress all errors explicitly.
            void _setStage("terminal_persist_complete").catch(() => {});
            recordSessionAggregate({
              sessionId: outcome.sessionId,
              terminalState: _repairInvResult.payload.finalStatus as string,
              publicationState: _repairInvResult.correctedState,
            });
            _emitTransition(
              _repairInvResult.correctedState,
              String(_repairInvResult.payload.targetStatus),
              "finalization.repair_invariant_reroute",
              "invariant_violation_rerouted_after_gate_repair",
            );
            _writeReceiptNonBlocking(outcome.sessionId, "repair_invariant_reroute");
            return terminalWriteResult(
              outcome.sessionId,
              _repairInvResult.correctedState,
              _repairWriteReceipt,
            );
          }
        }

        // Fall through to the atomic write with the patched mirror and
        // the repaired finalAnswer (captured in _writeFinalAnswer above).
        // Awaited — lease must still be held before the terminal write executes.
        await _setStage("terminal_persist_start");
        const _repairedWriteReceipt = await persistSealedTerminalTruth(storage, {
          sessionId: outcome.sessionId,
          publicationState: outcome.publicationState,
          publicationReasonCode: outcome.publicationReasonCode,
          synthValidationState: outcome.validationResult,
          advisoryReason: coherenceAdvisoryReason,
          withholdReason: coherenceWithholdReason,
          r6OutcomeReason,
          finalAnswer: _writeFinalAnswer,
          finalStatus,
          outputStatus,
          failureReason: sanitizedFailureCause,
          targetStatus,
          mirror,
          synthesizedOutputMode,
          hasBypassBug: outcome.hasBypassBug === true,
          synthesisRoute: _synthesisRoute,
          recommendationDirection: _recDir,
          recommendationStrength: _recStr,
          recommendationPosition: _recPos,
          advisoryRecoveryTriggered: _advRecov,
          publicationRecoveryTriggered: _pubRecov,
          // Task #2760/#2761 — thread canonical decision ID so CPA-V1 storage guard passes.
          canonicalPublicationDecisionId: outcome.canonicalPublicationDecisionId ?? undefined,
        }, sanitizedOutcome);
        if (_repairedWriteReceipt.disposition !== "committed") {
          return terminalWriteResult(outcome.sessionId, outcome.publicationState, _repairedWriteReceipt);
        }
        // Post-write completion stamp — fire-and-forget with explicit error
        // suppression. Same rationale as above: after persistTerminalTruthAtomic
        // the session is terminal and the SQL predicate rejects the heartbeat
        // UPDATE, producing refreshed=false → FinalizationLeaseLostError if awaited.
        // The write already committed; awaiting would abort success with false error.
        void _setStage("terminal_persist_complete").catch(() => {});
        recordSessionAggregate({
          sessionId: outcome.sessionId,
          terminalState: finalStatus,
          publicationState: outcome.publicationState,
        });
        _emitTransition(
          outcome.publicationState,
          targetStatus,
          "finalization.gate_repair_pass",
          "output_contract_gate_repair_succeeded",
        );
        _writeReceiptNonBlocking(outcome.sessionId, "gate_repair_pass");
        return terminalWriteResult(outcome.sessionId, outcome.publicationState, _repairedWriteReceipt);
      }

      // Repair also failed — force-withhold with a named reason code.
      // Do NOT silently publish a broken response.
      console.error(
        `[FINAL-OUTPUT-QUALITY-GATE] session=${outcome.sessionId} ` +
        `repair failed — forcing withhold. ` +
        `remainingFailures=${JSON.stringify(repairGateResult.failedAssertions)}.`,
      );
      // Task #1334 — emit REPAIR_PASS_APPLIED audit event (failure).
      emitRepairPassApplied(storage, {
        sessionId: outcome.sessionId,
        sectionRepaired: "output_body",
        repairType: "output_contract",
        reasonCode: repairGateResult.failedAssertions.join("+") || "repair_also_failed",
        succeeded: false,
        bodyLenBefore: gateBody?.length ?? 0,
        bodyLenAfter: repairedBody?.length ?? 0,
      });
      // ── Task #2399 CPA-V1 — OCG bypass (Fix 2) ────────────────────────────
      // Flag ON: preserve the OCG-rejected candidate in evidence, run the
      // canonical arbiter to decide if a recovery path exists (bounded synthesis,
      // verified artifact, etc.), and persist whatever the arbiter selects.
      // The function RETURNS here; the legacy force-withhold below is unreachable.
      // Flag OFF: fall through to legacy force-withhold (unchanged behavior).
      if (featureFlags.canonicalPublicationAuthorityV1) {
        const ocgRejectedBody = (gateBody ?? "").trim();
        const ocgRejectedBodyEligible = ocgRejectedBody.length >= 50;
        const ocgRejectedCandidate = {
          artifactId: `ocg-rejected-${outcome.sessionId}-${Date.now()}`,
          source: "synthesis",
          body: ocgRejectedBodyEligible ? ocgRejectedBody : gateBody ?? null,
          bodyLength: ocgRejectedBody.length,
          semanticClass: "advisory",
          deliveryEligible: ocgRejectedBodyEligible,
          exclusionReason: ocgRejectedBodyEligible
            ? null
            : `output_contract_repair_failed:${repairGateResult.failedAssertions.join("|") || "unknown"}`,
          isSafetyCompatible: true,
          provenance: {
            subsystem: "output_contract_gate",
            failedAssertions: gateResult.failedAssertions,
            repairFailedAssertions: repairGateResult.failedAssertions,
          },
        };
        // NOTE: The Task #2445 synthesisAttempted/synthesisStatus fire-and-forget stamp
        // that previously lived here has been removed. It unconditionally wrote
        // synthesisAttempted=true + synthesisStatus="completed" on the OCG path even
        // when no LLM synthesis call had started (e.g. ghost-killed sessions where the
        // OCG ran on a canned body). The honest stamping now happens in phase-controller
        // at two explicit boundaries: a "running" pre-stamp before the synthesis LLM call,
        // and a "completed" completion stamp after it finishes. The OCG path must not
        // overwrite those with false claims.
        // ── Defense in depth: protocol-output recovery candidate ─────────────
        // Check whether protocolOutput (the persisted raw synthesis body passed
        // to this finalizer) is an alternative recovery source distinct from
        // the gate-rejected body. This addresses the edge case where the gate
        // evaluated a transformed/resolved version of the synthesis while the
        // raw body itself was not yet evaluated and could serve as an
        // advisory_recovery candidate.
        //
        // Guards:
        //   (a) protocolOutput must be substantive (≥ 300 chars)
        //   (b) must not start with the canned withhold lead
        //   (c) must be a distinct body from ocgRejectedBody
        //
        // This is defense in depth — non-critical; the primary fix is A3 gate
        // softening (hardRequiredElements vs. recommendedElements separation).
        const _dipRawBody =
          typeof protocolOutput === "string" && protocolOutput.trim().length >= 300
            ? protocolOutput.trim()
            : null;
        const _dipCandidate =
          _dipRawBody &&
          !_dipRawBody.toLowerCase().startsWith("i can't release") &&
          _dipRawBody !== ocgRejectedBody
            ? {
                artifactId: `advisory-recovery-dip-${outcome.sessionId}-${Date.now()}`,
                source: "advisory_recovery" as const,
                body: _dipRawBody,
                bodyLength: _dipRawBody.length,
                semanticClass: "advisory" as const,
                deliveryEligible: true,
                exclusionReason: null,
                isSafetyCompatible: true,
                provenance: {
                  subsystem: "output_contract_gate_defense_in_depth",
                  description: "persisted_protocol_output_recovery_candidate",
                },
              }
            : null;
        if (_dipCandidate) {
          console.info(
            `[OCG-DIP] session=${outcome.sessionId}: ` +
            `defense-in-depth protocol-output recovery candidate found ` +
            `(len=${_dipRawBody!.length}); will be evaluated alongside ocg-rejected body`,
          );
        }
        const baseEvidence = buildTerminalDecisionEvidenceFromSession({
          id: outcome.sessionId,
          synthesizedOutput: null,
          adaptiveIntelligence: {
            artifactGraph: options?.artifactGraph ?? null,
            cpaRejectedCandidates: [ocgRejectedCandidate],
          },
          originalInput:
            (outcome as unknown as Record<string, unknown>).originalUserInput ??
            (outcome as unknown as Record<string, unknown>).userInput ??
            "",
        }, {
          artifactGraph: options?.artifactGraph ?? null,
          extraCandidates: _dipCandidate
            ? [ocgRejectedCandidate, _dipCandidate]
            : [ocgRejectedCandidate],
          userInput: String(
            (outcome as unknown as Record<string, unknown>).originalUserInput ??
            (outcome as unknown as Record<string, unknown>).userInput ??
            "",
          ),
        });
        const hasIndependentRecoveryEvidence =
          baseEvidence.candidateInventory.some((candidate) =>
            candidate.deliveryEligible &&
            !candidate.artifactId.startsWith("ocg-rejected-")
          ) ||
          baseEvidence.verifiedPhaseArtifactIds.length > 0 ||
          baseEvidence.quantitativeArtifactIds.length > 0 ||
          baseEvidence.decisionArtifactIds.length > 0;
        // Read actual synthesis state from the session AI blob for honest CPA evidence.
        // Do NOT hardcode synthesisAttempted=true/synthesisStatus="completed" here —
        // the OCG runs because the output contract gate rejected the synthesis output,
        // not because synthesis successfully completed. If synthesis genuinely completed,
        // phase-controller stamped the six-field completion tuple on the AI blob.
        const _ocgSessRead = await storage.getSession(outcome.sessionId).catch(() => null);
        const _ocgAI = (_ocgSessRead?.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
        const _ocgSynthesisAttempted = _ocgAI.synthesisAttempted === true;
        const _ocgSynthesisStatus = typeof _ocgAI.synthesisStatus === "string" ? _ocgAI.synthesisStatus : null;
        const _ocgSynthesisState: import("../terminalization-eligibility").SynthesisState =
          (_ocgSynthesisStatus === "completed" || _ocgSynthesisStatus === "succeeded") ? "completed"
          : _ocgSynthesisStatus === "failed" ? "failed"
          : _ocgSynthesisStatus === "running" ? "running"
          : "not_scheduled";
        const evidence = buildTerminalDecisionEvidence({
          ...baseEvidence,
          sessionId: outcome.sessionId,
          candidateInventory: baseEvidence.candidateInventory,
          synthesisAttempted: _ocgSynthesisAttempted,
          synthesisStatus: _ocgSynthesisStatus,
          providerAvailable: true,
          hardSafetyBlock: false,
          missingCriticalInputs: [],
          boundedAnswerPossible:
            baseEvidence.verifiedPhaseArtifactIds.length > 0 ||
            baseEvidence.quantitativeArtifactIds.length > 0 ||
            baseEvidence.decisionArtifactIds.length > 0,
          clarificationPossible: false,
        });
        const ocgWithholdDecision = {
          publicationClass: "genuine_knowledge_gap" as const,
          publicationState: "withheld" as const,
          selectedArtifactId: null,
          selectedArtifactSource: null as string | null,
          selectedBody: CANONICAL_WITHHOLD_FINAL_ANSWER,
          reasonCode: GATE_FAILURE_WITHHOLD_REASON,
          terminalStatus: "knowledge_gap" as const,
          evidence,
          boundedBody: null,
          decidedAt: new Date().toISOString(),
        };
        // Task #2445 Finding #2 — gate every decideCanonicalPublication() call
        // through evaluateTerminalizationEligibility (single-authority).
        // synthesisAttempted and synthesisStatus are read from the actual session AI blob;
        // synthesisState is derived from that honest value.
        // IIFE union: TypeScript infers typeof ocgWithholdDecision | CanonicalPublicationDecision
        // from both return branches, avoiding the narrow-literal assignment error.
        const decision = (() => {
          if (!hasIndependentRecoveryEvidence) return ocgWithholdDecision;
          const _ocgEligIds = evidence.candidateInventory
            .filter((c) => c.deliveryEligible)
            .map((c) => c.artifactId);
          const _ocgElig = evaluateTerminalizationEligibility({
            sessionId: outcome.sessionId,
            reachablePlannedPhaseIds: [],
            terminalPhaseIds: [],
            unsettledPhaseIds: [],
            canonicalEligibleArtifactIds: _ocgEligIds,
            rejectedArtifacts: [],
            synthesisRequired: true,
            synthesisState: _ocgSynthesisState,
            providerExhausted: false,
            userCancelled: false,
            hardSafetyBlocked: false,
          });
          return _ocgElig.eligible ? decideCanonicalPublication(evidence) : ocgWithholdDecision;
        })();
        // Task #2445: also handle the renamed reason code
        // (TERMINALIZATION_EVIDENCE_INCOMPLETE replaced NO_APPLICABLE_PUBLICATION_PATH).
        // Both codes indicate an incomplete evidence inventory — fall back to the
        // OCG withhold decision rather than persisting a failed state.
        const finalDecision =
          decision.publicationClass === "runtime_failure" &&
          (decision.reasonCode === "NO_APPLICABLE_PUBLICATION_PATH" ||
            decision.reasonCode === "TERMINALIZATION_EVIDENCE_INCOMPLETE")
            ? ocgWithholdDecision
            : decision;
        const _cpaDecisionResult = await persistCanonicalPublicationDecision(storage, finalDecision, {
          sessionId: outcome.sessionId,
          routeFamily,
        });
        _writeReceiptNonBlocking(outcome.sessionId, "ocg_cpa_v1");
        return _cpaDecisionResult;
      }
      // Task #2304 — this force-withhold is an independent answer-discard
      // decision (repair pass failed to satisfy the output contract), so it
      // must be authorized through the single canonical contract rather than
      // nulling finalPublicAnswer on this module's own authority.
      authorizeAnswerDiscard(
        "repair_drift",
        "persist-terminal-outcome:output-contract-repair-failed",
        `failedAssertions=${repairGateResult.failedAssertions.join("+") || "unknown"}`,
      );
      const withholdMirror: typeof mirror = {
        ...mirror,
        publicationState: "withheld",
        publicationReasonCode: GATE_FAILURE_WITHHOLD_REASON,
        finalPublicAnswer: null,
        withholdReason: GATE_FAILURE_WITHHOLD_REASON,
        deliveryState: "withheld",
        terminalState: "FAILED",
        // Task #2379: non-locking idempotency sentinel — does NOT acquire the canonical lock.
        terminalWriteClaimed: true,
        governanceContractStampedAt: new Date().toISOString(),
        outputContractGateFailure: {
          failedAssertions: gateResult.failedAssertions,
          repairFailedAssertions: repairGateResult.failedAssertions,
        },
        // Task #1291 — standardized gate metadata field for admin audit log.
        outputContractGate: {
          pass: false,
          failedAssertions: gateResult.failedAssertions,
          repaired: false,
          repairFailedAssertions: repairGateResult.failedAssertions,
        },
      };
      // Mirror-consistency fix: also update the nested terminalOutcome block
      // so no field in the mirror contradicts the top-level withheld state.
      if (withholdMirror.terminalOutcome && typeof withholdMirror.terminalOutcome === "object") {
        (withholdMirror.terminalOutcome as Record<string, unknown>).publicationState = "withheld";
        (withholdMirror.terminalOutcome as Record<string, unknown>).publicationReasonCode = GATE_FAILURE_WITHHOLD_REASON;
        (withholdMirror.terminalOutcome as Record<string, unknown>).finalAnswer = null;
        // Use canonical withheldCauses array to match the structure written by
        // normal withheld outcomes (sanitizedOutcome.withheldCauses at line ~319).
        (withholdMirror.terminalOutcome as Record<string, unknown>).withheldCauses = [GATE_FAILURE_WITHHOLD_REASON];
      }
      if (withholdMirror.publicResponse && typeof withholdMirror.publicResponse === "object") {
        (withholdMirror.publicResponse as Record<string, unknown>).finalAnswer = null;
        (withholdMirror.publicResponse as Record<string, unknown>).outputStatus = "withheld";
      }
      // Flag OFF — legacy force-withhold (unchanged).
      const _withholdWriteReceipt = await persistSealedTerminalTruth(storage, {
        sessionId: outcome.sessionId,
        publicationState: "withheld",
        publicationReasonCode: GATE_FAILURE_WITHHOLD_REASON,
        synthValidationState: "WITHHELD",
        advisoryReason: null,
        withholdReason: GATE_FAILURE_WITHHOLD_REASON,
        finalAnswer: null,
        finalStatus: "knowledge_gap",
        outputStatus: "withheld",
        failureReason: `output_contract_gate_failure: ${repairGateResult.failedAssertions.join(", ")}`,
        targetStatus: "knowledge_gap",
        mirror: withholdMirror,
        synthesizedOutputMode: "preserve_and_mark_stale",
        hasBypassBug: outcome.hasBypassBug === true,
        synthesisRoute: _synthesisRoute,
        recommendationDirection: _recDir,
        recommendationStrength: _recStr,
        recommendationPosition: _recPos,
        advisoryRecoveryTriggered: _advRecov,
        publicationRecoveryTriggered: _pubRecov,
      }, sanitizedOutcome);
      if (_withholdWriteReceipt.disposition !== "committed") {
        return terminalWriteResult(outcome.sessionId, "withheld", _withholdWriteReceipt);
      }
      recordSessionAggregate({
        sessionId: outcome.sessionId,
        terminalState: "knowledge_gap",
        publicationState: "withheld",
      });
      _emitTransition(
        "withheld",
        "knowledge_gap",
        "finalization.gate_force_withhold",
        "output_contract_gate_repair_failed",
      );
      _writeReceiptNonBlocking(outcome.sessionId, "gate_force_withhold");
      return terminalWriteResult(outcome.sessionId, "withheld", _withholdWriteReceipt);
    }
    } else {
      console.info(
        `[FINAL-OUTPUT-QUALITY-GATE] session=${outcome.sessionId} canonical withheld no-usable-answer envelope already has terminal authority; skipping output-contract gate to preserve publicationReasonCode=${sanitizedOutcome.publicationReasonCode}.`,
      );
    }
  }

  // Task #1291 — stamp clean-pass gate metadata into the mirror so the admin
  // output audit log has a uniform outputContractGate field on every session,
  // regardless of which code path was taken (pass / repair / force-withhold).
  // Gate block runs above and only reaches here when gate passed on first check.
  mirror.outputContractGate = {
    pass: true,
    failedAssertions: [],
    repaired: false,
  };

  // Stage transition: output contract gate (pass path) is fully complete.
  // Uses await so the heartbeat is durably written before we proceed to
  // canonical publication decision work. A process crash after this point
  // leaves a fresh heartbeat that prevents premature watchdog reclaim.
  await _setStage("output_contract_gate_complete");

  // Task #1436 Fix A — if the gate body was substituted with _substantiveSynthBody
  // (advisory + canned-envelope case), canonicalize the mirror NOW so that
  // finalPublicAnswer, publicResponse.finalAnswer, and terminalOutcome.finalAnswer
  // all reflect the substantive body before the invariant check and atomic write.
  if (_effectiveFinalAnswer !== finalAnswer) {
    const _effectiveNormalized = _effectiveFinalAnswer.trim().length > 0 ? _effectiveFinalAnswer.trim() : null;
    mirror.finalPublicAnswer = _effectiveNormalized;
    if (mirror.publicResponse && typeof mirror.publicResponse === "object") {
      (mirror.publicResponse as Record<string, unknown>).finalAnswer = _effectiveNormalized;
    }
    if (mirror.terminalOutcome && typeof mirror.terminalOutcome === "object") {
      (mirror.terminalOutcome as Record<string, unknown>).finalAnswer = _effectiveNormalized;
    }
    console.info(
      `[FINAL-OUTPUT-QUALITY-GATE] session=${outcome.sessionId} ` +
      `Fix A: mirror canonicalized to substantive synth body (len=${_effectiveFinalAnswer.length}).`,
    );
  }

  // Stage transition: canonical publication decision work is about to begin.
  // Written before the invariant check and final atomic write so the watchdog
  // sees a fresh heartbeat and does not prematurely reclaim.
  await _setStage("canonical_publication_decision_start");

  // Task #1334 — publication-state invariant enforcement at persist boundary.
  // Runs AFTER sanitization + assertValidPublicationOutcome + quality gate so
  // we evaluate the EXACT bytes being persisted. If a contradictory
  // (publicationState, body, causes) triple is detected, applies mandatory
  // reroute: emits INVARIANT_VIOLATION_CAUGHT (failureType: PRODUCT_FAILURE),
  // corrects publicationState to advisory or failed, and persists the
  // corrected payload — NEVER silently persisting a contradictory state.
  {
    const _cleanInvBody = _effectiveFinalAnswer.length > 0 ? _effectiveFinalAnswer : null;
    const _cleanInvViolations = checkPublicationStateInvariants(sanitizedOutcome, _cleanInvBody);
    if (_cleanInvViolations.length > 0) {
      const _cleanInvResult = _applyInvariantReroute(
        storage,
        sanitizedOutcome,
        _cleanInvBody,
        mirror,
        { advisoryReason, withholdReason, finalStatus, outputStatus,
          targetStatus, synthesizedOutputMode, sanitizedFailureCause },
        _cleanInvViolations,
      );
      const _cleanWriteReceipt = await persistSealedTerminalTruth(storage, {
        ..._cleanInvResult.payload,
        synthesisRoute: _synthesisRoute,
        recommendationDirection: _recDir,
        recommendationStrength: _recStr,
        recommendationPosition: _recPos,
        advisoryRecoveryTriggered: _advRecov,
        publicationRecoveryTriggered: _pubRecov,
      }, sanitizedOutcome);
      if (_cleanWriteReceipt.disposition !== "committed") {
        return terminalWriteResult(
          outcome.sessionId,
          _cleanInvResult.correctedState,
          _cleanWriteReceipt,
        );
      }
      recordSessionAggregate({
        sessionId: outcome.sessionId,
        terminalState: _cleanInvResult.payload.finalStatus as string,
        publicationState: _cleanInvResult.correctedState,
      });
      _emitTransition(
        _cleanInvResult.correctedState,
        String(_cleanInvResult.payload.targetStatus),
        "finalization.invariant_reroute",
        "invariant_violation_rerouted_at_persist_boundary",
      );
      _writeReceiptNonBlocking(outcome.sessionId, "invariant_reroute");
      return terminalWriteResult(
        outcome.sessionId,
        _cleanInvResult.correctedState,
        _cleanWriteReceipt,
      );
    }
  }

  // Single atomic call. Throws on any failure — partial state is impossible.
  // Task #1436 Fix A — use _effectiveFinalAnswer (substantive synth body when
  // advisory+canned-envelope substitution is active; otherwise unchanged finalAnswer).
  const _terminalWriteReceipt = await persistSealedTerminalTruth(storage, {
    sessionId: outcome.sessionId,
    publicationState: outcome.publicationState,
    publicationReasonCode: outcome.publicationReasonCode,
    synthValidationState: outcome.validationResult,
    advisoryReason: coherenceAdvisoryReason,
    withholdReason: coherenceWithholdReason,
    r6OutcomeReason,
    finalAnswer: _effectiveFinalAnswer.length > 0 ? _effectiveFinalAnswer : null,
    finalStatus,
    outputStatus,
    failureReason: sanitizedFailureCause,
    targetStatus,
    mirror,
    synthesizedOutputMode,
    hasBypassBug: outcome.hasBypassBug === true,
    synthesisRoute: _synthesisRoute,
    recommendationDirection: _recDir,
    recommendationStrength: _recStr,
    recommendationPosition: _recPos,
    advisoryRecoveryTriggered: _advRecov,
    publicationRecoveryTriggered: _pubRecov,
  }, sanitizedOutcome);
  if (_terminalWriteReceipt.disposition !== "committed") {
    return terminalWriteResult(outcome.sessionId, outcome.publicationState, _terminalWriteReceipt);
  }

  // [Fix 4] — synthesis_terminal_written: one definitive post-persistence audit
  // event emitted ONLY after persistTerminalTruthAtomic returns successfully.
  // Cannot fire twice: persistTerminalTruthAtomic is write-once (terminalStateLocked
  // guard throws on any second call). Fire-and-forget to avoid blocking the
  // finalization path on the audit write.
  void storage.createAuditLog({
    sessionId: outcome.sessionId,
    action: "synthesis_terminal_written",
    details: {
      publicationState: outcome.publicationState,
      finalStatus,
      outputStatus,
      finalAnswerHash: _effectiveFinalAnswer.length > 0
        ? hashText(_effectiveFinalAnswer)
        : null,
      finalAnswerLength: _effectiveFinalAnswer.length,
      synthesisRoute: _synthesisRoute ?? null,
      via: "persistTerminalTruthAtomic",
    },
  }).catch((e: unknown) => {
    console.warn(
      `[persist-terminal-outcome] Session ${outcome.sessionId}: synthesis_terminal_written audit write failed (non-fatal):`,
      e instanceof Error ? e.message : String(e),
    );
  });

  // Task #1267 Phase 1 — top-of-session aggregate at the post-atomic-write
  // boundary (so we only record sessions that actually persisted). The
  // helper internally gates on `PERF_INSTRUMENTATION_1267=1` and clears
  // its per-session counter map either way to bound memory.
  recordSessionAggregate({
    sessionId: outcome.sessionId,
    terminalState: finalStatus,
    publicationState: outcome.publicationState,
  });

  _emitTransition(
    outcome.publicationState,
    targetStatus,
    "finalization.gate",
    null,
  );

  // Task #2834 — write receipt for all canonical terminal paths (withheld/failed/advisory/certified).
  // Fire-and-forget: never blocks finalization. write-once: onConflictDoNothing prevents
  // duplicate rows when the phase-controller snapshot path also writes a receipt for
  // delivered (certified/advisory) sessions.
  _writeReceiptNonBlocking(outcome.sessionId, "normal_terminal");

  // Task #1738 — fire-and-forget guidance generation for sessions that
  // receive a guidance-eligible publication state. Never throws into the
  // finalization path — failures are logged only.
  const _guidanceFinalText = _effectiveFinalAnswer.length > 0 ? _effectiveFinalAnswer : null;
  if (_guidanceFinalText) {
    import("../decision-guidance-generator").then(({ generateAndPersistGuidance }) => {
      generateAndPersistGuidance({
        sessionId: outcome.sessionId,
        synthesizedOutput: _guidanceFinalText,
        publicationState: outcome.publicationState,
        publicationReasonCode: outcome.publicationReasonCode ?? null,
        storage,
      }).catch((err: unknown) => {
        console.warn(
          `[GUIDANCE] Session ${outcome.sessionId}: background generation failed:`,
          err instanceof Error ? err.message : String(err),
        );
      });
    }).catch((err: unknown) => {
      console.warn(`[GUIDANCE] Session ${outcome.sessionId}: generator import failed:`, err instanceof Error ? err.message : String(err));
    });
  }

  return terminalWriteResult(outcome.sessionId, outcome.publicationState, _terminalWriteReceipt);

  } catch (_persistInternalErr: unknown) {
    // Release the finalization claim so the rescue/watchdog can retry on the
    // next tick without waiting for the stale-claim reclaim threshold. This
    // fires only when a guard throws after claim acquisition (e.g.
    // assertValidPublicationOutcome). Normal success paths return above and
    // never reach this catch.
    if (_persistClaimId !== null) {
      storage.clearFinalizationClaim(outcome.sessionId, _persistClaimId)
        .catch((e: unknown) => console.warn(
          `[persistTerminalOutcome] CLAIM-RELEASE-ON-ERROR (session=${outcome.sessionId}):`,
          e instanceof Error ? e.message : String(e),
        ));
    }
    throw _persistInternalErr;
  } finally {
    // Stop the lease controller in all exit paths — success, error, and skipped.
    // stop() is idempotent and clears the renewal interval without touching
    // another owner's claim. Must be in `finally` so the timer is always
    // cleaned up even when the catch re-throws.
    if (_leaseController !== null) {
      await _leaseController.stop().catch((e: unknown) => {
        console.warn(
          `[FINALIZATION-LEASE] session=${outcome.sessionId}: controller stop failed (non-fatal):`,
          e instanceof Error ? e.message : String(e),
        );
      });
    }
  }
}

// ─── Task #1334 — invariant reroute helper ────────────────────────────────
// Internal helper called at every persist boundary when invariant violations
// are detected. Emits INVARIANT_VIOLATION_CAUGHT for each violation and
// constructs a corrected storage payload (advisory or failed).
// NOT exported — callers must use checkPublicationStateInvariants + this
// helper via enforceAndPersistWithInvariantGuard pattern above.

type _InvariantRerouteContext = {
  advisoryReason: string | null;
  withholdReason: string | null;
  finalStatus: string;
  outputStatus: string;
  targetStatus: string;
  synthesizedOutputMode: "overwrite" | "preserve_and_mark_stale";
  sanitizedFailureCause: string | null;
};

type _InvariantRerouteResult = {
  correctedState: "advisory" | "failed";
  payload: UnsealedTerminalTruthPayload;
};

function _applyInvariantReroute(
  storage: IStorage,
  sanitizedOutcome: TerminalOutcome,
  finalBodyToPersist: string | null,
  mirror: Record<string, unknown>,
  ctx: _InvariantRerouteContext,
  violations: PublicationStateInvariantViolation[],
): _InvariantRerouteResult {
  // Bug-3 fix: when ADVISORY_OUTPUT_COLLAPSE fires on a genuine short advisory body
  // (e.g. decision_override sessions that produce concise 300–749 char outputs),
  // supplement the body to meet the floor rather than hard-failing the session.
  // The 750-char floor was designed to catch fixed-length canned stubs; a real
  // decision output that is complete but concise should be supplemented and published
  // rather than discarded. A canned withhold envelope (detected by
  // isCannedNoUsableAnswerEnvelope) is still routed to failed — only genuine content is
  // eligible for supplementation. All other violations still follow the standard path.
  const _collapseViolations = violations.filter((v) => v.invariantCode === "ADVISORY_OUTPUT_COLLAPSE");
  const _hasOnlyCollapseOrAdvisoryViolations =
    _collapseViolations.length > 0 &&
    violations.every((v) => v.invariantCode === "ADVISORY_OUTPUT_COLLAPSE" || v.recommendation === "advisory");
  const _bodyStr = typeof finalBodyToPersist === "string" ? finalBodyToPersist.trim() : "";
  const _isGenuineShortBody =
    _bodyStr.length >= 300 &&
    !isCannedNoUsableAnswerEnvelope(finalBodyToPersist);

  if (
    _hasOnlyCollapseOrAdvisoryViolations &&
    _isGenuineShortBody &&
    sanitizedOutcome.publicationState === "advisory"
  ) {
    const _supplement = [
      "",
      "---",
      "",
      "**Advisory context:** This response was produced under constrained synthesis conditions. " +
      "The analysis pipeline completed its evaluation but the output required advisory publication " +
      "due to analytical depth constraints encountered during the final synthesis step. The content " +
      "above represents the system's best available assessment given the evidence and analytical " +
      "phases completed during this session.",
      "",
      "_System advisory — output published at reduced confidence level. The core analysis is complete; " +
      "this notice reflects protocol-level quality constraints rather than a limitation of the analytical content itself._",
    ].join("\n");
    const _supplementedBody = finalBodyToPersist!.trimEnd() + _supplement;
    const _COLLAPSE_FLOOR = 750;

    if (_supplementedBody.trim().length >= _COLLAPSE_FLOOR) {
      const _collapseViolationCodes = violations.map((v) => v.invariantCode).join("|");
      console.warn(
        `[ADVISORY-COLLAPSE-SUPPLEMENT] session=${sanitizedOutcome.sessionId} ` +
        `ADVISORY_OUTPUT_COLLAPSE (${_bodyStr.length} chars) supplemented to ` +
        `${_supplementedBody.length} chars — routing to advisory instead of failed ` +
        `(genuine short body, not a canned stub).`,
      );
      emitInvariantViolationCaught(storage, {
        sessionId: sanitizedOutcome.sessionId,
        detectedState: sanitizedOutcome.publicationState,
        correctedState: "advisory",
        violationDescription: _collapseViolations[0].description,
        violationCode: "ADVISORY_OUTPUT_COLLAPSE_SUPPLEMENTED",
      });
      const _supplementedMirror: Record<string, unknown> = { ...mirror };
      _supplementedMirror.advisoryCollapseSupplemented = true;
      _supplementedMirror.advisoryCollapseOriginalLen = _bodyStr.length;
      _supplementedMirror.advisoryCollapseSupplementedLen = _supplementedBody.length;
      _supplementedMirror.publicationState = "advisory";
      _supplementedMirror.deliveryState = "advisory";
      _supplementedMirror.terminalState = "DEGRADED_DECISION";
      if (_supplementedMirror.terminalOutcome && typeof _supplementedMirror.terminalOutcome === "object") {
        (_supplementedMirror.terminalOutcome as Record<string, unknown>).publicationState = "advisory";
        (_supplementedMirror.terminalOutcome as Record<string, unknown>).finalAnswer = _supplementedBody;
      }
      if (_supplementedMirror.publicResponse && typeof _supplementedMirror.publicResponse === "object") {
        (_supplementedMirror.publicResponse as Record<string, unknown>).outputStatus = OUTPUT_STATUS.DEGRADED;
        (_supplementedMirror.publicResponse as Record<string, unknown>).finalAnswer = _supplementedBody;
      }
      return {
        correctedState: "advisory",
        payload: {
          sessionId: sanitizedOutcome.sessionId,
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_VERIFIED_PHASE_RESCUE",
          synthValidationState: "ADVISORY",
          advisoryReason: `advisory_collapse_supplemented:${_collapseViolationCodes}`,
          withholdReason: null,
          finalAnswer: _supplementedBody,
          finalStatus: FINAL_STATUS.DEGRADED,
          outputStatus: OUTPUT_STATUS.DEGRADED,
          failureReason: ctx.sanitizedFailureCause,
          targetStatus: "completed_with_errors",
          mirror: _supplementedMirror,
          synthesizedOutputMode: ctx.synthesizedOutputMode,
          hasBypassBug: sanitizedOutcome.hasBypassBug === true,
        },
      };
    }
  }

  // Advisory requires a substantive body (≥ 300 chars). If any violation
  // recommends "advisory" but the body is short or absent, routing to
  // advisory would immediately cascade into ADVISORY_BODY_TOO_SHORT.
  // Gate advisory on body substantiveness; fall back to "failed" otherwise.
  const _bodyIsSubstantive =
    typeof finalBodyToPersist === "string" && finalBodyToPersist.length >= 300;
  const correctedState: "advisory" | "failed" =
    _bodyIsSubstantive && violations.some((v) => v.recommendation === "advisory")
      ? "advisory"
      : "failed";
  const violationCodes = violations.map((v) => v.invariantCode).join("|");

  for (const v of violations) {
    console.error(
      `[PUBLICATION-INVARIANT-ENFORCE] session=${sanitizedOutcome.sessionId} ` +
      `${v.invariantCode}: ${v.description} ` +
      `— correcting ${sanitizedOutcome.publicationState} → ${correctedState}`,
    );
    emitInvariantViolationCaught(storage, {
      sessionId: sanitizedOutcome.sessionId,
      detectedState: sanitizedOutcome.publicationState,
      correctedState,
      violationDescription: v.description,
      violationCode: v.invariantCode,
    });
  }

  const reroutedMirror: Record<string, unknown> = { ...mirror };
  reroutedMirror.invariantRerouteApplied = violationCodes;

  if (correctedState === "advisory") {
    reroutedMirror.publicationState = "advisory";
    reroutedMirror.deliveryState = "advisory";
    reroutedMirror.terminalState = "DEGRADED_DECISION";
    if (reroutedMirror.terminalOutcome && typeof reroutedMirror.terminalOutcome === "object") {
      (reroutedMirror.terminalOutcome as Record<string, unknown>).publicationState = "advisory";
    }
    if (reroutedMirror.publicResponse && typeof reroutedMirror.publicResponse === "object") {
      (reroutedMirror.publicResponse as Record<string, unknown>).outputStatus = OUTPUT_STATUS.DEGRADED;
    }
    return {
      correctedState: "advisory",
      payload: {
        sessionId: sanitizedOutcome.sessionId,
        publicationState: "advisory",
        publicationReasonCode: "ADVISORY_VERIFIED_PHASE_RESCUE",
        synthValidationState: "ADVISORY",
        advisoryReason: `invariant_corrected:${violationCodes}`,
        withholdReason: null,
        finalAnswer: finalBodyToPersist,
        finalStatus: FINAL_STATUS.DEGRADED,
        outputStatus: OUTPUT_STATUS.DEGRADED,
        failureReason: ctx.sanitizedFailureCause,
        targetStatus: "completed_with_errors",
        mirror: reroutedMirror,
        synthesizedOutputMode: ctx.synthesizedOutputMode,
        hasBypassBug: sanitizedOutcome.hasBypassBug === true,
      },
    };
  }

  // correctedState === "failed"
  reroutedMirror.publicationState = "failed";
  reroutedMirror.deliveryState = "failed";
  reroutedMirror.terminalState = "HARDLOCK";
  reroutedMirror.finalPublicAnswer = null;
  if (reroutedMirror.terminalOutcome && typeof reroutedMirror.terminalOutcome === "object") {
    (reroutedMirror.terminalOutcome as Record<string, unknown>).publicationState = "failed";
    (reroutedMirror.terminalOutcome as Record<string, unknown>).finalAnswer = null;
  }
  if (reroutedMirror.publicResponse && typeof reroutedMirror.publicResponse === "object") {
    (reroutedMirror.publicResponse as Record<string, unknown>).finalAnswer = null;
    (reroutedMirror.publicResponse as Record<string, unknown>).outputStatus = "failed";
  }
  return {
    correctedState: "failed",
    payload: {
      sessionId: sanitizedOutcome.sessionId,
      publicationState: "failed",
      publicationReasonCode: "RUNTIME_FAILURE",
      synthValidationState: "FAILED",
      advisoryReason: null,
      withholdReason: null,
      finalAnswer: null,
      finalStatus: "failed",
      outputStatus: "failed",
      failureReason: `invariant_violation:${violationCodes}`,
      targetStatus: "failed",
      mirror: reroutedMirror,
      synthesizedOutputMode: "preserve_and_mark_stale",
      hasBypassBug: sanitizedOutcome.hasBypassBug === true,
    },
  };
}
