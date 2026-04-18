// ═══════════════════════════════════════════════════════════════════════════
// GOVERNOR HELPER — route-audit-logger (Task #607, consolidated under Task #759)
//
// Pure logging helper. Records per-phase routing trace entries and
// contamination summaries on behalf of the Governor (execution-governor.ts).
// Makes no routing decisions of its own.
// ───────────────────────────────────────────────────────────────────────────
// ROUTE AUDIT LOGGER — Task #607
//
// For every phase execution trace entry, records:
//   routeFamily, phaseCategory, routeCompatibility, selectionReason,
//   suppressionReason, contributionScore
//
// Post-run contamination summary included.
// Exposes classifier metadata in admin trace.
// Emits route_family_low_confidence event when no family clears threshold.
// ═══════════════════════════════════════════════════════════════════════════

import type { RouteFamilyId, RouteFamilyClassification } from "./route-families";
import { ROUTE_FAMILY_CONFIDENCE_THRESHOLD } from "./route-families";

export type RouteCompatibilityStatus = "allowed" | "optional" | "suppressed" | "blocked";

export interface PhaseExecutionTraceEntry {
  phaseId: string;
  phaseCategory: string;
  routeFamily: RouteFamilyId | null;
  routeCompatibility: RouteCompatibilityStatus;
  selectionReason: string;
  suppressionReason: string | null;
  contributionScore: number;
  executedAt: number;
  blocked: boolean;
}

export interface ContaminationSummaryEntry {
  offendingPhaseId: string;
  offendingCategory: string;
  routeFamily: RouteFamilyId;
  detectedAt: number;
  blocked: boolean;
  eventName: "route_contamination_detected";
}

export interface RouteAuditSession {
  sessionId: number;
  routeFamily: RouteFamilyId | null;
  classifierResult: RouteFamilyClassification | null;
  phaseTraceEntries: PhaseExecutionTraceEntry[];
  contaminationSummary: ContaminationSummaryEntry[];
  lowConfidenceEventEmitted: boolean;
  structurallyDegraded: boolean;
}

const _sessionAuditMap = new Map<number, RouteAuditSession>();

export function initRouteAuditSession(
  sessionId: number,
  classifierResult: RouteFamilyClassification | null,
): RouteAuditSession {
  const session: RouteAuditSession = {
    sessionId,
    routeFamily: classifierResult?.routeFamily ?? null,
    classifierResult,
    phaseTraceEntries: [],
    contaminationSummary: [],
    lowConfidenceEventEmitted: false,
    structurallyDegraded: false,
  };

  if (classifierResult && classifierResult.confidenceScore < ROUTE_FAMILY_CONFIDENCE_THRESHOLD) {
    session.lowConfidenceEventEmitted = true;
    console.log(`[ROUTE-AUDIT] route_family_low_confidence: session=${sessionId}, score=${classifierResult.confidenceScore.toFixed(3)}, fallback=${classifierResult.fallbackUsed}, family=${classifierResult.routeFamily}`);
  }

  _sessionAuditMap.set(sessionId, session);
  return session;
}

export function recordPhaseTraceEntry(
  sessionId: number,
  entry: Omit<PhaseExecutionTraceEntry, "executedAt">,
): void {
  const session = _sessionAuditMap.get(sessionId);
  if (!session) return;

  const traceEntry: PhaseExecutionTraceEntry = {
    ...entry,
    executedAt: Date.now(),
  };

  session.phaseTraceEntries.push(traceEntry);

  if (traceEntry.blocked) {
    const contamEntry: ContaminationSummaryEntry = {
      offendingPhaseId: traceEntry.phaseId,
      offendingCategory: traceEntry.phaseCategory,
      routeFamily: (session.routeFamily || "personal_advisory_reflection") as RouteFamilyId,
      detectedAt: traceEntry.executedAt,
      blocked: true,
      eventName: "route_contamination_detected",
    };
    session.contaminationSummary.push(contamEntry);
    session.structurallyDegraded = true;

    console.log(`[ROUTE-AUDIT] route_contamination_detected: session=${sessionId}, phase=${traceEntry.phaseId}, category=${traceEntry.phaseCategory}, routeFamily=${session.routeFamily}`);
  }
}

export function getRouteAuditSession(sessionId: number): RouteAuditSession | null {
  return _sessionAuditMap.get(sessionId) ?? null;
}

export function buildContaminationAuditPayload(sessionId: number): Record<string, unknown> | null {
  const session = _sessionAuditMap.get(sessionId);
  if (!session) return null;

  return {
    sessionId,
    routeFamily: session.routeFamily,
    structurallyDegraded: session.structurallyDegraded,
    contaminationCount: session.contaminationSummary.length,
    contaminationEntries: session.contaminationSummary.map(e => ({
      phaseId: e.offendingPhaseId,
      category: e.offendingCategory,
      blocked: e.blocked,
      event: e.eventName,
    })),
    classifierMetadata: session.classifierResult
      ? {
        routeFamily: session.classifierResult.routeFamily,
        confidenceScore: session.classifierResult.confidenceScore,
        matchedSignals: session.classifierResult.matchedSignals,
        fallbackUsed: session.classifierResult.fallbackUsed,
        classifierVersion: session.classifierResult.classifierVersion,
      }
      : null,
    lowConfidenceEventEmitted: session.lowConfidenceEventEmitted,
    totalPhasesTracked: session.phaseTraceEntries.length,
  };
}

export function clearRouteAuditSession(sessionId: number): void {
  _sessionAuditMap.delete(sessionId);
}

export function buildAdminTraceRouteMetadata(sessionId: number): Record<string, unknown> {
  const session = _sessionAuditMap.get(sessionId);
  if (!session) {
    return { routeFamily: null, classifierMetadata: null, contamination: null };
  }

  return {
    routeFamily: session.routeFamily,
    classifierMetadata: session.classifierResult
      ? {
        matchedSignals: session.classifierResult.matchedSignals,
        confidenceScore: session.classifierResult.confidenceScore,
        fallbackUsed: session.classifierResult.fallbackUsed,
        classifierVersion: session.classifierResult.classifierVersion,
        matchRationale: session.classifierResult.matchRationale,
      }
      : null,
    contamination: {
      detected: session.structurallyDegraded,
      count: session.contaminationSummary.length,
      offendingPhases: session.contaminationSummary.map(e => e.offendingPhaseId),
      offendingCategories: [...new Set(session.contaminationSummary.map(e => e.offendingCategory))],
    },
    lowConfidenceEventEmitted: session.lowConfidenceEventEmitted,
    phaseCount: session.phaseTraceEntries.length,
  };
}
