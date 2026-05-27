// Task #1353 — Pure helpers for COGNITIVE_TIMEOUT_MS resolution, extracted
// from the phase-controller IIFE so the logic can be unit-tested in isolation.
// This file is the SINGLE SOURCE OF TRUTH for both formulas; phase-controller.ts
// calls these helpers directly — there is no duplicated inline logic to sync.

/**
 * No-attachment path: step table keyed on userInput char count.
 *
 *   < 5 000 chars  → 45 000 ms  (raised from 25s — GPT API latency + pipeline overhead)
 *   < 10 000 chars → 60 000 ms
 *   < 20 000 chars → 90 000 ms
 *   ≥ 20 000 chars → 120 000 ms
 */
export function resolveCognitiveTimeoutFromInputLength(inputCharCount: number): number {
  if (inputCharCount >= 20_000) return 120_000;
  if (inputCharCount >= 10_000) return 90_000;
  if (inputCharCount >= 5_000) return 60_000;
  return 45_000;
}

/**
 * Attachment path: anchored linear interpolation on the source document's
 * stored char count.
 *
 *   ≤ 5 000 chars  → 25 000 ms  (floor)
 *   > 5 000 chars  → 25s + ((charCount − 5k) / 25k) × 65s, capped at 120 000 ms
 *
 * Examples:
 *   charCount =  5 000 → 25 000 ms
 *   charCount = 17 500 → 57 500 ms  (midpoint)
 *   charCount = 30 000 → 90 000 ms  (anchor ceiling)
 *   charCount = 60 000 → 120 000 ms (cap)
 */
export function resolveCognitiveTimeoutFromDocumentCharCount(charCount: number): number {
  if (charCount <= 5_000) return 25_000;
  const scaled = Math.round(25_000 + ((charCount - 5_000) / 25_000) * 65_000);
  return Math.min(120_000, scaled);
}
