// Task #907 / #950 — provider transport optimizations.
//
// Goal: eliminate repeated TLS handshake / TCP setup overhead by reusing
// HTTP connections across provider calls, with explicit, documented,
// tunable pool parameters instead of relying on undici defaults.
//
// Design (Task #950):
//
//   * We install ONE `undici.Agent` as the global dispatcher. Node's
//     built-in `fetch` (and any provider module that issues a raw
//     `fetch()` call) routes through this dispatcher automatically, so
//     callers do not need to thread it explicitly.
//
//   * The agent maintains a per-origin `Pool` of keep-alive connections.
//     Pool size, idle timeout, and per-request timeouts are all set
//     here from documented constants (overridable by env). This is the
//     **only** place those values live — see `KeepAlivePoolConfig`.
//
//   * Metrics: we wrap the `factory` so we keep a registry of every
//     Pool the agent creates. `getKeepAlivePoolMetrics()` then aggregates
//     `pool.stats` across origins (connected, free, pending, queued,
//     running, size) so admin telemetry and the bench harness can
//     observe socket pressure directly.
//
//   * Kill switch: `PROVIDER_KEEPALIVE_DISABLED=1` bypasses BOTH the
//     custom dispatcher install AND the `keepalive: true` flag on raw
//     fetch calls — falling back fully to Node's defaults. This is the
//     emergency disable; it must produce no behavioural difference
//     beyond losing the perf benefit.
//
// Public surface (used by other modules):
//   * `sharedFetchInit()`         — RequestInit fragment for raw-fetch providers
//   * `isKeepAliveEnabled()`      — boolean status
//   * `getKeepAlivePoolConfig()`  — the resolved tunables (for admin readout)
//   * `getKeepAlivePoolMetrics()` — live aggregate socket counts
//
// No prompt content changes; no semantics changes. The dispatcher is a
// pure transport-layer optimization.

import { Agent, Pool, setGlobalDispatcher } from "undici";

export interface KeepAlivePoolConfig {
  /** Max concurrent connections per origin. */
  connections: number;
  /** Idle keep-alive timeout (ms) before a socket is closed. */
  keepAliveTimeoutMs: number;
  /** Hard upper bound for keep-alive (ms); server hints cannot exceed this. */
  keepAliveMaxTimeoutMs: number;
  /** Max time (ms) to wait for response headers. */
  headersTimeoutMs: number;
  /** Max time (ms) to wait for the response body to finish. LLM calls can be slow. */
  bodyTimeoutMs: number;
  /** HTTP/1.1 pipelining factor. 1 = no pipelining, the safe default for LLM APIs. */
  pipelining: number;
}

export interface KeepAlivePoolMetrics {
  /** Number of distinct origins (host:port) the agent has connected to. */
  origins: number;
  /** Connections currently established and assigned to a request. */
  connected: number;
  /** Idle, kept-alive connections available for reuse. */
  free: number;
  /** Requests dispatched but not yet sent (waiting on a free socket). */
  pending: number;
  /** Requests queued in the pool (over connection limit). */
  queued: number;
  /** Requests currently in flight. */
  running: number;
  /** Total socket count (connected + free + connecting). */
  size: number;
}

// Documented defaults. These are tuned for fan-out workloads against a
// small number of LLM origins (openai, anthropic, gemini): high
// per-origin connection ceiling so one slow request does not block
// others, generous keep-alive so bursts amortize TLS, and a long body
// timeout because LLM completions legitimately take tens of seconds.
const DEFAULT_CONFIG: KeepAlivePoolConfig = {
  connections: 64,
  keepAliveTimeoutMs: 60_000,
  keepAliveMaxTimeoutMs: 600_000,
  headersTimeoutMs: 30_000,
  bodyTimeoutMs: 300_000,
  pipelining: 1,
};

function readEnvBool(name: string, defaultValue: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw === "") return defaultValue;
  return /^(1|true|on|yes)$/i.test(raw.trim());
}

function readEnvInt(name: string, defaultValue: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw === "") return defaultValue;
  const n = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(n) || n <= 0) return defaultValue;
  return n;
}

function resolveConfig(): KeepAlivePoolConfig {
  return {
    connections: readEnvInt("PROVIDER_KEEPALIVE_CONNECTIONS", DEFAULT_CONFIG.connections),
    keepAliveTimeoutMs: readEnvInt("PROVIDER_KEEPALIVE_TIMEOUT_MS", DEFAULT_CONFIG.keepAliveTimeoutMs),
    keepAliveMaxTimeoutMs: readEnvInt("PROVIDER_KEEPALIVE_MAX_TIMEOUT_MS", DEFAULT_CONFIG.keepAliveMaxTimeoutMs),
    headersTimeoutMs: readEnvInt("PROVIDER_KEEPALIVE_HEADERS_TIMEOUT_MS", DEFAULT_CONFIG.headersTimeoutMs),
    bodyTimeoutMs: readEnvInt("PROVIDER_KEEPALIVE_BODY_TIMEOUT_MS", DEFAULT_CONFIG.bodyTimeoutMs),
    pipelining: readEnvInt("PROVIDER_KEEPALIVE_PIPELINING", DEFAULT_CONFIG.pipelining),
  };
}

let _initialized = false;
let _sharedKeepAlive = true;
let _config: KeepAlivePoolConfig = DEFAULT_CONFIG;
const _pools = new Map<string, Pool>();
let _agent: Agent | null = null;

function originKey(origin: unknown): string {
  if (typeof origin === "string") return origin;
  if (origin instanceof URL) return origin.origin;
  return String(origin);
}

/**
 * Initialise transport-level optimizations exactly once. Idempotent —
 * safe to invoke from each provider module's top-level scope.
 *
 * When the kill switch is OFF (the default) this installs an explicit
 * `undici.Agent` as the global dispatcher with the documented pool
 * settings. When ON, the agent is not installed and Node's default
 * dispatcher remains in use.
 */
export function initKeepAliveTransport(): void {
  if (_initialized) return;
  _initialized = true;
  _sharedKeepAlive = !readEnvBool("PROVIDER_KEEPALIVE_DISABLED", false);
  if (!_sharedKeepAlive) return;

  _config = resolveConfig();

  try {
    _agent = new Agent({
      connections: _config.connections,
      keepAliveTimeout: _config.keepAliveTimeoutMs,
      keepAliveMaxTimeout: _config.keepAliveMaxTimeoutMs,
      headersTimeout: _config.headersTimeoutMs,
      bodyTimeout: _config.bodyTimeoutMs,
      pipelining: _config.pipelining,
      factory: (origin, opts) => {
        const pool = new Pool(origin as string | URL, opts);
        _pools.set(originKey(origin), pool);
        return pool;
      },
    });
    setGlobalDispatcher(_agent);
  } catch (err: unknown) {
    console.warn('[KEEPALIVE-TRANSPORT] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    // Defensive: if undici Agent construction or dispatcher install fails
    // (e.g. test env resource constraints, mocked undici, or parallel
    // worker thread contention), fall back to defaults rather than
    // crashing the module load. Without this guard, an unhandled throw
    // from new Agent() propagates through the module-level
    // initKeepAliveTransport() call and corrupts the CJS export object,
    // causing resolveProviderCallTimeoutMs and other exports to appear as
    // undefined in subsequent imports (Task #1543 full-suite flake).
    _agent = null;
    _sharedKeepAlive = false;
  }
}

/**
 * Test-only reset hook. Resets singleton state so a subsequent
 * `initKeepAliveTransport()` call re-reads env vars. Never call from
 * production code.
 */
export function __resetKeepAliveTransportForTests(): void {
  _initialized = false;
  _sharedKeepAlive = true;
  _config = DEFAULT_CONFIG;
  _agent = null;
  _pools.clear();
}

initKeepAliveTransport();

/**
 * Returns the canonical `RequestInit` extension used by every raw-fetch
 * provider module. Centralised so the keep-alive contract has exactly
 * one source of truth.
 */
export function sharedFetchInit(): { keepalive?: boolean } {
  return _sharedKeepAlive ? { keepalive: true } : {};
}

export function isKeepAliveEnabled(): boolean {
  return _sharedKeepAlive;
}

/** Returns the resolved pool tunables in effect for this process. */
export function getKeepAlivePoolConfig(): KeepAlivePoolConfig {
  return { ..._config };
}

/**
 * Resolves the per-LLM-call wall-clock timeout used by all three provider
 * modules (OpenAI, Anthropic, Gemini).
 *
 * Priority:
 *   1. `PROVIDER_CALL_TIMEOUT_MS` env var (positive integer, milliseconds)
 *   2. Hard-coded default: 180 000 ms (3 minutes)
 *
 * The value is read fresh on every call so runtime env changes take effect
 * without a restart. Provider modules cache the result per-call via a local
 * `const` inside their function scope.
 *
 * Task #1543 — extracted from the OpenAI provider's `CALL_TIMEOUT_MS = 300_000`
 * and extended to Anthropic and Gemini so a single env var controls all three.
 */
export function resolveProviderCallTimeoutMs(): number {
  return readEnvInt("PROVIDER_CALL_TIMEOUT_MS", 180_000);
}

/**
 * Aggregate socket / queue stats across all per-origin pools managed by
 * the explicit dispatcher. Returns zeros when the kill switch is on
 * (no dispatcher installed → nothing to measure here).
 */
export function getKeepAlivePoolMetrics(): KeepAlivePoolMetrics {
  const m: KeepAlivePoolMetrics = {
    origins: 0,
    connected: 0,
    free: 0,
    pending: 0,
    queued: 0,
    running: 0,
    size: 0,
  };
  if (!_sharedKeepAlive || !_agent) return m;
  for (const pool of _pools.values()) {
    const s = pool.stats;
    if (!s) continue;
    m.origins += 1;
    m.connected += s.connected ?? 0;
    m.free += s.free ?? 0;
    m.pending += s.pending ?? 0;
    m.queued += s.queued ?? 0;
    m.running += s.running ?? 0;
    m.size += s.size ?? 0;
  }
  return m;
}
