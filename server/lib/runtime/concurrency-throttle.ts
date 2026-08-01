import { AsyncLocalStorage } from "node:async_hooks";
import { featureFlags } from "./feature-flags";
import type { AttributionFrame } from "./attribution-context";

// ─── WorkloadClass ────────────────────────────────────────────────────────────
// Lower number = higher priority. Priority-based admission only; no preemption.
//
//   SYNTHESIS (1)   — interactive final-answer synthesis; highest priority
//   REPAIR    (2)   — targeted repair / retry pass
//   PHASE     (3)   — normal analysis phase dispatch (default)
//   ENRICHMENT(4)   — non-blocking enrichment / augmentation
//   BACKGROUND(5)   — benchmark / background batch work; lowest priority
export const WorkloadClass = {
  SYNTHESIS: 1,
  REPAIR: 2,
  PHASE: 3,
  ENRICHMENT: 4,
  BACKGROUND: 5,
} as const;
export type WorkloadClass = (typeof WorkloadClass)[keyof typeof WorkloadClass];

// ─── QueueTimeoutError ────────────────────────────────────────────────────────
// Thrown by acquire() when a queued entry waits longer than QUEUE_TIMEOUT_MS.
// Replaces the old Object.assign(new Error(...), {...}) pattern with a proper
// typed class. Carries retryable=true for backward compatibility with callers
// that check this property (e.g. classifyProviderError / phase safety net).
export class QueueTimeoutError extends Error {
  readonly workloadClass: WorkloadClass;
  readonly priority: number;
  readonly queueDepth: number;
  readonly waitMs: number;
  readonly queueTimeoutMs: number;
  readonly retryable = true as const;
  readonly ai_slot_release_reason = "queue_timeout" as const;

  constructor(opts: {
    workloadClass: WorkloadClass;
    priority: number;
    queueDepth: number;
    waitMs: number;
    queueTimeoutMs: number;
  }) {
    super(
      `Throttle queue wait timed out after ${opts.queueTimeoutMs}ms — too many concurrent AI calls. Please retry shortly.`,
    );
    this.name = "QueueTimeoutError";
    this.workloadClass = opts.workloadClass;
    this.priority = opts.priority;
    this.queueDepth = opts.queueDepth;
    this.waitMs = opts.waitMs;
    this.queueTimeoutMs = opts.queueTimeoutMs;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ─── ProviderCapTimeoutError ──────────────────────────────────────────────────
// Thrown by acquireProviderSlot() when a caller waits longer than
// PROVIDER_SLOT_TIMEOUT_MS for a per-provider concurrency slot. Structurally
// mirrors QueueTimeoutError so the retry manager treats it identically:
// retryable=true, standard Retry-After-aware backoff, same classification path.
export class ProviderCapTimeoutError extends Error {
  readonly provider: string;
  readonly retryable = true as const;
  readonly ai_slot_release_reason = "provider_cap_timeout" as const;

  constructor(provider: string, timeoutMs: number) {
    super(
      `Provider cap wait timed out after ${timeoutMs}ms — too many concurrent ${provider} calls. Please retry shortly.`,
    );
    this.name = "ProviderCapTimeoutError";
    this.provider = provider;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ─── QueueAbortError ──────────────────────────────────────────────────────────
// Thrown by acquire() when the caller's AbortSignal fires while the entry is
// queued but not yet admitted. retryable=false — the session is being torn
// down; a retry would immediately re-abort and waste provider capacity.
export class QueueAbortError extends Error {
  readonly retryable = false as const;
  readonly ai_slot_release_reason = "queue_abort" as const;

  constructor(reason = "Session cancelled while waiting for a concurrency slot") {
    super(reason);
    this.name = "QueueAbortError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ─── ConcurrencyLease ─────────────────────────────────────────────────────────
// Returned by acquire(). The lease's release() method is idempotent; it guards
// against double-release and decrements both the global activeCount and the
// per-session active total. Defined in this task (#2346) — not imported from
// #2345. #2345 established the abort-settlement timing guarantee; this interface
// is the slot-accounting companion to that behavioral guarantee.
export interface ConcurrencyLease {
  /** The session that holds this slot, or undefined for anonymous calls. */
  readonly sessionId: number | undefined;
  readonly workloadClass: WorkloadClass;
  release(reason: "success" | "error" | "abort" | "timeout"): void;
}

// ─── Env-var parsing ──────────────────────────────────────────────────────────
// Tracks variable names for which a below-floor clamp warning has already been
// emitted. Prevents log spam when called more than once (e.g. in tests).
const _clampWarnedNames = new Set<string>();

function readEnvInt(name: string, defaultValue: number, min = 1, max?: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultValue;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    console.warn(
      `[concurrency-throttle] Invalid value for ${name} ("${raw}") — not a valid integer; using default ${defaultValue}`,
    );
    return defaultValue;
  }
  const parsed = parseInt(trimmed, 10);
  if (parsed < min) {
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
// `MAX_CONCURRENT_AI_CALLS` is preserved as a backward-compatible alias.
// Resolution order: MAX_AI_CONCURRENT_SESSIONS (primary)
//   → MAX_CONCURRENT_AI_CALLS (legacy) → default 8.
const MAX_CONCURRENT_UPPER_BOUND = 64;
const QUEUE_TIMEOUT_UPPER_BOUND = 600_000;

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

// Task #1554 — timeout default raised from 120 000 ms → 180 000 ms.
// Task #1583 — readEnvInt clamps numeric-below-floor values to min (1000 ms).
// Exported so tests can verify deadline-aware behaviour without env-var manipulation.
export const QUEUE_TIMEOUT_MS = readEnvInt("THROTTLE_QUEUE_TIMEOUT_MS", 180000, 1000, QUEUE_TIMEOUT_UPPER_BOUND);

// ─── Starvation promotion ─────────────────────────────────────────────────────
// BACKGROUND entries age toward SYNTHESIS priority at this rate. After
// STARVATION_PROMOTION_MS × (WorkloadClass.BACKGROUND - WorkloadClass.SYNTHESIS)
// = 60 000 × 4 = 240 000 ms (4 minutes) a BACKGROUND entry reaches effective
// priority 1 (SYNTHESIS) and is guaranteed next admission.
// Configurable via env var so operators can tune for their workload mix.
export const STARVATION_PROMOTION_MS = readEnvInt(
  "THROTTLE_STARVATION_PROMOTION_MS",
  60_000,
  1_000,
  3_600_000,
);

// ─── Per-session fairness cap ─────────────────────────────────────────────────
// Soft cap on how many concurrent slots a single session may hold when other
// sessions also have queued work. Defaults to ceil(MAX_CONCURRENT / 2) so no
// single session can monopolise more than half the pool under load. NOT a hard
// throttle — single-session deployments are never starved (see selectNext).
const PER_SESSION_SLOT_CAP_DEFAULT = Math.ceil(MAX_CONCURRENT / 2);
const PER_SESSION_SLOT_CAP = readEnvInt(
  "THROTTLE_PER_SESSION_SLOT_CAP",
  PER_SESSION_SLOT_CAP_DEFAULT,
  1,
  MAX_CONCURRENT,
);

// ─── Per-provider concurrency ceiling ─────────────────────────────────────────
// Each provider has an independently configurable cap on simultaneous upstream
// calls. The cap is enforced AFTER a global concurrency slot is acquired (or a
// batch bypass token is claimed), so:
//   - Callers block a global slot while waiting for their provider slot.
//   - A saturated provider reduces available global capacity for ALL sessions,
//     naturally backpressuring the global priority queue before 429s occur.
//   - Different providers have independent ceilings; OpenAI saturation does not
//     stall Anthropic or Gemini calls.
//
// Design rationale for limits:
//   OpenAI (3):              Primary managed key. Simultaneous bursts from 3+ sessions
//                             reliably trigger 429s on the Replit-integrated key — capping
//                             at 3 matches the empirically safe burst ceiling.
//   Anthropic (MAX_CONCURRENT): Emergency/BYOK-only failover. Low call volume; no observed
//                             burst problem. A hard cap here would cause false failures for
//                             long-running phases (8+ min) because queue waiters would time
//                             out before the active call finishes.
//   Gemini (MAX_CONCURRENT): Fallback/BYOK provider. Same reasoning as Anthropic.
//   Unknown (MAX_CONCURRENT): Future providers should not be pre-emptively capped until
//                             a real burst problem is measured.
//
// IMPORTANT — do NOT tighten Anthropic, Gemini, or the default below MAX_CONCURRENT
// without also raising PROVIDER_SLOT_TIMEOUT_MS to exceed the longest possible phase
// duration. A blunt tight cap + the 3-minute global QUEUE_TIMEOUT_MS = false failures
// for any phase that takes longer than the queue wait.
//
// Environment variables (all clamped to [1, MAX_CONCURRENT]):
//   MAX_AI_CONCURRENT_OPENAI    — default 3           (see rationale above)
//   MAX_AI_CONCURRENT_ANTHROPIC — default MAX_CONCURRENT
//   MAX_AI_CONCURRENT_GEMINI    — default MAX_CONCURRENT
//   MAX_AI_CONCURRENT_DEFAULT   — default MAX_CONCURRENT (applied to any new/unknown provider)
//
// Set a value equal to MAX_CONCURRENT to effectively disable the sub-limit for a provider.
const PROVIDER_LIMITS: Readonly<Record<string, number>> = {
  openai:    readEnvInt("MAX_AI_CONCURRENT_OPENAI",    3,             1, MAX_CONCURRENT),
  anthropic: readEnvInt("MAX_AI_CONCURRENT_ANTHROPIC", MAX_CONCURRENT, 1, MAX_CONCURRENT),
  gemini:    readEnvInt("MAX_AI_CONCURRENT_GEMINI",    MAX_CONCURRENT, 1, MAX_CONCURRENT),
} as const;

// Default cap for provider strings not listed in PROVIDER_LIMITS.
// Defaults to MAX_CONCURRENT (no extra sub-limit) — unknown providers inherit
// the same global cap as every other work item without an additional blunt ceiling.
// Configurable via MAX_AI_CONCURRENT_DEFAULT (clamped to [1, MAX_CONCURRENT]).
const DEFAULT_PROVIDER_CAP = readEnvInt("MAX_AI_CONCURRENT_DEFAULT", MAX_CONCURRENT, 1, MAX_CONCURRENT);

// ─── Provider-slot queue timeout ──────────────────────────────────────────────
// Separate from QUEUE_TIMEOUT_MS (how long a caller waits to enter the global
// queue). Once a caller holds a global slot, it waits for its per-provider slot
// for up to PROVIDER_SLOT_TIMEOUT_MS before failing with ProviderCapTimeoutError.
//
// This must be MUCH longer than QUEUE_TIMEOUT_MS because:
//   1. The caller already holds a global slot — we don't need to rush it out.
//   2. RESONANCE synthesis and long analysis phases can hold a provider slot for
//      8–12 minutes. A queued call behind such a phase needs to wait that long.
//   3. QUEUE_TIMEOUT_MS (3 min) is intentionally short for fair global admission;
//      it is the wrong bound for provider-level waiting.
//
// Default: 20 minutes — safely beyond the longest realistic phase (12 min).
// Health probes override this with a 5-second explicit timeout (see provider-health.ts).
// Configurable via PROVIDER_SLOT_TIMEOUT_MS (min 60 s, max 60 min).
export const PROVIDER_SLOT_TIMEOUT_MS = readEnvInt(
  "PROVIDER_SLOT_TIMEOUT_MS",
  20 * 60_000,  // 20 minutes default
  60_000,       // min: 1 minute
  60 * 60_000,  // max: 1 hour
);

console.log(
  `[concurrency-throttle] configured max_concurrent=${MAX_CONCURRENT} queue_timeout_ms=${QUEUE_TIMEOUT_MS} ` +
  `provider_slot_timeout_ms=${PROVIDER_SLOT_TIMEOUT_MS} ` +
  `starvation_promotion_ms=${STARVATION_PROMOTION_MS} per_session_slot_cap=${PER_SESSION_SLOT_CAP} ` +
  `provider-caps openai=${PROVIDER_LIMITS.openai} anthropic=${PROVIDER_LIMITS.anthropic} gemini=${PROVIDER_LIMITS.gemini} default=${DEFAULT_PROVIDER_CAP}`,
);

// ─── Global state ─────────────────────────────────────────────────────────────
let activeCount = 0;

// Per-session active slot count.
// Key: number (sessionId) | 'anonymous' (undefined sessionId).
// Anonymous sessions share a single bucket — they count toward global concurrency
// and participate in per-session fairness enforcement like any named session.
const perSessionActive = new Map<number | "anonymous", number>();

// Per-session count of slots forcibly reclaimed by forceReleaseSessionSlots.
// When a lease's release() fires for a session that has a positive count here,
// one count is consumed and the normal activeCount/perSessionActive decrement
// is skipped — the slot was already accounted for by the force release.
// This prevents the hanging LLM lease from double-decrementing activeCount
// when it eventually resolves after the watchdog already reclaimed the slot.
const perSessionForceReleased = new Map<number | "anonymous", number>();

// Priority queue of waiting entries.
interface QueueEntry {
  resolve: (result: { lease: ConcurrencyLease; waitMs: number; activeAtAdmission: number }) => void;
  reject: (err: QueueTimeoutError | QueueAbortError) => void;
  enqueuedAt: number;
  sessionId: number | undefined;
  workloadClass: WorkloadClass;
  settled: boolean;
  timeoutId: ReturnType<typeof setTimeout>;
  /** Removes the abort-signal listener when the slot is granted or times out. */
  abortCleanup?: () => void;
}
const waitQueue: QueueEntry[] = [];

let lastQueueLogTime = 0;
const QUEUE_LOG_INTERVAL_MS = 2000;

// Task #1403 CR fix: module-level counters for batch-reservation outcomes.
let _batchSuccessCount = 0;
let _batchFailureCount = 0;

// Per-provider active call counts (key = provider name string, e.g. "openai").
const _providerActive = new Map<string, number>();

// Per-provider FIFO waiter queues. Callers that cannot acquire a provider slot
// immediately are enqueued here until a slot is released. FIFO ordering is
// correct because provider-slot admission happens AFTER global priority ordering
// has already been enforced (the caller holds a global slot while waiting here).
interface _ProviderWaiter {
  resolve: (release: () => void) => void;
  reject: (err: ProviderCapTimeoutError) => void;
  timeoutId: ReturnType<typeof setTimeout>;
}
const _providerWaiters = new Map<string, _ProviderWaiter[]>();

// ─── Session-key helpers ──────────────────────────────────────────────────────
function _sessionKey(sessionId: number | undefined): number | "anonymous" {
  return sessionId !== undefined ? sessionId : "anonymous";
}

function _getSessionActive(sessionId: number | undefined): number {
  return perSessionActive.get(_sessionKey(sessionId)) ?? 0;
}

function _incSessionActive(sessionId: number | undefined): void {
  const key = _sessionKey(sessionId);
  perSessionActive.set(key, (_getSessionActive(sessionId)) + 1);
}

function _decSessionActive(sessionId: number | undefined): void {
  const key = _sessionKey(sessionId);
  const current = _getSessionActive(sessionId);
  if (current <= 1) {
    perSessionActive.delete(key);
  } else {
    perSessionActive.set(key, current - 1);
  }
}

// ─── Starvation & fairness helpers ───────────────────────────────────────────
/**
 * Effective priority for a queue entry at the current time.
 * Promotion: effectivePriority = basePriority - floor(ageMs / STARVATION_PROMOTION_MS)
 * Clamped to >= WorkloadClass.SYNTHESIS (= 1) — entries can age up to SYNTHESIS
 * priority but never above it (Math.max(..., 1) prevents going below 1).
 */
function _effectivePriority(entry: QueueEntry, now: number): number {
  const ageMs = now - entry.enqueuedAt;
  const promoted = entry.workloadClass - Math.floor(ageMs / STARVATION_PROMOTION_MS);
  return Math.max(promoted, WorkloadClass.SYNTHESIS);
}

/**
 * Returns true when at least one queued (non-settled) entry belongs to a
 * session OTHER than the one identified by `sessionId`.
 */
function _otherSessionHasQueuedWork(sessionId: number | undefined): boolean {
  const myKey = _sessionKey(sessionId);
  for (const e of waitQueue) {
    if (!e.settled && _sessionKey(e.sessionId) !== myKey) return true;
  }
  return false;
}

/**
 * Select the highest-priority eligible entry from the wait queue.
 * Returns the entry's index in waitQueue, or -1 if none is eligible.
 *
 * Admission rules applied in order:
 *  1. Skip settled entries (already timed out or released).
 *  2. Per-session soft cap: if the candidate's session is at or above
 *     PER_SESSION_SLOT_CAP AND another session has queued work, skip the
 *     candidate and consider the next-best. If the candidate is at cap but
 *     NO other session has queued work, admit it anyway (no starvation in
 *     single-session deployments).
 *  3. Among eligible entries: select lowest effectivePriority (= highest
 *     urgency). Tiebreak: earliest enqueuedAt (FIFO).
 */
function selectNext(): number {
  const now = Date.now();
  let bestIdx = -1;
  let bestPriority = Infinity;
  let bestEnqueuedAt = Infinity;

  for (let i = 0; i < waitQueue.length; i++) {
    const entry = waitQueue[i];
    if (entry.settled) continue;

    const sessionActive = _getSessionActive(entry.sessionId);
    if (sessionActive >= PER_SESSION_SLOT_CAP && _otherSessionHasQueuedWork(entry.sessionId)) {
      continue;
    }

    const eff = _effectivePriority(entry, now);
    if (eff < bestPriority || (eff === bestPriority && entry.enqueuedAt < bestEnqueuedAt)) {
      bestPriority = eff;
      bestEnqueuedAt = entry.enqueuedAt;
      bestIdx = i;
    }
  }

  return bestIdx;
}

// ─── Lease factory ────────────────────────────────────────────────────────────
/**
 * Create an idempotent ConcurrencyLease for an already-admitted slot.
 * The lease decrements activeCount and perSessionActive on the first
 * release() call; subsequent calls are no-ops with a warning.
 */
function _createLease(sessionId: number | undefined, workloadClass: WorkloadClass): ConcurrencyLease {
  let released = false;
  const lease: ConcurrencyLease = {
    sessionId,
    workloadClass,
    release(reason: "success" | "error" | "abort" | "timeout"): void {
      if (released) {
        console.warn(
          `[AI-QUEUE] double_release_prevented session=${_sessionKey(sessionId)} workload_class=${workloadClass} reason=${reason}`,
        );
        return;
      }
      released = true;
      // Task #2500 — if this slot was already reclaimed by forceReleaseSessionSlots
      // (watchdog stall recovery), consume the counter and skip the double-decrement.
      // The slot and queue drain were already handled by the force release; this
      // call is a no-op cleanup for the lease that was left dangling.
      const key = _sessionKey(sessionId);
      const forceCount = perSessionForceReleased.get(key) ?? 0;
      if (forceCount > 0) {
        if (forceCount <= 1) {
          perSessionForceReleased.delete(key);
        } else {
          perSessionForceReleased.set(key, forceCount - 1);
        }
        console.log(
          `[AI-QUEUE] force_released_lease_cleanup session=${key} workload_class=${workloadClass} reason=${reason}`,
        );
        return;
      }
      activeCount--;
      _decSessionActive(sessionId);
      _admitNext(reason, workloadClass);
    },
  };
  return lease;
}

// ─── Admit-next (replaces FIFO waitQueue.shift()) ────────────────────────────
/**
 * Called by a lease's release() to admit the next eligible queued entry.
 * Uses selectNext() for priority-aware selection.
 */
function _admitNext(releaseReason: "success" | "error" | "abort" | "timeout", releasedWorkloadClass: WorkloadClass): void {
  // Remove stale settled entries at the front of the queue (compaction)
  // to keep selectNext scans fast under sustained load.
  while (waitQueue.length > 0 && waitQueue[0].settled) waitQueue.shift();

  const nextIdx = selectNext();
  if (nextIdx === -1) {
    console.log(
      `[AI-QUEUE] slot_released release_reason=${releaseReason} workload_class=${releasedWorkloadClass} active=${activeCount}/${MAX_CONCURRENT} queue_empty=true`,
    );
    return;
  }

  const next = waitQueue[nextIdx];
  waitQueue.splice(nextIdx, 1);
  next.settled = true;
  clearTimeout(next.timeoutId);

  activeCount++;
  _incSessionActive(next.sessionId);
  const waitMs = Date.now() - next.enqueuedAt;
  const effPriority = _effectivePriority(next, Date.now());

  console.log(
    `[AI-QUEUE] slot_released_to_next release_reason=${releaseReason} workload_class=${releasedWorkloadClass}` +
    ` next_workload=${next.workloadClass} effective_priority=${effPriority}` +
    ` wait_ms=${waitMs} active=${activeCount}/${MAX_CONCURRENT} remaining_queue=${waitQueue.length}`,
  );

  const newLease = _createLease(next.sessionId, next.workloadClass);
  next.abortCleanup?.();
  next.resolve({ lease: newLease, waitMs, activeAtAdmission: activeCount });
  if (next.sessionId !== undefined) {
    _writeQueueTelemetry(next.sessionId, {
      aiQueueStatus: "admitted_from_queue",
      aiWorkloadClass: next.workloadClass,
      aiQueuePriorityAtAdmission: effPriority,
      aiSlotAdmittedAt: new Date().toISOString(),
      aiQueueWaitMs: waitMs,
    });
  }
}

// ─── Queue telemetry ──────────────────────────────────────────────────────────
// Write queue telemetry to a session's adaptiveIntelligence without blocking
// the hot path. Import is deferred to avoid circular dependency.
function _writeQueueTelemetry(sessionId: number, fields: Record<string, unknown>): void {
  import("../../storage").then(({ storage }) => {
    storage.updateSessionAdaptiveIntelligence(sessionId, fields).catch((err: unknown) =>
      console.warn('[CONCURRENCY-THROTTLE] adaptive intelligence write failed (non-fatal):', err instanceof Error ? err.message : String(err)),
    );
  }).catch((err: unknown) =>
    console.warn('[CONCURRENCY-THROTTLE] deferred import failed (non-fatal):', err instanceof Error ? err.message : String(err)),
  );
}

// ─── Core admission ──────────────────────────────────────────────────────────
interface AcquireResult {
  lease: ConcurrencyLease;
  waitMs: number;
  activeAtAdmission: number;
}

async function acquire(sessionId: number | undefined, workloadClass: WorkloadClass, signal?: AbortSignal, _testTimeoutMs?: number): Promise<AcquireResult> {
  // Fail immediately if the caller's session has already been cancelled.
  if (signal?.aborted) {
    throw new QueueAbortError("Session already cancelled before entering the concurrency queue");
  }

  if (activeCount < MAX_CONCURRENT) {
    const activeAtAdmission = activeCount;
    activeCount++;
    _incSessionActive(sessionId);
    console.log(
      `[AI-QUEUE] slot_acquired immediately workload_class=${workloadClass} active=${activeCount}/${MAX_CONCURRENT} queued=${waitQueue.length}${sessionId !== undefined ? ` session=${sessionId}` : ""}`,
    );
    if (sessionId !== undefined) {
      _writeQueueTelemetry(sessionId, {
        aiQueueStatus: "admitted_immediately",
        aiWorkloadClass: workloadClass,
        aiQueuePriorityAtAdmission: workloadClass,
        aiSlotAdmittedAt: new Date().toISOString(),
        aiQueueWaitMs: 0,
        aiQueueDepthAtAdmission: waitQueue.length,
      });
    }
    return { lease: _createLease(sessionId, workloadClass), waitMs: 0, activeAtAdmission };
  }

  const enteredAt = Date.now();
  // Deadline-aware global-queue timeout (Task #2690 ext):
  //   • Caller supplies a signal  → use PROVIDER_SLOT_TIMEOUT_MS (20 min).
  //     The signal is the session's own deadline; if the session is cancelled
  //     the entry is ejected early via QueueAbortError. Valid long-running
  //     sessions therefore survive in the global queue as long as needed
  //     (up to the provider-slot ceiling) without false QueueTimeoutErrors.
  //   • No signal (health probes, background tasks, orphaned calls) → keep
  //     QUEUE_TIMEOUT_MS (180 s) as a bounded fail-safe.
  const effectiveTimeoutMs = _testTimeoutMs ?? (signal ? PROVIDER_SLOT_TIMEOUT_MS : QUEUE_TIMEOUT_MS);
  const now = enteredAt;
  if (now - lastQueueLogTime >= QUEUE_LOG_INTERVAL_MS) {
    console.log(
      `[AI-QUEUE] queue_entered workload_class=${workloadClass} queue_depth=${waitQueue.length + 1} active=${activeCount}/${MAX_CONCURRENT} timeout_ms=${effectiveTimeoutMs}${signal ? " deadline=signal" : ""}${sessionId !== undefined ? ` session=${sessionId}` : ""}`,
    );
    lastQueueLogTime = now;
  }
  if (sessionId !== undefined) {
    _writeQueueTelemetry(sessionId, {
      aiQueueStatus: "waiting_for_slot",
      aiWorkloadClass: workloadClass,
      aiQueueEnteredAt: new Date(enteredAt).toISOString(),
      aiQueueDepthAtEntry: waitQueue.length + 1,
      aiConcurrencyMax: MAX_CONCURRENT,
      aiConcurrencyActiveAtEntry: activeCount,
    });
  }

  return new Promise<AcquireResult>((resolve, reject) => {
    const entry: QueueEntry = {
      enqueuedAt: enteredAt,
      sessionId,
      workloadClass,
      settled: false,
      resolve,
      reject,
      timeoutId: null! as ReturnType<typeof setTimeout>,
    };

    const timeoutId = setTimeout(() => {
      if (entry.settled) return;
      entry.settled = true;
      entry.abortCleanup?.();
      const idx = waitQueue.indexOf(entry);
      if (idx !== -1) waitQueue.splice(idx, 1);
      const waitMs = Date.now() - enteredAt;
      const effPriority = _effectivePriority(entry, Date.now());
      console.warn(
        `[AI-QUEUE] queue_timeout workload_class=${workloadClass} effective_priority=${effPriority} wait_ms=${waitMs}` +
        ` active=${activeCount}/${MAX_CONCURRENT} queue_depth=${waitQueue.length}` +
        ` reason=THROTTLE_QUEUE_TIMEOUT deadline=${signal ? "signal" : "orphan"}${sessionId !== undefined ? ` session=${sessionId}` : ""}`,
      );
      if (sessionId !== undefined) {
        _writeQueueTelemetry(sessionId, {
          aiQueueStatus: "queue_timeout",
          aiWorkloadClass: workloadClass,
          aiQueuePriorityAtTimeout: effPriority,
          aiQueueTimeoutAt: new Date().toISOString(),
          aiQueueWaitMs: waitMs,
        });
      }
      // Task #2346 — the throttle no longer calls markSessionFailedRecoverable.
      // It throws QueueTimeoutError so callers can perform exactly one correct
      // session state transition. See task spec step 6 for the caller inventory.
      reject(new QueueTimeoutError({
        workloadClass,
        priority: effPriority,
        queueDepth: waitQueue.length,
        waitMs,
        queueTimeoutMs: effectiveTimeoutMs,
      }));
    }, effectiveTimeoutMs);

    entry.timeoutId = timeoutId;

    // Signal-aware cancellation (Task #2690): if the caller's AbortSignal fires
    // while queued, settle immediately without waiting for the timeout.
    if (signal) {
      const onAbort = () => {
        if (entry.settled) return;
        entry.settled = true;
        clearTimeout(entry.timeoutId);
        const idx = waitQueue.indexOf(entry);
        if (idx !== -1) waitQueue.splice(idx, 1);
        console.info(
          `[AI-QUEUE] queue_abort_by_signal workload_class=${workloadClass}` +
          ` wait_ms=${Date.now() - enteredAt}` +
          `${sessionId !== undefined ? ` session=${sessionId}` : ""}`,
        );
        reject(new QueueAbortError());
      };
      if (signal.aborted) {
        // Signal fired between the early check above and promise construction.
        // Defer by one microtask so the Promise executor completes before we reject.
        Promise.resolve().then(onAbort);
        entry.abortCleanup = () => {};
      } else {
        signal.addEventListener("abort", onAbort, { once: true });
        entry.abortCleanup = () => signal.removeEventListener("abort", onAbort);
      }
    }

    waitQueue.push(entry);
  });
}

// ─── Immediate non-blocking try ───────────────────────────────────────────────
/**
 * Try to claim one slot immediately without queuing.
 * Returns a ConcurrencyLease on success, or null if all slots are busy.
 * Used internally by partialAcquireBatch.
 */
function tryAcquireImmediate(
  sessionId: number | undefined,
  workloadClass: WorkloadClass,
): ConcurrencyLease | null {
  if (activeCount >= MAX_CONCURRENT) return null;
  // Centralised priority check (Task #2346 step 3): if any queued entry has
  // equal or higher urgency (effective priority value ≤ this caller's
  // workloadClass), yield to the queue — do not bypass the priority order.
  const now = Date.now();
  for (const entry of waitQueue) {
    if (!entry.settled && _effectivePriority(entry, now) <= workloadClass) {
      return null;
    }
  }
  activeCount++;
  _incSessionActive(sessionId);
  return _createLease(sessionId, workloadClass);
}

// ─── Public stats ─────────────────────────────────────────────────────────────
export interface ConcurrencyStats {
  active: number;
  queued: number;
  max: number;
  /** Optional per-workload queue depth breakdown (keyed by WorkloadClass value). */
  byWorkload?: Record<number, number>;
}

export function getConcurrencyStats(): ConcurrencyStats {
  const byWorkload: Record<number, number> = {};
  for (const entry of waitQueue) {
    if (!entry.settled) {
      byWorkload[entry.workloadClass] = (byWorkload[entry.workloadClass] ?? 0) + 1;
    }
  }
  return { active: activeCount, queued: waitQueue.filter(e => !e.settled).length, max: MAX_CONCURRENT, byWorkload };
}

/**
 * Force-release all concurrency slots held by a specific session.
 *
 * Used by the ghost watchdog when a mid-run stalled session is terminated.
 * Rather than waiting for the async GC path (which only fires when the hung
 * LLM call eventually resolves or the process is killed), this immediately
 * reclaims every slot the session holds and unblocks waiting callers.
 *
 * Returns the number of slots released (0 if the session held none).
 * Safe to call even when the session holds no slots — it is a no-op in
 * that case. When slots are force-released, their lease objects' next
 * release() calls are absorbed by the perSessionForceReleased counter
 * so that the eventual cleanup of the hanging LLM call does not
 * double-decrement activeCount.
 */
export function forceReleaseSessionSlots(sessionId: number): number {
  const key = _sessionKey(sessionId);
  const held = perSessionActive.get(key) ?? 0;
  if (held === 0) return 0;

  perSessionActive.delete(key);
  activeCount = Math.max(0, activeCount - held);

  // Record the force-released count so existing lease objects for this session
  // can detect they've already been reclaimed and skip the double-decrement.
  const existing = perSessionForceReleased.get(key) ?? 0;
  perSessionForceReleased.set(key, existing + held);

  console.warn(
    `[AI-QUEUE] force_release_session session=${sessionId} slots_released=${held} active=${activeCount}/${MAX_CONCURRENT} reason=mid_run_stalled`,
  );

  for (let i = 0; i < held; i++) {
    _admitNext("abort", WorkloadClass.PHASE);
  }

  return held;
}

/**
 * Returns lifetime counts of runWithBatchReservation outcomes:
 * - `successes`: batch acquired successfully → parallel dispatch proceeded.
 * - `failures`: acquireBatch threw → caller fell back to serial dispatch.
 */
export function getBatchReservationStats(): { successes: number; failures: number } {
  return { successes: _batchSuccessCount, failures: _batchFailureCount };
}

// ─── Batch reservation — acquireBatch ────────────────────────────────────────
/**
 * Task #1403 — Batch-acquire N concurrency slots for a parallel phase group.
 *
 * Acquires up to min(n, MAX_CONCURRENT) slots via the priority queue.
 * Slots count toward the reserving session's per-session active total.
 * Defaults to WorkloadClass.PHASE; callers may supply SYNTHESIS or BACKGROUND.
 *
 * Atomicity: if any intermediate acquire() throws, all previously acquired
 * leases are released before the error is re-thrown.
 */
export async function acquireBatch(
  n: number,
  sessionId?: number,
  workloadClass: WorkloadClass = WorkloadClass.PHASE,
): Promise<() => void> {
  const clamped = Math.min(n, MAX_CONCURRENT);
  const leases: ConcurrencyLease[] = [];

  try {
    for (let i = 0; i < clamped; i++) {
      // ALL slots are attributed to the reserving session so the per-session
      // fairness cap accounts for every slot the batch holds, not just the first.
      const { lease } = await acquire(sessionId, workloadClass);
      leases.push(lease);
    }
  } catch (err) {
    for (const l of leases) l.release("error");
    throw err;
  }

  return () => {
    for (const l of leases) l.release("success");
  };
}

// ─── Partial non-blocking batch reservation ───────────────────────────────────
/**
 * Task #1403 CR fix — Partial non-blocking batch reservation.
 *
 * Grabs up to min(n, MAX_CONCURRENT) slots that are IMMEDIATELY FREE without
 * queuing. Slots count toward the reserving session's per-session active total.
 * Returns { count, release } where count is the number of slots reserved (0…n).
 * Defaults to WorkloadClass.PHASE.
 *
 * Callers should:
 *   - Dispatch `count` phases in parallel (via ALS bypass tokens).
 *   - Serialize remaining `n - count` phases through withConcurrencyThrottle.
 */
export function partialAcquireBatch(
  n: number,
  sessionId?: number,
  workloadClass: WorkloadClass = WorkloadClass.PHASE,
): { count: number; release: () => void } {
  const target = Math.min(n, MAX_CONCURRENT);
  const leases: ConcurrencyLease[] = [];
  while (leases.length < target) {
    const l = tryAcquireImmediate(sessionId, workloadClass);
    if (!l) break;
    leases.push(l);
  }
  const count = leases.length;
  if (count > 0 && sessionId !== undefined) {
    _writeQueueTelemetry(sessionId, {
      aiQueueStatus: "batch_partial_reserved",
      aiWorkloadClass: workloadClass,
      batchRequestedSlots: n,
      batchReservedSlots: count,
      batchReservedAt: new Date().toISOString(),
    });
  }
  return {
    count,
    release: () => { for (const l of leases) l.release("success"); },
  };
}

/**
 * Task #1403 CR fix — Partial batch reservation wrapper.
 *
 * Immediately reserves min(n, MAX_CONCURRENT, freeSlots) slots via
 * partialAcquireBatch (non-blocking), then calls fn(parallelSlots).
 * The callback receives the actual number of slots reserved.
 * Does NOT throw on contention. If parallelSlots === 0, fn(0) is called
 * without an ALS context and all throttle calls use normal queuing.
 */
export async function runWithPartialBatchReservation<T>(
  n: number,
  sessionId: number | undefined,
  fn: (parallelSlots: number) => Promise<T>,
  workloadClass: WorkloadClass = WorkloadClass.PHASE,
): Promise<T> {
  // Task #2690 ext — do NOT pre-reserve global slots. Pre-reserving then waiting
  // for a provider slot causes the pre-reserved slot to be held while the provider
  // queue is saturated, stranding global capacity from other providers/BYOK.
  // Report available parallelism to callers (informational), but each individual
  // callModel call acquires its own global slot just-in-time via provider-first ordering.
  const parallelSlots = Math.min(n, MAX_CONCURRENT);
  _batchSuccessCount++;
  return await _batchCtxALS.run({ tokens: parallelSlots }, () => fn(parallelSlots));
}

// ─── Parallel-group batch reservation ────────────────────────────────────────
/** Exported for test inspection and for runWithBatchReservation sizing. */
export function getMaxConcurrent(): number {
  return MAX_CONCURRENT;
}

interface _BatchTokenCtx {
  tokens: number;
}

const _batchCtxALS = new AsyncLocalStorage<_BatchTokenCtx>();

/**
 * Try to claim one concurrency token for a single LLM call inside a batch
 * context. Returns a release function that replenishes the token, or null when
 * no tokens remain (callers fall back to withConcurrencyThrottle).
 *
 * Task #2690 ext — batch tokens are now soft concurrency counters only; they do
 * NOT represent pre-reserved global slots. The global execution slot is acquired
 * just-in-time by withConcurrencyThrottle inside callModel's provider-first path.
 * callers MUST still call withConcurrencyThrottle regardless of token availability.
 */
export function tryAcquireBatchToken(): (() => void) | null {
  const ctx = _batchCtxALS.getStore();
  if (!ctx || ctx.tokens <= 0) return null;
  ctx.tokens--;
  return () => { ctx.tokens++; };
}

/**
 * Run `fn` inside an ALS batch context with up to min(n, MAX_CONCURRENT) soft
 * concurrency tokens. Individual callModel calls inside fn each acquire their
 * own global slot just-in-time via provider-first ordering.
 *
 * Task #2690 ext — global slots are no longer pre-reserved. Pre-reserving then
 * waiting for a per-provider slot caused pre-reserved global capacity to be
 * stranded whenever a provider was saturated, blocking callers on other providers.
 * Callers that previously relied on the reservation guarantee for parallel-group
 * atomicity should note that parallel calls now compete fairly with other sessions;
 * the provider cap (openai=3) naturally bounds burst without global slot waste.
 */
export async function runWithBatchReservation<T>(
  n: number,
  sessionId: number | undefined,
  fn: () => Promise<T>,
  workloadClass: WorkloadClass = WorkloadClass.PHASE,
): Promise<T> {
  const clamped = Math.min(n, MAX_CONCURRENT);
  _batchSuccessCount++;
  return await _batchCtxALS.run({ tokens: clamped }, fn);
}

// ─── Per-provider slot acquisition ───────────────────────────────────────────

/**
 * Release one slot for the given provider, admitting the next FIFO waiter if
 * any. Called exclusively from the release function returned by
 * acquireProviderSlot — never called directly by callers.
 */
function _releaseProviderSlot(provider: string): void {
  const current = _providerActive.get(provider) ?? 0;
  const limit = PROVIDER_LIMITS[provider] ?? DEFAULT_PROVIDER_CAP;
  const waiters = _providerWaiters.get(provider) ?? [];

  if (waiters.length > 0) {
    // Hand the slot directly to the next FIFO waiter without changing the
    // active count (decrement + immediate increment = no net change).
    const next = waiters.shift()!;
    clearTimeout(next.timeoutId);
    console.log(
      `[AI-QUEUE] provider_slot_released_to_next provider=${provider} active=${current}/${limit} remaining_queue=${waiters.length}`,
    );
    next.resolve(() => _releaseProviderSlot(provider));
  } else {
    _providerActive.set(provider, Math.max(0, current - 1));
    console.log(
      `[AI-QUEUE] provider_slot_released provider=${provider} active=${Math.max(0, current - 1)}/${limit}`,
    );
  }
}

/**
 * Acquire a per-provider concurrency slot.
 *
 * Provider-first ordering (Task #2690): this function MUST be called BEFORE
 * withConcurrencyThrottle so that a saturated provider cannot hold global
 * execution slots while waiting for a per-provider slot.  The correct call
 * sequence at every billable LLM call site is:
 *
 *   const _rel = await acquireProviderSlot(provider);
 *   try {
 *     return await withConcurrencyThrottle(() => callProvider(...), { ... });
 *   } finally {
 *     _rel();
 *   }
 *
 * This prevents a saturated OpenAI lane from monopolising all MAX_CONCURRENT
 * global slots while Anthropic, Gemini, or BYOK callers cannot proceed.
 *
 * Returns a zero-arg release function that MUST be called in a finally block.
 *
 * Queued callers are served FIFO. If the wait exceeds the effective timeout
 * (default PROVIDER_SLOT_TIMEOUT_MS = 20 min; pass timeoutMs to override) a
 * ProviderCapTimeoutError (retryable=true) is thrown.
 *
 * Health probes pass an explicit short timeout (~5 s) so they fail fast rather
 * than blocking behind live session traffic.
 */
export async function acquireProviderSlot(provider: string, timeoutMs?: number): Promise<() => void> {
  const effectiveTimeout = timeoutMs ?? PROVIDER_SLOT_TIMEOUT_MS;
  const limit = PROVIDER_LIMITS[provider] ?? DEFAULT_PROVIDER_CAP;
  const current = _providerActive.get(provider) ?? 0;

  if (current < limit) {
    _providerActive.set(provider, current + 1);
    console.log(
      `[AI-QUEUE] provider_slot_acquired provider=${provider} active=${current + 1}/${limit}`,
    );
    return () => _releaseProviderSlot(provider);
  }

  // Provider cap reached — queue the caller (FIFO).
  const waitersForProvider = _providerWaiters.get(provider) ?? [];
  if (!_providerWaiters.has(provider)) _providerWaiters.set(provider, waitersForProvider);
  console.log(
    `[AI-QUEUE] provider_slot_queued provider=${provider} active=${current}/${limit} waiting=${waitersForProvider.length + 1}`,
  );

  return new Promise<() => void>((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      // Remove this waiter without granting the slot.
      const wq = _providerWaiters.get(provider) ?? [];
      const idx = wq.findIndex(w => w.reject === reject);
      if (idx >= 0) wq.splice(idx, 1);
      console.warn(
        `[AI-QUEUE] provider_slot_timeout provider=${provider} timeout_ms=${effectiveTimeout}`,
      );
      reject(new ProviderCapTimeoutError(provider, effectiveTimeout));
    }, effectiveTimeout);

    waitersForProvider.push({ resolve, reject, timeoutId });
  });
}

/**
 * Returns the configured concurrency ceiling for a provider.
 * Uses DEFAULT_PROVIDER_CAP for providers not listed in PROVIDER_LIMITS.
 * Intended for test inspection and operator tooling.
 */
export function getProviderLimit(provider: string): number {
  return PROVIDER_LIMITS[provider] ?? DEFAULT_PROVIDER_CAP;
}

/**
 * Returns a snapshot of per-provider active / limit / queued counts.
 * Intended for observability (health endpoints, admin dashboards).
 */
export function getProviderCapStats(): Record<string, { active: number; limit: number; queued: number }> {
  const result: Record<string, { active: number; limit: number; queued: number }> = {};
  for (const [p, limit] of Object.entries(PROVIDER_LIMITS)) {
    result[p] = {
      active: _providerActive.get(p) ?? 0,
      limit,
      queued: (_providerWaiters.get(p) ?? []).length,
    };
  }
  return result;
}

/**
 * Reset all per-provider active counts and waiter queues.
 *
 * TEST SEAM ONLY — never call in production code. Clears state between test
 * cases so tests that hold provider slots don't leak into subsequent cases.
 */
export function resetProviderCapForTesting(): void {
  for (const waiters of _providerWaiters.values()) {
    for (const w of waiters) {
      clearTimeout(w.timeoutId);
      // Reject with a provider-cap timeout so callers unblock cleanly.
      w.reject(new ProviderCapTimeoutError("__reset__", 0));
    }
  }
  _providerActive.clear();
  _providerWaiters.clear();
}

// ─── Primary throttle wrapper ─────────────────────────────────────────────────
/**
 * Acquire a concurrency slot, run fn(), release the slot on completion.
 *
 * meta.workloadClass controls admission priority (default: WorkloadClass.PHASE).
 * meta.sessionId is used for per-session fairness and telemetry.
 *
 * Throws QueueTimeoutError if the session waits longer than QUEUE_TIMEOUT_MS.
 * The throttle does NOT perform any session-state transition — callers are
 * responsible for catching QueueTimeoutError and calling the appropriate
 * transition (markSessionFailedRecoverable or equivalent) exactly once.
 */
export async function withConcurrencyThrottle<T>(
  fn: () => Promise<T>,
  meta?: {
    sessionId?: number;
    workloadClass?: WorkloadClass;
    signal?: AbortSignal;
    /** TEST SEAM ONLY — overrides the effective queue-wait timeout for this call. */
    _testQueueTimeoutMs?: number;
  },
): Promise<T> {
  const wc = meta?.workloadClass ?? WorkloadClass.PHASE;
  const sid = meta?.sessionId;

  // Task #1026 — observation-only lock-wait timing for the runtime attribution
  // recorder. Strict zero-impact when the flag is OFF. Pre-warm BEFORE acquiring
  // a slot so the slot is held only for the duration of fn() itself.
  const __attribOn = featureFlags.runtimeAttributionEnabled;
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
    } catch (err: unknown) {
      console.warn('[CONCURRENCY-THROTTLE] attribution import failed (non-fatal):', err instanceof Error ? err.message : String(err));
    }
  }

  const { lease, waitMs, activeAtAdmission } = await acquire(sid, wc, meta?.signal, meta?._testQueueTimeoutMs);
  let releaseReason: "success" | "error" = "success";
  try {
    if (__attribOn && __getAttributionFrame && __recordLockWait) {
      const __waitMs = waitMs > 0 ? waitMs : (Date.now() - __attribStart);
      try {
        const frame = __getAttributionFrame();
        if (frame) __recordLockWait(frame.sessionId, frame.phaseId, __waitMs);
      } catch (err: unknown) {
        console.warn('[CONCURRENCY-THROTTLE] recordLockWait failed (non-fatal):', err instanceof Error ? err.message : String(err));
      }
    }
    void activeAtAdmission;
    return await fn();
  } catch (err) {
    releaseReason = "error";
    throw err;
  } finally {
    lease.release(releaseReason);
  }
}

// ─── Test reset utility ───────────────────────────────────────────────────────
/**
 * Reset all global scheduler state to a clean baseline.
 * ONLY for use in tests — never call in production code.
 * Drains the wait queue, clears per-session/per-provider counters, and
 * resets the active count so each test starts from a known zero state.
 */
export function _resetForTests(): void {
  // Drain the global wait queue — reject all pending waiters so they don't
  // bleed into subsequent tests.
  for (const entry of waitQueue) {
    if (!entry.settled) {
      entry.settled = true;
      clearTimeout(entry.timeoutId);
      entry.abortCleanup?.();
      entry.reject(new QueueAbortError());
    }
  }
  waitQueue.length = 0;
  activeCount = 0;
  perSessionActive.clear();
  perSessionForceReleased.clear();
  lastQueueLogTime = 0;
  _batchSuccessCount = 0;
  _batchFailureCount = 0;

  // Drain per-provider waiters
  for (const [, waiters] of _providerWaiters) {
    for (const w of waiters) {
      clearTimeout(w.timeoutId);
    }
  }
  _providerWaiters.clear();
  _providerActive.clear();
}
