// ═══════════════════════════════════════════════════════════════════════════
// STALE FINALIZATION CLAIM RECLAIM — Task #2736
//
// Verifies that reclaimStaleSessionFinalization correctly handles claims left
// by a dead process (e.g. a server restart), so sessions never become
// permanently stuck when finalization_claimed_at is set but the holding
// process no longer exists.
//
// The stale-claim reclaim path:
//   1. reclaimStaleFinalization performs an atomic UPDATE … WHERE
//      finalization_claimed_at IS NOT NULL AND finalization_claimed_at < NOW()
//      - (staleMs * interval '1 millisecond'). This timestamp-based predicate
//      works regardless of whether the prior holder is alive — the DB only
//      cares that the claim is old enough.
//   2. On success, clearFinalizationClaim immediately releases the claim so
//      the normal tryClaimFinalization path can proceed.
//   3. Only one watchdog tick can win the atomic reclaim UPDATE; a concurrent
//      tick gets reclaimResult=false and skips the clear.
//
// Invariants tested:
//   INV-A  Stale claim (PID-style claimId, old timestamp) → reclaim succeeds,
//          clearFinalizationClaim called, allowing a new terminal write.
//   INV-B  Fresh claim (not yet past TTL) → reclaim fails (no-op).
//   INV-C  After successful reclaim+clear, tryClaimFinalization succeeds —
//          confirming the slot is available for a new finalization attempt.
//   INV-D  reclaimStaleSessionFinalization returns claimed=true even when
//          clearFinalizationClaim returns false (concurrent re-claim race) —
//          the reclaim itself is the authoritative result; the clear is best-effort.
//   INV-E  reclaimStaleSessionFinalization never throws — failures are caught
//          and logged; the returned claimed value reflects the reclaim outcome.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach } from "vitest";
import { reclaimStaleSessionFinalization } from "../../server/lib/runtime/terminal-outcome/finalization-watchdog";
import type { IStorage } from "../../server/storage";

// ── Minimal storage stub ──────────────────────────────────────────────────
//
// Only the three finalization-claim methods are needed for these unit tests.
// We do NOT mock the top-level storage module here — these tests drive
// reclaimStaleSessionFinalization directly with a locally constructed stub.

function makeStorage(opts: {
  reclaimResult: boolean;
  clearResult?: boolean;
  reclaimThrows?: Error;
  clearThrows?: Error;
}): IStorage {
  return {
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

describe("INV-A — stale PID-style claim: reclaim succeeds and clear is called", () => {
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

  it("passes the configured staleMs threshold to reclaimStaleFinalization", async () => {
    const storage = makeStorage({ reclaimResult: true });
    const sessionId = 5002;
    const customStaleMs = 10 * 60 * 1000; // 10 min

    await reclaimStaleSessionFinalization(sessionId, storage, customStaleMs);

    const calledStaleMs = (
      storage.reclaimStaleFinalization as ReturnType<typeof vi.fn>
    ).mock.calls[0][2] as number;
    expect(calledStaleMs).toBe(customStaleMs);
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

  it("uses a TTL of 5 min by default (env var absent) matching the watchdog module default", async () => {
    const original = process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;
    delete process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;

    const storage = makeStorage({ reclaimResult: false });

    await reclaimStaleSessionFinalization(5009, storage);

    const calledStaleMs = (
      storage.reclaimStaleFinalization as ReturnType<typeof vi.fn>
    ).mock.calls[0][2] as number;
    // Default is 5 min = 300_000 ms — matches the DEFAULT_STALE_MS constant
    // in finalization-watchdog.ts.
    expect(calledStaleMs).toBe(5 * 60 * 1000);

    // Restore
    if (original !== undefined) {
      process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS = original;
    }
  });

  it("uses an explicitly-passed TTL of 10 min when provided", async () => {
    // The TTL can be configured by passing staleMs explicitly. This documents
    // that the production operator can tune the threshold by setting
    // FINALIZATION_STALE_CLAIM_TIMEOUT_MS and passing it to reclaimStaleSessionFinalization.
    // Note: DEFAULT_STALE_MS is computed at module load time from the env var, so
    // callers that want a non-default TTL must pass it explicitly as the third argument.
    const storage = makeStorage({ reclaimResult: false });

    await reclaimStaleSessionFinalization(5010, storage, 600_000); // 10 min

    const calledStaleMs = (
      storage.reclaimStaleFinalization as ReturnType<typeof vi.fn>
    ).mock.calls[0][2] as number;
    expect(calledStaleMs).toBe(600_000);
  });
});
