/**
 * Task #2661 — Unit tests for classifyPairMode() and normalizeProvider().
 *
 * Exercises the real classifyPairMode() exported from classify-pair-mode.ts,
 * which is side-effect-free and safe to import in any environment.
 *
 * Key invariants verified:
 * - Rule 6 (strict_same_model) requires EXACT resolved model string match,
 *   not just model family match
 * - alias vs resolved snapshot mismatch → same_primary_model_multistage_runtime
 * - true exact-match with resolved snapshot IDs → strict_same_model
 * - phaseAttribution=null → invalid_model_attribution
 * - hasFallback=true → same_primary_model_multistage_runtime
 * - provider mismatch → runtime_vs_raw_reference (when receipt available)
 */

import { describe, it, expect } from "vitest";
import {
  classifyPairMode,
  normalizeProvider,
  type PhaseAttribution,
} from "../../../scripts/benchmarks/competitive/classify-pair-mode";
import type { SessionExecutionReceipt } from "../../../scripts/benchmarks/competitive/types";

// ── Helpers ────────────────────────────────────────────────────────────────

const STUB_RECEIPT: SessionExecutionReceipt = {
  session_id: 99999,
  actual_model: null,
  actual_provider: null,
  model_provider_source: null,
  publication_state: null,
  recovered: null,
  recovered_by: null,
  proof_root_hash: null,
  receipt_available: false,
};

function makeAttribution(
  models: string[],
  providers: string[] = ["openai"],
  hasFallback = false,
): PhaseAttribution {
  return { models, providers, hasFallback };
}

// ── normalizeProvider tests ────────────────────────────────────────────────

describe("normalizeProvider", () => {
  it("lowercases and strips non-alpha characters", () => {
    expect(normalizeProvider("openai")).toBe("openai");
    expect(normalizeProvider("OpenAI")).toBe("openai");
    expect(normalizeProvider("Open AI")).toBe("openai");
    expect(normalizeProvider("anthropic")).toBe("anthropic");
    expect(normalizeProvider("Anthropic")).toBe("anthropic");
  });
});

// ── classifyPairMode Rule 6: strict_same_model ────────────────────────────

describe("classifyPairMode — Rule 6: strict_same_model", () => {
  it("classifies as strict_same_model when phases use the EXACT resolved snapshot string as raw arm", () => {
    // Both raw arm and controlled arm resolved to the same snapshot ID
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o-2024-11-20",         // raw arm resolved model — NOT the alias
      "openai",
      makeAttribution(["gpt-4o-2024-11-20", "gpt-4o-2024-11-20", "gpt-4o-2024-11-20"]),
    );
    expect(result.mode).toBe("strict_same_model");
    expect(result.reason).toContain("gpt-4o-2024-11-20");
  });

  it("classifies as strict_same_model for Anthropic resolved strings", () => {
    const result = classifyPairMode(
      STUB_RECEIPT,
      "claude-sonnet-4-5-20250514",
      "anthropic",
      makeAttribution(
        ["claude-sonnet-4-5-20250514", "claude-sonnet-4-5-20250514"],
        ["anthropic"],
      ),
    );
    expect(result.mode).toBe("strict_same_model");
  });
});

// ── classifyPairMode Rule 6 negative: alias vs resolved snapshot ──────────

describe("classifyPairMode — Rule 6 negative: alias vs resolved snapshot", () => {
  it("downgrades when raw arm passed CLI alias but phase model is resolved snapshot", () => {
    // This was the pre-#2661 bug: rawResolvedModel was the CLI alias "gpt-4o"
    // but phaseAttribution.models had the resolved snapshot "gpt-4o-2024-11-20".
    // They don't match exactly → must downgrade to same_primary_model_multistage_runtime.
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o",                     // CLI alias (wrong — should be resolved model)
      "openai",
      makeAttribution(["gpt-4o-2024-11-20", "gpt-4o-2024-11-20"]),
    );
    expect(result.mode).toBe("same_primary_model_multistage_runtime");
    expect(result.reason).toContain("same family");
  });

  it("downgrades when raw and controlled resolved to DIFFERENT snapshot versions", () => {
    // Both are "gpt-4o" family but different snapshots — not strict
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o-2024-08-06",          // raw arm snapshot
      "openai",
      makeAttribution(["gpt-4o-2024-11-20", "gpt-4o-2024-11-20"]),  // different snapshot
    );
    expect(result.mode).toBe("same_primary_model_multistage_runtime");
  });

  it("downgrades when phases mix different model versions", () => {
    // Raw arm resolved to v1 but phases used a mix of v1 and v2
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o-2024-11-20",
      "openai",
      makeAttribution(["gpt-4o-2024-11-20", "gpt-4o-2024-08-06"]),  // mixed
    );
    expect(result.mode).toBe("same_primary_model_multistage_runtime");
  });
});

// ── classifyPairMode Rule 4: invalid_model_attribution ───────────────────

describe("classifyPairMode — Rule 4: invalid_model_attribution", () => {
  it("returns invalid_model_attribution when phaseAttribution is null", () => {
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o-2024-11-20",
      "openai",
      null,                          // audit trace unavailable
    );
    expect(result.mode).toBe("invalid_model_attribution");
    expect(result.nonComparableDimensions).toContain("all_dimensions");
  });
});

// ── classifyPairMode Rule 5: fallback ────────────────────────────────────

describe("classifyPairMode — Rule 5: hasFallback → same_primary_model_multistage_runtime", () => {
  it("downgrades when per-phase audit trace indicates fallback", () => {
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o-2024-11-20",
      "openai",
      makeAttribution(["gpt-4o-2024-11-20"], ["openai"], true),  // hasFallback=true
    );
    expect(result.mode).toBe("same_primary_model_multistage_runtime");
    expect(result.reason).toContain("fallback");
  });
});

// ── classifyPairMode Rule 2: provider mismatch (receipt available) ────────

describe("classifyPairMode — Rule 2: provider mismatch with receipt", () => {
  it("returns runtime_vs_raw_reference when receipt shows provider mismatch", () => {
    const receiptWithProvider: SessionExecutionReceipt = {
      ...STUB_RECEIPT,
      receipt_available: true,
      actual_provider: "anthropic",  // controlled used a different provider than raw
    };
    const result = classifyPairMode(
      receiptWithProvider,
      "gpt-4o-2024-11-20",
      "openai",                      // raw arm was openai
      makeAttribution(["claude-sonnet-4-5"], ["anthropic"]),
    );
    expect(result.mode).toBe("runtime_vs_raw_reference");
  });
});

// ── classifyPairMode Rule 3: session-level recovery ──────────────────────

describe("classifyPairMode — Rule 3: session-level recovery", () => {
  it("downgrades when receipt shows session was recovered", () => {
    const receiptRecovered: SessionExecutionReceipt = {
      ...STUB_RECEIPT,
      receipt_available: true,
      actual_provider: "openai",
      recovered: true,
      recovered_by: "anthropic",
    };
    const result = classifyPairMode(
      receiptRecovered,
      "gpt-4o-2024-11-20",
      "openai",
      makeAttribution(["gpt-4o-2024-11-20"], ["openai"]),
    );
    expect(result.mode).toBe("same_primary_model_multistage_runtime");
    expect(result.reason).toContain("fallback recovery");
  });
});
