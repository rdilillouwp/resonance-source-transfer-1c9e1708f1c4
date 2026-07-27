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
import { writeCanonicalTerminalStatus } from "./four-layer-contract";
import type { AuditLogDetails } from "@shared/schema";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

/**
 * Minimal storage surface needed by the safety net. Defined locally so
 * tests can supply a typed in-memory mock without dragging in the full
 * IStorage contract (which transitively imports the entire schema).
 */
export interface SafetyNetStorage {
  getSession(sessionId: number): Promise<{ adaptiveIntelligence?: unknown } | null | undefined>;
  updateSessionAdaptiveIntelligence(sessionId: number, ai: Record<string, unknown>): Promise<unknown>;
  createAuditLog(entry: {
    sessionId: number;
    action: string;
    details?: AuditLogDetails | null;
  }): Promise<unknown>;
  // Required by `writeCanonicalTerminalStatus` on the route branch.
  updateSessionStatus(sessionId: number, status: string, phaseIndex: number): Promise<unknown>;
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
  /** Optional override so tests can inject a mocked
   *  `writeCanonicalTerminalStatus` and verify the call without standing
   *  up the four-layer contract's downstream consumers. */
  writeCanonicalTerminalStatusFn?: typeof writeCanonicalTerminalStatus;
}

export interface SafetyNetOutcome {
  /** Final classification used (route/infra). May differ from the input
   *  error's classification when the canonical-withhold write itself
   *  failed and the canonErr was promoted. */
  classification: PhaseLoopErrorClassification;
  /** What the safety net actually did. The IIFE / phase-controller
   *  wrappers use this to decide which downstream side-effects to run
   *  (e.g. failSession + tryRefundStandardRun for `failed_status`,
   *  tryRefundStandardRun + completion email for `route_withhold`). */
  action: "route_withhold" | "failed_status";
  /** Stack preview persisted on the failed-status branch — exposed so
   *  callers can also include it in their own logs. */
  stackPreview: string;
}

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
  const writeCanonical = inputs.writeCanonicalTerminalStatusFn ?? writeCanonicalTerminalStatus;

  // Mutable so the canonical-write-failure branch can promote a route
  // classification to infra without losing the canonErr attribution.
  let classification = classifyPhaseLoopError(err);
  let stack = err instanceof Error ? (err.stack ?? "<no stack>") : "<non-Error throw>";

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
      await writeCanonical({
        sessionId,
        reason: "hard_withhold",
        inputs: {
          hasDeliverable: false,
          hardWithheld: true,
          certificationBlocked: false,
          infrastructureFailed: false,
        },
        storage: storage as never, // four-layer-contract uses the full IStorage
        phaseIndex: lastPhaseIndex,
      });
      await storage
        .createAuditLog({
          sessionId,
          action: "phase_loop_safety_net_route_withhold",
          details: {
            errorClass: classification.errorClassName,
            matchedMarker: classification.matchedMarker,
            lastPhaseId,
            lastPhaseIndex,
            source,
          },
        })
        .catch((err: unknown) => console.warn('[PHASE-LOOP-SAFETY-NET] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
      return { classification, action: "route_withhold", stackPreview: previewStack(stack) };
    } catch (canonErr) {
      // Canonical-withhold write itself failed — that IS infra. Reclassify
      // with canonErr (NOT the original err) so the persisted attribution
      // points at the actual blocker.
      const canonClass = classifyPhaseLoopError(canonErr);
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
      infraFailure: {
        infraFailureClass: classification.matchedMarker,
        errorClassName: classification.errorClassName,
        errorMessage: classification.errorMessage.slice(0, 1000),
        lastPhaseId,
        lastPhaseIndex,
        stackPreview: previewStack(stack),
        capturedAt: new Date().toISOString(),
        source,
        originalClassification: classification.class,
      },
    });
  } catch (aiErr) {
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
        originalClassification: classification.class,
        source,
      },
    })
    .catch((err: unknown) => console.warn('[PHASE-LOOP-SAFETY-NET] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));

  // Task #1610 — Canonical terminal closure guarantee.
  // The infra branch must route through canonical terminal persistence so
  // publication_state is never left null. ensureCanonicalTerminalClosure
  // re-reads the session, skips if already closed, and falls back to a
  // failure envelope if the primary writeCanonicalTerminalStatus throws.
  // It never throws — any inner failure is audit-logged and swallowed.
  try {
    const { ensureCanonicalTerminalClosure } = await import("./terminal-closure");
    await ensureCanonicalTerminalClosure({
      sessionId,
      reason: "phase_loop_safety_net",
      source,
      phaseIndex: lastPhaseIndex,
    });
  } catch (closureErr) {
    // Belt-and-suspenders: ensureCanonicalTerminalClosure should never throw,
    // but if the dynamic import itself fails, log and continue so the caller
    // still receives the action token and can run its own side-effects.
    console.error(
      `[PHASE-LOOP-SAFETY-NET] Session ${sessionId}: ensureCanonicalTerminalClosure import/call failed:`,
      closureErr instanceof Error ? closureErr.message : String(closureErr),
    );
  }

  return { classification, action: "failed_status", stackPreview: previewStack(stack) };
}

function previewStack(stack: string): string {
  return stack.split("\n").slice(0, 12).join("\n");
}
