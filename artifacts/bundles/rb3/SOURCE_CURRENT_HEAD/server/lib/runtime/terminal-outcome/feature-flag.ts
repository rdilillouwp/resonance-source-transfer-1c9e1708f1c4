// ═══════════════════════════════════════════════════════════════════════════
// TERMINAL_OUTCOME_V2 FEATURE FLAG — Task #1048 (safe-migration spec §3)
//
// THE single source of truth for whether the V2 terminal contract is
// active. Every legacy writer of terminal columns consults this flag at
// the top of its function and returns early when V2 is enabled. The V2
// writer (persistTerminalOutcome) consults it conversely — it refuses to
// run when V2 is disabled.
//
// MUTUAL EXCLUSION INVARIANT (safe-migration §3, master spec §17):
//   At any given moment, exactly one of {legacy writers, V2 writer} is
//   active. There is no runtime state in which both can write terminal
//   truth. The build-time uniqueness check enforces this statically;
//   this module enforces it dynamically.
//
// ROLLOUT POLICY (Task #1255 — finish V2 migration):
//   • All environments: default ON. Production no longer requires explicit
//     opt-in; the V2 writer is the canonical path and V1 writers are guarded
//     out via legacyTerminalWriteShouldBypass(). Setting TERMINAL_OUTCOME_V2
//     explicitly to a falsy value still works as an emergency rollback —
//     in that case isTerminalOutcomeV2Enabled() emits a console.warn the
//     first time it is read so the rollback is visible in startup logs.
//   Setting TERMINAL_OUTCOME_V2 explicitly always wins over the default —
//   set "0" / "false" / "no" / "off" to force-disable (emergency rollback
//   only), or "1" / "true" / "yes" / "on" to force-enable.
//
// Recognized truthy values: "1", "true", "yes", "on" (case-insensitive).
// Recognized falsy values:  "0", "false", "no", "off" (case-insensitive).
// Anything else is treated as "unset" → environment-default applies (ON).
// ═══════════════════════════════════════════════════════════════════════════

const TRUTHY = new Set(["1", "true", "yes", "on"]);
const FALSY = new Set(["0", "false", "no", "off"]);

function envDefaultsToOn(): boolean {
  // Task #1255 — V2 is the single output path. Default ON in every
  // environment, including production. The previous production-OFF default
  // (Task #1048 rollout policy) has been retired.
  return true;
}

/** Process-level cache so we read the env var once per process. Tests
 *  can call `__resetTerminalOutcomeV2FlagForTests` to invalidate. */
let cached: boolean | null = null;

/** Returns true ⇔ the V2 terminal contract is active for this process. */
export function isTerminalOutcomeV2Enabled(): boolean {
  if (cached !== null) return cached;
  const raw = process.env.TERMINAL_OUTCOME_V2;
  if (typeof raw === "string") {
    const norm = raw.trim().toLowerCase();
    if (TRUTHY.has(norm)) { cached = true; return cached; }
    if (FALSY.has(norm)) {
      cached = false;
      // Task #1255 — V2 is the canonical writer path. An explicit
      // disable is an emergency rollback, not a steady-state config.
      // Emit one loud warning the first time anyone resolves the flag
      // so the rollback shows up in startup / first-request logs.
      // Suppress in test environments to keep test output clean.
      if ((process.env.NODE_ENV || "").toLowerCase() !== "test") {
        // eslint-disable-next-line no-console
        console.warn(
          "[TERMINAL_OUTCOME_V2] flag explicitly DISABLED via env — " +
            "running on legacy V1 writers. This is an emergency rollback path; " +
            "remove TERMINAL_OUTCOME_V2=" + raw + " from the environment to restore V2.",
        );
      }
      return cached;
    }
  }
  // No explicit env override — fall back to environment-aware default
  // (Task #1255: ON in every environment, including production).
  cached = envDefaultsToOn();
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

/** Test-only: explicitly set the flag without touching process.env.
 *  Useful when a test wants to assert behavior under both flag states
 *  without having to remember to clear env vars afterward. */
export function __setTerminalOutcomeV2FlagForTests(value: boolean | null): void {
  cached = value;
}

/** Guard helper for legacy writers. A legacy writer's first line should
 *  be `if (legacyTerminalWriteShouldBypass()) return;` (or equivalent —
 *  some entry points must return a structured no-op). */
export function legacyTerminalWriteShouldBypass(): boolean {
  return isTerminalOutcomeV2Enabled();
}

/** Guard helper for the V2 writer. The V2 writer's first line should
 *  throw if called when the flag is off — that's a programmer error. */
export function assertTerminalOutcomeV2Enabled(callerLabel: string): void {
  if (!isTerminalOutcomeV2Enabled()) {
    throw new Error(
      `[terminal-outcome] ${callerLabel} called with TERMINAL_OUTCOME_V2 disabled — ` +
        `V2 path must not run while the flag is off`,
    );
  }
}
