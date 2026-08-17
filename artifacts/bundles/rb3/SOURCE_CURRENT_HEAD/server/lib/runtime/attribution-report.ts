// ═══════════════════════════════════════════════════════════════════════════
// Task #1026 — Runtime Attribution Audit aggregate report (diagnostic-only).
//
// Pure aggregation utilities used by the admin endpoint. No side effects,
// no DB writes, no behavioral coupling. Safe to call any time, even when
// `RUNTIME_ATTRIBUTION_ENABLED` is OFF (the input array will simply be
// empty).
// ═══════════════════════════════════════════════════════════════════════════

import type { RuntimeAttributionRecord } from "@shared/schema";

interface PerPhaseRow {
  phaseId: string;
  durationMs: number;
  retries: number;
  continuations: number;
  validatorFailures: number;
  lockWaitMs: number;
  retryReasons?: string[];
  failingValidators?: string[];
  continuationReasons?: string[];
}

interface PhaseReuseStats {
  hits?: unknown;
  misses?: unknown;
  invalidationReasons?: Record<string, unknown>;
}

interface SynthesisCorrectionStats {
  hits?: unknown;
  misses?: unknown;
  hitRate?: unknown;
}

interface StateWritesStats {
  totalMs?: unknown;
  perWriter?: Record<string, { count?: unknown; totalMs?: unknown } | undefined>;
}

interface CacheStatsShape {
  phaseReuse?: PhaseReuseStats;
  synthesisCorrection?: SynthesisCorrectionStats;
  stateWrites?: StateWritesStats;
}

function asNumber(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function asPerPhaseRows(v: unknown): PerPhaseRow[] {
  if (!Array.isArray(v)) return [];
  // Each element is structurally a `PerPhaseRow` because the recorder
  // is the only writer; cast through `unknown` rather than `any` so we
  // don't silence type errors elsewhere.
  return v as unknown as PerPhaseRow[];
}

function asCacheStatsShape(v: unknown): CacheStatsShape {
  if (v && typeof v === "object") return v as CacheStatsShape;
  return {};
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

export interface AttributionAggregate {
  tierMix: Record<string, number>;
  highTierJustifiedRate: number | null;
  highTierCount: number;
  highTierJustifiedCount: number;
  highTierNotJustifiedCount: number;
  highTierNotJustifiedRate: number | null;
  unjustifiedHighRationales: Record<string, number>;
  totals: {
    durationP50Ms: number;
    durationP95Ms: number;
    avgRetries: number;
    avgContinuations: number;
    avgValidatorFailures: number;
    avgLockWaitMs: number;
  };
  perPhase: Array<{
    phaseId: string;
    sampleSize: number;
    durationP50Ms: number;
    durationP95Ms: number;
    avgRetries: number;
    avgContinuations: number;
    avgValidatorFailures: number;
    avgLockWaitMs: number;
    topRetryReasons: Array<[string, number]>;
    topFailingValidators: Array<[string, number]>;
  }>;
  phaseReuseCache: {
    totalHits: number;
    totalMisses: number;
    hitRate: number | null;
    topInvalidationReasons: Array<[string, number]>;
  };
  synthesisCorrectionCache: {
    avgHitRate: number | null;
    samples: number;
  };
  // Per-session state-write waits (serialized DB writes against the
  // sessions row). Distinct from `totals.avgLockWaitMs`, which captures
  // the concurrency-throttle queue.
  sessionStateWrites: {
    totalMs: number;
    avgMsPerRun: number;
    topWriters: Array<[string, { count: number; totalMs: number }]>;
  };
}

export function aggregateAttributionRecords(
  records: RuntimeAttributionRecord[],
): AttributionAggregate {
  const tierMix: Record<string, number> = {};
  let highCount = 0;
  let justifiedHighCount = 0;
  const unjustifiedRationales: Record<string, number> = {};
  const totalDurations: number[] = [];
  let totalRetries = 0;
  let totalContinuations = 0;
  let totalValidatorFailures = 0;
  let totalLockWait = 0;
  const perPhaseAcc = new Map<string, {
    durations: number[];
    retries: number;
    continuations: number;
    validatorFailures: number;
    lockWait: number;
    sample: number;
    retryReasons: Map<string, number>;
    failingValidators: Map<string, number>;
  }>();
  let cacheHits = 0;
  let cacheMisses = 0;
  const cacheInvalidationReasons = new Map<string, number>();
  const synthHitRates: number[] = [];
  let stateWriteTotalMs = 0;
  const stateWriteByWriter = new Map<string, { count: number; totalMs: number }>();

  for (const r of records) {
    tierMix[r.governorTier] = (tierMix[r.governorTier] ?? 0) + 1;
    if (r.governorTier === "HIGH") {
      highCount++;
      if (r.justifiedHigh === true) {
        justifiedHighCount++;
      } else {
        const rationale = r.justifiedHighRationale ?? "unknown";
        unjustifiedRationales[rationale] = (unjustifiedRationales[rationale] ?? 0) + 1;
      }
    }
    totalDurations.push(r.totalDurationMs);
    totalRetries += r.totalRetries;
    totalContinuations += r.totalContinuations;
    totalValidatorFailures += r.totalValidatorFailures;
    totalLockWait += r.totalLockWaitMs;

    const perPhase = asPerPhaseRows(r.perPhase);
    for (const p of perPhase) {
      let acc = perPhaseAcc.get(p.phaseId);
      if (!acc) {
        acc = {
          durations: [],
          retries: 0,
          continuations: 0,
          validatorFailures: 0,
          lockWait: 0,
          sample: 0,
          retryReasons: new Map(),
          failingValidators: new Map(),
        };
        perPhaseAcc.set(p.phaseId, acc);
      }
      acc.durations.push(p.durationMs);
      acc.retries += p.retries;
      acc.continuations += p.continuations;
      acc.validatorFailures += p.validatorFailures;
      acc.lockWait += p.lockWaitMs;
      acc.sample++;
      for (const reason of p.retryReasons ?? []) {
        acc.retryReasons.set(reason, (acc.retryReasons.get(reason) ?? 0) + 1);
      }
      for (const v of p.failingValidators ?? []) {
        acc.failingValidators.set(v, (acc.failingValidators.get(v) ?? 0) + 1);
      }
    }

    const cs = asCacheStatsShape(r.cacheStats);
    const pr = cs.phaseReuse ?? {};
    cacheHits += asNumber(pr.hits);
    cacheMisses += asNumber(pr.misses);
    const inv = pr.invalidationReasons ?? {};
    for (const [k, v] of Object.entries(inv)) {
      cacheInvalidationReasons.set(k, (cacheInvalidationReasons.get(k) ?? 0) + asNumber(v));
    }
    const sc = cs.synthesisCorrection;
    if (sc && typeof sc.hitRate === "number"
        && (asNumber(sc.hits) + asNumber(sc.misses)) > 0) {
      synthHitRates.push(sc.hitRate);
    }
    const sw = cs.stateWrites;
    if (sw) {
      stateWriteTotalMs += asNumber(sw.totalMs);
      const pw = sw.perWriter ?? {};
      for (const [name, slot] of Object.entries(pw)) {
        if (!slot) continue;
        const cur = stateWriteByWriter.get(name) ?? { count: 0, totalMs: 0 };
        cur.count += asNumber(slot.count);
        cur.totalMs += asNumber(slot.totalMs);
        stateWriteByWriter.set(name, cur);
      }
    }
  }

  const sortedDurations = [...totalDurations].sort((a, b) => a - b);
  const n = records.length || 1;
  const sortReasonMap = (m: Map<string, number>): Array<[string, number]> =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);

  return {
    tierMix,
    highTierJustifiedRate: highCount === 0 ? null : justifiedHighCount / highCount,
    highTierCount: highCount,
    highTierJustifiedCount: justifiedHighCount,
    highTierNotJustifiedCount: highCount - justifiedHighCount,
    highTierNotJustifiedRate: highCount === 0 ? null : (highCount - justifiedHighCount) / highCount,
    unjustifiedHighRationales: unjustifiedRationales,
    totals: {
      durationP50Ms: percentile(sortedDurations, 50),
      durationP95Ms: percentile(sortedDurations, 95),
      avgRetries: totalRetries / n,
      avgContinuations: totalContinuations / n,
      avgValidatorFailures: totalValidatorFailures / n,
      avgLockWaitMs: totalLockWait / n,
    },
    perPhase: [...perPhaseAcc.entries()]
      .map(([phaseId, acc]) => {
        const sortedD = [...acc.durations].sort((a, b) => a - b);
        return {
          phaseId,
          sampleSize: acc.sample,
          durationP50Ms: percentile(sortedD, 50),
          durationP95Ms: percentile(sortedD, 95),
          avgRetries: acc.retries / Math.max(1, acc.sample),
          avgContinuations: acc.continuations / Math.max(1, acc.sample),
          avgValidatorFailures: acc.validatorFailures / Math.max(1, acc.sample),
          avgLockWaitMs: acc.lockWait / Math.max(1, acc.sample),
          topRetryReasons: sortReasonMap(acc.retryReasons),
          topFailingValidators: sortReasonMap(acc.failingValidators),
        };
      })
      .sort((a, b) => b.durationP95Ms - a.durationP95Ms),
    phaseReuseCache: {
      totalHits: cacheHits,
      totalMisses: cacheMisses,
      hitRate: (cacheHits + cacheMisses) === 0 ? null : cacheHits / (cacheHits + cacheMisses),
      topInvalidationReasons: sortReasonMap(cacheInvalidationReasons),
    },
    synthesisCorrectionCache: {
      avgHitRate: synthHitRates.length === 0
        ? null
        : synthHitRates.reduce((s, x) => s + x, 0) / synthHitRates.length,
      samples: synthHitRates.length,
    },
    sessionStateWrites: {
      totalMs: stateWriteTotalMs,
      avgMsPerRun: stateWriteTotalMs / n,
      topWriters: [...stateWriteByWriter.entries()]
        .sort((a, b) => b[1].totalMs - a[1].totalMs)
        .slice(0, 10),
    },
  };
}
