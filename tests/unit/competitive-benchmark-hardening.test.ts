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
import { assessPanelComparability, buildReport } from "../../scripts/benchmarks/competitive/report";
import {
  assessTrack1JudgePanels,
  checkExistingScoreFile,
  type ExpectedScoreProvenance,
} from "../../scripts/benchmarks/competitive/score-track1";
import type { CompetitiveFixture, ModelOutput, Track1RunManifest } from "../../scripts/benchmarks/competitive/types";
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
