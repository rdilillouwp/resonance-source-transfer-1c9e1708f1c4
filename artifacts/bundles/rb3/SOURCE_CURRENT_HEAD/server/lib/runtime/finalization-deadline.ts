/**
 * finalization-deadline.ts — Task #2454 (FIX 1)
 *
 * Arms a bounded-execution deadline for the finalization stage so that a
 * stuck or hung applyFinalizationGate call cannot prevent the session from
 * eventually being recovered by the watchdog sweeper.
 *
 * Usage:
 *   const { cancelDeadline } = armFinalizationDeadline(sessionId, storage);
 *   try {
 *     await applyFinalizationGate(sessionId);
 *   } finally {
 *     cancelDeadline();
 *   }
 */

import type { IStorage } from "../../storage";
import { reclaimStaleSessionFinalization } from "./terminal-outcome/finalization-watchdog";

/**
 * How long (in ms) the finalization stage may run before the deadline fires.
 * Configurable via FINALIZATION_DEADLINE_MS env var.
 * Default: 10 minutes — safely above the normal finalization duration but
 * below the 15-minute hard session timeout.
 */
const DEFAULT_DEADLINE_MS = (() => {
  const raw = process.env.FINALIZATION_DEADLINE_MS;
  if (raw) {
    const n = parseInt(raw, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 10 * 60 * 1000;
})();

export interface FinalizationDeadlineHandle {
  cancelDeadline: () => void;
}

/**
 * Arms a bounded-execution deadline for the finalization stage.
 *
 * If finalization does not complete within `timeoutMs` milliseconds the
 * deadline fires and reclaims any stuck finalization claim so the watchdog
 * sweeper can pick up the session and finalize it.
 *
 * The deadline:
 *  1. Fires after `timeoutMs` (default: FINALIZATION_DEADLINE_MS or 10 min).
 *  2. Calls `reclaimStaleSessionFinalization` with staleMs=0 (unconditional
 *     reclaim — we have already waited the full deadline).
 *  3. Logs a structured warning so log aggregation can surface incidents.
 *  4. Does NOT attempt LLM-based recovery — this is a background watchdog path.
 *
 * The timer is unref'd so it does not prevent the Node.js process from
 * exiting in test and bench contexts that drain the event loop normally.
 *
 * @param sessionId  The session being finalized.
 * @param storage    The storage implementation.
 * @param timeoutMs  Deadline duration in milliseconds (default from env/constant).
 */
export function armFinalizationDeadline(
  sessionId: number,
  storage: IStorage,
  timeoutMs: number = DEFAULT_DEADLINE_MS,
): FinalizationDeadlineHandle {
  let cancelled = false;

  const timer = setTimeout(async () => {
    if (cancelled) return;
    console.warn(
      JSON.stringify({
        event: "finalization_deadline_fired",
        sessionId,
        timeoutMs,
        message:
          `Finalization deadline fired after ${timeoutMs}ms — ` +
          `reclaiming stale claim for watchdog recovery.`,
      }),
    );
    try {
      // staleMs=0 forces unconditional reclaim because the deadline has
      // already waited the full timeout duration.
      const { claimed, watchdogClaimId } = await reclaimStaleSessionFinalization(
        sessionId,
        storage,
        0,
      );
      console.warn(
        JSON.stringify({
          event: "finalization_deadline_reclaim_result",
          sessionId,
          claimed,
          watchdogClaimId,
        }),
      );
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "finalization_deadline_reclaim_error",
          sessionId,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }, timeoutMs);

  if (
    typeof timer === "object" &&
    timer !== null &&
    typeof (timer as NodeJS.Timeout).unref === "function"
  ) {
    (timer as NodeJS.Timeout).unref();
  }

  return {
    cancelDeadline: () => {
      cancelled = true;
      clearTimeout(timer);
    },
  };
}
