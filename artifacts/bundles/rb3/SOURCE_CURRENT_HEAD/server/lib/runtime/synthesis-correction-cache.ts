/**
 * Task #765 — Memoization wrapper for applySynthesisCorrectionLayer.
 *
 * applySynthesisCorrectionLayer is a 3.6k-line, fully synchronous, deterministic
 * pure function over DecisionState. During a single delivery we call it more than
 * once (synthesis attempt loop, validators, debug paths). A correction-layer
 * memoization cache eliminates the repeated CPU cost without changing semantics.
 *
 * Cache key: SHA-256 over the subset of DecisionState fields the correction
 * layer actually reads (governing fields, constraints, assumptions, stability,
 * pressure, execution, monitoring) plus the inevitable-decision flag. Other
 * DecisionState fields (sessionId, metadata.*) are intentionally excluded so
 * that two structurally-equivalent states from different sessions still hit
 * the same cache entry.
 */

import { createHash } from "crypto";
import type { DecisionState } from "./decision-state";
import {
  applySynthesisCorrectionLayer as _applySynthesisCorrectionLayer,
  type CorrectionResult,
} from "./synthesis-correction-layer";
import type { InevitableDecisionModeState } from "./inevitable-decision-mode";

const CACHE_MAX = 256;
const cache = new Map<string, CorrectionResult>();
let hits = 0;
let misses = 0;

function hashRelevantState(
  state: DecisionState,
  inevitable: boolean,
): string {
  const slice = {
    inputType: state.inputType,
    decisionMode: state.decisionMode,
    userInstructionFlags: state.userInstructionFlags,
    finalDecision: state.finalDecision,
    rejectedAlternative: state.rejectedAlternative,
    dominantConstraint: state.dominantConstraint,
    dominantConstraintCanonical: state.dominantConstraintCanonical,
    activeConstraints: state.activeConstraints,
    resolvedConstraints: state.resolvedConstraints,
    primaryRisk: state.primaryRisk,
    why: state.why,
    constraintSelection: state.constraintSelection,
    baselineContrastLine: state.baselineContrastLine,
    assumptionStatus: state.assumptionStatus,
    stability: state.stability,
    pressure: state.pressure,
    execution: state.execution,
    monitoring: state.monitoring,
    inevitable,
  };
  return createHash("sha256").update(JSON.stringify(slice)).digest("hex");
}

function isInevitable(
  options?: { decisionInevitable?: boolean } | InevitableDecisionModeState,
): boolean {
  if (!options) return false;
  if ("active" in options) return !!options.active;
  return options.decisionInevitable === true;
}

/**
 * Memoized variant of applySynthesisCorrectionLayer. Behavior is identical —
 * for the same DecisionState slice and inevitable flag, returns an equivalent
 * CorrectionResult.
 *
 * Task #2231 (R5): cache hits return a deep clone of the stored result so a
 * caller mutation can never poison the shared cached entry and leak state
 * across sessions that share a structurally-equivalent DecisionState slice.
 */
export function applySynthesisCorrectionLayerMemoized(
  inputState: DecisionState,
  options?: { decisionInevitable?: boolean } | InevitableDecisionModeState,
): CorrectionResult {
  const key = hashRelevantState(inputState, isInevitable(options));
  const cached = cache.get(key);
  if (cached) {
    hits++;
    return structuredClone(cached);
  }
  misses++;
  const result = _applySynthesisCorrectionLayer(inputState, options);
  if (cache.size >= CACHE_MAX) {
    // Evict oldest insertion (Map iteration is insertion-order).
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) cache.delete(firstKey);
  }
  cache.set(key, result);
  return result;
}

export function getSynthesisCorrectionCacheStats(): {
  size: number;
  hits: number;
  misses: number;
  hitRate: number;
} {
  const total = hits + misses;
  return {
    size: cache.size,
    hits,
    misses,
    hitRate: total === 0 ? 0 : hits / total,
  };
}

export function resetSynthesisCorrectionCache(): void {
  cache.clear();
  hits = 0;
  misses = 0;
}
