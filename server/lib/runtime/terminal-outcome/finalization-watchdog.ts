import type { IStorage } from "../../../storage";

// BUG-006: default stale-claim threshold reads from the same env var as the
// storage-layer reclaimStaleFinalization, so the operator can tune a single
// value and have it propagate to both the initial reclaim guard and the
// watchdog entrypoint. Fall back to 5 min if the env var is absent or
// invalid — 5 min is safely below the 8-min watchdog silence threshold.
const DEFAULT_STALE_MS = (() => {
  const raw = process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;
  if (raw) {
    const n = parseInt(raw, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 5 * 60 * 1000;
})();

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
        `Releasing claim so persistTerminalOutcome can re-claim via tryClaimFinalization.`,
      );
      // Release the claim immediately after the atomic reclaim. This two-step
      // design provides atomicity (only one watchdog tick can win the reclaim
      // UPDATE) while still allowing persistTerminalOutcome to proceed via the
      // normal tryClaimFinalization path. Without the release, tryClaimFinalization
      // would see a non-null finalization_claimed_at and skip, preventing retry.
      //
      // Race-safe: clearFinalizationClaim only clears WHERE finalization_claimed_by
      // = watchdogClaimId, so a concurrent re-claim by another watchdog tick would
      // use a different watchdogClaimId and prevent the clear from matching.
      await storage.clearFinalizationClaim(sessionId, watchdogClaimId);
    }
  } catch (err: unknown) {
    console.warn(
      `[BUG-006][WATCHDOG] session=${sessionId}: stale reclaim attempt failed:`,
      err instanceof Error ? err.message : String(err),
    );
  }
  return { claimed, watchdogClaimId };
}
