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
  process.env.OPENAI_DEFAULT_MODEL ?? "gpt-5";

// AUDIT-APPROVED (scope-creep remediation, Jun 2026): user-directed upgrade set this to
// "gpt-5-mini". Autonomously reverted to "gpt-4o-mini" on Jun 14 — that revert was wrong.
// Memory file track1-scorer-gpt5mini-compat.md documents "gpt-5-mini" as the intended state.
export const OPENAI_MINI_MODEL: string =
  process.env.OPENAI_MINI_MODEL ?? "gpt-5-mini";

// Task #2219 — canonical Anthropic model. Empirically (live key) both
// "claude-sonnet-4-5" and "claude-sonnet-4-6" return HTTP 200, and the runtime's
// synthesis/perspective paths already call "claude-sonnet-4-6"; per the task's
// step-1 rule the reachable literal the runtime uses is the single canonical
// value. Centralizing here makes the health probe validate the SAME model the
// runtime calls. The credit-exhaustion failover (ANTHROPIC_BUDGET_FAILOVER_MODEL)
// and the staleness alert are unaffected — both read this value dynamically.
export const ANTHROPIC_DEFAULT_MODEL: string =
  process.env.ANTHROPIC_DEFAULT_MODEL ?? "claude-sonnet-4-6";

export const GEMINI_DEFAULT_MODEL: string =
  process.env.GEMINI_DEFAULT_MODEL ?? "gemini-2.5-flash";

export const ANTHROPIC_BUDGET_FAILOVER_MODEL: string =
  process.env.ANTHROPIC_BUDGET_FAILOVER_MODEL ?? "claude-haiku-4-5-20251001";

// Stable GPT-4o generation constants — not env-var-overridable because they are
// fixed fallback tier names, not operational model choices. Used by the route
// classifier waterfall and benchmark judge priority list.
export const OPENAI_4O_MODEL = "gpt-4o" as const;
export const OPENAI_4O_MINI_MODEL = "gpt-4o-mini" as const;

// Judge-model fallback cascade for the benchmark scorers (Track 1 + Track 2).
//
// This mirrors the runtime OpenAI model-adoption ORDER so benchmark judging
// degrades gracefully when the preferred judge model (gpt-5-mini) is not
// available on the active key — falling through to the next reachable model
// instead of failing or corrupting an entire benchmark run.
//
// This is the SINGLE source for the benchmark judge candidate order; scorers
// import it (via benchmark-config.ts) rather than hardcoding a fallback list.
// It is intentionally SEPARATE from the runtime adoption list in
// provider-health.ts: benchmark judging additionally applies a bias rule (it
// defers the model under evaluation to last) that the runtime adoption path
// must never have. All model strings are composed from named constants above
// so this list can never drift from the constants callers import directly.
export const OPENAI_JUDGE_MODEL_PRIORITY: readonly string[] = [
  OPENAI_DEFAULT_MODEL,  // gpt-5
  OPENAI_MINI_MODEL,     // gpt-5-mini (preferred judge)
  OPENAI_4O_MODEL,       // gpt-4o
  OPENAI_4O_MINI_MODEL,  // gpt-4o-mini
];
