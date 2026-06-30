/**
 * Benchmark-safe constants re-export.
 *
 * This module re-exports shared constants through a relative path that
 * resolves under `npx tsx` without any alias dependencies
 * (no @shared/* or @/* import aliases are used here).
 *
 * All benchmark scripts MUST import the judge model from this file
 * rather than hardcoding a bare model string. Changing the judge model
 * requires a single edit here; historical scores already recorded the
 * judge model in their score files so comparability is preserved.
 */
export { OPENAI_MINI_MODEL as BENCHMARK_JUDGE_MODEL } from "../../../server/lib/runtime/providers/model-defaults";

// Ordered OpenAI judge-model fallback cascade. When the preferred judge model
// is unavailable on the active key, the scorers fall through this list rather
// than failing the run. Re-exported here so scorers never hardcode a fallback
// list and never import the heavy provider-health runtime module.
export { OPENAI_JUDGE_MODEL_PRIORITY } from "../../../server/lib/runtime/providers/model-defaults";
