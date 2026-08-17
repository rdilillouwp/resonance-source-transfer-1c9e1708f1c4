import type { BehavioralEvent, ResearchCitation } from "@shared/schema";

export interface PsychologicalSignal {
  signalType: string;
  psychologicalState: string;
  intensity: number;
  researchSupport: string | null;
  citationId: number | null;
}

export interface AggregatedBehavioralProfile {
  totalViewDuration: number;
  avgHoverTime: number;
  scrollPauseCount: number;
  clickThroughCount: number;
  saveCount: number;
  shareCount: number;
  repeatViewCount: number;
  abandonmentDetected: boolean;
  engagementScore: number;
  conversionScore: number;
  psychologicalSignals: PsychologicalSignal[];
}

const SIGNAL_PSYCHOLOGY_MAP: Record<string, { state: string; intensityMultiplier: number }> = {
  "view_duration": { state: "sustained_attention", intensityMultiplier: 1.0 },
  "hover_time": { state: "curiosity_tension", intensityMultiplier: 1.5 },
  "scroll_pause": { state: "cognitive_engagement", intensityMultiplier: 1.2 },
  "click_through": { state: "active_interest", intensityMultiplier: 2.0 },
  "save_bookmark": { state: "value_recognition", intensityMultiplier: 2.5 },
  "share": { state: "social_validation_impulse", intensityMultiplier: 3.0 },
  "repeat_view": { state: "resonance_seeking", intensityMultiplier: 2.0 },
  "abandonment": { state: "dissonance_avoidance", intensityMultiplier: -1.5 },
  "rapid_scroll": { state: "scanning_impatience", intensityMultiplier: -0.5 },
  "element_focus": { state: "selective_attention", intensityMultiplier: 1.3 },
  "cursor_hesitation": { state: "decision_conflict", intensityMultiplier: 1.8 },
  "zoom_behavior": { state: "detail_seeking", intensityMultiplier: 1.6 },
};

function findResearchSupport(
  psychState: string,
  citations: ResearchCitation[]
): { support: string | null; citationId: number | null } {
  const stateKeywords: Record<string, string[]> = {
    "sustained_attention": ["attention", "sustained", "focus", "engagement", "visual attention"],
    "curiosity_tension": ["curiosity", "hover", "exploration", "information seeking"],
    "cognitive_engagement": ["cognitive", "engagement", "processing", "comprehension"],
    "active_interest": ["interest", "click", "motivation", "approach behavior"],
    "value_recognition": ["value", "bookmark", "memory", "retention"],
    "social_validation_impulse": ["social", "sharing", "validation", "contagion"],
    "resonance_seeking": ["resonance", "repetition", "familiarity", "preference"],
    "dissonance_avoidance": ["avoidance", "dissonance", "abandonment", "aversion"],
    "scanning_impatience": ["scanning", "impatience", "attention deficit", "browsing"],
    "selective_attention": ["selective", "attention", "focus", "salience"],
  };

  const keywords = stateKeywords[psychState] || [psychState];

  for (const citation of citations) {
    const searchText = `${citation.paperTitle} ${citation.abstractExcerpt || ""}`.toLowerCase();
    const matchCount = keywords.filter(kw => searchText.includes(kw)).length;
    if (matchCount >= 1) {
      return {
        support: `${citation.paperTitle} (${citation.authors.slice(0, 2).join(", ")}${citation.year ? `, ${citation.year}` : ""})`,
        citationId: citation.id,
      };
    }
  }

  return { support: null, citationId: null };
}

export function mapSignalsToPsychology(
  events: BehavioralEvent[],
  citations: ResearchCitation[]
): AggregatedBehavioralProfile {
  let totalViewDuration = 0;
  let totalHoverTime = 0;
  let hoverCount = 0;
  let scrollPauseCount = 0;
  let clickThroughCount = 0;
  let saveCount = 0;
  let shareCount = 0;
  let repeatViewCount = 0;
  let abandonmentDetected = false;

  for (const event of events) {
    const val = parseFloat(event.signalValue || "0");
    switch (event.signalType) {
      case "view_duration":
        totalViewDuration += val;
        break;
      case "hover_time":
        totalHoverTime += val;
        hoverCount++;
        break;
      case "scroll_pause":
        scrollPauseCount++;
        break;
      case "click_through":
        clickThroughCount++;
        break;
      case "save_bookmark":
        saveCount++;
        break;
      case "share":
        shareCount++;
        break;
      case "repeat_view":
        repeatViewCount++;
        break;
      case "abandonment":
        abandonmentDetected = true;
        break;
    }
  }

  const avgHoverTime = hoverCount > 0 ? totalHoverTime / hoverCount : 0;

  const psychSignals: PsychologicalSignal[] = [];
  const signalCounts: Record<string, number> = {};

  for (const event of events) {
    signalCounts[event.signalType] = (signalCounts[event.signalType] || 0) + 1;
  }

  for (const [signalType, count] of Object.entries(signalCounts)) {
    const mapping = SIGNAL_PSYCHOLOGY_MAP[signalType];
    if (!mapping) continue;

    const intensity = Math.min(10, Math.round(count * Math.abs(mapping.intensityMultiplier)));
    const { support, citationId } = findResearchSupport(mapping.state, citations);

    psychSignals.push({
      signalType,
      psychologicalState: mapping.state,
      intensity: mapping.intensityMultiplier < 0 ? -intensity : intensity,
      researchSupport: support,
      citationId,
    });
  }

  const positiveSignals = psychSignals.filter(s => s.intensity > 0).reduce((sum, s) => sum + s.intensity, 0);
  const negativeSignals = Math.abs(psychSignals.filter(s => s.intensity < 0).reduce((sum, s) => sum + s.intensity, 0));
  const engagementScore = Math.min(10, Math.max(1, Math.round((positiveSignals - negativeSignals / 2) / Math.max(psychSignals.length, 1) * 2)));

  const conversionSignals = saveCount * 3 + shareCount * 4 + clickThroughCount * 2;
  const conversionScore = Math.min(10, Math.max(1, Math.round(conversionSignals / 2)));

  return {
    totalViewDuration,
    avgHoverTime,
    scrollPauseCount,
    clickThroughCount,
    saveCount,
    shareCount,
    repeatViewCount,
    abandonmentDetected,
    engagementScore,
    conversionScore,
    psychologicalSignals: psychSignals,
  };
}
