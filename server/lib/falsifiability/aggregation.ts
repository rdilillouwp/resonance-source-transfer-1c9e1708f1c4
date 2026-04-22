// Task #966 — Internal accuracy ledger aggregation surface.
//
// Honesty contract:
//   - Always reports raw counts AND rates so callers can see the sample
//     size. Tiny sample sizes must NOT be presented as authoritative —
//     callers (admins, future tooling) decide policy from the raw counts.
//   - Rates are rounded to 4 decimal places; when total is zero, rates
//     are reported as null (not 0) so callers cannot misread "no data" as
//     "0 % held".

import { storage } from "../../storage";

export interface AccuracyLedgerSnapshot {
  totalTracked: number;
  pendingCount: number;
  heldCount: number;
  falsifiedCount: number;
  inconclusiveCount: number;
  /** held / (held + falsified + inconclusive); null when no resolved rows. */
  heldRate: number | null;
  /** falsified / (held + falsified + inconclusive); null when no resolved rows. */
  falsificationRate: number | null;
  /** inconclusive / resolved; null when no resolved rows. */
  inconclusiveRate: number | null;
  /** Number of resolved rows (held + falsified + inconclusive). */
  resolvedCount: number;
  /** Snapshot timestamp (ms since epoch). */
  asOfMs: number;
}

export async function getAccuracyLedgerSnapshot(): Promise<AccuracyLedgerSnapshot> {
  const stats = await storage.aggregateFalsifiabilityStats();
  const resolved = stats.heldCount + stats.falsifiedCount + stats.inconclusiveCount;
  const safeRate = (n: number) => (resolved === 0 ? null : Math.round((n / resolved) * 10000) / 10000);
  return {
    totalTracked: stats.totalTracked,
    pendingCount: stats.pendingCount,
    heldCount: stats.heldCount,
    falsifiedCount: stats.falsifiedCount,
    inconclusiveCount: stats.inconclusiveCount,
    heldRate: safeRate(stats.heldCount),
    falsificationRate: safeRate(stats.falsifiedCount),
    inconclusiveRate: safeRate(stats.inconclusiveCount),
    resolvedCount: resolved,
    asOfMs: Date.now(),
  };
}
