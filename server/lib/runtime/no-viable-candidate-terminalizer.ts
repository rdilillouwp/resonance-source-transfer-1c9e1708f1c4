import type { IStorage } from "../../storage";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import {
  buildNoViableCandidateStamp,
  NO_VIABLE_PHASE_CANDIDATES,
} from "./no-viable-candidate";

export type NoViableSynthesisDisposition =
  | "not_started_no_candidates"
  | "attempted_no_viable_candidate";

export interface TerminalizeNoViableCandidateInput {
  storage: IStorage;
  sessionId: number;
  source: string;
  userInput?: string | null;
  degradedRequiredPhases?: Array<{ phaseId: string; status: string }>;
  detail?: string | null;
  synthesisDisposition?: NoViableSynthesisDisposition;
}

export interface TerminalizeNoViableCandidateResult {
  publicationState: "withheld";
  reasonCode: string;
  canonicalPublicationDecisionId: string | null;
  idempotent: boolean;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

/**
 * Close a fully-disposed session whose synthesis/recovery inventory contains no
 * viable public answer. Human review is recorded as metadata, but it never
 * leaves the execution session alive.
 *
 * The root-cause stamp and terminal tuple are committed by the SAME canonical
 * terminal writer. There is no raw status fallback and no ambiguous first pass
 * through normal candidate arbitration that could accidentally lock an advisory
 * phase-artifact rescue before the withheld decision is persisted.
 */
export async function terminalizeNoViableCandidate(
  input: TerminalizeNoViableCandidateInput,
): Promise<TerminalizeNoViableCandidateResult> {
  const { storage, sessionId, source } = input;
  const current = await storage.getSession(sessionId);
  if (!current) throw new Error(`Session ${sessionId} not found during no-viable terminalization`);

  const currentAi = asRecord(current.adaptiveIntelligence);
  let currentCollectiveExecution =
    (currentAi.collectivePlanExecution && typeof currentAi.collectivePlanExecution === "object")
      ? currentAi.collectivePlanExecution
      : null;
  const collectivePlanExpected =
    currentAi.collectivePlanRequired === true ||
    (currentAi.collectivePhasePlan !== null && typeof currentAi.collectivePhasePlan === "object");

  // Reconcile the final ticket from durable phase records before terminalizing.
  // A stale progressive snapshot must not be frozen into the canonical terminal
  // envelope merely because the final group and H10 occurred close together.
  if (collectivePlanExpected) {
    const {
      deriveCollectivePlanExecutionSnapshotFromRecords,
      readCollectivePhasePlan,
      readCollectivePlanExecutionSnapshot,
    } = await import("./collective-plan-authority");
    const plan = readCollectivePhasePlan(currentAi);
    if (!plan) {
      throw new Error(
        `No-viable terminalization refused: session=${sessionId} requires a collective plan but none is readable`,
      );
    }
    const prior = readCollectivePlanExecutionSnapshot(currentAi);
    const [phaseExecutions, auditEvents] = await Promise.all([
      storage.getPhaseExecutions(sessionId).catch(() => []),
      storage.getAuditLogs(sessionId, 5000).catch(() => []),
    ]);
    const failureKind = prior?.status === "partial_infra_abort"
      ? "infra"
      : prior?.status === "partial_phase_failure"
        ? "phase"
        : null;
    currentCollectiveExecution = deriveCollectivePlanExecutionSnapshotFromRecords({
      plan,
      phaseExecutions,
      auditEvents,
      failureKind,
      source: "no_viable_candidate_terminalizer",
      error: prior?.error ?? null,
    });
  }
  if (
    collectivePlanExpected &&
    currentCollectiveExecution &&
    Array.isArray((currentCollectiveExecution as { missingPhaseIds?: unknown }).missingPhaseIds) &&
    ((currentCollectiveExecution as { missingPhaseIds: unknown[] }).missingPhaseIds.length > 0)
  ) {
    throw new Error(
      `No-viable terminalization refused before collective settlement: session=${sessionId} ` +
      `missing=${(currentCollectiveExecution as { missingPhaseIds: unknown[] }).missingPhaseIds.length}`,
    );
  }

  const existingDecisionId =
    typeof currentAi.canonicalPublicationDecisionId === "string"
      ? currentAi.canonicalPublicationDecisionId
      : null;

  // Idempotent re-entry: watchdog/foreground callers converge on the same
  // already-committed withheld tuple instead of attempting a second terminal write.
  if (
    current.publicationState === "withheld" &&
    currentAi.terminalStateLocked === true &&
    current.status !== "in_progress" &&
    current.status !== "finalizing"
  ) {
    return {
      publicationState: "withheld",
      reasonCode: current.publicationReasonCode ?? "WITHHELD_EMPTY_OR_INVALID",
      canonicalPublicationDecisionId: existingDecisionId,
      idempotent: true,
    };
  }
  if (currentAi.terminalStateLocked === true) {
    throw new Error(
      `No-viable terminalization conflict: session=${sessionId} already locked ` +
      `publicationState=${String(current.publicationState)} status=${String(current.status)}`,
    );
  }

  const nowIso = new Date().toISOString();
  const disposition = input.synthesisDisposition ?? "attempted_no_viable_candidate";
  const synthesisEvidence: Record<string, unknown> = disposition === "not_started_no_candidates"
    ? {
        synthesisAttempted: false,
        synthesisStatus: "skipped_with_reason",
        synthesisSkippedReason: NO_VIABLE_PHASE_CANDIDATES,
      }
    : {
        synthesisAttempted: true,
        synthesisStatus: "failed",
        synthesisFinishedAt: nowIso,
      };

  const stamp = {
    ...buildNoViableCandidateStamp(source, nowIso),
    noViableCandidateDeclared: true,
    synthesisFailureClass: "no_viable_candidate",
    synthesisFailureDetail: input.detail ?? null,
    noViableCandidateTerminalizationStartedAt: nowIso,
    noViableCandidateTerminalizedAt: nowIso,
    noViableCandidateTerminalizationSource: source,
    noViableCandidateTerminalizationFallbackUsed: false,
    degradedRequiredPhases: input.degradedRequiredPhases ?? [],
    ...synthesisEvidence,
  } satisfies Partial<AdaptiveIntelligenceShape> & Record<string, unknown>;

  await storage.createAuditLog({
    sessionId,
    action: "no_viable_candidate_declared",
    details: {
      source,
      reasonCode: NO_VIABLE_PHASE_CANDIDATES,
      humanEvaluationRequired: true,
      synthesisDisposition: disposition,
      degradedRequiredPhases: input.degradedRequiredPhases ?? [],
      at: nowIso,
    },
  }).catch(() => {});

  // Persist the canonical withheld tuple directly and idempotently.
  const { forceCanonicalWithheldForSession } = await import(
    "./terminal-outcome/canonical-publication-decision"
  );
  const persisted = await forceCanonicalWithheldForSession(storage, sessionId, {
    userInput: input.userInput ?? null,
    reasonCode: "WITHHELD_EMPTY_OR_INVALID",
    source,
    synthesisDisposition: disposition,
    evidenceMirror: stamp,
  });
  if (!persisted.persisted) {
    await storage.createAuditLog({
      sessionId,
      action: "no_viable_candidate_terminalization_failed",
      details: {
        source,
        error: persisted.error,
        synthesisDisposition: disposition,
        at: new Date().toISOString(),
      },
    }).catch(() => {});
    throw new Error(`No-viable-candidate terminalization failed: ${persisted.error}`);
  }

  const fresh = await storage.getSession(sessionId);
  const freshAi = asRecord(fresh?.adaptiveIntelligence);
  if (
    fresh?.publicationState !== "withheld" ||
    fresh?.status === "in_progress" ||
    fresh?.status === "finalizing" ||
    freshAi.terminalStateLocked !== true
  ) {
    throw new Error(
      `No-viable terminal write did not converge: session=${sessionId} ` +
      `status=${String(fresh?.status)} publicationState=${String(fresh?.publicationState)} ` +
      `terminalStateLocked=${String(freshAi.terminalStateLocked)}`,
    );
  }

  const finalizationClaimId =
    typeof current.finalizationClaimedBy === "string" ? current.finalizationClaimedBy : null;
  if (finalizationClaimId) {
    await storage.clearFinalizationClaim(sessionId, finalizationClaimId).catch(async (error: unknown) => {
      await storage.createAuditLog({
        sessionId,
        action: "no_viable_candidate_finalization_claim_release_failed",
        details: {
          source,
          claimId: finalizationClaimId,
          error: error instanceof Error ? error.message : String(error),
          at: new Date().toISOString(),
        },
      }).catch(() => {});
    });
  }

  await storage.createAuditLog({
    sessionId,
    action: "no_viable_candidate_terminalized",
    details: {
      source,
      publicationState: "withheld",
      reasonCode: persisted.reasonCode,
      canonicalPublicationDecisionId: persisted.decisionId,
      synthesisDisposition: disposition,
      at: new Date().toISOString(),
    },
  }).catch(() => {});

  return {
    publicationState: "withheld",
    reasonCode: persisted.reasonCode,
    canonicalPublicationDecisionId: persisted.decisionId,
    idempotent: false,
  };
}
