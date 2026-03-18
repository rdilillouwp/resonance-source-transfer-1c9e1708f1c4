import { storage } from "../../storage";
import type { InsertBehavioralEvent } from "@shared/schema";

export async function emitBehavioralEventsForSession(sessionId: number): Promise<void> {
  const session = await storage.getSession(sessionId);
  if (!session || session.status !== "completed") return;

  const existing = await storage.getBehavioralEventsBySession(sessionId);
  if (existing.length > 0) return;

  const phaseExecutions = await storage.getPhaseExecutions(sessionId);
  const auditLogs = await storage.getAuditLogs(sessionId);
  const symbolExtractions = await storage.getSymbolExtractionsBySession(sessionId);

  const events: InsertBehavioralEvent[] = [];

  const passedPhases = phaseExecutions.filter(p => p.status === "passed");
  const totalPhases = phaseExecutions.length;
  const engagementRate = totalPhases > 0 ? passedPhases.length / totalPhases : 0;
  events.push({
    sessionId,
    signalType: "phase_completion_rate",
    signalValue: String(Math.round(engagementRate * 10000) / 10000),
    elementId: "session_overview",
    metadata: { passedCount: passedPhases.length, totalCount: totalPhases },
  });

  const totalRetries = phaseExecutions.reduce((sum, p) => sum + (p.retries ?? 0), 0);
  if (totalRetries > 0) {
    events.push({
      sessionId,
      signalType: "retry_frequency",
      signalValue: String(totalRetries),
      elementId: "retry_tracker",
      metadata: { phases: phaseExecutions.filter(p => (p.retries ?? 0) > 0).map(p => ({ phaseId: p.phaseId, retries: p.retries })) },
    });
  }

  if (symbolExtractions.length > 0) {
    const allSymbols = symbolExtractions.flatMap(s => s.symbols);
    const uniqueSymbols = [...new Set(allSymbols)];
    events.push({
      sessionId,
      signalType: "symbolic_density",
      signalValue: String(uniqueSymbols.length),
      elementId: "symbol_tracker",
      metadata: { extractionCount: symbolExtractions.length, uniqueSymbols: uniqueSymbols.slice(0, 20) },
    });
  }

  for (const pe of phaseExecutions) {
    if (pe.status === "passed") {
      events.push({
        sessionId,
        signalType: "phase_passed",
        signalValue: String(pe.retries ?? 0),
        elementId: pe.phaseId,
        metadata: { retries: pe.retries, status: pe.status },
      });
    } else if (pe.status === "failed" || pe.status === "hardlocked") {
      events.push({
        sessionId,
        signalType: pe.status === "hardlocked" ? "phase_hardlocked" : "phase_failed",
        signalValue: String(pe.retries ?? 0),
        elementId: pe.phaseId,
        metadata: { retries: pe.retries, status: pe.status },
      });
    }
  }

  const securityViolations = auditLogs.filter(l => l.action === "security_violation");
  if (securityViolations.length > 0) {
    events.push({
      sessionId,
      signalType: "security_violation_count",
      signalValue: String(securityViolations.length),
      elementId: "security_monitor",
      metadata: { count: securityViolations.length },
    });
  }

  const routeProfile = session.routeProfile || "unknown";
  events.push({
    sessionId,
    signalType: "route_profile",
    signalValue: String(passedPhases.length),
    elementId: routeProfile,
    metadata: { routeProfile, phaseDepth: passedPhases.length },
  });

  if (events.length > 0) {
    await storage.createBehavioralEvents(events);
  }
}
