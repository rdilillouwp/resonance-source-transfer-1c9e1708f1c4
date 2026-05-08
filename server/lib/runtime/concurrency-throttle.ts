import { isRuntimeAttributionEnabled } from "./feature-flags";
import type { AttributionFrame } from "./attribution-context";

function readEnvInt(name: string, defaultValue: number, min = 1): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultValue;
  const parsed = parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min) {
    console.warn(`[THROTTLE] Invalid value for ${name} ("${raw}") — using default ${defaultValue}`);
    return defaultValue;
  }
  return parsed;
}

// Task #1358 — primary live control knob is `MAX_AI_CONCURRENT_SESSIONS`.
// `MAX_CONCURRENT_AI_CALLS` is preserved as a backward-compatible alias for
// existing deployments. Resolution order: MAX_AI_CONCURRENT_SESSIONS (primary)
// → MAX_CONCURRENT_AI_CALLS (legacy) → default 4.
function _resolveMaxConcurrent(): number {
  const primary = process.env.MAX_AI_CONCURRENT_SESSIONS;
  if (primary !== undefined && primary !== "") {
    return readEnvInt("MAX_AI_CONCURRENT_SESSIONS", 4);
  }
  if (process.env.MAX_CONCURRENT_AI_CALLS !== undefined && process.env.MAX_CONCURRENT_AI_CALLS !== "") {
    console.warn(
      "[THROTTLE] Using legacy MAX_CONCURRENT_AI_CALLS; please set MAX_AI_CONCURRENT_SESSIONS instead.",
    );
    return readEnvInt("MAX_CONCURRENT_AI_CALLS", 4);
  }
  return 4;
}
const MAX_CONCURRENT = _resolveMaxConcurrent();
const QUEUE_TIMEOUT_MS = readEnvInt("THROTTLE_QUEUE_TIMEOUT_MS", 120000);

let activeCount = 0;
const waitQueue: Array<{ resolve: () => void; reject: (err: Error) => void; enteredAt: number; sessionId?: number }> = [];
let lastQueueLogTime = 0;
const QUEUE_LOG_INTERVAL_MS = 2000;

export function getConcurrencyStats(): { active: number; queued: number; max: number } {
  return { active: activeCount, queued: waitQueue.length, max: MAX_CONCURRENT };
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
    storage.updateSessionAdaptiveIntelligence(sessionId, fields).catch(() => {});
  }).catch(() => {});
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
                      const TERMINAL_STATUSES = new Set([
                        "completed", "failed", "hardlocked", "knowledge_gap",
                        "hardlocked_reviewable", "completed_with_errors", "advisory", "withheld",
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
                    }).catch(() => {}),
                  ).catch(() => {}),
              ).catch(() => {});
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
    } catch { /* instrumentation must never block execution */ }
  }

  const { waitMs, activeAtAdmission } = await acquire(meta?.sessionId);
  let releaseReason: "success" | "error" = "success";
  try {
    if (__attribOn && __getAttributionFrame && __recordLockWait) {
      const __waitMs = waitMs > 0 ? waitMs : (Date.now() - __attribStart);
      try {
        const frame = __getAttributionFrame();
        if (frame) __recordLockWait(frame.sessionId, frame.phaseId, __waitMs);
      } catch { /* instrumentation must never break execution */ }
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
