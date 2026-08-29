import type { IStorage } from "../../../storage";
import {
  resolveFinalizationLeaseTimeoutMs,
  readFinalizationLeaseSnapshot,
} from "./finalization-lease";
import { isTerminalSessionStatus } from "../../../../shared/session-state-machine";

// BUG-006: default stale-claim threshold is derived from resolveFinalizationLeaseTimeoutMs
// (finalization-lease.ts), which reads FINALIZATION_STALE_CLAIM_TIMEOUT_MS and falls back
// to 5 min. Using a single shared resolver ensures routes.ts and the watchdog are always
// in sync without requiring a runtime env-var re-parse here.
const DEFAULT_STALE_MS = resolveFinalizationLeaseTimeoutMs();

/**
 * BUG-006 / Repair 1: Watchdog entry-point for reclaiming stale finalization claims.
 *
 * A finalization claim is reclaimable only when ALL of the following are true:
 *   1. The session is nonterminal.
 *   2. A finalization claim is held (finalization_claimed_by is set).
 *   3. loopActive is not true.
 *   4. terminalStateLocked is not true in the AI blob.
 *   5. The claim owner matches the lease claimId stored in the AI blob.
 *   6. The lease heartbeat exists AND is stale (age > staleMs).
 *   7. The session/runtime heartbeat is stale or absent.
 *
 * A fresh lease heartbeat blocks reclaim even when finalization_claimed_at is
 * older than the TTL. This makes the heartbeat a real lease signal, not just
 * telemetry.
 *
 * Legacy compatibility: sessions that hold a claim but have no finalizationLease
 * in their AI blob are handled by a separate claim-age-only path (with a 2×
 * compatibility threshold) so they remain recoverable without prematurely
 * bypassing the heartbeat protection for sessions that do have leases.
 *
 * Atomic reclaim: the heartbeat-aware path calls reclaimStaleFinalizationWithLease
 * which includes the expected heartbeatAt in the UPDATE WHERE predicate. If the
 * owner refreshed the heartbeat between the watchdog read and the UPDATE, the
 * stored heartbeatAt no longer equals expectedLeaseHeartbeatAt and the update
 * affects zero rows (compare-and-swap failure → no reclaim).
 */
export async function reclaimStaleSessionFinalization(
  sessionId: number,
  storage: IStorage,
  staleMs: number = DEFAULT_STALE_MS,
): Promise<{ claimed: boolean; watchdogClaimId: string }> {
  const watchdogClaimId = `watchdog_${sessionId}_${Date.now()}`;
  let claimed = false;

  try {
    // ── Step 1: Read the current session state ────────────────────────────
    const session = typeof storage.getSession === "function"
      ? await storage.getSession(sessionId)
      : undefined;

    if (!session) {
      // Session not found — nothing to reclaim. This is not an error:
      // the session may have already completed and been cleaned up.
      return { claimed: false, watchdogClaimId };
    }

    // ── Step 2: Short-circuit on terminal or recoverably parked status ────
    // `interrupted` is nonterminal so it can be resumed, but a generic stale
    // finalization watchdog must never reclaim/finalize it before that resume.
    const observedStatus = String(session.status ?? "");
    if (observedStatus === "interrupted" || isTerminalSessionStatus(observedStatus)) {
      return { claimed: false, watchdogClaimId };
    }

    // ── Step 3: Check whether the session is currently claimed ─────────────
    const currentOwner = session.finalizationClaimedBy;
    if (!currentOwner) {
      // No active claim — nothing to reclaim.
      return { claimed: false, watchdogClaimId };
    }

    // ── Step 4: Read the finalization lease from the AI blob ───────────────
    const ai = session.adaptiveIntelligence as Record<string, unknown> | null | undefined ?? {};
    const lease = readFinalizationLeaseSnapshot(ai);

    // terminalStateLocked guard
    if ((ai as Record<string, unknown>).terminalStateLocked === true) {
      return { claimed: false, watchdogClaimId };
    }

    // loopActive guard (field may not be present on DB session — treat absence as not active)
    if ((session as unknown as Record<string, unknown>).loopActive === true) {
      return { claimed: false, watchdogClaimId };
    }

    // ── Step 5: Evaluate heartbeat staleness ───────────────────────────────
    const leaseHeartbeatTime = lease.heartbeatAt
      ? Date.parse(lease.heartbeatAt)
      : Number.NaN;
    const leaseAgeMs = Number.isFinite(leaseHeartbeatTime)
      ? Date.now() - leaseHeartbeatTime
      : null;

    const runtimeHeartbeatTime =
      (session as unknown as Record<string, unknown>).lastHeartbeatAt
        ? new Date(String((session as unknown as Record<string, unknown>).lastHeartbeatAt)).getTime()
        : Number.NaN;
    const runtimeHeartbeatAgeMs = Number.isFinite(runtimeHeartbeatTime)
      ? Date.now() - runtimeHeartbeatTime
      : null;

    const leaseIsStale = leaseAgeMs !== null && leaseAgeMs > staleMs;
    const executionIsStale =
      runtimeHeartbeatAgeMs === null ||
      runtimeHeartbeatAgeMs > staleMs;
    const ownerMatchesLease =
      typeof currentOwner === "string" &&
      lease.claimId === currentOwner;

    // ── Step 6: Decide reclaim eligibility ───────────────────────────────
    // ── Path A: session has a lease (heartbeat-aware path) ───────────────
    if (lease.heartbeatAt !== null) {
      // Owner mismatch: lease belongs to a different owner than the DB column.
      // This is a corrupted state — do not reclaim.
      if (!ownerMatchesLease) {
        return { claimed: false, watchdogClaimId };
      }

      // Fresh lease: active finalization is running — do not reclaim.
      if (!leaseIsStale) {
        void emitAuditEvent(storage, sessionId, "finalization_reclaim_skipped_fresh_lease", {
          observedClaimOwner: currentOwner,
          leaseClaimId: lease.claimId,
          leaseStage: lease.stage,
          leaseHeartbeatAgeMs: leaseAgeMs,
          runtimeHeartbeatAgeMs,
          staleThresholdMs: staleMs,
          candidateSha256: lease.candidateSha256,
        });
        console.info(
          `[BUG-006][WATCHDOG] session=${sessionId}: skipping reclaim — lease heartbeat is fresh ` +
          `(age=${leaseAgeMs}ms < TTL=${staleMs}ms stage=${lease.stage ?? "unknown"})`,
        );
        return { claimed: false, watchdogClaimId };
      }

      // Runtime is still active (recent session heartbeat): do not reclaim.
      if (!executionIsStale) {
        void emitAuditEvent(storage, sessionId, "finalization_reclaim_skipped_runtime_active", {
          observedClaimOwner: currentOwner,
          leaseClaimId: lease.claimId,
          leaseStage: lease.stage,
          leaseHeartbeatAgeMs: leaseAgeMs,
          runtimeHeartbeatAgeMs,
          staleThresholdMs: staleMs,
          candidateSha256: lease.candidateSha256,
        });
        console.info(
          `[BUG-006][WATCHDOG] session=${sessionId}: skipping reclaim — runtime heartbeat is recent ` +
          `(age=${runtimeHeartbeatAgeMs}ms < TTL=${staleMs}ms)`,
        );
        return { claimed: false, watchdogClaimId };
      }

      // ── Step 6.5: Stage deadline check (Task #2753 — lease hardening) ────
      // A session with a fresh stage deadline is protected from reclaim even
      // when both the lease heartbeat and runtime heartbeat are stale.
      // The stageDeadlineAt field encodes the latest timestamp by which the
      // current stage should have completed. A frozen finalization will
      // eventually exhaust both its renewal window (leaseIsStale) AND its
      // stage deadline (stageDeadlineExpired). Both must be true to reclaim.
      //
      // Null stageDeadlineAt → legacy session (no stage tracking) → treat as
      // expired so old sessions remain recoverable under the legacy path.
      const stageDeadlineAtMs = lease.stageDeadlineAt
        ? new Date(lease.stageDeadlineAt).getTime()
        : Number.NaN;
      const stageDeadlineExpired =
        !Number.isFinite(stageDeadlineAtMs) || stageDeadlineAtMs < Date.now();

      if (!stageDeadlineExpired) {
        void emitAuditEvent(storage, sessionId, "finalization_reclaim_skipped_stage_active", {
          observedClaimOwner: currentOwner,
          leaseClaimId: lease.claimId,
          leaseStage: lease.stage,
          stageDeadlineAt: lease.stageDeadlineAt,
          leaseHeartbeatAgeMs: leaseAgeMs,
          runtimeHeartbeatAgeMs,
          staleThresholdMs: staleMs,
          candidateSha256: lease.candidateSha256,
        });
        console.info(
          `[BUG-006][WATCHDOG] session=${sessionId}: skipping reclaim — stage deadline active ` +
          `(stage=${lease.stage ?? "unknown"} deadline=${lease.stageDeadlineAt ?? "null"})`,
        );
        return { claimed: false, watchdogClaimId };
      }

      // All three conditions met (lease stale + runtime stale + stage deadline expired):
      // attempt atomic compare-and-swap reclaim.
      const staleBefore = new Date(Date.now() - staleMs);
      let atomicResult = false;
      try {
        atomicResult = await (storage as unknown as {
          reclaimStaleFinalizationWithLease(p: unknown): Promise<boolean>;
        }).reclaimStaleFinalizationWithLease({
          sessionId,
          watchdogClaimId,
          expectedOwnerClaimId: currentOwner,
          expectedLeaseHeartbeatAt: lease.heartbeatAt,
          staleBefore,
          // Task #2753: pass observed sequence+stage so a concurrent refresh
          // that increments the sequence defeats this reclaim (CAS protection).
          expectedHeartbeatSequence: lease.heartbeatSequence ?? undefined,
          expectedStage: lease.stage ?? undefined,
        });
      } catch (atomicErr: unknown) {
        console.warn(
          `[BUG-006][WATCHDOG] session=${sessionId}: heartbeat-aware atomic reclaim threw:`,
          atomicErr instanceof Error ? atomicErr.message : String(atomicErr),
        );
      }

      if (!atomicResult) {
        // Heartbeat was refreshed between our read and the UPDATE — owner is alive.
        void emitAuditEvent(storage, sessionId, "finalization_reclaim_compare_failed", {
          observedClaimOwner: currentOwner,
          leaseClaimId: lease.claimId,
          leaseStage: lease.stage,
          leaseHeartbeatAgeMs: leaseAgeMs,
          runtimeHeartbeatAgeMs,
          staleThresholdMs: staleMs,
          candidateSha256: lease.candidateSha256,
        });
        console.info(
          `[BUG-006][WATCHDOG] session=${sessionId}: atomic compare-and-reclaim failed — ` +
          `lease was refreshed between watchdog read and UPDATE (owner is alive).`,
        );
        return { claimed: false, watchdogClaimId };
      }

      claimed = true;
      console.warn(
        `[BUG-006][WATCHDOG] session=${sessionId}: heartbeat-aware stale claim reclaimed ` +
        `(watchdogClaimId=${watchdogClaimId}, staleThresholdMs=${staleMs}, ` +
        `leaseAge=${leaseAgeMs}ms, stage=${lease.stage ?? "unknown"}). ` +
        `Watchdog retains claim through recovery; caller releases it owner-qualified ` +
        `via clearFinalizationClaim after ensureCanonicalTerminalClosure completes.`,
      );

      // ── Watchdog claim retention (Task #2753 repair) ──────────────────
      // The watchdog DOES NOT release the claim here. Releasing it before
      // recovery creates a window where the old owner (still running with a
      // stale sequence) could heartbeat-write, re-acquire the claim via
      // tryClaimFinalization, and overwrite the recovery result.
      //
      // Instead, the caller (routes.ts BUG-006 block) holds watchdogClaimId
      // through the ensureCanonicalTerminalClosure call and then releases it
      // via storage.clearFinalizationClaim(sessionId, watchdogClaimId) in a
      // finally block — owner-qualified, after recovery is complete.

    } else {
      // ── Path B: no lease in AI blob (legacy session) ───────────────────
      // Use claim-age-only detection with a 2× compatibility threshold so
      // old sessions remain recoverable without applying the heartbeat gate
      // to sessions that predate the lease subsystem.
      const legacyThresholdMs = staleMs * 2;

      void emitAuditEvent(storage, sessionId, "finalization_reclaim_legacy_no_lease", {
        observedClaimOwner: currentOwner,
        leaseClaimId: null,
        leaseStage: null,
        leaseHeartbeatAgeMs: null,
        runtimeHeartbeatAgeMs,
        staleThresholdMs: legacyThresholdMs,
        candidateSha256: null,
      });
      console.info(
        `[BUG-006][WATCHDOG] session=${sessionId}: no finalizationLease in AI blob — ` +
        `using legacy claim-age path with ${legacyThresholdMs}ms threshold.`,
      );

      const legacyResult = await storage.reclaimStaleFinalization(
        sessionId,
        watchdogClaimId,
        legacyThresholdMs,
      );

      if (legacyResult) {
        claimed = true;
        console.warn(
          `[BUG-006][WATCHDOG] session=${sessionId}: legacy stale claim reclaimed ` +
          `(watchdogClaimId=${watchdogClaimId}, legacyThresholdMs=${legacyThresholdMs}). ` +
          `Watchdog retains claim through recovery; caller releases it owner-qualified ` +
          `via clearFinalizationClaim after ensureCanonicalTerminalClosure completes.`,
        );
        // Watchdog retains claim — see Path A comment above for the rationale.
      }
    }

  } catch (err: unknown) {
    console.warn(
      `[BUG-006][WATCHDOG] session=${sessionId}: stale reclaim attempt failed:`,
      err instanceof Error ? err.message : String(err),
    );
  }
  return { claimed, watchdogClaimId };
}

/** Fire-and-forget audit event emission. Never throws. */
function emitAuditEvent(
  storage: IStorage,
  sessionId: number,
  action: string,
  details: Record<string, unknown>,
): Promise<void> {
  return storage.createAuditLog({ sessionId, action, details })
    .catch((e: unknown) => {
      console.warn(
        `[BUG-006][WATCHDOG-AUDIT] session=${sessionId}: audit write for ${action} failed:`,
        e instanceof Error ? e.message : String(e),
      );
    }) as Promise<void>;
}
