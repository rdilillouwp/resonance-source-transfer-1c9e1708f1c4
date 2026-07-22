/**
 * Task #2439 — Phase B: Judge call diagnostics type-shape tests.
 *
 * Covers:
 *   - JudgeCallDiagnostic interface shape: all required fields present
 *   - JudgeFinalClassification covers all required variant strings
 *   - JudgeCallDiagnostic.finalClassification accepts only defined variants
 *   - JudgeCallDiagnostic.judgeSlot accepts A, B, calibration
 *   - JudgeCallDiagnostic.transportStatus covers all 5 variants
 *   - Track1Score.provenance shape includes score_run_id + source_collection_run_id
 *   - Track1RunManifest includes source_collection_run_id + score_run_id + report_validity
 *   - CompetitiveReport includes report_validity block
 *
 * These are structural/type-coverage tests — they verify that the types exist with
 * the right shape and that no field is accidentally omitted.
 */

import { describe, it, expect } from "vitest";
import type {
  JudgeCallDiagnostic,
  JudgeFinalClassification,
  Track1RunManifest,
  Track1Score,
  CompetitiveReport,
  ReportValidityBlock,
} from "../../../scripts/benchmarks/competitive/types";

// ─── JudgeFinalClassification variants ───────────────────────────────────────

describe("JudgeFinalClassification — required variants", () => {
  const REQUIRED_VARIANTS: JudgeFinalClassification[] = [
    "success",
    "transport_error",
    "timeout",
    "quota_exhausted",
    "auth_error",
    "model_unavailable",
    "content_filter",
    "content_refusal",
    "empty_response",
    "truncated_response",
    "json_parse_error",
    "schema_validation_error",
    "fabricated_evidence",
    "cascade_exhausted",
    "raw_artifact_write_failure",
    "unknown",
  ];

  it("contains all 16 required classification variants", () => {
    expect(REQUIRED_VARIANTS).toHaveLength(16);
  });

  it("includes all error classification variants", () => {
    const set = new Set(REQUIRED_VARIANTS);
    expect(set.has("success")).toBe(true);
    expect(set.has("timeout")).toBe(true);
    expect(set.has("quota_exhausted")).toBe(true);
    expect(set.has("cascade_exhausted")).toBe(true);
    expect(set.has("fabricated_evidence")).toBe(true);
    expect(set.has("unknown")).toBe(true);
  });
});

// ─── JudgeCallDiagnostic shape ────────────────────────────────────────────────

describe("JudgeCallDiagnostic — interface shape", () => {
  function makeDiagnostic(overrides: Partial<JudgeCallDiagnostic> = {}): JudgeCallDiagnostic {
    return {
      diagnosticSchemaVersion: "1.0.0",
      diagnosticId: "diag-001",
      collectionRunId: "run-abc",
      scoreRunId: "score-xyz",
      fixtureId: "rel-01",
      judgeSlot: "A",
      attemptNumber: 1,
      retryReason: null,
      intendedProvider: "openai",
      intendedModel: "gpt-5-mini",
      actualProvider: "openai",
      actualModel: "gpt-5-mini",
      cascadeStep: 0,
      requestStartedAt: new Date().toISOString(),
      responseReceivedAt: new Date().toISOString(),
      requestHash: "req-hash",
      responseHash: "resp-hash",
      httpStatus: 200,
      providerRequestId: null,
      finishReason: "stop",
      stopReason: null,
      promptTokens: 150,
      completionTokens: 300,
      truncated: false,
      transportStatus: "ok",
      providerErrorClass: null,
      providerErrorMessage: null,
      rawResponseRef: null,
      rawResponseHash: null,
      jsonExtractionStatus: "ok",
      jsonExtractionMethod: "fenced_json",
      parseStatus: "ok",
      parseError: null,
      schemaValidationStatus: "ok",
      schemaValidationIssues: [],
      finalClassification: "success",
      retriedAfter: null,
      fallbackAfter: null,
      adoptedModel: null,
      previousDiagnosticId: null,
      ...overrides,
    };
  }

  it("constructs a valid JudgeCallDiagnostic with all required fields", () => {
    const diag = makeDiagnostic();
    expect(diag.diagnosticSchemaVersion).toBe("1.0.0");
    expect(diag.judgeSlot).toBe("A");
    expect(diag.finalClassification).toBe("success");
    expect(diag.transportStatus).toBe("ok");
    expect(diag.schemaValidationIssues).toEqual([]);
  });

  it("accepts judgeSlot B", () => {
    const diag = makeDiagnostic({ judgeSlot: "B" });
    expect(diag.judgeSlot).toBe("B");
  });

  it("accepts judgeSlot calibration", () => {
    const diag = makeDiagnostic({ judgeSlot: "calibration" });
    expect(diag.judgeSlot).toBe("calibration");
  });

  it("accepts all transport status values", () => {
    const statuses: JudgeCallDiagnostic["transportStatus"][] = [
      "ok", "timeout", "connection_error", "http_error", "unknown",
    ];
    for (const s of statuses) {
      const diag = makeDiagnostic({ transportStatus: s });
      expect(diag.transportStatus).toBe(s);
    }
  });

  it("accepts all json extraction status values", () => {
    const statuses: JudgeCallDiagnostic["jsonExtractionStatus"][] = [
      "ok", "no_fenced_json", "multiple_candidates", "fallback_slice", "failed",
    ];
    for (const s of statuses) {
      const diag = makeDiagnostic({ jsonExtractionStatus: s });
      expect(diag.jsonExtractionStatus).toBe(s);
    }
  });

  it("nullable fields accept null", () => {
    const diag = makeDiagnostic({
      collectionRunId: null,
      scoreRunId: null,
      actualProvider: null,
      actualModel: null,
      responseReceivedAt: null,
      requestHash: null,
      responseHash: null,
      httpStatus: null,
      providerRequestId: null,
      finishReason: null,
      stopReason: null,
      promptTokens: null,
      completionTokens: null,
      providerErrorClass: null,
      providerErrorMessage: null,
      rawResponseRef: null,
      rawResponseHash: null,
      jsonExtractionMethod: null,
      parseError: null,
      retriedAfter: null,
      fallbackAfter: null,
      adoptedModel: null,
      previousDiagnosticId: null,
      retryReason: null,
    });
    expect(diag.collectionRunId).toBeNull();
    expect(diag.scoreRunId).toBeNull();
  });

  it("error classification failure fields work", () => {
    const diag = makeDiagnostic({
      finalClassification: "quota_exhausted",
      transportStatus: "http_error",
      httpStatus: 429,
      providerErrorClass: "QuotaExceededError",
      providerErrorMessage: "Quota exceeded",
    });
    expect(diag.finalClassification).toBe("quota_exhausted");
    expect(diag.httpStatus).toBe(429);
  });
});

// ─── Track1Score provenance shape ────────────────────────────────────────────

describe("Track1Score.provenance — cohort identity fields", () => {
  it("accepts score_run_id and source_collection_run_id", () => {
    const provenance: NonNullable<Track1Score["provenance"]> = {
      scoring_protocol_version: "1.0",
      output_hash: "abc",
      fixture_hash: "def",
      fixtures_version: "v1",
      rubric_version: "v1",
      rubric_hash: "ghi",
      content_rubric_version: "v1",
      content_rubric_hash: "jkl",
      requested_judge_model_a: "gpt-5-mini",
      requested_judge_model_b: "claude-sonnet",
      actual_judge_model_a: "gpt-5-mini",
      actual_judge_model_b: "claude-sonnet",
      panel_hash: "mno",
      score_run_id: "score-run-001",
      source_collection_run_id: "run-abc-123",
    };
    expect(provenance.score_run_id).toBe("score-run-001");
    expect(provenance.source_collection_run_id).toBe("run-abc-123");
  });
});

// ─── Track1RunManifest — new fields ──────────────────────────────────────────

describe("Track1RunManifest — cohort identity fields", () => {
  it("accepts source_collection_run_id, score_run_id, and report_validity", () => {
    const manifest: Track1RunManifest = {
      schema_version: "1.0.0",
      run_id: "run-001",
      started_at_iso: new Date().toISOString(),
      completed_at_iso: null,
      fixtures_version: "v1",
      fixture_ids: ["rel-01"],
      model_ids: ["resonance"],
      requested_judge_model_a: "gpt-5-mini",
      requested_judge_model_b: "claude-sonnet",
      source_collection_run_id: "collection-run-abc",
      score_run_id: "score-run-xyz",
      report_validity: {
        is_partial: true,
        missing_cell_count: 2,
        partial_reason: "Two fixtures timed out",
      },
    };
    expect(manifest.source_collection_run_id).toBe("collection-run-abc");
    expect(manifest.score_run_id).toBe("score-run-xyz");
    expect(manifest.report_validity?.is_partial).toBe(true);
    expect(manifest.report_validity?.missing_cell_count).toBe(2);
  });
});

// ─── CompetitiveReport — report_validity ────────────────────────────────────

describe("CompetitiveReport — report_validity block", () => {
  it("accepts report_validity on CompetitiveReport", () => {
    const validity: ReportValidityBlock = {
      is_partial: false,
      missing_cell_count: 0,
    };
    const report: Partial<CompetitiveReport> = {
      report_validity: validity,
    };
    expect(report.report_validity?.is_partial).toBe(false);
    expect(report.report_validity?.missing_cell_count).toBe(0);
  });

  it("ReportValidityBlock with partial_reason", () => {
    const validity: ReportValidityBlock = {
      is_partial: true,
      missing_cell_count: 3,
      partial_reason: "Provider timeout during collection",
    };
    expect(validity.partial_reason).toBeDefined();
  });
});
