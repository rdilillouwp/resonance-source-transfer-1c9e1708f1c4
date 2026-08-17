/**
 * Task #1186 (T001): Per-phase ExecutionContext
 *
 * AsyncLocalStorage-backed context that holds a single Session snapshot for
 * the duration of one `advanceSession` pass, plus a DB-read counter for
 * observability. The snapshot is primed from a single `storage.getSession`
 * call at the top of `advanceSession` and is then visible to every helper
 * that runs inside that async chain — including nested calls such as
 * `synthesizeSession`, `gatherPriorSpines`, etc.
 *
 * Read discipline (treat the snapshot as read-only for new code):
 *   - `getPhaseSnapshot()` returns the cached Session or null.
 *   - `getCachedSession(sessionId)` is the drop-in replacement for
 *     `storage.getSession(sessionId)` when the caller is happy with a
 *     phase-pinned view. It falls back to a live read (and bumps the read
 *     counter) when no context is active OR the snapshot is for a different
 *     session id.
 *
 * Write discipline (mirror pattern, already used in phase-controller.ts):
 *   - The snapshot does NOT auto-refresh on writes. Code that performs a
 *     write whose value must be visible to subsequent snapshot reads in the
 *     same phase pass MUST mirror the patch onto the snapshot, e.g.
 *       await storage.updateSessionAdaptiveIntelligence(sessionId, patch);
 *       const snap = getPhaseSnapshot();
 *       if (snap?.adaptiveIntelligence && typeof snap.adaptiveIntelligence === "object") {
 *         Object.assign(snap.adaptiveIntelligence as AdaptiveIntelligenceShape, patch);
 *       }
 *   - This matches the existing pattern at phase-controller.ts:5733 (tone
 *     classifier mirror).
 *
 * Observability:
 *   - On the way out of `runWithPhaseContext`, a single line logs:
 *       [EXEC-CONTEXT] sessionId=<id> dbReads=<n> elapsedMs=<ms>
 *     where `dbReads` counts the snapshot priming read plus every miss that
 *     fell through to `storage.getSession(...)` via `getCachedSession`.
 *
 * Constraints:
 *   - This module touches NO protocol logic, NO validators, NO output
 *     wording. It only deduplicates redundant DB reads of the same row in
 *     the same phase pass. Same inputs → same writes → same audit traces.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Session } from "@shared/schema";
import { storage, ADAPTIVE_INTELLIGENCE_NARROW_FIELDS } from "../../storage";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import { SessionExecutionFenceLostError } from "./execution-generation-fence";

// BUG-006: Per-process-instance unique ID for finalization claim tokens.
// Using process.pid alone is unsafe in containerised/multi-replica environments
// where different processes commonly share PID 1. A UUID generated at module-load
// time is unique to this process instance for its entire lifetime, making inherited-
// claim detection in persistTerminalOutcome() unambiguous and unforgeable.
export const FINALIZATION_INSTANCE_ID: string = randomUUID();

// BUG-005: Per-session mutex for the non-narrow patchAdaptiveIntelligence path.
// Concurrent callers (phase executors, post-delivery IIFE, finalizeSession, watchdog)
// all call patchAdaptiveIntelligence and can race on the JSONB read-modify-write cycle
// inside updateSessionAdaptiveIntelligence — the second writer clobbers the first.
// We serialise only the non-narrow path (the narrow path already uses atomic jsonb_set).
// Implementation: a "promise chain" mutex: each session holds a reference to the latest
// pending write promise; new callers append to the end of the chain.
const _aiPatchMutex = new Map<number, Promise<void>>();

export interface PhaseExecutionContext {
  sessionId: number;
  /** Durable execution generation captured before this worker began. */
  capturedGeneration: number | null;
  /** Mutable holder so wrappers can re-prime / invalidate the snapshot in place. */
  snapshotRef: { current: Session | null };
  dbReadCount: { value: number };
  startTs: number;
}

export const phaseExecutionContext = new AsyncLocalStorage<PhaseExecutionContext>();

/** Return the active phase snapshot, or null if no context is bound. */
export function getPhaseSnapshot(): Session | null {
  return phaseExecutionContext.getStore()?.snapshotRef.current ?? null;
}

/** Manually bump the DB read counter for sites that bypass `getCachedSession`. */
export function bumpPhaseDbReads(n: number = 1): void {
  const ctx = phaseExecutionContext.getStore();
  if (ctx) ctx.dbReadCount.value += n;
}

/** Read the current DB read counter (0 when no context). */
export function getPhaseDbReadCount(): number {
  return phaseExecutionContext.getStore()?.dbReadCount.value ?? 0;
}

/** Return the active worker generation for this session, when inside a phase. */
export function getActivePhaseExecutionGeneration(sessionId: number): number | null {
  const ctx = phaseExecutionContext.getStore();
  return ctx && ctx.sessionId === sessionId ? ctx.capturedGeneration : null;
}

/**
 * Snapshot-authoritative read.
 *
 * If a phase context is bound for `sessionId` AND the snapshot is still
 * fresh (i.e. has not been invalidated by a wrapped mutator), the cached
 * snapshot is returned without touching the DB. On a miss, performs ONE
 * live read, bumps the read counter, and re-primes the snapshot so
 * subsequent reads in the same async chain get the dedup benefit too.
 *
 * Correctness contract: any code that mutates session row state inside a
 * phase pass MUST go through one of the wrapper functions below
 * (`patchAdaptiveIntelligence`, `setSessionStatusTracked`, etc.) or
 * explicitly call `invalidatePhaseSnapshot()`. Those wrappers either
 * mirror the patch onto the snapshot (cheap) or invalidate it so the
 * next read re-fetches.
 */
export async function getCachedSession(sessionId: number): Promise<Session | null> {
  const ctx = phaseExecutionContext.getStore();
  if (ctx && ctx.sessionId === sessionId && ctx.snapshotRef.current) {
    return ctx.snapshotRef.current;
  }
  if (ctx) ctx.dbReadCount.value += 1;
  const fresh = await storage.getSession(sessionId);
  if (ctx && ctx.sessionId === sessionId && fresh) {
    ctx.snapshotRef.current = fresh;
  }
  return fresh ?? null;
}

/**
 * Forced live read with read-counter bump. Use ONLY at justified boundary
 * sites where the caller deliberately wants to bypass the snapshot
 * (essentially never inside the mid-phase loop). Kept for legacy callers
 * and emergency boundary cases.
 */
export async function trackedGetSession(sessionId: number) {
  bumpPhaseDbReads(1);
  return storage.getSession(sessionId);
}

/** Invalidate the cached snapshot so the next `getCachedSession` re-fetches. */
export function invalidatePhaseSnapshot(sessionId: number): void {
  const ctx = phaseExecutionContext.getStore();
  if (ctx && ctx.sessionId === sessionId) {
    ctx.snapshotRef.current = null;
  }
}

/**
 * Snapshot-aware wrapper for `storage.updateSessionAdaptiveIntelligence`.
 * Performs the storage write, then mirrors the patch onto the cached
 * snapshot's `adaptiveIntelligence` object via Object.assign — matching
 * the long-standing mirror discipline already used at the tone-classifier
 * site. No extra DB read required.
 */
export async function patchAdaptiveIntelligence(
  sessionId: number,
  patch: Record<string, unknown>,
): Promise<void> {
  // Performance Sweep Phase 2 (Task #1187, Step 2):
  // When the patch is exactly one key AND that key is in the narrow
  // allow-list, route through the atomic `jsonb_set` writer. This avoids
  // the read-modify-write cycle in `updateSessionAdaptiveIntelligence`
  // (and its three guard branches), and keeps two concurrent narrow
  // writes from clobbering each other.
  //
  // Any patch with multiple keys, an unknown key, or a guarded key
  // (publicationState / lockedRouteFamily / executionCoverage) falls
  // back to the legacy path so its guards still fire.
  const keys = Object.keys(patch);
  const useNarrowPath =
    keys.length === 1 && ADAPTIVE_INTELLIGENCE_NARROW_FIELDS.has(keys[0]);

  const activeGeneration = getActivePhaseExecutionGeneration(sessionId);

  if (useNarrowPath) {
    const field = keys[0];
    if (activeGeneration !== null) {
      const written = await storage.updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches(
        sessionId,
        activeGeneration,
        field,
        patch[field],
      );
      if (!written) {
        throw new SessionExecutionFenceLostError(
          sessionId,
          activeGeneration,
          `execution-context.patchAdaptiveIntelligence:${field}`,
        );
      }
    } else {
      await storage.updateSessionAdaptiveIntelligenceField(sessionId, field, patch[field]);
    }
  } else {
    // BUG-005: serialise concurrent non-narrow writes via a per-session promise chain.
    // Each caller waits for the previous chain entry to settle before starting its write,
    // preventing last-write-wins clobbering of concurrent JSONB patches.
    //
    // Pattern: "resolve-on-finish" mutex
    //   1. Grab the current tail of the chain (prev).
    //   2. Create a new resolver (lock) and register it as the new tail immediately,
    //      so the next concurrent caller will queue behind OUR lock (not prev).
    //   3. Wait for prev to settle (may have failed; we swallow its error).
    //   4. Do the actual write.
    //   5. Release our lock in finally so the next queued caller can proceed.
    const prev = _aiPatchMutex.get(sessionId) ?? Promise.resolve();
    let resolveLock!: () => void;
    const lock = new Promise<void>(res => { resolveLock = res; });
    // Register lock as the new tail BEFORE awaiting prev.
    _aiPatchMutex.set(sessionId, lock);
    try {
      await prev; // wait for previous holder to finish (swallow its error)
    } catch {
      // Previous holder failed; proceed anyway so we don't deadlock.
    }
    try {
      await storage.updateSessionAdaptiveIntelligence(
        sessionId,
        patch,
        activeGeneration === null ? undefined : activeGeneration,
      );
    } finally {
      resolveLock(); // unblock the next queued caller
      // Cleanup: if we are still the tail (no new waiter queued after us), drop the entry.
      if (_aiPatchMutex.get(sessionId) === lock) {
        _aiPatchMutex.delete(sessionId);
      }
    }
  }

  // Snapshot mirror is identical regardless of the storage path taken.
  const ctx = phaseExecutionContext.getStore();
  if (ctx && ctx.sessionId === sessionId && ctx.snapshotRef.current) {
    const snap = ctx.snapshotRef.current;
    if (snap.adaptiveIntelligence && typeof snap.adaptiveIntelligence === "object") {
      Object.assign(snap.adaptiveIntelligence as AdaptiveIntelligenceShape, patch);
    } else {
      (snap as unknown as { adaptiveIntelligence: Record<string, unknown> }).adaptiveIntelligence = { ...patch };
    }
  }
}

/**
 * Mirror a `(status, currentPhaseIndex)` write onto the active phase
 * snapshot, if any. Centralises the snapshot-mirror discipline so the
 * actual `storage.updateSessionStatus(...)` call can live in the
 * canonical state-transition helper file (which is in the
 * terminal-writer-uniqueness allow-list) while this module retains
 * exclusive ownership of the AsyncLocalStorage frame.
 *
 * Idempotent and snapshot-only — performs no DB I/O.
 */
export function mirrorSessionStatusToSnapshot(
  sessionId: number,
  status: string,
  currentPhaseIndex: number,
): void {
  const ctx = phaseExecutionContext.getStore();
  if (ctx && ctx.sessionId === sessionId && ctx.snapshotRef.current) {
    ctx.snapshotRef.current.status = status;
    ctx.snapshotRef.current.currentPhaseIndex = currentPhaseIndex;
  }
}

/**
 * Run `fn` inside an AsyncLocalStorage frame whose snapshot is already
 * primed. The caller is responsible for fetching the initial snapshot
 * exactly once before invoking this helper; that read is counted as the
 * first DB read of the phase pass.
 *
 * On exit (success OR failure) a single observability line is logged.
 */
export async function runWithPhaseContext<T>(
  sessionId: number,
  initialSnapshot: Session | null,
  fn: () => Promise<T>,
  capturedGeneration: number | null =
    typeof (initialSnapshot as unknown as Record<string, unknown> | null)?.routeExecutionGeneration === "number"
      ? (initialSnapshot as unknown as { routeExecutionGeneration: number }).routeExecutionGeneration
      : null,
): Promise<T> {
  const startTs = Date.now();
  const dbReadCount = { value: initialSnapshot !== null ? 1 : 0 };
  const snapshotRef = { current: initialSnapshot };
  return phaseExecutionContext.run(
    { sessionId, capturedGeneration, snapshotRef, dbReadCount, startTs },
    async () => {
      try {
        return await fn();
      } finally {
        const elapsed = Date.now() - startTs;
        console.log(
          `[EXEC-CONTEXT] sessionId=${sessionId} dbReads=${dbReadCount.value} elapsedMs=${elapsed}`,
        );
      }
    },
  );
}
