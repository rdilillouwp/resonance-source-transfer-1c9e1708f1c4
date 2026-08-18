// ═══════════════════════════════════════════════════════════════════════════
// ARTIFACT FOR SESSION — Task #960
//
// Builds a typed `ArtifactDocument` from a persisted session. Mirrors the
// integration shape of `buildPublicResponseForSession`: read session state
// + audit logs, derive a public-safe `RunContext`, hand off to the
// deterministic builder in `server/lib/artifact-quality/build-artifact.ts`,
// and return the validated document (or null when we cannot defensibly
// produce one).
//
// Notes:
//   - This helper is read-only.
//   - When the session does not exist, has no resolved final answer, or
//     the artifact builder rejects the inputs (fail-closed), this returns
//     null and callers fall back to the legacy public-response renderer.
//   - Deliberately conservative: missing signals → ADVISORY/WITHHELD, never
//     fabricated CERTIFIED.
// ═══════════════════════════════════════════════════════════════════════════

import { storage } from "../../../storage";
import { buildArtifact, type RunContext } from "../../artifact-quality/build-artifact";
import type { ArtifactDocument, PublicationState } from "../../../../shared/artifact-contract";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import { resolveCanonicalPublicDelivery } from "../canonical-public-delivery";

function asString(v: unknown): string | null {
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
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

export async function buildArtifactDocumentForSession(
  sessionId: number,
): Promise<ArtifactDocument | null> {
  if (!Number.isFinite(sessionId)) return null;
  const session = await storage.getSession(sessionId);
  if (!session) return null;

  // Public artifacts are derived views of the immutable publication, never an
  // alternate answer authority.  A persisted artifact created before the
  // terminal decision cannot be trusted because it has no decision-ID/body-hash
  // binding, so always resolve and rebuild from the active canonical record.
  const activePublication = await storage.getActivePublicationRecord(sessionId);
  const delivery = resolveCanonicalPublicDelivery(session, activePublication);
  if (delivery.kind !== "deliverable") return null;

  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
  const finalAnswer = delivery.body;
  const publicationState: PublicationState = delivery.publicationState;
  const routeProfile = asString((session as Record<string, unknown>).routeProfile)
    ?? asString(ai.routeProfile);
  const routeFamily = deriveRouteFamily(routeProfile);

  // Answer-bearing artifact fields are derived only from the exact immutable
  // publication body. AI mirrors, bestDecisionPayload, phase output, and
  // pre-terminal artifact fields are evidence, not alternate public-answer
  // authorities; any of them may intentionally remain stale after rejection.
  const conclusion =
    extractFirstSentence(finalAnswer)
    ?? "Decision not available.";
  const why =
    extractSecondSentence(finalAnswer)
    ?? "Reason not available.";
  const recommendedAction =
    extractAction(finalAnswer)
    ?? "Hold pending further review.";

  const confidenceScore = publicationState === "certified" ? 0.8 : 0.5;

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
    alternatives: [],
    verifyBeforeActing: [],
    confidenceScore,
    missingInputs: [],
    supportSignals: [],
    weaknessSignals: [],
    unresolvedContradictions: [],
    assumptions: [],
    validationChecks: [],
    futureDependent: false,
    // RC-A/RC-C: pass the canonical synthesis body so the artifact builder can
    // rescue advisory sessions that the quality gate would otherwise withhold,
    // and derive keyInsight from real content rather than the canned fallback.
    synthesizedOutput: finalAnswer ?? undefined,
  };

  let document: ArtifactDocument | null = null;
  try {
    document = buildArtifact(ctx).artifact;
  } catch (err: unknown) {
    console.warn('[ARTIFACT-FOR-SESSION] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    // Fail-closed: never throw out of this builder; callers treat null as
    // "use the legacy renderer".
    return null;
  }

  // Task #961 — persist the typed ArtifactDocument and discrete falsifiability
  // fields atomically. Subsequent reads will short-circuit on the persisted
  // document above, so the lazy rebuild path runs at most once per session.
  // Persistence is best-effort: failing to persist must not block returning
  // the document the caller already needs.
  const f = document.executiveVerdict.falsifiability;
  try {
    await storage.updateSessionArtifactDocument(sessionId, document, {
      condition: f?.condition ?? null,
      timeframe: f?.timeframe ?? null,
      conclusionId: f?.conclusionId ?? null,
    });
  } catch (err: unknown) {
    console.warn('[ARTIFACT-FOR-SESSION] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    // ignore — the document is still returned to the caller
  }

  return document;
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
