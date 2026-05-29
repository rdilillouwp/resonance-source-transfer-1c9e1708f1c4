/**
 * Task #1554 — Extracted, exported infrastructure timeout/pool configuration helpers.
 *
 * Keeping these as pure functions (no side effects beyond console.warn) means
 * they can be imported and unit-tested directly without spinning up the server.
 *
 * Public surface:
 *   readHttpTimeoutMs(name, default, max)  — safe int parse with lower+upper clamp
 *   readWatchdogMs(name, default, max)     — same, with 1000 ms floor
 *   readPoolInt(name, default, min, max?)  — safe int parse for pool knobs
 *   HTTP_TIMEOUT_CONFIG                    — final resolved HTTP timeout values
 *   WATCHDOG_CONFIG                        — final resolved watchdog values
 *   POOL_CONFIG                            — final resolved pool values
 */

// ─── Hard ceilings ────────────────────────────────────────────────────────────

export const HTTP_KEEPALIVE_MAX =  5 * 60_000;   // 5 min — absolute ceiling
export const HTTP_HEADERS_MAX   =  5 * 60_000;   // 5 min — absolute ceiling
export const HTTP_REQUEST_MAX   = 60 * 60_000;   // 1 hour — hard ceiling for any realistic AI run

export const WATCHDOG_INTERVAL_MAX  = 10 * 60_000;  // 10 min max check interval
export const WATCHDOG_THRESHOLD_MAX = 60 * 60_000;  // 1 hour max stuck threshold

export const PG_POOL_MAX_UPPER   = 100;          // hard ceiling for shared DB plans
export const PG_POOL_IDLE_UPPER  = 5 * 60_000;  // 5 min max idle

// ─── Parsing helpers ──────────────────────────────────────────────────────────

/**
 * Parse an HTTP timeout env-var as a positive integer (ms).
 * - min: 1 000 ms (0 would disable Node.js timeout enforcement entirely)
 * - max: caller-supplied hard ceiling
 * Falls back to `defaultValue` on any invalid / out-of-range input.
 */
export function readHttpTimeoutMs(name: string, defaultValue: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultValue;
  const parsed = parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1000) {
    console.warn(
      `[http-timeout] Invalid value for ${name} ("${raw}") — must be >= 1000ms; using default ${defaultValue}ms`,
    );
    return defaultValue;
  }
  if (parsed > max) {
    console.warn(
      `[http-timeout] Value for ${name} ("${raw}") exceeds max ${max}ms — clamping`,
    );
    return max;
  }
  return parsed;
}

/**
 * Parse a watchdog timing env-var as a positive integer (ms).
 * - min: 1 000 ms floor (prevents pathological tight-loop behaviour)
 * - max: caller-supplied hard ceiling
 */
export function readWatchdogMs(name: string, defaultValue: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultValue;
  const parsed = parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1000) {
    console.warn(
      `[watchdog] Invalid value for ${name} ("${raw}") — below min 1000ms; using default ${defaultValue}ms`,
    );
    return defaultValue;
  }
  if (parsed > max) {
    console.warn(
      `[watchdog] Value for ${name} ("${raw}") exceeds max ${max}ms — clamping`,
    );
    return max;
  }
  return parsed;
}

/**
 * Parse a PostgreSQL pool integer env-var.
 * - min: caller-supplied (typically 1)
 * - max: optional caller-supplied ceiling
 */
export function readPoolInt(name: string, defaultValue: number, min = 1, max?: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultValue;
  const parsed = parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min) {
    console.warn(
      `[db-pool] Invalid value for ${name} ("${raw}") — below min ${min}; using default ${defaultValue}`,
    );
    return defaultValue;
  }
  if (max !== undefined && parsed > max) {
    console.warn(
      `[db-pool] Value for ${name} ("${raw}") exceeds max ${max} — clamping to ${max}`,
    );
    return max;
  }
  return parsed;
}

// ─── Resolved configuration objects ──────────────────────────────────────────

const _keepAlive = readHttpTimeoutMs("HTTP_KEEPALIVE_TIMEOUT_MS", 65_000,  HTTP_KEEPALIVE_MAX);
const _headers   = readHttpTimeoutMs("HTTP_HEADERS_TIMEOUT_MS",   70_000,  HTTP_HEADERS_MAX);
const _request   = readHttpTimeoutMs("HTTP_REQUEST_TIMEOUT_MS",  600_000,  HTTP_REQUEST_MAX);

// Node.js invariant: headersTimeout MUST be > keepAliveTimeout.
// If a misconfigured env violates this, clamp up automatically.
const _effectiveHeaders = Math.max(_headers, _keepAlive + 1000);

export const HTTP_TIMEOUT_CONFIG = {
  keepAliveTimeoutMs: _keepAlive,
  headersTimeoutMs:   _effectiveHeaders,
  requestTimeoutMs:   _request,
} as const;

export const WATCHDOG_CONFIG = {
  intervalMs:       readWatchdogMs("WATCHDOG_INTERVAL_MS",        60_000,  WATCHDOG_INTERVAL_MAX),
  stuckThresholdMs: readWatchdogMs("WATCHDOG_STUCK_THRESHOLD_MS", 240_000, WATCHDOG_THRESHOLD_MAX),
} as const;

export const POOL_CONFIG = {
  max:              readPoolInt("PG_POOL_MAX",              20,     1,    PG_POOL_MAX_UPPER),
  idleTimeoutMs:    readPoolInt("PG_POOL_IDLE_TIMEOUT_MS", 30_000, 1000, PG_POOL_IDLE_UPPER),
} as const;

// ─── SSE socket-timeout helper ────────────────────────────────────────────────

/**
 * Task #1735 — Exempt a long-lived SSE stream from Node.js per-request timeout.
 *
 * `httpServer.requestTimeout` (currently 600 s) applies to every HTTP request,
 * including SSE streams that are intentionally kept open for the duration of a
 * multi-phase AI run (which can exceed 10 minutes).  Calling
 * `req.socket?.setTimeout(0)` disables the per-socket read timeout for *this
 * specific connection only*, leaving the global requestTimeout intact for all
 * normal non-streaming routes.
 *
 * IMPORTANT: This MUST be called immediately after `res.flushHeaders()` on
 * every SSE-emitting route.  The `: keep-alive` comment ping (every 30 s) is
 * still needed for proxy-layer idle timeouts and should remain in place — this
 * helper only addresses Node's own per-request kill.
 *
 * @param req  The Express / Node IncomingMessage for the SSE route.
 */
export function exemptStreamFromRequestTimeout(req: { socket?: { setTimeout?: (ms: number) => void } | null }): void {
  req.socket?.setTimeout?.(0);
}
