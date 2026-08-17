import { storage } from "../../../storage";
import { logSessionEvent } from "../audit-logger";
import { classifySourceType, type SourceTypeClass } from "../executors/phase-9b-executor";
import type {
  EvidenceClaim,
  EvidenceItem,
  CredibilityDimensionScore,
  EvidenceConflict,
  ConflictType,
  MemoryEffect,
} from "@shared/schema";

export interface AlignmentScores {
  construct: number;
  population: number;
  temporal: number;
  artifact: number;
  measurement: number;
}

export interface ConflictClassification {
  conflictType: ConflictType;
  alignmentScores: AlignmentScores;
  severity: number;
  credibilityAsymmetry: number;
  sourceIndependence: number;
}

export interface ResolutionResult {
  conflictType: ConflictType;
  resolutionRule: string;
  winningClaimId: number | null;
  losingClaimId: number | null;
  mergedInterpretation: string | null;
  memoryEffect: MemoryEffect;
  winnerAdjustedWeight: number;
  loserAdjustedWeight: number;
}

export interface ConflictReport {
  sessionId: number;
  totalClaims: number;
  totalConflictPairs: number;
  noConflictCount: number;
  partialConflictCount: number;
  strongConflictCount: number;
  resolvedCount: number;
  unresolvedCount: number;
  quarantinedClaims: number;
  memoryBlockedClaims: number;
  conflicts: ConflictDetail[];
}

export interface ConflictDetail {
  claimIdA: number;
  claimIdB: number;
  conflictType: ConflictType;
  severity: number;
  alignmentScores: AlignmentScores;
  credibilityA: number;
  credibilityB: number;
  adjustedWeightA: number;
  adjustedWeightB: number;
  resolutionStatus: string;
  memoryEffect: MemoryEffect;
}

const SOURCE_PRIORITY: Record<string, number> = {
  "A": 10, "B": 9, "C": 7, "D": 8, "E": 5, "F": 4, "G": 1, "H": 2, "I": 6, "J": 0,
};

function getSourcePriority(sourceClass: string): number {
  return SOURCE_PRIORITY[sourceClass] ?? 0;
}

function computeTextSimilarity(a: string, b: string): number {
  const wordsA = new Set(a.toLowerCase().split(/\s+/).filter(w => w.length > 2));
  const wordsB = new Set(b.toLowerCase().split(/\s+/).filter(w => w.length > 2));
  if (wordsA.size === 0 && wordsB.size === 0) return 1;
  let overlap = 0;
  wordsA.forEach(w => { if (wordsB.has(w)) overlap++; });
  const union = new Set([...wordsA, ...wordsB]).size;
  return union > 0 ? overlap / union : 0;
}

export function computeAlignmentScores(
  claimA: EvidenceClaim,
  claimB: EvidenceClaim
): AlignmentScores {
  const construct = computeTextSimilarity(
    claimA.claimCategory + " " + (claimA.claimTarget || ""),
    claimB.claimCategory + " " + (claimB.claimTarget || "")
  );

  const population = computeTextSimilarity(
    claimA.populationScope || "general",
    claimB.populationScope || "general"
  );

  const temporal = computeTextSimilarity(
    claimA.temporalScope || "current",
    claimB.temporalScope || "current"
  );

  const artifact = computeTextSimilarity(
    claimA.claimScope || "general",
    claimB.claimScope || "general"
  );

  const measurement = computeTextSimilarity(
    claimA.measurementType || "general",
    claimB.measurementType || "general"
  );

  return { construct, population, temporal, artifact, measurement };
}

export function classifyConflict(
  claimA: EvidenceClaim,
  claimB: EvidenceClaim,
  alignmentScores: AlignmentScores,
  credibilityA: number,
  credibilityB: number,
  sourceClassA: string,
  sourceClassB: string
): ConflictClassification {
  const textSim = computeTextSimilarity(
    claimA.normalizedText || claimA.claimText,
    claimB.normalizedText || claimB.claimText
  );

  if (textSim > 0.85) {
    return {
      conflictType: "duplicate_evidence",
      alignmentScores,
      severity: 0,
      credibilityAsymmetry: Math.abs(credibilityA - credibilityB),
      sourceIndependence: sourceClassA === sourceClassB ? 0 : 1,
    };
  }

  const avgAlignment = (
    alignmentScores.construct + alignmentScores.population +
    alignmentScores.temporal + alignmentScores.artifact +
    alignmentScores.measurement
  ) / 5;

  if (alignmentScores.construct < 0.3) {
    return {
      conflictType: "construct_mismatch",
      alignmentScores,
      severity: 0.1,
      credibilityAsymmetry: Math.abs(credibilityA - credibilityB),
      sourceIndependence: sourceClassA === sourceClassB ? 0.3 : 0.8,
    };
  }

  if (alignmentScores.temporal < 0.3 && alignmentScores.construct >= 0.5) {
    return {
      conflictType: "temporal_mismatch",
      alignmentScores,
      severity: 0.15,
      credibilityAsymmetry: Math.abs(credibilityA - credibilityB),
      sourceIndependence: sourceClassA === sourceClassB ? 0.3 : 0.8,
    };
  }

  if (avgAlignment < 0.4) {
    return {
      conflictType: "scope_mismatch",
      alignmentScores,
      severity: 0.1,
      credibilityAsymmetry: Math.abs(credibilityA - credibilityB),
      sourceIndependence: sourceClassA === sourceClassB ? 0.3 : 0.8,
    };
  }

  if (avgAlignment < 0.6 || textSim < 0.3) {
    return {
      conflictType: "no_conflict",
      alignmentScores,
      severity: 0,
      credibilityAsymmetry: Math.abs(credibilityA - credibilityB),
      sourceIndependence: sourceClassA === sourceClassB ? 0.3 : 0.8,
    };
  }

  const avgCredibility = (credibilityA + credibilityB) / 2;
  const srcIndep = sourceClassA === sourceClassB ? 0.3 : 0.8;
  const severity =
    (avgAlignment * 0.35) +
    (avgCredibility * 0.25) +
    (srcIndep * 0.20) +
    ((1 - textSim) * 0.20);

  const credAsymmetry = Math.abs(credibilityA - credibilityB);

  if (severity >= 0.7 && credAsymmetry < 0.2) {
    return {
      conflictType: "unresolved_conflict",
      alignmentScores,
      severity,
      credibilityAsymmetry: credAsymmetry,
      sourceIndependence: srcIndep,
    };
  }

  if (severity >= 0.5) {
    return {
      conflictType: "strong_conflict",
      alignmentScores,
      severity,
      credibilityAsymmetry: credAsymmetry,
      sourceIndependence: srcIndep,
    };
  }

  return {
    conflictType: "partial_conflict",
    alignmentScores,
    severity,
    credibilityAsymmetry: credAsymmetry,
    sourceIndependence: srcIndep,
  };
}

export function resolveConflict(
  classification: ConflictClassification,
  claimA: EvidenceClaim,
  claimB: EvidenceClaim,
  credibilityA: number,
  credibilityB: number,
  sourceClassA: string,
  sourceClassB: string,
  itemA: EvidenceItem,
  itemB: EvidenceItem
): ResolutionResult {
  const { conflictType, credibilityAsymmetry } = classification;
  const weightA = parseFloat(String(itemA.reasoningWeight || "0.5"));
  const weightB = parseFloat(String(itemB.reasoningWeight || "0.5"));

  if (conflictType === "no_conflict" || conflictType === "scope_mismatch" ||
      conflictType === "temporal_mismatch" || conflictType === "construct_mismatch") {
    return {
      conflictType,
      resolutionRule: "A_no_real_conflict",
      winningClaimId: null,
      losingClaimId: null,
      mergedInterpretation: null,
      memoryEffect: "none",
      winnerAdjustedWeight: weightA,
      loserAdjustedWeight: weightB,
    };
  }

  if (conflictType === "duplicate_evidence") {
    const keepId = credibilityA >= credibilityB ? claimA.id : claimB.id;
    const dropId = keepId === claimA.id ? claimB.id : claimA.id;
    return {
      conflictType,
      resolutionRule: "B_duplicate_halve",
      winningClaimId: keepId,
      losingClaimId: dropId,
      mergedInterpretation: null,
      memoryEffect: "downgrade",
      winnerAdjustedWeight: keepId === claimA.id ? weightA : weightB,
      loserAdjustedWeight: (keepId === claimA.id ? weightB : weightA) * 0.5,
    };
  }

  if (sourceClassA === "G" || sourceClassB === "G") {
    const promptIsA = sourceClassA === "G";
    const promptClaimId = promptIsA ? claimA.id : claimB.id;
    const otherClaimId = promptIsA ? claimB.id : claimA.id;
    return {
      conflictType,
      resolutionRule: "C_prompt_claim_defense",
      winningClaimId: otherClaimId,
      losingClaimId: promptClaimId,
      mergedInterpretation: null,
      memoryEffect: "quarantine",
      winnerAdjustedWeight: promptIsA ? weightB : weightA,
      loserAdjustedWeight: 0.10,
    };
  }

  const isResearchVsTelemetry =
    (["D","E"].includes(sourceClassA) && ["A","B"].includes(sourceClassB)) ||
    (["D","E"].includes(sourceClassB) && ["A","B"].includes(sourceClassA));
  if (isResearchVsTelemetry) {
    const telIsA = ["A","B"].includes(sourceClassA);
    const telClaimId = telIsA ? claimA.id : claimB.id;
    const resClaimId = telIsA ? claimB.id : claimA.id;
    return {
      conflictType,
      resolutionRule: "D_research_provides_context",
      winningClaimId: telClaimId,
      losingClaimId: null,
      mergedInterpretation: `Telemetry governs behavioral claim; research (${resClaimId === claimA.id ? claimA.claimText.slice(0,80) : claimB.claimText.slice(0,80)}) provides contextual layer`,
      memoryEffect: "none",
      winnerAdjustedWeight: telIsA ? weightA : weightB,
      loserAdjustedWeight: (telIsA ? weightB : weightA) * 0.65,
    };
  }

  const isSurveyVsTelemetry =
    (sourceClassA === "C" && ["A","B"].includes(sourceClassB)) ||
    (sourceClassB === "C" && ["A","B"].includes(sourceClassA));
  if (isSurveyVsTelemetry) {
    const telIsA = ["A","B"].includes(sourceClassA);
    return {
      conflictType,
      resolutionRule: "E_survey_telemetry_merge",
      winningClaimId: null,
      losingClaimId: null,
      mergedInterpretation: `Telemetry governs behavior claims; survey governs self-reported interpretation. Layered integration applied.`,
      memoryEffect: "none",
      winnerAdjustedWeight: telIsA ? weightA * 0.90 : weightA * 0.75,
      loserAdjustedWeight: telIsA ? weightB * 0.75 : weightB * 0.90,
    };
  }

  if (credibilityAsymmetry >= 0.3) {
    const winnerIsA = credibilityA > credibilityB;
    const winnerId = winnerIsA ? claimA.id : claimB.id;
    const loserId = winnerIsA ? claimB.id : claimA.id;
    const winPriority = getSourcePriority(winnerIsA ? sourceClassA : sourceClassB);
    const losePriority = getSourcePriority(winnerIsA ? sourceClassB : sourceClassA);

    let loserWeight: number;
    if (classification.severity >= 0.7) loserWeight = 0.10;
    else if (classification.severity >= 0.5) loserWeight = 0.25;
    else loserWeight = 0.40;

    return {
      conflictType,
      resolutionRule: "F_credibility_asymmetry",
      winningClaimId: winnerId,
      losingClaimId: loserId,
      mergedInterpretation: null,
      memoryEffect: classification.severity >= 0.6 ? "quarantine" : "downgrade",
      winnerAdjustedWeight: winnerIsA ? weightA : weightB,
      loserAdjustedWeight: loserWeight,
    };
  }

  const priorityA = getSourcePriority(sourceClassA);
  const priorityB = getSourcePriority(sourceClassB);
  if (Math.abs(priorityA - priorityB) >= 3) {
    const winnerIsA = priorityA > priorityB;
    return {
      conflictType,
      resolutionRule: "G_source_priority",
      winningClaimId: winnerIsA ? claimA.id : claimB.id,
      losingClaimId: winnerIsA ? claimB.id : claimA.id,
      mergedInterpretation: null,
      memoryEffect: "downgrade",
      winnerAdjustedWeight: winnerIsA ? weightA : weightB,
      loserAdjustedWeight: (winnerIsA ? weightB : weightA) * 0.35,
    };
  }

  return {
    conflictType: "unresolved_conflict",
    resolutionRule: "H_unresolved_mark_contested",
    winningClaimId: null,
    losingClaimId: null,
    mergedInterpretation: "Claims remain in unresolved conflict. Models marked as contested rather than eliminated.",
    memoryEffect: "block",
    winnerAdjustedWeight: weightA * 0.50,
    loserAdjustedWeight: weightB * 0.50,
  };
}

export function shouldQuarantine(
  item: EvidenceItem,
  sourceClass: string,
  credScore: CredibilityDimensionScore | undefined,
  conflictType: ConflictType,
  severity: number,
): { quarantine: boolean; reason: string } {
  if (sourceClass === "J" && severity >= 0.5) {
    return { quarantine: true, reason: "Unknown source with severe contradiction" };
  }
  if (sourceClass === "G" && item.eliminationPrivilege) {
    return { quarantine: true, reason: "Prompt-provided claim attempting model elimination" };
  }
  if (credScore) {
    const manipRisk = parseFloat(String(credScore.manipulationRisk || "0"));
    if (manipRisk >= 0.70) {
      return { quarantine: true, reason: `Manipulation risk ${manipRisk.toFixed(2)} >= 0.70` };
    }
  }
  if (!item.sourceName && !item.collectionContext) {
    return { quarantine: true, reason: "Broken source provenance" };
  }
  if (conflictType === "unresolved_conflict" && item.memoryStatus === "eligible") {
    return { quarantine: true, reason: "Unresolved severe conflict with memory-write request" };
  }
  return { quarantine: false, reason: "" };
}

export async function runConflictDetection(
  sessionId: number,
  signal?: AbortSignal
): Promise<ConflictReport> {
  const claims = await storage.getEvidenceClaimsBySession(sessionId);
  const items = await storage.getEvidenceItemsBySession(sessionId);
  const scores = await storage.getCredibilityScoresBySession(sessionId);

  if (signal?.aborted) throw new Error("ECRE conflict detection aborted by signal");

  const itemMap = new Map(items.map(i => [i.id, i]));
  const scoreMap = new Map(scores.map(s => [s.claimId, s]));
  const claimToItem = new Map<number, EvidenceItem>();
  for (const claim of claims) {
    const item = itemMap.get(claim.evidenceItemId);
    if (item) claimToItem.set(claim.id, item);
  }

  const report: ConflictReport = {
    sessionId,
    totalClaims: claims.length,
    totalConflictPairs: 0,
    noConflictCount: 0,
    partialConflictCount: 0,
    strongConflictCount: 0,
    resolvedCount: 0,
    unresolvedCount: 0,
    quarantinedClaims: 0,
    memoryBlockedClaims: 0,
    conflicts: [],
  };

  const quarantinedClaimIds = new Set<number>();
  const memoryBlockedClaimIds = new Set<number>();
  let comparisonsInBatch = 0;

  for (let i = 0; i < claims.length; i++) {
    for (let j = i + 1; j < claims.length; j++) {
      if (signal?.aborted) throw new Error("ECRE conflict detection aborted by signal");
      comparisonsInBatch++;
      if (comparisonsInBatch >= 50) {
        await new Promise<void>(resolve => setImmediate(resolve));
        comparisonsInBatch = 0;
      }
      const claimA = claims[i];
      const claimB = claims[j];
      const itemA = claimToItem.get(claimA.id);
      const itemB = claimToItem.get(claimB.id);
      if (!itemA || !itemB) continue;

      const credScoreA = scoreMap.get(claimA.id);
      const credScoreB = scoreMap.get(claimB.id);
      const credA = credScoreA ? parseFloat(String(credScoreA.baseCredibilityScore)) : parseFloat(String(itemA.baseCredibilityScore || "0.5"));
      const credB = credScoreB ? parseFloat(String(credScoreB.baseCredibilityScore)) : parseFloat(String(itemB.baseCredibilityScore || "0.5"));

      const srcA = classifySourceType(itemA.sourceName || itemA.sourceType);
      const srcB = classifySourceType(itemB.sourceName || itemB.sourceType);

      const alignment = computeAlignmentScores(claimA, claimB);
      const classification = classifyConflict(claimA, claimB, alignment, credA, credB, srcA.sourceClass, srcB.sourceClass);

      if (classification.conflictType === "no_conflict") {
        report.noConflictCount++;
        continue;
      }

      report.totalConflictPairs++;

      const resolution = resolveConflict(
        classification, claimA, claimB, credA, credB,
        srcA.sourceClass, srcB.sourceClass, itemA, itemB
      );

      const conflict = await storage.createEvidenceConflict({
        sessionId,
        claimIdA: claimA.id,
        claimIdB: claimB.id,
        scopeMismatch: classification.conflictType === "scope_mismatch",
        measurementMismatch: classification.alignmentScores.measurement < 0.3,
        reliabilityAsymmetry: classification.credibilityAsymmetry >= 0.3,
        independenceCheck: classification.sourceIndependence >= 0.5,
        temporalSequenceCheck: classification.alignmentScores.temporal >= 0.5,
        conflictStatus: classification.conflictType,
        conflictType: classification.conflictType,
        constructAlignment: String(classification.alignmentScores.construct),
        populationAlignment: String(classification.alignmentScores.population),
        temporalAlignment: String(classification.alignmentScores.temporal),
        artifactAlignment: String(classification.alignmentScores.artifact),
        measurementAlignment: String(classification.alignmentScores.measurement),
        conflictSeverity: String(classification.severity),
        credibilityAsymmetry: String(classification.credibilityAsymmetry),
        sourceIndependence: String(classification.sourceIndependence),
        resolutionRule: resolution.resolutionRule,
        winningClaimId: resolution.winningClaimId,
        losingClaimId: resolution.losingClaimId,
        mergedInterpretation: resolution.mergedInterpretation,
        memoryEffect: resolution.memoryEffect,
        notes: `Severity: ${classification.severity.toFixed(4)}, Rule: ${resolution.resolutionRule}`,
      });

      if (resolution.winnerAdjustedWeight !== parseFloat(String(itemA.reasoningWeight || "0.5")) ||
          resolution.loserAdjustedWeight !== parseFloat(String(itemB.reasoningWeight || "0.5"))) {
        const wIsA = resolution.winningClaimId === claimA.id || resolution.winningClaimId === null;
        await storage.createClaimWeightAdjustment({
          sessionId,
          claimId: claimA.id,
          preConflictWeight: String(itemA.reasoningWeight || "0.5"),
          postConflictWeight: String(wIsA ? resolution.winnerAdjustedWeight : resolution.loserAdjustedWeight),
          adjustmentReason: resolution.resolutionRule,
          sourceConflictId: conflict.id,
        });
        await storage.createClaimWeightAdjustment({
          sessionId,
          claimId: claimB.id,
          preConflictWeight: String(itemB.reasoningWeight || "0.5"),
          postConflictWeight: String(wIsA ? resolution.loserAdjustedWeight : resolution.winnerAdjustedWeight),
          adjustmentReason: resolution.resolutionRule,
          sourceConflictId: conflict.id,
        });
      }

      const qCheckA = shouldQuarantine(itemA, srcA.sourceClass, credScoreA, classification.conflictType, classification.severity);
      if (qCheckA.quarantine && !quarantinedClaimIds.has(claimA.id)) {
        quarantinedClaimIds.add(claimA.id);
        await storage.createEvidenceQuarantine({
          sessionId,
          claimId: claimA.id,
          evidenceItemId: itemA.id,
          quarantineReason: qCheckA.reason,
          quarantineStatus: "active",
          canInfluenceElimination: false,
          canEnterMemory: false,
        });
        await storage.updateEvidenceItemEliminationPrivilege(itemA.id, false);
        await storage.updateEvidenceItemMemoryStatus(itemA.id, "ineligible");
      }

      const qCheckB = shouldQuarantine(itemB, srcB.sourceClass, credScoreB, classification.conflictType, classification.severity);
      if (qCheckB.quarantine && !quarantinedClaimIds.has(claimB.id)) {
        quarantinedClaimIds.add(claimB.id);
        await storage.createEvidenceQuarantine({
          sessionId,
          claimId: claimB.id,
          evidenceItemId: itemB.id,
          quarantineReason: qCheckB.reason,
          quarantineStatus: "active",
          canInfluenceElimination: false,
          canEnterMemory: false,
        });
        await storage.updateEvidenceItemEliminationPrivilege(itemB.id, false);
        await storage.updateEvidenceItemMemoryStatus(itemB.id, "ineligible");
      }

      if (resolution.memoryEffect === "block" || resolution.memoryEffect === "quarantine") {
        if (resolution.losingClaimId) {
          const loserId = resolution.losingClaimId;
          const loserItem = loserId === claimA.id ? itemA : itemB;
          memoryBlockedClaimIds.add(loserId);
          await storage.updateEvidenceItemMemoryStatus(loserItem.id, "ineligible");
        }
        if (resolution.memoryEffect === "block") {
          memoryBlockedClaimIds.add(claimA.id);
          memoryBlockedClaimIds.add(claimB.id);
          await storage.updateEvidenceItemMemoryStatus(itemA.id, "ineligible");
          await storage.updateEvidenceItemMemoryStatus(itemB.id, "ineligible");
        }
      }

      if (resolution.losingClaimId) {
        const loserItem = resolution.losingClaimId === claimA.id ? itemA : itemB;
        await storage.updateEvidenceItemEliminationPrivilege(loserItem.id, false);
      }
      if (classification.conflictType === "duplicate_evidence") {
        if (resolution.losingClaimId) {
          const loserItem = resolution.losingClaimId === claimA.id ? itemA : itemB;
          await storage.updateEvidenceItemEliminationPrivilege(loserItem.id, false);
        }
      }

      switch (classification.conflictType) {
        case "partial_conflict": report.partialConflictCount++; break;
        case "strong_conflict": report.strongConflictCount++; break;
        case "unresolved_conflict": report.unresolvedCount++; break;
      }

      if (resolution.resolutionRule !== "H_unresolved_mark_contested") {
        report.resolvedCount++;
      }

      report.conflicts.push({
        claimIdA: claimA.id,
        claimIdB: claimB.id,
        conflictType: classification.conflictType,
        severity: classification.severity,
        alignmentScores: classification.alignmentScores,
        credibilityA: credA,
        credibilityB: credB,
        adjustedWeightA: resolution.winnerAdjustedWeight,
        adjustedWeightB: resolution.loserAdjustedWeight,
        resolutionStatus: resolution.resolutionRule,
        memoryEffect: resolution.memoryEffect,
      });
    }
  }

  report.quarantinedClaims = quarantinedClaimIds.size;
  report.memoryBlockedClaims = memoryBlockedClaimIds.size;

  await logSessionEvent(sessionId, "ecre_conflict_report", {
    totalClaims: report.totalClaims,
    totalConflictPairs: report.totalConflictPairs,
    noConflictCount: report.noConflictCount,
    partialConflictCount: report.partialConflictCount,
    strongConflictCount: report.strongConflictCount,
    resolvedCount: report.resolvedCount,
    unresolvedCount: report.unresolvedCount,
    quarantinedClaims: report.quarantinedClaims,
    memoryBlockedClaims: report.memoryBlockedClaims,
  });

  return report;
}

export async function detectConflictPair(
  sessionId: number,
  claimIdA: number,
  claimIdB: number
): Promise<ConflictClassification & { claimA: EvidenceClaim; claimB: EvidenceClaim }> {
  const claims = await storage.getEvidenceClaimsBySession(sessionId);
  const items = await storage.getEvidenceItemsBySession(sessionId);
  const scores = await storage.getCredibilityScoresBySession(sessionId);

  const claimA = claims.find(c => c.id === claimIdA);
  const claimB = claims.find(c => c.id === claimIdB);
  if (!claimA || !claimB) throw new Error("Claims not found");

  const itemMap = new Map(items.map(i => [i.id, i]));
  const scoreMap = new Map(scores.map(s => [s.claimId, s]));

  const itemA = itemMap.get(claimA.evidenceItemId);
  const itemB = itemMap.get(claimB.evidenceItemId);
  if (!itemA || !itemB) throw new Error("Evidence items not found");

  const credScoreA = scoreMap.get(claimA.id);
  const credScoreB = scoreMap.get(claimB.id);
  const credA = credScoreA ? parseFloat(String(credScoreA.baseCredibilityScore)) : parseFloat(String(itemA.baseCredibilityScore || "0.5"));
  const credB = credScoreB ? parseFloat(String(credScoreB.baseCredibilityScore)) : parseFloat(String(itemB.baseCredibilityScore || "0.5"));

  const srcA = classifySourceType(itemA.sourceName || itemA.sourceType);
  const srcB = classifySourceType(itemB.sourceName || itemB.sourceType);

  const alignment = computeAlignmentScores(claimA, claimB);
  const classification = classifyConflict(claimA, claimB, alignment, credA, credB, srcA.sourceClass, srcB.sourceClass);

  return { ...classification, claimA, claimB };
}

export async function resolveConflictPair(
  sessionId: number,
  claimIdA: number,
  claimIdB: number
): Promise<ResolutionResult & { classification: ConflictClassification }> {
  const detection = await detectConflictPair(sessionId, claimIdA, claimIdB);
  const { claimA, claimB, ...classification } = detection;

  const items = await storage.getEvidenceItemsBySession(sessionId);
  const itemMap = new Map(items.map(i => [i.id, i]));
  const itemA = itemMap.get(claimA.evidenceItemId)!;
  const itemB = itemMap.get(claimB.evidenceItemId)!;

  const srcA = classifySourceType(itemA.sourceName || itemA.sourceType);
  const srcB = classifySourceType(itemB.sourceName || itemB.sourceType);

  const scores = await storage.getCredibilityScoresBySession(sessionId);
  const scoreMap = new Map(scores.map(s => [s.claimId, s]));
  const credA = scoreMap.get(claimA.id) ? parseFloat(String(scoreMap.get(claimA.id)!.baseCredibilityScore)) : parseFloat(String(itemA.baseCredibilityScore || "0.5"));
  const credB = scoreMap.get(claimB.id) ? parseFloat(String(scoreMap.get(claimB.id)!.baseCredibilityScore)) : parseFloat(String(itemB.baseCredibilityScore || "0.5"));

  const resolution = resolveConflict(
    classification, claimA, claimB, credA, credB,
    srcA.sourceClass, srcB.sourceClass, itemA, itemB
  );

  return { ...resolution, classification };
}
