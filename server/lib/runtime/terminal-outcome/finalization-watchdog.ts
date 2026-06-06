import type { IStorage } from "../../../storage";

const DEFAULT_STALE_MS = 5 * 60 * 1000;

/**
 * BUG-006: Watchdog entry-point for reclaiming stale finalization claims.
 *
 * A finalization claim becomes stale when the process that acquired it via
 * tryClaimFinalization crashed or was killed before calling
 * persistTerminalTruthAtomic. Any recovery or watchdog path that detects a
 * session stuck in a non-terminal state may call this function to reclaim
 * the claim and retry finalization.
 *
 * Emits a structured console warning so log aggregation can surface stale
 * claim incidents. Never throws — failures are caught and logged.
 *
 * @param sessionId  The session whose claim should be reclaimed.
 * @param storage    The storage implementation to use.
 * @param staleMs    Age threshold in milliseconds (default 5 minutes).
 * @returns          { claimed, watchdogClaimId } — claimed=true when the
 *                   prior stale claim was successfully taken over.
 */
export async function reclaimStaleSessionFinalization(
  sessionId: number,
  storage: IStorage,
  staleMs: number = DEFAULT_STALE_MS,
): Promise<{ claimed: boolean; watchdogClaimId: string }> {
  const watchdogClaimId = `watchdog_${sessionId}_${Date.now()}`;
  let claimed = false;
  try {
    claimed = await storage.reclaimStaleFinalization(sessionId, watchdogClaimId, staleMs);
    if (claimed) {
      console.warn(
        `[BUG-006][WATCHDOG] session=${sessionId}: stale finalization claim reclaimed ` +
        `(watchdogClaimId=${watchdogClaimId}, staleThresholdMs=${staleMs}). ` +
        `Watchdog caller should now retry persistTerminalOutcome for this session.`,
      );
    }
  } catch (err: unknown) {
    console.warn(
      `[BUG-006][WATCHDOG] session=${sessionId}: stale reclaim attempt failed:`,
      err instanceof Error ? err.message : String(err),
    );
  }
  return { claimed, watchdogClaimId };
}
