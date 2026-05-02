/**
 * Task #1022 — Lock-in `executionCoverage` so it cannot be silently
 * overwritten mid-run.
 *
 * Task #1021 made `adaptiveIntelligence.executionCoverage` the single
 * source of truth and added `computeAndPersistExecutionCoverage` as a
 * write-once helper. The helper guards against re-computation, but it
 * does NOT prevent some other code path from calling
 * `updateSessionAdaptiveIntelligence({ executionCoverage: ... })` and
 * silently mutating the canonical record. This module supplies the
 * storage-layer guard that closes that contract gap.
 *
 * The guard treats the persisted `executionCoverage` as immutable:
 *   - First write (no existing record) → allow.
 *   - Subsequent write with deeply-equal payload → idempotent no-op
 *     (drop the field from the incoming patch to reduce write churn).
 *   - Subsequent write with divergent payload → reject (drop the field
 *     and surface a `coverage_overwrite_attempted` audit signal so the
 *     caller can persist a record of the divergence for observability).
 *
 * The helper is a pure function so it can be unit-tested without a DB.
 */

import { isDeepStrictEqual } from "node:util";

export type CoverageOverwriteAction =
  | { action: "allow" }
  | { action: "noop_idempotent" }
  | { action: "reject"; existing: unknown; rejected: unknown };

// ─── Task #1255 §3 — Legacy V1-mirror writer kill ──────────────────────────
//
// Once a V2 envelope (`adaptiveIntelligence.terminalOutcome`) has been
// persisted, the V1 mirror fields (`finalPublicAnswer`,
// `finalPublicAnswerSource`) are owned exclusively by
// `persistTerminalOutcome` → `persistTerminalTruthAtomic`. Any other
// caller hitting `updateSessionAdaptiveIntelligence` with these fields
// is by definition a legacy writer; the guard below classifies the
// attempt so the storage layer can drop / reject it without false-
// positive against the legitimate V2 path (which never goes through
// this method).
//
//   - No persisted V2 envelope        → allow (legacy session path).
//   - Incoming value === persisted    → noop_idempotent (drop the field;
//                                       allows late-arriving copies to
//                                       land harmlessly).
//   - Incoming value !== persisted    → reject (legacy writer drift —
//                                       the storage layer throws so
//                                       divergence cannot be persisted).
//
// Pure function for unit testing without a DB.

export type V1MirrorWriteAction =
  | { action: "allow" }
  | { action: "noop_idempotent"; field: string }
  | {
      action: "reject";
      field: string;
      persisted: string | null;
      attempted: string | null;
    };

const V1_MIRROR_FIELDS = [
  ["finalPublicAnswer", "finalAnswer"],
  ["finalPublicAnswerSource", "sourceAnswerType"],
] as const;

export function checkV1MirrorLegacyWriter(
  existing: Record<string, unknown> | null | undefined,
  incoming: Record<string, unknown>,
): V1MirrorWriteAction {
  const env =
    existing && typeof existing === "object" && existing.terminalOutcome &&
    typeof existing.terminalOutcome === "object"
      ? (existing.terminalOutcome as Record<string, unknown>)
      : null;
  if (!env) return { action: "allow" };
  for (const [v1Field, v2Field] of V1_MIRROR_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(incoming, v1Field)) continue;
    const persisted =
      typeof env[v2Field] === "string" ? (env[v2Field] as string) : null;
    const raw = incoming[v1Field];
    const attempted = typeof raw === "string" ? raw : null;
    if (attempted === persisted) {
      return { action: "noop_idempotent", field: v1Field };
    }
    return { action: "reject", field: v1Field, persisted, attempted };
  }
  return { action: "allow" };
}

/**
 * Pure guard: decide whether an incoming AI patch is allowed to mutate
 * the persisted `executionCoverage`. Inputs are not mutated.
 */
export function checkExecutionCoverageOverwrite(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
): CoverageOverwriteAction {
  if (!Object.prototype.hasOwnProperty.call(incoming, "executionCoverage")) {
    return { action: "allow" };
  }
  const existingCov = existing.executionCoverage;
  const incomingCov = incoming.executionCoverage;

  if (existingCov === null || existingCov === undefined) {
    return { action: "allow" };
  }
  if (isDeepStrictEqual(existingCov, incomingCov)) {
    return { action: "noop_idempotent" };
  }
  return { action: "reject", existing: existingCov, rejected: incomingCov };
}
