// V2-bypassed at the entry point (line ~206); under V2 the V1 column-write
// branches are unreachable. File kept for V1 sessions; no new mirrors added.
/**
 * ═══════════════════════════════════════════════════════════════════════════
 * TERMINAL AUTHORITY LAYER
 *
 * Single source of truth that runs AFTER synthesis and BEFORE persistence /
 * response serialization. Guarantees that exactly ONE final verdict
 * (`certified` | `advisory` | `withheld` | `failed`) governs every
 * user-facing field on a session.
 *
 *  - publicationState
 *  - finalStatus / outputStatus
 *  - synthesizedOutput (the body the user reads)
 *  - terminalAssessment.delivery_tier / certification_passed / blocking_failures
 *  - adaptiveIntelligence.confidenceLevel / confidenceJustification
 *
 * The spec uses `session.publication_state`, `session.synthesized_output.standard_output`,
 * `session.adaptive_intelligence`, etc. Those are illustrative names — the
 * real Drizzle columns are camelCase (`publicationState`, `synthesizedOutput`,
 * `adaptiveIntelligence`). The mapping is preserved 1:1 in semantics; only
 * the field-access syntax is adapted to the real schema.
 *
 * Note: `standardOutput` is the protected vanilla-AI BASELINE and is never
 * overwritten here (see schema comment at `shared/schema.ts:62`). The
 * outgoing answer body is `synthesizedOutput`.
 * ═══════════════════════════════════════════════════════════════════════════
 */

import { storage } from "../../storage";
import type { Session } from "@shared/schema";
import type { TerminalAssessment } from "@shared/delivery-tier";
import type { TerminalState } from "@shared/terminal-state";
import { isTerminalOutcomeV2Enabled } from "./terminal-outcome";
import { legacyWriteFinalizationStatusColumns } from "./terminal-outcome/legacy-fallback";
import { isNonDecisionAdvisoryFamilyString } from "./phase-classification";
import { featureFlags } from "./feature-flags";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

export type TerminalVerdict = "certified" | "advisory" | "withheld" | "failed";

export interface TerminalAuthorityResult {
  verdict: TerminalVerdict;
  rewritten: boolean;
  reasons: string[];
  changedFields: string[];
}

/**
 * Returns true if the session is in any state that disqualifies a
 * "certified + recommendation" delivery. Spec STEP 1.
 */
function hasCriticalFailure(session: Session): { critical: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
  const ta = (session.terminalAssessment as TerminalAssessment | null) || null;

  // 1. final_status / outputStatus indicate a non-passing finalization tuple.
  //    Canonical "passed" tuple is finalStatus==="certified" && outputStatus==="delivered".
  const finalStatus = (session.finalStatus || "") as string;
  const outputStatus = (session.outputStatus || "") as string;
  if (finalStatus !== "certified" && finalStatus !== "delivered") {
    reasons.push(`finalStatus=${finalStatus || "<empty>"}`);
  }
  // BUG-26: "advisory" is a valid, non-failure outputStatus — sessions with
  // (certified, advisory) are correct advisory outputs per the governance contract.
  // Flagging advisory as a critical failure caused forceAdvisoryMode() to overwrite
  // the correct (certified, advisory) tuple with (degraded, delivered), incorrectly
  // downgrading every advisory session. Only flag truly invalid statuses here.
  if (outputStatus && outputStatus !== "delivered" && outputStatus !== "certified" && outputStatus !== "advisory") {
    reasons.push(`outputStatus=${outputStatus}`);
  }

  // 2. publication_state must already be "certified" to permit certified verdict.
  const pubState = (session.publicationState || "") as string;
  if (pubState && pubState !== "certified" && pubState !== "delivered") {
    reasons.push(`publicationState=${pubState}`);
  }

  // 3. integrityScore < 70 (per spec).
  const integrityScore = typeof ai.integrityScore === "number" ? (ai.integrityScore as number) : null;
  if (integrityScore !== null && integrityScore < 70) {
    reasons.push(`integrityScore=${integrityScore}`);
  }

  // 4. terminalAssessment.certification_passed === false
  if (ta && ta.certification_passed === false) {
    reasons.push("terminalAssessment.certification_passed=false");
  }

  // 5. blocking_failures non-empty
  if (ta && Array.isArray(ta.blocking_failures) && ta.blocking_failures.length > 0) {
    reasons.push(`blocking_failures=${ta.blocking_failures.length}`);
  }

  // 6. ADES failed (lives in adaptiveIntelligence per ades-containment)
  const adesFailed =
    ai.adesFailed === true ||
    ai.ades_failed === true ||
    (ai.adesContainment && (ai.adesContainment as Record<string, unknown>).failed === true);
  if (adesFailed) {
    reasons.push("ades_failed");
  }

  // 7. reportState.structuralIntegrity === "degraded"
  const reportState = (ai.reportState as Record<string, unknown> | undefined) || undefined;
  if (reportState && reportState.structuralIntegrity === "degraded") {
    reasons.push("reportState.structuralIntegrity=degraded");
  }

  // 8. Trust degradation already recorded by finalization gate
  const certForbidden = Array.isArray(ai.certificationForbiddenReasons)
    ? (ai.certificationForbiddenReasons as string[]).length > 0
    : false;
  const forcedDegraded = Array.isArray(ai.forcedDegradedReasons)
    ? (ai.forcedDegradedReasons as string[]).length > 0
    : false;
  if (certForbidden) reasons.push("certification_forbidden");
  if (forcedDegraded) reasons.push("forced_degraded");

  return { critical: reasons.length > 0, reasons };
}

/**
 * STEP 3 — Rewrite the body so a `certified` recommendation is replaced with
 * advisory framing. Removes high-confidence verbs and rewrites known canonical
 * blocks (BLOCK_EXECUTIVE_BRIEF, BLOCK_CONFIDENCE).
 *
 * Task #2192: `routeFamily` parameter added. For non-decision advisory sessions
 * (grief, relationship, personal reflection), the `\bshould\b → "may"` replacement
 * is suppressed because "should" is natural and correct in supportive language
 * ("you should not blame yourself"). Other replacements remain active for all routes.
 */
export function rewriteToAdvisory(
  text: string,
  _confidence: string = "low",
  routeFamily?: string | null,
  opts?: { earned?: boolean; downgradeCause?: string[] },
): string {
  if (!text) return text;
  let out = text;

  // Task #2231 (R3): an EARNED downgrade (measured Medium/High confidence and
  // no answer-critical failures — the downgrade cause is a non-answer
  // formality) keeps the recommendations the analysis actually earned. Only
  // certification-level claims are rewritten: the body may still recommend,
  // but it must not claim certified/high-confidence status.
  const earned = opts?.earned === true;

  if (!earned) {
    // Remove recommendation language. Word-boundary protected so we don't mangle
    // longer words that contain these substrings.
    out = out.replace(/\brecommended\b/gi, "tentatively considered");
    out = out.replace(/\brecommendation\b/gi, "tentative consideration");
    // Task #2192: skip "should" → "may" replacement for non-decision advisory routes.
    // Supportive language like "you should not blame yourself" or "you should take the
    // time you need" is semantically correct in grief/relationship contexts — replacing
    // it with "may" degrades the output without adding advisory accuracy.
    if (!isNonDecisionAdvisoryFamilyString(routeFamily)) {
      out = out.replace(/\bshould\b/gi, "may");
    }
    out = out.replace(/\bbest option\b/gi, "tentative option");
  }

  const confidenceWord = earned && /^(medium|high)$/i.test(_confidence) ? _confidence.toLowerCase() : "low";
  out = out.replace(/\bhigh confidence\b/gi, `${confidenceWord === "high" ? "measured" : confidenceWord} confidence`);

  if (!earned) {
    // Replace executive brief
    out = out.replace(
      /<!--\s*BLOCK_EXECUTIVE_BRIEF\s*-->[\s\S]*?<!--\s*\/BLOCK_EXECUTIVE_BRIEF\s*-->/,
      `<!-- BLOCK_EXECUTIVE_BRIEF -->
No definitive recommendation can be made under current uncertainty.
The situation requires further validation before action.
<!-- /BLOCK_EXECUTIVE_BRIEF -->`,
    );
  }

  // Replace confidence block
  const causeText = (opts?.downgradeCause ?? []).filter(Boolean).slice(0, 4).join(", ");
  out = out.replace(
    /<!--\s*BLOCK_CONFIDENCE\s*-->[\s\S]*?<!--\s*\/BLOCK_CONFIDENCE\s*-->/,
    earned
      ? `<!-- BLOCK_CONFIDENCE -->
Measured confidence: ${_confidence}. This output is advisory rather than certified${causeText ? ` because of non-answer issues: ${causeText}` : ""}. The recommendation itself reflects the completed analysis.
<!-- /BLOCK_CONFIDENCE -->`
      : `<!-- BLOCK_CONFIDENCE -->
Confidence is insufficient for a definitive recommendation due to unresolved uncertainty and incomplete validation.
<!-- /BLOCK_CONFIDENCE -->`,
  );

  return out;
}

/**
 * STEP 4 — Inject the system's confidence level into the body if a confidence
 * block is present. Idempotent: rewrites the BLOCK_CONFIDENCE contents in-place.
 */
export function injectConfidence(text: string, confidenceLevel: string): string {
  if (!text || !confidenceLevel) return text;
  return text.replace(
    /(<!--\s*BLOCK_CONFIDENCE\s*-->)[\s\S]*?(<!--\s*\/BLOCK_CONFIDENCE\s*-->)/,
    `$1\nSystem confidence: ${confidenceLevel}.\n$2`,
  );
}

/**
 * STEP 10 — Hard invariant. Throws if an advisory body still contains
 * recommendation language. Used at the very end of `enforceTerminalAuthority`.
 */
export function assertAdvisoryInvariant(verdict: TerminalVerdict, body: string, earned: boolean = false): void {
  if (verdict !== "advisory") return;
  if (!body) return;
  // Task #2231 (R3): earned advisory bodies legitimately keep recommendation
  // language — the invariant for them is only that no certification-level
  // confidence claim survives.
  if (earned) {
    if (/\bhigh confidence\b/i.test(body)) {
      throw new Error(
        "[TERMINAL-AUTHORITY] Invariant violation: earned advisory output still claims high confidence",
      );
    }
    return;
  }
  if (/\brecommended\b|\bbest option\b|\bhigh confidence\b/i.test(body)) {
    throw new Error(
      "[TERMINAL-AUTHORITY] Invariant violation: advisory output contains recommendation language",
    );
  }
}

/**
 * STEP 6 — Choose the canonical outgoing answer body for a session.
 * Spec ordering: `synthesized_output.standard_output || protocolOutput || standard_output`.
 * Real columns: `synthesizedOutput || (adaptiveIntelligence.finalPublicAnswer) || standardOutput`.
 */
export function selectCanonicalBody(session: Session): { body: string; source: string } {
  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
  const synth = (session.synthesizedOutput || "") as string;
  // Task #1250 (PUBLISH_MATRIX rule #3 — finalPublicAnswerSource leak):
  // The legacy V1 terminal-authority writer mirrors `source` into
  // `adaptiveIntelligence.finalPublicAnswerSource`, which is the same
  // field the canonical FinalPublicAnswerSource enum
  // (server/lib/runtime/final-answer-resolver.ts:104) governs. Emit
  // canonical labels here so the V1-active path matches V2's vocab and
  // the matrix harness's Rule #3 allowlist
  // (`canonical_synthesized_output | validated_public_decision_output |
  //  verified_phase_output | advisory_recovery`) accepts the row.
  // The non-canonical legacy strings ("synthesizedOutput",
  // "adaptiveIntelligence.finalPublicAnswer", "standardOutput") leaked
  // straight onto the live PUBLISH_MATRIX row #4 source column when V2
  // was off — this is the leak that close.
  if (synth && synth.length >= 10) return { body: synth, source: "canonical_synthesized_output" };
  // Decision-logic V2-only read on terminalOutcome.finalAnswer.
  // Under steady-state V2 this branch is dead (enforceTerminalAuthority
  // is V2-bypassed at line ~222); on rollback the V2 envelope is absent
  // and the function falls through to standardOutput.
  const env = (ai as { terminalOutcome?: { finalAnswer?: string | null } | null }).terminalOutcome;
  const fpa = typeof env?.finalAnswer === "string" && env.finalAnswer.length >= 10 ? env.finalAnswer : "";
  if (fpa) return { body: fpa, source: "validated_public_decision_output" };
  const std = (session.standardOutput || "") as string;
  if (std && std.length >= 10) return { body: std, source: "provisional_baseline_fallback" };
  return { body: "", source: "none" };
}

/**
 * STEP 1 / STEP 9 — Single entrypoint. Reads the session, computes the
 * authoritative verdict, applies all required rewrites, persists every
 * touched field, and asserts the invariant.
 *
 * Returns a structured summary; the persisted session is the source of truth.
 */
export async function enforceTerminalAuthority(
  sessionId: number,
): Promise<TerminalAuthorityResult> {
  // ─── V2 BYPASS (Task #1048 activation) ─────────────────────────────────
  // Under TERMINAL_OUTCOME_V2 the resolver/sanitizer/persister own the
  // full verdict pipeline. This pre-finalization writer becomes a
  // structured no-op so it cannot race with persistTerminalOutcome.
  if (isTerminalOutcomeV2Enabled()) {
    return {
      verdict: "certified",
      rewritten: false,
      reasons: ["v2_terminal_outcome_active_bypass"],
      changedFields: [],
    };
  }

  const session = await storage.getSession(sessionId);
  if (!session) {
    return { verdict: "failed", rewritten: false, reasons: ["session_not_found"], changedFields: [] };
  }

  // Task #2445 — terminalization eligibility guard for V1 path.
  // Under V2 (enforced via isTerminalOutcomeV2Enabled above), this code is
  // unreachable in production. For V1 sessions: check that synthesis is not
  // in-progress before applying terminal authority enforcement writes.
  {
    const _taAi = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? {};
    const _taSynthStatus = typeof _taAi.synthesisStatus === "string" ? _taAi.synthesisStatus : null;
    const _taSynthState: import("./terminalization-eligibility").SynthesisState =
      _taSynthStatus === "succeeded" || _taSynthStatus === "completed" ? "completed"
      : _taSynthStatus === "failed" ? "failed"
      : _taSynthStatus === "cancelled" ? "cancelled"
      : _taSynthStatus === "running" ? "running"
      : _taSynthStatus === "scheduled" ? "scheduled"
      : _taSynthStatus === "skipped_with_reason" ? "not_required"
      : "not_scheduled";
    const { evaluateTerminalizationEligibility } = await import("./terminalization-eligibility");
    const _taElig = evaluateTerminalizationEligibility({
      sessionId,
      reachablePlannedPhaseIds: [],
      terminalPhaseIds: [],
      unsettledPhaseIds: [],
      canonicalEligibleArtifactIds: [],
      rejectedArtifacts: [],
      synthesisRequired: _taAi.synthesisAttempted === true,
      synthesisState: _taSynthState,
      providerExhausted:
        _taAi.providerUnavailable === true || _taAi.primaryProviderUnavailable === true,
      userCancelled: false,
      hardSafetyBlocked:
        _taAi.safetyHardBlock === true || _taAi.hardSafetyBlock === true,
      phaseSettlementOnly: true,
    });
    if (!_taElig.eligible) {
      console.warn(
        `[TERMINAL-AUTHORITY] Session ${sessionId}: V1 eligibility check deferred — ` +
        `action=${_taElig.action} reason=${_taElig.reason}`,
      );
      return { verdict: "certified", rewritten: false, reasons: [_taElig.reason], changedFields: [] };
    }
  }

  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
  const ta = (session.terminalAssessment as TerminalAssessment | null) || null;
  const { body: canonicalBody, source: bodySource } = selectCanonicalBody(session);

  // Hard-failed runs cannot be promoted; pass through unchanged.
  if (session.finalStatus === "failed" || session.finalStatus === "hardlocked") {
    const verdict: TerminalVerdict = "failed";
    assertAdvisoryInvariant(verdict, canonicalBody);
    await storage.createAuditLog({
      sessionId,
      action: "terminal_authority_applied",
      details: {
        verdict,
        rewritten: false,
        bodySource,
        bodyLength: canonicalBody.length,
        reasons: ["session_already_failed"],
      },
    });
    return { verdict, rewritten: false, reasons: ["session_already_failed"], changedFields: [] };
  }

  // Withheld runs likewise pass through — there is no body to police.
  if (session.outputStatus === "withheld") {
    const verdict: TerminalVerdict = "withheld";
    await storage.createAuditLog({
      sessionId,
      action: "terminal_authority_applied",
      details: { verdict, rewritten: false, bodySource, reasons: ["already_withheld"] },
    });
    return { verdict, rewritten: false, reasons: ["already_withheld"], changedFields: [] };
  }

  const failureCheck = hasCriticalFailure(session);
  const changedFields: string[] = [];

  if (failureCheck.critical) {
    return await forceAdvisoryMode(sessionId, session, canonicalBody, bodySource, failureCheck.reasons, changedFields);
  }

  return await normalizeCertifiedOutput(sessionId, session, canonicalBody, bodySource, changedFields);
}

/**
 * STEP 2 — Force the entire session into advisory mode. Persists every
 * touched field atomically (each storage call commits independently, in the
 * order required by the canonical state machine).
 */
async function forceAdvisoryMode(
  sessionId: number,
  session: Session,
  canonicalBody: string,
  bodySource: string,
  reasons: string[],
  changedFields: string[],
): Promise<TerminalAuthorityResult> {
  // 1. Hard override verdict via the canonical finalization status writer.
  //    This downgrades finalStatus to "degraded" while preserving the
  //    delivered body (outputStatus="delivered"), which is exactly the
  //    advisory tuple per shared/governance-contract.
  if (session.finalStatus !== "degraded" && session.finalStatus !== "failed") {
    try {
      // enforceTerminalAuthority entrypoint (line ~209) is V2-bypassed; this branch is unreachable under V2.
      await legacyWriteFinalizationStatusColumns(
        sessionId,
        "degraded",
        session.outputStatus === "delivered" || session.outputStatus === "certified"
          ? "delivered"
          : (session.outputStatus || "delivered"),
        session.failureReason || `terminal_authority: ${reasons.join(",")}`.slice(0, 480),
      );
      changedFields.push("finalStatus");
    } catch (e) {
      console.warn(`[TERMINAL-AUTHORITY] finalization status downgrade failed for ${sessionId}:`, e);
    }
  }

  // 2. terminalAssessment normalization
  const existingTa =
    (session.terminalAssessment as TerminalAssessment | null) ||
    ({
      usable_answer_exists: !!canonicalBody,
      certification_passed: false,
      answer_critical_failures: [],
      non_answer_critical_failures: [],
      blocking_failures: [],
      delivery_tier: "advisory" as TerminalState,
    } as TerminalAssessment);

  const newTa: TerminalAssessment = {
    ...existingTa,
    delivery_tier: "advisory",
    certification_passed: false,
    blocking_failures: existingTa.blocking_failures && existingTa.blocking_failures.length > 0
      ? existingTa.blocking_failures
      : reasons,
  };
  if (
    existingTa.delivery_tier !== newTa.delivery_tier ||
    existingTa.certification_passed !== newTa.certification_passed
  ) {
    try {
      await storage.updateSessionTerminalAssessment(sessionId, newTa);
      changedFields.push("terminalAssessment");
    } catch (e) {
      console.warn(`[TERMINAL-AUTHORITY] terminalAssessment update failed for ${sessionId}:`, e);
    }
  }

  // 3. Rewrite body to advisory framing
  const _forceAdvisoryAi = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? {};
  const _taRouteFamily =
    (_forceAdvisoryAi.lockedRouteFamily as string | null) ?? (_forceAdvisoryAi.routeFamily as string | null) ?? session.routeFamily ?? null;

  // Task #2231 (R3): distinguish EARNED from UNEARNED downgrades. Earned =
  // the confidence instrument measured Medium/High (degraded/rescue paths cap
  // to Low, so Medium/High implies a genuine measurement) AND there are no
  // answer-critical failures — i.e. the downgrade cause is a non-answer
  // formality. Earned downgrades keep the recommendations the analysis
  // earned; only certification-level claims are rewritten. Kill switch:
  // REAL_WORK_REEARN_V1=0 restores the unconditional full strip.
  const _measuredLevel =
    typeof _forceAdvisoryAi.confidenceLevel === "string" ? (_forceAdvisoryAi.confidenceLevel as string) : null;
  const _taForEarned = (session.terminalAssessment as TerminalAssessment | null) || null;
  const _noAnswerCriticalFailures =
    !_taForEarned ||
    !Array.isArray(_taForEarned.answer_critical_failures) ||
    _taForEarned.answer_critical_failures.length === 0;
  const earned =
    featureFlags.realWorkReearnV1 &&
    (_measuredLevel === "Medium" || _measuredLevel === "High") &&
    _noAnswerCriticalFailures;

  let rewritten = false;
  let newBody = canonicalBody;
  if (canonicalBody) {
    newBody = rewriteToAdvisory(
      canonicalBody,
      earned && _measuredLevel ? _measuredLevel.toLowerCase() : "low",
      _taRouteFamily,
      { earned, downgradeCause: reasons },
    );
    if (newBody !== canonicalBody) {
      try {
        await storage.updateSessionSynthesizedOutput(sessionId, newBody);
        changedFields.push("synthesizedOutput");
        rewritten = true;
      } catch (e) {
        console.warn(`[TERMINAL-AUTHORITY] synthesizedOutput update failed for ${sessionId}:`, e);
      }
    }
  }

  // 4. Force confidence alignment in adaptiveIntelligence and mirror the
  //    canonical answer to finalPublicAnswer so downstream surfaces (verify
  //    page, exporters, public-response endpoint) read a single body.
  //    Task #2231 (R3): an earned downgrade keeps the measured confidence
  //    level and records the true (non-answer) downgrade cause instead of
  //    overwriting with a blanket "Low".
  await storage.updateSessionAdaptiveIntelligence(sessionId, {
    confidenceLevel: earned && _measuredLevel ? _measuredLevel : "Low",
    confidenceJustification: earned
      ? `Advisory (not certified) due to non-answer issues: ${reasons.slice(0, 4).join(", ")}. Measured confidence preserved.`
      : "Confidence reduced due to failed certification and incomplete validation.",
    terminalVerdict: "advisory",
    terminalAuthorityReasons: reasons,
    advisoryDowngradeEarned: earned,
    finalPublicAnswer: newBody,
    finalPublicAnswerSource: bodySource,
  });
  changedFields.push("adaptiveIntelligence.confidenceLevel");
  // v1-read-allow: Task #1260 — string literal in an audit-log changed-fields
  // array. NOT a read of `adaptiveIntelligence.finalPublicAnswer`; the static
  // guard's `\.adaptiveIntelligence\.finalPublicAnswer\b` regex matches inside
  // the string literal but no field access occurs.
  changedFields.push("adaptiveIntelligence.finalPublicAnswer");

  // 5. STEP 10 invariant
  assertAdvisoryInvariant("advisory", newBody, earned);

  await storage.createAuditLog({
    sessionId,
    action: "terminal_authority_applied",
    details: {
      verdict: "advisory",
      rewritten,
      earned,
      bodySource,
      bodyLength: newBody.length,
      reasons,
      changedFields,
    },
  });

  return { verdict: "advisory", rewritten, reasons, changedFields };
}

/**
 * STEP 4 — Normalize a successful certified run. Ensures publication_state,
 * delivery_tier, certification_passed all agree, and that the confidence
 * block in the body matches the system-recorded confidence.
 */
async function normalizeCertifiedOutput(
  sessionId: number,
  session: Session,
  canonicalBody: string,
  bodySource: string,
  changedFields: string[],
): Promise<TerminalAuthorityResult> {
  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};

  // 1. Canonical finalization status — ensure tuple is (certified, delivered).
  if (session.finalStatus !== "certified" || session.outputStatus !== "delivered") {
    try {
      // enforceTerminalAuthority entrypoint (line ~209) is V2-bypassed; this branch is unreachable under V2.
      await legacyWriteFinalizationStatusColumns(
        sessionId,
        "certified",
        "delivered",
        null,
      );
      changedFields.push("finalStatus");
    } catch (e) {
      console.warn(`[TERMINAL-AUTHORITY] certified normalization failed for ${sessionId}:`, e);
    }
  }

  // 2. terminalAssessment
  const existingTa =
    (session.terminalAssessment as TerminalAssessment | null) ||
    ({
      usable_answer_exists: !!canonicalBody,
      certification_passed: true,
      answer_critical_failures: [],
      non_answer_critical_failures: [],
      blocking_failures: [],
      delivery_tier: "certified" as TerminalState,
    } as TerminalAssessment);
  if (
    existingTa.delivery_tier !== "certified" ||
    existingTa.certification_passed !== true
  ) {
    try {
      await storage.updateSessionTerminalAssessment(sessionId, {
        ...existingTa,
        delivery_tier: "certified",
        certification_passed: true,
      });
      changedFields.push("terminalAssessment");
    } catch (e) {
      console.warn(`[TERMINAL-AUTHORITY] terminalAssessment update failed for ${sessionId}:`, e);
    }
  }

  // 3. Inject confidence into body
  const confidenceLevel = (ai.confidenceLevel as string | undefined) || "";
  let newBody = canonicalBody;
  if (canonicalBody && confidenceLevel) {
    newBody = injectConfidence(canonicalBody, confidenceLevel);
    if (newBody !== canonicalBody) {
      try {
        await storage.updateSessionSynthesizedOutput(sessionId, newBody);
        changedFields.push("synthesizedOutput");
      } catch (e) {
        console.warn(`[TERMINAL-AUTHORITY] synthesizedOutput update failed for ${sessionId}:`, e);
      }
    }
  }

  // 4. Mirror canonical answer to AI for downstream surfaces.
  await storage.updateSessionAdaptiveIntelligence(sessionId, {
    terminalVerdict: "certified",
    terminalAuthorityReasons: [],
    finalPublicAnswer: newBody,
    finalPublicAnswerSource: bodySource,
  });
  // v1-read-allow: Task #1260 — string literal in an audit-log changed-fields
  // array (mirror of the certified-path push above). NOT a read.
  changedFields.push("adaptiveIntelligence.finalPublicAnswer");

  await storage.createAuditLog({
    sessionId,
    action: "terminal_authority_applied",
    details: {
      verdict: "certified",
      rewritten: newBody !== canonicalBody,
      bodySource,
      bodyLength: newBody.length,
      reasons: [],
      changedFields,
    },
  });

  return { verdict: "certified", rewritten: newBody !== canonicalBody, reasons: [], changedFields };
}
