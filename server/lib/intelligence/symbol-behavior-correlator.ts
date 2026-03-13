import { storage } from "../../storage";
import { createHash } from "crypto";
import type { AggregatedBehavioralProfile } from "./signal-psychology-mapper";
import type { ResearchCitation } from "@shared/schema";

interface SymbolBehaviorCorrelation {
  symbol: string;
  avgEngagement: number;
  avgConversion: number;
  totalOccurrences: number;
  dominantPsychState: string;
  researchSupported: boolean;
}

export async function correlateSymbolsWithBehavior(
  sessionId: number,
  symbols: string[],
  toneCode: string | null,
  archetype: string | null,
  behavioralProfile: AggregatedBehavioralProfile,
  citations: ResearchCitation[]
): Promise<void> {
  if (symbols.length === 0) return;

  const symbolStack = symbols.slice(0, 10);
  const sortedSymbols = [...symbolStack].sort().join("|");
  const patternId = `BPA-${createHash("md5").update(sortedSymbols).digest("hex").slice(0, 12)}`;

  const existing = await storage.getBehavioralPatternByPatternId(patternId);

  const citationIds = citations.map(c => c.id);

  if (existing) {
    const newCount = existing.occurrenceCount + 1;
    const existingSignals = (existing.behavioralSignals as any) || {};
    const mergedEngagement = Math.round(
      ((existingSignals.engagementScore || 0) * existing.occurrenceCount + behavioralProfile.engagementScore) / newCount
    );
    const mergedConversion = Math.round(
      ((existingSignals.conversionScore || 0) * existing.occurrenceCount + behavioralProfile.conversionScore) / newCount
    );

    const mergedSignals = {
      engagementScore: mergedEngagement,
      conversionScore: mergedConversion,
      avgViewDuration: Math.round(
        ((existingSignals.avgViewDuration || 0) * existing.occurrenceCount + behavioralProfile.totalViewDuration) / newCount
      ),
      dominantStates: behavioralProfile.psychologicalSignals
        .filter(s => s.intensity > 3)
        .map(s => s.psychologicalState),
    };

    const matchedSessionIds = Array.from(new Set([...(existing.matchedSessionIds || []), sessionId]));
    const allCitationIds = Array.from(new Set([...(existing.researchCitationIds || []), ...citationIds]));
    const confidence = computePatternConfidence(newCount, mergedEngagement, allCitationIds.length > 0);
    const isEmergent = newCount >= 3 && confidence >= 60 && allCitationIds.length > 0;

    await storage.updateBehavioralPattern(patternId, {
      occurrenceCount: newCount,
      engagementScore: mergedEngagement,
      conversionScore: mergedConversion,
      resonanceRating: Math.round((mergedEngagement + mergedConversion) / 2),
      behavioralSignals: mergedSignals,
      matchedSessionIds,
      researchCitationIds: allCitationIds,
      confidence,
      isEmergent,
      notes: isEmergent ? `Emergent resonance signal: ${symbolStack.slice(0, 3).join(", ")} → consistent engagement (n=${newCount})` : existing.notes,
    });
  } else {
    const signals = {
      engagementScore: behavioralProfile.engagementScore,
      conversionScore: behavioralProfile.conversionScore,
      avgViewDuration: behavioralProfile.totalViewDuration,
      dominantStates: behavioralProfile.psychologicalSignals
        .filter(s => s.intensity > 3)
        .map(s => s.psychologicalState),
    };

    const confidence = computePatternConfidence(1, behavioralProfile.engagementScore, citationIds.length > 0);

    await storage.createBehavioralPattern({
      patternId,
      symbolStack,
      toneCode,
      archetypePrediction: archetype,
      behavioralSignals: signals,
      researchCitationIds: citationIds,
      engagementScore: behavioralProfile.engagementScore,
      conversionScore: behavioralProfile.conversionScore,
      resonanceRating: Math.round((behavioralProfile.engagementScore + behavioralProfile.conversionScore) / 2),
      occurrenceCount: 1,
      confidence,
      isEmergent: false,
      matchedSessionIds: [sessionId],
    });
  }
}

function computePatternConfidence(occurrences: number, avgEngagement: number, hasResearch: boolean): number {
  let score = 0;
  score += Math.min(30, occurrences * 10);
  score += Math.min(30, avgEngagement * 3);
  if (hasResearch) score += 20;
  if (occurrences >= 5) score += 10;
  if (avgEngagement >= 7) score += 10;
  return Math.min(100, score);
}

export async function getSymbolBehaviorCorrelations(): Promise<SymbolBehaviorCorrelation[]> {
  const patterns = await storage.getBehavioralPatterns();
  const correlationMap = new Map<string, {
    totalEngagement: number;
    totalConversion: number;
    count: number;
    states: string[];
    hasResearch: boolean;
  }>();

  for (const pattern of patterns) {
    const signals = pattern.behavioralSignals as any;
    for (const symbol of pattern.symbolStack) {
      const existing = correlationMap.get(symbol) || {
        totalEngagement: 0,
        totalConversion: 0,
        count: 0,
        states: [],
        hasResearch: false,
      };
      existing.totalEngagement += pattern.engagementScore;
      existing.totalConversion += pattern.conversionScore;
      existing.count++;
      if (signals?.dominantStates) {
        existing.states.push(...signals.dominantStates);
      }
      if (pattern.researchCitationIds.length > 0) {
        existing.hasResearch = true;
      }
      correlationMap.set(symbol, existing);
    }
  }

  const correlations: SymbolBehaviorCorrelation[] = [];
  for (const [symbol, data] of correlationMap) {
    const stateFreq: Record<string, number> = {};
    for (const state of data.states) {
      stateFreq[state] = (stateFreq[state] || 0) + 1;
    }
    const dominantState = Object.entries(stateFreq).sort((a, b) => b[1] - a[1])[0]?.[0] || "unknown";

    correlations.push({
      symbol,
      avgEngagement: Math.round(data.totalEngagement / data.count),
      avgConversion: Math.round(data.totalConversion / data.count),
      totalOccurrences: data.count,
      dominantPsychState: dominantState,
      researchSupported: data.hasResearch,
    });
  }

  return correlations.sort((a, b) => b.avgEngagement - a.avgEngagement);
}
