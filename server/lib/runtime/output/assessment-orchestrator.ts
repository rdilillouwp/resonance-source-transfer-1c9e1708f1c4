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
  opts: { promptText?: string | null; safetyBlocked?: boolean } = {},
): AnswerabilityInputs {
  const a = ai ?? {};
  return {
    groundingCoverageRatio: num(a.groundingCoverageRatio, 0.5),
    strongGroundingRatio: num(a.strongGroundingRatio, 0.4),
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
  const answerability = evaluateAnswerability(
    // Task #995: thread promptText + safetyBlocked into the evaluator so
    // the decision-shape band downgrade is active in the production
    // assessment orchestrator (not only in unit tests).
    buildAnswerabilityInputsFromAdaptiveIntelligence(ai, {
      promptText: input.prompt ?? null,
      safetyBlocked: !!(ai as Record<string, unknown>)?.safetyBlocked,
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
