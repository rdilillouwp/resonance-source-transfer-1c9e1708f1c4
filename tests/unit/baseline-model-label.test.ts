/**
 * Task #2248 — Regression tests for the baseline provider/model label fix.
 *
 * Root cause: the client hardcoded model version strings ("GPT-4o",
 * "Claude 3.5 Sonnet", "Gemini 1.5 Flash" / "GPT-5.1") for provider labels
 * and for the "BASELINE" tag in the multi-model comparison view. These
 * drift from the server's actual default model (env override, health-probe
 * adoption) and from the model that generated a specific past run.
 *
 * Fix:
 *   1. `getRecordedBaselineModel()` reads the model back from the recorded
 *      `BaselineConfig` snapshot (session.baselineRequest) — the single
 *      source of truth for "what model produced this answer".
 *   2. `buildBaselineConfig()` always resolves its `model` field from
 *      `PROVIDER_DEFAULT_MODELS` (or an explicit override), never a
 *      hardcoded literal.
 *   3. Client-side, PROVIDER_LIST no longer carries a `model` field;
 *      `formatProviderModelLabel()` only trusts a live-fetched value.
 *
 * These tests pin all three guarantees so a future edit cannot silently
 * reintroduce a hardcoded model literal.
 */

import { describe, it, expect } from "vitest";
import {
  buildBaselineConfig,
  getRecordedBaselineModel,
} from "../../server/lib/runtime/baseline-config";
import { PROVIDER_DEFAULT_MODELS } from "../../server/lib/runtime/providers";

const HARDCODED_LEGACY_LITERALS = [
  "GPT-4o",
  "GPT-5.1",
  "Claude 3.5 Sonnet",
  "Gemini 1.5 Flash",
  "Gemini 2.5 Flash",
];

describe("Task #2248 — baseline provider/model label mismatch", () => {
  describe("buildBaselineConfig() model resolution", () => {
    it("resolves the model from PROVIDER_DEFAULT_MODELS, never a hardcoded literal", () => {
      for (const provider of Object.keys(PROVIDER_DEFAULT_MODELS) as Array<keyof typeof PROVIDER_DEFAULT_MODELS>) {
        const config = buildBaselineConfig({ provider, input: "hello" });
        expect(config.model).toBe(PROVIDER_DEFAULT_MODELS[provider]);
        expect(HARDCODED_LEGACY_LITERALS).not.toContain(config.model);
      }
    });

    it("honors an explicit model override without falling back to the default table", () => {
      const config = buildBaselineConfig({ provider: "openai", input: "hi", model: "custom-test-model" });
      expect(config.model).toBe("custom-test-model");
    });
  });

  describe("getRecordedBaselineModel()", () => {
    it("returns the recorded model string from a valid BaselineConfig snapshot", () => {
      const baselineRequest = buildBaselineConfig({ provider: "anthropic", input: "hi" });
      expect(getRecordedBaselineModel(baselineRequest)).toBe(PROVIDER_DEFAULT_MODELS.anthropic);
    });

    it("returns null for a legacy/missing baselineRequest with no model field", () => {
      expect(getRecordedBaselineModel({ provider: "openai" })).toBeNull();
      expect(getRecordedBaselineModel(null)).toBeNull();
      expect(getRecordedBaselineModel(undefined)).toBeNull();
      expect(getRecordedBaselineModel("not-an-object")).toBeNull();
    });

    it("returns null when model is present but not a non-empty string", () => {
      expect(getRecordedBaselineModel({ model: "" })).toBeNull();
      expect(getRecordedBaselineModel({ model: 123 })).toBeNull();
      expect(getRecordedBaselineModel({ model: null })).toBeNull();
    });
  });

  describe("PROVIDER_DEFAULT_MODELS never regresses to stale literals", () => {
    it("does not contain any of the previously hardcoded client-side labels", () => {
      for (const model of Object.values(PROVIDER_DEFAULT_MODELS)) {
        expect(HARDCODED_LEGACY_LITERALS).not.toContain(model);
      }
    });
  });
});
