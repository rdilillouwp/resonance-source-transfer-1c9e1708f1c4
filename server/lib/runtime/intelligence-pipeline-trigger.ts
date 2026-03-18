import { storage } from "../../storage";
import { assembleOutputBundle } from "./output-bundle-assembler";
import { runEmergenceDetection } from "./emergence-detector";
import { runCrossRunPatternDetection } from "./cross-run-pattern-engine";
import { postRunPatternExtraction } from "./resonance-pattern-registry";
import { emitBehavioralEventsForSession } from "./behavioral-event-emitter";

export async function runPostSessionIntelligencePipelines(sessionId: number): Promise<void> {
  try {
    await assembleOutputBundle(sessionId);
  } catch (err: any) {
    try {
      await storage.createAuditLog({ sessionId, action: "bundle_assembly_failed", details: { error: err?.message ?? String(err) } });
    } catch { }
  }

  emitBehavioralEventsForSession(sessionId).catch(async (err: any) => {
    try {
      await storage.createAuditLog({ sessionId, action: "behavioral_event_emission_failed", details: { error: err?.message ?? String(err) } });
    } catch { }
  });

  runEmergenceDetection(sessionId).catch(async (err: any) => {
    try {
      await storage.createAuditLog({ sessionId: null, action: "emergence_detection_failed", details: { sessionId, error: err?.message ?? String(err) } });
    } catch { }
  });

  const attemptCrossRunScan = async (attempt: number = 0) => {
    const maxAttempts = 8;
    const delayMs = Math.min(5000 * Math.pow(1.5, attempt), 30000);
    try {
      const sess = await storage.getSession(sessionId);
      if (sess && sess.status === "completed") {
        const bundle = await storage.getOutputBundleBySession(sessionId);
        if (!bundle && attempt < maxAttempts) {
          setTimeout(() => attemptCrossRunScan(attempt + 1), delayMs);
          return;
        }
        await runCrossRunPatternDetection(sessionId);
        postRunPatternExtraction(sessionId).catch(async (err: any) => {
          try {
            await storage.createAuditLog({ sessionId, action: "resonance_pattern_extraction_failed", details: { error: err?.message ?? String(err) } });
          } catch { }
        });
      } else if (attempt < maxAttempts) {
        setTimeout(() => attemptCrossRunScan(attempt + 1), delayMs);
      } else {
        await storage.createAuditLog({ sessionId, action: "cross_run_pattern_detection_skipped", details: { reason: "Session not completed after max retries", attempts: maxAttempts } });
      }
    } catch (err: any) {
      try {
        await storage.createAuditLog({ sessionId, action: "cross_run_pattern_detection_failed", details: { error: err?.message ?? String(err), attempt } });
      } catch { }
    }
  };
  setTimeout(() => attemptCrossRunScan(0), 3000);
}

export async function runBackfillForSession(sessionId: number): Promise<{ emergence: boolean; crossRun: boolean; resonance: boolean; behavioral: boolean; errors: string[] }> {
  const errors: string[] = [];
  let emergence = false, crossRun = false, resonance = false, behavioral = false;

  try {
    await assembleOutputBundle(sessionId);
  } catch {
  }

  try {
    await emitBehavioralEventsForSession(sessionId);
    behavioral = true;
  } catch (err: any) {
    errors.push(`behavioral: ${err?.message || String(err)}`);
  }

  try {
    await runEmergenceDetection(sessionId);
    emergence = true;
  } catch (err: any) {
    errors.push(`emergence: ${err?.message || String(err)}`);
  }

  try {
    await runCrossRunPatternDetection(sessionId);
    crossRun = true;
  } catch (err: any) {
    errors.push(`crossRun: ${err?.message || String(err)}`);
  }

  try {
    await postRunPatternExtraction(sessionId);
    resonance = true;
  } catch (err: any) {
    errors.push(`resonance: ${err?.message || String(err)}`);
  }

  return { emergence, crossRun, resonance, behavioral, errors };
}
