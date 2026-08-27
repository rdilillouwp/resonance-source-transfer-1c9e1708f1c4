// Task #1353 — Pure helpers for COGNITIVE_TIMEOUT_MS resolution, extracted
// from the phase-controller IIFE so the logic can be unit-tested in isolation.
// This file is the SINGLE SOURCE OF TRUTH for both formulas; phase-controller.ts
// calls these helpers directly — there is no duplicated inline logic to sync.

/**
 * Provider-level stalls are bounded separately from the phase-wide cognitive
 * ceiling. The canonical waterfall treats either timeout as candidate-local
 * and may advance to another approved provider/model; phase-controller retains
 * authority over the fixed whole-pipeline ceiling and durable fallback.
 */
export const COGNITIVE_PIPELINE_HARD_MAX_MS = 15 * 60_000;

/**
 * The input/document resolvers below describe the expected pipeline budget.
 * Provider attempts own progress-aware first-event and stream-idle deadlines.
 * The outer pipeline timer is therefore an emergency ceiling only.
 */
export function resolveCognitivePipelineHardTimeoutMs(expectedBudgetMs: number): number {
  return Math.max(COGNITIVE_PIPELINE_HARD_MAX_MS, expectedBudgetMs);
}

export const COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS = {
  firstEventTimeoutMs: 15_000,
  streamIdleTimeoutMs: 20_000,
} as const;

/**
 * No-attachment path: step table keyed on userInput char count.
 *
 * The four-layer cognitive pipeline makes 3 sequential LLM calls (problem model
 * → hypotheses → adversarial challenge) before a parallel 4th (consequence sim).
 * Sequential calls alone take ~35–70 s under typical API conditions. The table
 * is set to 2× the expected sequential time to survive high-latency API periods
 * without timing out prematurely.
 *
 *   < 5 000 chars  →  90 000 ms  (raised from 45s — 3 sequential LLM calls need ~35–70s)
 *   < 10 000 chars → 120 000 ms
 *   < 20 000 chars → 150 000 ms
 *   ≥ 20 000 chars → 180 000 ms
 */
export function resolveCognitiveTimeoutFromInputLength(inputCharCount: number): number {
  if (inputCharCount >= 20_000) return 180_000;
  if (inputCharCount >= 10_000) return 150_000;
  if (inputCharCount >= 5_000) return 120_000;
  return 90_000;
}

/**
 * Attachment path: anchored linear interpolation on the source document's
 * stored char count.
 *
 *   ≤ 5 000 chars  → 60 000 ms  (floor — raised from 25s to match pipeline reality)
 *   > 5 000 chars  → 60s + ((charCount − 5k) / 25k) × 120s, capped at 180 000 ms
 *
 * Examples:
 *   charCount =  5 000 →  60 000 ms
 *   charCount = 17 500 → 120 000 ms  (midpoint)
 *   charCount = 30 000 → 180 000 ms  (cap)
 */
export function resolveCognitiveTimeoutFromDocumentCharCount(charCount: number): number {
  if (charCount <= 5_000) return 60_000;
  const scaled = Math.round(60_000 + ((charCount - 5_000) / 25_000) * 120_000);
  return Math.min(180_000, scaled);
}
