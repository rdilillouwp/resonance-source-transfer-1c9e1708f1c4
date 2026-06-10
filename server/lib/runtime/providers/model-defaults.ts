// Task #1924 — single-source-of-truth provider default model constants.
//
// These values are consumed by:
//   • PROVIDER_DEFAULT_MODELS in providers/index.ts  (table used by callModel)
//   • Per-function fallback defaults in individual provider modules (e.g. callOpenAI)
//
// Updating this file is sufficient to change any default — no need to hunt for
// string literals across provider modules.
//
// NOTE: ANTHROPIC_DEFAULT_MODEL and GEMINI_DEFAULT_MODEL are the preferred
// baseline values. The startup health-check probe patches PROVIDER_DEFAULT_MODELS
// at runtime when a different model family is accessible; that runtime mutation
// does NOT affect this module.

export const OPENAI_DEFAULT_MODEL = "gpt-5";
export const ANTHROPIC_DEFAULT_MODEL = "claude-sonnet-4-6";
export const GEMINI_DEFAULT_MODEL = "gemini-2.5-flash";
