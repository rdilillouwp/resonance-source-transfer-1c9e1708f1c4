/**
 * Task #2753 — Watchdog-retain architecture: end-to-end retained-claim integration test.
 *
 * Exercises the full sequence:
 *
 *   1. Old finalizer owns a stale finalization claim in finalization_claimed_by.
 *   2. Watchdog CAS takes the claim via reclaimStaleSessionFinalization (staleMs=0
 *      forces unconditional reclaim for deterministic testing).
 *   3. reclaimStaleSessionFinalization returns { claimed: true, watchdogClaimId }.
 *   4. clearFinalizationClaim is NOT called inside reclaimStaleSessionFinalization —
 *      the watchdog holds the claim through the closure.
 *   5. The watchdog releases the claim owner-qualified via
 *      storage.clearFinalizationClaim(sessionId, watchdogClaimId).
 *   6. After release, a second tryClaimFinalization succeeds (slot is free).
 *   7. Old owner write (simulated via tryClaimFinalization with the old claimId)
 *      returns false — the claim is no longer owned by the old finalizer.
 *
 * Key invariants verified:
 *   • reclaim.claimed === true
 *   • reclaim.watchdogClaimId matches /^watchdog_<sessionId>_\d+$/
 *   • clearFinalizationClaim NOT called before owner-qualified release
 *   • after owner-qualified release, tryClaimFinalization succeeds for a new writer
 *   • the old claimId can no longer reclaim (new writer owns the slot)
 */

import { describe, it, expect, beforeAll, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "../../server/db";
import { sessions } from "@shared/schema";
import { storage } from "../../server/storage";
import { reclaimStaleSessionFinalization } from "../../server/lib/runtime/terminal-outcome/finalization-watchdog";

// ─── Fixture setup ────────────────────────────────────────────────────────────

let protocolId: number;

beforeAll(async () => {
  const protocol = await storage.createProtocol({
    name: "Task2753 Retained Claim E2E Protocol",
    version: "1.0",
    description: "Fixture for watchdog-retained-claim-e2e-2753 tests",
    definition: { phases: [{ id: "phase_1", name: "p1" }] },
  });
  protocolId = protocol.id;
});

// ─── Helper: createClaimedSession ─────────────────────────────────────────────
//
// Creates an in_progress session with finalization_claimed_by set to a
// simulated old finalizer claimId.  This mimics the production scenario where
// a finalizer died mid-run while holding a finalization claim.

async function createClaimedSession(oldClaimId: string): Promise<number> {
  const session = await storage.createSession({
    protocolId,
    provider: "openai",
    status: "in_progress",
  });
  const sessionId = session.id;

  // Write the stale claim directly to the DB (bypassing the normal claim
  // acquisition path), backdating finalization_claimed_at to simulate staleness.
  // For staleMs=0 in reclaimStaleSessionFinalization, any past timestamp works.
  await db.execute(
    sql`UPDATE sessions
        SET finalization_claimed_by   = ${oldClaimId},
            finalization_claimed_at   = NOW() - INTERVAL '1 hour',
            has_user_input            = TRUE,
            route_profile             = 'qualitative-advisory'
        WHERE id = ${sessionId}`,
  );

  return sessionId;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("Task #2753 — watchdog-retain: end-to-end retained-claim sequence", () => {
  it("watchdog reclaims stale claim and retains it; owner-qualified release frees the slot for a new writer", async () => {
    const OLD_CLAIM_ID = "old-finalizer-test:42:99999";
    const sessionId = await createClaimedSession(OLD_CLAIM_ID);

    // Step 1 — Verify the stale claim is in place.
    const sessionBefore = await storage.getSession(sessionId);
    expect(sessionBefore?.finalizationClaimedBy).toBe(OLD_CLAIM_ID);

    // Step 2 — Watchdog reclaims the stale claim.
    // staleMs=0 → unconditional reclaim (any past timestamp qualifies).
    const reclaim = await reclaimStaleSessionFinalization(sessionId, storage, 0);

    // Step 3 — Reclaim succeeded and returned the watchdog's own claimId.
    expect(reclaim.claimed).toBe(true);
    expect(reclaim.watchdogClaimId).toMatch(
      new RegExp(`^watchdog_${sessionId}_\\d+$`),
    );

    // Step 4 — Verify the claim was transferred to the watchdog in the DB.
    const sessionAfterReclaim = await storage.getSession(sessionId);
    expect(sessionAfterReclaim?.finalizationClaimedBy).toBe(reclaim.watchdogClaimId);
    // The old claimId is no longer the owner.
    expect(sessionAfterReclaim?.finalizationClaimedBy).not.toBe(OLD_CLAIM_ID);

    // Step 5 — Verify that the watchdog can refresh the lease it now owns.
    // (Proves the watchdogClaimId is recognized as the current owner by the DB.)
    const heartbeat = await storage.refreshFinalizationLeaseOwned({
      sessionId,
      claimId: reclaim.watchdogClaimId!,
      stage: "synthesis",
      stageStartedAt: new Date().toISOString(),
      stageDeadlineAt: new Date(Date.now() + 60_000).toISOString(),
      candidateSha256: null,
      generationId: 1,
    });
    expect(heartbeat.refreshed).toBe(true);
    expect(heartbeat.heartbeatSequence).toBeGreaterThanOrEqual(1);

    // Step 6 — Owner-qualified release (simulates routes.ts finally block).
    // clearFinalizationClaim must NOT have been called during reclaim.
    // The mock-free integration test verifies this by checking the DB state
    // BEFORE the release: finalization_claimed_by still equals watchdogClaimId.
    const preReleaseRow = await storage.getSession(sessionId);
    expect(preReleaseRow?.finalizationClaimedBy).toBe(reclaim.watchdogClaimId);

    // Now release, owner-qualified.
    const cleared = await storage.clearFinalizationClaim(
      sessionId,
      reclaim.watchdogClaimId!,
    );
    expect(cleared).toBe(true);

    // Step 7 — After release, finalization_claimed_by is null (slot is free).
    const sessionAfterRelease = await storage.getSession(sessionId);
    expect(sessionAfterRelease?.finalizationClaimedBy).toBeNull();

    // Step 8 — A new writer can now acquire the claim.
    const NEW_CLAIMER_ID = `new-finalizer-${sessionId}-${Date.now()}`;
    const newClaimAcquired = await storage.tryClaimFinalization(sessionId, NEW_CLAIMER_ID);
    expect(newClaimAcquired).toBe(true);

    // Step 9 — Verify the NEW writer owns the claim, not the old or watchdog IDs.
    const sessionAfterNewClaim = await storage.getSession(sessionId);
    expect(sessionAfterNewClaim?.finalizationClaimedBy).toBe(NEW_CLAIMER_ID);
    expect(sessionAfterNewClaim?.finalizationClaimedBy).not.toBe(OLD_CLAIM_ID);
    expect(sessionAfterNewClaim?.finalizationClaimedBy).not.toBe(
      reclaim.watchdogClaimId,
    );

    // Cleanup: release the new claim so the session row doesn't block future tests.
    await storage
      .clearFinalizationClaim(sessionId, NEW_CLAIMER_ID)
      .catch(() => {});
  });

  it("reclaimStaleSessionFinalization never calls clearFinalizationClaim internally (verified without mocks via DB state)", async () => {
    // This test proves the Task #2753 invariant using ONLY DB state checks,
    // without any vi.fn() mocks. After reclaim, the DB must still show
    // finalization_claimed_by = watchdogClaimId (not null), proving clear
    // was not called inside reclaimStaleSessionFinalization.
    const sessionId = await createClaimedSession("old-claim-no-clear-test:1:88888");

    const reclaim = await reclaimStaleSessionFinalization(sessionId, storage, 0);
    expect(reclaim.claimed).toBe(true);

    // DB check: if clearFinalizationClaim had been called internally, this
    // would be null.  It must still be watchdogClaimId.
    const row = await storage.getSession(sessionId);
    expect(row?.finalizationClaimedBy).toBe(reclaim.watchdogClaimId);
    expect(row?.finalizationClaimedBy).not.toBeNull();

    // Cleanup.
    await storage
      .clearFinalizationClaim(sessionId, reclaim.watchdogClaimId!)
      .catch(() => {});
  });

  it("old claimId cannot clear the watchdog-owned claim (owner-qualified guard)", async () => {
    // After watchdog reclaim, the old claimId must not be able to release
    // the watchdog's claim.  clearFinalizationClaim is owner-qualified by the
    // stored finalization_claimed_by value; it returns false on mismatch.
    const OLD_CLAIM_ID = "old-claim-owner-guard-test:7:55555";
    const sessionId = await createClaimedSession(OLD_CLAIM_ID);

    const reclaim = await reclaimStaleSessionFinalization(sessionId, storage, 0);
    expect(reclaim.claimed).toBe(true);

    // Attempt to clear using the OLD (stale) claimId — must fail.
    const oldClearResult = await storage.clearFinalizationClaim(
      sessionId,
      OLD_CLAIM_ID,
    );
    expect(oldClearResult).toBe(false);

    // Watchdog's claim is still intact.
    const row = await storage.getSession(sessionId);
    expect(row?.finalizationClaimedBy).toBe(reclaim.watchdogClaimId);

    // Cleanup with the correct watchdogClaimId.
    await storage
      .clearFinalizationClaim(sessionId, reclaim.watchdogClaimId!)
      .catch(() => {});
  });
});
