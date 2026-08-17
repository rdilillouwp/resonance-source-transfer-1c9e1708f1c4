import { storage } from "../../../storage";
import { db } from "../../../db";
import { sessions } from "@shared/schema";
import { sql, eq, and } from "drizzle-orm";
import { z } from "zod";

const PHASE_PROGRESS_STATUS_RE = /^(?:in_progress|phase_\d+_(?:in_progress|started|completed|skipped))$/;
const PhaseProgressStatusSchema = z
  .string()
  .regex(
    PHASE_PROGRESS_STATUS_RE,
    "legacyWritePhaseProgressStatus accepts only non-terminal phase-progress strings (in_progress / phase_<n>_<lifecycle>); terminal statuses (failed / hardlocked / completed_with_errors / completed) must use legacyWriteSessionStatusColumns under a V2 gate.",
  );

export async function legacyWritePublicationStateColumns(
  sessionId: number,
  state: string,
  reasonCode: string,
  synthState: string,
  advisory: string | null,
  withhold: string | null,
  r6Reason: string | null = null,
) {
  return storage.updateSessionPublicationState(sessionId, {
    publicationState: state,
    publicationReasonCode: reasonCode,
    r6OutcomeReason: r6Reason,
    synthValidationState: synthState,
    advisoryReason: advisory,
    withholdReason: withhold,
  });
}

export async function legacyWriteFinalizationStatusColumns(
  sessionId: number,
  finalStat: string,
  outputStat: string,
  reason: string | null,
) {
  return storage.updateSessionFinalizationStatus(
    sessionId,
    finalStat,
    outputStat,
    reason,
  );
}

export async function legacyWriteSessionStatusColumns(
  sessionId: number,
  newStatus: string,
  phaseIndex: number,
) {
  return storage.updateSessionStatus(sessionId, newStatus, phaseIndex);
}

// Non-terminal phase-progress status writer. Used by phase-controller to
// propagate the existing session status (typically "in_progress") and bump
// `currentPhaseIndex` after a non-terminal phase completes. This is NOT a
// terminal-truth write and is exempt from the build-guard's per-callsite
// V2-gating requirement (HELPER_CALL_EXEMPT_NAMES in
// scripts/check-terminal-writer-uniqueness.ts).
//
// API-level enforcement of the V2 single-writer invariant: the input is
// validated against PhaseProgressStatusSchema before forwarding to storage.
// Any attempt to pass a terminal status (failed / hardlocked /
// completed_with_errors / completed) throws synchronously, closing the
// only path through which the exemption could be exploited to write
// terminal truth without a V2 gate. Callers that need to write a terminal
// session status must use legacyWriteSessionStatusColumns instead, which
// IS subject to the per-callsite gating requirement.
export async function legacyWritePhaseProgressStatus(
  sessionId: number,
  currentStatus: string,
  nextPhaseIndex: number,
) {
  PhaseProgressStatusSchema.parse(currentStatus);
  return storage.updateSessionStatus(sessionId, currentStatus, nextPhaseIndex);
}

export interface InjectableSessionStatusStorage {
  updateSessionStatus: (
    id: number,
    status: string,
    phaseIndex: number,
  ) => Promise<unknown>;
}

export async function legacyWriteSessionStatusColumnsVia(
  storageImpl: InjectableSessionStatusStorage,
  sessionId: number,
  newStatus: string,
  phaseIndex: number,
) {
  return storageImpl.updateSessionStatus(sessionId, newStatus, phaseIndex);
}

export async function legacyOrphanRecoveryFailedColumns(
  sessionId: number,
  reason: string,
  observedUpdatedAt?: Date,
) {
  // Task #2361: Strengthened SQL guards prevent overwriting a session that
  // already has canonical terminal authority (publication_state or
  // terminal_truth_snapshot written by a concurrent canonical writer).
  // Optional observedUpdatedAt enables CAS: the UPDATE fails (0 rows) if
  // any concurrent writer changed updated_at between the scan and this write.
  const conditions: Parameters<typeof and> = [
    eq(sessions.id, sessionId),
    sql`status IN ('in_progress', 'running')`,
    sql`publication_state IS NULL`,
    sql`terminal_truth_snapshot IS NULL`,
  ];
  if (observedUpdatedAt !== undefined) {
    conditions.push(eq(sessions.updatedAt, observedUpdatedAt));
  }
  return db
    .update(sessions)
    .set({
      status: "failed",
      outputStatus: "failed",
      finalStatus: "failed",
      failureReason: reason,
      // Task #1611: ensure publication_state is never left null for orphaned
      // sessions on the V1-only startup cleanup path. Under V2 this branch is
      // bypassed (legacyTerminalWriteShouldBypass() → true), but the guard is
      // kept so V1 rollback does not regress.
      publicationState: "failed",
      updatedAt: new Date(),
    })
    .where(and(...conditions))
    .returning({ id: sessions.id });
}
