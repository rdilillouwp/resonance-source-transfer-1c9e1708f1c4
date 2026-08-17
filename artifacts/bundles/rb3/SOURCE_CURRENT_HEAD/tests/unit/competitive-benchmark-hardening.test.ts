import { describe, expect, it } from "vitest";
import {
  CONTENT_QUALITY_RUBRIC_VERSION,
  parseContentQualityJson,
} from "../../scripts/benchmarks/competitive/content-quality-rubric";
import {
  buildCollectionProvenance,
  classifyOutputForScoring,
  classifyResonanceExecution,
  isReusableCollectedOutput,
  validateCollectedArtifact,
} from "../../scripts/benchmarks/competitive/provenance";
import { assessPanelComparability, buildMarkdown, buildReport } from "../../scripts/benchmarks/competitive/report";
import { buildPart1BSystemPrompt } from "../../scripts/benchmarks/competitive/rubric-part1b";
import {
  assessTrack1JudgePanels,
  checkExistingScoreFile,
  resolveScoredAnswer,
  type ExpectedScoreProvenance,
} from "../../scripts/benchmarks/competitive/score-track1";
import type { CompetitiveFixture, ModelId, ModelOutput, Track1RunCellStatus, Track1RunManifest, Track1Score } from "../../scripts/benchmarks/competitive/types";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const fixture: CompetitiveFixture = { id: "case-1", domain: "career_financial", prompt: "Should I leave?" };

describe("competitive execution eligibility", () => {
  it("excludes failed and withheld terminal executions even when text exists", () => {
    expect(classifyResonanceExecution({ terminalStatus: "failed", publicationState: "advisory", hasCleanPublicAnswer: true }).classification).toBe("failed");
    expect(classifyResonanceExecution({ terminalStatus: "completed", publicationState: "withheld", hasCleanPublicAnswer: true }).classification).toBe("withheld");
  });

  it("allows a clean certified public answer", () => {
    expect(classifyResonanceExecution({ terminalStatus: "completed", publicationState: "certified", hasCleanPublicAnswer: true })).toMatchObject({ classification: "scorable_public", scorable: true });
  });

  it("fails closed for a legacy RESONANCE output with no terminal diagnostics", () => {
    const output = { model: "resonance", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "text" } as ModelOutput;
    expect(classifyOutputForScoring(output).classification).toBe("unknown_provenance");
  });
});

describe("separate blind content-quality rubric", () => {
  it("parses and totals the five distinct content dimensions", () => {
    const score = parseContentQualityJson(JSON.stringify({ practical_helpfulness: 5, reasoning_soundness: 4, decision_clarity: 3, emotional_appropriateness: 4, confidence_expression: 4, judge_reasoning: "sound" }));
    expect(score.total).toBe(4);
    expect(CONTENT_QUALITY_RUBRIC_VERSION).toBe("1.0.0");
  });

  it("rejects missing content dimensions", () => {
    expect(() => parseContentQualityJson("{}")) .toThrow(/practical_helpfulness/);
  });
});

describe("hash-bound stale score detection", () => {
  it("rejects a legacy score that lacks provenance", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "competitive-provenance-"));
    const file = path.join(dir, "score.json");
    fs.writeFileSync(file, JSON.stringify({ scored_at_iso: new Date().toISOString(), judge_mode: "dual" }));
    const expected: ExpectedScoreProvenance = {
      scoring_protocol_version: "2.0.0", output_hash: "out", fixture_hash: "fixture",
      fixtures_version: "1.0.0", rubric_version: "1.0.0", rubric_hash: "rubric",
      content_rubric_version: "1.0.0", content_rubric_hash: "content",
      requested_judge_model_a: "judge-a", requested_judge_model_b: "judge-b",
    };
    expect(checkExistingScoreFile(file, null, null, expected)).toBe("missing_provenance");
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("matrix artifact identity", () => {
  it("rejects a self-consistent artifact stored in another model's matrix cell", () => {
    const output: ModelOutput = {
      model: "gpt-5",
      fixture_id: fixture.id,
      collected_at_iso: new Date().toISOString(),
      output: "A complete external-model response.",
      model_version: "gpt-5",
      commit_hash: "abc123",
    };
    output.provenance = buildCollectionProvenance(fixture, output);

    expect(validateCollectedArtifact(output, fixture, "resonance")).toEqual({
      valid: false,
      reason: "model identity mismatch (matrix expected resonance, artifact declares gpt-5)",
    });
    expect(isReusableCollectedOutput(output, fixture, "resonance", "abc123")).toEqual({
      reusable: false,
      reason: "model_identity_mismatch",
    });
  });
});

describe("Track 1 live judge-panel status", () => {
  const healthyContentPanel = {
    judge_mode: "dual" as const,
    judge_model_a: "judge-a",
    judge_model_b: "judge-b",
  };

  it("fails the cell when the primary 8D judge cascades even if content quality is healthy", () => {
    const outcome = assessTrack1JudgePanels(
      {
        judge_mode: "dual",
        judge_model_a: "fallback-judge-a",
        judge_model_b: "judge-b",
      },
      healthyContentPanel,
      "judge-a",
      "judge-b",
    );

    expect(outcome.status).toBe("scoring_error");
    expect(outcome.reason).toContain("primary 8D panel not comparable");
    expect(outcome.reason).toContain("actual fallback-judge-a + judge-b");
    expect(outcome.reason).not.toContain("content-quality panel not comparable");
  });

  it("fails the cell when the primary 8D panel has only one provider", () => {
    const outcome = assessTrack1JudgePanels(
      {
        judge_mode: "single_a_only",
        judge_model_a: "judge-a",
        judge_model_b: "judge-b",
      },
      healthyContentPanel,
      "judge-a",
      "judge-b",
    );

    expect(outcome).toMatchObject({ status: "scoring_error" });
    expect(outcome.reason).toContain("mode=single_a_only");
  });

  it("accepts only matching dual-provider primary and content panels", () => {
    expect(assessTrack1JudgePanels(
      { judge_mode: "dual", judge_model_a: "judge-a", judge_model_b: "judge-b" },
      healthyContentPanel,
      "judge-a",
      "judge-b",
    )).toEqual({ status: "scored" });
  });
});

describe("run-matrix reporting", () => {
  it("uses the manifest fixture matrix and rejects an incomplete panel", () => {
    const manifest: Track1RunManifest = {
      schema_version: "1", run_id: "run", started_at_iso: new Date().toISOString(), completed_at_iso: new Date().toISOString(),
      fixtures_version: "1", fixture_ids: [fixture.id], model_ids: ["resonance", "gpt-5"],
      requested_judge_model_a: "judge-a", requested_judge_model_b: "judge-b",
      rubric_version: "1", rubric_hash: "r", content_rubric_version: "1", content_rubric_hash: "c",
      scoring_protocol_version: "2", cells: [{ fixture_id: fixture.id, model: "resonance", status: "missing_output" }],
    };
    const report = buildReport([], [fixture], manifest);
    expect(report.fixture_count).toBe(1);
    expect(report.coverage?.expected_cells).toBe(2);
    expect(report.comparability?.comparable).toBe(false);
    expect(assessPanelComparability([], manifest).reasons.join(" ")).toContain("missing_output");
  });
});

// ── Regression tests for Track 1 comparability + advisory-neutrality fix ──────

const rf1: CompetitiveFixture = { id: "rf-1", domain: "career_financial" as any, prompt: "Prompt A" };
const rf2: CompetitiveFixture = { id: "rf-2", domain: "career_financial" as any, prompt: "Prompt B" };

function minScore(model: string, fixture_id: string, total: number, scoring_error?: string) {
  const d = { usefulness: total, trustworthiness: total, specificity: total, emotional_intelligence: total, actionability: total, decisiveness: total, nuance: total, after_effect: total, total, judge_reasoning: "test" };
  return { fixture_id, model, judge_model_a: "j-a", judge_model_b: "j-b", judge_mode: "dual", scores_a: d, scores_b: d, consensus: d, scored_at_iso: new Date().toISOString(), ...(scoring_error ? { scoring_error } : {}) };
}

function minManifest(
  fixture_ids: string[],
  model_ids: string[],
  cells: Array<{ fixture_id: string; model: string; status: Track1RunCellStatus }>,
): Track1RunManifest {
  return {
    schema_version: "1", run_id: "t", started_at_iso: new Date().toISOString(), completed_at_iso: new Date().toISOString(),
    fixtures_version: "1", fixture_ids, model_ids: model_ids as ModelId[],
    requested_judge_model_a: "j-a", requested_judge_model_b: "j-b",
    rubric_version: "1", rubric_hash: "rh", content_rubric_version: "1", content_rubric_hash: "ch",
    scoring_protocol_version: "2", cells: cells.map((c) => ({ ...c, model: c.model as ModelId })),
  };
}

describe("resolveScoredAnswer — provenance label/text consistency (Defect 4)", () => {
  it("null deliveredAnswer → source=output_legacy, text from output field", () => {
    const r = resolveScoredAnswer({ deliveredAnswer: null, output: "raw" });
    expect(r.source).toBe("output_legacy");
    expect(r.text).toBe("raw");
  });

  it("undefined deliveredAnswer → source=output_legacy, text from output field", () => {
    const r = resolveScoredAnswer({ output: "raw" });
    expect(r.source).toBe("output_legacy");
    expect(r.text).toBe("raw");
  });

  it("non-empty string deliveredAnswer → source=deliveredAnswer, text from deliveredAnswer", () => {
    const r = resolveScoredAnswer({ deliveredAnswer: "delivered", output: "raw" });
    expect(r.source).toBe("deliveredAnswer");
    expect(r.text).toBe("delivered");
  });

  it("label and text always reference the same field — no source/text split possible", () => {
    const nullCase = resolveScoredAnswer({ deliveredAnswer: null, output: "fallback" });
    expect(nullCase.source === "deliveredAnswer" && nullCase.text !== "fallback").toBe(false);
    const presentCase = resolveScoredAnswer({ deliveredAnswer: "delivered", output: "fallback" });
    expect(presentCase.source === "deliveredAnswer" && presentCase.text === "delivered").toBe(true);
  });
});

describe("coverage_by_model and common-fixture score (Defects 1, 2, 3)", () => {
  it("equal coverage: comparison_basis.equal_coverage=true, common_fixture_ids covers all fixtures", () => {
    const manifest = minManifest(["rf-1", "rf-2"], ["resonance", "gpt-5"], [
      { fixture_id: "rf-1", model: "resonance", status: "scored" },
      { fixture_id: "rf-2", model: "resonance", status: "scored" },
      { fixture_id: "rf-1", model: "gpt-5", status: "scored" },
      { fixture_id: "rf-2", model: "gpt-5", status: "scored" },
    ]);
    const scores = [minScore("resonance", "rf-1", 3.0), minScore("resonance", "rf-2", 4.0), minScore("gpt-5", "rf-1", 4.5), minScore("gpt-5", "rf-2", 4.5)] as unknown as Track1Score[];
    const report = buildReport(scores, [rf1, rf2], manifest);
    expect(report.comparison_basis?.equal_coverage).toBe(true);
    expect(report.comparison_basis?.common_fixture_ids).toHaveLength(2);
    expect(report.comparison_basis?.ranking_metric).toBe("own_fixture_score");
  });

  it("unequal coverage: detects intersection, marks equal_coverage=false, ranking_metric=common_fixture_score", () => {
    const manifest = minManifest(["rf-1", "rf-2"], ["resonance", "gpt-5"], [
      { fixture_id: "rf-1", model: "resonance", status: "scored" },
      { fixture_id: "rf-2", model: "resonance", status: "ineligible_execution" },
      { fixture_id: "rf-1", model: "gpt-5", status: "scored" },
      { fixture_id: "rf-2", model: "gpt-5", status: "scored" },
    ]);
    const scores = [minScore("resonance", "rf-1", 3.0), minScore("gpt-5", "rf-1", 4.5), minScore("gpt-5", "rf-2", 4.5)] as unknown as Track1Score[];
    const report = buildReport(scores, [rf1, rf2], manifest);
    expect(report.comparison_basis?.equal_coverage).toBe(false);
    expect(report.comparison_basis?.common_fixture_ids).toEqual(["rf-1"]);
    expect(report.comparison_basis?.ranking_metric).toBe("common_fixture_score");
  });

  it("track1_scored_fixture_count reflects per-model valid scored count (no error cells)", () => {
    const manifest = minManifest(["rf-1", "rf-2"], ["resonance", "gpt-5"], [
      { fixture_id: "rf-1", model: "resonance", status: "scored" },
      { fixture_id: "rf-2", model: "resonance", status: "ineligible_execution" },
      { fixture_id: "rf-1", model: "gpt-5", status: "scored" },
      { fixture_id: "rf-2", model: "gpt-5", status: "scored" },
    ]);
    const scores = [minScore("resonance", "rf-1", 3.0), minScore("gpt-5", "rf-1", 4.5), minScore("gpt-5", "rf-2", 4.5)] as unknown as Track1Score[];
    const report = buildReport(scores, [rf1, rf2], manifest);
    expect(report.track1_scored_fixture_count?.["resonance"]).toBe(1);
    expect(report.track1_scored_fixture_count?.["gpt-5"]).toBe(2);
  });

  it("track1_common_fixture_score averages only common fixtures, not own-fixture inflated set", () => {
    const manifest = minManifest(["rf-1", "rf-2"], ["resonance", "gpt-5"], [
      { fixture_id: "rf-1", model: "resonance", status: "scored" },
      { fixture_id: "rf-2", model: "resonance", status: "ineligible_execution" },
      { fixture_id: "rf-1", model: "gpt-5", status: "scored" },
      { fixture_id: "rf-2", model: "gpt-5", status: "scored" },
    ]);
    const scores = [minScore("resonance", "rf-1", 3.0), minScore("gpt-5", "rf-1", 4.0), minScore("gpt-5", "rf-2", 5.0)] as unknown as Track1Score[];
    const report = buildReport(scores, [rf1, rf2], manifest);
    expect(report.track1_common_fixture_score?.["resonance"]).toBeCloseTo(3.0);
    expect(report.track1_common_fixture_score?.["gpt-5"]).toBeCloseTo(4.0);
    expect(report.track1_overall["gpt-5" as ModelId]).toBeCloseTo(4.5);
  });

  it("scoring_error cells excluded from scored count and common-fixture intersection", () => {
    const manifest = minManifest(["rf-1", "rf-2"], ["resonance", "gpt-5"], [
      { fixture_id: "rf-1", model: "resonance", status: "scored" },
      { fixture_id: "rf-2", model: "resonance", status: "scoring_error" },
      { fixture_id: "rf-1", model: "gpt-5", status: "scored" },
      { fixture_id: "rf-2", model: "gpt-5", status: "scored" },
    ]);
    const scores = [minScore("resonance", "rf-1", 3.0), minScore("resonance", "rf-2", 1.0, "judge down"), minScore("gpt-5", "rf-1", 4.5), minScore("gpt-5", "rf-2", 4.5)] as unknown as Track1Score[];
    const report = buildReport(scores, [rf1, rf2], manifest);
    expect(report.track1_scored_fixture_count?.["resonance"]).toBe(1);
    expect(report.comparison_basis?.common_fixture_ids).toEqual(["rf-1"]);
  });
});

describe("buildMarkdown denominator display (Defect 3)", () => {
  it("shows n/total denominator in Overall Scores table for each model", () => {
    const manifest = minManifest(["rf-1", "rf-2"], ["resonance", "gpt-5"], [
      { fixture_id: "rf-1", model: "resonance", status: "scored" },
      { fixture_id: "rf-2", model: "resonance", status: "scored" },
      { fixture_id: "rf-1", model: "gpt-5", status: "scored" },
      { fixture_id: "rf-2", model: "gpt-5", status: "scored" },
    ]);
    const scores = [minScore("resonance", "rf-1", 3.0), minScore("resonance", "rf-2", 4.0), minScore("gpt-5", "rf-1", 4.5), minScore("gpt-5", "rf-2", 4.5)] as unknown as Track1Score[];
    const report = buildReport(scores, [rf1, rf2], manifest);
    const md = buildMarkdown(report, scores, [rf1, rf2]);
    expect(md).toContain("2/2");
  });

  it("shows Common-fixture Score section when denominators differ; omits it when equal", () => {
    const uneqManifest = minManifest(["rf-1", "rf-2"], ["resonance", "gpt-5"], [
      { fixture_id: "rf-1", model: "resonance", status: "scored" },
      { fixture_id: "rf-2", model: "resonance", status: "ineligible_execution" },
      { fixture_id: "rf-1", model: "gpt-5", status: "scored" },
      { fixture_id: "rf-2", model: "gpt-5", status: "scored" },
    ]);
    const uneqScores = [minScore("resonance", "rf-1", 3.0), minScore("gpt-5", "rf-1", 4.5), minScore("gpt-5", "rf-2", 4.5)] as unknown as Track1Score[];
    const uneqReport = buildReport(uneqScores, [rf1, rf2], uneqManifest);
    expect(buildMarkdown(uneqReport, uneqScores, [rf1, rf2])).toContain("Common-fixture Score");

    const eqManifest = minManifest(["rf-1", "rf-2"], ["resonance", "gpt-5"], [
      { fixture_id: "rf-1", model: "resonance", status: "scored" },
      { fixture_id: "rf-2", model: "resonance", status: "scored" },
      { fixture_id: "rf-1", model: "gpt-5", status: "scored" },
      { fixture_id: "rf-2", model: "gpt-5", status: "scored" },
    ]);
    const eqScores = [minScore("resonance", "rf-1", 3.0), minScore("resonance", "rf-2", 4.0), minScore("gpt-5", "rf-1", 4.5), minScore("gpt-5", "rf-2", 4.5)] as unknown as Track1Score[];
    const eqReport = buildReport(eqScores, [rf1, rf2], eqManifest);
    expect(buildMarkdown(eqReport, eqScores, [rf1, rf2])).not.toContain("Common-fixture Score");
  });
});

describe("Track1RunCellStatus withheld and failed statuses (Defect 2)", () => {
  it("withheld and failed are valid Track1RunCellStatus values", () => {
    const w: Track1RunCellStatus = "withheld";
    const f: Track1RunCellStatus = "failed";
    expect(w).toBe("withheld");
    expect(f).toBe("failed");
  });
});

describe("Part 1B position gate — advisory qualification language (Defect 5)", () => {
  it("pass clause accepts directional recommendation with qualified confidence", () => {
    const prompt = buildPart1BSystemPrompt();
    expect(prompt).toContain("qualified confidence");
  });

  it("system prompt explicitly states confidence caveats on a directional answer are NOT a failure", () => {
    const prompt = buildPart1BSystemPrompt();
    expect(prompt).toContain("Confidence caveats on a directional answer are NOT a failure");
  });

  it("fail clause requires refusal to commit to any direction — not merely hedged language", () => {
    const prompt = buildPart1BSystemPrompt();
    expect(prompt).toContain("refuses to commit to any direction");
  });
});
