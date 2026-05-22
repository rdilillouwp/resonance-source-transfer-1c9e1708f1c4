/**
 * Canonical Terminal Status Taxonomy — Task #1645
 *
 * Single source of truth for all terminal session status sets in the runtime.
 * All three previous definition sites (storage.ts, session-state-guards.ts,
 * index.ts) now import from this module. No local copies should remain.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * STATUS DECISIONS
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * completed_with_errors (protection asymmetry resolution — Task #834, #1645):
 *   `completed_with_errors` IS a canonical terminal status (maps to publication
 *   state "advisory") and IS included in TERMINAL_GUARD_STATUS_SET (blocks
 *   direct updateSessionStatus calls in V2 mode). It is intentionally EXCLUDED
 *   from PROTECTED_TERMINAL_STATUS_SET because it MAY be overwritten by a
 *   subsequent `failed` transition — e.g., when post-synthesis validation finds
 *   the output insufficient. This asymmetry is a deliberate design choice, not
 *   a bug.
 *
 * degraded (historical anomaly — Task #1645):
 *   `degraded` is NOT a canonical session.status value. It appears only as an
 *   outputStatus / finalStatus field value (e.g., the auto-fill for
 *   completed_with_errors in updateSessionStatus). Any session row carrying
 *   status='degraded' is a pre-v2 data anomaly. It is NOT added to the
 *   canonical terminal set. The tryUpdateSessionStatus guard in storage.ts
 *   retains it as a defensive catch for legacy rows with a explanatory comment.
 *   A data remediation task should migrate any such rows.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * The exhaustive list of canonical terminal session statuses.
 * Use `as const` for TypeScript exhaustiveness enforcement — adding a new
 * status here without updating STATUS_TO_PUBLICATION_STATE is a compile error
 * (the satisfies check below catches it) AND a runtime throw (the
 * _exhaustivenessCheck at the bottom catches it).
 */
export const TERMINAL_STATUSES = [
  "failed",
  "completed",
  "completed_with_errors",
  "knowledge_gap",
  "hardlocked",
  "hardlocked_reviewable",
] as const;

export type TerminalStatus = (typeof TERMINAL_STATUSES)[number];

/**
 * Statuses that are PROTECTED from overwrite by non-admin status transitions.
 * Task #1639: `completed_with_errors` added — it is a fully terminal advisory
 * state that must not be downgraded by infrastructure paths. The previous
 * exclusion (Tasks #834, #1645) is superseded; failed must not overwrite an
 * advisory outcome that has already been canonically committed.
 * This mirrors the SQL guard in storage.updateSessionStatus().
 */
export const PROTECTED_TERMINAL_STATUS_SET = new Set<TerminalStatus>([
  "failed",
  "completed",
  "completed_with_errors",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
]);

/**
 * Full terminal status set used for the V2 write guard in updateSessionStatus.
 * Includes `completed_with_errors` — even degraded-outcome terminal writes must
 * route through the canonical terminal writer in V2 mode.
 */
export const TERMINAL_GUARD_STATUS_SET = new Set<TerminalStatus>(TERMINAL_STATUSES);

/**
 * Terminal statuses eligible for the post-V2 publication_state null-repair
 * scanner (Task #1611). All six canonical terminal statuses qualify.
 */
export const REPAIR_TERMINAL_STATUS_SET = new Set<TerminalStatus>(TERMINAL_STATUSES);

/**
 * Deterministic status → publication_state repair mapping.
 * Used by the post-V2 scanner in index.ts and by repairNullPublicationStates.
 *
 * The `satisfies` operator enforces at compile-time that every TerminalStatus
 * has exactly one entry. Adding a new TerminalStatus without adding it here is
 * a TypeScript error.
 */
export const STATUS_TO_PUBLICATION_STATE = {
  completed:             "certified",
  completed_with_errors: "advisory",
  failed:                "failed",
  hardlocked:            "withheld",
  hardlocked_reviewable: "withheld",
  knowledge_gap:         "withheld",
} satisfies Record<TerminalStatus, string>;

/**
 * Runtime exhaustiveness guard — verifies that STATUS_TO_PUBLICATION_STATE
 * covers every member of TERMINAL_STATUSES at module load time. This is the
 * CI gate: if a new status is added to TERMINAL_STATUSES without updating
 * STATUS_TO_PUBLICATION_STATE (bypassing the compile-time check), this throws
 * immediately on import.
 */
const _missingPublicationEntries = TERMINAL_STATUSES.filter(
  (s) => !(s in STATUS_TO_PUBLICATION_STATE),
);
if (_missingPublicationEntries.length > 0) {
  throw new Error(
    `[status-taxonomy] STATUS_TO_PUBLICATION_STATE is missing entries for: ` +
      _missingPublicationEntries.join(", "),
  );
}

/**
 * Runtime guard: every member of TERMINAL_STATUSES must appear in
 * TERMINAL_GUARD_STATUS_SET. Protects against accidental mutation of the set.
 */
const _missingGuardEntries = TERMINAL_STATUSES.filter(
  (s) => !TERMINAL_GUARD_STATUS_SET.has(s),
);
if (_missingGuardEntries.length > 0) {
  throw new Error(
    `[status-taxonomy] TERMINAL_GUARD_STATUS_SET is missing entries for: ` +
      _missingGuardEntries.join(", "),
  );
}

/**
 * Runtime guard: PROTECTED_TERMINAL_STATUS_SET must be a subset of
 * TERMINAL_STATUSES (no phantom values).
 */
const _phantomProtected = Array.from(PROTECTED_TERMINAL_STATUS_SET).filter(
  (s) => !(TERMINAL_STATUSES as readonly string[]).includes(s),
);
if (_phantomProtected.length > 0) {
  throw new Error(
    `[status-taxonomy] PROTECTED_TERMINAL_STATUS_SET contains values not in TERMINAL_STATUSES: ` +
      _phantomProtected.join(", "),
  );
}
