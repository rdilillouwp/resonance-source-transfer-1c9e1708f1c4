// ═══════════════════════════════════════════════════════════════════════════
// FINALIZATION LEASE HEARTBEAT-AWARE WATCHDOG — unit tests
//
// Tests for the heartbeat-aware reclaim path introduced in Repair 1.
// These tests cover sessions that HAVE a finalizationLease in their
// adaptiveIntelligence blob (as opposed to the legacy no-lease path tested
// in stale-finalization-claim-reclaim.test.ts).
//
// Invariants tested:
//   HB-A  Fresh lease heartbeat → reclaim blocked regardless of claim age.
//         (Emits finalization_reclaim_skipped_fresh_lease.)
//   HB-B  Stale lease heartbeat BUT fresh runtime heartbeat → reclaim blocked.
//         (Emits finalization_reclaim_skipped_runtime_active.)
//   HB-C  Stale lease + stale runtime + atomic compare succeeds → claimed=true.
//         (Emits finalization_reclaim_succeeded via reclaimStaleFinalizationWithLease.)
//   HB-D  Stale lease + stale runtime but atomic compare FAILS (heartbeat
//         refreshed between read and UPDATE) → claimed=false.
//         (Emits finalization_reclaim_compare_failed.)
//   HB-E  Owner mismatch (finalization_claimed_by ≠ lease.claimId) → claimed=false,
//         no reclaim attempt.
//   HB-F  terminalStateLocked=true in AI blob → claimed=false, no reclaim attempt.
//   HB-G  Legacy no-lease path emits finalization_reclaim_legacy_no_lease before
//         falling through to reclaimStaleFinalization.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi } from "vitest";
import { reclaimStaleSessionFinalization } from "../../server/lib/runtime/terminal-outcome/finalization-watchdog";
import type { IStorage } from "../../server/storage";

// ── Timestamp helpers ─────────────────────────────────────────────────────

const STALE_MS = 5 * 60 * 1000; // 5 min (default staleMs in tests below)

/** ISO timestamp that is stale (older than STALE_MS + 1 second). */
function staleIso(extraMs = 1000): string {
  return new Date(Date.now() - STALE_MS - extraMs).toISOString();
}

/** ISO timestamp that is fresh (within STALE_MS window). */
function freshIso(lagMs = 1000): string {
  return new Date(Date.now() - lagMs).toISOString();
}

// ── Storage stub builder ─────────────────────────────────────────────────

interface MakeOpts {
  /** The full session object to return from getSession. */
  session: Record<string, unknown>;
  /** Result of reclaimStaleFinalizationWithLease. Defaults to true. */
  atomicReclaimResult?: boolean;
  /** Result of reclaimStaleFinalization (legacy). Defaults to false. */
  legacyReclaimResult?: boolean;
}

function makeStorage(opts: MakeOpts): IStorage {
  const auditEvents: Array<{ action: string; details: unknown }> = [];
  return {
    getSession: vi.fn(async () => opts.session),
    createAuditLog: vi.fn(async (entry: { sessionId: number; action: string; details: unknown }) => {
      auditEvents.push({ action: entry.action, details: entry.details });
      return {};
    }),
    reclaimStaleFinalizationWithLease: vi.fn(async () => opts.atomicReclaimResult ?? true),
    reclaimStaleFinalization: vi.fn(async () => opts.legacyReclaimResult ?? false),
    clearFinalizationClaim: vi.fn(async () => true),
    // Expose collected audit events for test assertions.
    _auditEvents: auditEvents,
  } as unknown as IStorage;
}

function getAuditEvents(storage: IStorage): Array<{ action: string; details: unknown }> {
  return (storage as unknown as { _auditEvents: Array<{ action: string; details: unknown }> })._auditEvents;
}

// ── HB-A: fresh lease heartbeat → reclaim blocked ────────────────────────

describe("HB-A — fresh lease heartbeat: reclaim blocked regardless of claim age", () => {
  it("returns claimed=false when heartbeat is fresh", async () => {
    const claimId = "pid-claim-123";
    const storage = makeStorage({
      session: {
        id: 6001,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: freshIso(),
            stage: "synthesis_complete",
            candidateSha256: null,
            generationId: 1,
          },
        },
      },
    });

    const { claimed } = await reclaimStaleSessionFinalization(6001, storage, STALE_MS);

    expect(claimed).toBe(false);
    expect(storage.reclaimStaleFinalizationWithLease).not.toHaveBeenCalled();
  });

  it("emits finalization_reclaim_skipped_fresh_lease audit event", async () => {
    const claimId = "pid-claim-123";
    const storage = makeStorage({
      session: {
        id: 6001,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: freshIso(),
            stage: "synthesis_complete",
            candidateSha256: null,
            generationId: 1,
          },
        },
      },
    });

    await reclaimStaleSessionFinalization(6001, storage, STALE_MS);

    const events = getAuditEvents(storage);
    expect(events.some(e => e.action === "finalization_reclaim_skipped_fresh_lease")).toBe(true);
  });
});

// ── HB-B: stale lease but fresh runtime heartbeat → still blocked ─────────

describe("HB-B — stale lease + fresh runtime heartbeat: reclaim blocked", () => {
  it("returns claimed=false when runtime heartbeat is recent", async () => {
    const claimId = "pid-claim-456";
    const storage = makeStorage({
      session: {
        id: 6002,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        // Runtime heartbeat is fresh (execution is running).
        lastHeartbeatAt: freshIso(),
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: staleIso(),  // Lease is stale.
            stage: "output_contract_gate_complete",
            candidateSha256: null,
            generationId: 1,
          },
        },
      },
    });

    const { claimed } = await reclaimStaleSessionFinalization(6002, storage, STALE_MS);

    expect(claimed).toBe(false);
    expect(storage.reclaimStaleFinalizationWithLease).not.toHaveBeenCalled();
  });

  it("emits finalization_reclaim_skipped_runtime_active audit event", async () => {
    const claimId = "pid-claim-456";
    const storage = makeStorage({
      session: {
        id: 6002,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        lastHeartbeatAt: freshIso(),
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: staleIso(),
            stage: "output_contract_gate_complete",
            candidateSha256: null,
            generationId: 1,
          },
        },
      },
    });

    await reclaimStaleSessionFinalization(6002, storage, STALE_MS);

    const events = getAuditEvents(storage);
    expect(events.some(e => e.action === "finalization_reclaim_skipped_runtime_active")).toBe(true);
  });
});

// ── HB-C: stale lease + stale runtime + atomic compare succeeds ───────────

describe("HB-C — fully stale: atomic compare-and-reclaim succeeds", () => {
  it("returns claimed=true when both lease and runtime are stale", async () => {
    const claimId = "pid-claim-789";
    const storage = makeStorage({
      session: {
        id: 6003,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        // No lastHeartbeatAt → executionIsStale = true.
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: staleIso(),
            stage: "canonical_publication_decision_start",
            candidateSha256: null,
            generationId: 1,
          },
        },
      },
      atomicReclaimResult: true,
    });

    const { claimed } = await reclaimStaleSessionFinalization(6003, storage, STALE_MS);

    expect(claimed).toBe(true);
    expect(storage.reclaimStaleFinalizationWithLease).toHaveBeenCalledTimes(1);
    // Watchdog now retains its claim through recovery (Task #2753 repair).
    // The caller (routes.ts BUG-006 finally block) releases it owner-qualified
    // after ensureCanonicalTerminalClosure completes.
    expect(storage.clearFinalizationClaim).not.toHaveBeenCalled();
  });

  it("passes the correct expectedOwnerClaimId and expectedLeaseHeartbeatAt to the atomic method", async () => {
    const claimId = "pid-claim-789";
    const heartbeatAt = staleIso();
    const storage = makeStorage({
      session: {
        id: 6003,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt,
            stage: "canonical_publication_decision_start",
            candidateSha256: null,
            generationId: 1,
          },
        },
      },
      atomicReclaimResult: true,
    });

    await reclaimStaleSessionFinalization(6003, storage, STALE_MS);

    const call = (storage.reclaimStaleFinalizationWithLease as ReturnType<typeof vi.fn>).mock.calls[0][0] as {
      expectedOwnerClaimId: string;
      expectedLeaseHeartbeatAt: string;
    };
    expect(call.expectedOwnerClaimId).toBe(claimId);
    expect(call.expectedLeaseHeartbeatAt).toBe(heartbeatAt);
  });

  it("watchdogClaimId is returned and clearFinalizationClaim is NOT called during reclaim", async () => {
    const claimId = "pid-claim-789";
    const storage = makeStorage({
      session: {
        id: 6003,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: staleIso(),
            stage: "canonical_publication_decision_start",
            candidateSha256: null,
            generationId: 1,
          },
        },
      },
      atomicReclaimResult: true,
    });

    const { claimed, watchdogClaimId } = await reclaimStaleSessionFinalization(6003, storage, STALE_MS);

    // Watchdog retains claim through recovery (Task #2753 repair):
    // clearFinalizationClaim must NOT be called inside reclaimStaleSessionFinalization.
    // The caller (routes.ts BUG-006 finally block) holds watchdogClaimId and
    // releases the claim owner-qualified after ensureCanonicalTerminalClosure.
    expect(claimed).toBe(true);
    expect(storage.clearFinalizationClaim).not.toHaveBeenCalled();
    // The returned watchdogClaimId must differ from the original owner's claim
    // (the watchdog generated a fresh CAS claim ID, not the stale one).
    expect(watchdogClaimId).not.toBe(claimId);
    expect(watchdogClaimId).toMatch(/^watchdog_6003_\d+$/);
  });
});

// ── HB-D: stale lease + atomic compare FAILS (heartbeat refreshed) ────────

describe("HB-D — concurrent heartbeat refresh defeats atomic reclaim", () => {
  it("returns claimed=false when reclaimStaleFinalizationWithLease returns false", async () => {
    const claimId = "pid-claim-999";
    const storage = makeStorage({
      session: {
        id: 6004,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: staleIso(),
            stage: "synthesis_complete",
            candidateSha256: null,
            generationId: 1,
          },
        },
      },
      atomicReclaimResult: false,
    });

    const { claimed } = await reclaimStaleSessionFinalization(6004, storage, STALE_MS);

    expect(claimed).toBe(false);
    expect(storage.clearFinalizationClaim).not.toHaveBeenCalled();
  });

  it("emits finalization_reclaim_compare_failed audit event", async () => {
    const claimId = "pid-claim-999";
    const storage = makeStorage({
      session: {
        id: 6004,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: staleIso(),
            stage: "synthesis_complete",
            candidateSha256: null,
            generationId: 1,
          },
        },
      },
      atomicReclaimResult: false,
    });

    await reclaimStaleSessionFinalization(6004, storage, STALE_MS);

    const events = getAuditEvents(storage);
    expect(events.some(e => e.action === "finalization_reclaim_compare_failed")).toBe(true);
  });
});

// ── HB-E: owner mismatch → no reclaim ────────────────────────────────────

describe("HB-E — owner mismatch: finalization_claimed_by ≠ lease.claimId", () => {
  it("returns claimed=false when the DB claim owner does not match the lease claimId", async () => {
    const storage = makeStorage({
      session: {
        id: 6005,
        status: "in_progress",
        finalizationClaimedBy: "owner-A",
        adaptiveIntelligence: {
          finalizationLease: {
            claimId: "owner-B",  // Different owner — corrupted state.
            heartbeatAt: staleIso(),
            stage: "synthesis_complete",
            candidateSha256: null,
            generationId: 1,
          },
        },
      },
      atomicReclaimResult: true,
    });

    const { claimed } = await reclaimStaleSessionFinalization(6005, storage, STALE_MS);

    expect(claimed).toBe(false);
    expect(storage.reclaimStaleFinalizationWithLease).not.toHaveBeenCalled();
  });
});

// ── HB-F: terminalStateLocked → no reclaim ───────────────────────────────

describe("HB-F — terminalStateLocked: final write already in flight", () => {
  it("returns claimed=false when terminalStateLocked is true in AI blob", async () => {
    const claimId = "pid-claim-locked";
    const storage = makeStorage({
      session: {
        id: 6006,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          terminalStateLocked: true,
          finalizationLease: {
            claimId,
            heartbeatAt: staleIso(),
            stage: "synthesis_complete",
            candidateSha256: null,
            generationId: 1,
          },
        },
      },
      atomicReclaimResult: true,
    });

    const { claimed } = await reclaimStaleSessionFinalization(6006, storage, STALE_MS);

    expect(claimed).toBe(false);
    expect(storage.reclaimStaleFinalizationWithLease).not.toHaveBeenCalled();
  });
});

// ── HB-G: no-lease legacy path emits legacy audit event ───────────────────

describe("HB-G — legacy no-lease path: emits finalization_reclaim_legacy_no_lease", () => {
  it("emits finalization_reclaim_legacy_no_lease when AI blob has no finalizationLease", async () => {
    const storage = makeStorage({
      session: {
        id: 6007,
        status: "in_progress",
        finalizationClaimedBy: "old-pid-claim",
        adaptiveIntelligence: {},
      },
      legacyReclaimResult: true,
    });

    await reclaimStaleSessionFinalization(6007, storage, STALE_MS);

    const events = getAuditEvents(storage);
    expect(events.some(e => e.action === "finalization_reclaim_legacy_no_lease")).toBe(true);
  });

  it("does NOT call reclaimStaleFinalizationWithLease for legacy sessions", async () => {
    const storage = makeStorage({
      session: {
        id: 6007,
        status: "in_progress",
        finalizationClaimedBy: "old-pid-claim",
        adaptiveIntelligence: {},
      },
      legacyReclaimResult: false,
    });

    await reclaimStaleSessionFinalization(6007, storage, STALE_MS);

    expect(storage.reclaimStaleFinalizationWithLease).not.toHaveBeenCalled();
    expect(storage.reclaimStaleFinalization).toHaveBeenCalledTimes(1);
  });
});
