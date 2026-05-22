// Task #1637 — Shared publication invariant check helper.
//
// Runs the deterministic terminal NULL query against the DB.
// Used by both the post-deploy audit script and the admin API
// endpoint so both paths execute identical SQL and status lists.
//
// Groups by (status, publication_state) as required by spec.
// Returns: { pass, violationCount, rows, since, queriedAt }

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
export async function runPublicationInvariantCheck(
  since: Date,
): Promise<PublicationInvariantResult> {
  const queriedAt = new Date().toISOString();
  const sinceIso = since.toISOString();

  const statusList = TERMINAL_STATUSES_FOR_INVARIANT_CHECK.map(s => `'${s}'`).join(", ");

  const result = await db.execute<{ status: string; publication_state: string | null; cnt: string }>(
    sql.raw(`
      SELECT status, publication_state, COUNT(*) AS cnt
      FROM sessions
      WHERE created_at >= '${sinceIso}'
        AND status IN (${statusList})
        AND publication_state IS NULL
      GROUP BY status, publication_state
      ORDER BY cnt DESC
    `)
  );

  const rows: PublicationInvariantViolationRow[] = (result.rows ?? []).map(r => ({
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
export async function getViolatingSessionIds(since: Date): Promise<number[]> {
  const sinceIso = since.toISOString();
  const statusList = TERMINAL_STATUSES_FOR_INVARIANT_CHECK.map(s => `'${s}'`).join(", ");

  const result = await db.execute<{ id: number }>(
    sql.raw(`
      SELECT id
      FROM sessions
      WHERE created_at >= '${sinceIso}'
        AND status IN (${statusList})
        AND publication_state IS NULL
      ORDER BY id
    `)
  );

  return (result.rows ?? []).map(r => Number(r.id));
}
