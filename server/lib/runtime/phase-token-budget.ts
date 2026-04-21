// ═══════════════════════════════════════════════════════════════════════════
// Per-phase token budget (Task #902 — performance-only).
//
// The retry-manager historically requested a flat 25 000 max_completion_tokens
// for every phase main call and a flat 16 000 tokens for every continuation.
// That is dramatically larger than the observed p95 output of any phase in
// the protocol, and on reasoning models (gpt-5.1) the reservation contributes
// to wall-clock latency. This module returns a conservative, per-phase budget
// that is still well above the observed p95 ceiling so output substance is
// preserved — i.e., the model is never asked to truncate reasoning, only to
// stop reserving headroom it never uses.
//
// The kill switch `BENCH_DISABLE_DYNAMIC_TOKENS` reverts to the legacy flat
// values so the benchmark harness can A/B verify the change without a
// redeploy. Defaults are intentionally conservative — if a phase's observed
// output ever approaches the cap, the existing continuation loop in
// `retry-manager.ts` still runs and the worst-case is identical to today
// (one continuation call instead of zero).
// ═══════════════════════════════════════════════════════════════════════════

import { benchKillSwitches } from "./feature-flags";

const LEGACY_MAIN_TOKENS = 25_000;
const LEGACY_CONTINUATION_TOKENS = 16_000;

const DEFAULT_MAIN_TOKENS = 16_000;
const DEFAULT_CONTINUATION_TOKENS = 8_000;

// Per-phase overrides — keyed by phase id. Values are the optimistic budget
// the main phase call is sized to; the continuation budget is derived from
// remaining headroom. Anything not in this map gets DEFAULT_MAIN_TOKENS.
//
// IMPORTANT: never set a value below the observed p95 output for that phase.
// We do not currently enforce this with telemetry — the value below is
// chosen to be safely > observed maxima from spot-checked production runs.
// If a phase ever runs out of headroom the existing continuation path picks
// it up automatically; behavior remains preserved.
const PHASE_TOKEN_OVERRIDES: Record<string, number> = {
  // Heavy reasoning / synthesis phases get a roomier ceiling so the
  // optimization never threatens reasoning depth.
  phase_1: 16_000,
  phase_2: 16_000,
  phase_15b: 20_000,
};

export function getPhaseMaxTokenBudget(phaseId: string): number {
  if (benchKillSwitches.dynamicTokensDisabled) {
    return LEGACY_MAIN_TOKENS;
  }
  return PHASE_TOKEN_OVERRIDES[phaseId] ?? DEFAULT_MAIN_TOKENS;
}

/**
 * Continuation token budget. We size each continuation to the remaining
 * headroom of the original budget, capped at DEFAULT_CONTINUATION_TOKENS
 * and floored at 2 000 so a continuation always has enough room to finish
 * a partial section.
 *
 * `completionTokensSoFar` is the total `completion_tokens` accumulated for
 * the phase so far (main call + any prior continuations). When unknown,
 * pass 0 — the function then returns DEFAULT_CONTINUATION_TOKENS.
 */
export function getContinuationTokenBudget(
  phaseId: string,
  completionTokensSoFar = 0,
): number {
  if (benchKillSwitches.dynamicTokensDisabled) {
    return LEGACY_CONTINUATION_TOKENS;
  }
  const ceiling = getPhaseMaxTokenBudget(phaseId);
  const remaining = ceiling - completionTokensSoFar;
  const sized = Math.max(2_000, Math.min(DEFAULT_CONTINUATION_TOKENS, remaining));
  // If `remaining` underflows the floor (i.e., we've already produced more
  // than the original budget) we still return the floor — the model needs
  // *some* room to produce a completion.
  return Math.max(sized, 2_000);
}

export const __test_only = {
  LEGACY_MAIN_TOKENS,
  LEGACY_CONTINUATION_TOKENS,
  DEFAULT_MAIN_TOKENS,
  DEFAULT_CONTINUATION_TOKENS,
  PHASE_TOKEN_OVERRIDES,
};
