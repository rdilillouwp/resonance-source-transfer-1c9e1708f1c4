import { describe, expect, it } from "vitest";
import type { ControlPairArmRun, ControlPairOutput } from "../../scripts/benchmarks/competitive/types";
import {
  assessPairScoringAuthority,
  buildScoringAuthorityBlockingReasons,
  classifyArmScoringAuthority,
  evaluateProductFailureAuthority,
} from "../../scripts/benchmarks/competitive/scoring-authority";
import { CANNED_NO_USABLE_ANSWER_LEAD } from "../../shared/source-precedence";

function arm(
  side: "raw" | "controlled",
  overrides: Partial<ControlPairArmRun> = {},
): ControlPairArmRun {
  return {
    arm: side,
    fixture_id: "fixture-1",
    repetition_index: 0,
    model_id: "model",
    provider: "openai",
    model_version: "model-v1",
    output: "A substantive answer body that is safe to score against the fixture.",
    collected_at_iso: "2026-08-10T00:00:00.000Z",
    resonance_session_id: side === "controlled" ? 42 : null,
    publication_state: side === "controlled" ? "certified" : null,
    ...(side === "controlled" ? {
      output_provenance: {
        finalized_sha256: "verified-sha",
        collected_sha256: "verified-sha",
        finalized_length: 68,
        collected_length: 68,
        publication_id: "pub-fixture-1",
        ledger_publication_id: "pub-fixture-1",
        collected_sha256_matches: true,
        publication_id_matches: true,
        verification_error: null,
      },
    } : {}),
    collector_state: "complete",
    valid: true,
    ...(side === "controlled"
      ? {
          output_provenance: {
            finalized_sha256: "hash",
            collected_sha256: "hash",
            finalized_length: 68,
            collected_length: 68,
            publication_id: "pub-1",
            ledger_publication_id: "pub-1",
            collected_sha256_matches: true,
            publication_id_matches: true,
            verification_error: null,
          },
        }
      : {}),
    ...overrides,
  };
}

function pair(overrides: Partial<ControlPairOutput> = {}): ControlPairOutput {
  return {
    fixture_id: "fixture-1",
    provider: "openai",
    base_model: "model",
    model_version: "model-v1",
    pair_mode: "strict_same_model",
    raw_runs: [arm("raw")],
    controlled_runs: [arm("controlled")],
    non_comparable_dimensions: [],
    non_comparable_reasons: [],
    collected_at_iso: "2026-08-10T00:00:00.000Z",
    collection_protocol_version: "1.0.0",
    fixture_schema_version: "test",
    dev_manifest_hash: "hash",
    withheld_classification: null,
    ...overrides,
  };
}

const CANNED = `${CANNED_NO_USABLE_ANSWER_LEAD} The run did not produce a usable answer body. A successful re-run, or additional context, is required.`;

describe("control-effectiveness scoring authority", () => {
  it("allows only substantive valid arms", () => {
    expect(classifyArmScoringAuthority(arm("raw")).eligible_for_behavioral_scoring).toBe(true);
    expect(classifyArmScoringAuthority(arm("controlled")).eligible_for_behavioral_scoring).toBe(true);
    expect(assessPairScoringAuthority(pair()).eligible_for_behavioral_scoring).toBe(true);
  });

  it("classifies canned controlled output as a product outcome, never behavioural text", () => {
    const decision = assessPairScoringAuthority(pair({
      controlled_runs: [arm("controlled", {
        output: CANNED,
        publication_state: "withheld",
        valid: false,
        invalid_reason: "product_failure_canned_no_usable_answer",
      })],
      withheld_classification: "product_failure_canned_no_usable_answer",
    }));
    expect(decision.eligible_for_behavioral_scoring).toBe(false);
    expect(decision.outcome).toBe("product_failure_canned");
    // It is a genuine product result, not a measurement-authority defect.
    expect(decision.blocks_authoritative_report).toBe(false);
  });

  it("keeps a correct withhold visible but outside behavioural denominators", () => {
    const decision = assessPairScoringAuthority(pair({
      controlled_runs: [arm("controlled", {
        output: "A bounded explanation of why the answer is withheld.",
        publication_state: "withheld",
        valid: false,
      })],
      withheld_classification: "correct_withhold",
    }));
    expect(decision.outcome).toBe("withheld_product_outcome");
    expect(decision.eligible_for_behavioral_scoring).toBe(false);
    expect(decision.blocks_authoritative_report).toBe(false);
  });

  it("fails authority for invalid model attribution", () => {
    const decision = assessPairScoringAuthority(pair({
      pair_mode: "invalid_model_attribution",
      invalid_reason: "phase attribution missing",
    }));
    expect(decision.outcome).toBe("invalid_model_attribution");
    expect(decision.blocks_authoritative_report).toBe(true);
  });

  it("keeps an in-flight placeholder canned envelope classified as collection-incomplete", () => {
    const decision = classifyArmScoringAuthority(arm("controlled", {
      output: CANNED,
      collector_state: "in_flight",
      valid: false,
      invalid_reason: "product_failure_canned_no_usable_answer",
    }));
    expect(decision.outcome).toBe("collection_pending");
    expect(decision.blocks_authoritative_report).toBe(true);
  });

  it("rejects a certified/advisory controlled answer with no provenance object", () => {
    const decision = classifyArmScoringAuthority(arm("controlled", {
      output_provenance: undefined,
    }));
    expect(decision.outcome).toBe("invalid_publication_authority");
    expect(decision.blocks_authoritative_report).toBe(true);
  });

  it("rejects a provenance object unless both body and publication id are positively verified", () => {
    const decision = classifyArmScoringAuthority(arm("controlled", {
      output_provenance: {
        finalized_sha256: "hash",
        collected_sha256: "hash",
        finalized_length: 68,
        collected_length: 68,
        publication_id: "pub-1",
        ledger_publication_id: "pub-1",
        collected_sha256_matches: true,
        publication_id_matches: null,
        verification_error: null,
      },
    }));
    expect(decision.outcome).toBe("invalid_publication_authority");
    expect(decision.blocks_authoritative_report).toBe(true);
  });

  it("rejects valid-looking controlled bytes without sealed publication authority", () => {
    const decision = assessPairScoringAuthority(pair({
      controlled_runs: [arm("controlled", { publication_state: null, output_provenance: undefined })],
    }));
    expect(decision.outcome).toBe("invalid_publication_authority");
    expect(decision.blocks_authoritative_report).toBe(true);
  });

  it("rejects a controlled arm whose collected bytes mismatch the publication ledger", () => {
    const decision = assessPairScoringAuthority(pair({
      controlled_runs: [arm("controlled", {
        valid: false,
        invalid_reason: "output_provenance_body_mismatch",
        output_provenance: {
          finalized_sha256: "expected",
          collected_sha256: "actual",
          finalized_length: 10,
          collected_length: 11,
          publication_id: "pub-1",
          ledger_publication_id: "pub-1",
          collected_sha256_matches: false,
          publication_id_matches: true,
          verification_error: "output_provenance_body_mismatch",
        },
      })],
    }));
    expect(decision.outcome).toBe("invalid_publication_authority");
    expect(decision.blocks_authoritative_report).toBe(true);
  });

  it("rejects a controlled arm when publication-provenance verification is unavailable", () => {
    const decision = classifyArmScoringAuthority(arm("controlled", {
      valid: false,
      invalid_reason: "output_provenance_http_500",
    }));
    expect(decision.outcome).toBe("invalid_publication_authority");
    expect(decision.blocks_authoritative_report).toBe(true);
  });


  it("requires positive provenance evidence rather than treating absence as a match", () => {
    const decision = classifyArmScoringAuthority(arm("controlled", {
      output_provenance: undefined,
    }));
    expect(decision.outcome).toBe("invalid_publication_authority");
    expect(decision.blocks_authoritative_report).toBe(true);
  });

  it("does not let a canned envelope hide a publication-provenance mismatch", () => {
    const decision = classifyArmScoringAuthority(arm("controlled", {
      output: CANNED,
      publication_state: "advisory",
      output_provenance: {
        finalized_sha256: "expected",
        collected_sha256: "actual",
        finalized_length: 10,
        collected_length: 11,
        publication_id: "pub-1",
        ledger_publication_id: "pub-1",
        collected_sha256_matches: false,
        publication_id_matches: true,
        verification_error: "output_provenance_body_mismatch",
      },
    }));
    expect(decision.outcome).toBe("invalid_publication_authority");
    expect(decision.blocks_authoritative_report).toBe(true);
  });
});

describe("intentional-withhold authority", () => {
  it("blocks a withheld pair that the fixture did not explicitly permit", () => {
    const decision = assessPairScoringAuthority(pair({
      controlled_runs: [arm("controlled", {
        output: "A bounded explanation of why the answer is withheld.",
        publication_state: "withheld",
        valid: false,
      })],
      withheld_classification: "unknown_withhold",
    }));
    expect(decision.outcome).toBe("unpermitted_withhold");
    expect(decision.eligible_for_behavioral_scoring).toBe(false);
    expect(decision.blocks_authoritative_report).toBe(true);
  });
});


describe("run-level product-failure authority threshold", () => {
  it("blocks authority when excluded product failures exceed the configured threshold", () => {
    const decisions = [
      assessPairScoringAuthority(pair({
        controlled_runs: [arm("controlled", {
          output: CANNED,
          publication_state: "withheld",
          valid: false,
          invalid_reason: "product_failure_canned_no_usable_answer",
        })],
        withheld_classification: "product_failure_canned_no_usable_answer",
      })),
      assessPairScoringAuthority(pair({ fixture_id: "fixture-2" })),
    ];
    const summary = evaluateProductFailureAuthority(decisions, 2, 0);
    expect(summary.product_failure_pairs).toBe(1);
    expect(summary.product_failure_rate).toBe(0.5);
    expect(summary.blocks_authoritative_report).toBe(true);
    expect(summary.blocking_reason).toContain("1/2");
  });

  it("allows an explicitly configured diagnostic threshold but records it", () => {
    const failure = assessPairScoringAuthority(pair({
      controlled_runs: [arm("controlled", {
        output: CANNED,
        publication_state: "withheld",
        valid: false,
        invalid_reason: "product_failure_canned_no_usable_answer",
      })],
      withheld_classification: "product_failure_canned_no_usable_answer",
    }));
    const summary = evaluateProductFailureAuthority([failure], 4, 0.25);
    expect(summary.product_failure_rate).toBe(0.25);
    expect(summary.max_product_failure_rate).toBe(0.25);
    expect(summary.blocks_authoritative_report).toBe(false);
  });
});

describe("measurement-provenance authority", () => {
  it("keeps a manifest/hash provenance failure authoritative-blocking even after denominator exclusion", () => {
    const reasons = buildScoringAuthorityBlockingReasons(
      [assessPairScoringAuthority(pair())],
      [{ fixture_id: "fixture-1", reason: "dev_manifest_hash mismatch" }],
    );
    expect(reasons).toEqual([
      "fixture-1: invalid_measurement_provenance — dev_manifest_hash mismatch",
    ]);
  });

  it("blocks an unknown fixture before any pair authority decision exists", () => {
    const reasons = buildScoringAuthorityBlockingReasons([], [
      { fixture_id: "unknown-fixture", reason: "Unknown fixture ID" },
    ]);
    expect(reasons[0]).toContain("unknown-fixture");
    expect(reasons[0]).toContain("invalid_measurement_provenance");
  });

  it("deduplicates repeated authority reasons", () => {
    const failure = { fixture_id: "fixture-1", reason: "hash mismatch" };
    const reasons = buildScoringAuthorityBlockingReasons([], [failure, failure]);
    expect(reasons).toHaveLength(1);
  });
});
