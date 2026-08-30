/**
 * phase-loop-safety-net — Task #1226
 *
 * Pure, testable extraction of the two-class safety net logic that wraps
 * the public-run IIFE catch in `server/routes.ts` and the phase loop
 * inside `phase-controller.ts:runSessionToCompletionInner`.
 *
 * The safety net classifies an uncaught throw from the phase loop into
 * either "route" (known prompt/route exception → canonical hard_withhold
 * envelope) or "infra" (real infrastructure failure → finalStatus="failed"
 * with admin-only diagnostic attribution). See
 * `phase-loop-error-classifier.ts` for the classification rule.
 *
 * This module exists so the safety net is unit-testable without standing
 * up the full public-run HTTP handler. Both call sites delegate the
 * "what should happen" decision-tree to `handlePhaseLoopFailure`; they
 * keep their own surrounding glue (refund stage selection, completion
 * email, etc.) because those concerns vary per call site.
 */

import {
  classifyPhaseLoopError,
  type PhaseLoopErrorClassification,
} from "./phase-loop-error-classifier";
import type { AuditLogDetails } from "@shared/schema";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import {
  isSuccessfulTerminalTruthWriteReceipt,
  parseTerminalTruthWriteReceipt,
} from "@shared/terminal-write-receipt";
import { createHash } from "node:crypto";
import {
  appendFailureAuthoritySecondaryCause,
  classifyFailureAuthoritySecondaryStage,
  createFailureAuthorityEnvelope,
  type FailureAuthorityEnvelope,
  type FailureAuthoritySecondaryCause,
} from "@shared/failure-authority";

/**
 * Minimal storage surface needed by the safety net. Defined locally so
 * tests can supply a typed in-memory mock without dragging in the full
 * IStorage contract (which transitively imports the entire schema).
 */
export interface SafetyNetStorage {
  getSession(sessionId: number): Promise<{
    status?: string | null;
    publicationState?: string | null;
    terminalDecisionId?: string | null;
    terminalDecisionBodySha256?: string | null;
    adaptiveIntelligence?: unknown;
  } | null | undefined>;
  updateSessionAdaptiveIntelligence(sessionId: number, ai: Record<string, unknown>): Promise<unknown>;
  createAuditLog(entry: {
    sessionId: number;
    action: string;
    details?: AuditLogDetails | null;
  }): Promise<unknown>;
  // Retained only because terminal-closure's narrow compatibility surface
  // still exposes the generic writer; this safety net never invokes it.
  updateSessionStatus(sessionId: number, status: string, phaseIndex: number): Promise<unknown>;
  persistNonDeliveryTerminalDecision?(args: {
    sessionId: number;
    publicationState: "withheld" | "failed";
    terminalClass?: "failed" | "knowledge_gap" | "hardlocked" | "hardlocked_reviewable";
    failureReason: string | null;
    publicationReasonCode?: string;
    source: string;
    currentPhaseIndex?: number;
    standardError?: string;
    failureAuthority?: FailureAuthorityEnvelope;
  }): Promise<unknown>;
  appendTerminalFailureAuthoritySecondaryCause?(args: {
    sessionId: number;
    expectedCanonicalPublicationDecisionId: string;
    cause: FailureAuthoritySecondaryCause;
  }): Promise<FailureAuthorityEnvelope | null>;
}

export interface SafetyNetInputs {
  sessionId: number;
  err: unknown;
  lastPhaseIndex: number;
  lastPhaseId: string;
  /** Tag string identifying the call site; persisted on the audit log
   *  details + the infraFailure metadata so admins can tell whether the
   *  failure was caught by the IIFE or by the runSessionToCompletion
   *  wrapper. */
  source: string;
  storage: SafetyNetStorage;
}

export interface SafetyNetOutcome {
  /** Final classification used (route/infra). May differ from the input
   *  error's classification when the canonical-withhold write itself
   *  failed and the canonErr was promoted. */
  classification: PhaseLoopErrorClassification;
  /** Immutable classification of the failure that entered the safety net. */
  primaryClassification: PhaseLoopErrorClassification;
  /** Bounded failures encountered while trying to persist the primary outcome. */
  secondaryCauses: FailureAuthoritySecondaryCause[];
  /** Canonical primary plus every bounded secondary observed by this handler. */
  failureAuthority: FailureAuthorityEnvelope;
  /** What the safety net actually did. The IIFE / phase-controller
   *  wrappers use this to decide which downstream side-effects to run
   *  (e.g. failSession + tryRefundStandardRun for `failed_status`,
   *  tryRefundStandardRun + completion email for `route_withhold`). */
  action: "route_withhold" | "failed_status";
  /** Stack preview persisted on the failed-status branch — exposed so
   *  callers can also include it in their own logs. */
  stackPreview: string;
  /** True only when the exact non-delivery decision receipt and its empty
   * body hash were durably observed. Downstream refunds/notifications must
   * gate on this value, never merely on `action`. */
  terminalReceiptConfirmed: boolean;
}

const EMPTY_BODY_SHA256 = createHash("sha256").update("", "utf8").digest("hex");

/**
 * Top-level decision tree for an uncaught throw from the phase loop.
 *
 * Returns a SafetyNetOutcome describing what action was taken so the
 * caller can run the appropriate downstream side-effects (failSession,
 * refund, completion email). Persists:
 *   • canonical terminal status (hard_withhold) on the route branch
 *   • adaptiveIntelligence.infraFailure metadata on the infra branch
 *   • an audit log on both branches
 *
 * Notably, this function NEVER throws. Every internal failure (audit-log
 * write failure, AI metadata persistence failure, etc.) is logged and
 * swallowed so the surrounding IIFE never hits an unhandled rejection.
 */
export async function handlePhaseLoopFailure(inputs: SafetyNetInputs): Promise<SafetyNetOutcome> {
  const { sessionId, err, lastPhaseIndex, lastPhaseId, source, storage } = inputs;

  // Mutable so the canonical-write-failure branch can promote a route
  // classification to infra without losing the canonErr attribution.
  const primaryClassification = classifyPhaseLoopError(err);
  let classification = primaryClassification;
  const secondaryCauses: SafetyNetOutcome["secondaryCauses"] = [];
  const primaryContractIssues = Array.isArray((err as { issues?: unknown } | null)?.issues)
    ? (err as { issues: unknown[] }).issues.slice(0, 12)
    : [];
  let stack = err instanceof Error ? (err.stack ?? "<no stack>") : "<non-Error throw>";
  let failureAuthority = createFailureAuthorityEnvelope({
    terminal: primaryClassification.class === "route"
      ? {
          publicationState: "withheld",
          terminalClass: "hardlocked",
          publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
        }
      : {
          publicationState: "failed",
          terminalClass: "failed",
          publicationReasonCode: "RUNTIME_FAILURE",
        },
    primary: {
      class: primaryClassification.class,
      marker: primaryClassification.matchedMarker,
      errorClassName: primaryClassification.errorClassName,
      errorMessage: primaryClassification.errorMessage,
      contractIssues: primaryContractIssues,
    },
  });
  const appendSecondary = (
    fallbackStage: FailureAuthoritySecondaryCause["stage"],
    error: unknown,
  ): void => {
    failureAuthority = appendFailureAuthoritySecondaryCause(failureAuthority, {
      stage: classifyFailureAuthoritySecondaryStage(error, fallbackStage),
      errorClassName: error instanceof Error
        ? (error.name || error.constructor.name)
        : "UnknownError",
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    secondaryCauses.splice(0, secondaryCauses.length, ...failureAuthority.secondaryCauses);
  };
  const propagatedSecondaryCauses =
    err && typeof err === "object" && Array.isArray(
      (err as { secondaryCauses?: unknown }).secondaryCauses,
    )
      ? (err as { secondaryCauses: FailureAuthoritySecondaryCause[] }).secondaryCauses
      : [];
  for (const cause of propagatedSecondaryCauses) {
    if (
      cause &&
      typeof cause === "object" &&
      typeof cause.errorClassName === "string" &&
      typeof cause.errorMessage === "string"
    ) {
      failureAuthority = appendFailureAuthoritySecondaryCause(failureAuthority, cause);
    }
  }
  secondaryCauses.splice(0, secondaryCauses.length, ...failureAuthority.secondaryCauses);

  console.error(
    `[PHASE-LOOP-SAFETY-NET] Session ${sessionId} ` +
      `class=${classification.class} marker=${classification.matchedMarker} ` +
      `errorClass=${classification.errorClassName} ` +
      `lastPhaseIndex=${lastPhaseIndex} lastPhaseId=${lastPhaseId} ` +
      `source=${source} ` +
      `message="${classification.errorMessage.replace(/\n/g, " ").slice(0, 240)}"\n` +
      `[PHASE-LOOP-SAFETY-NET] stack:\n${stack}`,
  );

  // ─── Route branch: known prompt/route exception → canonical envelope ──
  if (classification.class === "route") {
    try {
      let terminalReceiptConfirmed = false;
      if (!storage.persistNonDeliveryTerminalDecision) {
        throw new Error("canonical non-delivery terminal writer unavailable");
      }
      const rawReceipt = await storage.persistNonDeliveryTerminalDecision({
        sessionId,
        publicationState: "withheld",
        terminalClass: "hardlocked",
        failureReason: classification.errorMessage,
        publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
        source: `phase-loop-safety-net.${source}`,
        currentPhaseIndex: lastPhaseIndex,
        standardError: classification.errorMessage,
        failureAuthority,
      });
      const receipt = parseTerminalTruthWriteReceipt(rawReceipt);
      if (
        !receipt ||
        !isSuccessfulTerminalTruthWriteReceipt(receipt) ||
        receipt.sessionId !== sessionId ||
        receipt.selectedBodySha256 !== EMPTY_BODY_SHA256
      ) {
        throw new Error("canonical hard-withhold terminal receipt was absent, conflicted, or invalid");
      }
      const durable = await storage.getSession(sessionId);
      terminalReceiptConfirmed =
        durable?.status === "hardlocked" &&
        durable.publicationState === "withheld" &&
        durable.terminalDecisionId === receipt.canonicalPublicationDecisionId &&
        durable.terminalDecisionBodySha256 === receipt.selectedBodySha256;
      if (!terminalReceiptConfirmed) {
        throw new Error("canonical hard-withhold receipt was not durably observed");
      }
      await storage
        .createAuditLog({
          sessionId,
          action: "phase_loop_safety_net_route_withhold",
          details: {
            errorClass: classification.errorClassName,
            matchedMarker: classification.matchedMarker,
            contractIssues: primaryContractIssues,
            lastPhaseId,
            lastPhaseIndex,
            source,
          },
        })
        .catch((err: unknown) => {
          appendSecondary("audit", err);
          console.warn('[PHASE-LOOP-SAFETY-NET] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err));
        });
      if (secondaryCauses.length > 0) {
        try {
          if (storage.appendTerminalFailureAuthoritySecondaryCause) {
            for (const cause of secondaryCauses) {
              const appended = await storage.appendTerminalFailureAuthoritySecondaryCause({
                sessionId,
                expectedCanonicalPublicationDecisionId: receipt.canonicalPublicationDecisionId,
                cause,
              });
              if (appended) failureAuthority = appended;
            }
          } else {
            const current = await storage.getSession(sessionId);
            const currentAi = (current?.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
            await storage.updateSessionAdaptiveIntelligence(sessionId, {
              ...currentAi,
              failureAuthority,
            });
          }
        } catch (error: unknown) {
          appendSecondary("diagnostic", error);
          console.warn(
            `[PHASE-LOOP-SAFETY-NET] Session ${sessionId}: route diagnostic persistence failed after confirmed terminal receipt (non-fatal):`,
            error instanceof Error ? error.message : String(error),
          );
        }
      }
      return {
        classification,
        primaryClassification,
        secondaryCauses,
        action: "route_withhold",
        stackPreview: previewStack(stack),
        terminalReceiptConfirmed,
        failureAuthority,
      };
    } catch (canonErr) {
      // Canonical-withhold write itself failed — that IS infra. Reclassify
      // with canonErr (NOT the original err) so the persisted attribution
      // points at the actual blocker.
      const canonClass = classifyPhaseLoopError(canonErr);
      appendSecondary("persistence", canonErr);
      const canonStack =
        canonErr instanceof Error ? (canonErr.stack ?? "<no stack>") : "<non-Error throw>";
      console.error(
        `[PHASE-LOOP-SAFETY-NET] Session ${sessionId}: canonical-withhold write failed; ` +
          `falling through to failSession path. ` +
          `canonical-write error class=${canonClass.errorClassName} ` +
          `marker=${canonClass.matchedMarker}:`,
        canonErr,
      );
      classification = {
        class: "infra",
        matchedMarker: `canonical_write_failure:${canonClass.matchedMarker}`,
        errorClassName: canonClass.errorClassName,
        errorMessage: `canonical_withhold_write_failed: ${canonClass.errorMessage}`,
      };
      stack = canonStack;
      // fall through to infra branch below
    }
  }

  // ─── Infra branch: real infrastructure failure ────────────────────────
  // NOTE: we do NOT call failSession() here — the caller (routes.ts IIFE
  // or phase-controller wrapper) does that. We only persist the
  // admin-only attribution + audit log so the test surface is the same
  // regardless of which call site invoked us.
  try {
    const existingSess = await storage.getSession(sessionId);
    const existingAi = (existingSess?.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      ...existingAi,
      failureAuthority,
      infraFailure: {
        infraFailureClass: classification.matchedMarker,
        errorClassName: classification.errorClassName,
        errorMessage: classification.errorMessage.slice(0, 1000),
        lastPhaseId,
        lastPhaseIndex,
        stackPreview: previewStack(stack),
        capturedAt: new Date().toISOString(),
        source,
        originalClassification: primaryClassification.class,
        primaryFailure: {
          class: primaryClassification.class,
          marker: primaryClassification.matchedMarker,
          errorClassName: primaryClassification.errorClassName,
          errorMessage: primaryClassification.errorMessage.slice(0, 1000),
          contractIssues: primaryContractIssues,
        },
        secondaryCauses: failureAuthority.secondaryCauses,
      },
    });
  } catch (aiErr) {
    appendSecondary("diagnostic", aiErr);
    console.error(
      `[PHASE-LOOP-SAFETY-NET] Session ${sessionId}: failed to persist infraFailure metadata:`,
      aiErr,
    );
  }
  await storage
    .createAuditLog({
      sessionId,
      action: "phase_loop_safety_net_infra_failure",
      details: {
        errorClass: classification.errorClassName,
        matchedMarker: classification.matchedMarker,
        lastPhaseId,
        lastPhaseIndex,
        originalClassification: primaryClassification.class,
        primaryFailureMarker: primaryClassification.matchedMarker,
        secondaryCauses,
        source,
      },
    })
    .catch((err: unknown) => {
      appendSecondary("audit", err);
      console.warn('[PHASE-LOOP-SAFETY-NET] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err));
    });

  // Task #1610 — Canonical terminal closure guarantee.
  // The infra branch must route through canonical terminal persistence so
  // publication_state is never left null. ensureCanonicalTerminalClosure
  // re-reads the session, skips if already closed, and falls back to a
  // failure envelope if the primary canonical non-delivery writer throws.
  // It never throws — any inner failure is audit-logged and swallowed.
  let terminalReceiptConfirmed = false;
  const secondaryCountBeforeClosure = failureAuthority.secondaryCauses.length;
  try {
    const { ensureCanonicalTerminalClosure } = await import("./terminal-closure");
    const closure = await ensureCanonicalTerminalClosure({
      sessionId,
      reason: "phase_loop_safety_net",
      source,
      phaseIndex: lastPhaseIndex,
      originalError: err,
      failureAuthority,
      _storage: storage,
    });
    terminalReceiptConfirmed = closure.persisted === true;
    if (closure.failureAuthority) {
      failureAuthority = closure.failureAuthority;
      secondaryCauses.splice(0, secondaryCauses.length, ...failureAuthority.secondaryCauses);
    }
  } catch (closureErr) {
    appendSecondary("terminal_closure", closureErr);
    // Belt-and-suspenders: ensureCanonicalTerminalClosure should never throw,
    // but if the dynamic import itself fails, log and continue so the caller
    // still receives the action token and can run its own side-effects.
    console.error(
      `[PHASE-LOOP-SAFETY-NET] Session ${sessionId}: ensureCanonicalTerminalClosure import/call failed:`,
      closureErr instanceof Error ? closureErr.message : String(closureErr),
    );
  }
  if (failureAuthority.secondaryCauses.length > secondaryCountBeforeClosure) {
    try {
      const current = await storage.getSession(sessionId);
      if (
        storage.appendTerminalFailureAuthoritySecondaryCause &&
        current?.terminalDecisionId
      ) {
        for (const cause of failureAuthority.secondaryCauses.slice(secondaryCountBeforeClosure)) {
          const appended = await storage.appendTerminalFailureAuthoritySecondaryCause({
            sessionId,
            expectedCanonicalPublicationDecisionId: current.terminalDecisionId,
            cause,
          });
          if (appended) failureAuthority = appended;
        }
      } else {
        const currentAi = (current?.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          ...currentAi,
          failureAuthority,
        });
      }
    } catch (diagnosticErr) {
      appendSecondary("diagnostic", diagnosticErr);
    }
  }

  return {
    classification,
    primaryClassification,
    secondaryCauses,
    action: "failed_status",
    stackPreview: previewStack(stack),
    terminalReceiptConfirmed,
    failureAuthority,
  };
}

function previewStack(stack: string): string {
  return stack.split("\n").slice(0, 12).join("\n");
}
