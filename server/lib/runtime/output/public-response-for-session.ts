// Helper: build a typed PublicResponse from a persisted session.
//
// Extracted from `server/routes.ts` (Task #816) so the new public-output
// path can be reused across the user-facing endpoints — session fetch
// (`/api/public/session/:id/view`), certificate verify
// (`/api/certificates/verify/:certificateHash`), and certificate JSON
// (`/api/certificates/:sessionId`) — without duplicating the assessment
// scaffolding that the dedicated `/api/sessions/:id/public-response`
// endpoint already runs.
//
// Behavior:
//   - Returns `null` when the `PUBLIC_RESPONSE_V2` feature flag is OFF.
//   - Returns `null` when the session does not exist or no generator is
//     registered for the selected response mode (the assembler decides).
//   - Otherwise returns a typed `PublicResponse` produced by
//     `assemblePublicResponse`, which already runs the banned-language /
//     naked-estimate filters and collapses to honest_failure on hits.
//
// Callers are expected to attach the result as a `publicResponse` field
// on their response payload when present, and to fall back to the legacy
// sanitizer-chain output when it is `null`.

import { storage } from "../../../storage";
import { featureFlags } from "../feature-flags";
import { buildInternalAssessment } from "./assessment-orchestrator";
import { assemblePublicResponse, makePublicationAuthority } from "./public-response-assembler";
import {
  deriveContextKey,
  type CalibrationProfileSnapshot,
} from "@shared/calibration-contract";
import { deriveContextInputsFromSession } from "../calibration/profile-updater";
import type {
  PublicResponse,
  DisagreementCandidate,
  DisagreementDecisiveFactor,
  ReversibilityClass,
} from "@shared/canonical-types";
import {
  readBestDecisionPayloadFromUnknown,
  recoverFromSnapshot,
  logPipelinePreserveTriple,
} from "@shared/best-decision-payload";
import {
  truthIntegrityGate,
  formatTruthIntegrityLogLine,
  type SynthesisArbitrationTrace,
} from "@shared/truth-integrity";
import {
  repairNakedEstimates,
  containsBannedLanguage,
  containsNakedEstimate,
  stripInferredEstimateLabels,
} from "./banned-language-filter";
import { coerceTerminalState } from "@shared/terminal-state";
import { isCannedNoUsableAnswerEnvelope } from "@shared/source-precedence";
import {
  getCanonicalFinalAnswer,
  getCanonicalFinalAnswerSource,
} from "@shared/v2-output-authority";
import type {
  ConfidenceResolutionResult,
} from "@shared/confidence-resolution";
import type { CertificateRequiredFieldKey } from "@shared/publication-contract";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import { shouldEmitReadTimeDiagnostic } from "../read-time-diagnostic-dedupe";

// ── Task #1769: Synthesis-loss accounting trace ───────────────────────────────
// Fire-and-forget emit after every truth-integrity gate run. Zero latency
// impact; all fields are already computed by the time this is called.

/** Exported for unit testing. Writes a synthesis-loss accounting trace to
 *  audit_logs. The action name is the stable contract: "synthesis_arbitration_trace".
 *  Fire-and-forget — must never throw; must never add latency to the critical path. */
export async function emitSynthesisArbitrationTrace(trace: SynthesisArbitrationTrace): Promise<void> {
  const fingerprint = JSON.stringify({
    lockedRouteFamily: trace.lockedRouteFamily,
    synthCandidatePresent: trace.synthCandidatePresent,
    synthCandidateLength: trace.synthCandidateLength,
    selectedCandidateType: trace.selectedCandidateType,
    publicState: trace.publicState,
    withholdReasonCode: trace.withholdReasonCode,
    synthRejected: trace.synthRejected,
    synthRejectionReason: trace.synthRejectionReason,
    recoverySelectedReason: trace.recoverySelectedReason,
    humanEvaluationRequired: trace.humanEvaluationRequired,
  });
  if (!shouldEmitReadTimeDiagnostic("synthesis_arbitration_trace", trace.sessionId, fingerprint)) return;
  try {
    await storage.createAuditLog({
      sessionId: trace.sessionId,
      action: "synthesis_arbitration_trace",
      details: trace as unknown as Record<string, unknown>,
    });
  } catch (err: unknown) {
    console.warn('[PUBLIC-RESPONSE-FOR-SESSION] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    // Fire-and-forget — diagnostic infrastructure must never throw
  }
}

/** Per-session admin diagnostic cache for Task #1253. Bounded LRU.
 *  Captures the canonical body alongside the formatter result so the
 *  admin surface can show canonical vs resolved side-by-side. Never
 *  the source of truth for any persisted/audit field. */
interface ConfidenceResolutionDiagnosticEntry {
  canonicalFinalAnswer: string | null;
  result: ConfidenceResolutionResult;
}
const CONFIDENCE_RESOLUTION_DIAGNOSTIC_CACHE = new Map<
  number,
  ConfidenceResolutionDiagnosticEntry
>();
const CONFIDENCE_RESOLUTION_DIAGNOSTIC_MAX = 256;

function recordConfidenceResolutionDiagnostic(
  sessionId: number,
  canonicalFinalAnswer: string | null,
  result: ConfidenceResolutionResult,
): void {
  if (CONFIDENCE_RESOLUTION_DIAGNOSTIC_CACHE.size >= CONFIDENCE_RESOLUTION_DIAGNOSTIC_MAX) {
    const first = CONFIDENCE_RESOLUTION_DIAGNOSTIC_CACHE.keys().next().value;
    if (first !== undefined) CONFIDENCE_RESOLUTION_DIAGNOSTIC_CACHE.delete(first);
  }
  CONFIDENCE_RESOLUTION_DIAGNOSTIC_CACHE.set(sessionId, { canonicalFinalAnswer, result });
}

/** Admin diagnostic surface for Task #1253. Returns canonical body,
 *  resolved body, sha-256 hash, mode, reasons, and the admin-only
 *  rejection reason for the last layer run on this session. Returns
 *  null when the layer has not yet run for the session in this
 *  process. INFORMATIONAL ONLY — the layer has no authority over
 *  publicationState / source-precedence / audit. */
export function getConfidenceResolutionDiagnosticForSession(
  sessionId: number,
): {
  canonicalFinalAnswer: string | null;
  canonicalFinalAnswerHash: string;
  resolvedPublicAnswer: string;
  resolvedPublicAnswerSource: ConfidenceResolutionResult["resolvedPublicAnswerSource"];
  resolutionApplied: boolean;
  resolutionMode: ConfidenceResolutionResult["resolutionMode"];
  resolutionReasons: ConfidenceResolutionResult["resolutionReasons"];
  resolutionRejectedReason: string | null;
} | null {
  const entry = CONFIDENCE_RESOLUTION_DIAGNOSTIC_CACHE.get(sessionId);
  if (!entry) return null;
  const r = entry.result;
  return {
    canonicalFinalAnswer: entry.canonicalFinalAnswer,
    canonicalFinalAnswerHash: r.canonicalFinalAnswerHash,
    resolvedPublicAnswer: r.resolvedPublicAnswer,
    resolvedPublicAnswerSource: r.resolvedPublicAnswerSource,
    resolutionApplied: r.resolutionApplied,
    resolutionMode: r.resolutionMode,
    resolutionReasons: r.resolutionReasons,
    resolutionRejectedReason: r.resolutionRejectedReason ?? null,
  };
}

/**
 * Task #2307 — Gate input selector (exported for unit testing).
 *
 * Returns the string that should be passed to `truthIntegrityGate` as the
 * `synth` slot.  When the `session.synthesizedOutput` column is stale (the
 * `synthesized_output_stale` DB flag is true) or is the canned
 * "no-usable-answer" envelope, the canonical V2 finalAnswer is preferred so
 * the gate evaluates the real published body rather than an obsolete or
 * placeholder column value.
 *
 * This is the general replacement for the prior Task P0 narrow heuristic.
 * The P0 heuristic only substituted when the column held the canned envelope —
 * it missed the pi-eth-01 class of bug where the repair pass succeeded,
 * wrote a corrected body into `terminalOutcome.finalAnswer`, set
 * `synthesized_output_stale=true` on the row, but left the column holding a
 * stale pre-repair body (real text, not the canned envelope).  The stale real
 * body coherence-floors the gate and the user receives a withheld response
 * even though the repair committed a valid answer.
 *
 * The 300-char heuristic from Task P0 is intentionally absent: once a V2
 * terminalOutcome envelope is present, `getCanonicalFinalAnswer` is the sole
 * authority; body length is not a reliable proxy for "substantive" — that
 * judgment belongs to the gate's own `isSubstantiveSafeBody` check.
 *
 * Pure function — no DB reads, no side effects.
 */
export function _selectSynthForGate(args: {
  synthesized: string | null;
  synthesizedOutputStale: boolean;
  canonicalFinalAnswer: string | null;
}): { synth: string | null; usedCanonical: boolean } {
  const { synthesized, synthesizedOutputStale, canonicalFinalAnswer } = args;
  const hasCanonical =
    typeof canonicalFinalAnswer === "string" && canonicalFinalAnswer.length > 0;
  if (!hasCanonical) return { synth: synthesized, usedCanonical: false };

  const isCanned =
    typeof synthesized === "string" && isCannedNoUsableAnswerEnvelope(synthesized);

  if (synthesizedOutputStale || isCanned) {
    return { synth: canonicalFinalAnswer, usedCanonical: true };
  }
  return { synth: synthesized, usedCanonical: false };
}

/**
 * Extract the canonical publication state from a persisted session row.
 *
 * Order of precedence:
 *   1. `session.finalStatus` — the durable column written by the
 *      orchestrator at terminal close. Coerced through
 *      `coerceTerminalState` so legacy upper-case values
 *      ("CERTIFIED" / "PROVISIONAL" / "FAILED") still map to the
 *      canonical lowercase set.
 *   2. `session.terminalAssessment.delivery_tier` — the embedded
 *      assessment payload, used as a fallback when the column is null
 *      (some legacy rows persist the canonical state only there).
 *
 * Returns `null` when neither source carries a recognizable canonical
 * state — in which case the assembler falls back to the answerability-
 * driven posture mapping. Exported for testability.
 */
export function extractCanonicalPublicationState(
  session: { finalStatus?: unknown; terminalAssessment?: unknown },
): import("@shared/terminal-state").TerminalState | null {
  const fromFinalStatus = coerceTerminalState(session.finalStatus);
  if (fromFinalStatus) return fromFinalStatus;
  const ta = session.terminalAssessment as { delivery_tier?: unknown } | null | undefined;
  return coerceTerminalState(ta?.delivery_tier);
}

export async function buildPublicResponseForSession(
  sessionId: number,
): Promise<PublicResponse | null> {
  if (!featureFlags.publicResponseV2) return null;
  if (!Number.isFinite(sessionId)) return null;

  const session = await storage.getSession(sessionId);
  if (!session) return null;

  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
  const synthesized = (session.synthesizedOutput as string | null) || null;

  // ── Expo Manager: collect disclosed uncertainties for delivery ────────────
  // expoDisclosedUncertainties is written by the expo coordinator when capability
  // phases could not run (budget ceiling), or when the ECPE/evidence pipeline
  // flagged unresolved findings. Applied to the answer via _applyExpoUncerts
  // at each return point below — appending, never replacing the synthesis body.
  const _expoUncerts: string[] = Array.isArray(
    (ai as Record<string, unknown>).expoDisclosedUncertainties,
  )
    ? (
        (ai as Record<string, unknown>).expoDisclosedUncertainties as unknown[]
      ).filter((u): u is string => typeof u === "string" && u.trim().length > 0)
    : [];

  const sessionLogs = await storage.getAuditLogs(sessionId);
  const inputLog = sessionLogs.find(l => l.action === "session_input");
  const promptText =
    ((inputLog?.details as { prompt?: string } | null)?.prompt) ||
    (inputLog?.prompt as string | undefined) ||
    "";

  const rawConstraints = (() => {
    const cs = ai.constraintSelection as Record<string, unknown> | undefined;
    if (cs && Array.isArray(cs.candidates)) {
      return (cs.candidates as Array<Record<string, unknown>>).map(c => ({
        description: typeof c.description === "string"
          ? c.description
          : (typeof c.constraint === "string" ? c.constraint : null),
        canonicalLabel: typeof c.canonicalLabel === "string" ? c.canonicalLabel : null,
        category: typeof c.category === "string" ? c.category : null,
      }));
    }
    if (Array.isArray(ai.constraints)) {
      return (ai.constraints as Array<unknown>).map(c =>
        typeof c === "string"
          ? { description: c }
          : ((c as Record<string, unknown>) as {
              description?: string | null;
              canonicalLabel?: string | null;
              category?: string | null;
            }),
      );
    }
    return null;
  })();

  const rawContradictions = (() => {
    if (Array.isArray(ai.contradictionFlags)) {
      return (ai.contradictionFlags as Array<Record<string, unknown>>).map(f => ({
        tension: typeof f.tension === "string" ? f.tension : null,
        assumptionMade: typeof f.assumptionMade === "string" ? f.assumptionMade : null,
        alternativeInterpretation:
          typeof f.alternativeInterpretation === "string" ? f.alternativeInterpretation : null,
      }));
    }
    const preScan = sessionLogs.find(l => l.action === "prescan_summary");
    if (preScan && preScan.details && typeof preScan.details === "object") {
      const det = preScan.details as { contradictions?: Array<{ id: string; text: string }> };
      if (Array.isArray(det.contradictions)) {
        return det.contradictions.map(c => ({
          tension: c.text,
          assumptionMade: null,
          alternativeInterpretation: null,
        }));
      }
    }
    return null;
  })();

  const rawGroundingSources = Array.isArray(ai.groundingTopSources)
    ? ((ai.groundingTopSources as unknown[]).filter(x => typeof x === "string") as string[])
    : null;

  const rawInsufficiency = Array.isArray(ai.insufficiencyNotes)
    ? ((ai.insufficiencyNotes as unknown[]).filter(x => typeof x === "string") as string[])
    : null;

  const selfCorrectionLog = sessionLogs.find(l => l.action === "self_correction");
  const rawSelfCorrection =
    selfCorrectionLog && selfCorrectionLog.details && typeof selfCorrectionLog.details === "object"
      ? (() => {
          const det = selfCorrectionLog.details as Record<string, unknown>;
          const changed = !!det.auto_corrected && det.execution_path === "AUTO_CORRECTED_EXECUTION";
          return changed
            ? {
                correctionChangedOutcome: true,
                recoveryReason: typeof det.recovery_reason === "string" ? det.recovery_reason : null,
                rejectedFraming:
                  typeof det.rejected_framing === "string" ? (det.rejected_framing as string) : null,
              }
            : null;
        })()
      : null;

  const inevitabilityLog = sessionLogs.find(l => l.action === "inevitability_gate");
  const rawInevitability =
    inevitabilityLog && inevitabilityLog.details && typeof inevitabilityLog.details === "object"
      ? (() => {
          const det = inevitabilityLog.details as Record<string, unknown>;
          return {
            decisionInevitable: !!det.decisionInevitable,
            inevitabilityReason:
              typeof det.inevitabilityReason === "string" ? det.inevitabilityReason : null,
            dominantConstraintSummary:
              typeof det.dominantConstraintSummary === "string"
                ? det.dominantConstraintSummary
                : null,
          };
        })()
      : null;

  // Task #817: classifier + challenge detector + answerability evaluator
  // + shadow emitters all live behind `buildInternalAssessment` so the
  // E2E validation suites exercise the same orchestrator we run here.
  const assessment = buildInternalAssessment({
    prompt: promptText,
    adaptiveIntelligence: ai as unknown as Record<string, unknown>,
    shadowInputs: {
      constraints: rawConstraints,
      contradictions: rawContradictions,
      groundingSources: rawGroundingSources,
      insufficiencyGaps: rawInsufficiency,
      selfCorrection: rawSelfCorrection,
      inevitability: rawInevitability,
    },
  });

  // Task #964: surface preserved top-two candidates + their resolution from
  // adaptive intelligence so the assembler can run the disagreement detector.
  const topTwoCandidates = readTopTwoCandidates(ai as unknown as Record<string, unknown>);
  if (topTwoCandidates) assessment.topTwoCandidates = topTwoCandidates;
  const disagreementResolution = readDisagreementResolution(ai as unknown as Record<string, unknown>);

  // Task #967: load the calibration profile for this run's context_key.
  // The assembler decides whether to honor it (sparse / noisy → skip).
  const calibrationProfile = await loadCalibrationProfileForSession(session);

  // Task #989: surface the synthesizer's frozen bestDecisionPayload so the
  // assembler can recover from filter-induced answer loss without collapsing
  // to honest_failure.
  const bestDecisionPayload = readBestDecisionPayloadFromUnknown(ai.bestDecisionPayload);

  // ── Task #1140: source-precedence ladder ─────────────────────────────────
  // The historical behaviour read `session.synthesizedOutput` raw and handed
  // it to the assembler. When the synthesis ladder degraded to the canned
  // "no usable answer" envelope (or emitted a body that was substantively
  // unfit), the assembler had nothing to fall back to and the user saw a
  // refusal even though the baseline carried a perfectly serviceable
  // answer. Per the live-battery audit (2026-04-27 prompts 3, 7, 12) the
  // contract is: pick the FIRST substantive-safe body in the ladder
  //   synthesizedOutput → standardOutput → snapshot recovery → null.
  // Selection runs through `pickPublicAnswerSource` which sanitizes,
  // repairs naked estimates locally, and rejects the canned envelope.
  const baseline = (session.standardOutput as string | null) || null;
  const snapshotRecovery = recoverFromSnapshot(bestDecisionPayload);
  const advisoryRecovery = snapshotRecovery.recoverable && snapshotRecovery.answer
    ? snapshotRecovery.answer
    : null;
  // Task #1153: the truth integrity gate is the SOLE arbitration
  // stage between pre-filter validation and serialization. The gate
  // collects its own candidates (synth / recovery) internally, runs
  // claim-overlap arbitration, and returns a body together with
  // locked posture + confidence. There is no longer a separate
  // source-precedence ladder around the gate; the legacy
  // `[PUBLIC-FALLBACK]` diagnostic line is sourced from the gate's
  // `metadata.publicFallback` block. Downstream may further DOWNGRADE
  // posture/confidence — never upgrade past the gate's ceiling.
  //
  // Task #1215 (F-002 — Baseline Authority Lock): the gate no longer
  // accepts a `baseline` slot. Baseline (`session.standardOutput`)
  // is comparison-only and may never become the published body or
  // the protocol/proof answer. The local `baseline` reference is
  // intentionally retained ONLY so the BASELINE-COMPARISON debug
  // log can still report what was suppressed; it is never forwarded
  // to the gate.
  void baseline;
  const validatorOptions = {
    bannedLanguagePredicate: containsBannedLanguage,
    // Task #2366: pass promptText so that user-stated numbers are not
    // labeled as "inferred estimate:" by the provenance-aware rewriter.
    nakedEstimateRepair: (s: string) =>
      repairNakedEstimates(s, promptText || undefined).text,
    nakedEstimatePredicate: containsNakedEstimate,
  };
  // Task #2307: feed the gate the canonical published body rather than a stale
  // or placeholder column value.  See `_selectSynthForGate` for the full
  // rationale and the bug class it closes (pi-eth-01 post-repair discard).
  const _canonicalAnswerForGate = getCanonicalFinalAnswer(ai as Record<string, unknown>);
  const _cpaDecisionId =
    typeof ai.canonicalPublicationDecisionId === "string" && ai.canonicalPublicationDecisionId.length > 0
      ? ai.canonicalPublicationDecisionId
      : null;
  if (
    featureFlags.canonicalPublicationAuthorityV1 &&
    _cpaDecisionId &&
    typeof _canonicalAnswerForGate === "string" &&
    _canonicalAnswerForGate.trim().length > 0
  ) {
    const _extractedCanonicalState = extractCanonicalPublicationState(session);
    const _columnPublicationState =
      coerceTerminalState((session as Record<string, unknown>).publicationState);
    const _publicationAuthority = makePublicationAuthority(
      _columnPublicationState,
      (ai.publicationReasonCode as string | null | undefined) ?? null,
    );
    const lockedFinalPublicAnswer = stripInferredEstimateLabels(_canonicalAnswerForGate);
    const finalResponse = assemblePublicResponse(
      assessment,
      lockedFinalPublicAnswer,
      _publicationAuthority,
      {
        modeState: _extractedCanonicalState,
        userInputText: promptText || undefined,
        canonicalDecisionLocked: {
          finalAnswer: lockedFinalPublicAnswer,
          publicationState: _columnPublicationState,
          publicationReasonCode:
            (ai.publicationReasonCode as string | null | undefined) ?? null,
        },
      },
    );
    logPipelinePreserveTriple({
      runId: String(sessionId),
      rawSynthesis: synthesized ?? "",
      parsedSnapshot: bestDecisionPayload,
      finalRendered: finalResponse?.answer ?? "",
    });
    return _applyExpoUncerts(finalResponse, _expoUncerts);
  }
  const { synth: _synthForGate, usedCanonical: _usedCanonical } = _selectSynthForGate({
    synthesized,
    synthesizedOutputStale:
      (session as Record<string, unknown>).synthesizedOutputStale === true,
    canonicalFinalAnswer: _canonicalAnswerForGate,
  });
  const gateResult = truthIntegrityGate({
    synth: _synthForGate,
    advisoryRecovery,
    validatorOptions,
  });
  const tiMeta = gateResult.metadata;

  // Diagnostic line — landed exactly once per request, regardless of
  // which arm wins. We deliberately do NOT log a body sample to keep
  // user-content out of operational logs (PII / data-exposure risk).
  // The chosen source + length + per-source rejection reasons give
  // enough signal to debug fallback decisions without leaking content.
  // Task #1153: per-source diagnostic block now travels on the gate's
  // metadata; the legacy ladder source label
  // (synthesized_output / advisory_recovery / none) is preserved
  // verbatim for log-grep continuity.
  //
  // Task #1215 (F-002 — Baseline Authority Lock): the legacy
  // `baseline.*` segment of the [PUBLIC-FALLBACK] line has been
  // removed. The baseline diagnostic slot no longer exists on the
  // gate's metadata because baseline is comparison-only and never
  // traverses the gate. Operators inspecting baseline behavior should
  // consult `session.standardOutput` directly.
  const pf = tiMeta.publicFallback;
  console.log(
    `[PUBLIC-FALLBACK] site=for-session session=${sessionId} chose=${pf.source} chosenLen=${pf.chosenLen} ` +
      `synth.ok=${pf.synth.ok} synth.rule=${pf.synth.reason ?? "none"} synth.trigger=${JSON.stringify((pf.synth.trigger ?? "").slice(0, 80))} synth.len=${pf.synth.len} ` +
      `advisoryRecovery.ok=${pf.advisoryRecovery?.ok ?? "absent"} advisoryRecovery.rule=${pf.advisoryRecovery?.reason ?? "none"} advisoryRecovery.trigger=${JSON.stringify((pf.advisoryRecovery?.trigger ?? "").slice(0, 80))} advisoryRecovery.len=${pf.advisoryRecovery?.len ?? 0}`,
  );

  // Task #1149: structured `[TRUTH-INTEGRITY]` diagnostic. Emitted
  // exactly once per request, after the gate runs. The line is
  // formatted by `formatTruthIntegrityLogLine` so the locked Block G
  // schema is the single source of truth for field names and order;
  // any drift is caught at build time by the gate's unit tests.
  console.log(formatTruthIntegrityLogLine(String(sessionId), tiMeta));

  // Task #2307 Step 4: governance_contract_late_inconsistency narrowing.
  // When the canonical answer was fed to the gate (_usedCanonical=true) but the gate
  // STILL withholds, emit a fire-and-forget diagnostic so operators can distinguish:
  //   (a) arbitration-class divergence (coherence_floor / internal_contradiction)
  //       — the canonical committed body itself failed coherence; this is a genuine
  //       quality finding on the final answer, not a stale-input artefact.
  //   (b) fresh-filter downgrade (banned_after_rewrite, etc.)
  //       — a newly-deployed policy rule caught the committed body; this is
  //       EXPECTED and must never be blocked.
  //
  // Governance rule: blocking a served response based on `governance_contract_late_inconsistency`
  // is only acceptable for arbitration-class withholdReasonCode where the gate input
  // matches the canonical answer — never as a general rule against any late disagreement.
  // This event is DIAGNOSTIC ONLY and must never alter or block the served response.
  if (_usedCanonical && tiMeta.withheld) {
    const _arbitrationClass =
      tiMeta.withholdReasonCode === "coherence_floor" ||
      tiMeta.withholdReasonCode === "internal_contradiction";
    storage.createAuditLog({
      sessionId,
      action: "read_time_canonical_gate_downgrade",
      details: {
        withholdReasonCode: tiMeta.withholdReasonCode,
        arbitrationClass: _arbitrationClass,
        synthesizedOutputStale:
          (session as Record<string, unknown>).synthesizedOutputStale === true,
      },
    }).catch((e: unknown) =>
      console.warn(
        `[READ-TIME-GATE] read_time_canonical_gate_downgrade audit log write failed (session ${sessionId}):`,
        e,
      ),
    );
  }

  // ── Task #1140: canonical posture override ───────────────────────────────
  // BUG-004 hardening: authority.state is required and null is fail-closed
  // (body suppressed). For sessions where finalStatus is not a TerminalState
  // (e.g. "knowledge_gap", "in_progress", "hardlocked") — i.e. sessions that
  // pre-date the provenance field or have non-canonical finalStatus — default
  // the AUTHORITY to "advisory". Advisory is the safe fallback: body
  // permission is "partial" (body flows), posture is assessment-driven rather
  // than forcing "strongly_supported" (which "certified" would do). This
  // preserves the pre-BUG-004 behavior of letting the assessment determine
  // the posture band while closing the null-fail-open gap on new code paths.
  //
  // The EXTRACTED state (may be null) is kept separately for the confidence-
  // resolution layer, which uses null-state to signal "publication_state_unknown"
  // rather than triggering advisory resolution logic. Using the fallback there
  // would change resolutionMode + resolutionReasons for legacy sessions.
  const _extractedCanonicalState = extractCanonicalPublicationState(session);
  const canonicalState: import("@shared/terminal-state").TerminalState =
    _extractedCanonicalState ?? "advisory";

  // Task #1149: the gate is the SOLE authority for the answer body
  // between source_selection and serialize — INCLUDING the WITHHOLD
  // path. We always hand `gateResult.body` to the assembler (never
  // `null`); on withhold the gate already returned the canonical
  // `buildWithheldFinalAnswer` envelope from
  // `shared/terminal-outcome.ts`. We deliberately do NOT re-condition
  // on `sourceSelection.source` here: re-introducing the legacy ladder
  // as a null-suppressor would let legacy viability override the
  // gate's verdict and silently re-open the source-ladder bypass that
  // this layer is non-bypassable to close.
  // Task #2331 Fix 3d — post-gate delivery boundary strip.
  // repairNakedEstimates runs inside truthIntegrityGate (via nakedEstimateRepair
  // validator option) and re-injects "inferred estimate:" labels onto surviving naked
  // estimates AFTER splitDecisionStackOutput already stripped them once. This is the
  // last strip before the body enters the assembler and is serialized to the response.
  const chosenBody =
    typeof gateResult.body === "string"
      ? stripInferredEstimateLabels(gateResult.body)
      : gateResult.body;

  // ── Task #1253 — Confidence-Aligned Resolution Layer ────────────────────
  // Authority for the canonical input is the V2-first canonical final
  // answer, surfaced via `getCanonicalFinalAnswer(ai)` (Task #1257 §2 —
  // single authority accessor; further hardened by Task #1260). When a
  // V2 envelope is present this returns `terminalOutcome.finalAnswer`;
  // otherwise it falls back to the V1 mirror for pre-V2 sessions and
  // honours `FORCE_V1_READ_FALLBACK` / `FORCE_V1_FALLBACK`. Falls
  // through to the truth-integrity gate's chosen body when the
  // canonical accessor returns null.
  // Task #2307: reuse the value computed before the gate (same call, same
  // AI blob — avoids a redundant read).
  const canonicalFinalAnswer = _canonicalAnswerForGate;
  // Task #2366 Bug B: strip any residual "inferred estimate:" labels from the
  // persisted canonicalFinalAnswer before locking it as the public answer.
  // The label may have been written to the DB by the finalization-gate filter
  // before the provenance-aware fix was deployed. This is defense-in-depth:
  // even if a label escapes to storage, it cannot reach the public API here.
  const _strippedCanonicalFinalAnswer =
    typeof canonicalFinalAnswer === "string" && canonicalFinalAnswer.length > 0
      ? stripInferredEstimateLabels(canonicalFinalAnswer)
      : canonicalFinalAnswer;
  const lockedFinalPublicAnswer =
    typeof _strippedCanonicalFinalAnswer === "string" &&
    _strippedCanonicalFinalAnswer.length > 0
      ? _strippedCanonicalFinalAnswer
      : (chosenBody ?? null);
  const certificateFields =
    (ai.certificateRequiredFields as Record<string, unknown> | undefined) ??
    (ai.certificateFields as Record<string, unknown> | undefined) ??
    null;
  const validationResult: "CERTIFIED" | "ADVISORY" | "WITHHELD" | "FAILED" | null =
    canonicalState === "certified"
      ? "CERTIFIED"
      : canonicalState === "advisory"
        ? "ADVISORY"
        : canonicalState === "withheld"
          ? "WITHHELD"
          : canonicalState
            ? "FAILED"
            : null;

  // BUG-004: Publication authority is built from `session.publicationState` (the
  // persisted DB column — the explicit, stored publication decision), NOT from
  // `_extractedCanonicalState` (which reads finalStatus/delivery_tier for mode
  // selection). The two signals are intentionally separated:
  //
  //   authority.state  = coerceTerminalState(session.publicationState) — governs
  //                      body-permission enforcement (bodyPermission field).
  //   modeState        = _extractedCanonicalState — governs pickEffectiveMode
  //                      (canonical vs. assessment-driven routing).
  //
  // Why the split matters:
  //   A session may have publicationState="withheld" (stored authority from a
  //   previous finalization) with finalStatus="knowledge_gap" (a non-TerminalState
  //   string that coerces to null via extractCanonicalPublicationState). If we
  //   built authority from _extractedCanonicalState, the withheld body permission
  //   would be lost (null state → bodyPermission:"none" without the withheld
  //   exception), suppressing the canonical withheld envelope. Using the column
  //   value preserves the correct bodyPermission while passing modeState:null keeps
  //   mode selection assessment-driven (the correct routing for knowledge_gap).
  //
  // For sessions without a stored publicationState (null column), authority is
  // null — body suppressed (fail-closed). We deliberately do NOT fall back to
  // _extractedCanonicalState: inferred state is not authoritative for body-
  // permission decisions. An unknown publication authority must always fail
  // closed (bodyPermission:"none"), never drift to advisory-body-allowed via
  // an inferred fallback.
  const _columnPublicationState =
    coerceTerminalState((session as Record<string, unknown>).publicationState);

  const _publicationAuthority = makePublicationAuthority(
    _columnPublicationState,
    (ai.publicationReasonCode as string | null | undefined) ?? null,
  );

  const finalResponse = assemblePublicResponse(assessment, chosenBody, _publicationAuthority, {
    disagreementResolution,
    calibrationProfile,
    bestDecisionPayload,
    // BUG-004: modeState = _extractedCanonicalState (from finalStatus/delivery_tier),
    // separate from authority.state (from publicationState column). pickEffectiveMode
    // uses modeState so that mode routing is not influenced by the column authority.
    modeState: _extractedCanonicalState,
    // Task #2366: thread the user's original prompt so the assembler's
    // Stage 3 repairNakedEstimates can suppress labeling of user-stated numbers.
    userInputText: promptText || undefined,
    truthIntegrity: {
      postureCeiling: gateResult.posture,
      confidenceTier: gateResult.confidence,
      metadata: tiMeta,
    },
    confidenceResolution: {
      canonicalFinalAnswer: lockedFinalPublicAnswer,
      publicationState: _extractedCanonicalState ?? null,
      publicationReasonCode:
        (ai.publicationReasonCode as string | null | undefined) ?? null,
      // v1-read-allow: Task #1260 — paired with the lockedFinalPublicAnswer
      // read above; same legacy_session_fallback rationale. Byte-identical
      // to V2's sourceAnswerType under writer-parity. Migration to
      // getCanonicalFinalAnswerSource() queued for #1261 Stream C.
      finalPublicAnswerSource:
        getCanonicalFinalAnswerSource(ai as Record<string, unknown>) ?? tiMeta.chosenSource,
      confidenceScore:
        typeof tiMeta.consensusScore === "number" ? tiMeta.consensusScore : null,
      confidenceTier: gateResult.confidence ?? null,
      validationResult,
      contradictionBlocked: false,
      refereeBlocking: false,
      certificateFields: certificateFields as
        | Partial<Record<CertificateRequiredFieldKey, unknown>>
        | null,
      synthesizedOutput: synthesized,
      protocolOutput: null,
      onResult: (result) => {
        recordConfidenceResolutionDiagnostic(sessionId, lockedFinalPublicAnswer, result);
        console.log(
          `[CONFIDENCE-RESOLUTION] session=${sessionId} applied=${result.resolutionApplied} ` +
            `mode=${result.resolutionMode} reasons=${JSON.stringify(result.resolutionReasons)} ` +
            `rejectedReason=${result.resolutionRejectedReason ?? "none"} ` +
            `hash=${result.canonicalFinalAnswerHash.slice(0, 16)}`,
        );
      },
    },
  });

  logPipelinePreserveTriple({
    runId: String(sessionId),
    rawSynthesis: synthesized ?? "",
    parsedSnapshot: bestDecisionPayload,
    finalRendered: finalResponse?.answer ?? "",
  });

  // Task #1769: emit synthesis-loss accounting trace — fire-and-forget
  void emitSynthesisArbitrationTrace({
    sessionId,
    lockedRouteFamily: typeof ai.lockedRouteFamily === "string" ? ai.lockedRouteFamily : null,
    synthCandidatePresent: typeof synthesized === "string" && synthesized.trim().length > 0,
    synthCandidateLength: synthesized?.length ?? 0,
    selectedCandidateType: tiMeta.chosenSource,
    publicState: canonicalState ?? null,
    withholdReasonCode: tiMeta.withholdReasonCode,
    coherenceScore: tiMeta.coherenceScore,
    claimOverlapScore: tiMeta.consensusScore,
    synthRejected:
      tiMeta.chosenSource !== "synth" &&
      typeof synthesized === "string" &&
      synthesized.trim().length > 0,
    synthRejectionReason: tiMeta.publicFallback?.synth?.reason ?? null,
    recoverySelectedReason: tiMeta.chosenSource === "recovery" ? "synth_not_viable" : null,
    canonicalFinalAnswerOverrideApplied:
      typeof canonicalFinalAnswer === "string" &&
      canonicalFinalAnswer.length > 0 &&
      canonicalFinalAnswer !== (gateResult.body ?? ""),
    humanEvaluationRequired: tiMeta.withheld || tiMeta.chosenSource === "recovery",
  });

  return _applyExpoUncerts(finalResponse, _expoUncerts);
}

/**
 * Append expo coordinator uncertainty disclosures to the user-visible answer
 * fields of a PublicResponse.  Returns the original value unchanged when
 * there are no uncertainties or the answer body is empty.  Never replaces or
 * shortens the synthesis body — only appends a plain-language note.
 */
/**
 * Substring used to detect whether the uncertainty block is already present
 * in the answer.  Must match the text produced by `formatExpoUncertaintiesForAnswer`
 * in expo-manager.ts.  Exported so unit tests can assert against the same constant.
 */
export const EXPO_UNCERTS_MARKER = "A note on what could not be fully resolved during this session:";

function _applyExpoUncerts<T>(response: T, uncertainties: string[]): T {
  if (response == null || uncertainties.length === 0) return response;

  // Dedup guard: synthesis may have already addressed these via expoKnownGaps
  // injection. If the marker is already present in the answer, skip the append
  // entirely — inserting a second block would make the note appear twice.
  const _candidateOut = response as Record<string, unknown>;
  const _existingAnswer = typeof _candidateOut.answer === "string" ? _candidateOut.answer : "";
  if (_existingAnswer.includes(EXPO_UNCERTS_MARKER)) return response;

  const items = uncertainties.filter(u => typeof u === "string" && u.trim().length > 0);
  if (items.length === 0) return response;

  const block = `\n\n---\n**${EXPO_UNCERTS_MARKER}**\n${items.map(u => `- ${u.trim()}`).join("\n")}`;
  const out = { ...(response as Record<string, unknown>) } as Record<string, unknown>;
  if (typeof out.answer === "string" && out.answer.trim().length > 0) {
    out.answer = out.answer + block;
  }
  if (out.presentation && typeof out.presentation === "object" && out.presentation !== null) {
    const pres = { ...(out.presentation as Record<string, unknown>) };
    if (
      typeof pres.resolvedPublicAnswer === "string" &&
      pres.resolvedPublicAnswer.trim().length > 0 &&
      !pres.resolvedPublicAnswer.includes(EXPO_UNCERTS_MARKER)
    ) {
      pres.resolvedPublicAnswer = pres.resolvedPublicAnswer + block;
    }
    out.presentation = pres;
  }
  return out as unknown as T;
}

async function loadCalibrationProfileForSession(
  session: { routeFamily?: string | null; adaptiveIntelligence?: unknown },
): Promise<CalibrationProfileSnapshot | null> {
  try {
    const inputs = deriveContextInputsFromSession(session);
    const contextKey = deriveContextKey({
      decisionType: inputs.decisionType,
      evidence: inputs.evidence,
      reversibility: inputs.reversibility,
    });
    const row = await storage.getDecisionCalibrationProfile(contextKey);
    if (!row) return null;
    return {
      contextKey: row.contextKey,
      totalRuns: row.totalRuns,
      resolvedRuns: row.resolvedRuns,
      heldRate: row.heldRate,
      falsifiedRate: row.falsifiedRate,
      disagreementRate: row.disagreementRate,
      avgVerifiedRatio: row.avgVerifiedRatio,
      avgAssumptionsRatio: row.avgAssumptionsRatio,
      avgInferredRatio: row.avgInferredRatio,
      avgReversibilityClass: (row.avgReversibilityClass as ReversibilityClass | null) ?? null,
    };
  } catch (err) {
    console.error("[CALIBRATION] failed to load profile:",
      err instanceof Error ? err.message : String(err));
    return null;
  }
}

function readTopTwoCandidates(
  ai: Record<string, unknown>,
): DisagreementCandidate[] | null {
  const raw = ai.topTwoCandidates;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: DisagreementCandidate[] = [];
  for (const c of raw) {
    if (!c || typeof c !== "object") continue;
    const o = c as Record<string, unknown>;
    const decision = typeof o.decision === "string" ? o.decision : null;
    const reasoning = typeof o.reasoning === "string" ? o.reasoning : null;
    const confidence = typeof o.confidence === "number" ? o.confidence : null;
    if (!decision || !reasoning || confidence === null) continue;
    out.push({
      decision,
      reasoning,
      confidence,
      passesValidation: o.passesValidation === true,
      decisiveFactor: isDecisiveFactor(o.decisiveFactor) ? o.decisiveFactor : null,
    });
  }
  return out.length > 0 ? out : null;
}

function readDisagreementResolution(
  ai: Record<string, unknown>,
): { resolution?: string | null; decisiveFactor?: DisagreementDecisiveFactor | null } | undefined {
  const raw = ai.disagreementResolution;
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  return {
    resolution: typeof o.resolution === "string" ? o.resolution : null,
    decisiveFactor: isDecisiveFactor(o.decisiveFactor) ? o.decisiveFactor : null,
  };
}

function isDecisiveFactor(v: unknown): v is DisagreementDecisiveFactor {
  return v === "risk" || v === "timing" || v === "reversibility" || v === "cost" || v === "evidence";
}
