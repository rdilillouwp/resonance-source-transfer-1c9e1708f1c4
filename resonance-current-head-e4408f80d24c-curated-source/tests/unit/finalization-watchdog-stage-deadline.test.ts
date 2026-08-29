/**
 * Task #2753 — long-run finalization lease hardening: watchdog stage-deadline tests.
 *
 * Covers:
 *   Test B: frozen finalizer (stale HB + expired stage deadline) → watchdog reclaims
 *   Test C: sequence 12→13 race → zero rows + compare failed
 *   Test E: active stage deadline blocks premature reclaim (inverse of B)
 *   Test F: legacy no-lease session recovered via doubled-TTL path unaffected
 */

import { describe, it, expect, vi } from "vitest";
import { reclaimStaleSessionFinalization } from "../../server/lib/runtime/terminal-outcome/finalization-watchdog";

// ── Helper types ──────────────────────────────────────────────────────────

type MockStorage = {
  getSession: ReturnType<typeof vi.fn>;
  reclaimStaleFinalization: ReturnType<typeof vi.fn>;
  reclaimStaleFinalizationWithLease: ReturnType<typeof vi.fn>;
  clearFinalizationClaim: ReturnType<typeof vi.fn>;
  createAuditLog: ReturnType<typeof vi.fn>;
};

function makeStorage(overrides: Partial<MockStorage> = {}): MockStorage {
  return {
    getSession: vi.fn(async () => undefined),
    reclaimStaleFinalization: vi.fn(async () => false),
    reclaimStaleFinalizationWithLease: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => true),
    createAuditLog: vi.fn(async () => {}),
    ...overrides,
  };
}

/** Builds a stale ISO timestamp (staleMs + 1s ago). */
function staleIso(staleMs: number = 300_000): string {
  return new Date(Date.now() - staleMs - 1000).toISOString();
}

/** Builds a future ISO timestamp (N ms from now). */
function futureIso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

/** Builds a past ISO timestamp (N ms ago). */
function pastIso(offsetMs: number): string {
  return new Date(Date.now() - offsetMs).toISOString();
}

const STALE_MS = 300_000; // 5 min

// ─── Test B: frozen finalizer → watchdog reclaims ───────────────────────

describe("Test B — frozen finalizer with stale HB + expired stage deadline → reclaim", () => {
  it("reclaims when both lease heartbeat AND stage deadline are stale", async () => {
    const claimId = "owner-claim-B";
    const staleHeartbeat = staleIso(STALE_MS);
    // Stage deadline expired 2 minutes ago
    const expiredDeadline = pastIso(2 * 60 * 1000);

    const storage = makeStorage({
      getSession: vi.fn(async () => ({
        id: 1001,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: staleHeartbeat,
            heartbeatSequence: 5,
            stage: "language_sharpening",
            stageStartedAt: pastIso(20 * 60 * 1000),  // 20 min ago
            stageDeadlineAt: expiredDeadline,
            candidateSha256: null,
            generationId: null,
          },
        },
        // Also stale runtime heartbeat
        lastHeartbeatAt: staleIso(STALE_MS),
      })),
    });

    const result = await reclaimStaleSessionFinalization(1001, storage as never, STALE_MS);

    expect(result.claimed).toBe(true);
    expect(storage.reclaimStaleFinalizationWithLease).toHaveBeenCalledTimes(1);
    // Verify the new sequence+stage params are passed to the CAS
    const call = (storage.reclaimStaleFinalizationWithLease as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(call.expectedHeartbeatSequence).toBe(5);
    expect(call.expectedStage).toBe("language_sharpening");
  });

  it("emits the standard reclaim audit event on successful reclaim", async () => {
    const claimId = "owner-claim-B2";

    const storage = makeStorage({
      getSession: vi.fn(async () => ({
        id: 1002,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: staleIso(STALE_MS),
            heartbeatSequence: 3,
            stage: "terminal_persist_start",
            stageStartedAt: pastIso(10 * 60 * 1000),
            stageDeadlineAt: pastIso(8 * 60 * 1000),  // expired 8 min ago
            candidateSha256: null,
            generationId: null,
          },
        },
        lastHeartbeatAt: staleIso(STALE_MS),
      })),
    });

    const result = await reclaimStaleSessionFinalization(1002, storage as never, STALE_MS);
    expect(result.claimed).toBe(true);
    // Watchdog retains claim through recovery (Task #2753 repair):
    // clearFinalizationClaim must NOT be called inside reclaimStaleSessionFinalization.
    // The caller (routes.ts BUG-006 finally block) releases it owner-qualified
    // after ensureCanonicalTerminalClosure completes.
    expect(storage.clearFinalizationClaim).not.toHaveBeenCalled();
  });
});

// ─── Test E: active stage deadline blocks premature reclaim ─────────────

describe("Test E — active stage deadline prevents reclaim even when HB stale", () => {
  it("skips reclaim when stage deadline is still in the future", async () => {
    const claimId = "owner-claim-E";
    // Lease heartbeat is stale (old finalization crashed without renewing HB)
    // BUT stage deadline is still active (sharpening has 15 min budget, only 10 min elapsed)
    const staleHb = staleIso(STALE_MS);
    const activeStageDl = futureIso(5 * 60 * 1000); // 5 min left

    const storage = makeStorage({
      getSession: vi.fn(async () => ({
        id: 1003,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: staleHb,
            heartbeatSequence: 8,
            stage: "language_sharpening",
            stageStartedAt: pastIso(10 * 60 * 1000),
            stageDeadlineAt: activeStageDl,  // still in the future
            candidateSha256: null,
            generationId: null,
          },
        },
        lastHeartbeatAt: staleIso(STALE_MS),
      })),
    });

    const result = await reclaimStaleSessionFinalization(1003, storage as never, STALE_MS);

    // Must NOT reclaim — stage is still within budget
    expect(result.claimed).toBe(false);
    expect(storage.reclaimStaleFinalizationWithLease).not.toHaveBeenCalled();
    // Audit event for stage active skip must be emitted
    const auditCalls = (storage.createAuditLog as ReturnType<typeof vi.fn>).mock.calls.map(
      (c) => c[0].action as string,
    );
    expect(auditCalls).toContain("finalization_reclaim_skipped_stage_active");
  });

  it("skips reclaim when runtime is active even without stage deadline", async () => {
    // This is the existing HB-B behavior preserved after the stage deadline change
    const claimId = "owner-claim-E2";
    const staleHb = staleIso(STALE_MS);
    const freshRuntime = new Date(Date.now() - 5000).toISOString(); // 5s ago

    const storage = makeStorage({
      getSession: vi.fn(async () => ({
        id: 1004,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: staleHb,
            heartbeatSequence: 2,
            stage: "output_contract_gate_start",
            stageStartedAt: pastIso(1000),
            stageDeadlineAt: pastIso(1000), // expired, but runtime is fresh
            candidateSha256: null,
            generationId: null,
          },
        },
        lastHeartbeatAt: freshRuntime,  // fresh runtime heartbeat
      })),
    });

    const result = await reclaimStaleSessionFinalization(1004, storage as never, STALE_MS);

    // Must NOT reclaim — runtime heartbeat is fresh (HB-B behavior preserved)
    expect(result.claimed).toBe(false);
    expect(storage.reclaimStaleFinalizationWithLease).not.toHaveBeenCalled();
  });
});

// ─── Test C: heartbeatSequence race → CAS fail → claimed=false ───────────

describe("Test C — heartbeatSequence race: concurrent refresh defeats reclaim CAS", () => {
  it("returns claimed=false when reclaimStaleFinalizationWithLease returns false", async () => {
    // Simulate: watchdog reads seq=12, owner refreshes to seq=13 concurrently.
    // The CAS with seq=12 returns false (zero rows updated).
    const claimId = "owner-claim-C";

    const storage = makeStorage({
      getSession: vi.fn(async () => ({
        id: 1005,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: staleIso(STALE_MS),
            heartbeatSequence: 12,
            stage: "advisory_recovery",
            stageStartedAt: pastIso(20 * 60 * 1000),
            stageDeadlineAt: pastIso(5 * 60 * 1000), // expired
            candidateSha256: null,
            generationId: null,
          },
        },
        lastHeartbeatAt: staleIso(STALE_MS),
      })),
      // Simulate CAS failure (owner refreshed sequence to 13 before our UPDATE)
      reclaimStaleFinalizationWithLease: vi.fn(async () => false),
    });

    const result = await reclaimStaleSessionFinalization(1005, storage as never, STALE_MS);

    // CAS failed → claimed=false
    expect(result.claimed).toBe(false);
    expect(storage.reclaimStaleFinalizationWithLease).toHaveBeenCalledTimes(1);

    // Verify the expected sequence was passed to the CAS call
    const call = (storage.reclaimStaleFinalizationWithLease as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(call.expectedHeartbeatSequence).toBe(12);
    expect(call.expectedStage).toBe("advisory_recovery");
    expect(call.expectedOwnerClaimId).toBe(claimId);

    // Audit event for CAS failure must be emitted
    const auditActions = (storage.createAuditLog as ReturnType<typeof vi.fn>).mock.calls.map(
      (c) => c[0].action as string,
    );
    expect(auditActions).toContain("finalization_reclaim_compare_failed");
  });

  it("passes null sequence as undefined when lease has no heartbeatSequence (legacy)", async () => {
    // A session with a heartbeat but no heartbeatSequence (older format)
    const claimId = "owner-claim-C2";

    const storage = makeStorage({
      getSession: vi.fn(async () => ({
        id: 1006,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: staleIso(STALE_MS),
            // No heartbeatSequence field
            stage: "output_contract_gate_complete",
            stageStartedAt: pastIso(10 * 60 * 1000),
            stageDeadlineAt: pastIso(8 * 60 * 1000), // expired
            candidateSha256: null,
            generationId: null,
          },
        },
        lastHeartbeatAt: staleIso(STALE_MS),
      })),
    });

    const result = await reclaimStaleSessionFinalization(1006, storage as never, STALE_MS);
    expect(result.claimed).toBe(true);

    // heartbeatSequence is null → should be passed as undefined (no predicate)
    const call = (storage.reclaimStaleFinalizationWithLease as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(call.expectedHeartbeatSequence === null || call.expectedHeartbeatSequence === undefined).toBe(true);
  });
});

// ─── Test F: legacy no-lease sessions still recovered ────────────────────

describe("Test F — legacy no-lease sessions use claim-age-only path (unaffected)", () => {
  it("uses doubled-TTL claim-age path when no finalizationLease in AI blob", async () => {
    const claimId = "legacy-owner-F";

    const storage = makeStorage({
      getSession: vi.fn(async () => ({
        id: 1007,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          // NO finalizationLease field — legacy session
          synthesisStatus: "completed",
        },
        lastHeartbeatAt: staleIso(STALE_MS),
      })),
      reclaimStaleFinalization: vi.fn(async () => true),
    });

    const result = await reclaimStaleSessionFinalization(1007, storage as never, STALE_MS);

    expect(result.claimed).toBe(true);
    // Legacy path uses reclaimStaleFinalization (not the heartbeat-aware version)
    expect(storage.reclaimStaleFinalization).toHaveBeenCalledTimes(1);
    expect(storage.reclaimStaleFinalizationWithLease).not.toHaveBeenCalled();

    // Verify doubled threshold was used
    const legacyCall = (storage.reclaimStaleFinalization as ReturnType<typeof vi.fn>).mock.calls[0];
    const legacyThreshold = legacyCall[2] as number;
    expect(legacyThreshold).toBe(STALE_MS * 2);
  });

  it("emits legacy_no_lease audit event for legacy sessions", async () => {
    const claimId = "legacy-owner-F2";

    const storage = makeStorage({
      getSession: vi.fn(async () => ({
        id: 1008,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          someOtherField: "value",
          // No finalizationLease
        },
        lastHeartbeatAt: staleIso(STALE_MS),
      })),
      reclaimStaleFinalization: vi.fn(async () => false),
    });

    await reclaimStaleSessionFinalization(1008, storage as never, STALE_MS);

    const auditActions = (storage.createAuditLog as ReturnType<typeof vi.fn>).mock.calls.map(
      (c) => c[0].action as string,
    );
    expect(auditActions).toContain("finalization_reclaim_legacy_no_lease");
  });

  it("modern lease sessions with fresh HB are NOT affected by stage deadline addition", async () => {
    // A session with a fresh heartbeat — must still be protected by the HB check
    // (stage deadline check is never reached for fresh-HB sessions)
    const claimId = "modern-owner-F3";
    const freshHb = new Date(Date.now() - 5000).toISOString(); // 5s ago

    const storage = makeStorage({
      getSession: vi.fn(async () => ({
        id: 1009,
        status: "in_progress",
        finalizationClaimedBy: claimId,
        adaptiveIntelligence: {
          finalizationLease: {
            claimId,
            heartbeatAt: freshHb,
            heartbeatSequence: 42,
            stage: "language_sharpening",
            stageStartedAt: pastIso(10 * 60 * 1000),
            stageDeadlineAt: pastIso(5 * 60 * 1000), // deadline expired, but HB is fresh
            candidateSha256: null,
            generationId: null,
          },
        },
        lastHeartbeatAt: freshHb,
      })),
    });

    const result = await reclaimStaleSessionFinalization(1009, storage as never, STALE_MS);

    // Fresh heartbeat → must not reclaim (HB-A behavior preserved)
    expect(result.claimed).toBe(false);
    expect(storage.reclaimStaleFinalizationWithLease).not.toHaveBeenCalled();
  });
});
