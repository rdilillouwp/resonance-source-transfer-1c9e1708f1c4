// ═══════════════════════════════════════════════════════════════════════════
// ORPHAN RECOVERY SWEEP — Task #2361
//
// CAS-protected batch sweep for stale in-progress sessions that have no
// established terminal authority.  The sweep is designed to be safe to run
// concurrently with the canonical terminal writers:
//
//   1. Pre-filter by V2 terminal-authority resolver (hasEstablishedTerminalAuthority).
//      This eliminates sessions whose in-memory AI envelope already records a
//      terminal outcome — they should NOT be overwritten by a recovery sweep.
//
//   2. Batch active-work detection: a single SQL query per batch (≤100 sessions)
//      identifies sessions that still have running/executing phase_executions.
//      Those sessions are excluded — a live phase runner owns them.
//
//   3. Compare-and-set write: the actual recovery write carries
//        AND updated_at = $observedUpdatedAt
//        AND publication_state IS NULL
//        AND terminal_truth_snapshot IS NULL
//      in the WHERE clause.  If a concurrent canonical writer updated the
//      session between the scan and this write, the UPDATE returns 0 rows and
//      the candidate is silently skipped (not an error).
//
//   4. For V2 sessions: a CAS marker write followed by persistTerminalOutcome
//      with buildFailureEnvelopeOutcome({ errorClass: "OrphanedSessionRecovery" }).
//      For V1 sessions: legacyOrphanRecoveryFailedColumns (also CAS-aware).
//
// INJECTABLE DEPS: runOrphanRecoverySweep accepts an OrphanSweepDeps object
// so that callers (and tests) can substitute implementations of each I/O
// operation.  buildDefaultSweepDeps() returns the live production wiring.
// ═══════════════════════════════════════════════════════════════════════════

import { db } from "../../../db";
import { sessions, phaseExecutions } from "@shared/schema";
import { sql, eq, and, inArray } from "drizzle-orm";
import {
  isTerminalOutcomeV2Enabled,
  buildFailureEnvelopeOutcome,
  persistTerminalOutcome,
} from "./index";
import { legacyOrphanRecoveryFailedColumns } from "./legacy-fallback";
import { storage } from "../../../storage";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

// ─── Public types ────────────────────────────────────────────────────────────

export interface OrphanCandidate {
  id: number;
  updatedAt: Date;
  publicationState: string | null;
  terminalTruthSnapshot: unknown;
  adaptiveIntelligence: unknown;
}

export interface OrphanSweepResult {
  recovered: number;
  casRejected: number;
  activeWorkExcluded: number;
  v2ResolverExcluded: number;
  errored: number;
}

// ─── Injectable dependency surface ──────────────────────────────────────────
//
// Each operation is separated into its own injectable so unit tests can
// substitute controlled return values without mocking entire modules.

export interface OrphanSweepDeps {
  /** Return session IDs in the batch that have an active phase execution. */
  queryActivePhaseExecutions: (batchIds: number[]) => Promise<Array<{ sessionId: number }>>;

  /**
   * CAS claim write for V2 sessions.
   * Writes a non-terminal marker (failureReason) with CAS guards:
   *   AND updated_at = observedUpdatedAt
   *   AND publication_state IS NULL
   *   AND terminal_truth_snapshot IS NULL
   * Returns true if 1 row was affected (claim succeeded), false if 0 rows
   * (CAS rejected — another writer updated the session since the scan).
   */
  casClaimV2Session: (id: number, observedUpdatedAt: Date, reason: string) => Promise<boolean>;

  /**
   * Full V2 canonical terminal persistence after a successful CAS claim.
   * Returns { skipped: true } if the finalization claim gate rejects.
   */
  persistV2Outcome: (sessionId: number, reason: string) => Promise<{ skipped: boolean }>;

  /**
   * V1 atomic orphan-failure write with CAS on updatedAt.
   * Returns the rows that were updated — empty array means CAS rejected.
   */
  persistV1Outcome: (sessionId: number, reason: string, observedUpdatedAt: Date) => Promise<Array<{ id: number }>>;

  /** Feature flag check. */
  isV2Enabled: () => boolean;
}

// ─── V2 terminal-authority resolver ─────────────────────────────────────────
//
// Exported so tests can drive it directly without a full sweep.
//
// A session already has "established terminal authority" when ANY of these
// is true:
//   • publicationState is non-null and non-empty  (canonical publication written)
//   • terminalTruthSnapshot is non-null            (V2 truth snapshot written)
//   • ai.terminalStateLocked === true              (AI envelope records lock)
//   • ai.terminalOutcome.publicationState is set   (V2 outcome in AI envelope)
//
// Sessions matching any criterion are NOT swept — a concurrent canonical
// writer already owns them.

export function hasEstablishedTerminalAuthority(candidate: OrphanCandidate): boolean {
  if (
    candidate.publicationState !== null &&
    candidate.publicationState !== undefined &&
    String(candidate.publicationState).length > 0
  ) {
    return true;
  }
  if (candidate.terminalTruthSnapshot !== null && candidate.terminalTruthSnapshot !== undefined) {
    return true;
  }
  const ai = (candidate.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? {};
  if (ai.terminalStateLocked === true) {
    return true;
  }
  const terminalOutcome = ai.terminalOutcome as Record<string, unknown> | undefined;
  if (
    terminalOutcome &&
    typeof terminalOutcome.publicationState === "string" &&
    terminalOutcome.publicationState.length > 0
  ) {
    return true;
  }
  return false;
}

// ─── Production dep wiring ────────────────────────────────────────────────────

export function buildDefaultSweepDeps(): OrphanSweepDeps {
  return {
    queryActivePhaseExecutions: async (batchIds: number[]) => {
      if (batchIds.length === 0) return [];
      return db
        .select({ sessionId: phaseExecutions.sessionId })
        .from(phaseExecutions)
        .where(and(
          inArray(phaseExecutions.sessionId, batchIds),
          sql`${phaseExecutions.status} IN ('executing', 'running')`,
        ));
    },

    casClaimV2Session: async (id: number, observedUpdatedAt: Date, reason: string) => {
      const rows = await db
        .update(sessions)
        .set({ failureReason: reason, updatedAt: new Date() })
        .where(and(
          eq(sessions.id, id),
          eq(sessions.updatedAt, observedUpdatedAt),
          sql`publication_state IS NULL`,
          sql`terminal_truth_snapshot IS NULL`,
        ))
        .returning({ id: sessions.id });
      return rows.length > 0;
    },

    persistV2Outcome: async (sessionId: number, reason: string) => {
      const envelope = buildFailureEnvelopeOutcome({
        sessionId,
        errorMessage: reason,
        errorClass: "OrphanedSessionRecovery",
      });
      const result = await persistTerminalOutcome(storage, envelope);
      return { skipped: result.skipped ?? false };
    },

    persistV1Outcome: async (sessionId: number, reason: string, observedUpdatedAt: Date) => {
      return legacyOrphanRecoveryFailedColumns(sessionId, reason, observedUpdatedAt);
    },

    isV2Enabled: isTerminalOutcomeV2Enabled,
  };
}

// ─── Sweep constants ─────────────────────────────────────────────────────────

const ORPHAN_BATCH_SIZE = 100;
const ORPHAN_RECOVERY_REASON =
  "OrphanedSessionRecovery: session stalled with no established terminal authority";

// ─── Main sweep function ─────────────────────────────────────────────────────

/**
 * Run a CAS-protected orphan recovery sweep over the supplied candidates.
 *
 * Candidates must be pre-selected by the caller (typically: stale sessions
 * in `in_progress` or `running` status, with `updatedAt` older than the
 * recency cutoff).  The sweep itself adds V2-resolver, active-work, and
 * CAS guards on top of any SQL filtering already applied by the caller.
 *
 * @param candidates  Pre-scanned session candidates.
 * @param deps        Injectable dep surface.  Defaults to production wiring.
 */
export async function runOrphanRecoverySweep(
  candidates: OrphanCandidate[],
  deps: OrphanSweepDeps = buildDefaultSweepDeps(),
): Promise<OrphanSweepResult> {
  const result: OrphanSweepResult = {
    recovered: 0,
    casRejected: 0,
    activeWorkExcluded: 0,
    v2ResolverExcluded: 0,
    errored: 0,
  };

  // Pass 1: V2 resolver pre-filter.
  // Remove sessions that already have established terminal authority so we
  // never overwrite a canonical outcome that was written after the scan.
  const pending: OrphanCandidate[] = [];
  for (const candidate of candidates) {
    if (hasEstablishedTerminalAuthority(candidate)) {
      result.v2ResolverExcluded++;
    } else {
      pending.push(candidate);
    }
  }

  if (pending.length === 0) return result;

  // Pass 2: Process in bounded batches.
  for (let i = 0; i < pending.length; i += ORPHAN_BATCH_SIZE) {
    const batch = pending.slice(i, i + ORPHAN_BATCH_SIZE);
    const batchIds = batch.map(c => c.id);

    // Batch active-work detection: single query for the entire batch.
    // No N+1 — one round-trip covers all candidates in this slice.
    const activePhaseRows = await deps.queryActivePhaseExecutions(batchIds);
    const activePhaseIds = new Set(activePhaseRows.map(r => r.sessionId));

    for (const candidate of batch) {
      if (activePhaseIds.has(candidate.id)) {
        result.activeWorkExcluded++;
        continue;
      }

      try {
        if (deps.isV2Enabled()) {
          // V2 path:
          //   (1) CAS marker write: AND updated_at = $observedUpdatedAt
          //       AND publication_state IS NULL AND terminal_truth_snapshot IS NULL.
          //       Returns false if a concurrent writer updated the session.
          //   (2) Canonical V2 terminal persistence via persistTerminalOutcome.
          //       The finalization claim gate provides a second layer of mutual
          //       exclusion if two sweepers race past the CAS simultaneously.
          //       A skipped claim is treated identically to a CAS rejection.
          const claimed = await deps.casClaimV2Session(
            candidate.id,
            candidate.updatedAt,
            ORPHAN_RECOVERY_REASON,
          );
          if (!claimed) {
            result.casRejected++;
            continue;
          }

          const persistResult = await deps.persistV2Outcome(
            candidate.id,
            ORPHAN_RECOVERY_REASON,
          );
          if (persistResult.skipped) {
            result.casRejected++;
          } else {
            result.recovered++;
          }
        } else {
          // V1 path: legacyOrphanRecoveryFailedColumns with CAS on updatedAt.
          // The modified function adds AND updated_at = $observedUpdatedAt to
          // the WHERE clause so 0 returned rows = CAS rejected.
          const rows = await deps.persistV1Outcome(
            candidate.id,
            ORPHAN_RECOVERY_REASON,
            candidate.updatedAt,
          );
          if (rows.length === 0) {
            result.casRejected++;
          } else {
            result.recovered++;
          }
        }
      } catch (err) {
        console.error(
          `[ORPHAN-RECOVERY-SWEEP] session=${candidate.id}: recovery error: `,
          err instanceof Error ? err.message : String(err),
        );
        result.errored++;
      }
    }
  }

  return result;
}
