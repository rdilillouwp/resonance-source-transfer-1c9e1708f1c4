import { storage } from "../../../storage";
import { db } from "../../../db";
import { sessions } from "@shared/schema";
import { sql, eq, and } from "drizzle-orm";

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
) {
  return db
    .update(sessions)
    .set({
      status: "failed",
      outputStatus: "failed",
      finalStatus: "failed",
      failureReason: reason,
      updatedAt: new Date(),
    })
    .where(and(eq(sessions.id, sessionId), sql`status IN ('in_progress', 'running')`))
    .returning({ id: sessions.id });
}
