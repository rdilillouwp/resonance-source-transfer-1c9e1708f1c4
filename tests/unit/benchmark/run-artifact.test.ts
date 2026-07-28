/**
 * Task #2653 — Unit tests: run-artifact.ts
 *
 * Tests for wrapRunArtifact, validateRunArtifact, isPlaceholderProvenance,
 * SemanticQuestionKey, and classifyReceipt.
 */

import { describe, it, expect } from "vitest";
import {
  wrapRunArtifact,
  validateRunArtifact,
  StaleArtifactRejectedError,
  isPlaceholderProvenance,
  createSemanticQuestionKey,
  classifyReceipt,
} from "../../../scripts/benchmarks/competitive/run-artifact";

// ── isPlaceholderProvenance ───────────────────────────────────────────────

describe("isPlaceholderProvenance", () => {
  it("returns true for 'post-2625'", () => {
    expect(isPlaceholderProvenance("post-2625")).toBe(true);
  });

  it("returns true for 'post-2481'", () => {
    expect(isPlaceholderProvenance("post-2481")).toBe(true);
  });

  it("returns true for 'run-post-2481'", () => {
    expect(isPlaceholderProvenance("run-post-2481")).toBe(true);
  });

  it("returns true for 'post-2453'", () => {
    expect(isPlaceholderProvenance("post-2453")).toBe(true);
  });

  it("returns true for any 'post-<digits>' pattern", () => {
    expect(isPlaceholderProvenance("post-9999")).toBe(true);
  });

  it("returns false for a real git SHA", () => {
    expect(isPlaceholderProvenance("abc123def456abc123def456abc123def456abc1")).toBe(false);
  });

  it("returns false for a valid control run ID", () => {
    expect(isPlaceholderProvenance("control-20260728T143000Z-ab12cd34")).toBe(false);
  });

  it("returns false for null", () => {
    expect(isPlaceholderProvenance(null)).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(isPlaceholderProvenance(undefined)).toBe(false);
  });

  it("returns false for empty string", () => {
    expect(isPlaceholderProvenance("")).toBe(false);
  });
});

// ── wrapRunArtifact ────────────────────────────────────────────────────────

const VALID_OPTS = {
  payload: { score: 4.5 },
  artifactType: "test_scores",
  runId: "control-20260728T143000Z-ab12cd34",
  headSha: "abc123def456abc123def456abc123def456abc1",
  devManifestHash: "a".repeat(64),
  heldOutManifestHash: "b".repeat(64),
  collectionWindowStart: "2026-07-28T14:30:00.000Z",
};

describe("wrapRunArtifact", () => {
  it("returns an envelope with correct run_id", () => {
    const env = wrapRunArtifact(VALID_OPTS);
    expect(env.run_id).toBe(VALID_OPTS.runId);
  });

  it("returns an envelope with correct head_sha", () => {
    const env = wrapRunArtifact(VALID_OPTS);
    expect(env.head_sha).toBe(VALID_OPTS.headSha);
  });

  it("sets envelope_schema_version to '1.0.0'", () => {
    const env = wrapRunArtifact(VALID_OPTS);
    expect(env.envelope_schema_version).toBe("1.0.0");
  });

  it("computes a non-empty payload_hash", () => {
    const env = wrapRunArtifact(VALID_OPTS);
    expect(env.payload_hash).toHaveLength(64); // SHA-256 hex
  });

  it("embeds the payload unchanged", () => {
    const env = wrapRunArtifact(VALID_OPTS);
    expect(env.payload).toEqual({ score: 4.5 });
  });

  it("throws StaleArtifactRejectedError when head_sha is a placeholder", () => {
    expect(() =>
      wrapRunArtifact({ ...VALID_OPTS, headSha: "post-2625" })
    ).toThrow(StaleArtifactRejectedError);
  });

  it("sets collection_window_end to null when not provided", () => {
    const env = wrapRunArtifact(VALID_OPTS);
    expect(env.collection_window_end).toBeNull();
  });

  it("includes provided collection_window_end", () => {
    const env = wrapRunArtifact({
      ...VALID_OPTS,
      collectionWindowEnd: "2026-07-28T18:00:00.000Z",
    });
    expect(env.collection_window_end).toBe("2026-07-28T18:00:00.000Z");
  });
});

// ── validateRunArtifact ────────────────────────────────────────────────────

const VALID_CTX = {
  expectedRunId: VALID_OPTS.runId,
  expectedHeadSha: VALID_OPTS.headSha,
  expectedDevManifestHash: VALID_OPTS.devManifestHash,
  expectedHeldOutManifestHash: VALID_OPTS.heldOutManifestHash,
  runStartedAt: VALID_OPTS.collectionWindowStart,
  runCompletedAt: null,
};

describe("validateRunArtifact", () => {
  it("passes for a freshly wrapped artifact with matching context", () => {
    const env = wrapRunArtifact(VALID_OPTS);
    expect(() => validateRunArtifact(env, VALID_CTX)).not.toThrow();
  });

  it("throws when run_id does not match", () => {
    const env = wrapRunArtifact(VALID_OPTS);
    expect(() =>
      validateRunArtifact(env, { ...VALID_CTX, expectedRunId: "control-20260728T000000Z-00000000" })
    ).toThrow(StaleArtifactRejectedError);
  });

  it("throws when payload_hash has been tampered with", () => {
    const env = wrapRunArtifact(VALID_OPTS);
    const tampered = { ...env, payload: { score: 1.0 } }; // payload changed, hash stale
    expect(() => validateRunArtifact(tampered, VALID_CTX)).toThrow(StaleArtifactRejectedError);
  });

  it("throws when head_sha is a placeholder", () => {
    const env = { ...wrapRunArtifact(VALID_OPTS), head_sha: "run-post-2481" };
    expect(() => validateRunArtifact(env, VALID_CTX)).toThrow(StaleArtifactRejectedError);
  });
});

// ── createSemanticQuestionKey ──────────────────────────────────────────────

describe("createSemanticQuestionKey", () => {
  const baseKey = { fixtureId: "fp-dev-01", baseModel: "resonance", arm: "controlled" as const, repetition: 0, claimId: "c1", questionId: "q1" };

  it("returns a string with the expected format", () => {
    const key = createSemanticQuestionKey(baseKey);
    expect(key).toBe("fp-dev-01::resonance::controlled::0::c1::q1");
  });

  it("is deterministic for the same inputs", () => {
    const a = createSemanticQuestionKey(baseKey);
    const b = createSemanticQuestionKey({ ...baseKey });
    expect(a).toBe(b);
  });

  it("produces distinct keys for different fixture IDs", () => {
    const a = createSemanticQuestionKey(baseKey);
    const b = createSemanticQuestionKey({ ...baseKey, fixtureId: "fp-dev-02" });
    expect(a).not.toBe(b);
  });

  it("produces distinct keys for different repetition indices", () => {
    const a = createSemanticQuestionKey(baseKey);
    const b = createSemanticQuestionKey({ ...baseKey, repetition: 1 });
    expect(a).not.toBe(b);
  });
});

// ── classifyReceipt ────────────────────────────────────────────────────────

describe("classifyReceipt", () => {
  // classifyReceipt takes { raw: unknown } — wrap all test fixtures accordingly

  it("classifies null receipt as invalid_model_attribution", () => {
    const result = classifyReceipt(null);
    expect(result.classification).toBe("invalid_model_attribution");
  });

  it("classifies receipt with no contributing_models as invalid_model_attribution", () => {
    const result = classifyReceipt({
      raw: {
        session_id: "abc123",
        contributing_models: null,
        fallback_used: false,
        publication_state: "certified",
      },
    });
    expect(result.classification).toBe("invalid_model_attribution");
  });

  it("classifies receipt with fallback_used=true as same_primary_model_multistage_runtime", () => {
    const result = classifyReceipt({
      raw: {
        session_id: "abc123",
        contributing_models: ["gpt-4o"],
        primary_model: "gpt-4o",
        fallback_used: true,
        fallback_provider: "anthropic",
        publication_state: "certified",
      },
    });
    expect(result.classification).toBe("same_primary_model_multistage_runtime");
  });

  it("classifies a clean receipt with no fallback as strict_same_model", () => {
    const result = classifyReceipt({
      raw: {
        session_id: "abc123",
        contributing_models: ["gpt-4o"],
        primary_model: "gpt-4o",
        fallback_used: false,
        fallback_provider: null,
        public_output_sha: "abc",
        publication_state: "certified",
      },
    });
    expect(result.classification).toBe("strict_same_model");
  });

  it("sets contributing_models_known=false when contributing_models is null", () => {
    const result = classifyReceipt({
      raw: { session_id: "x", contributing_models: null },
    });
    expect(result.contributing_models_known).toBe(false);
  });

  it("sets publication_state_known=true when publication_state is present", () => {
    const result = classifyReceipt({
      raw: {
        session_id: "x",
        contributing_models: ["gpt-4o"],
        primary_model: "gpt-4o",
        fallback_used: false,
        fallback_provider: null,
        publication_state: "advisory",
      },
    });
    expect(result.publication_state_known).toBe(true);
  });
});
