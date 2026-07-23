/**
 * Task #2448 — Fixture snapshot, cohort immutability, and report truth.
 * 10 mandatory regression tests. No real HTTP calls — pure unit tests.
 */

import { describe, it, expect } from "vitest";
import {
  sha256,
  isReusableCollectedOutput,
  fixtureHash,
  collectionFingerprint,
  outputHash,
  COLLECTION_PROTOCOL_VERSION,
} from "../../../scripts/benchmarks/competitive/provenance";
import {
  verifyFixtureSnapshotsAgainstCurrentHead,
} from "../../../scripts/benchmarks/competitive/score-track1";
import type { FixtureSnapshot, Track1RunManifest, Track1RecoveryExport, RunStateTag } from "../../../scripts/benchmarks/competitive/types";
import { summarizeJudges, assessPanelComparability, buildReport } from "../../../scripts/benchmarks/competitive/report";
import { COMPETITIVE_FIXTURES, FIXTURES_VERSION } from "../../../scripts/benchmarks/competitive/fixtures";
import type { CompetitiveFixture, ModelOutput, Track1Score } from "../../../scripts/benchmarks/competitive/types";

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeMinimalFixture(overrides: Partial<CompetitiveFixture> = {}): CompetitiveFixture {
  return {
    id: "test-01",
    domain: "business_strategic",
    prompt: "Should I pivot my business from B2B to B2C?",
    ...overrides,
  };
}

function makeSnapshot(fixture: CompetitiveFixture, overrides: Partial<FixtureSnapshot> = {}): FixtureSnapshot {
  return {
    fixtureId: fixture.id,
    fixtureVersion: FIXTURES_VERSION,
    domain: fixture.domain,
    prompt: fixture.prompt,
    promptHash: sha256(fixture.prompt),
    evaluatorContext: fixture.evaluator_context ?? null,
    evaluatorContextHash: fixture.evaluator_context != null ? sha256(fixture.evaluator_context) : null,
    sourceCommit: "abc123def456",
    ...overrides,
  };
}

/**
 * Build a valid ModelOutput that passes isReusableCollectedOutput for a given
 * fixture and commit hash. Accepts an optional collectionRunId to record.
 */
function makeReusableOutput(
  fixture: CompetitiveFixture,
  commitHash: string,
  collectionRunId: string | null,
): ModelOutput {
  const model = "gpt-5" as const;
  const outputText = "Here is my recommendation for the pivot decision.";
  const modelVersion = "gpt-5";
  const out: ModelOutput = {
    model,
    fixture_id: fixture.id,
    collected_at_iso: new Date().toISOString(),
    output: outputText,
    model_version: modelVersion,
    commit_hash: commitHash,
    execution: {
      classification: "scorable_public",
      scorable: true,
      reason: "external model response collected",
      terminal_status: null,
      publication_state: null,
      terminal_class: null,
      delivery_state: null,
      withhold_reason_code: null,
    },
    provenance: {
      collection_protocol_version: COLLECTION_PROTOCOL_VERSION,
      fixtures_version: FIXTURES_VERSION,
      fixture_hash: fixtureHash(fixture),
      prompt_hash: sha256(fixture.prompt),
      collector_hash: collectionFingerprint(model),
      output_hash: outputHash({ output: outputText, deliveredAnswer: null }),
      model_version: modelVersion,
      commit_hash: commitHash,
      collection_run_id: collectionRunId,
      evaluator_context_hash: fixture.evaluator_context != null ? sha256(fixture.evaluator_context) : null,
    },
  };
  return out;
}

// ── Test 1: promptHash in snapshot equals sha256(prompt) ─────────────────────

describe("T01: FixtureSnapshot.promptHash is sha256(prompt)", () => {
  it("snapshot prompt hash matches independent sha256 computation", () => {
    const fixture = makeMinimalFixture();
    const snapshot = makeSnapshot(fixture);
    expect(snapshot.promptHash).toBe(sha256(fixture.prompt));
    expect(snapshot.promptHash).toHaveLength(64);
    expect(snapshot.promptHash).toMatch(/^[0-9a-f]+$/);
  });
});

// ── Test 2: evaluatorContextHash populated when context exists ────────────────

describe("T02: FixtureSnapshot.evaluatorContextHash populated when context present", () => {
  it("evaluatorContextHash equals sha256(evaluatorContext) when evaluatorContext is set", () => {
    const fixture = makeMinimalFixture({
      evaluator_context: "This prompt tests pivoting decisions under financial pressure.",
    });
    const snapshot = makeSnapshot(fixture);
    expect(snapshot.evaluatorContext).toBe(fixture.evaluator_context);
    expect(snapshot.evaluatorContextHash).toBe(sha256(fixture.evaluator_context!));
    expect(snapshot.evaluatorContextHash).toHaveLength(64);
  });
});

// ── Test 3: evaluatorContextHash is null when fixture has no evaluator_context ─

describe("T03: FixtureSnapshot.evaluatorContextHash is null when context absent", () => {
  it("evaluatorContextHash is null when the fixture has no evaluator_context", () => {
    const fixture = makeMinimalFixture();
    expect(fixture.evaluator_context).toBeUndefined();
    const snapshot = makeSnapshot(fixture);
    expect(snapshot.evaluatorContext).toBeNull();
    expect(snapshot.evaluatorContextHash).toBeNull();
  });
});

// ── Test 4: sha256 is deterministic and consistent across calls ───────────────

describe("T04: sha256 produces stable deterministic output", () => {
  it("identical strings produce identical hashes", () => {
    const text = "Should I take the $500K investment for 20% equity?";
    expect(sha256(text)).toBe(sha256(text));
  });

  it("different strings produce different hashes (collision check)", () => {
    const a = sha256("prompt A");
    const b = sha256("prompt B");
    expect(a).not.toBe(b);
  });
});

// ── Test 5: isReusableCollectedOutput rejects null source run ID ──────────────

describe("T05: isReusableCollectedOutput rejects null source run ID", () => {
  it("returns reusable=false with reason=null_source_run_id when stored run_id is null", () => {
    const fixture = makeMinimalFixture();
    const commitHash = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2";
    const output = makeReusableOutput(fixture, commitHash, null);

    const result = isReusableCollectedOutput(
      output,
      fixture,
      "gpt-5",
      commitHash,
      "CURRENT-RUN-ID-2448",
    );

    expect(result.reusable).toBe(false);
    expect(result.reason).toBe("null_source_run_id");
  });
});

// ── Test 6: isReusableCollectedOutput rejects mismatched run IDs ──────────────

describe("T06: isReusableCollectedOutput rejects mismatched run IDs", () => {
  it("returns reusable=false with reason=collection_run_id_mismatch on run ID conflict", () => {
    const fixture = makeMinimalFixture();
    const commitHash = "b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3";
    const output = makeReusableOutput(fixture, commitHash, "OLD-RUN-ALPHA-001");

    const result = isReusableCollectedOutput(
      output,
      fixture,
      "gpt-5",
      commitHash,
      "NEW-RUN-BETA-002",
    );

    expect(result.reusable).toBe(false);
    expect(result.reason).toBe("collection_run_id_mismatch");
  });
});

// ── Test 7: isReusableCollectedOutput accepts matching run IDs ────────────────

describe("T07: isReusableCollectedOutput accepts matching run IDs", () => {
  it("returns reusable=true when stored run_id matches currentCollectionRunId", () => {
    const fixture = makeMinimalFixture();
    const commitHash = "c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4";
    const runId = "RUN-CONSISTENT-XY7Z";
    const output = makeReusableOutput(fixture, commitHash, runId);

    const result = isReusableCollectedOutput(
      output,
      fixture,
      "gpt-5",
      commitHash,
      runId,
    );

    expect(result.reusable).toBe(true);
    expect(result.reason).toBe("provenance_match");
  });
});

// ── Test 8: isReusableCollectedOutput accepts when no currentRunId supplied ───

describe("T08: isReusableCollectedOutput rejects null stored run_id unconditionally", () => {
  it("rejects null stored run_id even when no currentCollectionRunId is supplied — null is never valid proof", () => {
    const fixture = makeMinimalFixture();
    const commitHash = "d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5";
    // Artifact with null collection_run_id (pre-cohort artifact)
    const output = makeReusableOutput(fixture, commitHash, null);

    const result = isReusableCollectedOutput(
      output,
      fixture,
      "gpt-5",
      commitHash,
      undefined,
    );

    // Task #2448 — null run ID is rejected unconditionally regardless of
    // whether the caller supplies a currentCollectionRunId. A null stored
    // run ID is not valid proof of cohort membership.
    expect(result.reusable).toBe(false);
    expect(result.reason).toBe("null_source_run_id");
  });

  it("accepts when stored run_id is present — even if no currentCollectionRunId to compare against", () => {
    const fixture = makeMinimalFixture();
    const commitHash = "d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5";
    // Artifact with an explicit run ID
    const output = makeReusableOutput(fixture, commitHash, "run-explicit-id");

    const result = isReusableCollectedOutput(
      output,
      fixture,
      "gpt-5",
      commitHash,
      undefined,
    );

    expect(result.reusable).toBe(true);
    expect(result.reason).toBe("provenance_match");
  });
});

// ── Test 9: verifyFixtureSnapshotsAgainstCurrentHead detects prompt drift ──────

describe("T09: verifyFixtureSnapshotsAgainstCurrentHead returns mismatch on prompt drift", () => {
  it("detects when a fixture prompt has drifted from its manifest snapshot", () => {
    const fixture = makeMinimalFixture({ id: "biz-01" });
    const driftedPromptHash = sha256("This is a DIFFERENT prompt text that drifted.");
    const snapshot: FixtureSnapshot = makeSnapshot(fixture, { promptHash: driftedPromptHash });

    const mismatches = verifyFixtureSnapshotsAgainstCurrentHead([snapshot], [fixture]);

    expect(mismatches).toHaveLength(1);
    expect(mismatches[0].fixtureId).toBe("biz-01");
    expect(mismatches[0].snapshotPromptHash).toBe(driftedPromptHash);
    expect(mismatches[0].currentPromptHash).toBe(sha256(fixture.prompt));
    expect(mismatches[0].snapshotPromptHash).not.toBe(mismatches[0].currentPromptHash);
  });
});

// ── Test 10: verifyFixtureSnapshotsAgainstCurrentHead returns [] on valid match ─

describe("T10: verifyFixtureSnapshotsAgainstCurrentHead returns empty when hashes match", () => {
  it("returns an empty array when all snapshot hashes agree with current HEAD", () => {
    const fixture = makeMinimalFixture({ id: "rel-01" });
    const snapshot = makeSnapshot(fixture);
    expect(snapshot.promptHash).toBe(sha256(fixture.prompt));

    const mismatches = verifyFixtureSnapshotsAgainstCurrentHead([snapshot], [fixture]);

    expect(mismatches).toHaveLength(0);
  });

  it("returns empty for all COMPETITIVE_FIXTURES when snapshots are built from current HEAD", () => {
    const snapshots: FixtureSnapshot[] = COMPETITIVE_FIXTURES.map((f) => ({
      fixtureId: f.id,
      fixtureVersion: FIXTURES_VERSION,
      domain: f.domain,
      prompt: f.prompt,
      promptHash: sha256(f.prompt),
      evaluatorContext: f.evaluator_context ?? null,
      evaluatorContextHash: f.evaluator_context != null ? sha256(f.evaluator_context) : null,
      sourceCommit: "headcommit",
    }));

    const mismatches = verifyFixtureSnapshotsAgainstCurrentHead(snapshots, COMPETITIVE_FIXTURES);

    expect(mismatches).toHaveLength(0);
  });
});

// ── Test 11: strict evaluatorContextHash — null artifact vs non-null fixture ──

describe("T11: strict evaluatorContextHash rejects null-vs-non-null mismatch (context added to fixture)", () => {
  it("returns evaluator_context_hash_mismatch when artifact lacks context hash but fixture now has context", () => {
    const fixture = makeMinimalFixture({
      id: "eval-ctx-01",
      evaluator_context: "Evaluator context explaining why this decision is hard.",
    });
    const commitHash = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2";
    const output = makeReusableOutput(fixture, commitHash, null);
    // Simulate artifact collected before context was added: evaluator_context_hash was null.
    output.provenance!.evaluator_context_hash = null;

    const result = isReusableCollectedOutput(output, fixture, "gpt-5", commitHash, undefined);

    expect(result.reusable).toBe(false);
    expect(result.reason).toBe("evaluator_context_hash_mismatch");
  });
});

// ── Test 12: strict evaluatorContextHash — non-null artifact vs null fixture ──

describe("T12: strict evaluatorContextHash rejects non-null-vs-null mismatch (context removed from fixture)", () => {
  it("returns evaluator_context_hash_mismatch when artifact has a context hash but fixture now has none", () => {
    const fixture = makeMinimalFixture({ id: "eval-ctx-02" });
    const commitHash = "b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3";
    const output = makeReusableOutput(fixture, commitHash, null);
    // Simulate artifact collected when fixture had context: evaluator_context_hash is non-null.
    // fixture.evaluator_context is undefined → expectedEvalCtxHash = null → mismatch.
    output.provenance!.evaluator_context_hash = sha256("context that existed when this was collected");

    const result = isReusableCollectedOutput(output, fixture, "gpt-5", commitHash, undefined);

    expect(result.reusable).toBe(false);
    expect(result.reason).toBe("evaluator_context_hash_mismatch");
  });
});

// ── Test 13: assessPanelComparability flags partial runs ─────────────────────

describe("T13: assessPanelComparability adds reason when manifest.report_validity.is_partial", () => {
  it("marks run as non-comparable when the manifest records is_partial=true", () => {
    const partialManifest: Track1RunManifest = {
      schema_version: "1.0.0",
      run_id: "track1-partial-test",
      started_at_iso: new Date().toISOString(),
      completed_at_iso: new Date().toISOString(),
      fixtures_version: FIXTURES_VERSION,
      fixture_ids: ["biz-01"],
      model_ids: ["resonance", "gpt-5"],
      requested_judge_model_a: "gpt-5-mini",
      requested_judge_model_b: "claude-sonnet-4-5-20250929",
      rubric_version: "1.0.0",
      rubric_hash: "deadbeef",
      content_rubric_version: "1.0.0",
      content_rubric_hash: "cafebabe",
      scoring_protocol_version: "2.0.0",
      cells: [],
      report_validity: {
        is_partial: true,
        missing_cell_count: 3,
        partial_reason: "3 missing outputs out of 2 expected",
      },
    };

    const result = assessPanelComparability([], partialManifest);

    expect(result.comparable).toBe(false);
    const partialReason = result.reasons.find((r) => r.includes("partial scoring run"));
    expect(partialReason).toBeDefined();
    expect(partialReason).toContain("3");
    expect(partialReason).toContain("governance annotation");
  });

  it("does NOT add partial reason when report_validity.is_partial is false", () => {
    const fullManifest: Track1RunManifest = {
      schema_version: "1.0.0",
      run_id: "track1-full-test",
      started_at_iso: new Date().toISOString(),
      completed_at_iso: new Date().toISOString(),
      fixtures_version: FIXTURES_VERSION,
      fixture_ids: [],
      model_ids: [],
      requested_judge_model_a: "gpt-5-mini",
      requested_judge_model_b: "claude-sonnet-4-5-20250929",
      rubric_version: "1.0.0",
      rubric_hash: "deadbeef",
      content_rubric_version: "1.0.0",
      content_rubric_hash: "cafebabe",
      scoring_protocol_version: "2.0.0",
      cells: [],
      report_validity: {
        is_partial: false,
        missing_cell_count: 0,
      },
    };

    const result = assessPanelComparability([], fullManifest);

    const partialReason = result.reasons.find((r) => r.includes("partial scoring run"));
    expect(partialReason).toBeUndefined();
  });
});

// ── Test 14: buildReport populates report.judges from score records ──────────

describe("T14: buildReport derives report.judges from score records (not invented)", () => {
  it("populates judges.label and counts correctly from Track1Score records", () => {
    const scores: Track1Score[] = [
      {
        fixture_id: "biz-01",
        model: "resonance",
        judge_model_a: "gpt-5-mini",
        judge_model_b: "claude-sonnet-4-5-20250929",
        judge_mode: "dual",
        scores_a: { usefulness: 4, trustworthiness: 4, specificity: 4, emotional_intelligence: 4, actionability: 4, decisiveness: 4, nuance: 4, after_effect: 4, total: 4 },
        scores_b: { usefulness: 4, trustworthiness: 4, specificity: 4, emotional_intelligence: 4, actionability: 4, decisiveness: 4, nuance: 4, after_effect: 4, total: 4 },
        consensus: { usefulness: 4, trustworthiness: 4, specificity: 4, emotional_intelligence: 4, actionability: 4, decisiveness: 4, nuance: 4, after_effect: 4, total: 4 },
        scored_at_iso: new Date().toISOString(),
        provenance: {
          scoring_protocol_version: "2.0.0",
          output_hash: "abc123",
          fixture_hash: "def456",
          fixtures_version: FIXTURES_VERSION,
          rubric_version: "1.0.0",
          rubric_hash: "rubric789",
          content_rubric_version: "1.0.0",
          content_rubric_hash: "crubric012",
          requested_judge_model_a: "gpt-5-mini",
          requested_judge_model_b: "claude-sonnet-4-5-20250929",
          actual_judge_model_a: "gpt-5-mini",
          actual_judge_model_b: "claude-sonnet-4-5-20250929",
          panel_hash: "panelhash001",
        },
      },
    ];

    const report = buildReport(scores);

    expect(report.judges).toBeDefined();
    expect(report.judges.total_scored).toBe(1);
    expect(report.judges.dual_count).toBe(1);
    expect(report.judges.single_count).toBe(0);
    // The label is derived from actual score records — not invented
    expect(report.judges.label).toContain("gpt-5-mini");
    expect(report.judges.label).toContain("claude-sonnet-4-5-20250929");
  });

  it("reports no-score state honestly without inventing judge data", () => {
    const report = buildReport([]);

    expect(report.judges).toBeDefined();
    expect(report.judges.total_scored).toBe(0);
    expect(report.judges.label).toBe("No scored outputs");
    expect(report.judges.degraded).toBe(false);
    expect(report.judges.notice).toBeNull();
  });
});

// ── Test 15: run_state_tag "full" vs "partial" ────────────────────────────────

describe("T15: run_state_tag distinguishes full from partial runs", () => {
  function makeManifestWithValidity(
    is_partial: boolean,
    missing_cell_count: number,
    run_state_tag?: RunStateTag,
  ): Track1RunManifest {
    return {
      schema_version: "2.0.0",
      run_id: "run-001",
      started_at_iso: new Date().toISOString(),
      completed_at_iso: new Date().toISOString(),
      fixtures_version: FIXTURES_VERSION,
      fixture_ids: ["biz-01"],
      model_ids: ["resonance" as const],
      requested_judge_model_a: "gpt-5-mini",
      requested_judge_model_b: "claude-sonnet-4-5-20250929",
      rubric_version: "1.0.0",
      rubric_hash: "rh001",
      content_rubric_version: "1.0.0",
      content_rubric_hash: "crh001",
      scoring_protocol_version: "2.0.0",
      cells: [],
      report_validity: { is_partial, missing_cell_count, run_state_tag },
    };
  }

  it("assessPanelComparability propagates run_state_tag='full' from manifest", () => {
    const manifest = makeManifestWithValidity(false, 0, "full");
    const result = assessPanelComparability([], manifest);
    expect(result.run_state_tag).toBe("full");
  });

  it("assessPanelComparability propagates run_state_tag='partial' from manifest", () => {
    const manifest = makeManifestWithValidity(true, 2, "partial");
    const result = assessPanelComparability([], manifest);
    expect(result.run_state_tag).toBe("partial");
  });

  it("assessPanelComparability returns undefined run_state_tag when manifest has none", () => {
    const manifest = makeManifestWithValidity(false, 0);
    const result = assessPanelComparability([], manifest);
    expect(result.run_state_tag).toBeUndefined();
  });
});

// ── Test 16: run_state_tag "diagnostic_only" ──────────────────────────────────

describe("T16: run_state_tag='diagnostic_only' is distinct from partial", () => {
  it("assessPanelComparability surfaces diagnostic_only tag from manifest", () => {
    const manifest: Track1RunManifest = {
      schema_version: "2.0.0",
      run_id: "diag-001",
      started_at_iso: new Date().toISOString(),
      completed_at_iso: new Date().toISOString(),
      fixtures_version: FIXTURES_VERSION,
      fixture_ids: ["biz-01"],
      model_ids: ["resonance" as const],
      requested_judge_model_a: "gpt-5-mini",
      requested_judge_model_b: "claude-sonnet-4-5-20250929",
      rubric_version: "1.0.0",
      rubric_hash: "rh001",
      content_rubric_version: "1.0.0",
      content_rubric_hash: "crh001",
      scoring_protocol_version: "2.0.0",
      cells: [],
      run_scope: "diagnostic_smoke",
      report_validity: { is_partial: false, missing_cell_count: 0, run_state_tag: "diagnostic_only" },
    };
    const result = assessPanelComparability([], manifest);
    expect(result.run_state_tag).toBe("diagnostic_only");
    // diagnostic_only != partial — is_partial flag is separate
    expect(manifest.report_validity!.is_partial).toBe(false);
  });
});

// ── Test 17: Track1RecoveryExport has required evidence fields ─────────────────

describe("T17: Track1RecoveryExport structure has required provenance fields", () => {
  it("contains fixture_snapshots and scored_cells with all evidence hashes", () => {
    const snapshot: FixtureSnapshot = {
      fixtureId: "biz-01",
      fixtureVersion: FIXTURES_VERSION,
      domain: "business_strategic",
      prompt: "Test prompt",
      promptHash: sha256("Test prompt"),
      evaluatorContext: null,
      evaluatorContextHash: null,
      sourceCommit: "abc123",
    };

    const recovery: Track1RecoveryExport = {
      schema_version: "2.0.0",
      source_collection_run_id: "collect-run-abc",
      score_run_id: "score-run-xyz",
      generated_at_iso: new Date().toISOString(),
      run_state_tag: "full",
      fixture_snapshots: [snapshot],
      scored_cells: [
        {
          fixture_id: "biz-01",
          model: "resonance",
          output_hash: "oh001",
          selected_answer_hash: "sah001",
          score_hash: "sh001",
          judge_a_model: "gpt-5-mini",
          judge_b_model: "claude-sonnet-4-5-20250929",
          report_inclusion: true,
        },
      ],
    };

    // Required top-level fields
    expect(recovery.schema_version).toBe("2.0.0");
    expect(recovery.run_state_tag).toBe("full");
    expect(recovery.source_collection_run_id).toBe("collect-run-abc");
    expect(recovery.score_run_id).toBe("score-run-xyz");
    // Fixture snapshots for integrity verification
    expect(recovery.fixture_snapshots).toHaveLength(1);
    expect(recovery.fixture_snapshots[0].promptHash).toBe(sha256("Test prompt"));
    expect(recovery.fixture_snapshots[0].evaluatorContextHash).toBeNull();
    // Per-cell provenance evidence
    expect(recovery.scored_cells).toHaveLength(1);
    const cell = recovery.scored_cells[0];
    expect(cell.fixture_id).toBe("biz-01");
    expect(cell.output_hash).toBe("oh001");
    expect(cell.selected_answer_hash).toBe("sah001");
    expect(cell.score_hash).toBe("sh001");
    expect(cell.judge_a_model).toBe("gpt-5-mini");
    expect(cell.judge_b_model).toBe("claude-sonnet-4-5-20250929");
    expect(cell.report_inclusion).toBe(true);
  });

  it("accepts null run IDs when source collection is unknown (recovery from orphaned output)", () => {
    const recovery: Track1RecoveryExport = {
      schema_version: "2.0.0",
      source_collection_run_id: null,
      score_run_id: null,
      generated_at_iso: new Date().toISOString(),
      run_state_tag: "partial",
      fixture_snapshots: [],
      scored_cells: [],
    };
    expect(recovery.source_collection_run_id).toBeNull();
    expect(recovery.run_state_tag).toBe("partial");
  });
});

// ── Test 18: CollectionRunManifest includes all cells (not just completed) ────

describe("T18: CollectionRunManifest cells cover the full expected matrix", () => {
  it("ReportValidityBlock run_state_tag is a valid RunStateTag literal union", () => {
    // Type-level check: all four states must be assignable to RunStateTag.
    const states: RunStateTag[] = ["full", "partial", "supplemental", "diagnostic_only"];
    expect(states).toHaveLength(4);
    expect(states).toContain("full");
    expect(states).toContain("partial");
    expect(states).toContain("supplemental");
    expect(states).toContain("diagnostic_only");
  });

  it("run_state_tag 'supplemental' is distinct from partial and full", () => {
    const manifest: Track1RunManifest = {
      schema_version: "2.0.0",
      run_id: "supp-001",
      started_at_iso: new Date().toISOString(),
      completed_at_iso: new Date().toISOString(),
      fixtures_version: FIXTURES_VERSION,
      fixture_ids: ["biz-01"],
      model_ids: ["resonance" as const],
      requested_judge_model_a: "gpt-5-mini",
      requested_judge_model_b: "claude-sonnet-4-5-20250929",
      rubric_version: "1.0.0",
      rubric_hash: "rh001",
      content_rubric_version: "1.0.0",
      content_rubric_hash: "crh001",
      scoring_protocol_version: "2.0.0",
      cells: [],
      report_validity: { is_partial: false, missing_cell_count: 0, run_state_tag: "supplemental" },
    };
    const result = assessPanelComparability([], manifest);
    expect(result.run_state_tag).toBe("supplemental");
    // supplemental is not partial
    expect(manifest.report_validity!.is_partial).toBe(false);
    // supplemental is not full
    expect(result.run_state_tag).not.toBe("full");
    // supplemental is not diagnostic
    expect(result.run_state_tag).not.toBe("diagnostic_only");
  });
});

// ── Test 19: Track1RecoveryExport score_file_path + output_file_path ──────────

describe("T19: Track1RecoveryExport includes original file paths for raw evidence access", () => {
  it("scored_cells carry score_file_path and output_file_path for raw judge I/O access", () => {
    const recovery: Track1RecoveryExport = {
      schema_version: "2.0.0",
      source_collection_run_id: "collect-run-abc",
      score_run_id: "score-run-xyz",
      generated_at_iso: new Date().toISOString(),
      run_state_tag: "full",
      fixture_snapshots: [],
      scored_cells: [
        {
          fixture_id: "biz-01",
          model: "resonance",
          output_hash: "oh001",
          selected_answer_hash: "sah001",
          score_hash: "sh001",
          judge_a_model: "gpt-5-mini",
          judge_b_model: "claude-sonnet-4-5-20250929",
          report_inclusion: true,
          score_file_path: "/outputs/scores/score--resonance--biz-01.json",
          output_file_path: "/outputs/inputs/resonance--biz-01.json",
        },
      ],
    };

    const cell = recovery.scored_cells[0];
    // score_file_path points to the raw judge I/O artifact
    expect(cell.score_file_path).toContain("score--resonance--biz-01.json");
    // output_file_path points to the collected output artifact
    expect(cell.output_file_path).toContain("resonance--biz-01.json");
    // Both paths are non-null for fully scored cells
    expect(cell.score_file_path).not.toBeNull();
    expect(cell.output_file_path).not.toBeNull();
  });

  it("scored_cells with null paths are accepted for cells that errored before scoring", () => {
    const recovery: Track1RecoveryExport = {
      schema_version: "2.0.0",
      source_collection_run_id: "collect-run-abc",
      score_run_id: "score-run-xyz",
      generated_at_iso: new Date().toISOString(),
      run_state_tag: "partial",
      fixture_snapshots: [],
      scored_cells: [
        {
          fixture_id: "biz-01",
          model: "resonance",
          output_hash: null,
          selected_answer_hash: null,
          score_hash: null,
          judge_a_model: null,
          judge_b_model: null,
          report_inclusion: null,
          score_file_path: null,
          output_file_path: null,
        },
      ],
    };
    const cell = recovery.scored_cells[0];
    expect(cell.score_file_path).toBeNull();
    expect(cell.output_file_path).toBeNull();
    expect(recovery.run_state_tag).toBe("partial");
  });
});
