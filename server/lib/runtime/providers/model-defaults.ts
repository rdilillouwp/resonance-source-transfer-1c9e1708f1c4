// Single source of truth for provider default model constants.
//
// All values read from environment variables first, falling back to the
// hardcoded defaults below. To change the active model without a code
// change, set the corresponding env var in Replit Secrets:
//
//   OPENAI_DEFAULT_MODEL   → full-capability OpenAI model
//   OPENAI_MINI_MODEL      → fast/cheap OpenAI model (judging, scoring, compression)
//   ANTHROPIC_DEFAULT_MODEL → Anthropic Claude model
//   GEMINI_DEFAULT_MODEL   → Google Gemini model
//
// These values are consumed by:
//   • PROVIDER_DEFAULT_MODELS in providers/index.ts  (table used by callModel)
//   • Per-function fallback defaults in individual provider modules (e.g. callOpenAI)
//   • All runtime components that make direct OpenAI calls
//   • Benchmark scorer scripts

export const OPENAI_DEFAULT_MODEL: string =
  process.env.OPENAI_DEFAULT_MODEL ?? "gpt-4o";

// AUDIT-APPROVED (scope-creep remediation, Jun 2026): user-directed upgrade set this to
// "gpt-5-mini". Autonomously reverted to "gpt-4o-mini" on Jun 14 — that revert was wrong.
// Memory file track1-scorer-gpt5mini-compat.md documents "gpt-5-mini" as the intended state.
export const OPENAI_MINI_MODEL: string =
  process.env.OPENAI_MINI_MODEL ?? "gpt-5-mini";

export const ANTHROPIC_DEFAULT_MODEL: string =
  process.env.ANTHROPIC_DEFAULT_MODEL ?? "claude-sonnet-4-5";

export const GEMINI_DEFAULT_MODEL: string =
  process.env.GEMINI_DEFAULT_MODEL ?? "gemini-2.5-flash";

export const ANTHROPIC_BUDGET_FAILOVER_MODEL: string =
  process.env.ANTHROPIC_BUDGET_FAILOVER_MODEL ?? "claude-haiku-4-5-20251001";
