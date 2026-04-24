// terminal-writer-uniqueness-allow-file: Task #1058 — session-replay-engine
// READS session columns to project replay frames; it does NOT write terminal
// columns.
/**
 * Task #654: Replayable Session Engine
 *
 * At session finalization, captures replay data (input, routeType, phaseOutputs,
 * finalState, snapshot) into session_replay without modifying the original session.
 *
 * POST /admin/replay-session/:id re-runs classification under CURRENT system logic:
 *   1. Loads the stored replay record (DB read only).
 *   2. Re-constructs the TerminalTruthFinalState from stored snapshot fields.
 *   3. Calls buildTerminalTruthSnapshotFromFinalState() (pure, exported function)
 *      to recompute terminal class, benchmark eligibility, quality gate, integrity
 *      state, etc. under the CURRENT implementation — this is the regression surface.
 *   4. Diffs the recomputed snapshot against the stored original.
 *   5. Returns { newSnapshot, diffFromOriginal, changedFields[], regressionDetected }.
 *
 * ISOLATION: Zero DB writes during replay execution. All computation is in-memory.
 * The replay only reads from the replay record and the original session's AI data.
 *
 * Regression is detected when any of the semantic fields (terminalClass, benchmarkEligible,
 * qualityGateState, integrityState, certificationStatus, releaseStatus) differ between
 * the recomputed snapshot and the original stored snapshot.
 */

import { storage } from "../../storage";
import type { TerminalTruthSnapshot } from "./terminal-truth-snapshot";
import {
  buildTerminalTruthSnapshotFromFinalState,
  ForbiddenStateError,
  type TerminalTruthFinalState,
} from "./terminal-truth-snapshot";
import { diffSnapshots, type SnapshotDiffResult } from "./snapshot-diff";

export async function captureSessionReplayData(
  sessionId: number,
  snapshot: TerminalTruthSnapshot,
  input: string,
  routeType: string | null,
): Promise<void> {
  try {
    const session = await storage.getSession(sessionId);
    if (!session) {
      console.error(`[SESSION-REPLAY-ENGINE] Session ${sessionId}: not found, cannot capture replay data`);
      return;
    }

    const phaseExecutions = await storage.getPhaseExecutions(sessionId);

    const phaseOutputs = phaseExecutions.map(pe => ({
      phaseId: pe.phaseId,
      status: pe.status,
      retries: pe.retries,
      executionUnitId: pe.executionUnitId,
      providerUsed: pe.providerUsed,
      stepHash: pe.stepHash,
    }));

    const ai = (session.adaptiveIntelligence as Record<string, unknown>) || {};
    const completionTruthRecord = ai.completionTruth as Record<string, unknown> | undefined;
    const completionTruthVerdict = (completionTruthRecord?.verdict as string) || null;

    const finalState = {
      status: session.status,
      // terminal-write-allow: task-1058 replay reads original snapshot — no terminal-column DB write
      finalStatus: session.finalStatus,
      // terminal-write-allow: task-1058 replay reads original snapshot — no terminal-column DB write
      outputStatus: session.outputStatus,
      routeProfile: session.routeProfile,
      completionTruthVerdict,
    };

    await storage.upsertSessionReplay({
      sessionId,
      input: input.slice(0, 10000),
      routeType: routeType || null,
      phaseOutputs: phaseOutputs as unknown as Record<string, unknown>,
      finalState: finalState as unknown as Record<string, unknown>,
      terminalTruthSnapshot: snapshot as unknown as Record<string, unknown>,
    });
  } catch (err) {
    console.error(`[SESSION-REPLAY-ENGINE] Session ${sessionId}: capture error —`, err instanceof Error ? err.message : String(err));
  }
}

export interface ReplayResult {
  newSnapshot: Record<string, unknown> | null;
  diffFromOriginal: SnapshotDiffResult;
  changedFields: string[];
  regressionDetected: boolean;
}

const SEMANTIC_REGRESSION_FIELDS: ReadonlySet<string> = new Set([
  "terminalClass",
  "benchmarkEligible",
  "qualityGateState",
  "integrityState",
  "certificationStatus",
  "releaseStatus",
  "forbiddenStateViolation",
]);

export async function executeReplay(sessionId: number): Promise<ReplayResult> {
  const replayRecord = await storage.getSessionReplay(sessionId);
  if (!replayRecord) {
    throw new Error(`No replay record found for session ${sessionId}`);
  }

  const originalSnapshot = replayRecord.terminalTruthSnapshot as Record<string, unknown>;

  const session = await storage.getSession(sessionId);
  const ai = session ? ((session.adaptiveIntelligence as Record<string, unknown>) || {}) : {};
  const completionTruthRecord = ai.completionTruth as Record<string, unknown> | undefined;
  const completionTruthVerdict = (completionTruthRecord?.verdict as string) || null;

  const storedFinalState = replayRecord.finalState as Record<string, unknown>;

  const finalState: TerminalTruthFinalState = {
    sessionId,
    // terminal-write-allow: task-1058 replay reads original snapshot — no terminal-column DB write
    deliveryState: (originalSnapshot.deliveryState as TerminalTruthFinalState["deliveryState"]) ?? null,
    finalPublicAnswerExists: (originalSnapshot.finalPublicAnswerExists as boolean) ?? false,
    finalPublicAnswerSource: (originalSnapshot.finalPublicAnswerSource as string | null) ?? null,
    synthesizedOutputExists: (originalSnapshot.synthesizedOutputExists as boolean) ?? false,
    checkpointPassed: (originalSnapshot.checkpointPassed as boolean) ?? false,
    completionTruthPassed: (originalSnapshot.completionTruthPassed as boolean | null) ?? null,
    completionTruthVerdict: completionTruthVerdict
      || (storedFinalState.completionTruthVerdict as string | null)
      || null,
    terminalWarnings: (originalSnapshot.terminalWarnings as string[]) ?? [],
    advisoryWarnings: (originalSnapshot.advisoryWarnings as string[]) ?? [],
    integrityScore: (originalSnapshot.integrityScore as number) ?? 0,
    qualityGatePassed: (originalSnapshot.qualityGateState as string) === "pass",
    hasDegradedPhases: (originalSnapshot.hasDegradedPhases as boolean) ?? false,
    deliveredAt: (originalSnapshot.initialDeliveryAttemptAt as number) ?? Date.now(),
    initialDeliveryStatus: (originalSnapshot.initialDeliveryStatus as TerminalTruthFinalState["initialDeliveryStatus"]) ?? "unknown",
  };

  let recomputedSnapshot: TerminalTruthSnapshot;

  try {
    recomputedSnapshot = buildTerminalTruthSnapshotFromFinalState(finalState);
  } catch (err) {
    if (err instanceof ForbiddenStateError) {
      recomputedSnapshot = err.candidate;
    } else {
      console.error(`[SESSION-REPLAY-ENGINE] buildTerminalTruthSnapshotFromFinalState failed for session ${sessionId}:`, err instanceof Error ? err.message : String(err));
      throw new Error(`Replay recomputation failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const newSnapshotRecord: Record<string, unknown> = {
    ...recomputedSnapshot,
    replayOf: sessionId,
    replayedAt: new Date().toISOString(),
  };

  const diffResult = diffSnapshots(originalSnapshot, newSnapshotRecord);

  const regressionDetected = diffResult.changedFields.some(f => SEMANTIC_REGRESSION_FIELDS.has(f));

  console.log(`[SESSION-REPLAY-EXECUTED] originalSessionId=${sessionId} replaySessionId=none changedFields=${diffResult.changedFields.length} regressionDetected=${regressionDetected}`);

  return {
    newSnapshot: newSnapshotRecord,
    diffFromOriginal: diffResult,
    changedFields: diffResult.changedFields,
    regressionDetected,
  };
}
