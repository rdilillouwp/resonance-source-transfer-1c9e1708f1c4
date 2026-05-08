/**
 * Task #651: Benchmark Auto-Harvester
 *
 * Immediately after [TERMINAL-SNAPSHOT-CREATED], checks all four eligibility
 * conditions and inserts a row into auto_benchmark_cases for eligible sessions.
 * Stores the snapshot verbatim — no transformation.
 *
 * Eligibility conditions (all four must pass):
 *   1. benchmarkEligible === true
 *   2. Clean terminalClass: HEALTHY_COMPLETED, COMPLETED_WITH_DEGRADED_PHASES,
 *      COMPLETED_WITH_QUALITY_DEFICIENCY, or DELIVERED_BUT_INCONSISTENT
 *      (FAILED_FINALIZATION and WITHHELD_OR_REJECTED remain excluded)
 *   3. Fewer than 2 structural-inconsistency advisoryWarnings
 *      (a single advisory note on an otherwise clean session is acceptable)
 *   4. isFallbackDelivered === false
 */

import { storage } from "../../storage";
import type { TerminalTruthSnapshot } from "./terminal-truth-snapshot";
import { TerminalClass } from "./terminal-truth-snapshot";

const CLEAN_TERMINAL_CLASSES = new Set<string>([
  TerminalClass.HEALTHY_COMPLETED,
  TerminalClass.COMPLETED_WITH_DEGRADED_PHASES,
  TerminalClass.COMPLETED_WITH_QUALITY_DEFICIENCY,
  // DELIVERED_BUT_INCONSISTENT sessions still produced a usable answer and
  // are valuable benchmark cases — minor structural notes should not exclude
  // clean solo-testing runs from the harvest pool.
  TerminalClass.DELIVERED_BUT_INCONSISTENT,
]);

function hasStructuralInconsistencyWarning(advisoryWarnings: string[]): boolean {
  // Only block when there are multiple structural inconsistency warnings —
  // a single advisory note on an otherwise clean session is acceptable.
  const matches = advisoryWarnings.filter(w =>
    /structural[\s_-]inconsistency/i.test(w) || /inconsistent[\s_-]structure/i.test(w)
  );
  return matches.length >= 2;
}

export async function runBenchmarkHarvest(
  sessionId: number,
  snapshot: TerminalTruthSnapshot,
  routeType: string | null,
  input: string,
  finalOutput: string,
): Promise<void> {
  try {
    if (!snapshot.benchmarkEligible) {
      return;
    }
    if (!CLEAN_TERMINAL_CLASSES.has(snapshot.terminalClass)) {
      return;
    }
    if (hasStructuralInconsistencyWarning(snapshot.advisoryWarnings)) {
      return;
    }
    if (snapshot.isFallbackDelivered) {
      return;
    }

    const existing = await storage.getAutoBenchmarkCaseBySession(sessionId).catch(() => undefined);
    if (existing) {
      return;
    }

    await storage.createAutoBenchmarkCase({
      sessionId,
      input: input.slice(0, 10000),
      finalOutput: finalOutput.slice(0, 50000),
      terminalClass: snapshot.terminalClass,
      benchmarkEligible: true,
      snapshot: snapshot as unknown as Record<string, unknown>,
      routeType: routeType || null,
    });

    console.log(`[BENCHMARK-CASE-CREATED] sessionId=${sessionId} terminalClass=${snapshot.terminalClass} routeType=${routeType ?? "unknown"} snapshotId=${snapshot.snapshotId}`);
  } catch (err) {
    console.error(`[BENCHMARK-HARVESTER] Session ${sessionId}: harvest error —`, err instanceof Error ? err.message : String(err));
  }
}
