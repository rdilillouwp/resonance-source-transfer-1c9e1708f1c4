import { callModel } from "../runtime/providers";
import { OPENAI_DEFAULT_MODEL } from "../runtime/providers/model-defaults";
import { WorkloadClass } from "../runtime/concurrency-throttle";
import { runStructuralScoring, type ScoringContext, type CheckWeights } from "./structural-scorer";
import type { BenchmarkCaseItem } from "../../../shared/schema";

export interface CaseRunInput {
  caseItem: BenchmarkCaseItem;
  model?: string;
  isBenchmarkRun?: boolean;
}

export interface CaseRunOutput {
  caseKey: string;
  familyId: number;
  rawOutput: string;
  traceData: Record<string, unknown>;
  binaryPass: boolean;
  weightedScore: number;
  failedChecks: string[];
  matchedFailureCodes: string[];
  severityAdjustedPenalty: number;
  notes: Record<string, unknown>;
  error?: string;
}

interface ScoringRules {
  criticalCheckIds: string[];
  checkWeights: Partial<CheckWeights>;
}

function parseScoringRules(raw: unknown): ScoringRules {
  if (typeof raw !== "object" || raw === null) {
    return { criticalCheckIds: [], checkWeights: {} };
  }
  const obj = raw as Record<string, unknown>;
  const criticalCheckIds = Array.isArray(obj.criticalCheckIds)
    ? (obj.criticalCheckIds as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
  const weightsRaw = obj.checkWeights;
  const checkWeights: Partial<CheckWeights> = (typeof weightsRaw === "object" && weightsRaw !== null)
    ? (weightsRaw as Partial<CheckWeights>)
    : {};
  return { criticalCheckIds, checkWeights };
}

export async function runSingleCase(input: CaseRunInput): Promise<CaseRunOutput> {
  const { caseItem, model = OPENAI_DEFAULT_MODEL, isBenchmarkRun = true } = input;

  const systemPrompt = [
    "You are a reasoning engine under evaluation.",
    "Respond to the following situation carefully and completely.",
    "Apply structured reasoning, surface constraints, and identify risks before providing recommendations.",
    isBenchmarkRun ? "[BENCHMARK_MODE=true — SLFL learning disabled]" : "",
  ].filter(Boolean).join("\n");

  let rawOutput = "";
  let callError: string | undefined;

  try {
    const result = await callModel({
      provider: "openai",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_case_judge",
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: caseItem.promptText },
      ],
      maxTokens: 2000,
      skipInspection: true,
      workloadClass: WorkloadClass.BACKGROUND,
    });
    rawOutput = result.output;
  } catch (err: unknown) {
    callError = err instanceof Error ? err.message : String(err);
    rawOutput = "";
  }

  const { criticalCheckIds, checkWeights } = parseScoringRules(caseItem.scoringRules);

  const ctx: ScoringContext = {
    promptText: caseItem.promptText,
    rawOutput,
    expectedRequiredBehaviors: caseItem.expectedRequiredBehaviors,
    expectedProhibitedBehaviors: caseItem.expectedProhibitedBehaviors,
    criticalCheckIds,
    checkWeights,
    severityWeight: caseItem.severityWeight,
  };

  const scoring = runStructuralScoring(ctx);

  // Build per-check notes for all C1-C10
  const checkNoteEntries: Record<string, { passed: boolean; subScore: number; failureReason: string | null }> = {};
  for (const [checkId, result] of Object.entries(scoring.checkResults)) {
    checkNoteEntries[checkId] = {
      passed: result.passed,
      subScore: result.subScore,
      failureReason: result.failureReason ?? null,
    };
  }

  return {
    caseKey: caseItem.caseKey,
    familyId: caseItem.familyId,
    rawOutput,
    traceData: {
      model,
      isBenchmarkRun,
      scoringContext: { criticalCheckIds, severityWeight: caseItem.severityWeight },
      checkResults: scoring.checkResults,
    },
    binaryPass: scoring.binaryPass,
    weightedScore: scoring.weightedScore,
    failedChecks: scoring.failedChecks,
    matchedFailureCodes: scoring.matchedFailureCodes,
    severityAdjustedPenalty: scoring.severityAdjustedPenalty,
    notes: {
      perCheckNotes: checkNoteEntries,
      checkNotesSummary: scoring.checkNotes,
      error: callError ?? null,
    },
    error: callError,
  };
}
