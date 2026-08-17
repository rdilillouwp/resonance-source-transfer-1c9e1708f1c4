// Task #834 / #848 — finalization-rescue worker tick.
//
// Extracted from `server/routes.ts` so the worker body is independently
// testable. The route layer registers this as a recurring background worker
// (every 60s) via `registerWorker({ name: "finalization-rescue-watchdog", ... })`.
//
// What it does (focused, narrow scope):
//   - Reads sessions in `finalizing` status (via bounded retryQuery).
//   - For any whose `updatedAt` is older than `staleThresholdMs` AND whose
//     `synthesizedOutput` is non-empty, resolves via the canonical arbiter.
//   - Sessions without synthesizedOutput are skipped until a 30-minute
//     hard-stuck threshold, then also resolved via the canonical arbiter.
//
// Single permanent path: canonical publication authority (CPA) decides every
// outcome via runCanonicalPublicationForSession. Legacy V2-only and legacy
// atomicFinalizeSession paths have been permanently removed.

import { storage } from "../../storage";
import {
  evaluateSessionLiveness,
  getLatestSessionLiveness,
  type SessionLivenessSnapshot,
} from "../../../shared/session-liveness";
import { runCanonicalPublicationForSession } from "./terminal-outcome/canonical-publication-decision";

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

  // getSessionsByStatuses is wrapped in retryQuery (storage.ts) — bounded
  // pool-exhaustion retry is applied automatically; no extra wrapping needed.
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
    const updatedAtMs = new Date(s.updatedAt).getTime();
    const rawCreatedAtMs = new Date(s.createdAt).getTime();
    const createdAtMs = Number.isFinite(rawCreatedAtMs) ? rawCreatedAtMs : updatedAtMs;
    const stageAgeMs = Number.isFinite(updatedAtMs) ? Math.max(0, now - updatedAtMs) : 0;
    const sessionAgeMs = Number.isFinite(createdAtMs) ? Math.max(0, now - createdAtMs) : stageAgeMs;
    const hasSynth = !!(s.synthesizedOutput && s.synthesizedOutput.trim().length > 0);

    // Finalization rescue follows the same heartbeat-governed lifetime contract
    // as every other watchdog.  `updatedAt` remains a legacy activity fallback
    // only when no durable liveness audit exists; total session age never grants
    // terminal authority.  No-synthesis finalization receives the existing 30m
    // inactivity window, while a synthesized candidate uses the normal stale
    // threshold.
    const getAuditLogs = (storage as unknown as {
      getAuditLogs?: (sessionId?: number, limit?: number) => Promise<Array<{ action?: unknown; createdAt?: unknown }>>;
    }).getAuditLogs;
    const auditLogs = typeof getAuditLogs === "function"
      ? (await Promise.resolve(getAuditLogs.call(storage, s.id, 500)).catch(() => [])) ?? []
      : [];
    const durableLatest = getLatestSessionLiveness(auditLogs, now);
    const legacyUpdatedAt: SessionLivenessSnapshot | null = Number.isFinite(updatedAtMs)
      ? {
          action: "finalization_started",
          at: new Date(updatedAtMs).toISOString(),
          ageMs: stageAgeMs,
        }
      : null;
    // Once any durable liveness receipt exists, it is authoritative.  `updatedAt`
    // is only a compatibility fallback for old rows that have no heartbeat or
    // progress audit at all; unrelated row writes must not keep a dead session
    // alive or hide a stale durable lease.
    const latest = durableLatest ?? legacyUpdatedAt;
    const livenessThresholdMs = hasSynth
      ? staleThresholdMs
      : Math.max(staleThresholdMs, 30 * 60 * 1000);
    const liveness = evaluateSessionLiveness({
      status: s.status,
      sessionAgeMs,
      latest,
      staleAfterMs: livenessThresholdMs,
    });

    if (!liveness.shouldTerminate) {
      if (hasSynth) result.skippedFresh += 1;
      else result.skippedNoSynth += 1;
      continue;
    }

    const ageMs = latest?.ageMs ?? sessionAgeMs;
    if (!hasSynth) {
      // No-synthesis recovery is based on 30 minutes of missing durable
      // liveness, not 30 minutes of total wall-clock age.
      const HARD_STUCK_THRESHOLD_MS = Math.max(staleThresholdMs, 30 * 60 * 1000);
      if (ageMs >= HARD_STUCK_THRESHOLD_MS) {
        try {
          const { decision } = await runCanonicalPublicationForSession(storage, s.id, {
            userInput: ((s as Record<string, unknown>).userInput as string | undefined) ?? "",
          });
          result.rescued += 1;
          console.warn(
            `[FINALIZATION-RESCUE] Session ${s.id}: hard-stuck (${Math.round(ageMs / 60000)} min without durable liveness, no synthesizedOutput) — CPA resolved to '${decision.publicationState}'`,
          );
        } catch (hardStuckErr: unknown) {
          console.warn(
            "[FINALIZATION-RESCUE] hard-stuck CPA resolve failed:",
            hardStuckErr instanceof Error ? hardStuckErr.message : String(hardStuckErr),
          );
          result.errors += 1;
        }
      } else {
        result.skippedNoSynth += 1;
      }
      continue;
    }

    try {
      const { decision } = await runCanonicalPublicationForSession(storage, s.id, {
        userInput: ((s as Record<string, unknown>).userInput as string | undefined) ?? "",
      });
      await storage.createAuditLog({
        sessionId: s.id,
        action: "finalization_rescue_completed",
        details: {
          ageMinutes: Math.round(ageMs / 60000),
          recoveredAt: new Date().toISOString(),
          source: "finalization-rescue-watchdog",
          via: "canonical_publication_authority",
          publicationClass: decision.publicationClass,
          publicationState: decision.publicationState,
        },
      }).catch((err: unknown) => console.warn('[FINALIZATION-RESCUE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
      result.rescued += 1;
      console.log(
        `[FINALIZATION-RESCUE] Session ${s.id}: rescued via CPA after ${Math.round(ageMs / 60000)} min — publicationState='${decision.publicationState}'`,
      );
    } catch (err) {
      result.errors += 1;
      console.error(
        `[FINALIZATION-RESCUE] Session ${s.id}: rescue tick threw:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  return result;
}
