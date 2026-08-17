// Assessment orchestrator (task #817)
//
// Single source of truth for "given a prompt + the persisted runtime state
// payload, produce an InternalAssessment". Until task #817 this logic was
// inlined inside the /api/sessions/:id/public-response handler in
// `server/routes.ts`. Extracting it here lets the validation suites under
// `tests/integration/` exercise the same orchestrator the production
// endpoint runs — i.e. the assertions cover the full path (classifier +
// challenge detector + answerability evaluator + shadow emitters +
// assembler), not just the final assembler step.
//
// The orchestrator is intentionally pure and synchronous: it does no I/O,
// no DB reads, no network. The caller (route handler or test) is
// responsible for collecting `adaptiveIntelligence` and the relevant
// audit-log derived payloads and handing them in as plain objects. This
// keeps the integration tests deterministic and lets the endpoint stay a
// thin adapter.

import type { InternalAssessment } from "@shared/canonical-types";
import {
  evaluateAnswerability,
  type AnswerabilityInputs,
  type ContradictionSeverity,
  type ConclusionStability,
} from "./answerability-evaluator";
import { classifyPromptComplexity } from "./prompt-complexity-classifier";
import { detectChallengeFindings } from "./challenge-detector";
import {
  buildShadowAssessmentFields,
  type RawConstraintEntry,
  type RawContradictionEntry,
  type RawSelfCorrectionEntry,
  type RawInevitabilityEntry,
} from "./shadow-feature-emitters";
import { featureFlags } from "../feature-flags";

/**
 * Inputs to the orchestrator. Every field is optional so callers can hand
 * in whatever signals they have. Missing signals fall back to the same
 * defaults the legacy inline path used.
 */
export interface AssessmentOrchestratorInput {
  /** The user's original prompt (verbatim). */
  prompt: string;
  /** `session.adaptiveIntelligence` payload (or any equivalent JSON). */
  adaptiveIntelligence?: Record<string, unknown> | null;
  /**
   * Pre-extracted shadow inputs. Callers that already pulled these out of
   * audit logs (e.g. the route handler) hand them in directly; the
   * orchestrator does NOT touch storage itself.
   */
  shadowInputs?: {
    constraints?: RawConstraintEntry[] | null;
    contradictions?: RawContradictionEntry[] | null;
    groundingSources?: string[] | null;
    insufficiencyGaps?: string[] | null;
    selfCorrection?: RawSelfCorrectionEntry | null;
    inevitability?: RawInevitabilityEntry | null;
  };
}

function num(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function readContradictionSeverity(v: unknown): ContradictionSeverity {
  if (v === "minor" || v === "major" || v === "blocking" || v === "none") return v;
  return "none";
}

function readConclusionStability(v: unknown): ConclusionStability {
  if (v === "fluctuating" || v === "unstable" || v === "stable") return v;
  return "stable";
}

/**
 * Build the AnswerabilityInputs the evaluator expects from the persisted
 * `adaptiveIntelligence` payload. Centralised so the route handler and
 * integration tests can never drift on field names / defaults.
 */
export function buildAnswerabilityInputsFromAdaptiveIntelligence(
  ai: Record<string, unknown> | null | undefined,
  opts: { promptText?: string | null; safetyBlocked?: boolean; routeFamily?: string | null; evidenceAbsentConservative?: boolean } = {},
): AnswerabilityInputs {
  const a = ai ?? {};
  // Task #2202: resolve the effective route family once so the routeFamily
  // signal and the personal_advisory_reflection promotion flag below stay in
  // lockstep (single source — no drift between the two fields).
  const _resolvedRouteFamily: string | null =
    opts.routeFamily ?? (a.lockedRouteFamily as string | null) ?? (a.routeFamily as string | null) ?? null;
  // Task #2230 (WS4): when NO evidence signals were produced this session,
  // the caller sets evidenceAbsentConservative so the grounding ratios fall
  // back to 0 (honest "thin evidence") instead of the optimistic 0.5/0.4.
  // This prevents fabricated grounding numbers from producing a misleading
  // "partial/strong" evidence band before any evidence exists. Route-aware
  // promotion in evaluateAnswerability still protects advisory/decision
  // routes from being wrongly forced to withhold.
  const coverageFallback = opts.evidenceAbsentConservative ? 0 : 0.5;
  const strongFallback = opts.evidenceAbsentConservative ? 0 : 0.4;
  return {
    groundingCoverageRatio: num(a.groundingCoverageRatio, coverageFallback),
    strongGroundingRatio: num(a.strongGroundingRatio, strongFallback),
    verificationFailures: Math.max(0, num(a.verificationFailures, 0) | 0),
    criticalUnverified: Math.max(0, num(a.criticalUnverified, 0) | 0),
    contradictionSeverity: readContradictionSeverity(a.contradictionSeverity),
    missingCriticalInputs: Array.isArray(a.missingCriticalInputs)
      ? (a.missingCriticalInputs as unknown[]).filter(x => typeof x === "string") as string[]
      : [],
    conclusionStability: readConclusionStability(a.conclusionStability),
    externalEvidenceRequiredAndMissing: !!a.externalEvidenceRequiredAndMissing,
    // Task #995: forward the user's prompt + safety signal so the
    // evaluator can apply the decision-shape downgrade (low → qualified)
    // in the live orchestration path. Without this, the ambiguity
    // routing fires only in unit tests.
    promptText: opts.promptText ?? undefined,
    safetyBlocked: !!opts.safetyBlocked,
    // Task #2192: forward routeFamily so non-decision advisory sessions get
    // the band promotion (low → qualified) via the non-decision advisory path.
    routeFamily: _resolvedRouteFamily,
    // Task #2202: personal_advisory_reflection sessions (grief / relationship /
    // validation) have no detectable decision shape; flag them so the evaluator
    // promotes the band low → qualified without requiring a decision shape.
    isNonDecisionAdvisory: _resolvedRouteFamily === "personal_advisory_reflection",
  };
}

/**
 * Live assessment orchestrator. Same logic the production
 * /api/sessions/:id/public-response endpoint uses.
 */
export function buildInternalAssessment(
  input: AssessmentOrchestratorInput,
): InternalAssessment {
  const ai = input.adaptiveIntelligence ?? {};
  const complexityResult = classifyPromptComplexity(input.prompt);
  const challengeFindings = detectChallengeFindings(input.prompt);

  // Task #2161 / #2230 — Answerability gate evidence guard.
  // evaluateAnswerability() consumes evidence signals (groundingCoverageRatio,
  // verificationFailures, criticalUnverified) from adaptiveIntelligence. When
  // these fields are absent, buildAnswerabilityInputsFromAdaptiveIntelligence()
  // used to silently supply optimistic defaults (0.5/0.4) that produce a
  // misleading "partial/qualified" evidence band before any evidence exists.
  // Task #2161 detected the absence (observability-only). Task #2230 (WS4)
  // gives that detection a consequence: fail toward caution by flooring the
  // grounding fallbacks to 0 (see _evidenceAbsentConservative below).
  const _aiRaw = ai as Record<string, unknown>;
  const _evidenceDataPresent = typeof _aiRaw.groundingCoverageRatio === "number"
    || typeof _aiRaw.verificationFailures === "number"
    || typeof _aiRaw.criticalUnverified === "number";
  // Task #2230 (WS4): when the evidence subsystem produced NO signals for this
  // session, the previous behavior silently supplied optimistic defaults
  // (groundingCoverageRatio=0.5, strongGroundingRatio=0.4) — a "log FAIL and
  // ship" that could yield a "partial/strong" evidence band before any evidence
  // existed. Fail toward caution: fall back to honest 0/0 ("thin evidence") so
  // the band cannot be optimistically inflated by fabricated grounding numbers.
  // Route-aware promotion inside evaluateAnswerability still keeps advisory /
  // decision-shaped routes at "qualified" (a conditional answer), so this is a
  // downgrade of unearned confidence — never a forced withhold.
  const _evidenceAbsentConservative = !_evidenceDataPresent && featureFlags.failedChecksConsequencesV1;
  if (!_evidenceDataPresent) {
    console.debug(
      "[ANSWERABILITY-GATE] no evidence signals available " +
      "(groundingCoverageRatio/verificationFailures/criticalUnverified absent from adaptiveIntelligence); " +
      (_evidenceAbsentConservative
        ? "failing toward caution — grounding ratios floored to 0 (thin evidence)"
        : "band will use legacy optimistic defaults"),
    );
  }

  const answerability = evaluateAnswerability(
    // Task #995: thread promptText + safetyBlocked into the evaluator so
    // the decision-shape band downgrade is active in the production
    // assessment orchestrator (not only in unit tests).
    // Task #2192: also thread routeFamily for the non-decision advisory promotion.
    buildAnswerabilityInputsFromAdaptiveIntelligence(ai, {
      promptText: input.prompt ?? null,
      safetyBlocked: !!_aiRaw.safetyBlocked,
      routeFamily: (_aiRaw.lockedRouteFamily as string | null) ?? (_aiRaw.routeFamily as string | null) ?? null,
      // Task #2230 (WS4): floor grounding fallbacks to 0 when no evidence exists.
      evidenceAbsentConservative: _evidenceAbsentConservative,
    }),
  );

  const shadow = input.shadowInputs ?? {};
  const shadowFields = buildShadowAssessmentFields({
    constraints: shadow.constraints ?? null,
    contradictions: shadow.contradictions ?? null,
    groundingSources: shadow.groundingSources ?? null,
    insufficiencyGaps: shadow.insufficiencyGaps ?? null,
    selfCorrection: shadow.selfCorrection ?? null,
    inevitability: shadow.inevitability ?? null,
  });

  return {
    complexity: complexityResult.complexity,
    answerability: answerability.band,
    supportSignals: answerability.supportSignals,
    weaknessSignals: answerability.weaknessSignals,
    missingInputs: answerability.missingInputs,
    challengeFindings,
    ...(answerability.blockedConclusion ? { blockedConclusion: answerability.blockedConclusion } : {}),
    ...shadowFields,
  };
}
