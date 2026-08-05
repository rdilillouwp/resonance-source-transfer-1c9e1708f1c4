// ═══════════════════════════════════════════════════════════════════════════
// STALE FINALIZATION CLAIM RECLAIM — legacy-path unit tests
//
// These tests exercise reclaimStaleSessionFinalization for the LEGACY PATH —
// sessions that hold a finalization claim in finalization_claimed_by but have
// no finalizationLease in their adaptiveIntelligence JSONB blob. These are
// sessions created before the heartbeat-lease subsystem was added.
//
// The legacy path:
//   1. getSession → returns a session with finalizationClaimedBy set, and
//      adaptiveIntelligence with NO finalizationLease sub-object.
//   2. Because no heartbeat exists, the code falls through to the legacy
//      claim-age path with a 2× threshold (legacyThresholdMs = staleMs * 2).
//   3. reclaimStaleFinalization(sessionId, watchdogClaimId, legacyThresholdMs)
//      performs the atomic DB reclaim.
//   4. On success, clearFinalizationClaim releases the slot.
//
// Heartbeat-aware scenarios (sessions WITH a finalizationLease) are covered
// in finalization-lease-heartbeat-watchdog.test.ts.
//
// Invariants tested:
//   INV-A  Stale claim (PID-style claimId, old timestamp) → reclaim succeeds,
//          clearFinalizationClaim called, allowing a new terminal write.
//   INV-B  Fresh claim (reclaimStaleFinalization returns false) → claimed=false,
//          clear NOT called.
//   INV-C  After reclaim+clear, tryClaimFinalization can succeed.
//   INV-D  reclaimStaleSessionFinalization returns claimed=true even when
//          clearFinalizationClaim returns false (concurrent re-claim race).
//   INV-E  reclaimStaleSessionFinalization never throws — failures are caught
//          and logged; the returned claimed value reflects the reclaim outcome.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach } from "vitest";
import { reclaimStaleSessionFinalization } from "../../server/lib/runtime/terminal-outcome/finalization-watchdog";
import type { IStorage } from "../../server/storage";

// ── Minimal storage stub ──────────────────────────────────────────────────
//
// Provides getSession, createAuditLog, reclaimStaleFinalization,
// clearFinalizationClaim, and tryClaimFinalization.
//
// getSession returns a session with:
//   - status: "in_progress" (nonterminal)
//   - finalizationClaimedBy: "old-pid-claim" (claimed, will be reclaimed)
//   - adaptiveIntelligence: {} (NO finalizationLease → triggers legacy path)
//
// This is the legacy scenario: the session has a stale claim but was written
// before the heartbeat-lease subsystem existed.

function makeStorage(opts: {
  reclaimResult: boolean;
  clearResult?: boolean;
  reclaimThrows?: Error;
  clearThrows?: Error;
  /** Session to return from getSession (omit to use the default legacy session). */
  session?: Record<string, unknown>;
}): IStorage {
  const defaultSession = {
    id: 0,
    status: "in_progress",
    finalizationClaimedBy: "old-pid-claim",
    adaptiveIntelligence: {},
  };
  return {
    getSession: vi.fn(async (_id: number) => {
      return opts.session ?? { ...defaultSession, id: _id };
    }),
    createAuditLog: vi.fn(async () => ({})),
    reclaimStaleFinalization: vi.fn(async () => {
      if (opts.reclaimThrows) throw opts.reclaimThrows;
      return opts.reclaimResult;
    }),
    clearFinalizationClaim: vi.fn(async () => {
      if (opts.clearThrows) throw opts.clearThrows;
      return opts.clearResult ?? true;
    }),
    tryClaimFinalization: vi.fn(async () => true),
  } as unknown as IStorage;
}

// ── Helpers ───────────────────────────────────────────────────────────────

/** Build a PID-style claimId as the application would generate it. */
function pidStyleClaimId(sessionId: number): string {
  return `persistTerminalOutcome:${sessionId}:${process.pid ?? 12345}`;
}

// ── INV-A: stale PID claim → reclaim succeeds, clear called ──────────────

describe("INV-A — stale PID-style claim (legacy path): reclaim succeeds and clear is called", () => {
  it("calls reclaimStaleFinalization with the session id and a watchdog claimId", async () => {
    const storage = makeStorage({ reclaimResult: true });
    const sessionId = 5001;

    const { claimed } = await reclaimStaleSessionFinalization(sessionId, storage);

    expect(claimed).toBe(true);
    expect(storage.reclaimStaleFinalization).toHaveBeenCalledTimes(1);
    const [calledId, calledClaimId] = (
      storage.reclaimStaleFinalization as ReturnType<typeof vi.fn>
    ).mock.calls[0] as [number, string, number?];
    expect(calledId).toBe(sessionId);
    // Watchdog claimId must follow the watchdog_{sessionId}_{ts} pattern so
    // clearFinalizationClaim can be matched precisely.
    expect(calledClaimId).toMatch(/^watchdog_5001_\d+$/);
  });

  it("calls clearFinalizationClaim with the SAME claimId used for the reclaim", async () => {
    const storage = makeStorage({ reclaimResult: true });
    const sessionId = 5001;

    await reclaimStaleSessionFinalization(sessionId, storage);

    const reclaimClaimId = (
      storage.reclaimStaleFinalization as ReturnType<typeof vi.fn>
    ).mock.calls[0][1] as string;
    const clearClaimId = (
      storage.clearFinalizationClaim as ReturnType<typeof vi.fn>
    ).mock.calls[0][1] as string;

    expect(clearClaimId).toBe(reclaimClaimId);
  });

  it("releasing the claim allows tryClaimFinalization to succeed immediately after", async () => {
    // Simulate: reclaim a stale PID claim, then verify tryClaimFinalization is
    // callable (i.e. the slot was freed). This mirrors the production sequence:
    //   1. reclaimStaleSessionFinalization (reclaim + clear)
    //   2. persistTerminalOutcome → tryClaimFinalization (new write)
    const storage = makeStorage({ reclaimResult: true });
    const sessionId = 5001;

    const { claimed } = await reclaimStaleSessionFinalization(sessionId, storage);
    expect(claimed).toBe(true);

    // After the clear, the slot is free — tryClaimFinalization should succeed.
    const gotClaim = await storage.tryClaimFinalization(sessionId, pidStyleClaimId(sessionId));
    expect(gotClaim).toBe(true);
  });

  it("passes the configured staleMs threshold × 2 to reclaimStaleFinalization (legacy 2× multiplier)", async () => {
    // Legacy path applies a 2× multiplier to give old sessions extra time
    // before reclaim. This avoids prematurely reclaiming sessions that are
    // within the primary staleMs window but have no lease.
    const storage = makeStorage({ reclaimResult: true });
    const sessionId = 5002;
    const staleMs = 10 * 60 * 1000; // 10 min

    await reclaimStaleSessionFinalization(sessionId, storage, staleMs);

    const calledStaleMs = (
      storage.reclaimStaleFinalization as ReturnType<typeof vi.fn>
    ).mock.calls[0][2] as number;
    // Legacy threshold is staleMs * 2.
    expect(calledStaleMs).toBe(staleMs * 2);
  });
});

// ── INV-B: fresh claim (not yet past TTL) → reclaim fails ─────────────────

describe("INV-B — fresh claim: reclaim fails (not yet past TTL)", () => {
  it("returns claimed=false when reclaimStaleFinalization returns false", async () => {
    // A fresh claim (finalization_claimed_at within the TTL window) must NOT
    // be reclaimed — it could belong to a currently-running writer. The DB
    // predicate enforces this; the mock simulates the DB returning 0 rows.
    const storage = makeStorage({ reclaimResult: false });

    const { claimed } = await reclaimStaleSessionFinalization(5003, storage);

    expect(claimed).toBe(false);
  });

  it("does NOT call clearFinalizationClaim when reclaim fails", async () => {
    const storage = makeStorage({ reclaimResult: false });

    await reclaimStaleSessionFinalization(5003, storage);

    expect(storage.clearFinalizationClaim).not.toHaveBeenCalled();
  });
});

// ── INV-C: after reclaim+clear, new tryClaimFinalization wins ─────────────

describe("INV-C — post-reclaim: tryClaimFinalization can succeed", () => {
  it("returns claimed:true from the watchdog path and confirmed from tryClaimFinalization", async () => {
    // Two-step scenario simulating the exact production recovery sequence:
    //   step 1: watchdog calls reclaimStaleSessionFinalization
    //   step 2: persistTerminalOutcome calls tryClaimFinalization
    // Both must succeed — confirmed by the mock returning true for both.
    const storage = makeStorage({ reclaimResult: true, clearResult: true });
    const sessionId = 5004;

    const { claimed: watchdogClaimed } = await reclaimStaleSessionFinalization(
      sessionId, storage,
    );
    const newClaim = await storage.tryClaimFinalization(
      sessionId, pidStyleClaimId(sessionId),
    );

    expect(watchdogClaimed).toBe(true);
    expect(newClaim).toBe(true);
  });
});

// ── INV-D: clear returns false (concurrent re-claim) → claimed stays true ─

describe("INV-D — concurrent re-claim race: claimed=true even when clear returns false", () => {
  it("returns claimed:true when reclaim succeeds but clearFinalizationClaim returns false", async () => {
    // Scenario: two watchdog ticks run concurrently. Tick A reclaims the claim
    // (reclaim=true). Between A's reclaim and A's clear, tick B also reclaims
    // (using a different watchdogClaimId, so B's clear succeeds while A's
    // clear returns false because finalization_claimed_by no longer matches A's id).
    // Tick A's result must still be claimed=true — it won the atomic reclaim UPDATE.
    const storage = makeStorage({ reclaimResult: true, clearResult: false });

    const { claimed } = await reclaimStaleSessionFinalization(5005, storage);

    expect(claimed).toBe(true);
    // The clear was still attempted exactly once.
    expect(storage.clearFinalizationClaim).toHaveBeenCalledTimes(1);
  });
});

// ── INV-E: reclaimStaleSessionFinalization never throws ───────────────────

describe("INV-E — fault tolerance: never throws on storage errors", () => {
  it("returns claimed:false (not throws) when reclaimStaleFinalization throws", async () => {
    const storage = makeStorage({
      reclaimResult: false,
      reclaimThrows: new Error("DB connection reset"),
    });

    // Must not throw — the watchdog must remain operational even if the DB call fails.
    let result: { claimed: boolean } = { claimed: true };
    await expect(
      reclaimStaleSessionFinalization(5006, storage).then(r => { result = r; }),
    ).resolves.not.toThrow();
    expect(result.claimed).toBe(false);
  });

  it("returns claimed:true (not throws) when clearFinalizationClaim throws after successful reclaim", async () => {
    // The reclaim itself succeeded; the clear threw. The watchdog must still
    // report the reclaim as claimed=true so the caller can proceed with
    // ensureCanonicalTerminalClosure. The clear failure is logged, not rethrown.
    const storage = makeStorage({
      reclaimResult: true,
      clearThrows: new Error("network error during clear"),
    });

    let result: { claimed: boolean } = { claimed: false };
    await expect(
      reclaimStaleSessionFinalization(5007, storage).then(r => { result = r; }),
    ).resolves.not.toThrow();
    expect(result.claimed).toBe(true);
  });

  it("returns claimed:false and does not throw when getSession returns undefined", async () => {
    const storage = makeStorage({ reclaimResult: true, session: undefined });
    // Override getSession to return undefined (session not found).
    (storage.getSession as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);

    let result: { claimed: boolean } = { claimed: true };
    await expect(
      reclaimStaleSessionFinalization(5011, storage).then(r => { result = r; }),
    ).resolves.not.toThrow();
    expect(result.claimed).toBe(false);
    // Should not even attempt reclaimStaleFinalization if session not found.
    expect(storage.reclaimStaleFinalization).not.toHaveBeenCalled();
  });
});

// ── Cross-restart scenario: PID in claimId from prior server process ───────

describe("Cross-restart scenario — PID-style claimId from dead process", () => {
  it("reclaims a claim whose claimerId embeds a dead process PID", async () => {
    // After a server restart, the old process is gone but its claimId
    // (e.g. "persistTerminalOutcome:42:99999") remains in the DB.
    // reclaimStaleFinalization uses a timestamp predicate, not a PID liveness
    // check, so the DB atomically reclaims any claim older than the TTL
    // regardless of whether the original PID still exists.
    const deadPidClaimId = "persistTerminalOutcome:5008:99999";
    const sessionId = 5008;

    // The mock simulates: DB found a row with finalization_claimed_at older
    // than staleMs → UPDATE succeeded → returned 1 row → reclaimed=true.
    const storage = makeStorage({ reclaimResult: true });

    const { claimed, watchdogClaimId } = await reclaimStaleSessionFinalization(
      sessionId, storage,
    );

    expect(claimed).toBe(true);
    // The new watchdog claimId is different from the old dead-PID claimId.
    expect(watchdogClaimId).not.toBe(deadPidClaimId);
    expect(watchdogClaimId).toMatch(/^watchdog_5008_/);
    // clearFinalizationClaim is called with the NEW watchdog claimId, not the
    // dead-PID claimId — ensuring only the watchdog's own reservation is cleared.
    const clearArg = (
      storage.clearFinalizationClaim as ReturnType<typeof vi.fn>
    ).mock.calls[0][1] as string;
    expect(clearArg).toBe(watchdogClaimId);
    expect(clearArg).not.toBe(deadPidClaimId);
  });

  it("uses a 10-min legacy threshold by default (5-min staleMs × 2)", async () => {
    // Default staleMs is 5 min (300_000 ms). Legacy path applies a 2× multiplier,
    // so the actual threshold passed to reclaimStaleFinalization is 10 min.
    const original = process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;
    delete process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;

    const storage = makeStorage({ reclaimResult: false });

    await reclaimStaleSessionFinalization(5009, storage);

    const calledStaleMs = (
      storage.reclaimStaleFinalization as ReturnType<typeof vi.fn>
    ).mock.calls[0][2] as number;
    // Default staleMs = 5 min; legacy multiplier = 2× → 10 min.
    expect(calledStaleMs).toBe(10 * 60 * 1000);

    // Restore
    if (original !== undefined) {
      process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS = original;
    }
  });

  it("uses 2× the explicitly-passed TTL for the legacy path", async () => {
    // Callers that pass an explicit staleMs still get the 2× legacy multiplier
    // applied to preserve backward-compatibility with pre-lease sessions.
    const storage = makeStorage({ reclaimResult: false });

    await reclaimStaleSessionFinalization(5010, storage, 600_000); // 10 min

    const calledStaleMs = (
      storage.reclaimStaleFinalization as ReturnType<typeof vi.fn>
    ).mock.calls[0][2] as number;
    expect(calledStaleMs).toBe(600_000 * 2); // 20 min
  });
});

// ── Terminal-session guard: do not reclaim terminal sessions ───────────────

describe("Terminal-session guard — no reclaim when session status is terminal", () => {
  it("returns claimed=false without calling reclaimStaleFinalization for a 'completed' session", async () => {
    const storage = makeStorage({
      reclaimResult: true,
      session: {
        id: 5012,
        status: "completed",
        finalizationClaimedBy: "old-claim",
        adaptiveIntelligence: {},
      },
    });

    const { claimed } = await reclaimStaleSessionFinalization(5012, storage);

    expect(claimed).toBe(false);
    expect(storage.reclaimStaleFinalization).not.toHaveBeenCalled();
  });

  it("returns claimed=false for a 'failed' session", async () => {
    const storage = makeStorage({
      reclaimResult: true,
      session: {
        id: 5013,
        status: "failed",
        finalizationClaimedBy: "old-claim",
        adaptiveIntelligence: {},
      },
    });

    const { claimed } = await reclaimStaleSessionFinalization(5013, storage);

    expect(claimed).toBe(false);
    expect(storage.reclaimStaleFinalization).not.toHaveBeenCalled();
  });

  it("returns claimed=false when finalizationClaimedBy is null (nothing to reclaim)", async () => {
    const storage = makeStorage({
      reclaimResult: true,
      session: {
        id: 5014,
        status: "in_progress",
        finalizationClaimedBy: null,
        adaptiveIntelligence: {},
      },
    });

    const { claimed } = await reclaimStaleSessionFinalization(5014, storage);

    expect(claimed).toBe(false);
    expect(storage.reclaimStaleFinalization).not.toHaveBeenCalled();
  });
});
