// Single source of truth for provider default model constants.
//
// All values read from environment variables first, falling back to the
// hardcoded defaults below. To change the active model without a code
// change, set the corresponding env var in Replit Secrets:
//
//   OPENAI_DEFAULT_MODEL   → strongest approved OpenAI runtime model
//   OPENAI_MINI_MODEL      → lower-tier approved OpenAI fallback model
//   OPENAI_4O_MODEL        → legacy approved OpenAI fallback model
//   OPENAI_4O_MINI_MODEL   → final legacy OpenAI fallback model
//   ANTHROPIC_DEFAULT_MODEL → strongest approved Anthropic runtime model
//   GEMINI_DEFAULT_MODEL   → strongest approved Gemini runtime model
//
// Runtime model ordering itself lives in runtime-model-cascade.ts. Call sites may
// request a provider/role, but they must not create their own cheap-first model
// lists. Benchmark controls/judges may opt into exact-model mode for provenance.

export const OPENAI_DEFAULT_MODEL: string =
  process.env.OPENAI_DEFAULT_MODEL ?? "gpt-5";

// Stable flagship fallback retained when OPENAI_DEFAULT_MODEL is advanced to
// a newer strongest model. Dedupe in the cascade removes it when both are the
// same value.
export const OPENAI_FLAGSHIP_FALLBACK_MODEL: string =
  process.env.OPENAI_FLAGSHIP_FALLBACK_MODEL ?? "gpt-5";

// AUDIT-APPROVED (scope-creep remediation, Jun 2026): user-directed upgrade set this to
// "gpt-5-mini". Autonomously reverted to "gpt-4o-mini" on Jun 14 — that revert was wrong.
// Memory file track1-scorer-gpt5mini-compat.md documents "gpt-5-mini" as the intended state.
export const OPENAI_MINI_MODEL: string =
  process.env.OPENAI_MINI_MODEL ?? "gpt-5-mini";

// Legacy fallbacks remain approved runtime candidates, but never outrank the
// configured strongest/default OpenAI model.  Keeping the strings here makes
// model-defaults.ts the only production source of OpenAI model literals.
export const OPENAI_4O_MODEL: string =
  process.env.OPENAI_4O_MODEL ?? "gpt-4o";

export const OPENAI_4O_MINI_MODEL: string =
  process.env.OPENAI_4O_MINI_MODEL ?? "gpt-4o-mini";

export const OPENAI_REASONING_ESCALATION_MODEL: string =
  process.env.OPENAI_REASONING_ESCALATION_MODEL ?? "o3";

// Task #2219 — canonical Anthropic model. Empirically (live key) both
// "claude-sonnet-4-5" and "claude-sonnet-4-6" return HTTP 200, and the runtime's
// synthesis/perspective paths already call "claude-sonnet-4-6"; per the task's
// step-1 rule the reachable literal the runtime uses is the single canonical
// value. Centralizing here makes the health probe validate the SAME model the
// runtime calls. The credit-exhaustion failover (ANTHROPIC_BUDGET_FAILOVER_MODEL)
// and the staleness alert are unaffected — both read this value dynamically.
export const ANTHROPIC_DEFAULT_MODEL: string =
  process.env.ANTHROPIC_DEFAULT_MODEL ?? "claude-sonnet-4-6";

// Stable Sonnet fallback when the configured strongest Anthropic model moves
// to a newer generation/tier.
export const ANTHROPIC_STANDARD_FALLBACK_MODEL: string =
  process.env.ANTHROPIC_STANDARD_FALLBACK_MODEL ?? "claude-sonnet-4-6";

export const GEMINI_DEFAULT_MODEL: string =
  process.env.GEMINI_DEFAULT_MODEL ?? "gemini-2.5-flash";

// Stable Flash fallback when GEMINI_DEFAULT_MODEL is configured to a stronger
// model such as a Pro-tier deployment.
export const GEMINI_STANDARD_FALLBACK_MODEL: string =
  process.env.GEMINI_STANDARD_FALLBACK_MODEL ?? "gemini-2.5-flash";

/**
 * Lower approved Anthropic model.  The legacy env name is retained for
 * backwards compatibility, but this value is no longer a cost-first emergency
 * shortcut: it is simply the next model after ANTHROPIC_DEFAULT_MODEL.
 */
export const ANTHROPIC_FALLBACK_MODEL: string =
  process.env.ANTHROPIC_FALLBACK_MODEL ??
  process.env.ANTHROPIC_BUDGET_FAILOVER_MODEL ??
  "claude-haiku-4-5-20251001";

/** @deprecated Use ANTHROPIC_FALLBACK_MODEL. */
export const ANTHROPIC_BUDGET_FAILOVER_MODEL: string = ANTHROPIC_FALLBACK_MODEL;

/**
 * Approved Gemini fallbacks, strongest to weakest after GEMINI_DEFAULT_MODEL.
 * Operators may append additional fallback candidates with
 * GEMINI_MODEL_PRIORITY, but cannot reorder the approved sequence.
 */
export const GEMINI_FLASH_LITE_MODEL: string =
  process.env.GEMINI_FLASH_LITE_MODEL ?? "gemini-2.5-flash-lite";
export const GEMINI_2_FLASH_MODEL: string =
  process.env.GEMINI_2_FLASH_MODEL ?? "gemini-2.0-flash";
export const GEMINI_15_FLASH_MODEL: string =
  process.env.GEMINI_15_FLASH_MODEL ?? "gemini-1.5-flash";


// Judge-model fallback cascade for the benchmark scorers (Track 1 + Track 2).
//
// Benchmark judging uses the same strongest-first OpenAI ordering for model
// availability, while retaining exact-model provenance for each individual
// judge attempt. It never promotes a cheaper model above the configured
// strongest/default model.
//
// This is the SINGLE source for the benchmark judge candidate order; scorers
// import it (via benchmark-config.ts) rather than hardcoding a fallback list.
// It is intentionally SEPARATE from the runtime adoption list in
// provider-health.ts: benchmark judging additionally applies a bias rule (it
// defers the model under evaluation to last) that the runtime adoption path
// must never have. model-defaults.ts is the approved home for model-string
// literals, so the gpt-4o entries live here rather than in the scorer scripts.
export const OPENAI_JUDGE_MODEL_PRIORITY: readonly string[] = Array.from(new Set([
  OPENAI_DEFAULT_MODEL,
  OPENAI_FLAGSHIP_FALLBACK_MODEL,
  OPENAI_MINI_MODEL,
  OPENAI_4O_MODEL,
  OPENAI_4O_MINI_MODEL,
]));
