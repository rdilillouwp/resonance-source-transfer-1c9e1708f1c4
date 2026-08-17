/**
 * obligation-safe-fallback.ts — Task #2454 (FIX 3)
 *
 * Encapsulates the obligation-aware deterministic fallback builder for
 * personal_advisory_reflection sessions. Called from
 * personal-advisory-quality-gate.ts when the LLM expansion pass fails and
 * obligation validation is required before returning the stripped fallback.
 */

import type { AdvisoryPromptObligations } from "./prompt-obligation-extractor";
import { validateAdvisoryObligations } from "./advisory-obligation-validator";
import { buildDeterministicAdvisoryFallback } from "../personal-advisory-quality-gate";

export interface ObligationSafeFallbackResult {
  output: string;
  obligationFailures: string[];
}

/**
 * Builds a deterministic advisory fallback and validates it against the
 * prompt's extracted obligations.
 *
 * Returns the stripped original (via `buildDeterministicAdvisoryFallback`)
 * together with any unmet obligation repair instructions so the caller can
 * surface them for audit/telemetry.
 *
 * This function never throws — if `buildDeterministicAdvisoryFallback`
 * raises, the raw `originalOutput` is returned as the last resort.
 *
 * @param originalOutput  The original (pre-strip) synthesis output.
 * @param obligations     The obligations extracted from the user's prompt.
 */
export function buildObligationSafeAdvisoryFallback(
  originalOutput: string,
  obligations: AdvisoryPromptObligations,
): ObligationSafeFallbackResult {
  let fallback: string;
  try {
    fallback = buildDeterministicAdvisoryFallback(originalOutput);
  } catch {
    fallback = originalOutput;
  }

  const validation = validateAdvisoryObligations(fallback, obligations);

  if (validation.pass) {
    return { output: fallback, obligationFailures: [] };
  }

  // The deterministic fallback does not satisfy all obligations — this is
  // expected (degraded quality) because we cannot make LLM calls from this
  // path. Record the repair instructions for audit purposes and return the
  // best available output.
  return {
    output: fallback,
    obligationFailures: validation.repairInstructions,
  };
}
