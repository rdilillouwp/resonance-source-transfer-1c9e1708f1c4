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
import { captureFalsifiabilityForRun } from "../../falsifiability/capture";
import { readBestDecisionPayloadFromUnknown } from "../../../../shared/best-decision-payload";
import {
  assertV1MirrorMatchesV2,
  getCanonicalFinalAnswer,
  hasV2TerminalOutcome,
  getCanonicalPublicationState,
} from "../../../../shared/v2-output-authority";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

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
  // Task #1257 §7 — read through the canonical accessor (V2 envelope
  // first, V1 mirror only on the explicit legacy_session_fallback
  // branch). `coherenceState` is retained as a tertiary backstop for
  // pre-V2 legacy rows where neither V2 nor V1 publicationState is set;
  // failure mode remains fail-closed to `withheld`.
  const raw =
    asString(getCanonicalPublicationState(ai)) ?? asString(ai.coherenceState);
  if (raw === "certified") return "certified";
  if (raw === "advisory") return "advisory";
  if (raw === "withheld") return "withheld";
  return "withheld";
}

export async function buildArtifactDocumentForSession(
  sessionId: number,
): Promise<ArtifactDocument | null> {
  if (!Number.isFinite(sessionId)) return null;
  const session = await storage.getSession(sessionId);
  if (!session) return null;

  // Task #961: prefer the persisted artifact when finalization already wrote
  // one. Live finalization writes the document atomically with status; later
  // reads return that exact bytes-stable document instead of rebuilding.
  const persisted = (session as Record<string, unknown>).artifactDocument as ArtifactDocument | null | undefined;
  if (persisted && typeof persisted === "object" && persisted.executiveVerdict) {
    return persisted;
  }

  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
  // Task #1255 §5 — V2-first read. The V2 `terminalOutcome.finalAnswer` is
  // the canonical body; `finalPublicAnswer` is a compatibility mirror and
  // is consulted only for legacy_session_fallback paths.
  // Task #1255 §6 — runtime V1↔V2 disagreement invariant. Throws in
  // dev/test, logs P0 in production when ai.finalPublicAnswer disagrees
  // with ai.terminalOutcome.finalAnswer.
  assertV1MirrorMatchesV2(ai as unknown as Record<string, unknown>, `artifact-for-session:${sessionId}`);
  // Task #1257 §7 — single authority accessor read.
  // When a V2 envelope is present it is the SOLE authority — even when
  // its finalAnswer is null/empty (a V2-authoritative withhold). Falling
  // back to `synthesizedOutput` in that case would let a stale synth
  // body bypass the V2 withhold.
  //
  // Task #1780 Bug-B — synthesizedOutput fallback for V2 advisory/certified gap.
  // When V2 terminalOutcome is present but finalAnswer is null AND the publication
  // state is "advisory" or "certified", the null finalAnswer is a data gap (not an
  // intentional withhold). In this case, fall back to session.synthesizedOutput when
  // it is substantive (≥200 chars) so the artifact document is built rather than
  // silently returning null and leaving artifact_document permanently empty.
  // The guard `v2PublicationState !== "withheld"` preserves the strict V2 withhold
  // semantics: a V2-authoritative withheld session still returns null here.
  const v2Present = hasV2TerminalOutcome(ai as unknown as Record<string, unknown>);
  const canonicalAnswer = asString(getCanonicalFinalAnswer(ai as unknown as Record<string, unknown>));
  const v2PublicationState = v2Present ? derivePublicationState(ai as unknown as Record<string, unknown>) : null;
  // Substantive-threshold guard: a synthesizedOutput fallback is only eligible
  // when the body is ≥ 200 chars (same floor as PUBLICATION_MIN_SUBSTANTIVE_OUTPUT_LEN).
  // Short or empty synth bodies are not reliable artifact sources and must not
  // bypass the null-finalAnswer guard.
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
  if (!finalAnswer) return null;

  const publicationState = derivePublicationState(ai as unknown as Record<string, unknown>);
  const routeProfile = asString(ai.routeProfile);
  const routeFamily = deriveRouteFamily(routeProfile);

  // Task #989: when the synthesizer locked a bestDecisionPayload, the
  // artifact builder MUST use those frozen fields as the canonical
  // source for conclusion / why / recommendedAction. This is the
  // "extraction-first" rule — we never let the artifact regenerate
  // semantically when the synthesis already produced a usable decision.
  const snapshot = readBestDecisionPayloadFromUnknown(ai.bestDecisionPayload);

  // Conclusion + why are best-effort extracted from canonical shell blocks
  // when present; otherwise we fall back to the first/second sentences.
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

  // Task #966 — capture the falsifiability statement for the accuracy ledger.
  // Best-effort and silent: tracking failures must NEVER block publication.
  // The artifact's executive verdict carries the structured falsifiability
  // (condition + timeframe). The synthesis pipeline must also have emitted
  // an explicit expected-impact via `ai.falsifiabilityExpectedImpact` (or
  // via the `falsifiabilityCandidate` PublicResponse path with
  // `.expectedImpact`). When that structured impact is absent, the record
  // is intentionally NOT tracked — incomplete structured extraction is
  // rejected, never patched with synthetic content.
  try {
    if (f?.condition && f?.timeframe) {
      const explicitImpact =
        asString((ai as Record<string, unknown>).falsifiabilityExpectedImpact)
        ?? asString(((ai as Record<string, unknown>).falsifiabilityCandidate as Record<string, unknown> | undefined)?.expectedImpact);
      // Honest contract: when structured expectedImpact is absent, we do
      // NOT track the record. Synthesizing an impact line from the
      // conclusion would silently add records the synthesizer chose not
      // to commit to. Per task spec, incomplete structured extraction
      // must be rejected, not patched.
      if (explicitImpact) {
        await captureFalsifiabilityForRun({
          runId: sessionId,
          verifyId: asString((session as Record<string, unknown>).verificationId),
          condition: f.condition,
          timeframe: f.timeframe,
          expectedImpact: explicitImpact,
        });
      }
    }
  } catch (err: unknown) {
    console.warn('[ARTIFACT-FOR-SESSION] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    // ignore — publication never blocks on the accuracy ledger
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
