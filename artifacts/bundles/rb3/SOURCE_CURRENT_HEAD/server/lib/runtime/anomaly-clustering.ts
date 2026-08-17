/**
 * Task #652: Anomaly Clustering Engine
 *
 * After [TERMINAL-SNAPSHOT-CREATED], computes a deterministic cluster key from
 * terminal snapshot fields and tracks occurrences durably using two tables:
 *
 *   anomaly_cluster_staging  — pre-threshold rows (occurrenceCount 1–2)
 *   anomaly_clusters         — promoted rows (occurrenceCount >= 3)
 *
 * Promotion path:
 *   Occurrence 1 → staging (count=1)
 *   Occurrence 2 → staging (count=2)
 *   Occurrence 3 → delete staging, insert anomaly_clusters with count=3 (promotion)
 *   Occurrence 4+ → increment anomaly_clusters
 *
 * This approach is fully durable across process restarts — no in-memory state.
 * anomaly_clusters never contains rows with occurrenceCount < 3.
 *
 * All successful cluster tracking emits [ANOMALY-CLUSTER-UPDATED] (the canonical log line).
 * Additional phase labels (phase=staging|promoted) provide supplementary detail.
 */

import { createHash } from "crypto";
import { storage } from "../../storage";
import type { TerminalTruthSnapshot } from "./terminal-truth-snapshot";

function computeClusterKey(snapshot: TerminalTruthSnapshot): string {
  const parts = [
    snapshot.terminalClass ?? "null",
    (snapshot.advisoryWarnings ?? []).slice().sort().join("|"),
    snapshot.qualityGateState ?? "null",
    snapshot.integrityState ?? "null",
  ];
  return createHash("sha256").update(parts.join("\x00")).digest("hex").slice(0, 32);
}

export async function runAnomalyClusterUpdate(
  sessionId: number,
  snapshot: TerminalTruthSnapshot,
  routeType: string | null,
): Promise<void> {
  const isAnomalous = snapshot.terminalClass !== "HEALTHY_COMPLETED" ||
    (snapshot.advisoryWarnings?.length ?? 0) > 0 ||
    snapshot.qualityGateState !== "pass" ||
    snapshot.integrityState !== "pass";

  if (!isAnomalous) {
    return;
  }

  const clusterKey = computeClusterKey(snapshot);

  try {
    const existingCluster = await storage.getAnomalyCluster(clusterKey);

    if (existingCluster) {
      const cluster = await storage.upsertAnomalyCluster(clusterKey, sessionId, routeType);
      console.log(`[ANOMALY-CLUSTER-UPDATED] clusterKey=${clusterKey} occurrenceCount=${cluster.occurrenceCount} sessionId=${sessionId} routeType=${routeType} terminalClass=${snapshot.terminalClass} qualityGateState=${snapshot.qualityGateState} integrityState=${snapshot.integrityState} phase=main`);
      return;
    }

    const stagingRow = await storage.getAnomalyClusterStaging(clusterKey);

    if (!stagingRow) {
      const created = await storage.upsertAnomalyClusterStaging(clusterKey, sessionId, routeType);
      console.log(`[ANOMALY-CLUSTER-UPDATED] clusterKey=${clusterKey} occurrenceCount=${created.occurrenceCount} sessionId=${sessionId} routeType=${routeType} terminalClass=${snapshot.terminalClass} qualityGateState=${snapshot.qualityGateState} integrityState=${snapshot.integrityState} phase=staging`);
      return;
    }

    if (stagingRow.occurrenceCount < 2) {
      const updated = await storage.upsertAnomalyClusterStaging(clusterKey, sessionId, routeType);
      console.log(`[ANOMALY-CLUSTER-UPDATED] clusterKey=${clusterKey} occurrenceCount=${updated.occurrenceCount} sessionId=${sessionId} routeType=${routeType} terminalClass=${snapshot.terminalClass} qualityGateState=${snapshot.qualityGateState} integrityState=${snapshot.integrityState} phase=staging`);
      return;
    }

    const promotedAffectedRoutes = [...stagingRow.affectedRoutes];
    if (routeType && !promotedAffectedRoutes.includes(routeType)) {
      promotedAffectedRoutes.push(routeType);
    }
    const promotedSessionIds = [...stagingRow.sampleSessionIds];
    if (!promotedSessionIds.includes(sessionId)) {
      promotedSessionIds.push(sessionId);
    }

    await storage.deleteAnomalyClusterStaging(clusterKey);

    const promoted = await storage.promoteAnomalyClusterFromStaging(
      clusterKey,
      promotedSessionIds,
      promotedAffectedRoutes,
    );

    console.log(`[ANOMALY-CLUSTER-UPDATED] clusterKey=${clusterKey} occurrenceCount=${promoted.occurrenceCount} sessionId=${sessionId} routeType=${routeType} terminalClass=${snapshot.terminalClass} qualityGateState=${snapshot.qualityGateState} integrityState=${snapshot.integrityState} phase=promoted`);
  } catch (err) {
    console.error(`[ANOMALY-CLUSTERING] Error for session ${sessionId}:`, err instanceof Error ? err.message : String(err));
  }
}
