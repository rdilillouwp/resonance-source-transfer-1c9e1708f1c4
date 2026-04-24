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
// DEFAULT IS OFF.
//   With the flag unset, behavior is byte-identical to today and no V2
//   writes occur. Production rollout is opt-in via the env var.
//
// Recognized truthy values: "1", "true", "yes", "on" (case-insensitive).
// Anything else is false.
// ═══════════════════════════════════════════════════════════════════════════

const TRUTHY = new Set(["1", "true", "yes", "on"]);

/** Process-level cache so we read the env var once per process. Tests
 *  can call `__resetTerminalOutcomeV2FlagForTests` to invalidate. */
let cached: boolean | null = null;

/** Returns true ⇔ the V2 terminal contract is active for this process. */
export function isTerminalOutcomeV2Enabled(): boolean {
  if (cached !== null) return cached;
  const raw = process.env.TERMINAL_OUTCOME_V2;
  cached = typeof raw === "string" && TRUTHY.has(raw.trim().toLowerCase());
  return cached;
}

/** Test-only escape hatch: clear the cached value so a test can mutate
 *  process.env.TERMINAL_OUTCOME_V2 between cases. Never call from prod. */
export function __resetTerminalOutcomeV2FlagForTests(): void {
  cached = null;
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
