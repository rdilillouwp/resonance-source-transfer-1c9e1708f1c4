// ═══════════════════════════════════════════════════════════════════════════
// BACKFILL: Advisory Artifact Repair — Task #1799
//
// One-time repair for sessions where publication_state = "advisory" but the
// persisted artifact_document has state = "withheld". This was caused by the
// three root causes (RC-A/RC-B/RC-C) fixed in Task #1796. New sessions
// handled correctly going forward; this script repairs historical rows.
//
// Strategy
// --------
// The standard `buildArtifactDocumentForSession` short-circuits on any
// persisted artifact that has `executiveVerdict` — which withheld documents
// do. To repair, this script ports the same RunContext-assembly logic but
// calls `buildArtifact` directly, bypassing the short-circuit.
//
// Idempotency
// -----------
// The candidate query filters for artifact_document->>'state' = 'withheld'
// AND publication_state = 'advisory'. A repaired session (state promoted to
// 'advisory') no longer matches, so re-running is a safe no-op for already-
// repaired sessions.
//
// Usage
// -----
//   npx tsx scripts/backfill-advisory-artifact-repair.ts --dry-run   # preview only
//   npx tsx scripts/backfill-advisory-artifact-repair.ts              # apply writes
// ═══════════════════════════════════════════════════════════════════════════

import { storage } from "../server/storage";
import { db } from "../server/db";
import { sessions } from "../shared/schema";
import { and, eq, sql } from "drizzle-orm";
import { buildArtifact, type RunContext } from "../server/lib/artifact-quality/build-artifact";
import { readBestDecisionPayloadFromUnknown } from "../shared/best-decision-payload";
import {
  assertV1MirrorMatchesV2,
  getCanonicalFinalAnswer,
  hasV2TerminalOutcome,
  getCanonicalPublicationState,
} from "../shared/v2-output-authority";
import type { ArtifactDocument, PublicationState } from "../shared/artifact-contract";

// ── helpers (mirrored from artifact-for-session.ts) ─────────────────────────

function asString(v: unknown): string | null {
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
}
function asNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter(x => typeof x === "string" && x.trim().length > 0) as string[];
}

function deriveRouteFamily(routeProfile: string | null): string {
  switch (routeProfile) {
    case "decision_ethics_tradeoff": return "ethics_tradeoff";
    case "ethics": return "ethics_tradeoff";
    case "structured_uncertainty":
    case "structured_uncertainty_resolution": return "structured_uncertainty";
    case "factual_lookup":
    case "factual": return "factual";
    case "decision_recommendation":
    case "decision": return "decision";
    default: return routeProfile ?? "decision";
  }
}

function derivePublicationState(ai: Record<string, unknown>): PublicationState {
  const raw =
    asString(getCanonicalPublicationState(ai)) ?? asString(ai.coherenceState);
  if (raw === "certified") return "certified";
  if (raw === "advisory") return "advisory";
  if (raw === "withheld") return "withheld";
  return "withheld";
}

function extractFirstSentence(text: string): string | null {
  const m = text.replace(/<!--[\s\S]*?-->/g, " ").match(/[^.!?]{8,200}[.!?]/);
  return m ? m[0].trim() : null;
}
function extractSecondSentence(text: string): string | null {
  const cleaned = text.replace(/<!--[\s\S]*?-->/g, " ");
  const matches = cleaned.match(/[^.!?]{8,200}[.!?]/g);
  return matches && matches.length > 1 ? matches[1].trim() : null;
}
function extractAction(text: string): string | null {
  const m = text.match(/(?:next action|recommended next action|recommended action)[:\s-]+([^\n.!?]+[.!?])/i);
  return m ? m[1].trim() : null;
}

// ── result types ─────────────────────────────────────────────────────────────

type RepairOutcome =
  | "repaired"       // artifact rebuilt and persisted with state !== 'withheld'
  | "null_stays"     // builder returned null — session still has no artifact
  | "still_withheld" // builder succeeded but artifact.state is still 'withheld'
  | "error";         // unexpected exception

interface BackfillStats {
  scanned: number;
  repaired: number;
  nullStays: number;
  stillWithheld: number;
  errors: number;
  errorSessionIds: number[];
  nullStaySessionIds: number[];
  stillWithheldSessionIds: number[];
  repairedSessionIds: number[];
}

// ── per-session repair ────────────────────────────────────────────────────────

async function repairSession(
  sessionId: number,
  dryRun: boolean,
): Promise<RepairOutcome> {
  try {
    const session = await storage.getSession(sessionId);
    if (!session) return "error";

    const ai = (session.adaptiveIntelligence as Record<string, unknown> | null) || {};

    // Mirror-match invariant (logs P0 in production, throws in dev).
    try {
      assertV1MirrorMatchesV2(ai, `backfill-advisory-repair:${sessionId}`);
    } catch {
      // In a backfill context we tolerate V1/V2 disagreement rather than
      // aborting — the builder will use whichever authority path resolves.
    }

    // Build finalAnswer using the same V2-first + synthFallback logic as
    // artifact-for-session.ts (Task #1780 Bug-B fix included).
    const v2Present = hasV2TerminalOutcome(ai);
    const canonicalAnswer = asString(getCanonicalFinalAnswer(ai));
    const v2PublicationState = v2Present ? derivePublicationState(ai) : null;
    const rawSynth = typeof session.synthesizedOutput === "string"
      ? session.synthesizedOutput.trim()
      : null;
    const synthIsSubstantive = rawSynth !== null && rawSynth.length >= 200;
    const synthFallback =
      v2Present && !canonicalAnswer && v2PublicationState !== "withheld" && synthIsSubstantive
        ? rawSynth
        : null;
    const finalAnswer = canonicalAnswer
      ?? synthFallback
      ?? (!v2Present ? asString(session.synthesizedOutput) : null);

    if (!finalAnswer) {
      return "null_stays";
    }

    const publicationState = derivePublicationState(ai);
    const routeProfile = asString(ai.routeProfile);
    const routeFamily = deriveRouteFamily(routeProfile);

    const snapshot = readBestDecisionPayloadFromUnknown(ai.bestDecisionPayload);

    const conclusion =
      (snapshot?.conclusion)
      ?? asString((ai as Record<string, unknown>).publicConclusionSentence)
      ?? extractFirstSentence(finalAnswer)
      ?? "Decision not available.";
    const why =
      (snapshot?.rationale)
      ?? asString((ai as Record<string, unknown>).publicWhySentence)
      ?? extractSecondSentence(finalAnswer)
      ?? "Reason not available.";
    const recommendedAction =
      (snapshot?.action)
      ?? asString((ai as Record<string, unknown>).publicRecommendedAction)
      ?? asString((ai as Record<string, unknown>).recommendedAction)
      ?? extractAction(finalAnswer)
      ?? "Hold pending further review.";

    const confidenceScore =
      asNumber(ai.confidenceScore) ?? asNumber(ai.confidence) ?? 0.5;

    const ctx: RunContext = {
      runId: String(session.id),
      verifyId: asString((session as Record<string, unknown>).verifyId)
        ?? asString((session as Record<string, unknown>).certificateHash)
        ?? `run-${session.id}`,
      routeFamily,
      publicationState,
      conclusion,
      why,
      recommendedAction,
      alternatives: asStringArray((ai as Record<string, unknown>).alternatives),
      verifyBeforeActing: asStringArray((ai as Record<string, unknown>).verifyBeforeActing),
      confidenceScore,
      missingInputs: asStringArray((ai as Record<string, unknown>).insufficiencyNotes),
      supportSignals: asStringArray((ai as Record<string, unknown>).supportSignals),
      weaknessSignals: asStringArray((ai as Record<string, unknown>).weaknessSignals),
      unresolvedContradictions: asStringArray((ai as Record<string, unknown>).unresolvedContradictions),
      assumptions: asStringArray((ai as Record<string, unknown>).assumptions),
      validationChecks: asStringArray((ai as Record<string, unknown>).validationChecks),
      futureDependent: !!(ai as Record<string, unknown>).futureDependent,
      falsifiabilityCondition: asString((ai as Record<string, unknown>).falsifiabilityCondition) ?? undefined,
      falsifiabilityTimeframe: asString((ai as Record<string, unknown>).falsifiabilityTimeframe) ?? undefined,
      synthesizedOutput: finalAnswer ?? undefined,
    };

    let document: ArtifactDocument | null = null;
    try {
      document = buildArtifact(ctx).artifact;
    } catch (err: unknown) {
      console.warn(
        `[backfill-advisory-repair] buildArtifact failed for session ${sessionId}:`,
        err instanceof Error ? err.message : String(err),
      );
      return "null_stays";
    }

    if (!document) return "null_stays";

    if (document.state === "withheld") {
      return "still_withheld";
    }

    if (!dryRun) {
      const f = document.executiveVerdict.falsifiability;
      await storage.updateSessionArtifactDocument(sessionId, document, {
        condition: f?.condition ?? null,
        timeframe: f?.timeframe ?? null,
        conclusionId: f?.conclusionId ?? null,
      });
    }

    return "repaired";
  } catch (err: unknown) {
    console.error(
      `[backfill-advisory-repair] unexpected error for session ${sessionId}:`,
      err instanceof Error ? err.message : String(err),
    );
    return "error";
  }
}

// ── main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");

  console.log(
    `[backfill-advisory-repair] mode=${dryRun ? "DRY-RUN" : "APPLY"} — ` +
    `querying sessions where publication_state='advisory' AND artifact_document->>'state'='withheld'`,
  );

  // Find all sessions where the advisory session still has a withheld artifact.
  // Idempotent: repaired sessions have artifact_document->>'state' != 'withheld'
  // and will not appear here on re-runs.
  const rows = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.publicationState, "advisory"),
        sql`${sessions.artifactDocument}->>'state' = 'withheld'`,
      ),
    );

  const stats: BackfillStats = {
    scanned: rows.length,
    repaired: 0,
    nullStays: 0,
    stillWithheld: 0,
    errors: 0,
    errorSessionIds: [],
    nullStaySessionIds: [],
    stillWithheldSessionIds: [],
    repairedSessionIds: [],
  };

  console.log(`[backfill-advisory-repair] found ${rows.length} candidate session(s)`);

  for (const row of rows) {
    const outcome = await repairSession(row.id, dryRun);
    switch (outcome) {
      case "repaired":
        stats.repaired++;
        stats.repairedSessionIds.push(row.id);
        break;
      case "null_stays":
        stats.nullStays++;
        stats.nullStaySessionIds.push(row.id);
        break;
      case "still_withheld":
        stats.stillWithheld++;
        stats.stillWithheldSessionIds.push(row.id);
        break;
      case "error":
        stats.errors++;
        stats.errorSessionIds.push(row.id);
        break;
    }
  }

  const summary = {
    mode: dryRun ? "DRY-RUN" : "APPLY",
    scanned: stats.scanned,
    repaired: stats.repaired,
    nullStays: stats.nullStays,
    stillWithheld: stats.stillWithheld,
    errors: stats.errors,
    ...(stats.repairedSessionIds.length > 0 && { repairedSessionIds: stats.repairedSessionIds }),
    ...(stats.nullStaySessionIds.length > 0 && { nullStaySessionIds: stats.nullStaySessionIds }),
    ...(stats.stillWithheldSessionIds.length > 0 && { stillWithheldSessionIds: stats.stillWithheldSessionIds }),
    ...(stats.errorSessionIds.length > 0 && { errorSessionIds: stats.errorSessionIds }),
  };

  console.log(`[backfill-advisory-repair] done:\n${JSON.stringify(summary, null, 2)}`);

  if (dryRun && stats.scanned > 0) {
    console.log(
      `[backfill-advisory-repair] re-run without --dry-run to apply ${stats.scanned} repair(s)`,
    );
  }

  if (stats.errors > 0) {
    process.exit(1);
  }
}

main().then(() => process.exit(0)).catch((e) => {
  console.error("[backfill-advisory-repair] fatal:", e);
  process.exit(1);
});
