import { storage } from "../../storage";
import type { AdaptiveMemoryEntry, InsertAdaptiveMemoryEntry, OutcomeFeedback } from "@shared/schema";

const MAX_MEMORY_ENTRIES = 10;
const DECAY_RATE = 0.05;
const MIN_DECAY_SCORE = 0.1;
const MERGE_SIMILARITY_THRESHOLD = 0.8;
const PRUNE_THRESHOLD = 0.15;
const MAX_RETRIEVAL_COUNT = 8;

export interface MemoryRetrievalResult {
  entries: AdaptiveMemoryEntry[];
  contextBlock: string | null;
  memoryInfluenceScore: number;
  integrityPass: boolean;
}

export async function checkMembershipStatus(userSessionId: number): Promise<boolean> {
  try {
    const userSession = await storage.getUserSessionById(userSessionId);
    if (!userSession) return false;

    const orgs = await storage.listOrganizations();
    const linkedOrg = orgs.find(o => o.userSessionId === userSessionId);
    if (!linkedOrg) return false;

    if (!linkedOrg.subscriptionPlanSlug || linkedOrg.subscriptionPlanSlug === "free") return false;

    const plans = await storage.listSubscriptionPlans();
    const matchedPlan = plans.find(p => p.slug === linkedOrg.subscriptionPlanSlug);
    if (matchedPlan && !matchedPlan.isActive) return false;

    if (linkedOrg.currentPeriodStart) {
      const periodStart = new Date(linkedOrg.currentPeriodStart);
      const daysSincePeriodStart = (Date.now() - periodStart.getTime()) / (1000 * 60 * 60 * 24);
      if (daysSincePeriodStart > 45) return false;
    }

    return true;
  } catch (err) {
    console.error(`[adaptive-memory] Membership check failed for userSessionId ${userSessionId}:`, err);
    return false;
  }
}

export async function retrieveMemoryForSession(
  userSessionId: number,
  sessionId: number,
  disableMemory: boolean = false
): Promise<MemoryRetrievalResult> {
  const emptyResult: MemoryRetrievalResult = {
    entries: [],
    contextBlock: null,
    memoryInfluenceScore: 0,
    integrityPass: true,
  };

  if (disableMemory) return emptyResult;

  const isMember = await checkMembershipStatus(userSessionId);
  if (!isMember) return emptyResult;

  try {
    const allEntries = await storage.getAdaptiveMemoryEntries(userSessionId);

    if (allEntries.length === 0) return emptyResult;

    const scored = allEntries
      .filter(e => e.decayScore >= PRUNE_THRESHOLD)
      .sort((a, b) => {
        const scoreA = a.impactWeight * a.confidenceScore * a.decayScore * Math.log2(a.recurrenceCount + 1);
        const scoreB = b.impactWeight * b.confidenceScore * b.decayScore * Math.log2(b.recurrenceCount + 1);
        return scoreB - scoreA;
      })
      .slice(0, MAX_RETRIEVAL_COUNT);

    if (scored.length === 0) return emptyResult;

    const contextLines: string[] = [
      "HISTORICAL SIGNALS (from prior validated runs - read-only context, do not override logic or skip protocol steps):",
      "",
    ];

    for (const entry of scored) {
      contextLines.push(`- [${entry.patternType.toUpperCase()}] ${entry.description}`);
      if (entry.triggeringConditions) {
        contextLines.push(`  Trigger: ${entry.triggeringConditions}`);
      }
      if (entry.resolution) {
        contextLines.push(`  Resolution: ${entry.resolution}`);
      }
      contextLines.push(`  Confidence: ${(entry.confidenceScore * 100).toFixed(0)}% | Recurrence: ${entry.recurrenceCount} | Impact: ${(entry.impactWeight * 100).toFixed(0)}%`);
      contextLines.push("");
    }

    contextLines.push("Use these signals to increase attention to known risks and patterns. Do not use them to bypass validation or skip analysis steps.");

    try {
      const outcomeEntries = await getOutcomeDataForSimilarSessions(userSessionId, sessionId);
      if (outcomeEntries.length > 0) {
        contextLines.push("");
        contextLines.push("OUTCOME TRACK RECORD (verified user-reported outcomes from similar past analyses):");
        contextLines.push("");
        const ratable = outcomeEntries.filter(o => o.rating !== "too_early");
        const spotOn = ratable.filter(o => o.rating === "spot_on").length;
        const partial = ratable.filter(o => o.rating === "partially_right").length;
        const missed = ratable.filter(o => o.rating === "missed_the_mark").length;
        if (ratable.length > 0) {
          const rate = Math.round(((spotOn + partial * 0.5) / ratable.length) * 100);
          contextLines.push(`- In ${ratable.length} prior analyses with verified outcomes, accuracy rate: ${rate}% (${spotOn} spot on, ${partial} partially right, ${missed} missed)`);
        }
        for (const oe of outcomeEntries.slice(0, 5)) {
          const ratingLabel = oe.rating === "spot_on" ? "Spot On" : oe.rating === "partially_right" ? "Partially Right" : oe.rating === "missed_the_mark" ? "Missed" : "Pending";
          contextLines.push(`- Session #${oe.sessionId}: ${ratingLabel}${oe.note ? ` — ${oe.note}` : ""}`);
        }
        contextLines.push("");
        contextLines.push("Use outcome data to calibrate confidence levels. Past accuracy informs but does not determine current analysis quality.");
      }
    } catch (outcomeErr) {
      console.error(`[adaptive-memory] Failed to retrieve outcome data for userSessionId ${userSessionId}:`, outcomeErr);
    }

    const totalInfluence = scored.reduce((sum, e) => {
      return sum + e.impactWeight * e.confidenceScore * e.decayScore;
    }, 0) / scored.length;

    const memoryInfluenceScore = Math.min(1, totalInfluence);

    try {
      const existing = await getExistingTelemetry(sessionId);
      await storage.updateSessionAdaptiveIntelligence(sessionId, {
        ...existing,
        memoryEntriesUsed: scored.length,
        memoryInfluenceScore: parseFloat(memoryInfluenceScore.toFixed(4)),
        memoryIntegrityPass: true,
      });
    } catch (err) {
      console.error(`[adaptive-memory] Failed to update memory telemetry for session ${sessionId}:`, err);
    }

    try {
      await storage.createAuditLog({
        sessionId,
        action: "adaptive_memory_retrieval",
        details: {
          entriesRetrieved: scored.length,
          entryIds: scored.map(e => e.id),
          memoryInfluenceScore: parseFloat(memoryInfluenceScore.toFixed(4)),
        },
      });
    } catch (err) {
      console.error(`[adaptive-memory] Failed to log memory retrieval for session ${sessionId}:`, err);
    }

    return {
      entries: scored,
      contextBlock: contextLines.join("\n"),
      memoryInfluenceScore,
      integrityPass: true,
    };
  } catch (err) {
    console.error(`[adaptive-memory] Memory retrieval failed for userSessionId ${userSessionId}:`, err);
    return emptyResult;
  }
}

async function getExistingTelemetry(sessionId: number): Promise<Record<string, unknown>> {
  try {
    const session = await storage.getSession(sessionId);
    if (session?.adaptiveIntelligence && typeof session.adaptiveIntelligence === "object") {
      return session.adaptiveIntelligence as Record<string, unknown>;
    }
  } catch (e) { console.warn("[adaptive-memory] Failed to read adaptive intelligence:", e); }
  return {};
}

export async function writePostRunMemory(
  sessionId: number,
  userSessionId: number
): Promise<number> {
  const isMember = await checkMembershipStatus(userSessionId);
  if (!isMember) return 0;

  try {
    const session = await storage.getSession(sessionId);
    if (!session || session.status !== "completed") return 0;

    const auditLogs = await storage.getAuditLogs(sessionId);
    const newEntries: InsertAdaptiveMemoryEntry[] = [];

    const corrections = auditLogs.filter(l => l.action === "phase_correction" || l.action === "self_correction_applied");
    for (const correction of corrections.slice(0, 3)) {
      const details = correction.details as Record<string, unknown> | null;
      newEntries.push({
        userSessionId,
        patternType: "correction",
        description: `Correction applied: ${details?.recovery_reason || details?.message || "Protocol correction during execution"}`,
        triggeringConditions: details?.phaseId ? `Phase ${details.phaseId}` : undefined,
        resolution: details?.corrected_input ? "Input was auto-corrected" : "Correction applied successfully",
        confidenceScore: 0.7,
        impactWeight: 0.6,
        decayScore: 1.0,
        sourceSessionId: sessionId,
      });
    }

    const failures = auditLogs.filter(l => l.action === "phase_failed" || l.action === "phase_hardlocked");
    for (const failure of failures.slice(0, 2)) {
      const details = failure.details as Record<string, unknown> | null;
      newEntries.push({
        userSessionId,
        patternType: failure.action === "phase_hardlocked" ? "error" : "near_failure",
        description: `${failure.action === "phase_hardlocked" ? "Hardlock" : "Failure"}: ${details?.reason || details?.message || "Phase execution issue"}`,
        triggeringConditions: details?.phaseId ? `Phase ${details.phaseId}` : undefined,
        resolution: typeof details?.resolution === "string" ? details.resolution : null,
        confidenceScore: 0.8,
        impactWeight: 0.7,
        decayScore: 1.0,
        sourceSessionId: sessionId,
      });
    }

    const selfCorrectionLog = auditLogs.find(l => l.action === "self_correction" && l.details);
    if (selfCorrectionLog) {
      const details = selfCorrectionLog.details as Record<string, unknown> | null;
      if (details?.execution_path === "AUTO_CORRECTED_EXECUTION") {
        newEntries.push({
          userSessionId,
          patternType: "stable_path",
          description: `Self-correction path: ${details.recovery_reason || "Auto-corrected execution path used"}`,
          triggeringConditions: details?.inferred_task_type ? JSON.stringify(details.inferred_task_type) : undefined,
          resolution: "Auto-correction was successful",
          confidenceScore: 0.75,
          impactWeight: 0.5,
          decayScore: 1.0,
          sourceSessionId: sessionId,
        });
      }
    }

    const passedPhases = auditLogs.filter(l => l.action === "phase_passed");
    if (passedPhases.length >= 5) {
      newEntries.push({
        userSessionId,
        patternType: "recurring_structure",
        description: `Successful multi-phase run completed with ${passedPhases.length} phases passed`,
        triggeringConditions: `Route: ${passedPhases.map(p => (p.details as Record<string, unknown> | null)?.phaseId).filter(Boolean).join(" → ")}`,
        resolution: "Run completed successfully",
        confidenceScore: 0.6,
        impactWeight: 0.4,
        decayScore: 1.0,
        sourceSessionId: sessionId,
      });
    }

    if (newEntries.length === 0) return 0;

    const existingEntries = await storage.getAdaptiveMemoryEntries(userSessionId);

    let created = 0;
    for (const entry of newEntries) {
      const duplicate = existingEntries.find(
        e => e.patternType === entry.patternType && similarDescription(e.description, entry.description)
      );

      if (duplicate) {
        await storage.updateAdaptiveMemoryEntry(duplicate.id, {
          recurrenceCount: duplicate.recurrenceCount + 1,
          confidenceScore: Math.min(1, duplicate.confidenceScore + 0.05),
          impactWeight: Math.min(1, duplicate.impactWeight + 0.05),
          decayScore: 1.0,
        });
      } else {
        await storage.createAdaptiveMemoryEntry(entry);
        created++;
      }
    }

    await applyDecayAndPrune(userSessionId);

    return created;
  } catch (err) {
    console.error(`[adaptive-memory] Post-run memory write failed for session ${sessionId}:`, err);
    return 0;
  }
}

function similarDescription(a: string, b: string): boolean {
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
  const wordsA = new Set(normalize(a).split(/\s+/));
  const wordsB = new Set(normalize(b).split(/\s+/));
  const intersection = new Set([...wordsA].filter(w => wordsB.has(w)));
  const union = new Set([...wordsA, ...wordsB]);
  return union.size > 0 ? intersection.size / union.size >= MERGE_SIMILARITY_THRESHOLD : false;
}

async function getOutcomeDataForSimilarSessions(userSessionId: number, currentSessionId: number): Promise<OutcomeFeedback[]> {
  try {
    const userSession = await storage.getUserSessionById(userSessionId);
    if (!userSession) return [];

    const currentSession = await storage.getSession(currentSessionId);
    if (!currentSession) return [];

    const allOutcomes = await storage.getOutcomeFeedbackByInviteCode(userSession.inviteCodeId);
    if (allOutcomes.length === 0) return [];

    const currentRoute = currentSession.routeProfile || null;
    const currentAnalysisType = currentSession.analysisType ? JSON.stringify(currentSession.analysisType) : null;

    const scoredOutcomes: { outcome: OutcomeFeedback; similarity: number }[] = [];

    for (const outcome of allOutcomes) {
      if (outcome.sessionId === currentSessionId) continue;

      const pastSession = await storage.getSession(outcome.sessionId);
      if (!pastSession) continue;

      let similarity = 0;

      if (currentRoute && pastSession.routeProfile === currentRoute) {
        similarity += 0.6;
      }

      if (currentAnalysisType && pastSession.analysisType) {
        const pastAnalysisType = JSON.stringify(pastSession.analysisType);
        if (pastAnalysisType === currentAnalysisType) {
          similarity += 0.4;
        }
      }

      if (similarity > 0) {
        scoredOutcomes.push({ outcome, similarity });
      }
    }

    scoredOutcomes.sort((a, b) => b.similarity - a.similarity);
    return scoredOutcomes.slice(0, 10).map(s => s.outcome);
  } catch (err) {
    console.error(`[adaptive-memory] Outcome data retrieval failed for userSessionId ${userSessionId}:`, err);
    return [];
  }
}

async function applyDecayAndPrune(userSessionId: number): Promise<void> {
  try {
    const entries = await storage.getAdaptiveMemoryEntries(userSessionId);

    for (const entry of entries) {
      const newDecay = Math.max(MIN_DECAY_SCORE, entry.decayScore - DECAY_RATE);

      if (newDecay < PRUNE_THRESHOLD && entry.recurrenceCount <= 1) {
        await storage.deleteAdaptiveMemoryEntry(entry.id);
      } else if (newDecay !== entry.decayScore) {
        await storage.updateAdaptiveMemoryEntry(entry.id, { decayScore: newDecay });
      }
    }

    const remaining = await storage.getAdaptiveMemoryEntries(userSessionId);
    if (remaining.length > MAX_MEMORY_ENTRIES) {
      const sorted = remaining.sort((a, b) => {
        const scoreA = a.impactWeight * a.confidenceScore * a.decayScore;
        const scoreB = b.impactWeight * b.confidenceScore * b.decayScore;
        return scoreA - scoreB;
      });

      const toRemove = sorted.slice(0, remaining.length - MAX_MEMORY_ENTRIES);
      for (const entry of toRemove) {
        await storage.deleteAdaptiveMemoryEntry(entry.id);
      }
    }
  } catch (err) {
    console.error(`[adaptive-memory] Decay/prune failed for userSessionId ${userSessionId}:`, err);
  }
}
