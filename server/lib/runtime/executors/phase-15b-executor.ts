import { storage } from "../../../storage";
import { queryAcademicResearch, extractSymbolicTermsFromSession } from "../../intelligence/research-data-service";
import { mapSignalsToPsychology } from "../../intelligence/signal-psychology-mapper";
import { correlateSymbolsWithBehavior } from "../../intelligence/symbol-behavior-correlator";
import { logSessionEvent } from "../audit-logger";
import { callModel } from "../providers";
import type { ResearchCitation } from "@shared/schema";
import { sessions } from "@shared/schema";
import { eq } from "drizzle-orm";
import { db } from "../../../db";

// Task #2259 — Structural type lock (not a runtime check): the publishable
// candidate-body columns on `sessions` are `synthesizedOutput` and
// `standardOutput` (see `pickFinalAnswerCandidate` in
// `resolve-terminal-outcome.ts`). Phase-15b runs BEFORE synthesis and must
// never be able to write either column via its own raw `db.update` below —
// doing so would let a session that crashes right after this write leave an
// unarbitrated body in the field the truth-integrity gate reads. Omitting
// them from this type means any future attempt to add
// `synthesizedOutput`/`standardOutput` to the update object fails
// `npx tsc --noEmit` instead of silently reopening the crash window.
type Phase15BSessionUpdate = Partial<
  Omit<typeof sessions.$inferInsert, "synthesizedOutput" | "standardOutput">
>;

interface Phase15BInput {
  sessionId: number;
  symbolStack: string[];
  toneCodes: string[];
  archetypes: string[];
}

interface Phase15BResult {
  symbolicStrength: number;
  emotionalAlignment: number;
  identityResonance: number;
  behavioralConfirmation: number;
  combinedScore: number;
  researchCitations: Array<{
    title: string;
    authors: string[];
    year: number | null;
    source: string;
    relevanceScore: number;
  }>;
  researchBackedDimensions: Record<string, string[]>;
}

export async function executePhase15B(input: Phase15BInput): Promise<Phase15BResult> {
  const { sessionId, symbolStack, toneCodes, archetypes } = input;

  await logSessionEvent(sessionId, "phase_15b_started", {
    symbolCount: symbolStack.length,
    toneCount: toneCodes.length,
    archetypeCount: archetypes.length,
  });

  const searchTerms = extractSymbolicTermsFromSession(symbolStack, toneCodes, archetypes);
  let citations: ResearchCitation[] = [];
  const [researchResult, behavioralEvents] = await Promise.all([
    queryAcademicResearch(searchTerms, sessionId).catch((err: unknown) => {
      logSessionEvent(sessionId, "phase_15b_research_error", { error: err instanceof Error ? err.message : String(err) });
      return [] as ResearchCitation[];
    }),
    storage.getBehavioralEventsBySession(sessionId),
  ]);
  citations = researchResult;
  const behavioralProfile = mapSignalsToPsychology(behavioralEvents, citations);

  const behaviorConfidence = computeBehaviorConfidence(behavioralEvents.length, behavioralProfile);

  let symbolicStrength = computeSymbolicStrength(symbolStack, citations, behaviorConfidence);
  let emotionalAlignment = computeEmotionalAlignment(toneCodes, behavioralProfile, citations, behaviorConfidence);
  let identityResonance = computeIdentityResonance(archetypes, behavioralProfile, citations, behaviorConfidence);
  let behavioralConfirmation = computeBehavioralConfirmation(behavioralProfile, citations, behaviorConfidence);

  const combinedScore = Math.round(
    (symbolicStrength * 0.25) +
    (emotionalAlignment * 0.25) +
    (identityResonance * 0.20) +
    (behavioralConfirmation * 0.30)
  );

  const researchBackedDimensions: Record<string, string[]> = {
    symbolicStrength: [],
    emotionalAlignment: [],
    identityResonance: [],
    behavioralConfirmation: [],
  };

  for (const citation of citations) {
    const text = `${citation.paperTitle} ${citation.abstractExcerpt || ""}`.toLowerCase();
    if (text.includes("symbol") || text.includes("archetype") || text.includes("metaphor")) {
      researchBackedDimensions.symbolicStrength.push(citation.paperTitle);
    }
    if (text.includes("emotion") || text.includes("tone") || text.includes("affect")) {
      researchBackedDimensions.emotionalAlignment.push(citation.paperTitle);
    }
    if (text.includes("identity") || text.includes("self") || text.includes("persona")) {
      researchBackedDimensions.identityResonance.push(citation.paperTitle);
    }
    if (text.includes("behavior") || text.includes("behaviour") || text.includes("engagement") || text.includes("attention")) {
      researchBackedDimensions.behavioralConfirmation.push(citation.paperTitle);
    }
  }

  let aiSynthesis: string | null = null;
  try {
    const synthesisPrompt = buildSynthesisPrompt(symbolStack, toneCodes, archetypes, behavioralProfile, citations, {
      symbolicStrength, emotionalAlignment, identityResonance, behavioralConfirmation, combinedScore
    });
    const result = await callModel({
      provider: "openai",
      role: "phase_15b_behavioral_resonance",
      messages: [{ role: "system", content: "You are a behavioral resonance analyst synthesizing symbolic structure, user behavioral data, and academic research into a brief resonance assessment." }, { role: "user", content: synthesisPrompt }],
      maxTokens: 500,
      skipInspection: false,
    });
    aiSynthesis = result.output || null;
  } catch (err: unknown) {
    await logSessionEvent(sessionId, "phase_15b_ai_synthesis_error", { error: err instanceof Error ? err.message : String(err) });
  }

  try {
    const existing = await storage.getBehavioralResonanceScore(sessionId);
    if (existing) {
      await storage.updateBehavioralResonanceScore(sessionId, {
        symbolicStrength,
        emotionalAlignment,
        identityResonance,
        behavioralConfirmation,
        combinedScore,
        researchBackedDimensions,
        citationIds: citations.map(c => c.id),
      });
    } else {
      await storage.createBehavioralResonanceScore({
        sessionId,
        symbolicStrength,
        emotionalAlignment,
        identityResonance,
        behavioralConfirmation,
        combinedScore,
        researchBackedDimensions,
        citationIds: citations.map(c => c.id),
      });
    }
  } catch (err: unknown) {
    await logSessionEvent(sessionId, "phase_15b_score_save_error", { error: err instanceof Error ? err.message : String(err) });
  }

  try {
    const behavioralSignalsSummary: Record<string, number> = {};
    for (const evt of behavioralEvents) {
      behavioralSignalsSummary[evt.signalType] = (behavioralSignalsSummary[evt.signalType] || 0) + 1;
    }
    // Task #2259 — phase-15b writes only its own diagnostic/behavioral fields
    // here. `synthesizedOutput` / `standardOutput` are the two fields the
    // truth-integrity gate arbitrates over (`ades-containment.ts` §"only
    // place"; see `resolve-terminal-outcome.ts`'s `pickFinalAnswerCandidate`).
    // `Phase15BSessionUpdate` locks this write to a field set that
    // structurally EXCLUDES both, so a future edit that tries to smuggle a
    // publishable-body write into this raw update becomes a compile error
    // instead of a silent pre-arbitration crash-window bypass.
    const phase15bUpdate: Phase15BSessionUpdate = {
      symbolStack: symbolStack,
      toneCode: toneCodes,
      archetypePrediction: archetypes,
      behavioralSignals: behavioralSignalsSummary,
      researchCitations: citations.map(c => ({ id: c.id, title: c.paperTitle, source: c.sourceApi })),
      engagementScore: behavioralProfile.engagementScore,
      conversionScore: behavioralProfile.conversionScore,
      resonanceRating: combinedScore,
      updatedAt: new Date(),
    };
    await db.update(sessions).set(phase15bUpdate).where(eq(sessions.id, sessionId));
  } catch (err: unknown) {
    await logSessionEvent(sessionId, "phase_15b_session_update_error", { error: err instanceof Error ? err.message : String(err) });
  }

  correlateSymbolsWithBehavior(
    sessionId,
    symbolStack,
    toneCodes[0] || null,
    archetypes[0] || null,
    behavioralProfile,
    citations
  ).catch((e: unknown) => console.warn(`[PHASE-15B] correlateSymbolsWithBehavior failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));

  await logSessionEvent(sessionId, "phase_15b_completed", {
    symbolicStrength,
    emotionalAlignment,
    identityResonance,
    behavioralConfirmation,
    combinedScore,
    citationCount: citations.length,
    behavioralEventCount: behavioralEvents.length,
    behaviorConfidence,
    researchWeight: +(1 - behaviorConfidence).toFixed(2),
    behaviorWeight: +behaviorConfidence.toFixed(2),
    scoringWeights: { symbolicStrength: 0.25, emotionalAlignment: 0.25, identityResonance: 0.20, behavioralConfirmation: 0.30 },
    aiSynthesis: aiSynthesis ? aiSynthesis.slice(0, 500) : null,
  });

  return {
    symbolicStrength,
    emotionalAlignment,
    identityResonance,
    behavioralConfirmation,
    combinedScore,
    researchCitations: citations.map(c => ({
      title: c.paperTitle,
      authors: c.authors,
      year: c.year,
      source: c.sourceApi,
      relevanceScore: c.relevanceScore,
    })),
    researchBackedDimensions,
  };
}

function computeBehaviorConfidence(eventCount: number, profile: ReturnType<typeof mapSignalsToPsychology>): number {
  const highValueActions = profile.saveCount + profile.shareCount + profile.repeatViewCount;
  const actionBonus = Math.min(0.2, highValueActions * 0.05);

  if (eventCount === 0) return 0;
  if (eventCount <= 5) return 0.15 + actionBonus;
  if (eventCount <= 15) return 0.30 + actionBonus;
  if (eventCount <= 30) return 0.50 + actionBonus;
  if (eventCount <= 50) return 0.65 + actionBonus;
  return Math.min(0.85, 0.70 + actionBonus);
}

function blendScores(behaviorScore: number, researchScore: number, behaviorConfidence: number): number {
  const researchWeight = 1 - behaviorConfidence;
  const behaviorWeight = behaviorConfidence;

  if (behaviorConfidence === 0) return researchScore;

  return Math.round(researchScore * researchWeight + behaviorScore * behaviorWeight);
}

function computeSymbolicStrength(symbols: string[], citations: ResearchCitation[], behaviorConfidence: number): number {
  let baseScore = Math.min(5, symbols.length);
  const symbolDiversity = new Set(symbols.map(s => s.toLowerCase())).size;
  baseScore += Math.min(3, Math.floor(symbolDiversity / 3));

  let researchScore = baseScore;
  const symbolCitations = citations.filter(c => {
    const text = `${c.paperTitle} ${c.abstractExcerpt || ""}`.toLowerCase();
    return text.includes("symbol") || text.includes("archetype") || text.includes("metaphor");
  });
  if (symbolCitations.length > 0) researchScore += 2;
  if (symbolCitations.length > 3) researchScore += 1;

  return Math.min(10, Math.max(1, blendScores(baseScore, researchScore, behaviorConfidence)));
}

function computeEmotionalAlignment(
  toneCodes: string[],
  profile: ReturnType<typeof mapSignalsToPsychology>,
  citations: ResearchCitation[],
  behaviorConfidence: number
): number {
  let researchScore = 3;
  if (toneCodes.length > 0) researchScore += 2;
  const emotionCitations = citations.filter(c => {
    const text = `${c.paperTitle} ${c.abstractExcerpt || ""}`.toLowerCase();
    return text.includes("emotion") || text.includes("affect") || text.includes("mood");
  });
  if (emotionCitations.length > 0) researchScore += 2;
  if (emotionCitations.length > 3) researchScore += 1;

  let behaviorScore = 3;
  if (toneCodes.length > 0) behaviorScore += 1;
  const positiveStates = profile.psychologicalSignals.filter(s => s.intensity > 0);
  behaviorScore += Math.min(4, positiveStates.length);
  if (profile.abandonmentDetected) behaviorScore -= 2;

  return Math.min(10, Math.max(1, blendScores(behaviorScore, researchScore, behaviorConfidence)));
}

function computeIdentityResonance(
  archetypes: string[],
  profile: ReturnType<typeof mapSignalsToPsychology>,
  citations: ResearchCitation[],
  behaviorConfidence: number
): number {
  let researchScore = 2;
  if (archetypes.length > 0) researchScore += 3;
  const identityCitations = citations.filter(c => {
    const text = `${c.paperTitle} ${c.abstractExcerpt || ""}`.toLowerCase();
    return text.includes("identity") || text.includes("self-concept") || text.includes("persona");
  });
  if (identityCitations.length > 0) researchScore += 2;
  if (identityCitations.length > 3) researchScore += 1;

  let behaviorScore = 2;
  if (archetypes.length > 0) behaviorScore += 1;
  const identitySignals = profile.psychologicalSignals.filter(s =>
    s.psychologicalState === "resonance_seeking" || s.psychologicalState === "value_recognition"
  );
  behaviorScore += Math.min(4, identitySignals.length * 2);
  if (profile.repeatViewCount > 0) behaviorScore += 1;

  return Math.min(10, Math.max(1, blendScores(behaviorScore, researchScore, behaviorConfidence)));
}

function computeBehavioralConfirmation(
  profile: ReturnType<typeof mapSignalsToPsychology>,
  citations: ResearchCitation[],
  behaviorConfidence: number
): number {
  let researchScore = 3;
  const behaviorCitations = citations.filter(c => {
    const text = `${c.paperTitle} ${c.abstractExcerpt || ""}`.toLowerCase();
    return text.includes("behavior") || text.includes("behaviour") || text.includes("engagement") || text.includes("attention");
  });
  if (behaviorCitations.length > 0) researchScore += 3;
  if (behaviorCitations.length > 3) researchScore += 2;

  let behaviorScore = profile.engagementScore;
  if (profile.saveCount > 0) behaviorScore += 2;
  if (profile.shareCount > 0) behaviorScore += 2;
  if (profile.repeatViewCount > 0) behaviorScore += 1;
  if (profile.abandonmentDetected) behaviorScore -= 2;
  const hasHesitation = profile.psychologicalSignals.some(s => s.psychologicalState === "decision_conflict");
  const hasZoom = profile.psychologicalSignals.some(s => s.psychologicalState === "detail_seeking");
  if (hasHesitation) behaviorScore += 1;
  if (hasZoom) behaviorScore += 1;

  return Math.min(10, Math.max(1, blendScores(behaviorScore, researchScore, behaviorConfidence)));
}

function buildSynthesisPrompt(
  symbols: string[],
  toneCodes: string[],
  archetypes: string[],
  profile: ReturnType<typeof mapSignalsToPsychology>,
  citations: ResearchCitation[],
  scores: { symbolicStrength: number; emotionalAlignment: number; identityResonance: number; behavioralConfirmation: number; combinedScore: number }
): string {
  const citationSummary = citations.slice(0, 5).map(c => `- "${c.paperTitle}" (${c.sourceApi}, relevance: ${c.relevanceScore})`).join("\n");
  const psychStates = profile.psychologicalSignals.slice(0, 8).map(s => `${s.psychologicalState} (${s.intensity > 0 ? "positive" : "negative"})`).join(", ");
  return `Synthesize the following resonance data into a 2-3 sentence assessment:

Symbolic Structure: ${symbols.slice(0, 10).join(", ")}
Tone Codes: ${toneCodes.join(", ") || "none detected"}
Archetypes: ${archetypes.join(", ") || "none detected"}

Behavioral Signals: engagement=${profile.engagementScore}/10, saves=${profile.saveCount}, shares=${profile.shareCount}, repeats=${profile.repeatViewCount}, abandoned=${profile.abandonmentDetected}
Psychological States: ${psychStates || "none observed"}

Research Support (${citations.length} papers):
${citationSummary || "No research citations available."}

Computed Scores: symbolic=${scores.symbolicStrength}/10, emotional=${scores.emotionalAlignment}/10, identity=${scores.identityResonance}/10, behavioral=${scores.behavioralConfirmation}/10, combined=${scores.combinedScore}/10

Briefly describe what the behavioral data reveals about the user's resonance with the symbolic content, referencing any research support.`;
}
