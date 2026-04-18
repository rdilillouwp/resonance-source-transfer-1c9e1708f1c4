// ═══════════════════════════════════════════════════════════════════════════
// SESSION STATE TRANSITIONS — Task #760
//
// Explicit named functions for every interlayer transition. These are the
// recommended write path: callers should not assemble (status, finalStatus,
// outputStatus, failureReason) tuples by hand. The persistence layer also
// validates the resulting tuple via isCanonicalCombination so any caller
// that bypasses these helpers and writes a forbidden combination is
// rejected at the storage boundary.
// ═══════════════════════════════════════════════════════════════════════════

import { storage } from "../../storage";
import {
  SESSION_STATUS,
  FINAL_STATUS,
  OUTPUT_STATUS,
  type SessionStatus,
} from "../../../shared/session-state-machine";

export interface TerminalTransitionResult {
  status: SessionStatus;
}

/** The clean-completion path: synthesized output present, certification clean. */
export async function markSessionCompleted(sessionId: number, phaseIndex: number): Promise<TerminalTransitionResult> {
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.CERTIFIED, OUTPUT_STATUS.DELIVERED, null);
  await storage.updateSessionStatus(sessionId, SESSION_STATUS.COMPLETED, phaseIndex);
  return { status: SESSION_STATUS.COMPLETED };
}

/** Output is present and usable but certification was blocked or downgraded. */
export async function degradeSession(sessionId: number, phaseIndex: number, reason: string): Promise<TerminalTransitionResult> {
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.DEGRADED, OUTPUT_STATUS.DEGRADED, reason);
  await storage.updateSessionStatus(sessionId, SESSION_STATUS.COMPLETED_WITH_ERRORS, phaseIndex);
  return { status: SESSION_STATUS.COMPLETED_WITH_ERRORS };
}

/** Hard integrity violation — no deliverable will be produced. */
export async function hardlockSession(
  sessionId: number,
  phaseIndex: number,
  reason: string,
  reviewable: boolean = false,
): Promise<TerminalTransitionResult> {
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.HARDLOCKED, OUTPUT_STATUS.HARDLOCKED, reason);
  const target = reviewable ? SESSION_STATUS.HARDLOCKED_REVIEWABLE : SESSION_STATUS.HARDLOCKED;
  await storage.updateSessionStatus(sessionId, target, phaseIndex);
  return { status: target };
}

/** Deliberate ADES enforcement withhold — distinct from a failure. */
export async function withholdSession(sessionId: number, phaseIndex: number, reason: string): Promise<TerminalTransitionResult> {
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.KNOWLEDGE_GAP, OUTPUT_STATUS.WITHHELD, reason);
  await storage.updateSessionStatus(sessionId, SESSION_STATUS.KNOWLEDGE_GAP, phaseIndex);
  return { status: SESSION_STATUS.KNOWLEDGE_GAP };
}

/** Infrastructure-level / unexpected error path. */
export async function failSession(sessionId: number, phaseIndex: number, reason: string): Promise<TerminalTransitionResult> {
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.FAILED, OUTPUT_STATUS.FAILED, reason);
  await storage.updateSessionStatus(sessionId, SESSION_STATUS.FAILED, phaseIndex);
  return { status: SESSION_STATUS.FAILED };
}
