// Task #907 — In-flight request coalescing.
//
// Combine transport, not truth. When two identical provider requests are
// concurrently in flight, the second (and any subsequent) caller joins
// the same in-flight Promise instead of launching a duplicate upstream
// call. All waiters receive the same resolved value or — critically —
// the same rejection. Coalescing must NEVER mask a failure.
//
// Coalescing applies only while the original is in flight. Once it
// settles (success or failure), the entry is removed from the map and
// the next identical call starts fresh. Cache reuse across settled
// calls is owned by the phase-reuse cache (Task #906), not by this
// module.
//
// Kill switch: `BENCH_DISABLE_COALESCING=1` (canonical bench flag) or
// `COALESCING_DISABLED=1` (operator runtime override). Either disables
// the coalescing layer entirely — every call launches independently.
// See benchmarks/CONTRACT.md.

import { benchKillSwitches, featureFlags } from "../feature-flags";
import type { ModelCallResult } from "./openai";
import type { ProviderRequestFingerprint } from "./request-fingerprint";
import { resolveCoalescerEvictionMs } from "./keepalive-transport";

/**
 * Zombie watchdog timeout. If an originator promise never settles (hung
 * provider call that bypasses the phase-level timeout), this forces eviction
 * of the in-flight entry so subsequent callers are not stuck waiting forever.
 * Task #2219 — derived from the ordered timeout hierarchy (phase budget ceiling
 * + coalescer margin = 360 s at the 180 s provider-call default) so it always
 * sits ABOVE the real phase-budget ceiling (300 s). The previous standalone
 * 200 s ("20 s above PHASE_CALL_TIMEOUT_MS = 180 s") assumed a 180 s phase
 * ceiling and could force-evict a phase that was legitimately still running.
 */
const COALESCER_ZOMBIE_TIMEOUT_MS = resolveCoalescerEvictionMs();

interface InFlightEntry {
  promise: Promise<ModelCallResult>;
  waiters: number;
  fingerprint: ProviderRequestFingerprint;
  startedAt: number;
  watchdog: ReturnType<typeof setTimeout>;
}

const inFlight = new Map<string, InFlightEntry>();

export interface CoalescerMetrics {
  /** Total provider calls invoked through the coalescer. */
  totalCalls: number;
  /** Calls that started a fresh upstream execution (cache miss). */
  originatorCalls: number;
  /** Calls that joined an already-in-flight execution (duplicates prevented). */
  coalescedWaiters: number;
  /** Number of in-flight executions that produced ≥1 waiter. */
  coalescedExecutions: number;
  /** Maximum waiter count ever observed for a single in-flight execution. */
  maxWaitersForOneExecution: number;
  /** Calls that bypassed coalescing because the kill switch was active. */
  killSwitchBypassed: number;
  /** Calls that bypassed coalescing because no fingerprint was supplied. */
  unfingerprintedBypassed: number;
  /**
   * Task #2231 (R5) — calls that bypassed coalescing because no session
   * scope was supplied while realWorkReearnV1 is active. Fail-closed:
   * a call whose session identity is unknown must never join (or seed)
   * a shared in-flight execution, or one session's result could be
   * served to another.
   */
  unscopedBypassed: number;
}

const metrics: CoalescerMetrics = {
  totalCalls: 0,
  originatorCalls: 0,
  coalescedWaiters: 0,
  coalescedExecutions: 0,
  maxWaitersForOneExecution: 0,
  killSwitchBypassed: 0,
  unfingerprintedBypassed: 0,
  unscopedBypassed: 0,
};

export function getCoalescerMetrics(): CoalescerMetrics {
  return { ...metrics };
}

export function resetCoalescerMetrics(): void {
  metrics.totalCalls = 0;
  metrics.originatorCalls = 0;
  metrics.coalescedWaiters = 0;
  metrics.coalescedExecutions = 0;
  metrics.maxWaitersForOneExecution = 0;
  metrics.killSwitchBypassed = 0;
  metrics.unfingerprintedBypassed = 0;
  metrics.unscopedBypassed = 0;
}

export function getInFlightCount(): number {
  return inFlight.size;
}

// Task #907 — per-call structured telemetry. Emitted as a single
// `console.log` JSON line so existing log-collection pipelines (and
// the bench harness's strict-equality diff, which already strips
// telemetry lines) can scrape it without coupling to a specific
// telemetry sink. Disabled by default to keep test logs clean; enable
// with `PROVIDER_COALESCER_LOG=1` for benchmark / observability runs.
function shouldEmitTelemetry(): boolean {
  const raw = process.env.PROVIDER_COALESCER_LOG;
  return !!raw && /^(1|true|on|yes)$/i.test(raw.trim());
}

function emitCallTelemetry(record: {
  fingerprintHash: string;
  coalesced: boolean;
  coalescedWaiterCount: number;
  latencyMs: number;
  provider: string;
  model: string;
  phaseId?: string;
  subcallType?: string;
  attempt: number;
  ok: boolean;
}): void {
  if (!shouldEmitTelemetry()) return;
  try {
    console.log(JSON.stringify({ tag: "provider_coalescer_call", ...record }));
  } catch (err: unknown) {
    console.warn('[COALESCER] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    /* logging must never throw */
  }
}

/**
 * Test-only: clear any in-flight entries. Production code MUST NEVER
 * call this — settled entries already self-evict; manual eviction can
 * decouple a waiter from its originator.
 */
export function __resetInFlightForTests(): void {
  inFlight.clear();
}

function isCoalescingDisabled(): boolean {
  // kill-switch: BENCH_DISABLE_COALESCING — see benchmarks/CONTRACT.md
  if (benchKillSwitches.coalescingDisabled) return true;
  const raw = process.env.COALESCING_DISABLED;
  if (raw && /^(1|true|on|yes)$/i.test(raw.trim())) return true;
  return false;
}

export interface CoalesceOutcome {
  result: ModelCallResult;
  /** Whether this call joined an existing in-flight execution. */
  coalesced: boolean;
  /** Total waiter count (excluding the originator) at resolution time. */
  coalescedWaiterCount: number;
  /** Stable fingerprint hash, surfaced for observability. */
  fingerprintHash: string;
}

/**
 * Run `executor` under in-flight coalescing keyed by `fingerprint.hash`,
 * scoped to `sessionScope`.
 *
 * If a prior in-flight execution exists for the same fingerprint within
 * the same session scope, this call joins it as a waiter and resolves
 * with the same result (or fails with the same error). Otherwise, this
 * call becomes the originator and runs `executor` exactly once.
 *
 * Task #2231 (R5) — no cross-session reuse. When `realWorkReearnV1` is
 * active, the in-flight key includes the caller's session scope, so
 * byte-identical concurrent requests from two DIFFERENT sessions never
 * share an upstream execution. Calls with no session identity
 * (`sessionScope` null/undefined) fail closed: they bypass coalescing
 * entirely rather than pooling into a shared anonymous bucket. Kill
 * switch `REAL_WORK_REEARN_V1=0` restores the legacy process-global
 * fingerprint-only key.
 *
 * The originator's promise is removed from the in-flight map as soon as
 * it settles, so coalescing never spans across logically distinct calls
 * that merely happened to share a fingerprint at different points in
 * time.
 */
export async function coalesceInFlight(
  fingerprint: ProviderRequestFingerprint | null,
  executor: () => Promise<ModelCallResult>,
  sessionScope?: number | string | null,
): Promise<CoalesceOutcome> {
  metrics.totalCalls++;

  if (!fingerprint) {
    metrics.unfingerprintedBypassed++;
    metrics.originatorCalls++;
    const result = await executor();
    return { result, coalesced: false, coalescedWaiterCount: 0, fingerprintHash: "" };
  }

  if (isCoalescingDisabled()) {
    metrics.killSwitchBypassed++;
    metrics.originatorCalls++;
    const result = await executor();
    return {
      result,
      coalesced: false,
      coalescedWaiterCount: 0,
      fingerprintHash: fingerprint.hash,
    };
  }

  const sessionScoping = featureFlags.realWorkReearnV1;
  if (sessionScoping && (sessionScope === null || sessionScope === undefined)) {
    // Task #2231 (R5) fail-closed: unknown session identity must never
    // join or seed a shared in-flight execution.
    metrics.unscopedBypassed++;
    metrics.originatorCalls++;
    const result = await executor();
    return {
      result,
      coalesced: false,
      coalescedWaiterCount: 0,
      fingerprintHash: fingerprint.hash,
    };
  }

  const key = sessionScoping
    ? `s:${String(sessionScope)}|${fingerprint.hash}`
    : fingerprint.hash;
  const existing = inFlight.get(key);
  if (existing) {
    existing.waiters++;
    metrics.coalescedWaiters++;
    if (existing.waiters === 1) metrics.coalescedExecutions++;
    if (existing.waiters > metrics.maxWaitersForOneExecution) {
      metrics.maxWaitersForOneExecution = existing.waiters;
    }
    const waiterStarted = Date.now();
    let ok = false;
    try {
      // Waiter receives the SAME outcome — success or failure — as the
      // originator. We deliberately do not catch and reclassify: failure
      // transparency is a non-negotiable contract requirement.
      const result = await existing.promise;
      ok = true;
      emitCallTelemetry({
        fingerprintHash: key,
        coalesced: true,
        coalescedWaiterCount: existing.waiters,
        latencyMs: Date.now() - waiterStarted,
        provider: fingerprint.provider_key,
        model: fingerprint.model_key,
        phaseId: fingerprint.phase_id,
        subcallType: fingerprint.subcall_type,
        attempt: fingerprint.attempt,
        ok,
      });
      return {
        result,
        coalesced: true,
        coalescedWaiterCount: existing.waiters,
        fingerprintHash: key,
      };
    } catch (err) {
      emitCallTelemetry({
        fingerprintHash: key,
        coalesced: true,
        coalescedWaiterCount: existing.waiters,
        latencyMs: Date.now() - waiterStarted,
        provider: fingerprint.provider_key,
        model: fingerprint.model_key,
        phaseId: fingerprint.phase_id,
        subcallType: fingerprint.subcall_type,
        attempt: fingerprint.attempt,
        ok: false,
      });
      throw err;
    }
  }

  metrics.originatorCalls++;
  const promise = executor();
  // Watchdog: force-evict the entry if the executor never settles. Resolves
  // before the entry is fully constructed; safe because it only fires if the
  // `promise.finally` below never runs (i.e. the promise is permanently hung).
  const watchdog = setTimeout(() => {
    if (inFlight.get(key) === entry) {
      inFlight.delete(key);
      console.warn(`[COALESCER] Zombie eviction: in-flight key …${key.slice(-8)} hung for ${COALESCER_ZOMBIE_TIMEOUT_MS}ms and was force-evicted`);
    }
  }, COALESCER_ZOMBIE_TIMEOUT_MS);
  const entry: InFlightEntry = {
    promise,
    waiters: 0,
    fingerprint,
    startedAt: Date.now(),
    watchdog,
  };
  inFlight.set(key, entry);
  // Always evict on settle so future calls do not join a stale execution.
  // Cancel the watchdog first — normal settlement needs no force-eviction.
  promise.finally(() => {
    clearTimeout(entry.watchdog);
    if (inFlight.get(key) === entry) inFlight.delete(key);
  }).catch((err: unknown) => console.warn('[COALESCER] non-fatal operation failed:', err instanceof Error ? err.message : String(err)));

  try {
    const result = await promise;
    emitCallTelemetry({
      fingerprintHash: key,
      coalesced: false,
      coalescedWaiterCount: entry.waiters,
      latencyMs: Date.now() - entry.startedAt,
      provider: fingerprint.provider_key,
      model: fingerprint.model_key,
      phaseId: fingerprint.phase_id,
      subcallType: fingerprint.subcall_type,
      attempt: fingerprint.attempt,
      ok: true,
    });
    return { result, coalesced: false, coalescedWaiterCount: entry.waiters, fingerprintHash: key };
  } catch (err) {
    emitCallTelemetry({
      fingerprintHash: key,
      coalesced: false,
      coalescedWaiterCount: entry.waiters,
      latencyMs: Date.now() - entry.startedAt,
      provider: fingerprint.provider_key,
      model: fingerprint.model_key,
      phaseId: fingerprint.phase_id,
      subcallType: fingerprint.subcall_type,
      attempt: fingerprint.attempt,
      ok: false,
    });
    // Rethrow the originator's error verbatim — same classification flows
    // to every waiter (they await the same `promise`).
    throw err;
  }
}
