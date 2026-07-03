/**
 * Task #1670 — Deploy-SHA Diagnostics Singleton
 *
 * Captures build identity at boot time and makes it available to
 * the diagnostics endpoint and the structured [BOOT] log entry.
 *
 * Design constraints:
 *  - git rev-parse runs at most once (captured synchronously during module
 *    init so it can't race with later imports).
 *  - terminalOutcomeMode is derived from the canonical isTerminalOutcomeV2Enabled()
 *    function (the single source of truth for V1/V2 dispatch mode). This is
 *    intentionally synchronous — the flag is also process-level cached in that
 *    module, so calling it here adds no overhead.
 *  - DB migration version is resolved asynchronously via hydrateVersionInfo()
 *    which must be called after the DB is reachable. Until then the field
 *    reads "pending".
 *  - No secrets, no keys, no PII are captured.
 */

import { execSync } from "child_process";
import { isTerminalOutcomeV2Enabled } from "../runtime/terminal-outcome/feature-flag";

export interface VersionInfo {
  gitSha: string;
  buildTimestamp: string;
  migrationVersion: string;
  terminalOutcomeMode: string;
  synthesisFlags: Record<string, string>;
  constraint0057Validated: boolean | "pending" | "unavailable";
}

function readGitSha(): string {
  const envSha = (process.env.GIT_SHA ?? process.env.VITE_GIT_SHA ?? "").trim();
  if (envSha.length >= 7) return envSha;
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf8", timeout: 3000 }).trim();
  } catch (err: unknown) {
    console.warn('[VERSION-INFO] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
    return "unknown";
  }
}

// NOTE (Task #2235, updated Task #2266): this reports RAW env values only —
// "(unset)" does NOT mean inactive. SYNTHESIS_NORMALIZATION_V1,
// DELIVERY_TIERS_V1, MASTER_COHERENCE_V1, RUNTIME_ATTRIBUTION_ENABLED, and
// AUTHORITATIVE_SYNTHESIS_STATE_V1 are default ON in code (feature-flags.ts),
// so "(unset)" means active-by-default for those.
// For effective states use /api/admin/feature-flags, which reads the getters.
function readSynthesisFlags(): Record<string, string> {
  const FLAG_NAMES = [
    "SYNTHESIS_NORMALIZATION_V1",
    "DELIVERY_TIERS_V1",
    "MASTER_COHERENCE_V1",
    "RUNTIME_ATTRIBUTION_ENABLED",
    "TERMINAL_OUTCOME_V2",
    "AUTHORITATIVE_SYNTHESIS_STATE_V1",
  ] as const;
  return Object.fromEntries(
    FLAG_NAMES.map((k) => [k, process.env[k] ?? "(unset)"]),
  );
}

const _bootTimestamp = new Date().toISOString();
const _gitSha = readGitSha();

const _info: VersionInfo = {
  gitSha: _gitSha,
  buildTimestamp: _bootTimestamp,
  migrationVersion: "pending",
  // Delegate to the canonical single source of truth — same logic used by
  // the runtime writer gate, storage layer, and terminal-outcome dispatcher.
  terminalOutcomeMode: isTerminalOutcomeV2Enabled() ? "V2" : "V1",
  synthesisFlags: readSynthesisFlags(),
  constraint0057Validated: "pending",
};

/**
 * Returns the version singleton. `migrationVersion` may be "pending"
 * until `hydrateVersionInfo()` resolves.
 */
export function getVersionInfo(): VersionInfo {
  return _info;
}

/**
 * Queries the DB for the highest applied migration hash and stores it
 * in the singleton. Must be called after the DB is reachable.
 * Safe to call multiple times — subsequent calls are no-ops once resolved.
 */
export async function hydrateVersionInfo(): Promise<void> {
  if (_info.migrationVersion !== "pending") return;
  try {
    const { db } = await import("../../db");
    const { sql } = await import("drizzle-orm");

    // Migration version from drizzle journal
    const result = await db.execute(
      sql`SELECT hash FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1`,
    );
    const rows = result.rows as Array<{ hash: string }>;
    const hash = rows[0]?.hash ?? "";
    _info.migrationVersion = hash.length >= 8 ? hash.slice(0, 16) : hash || "none";

    // Constraint 0057 validation status — convalidated=true means VALIDATE CONSTRAINT
    // has been run and all rows (including historical) satisfy the check.
    // convalidated=false means NOT VALID — new writes are blocked but existing rows
    // have not been formally validated. false until the repair script + VALIDATE runs.
    try {
      const constraintResult = await db.execute(
        sql`SELECT convalidated FROM pg_constraint WHERE conname = 'sessions_terminal_publication_state_not_null' AND conrelid = 'sessions'::regclass LIMIT 1`,
      );
      const constraintRows = constraintResult.rows as Array<{ convalidated: boolean }>;
      if (constraintRows.length === 0) {
        _info.constraint0057Validated = false; // constraint not installed
      } else {
        _info.constraint0057Validated = constraintRows[0].convalidated === true;
      }
    } catch (err: unknown) {
      console.warn('[VERSION-INFO] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
      _info.constraint0057Validated = "unavailable";
    }
  } catch (err: unknown) {
    console.warn('[VERSION-INFO] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
    // Log details server-side only; return a stable sentinel to callers
    // so no internal error text leaks into API responses or the UI.
    _info.migrationVersion = "unavailable";
    _info.constraint0057Validated = "unavailable";
  }
}
