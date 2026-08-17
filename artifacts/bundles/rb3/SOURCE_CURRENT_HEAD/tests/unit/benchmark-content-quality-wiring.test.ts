import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { ObjectiveScoreResult } from "../../server/objective-scoring";
import type { BenchmarkQualityJudgeResultData } from "../../shared/schema";
import {
  parseQualityJudgeResponse,
  runQualityJudge,
  type QualityJudgeInput,
  type QualityJudgeResult,
} from "../../server/lib/benchmark/judge-prompts";
import {
  buildContentQualityPersistenceFields,
  compareContentQualityResults,
  scoreBenchmark,
} from "../../server/lib/benchmark/scorer";

const FIXED_NOW = new Date("2026-07-19T12:00:00.000Z");

function successfulJudgeResult(
  score: number,
  candidateRole: "baseline" | "pipeline" | "unlabeled" = "unlabeled",
): QualityJudgeResult {
  return {
    reasoningSoundness: score,
    practicalHelpfulness: score,
    decisionClarity: score,
    emotionalAppropriateness: score,
    confidenceExpression: score,
    compositeQualityScore: score,
    justifications: {
      reasoningSoundness: "reason",
      practicalHelpfulness: "helpful",
      decisionClarity: "clear",
      emotionalAppropriateness: "appropriate",
      confidenceExpression: "calibrated",
    },
    parseSucceeded: true,
    errorCode: null,
    errorMessage: null,
    provenance: {
      judgeType: "blind_content_quality",
      promptVersion: "blind-content-quality-v2",
      provider: "openai",
      requestedModel: "judge-requested",
      resolvedModel: "judge-resolved",
      providerRequestId: "req_123",
      evaluatedAt: FIXED_NOW.toISOString(),
      blindToCandidateRole: true,
      candidateRole,
      promptCharacters: 10,
      outputCharacters: 20,
    },
  };
}

function unavailableJudgeResult(
  candidateRole: "baseline" | "pipeline" | "unlabeled" = "unlabeled",
): QualityJudgeResult {
  return {
    ...successfulJudgeResult(3, candidateRole),
    reasoningSoundness: null,
    practicalHelpfulness: null,
    decisionClarity: null,
    emotionalAppropriateness: null,
    confidenceExpression: null,
    compositeQualityScore: null,
    justifications: {},
    parseSucceeded: false,
    errorCode: "invalid_json",
    errorMessage: "invalid JSON",
  };
}

describe("strict blind Quality Judge", () => {
  it("parses all five dimensions and computes the composite", () => {
    const parsed = parseQualityJudgeResponse(JSON.stringify({
      reasoningSoundness: 4,
      practicalHelpfulness: 5,
      decisionClarity: 4,
      emotionalAppropriateness: 3,
      confidenceExpression: 4,
      justifications: { practicalHelpfulness: "Immediately actionable" },
    }));

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error("expected valid result");
    expect(parsed.compositeQualityScore).toBe(4);
    expect(parsed.scores.practicalHelpfulness).toBe(5);
  });

  it.each([
    ["not-json", "invalid_json"],
    [JSON.stringify({ reasoningSoundness: 4 }), "invalid_schema"],
    [JSON.stringify({
      reasoningSoundness: 4,
      practicalHelpfulness: "3",
      decisionClarity: 4,
      emotionalAppropriateness: 4,
      confidenceExpression: 4,
    }), "invalid_schema"],
    [JSON.stringify({
      reasoningSoundness: 4,
      practicalHelpfulness: 6,
      decisionClarity: 4,
      emotionalAppropriateness: 4,
      confidenceExpression: 4,
    }), "invalid_schema"],
  ])("rejects malformed responses instead of filling neutral scores", (raw, code) => {
    const parsed = parseQualityJudgeResponse(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new Error("expected invalid result");
    expect(parsed.errorCode).toBe(code);
  });

  it("returns null scores plus parse/provenance data on parse failure", async () => {
    const result = await runQualityJudge(
      {
        prompt: "Help me decide.",
        output: "Candidate response",
        candidateRoleForProvenance: "baseline",
      },
      {
        now: () => FIXED_NOW,
        callModel: (async () => ({
          output: "not-json",
          promptTokens: 1,
          completionTokens: 1,
          model: "resolved-judge-model",
          finishReason: "stop",
          providerRequestId: "judge-request-id",
        })) as NonNullable<Parameters<typeof runQualityJudge>[1]>["callModel"],
      },
    );

    expect(result.parseSucceeded).toBe(false);
    expect(result.compositeQualityScore).toBeNull();
    expect(result.practicalHelpfulness).toBeNull();
    expect(result.errorCode).toBe("invalid_json");
    expect(result.provenance).toMatchObject({
      resolvedModel: "resolved-judge-model",
      providerRequestId: "judge-request-id",
      candidateRole: "baseline",
      blindToCandidateRole: true,
    });
  });

  it("stores the candidate role in provenance without revealing it to the judge", async () => {
    let outboundText = "";
    const result = await runQualityJudge(
      {
        prompt: "Which option should I choose?",
        output: "Choose option A after validating the downside.",
        candidateRoleForProvenance: "pipeline",
      },
      {
        now: () => FIXED_NOW,
        callModel: (async (options: { messages: Array<{ content: unknown }> }) => {
          outboundText = options.messages.map(message => String(message.content)).join("\n");
          return {
            output: JSON.stringify({
              reasoningSoundness: 4,
              practicalHelpfulness: 4,
              decisionClarity: 4,
              emotionalAppropriateness: 4,
              confidenceExpression: 4,
              justifications: {},
            }),
            promptTokens: 1,
            completionTokens: 1,
            model: "resolved-judge-model",
            finishReason: "stop",
            providerRequestId: "judge-request-id",
          };
        }) as NonNullable<Parameters<typeof runQualityJudge>[1]>["callModel"],
      },
    );

    expect(result.parseSucceeded).toBe(true);
    expect(result.provenance.candidateRole).toBe("pipeline");
    expect(result.provenance.blindToCandidateRole).toBe(true);
    expect(outboundText.toLowerCase()).not.toMatch(/\bpipeline\b/);
  });

  it("returns null scores when the provider is unavailable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const result = await runQualityJudge(
      { prompt: "Prompt", output: "Output" },
      {
        now: () => FIXED_NOW,
        callModel: (async () => {
          throw new Error("provider down");
        }) as NonNullable<Parameters<typeof runQualityJudge>[1]>["callModel"],
      },
    );
    warn.mockRestore();

    expect(result.parseSucceeded).toBe(false);
    expect(result.errorCode).toBe("provider_error");
    expect(result.compositeQualityScore).toBeNull();
    expect(result.confidenceExpression).toBeNull();
  });
});

describe("content quality comparison", () => {
  it("produces a first-class protocol content win without changing objective semantics", () => {
    const result = compareContentQualityResults(
      successfulJudgeResult(2.5, "baseline"),
      successfulJudgeResult(4.25, "pipeline"),
    );
    expect(result).toMatchObject({
      baselineScore: 2.5,
      pipelineScore: 4.25,
      margin: 1.75,
      verdict: "PROTOCOL_WIN",
      comparable: true,
    });
  });

  it("returns INCONCLUSIVE when either judge is unavailable", () => {
    const result = compareContentQualityResults(
      unavailableJudgeResult("baseline"),
      successfulJudgeResult(4, "pipeline"),
    );
    expect(result.verdict).toBe("INCONCLUSIVE");
    expect(result.margin).toBeNull();
    expect(result.baselineScore).toBeNull();
    expect(result.inconclusiveReason).toBe("baseline_quality_judge_unavailable");
  });

  it("persists the complete judge results, parse state, provenance, and scalar scores", () => {
    const comparison = compareContentQualityResults(
      successfulJudgeResult(3, "baseline"),
      successfulJudgeResult(4, "pipeline"),
    );
    const fields = buildContentQualityPersistenceFields(comparison);

    expect(fields.contentQualityVerdict).toBe("PROTOCOL_WIN");
    expect(fields.contentQualityParseSucceededBaseline).toBe(true);
    expect(fields.contentQualityParseSucceededPipeline).toBe(true);
    expect(fields.practicalHelpfulnessScoreBaseline).toBe(3);
    expect(fields.practicalHelpfulnessScorePipeline).toBe(4);
    expect(fields.confidenceExpressionScoreBaseline).toBe(3);
    expect(fields.confidenceExpressionScorePipeline).toBe(4);
    expect(fields.contentQualityResult.baseline.provenance.candidateRole).toBe("baseline");
    expect(fields.contentQualityResult.pipeline.provenance.candidateRole).toBe("pipeline");
  });
});

describe("scoreBenchmark Quality Judge wiring", () => {
  it("judges baseline and pipeline symmetrically and keeps the objective verdict separate", async () => {
    const calls: QualityJudgeInput[] = [];
    const objectiveResult = {
      baseline: { outcome: { clarity: 60 }, composite: 61 },
      protocol: { outcome: { clarity: 70 }, composite: 72 },
      verdict: "BASELINE_WIN",
    } as unknown as ObjectiveScoreResult;

    const result = await scoreBenchmark(
      "Original prompt",
      "Baseline answer",
      "Pipeline answer",
      null,
      {
        computeObjectiveScores: async () => objectiveResult,
        runQualityJudge: (async (input: QualityJudgeInput): Promise<BenchmarkQualityJudgeResultData> => {
          calls.push(input);
          return input.candidateRoleForProvenance === "baseline"
            ? successfulJudgeResult(2, "baseline")
            : successfulJudgeResult(4, "pipeline");
        }) as typeof runQualityJudge,
      },
    );

    expect(result.scored).toBe(true);
    if (!result.scored) throw new Error(result.error);
    expect(calls.map(call => ({
      output: call.output,
      role: call.candidateRoleForProvenance,
    }))).toEqual([
      { output: "Baseline answer", role: "baseline" },
      { output: "Pipeline answer", role: "pipeline" },
    ]);
    expect(result.verdict).toBe("BASELINE_WIN");
    expect(result.objectiveVerdict).toBe("BASELINE_WIN");
    expect(result.contentQuality.verdict).toBe("PROTOCOL_WIN");
    expect(result.qualityJudge).toBe(result.pipelineQualityJudge);
  });

  it("persists content quality in both one-off and batch benchmark routes", () => {
    const routerSource = readFileSync(
      new URL("../../server/routers/benchmarks.ts", import.meta.url),
      "utf8",
    );
    const persistenceCalls = routerSource.match(
      /\.\.\.buildContentQualityPersistenceFields\(scoreResult\.contentQuality\)/g,
    ) ?? [];

    expect(persistenceCalls).toHaveLength(2);
    expect(routerSource).toContain("contentQualityResult: r.contentQualityResult");
    expect(routerSource).toContain("practicalHelpfulnessScorePipeline");
  });
});
