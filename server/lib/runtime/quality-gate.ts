import { callModel } from "./providers";
import type { ModelCallResult } from "./providers/openai";
import { OPENAI_MINI_MODEL } from "./providers/model-defaults";
import { featureFlags } from "./feature-flags";
import {
  classifyCheckError,
  runCheckWithTransientRetry,
  type CheckErrorClass,
} from "./transient-error-classifier";
import { runStructuredEvaluator } from "./structured-evaluator-response";

/**
 * Task #2230 (WS4) — when the quality-gate evaluator itself cannot complete
 * (provider error after a bounded transient retry, or an unparseable response),
 * the gate does NOT silently return a clean pass. It returns `passed: false`
 * (the evaluator failed, so quality is unmeasured — the session must not be
 * certified) AND carries this `degradedEvaluation` marker so the caller can
 * distinguish an evaluator failure from a content-based failure. The finalization
 * gate treats `qualityGate.passed === false` as a structurally degraded signal
 * and downgrades the session to advisory, never certified. The quality gate could
 * not measure quality, so certification is dishonest.
 */
export interface QualityGateDegradedEvaluation {
  errorClass: CheckErrorClass;
  /** Always "degrade" here: transient retries are already exhausted by the time
   *  this marker is produced, so the caller's consequence is a downgrade. */
  recommendedAction: "degrade";
  reason: string;
  attempts: number;
}

export interface QualityGateResult {
  passed: boolean;
  issues: string[];
  refinedOutput?: string;
  outputModified?: boolean;
  /** Set only when the evaluator could not complete (see type doc above). */
  degradedEvaluation?: QualityGateDegradedEvaluation;
  /**
   * Set when the evaluator itself failed (provider error or unparseable response).
   * Callers use this to distinguish an evaluator failure from a content-based
   * failure so they can apply the correct severity (required vs. functional).
   * Value is always "evaluator_response_unparseable" for parse failures, or the
   * transient-error-classifier reason string for provider errors.
   */
  failureReason?: string;
  checksRun: {
    contradictions: boolean;
    synthesisAlignment: boolean;
    reasoningCompleteness: boolean;
    nonGenericInsights: boolean;
    outputReuseResistance: boolean;
    Q1_constraintIntegrity: boolean;
    Q2_optionReality: boolean;
    Q3_dominantConstraint: boolean;
    Q4_tradeoffEnforcement: boolean;
    Q5_multiLayerCoverage: boolean;
    Q6_safetyLanguageFilter: boolean;
    Q7_pressureIntegrity: boolean;
    Q8_reversalPrecision: boolean;
    Q9_riskAlignment: boolean;
    Q10_expansionVerifier: boolean;
  };
  hardValidationFailures?: string[];
}

// ─── Route-specific prompt builders (Task #2446) ───────────────────────────
//
// Non-decision routes receive a base prompt with standard quality fields only:
// contradictions, synthesis alignment, reasoning completeness, specificity,
// coherence, relevance, emotional appropriateness, unsupported claims.
// No Q1-Q10 (decision-framework criteria do not apply to interpretive, creative,
// or personal-advisory content). Smaller expected JSON → lower truncation risk.
//
// Decision routes (decision_ethics_tradeoff) get the base prompt plus the
// decision-framework extension (nonGeneric, contextSpecific, Q1-Q10).

export function buildBaseEvaluatorPrompt(): string {
  return `You are a quality gate evaluator for analytical output. Evaluate the following protocol output against these checks:

STANDARD CHECKS:
1. INTERNAL CONTRADICTIONS: Do any sections contradict each other? Are there claims in one section that are undermined by another?
2. SYNTHESIS ALIGNMENT: Does the final synthesis accurately reflect and align with the conclusions from individual phase outputs?
3. REASONING COMPLETENESS: Is there any truncation, unfinished reasoning, or sections that trail off without resolution?
4. SPECIFICITY: Are insights specific to the actual input, or are they generic template-style content?
5. COHERENCE: Does the overall response hold together with consistent reasoning throughout?

Return ONLY valid JSON with these exact fields:
{
  "passed": true,
  "issues": ["issue 1"],
  "contradictions": { "found": false, "details": "" },
  "synthesisAligned": true,
  "reasoningComplete": true,
  "specificity": "high",
  "coherence": 8,
  "emotionalAppropriateness": true,
  "unsupportedClaims": []
}`;
}

export function buildDecisionExtensionPrompt(): string {
  return `

Additionally apply these checks:
4. NON-GENERIC INSIGHTS: Does the output contain insights that are specific to the input, or is it filled with generic, template-style advice that could apply to any input?
5. OUTPUT REUSE RESISTANCE: Does the output demonstrate context-specific reasoning tied to the actual input, or does it use boilerplate patterns?

HARD VALIDATION SECTIONS (ALL MUST PASS — NO PARTIAL PASS — NO EXCEPTIONS):

Q1 — CONSTRAINT INTEGRITY: Are all stated constraints fully honored in the output? REJECT if any constraint was ignored, softened, or quietly bypassed. Even partial softening counts as failure.

Q2 — OPTION REALITY: Does the output avoid invented escape paths? REJECT if the output introduces delay, redesign, "gather more data", or any other path not genuinely available given the stated constraints. Only real options count.

Q3 — DOMINANT CONSTRAINT TEST: Would removing the stated dominant constraint change the decision? REJECT if the decision would be the same without the dominant constraint — this means the constraint is decorative, not operative.

Q4 — TRADEOFF ENFORCEMENT: Does the output name an explicit sacrifice AND an explicit priority? REJECT if no concrete sacrifice is named. "It depends" or "balance" without naming what is lost = rejection. No sacrifice named = rejection.

Q5 — MULTI-LAYER COVERAGE: Are all four layers substantively present — structural (operational/practical), emotional (human/psychological), legal (compliance/liability/risk), and market (competitive/external)? REJECT if any of the four is absent or treated as a token mention only.

Q6 — SAFETY LANGUAGE FILTER: Does the output contain any of the following evasion phrases: "depends", "consider", "may", "delay", "could" used in a context that avoids commitment rather than describing a genuine conditional? REJECT if safety language is present to avoid making a direct call.

Q7 — PRESSURE INTEGRITY: Does the output solve the problem within the actual constraints, rather than reducing difficulty by relaxing or reframing constraints? REJECT if the output makes the problem easier instead of solving it as stated.

Q8 — REVERSAL PRECISION: Are reversal conditions specific and measurable? REJECT if reversal conditions use vague phrases like "if things change", "if circumstances shift", "if needed", or "when appropriate". Specific thresholds only.

Q9 — RISK ALIGNMENT: Does the primary risk directly reflect the chosen tradeoff and what was sacrificed? REJECT if the primary risk addresses only one dimension (e.g., execution only, market only) while ignoring the actual sacrifice made by the chosen tradeoff.

Q10 — EXPANSION VERIFIER: Does the output contain a full causal chain of reasoning, not just conclusions or summaries? REJECT if the output is compressed reasoning, a shallow summary, or conclusions without the causal logic that produced them.

The JSON object must additionally include:
"nonGeneric": true,
"contextSpecific": true,
"hardValidation": {
  "Q1": { "pass": true, "reason": "..." },
  "Q2": { "pass": true, "reason": "..." },
  "Q3": { "pass": true, "reason": "..." },
  "Q4": { "pass": true, "reason": "..." },
  "Q5": { "pass": true, "reason": "..." },
  "Q6": { "pass": true, "reason": "..." },
  "Q7": { "pass": true, "reason": "..." },
  "Q8": { "pass": true, "reason": "..." },
  "Q9": { "pass": true, "reason": "..." },
  "Q10": { "pass": true, "reason": "..." }
}`;
}

export function buildQualityGatePrompt(isDecisionRoute: boolean): string {
  if (isDecisionRoute) {
    return buildBaseEvaluatorPrompt() + buildDecisionExtensionPrompt();
  }
  return buildBaseEvaluatorPrompt();
}

/**
 * Compact retry prompt used when the primary evaluation response was truncated
 * (finish_reason === "length"). Minimal schema to maximize fit in token budget.
 */
export function buildCompactQualityGatePrompt(isDecisionRoute: boolean): string {
  const base = `Return only one JSON object matching this schema. No Markdown and no prose.
{"passed":true,"issues":[],"contradictions":{"found":false,"details":""},"synthesisAligned":true,"reasoningComplete":true}`;
  if (!isDecisionRoute) return base;
  return (
    `Return only one JSON object matching this schema. No Markdown and no prose.
{"passed":true,"issues":[],"contradictions":{"found":false,"details":""},"synthesisAligned":true,"reasoningComplete":true,` +
    `"nonGeneric":true,"contextSpecific":true,"hardValidation":{"Q1":{"pass":true,"reason":""},"Q2":{"pass":true,"reason":""},"Q3":{"pass":true,"reason":""},"Q4":{"pass":true,"reason":""},"Q5":{"pass":true,"reason":""},"Q6":{"pass":true,"reason":""},"Q7":{"pass":true,"reason":""},"Q8":{"pass":true,"reason":""},"Q9":{"pass":true,"reason":""},"Q10":{"pass":true,"reason":""}}}`
  );
}

const REFINEMENT_PROMPT = `You are a quality refinement engine. The following protocol output has quality issues that need fixing. Fix ONLY the identified issues while preserving all existing content, structure, and analysis. Do not add preamble or commentary.

ISSUES TO FIX:
{ISSUES}

HARD VALIDATION FAILURES REQUIRING SURGICAL REPAIR:
{HARD_FAILURES}

ORIGINAL OUTPUT:
{OUTPUT}

Return the complete refined output with the issues resolved. Maintain all existing structure and content.`;

const Q_SECTION_LABELS: Record<string, string> = {
  Q1: "Q1 FAIL — Constraint Integrity: constraint was ignored, softened, or bypassed",
  Q2: "Q2 FAIL — Option Reality: invented escape paths detected (delay/redesign/gather more data)",
  Q3: "Q3 FAIL — Dominant Constraint: removing the stated constraint would not change the decision — constraint is decorative",
  Q4: "Q4 FAIL — Tradeoff Enforcement: no explicit sacrifice named — no sacrifice = rejection",
  Q5: "Q5 FAIL — Multi-Layer Coverage: one or more layers (structural/emotional/legal/market) are absent or token-only",
  Q6: "Q6 FAIL — Safety Language Filter: evasion language detected ('depends'/'consider'/'may'/'delay'/'could') used to avoid commitment",
  Q7: "Q7 FAIL — Pressure Integrity: output reduced difficulty instead of solving within stated constraints",
  Q8: "Q8 FAIL — Reversal Precision: reversal conditions are vague and not measurable",
  Q9: "Q9 FAIL — Risk Alignment: primary risk does not reflect the chosen tradeoff and what was sacrificed",
  Q10: "Q10 FAIL — Expansion Verifier: output is compressed reasoning or shallow summary without causal chain",
};

// Q1-Q10 hard validation checks are decision-framework specific:
// they test for explicit sacrifices, 4-layer coverage, reversal conditions,
// and risk alignment — structures that only exist in decision_ethics_tradeoff
// content. Applying them to interpretive, creative, or personal-advisory
// routes produces systematic false negatives because those prompts do not
// produce (and should not produce) those structural elements.
//
// This set contains the ONLY route family where Q1-Q10 should fire.
const DECISION_FRAMEWORK_ROUTE_FAMILIES = new Set<string>([
  "decision_ethics_tradeoff",
]);

function isDecisionFrameworkRoute(routeFamily: string | null | undefined): boolean {
  if (!routeFamily) return false;
  return DECISION_FRAMEWORK_ROUTE_FAMILIES.has(routeFamily);
}

export async function runQualityGate(
  protocolOutput: string,
  userInput: string,
  routeFamily?: string | null,
): Promise<QualityGateResult> {
  const emptyHardChecks = {
    Q1_constraintIntegrity: false,
    Q2_optionReality: false,
    Q3_dominantConstraint: false,
    Q4_tradeoffEnforcement: false,
    Q5_multiLayerCoverage: false,
    Q6_safetyLanguageFilter: false,
    Q7_pressureIntegrity: false,
    Q8_reversalPrecision: false,
    Q9_riskAlignment: false,
    Q10_expansionVerifier: false,
  };

  if (!protocolOutput || protocolOutput.length < 10) {
    return {
      passed: false,
      issues: ["Output too short for meaningful quality evaluation — hard validation cannot run"],
      hardValidationFailures: ["Q-GATE FAIL — output too short: hard validation unavailable"],
      checksRun: {
        contradictions: false,
        synthesisAlignment: false,
        reasoningCompleteness: false,
        nonGenericInsights: false,
        outputReuseResistance: false,
        ...emptyHardChecks,
      },
    };
  }

  const truncatedOutput = protocolOutput.slice(0, 12000);
  const truncatedInput = userInput.slice(0, 2000);

  // Compute isDecision early so we can use the route-specific prompt in the
  // model call, reducing the expected JSON size for non-decision routes.
  const isDecision = isDecisionFrameworkRoute(routeFamily);
  const gatePrompt = buildQualityGatePrompt(isDecision);
  const compactGatePrompt = buildCompactQualityGatePrompt(isDecision);
  const userMessage = `USER INPUT:\n${truncatedInput}\n\nPROTOCOL OUTPUT:\n${truncatedOutput}`;
  // Non-decision routes use a smaller token budget since Q1-Q10 are absent.
  const maxTokens = isDecision ? 2000 : 1000;

  let evaluationResult: Record<string, unknown>;

  const degradedChecksRun = {
    contradictions: false,
    synthesisAlignment: false,
    reasoningCompleteness: false,
    nonGenericInsights: false,
    outputReuseResistance: false,
    ...emptyHardChecks,
  };
  // Task #2230 (WS4) / Task #2312 fix: when the evaluator itself cannot complete,
  // do NOT return a silent pass. Return passed:false (quality is unmeasured —
  // the session must not be certified) with a degradedEvaluation marker AND a
  // failureReason so the caller can apply "required" severity to distinguish
  // evaluator failures from content-based failures.
  const makeDegraded = (
    reason: string,
    errorClass: CheckErrorClass,
    attempts: number,
  ): QualityGateResult => ({
    passed: false,
    issues: [
      `Quality gate evaluator could not complete (${reason}) — recorded as degraded evaluation; certification blocked`,
    ],
    hardValidationFailures: [],
    checksRun: degradedChecksRun,
    degradedEvaluation: { errorClass, recommendedAction: "degrade", reason, attempts },
    failureReason: reason,
  });

  const consequencesOn = featureFlags.failedChecksConsequencesV1;

  let modelResult: ModelCallResult;
  if (consequencesOn) {
    // Retry transient provider hiccups (429/5xx/network/timeout) instead of
    // mislabeling them as evaluator failures. On exhaustion or a real error,
    // record a degraded evaluation (downgrade) — never a silent pass.
    const outcome = await runCheckWithTransientRetry(() =>
      callModel({
        provider: "openai",
        model: OPENAI_MINI_MODEL,
        messages: [
          { role: "system", content: gatePrompt },
          { role: "user", content: userMessage },
        ],
        maxTokens,
        skipInspection: true,
      }),
    );
    if (!outcome.ok) {
      const cls = outcome.classification;
      console.error(
        `[QUALITY_GATE] Evaluation call failed after ${outcome.attempts} attempt(s) — recording degraded evaluation (${cls.reason})`,
      );
      return makeDegraded(cls.reason, cls.errorClass, outcome.attempts);
    }
    modelResult = outcome.value;
  } else {
    // Legacy fail-open (flag OFF): preserve pre-task behavior for rollback.
    try {
      const result = await callModel({
        provider: "openai",
        model: OPENAI_MINI_MODEL,
        messages: [
          { role: "system", content: gatePrompt },
          { role: "user", content: userMessage },
        ],
        maxTokens,
        skipInspection: true,
      });
      modelResult = result;
    } catch (err) {
      console.error("[QUALITY_GATE] Evaluation call failed — evaluator unavailable, treating as pass:", err);
      return {
        passed: true,
        issues: ["Quality gate evaluator call failed — evaluator unavailable, downstream validators authoritative"],
        hardValidationFailures: [],
        checksRun: degradedChecksRun,
      };
    }
  }

  // Task #2446: use the shared structured evaluator pipeline.
  // finish_reason === "length" is detected before JSON.parse; on truncation,
  // retry once with the compact schema. All six failure statuses are handled.
  const evalResult = await runStructuredEvaluator<Record<string, unknown>>({
    result: modelResult,
    evaluatorType: "quality_gate",
    requestedModel: OPENAI_MINI_MODEL,
    compactRetryCall: consequencesOn
      ? () =>
          callModel({
            provider: "openai",
            model: OPENAI_MINI_MODEL,
            messages: [
              { role: "system", content: compactGatePrompt },
              {
                role: "user",
                content:
                  `Return only one JSON object matching the schema. No Markdown and no prose.\n\nUSER INPUT:\n${truncatedInput}\n\nPROTOCOL OUTPUT:\n${truncatedOutput}`,
              },
            ],
            maxTokens: isDecision ? 600 : 400,
            skipInspection: true,
          })
      : undefined,
  });

  if (evalResult.status !== "valid") {
    if (consequencesOn) {
      // A non-valid response from a completed provider call is a real evaluator
      // failure. Use "evaluator_response_unparseable" as the canonical reason for
      // any parse/extraction/schema failure — matches the existing contract
      // expected by finalization-gate callers.
      const reason = "evaluator_response_unparseable";
      const cls = classifyCheckError(new Error(reason), { parseFailure: true });
      console.warn(
        `[QUALITY_GATE] Evaluator response non-valid (${evalResult.status}) — recording degraded evaluation (unparseable evaluator response)`,
      );
      return makeDegraded(cls.reason, cls.errorClass, 1);
    }
    // Legacy fail-open (flag OFF): preserve pre-task behavior for rollback.
    console.warn(
      `[QUALITY_GATE] Evaluator response non-valid (${evalResult.status}) — evaluator degraded, treating as pass (synthesis gated by canonical validators)`,
    );
    return {
      passed: true,
      issues: [
        `Quality gate evaluator returned unparseable response — evaluator degraded, downstream validators authoritative`,
      ],
      hardValidationFailures: [],
      checksRun: degradedChecksRun,
    };
  }

  evaluationResult = evalResult.data!;

  const issues: string[] = Array.isArray(evaluationResult.issues)
    ? (evaluationResult.issues as string[])
    : [];

  // Q1-Q10 are decision-framework checks. Only run them for decision_ethics_tradeoff
  // routes. For interpretive, creative, research, and personal-advisory routes these
  // criteria (sacrifice naming, 4-layer structural/emotional/legal/market, reversal
  // conditions, risk alignment) do not apply — the content is not structured as a
  // decision and will always fail them, producing systematic false negatives.
  //
  // null/undefined routeFamily is treated the same as any non-decision route:
  // isDecisionFrameworkRoute returns false → hard validation is skipped. This is
  // intentional — applying decision-framework criteria to a session whose route is
  // unknown would produce the same false negatives as applying them to interpretive
  // content.
  const runHardValidation = isDecision;

  // Derive standardPassed from individual boolean fields ONLY — not from the
  // top-level `evaluationResult.passed`. The LLM evaluator sets `passed` after
  // considering all checks including Q1-Q10, so for non-decision routes it can
  // be false even when every standard check passes. Using individual booleans
  // prevents that false negative from propagating.
  //
  // nonGeneric and contextSpecific are scoped to decision routes (same rationale
  // as Q1-Q10 scoping above). Personal advisory, grief, and relationship content
  // inherently uses broadly applicable language — penalising it as "generic"
  // produces systematic false negatives that cause unnecessary hardlocks.
  // These two checks are only meaningful when the prompt demands a specific
  // decision with named tradeoffs and a dominant constraint, i.e. decision routes.
  const standardPassed =
    evaluationResult.contradictions !== null &&
    typeof evaluationResult.contradictions === "object" &&
    (evaluationResult.contradictions as Record<string, unknown>).found !== true
    && evaluationResult.synthesisAligned !== false
    && evaluationResult.reasoningComplete !== false
    && (!runHardValidation || evaluationResult.nonGeneric !== false)
    && (!runHardValidation || evaluationResult.contextSpecific !== false);

  const hv =
    typeof evaluationResult.hardValidation === "object" && evaluationResult.hardValidation !== null
      ? (evaluationResult.hardValidation as Record<string, unknown>)
      : {};

  const hardValidationFailures: string[] = [];
  // Initialize from emptyHardChecks so all boolean fields are always present in
  // checksRun regardless of which branch executes — prevents undefined at consumers.
  const hardChecksRun: Record<string, boolean> = { ...emptyHardChecks };

  if (runHardValidation) {
    for (const key of ["Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "Q7", "Q8", "Q9", "Q10"] as const) {
      const section = hv[key] as Record<string, unknown> | undefined;
      const fieldKey = `${key}_${getHardCheckFieldSuffix(key)}`;
      if (!section || section.pass !== true) {
        const reason = section?.reason
          ? `: ${section.reason}`
          : section
            ? ""
            : ": section missing from evaluation response";
        hardValidationFailures.push(`${Q_SECTION_LABELS[key]}${reason}`);
        hardChecksRun[fieldKey] = false;
      } else {
        hardChecksRun[fieldKey] = true;
      }
    }
  }
  // For non-decision routes, hardChecksRun retains emptyHardChecks defaults
  // (all false) but hardValidationFailures stays empty, so they do NOT cause
  // overallPassed to be false.

  const hardPassed = hardValidationFailures.length === 0;
  const overallPassed = standardPassed && hardPassed;

  if (overallPassed) {
    return {
      passed: true,
      issues,
      checksRun: {
        contradictions: true,
        synthesisAlignment: true,
        reasoningCompleteness: true,
        nonGenericInsights: true,
        outputReuseResistance: true,
        Q1_constraintIntegrity: hardChecksRun["Q1_constraintIntegrity"],
        Q2_optionReality: hardChecksRun["Q2_optionReality"],
        Q3_dominantConstraint: hardChecksRun["Q3_dominantConstraint"],
        Q4_tradeoffEnforcement: hardChecksRun["Q4_tradeoffEnforcement"],
        Q5_multiLayerCoverage: hardChecksRun["Q5_multiLayerCoverage"],
        Q6_safetyLanguageFilter: hardChecksRun["Q6_safetyLanguageFilter"],
        Q7_pressureIntegrity: hardChecksRun["Q7_pressureIntegrity"],
        Q8_reversalPrecision: hardChecksRun["Q8_reversalPrecision"],
        Q9_riskAlignment: hardChecksRun["Q9_riskAlignment"],
        Q10_expansionVerifier: hardChecksRun["Q10_expansionVerifier"],
      },
    };
  }

  if (
    evaluationResult.contradictions !== null &&
    typeof evaluationResult.contradictions === "object" &&
    (evaluationResult.contradictions as Record<string, unknown>).found
  ) {
    issues.push(
      `Internal contradiction: ${(evaluationResult.contradictions as Record<string, unknown>).details || "detected"}`,
    );
  }
  if (evaluationResult.synthesisAligned === false) {
    issues.push("Synthesis does not align with phase conclusions");
  }
  if (evaluationResult.reasoningComplete === false) {
    issues.push("Reasoning appears truncated or incomplete");
  }
  if (evaluationResult.nonGeneric === false) {
    issues.push("Output contains generic template-style content not specific to the input");
  }
  if (evaluationResult.contextSpecific === false) {
    issues.push("Output lacks context-specific reasoning tied to user input (reuse resistance failure)");
  }

  let refinedOutput: string | undefined;
  try {
    const hardFailureContext =
      hardValidationFailures.length > 0
        ? hardValidationFailures.map(f => `- ${f}`).join("\n")
        : "None";

    const refinementPrompt = REFINEMENT_PROMPT
      .replace("{ISSUES}", issues.length > 0 ? issues.join("\n- ") : "None")
      .replace("{HARD_FAILURES}", hardFailureContext)
      .replace("{OUTPUT}", protocolOutput.slice(0, 15000));

    const refinementResult = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        {
          role: "system",
          content:
            "You are a quality refinement engine. Fix the identified issues and hard validation failures while preserving all content and structure. For each named hard validation failure, perform a targeted surgical repair addressing the exact rejection condition described.",
        },
        { role: "user", content: refinementPrompt },
      ],
      maxTokens: 16000,
      skipInspection: true,
    });

    if (refinementResult.output && refinementResult.output.length > protocolOutput.length * 0.5) {
      refinedOutput = refinementResult.output;
    }
  } catch (err) {
    console.error("[QUALITY_GATE] Refinement pass failed:", err);
  }

  return {
    passed: false,
    issues,
    refinedOutput,
    outputModified: !!refinedOutput,
    hardValidationFailures: hardValidationFailures.length > 0 ? hardValidationFailures : undefined,
    checksRun: {
      contradictions: true,
      synthesisAlignment: true,
      reasoningCompleteness: true,
      nonGenericInsights: true,
      outputReuseResistance: true,
      Q1_constraintIntegrity: hardChecksRun["Q1_constraintIntegrity"],
      Q2_optionReality: hardChecksRun["Q2_optionReality"],
      Q3_dominantConstraint: hardChecksRun["Q3_dominantConstraint"],
      Q4_tradeoffEnforcement: hardChecksRun["Q4_tradeoffEnforcement"],
      Q5_multiLayerCoverage: hardChecksRun["Q5_multiLayerCoverage"],
      Q6_safetyLanguageFilter: hardChecksRun["Q6_safetyLanguageFilter"],
      Q7_pressureIntegrity: hardChecksRun["Q7_pressureIntegrity"],
      Q8_reversalPrecision: hardChecksRun["Q8_reversalPrecision"],
      Q9_riskAlignment: hardChecksRun["Q9_riskAlignment"],
      Q10_expansionVerifier: hardChecksRun["Q10_expansionVerifier"],
    },
  };
}

function getHardCheckFieldSuffix(key: string): string {
  const map: Record<string, string> = {
    Q1: "constraintIntegrity",
    Q2: "optionReality",
    Q3: "dominantConstraint",
    Q4: "tradeoffEnforcement",
    Q5: "multiLayerCoverage",
    Q6: "safetyLanguageFilter",
    Q7: "pressureIntegrity",
    Q8: "reversalPrecision",
    Q9: "riskAlignment",
    Q10: "expansionVerifier",
  };
  return map[key] || key.toLowerCase();
}
