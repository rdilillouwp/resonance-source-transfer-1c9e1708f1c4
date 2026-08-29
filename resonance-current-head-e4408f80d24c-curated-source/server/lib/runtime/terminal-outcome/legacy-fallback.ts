import { storage } from "../../../storage";
import type { PublicationStateWriteReceipt } from "../../../storage";
import { z } from "zod";
import { TERMINAL_GUARD_STATUS_SET } from "../status-taxonomy";

function retiredLegacyTerminalWriter(name: string, sessionId: number): never {
  throw new Error(
    `[TERMINAL-WRITER][P0] ${name}(${sessionId}) is retired. ` +
    `Terminal truth requires the canonical atomic decision/body receipt.`,
  );
}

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
): Promise<PublicationStateWriteReceipt> {
  void state; void reasonCode; void synthState; void advisory; void withhold; void r6Reason;
  return retiredLegacyTerminalWriter("legacyWritePublicationStateColumns", sessionId);
}

export async function legacyWriteFinalizationStatusColumns(
  sessionId: number,
  finalStat: string,
  outputStat: string,
  reason: string | null,
): Promise<void> {
  void finalStat; void outputStat; void reason;
  return retiredLegacyTerminalWriter("legacyWriteFinalizationStatusColumns", sessionId);
}

export async function legacyWriteSessionStatusColumns(
  sessionId: number,
  newStatus: string,
  phaseIndex: number,
): Promise<void> {
  void newStatus; void phaseIndex;
  return retiredLegacyTerminalWriter("legacyWriteSessionStatusColumns", sessionId);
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
  return legacyWriteSessionStatusColumnsVia(
    storage,
    sessionId,
    currentStatus,
    nextPhaseIndex,
  );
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
  if (TERMINAL_GUARD_STATUS_SET.has(newStatus as never) || newStatus === "degraded") {
    return retiredLegacyTerminalWriter("legacyWriteSessionStatusColumnsVia", sessionId);
  }
  return storageImpl.updateSessionStatus(sessionId, newStatus, phaseIndex);
}

export async function legacyOrphanRecoveryFailedColumns(
  sessionId: number,
  reason: string,
  observedUpdatedAt?: Date,
) {
  const current = await storage.getSession(sessionId);
  if (!current) return [];
  if (observedUpdatedAt && current.updatedAt?.getTime() !== observedUpdatedAt.getTime()) {
    return [];
  }
  const committed = await storage.markSessionFailedWithRetry(
    sessionId,
    current.currentPhaseIndex ?? -1,
    reason,
    1,
  );
  return committed ? [{ id: sessionId }] : [];
}
