// Task #1637 — Shared publication invariant check helper.
//
// Runs the deterministic terminal NULL query against the DB.
// Used by both the post-deploy audit script and the admin API
// endpoint so both paths execute identical SQL and status lists.
//
// Groups by (status, publication_state) as required by spec.
// Returns: { pass, violationCount, rows, since, queriedAt }
//
// Task #1661: Added all-time mode (since=null) for migration precheck
// and repair script. Passing null omits the created_at filter.

import { db } from "../db";
import { sql } from "drizzle-orm";

export interface PublicationInvariantViolationRow {
  status: string;
  publicationState: string | null;
  cnt: number;
}

export interface PublicationInvariantResult {
  pass: boolean;
  violationCount: number;
  rows: PublicationInvariantViolationRow[];
  since: string;
  queriedAt: string;
}

export const TERMINAL_STATUSES_FOR_INVARIANT_CHECK = [
  "completed",
  "completed_with_errors",
  "knowledge_gap",
  "failed",
  "hardlocked",
  "hardlocked_reviewable",
] as const;

// Stable key for a violation row used in pre/post diff operations.
export function violationRowKey(row: PublicationInvariantViolationRow): string {
  return `${row.status}|${row.publicationState ?? "NULL"}`;
}

// Core grouped-count check. Used by admin API endpoint and script for summary stats.
// since=null → all-time (no created_at filter); required for migration precheck (Task #1661).
export async function runPublicationInvariantCheck(
  since: Date | null,
): Promise<PublicationInvariantResult> {
  const queriedAt = new Date().toISOString();
  const sinceIso = since ? since.toISOString() : "all-time";

  const statusValues = TERMINAL_STATUSES_FOR_INVARIANT_CHECK as readonly string[];

  const result = await db.execute<{ status: string; publication_state: string | null; cnt: string }>(
    since
      ? sql`
          SELECT status, publication_state, COUNT(*) AS cnt
          FROM sessions
          WHERE created_at >= ${since}
            AND status IN (${sql.join(statusValues.map(s => sql`${s}`), sql`, `)})
            AND publication_state IS NULL
          GROUP BY status, publication_state
          ORDER BY cnt DESC
        `
      : sql`
          SELECT status, publication_state, COUNT(*) AS cnt
          FROM sessions
          WHERE status IN (${sql.join(statusValues.map(s => sql`${s}`), sql`, `)})
            AND publication_state IS NULL
          GROUP BY status, publication_state
          ORDER BY cnt DESC
        `
  );

  const rows: PublicationInvariantViolationRow[] = (result.rows ?? []).map((r: { status: string; publication_state: string | null; cnt: unknown }) => ({
    status: r.status,
    publicationState: r.publication_state ?? null,
    cnt: Number(r.cnt),
  }));

  const violationCount = rows.reduce((sum, r) => sum + r.cnt, 0);

  return {
    pass: violationCount === 0,
    violationCount,
    rows,
    since: sinceIso,
    queriedAt,
  };
}

// Returns the individual session IDs of violating sessions for identity-level diff.
// Used by the post-deploy audit script to detect new violations by session ID set
// comparison rather than aggregate count, preventing false negatives when violations
// are repaired and re-introduced at the same aggregate count.
// since=null → all-time (Task #1661).
export async function getViolatingSessionIds(since: Date | null): Promise<number[]> {
  const statusValues = TERMINAL_STATUSES_FOR_INVARIANT_CHECK as readonly string[];

  const result = await db.execute<{ id: number }>(
    since
      ? sql`
          SELECT id
          FROM sessions
          WHERE created_at >= ${since}
            AND status IN (${sql.join(statusValues.map(s => sql`${s}`), sql`, `)})
            AND publication_state IS NULL
          ORDER BY id
        `
      : sql`
          SELECT id
          FROM sessions
          WHERE status IN (${sql.join(statusValues.map(s => sql`${s}`), sql`, `)})
            AND publication_state IS NULL
          ORDER BY id
        `
  );

  return (result.rows ?? []).map((r: { id: number }) => Number(r.id));
}
