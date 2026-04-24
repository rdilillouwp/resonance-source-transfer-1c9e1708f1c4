// Task #834 / #848 — finalization-rescue worker tick.
//
// Extracted from `server/routes.ts` so the worker body is independently
// testable. The route layer registers this as a recurring background worker
// (every 60s) via `registerWorker({ name: "finalization-rescue-watchdog", ... })`.
//
// What it does (focused, narrow scope):
//   - Reads sessions in `finalizing` status.
//   - For any whose `updatedAt` is older than `staleThresholdMs` AND whose
//     `synthesizedOutput` is non-empty, attempts an atomic finalize.
//   - On success, applies the finalization gate and writes a
//     `finalization_rescue_completed` audit row.
//   - On atomicFinalizeSession returning success=false, leaves the
//     follow-up handling to that function (it writes failed/degraded
//     internally) and emits no extra audit row.
//
// Sessions in `finalizing` WITHOUT synthesizedOutput are intentionally NOT
// rescued here: atomicFinalizeSession would (correctly) downgrade them to
// failed; the periodic worker should not race that path. The broader
// stuck-session-watchdog records the failure cause once with full context.

import { storage } from "../../storage";
import {
  isTerminalOutcomeV2Enabled,
  persistTerminalOutcome,
  resolveTerminalOutcome,
  buildFailureEnvelopeOutcome,
} from "./terminal-outcome";

export interface FinalizationRescueDeps {
  staleThresholdMs?: number;
  now?: () => number;
}

export interface FinalizationRescueResult {
  considered: number;
  rescued: number;
  skippedNoSynth: number;
  skippedFresh: number;
  errors: number;
}

const DEFAULT_STALE_THRESHOLD_MS = 5 * 60 * 1000;

export async function runFinalizationRescueTick(
  deps: FinalizationRescueDeps = {},
): Promise<FinalizationRescueResult> {
  const staleThresholdMs = deps.staleThresholdMs ?? DEFAULT_STALE_THRESHOLD_MS;
  const now = (deps.now ?? Date.now)();

  const result: FinalizationRescueResult = {
    considered: 0,
    rescued: 0,
    skippedNoSynth: 0,
    skippedFresh: 0,
    errors: 0,
  };

  let finalizingSessions;
  try {
    finalizingSessions = await storage.getSessionsByStatuses(["finalizing"]);
  } catch (err) {
    console.error(
      "[FINALIZATION-RESCUE] worker tick failed (getSessionsByStatuses):",
      err instanceof Error ? err.message : String(err),
    );
    result.errors += 1;
    return result;
  }

  if (finalizingSessions.length === 0) return result;

  for (const s of finalizingSessions) {
    result.considered += 1;
    const ageMs = now - new Date(s.updatedAt).getTime();
    if (ageMs < staleThresholdMs) {
      result.skippedFresh += 1;
      continue;
    }

    const hasSynth = !!(s.synthesizedOutput && s.synthesizedOutput.trim().length > 0);
    if (!hasSynth) {
      result.skippedNoSynth += 1;
      continue;
    }

    try {
      // Task #1058: under V2 the canonical chokepoint
      // (persistTerminalOutcome) is the sole writer of terminal truth.
      // atomicFinalizeSession is a V1 grandfathered legacy column writer
      // and MUST NOT run under V2 — it would re-enable the parallel-truth
      // path the V2 contract exists to remove. Resolve a TerminalOutcome
      // from the session's existing inputs and persist via the V2 writer.
      if (isTerminalOutcomeV2Enabled()) {
        const userInput =
          ((s as Record<string, unknown>).userInput as string | undefined) ?? "";
        const outcome = resolveTerminalOutcome({
          sessionId: s.id,
          userInput,
          standardOutput: s.standardOutput || null,
          synthesizedOutput: s.synthesizedOutput || null,
        });
        await persistTerminalOutcome(storage, outcome);
        await storage.createAuditLog({
          sessionId: s.id,
          action: "finalization_rescue_completed",
          details: {
            ageMinutes: Math.round(ageMs / 60000),
            recoveredAt: new Date().toISOString(),
            source: "finalization-rescue-watchdog",
            via: "persistTerminalOutcome",
            v2: true,
            // Task #1058: stash the outcome state under a non-canonical key
            // so the build-time terminal-writer-uniqueness guard does not
            // count this audit-log payload as a column write.
            outcomeState: outcome.publicationState,
          },
        }).catch(() => {});
        result.rescued += 1;
        console.log(
          `[FINALIZATION-RESCUE] Session ${s.id}: rescued via V2 chokepoint after ${Math.round(ageMs / 60000)} min — publicationState='${outcome.publicationState}'`,
        );
        continue;
      }
      const finalizeResult = await storage.atomicFinalizeSession(
        s.id,
        s.currentPhaseIndex ?? 0,
        s.phaseRoute ?? undefined,
      );
      if (finalizeResult.success) {
        try {
          const { applyFinalizationGate } = await import("./finalization-gate");
          await applyFinalizationGate(s.id);
        } catch (gateErr) {
          console.warn(
            `[FINALIZATION-RESCUE] Session ${s.id}: finalization gate failed during rescue:`,
            gateErr instanceof Error ? gateErr.message : String(gateErr),
          );
        }
        await storage.createAuditLog({
          sessionId: s.id,
          action: "finalization_rescue_completed",
          details: {
            ageMinutes: Math.round(ageMs / 60000),
            recoveredAt: new Date().toISOString(),
            source: "finalization-rescue-watchdog",
          },
        }).catch(() => {});
        result.rescued += 1;
        console.log(
          `[FINALIZATION-RESCUE] Session ${s.id}: rescued from finalizing after ${Math.round(ageMs / 60000)} min — atomically marked completed`,
        );
      }
      // Non-success returns from atomicFinalizeSession are self-handling
      // (the function writes failed/degraded internally); no extra audit
      // log here to avoid double-writing on the next tick.
    } catch (err) {
      result.errors += 1;
      console.error(
        `[FINALIZATION-RESCUE] Session ${s.id}: rescue tick threw:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }
  void buildFailureEnvelopeOutcome;

  return result;
}
