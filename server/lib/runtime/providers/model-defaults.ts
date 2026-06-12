// Single source of truth for provider default model constants.
//
// These values are consumed by:
//   • PROVIDER_DEFAULT_MODELS in providers/index.ts  (table used by callModel)
//   • Per-function fallback defaults in individual provider modules (e.g. callOpenAI)
//   • All runtime components that make direct OpenAI calls
//
// Changing the model family: update OPENAI_DEFAULT_MODEL and OPENAI_MINI_MODEL
// here. The startup health-check probe in provider-health.ts may override
// PROVIDER_DEFAULT_MODELS at runtime when a different model is accessible,
// but the constants below are the baseline used everywhere else.

export const OPENAI_DEFAULT_MODEL = "gpt-4o";
export const OPENAI_MINI_MODEL = "gpt-4o-mini";
export const ANTHROPIC_DEFAULT_MODEL = "claude-sonnet-4-6";
export const GEMINI_DEFAULT_MODEL = "gemini-2.5-flash";
