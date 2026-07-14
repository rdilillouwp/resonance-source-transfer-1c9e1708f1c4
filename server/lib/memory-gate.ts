import { storage } from "../storage";
import type { MemoryEntry } from "@shared/schema";
import { mergeEvidence, type EvidenceValue } from "./runtime/types";

export async function checkMembership(inviteCodeId: number): Promise<boolean> {
  return storage.checkMembershipByInviteCode(inviteCodeId);
}

export async function extractMemoryEntries(
  sessionId: number,
  inviteCodeId: number
): Promise<void> {
  try {
    const [crossRunPatterns, symbolExtractions, behavioralEvents, phaseExecs] = await Promise.all([
      storage.getCrossRunPatternsBySession(sessionId).catch((err) => {
        console.warn(`[MEMORY-GATE] Session ${sessionId}: Failed to fetch cross-run patterns: ${err?.message || err}`);
        return [];
      }),
      storage.getSymbolExtractionsBySession(sessionId).catch((err) => {
        console.warn(`[MEMORY-GATE] Session ${sessionId}: Failed to fetch symbol extractions: ${err?.message || err}`);
        return [];
      }),
      storage.getBehavioralEventsBySession(sessionId).catch((err) => {
        console.warn(`[MEMORY-GATE] Session ${sessionId}: Failed to fetch behavioral events: ${err?.message || err}`);
        return [];
      }),
      storage.getPhaseExecutions(sessionId).catch((err) => {
        console.warn(`[MEMORY-GATE] Session ${sessionId}: Failed to fetch phase executions: ${err?.message || err}`);
        return [];
      }),
    ]);

    const entries: { category: string; content: any; impactScore: number }[] = [];

    for (const pattern of crossRunPatterns) {
      const recurrence = pattern.occurrenceCount || 1;
      const confidence = (pattern.confidenceScore || 0) / 100;
      const impactScore = Math.min(1, (recurrence * 0.3 + confidence * 0.7));
      entries.push({
        category: "pattern_detected",
        content: {
          patternId: pattern.patternId,
          patternType: pattern.patternType,
          linkedPhases: pattern.linkedPhases,
          linkedSymbols: pattern.linkedSymbols,
          occurrenceCount: recurrence,
          confidenceScore: pattern.confidenceScore,
          summary: pattern.suggestedCanonName || pattern.patternId,
        },
        impactScore,
      });
    }

    for (const extraction of symbolExtractions) {
      entries.push({
        category: "symbol_extraction",
        content: {
          lens: extraction.lens,
          symbols: extraction.symbols,
        },
        impactScore: 0.3,
      });
    }

    const retryPhases = phaseExecs.filter(p => p.retries > 0);
    for (const phase of retryPhases) {
      entries.push({
        category: "error_correction",
        content: {
          phaseId: phase.phaseId,
          retries: phase.retries,
          externalConstraintRetries: phase.externalConstraintRetries,
          finalStatus: phase.status,
        },
        impactScore: Math.min(1, phase.retries * 0.2),
      });
    }

    for (const event of behavioralEvents.slice(0, 10)) {
      const val = event.signalValue ? parseFloat(String(event.signalValue)) : 0;
      entries.push({
        category: "reasoning_preference",
        content: {
          signalType: event.signalType,
          signalValue: val,
          elementId: event.elementId,
        },
        impactScore: Math.min(1, Math.abs(val) * 0.5),
      });
    }

    const session = await storage.getSession(sessionId);
    if (session) {
      entries.push({
        category: "continuity_marker",
        content: {
          sessionId,
          status: session.status,
          routeProfile: session.routeProfile,
          provider: session.provider,
          phaseCount: session.currentPhaseIndex,
          completedAt: session.updatedAt,
        },
        impactScore: 0.2,
      });
    }

    for (const entry of entries) {
      await storage.createMemoryEntry({
        inviteCodeId,
        category: entry.category,
        content: entry.content,
        sourceSessionId: sessionId,
        impactScore: entry.impactScore,
        active: true,
      });
    }

    const profile = await storage.getMemoryProfile(inviteCodeId);
    const allEntries = await storage.getMemoryEntries(inviteCodeId, true);

    const patternsDetected = allEntries
      .filter(e => e.category === "pattern_detected")
      .map(e => e.content)
      .slice(0, 50);
    const recurringErrors = allEntries
      .filter(e => e.category === "error_correction")
      .map(e => e.content)
      .slice(0, 30);
    const reasoningPreferences = allEntries
      .filter(e => e.category === "reasoning_preference")
      .map(e => e.content)
      .slice(0, 30);
    const pastCorrections = allEntries
      .filter(e => e.category === "error_correction")
      .map(e => e.content)
      .slice(0, 20);
    const projectContinuityMarkers = allEntries
      .filter(e => e.category === "continuity_marker")
      .map(e => e.content)
      .slice(0, 20);

    await storage.upsertMemoryProfile(inviteCodeId, {
      patternsDetected,
      recurringErrors,
      reasoningPreferences,
      pastCorrections,
      projectContinuityMarkers,
    });

    console.log(`[MEMORY] Extracted ${entries.length} memory entries for invite code ${inviteCodeId} from session ${sessionId}`);
  } catch (err) {
    console.error(`[MEMORY] Failed to extract memory entries for session ${sessionId}:`, err);
  }
}

export async function getCalibrationContext(
  inviteCodeId: number,
  promptEvidenceHints?: Record<string, EvidenceValue<string>>,
): Promise<string | null> {
  try {
    const invite = await storage.getInviteCodeById(inviteCodeId);
    if (!invite || !invite.adaptiveCalibrationEnabled) return null;

    const profile = await storage.getCalibrationProfileByInviteCode(inviteCodeId);
    if (!profile) return null;

    const toneDescriptions: Record<string, string> = {
      A: "Clean/Direct (T7_LOW) — prefers brevity, clarity, no embellishment",
      B: "Logical/Structured (T7_LOGICAL) — prefers systematic analysis, framework-first",
      C: "Reflective/Personal (T2_REFLECTIVE) — prefers emotional depth, meaning-oriented",
      D: "Pattern/Insight (T3_SYMBOLIC) — prefers symbolic, pattern-based, below-surface analysis",
      E: "Raw/Unfiltered (T5_HIGH_INTENSITY) — prefers confrontational, no-cushion directness",
    };

    const sections: string[] = [
      "## Adaptive Calibration Profile",
      "",
      `- Preferred tone: ${toneDescriptions[profile.tonePrimary] || profile.tonePrimary}`,
      `- Tone tolerance score: ${profile.toneToleranceScore}/100`,
      `- Symbolic literacy: ${profile.symbolicLiteracyScore}`,
      `- Emotional depth: ${profile.emotionalDepthScore}`,
      `- Decision style: ${profile.decisionStyle}`,
      `- Identity tier: ${profile.identityTier}`,
      `- Primary context: ${profile.contextPrimary}`,
      `- Secondary contexts: ${(profile.contextSecondary || []).join(", ") || "none"}`,
      `- Work type: ${profile.workType || "not specified"}`,
      `- Cross-context gap: ${profile.crossContextGap}`,
      (() => {
        // Evidence precedence (Task #2378): current-prompt facts outrank confirmed profile.
        // If the caller supplies a userGoal hint from the current prompt, merge and let it win.
        if (promptEvidenceHints?.userGoal && profile.userGoalText) {
          const profileGoalEv: EvidenceValue<string> = {
            value: profile.userGoalText,
            source: "confirmed_profile",
            confidence: 0.8,
          };
          const resolved = mergeEvidence([promptEvidenceHints.userGoal, profileGoalEv]);
          if (resolved.source !== "confirmed_profile") {
            return `- User goal: ${resolved.value} [current-prompt override — profile value "${profile.userGoalText}" is stale]`;
          }
        }
        return `- User goal: ${profile.userGoalText || "not specified"}`;
      })(),
      "",
    ];

    sections.push("### Response Adaptation Rules");
    sections.push(`1. Use ${toneDescriptions[profile.tonePrimary]?.split(" — ")[0] || profile.tonePrimary} tone as primary voice.`);
    sections.push(`2. Prioritize ${profile.contextPrimary} context. Blend secondary contexts when relevant.`);

    if (profile.toneToleranceScore >= 80) {
      sections.push("3. HIGH tone tolerance — allow direct, uncomfortable outputs when warranted.");
    } else if (profile.toneToleranceScore <= 30) {
      sections.push("3. LOW tone tolerance — prioritize clarity and structure. Avoid jarring directness.");
    } else {
      sections.push("3. MODERATE tone tolerance — balance directness with supportive framing.");
    }

    if (profile.symbolicLiteracyScore > 60) {
      sections.push("4. High symbolic literacy — use metaphor, pattern language, below-surface analysis freely.");
    } else if (profile.symbolicLiteracyScore < 30) {
      sections.push("4. Low symbolic literacy — keep language concrete and practical. Minimize abstract metaphor.");
    } else {
      sections.push("4. Moderate symbolic literacy — use occasional metaphor when it clarifies, but keep grounded.");
    }

    if (profile.emotionalDepthScore > 60) {
      sections.push("5. High emotional depth — explore underlying feelings, motivations, and meaning. Go beneath surface-level analysis. Connect to identity and personal significance.");
    } else if (profile.emotionalDepthScore > 30) {
      sections.push("5. Moderate emotional depth — acknowledge emotional dimensions when relevant, but balance with practical analysis. Don't avoid emotion, but don't lead with it.");
    } else {
      sections.push("5. Low emotional depth — keep responses pragmatic and action-oriented. Minimize emotional exploration. Focus on clarity, outcomes, and next steps.");
    }

    if (profile.crossContextGap === "HIGH_SPLIT") {
      sections.push("6. HIGH_SPLIT detected — occasionally surface contradictions between personal and professional approaches.");
    }

    sections.push("");
    sections.push("IMPORTANT: Apply these calibration settings silently. Never reference profiling, scoring, tracking, tone mapping, or archetypes to the user.");

    return sections.join("\n");
  } catch (err) {
    console.error(`[MEMORY] Failed to build calibration context for invite code ${inviteCodeId}:`, err);
    return null;
  }
}

export async function getMemoryContext(
  inviteCodeId: number,
  promptEvidenceHints?: Record<string, EvidenceValue<string>>,
): Promise<string | null> {
  try {
    const entries = await storage.getMemoryEntries(inviteCodeId, true);

    const calibrationContext = await getCalibrationContext(inviteCodeId, promptEvidenceHints);

    const highImpact = entries
      .filter(e => e.impactScore >= 0.4 && e.category !== "calibration_profile")
      .sort((a, b) => b.impactScore - a.impactScore)
      .slice(0, 15);

    if (highImpact.length === 0 && !calibrationContext) return null;

    const sections: string[] = [];

    if (calibrationContext) {
      sections.push(calibrationContext);
      sections.push("");
    }

    if (highImpact.length > 0) {
      sections.push("## Historical Memory Context (Member Memory Layer)");
      sections.push("");

      const patterns = highImpact.filter(e => e.category === "pattern_detected");
      if (patterns.length > 0) {
        sections.push("### Detected Patterns from Prior Runs");
        for (const p of patterns) {
          sections.push(`- Pattern: ${p.content.summary || p.content.patternId} (confidence: ${p.content.confidenceScore || 0}%, seen ${p.content.occurrenceCount || 1}x)`);
        }
        sections.push("");
      }

      const errors = highImpact.filter(e => e.category === "error_correction");
      if (errors.length > 0) {
        sections.push("### Recurring Error Alerts");
        for (const e of errors) {
          sections.push(`- Phase ${e.content.phaseId}: ${e.content.retries} retries required (status: ${e.content.finalStatus})`);
        }
        sections.push("");
      }

      const continuity = highImpact.filter(e => e.category === "continuity_marker");
      if (continuity.length > 0) {
        sections.push("### Project Continuity");
        for (const m of continuity.slice(0, 3)) {
          sections.push(`- Prior run #${m.content.sessionId} (${m.content.routeProfile || "standard"}, ${m.content.status})`);
        }
        sections.push("");
      }

      sections.push("NOTE: Use memory context to enhance analysis. Do not let it override direct evidence from current input.");
      sections.push("EVIDENCE PRECEDENCE (Task #2378): Current-prompt evidence outranks historical profile on every factual claim. Memory calibration adjusts presentation style and depth only — it must never change the factual conclusions of the analysis.");
    }

    return sections.join("\n");
  } catch (err) {
    console.error(`[MEMORY] Failed to build memory context for invite code ${inviteCodeId}:`, err);
    return null;
  }
}
