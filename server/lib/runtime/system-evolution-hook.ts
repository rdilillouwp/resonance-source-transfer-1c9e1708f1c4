/**
 * Task #651–#654: System Evolution Layer — Integration Hook
 *
 * Subscribes to the snapshotEvents bus and runs all four evolution systems
 * in the correct sequence after [TERMINAL-SNAPSHOT-CREATED]:
 *   1. Benchmark Auto-Harvest (#651)
 *   2. Anomaly Clustering (#652)
 *   3. Replay Capture (#654)
 *   (Diff is available on-demand via admin endpoint — #653)
 *
 * Registration: call registerSystemEvolutionHook() once at server startup.
 * All four systems run asynchronously and never block delivery.
 */

import { snapshotEvents } from "./snapshot-events";
import { runBenchmarkHarvest } from "./benchmark-harvester";
import { runAnomalyClusterUpdate } from "./anomaly-clustering";
import { captureSessionReplayData } from "./session-replay-engine";
import { storage } from "../../storage";

let _registered = false;

export function registerSystemEvolutionHook(): void {
  if (_registered) return;
  _registered = true;

  snapshotEvents.onCreated(async (event) => {
    const { sessionId, snapshot } = event;

    (async () => {
      try {
        const session = await storage.getSession(sessionId).catch(() => null);
        const routeType = (session?.routeProfile as string | null) ?? null;

        const auditLogs = await storage.getAuditLogs(sessionId).catch(() => []);
        const inputLog = auditLogs.find(l => l.action === "session_input");
        const input = inputLog?.prompt || "";

        const ai = (session?.adaptiveIntelligence as Record<string, unknown>) ?? {};
        const deliveredPayload = ai.deliveredPayloadSnapshot as Record<string, unknown> | undefined;
        // Task #1255 §5 — V2-first read. Benchmark harvest uses the canonical
        // V2 body when present; the V1 chain remains as legacy_session_fallback.
        const v2Envelope = ai.terminalOutcome as { finalAnswer?: string | null } | undefined;
        const finalPublicAnswer =
          (v2Envelope?.finalAnswer as string) ||
          (deliveredPayload?.synthesizedOutput as string) ||
          (deliveredPayload?.publicDecisionOutput as string) ||
          (session?.synthesizedOutput as string) ||
          (ai.finalPublicAnswer as string) ||
          (ai.publicDecisionOutput as string) ||
          "";

        await runBenchmarkHarvest(sessionId, snapshot, routeType, input, finalPublicAnswer);
        await runAnomalyClusterUpdate(sessionId, snapshot, routeType);
        await captureSessionReplayData(sessionId, snapshot, input, routeType);
      } catch (err) {
        console.error(`[SYSTEM-EVOLUTION-HOOK] Session ${sessionId}: pipeline error —`, err instanceof Error ? err.message : String(err));
      }
    })().catch(err => {
      console.error(`[SYSTEM-EVOLUTION-HOOK] Session ${sessionId}: fatal pipeline error —`, err instanceof Error ? err.message : String(err));
    });
  });
}
