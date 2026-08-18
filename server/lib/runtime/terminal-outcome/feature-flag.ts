// ═══════════════════════════════════════════════════════════════════════════
// TERMINAL_OUTCOME_V2 AUTHORITY RETIREMENT — Task #1048
//
// The rollout flag is retired operationally. Canonical terminal truth always
// flows through the atomic decision/body-receipt authority, and every public
// projection remains on the canonical path. A stale falsy environment value is
// logged and ignored; it cannot restore a legacy writer or delivery surface.
//
// WRITER INVARIANT:
//   There is exactly one terminal-truth writer in every runtime mode. An
//   explicit TERMINAL_OUTCOME_V2=false can never reactivate a legacy terminal-
//   column writer, disable the canonical persister, or select legacy delivery.
//
// RETIREMENT POLICY:
//   • All environments use canonical writers and projections.
//   • Explicit falsy values are unsupported stale configuration and ignored.
//   • FORCE_V1_FALLBACK remains the separately-scoped read-only forensic
//     rollback; it never changes terminal writer authority.
//
// Recognized truthy values: "1", "true", "yes", "on" (case-insensitive).
// Recognized falsy values:  "0", "false", "no", "off" (case-insensitive).
// Anything else is treated as "unset" → environment-default applies (ON).
// ═══════════════════════════════════════════════════════════════════════════

const TRUTHY = new Set(["1", "true", "yes", "on"]);
const FALSY = new Set(["0", "false", "no", "off"]);

/** Process-level cache so stale configuration is diagnosed once. */
let cached: true | null = null;

/** The canonical terminal contract is permanently active. */
export function isTerminalOutcomeV2Enabled(): true {
  if (cached !== null) return cached;
  const raw = process.env.TERMINAL_OUTCOME_V2;
  if (typeof raw === "string") {
    const norm = raw.trim().toLowerCase();
    if (FALSY.has(norm)) {
      // Emit one loud warning so unsupported stale configuration is visible,
      // but do not let it alter writer or delivery authority.
      // Suppress in test environments to keep test output clean.
      if ((process.env.NODE_ENV || "").toLowerCase() !== "test") {
        // eslint-disable-next-line no-console
        console.warn(
          "[TERMINAL_OUTCOME_V2] unsupported falsy value ignored — canonical " +
            "writer and delivery authority remain enabled. Remove " +
            "TERMINAL_OUTCOME_V2=" + raw + " from the environment.",
        );
      }
    }
  }
  cached = true;
  return cached;
}

/** Test-only escape hatch: clear the cached value so a test can mutate
 *  process.env.TERMINAL_OUTCOME_V2 between cases. Never call from prod. */
export function __resetTerminalOutcomeV2FlagForTests(): void {
  cached = null;
}

// ═══════════════════════════════════════════════════════════════════════════
// FORCE_V1_FALLBACK — Task #1257 §9
//
// Emergency rollback flag for the V2 authority collapse. When ON, **read**
// surfaces (`shared/v2-output-authority.ts` accessors) flip to consulting
// the V1 mirror first. Writers are NEVER affected: `persistTerminalOutcome`
// remains the single chokepoint and V1 mirror columns continue to be
// derived byte-identically from the V2 envelope. The flag exists only so
// operators can roll back read behaviour without redeploy if a V1↔V2
// disagreement is detected in production.
//
// Default: OFF in every environment. Setting `FORCE_V1_FALLBACK=1` (or
// `true`/`yes`/`on`) at startup flips reads to V1-first; any other value
// (or unset) keeps the normal V2-first ordering.
// ═══════════════════════════════════════════════════════════════════════════
let cachedForceV1Fallback: boolean | null = null;

export function isForceV1FallbackEnabled(): boolean {
  if (cachedForceV1Fallback !== null) return cachedForceV1Fallback;
  // Task #1260 — accept both `FORCE_V1_FALLBACK` (the original short name
  // shipped under #1257) and `FORCE_V1_READ_FALLBACK` (the canonical name
  // in the #1260 spec / runbook). Both are equivalent; whichever is set
  // (truthy) flips reads to V1-first. If both are present, either truthy
  // value enables the fallback. The canonical spec name takes precedence
  // for FALSY explicit-disable to keep runbook expectations stable.
  const rawSpec = process.env.FORCE_V1_READ_FALLBACK;
  const rawShort = process.env.FORCE_V1_FALLBACK;
  const raw = typeof rawSpec === "string" ? rawSpec : rawShort;
  if (typeof raw === "string") {
    const norm = raw.trim().toLowerCase();
    if (TRUTHY.has(norm)) {
      cachedForceV1Fallback = true;
      if ((process.env.NODE_ENV || "").toLowerCase() !== "test") {
        // eslint-disable-next-line no-console
        console.warn(
          "[FORCE_V1_FALLBACK] flag ENABLED — read surfaces are reading V1 " +
            "mirror fields first. This is an emergency rollback path; " +
            "writers remain V2-only. Remove FORCE_V1_FALLBACK from the " +
            "environment to restore V2-first reads.",
        );
      }
      return cachedForceV1Fallback;
    }
    if (FALSY.has(norm)) { cachedForceV1Fallback = false; return cachedForceV1Fallback; }
  }
  cachedForceV1Fallback = false;
  return cachedForceV1Fallback;
}

/** Test-only: clear FORCE_V1_FALLBACK cache. */
export function __resetForceV1FallbackFlagForTests(): void {
  cachedForceV1Fallback = null;
}

/** Test-only: explicitly set FORCE_V1_FALLBACK without touching env. */
export function __setForceV1FallbackFlagForTests(value: boolean | null): void {
  cachedForceV1Fallback = value;
}

/** Test-only cache primer retained for compatibility. `false` is intentionally
 * ignored because the retired operational mode can no longer be selected. */
export function __setTerminalOutcomeV2FlagForTests(value: boolean | null): void {
  cached = value === null ? null : true;
}

/**
 * Terminal writer ownership is no longer a rollout decision. The literal
 * return type makes the invariant explicit to callers and reviewers: the
 * canonical atomic authority owns terminal truth in every runtime mode.
 */
export function canonicalTerminalWriterOwnsTruth(): true {
  return true;
}

/** Compatibility guard used by legacy call sites while their dead branches
 * are removed incrementally. It must remain true regardless of the old flag. */
export function legacyTerminalWriteShouldBypass(): true {
  return canonicalTerminalWriterOwnsTruth();
}

/**
 * Historical entry assertion retained for API compatibility. The canonical
 * persister is now always authorized, so a read-compatibility flag must never
 * make it throw before writing the terminal receipt.
 */
export function assertTerminalOutcomeV2Enabled(callerLabel: string): void {
  void callerLabel;
}
