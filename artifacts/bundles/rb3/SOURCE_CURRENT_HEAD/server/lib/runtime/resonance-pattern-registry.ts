import { storage } from "../../storage";
import type { ResonancePattern } from "@shared/schema";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

interface BehaviorSignature {
  hover_time?: string;
  scroll_pause?: string;
  view_duration?: string;
  save_rate?: string;
  share_rate?: string;
  click_through?: string;
  repeat_views?: string;
  abandonment_rate?: string;
}

interface RunRecord {
  sessionId: number;
  symbolStack: string[];
  toneCodes: string[];
  archetypePrediction: string[];
  behavioralSignals: BehaviorSignature;
  engagementScore: number;
  conversionScore: number;
  resonanceRating: number;
}

interface PatternMatch {
  patternId: number;
  symbolCluster: string[];
  toneCluster: string[];
  archetypeCluster: string[];
  behaviorSignature: BehaviorSignature;
  averageResonanceScore: number;
  confidence: number;
  occurrenceCount: number;
  similarity: number;
  predictionAdjustments: PredictionAdjustment[];
}

interface PredictionAdjustment {
  metric: string;
  direction: "increase" | "decrease" | "stable";
  reason: string;
  historicalLevel: string;
}

interface AugmentationBlock {
  matchedPatterns: PatternMatch[];
  predictionSummary: string;
  totalPatternsChecked: number;
  matchTimestamp: string;
}

const SIMILARITY_THRESHOLD = 0.3;
const EMERGENT_OCCURRENCE_THRESHOLD = 5;
const EMERGENT_CONFIDENCE_THRESHOLD = 0.8;

function jaccardOverlap(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 0;
  const setA = new Set(a.map(s => s.toLowerCase()));
  const setB = new Set(b.map(s => s.toLowerCase()));
  let overlap = 0;
  setA.forEach(s => { if (setB.has(s)) overlap++; });
  const union = new Set([...setA, ...setB]).size;
  return union > 0 ? overlap / union : 0;
}

function computePatternSimilarity(
  symbolsA: string[], symbolsB: string[],
  tonesA: string[], tonesB: string[],
  archetypesA: string[], archetypesB: string[]
): number {
  const symbolOverlap = jaccardOverlap(symbolsA, symbolsB);
  const toneOverlap = jaccardOverlap(tonesA, tonesB);
  const archetypeOverlap = jaccardOverlap(archetypesA, archetypesB);
  return (symbolOverlap * 0.5) + (toneOverlap * 0.25) + (archetypeOverlap * 0.25);
}

function classifyBehaviorLevel(value: number, thresholds: { low: number; high: number }): string {
  if (value >= thresholds.high) return "high";
  if (value <= thresholds.low) return "low";
  return "medium";
}

function deriveBehaviorSignature(signals: BehaviorSignature): BehaviorSignature {
  return { ...signals };
}

function derivePredictionAdjustments(historicalBehavior: BehaviorSignature): PredictionAdjustment[] {
  const adjustments: PredictionAdjustment[] = [];

  if (historicalBehavior.hover_time === "high" && historicalBehavior.save_rate === "high") {
    adjustments.push({
      metric: "engagement",
      direction: "increase",
      reason: "Historical pattern shows high hover time + high save rate",
      historicalLevel: "high",
    });
  }

  if (historicalBehavior.abandonment_rate === "high") {
    adjustments.push({
      metric: "conversion",
      direction: "decrease",
      reason: "Historical pattern shows high abandonment rate",
      historicalLevel: "low",
    });
  }

  if (historicalBehavior.click_through === "high" && historicalBehavior.share_rate === "high") {
    adjustments.push({
      metric: "virality",
      direction: "increase",
      reason: "Historical pattern shows high click-through + high share rate",
      historicalLevel: "high",
    });
  }

  if (historicalBehavior.repeat_views === "high") {
    adjustments.push({
      metric: "retention",
      direction: "increase",
      reason: "Historical pattern shows high repeat view rate",
      historicalLevel: "high",
    });
  }

  if (historicalBehavior.view_duration === "low" && historicalBehavior.scroll_pause === "low") {
    adjustments.push({
      metric: "engagement",
      direction: "decrease",
      reason: "Historical pattern shows low view duration + low scroll pause",
      historicalLevel: "low",
    });
  }

  if (adjustments.length === 0) {
    adjustments.push({
      metric: "general",
      direction: "stable",
      reason: "No strong directional signals from historical behavior",
      historicalLevel: "medium",
    });
  }

  return adjustments;
}

export async function extractRunRecord(sessionId: number): Promise<RunRecord | null> {
  try {
    const session = await storage.getSession(sessionId);
    if (!session || session.status !== "completed") return null;

    const bundle = await storage.getOutputBundleBySession(sessionId);
    if (!bundle) return null;

    const bundleData = bundle.bundle as Record<string, any>;
    if (!bundleData) return null;

    const symbolExtractions = await storage.getSymbolExtractionsBySession(sessionId);
    const symbolStack = symbolExtractions.flatMap(se => se.symbols);

    const symInterp = bundleData.symbolicInterpretation;
    const toneCodes: string[] = [];
    if (symInterp) {
      const toneText = [
        symInterp.emotionalProjection || "",
        symInterp.identitySubtext || "",
        symInterp.protestAndDefiance || "",
      ].join(" ").toLowerCase();
      const toneKeywords = ["ironic", "defiant", "nostalgic", "reverent", "satirical", "sincere", "melancholic", "triumphant", "rebellious", "contemplative", "provocative", "tender"];
      for (const kw of toneKeywords) {
        if (toneText.includes(kw)) toneCodes.push(kw);
      }
    }

    const archetypePrediction: string[] = [];
    if (bundleData.identityStatus) {
      const identity = bundleData.identityStatus;
      if (identity.archetype) archetypePrediction.push(identity.archetype);
      if (identity.tier !== undefined) archetypePrediction.push(`tier_${identity.tier}`);
    }

    const phaseExecutions = await storage.getPhaseExecutions(sessionId);
    const totalRetries = phaseExecutions.reduce((sum, p) => sum + (p.retries ?? 0), 0);
    const passedPhases = phaseExecutions.filter(p => p.status === "passed").length;
    const totalPhases = phaseExecutions.length;

    const engagementScore = totalPhases > 0 ? Math.min(1, passedPhases / totalPhases) : 0;
    const conversionScore = totalRetries === 0 && passedPhases >= 15 ? 0.8 : Math.max(0, 0.5 - totalRetries * 0.05);
    const resonanceRating = (engagementScore * 0.6) + (conversionScore * 0.4);

    const behavioralSignals: BehaviorSignature = {
      hover_time: classifyBehaviorLevel(engagementScore, { low: 0.3, high: 0.7 }),
      scroll_pause: classifyBehaviorLevel(passedPhases / 21, { low: 0.3, high: 0.7 }),
      view_duration: classifyBehaviorLevel(engagementScore, { low: 0.3, high: 0.7 }),
      save_rate: classifyBehaviorLevel(conversionScore, { low: 0.3, high: 0.6 }),
      share_rate: classifyBehaviorLevel(conversionScore * 0.8, { low: 0.2, high: 0.5 }),
      click_through: classifyBehaviorLevel(engagementScore * 0.9, { low: 0.3, high: 0.7 }),
      repeat_views: "low",
      abandonment_rate: classifyBehaviorLevel(1 - engagementScore, { low: 0.3, high: 0.7 }),
    };

    return {
      sessionId,
      symbolStack,
      toneCodes,
      archetypePrediction,
      behavioralSignals,
      engagementScore: Math.round(engagementScore * 100) / 100,
      conversionScore: Math.round(conversionScore * 100) / 100,
      resonanceRating: Math.round(resonanceRating * 100) / 100,
    };
  } catch (err) {
    console.error("[RPR] Error extracting run record:", err);
    return null;
  }
}

async function checkEvidenceMemoryGate(sessionId: number): Promise<{
  status: "eligible" | "degraded" | "ineligible";
  eligibleCount: number;
  totalCount: number;
  eligibleSourceClasses: string[];
  confidencePenalty: number;
}> {
  try {
    const items = await storage.getEvidenceItemsBySession(sessionId);
    if (items.length === 0) {
      console.warn(`[RPR] Evidence memory gate: no evidence items for session ${sessionId} — degraded mode (penalty 0.6)`);
      return { status: "degraded", eligibleCount: 0, totalCount: 0, eligibleSourceClasses: [], confidencePenalty: 0.6 };
    }

    const eligibleItems = items.filter(i => i.memoryStatus === "eligible");
    if (eligibleItems.length === 0) {
      console.warn(`[RPR] Evidence memory gate: no eligible items for session ${sessionId} — degraded mode (penalty 0.5)`);
      return { status: "degraded", eligibleCount: 0, totalCount: items.length, eligibleSourceClasses: [], confidencePenalty: 0.5 };
    }

    let classifySourceTypeFn: ((s: string) => { sourceClass: string }) | null = null;
    const eligibleSourceClasses = [...new Set(await Promise.all(eligibleItems.map(async (i) => {
      if (i.sourceClass) return i.sourceClass;
      if (!classifySourceTypeFn) {
        const mod = await import("./executors/phase-9b-executor");
        classifySourceTypeFn = mod.classifySourceType;
      }
      return classifySourceTypeFn!(i.sourceName || i.sourceType).sourceClass;
    })))];
    const hasIndependentStreams = eligibleSourceClasses.length >= 2;
    if (!hasIndependentStreams) {
      console.warn(`[RPR] Evidence memory gate: <2 independent source types for session ${sessionId} — degraded mode (penalty 0.3)`);
      return { status: "degraded", eligibleCount: eligibleItems.length, totalCount: items.length, eligibleSourceClasses, confidencePenalty: 0.3 };
    }

    const conflicts = await storage.getEvidenceConflictsBySession(sessionId);
    const hasUnresolvedConflicts = conflicts.some(c => c.conflictStatus === "unresolved_conflict" || c.conflictStatus === "strong_conflict");
    if (hasUnresolvedConflicts) return { status: "ineligible", eligibleCount: eligibleItems.length, totalCount: items.length, eligibleSourceClasses, confidencePenalty: 1.0 };

    const hasProvenance = eligibleItems.every(i => !!i.sourceName && !!i.sourceType && !!i.evidenceType && !!i.collectionContext && !!i.timestampOrDateRange);
    if (!hasProvenance) {
      console.warn(`[RPR] Evidence memory gate: incomplete provenance for session ${sessionId} — degraded mode (penalty 0.2)`);
      return { status: "degraded", eligibleCount: eligibleItems.length, totalCount: items.length, eligibleSourceClasses, confidencePenalty: 0.2 };
    }

    return { status: "eligible", eligibleCount: eligibleItems.length, totalCount: items.length, eligibleSourceClasses, confidencePenalty: 0 };
  } catch (err) {
    console.error("[RPR] Evidence memory gate error:", err);
    return { status: "degraded", eligibleCount: 0, totalCount: 0, eligibleSourceClasses: [], confidencePenalty: 0.7 };
  }
}

export async function postRunPatternExtraction(sessionId: number): Promise<void> {
  try {
    const record = await extractRunRecord(sessionId);
    if (!record) return;

    const memoryGate = await checkEvidenceMemoryGate(sessionId);

    if (memoryGate.status === "degraded") {
      try {
        const session = await storage.getSession(sessionId);
        const ai = (session?.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          degradedSubsystems: {
            ...(ai.degradedSubsystems as Record<string, unknown> || {}),
            evidenceMemoryGate: {
              degraded: true,
              severity: "functional",
              reason: `Evidence memory gate degraded: penalty=${memoryGate.confidencePenalty}, eligible=${memoryGate.eligibleCount}/${memoryGate.totalCount}`,
              timestamp: Date.now(),
            },
          },
        });
      } catch (trackErr) {
        console.warn(`[RPR] Failed to track evidence memory gate degradation for session ${sessionId}:`, trackErr);
      }
    }

    const allPatterns = await storage.getResonancePatterns();

    let bestMatch: ResonancePattern | null = null;
    let bestSimilarity = 0;

    for (const pattern of allPatterns) {
      const similarity = computePatternSimilarity(
        record.symbolStack, pattern.symbolCluster,
        record.toneCodes, pattern.toneCluster,
        record.archetypePrediction, pattern.archetypeCluster,
      );
      if (similarity > bestSimilarity && similarity >= SIMILARITY_THRESHOLD) {
        bestSimilarity = similarity;
        bestMatch = pattern;
      }
    }

    if (bestMatch) {
      if (memoryGate.status === "ineligible") {
        await storage.createAuditLog({
          sessionId,
          action: "resonance_pattern_memory_blocked",
          details: {
            patternId: bestMatch.id,
            reason: "Evidence credibility gate: memory ineligible  -  unresolved conflicts detected",
            eligibleCount: memoryGate.eligibleCount,
            totalCount: memoryGate.totalCount,
            eligibleSourceClasses: memoryGate.eligibleSourceClasses,
          },
        });
        return;
      }

      const patternMemoryStatus = memoryGate.status === "degraded" ? "degraded" : "eligible";

      const previousValues = {
        occurrenceCount: bestMatch.occurrenceCount,
        averageResonanceScore: bestMatch.averageResonanceScore,
        confidence: bestMatch.confidence,
        sessionIds: bestMatch.sessionIds,
      };

      const newOccurrence = bestMatch.occurrenceCount + 1;
      const oldAvg = parseFloat(bestMatch.averageResonanceScore);
      const newAvg = ((oldAvg * bestMatch.occurrenceCount) + record.resonanceRating) / newOccurrence;
      const confidenceIncrement = (bestSimilarity * 0.1) * (1 - memoryGate.confidencePenalty);
      const newConfidence = Math.min(1, parseFloat(bestMatch.confidence) + confidenceIncrement);
      const newSessionIds = [...bestMatch.sessionIds, sessionId];

      const mergedSymbols = Array.from(new Set([...bestMatch.symbolCluster, ...record.symbolStack])).slice(0, 100);
      const mergedTones = Array.from(new Set([...bestMatch.toneCluster, ...record.toneCodes]));
      const mergedArchetypes = Array.from(new Set([...bestMatch.archetypeCluster, ...record.archetypePrediction]));

      let newStatus = bestMatch.status;
      if (newOccurrence >= EMERGENT_OCCURRENCE_THRESHOLD && newConfidence >= EMERGENT_CONFIDENCE_THRESHOLD) {
        newStatus = "emergent";
      }

      const writeTimeConflicts = await storage.getEvidenceConflictsBySession(sessionId);
      const writeTimeUnresolved = writeTimeConflicts.some(c => c.conflictStatus === "unresolved_conflict" || c.conflictStatus === "strong_conflict");
      if (writeTimeUnresolved) {
        await storage.createAuditLog({
          sessionId,
          action: "resonance_pattern_memory_blocked",
          details: {
            patternId: bestMatch.id,
            reason: "Write-time contradiction survival check failed: unresolved conflicts detected at persistence time",
          },
        });
        return;
      }

      await storage.updateResonancePattern(bestMatch.id, {
        occurrenceCount: newOccurrence,
        averageResonanceScore: String(Math.round(newAvg * 10000) / 10000),
        confidence: String(Math.round(newConfidence * 10000) / 10000),
        sessionIds: newSessionIds,
        symbolCluster: mergedSymbols,
        toneCluster: mergedTones,
        archetypeCluster: mergedArchetypes,
        behaviorSignature: deriveBehaviorSignature(record.behavioralSignals),
        lastSeen: new Date(),
        status: newStatus,
        memoryStatus: patternMemoryStatus,
      });

      const newValues = {
        occurrenceCount: newOccurrence,
        averageResonanceScore: String(Math.round(newAvg * 10000) / 10000),
        confidence: String(Math.round(newConfidence * 10000) / 10000),
        sessionIds: newSessionIds,
        status: newStatus,
      };

      let evidenceProvenance: { memoryStatus: string; evidenceCount: number; eligibleCount: number; sourceTypes: string[]; hasUnresolvedConflicts: boolean; decisionClasses: number[] } | null = null;
      try {
        const evidenceItems = await storage.getEvidenceItemsBySession(sessionId);
        const eligibleItems = evidenceItems.filter(i => i.memoryStatus === "eligible");
        const conflicts = await storage.getEvidenceConflictsBySession(sessionId);
        const hasUnresolvedConflicts = conflicts.some(c => c.conflictStatus === "unresolved_conflict" || c.conflictStatus === "strong_conflict");
        evidenceProvenance = {
          memoryStatus: patternMemoryStatus,
          evidenceCount: evidenceItems.length,
          eligibleCount: eligibleItems.length,
          sourceTypes: [...new Set(eligibleItems.map(i => i.sourceType))],
          hasUnresolvedConflicts,
          decisionClasses: eligibleItems.map(i => i.decisionClass || 0),
        };
      } catch (err) {
        console.error("[RPR] Evidence provenance collection error:", err);
      }

      await storage.createPatternEvolutionLog({
        patternId: bestMatch.id,
        sessionId,
        eventType: newStatus === "emergent" && bestMatch.status !== "emergent" ? "emergent_threshold_reached" : "pattern_reinforced",
        previousValues,
        newValues,
        details: { similarity: bestSimilarity, resonanceRating: record.resonanceRating, evidenceProvenance },
      });

      if (newStatus === "emergent" && bestMatch.status !== "emergent") {
        await storage.createAuditLog({
          sessionId: null,
          action: "emergent_resonance_structure_detected",
          details: {
            patternId: bestMatch.id,
            occurrenceCount: newOccurrence,
            confidence: newConfidence,
            symbolCluster: mergedSymbols.slice(0, 10),
          },
        });
      }

      await storage.createAuditLog({
        sessionId,
        action: "resonance_pattern_reinforced",
        details: {
          patternId: bestMatch.id,
          similarity: bestSimilarity,
          newOccurrence,
          newConfidence,
          newAvg,
        },
      });
    } else {
      if (memoryGate.status === "ineligible") {
        await storage.createAuditLog({
          sessionId,
          action: "resonance_pattern_creation_blocked",
          details: {
          reason: "Evidence credibility gate: memory ineligible  -  unresolved conflicts detected",
            eligibleCount: memoryGate.eligibleCount,
            totalCount: memoryGate.totalCount,
            eligibleSourceClasses: memoryGate.eligibleSourceClasses,
          },
        });
        return;
      }

      const writeTimeConflicts = await storage.getEvidenceConflictsBySession(sessionId);
      const writeTimeUnresolved = writeTimeConflicts.some(c => c.conflictStatus === "unresolved_conflict" || c.conflictStatus === "strong_conflict");
      if (writeTimeUnresolved) {
        await storage.createAuditLog({
          sessionId,
          action: "resonance_pattern_creation_blocked",
          details: {
            reason: "Write-time contradiction survival check failed: unresolved conflicts detected at persistence time",
          },
        });
        return;
      }

      const newPatternConfidence = Math.max(0.05, 0.15 * (1 - memoryGate.confidencePenalty));
      const newPatternMemoryStatus = memoryGate.status === "degraded" ? "degraded" : "eligible";
      const newPattern = await storage.createResonancePattern({
        symbolCluster: record.symbolStack.slice(0, 100),
        toneCluster: record.toneCodes,
        archetypeCluster: record.archetypePrediction,
        behaviorSignature: deriveBehaviorSignature(record.behavioralSignals),
        averageResonanceScore: String(record.resonanceRating),
        confidence: String(newPatternConfidence),
        occurrenceCount: 1,
        status: "active",
        memoryStatus: newPatternMemoryStatus,
        sessionIds: [sessionId],
        firstSeen: new Date(),
        lastSeen: new Date(),
      });

      await storage.createPatternEvolutionLog({
        patternId: newPattern.id,
        sessionId,
        eventType: "pattern_created",
        previousValues: null,
        newValues: {
          symbolCluster: record.symbolStack.slice(0, 10),
          toneCodes: record.toneCodes,
          archetypes: record.archetypePrediction,
          resonanceRating: record.resonanceRating,
        },
        details: { engagementScore: record.engagementScore, conversionScore: record.conversionScore },
      });

      let newPatternProvenance: { memoryStatus: string; evidenceCount: number; eligibleSourceClasses: string[] } | null = null;
      try {
        newPatternProvenance = {
          memoryStatus: newPatternMemoryStatus,
          evidenceCount: memoryGate.totalCount,
          eligibleSourceClasses: memoryGate.eligibleSourceClasses,
        };
      } catch (err) {
        console.error("[RPR] New pattern provenance collection error:", err);
      }

      await storage.createAuditLog({
        sessionId,
        action: "resonance_pattern_created",
        details: {
          patternId: newPattern.id,
          symbolCount: record.symbolStack.length,
          resonanceRating: record.resonanceRating,
          evidenceProvenance: newPatternProvenance,
        },
      });
    }
  } catch (err) {
    console.error("[RPR] Post-run pattern extraction error:", err);
    throw err;
  }
}

export async function preRunPatternMatching(sessionId: number): Promise<AugmentationBlock | null> {
  try {
    const symbolExtractions = await storage.getSymbolExtractionsBySession(sessionId);
    const currentSymbols = symbolExtractions.flatMap(se => se.symbols);
    if (currentSymbols.length === 0) return null;

    const auditLogs = await storage.getAuditLogs(sessionId);
    const currentTones: string[] = [];
    const currentArchetypes: string[] = [];

    for (const log of auditLogs) {
      if (log.action === "phase_passed" && log.output) {
        const lower = log.output.toLowerCase();
        const toneKeywords = ["ironic", "defiant", "nostalgic", "reverent", "satirical", "sincere", "melancholic", "triumphant", "rebellious", "contemplative", "provocative", "tender"];
        for (const kw of toneKeywords) {
          if (lower.includes(kw) && !currentTones.includes(kw)) currentTones.push(kw);
        }
      }
    }

    const allPatterns = await storage.getResonancePatterns({ status: "active" });
    const emergentPatterns = await storage.getEmergentResonanceStructures();
    const searchPatterns = [...allPatterns, ...emergentPatterns.filter(e => !allPatterns.find(a => a.id === e.id))]
      .filter(p => p.memoryStatus === "eligible");

    const matches: PatternMatch[] = [];

    for (const pattern of searchPatterns) {
      const similarity = computePatternSimilarity(
        currentSymbols, pattern.symbolCluster,
        currentTones, pattern.toneCluster,
        currentArchetypes, pattern.archetypeCluster,
      );

      if (similarity >= SIMILARITY_THRESHOLD) {
        const behaviorSig = (pattern.behaviorSignature as BehaviorSignature) || {};
        matches.push({
          patternId: pattern.id,
          symbolCluster: pattern.symbolCluster,
          toneCluster: pattern.toneCluster,
          archetypeCluster: pattern.archetypeCluster,
          behaviorSignature: behaviorSig,
          averageResonanceScore: parseFloat(pattern.averageResonanceScore),
          confidence: parseFloat(pattern.confidence),
          occurrenceCount: pattern.occurrenceCount,
          similarity,
          predictionAdjustments: derivePredictionAdjustments(behaviorSig),
        });
      }
    }

    matches.sort((a, b) => b.similarity - a.similarity);
    const topMatches = matches.slice(0, 5);

    if (topMatches.length === 0) return null;

    const summaryParts: string[] = [];
    for (const m of topMatches) {
      const adjustmentsSummary = m.predictionAdjustments
        .map(a => `${a.direction} ${a.metric}`)
        .join(", ");
      summaryParts.push(
        `Pattern #${m.patternId} (conf: ${(m.confidence * 100).toFixed(1)}%, ${m.occurrenceCount} runs): ${adjustmentsSummary}`
      );
    }

    const augmentation: AugmentationBlock = {
      matchedPatterns: topMatches,
      predictionSummary: summaryParts.join("; "),
      totalPatternsChecked: searchPatterns.length,
      matchTimestamp: new Date().toISOString(),
    };

    await storage.createAuditLog({
      sessionId,
      action: "resonance_pattern_matching_completed",
      details: {
        matchCount: topMatches.length,
        totalChecked: searchPatterns.length,
        topPatternIds: topMatches.map(m => m.patternId),
        topSimilarities: topMatches.map(m => m.similarity),
      },
    });

    return augmentation;
  } catch (err) {
    console.error("[RPR] Pre-run pattern matching error:", err);
    return null;
  }
}

export async function getResonancePatternSummary(): Promise<{
  totalPatterns: number;
  activePatterns: number;
  emergentStructures: number;
  avgConfidence: number;
  topEngagementClusters: { symbols: string[]; score: number }[];
  topConversionClusters: { symbols: string[]; score: number }[];
  patternGrowth: { date: string; count: number }[];
}> {
  const allPatterns = await storage.getResonancePatterns();
  const emergent = await storage.getEmergentResonanceStructures();
  const active = allPatterns.filter(p => p.status === "active" || p.status === "emergent");

  const avgConfidence = active.length > 0
    ? active.reduce((sum, p) => sum + parseFloat(p.confidence), 0) / active.length
    : 0;

  const withScores = allPatterns.map(p => ({
    symbols: p.symbolCluster.slice(0, 5),
    resonance: parseFloat(p.averageResonanceScore),
    behavior: p.behaviorSignature as BehaviorSignature | null,
  }));

  const topEngagementClusters = withScores
    .filter(p => p.behavior?.hover_time === "high" || p.behavior?.view_duration === "high")
    .sort((a, b) => b.resonance - a.resonance)
    .slice(0, 5)
    .map(p => ({ symbols: p.symbols, score: p.resonance }));

  const topConversionClusters = withScores
    .filter(p => p.behavior?.click_through === "high" || p.behavior?.save_rate === "high")
    .sort((a, b) => b.resonance - a.resonance)
    .slice(0, 5)
    .map(p => ({ symbols: p.symbols, score: p.resonance }));

  const dateMap = new Map<string, number>();
  for (const p of allPatterns) {
    const d = new Date(p.createdAt).toISOString().split("T")[0];
    dateMap.set(d, (dateMap.get(d) || 0) + 1);
  }
  const patternGrowth = Array.from(dateMap.entries())
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    totalPatterns: allPatterns.length,
    activePatterns: active.length,
    emergentStructures: emergent.length,
    avgConfidence: Math.round(avgConfidence * 10000) / 10000,
    topEngagementClusters,
    topConversionClusters,
    patternGrowth,
  };
}
