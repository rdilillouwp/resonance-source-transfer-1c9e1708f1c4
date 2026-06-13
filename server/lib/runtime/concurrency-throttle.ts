import { AsyncLocalStorage } from "node:async_hooks";
import { isRuntimeAttributionEnabled } from "./feature-flags";
import type { AttributionFrame } from "./attribution-context";

// Tracks variable names for which a below-floor clamp warning has already
// been emitted. Prevents log spam when called more than once (e.g. in tests).
const _clampWarnedNames = new Set<string>();

function readEnvInt(name: string, defaultValue: number, min = 1, max?: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultValue;
  const trimmed = raw.trim();
  // Only plain decimal integers are accepted: optional leading minus, then
  // digits only. This rejects floats ("500.5"), scientific notation ("1e9"),
  // hex ("0x10"), "Infinity", "NaN", and similar — all are operator errors
  // and fall back to the safe default, NOT the floor.
  if (!/^-?\d+$/.test(trimmed)) {
    console.warn(
      `[concurrency-throttle] Invalid value for ${name} ("${raw}") — not a valid integer; using default ${defaultValue}`,
    );
    return defaultValue;
  }
  const parsed = parseInt(trimmed, 10);
  if (parsed < min) {
    // Numeric-but-below-floor: the operator set a real number that is below
    // the enforced minimum. Clamp upward to min rather than falling back to
    // the large default — this preserves the operator's intent (short timeout)
    // as closely as possible while staying within safe bounds.
    if (!_clampWarnedNames.has(name)) {
      _clampWarnedNames.add(name);
      console.warn(
        `[concurrency-throttle] Value for ${name} ("${raw}") is below minimum ${min}; clamping to ${min}`,
      );
    }
    return min;
  }
  if (max !== undefined && parsed > max) {
    console.warn(`[concurrency-throttle] Value for ${name} ("${raw}") exceeds max ${max} — clamping to ${max}`);
    return max;
  }
  return parsed;
}

// Task #1358 — primary live control knob is `MAX_AI_CONCURRENT_SESSIONS`.
// `MAX_CONCURRENT_AI_CALLS` is preserved as a backward-compatible alias for
// existing deployments. Resolution order: MAX_AI_CONCURRENT_SESSIONS (primary)
// → MAX_CONCURRENT_AI_CALLS (legacy) → default 8.
// Task #1554 — default raised from 4 → 8 to reduce queue-timeout failures
// under normal multi-user load. Remains bounded; queue pressure is observable
// via getConcurrencyStats(). All limits are runtime-configurable via env vars.
// Absolute upper bounds to prevent runaway concurrency/queue from misconfiguration.
const MAX_CONCURRENT_UPPER_BOUND = 64;    // beyond this the pool/DB would saturate anyway
const QUEUE_TIMEOUT_UPPER_BOUND = 600_000; // 10 minutes — longer would be indistinguishable from a hang

function _resolveMaxConcurrent(): number {
  const primary = process.env.MAX_AI_CONCURRENT_SESSIONS;
  if (primary !== undefined && primary !== "") {
    return readEnvInt("MAX_AI_CONCURRENT_SESSIONS", 8, 1, MAX_CONCURRENT_UPPER_BOUND);
  }
  if (process.env.MAX_CONCURRENT_AI_CALLS !== undefined && process.env.MAX_CONCURRENT_AI_CALLS !== "") {
    console.warn(
      "[concurrency-throttle] Using legacy MAX_CONCURRENT_AI_CALLS; please set MAX_AI_CONCURRENT_SESSIONS instead.",
    );
    return readEnvInt("MAX_CONCURRENT_AI_CALLS", 8, 1, MAX_CONCURRENT_UPPER_BOUND);
  }
  return 8;
}
const MAX_CONCURRENT = _resolveMaxConcurrent();
// Task #1554 — default raised from 120 000 ms → 180 000 ms so legitimate
// long-running sessions can wait for a slot without premature failure.
// Upper bound ensures the queue still expires and rejects under overload.
// Task #1583 — readEnvInt now clamps numeric-below-floor values to min
// (1000 ms) rather than falling back to the large default. A deployment that
// previously had e.g. THROTTLE_QUEUE_TIMEOUT_MS=500 was silently running at
// 180 000 ms; it now correctly runs at 1000 ms. A boot-time warning is emitted
// once. Non-integer strings ("abc", "1e9", "0x10") still fall back to default.
const QUEUE_TIMEOUT_MS = readEnvInt("THROTTLE_QUEUE_TIMEOUT_MS", 180000, 1000, QUEUE_TIMEOUT_UPPER_BOUND);

console.log(
  `[concurrency-throttle] configured max_concurrent=${MAX_CONCURRENT} queue_timeout_ms=${QUEUE_TIMEOUT_MS}`,
);

let activeCount = 0;
const waitQueue: Array<{ resolve: () => void; reject: (err: Error) => void; enteredAt: number; sessionId?: number }> = [];
let lastQueueLogTime = 0;
const QUEUE_LOG_INTERVAL_MS = 2000;

export function getConcurrencyStats(): { active: number; queued: number; max: number } {
  return { active: activeCount, queued: waitQueue.length, max: MAX_CONCURRENT };
}

// Task #1403 CR fix: module-level counters for batch-reservation outcomes so
// operators can confirm real-world parallel dispatch is working.  Exposed via
// getBatchReservationStats(); reset on process restart only.
let _batchSuccessCount = 0;
let _batchFailureCount = 0;

/**
 * Returns lifetime counts of runWithBatchReservation outcomes:
 * - `successes`: batch acquired successfully → parallel dispatch proceeded.
 * - `failures`: acquireBatch threw → caller fell back to serial dispatch.
 * Used for admin observability and telemetry.
 */
export function getBatchReservationStats(): { successes: number; failures: number } {
  return { successes: _batchSuccessCount, failures: _batchFailureCount };
}

// Task #1358 — structured AI-queue telemetry. Returns the wait duration in ms
// for the admission path, or 0 when the slot was immediately available.
// sessionId is optional: when provided, queue entry/exit events are mirrored
// into the session's adaptiveIntelligence for per-session observability.
interface AcquireResult {
  waitMs: number;
  activeAtAdmission: number;
}

// Write queue telemetry to a session's adaptiveIntelligence without blocking
// the hot path. Import is deferred to avoid circular dependency.
function _writeQueueTelemetry(sessionId: number, fields: Record<string, unknown>): void {
  import("../../storage").then(({ storage }) => {
    storage.updateSessionAdaptiveIntelligence(sessionId, fields).catch((err: unknown) => console.warn('[CONCURRENCY-THROTTLE] adaptive intelligence write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  }).catch((err: unknown) => console.warn('[CONCURRENCY-THROTTLE] deferred import failed (non-fatal):', err instanceof Error ? err.message : String(err)));
}

async function acquire(sessionId?: number): Promise<AcquireResult> {
  if (activeCount < MAX_CONCURRENT) {
    const activeAtAdmission = activeCount;
    activeCount++;
    console.log(
      `[AI-QUEUE] slot_acquired immediately active=${activeCount}/${MAX_CONCURRENT} queued=${waitQueue.length}${sessionId ? ` session=${sessionId}` : ""}`,
    );
    if (sessionId) {
      _writeQueueTelemetry(sessionId, {
        aiQueueStatus: "admitted_immediately",
        aiSlotAdmittedAt: new Date().toISOString(),
        aiQueueWaitMs: 0,
        aiQueueDepthAtAdmission: waitQueue.length,
      });
    }
    return { waitMs: 0, activeAtAdmission };
  }
  const enteredAt = Date.now();
  const now = enteredAt;
  if (now - lastQueueLogTime >= QUEUE_LOG_INTERVAL_MS) {
    console.log(
      `[AI-QUEUE] queue_entered queue_depth=${waitQueue.length + 1} active=${activeCount}/${MAX_CONCURRENT} timeout_ms=${QUEUE_TIMEOUT_MS}${sessionId ? ` session=${sessionId}` : ""}`,
    );
    lastQueueLogTime = now;
  }
  // Write session-level queue state so admin can see sessions waiting for a slot
  if (sessionId) {
    _writeQueueTelemetry(sessionId, {
      aiQueueStatus: "waiting_for_slot",
      aiQueueEnteredAt: new Date(enteredAt).toISOString(),
      aiQueueDepthAtEntry: waitQueue.length + 1,
      aiConcurrencyMax: MAX_CONCURRENT,
      aiConcurrencyActiveAtEntry: activeCount,
    });
  }
  return new Promise<AcquireResult>((resolve, reject) => {
    let settled = false;

    const entry = {
      enteredAt,
      sessionId,
      resolve: () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        const activeAtAdmission = activeCount;
        activeCount++;
        const waitMs = Date.now() - enteredAt;
        console.log(
          `[AI-QUEUE] slot_acquired after_wait wait_ms=${waitMs} active=${activeCount}/${MAX_CONCURRENT} queue_depth=${waitQueue.length} active_at_admission=${activeAtAdmission}${sessionId ? ` session=${sessionId}` : ""}`,
        );
        if (sessionId) {
          _writeQueueTelemetry(sessionId, {
            aiQueueStatus: "admitted_after_wait",
            aiSlotAdmittedAt: new Date().toISOString(),
            aiQueueWaitMs: waitMs,
            aiQueueDepthAtAdmission: waitQueue.length,
          });
        }
        resolve({ waitMs, activeAtAdmission });
      },
      reject: (err: Error) => {
        if (settled) return;
        settled = true;
        const waitMs = Date.now() - enteredAt;
        console.warn(
          `[AI-QUEUE] queue_timeout wait_ms=${waitMs} active=${activeCount}/${MAX_CONCURRENT} queue_depth=${waitQueue.length} reason=THROTTLE_QUEUE_TIMEOUT${sessionId ? ` session=${sessionId}` : ""}`,
        );
        if (sessionId) {
          _writeQueueTelemetry(sessionId, {
            aiQueueStatus: "queue_timeout",
            aiQueueTimeoutAt: new Date().toISOString(),
            aiQueueWaitMs: waitMs,
          });
          // Task #1358 — queue timeout transitions the session to failed_recoverable
          // so it has an explicit terminal state rather than silently remaining
          // in a non-terminal limbo. The 5-second delay allows the phase-controller's
          // error handler to run first; if it already marks the session terminal the
          // deferred call is a no-op (terminal-state-locked check).
          const _capturedSessionId = sessionId;
          const _capturedWaitMs = waitMs;
          setTimeout(() => {
            import("../../storage")
              .then(({ storage: _st }) =>
                import("./session-state-transitions")
                  .then(({ markSessionFailedRecoverable: _markFR }) =>
                    _st.getSession(_capturedSessionId).then(sess => {
                      if (!sess) return;
                      // Guard against no-op double-mark: failed_recoverable is already the
                      // target state. All other terminal states mean the phase controller
                      // already finalized the session; skip. Non-terminal statuses (in_progress,
                      // pending) proceed so genuine queue-timeout sessions are not left stuck.
                      const TERMINAL_STATUSES = new Set([
                        "completed", "failed", "hardlocked", "knowledge_gap",
                        "hardlocked_reviewable", "completed_with_errors", "advisory", "withheld",
                        "failed_recoverable",
                      ]);
                      if (TERMINAL_STATUSES.has(sess.status)) return;
                      console.warn(
                        `[AI-QUEUE][RECOVERY] session=${_capturedSessionId} still non-terminal after queue timeout — marking failed_recoverable`,
                      );
                      return _markFR(
                        sess.id,
                        sess.currentPhaseIndex ?? 0,
                        "ai_queue_timeout",
                        {
                          errorClass: "AiQueueTimeout",
                          errorPhase: String(sess.currentPhaseIndex ?? "unknown"),
                          reason: `Session waited ${_capturedWaitMs}ms for an AI concurrency slot (timeout=${QUEUE_TIMEOUT_MS}ms). Retry may succeed when system load decreases.`,
                          userVisibleImpact: "Analysis could not start due to high system load. Please retry in a moment.",
                        },
                      );
                    }).catch((err: unknown) => console.warn('[CONCURRENCY-THROTTLE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err))),
                  ).catch((err: unknown) => console.warn('[CONCURRENCY-THROTTLE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err))),
              ).catch((err: unknown) => console.warn('[CONCURRENCY-THROTTLE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
          }, 5000);
        }
        reject(err);
      },
    };

    const timeoutId = setTimeout(() => {
      const idx = waitQueue.indexOf(entry);
      if (idx !== -1) waitQueue.splice(idx, 1);
      entry.reject(
        Object.assign(
          new Error(`Throttle queue wait timed out after ${QUEUE_TIMEOUT_MS}ms — too many concurrent AI calls. Please retry shortly.`),
          { retryable: true, queueTimeoutMs: QUEUE_TIMEOUT_MS, ai_slot_release_reason: "queue_timeout" }
        )
      );
    }, QUEUE_TIMEOUT_MS);

    waitQueue.push(entry);
  });
}

function release(releaseReason: "success" | "error" = "success"): void {
  activeCount--;
  const next = waitQueue.shift();
  if (next) {
    console.log(
      `[AI-QUEUE] slot_released_to_next release_reason=${releaseReason} active=${activeCount}/${MAX_CONCURRENT} remaining_queue=${waitQueue.length}`,
    );
    next.resolve();
  } else {
    console.log(
      `[AI-QUEUE] slot_released release_reason=${releaseReason} active=${activeCount}/${MAX_CONCURRENT} queue_empty=true`,
    );
  }
}

/**
 * Task #1403 — Batch-acquire N concurrency slots for a parallel phase group.
 * Acquires N slots atomically when available; if fewer than N free slots exist
 * it falls back to acquiring them one-at-a-time (serialising the excess).
 * The caller receives a release function that frees all N slots at once.
 *
 * Graceful degradation: when N > MAX_CONCURRENT the batch is clamped to
 * MAX_CONCURRENT so the group is never permanently blocked.
 *
 * Atomicity: if any intermediate acquire() throws (e.g. THROTTLE_QUEUE_TIMEOUT),
 * all previously acquired slots are released before the error is re-thrown, so
 * partial batch failures never leak concurrency slots.
 *
 * NOTE (Task #1403): acquireBatch is used by runWithBatchReservation to
 * pre-reserve N concurrency slots before parallel-group phases start.  Phases
 * dispatched inside runWithBatchReservation bypass withConcurrencyThrottle
 * (via isParallelGroupSlotReserved ALS context) to avoid double-counting.
 */
export async function acquireBatch(n: number, sessionId?: number): Promise<() => void> {
  const clamped = Math.min(n, MAX_CONCURRENT);
  const releaseFns: Array<() => void> = [];

  try {
    for (let i = 0; i < clamped; i++) {
      const sid = i === 0 ? sessionId : undefined;
      await acquire(sid);
      // Only push AFTER a successful acquire so partial-failure rollback
      // releases exactly the slots that were successfully obtained.
      releaseFns.push(() => release("success"));
    }
  } catch (err) {
    // Rollback: release every slot acquired before the failure.
    for (const fn of releaseFns) fn();
    throw err;
  }

  return () => {
    for (const fn of releaseFns) fn();
  };
}

// ─── Partial non-blocking batch reservation ───────────────────────────────────
// Task #1403 CR fix: grab only the slots that are IMMEDIATELY FREE without
// queuing. The caller dispatches exactly `count` phases in parallel and
// serializes the remaining N-count through normal withConcurrencyThrottle —
// so only the EXCESS is serialized, never the whole group.

/**
 * Non-blocking single-slot try. Returns true and increments activeCount if a
 * slot is free right now; returns false without queuing if none is available.
 * Internal helper for partialAcquireBatch.
 */
function tryAcquireImmediate(): boolean {
  if (activeCount < MAX_CONCURRENT) {
    activeCount++;
    return true;
  }
  return false;
}

/**
 * Task #1403 CR fix — Partial non-blocking batch reservation.
 *
 * Grabs up to `n` (clamped to MAX_CONCURRENT) slots that are IMMEDIATELY FREE
 * without queuing or waiting. Returns `{ count, release }` where `count` is the
 * number of slots actually reserved (0 … min(n, MAX_CONCURRENT)).
 *
 * Callers should:
 *   - Dispatch `count` phases in parallel (via ALS bypass tokens).
 *   - Serialize the remaining `n - count` phases through withConcurrencyThrottle.
 *
 * This is the preferred reservation path for parallel groups under contention.
 * Unlike acquireBatch it never blocks, never throws, and never serializes the
 * whole group on timeout.
 */
export function partialAcquireBatch(
  n: number,
  sessionId?: number,
): { count: number; release: () => void } {
  const target = Math.min(n, MAX_CONCURRENT);
  const releaseFns: Array<() => void> = [];
  while (releaseFns.length < target && tryAcquireImmediate()) {
    releaseFns.push(() => release("success"));
  }
  const count = releaseFns.length;
  if (count > 0 && sessionId) {
    _writeQueueTelemetry(sessionId, {
      aiQueueStatus: "batch_partial_reserved",
      batchRequestedSlots: n,
      batchReservedSlots: count,
      batchReservedAt: new Date().toISOString(),
    });
  }
  return { count, release: () => { for (const fn of releaseFns) fn(); } };
}

/**
 * Task #1403 CR fix — Partial batch reservation variant of runWithBatchReservation.
 *
 * Immediately reserves min(n, MAX_CONCURRENT, freeSlots) slots via partialAcquireBatch
 * (non-blocking), then calls fn(parallelSlots) inside an ALS token pool.
 * The callback receives the actual number of slots reserved so it can dispatch
 * exactly that many phases in parallel and serialize the remaining `n - parallelSlots`
 * through withConcurrencyThrottle — only the excess is serialized, never the whole group.
 *
 * Does NOT throw on contention. If parallelSlots === 0, fn(0) is called without
 * an ALS context and all throttle calls use normal queuing.
 */
export async function runWithPartialBatchReservation<T>(
  n: number,
  sessionId: number | undefined,
  fn: (parallelSlots: number) => Promise<T>,
): Promise<T> {
  const { count, release } = partialAcquireBatch(n, sessionId);
  if (count > 0) _batchSuccessCount++;
  try {
    if (count === 0) {
      return await fn(0);
    }
    return await _batchCtxALS.run({ tokens: count }, () => fn(count));
  } finally {
    release();
  }
}

// ─── Parallel-group batch reservation ────────────────────────────────────────
// Task #1403: ALS context carrying a mutable token pool so providers can
// claim bypass tokens on a per-call basis. Each token represents one
// pre-reserved concurrency slot; the token is replenished after every call
// (success or failure), allowing sequential retries to bypass throttle too.
// Intra-phase concurrent calls (if any) compete for the shared token pool —
// the (N+1)th simultaneous call gets null and uses normal throttle, ensuring
// the global concurrency limit is never exceeded.

/** Exported for test inspection and for runWithBatchReservation sizing. */
export function getMaxConcurrent(): number {
  return MAX_CONCURRENT;
}

interface _BatchTokenCtx {
  /** Mutable token count. Decremented per LLM call; replenished on completion. */
  tokens: number;
}

const _batchCtxALS = new AsyncLocalStorage<_BatchTokenCtx>();

/**
 * Try to claim one bypass token for a single LLM call inside a batch
 * reservation context.
 *
 * Returns a release function that replenishes the token when the call
 * finishes (success OR failure) — so sequential retries within the same
 * phase each get a fresh token and bypass throttle. Returns null when no
 * tokens remain (group.length > MAX_CONCURRENT or another concurrent call
 * already holds all tokens); callers fall back to withConcurrencyThrottle.
 *
 * Token semantics (one token ≙ one pre-reserved slot):
 *   - Token claimed  → bypass withConcurrencyThrottle for this LLM call.
 *   - Token released → replenish for the next sequential call (retry etc.).
 *   - N tokens for N pre-reserved slots → at most N concurrent bypasses.
 *
 * Callers MUST call the returned release fn in a finally block so the token
 * is always replenished regardless of whether the LLM call succeeded.
 */
export function tryAcquireBatchToken(): (() => void) | null {
  const ctx = _batchCtxALS.getStore();
  if (!ctx || ctx.tokens <= 0) return null;
  ctx.tokens--;
  return () => { ctx.tokens++; };
}

/**
 * Pre-reserve min(n, MAX_CONCURRENT) slots via acquireBatch, run `fn` inside
 * an ALS batch context initialised with that many bypass tokens. Phases
 * dispatched inside fn call tryAcquireBatchToken() per LLM call; the token
 * is released (replenished) in a finally block after each call. Excess calls
 * beyond the token pool use normal throttle — the global limit is never
 * breached. Slots are released unconditionally in a finally block.
 *
 * Throws if acquireBatch fails; callers must catch and fall back to serial.
 */
export async function runWithBatchReservation<T>(
  n: number,
  sessionId: number | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  const clamped = Math.min(n, MAX_CONCURRENT);
  let releaseSlots: (() => void) | undefined;
  try {
    releaseSlots = await acquireBatch(clamped, sessionId);
  } catch (err) {
    _batchFailureCount++;
    throw err;
  }
  _batchSuccessCount++;
  try {
    return await _batchCtxALS.run({ tokens: clamped }, fn);
  } finally {
    releaseSlots();
  }
}

// Optional meta allows callers to pass a sessionId for per-session queue
// state telemetry written to adaptiveIntelligence. When omitted, only
// console logs are emitted (original behavior).
export async function withConcurrencyThrottle<T>(fn: () => Promise<T>, meta?: { sessionId?: number }): Promise<T> {
  // Task #1026 — observation-only lock-wait timing for the runtime
  // attribution recorder. Strict zero-impact when the flag is OFF: we
  // gate FIRST and skip wallclock capture / dynamic imports / context
  // lookup entirely. Routed through the shared parser so
  // `1`/`true`/`on`/`yes` all enable identically across every
  // instrumentation site (recorder, throttle, phase-controller,
  // storage writer wrappers).
  //
  // IMPORTANT: pre-warm attribution module imports BEFORE acquiring a slot.
  // Dynamic imports inside the critical section (after acquire()) add async
  // latency that holds the slot without doing real work — this skews queue
  // accounting, breaks timing-sensitive tests, and inflates apparent slot
  // occupancy. We resolve modules here, before the slot is taken, so the
  // slot is held only for the duration of fn() itself.
  const __attribOn = isRuntimeAttributionEnabled();
  const __attribStart = __attribOn ? Date.now() : 0;
  let __getAttributionFrame: (() => AttributionFrame | undefined) | null = null;
  let __recordLockWait: ((sid: number, pid: string, ms: number) => void) | null = null;
  if (__attribOn) {
    try {
      const [acMod, arMod] = await Promise.all([
        import("./attribution-context"),
        import("./attribution-recorder"),
      ]);
      __getAttributionFrame = acMod.getAttributionFrame;
      __recordLockWait = arMod.recordLockWait;
    } catch (err: unknown) { console.warn('[CONCURRENCY-THROTTLE] attribution import failed (non-fatal):', err instanceof Error ? err.message : String(err)); }
  }

  const { waitMs, activeAtAdmission } = await acquire(meta?.sessionId);
  let releaseReason: "success" | "error" = "success";
  try {
    if (__attribOn && __getAttributionFrame && __recordLockWait) {
      const __waitMs = waitMs > 0 ? waitMs : (Date.now() - __attribStart);
      try {
        const frame = __getAttributionFrame();
        if (frame) __recordLockWait(frame.sessionId, frame.phaseId, __waitMs);
      } catch (err: unknown) { console.warn('[CONCURRENCY-THROTTLE] recordLockWait failed (non-fatal):', err instanceof Error ? err.message : String(err)); }
    }
    // Suppress unused-variable warning — activeAtAdmission is logged in acquire().
    void activeAtAdmission;
    return await fn();
  } catch (err) {
    releaseReason = "error";
    throw err;
  } finally {
    release(releaseReason);
  }
}
