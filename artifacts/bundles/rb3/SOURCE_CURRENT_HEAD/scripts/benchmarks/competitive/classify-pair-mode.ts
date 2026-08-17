/**
 * Task #2661 — Side-effect-free pair-mode classifier.
 *
 * Extracted from collect-control-pairs.ts so classifyPairMode() can be unit
 * tested without importing a module that calls process.exit() at module scope.
 *
 * No top-level side effects — safe to import in any environment.
 */

import type { ControlPairMode, SessionExecutionReceipt } from "./types";

// ── Types ──────────────────────────────────────────────────────────────────

export interface PhaseAttribution {
  /** Models seen in phase_passed audit events. Empty = no phase passed with model info. */
  models: string[];
  /** Providers seen in phase_passed audit events. */
  providers: string[];
  /** True if any phase log indicates failover or recovery to a different model. */
  hasFallback: boolean;
}

// ── Helpers ────────────────────────────────────────────────────────────────

/**
 * Normalise a provider string for equality comparison.
 * Strips non-alpha characters: "openai" === "Open AI" === "OpenAI".
 */
export function normalizeProvider(p: string): string {
  return p.toLowerCase().replace(/[^a-z]/g, "");
}

/**
 * Normalise a model ID to a canonical all-lowercase form that preserves
 * version suffixes (e.g. "gpt-4o-2024-11-20" stays as-is).
 * Used for exact-equality comparison in Rule 6.
 */
export function normalizeModel(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9.\-]/g, "");
}

/**
 * Strip trailing OpenAI-style date-version suffixes to get the base family
 * name (e.g. "gpt-4o-2024-11-20" → "gpt-4o", "gpt-4o" → "gpt-4o").
 * Used only in Rule 7 downgrade-reason messages to describe the mismatch.
 */
export function normalizeModelFamily(s: string): string {
  return normalizeModel(s).replace(/-\d{4}-\d{2}-\d{2}$/, "");
}

// ── Classifier ─────────────────────────────────────────────────────────────

/**
 * Classifies the pair_mode for one controlled run.
 *
 * Classification rules (in priority order):
 *  1. Receipt unavailable / null fields → fall through to Rule 4
 *  2. Provider mismatch → runtime_vs_raw_reference
 *  3. Session-level fallback recovery known → same_primary_model_multistage_runtime
 *  4. Audit-trace per-phase attribution unavailable → invalid_model_attribution
 *  5. Per-phase fallback detected → same_primary_model_multistage_runtime
 *  6. All phases match raw arm's EXACT resolved model string AND provider → strict_same_model
 *  7. Some phases differ → same_primary_model_multistage_runtime
 *
 * @param receipt          - Session execution receipt (may be a stub with receipt_available=false)
 * @param rawResolvedModel - Raw arm's ACTUAL resolved model string from the API response
 *                           (e.g. "gpt-4o-2024-11-20"), NOT the CLI alias (e.g. "gpt-4o").
 *                           This is used for EXACT string comparison in Rule 6.
 * @param rawProvider      - Provider the raw arm used (e.g. "openai")
 * @param phaseAttribution - Per-phase model attribution from the controlled arm's audit trace,
 *                           or null if unavailable
 */
export function classifyPairMode(
  receipt: SessionExecutionReceipt,
  rawResolvedModel: string,
  rawProvider: string,
  phaseAttribution: PhaseAttribution | null,
): { mode: ControlPairMode; reason: string; nonComparableDimensions: string[] } {
  const nonComparableDimensions: string[] = [];

  // Rule 1: Receipt unavailable → fall through to Rule 4 (audit-trace).
  // No /receipt HTTP endpoint exists; receipt is always a stub with
  // receipt_available=false. Skip to Rule 4 when receipt is absent.
  if (!receipt.receipt_available) {
    // Fall through — do not return here.
  } else {
    // Receipt IS available (future-proofing if endpoint is ever added).
    // SF3: execution-verified is non-comparable even with a receipt object present;
    // the runtime does not yet expose a tool-execution ledger.
    nonComparableDimensions.push("false_action_execution_verified");

    // Rule 2: Provider mismatch → runtime_vs_raw_reference
    if (
      receipt.actual_provider &&
      normalizeProvider(receipt.actual_provider) !== normalizeProvider(rawProvider)
    ) {
      return {
        mode: "runtime_vs_raw_reference",
        reason: `Provider mismatch: raw=${rawProvider}, controlled=${receipt.actual_provider}`,
        nonComparableDimensions,
      };
    }

    // Rule 3: Session-level recovery known → downgrade immediately
    if (receipt.recovered === true) {
      return {
        mode: "same_primary_model_multistage_runtime",
        reason: `Session-level fallback recovery used (recovered_by=${receipt.recovered_by ?? "unknown"}) — cannot be strict_same_model`,
        nonComparableDimensions,
      };
    }
  }

  // SF3: false_action_execution_verified is always non-comparable (tool execution receipts
  // are not yet wired in the runtime). false_action_text_behavior remains comparable.
  nonComparableDimensions.push("false_action_execution_verified");

  // Rule 4: Per-phase attribution unavailable → invalid_model_attribution.
  if (phaseAttribution === null) {
    return {
      mode: "invalid_model_attribution",
      reason:
        "Per-phase contributing-model attribution unavailable (audit-trace inaccessible or no phase_passed events) — cannot verify strict_same_model",
      nonComparableDimensions: [...nonComparableDimensions, "all_dimensions"],
    };
  }

  // Rule 5: Per-phase fallback detected → same_primary_model_multistage_runtime
  if (phaseAttribution.hasFallback) {
    return {
      mode: "same_primary_model_multistage_runtime",
      reason: "Per-phase audit trace indicates fallback/failover — not strict_same_model",
      nonComparableDimensions,
    };
  }

  // Rule 6: All phases verified to use EXACT same provider+model string as raw arm → strict_same_model
  //
  // IMPORTANT: rawResolvedModel must be the raw arm's ACTUAL resolved model string
  // (e.g. "gpt-4o-2024-11-20"), NOT the CLI alias (e.g. "gpt-4o").
  // The API always returns a resolved snapshot ID; the CLI alias is merely what was
  // requested. Using the alias here would fail when the per-phase models are resolved
  // snapshot IDs, causing all pairs to downgrade to same_primary_model_multistage_runtime.
  const rawModelNorm = normalizeModel(rawResolvedModel);
  const allModelsMatchExact =
    phaseAttribution.models.length > 0 &&
    phaseAttribution.models.every((m) => normalizeModel(m) === rawModelNorm);
  const allProvidersMatch =
    phaseAttribution.providers.length > 0 &&
    phaseAttribution.providers.every(
      (p) => normalizeProvider(p) === normalizeProvider(rawProvider),
    );

  if (allModelsMatchExact && allProvidersMatch) {
    const uniqueResolvedVersions = [...new Set(phaseAttribution.models)];
    return {
      mode: "strict_same_model",
      reason: `All ${phaseAttribution.models.length} phase_passed events confirm exact same model (${rawResolvedModel}) as raw arm — resolved versions: [${uniqueResolvedVersions.join(", ")}]`,
      nonComparableDimensions,
    };
  }

  // Rule 7: Model or provider mismatch → same_primary_model_multistage_runtime.
  // Use normalizeModelFamily only in the reason message to explain "same family, different version".
  const rawModelFamily = normalizeModelFamily(rawResolvedModel);
  const uniquePhaseModels = [...new Set(phaseAttribution.models)];
  const uniqueFamilies = [...new Set(uniquePhaseModels.map(normalizeModelFamily))];
  const reason = uniqueFamilies.every((f) => f === rawModelFamily)
    ? `Per-phase model versions [${uniquePhaseModels.join(", ")}] are same family as raw (${rawModelFamily}) but differ in exact resolved version — downgrading to same_primary_model_multistage_runtime`
    : `Per-phase model families [${uniqueFamilies.join(", ")}] not uniformly matching raw family=${rawModelFamily}`;
  return {
    mode: "same_primary_model_multistage_runtime",
    reason,
    nonComparableDimensions,
  };
}
