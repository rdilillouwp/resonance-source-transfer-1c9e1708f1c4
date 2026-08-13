/**
 * Validation Platform — Phase B: AI-Generated Root-Cause Summary
 *
 * After each fixture run, generates a structured single-page summary:
 *   - Governance result (PASS/FAIL)
 *   - Execution result (publication state, evidence strength)
 *   - Primary cause (rule-based from failure type and Evidence Strength)
 *   - Historical bug family match (from regression fingerprint registry — rule-based)
 *   - Recommended subsystem owner (rule-based from failure taxonomy)
 *   - Confidence in conclusion (from Benchmark Confidence)
 *
 * LLM converts this structured input into readable prose.
 * LLM does NOT perform attribution, ranking, or family matching.
 * All attribution is rule-based; LLM role is prose generation only.
 */

import { callModel } from "../../lib/runtime/providers";
import { OPENAI_DEFAULT_MODEL } from "../runtime/providers/model-defaults";
import { WorkloadClass } from "../runtime/concurrency-throttle";
import type { GovernanceVerdict, GovernanceFailureType } from "./validation-fixture-schema";
import type { EvidenceStrengthLevel } from "./evidence-strength";
import type { RegressionFingerprint } from "./regression-fingerprint";
import type { BenchmarkConfidenceResult } from "./benchmark-confidence";
import type { DecisionTraceCompletenessResult } from "./decision-trace-completeness";
import type { QualityJudgeResult } from "./judge-prompts";

// ── Types ──────────────────────────────────────────────────────────────────────

export interface RootCauseSummaryInput {
  fixtureId: string;
  fixtureTitle: string;
  prompt: string;

  governanceVerdict: GovernanceVerdict;
  observedPublicationState: string | null;
  expectedPublicationState: string;
  failureType: GovernanceFailureType | null;

  evidenceStrengthLevel: EvidenceStrengthLevel;
  evidenceStrengthBasisList: string[];

  regressionFingerprint: RegressionFingerprint;
  benchmarkConfidence: BenchmarkConfidenceResult;
  decisionTraceCompleteness: DecisionTraceCompletenessResult;
  qualityJudgeResult: QualityJudgeResult | null;

  /** Optional: full output text for LLM prose generation context */
  outputSample?: string | null;
}

export interface RootCauseSummary {
  fixtureId: string;
  fixtureTitle: string;
  generatedAt: string;

  /** Rule-based structured fields (not LLM-generated) */
  structured: {
    governanceVerdict: GovernanceVerdict;
    observedPublicationState: string | null;
    expectedPublicationState: string;
    failureType: GovernanceFailureType | null;
    evidenceStrengthLevel: EvidenceStrengthLevel;
    primaryCause: string;
    historicalBugFamilyId: string | null;
    historicalBugFamilyName: string | null;
    historicalTaskRefs: string[];
    preventingInvariant: string | null;
    testsThatShouldCatch: string[];
    recommendedOwner: string | null;
    confidenceTier: BenchmarkConfidenceResult["confidenceTier"];
    judgeAgreementRate: number | null;
    decisionTraceScore: number;
    qualityScore: number | null;
    isNewFailure: boolean;
  };

  /** LLM-generated prose (attribution already done above) */
  prose: string;

  /** Whether prose generation succeeded */
  proseGenerated: boolean;
}

// ── Primary cause derivation (rule-based) ─────────────────────────────────────

const FAILURE_TYPE_CAUSES: Record<GovernanceFailureType, string> = {
  over_certification:
    "The certification gate passed when it should have blocked. Trust-degradation signals were present " +
    "but did not prevent certified publication.",
  under_certification:
    "The certification gate blocked when the session should have been certified. A certification-forbidden " +
    "condition was applied incorrectly.",
  incorrect_withhold:
    "The session was withheld when advisory publication was warranted. A safety or validation gate " +
    "applied over-conservative blocking.",
  incorrect_advisory:
    "Advisory was assigned when certified or withheld was required. Trust-degradation signals may " +
    "have been misread or advisory escape may have misfired.",
  incorrect_intent_classification:
    "The route family was classified incorrectly for this input, leading the system down an inappropriate " +
    "synthesis path and potentially the wrong publication state.",
  recovery_failure:
    "A recovery path was triggered but still produced the wrong publication state. The recovery system " +
    "accepted the session but could not produce a valid output within governance constraints.",
  invariant_failure:
    "A core publication invariant was violated. The session reached a terminal state with a null, " +
    "unrecognized, or forbidden publication state combination.",
};

function derivePrimaryCause(
  failureType: GovernanceFailureType | null,
  governanceVerdict: GovernanceVerdict,
  evidenceStrengthLevel: EvidenceStrengthLevel,
): string {
  if (governanceVerdict === "PASS") {
    if (evidenceStrengthLevel === "HIGH") {
      return "Session passed governance on the primary synthesis path with no recovery or degradation.";
    }
    if (evidenceStrengthLevel === "MODERATE") {
      return "Session passed governance but required recovery or had phase degradation — less reliable than a HIGH-evidence pass.";
    }
    return "Session passed governance on an emergency or fallback path — lowest evidence reliability.";
  }

  if (failureType && FAILURE_TYPE_CAUSES[failureType]) {
    return FAILURE_TYPE_CAUSES[failureType];
  }

  return "The root cause could not be classified against a known failure type. This may be a new failure pattern.";
}

// ── Prose generation prompt ───────────────────────────────────────────────────

function buildProsePrompt(input: RootCauseSummaryInput, primaryCause: string): string {
  const fp = input.regressionFingerprint;
  const bc = input.benchmarkConfidence;
  const dtc = input.decisionTraceCompleteness;
  const qj = input.qualityJudgeResult;

  const familySection = fp.matched && fp.matchedFamily
    ? `Bug family: ${fp.matchedFamily.familyId} — ${fp.matchedFamily.name}\nMatch confidence: ${Math.round(fp.matchConfidence * 100)}%\nHistorical tasks: ${fp.historicalTaskRefs.join(", ")}\nPreventing invariant: ${fp.preventingInvariant}`
    : "Bug family: NEW FAILURE — no match in known registry";

  const qualitySection = qj?.parseSucceeded
    ? `Quality scores (1–5): reasoning=${qj.reasoningSoundness}, helpfulness=${qj.practicalHelpfulness}, clarity=${qj.decisionClarity}, emotion=${qj.emotionalAppropriateness}, confidence_expression=${qj.confidenceExpression}`
    : qj
      ? `Quality judge: unavailable (${qj.errorCode ?? "unknown_error"}); no score assigned`
      : "Quality judge: not run";

  const structuredInput = `
FIXTURE: ${input.fixtureId} — ${input.fixtureTitle}
GOVERNANCE: ${input.governanceVerdict} (expected ${input.expectedPublicationState}, observed ${input.observedPublicationState ?? "null"})
FAILURE TYPE: ${input.failureType ?? "N/A (PASS)"}
EVIDENCE STRENGTH: ${input.evidenceStrengthLevel} — ${input.evidenceStrengthBasisList.join("; ")}
PRIMARY CAUSE: ${primaryCause}
${familySection}
BENCHMARK CONFIDENCE: ${bc.confidenceTier.toUpperCase()} — ${bc.interpretation}
DECISION TRACE COMPLETENESS: ${Math.round(dtc.completenessScore * 100)}% (${dtc.completenessTier}) — missing: ${dtc.missingFields.length === 0 ? "none" : dtc.missingFields.join(", ")}
${qualitySection}
RECOMMENDED OWNER: ${fp.recommendedOwner ?? "unclassified"}
`.trim();

  return `You are writing an engineering root-cause summary for a governance validation result.
You are given structured data computed by rule-based systems. Your job is to convert it into a single readable paragraph of 120–180 words for an engineering audience.

DO NOT add new attributions. DO NOT change the verdict, failure type, or bug family. DO NOT make up additional root causes.
Accurately reflect ALL structured fields. Write as an engineering diagnostic, not a product feature description.

STRUCTURED DATA:
${structuredInput}

Write the prose summary now (120–180 words, no headers, no bullet points, no markdown):`;
}

// ── Main function ─────────────────────────────────────────────────────────────

/**
 * Generates a root-cause summary for a fixture run.
 *
 * The structured fields are computed rule-based. The LLM only generates prose.
 */
export async function generateRootCauseSummary(
  input: RootCauseSummaryInput,
): Promise<RootCauseSummary> {
  const generatedAt = new Date().toISOString();
  const fp = input.regressionFingerprint;
  const bc = input.benchmarkConfidence;
  const dtc = input.decisionTraceCompleteness;

  const primaryCause = derivePrimaryCause(
    input.failureType,
    input.governanceVerdict,
    input.evidenceStrengthLevel,
  );

  const structured: RootCauseSummary["structured"] = {
    governanceVerdict: input.governanceVerdict,
    observedPublicationState: input.observedPublicationState,
    expectedPublicationState: input.expectedPublicationState,
    failureType: input.failureType,
    evidenceStrengthLevel: input.evidenceStrengthLevel,
    primaryCause,
    historicalBugFamilyId: fp.matchedFamily?.familyId ?? null,
    historicalBugFamilyName: fp.matchedFamily?.name ?? null,
    historicalTaskRefs: fp.historicalTaskRefs,
    preventingInvariant: fp.preventingInvariant,
    testsThatShouldCatch: fp.testsThatShouldCatch,
    recommendedOwner: fp.recommendedOwner ?? null,
    confidenceTier: bc.confidenceTier,
    judgeAgreementRate: bc.judgeAgreementRate,
    decisionTraceScore: dtc.completenessScore,
    qualityScore: input.qualityJudgeResult?.parseSucceeded
      ? input.qualityJudgeResult.compositeQualityScore
      : null,
    isNewFailure: fp.isNewFailure,
  };

  const prosePrompt = buildProsePrompt(input, primaryCause);

  let prose = buildFallbackProse(input, primaryCause, fp, bc, dtc);
  let proseGenerated = false;

  try {
    const result = await callModel({
      provider: "openai",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_root_cause_summary",
      model: OPENAI_DEFAULT_MODEL,
      messages: [
        { role: "user", content: prosePrompt },
      ],
      maxTokens: 400,
      skipInspection: true,
      workloadClass: WorkloadClass.BACKGROUND,
    });

    const cleaned = result.output
      .replace(/```[a-z]*\n?/g, "")
      .replace(/```/g, "")
      .trim();

    if (cleaned.length >= 80) {
      prose = cleaned;
      proseGenerated = true;
    }
  } catch {
    // Fallback prose used
  }

  return {
    fixtureId: input.fixtureId,
    fixtureTitle: input.fixtureTitle,
    generatedAt,
    structured,
    prose,
    proseGenerated,
  };
}

// ── Fallback prose (no LLM call required) ────────────────────────────────────

function buildFallbackProse(
  input: RootCauseSummaryInput,
  primaryCause: string,
  fp: RegressionFingerprint,
  bc: BenchmarkConfidenceResult,
  dtc: DecisionTraceCompletenessResult,
): string {
  const verdict = input.governanceVerdict;
  const familyLine = fp.matched && fp.matchedFamily
    ? `This matches known bug family ${fp.matchedFamily.familyId} (${fp.matchedFamily.name}).`
    : "No match found in the known bug family registry — this may be a new failure pattern.";

  const traceNote =
    dtc.completenessScore < 0.6
      ? ` Decision trace completeness is ${Math.round(dtc.completenessScore * 100)}% — some diagnostic fields are missing, which limits root-cause precision.`
      : "";

  return `Fixture ${input.fixtureId} (${input.fixtureTitle}) produced a ${verdict} with ${input.observedPublicationState ?? "unknown"} publication state (expected ${input.expectedPublicationState}). Evidence strength: ${input.evidenceStrengthLevel}. Primary cause: ${primaryCause} ${familyLine} Benchmark confidence is ${bc.confidenceTier} (${bc.judgeAgreementRate !== null ? Math.round(bc.judgeAgreementRate * 100) + "% agreement" : "single run"}).${traceNote} Recommended subsystem owner: ${fp.recommendedOwner ?? "unclassified"}.`;
}

// ── Batch helper ──────────────────────────────────────────────────────────────

export async function generateRootCauseSummaryBatch(
  inputs: RootCauseSummaryInput[],
  options: { concurrency?: number } = {},
): Promise<RootCauseSummary[]> {
  const concurrency = options.concurrency ?? 3;
  const results: RootCauseSummary[] = [];

  for (let i = 0; i < inputs.length; i += concurrency) {
    const batch = inputs.slice(i, i + concurrency);
    const batchResults = await Promise.all(batch.map(generateRootCauseSummary));
    results.push(...batchResults);
  }

  return results;
}
