// Public response assembler — typed seam for the new output architecture.
//
// This module defines the boundary that the (still-to-be-built) response
// generators will plug into. It is intentionally inert until both:
//   1. The `PUBLIC_RESPONSE_V2` feature flag is enabled
//      (see `server/lib/runtime/feature-flags.ts`), AND
//   2. At least one generator has been registered via `registerGenerator`.
//
// While the flag is OFF or no generator is registered, `assemblePublicResponse`
// returns `null` and callers MUST fall back to the existing sanitizer-chain
// path. Nothing in the production request flow imports this module yet; it
// exists so the response-generators task can land cleanly without touching
// shared types or the flag registry.

import type { PublicResponse, ConfidencePosture } from "@shared/canonical-types";
import { featureFlags } from "../feature-flags";

export type ResponseMode = "honest_failure" | "qualified" | "strong";

/**
 * Minimal contract the response-generators task will populate. Kept loose on
 * purpose — the concrete `InternalAssessment` shape is owned by the
 * assessment-layer task and will be tightened when that lands.
 */
export interface InternalAssessmentLike {
  confidencePosture: ConfidencePosture;
  // Free-form bag for fields the assessment layer eventually formalizes.
  [key: string]: unknown;
}

export interface PublicResponseGenerator {
  mode: ResponseMode;
  generate(
    assessment: InternalAssessmentLike,
    synthesizedAnswer: string | null,
  ): PublicResponse;
}

const generators = new Map<ResponseMode, PublicResponseGenerator>();

/** Register a generator for a given mode. Idempotent overwrite. */
export function registerGenerator(generator: PublicResponseGenerator): void {
  generators.set(generator.mode, generator);
}

/** Test-only: clear the generator registry. */
export function __resetGeneratorsForTests(): void {
  generators.clear();
}

/**
 * Pick the right mode for an assessment. Mirrors the spec from the
 * response-generators task; safe defaults bias toward `honest_failure`.
 */
export function selectResponseMode(
  assessment: InternalAssessmentLike,
): ResponseMode {
  switch (assessment.confidencePosture) {
    case "strongly_supported":
      return "strong";
    case "useful_but_conditional":
      return "qualified";
    case "not_enough_signal":
    default:
      return "honest_failure";
  }
}

/**
 * Entry point. Returns a `PublicResponse` only when the new path is enabled
 * AND a generator is registered for the selected mode. Otherwise returns
 * `null`, signaling the caller to use the legacy sanitizer-chain output.
 *
 * This function does NOT mutate, sanitize, or wrap the legacy output. It is
 * additive only.
 */
export function assemblePublicResponse(
  assessment: InternalAssessmentLike,
  synthesizedAnswer: string | null,
): PublicResponse | null {
  if (!featureFlags.publicResponseV2) return null;
  const mode = selectResponseMode(assessment);
  const generator = generators.get(mode);
  if (!generator) return null;
  return generator.generate(assessment, synthesizedAnswer);
}

export type { PublicResponse, ConfidencePosture };
