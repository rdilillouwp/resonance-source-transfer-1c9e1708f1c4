import { storage } from "../../storage";
import { createHash } from "crypto";
import type { CrossRunPattern, InsertCrossRunPattern } from "@shared/schema";
import type { OutputBundle, LiteralObservation, SymbolicInterpretation, TagBlocks, IdentityStatus, LegalTier } from "@shared/canonical-types";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

interface EmotionalGeometryData {
  emotionalProjection: string;
  identitySubtext: string;
  nostalgiaAndMemory: string;
}

interface AudienceResonanceData {
  uwpTagCount: number;
  stealthTagCount: number;
  instagramTagCount: number;
  totalTagCount: number;
}

interface MythRecursionData {
  ironyPresent: boolean;
  metaphorPresent: boolean;
  protestPresent: boolean;
  symbolicThesisPresent: boolean;
  recursionScore: number;
}

interface ClssRangeData {
  identityTier: number;
  legalTier: number;
  combinedRange: number;
}

interface RunFeatures {
  sessionId: number;
  symbols: string[];
  identityTier: number;
  legalTier: number;
  tags: string[];
  phases: string[];
  toneCodes: string[];
  compositionalHash: string;
  emotionalGeometry: EmotionalGeometryData;
  audienceResonance: AudienceResonanceData;
  mythRecursion: MythRecursionData;
  clssRange: ClssRangeData;
}

interface DriftWarning {
  sessionA: number;
  sessionB: number;
  dimension: string;
  valueA: string;
  valueB: string;
  likelyCause: string;
}

const CANON_NAME_PREFIXES = [
  "Ash", "Iron", "Velvet", "Obsidian", "Silver", "Crimson", "Hollow", "Gilded",
  "Burning", "Silent", "Frozen", "Shattered", "Woven", "Fallen", "Rising", "Deep",
];

const CANON_NAME_SUFFIXES = [
  "Crown", "Halo", "Thread", "Spiral", "Gate", "Mirror", "Echo", "Flame",
  "Cycle", "Sequence", "Arc", "Pattern", "Weave", "Pulse", "Bridge", "Ring",
];

function generatePatternId(type: string, signature: string): string {
  const prefix = type === "drift_detection" ? "DRF" : "SYM";
  const shortHash = signature.slice(0, 8).toUpperCase();
  return `${prefix}-${shortHash}`;
}

function generateCanonName(symbols: string[]): string {
  const seed = symbols.join(",");
  const hash = createHash("md5").update(seed).digest("hex");
  const pi = parseInt(hash.slice(0, 4), 16) % CANON_NAME_PREFIXES.length;
  const si = parseInt(hash.slice(4, 8), 16) % CANON_NAME_SUFFIXES.length;
  return `${CANON_NAME_PREFIXES[pi]} ${CANON_NAME_SUFFIXES[si]}`;
}

function jaccardOverlap(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 0;
  const setA = new Set(a.map(s => s.toLowerCase()));
  const setB = new Set(b.map(s => s.toLowerCase()));
  let overlap = 0;
  Array.from(setA).forEach(s => { if (setB.has(s)) overlap++; });
  const union = new Set(Array.from(setA).concat(Array.from(setB))).size;
  return union > 0 ? overlap / union : 0;
}

function tierSimilarity(a: number, b: number): number {
  if (a === 0 && b === 0) return 0;
  const diff = Math.abs(a - b);
  if (diff === 0) return 1.0;
  if (diff === 1) return 0.7;
  if (diff === 2) return 0.3;
  return 0;
}

function extractToneCodesFromText(text: string): string[] {
  const tones: string[] = [];
  const lower = text.toLowerCase();
  const toneKeywords = ["ironic", "defiant", "nostalgic", "reverent", "satirical", "sincere", "melancholic", "triumphant", "rebellious", "contemplative", "provocative", "tender"];
  for (const kw of toneKeywords) {
    if (lower.includes(kw)) tones.push(kw);
  }
  return tones;
}

function computeCompositionalHash(obs: LiteralObservation): string {
  const parts = [
    obs.surfaceLayer.length > 0 ? "S" : "_",
    obs.structuralLayer.length > 0 ? "T" : "_",
    obs.contextualLayer.length > 0 ? "C" : "_",
    obs.compositionalAnalysis.length > 0 ? "A" : "_",
    obs.detailInventory.length > 0 ? "D" : "_",
  ].join("");
  const contentSample = (obs.surfaceLayer + obs.compositionalAnalysis).slice(0, 200);
  return createHash("md5").update(parts + contentSample).digest("hex").slice(0, 12);
}

function extractEmotionalGeometry(sym: SymbolicInterpretation): EmotionalGeometryData {
  return {
    emotionalProjection: sym.emotionalProjection.slice(0, 200),
    identitySubtext: sym.identitySubtext.slice(0, 200),
    nostalgiaAndMemory: sym.nostalgiaAndMemory.slice(0, 200),
  };
}

function extractAudienceResonance(tags: TagBlocks): AudienceResonanceData {
  return {
    uwpTagCount: tags.uwpTags.length,
    stealthTagCount: tags.stealthTags.length,
    instagramTagCount: tags.instagramHashtags.length,
    totalTagCount: tags.uwpTags.length + tags.stealthTags.length + tags.wixTags.length + tags.instagramHashtags.length,
  };
}

function extractMythRecursion(sym: SymbolicInterpretation): MythRecursionData {
  const ironyPresent = sym.ironyAndContradiction.length > 10;
  const metaphorPresent = sym.metaphoricalContent.length > 10;
  const protestPresent = sym.protestAndDefiance.length > 10;
  const symbolicThesisPresent = sym.symbolicThesis.length > 10;
  const recursionScore = [ironyPresent, metaphorPresent, protestPresent, symbolicThesisPresent].filter(Boolean).length;
  return { ironyPresent, metaphorPresent, protestPresent, symbolicThesisPresent, recursionScore };
}

function emotionalGeometrySimilarity(a: EmotionalGeometryData, b: EmotionalGeometryData): number {
  const aWords = (a.emotionalProjection + " " + a.identitySubtext).toLowerCase().split(/\s+/).filter(w => w.length > 3);
  const bWords = (b.emotionalProjection + " " + b.identitySubtext).toLowerCase().split(/\s+/).filter(w => w.length > 3);
  return jaccardOverlap(aWords, bWords);
}

function audienceResonanceSimilarity(a: AudienceResonanceData, b: AudienceResonanceData): number {
  if (a.totalTagCount === 0 && b.totalTagCount === 0) return 0;
  const maxTotal = Math.max(a.totalTagCount, b.totalTagCount, 1);
  const diff = Math.abs(a.totalTagCount - b.totalTagCount);
  return Math.max(0, 1 - diff / maxTotal);
}

function mythRecursionSimilarity(a: MythRecursionData, b: MythRecursionData): number {
  const aFlags = [a.ironyPresent, a.metaphorPresent, a.protestPresent, a.symbolicThesisPresent];
  const bFlags = [b.ironyPresent, b.metaphorPresent, b.protestPresent, b.symbolicThesisPresent];
  let matches = 0;
  for (let i = 0; i < aFlags.length; i++) if (aFlags[i] === bFlags[i]) matches++;
  return matches / 4;
}

function createPatternSignature(type: string, key: string): string {
  return createHash("sha256").update(`${type}:${key}`).digest("hex").slice(0, 32);
}

function classifyPattern(occurrenceCount: number): string {
  if (occurrenceCount >= 5) return "canon_grade_motif";
  if (occurrenceCount >= 3) return "recurring_pattern";
  return "candidate_pattern";
}

function deriveUseCase(symbols: string[], tags: string[]): string | null {
  const all = symbols.concat(tags).map(s => s.toLowerCase()).join(" ");
  if (all.includes("brand") || all.includes("identity") || all.includes("logo")) return "brand_identity";
  if (all.includes("campaign") || all.includes("launch") || all.includes("promo")) return "campaign_launch";
  if (all.includes("editorial") || all.includes("story") || all.includes("narrative")) return "editorial_narrative";
  if (all.includes("product") || all.includes("commerce") || all.includes("retail")) return "product_commerce";
  if (all.includes("protest") || all.includes("activism") || all.includes("movement")) return "social_activism";
  if (all.includes("art") || all.includes("gallery") || all.includes("exhibit")) return "artistic_expression";
  return null;
}

function computeConfidence(
  symbolOverlap: number,
  tierSim: number,
  tagOverlap: number,
  phaseSim: number,
  emotGeoSim: number,
  mythSim: number,
  toneSim: number,
  audResSim: number,
  occurrenceCount: number
): number {
  const base =
    (symbolOverlap * 22) +
    (tierSim * 10) +
    (tagOverlap * 8) +
    (phaseSim * 7) +
    (emotGeoSim * 14) +
    (mythSim * 10) +
    (toneSim * 8) +
    (audResSim * 9);
  const countBonus = Math.min(occurrenceCount * 3, 12);
  return Math.round(Math.min(base + countBonus, 100));
}

async function gatherCompletedRunData(): Promise<RunFeatures[]> {
  const allSessions = await storage.getSessions();
  const validSessions = allSessions.filter(s => s.status === "completed");

  const results: RunFeatures[] = [];
  for (const session of validSessions) {
    const bundle = await storage.getOutputBundleBySession(session.id);
    if (!bundle) continue;

    const bundleData = bundle.bundle as OutputBundle;
    if (!bundleData) continue;

    const auditLog = bundleData.auditLog;
    if (auditLog && auditLog.hardlocks > 0) continue;

    const isolationCheck = bundleData.isolationCheck;
    if (isolationCheck && !isolationCheck.executionIntegrity) continue;

    const symbolExtractions = await storage.getSymbolExtractionsBySession(session.id);
    const allSymbols = symbolExtractions.flatMap(se => se.symbols);

    const identityTier = bundleData.identityStatus?.tier ?? 0;
    const legalTier = bundleData.legalTier?.tier ?? 0;

    const tags: string[] = [];
    if (bundleData.tagBlocks) {
      const tb = bundleData.tagBlocks;
      if (tb.uwpTags) tags.push(...tb.uwpTags);
      if (tb.stealthTags) tags.push(...tb.stealthTags);
      if (tb.wixTags) tags.push(...tb.wixTags);
      if (tb.instagramHashtags) tags.push(...tb.instagramHashtags);
    }

    const phaseRoute = session.phaseRoute;
    const phases = phaseRoute ?? [];

    const symInterp = bundleData.symbolicInterpretation ?? {
      ironyAndContradiction: "", nostalgiaAndMemory: "", identitySubtext: "",
      protestAndDefiance: "", metaphoricalContent: "", emotionalProjection: "",
      symbolicThesis: "", uncertaintyFlags: [],
    };
    const litObs = bundleData.literalObservation ?? {
      surfaceLayer: "", structuralLayer: "", contextualLayer: "",
      compositionalAnalysis: "", detailInventory: "",
    };
    const tagBlocks = bundleData.tagBlocks ?? { uwpTags: [], stealthTags: [], wixTags: [], instagramHashtags: [] };

    const toneCodes = extractToneCodesFromText(
      symInterp.emotionalProjection + " " + symInterp.identitySubtext + " " + symInterp.protestAndDefiance
    );
    const compositionalHash = computeCompositionalHash(litObs);
    const emotionalGeometry = extractEmotionalGeometry(symInterp);
    const audienceResonance = extractAudienceResonance(tagBlocks);
    const mythRecursion = extractMythRecursion(symInterp);
    const clssRange: ClssRangeData = { identityTier, legalTier, combinedRange: identityTier + legalTier };

    results.push({
      sessionId: session.id,
      symbols: allSymbols,
      identityTier,
      legalTier,
      tags,
      phases,
      toneCodes,
      compositionalHash,
      emotionalGeometry,
      audienceResonance,
      mythRecursion,
      clssRange,
    });
  }

  return results;
}

function detectDrift(runs: RunFeatures[]): DriftWarning[] {
  const warnings: DriftWarning[] = [];
  for (let i = 0; i < runs.length; i++) {
    for (let j = i + 1; j < runs.length; j++) {
      const a = runs[i], b = runs[j];
      const symOverlap = jaccardOverlap(a.symbols, b.symbols);
      if (symOverlap < 0.4) continue;

      if (Math.abs(a.identityTier - b.identityTier) >= 2) {
        warnings.push({
          sessionA: a.sessionId, sessionB: b.sessionId,
          dimension: "identity_tier",
          valueA: `Tier ${a.identityTier}`, valueB: `Tier ${b.identityTier}`,
          likelyCause: "Similar symbol stacks produced divergent identity classifications",
        });
      }

      if (Math.abs(a.legalTier - b.legalTier) >= 2) {
        warnings.push({
          sessionA: a.sessionId, sessionB: b.sessionId,
          dimension: "legal_tier",
          valueA: `Tier ${a.legalTier}`, valueB: `Tier ${b.legalTier}`,
          likelyCause: "Overlapping symbols received different legal risk assessments",
        });
      }

      const toneOverlap = jaccardOverlap(a.toneCodes, b.toneCodes);
      if (a.toneCodes.length >= 2 && b.toneCodes.length >= 2 && toneOverlap < 0.2) {
        warnings.push({
          sessionA: a.sessionId, sessionB: b.sessionId,
          dimension: "tone_code",
          valueA: a.toneCodes.join(", "), valueB: b.toneCodes.join(", "),
          likelyCause: "Similar symbols produced divergent tonal readings",
        });
      }

      const emotGeoSim = emotionalGeometrySimilarity(a.emotionalGeometry, b.emotionalGeometry);
      if (emotGeoSim < 0.15 && symOverlap >= 0.5) {
        warnings.push({
          sessionA: a.sessionId, sessionB: b.sessionId,
          dimension: "emotional_geometry",
          valueA: `similarity ${Math.round(emotGeoSim * 100)}%`, valueB: `symbol overlap ${Math.round(symOverlap * 100)}%`,
          likelyCause: "High symbol overlap but divergent emotional geometry projections",
        });
      }

      if (Math.abs(a.mythRecursion.recursionScore - b.mythRecursion.recursionScore) >= 3) {
        warnings.push({
          sessionA: a.sessionId, sessionB: b.sessionId,
          dimension: "myth_recursion",
          valueA: `score ${a.mythRecursion.recursionScore}`, valueB: `score ${b.mythRecursion.recursionScore}`,
          likelyCause: "Similar symbols but divergent myth-recursion depth",
        });
      }

      const clssDiff = Math.abs(a.clssRange.combinedRange - b.clssRange.combinedRange);
      if (clssDiff >= 4) {
        warnings.push({
          sessionA: a.sessionId, sessionB: b.sessionId,
          dimension: "clss_range",
          valueA: `combined ${a.clssRange.combinedRange}`, valueB: `combined ${b.clssRange.combinedRange}`,
          likelyCause: "Large CLSS range divergence despite symbol overlap",
        });
      }
    }
  }
  return warnings;
}

async function checkCrossRunMemoryGate(sessionId: number): Promise<{
  status: "eligible" | "degraded" | "ineligible";
  eligibleCount: number;
  totalCount: number;
  eligibleSourceClasses: string[];
  confidencePenalty: number;
}> {
  try {
    const items = await storage.getEvidenceItemsBySession(sessionId);
    if (items.length === 0) {
      console.warn(`[CRP] Cross-run memory gate: no evidence items for session ${sessionId} — degraded mode (penalty 0.6)`);
      return { status: "degraded", eligibleCount: 0, totalCount: 0, eligibleSourceClasses: [], confidencePenalty: 0.6 };
    }

    const eligibleItems = items.filter(i => i.memoryStatus === "eligible");
    if (eligibleItems.length === 0) {
      console.warn(`[CRP] Cross-run memory gate: no eligible items for session ${sessionId} — degraded mode (penalty 0.5)`);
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
      console.warn(`[CRP] Cross-run memory gate: <2 independent source types for session ${sessionId} — degraded mode (penalty 0.3)`);
      return { status: "degraded", eligibleCount: eligibleItems.length, totalCount: items.length, eligibleSourceClasses, confidencePenalty: 0.3 };
    }

    const conflicts = await storage.getEvidenceConflictsBySession(sessionId);
    // Only hard-block on strong (severe) conflicts — minor/unresolved conflicts
    // allow degraded-mode contribution rather than full exclusion.
    const hasStrongConflicts = conflicts.some(c => c.conflictStatus === "strong_conflict");
    if (hasStrongConflicts) return { status: "ineligible", eligibleCount: eligibleItems.length, totalCount: items.length, eligibleSourceClasses, confidencePenalty: 1.0 };
    const hasMinorConflicts = conflicts.some(c => c.conflictStatus === "unresolved_conflict");
    if (hasMinorConflicts) {
      console.warn(`[CRP] Cross-run memory gate: minor unresolved conflicts for session ${sessionId} — degraded mode (penalty 0.4)`);
      return { status: "degraded", eligibleCount: eligibleItems.length, totalCount: items.length, eligibleSourceClasses, confidencePenalty: 0.4 };
    }

    const hasProvenance = eligibleItems.every(i => !!i.sourceName && !!i.sourceType && !!i.evidenceType && !!i.collectionContext && !!i.timestampOrDateRange);
    if (!hasProvenance) {
      console.warn(`[CRP] Cross-run memory gate: incomplete provenance for session ${sessionId} — degraded mode (penalty 0.2)`);
      return { status: "degraded", eligibleCount: eligibleItems.length, totalCount: items.length, eligibleSourceClasses, confidencePenalty: 0.2 };
    }

    return { status: "eligible", eligibleCount: eligibleItems.length, totalCount: items.length, eligibleSourceClasses, confidencePenalty: 0 };
  } catch (err) {
    console.error("[CRP] Cross-run memory gate error:", err);
    return { status: "degraded", eligibleCount: 0, totalCount: 0, eligibleSourceClasses: [], confidencePenalty: 0.7 };
  }
}

export async function runCrossRunPatternDetection(currentSessionId: number): Promise<void> {
  try {
    const currentSession = await storage.getSession(currentSessionId);
    if (!currentSession || currentSession.status !== "completed") return;

    const memoryGate = await checkCrossRunMemoryGate(currentSessionId);

    if (memoryGate.status === "degraded") {
      try {
        const session = await storage.getSession(currentSessionId);
        const ai = (session?.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
        await storage.updateSessionAdaptiveIntelligence(currentSessionId, {
          degradedSubsystems: {
            ...(ai.degradedSubsystems as Record<string, unknown> || {}),
            crossRunMemoryGate: {
              degraded: true,
              severity: "functional",
              reason: `Cross-run memory gate degraded: penalty=${memoryGate.confidencePenalty}, eligible=${memoryGate.eligibleCount}/${memoryGate.totalCount}`,
              timestamp: Date.now(),
            },
          },
        });
      } catch (trackErr) {
        console.warn(`[CRP] Failed to track cross-run memory gate degradation for session ${currentSessionId}:`, trackErr);
      }
    }

    if (memoryGate.status === "ineligible") {
      await storage.createAuditLog({
        sessionId: currentSessionId,
        action: "cross_run_pattern_memory_blocked",
        details: {
          reason: "Evidence credibility gate: memory ineligible — strong conflicts detected (minor/unresolved conflicts proceed in degraded mode)",
          eligibleCount: memoryGate.eligibleCount,
          totalCount: memoryGate.totalCount,
          eligibleSourceClasses: memoryGate.eligibleSourceClasses,
        },
      });
      return;
    }


    const currentBundle = await storage.getOutputBundleBySession(currentSessionId);
    if (!currentBundle) return;

    const allRuns = await gatherCompletedRunData();
    const currentRun = allRuns.find(r => r.sessionId === currentSessionId);
    if (!currentRun) return;

    const priorRuns = allRuns.filter(r => r.sessionId !== currentSessionId);
    if (priorRuns.length === 0) return;

    const symbolGroups: Map<string, RunFeatures[]> = new Map();

    for (const prior of priorRuns) {
      const overlap = jaccardOverlap(currentRun.symbols, prior.symbols);
      if (overlap < 0.25) continue;

      const sortedSymbols = Array.from(new Set(currentRun.symbols.concat(prior.symbols)))
        .map(s => s.toLowerCase())
        .sort()
        .slice(0, 10)
        .join("|");

      const key = sortedSymbols || `overlap-${currentRun.sessionId}-${prior.sessionId}`;
      if (!symbolGroups.has(key)) symbolGroups.set(key, [currentRun]);
      const group = symbolGroups.get(key)!;
      if (!group.find(r => r.sessionId === prior.sessionId)) {
        group.push(prior);
      }
    }

    const groupEntries = Array.from(symbolGroups.entries());
    for (let gi = 0; gi < groupEntries.length; gi++) {
      const key = groupEntries[gi][0];
      const group = groupEntries[gi][1];
      if (group.length < 2) continue;

      const allSymbols = Array.from(new Set(group.flatMap((r: RunFeatures) => r.symbols)));
      const allTags = Array.from(new Set(group.flatMap((r: RunFeatures) => r.tags)));
      const allPhases = Array.from(new Set(group.flatMap((r: RunFeatures) => r.phases)));
      const allIdentityTiers = Array.from(new Set(group.map((r: RunFeatures) => r.identityTier)));
      const allRunIds = group.map((r: RunFeatures) => r.sessionId);
      const allToneCodes = Array.from(new Set(group.flatMap((r: RunFeatures) => r.toneCodes)));

      const signature = createPatternSignature("symbol_cluster", key);
      const existing = await storage.getCrossRunPatternBySignature(signature);

      const ref = group[0];
      const pairMetrics = group.slice(1).map((r: RunFeatures) => ({
        symOverlap: jaccardOverlap(ref.symbols, r.symbols),
        tierSim: tierSimilarity(ref.identityTier, r.identityTier),
        tagOverlap: jaccardOverlap(ref.tags, r.tags),
        phaseSim: jaccardOverlap(ref.phases, r.phases),
        emotGeoSim: emotionalGeometrySimilarity(ref.emotionalGeometry, r.emotionalGeometry),
        mythSim: mythRecursionSimilarity(ref.mythRecursion, r.mythRecursion),
        toneSim: jaccardOverlap(ref.toneCodes, r.toneCodes),
        audResSim: audienceResonanceSimilarity(ref.audienceResonance, r.audienceResonance),
      }));

      interface PairMetric { symOverlap: number; tierSim: number; tagOverlap: number; phaseSim: number; emotGeoSim: number; mythSim: number; toneSim: number; audResSim: number; }
      const avg = (vals: number[]) => vals.length > 0 ? vals.reduce((a: number, b: number) => a + b, 0) / vals.length : 0;
      const avgSymOverlap = avg(pairMetrics.map((m: PairMetric) => m.symOverlap));
      const avgTierSim = avg(pairMetrics.map((m: PairMetric) => m.tierSim));
      const avgTagOverlap = avg(pairMetrics.map((m: PairMetric) => m.tagOverlap));
      const avgPhaseOverlap = avg(pairMetrics.map((m: PairMetric) => m.phaseSim));
      const avgEmotGeoSim = avg(pairMetrics.map((m: PairMetric) => m.emotGeoSim));
      const avgMythSim = avg(pairMetrics.map((m: PairMetric) => m.mythSim));
      const avgToneSim = avg(pairMetrics.map((m: PairMetric) => m.toneSim));
      const avgAudResSim = avg(pairMetrics.map((m: PairMetric) => m.audResSim));

      const driftWarnings = detectDrift(group);
      const occurrenceCount = allRunIds.length;
      const status = classifyPattern(occurrenceCount);
      const rawConfidence = computeConfidence(avgSymOverlap, avgTierSim, avgTagOverlap, avgPhaseOverlap, avgEmotGeoSim, avgMythSim, avgToneSim, avgAudResSim, occurrenceCount);
      const confidence = Math.max(0, Math.round(rawConfidence * (1 - memoryGate.confidencePenalty)));
      const canonName = status === "canon_grade_motif" ? generateCanonName(allSymbols) : null;
      const useCase = deriveUseCase(allSymbols, allTags);

      const mergedEmotionalGeometry = group.map((r: RunFeatures) => r.emotionalGeometry);
      const mergedAudienceResonance = group.map((r: RunFeatures) => r.audienceResonance);
      const mergedMythRecursion = group.map((r: RunFeatures) => r.mythRecursion);
      const clssRanges = group.map((r: RunFeatures) => r.clssRange.combinedRange);
      const mergedClssRange = {
        min: Math.min.apply(null, clssRanges),
        max: Math.max.apply(null, clssRanges),
        avg: avg(clssRanges),
      };

      const writeTimeConflicts = await storage.getEvidenceConflictsBySession(currentSessionId);
      // Only block pattern persistence on strong (severe) conflicts at write time.
      // Minor unresolved conflicts allow degraded-mode contribution (penalty applied at gate above).
      const writeTimeStrong = writeTimeConflicts.some(c => c.conflictStatus === "strong_conflict");
      if (writeTimeStrong) {
        await storage.createAuditLog({
          sessionId: currentSessionId,
          action: "cross_run_pattern_memory_blocked",
          details: {
            reason: "Write-time contradiction survival check failed: strong conflicts detected at persistence time — minor/unresolved conflicts continue in degraded mode",
            signature,
          },
        });
        continue;
      }

      if (existing) {
        const mergedRunIds = Array.from(new Set((existing.matchedRunIds || []).concat(allRunIds)));
        const newOccurrenceCount = mergedRunIds.length;
        const newStatus = classifyPattern(newOccurrenceCount);
        const newCanonName = newStatus === "canon_grade_motif" && !existing.suggestedCanonName
          ? generateCanonName(allSymbols) : existing.suggestedCanonName;

        await storage.updateCrossRunPattern(existing.id, {
          occurrenceCount: newOccurrenceCount,
          canonizationStatus: existing.canonizationStatus === "deprecated_pattern" ? "deprecated_pattern" : newStatus,
          confidenceScore: Math.max(0, Math.round(computeConfidence(avgSymOverlap, avgTierSim, avgTagOverlap, avgPhaseOverlap, avgEmotGeoSim, avgMythSim, avgToneSim, avgAudResSim, newOccurrenceCount) * (1 - memoryGate.confidencePenalty))),
          latestSeenRunId: currentSessionId,
          matchedRunIds: mergedRunIds,
          linkedSymbols: allSymbols.slice(0, 50),
          linkedPhases: allPhases,
          linkedIdentityTiers: allIdentityTiers,
          linkedToneCodes: allToneCodes,
          linkedCompositionalHash: ref.compositionalHash,
          linkedEmotionalGeometry: mergedEmotionalGeometry,
          linkedAudienceResonance: mergedAudienceResonance,
          linkedMythRecursion: mergedMythRecursion,
          linkedClssRange: mergedClssRange,
          linkedUseCase: useCase,
          linkedPlatformRisks: allTags.filter(t => t.toLowerCase().includes("risk")).slice(0, 20),
          driftWarnings: driftWarnings.length > 0 ? driftWarnings : existing.driftWarnings,
          suggestedCanonName: newCanonName,
        });
      } else {
        const patternData: InsertCrossRunPattern = {
          patternId: generatePatternId("symbol_cluster", signature),
          patternType: "symbol_cluster",
          canonizationStatus: status,
          firstSeenRunId: Math.min(...allRunIds),
          latestSeenRunId: currentSessionId,
          occurrenceCount,
          confidenceScore: confidence,
          linkedPhases: allPhases,
          linkedSymbols: allSymbols.slice(0, 50),
          linkedIdentityTiers: allIdentityTiers,
          linkedEmotionalGeometry: mergedEmotionalGeometry,
          linkedToneCodes: allToneCodes,
          linkedCompositionalHash: ref.compositionalHash,
          linkedAudienceResonance: mergedAudienceResonance,
          linkedMythRecursion: mergedMythRecursion,
          linkedClssRange: mergedClssRange,
          linkedUseCase: useCase,
          linkedPlatformRisks: allTags.filter(t => t.toLowerCase().includes("risk")).slice(0, 20),
          driftWarnings: driftWarnings.length > 0 ? driftWarnings : null,
          suggestedCanonName: canonName,
          layerType: "emergent_note",
          matchedRunIds: allRunIds,
          patternSignature: signature,
          notes: null,
          memoryStatus: memoryGate.status === "degraded" ? "reduced_confidence" : "eligible",
        };
        await storage.createCrossRunPattern(patternData);
      }
    }

    const allDrift = detectDrift(allRuns);
    if (allDrift.length > 0) {
      for (const drift of allDrift.slice(0, 10)) {
        const driftKey = `${drift.dimension}:${drift.sessionA}:${drift.sessionB}`;
        const driftSig = createPatternSignature("drift", driftKey);
        const existingDrift = await storage.getCrossRunPatternBySignature(driftSig);
        if (!existingDrift) {
          const driftData: InsertCrossRunPattern = {
            patternId: generatePatternId("drift_detection", driftSig),
            patternType: "drift_detection",
            canonizationStatus: "unstable_pattern",
            firstSeenRunId: drift.sessionA,
            latestSeenRunId: drift.sessionB,
            occurrenceCount: 1,
            confidenceScore: 50,
            linkedPhases: [],
            linkedSymbols: [],
            linkedIdentityTiers: [],
            linkedEmotionalGeometry: null,
            linkedToneCodes: [],
            linkedCompositionalHash: null,
            linkedAudienceResonance: null,
            linkedMythRecursion: null,
            linkedClssRange: null,
            linkedUseCase: null,
            linkedPlatformRisks: [],
            driftWarnings: [drift],
            suggestedCanonName: null,
            layerType: "audit_log",
            matchedRunIds: [drift.sessionA, drift.sessionB],
            patternSignature: driftSig,
            notes: drift.likelyCause,
          };
          await storage.createCrossRunPattern(driftData);
        }
      }
    }

    await storage.createAuditLog({
      sessionId: currentSessionId,
      action: "cross_run_pattern_scan",
      details: {
        layerType: "emergent_note",
        patternsFound: symbolGroups.size,
        driftWarnings: allDrift.length,
        dimensionsCompared: ["symbols", "identity_tier", "legal_tier", "tone_code", "emotional_geometry", "myth_recursion", "audience_resonance", "clss_range", "compositional_hash"],
        timestamp: new Date().toISOString(),
      },
    });

    console.log(`[CROSS-RUN] Pattern detection completed for session ${currentSessionId}: ${symbolGroups.size} pattern group(s), ${allDrift.length} drift warning(s)`);
  } catch (err) {
    console.error(`[CROSS-RUN] Pattern detection failed for session ${currentSessionId}:`, err);
    throw err;
  }
}
