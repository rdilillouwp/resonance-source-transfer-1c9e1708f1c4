/**
 * Task #651: Benchmark Auto-Harvester
 *
 * Immediately after [TERMINAL-SNAPSHOT-CREATED], checks all four eligibility
 * conditions and inserts a row into auto_benchmark_cases for eligible sessions.
 * Stores the snapshot verbatim — no transformation.
 *
 * Eligibility conditions (all four must pass):
 *   1. benchmarkEligible === true
 *   2. Clean terminalClass (not DELIVERED_BUT_INCONSISTENT, FAILED_FINALIZATION, WITHHELD_OR_REJECTED)
 *   3. No structural-inconsistency advisoryWarnings
 *   4. isFallbackDelivered === false
 */

import { storage } from "../../storage";
import type { TerminalTruthSnapshot } from "./terminal-truth-snapshot";
import { TerminalClass } from "./terminal-truth-snapshot";

const CLEAN_TERMINAL_CLASSES = new Set<string>([
  TerminalClass.HEALTHY_COMPLETED,
  TerminalClass.COMPLETED_WITH_DEGRADED_PHASES,
  TerminalClass.COMPLETED_WITH_QUALITY_DEFICIENCY,
]);

function hasStructuralInconsistencyWarning(advisoryWarnings: string[]): boolean {
  return advisoryWarnings.some(w =>
    /structural[\s_-]inconsistency/i.test(w) || /inconsistent[\s_-]structure/i.test(w)
  );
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
