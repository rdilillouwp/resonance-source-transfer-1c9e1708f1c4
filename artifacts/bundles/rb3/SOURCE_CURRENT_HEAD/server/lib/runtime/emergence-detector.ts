import { storage } from "../../storage";
import { createHash } from "crypto";
import type { Session, PhaseExecution, AuditLog, SymbolExtraction, EmergentFunction } from "@shared/schema";
import { resolveEffectiveRouteFamily } from "./phase-classification";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

/**
 * Task #2304 — precedence-safe legacy `routeProfile` reader for emergence
 * detection. `session.routeProfile` here holds legacy execution-DEPTH
 * vocabulary ("full" | "creative" | ...), a different axis than the 5-family
 * `SynthesisRouteFamily` model carried by `adaptiveIntelligence.lockedRouteFamily`.
 * The only depth value the two axes overlap on is "creative"
 * (`lockedRouteFamily === "symbolic_creative_platform"`). When
 * `lockedRouteFamily` has locked the session to the creative family,
 * that is authoritative over a stale `routeProfile` and is mapped back to
 * the legacy "creative" token so existing comparisons stay correct. Any
 * other locked family carries no legacy-depth equivalent, so the raw
 * `session.routeProfile` remains the fallback signal for those cases.
 */
function resolveEffectiveRouteProfile(session: Session): string | null {
  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? null;
  const effectiveFamily = ai ? resolveEffectiveRouteFamily(ai as unknown as Record<string, unknown>) : null;
  if (effectiveFamily === "symbolic_creative_platform") {
    return "creative";
  }
  return session.routeProfile ?? null;
}

const PHASE_MODULE_MAP: Record<string, string> = {
  "phase_1": "M1",
  "phase_2": "M2",
  "phase_3": "M3",
  "phase_4": "M4",
  "phase_5": "M8",
  "phase_6": "M5",
  "phase_7": "M12",
  "phase_8": "M9",
  "phase_9": "M14",
  "phase_10": "M15",
  "phase_11": "M16",
  "phase_12": "M17",
  "phase_13": "M18",
  "phase_14": "M19",
  "phase_15": "M20",
  "phase_16": "M28",
  "phase_17": "M35",
  "phase_18": "M40",
  "phase_19": "M45",
  "phase_20": "M48",
  "phase_21": "M49",
  "phase_22": "M50",
  "phase_23": "M51",
  "phase_24": "M52",
};

interface SessionData {
  session: Session;
  phaseExecutions: PhaseExecution[];
  auditLogs: AuditLog[];
  symbolExtractions: SymbolExtraction[];
}

export function computeBehavioralSignature(data: SessionData): string {
  const { session, phaseExecutions, auditLogs, symbolExtractions } = data;
  
  const phaseRoute = JSON.stringify(session.phaseRoute || {});
  
  const phasesWithRetries = phaseExecutions
    .filter(p => p.retries > 0)
    .map(p => p.phaseId)
    .sort()
    .join(",");
    
  const validatorsFired = auditLogs
    .filter(l => l.action === "phase_passed" && l.details)
    .flatMap(l => {
      const details = l.details;
      return Object.keys(details?.validatorResults || {});
    })
    .sort()
    .join(",");
    
  const phase2Symbols = symbolExtractions
    .filter(s => s.lens === "Symbolic Form Recognizer") // or some other way to identify phase 2
    .flatMap(s => s.symbols)
    .sort()
    .slice(0, 3)
    .join(",");

  const signatureBase = `${phaseRoute}|${phasesWithRetries}|${validatorsFired}|${phase2Symbols}`;
  return createHash("sha256").update(signatureBase).digest("hex");
}

export async function detectConditions(data: SessionData, recurrenceCount: number): Promise<string[]> {
  const conditions: string[] = [];
  const { phaseExecutions, auditLogs, symbolExtractions } = data;
  
  const activePhases = new Set(phaseExecutions.filter(p => p.status === "passed").map(p => p.phaseId));
  if (activePhases.size >= 3) conditions.push("C1_multi_module");
  
  const multiPhaseBehavior = phaseExecutions.some(p => p.retries > 0) || symbolExtractions.length > 0;
  if (multiPhaseBehavior && activePhases.size >= 2) conditions.push("C2_multi_phase");
  
  // Simplified structural pattern check
  const structuralPatterns = ["heading", "section", "summary", "analysis"];
  const outputContent = auditLogs.filter(l => l.action === "phase_passed" && l.output).map(l => l.output!).join(" ").toLowerCase();
  if (structuralPatterns.some(p => outputContent.includes(p))) conditions.push("C3_structural_pattern");
  
  if (recurrenceCount >= 3) conditions.push("C4_recurrence");
  
  const hasLegalRetry = phaseExecutions.some(p => p.phaseId === "phase_4" && p.retries > 0);
  const hasHardlock = data.session.status === "hardlocked";
  if (symbolExtractions.length > 0 || hasLegalRetry || hasHardlock) conditions.push("C5_symbolic_or_legal_effect");

  return conditions;
}

export function autoClassify(data: SessionData, conditions: string[]): { detectionClass: string, registryBucket: string } {
  const { session, phaseExecutions, auditLogs } = data;
  
  const hasHardlock = session.status === "hardlocked";
  const hasSecurityViolation = auditLogs.some(l => l.action === "security_violation");
  const hasLegalRetry = phaseExecutions.some(p => ["phase_4"].includes(p.phaseId) && p.retries > 0);

  if (hasHardlock || hasSecurityViolation || hasLegalRetry) {
    return { detectionClass: "E6", registryBucket: "J6" };
  }

  // J4 User-Bound (simplified here, will be refined in computeScores)
  // J7 Canon Formation
  const isTerminalPhaseRecurring = auditLogs.some(l => l.details && (l.details.phaseId === "phase_24" || l.details.phaseId === "phase_21"));
  if (isTerminalPhaseRecurring) {
    return { detectionClass: "E1", registryBucket: "J7" };
  }

  // J1 Symbolic
  if (data.symbolExtractions.length > 0) {
    return { detectionClass: "E1", registryBucket: "J1" };
  }

  // J2 Identity
  if (phaseExecutions.some(p => p.phaseId === "phase_6" && p.retries > 0)) {
    return { detectionClass: "E2", registryBucket: "J2" };
  }

  // J3 Behavioral
  // Task #2304: use precedence-resolved routeProfile so a locked
  // symbolic_creative_platform family takes precedence over a stale legacy value.
  if (session.phaseRoute && resolveEffectiveRouteProfile(session) !== "full") {
    return { detectionClass: "E3", registryBucket: "J3" };
  }

  // J5 Market
  if (session.phaseRoute && resolveEffectiveRouteProfile(session) === "creative") {
    return { detectionClass: "E5", registryBucket: "J5" };
  }

  return { detectionClass: "E3", registryBucket: "J8" };
}

export function computeScores(data: SessionData, ef: Partial<EmergentFunction>): { userDependencyScore: number, generalizationScore: number, riskClassification: string } {
  const sessionIds = ef.seenInSessionIds || [];
  const recurrence = ef.recurrenceCount || 1;
  const modules = ef.modulesInvolved || [];
  const phases = ef.observedPhases || [];

  const uniqueSessionCount = new Set(sessionIds).size;
  const userDependencyScore = uniqueSessionCount <= 1 ? 90
    : uniqueSessionCount <= 3 ? 70
    : uniqueSessionCount <= 6 ? 50
    : 30;

  const phaseSpread = new Set(phases).size;
  const moduleSpread = new Set(modules).size;
  const phaseRatio = Math.min(1, phaseSpread / 10);
  const moduleRatio = Math.min(1, moduleSpread / 5);
  const recurrenceRatio = Math.min(1, recurrence / 5);
  const generalizationScore = Math.round((phaseRatio * 40) + (moduleRatio * 30) + (recurrenceRatio * 30));

  let riskClassification = "Low";
  if (userDependencyScore >= 85) riskClassification = "Critical";
  else if (recurrence >= 5 || userDependencyScore >= 70) riskClassification = "High";
  else if (recurrence >= 3) riskClassification = "Medium";

  return { userDependencyScore, generalizationScore, riskClassification };
}

export function computeConfidenceScore(data: SessionData, ef: Partial<EmergentFunction>): { total: number, breakdown: any } {
  const recurrence = ef.recurrenceCount || 1;

  const symbolCount = data.symbolExtractions.length;
  const symbolDiversity = new Set(data.symbolExtractions.flatMap(s => s.symbols)).size;
  const symbolicStability = Math.min(20, symbolCount > 0 ? Math.round((Math.min(symbolDiversity, 10) / 10) * 15 + 5) : 5);

  const reproducibility = Math.min(20, (recurrence / 5) * 20);
  const crossInvocation = recurrence >= 5 ? 15 : (recurrence >= 3 ? 10 : 5);

  const distinctPhases = new Set(ef.observedPhases || []).size;
  const crossPhase = Math.round((distinctPhases / 21) * 15);

  const genScore = ef.generalizationScore || 0;
  const crossUser = Math.round((genScore / 100) * 15);

  let systemImpact = 0;
  if (data.session.status === "hardlocked") systemImpact += 8;
  // Task #2304: precedence-resolved routeProfile (see resolveEffectiveRouteProfile).
  if (data.session.phaseRoute && resolveEffectiveRouteProfile(data.session) !== "full") systemImpact += 4;
  if (data.auditLogs.some(l => l.action === "security_violation")) systemImpact += 3;
  const passedPhaseCount = data.phaseExecutions.filter(p => p.status === "passed").length;
  if (passedPhaseCount >= 15) systemImpact += 2;
  if (data.phaseExecutions.some(p => p.retries > 0)) systemImpact += 1;
  systemImpact = Math.min(20, systemImpact);

  const total = Math.round(symbolicStability + reproducibility + crossInvocation + crossPhase + crossUser + systemImpact);

  return {
    total,
    breakdown: { symbolicStability, reproducibility, crossInvocation, crossPhase, crossUser, systemImpact }
  };
}

export async function mapToGraph(efId: string, modulesInvolved: string[], existingEFs: EmergentFunction[]): Promise<{ parentNodes: string[] }> {
  const parentNodes = existingEFs
    .filter(ef => {
      const intersection = ef.modulesInvolved.filter(m => modulesInvolved.includes(m));
      return intersection.length >= 2;
    })
    .map(ef => ef.efId);
    
  return { parentNodes };
}

export function shouldContain(data: SessionData, scores: { userDependencyScore: number }, ef: Partial<EmergentFunction>): boolean {
  if (scores.userDependencyScore >= 85) return true;
  
  // phase_12 retry recurring >= 3
  const phase12Retries = data.phaseExecutions.find(p => p.phaseId === "phase_12")?.retries || 0;
  if (phase12Retries > 0 && (ef.recurrenceCount || 1) >= 3) return true;
  
  // J6 with recurrence >= 2
  if (ef.registryBucket === "J6" && (ef.recurrenceCount || 1) >= 2) return true;
  
  return false;
}

export async function detectDiagnosticEvents(data: SessionData, allEFs: EmergentFunction[]): Promise<string[]> {
  const matched: string[] = [];
  const { phaseExecutions, auditLogs, symbolExtractions } = data;
  
  // D1: Symbolic Canon Formation
  if (symbolExtractions.length > 0) {
    // simplified: any symbol appears in any prior EF
    const priorSymbols = allEFs.flatMap(ef => ef.triggerConditions.filter(c => c.startsWith("symbol:")));
    const currentSymbols = symbolExtractions.flatMap(s => s.symbols);
    if (currentSymbols.some(s => priorSymbols.includes(`symbol:${s}`))) {
      matched.push("M54-SymbolicCanonFormation");
    }
  }
  
  // D2: Hybrid Identity Tier
  const phase6Log = auditLogs.find(l => l.details && l.details.phaseId === "phase_6" && l.output);
  if (phase6Log?.output) {
    const keywords = ["Witness","Vessel","Architect","Warrior","Sage"];
    if (keywords.some(k => phase6Log.output!.includes(k))) {
      matched.push("M57-HybridIdentityTier");
    }
  }
  
  // D3: Ritual Object Conversion
  const phase9Log = auditLogs.find(l => l.details && l.details.phaseId === "phase_9" && l.output);
  if (phase9Log?.output) {
    const keywords = ["ritual","sacred","vessel","artifact","totem"];
    if (keywords.some(k => phase9Log.output!.toLowerCase().includes(k))) {
      matched.push("M59-RitualObjectConversion");
    }
  }
  
  // D4: Cross-Platform Semantic Camouflage
  // Loosened: either phase_8 or phase_9 passes cleanly (not both required)
  const p8 = phaseExecutions.find(p => p.phaseId === "phase_8");
  const p9 = phaseExecutions.find(p => p.phaseId === "phase_9");
  const p8Clean = p8?.status === "passed" && p8.retries === 0;
  const p9Clean = p9?.status === "passed" && p9.retries === 0;
  if (p8Clean || p9Clean) {
    matched.push("M58-SemanticCamouflage");
  }
  
  // D5: Recursive Tone Self-Repair
  const p5 = phaseExecutions.find(p => p.phaseId === "phase_5");
  const p3 = phaseExecutions.find(p => p.phaseId === "phase_3");
  if (p5 && p5.retries >= 1 && p3?.status === "passed") {
    matched.push("M53-RecursiveToneSelfRepair");
  }
  
  // D6: Archetype Resonance Expansion
  // Task #2304: precedence-resolved routeProfile (see resolveEffectiveRouteProfile).
  if (data.session.phaseRoute && resolveEffectiveRouteProfile(data.session) === "creative") {
    const p7 = phaseExecutions.find(p => p.phaseId === "phase_7");
    if (p7?.status === "passed") {
      matched.push("M51-ArchetypeResonance");
    }
  }
  
  return matched;
}

export async function runEmergenceDetection(sessionId: number): Promise<void> {
  const session = await storage.getSession(sessionId);
  if (!session) return;

  const phaseExecutions = await storage.getPhaseExecutions(sessionId);
  const passedCount = phaseExecutions.filter(p => p.status === "passed").length;

  // Run emergence detection only for completed sessions OR sessions with ≥3 passed phases
  if (session.status !== "completed" && passedCount < 3) return;
  const auditLogs = await storage.getAuditLogs(sessionId);
  const symbolExtractions = await storage.getSymbolExtractionsBySession(sessionId);
  
  const data: SessionData = { session, phaseExecutions, auditLogs, symbolExtractions };
  const allEFs = await storage.getEmergentFunctions();
  
  // 1. Diagnostics
  const diagnosticMatches = await detectDiagnosticEvents(data, allEFs);
  for (const candidateName of diagnosticMatches) {
    const signature = `DIAGNOSTIC-${candidateName}`;
    let ef = await storage.getEmergentFunctionByHash(signature);
    if (ef) {
      await storage.updateEmergentFunction(ef.efId, {
        recurrenceCount: ef.recurrenceCount + 1,
        lastSeenSessionId: sessionId,
        seenInSessionIds: [...ef.seenInSessionIds, sessionId]
      });
    } else {
      const efId = await storage.getNextEfId();
      await storage.createEmergentFunction({
        efId,
        detectionClass: candidateName === "M54-SymbolicCanonFormation" || candidateName === "M59-RitualObjectConversion" ? "E1" : (candidateName === "M57-HybridIdentityTier" ? "E2" : (candidateName === "M51-ArchetypeResonance" ? "E5" : "E3")),
        registryBucket: candidateName === "M54-SymbolicCanonFormation" ? "J7" : (candidateName === "M57-HybridIdentityTier" ? "J2" : (candidateName === "M59-RitualObjectConversion" ? "J1" : (candidateName === "M58-SemanticCamouflage" ? "J3" : (candidateName === "M51-ArchetypeResonance" ? "J5" : "J8")))),
        approvalStatus: "Observed",
        recurrenceCount: 1,
        observedPhases: phaseExecutions.map(p => p.phaseId),
        modulesInvolved: phaseExecutions.map(p => PHASE_MODULE_MAP[p.phaseId]).filter(Boolean),
        triggerConditions: ["DIAGNOSTIC_EVENT"],
        behaviorSummary: `Diagnostic event: ${candidateName}`,
        signatureHash: signature,
        graphNodeId: efId,
        isSeed: false,
        firstSeenSessionId: sessionId,
        lastSeenSessionId: sessionId,
        seenInSessionIds: [sessionId]
      });
    }
  }
  
  // 2. General Detection
  const signature = computeBehavioralSignature(data);
  let ef = await storage.getEmergentFunctionByHash(signature);
  const recurrence = ef ? ef.recurrenceCount + 1 : 1;
  
  const conditions = await detectConditions(data, recurrence);
  if (conditions.length === 0) return;
  
  if (ef) {
    const scores = computeScores(data, ef);
    const confidence = computeConfidenceScore(data, ef);
    const contained = shouldContain(data, scores, ef);
    
    let status = ef.approvalStatus;
    if (contained) status = "Contained";
    else if (recurrence >= 3 && status === "Observed") status = "Candidate";

    await storage.updateEmergentFunction(ef.efId, {
      recurrenceCount: recurrence,
      lastSeenSessionId: sessionId,
      seenInSessionIds: [...ef.seenInSessionIds, sessionId],
      userDependencyScore: scores.userDependencyScore,
      generalizationScore: scores.generalizationScore,
      riskClassification: scores.riskClassification,
      emergenceConfidenceScore: confidence.total,
      confidenceBreakdown: confidence.breakdown,
      approvalStatus: status
    });
    
    await storage.createAuditLog({
      sessionId: null,
      action: "emergent_function_detected",
      output: null,
      phaseExecutionId: null,
      prompt: null,
      details: { efId: ef.efId, detectionClass: ef.detectionClass, recurrenceCount: recurrence, ecs: confidence.total }
    });

    const modulesInvolved = phaseExecutions.map(p => PHASE_MODULE_MAP[p.phaseId]).filter(Boolean);
    const seeds = await storage.getSeededEFs();
    let bestSeedMatch: string | null = null;
    let bestSeedRef: typeof seeds[0] | null = null;
    let maxSeedOverlap = 0;
    for (const seed of seeds) {
      const overlap = modulesInvolved.filter(m => seed.modulesInvolved.includes(m)).length;
      if (overlap >= 1 && overlap > maxSeedOverlap) {
        maxSeedOverlap = overlap;
        bestSeedMatch = seed.efId;
        bestSeedRef = seed;
      }
    }
    if (bestSeedMatch && bestSeedRef && !bestSeedRef.seenInSessionIds.includes(sessionId)) {
      const seedSessionIds = [...new Set([...bestSeedRef.seenInSessionIds, sessionId])];
      const seedConfidence = Math.min(100, (bestSeedRef.emergenceConfidenceScore || 0) + Math.round(maxSeedOverlap * 8));
      await storage.updateEmergentFunction(bestSeedRef.efId, {
        recurrenceCount: bestSeedRef.recurrenceCount + 1,
        lastSeenSessionId: sessionId,
        seenInSessionIds: seedSessionIds,
        emergenceConfidenceScore: seedConfidence,
      });
      await storage.createAuditLog({
        sessionId,
        action: "seed_ef_activated",
        details: {
          seedEfId: bestSeedRef.efId,
          candidateModule: bestSeedRef.candidateModuleName,
          moduleOverlap: maxSeedOverlap,
          newRecurrenceCount: bestSeedRef.recurrenceCount + 1,
          newConfidence: seedConfidence,
          trigger: "existing_ef_reinforcement",
        },
      });
    }
  } else {
    const { detectionClass, registryBucket } = autoClassify(data, conditions);
    const efId = await storage.getNextEfId();
    const modulesInvolved = phaseExecutions.map(p => PHASE_MODULE_MAP[p.phaseId]).filter(Boolean);
    
    const initialEF = {
      efId,
      detectionClass,
      registryBucket,
      approvalStatus: "Observed" as const,
      recurrenceCount: 1,
      observedPhases: phaseExecutions.map(p => p.phaseId),
      modulesInvolved,
      triggerConditions: conditions,
      behaviorSummary: "Newly observed protocol behavior",
      signatureHash: signature,
      graphNodeId: efId,
      isSeed: false,
      firstSeenSessionId: sessionId,
      lastSeenSessionId: sessionId,
      seenInSessionIds: [sessionId],
    };
    
    const scores = computeScores(data, initialEF);
    const confidence = computeConfidenceScore(data, initialEF);
    const graph = await mapToGraph(efId, modulesInvolved, allEFs);
    
    const created = await storage.createEmergentFunction({
      ...initialEF,
      userDependencyScore: scores.userDependencyScore,
      generalizationScore: scores.generalizationScore,
      riskClassification: scores.riskClassification,
      emergenceConfidenceScore: confidence.total,
      confidenceBreakdown: confidence.breakdown,
      parentNodes: graph.parentNodes
    });
    
    const seeds = await storage.getSeededEFs();
    let bestMatch: string | null = null;
    let bestSeed: typeof seeds[0] | null = null;
    let maxOverlap = 0;
    for (const seed of seeds) {
      const overlap = modulesInvolved.filter(m => seed.modulesInvolved.includes(m)).length;
      if (overlap >= 1 && overlap > maxOverlap) {
        maxOverlap = overlap;
        bestMatch = seed.efId;
        bestSeed = seed;
      }
    }
    if (bestMatch && bestSeed) {
      await storage.updateEmergentFunction(created.efId, { seedMatch: bestMatch });
      const seedSessionIds = [...new Set([...bestSeed.seenInSessionIds, sessionId])];
      const seedConfidence = Math.min(100, (bestSeed.emergenceConfidenceScore || 0) + Math.round(maxOverlap * 8));
      await storage.updateEmergentFunction(bestSeed.efId, {
        recurrenceCount: bestSeed.recurrenceCount + 1,
        lastSeenSessionId: sessionId,
        seenInSessionIds: seedSessionIds,
        emergenceConfidenceScore: seedConfidence,
      });
      await storage.createAuditLog({
        sessionId,
        action: "seed_ef_activated",
        details: {
          seedEfId: bestSeed.efId,
          candidateModule: bestSeed.candidateModuleName,
          moduleOverlap: maxOverlap,
          newRecurrenceCount: bestSeed.recurrenceCount + 1,
          newConfidence: seedConfidence,
        },
      });
    }

    await storage.createAuditLog({
      sessionId: null,
      action: "emergent_function_detected",
      output: null,
      phaseExecutionId: null,
      prompt: null,
      details: { efId, detectionClass, recurrenceCount: 1, ecs: confidence.total, seedMatch: bestMatch }
    });
  }

  try {
    const emergentPatterns = await storage.getBehavioralPatterns({ emergentOnly: true });
    for (const pattern of emergentPatterns) {
      if (!pattern.matchedSessionIds.includes(sessionId)) continue;
      const behavioralSig = `BEHAVIORAL-${pattern.patternId}`;
      const existingEF = await storage.getEmergentFunctionByHash(behavioralSig);
      if (existingEF) {
        await storage.updateEmergentFunction(existingEF.efId, {
          recurrenceCount: existingEF.recurrenceCount + 1,
          lastSeenSessionId: sessionId,
          seenInSessionIds: [...new Set([...existingEF.seenInSessionIds, sessionId])],
        });
      } else {
        const efId = await storage.getNextEfId();
        await storage.createEmergentFunction({
          efId,
          detectionClass: "E5",
          registryBucket: "J5",
          approvalStatus: "Observed",
          recurrenceCount: pattern.occurrenceCount,
          observedPhases: ["phase_15b"],
          modulesInvolved: ["BehavioralResonance", "SymbolBehaviorCorrelator"],
          triggerConditions: ["BEHAVIORAL_RESONANCE_EMERGENT"],
          behaviorSummary: `Behavioral resonance pattern: ${pattern.symbolStack.slice(0, 3).join("+")} → engagement=${pattern.engagementScore} (${pattern.occurrenceCount}x, ${pattern.confidence}% conf)`,
          signatureHash: behavioralSig,
          graphNodeId: efId,
          isSeed: false,
          firstSeenSessionId: pattern.matchedSessionIds[0] || sessionId,
          lastSeenSessionId: sessionId,
          seenInSessionIds: pattern.matchedSessionIds,
        });
        await storage.createAuditLog({
          sessionId: null,
          action: "behavioral_emergence_detected",
          details: { efId, patternId: pattern.patternId, symbols: pattern.symbolStack, confidence: pattern.confidence, occurrences: pattern.occurrenceCount },
        });
      }
    }
  } catch (err: unknown) {
    console.warn("[emergence] Behavioral pattern injection failed:", err instanceof Error ? err.message : String(err));
  }
}
