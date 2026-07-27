import { storage } from "../../storage";
import type { AdaptiveMemoryEntry, InsertAdaptiveMemoryEntry, OutcomeFeedback } from "@shared/schema";
import { processPsychHypotheses, assemblePsychHypothesisContext } from "./psych-hypothesis-engine";
import type { PsychDomainFamily } from "@shared/schema";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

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

    // PSYCH LEGACY EXCLUSION: never inject psych-derived recurring_structure
    // entries from adaptive_memory_entries. Those entries remain in the table
    // for continuity but are excluded from injection so they don't become
    // unvalidated premises in future sessions.
    const nonPsychEntries = allEntries.filter(e => !isPsychRecurringStructure(e));

    // NOTE: do NOT early-return here when allEntries is empty. Users who have
    // psych hypotheses but no adaptive memory entries must still reach the
    // hypothesis injection block below. The hasAnyContent gate at the end of
    // the function handles the truly-empty case.


    const scored = nonPsychEntries
      .filter(e => e.decayScore >= PRUNE_THRESHOLD)
      .sort((a, b) => {
        const scoreA = a.impactWeight * a.confidenceScore * a.decayScore * Math.log2(a.recurrenceCount + 1);
        const scoreB = b.impactWeight * b.confidenceScore * b.decayScore * Math.log2(b.recurrenceCount + 1);
        return scoreB - scoreA;
      })
      .slice(0, MAX_RETRIEVAL_COUNT);

    const contextLines: string[] = [
      "HISTORICAL SIGNALS (from prior validated runs - read-only context, do not override logic or skip protocol steps):",
      "",
    ];

    let hasAnyContent = false;

    if (scored.length > 0) {
      hasAnyContent = true;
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
    }

    // Inject psych hypotheses for registered-account sessions.
    try {
      const userSession = await storage.getUserSessionById(userSessionId);
      const accountId = userSession?.accountId ?? null;
      if (accountId !== null) {
        const hypotheses = await storage.getPsychHypothesesForAccount(accountId);
        if (hypotheses.length > 0) {
          // At retrieval time (before session execution) we have no established
          // current-session domain context. We intentionally pass an empty domain
          // list so that:
          //  1. contradicted hypotheses are excluded by the explicit-relevance gate
          //     (they require sessionDomainFamilies to contain their domain)
          //  2. domain relevance is 0.4 uniformly for all non-contradicted hypotheses,
          //     making ordering purely confidence × recency — which is discriminative
          //     without falsely inflating cross-domain contradicted patterns.
          const hypothesisBlock = assemblePsychHypothesisContext(
            hypotheses,
            [],
            new Date(),
          );
          if (hypothesisBlock) {
            contextLines.push("");
            contextLines.push(hypothesisBlock);
            hasAnyContent = true;
          }
        }
      }
    } catch (hypErr) {
      console.error(`[adaptive-memory] Hypothesis injection failed for userSessionId ${userSessionId}:`, hypErr);
    }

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
        hasAnyContent = true;
      }
    } catch (outcomeErr) {
      console.error(`[adaptive-memory] Failed to retrieve outcome data for userSessionId ${userSessionId}:`, outcomeErr);
    }

    if (!hasAnyContent) return emptyResult;

    const totalInfluence = scored.length > 0
      ? scored.reduce((sum, e) => {
          return sum + e.impactWeight * e.confidenceScore * e.decayScore;
        }, 0) / scored.length
      : 0;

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
      return session.adaptiveIntelligence as unknown as Record<string, unknown>;
    }
  } catch (e) { console.warn("[adaptive-memory] Failed to read adaptive intelligence:", e); }
  return {};
}

/**
 * Determine whether an adaptive_memory_entries row is a legacy psych-derived
 * recurring_structure entry. These rows remain in the table for continuity but
 * must never be injected into future sessions — the psych_hypotheses table is
 * the authoritative psych memory path.
 *
 * Detection heuristic: patternType === 'recurring_structure' AND description
 * contains the canonical psych phase route marker phrase. This avoids
 * classifying non-psych recurring_structure entries (which may legitimately
 * describe multi-phase general runs) as psych entries.
 */
function isPsychRecurringStructure(entry: AdaptiveMemoryEntry): boolean {
  if (entry.patternType !== "recurring_structure") return false;
  // Psych route markers — ALL psych phases (psych_1 through psych_7) are covered
  // because inference phases include psych_4 through psych_7.  Checking
  // id.startsWith("psych_") via a simple regex is more robust than maintaining
  // a static allowlist that could miss future psych phases.
  const text = `${entry.description ?? ""} ${entry.triggeringConditions ?? ""}`.toLowerCase();
  return /\bpsych_\d+\b/.test(text);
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

    // Determine if this is a psych route session.
    const phaseRoute: string[] = Array.isArray(session.phaseRoute) ? session.phaseRoute : [];
    const isPsychRoute = phaseRoute.some(id => id.startsWith("psych_"));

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

    // Psych hypothesis post-finalization processing — fire-and-forget.
    // MUST be initiated HERE, before the passedPhases write guard, so that
    // hypothesis processing always runs for psych sessions regardless of whether
    // the write guard throws (which it does — see below). The throw is caught
    // by the outer try/catch and returns 0, but the promise has already been
    // dispatched and runs independently.
    if (isPsychRoute) {
      const accountId = session.accountId ?? null;
      processPsychHypotheses(sessionId, accountId).catch(err => {
        console.error(`[adaptive-memory] Psych hypothesis processing failed for session ${sessionId}:`, err);
        storage.createAuditLog({
          sessionId,
          action: "psych_hypothesis_processing_error",
          details: {
            accountId,
            error: err instanceof Error ? err.message : String(err),
            stage: "processPsychHypotheses_callsite",
          },
        }).catch(() => {});
      });
    }

    const passedPhases = auditLogs.filter(l => l.action === "phase_passed");
    if (passedPhases.length >= 5) {
      // PSYCH WRITE GUARD: psych-route sessions must NEVER write recurring_structure
      // entries into adaptive_memory_entries. The psych_hypotheses table is the only
      // durable storage path for psych inferences. Any attempt to write here would
      // recreate the flat assertion feedback loop this model was built to eliminate.
      // Throws — the outer catch returns 0 cleanly. The fire-and-forget above
      // is already dispatched and runs independently.
      if (isPsychRoute) {
        throw new Error(
          `[adaptive-memory] PSYCH_WRITE_GUARD violated: psych-route session ${sessionId} attempted to write a recurring_structure entry. ` +
          `All psych inferences must flow through processPsychHypotheses → psych_hypotheses table only.`,
        );
      }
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
