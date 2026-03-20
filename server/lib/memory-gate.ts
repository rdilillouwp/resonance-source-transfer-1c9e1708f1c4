import { storage } from "../storage";
import type { MemoryEntry } from "@shared/schema";

export async function checkMembership(inviteCodeId: number): Promise<boolean> {
  return storage.checkMembershipByInviteCode(inviteCodeId);
}

export async function extractMemoryEntries(
  sessionId: number,
  inviteCodeId: number
): Promise<void> {
  try {
    const [crossRunPatterns, symbolExtractions, behavioralEvents, phaseExecs] = await Promise.all([
      storage.getCrossRunPatternsBySession(sessionId).catch(() => []),
      storage.getSymbolExtractionsBySession(sessionId).catch(() => []),
      storage.getBehavioralEventsBySession(sessionId).catch(() => []),
      storage.getPhaseExecutions(sessionId).catch(() => []),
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
      patternsDetected: patternsDetected as any,
      recurringErrors: recurringErrors as any,
      reasoningPreferences: reasoningPreferences as any,
      pastCorrections: pastCorrections as any,
      projectContinuityMarkers: projectContinuityMarkers as any,
    });

    console.log(`[MEMORY] Extracted ${entries.length} memory entries for invite code ${inviteCodeId} from session ${sessionId}`);
  } catch (err) {
    console.error(`[MEMORY] Failed to extract memory entries for session ${sessionId}:`, err);
  }
}

export async function getMemoryContext(inviteCodeId: number): Promise<string | null> {
  try {
    const entries = await storage.getMemoryEntries(inviteCodeId, true);
    if (entries.length === 0) return null;

    const highImpact = entries
      .filter(e => e.impactScore >= 0.4)
      .sort((a, b) => b.impactScore - a.impactScore)
      .slice(0, 15);

    if (highImpact.length === 0) return null;

    const sections: string[] = [
      "## Historical Memory Context (Member Memory Layer)",
      "",
    ];

    const patterns = highImpact.filter(e => e.category === "pattern_detected");
    if (patterns.length > 0) {
      sections.push("### Detected Patterns from Prior Runs");
      for (const p of patterns) {
        const c = p.content as any;
        sections.push(`- Pattern: ${c.summary || c.patternId} (confidence: ${c.confidenceScore || 0}%, seen ${c.occurrenceCount || 1}x)`);
      }
      sections.push("");
    }

    const errors = highImpact.filter(e => e.category === "error_correction");
    if (errors.length > 0) {
      sections.push("### Recurring Error Alerts");
      for (const e of errors) {
        const c = e.content as any;
        sections.push(`- Phase ${c.phaseId}: ${c.retries} retries required (status: ${c.finalStatus})`);
      }
      sections.push("");
    }

    const continuity = highImpact.filter(e => e.category === "continuity_marker");
    if (continuity.length > 0) {
      sections.push("### Project Continuity");
      for (const m of continuity.slice(0, 3)) {
        const c = m.content as any;
        sections.push(`- Prior run #${c.sessionId} (${c.routeProfile || "standard"}, ${c.status})`);
      }
      sections.push("");
    }

    sections.push("NOTE: Use memory context to enhance analysis — do not let it override direct evidence from current input.");

    return sections.join("\n");
  } catch (err) {
    console.error(`[MEMORY] Failed to build memory context for invite code ${inviteCodeId}:`, err);
    return null;
  }
}
