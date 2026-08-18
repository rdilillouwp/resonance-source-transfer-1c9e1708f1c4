import { afterAll, beforeAll } from "vitest";
import { pool } from "../server/db";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "path";
import { storage } from "../server/storage";

// ─── Global test-data registry ───────────────────────────────────────────────
// Tracks every session and protocol ID created during the integration test run.
// afterAll deletes all of them so test data never accumulates in the shared DB.

const _testSessionIds: Set<number> = new Set();
const _testProtocolIds: Set<number> = new Set();

// ── Patch storage.createSession ──────────────────────────────────────────────
// Runs before any test file (setupFiles runs first), so the patched version is
// the one every test file receives via the shared module cache
// (vitest pool:forks + singleFork:true → all test files share one process).
const _origCreateSession = storage.createSession.bind(storage);
(storage as any).createSession = async function (
  ...args: Parameters<typeof storage.createSession>
): ReturnType<typeof storage.createSession> {
  const session = await _origCreateSession(...args);
  _testSessionIds.add(session.id);
  return session;
};

// ── Patch storage.createSessionWithAuditLogs ─────────────────────────────────
// Integration tests that drive the HTTP stack (supertest → /v1/parses) create
// sessions via this method instead of createSession.  Must also be tracked.
const _origCreateSessionWithAuditLogs =
  storage.createSessionWithAuditLogs.bind(storage);
(storage as any).createSessionWithAuditLogs = async function (
  ...args: Parameters<typeof storage.createSessionWithAuditLogs>
): ReturnType<typeof storage.createSessionWithAuditLogs> {
  const session = await _origCreateSessionWithAuditLogs(...args);
  _testSessionIds.add(session.id);
  return session;
};

// ── Patch storage.createProtocol ─────────────────────────────────────────────
// Fixture protocols are cleaned up too.
const _origCreateProtocol = storage.createProtocol.bind(storage);
(storage as any).createProtocol = async function (
  ...args: Parameters<typeof storage.createProtocol>
): ReturnType<typeof storage.createProtocol> {
  const protocol = await _origCreateProtocol(...args);
  _testProtocolIds.add(protocol.id);
  return protocol;
};

// ─── FK-aware deletion helper ─────────────────────────────────────────────────
// Deletes rows from all tables referencing sessions. Uses two strategies:
//   1. Tables with a direct session_id column: fast indexed delete.
//   2. Indirect FK chains (billing_events → parse_runs, etc.): targeted sub-deletes.
// Runs each table delete as a separate statement (no mega-transaction) so that
// slow tables do not roll back fast ones on error/timeout.
async function _deleteSessionIdsWithDeps(ids: number[]): Promise<void> {
  if (ids.length === 0) return;

  const client = await pool.connect();
  try {
    // ── Step 1: Indirect FK chains — must run BEFORE the session-direct tables
    // because these depend on parse_runs / evidence_objects which themselves
    // depend on sessions.
    await client.query("SET statement_timeout = '120s'");

    // billing_events → parse_runs → sessions
    await client.query(
      `DELETE FROM billing_events WHERE parse_run_id IN (
         SELECT id FROM parse_runs WHERE session_id = ANY($1::int[])
       )`,
      [ids],
    ).catch((e: unknown) => console.warn("[test-cleanup] billing_events skip:", (e as Error).message));

    // parse_phase_events → parse_runs → sessions
    await client.query(
      `DELETE FROM parse_phase_events WHERE parse_run_id IN (
         SELECT id FROM parse_runs WHERE session_id = ANY($1::int[])
       )`,
      [ids],
    ).catch((e: unknown) => console.warn("[test-cleanup] parse_phase_events skip:", (e as Error).message));

    // 0104: credits_ledger now has a validated FK to parse_runs and
    // billing_events references the exact reservation row. Billing events were
    // deleted above; remove all reservation/reversal rows before parse_runs.
    await client.query(
      `DELETE FROM credits_ledger WHERE parse_run_id IN (
         SELECT id FROM parse_runs WHERE session_id = ANY($1::int[])
       )`,
      [ids],
    ).catch((e: unknown) => console.warn("[test-cleanup] credits_ledger skip:", (e as Error).message));

    // cross_run_patterns references sessions through first/latest_seen_run_id.
    await client.query(
      `DELETE FROM cross_run_patterns
       WHERE first_seen_run_id = ANY($1::int[])
          OR latest_seen_run_id = ANY($1::int[])`,
      [ids],
    ).catch((e: unknown) => console.warn("[test-cleanup] cross_run_patterns skip:", (e as Error).message));

    await client.query(
      "DELETE FROM parse_runs WHERE session_id = ANY($1::int[])",
      [ids],
    ).catch((e: unknown) => console.warn("[test-cleanup] parse_runs skip:", (e as Error).message));

    // credibility_scores, ecpe_pattern_memory, reasoning_weights
    //   → claim_objects → evidence_objects → sessions
    await client.query(
      `DELETE FROM credibility_scores WHERE claim_id IN (
         SELECT co.id FROM claim_objects co
         JOIN evidence_objects eo ON eo.id = co.evidence_id
         WHERE eo.session_id = ANY($1::int[])
       )`,
      [ids],
    ).catch((e: unknown) => console.warn("[test-cleanup] credibility_scores skip:", (e as Error).message));

    await client.query(
      `DELETE FROM ecpe_pattern_memory WHERE claim_id IN (
         SELECT co.id FROM claim_objects co
         JOIN evidence_objects eo ON eo.id = co.evidence_id
         WHERE eo.session_id = ANY($1::int[])
       )`,
      [ids],
    ).catch((e: unknown) => console.warn("[test-cleanup] ecpe_pattern_memory skip:", (e as Error).message));

    await client.query(
      `DELETE FROM reasoning_weights WHERE claim_id IN (
         SELECT co.id FROM claim_objects co
         JOIN evidence_objects eo ON eo.id = co.evidence_id
         WHERE eo.session_id = ANY($1::int[])
       )`,
      [ids],
    ).catch((e: unknown) => console.warn("[test-cleanup] reasoning_weights skip:", (e as Error).message));

    // claim_objects → evidence_objects → sessions
    await client.query(
      `DELETE FROM claim_objects WHERE evidence_id IN (
         SELECT id FROM evidence_objects WHERE session_id = ANY($1::int[])
       )`,
      [ids],
    ).catch((e: unknown) => console.warn("[test-cleanup] claim_objects skip:", (e as Error).message));

    // audit_logs → phase_executions → sessions: delete by phase_execution_id
    await client.query(
      `DELETE FROM audit_logs WHERE phase_execution_id IN (
         SELECT id FROM phase_executions WHERE session_id = ANY($1::int[])
       )`,
      [ids],
    ).catch((e: unknown) => console.warn("[test-cleanup] audit_logs(phase_execution_id) skip:", (e as Error).message));

    // hardening_memory_entries.last_seen_session_id → sessions (no session_id column)
    await client.query(
      `DELETE FROM hardening_memory_entries WHERE last_seen_session_id = ANY($1::int[])`,
      [ids],
    ).catch((e: unknown) => console.warn("[test-cleanup] hardening_memory_entries skip:", (e as Error).message));

    // ── Step 2: Tables with a direct session_id column — fast indexed deletes.
    // Order: leaf tables first so FKs between them don't block.
    const directSessionIdTables = [
      // Evidence chain (leaf → root): conflicts/quarantine before claims
      "evidence_quarantine",
      "evidence_conflicts",
      "credibility_dimension_scores",
      "claim_weight_adjustments",
      "evidence_claims",
      "evidence_decision_outcomes",
      "evidence_items",
      "evidence_objects",
      // Phase chain
      "audit_logs",          // any remaining (by session_id)
      "phase_executions",
      // All other direct-session_id tables
      "adaptive_memory_entries",  // source_session_id — handled separately below
      "auto_benchmark_cases",
      "behavioral_events",
      "behavioral_resonance_scores",
      "benchmark_cases",
      "broad_term_definitions",
      "decision_certificates",
      "decision_proof_objects",
      "enterprise_audit_entries",
      "executive_summaries",
      "feedback",
      "generated_assets",
      "goal_validation_results",
      "nda_acceptance_events",
      "outcome_feedback",
      "output_bundles",
      "pattern_evolution_log",
      "research_citations",
      "run_hardening_logs",
      "runtime_attribution_records",
      "session_guidance",
      "session_replay",
      "session_snapshot_corrections",
      "source_documents",
      "symbol_extractions",
      "synthesis_attempts",
      "user_reports",
      "validation_artifacts",
    ];

    for (const tbl of directSessionIdTables) {
      const col = tbl === "adaptive_memory_entries" ? "source_session_id" : "session_id";
      await client.query(
        `DELETE FROM "${tbl}" WHERE "${col}" = ANY($1::int[])`,
        [ids],
      ).catch((e: unknown) => console.warn(`[test-cleanup] ${tbl} skip:`, (e as Error).message));
    }

    // 0104: release test-only public-run debit FK bindings before deleting
    // tracked sessions. Production purge never does this; it fails closed on
    // any financial receipt.
    await pool.query(
      `WITH claims AS (
         SELECT DISTINCT public_run_claim_id AS claim_id
         FROM sessions
         WHERE id = ANY($1::int[]) AND public_run_claim_id IS NOT NULL
       ), released AS (
         UPDATE sessions SET public_run_claim_id = NULL
         WHERE id = ANY($1::int[])
       )
       DELETE FROM public_run_debits d
       USING claims c
       WHERE d.claim_id = c.claim_id
         AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.public_run_claim_id = d.claim_id)`,
      [ids],
    ).catch((e: unknown) => console.warn("[test-cleanup] public_run_debits skip:", (e as Error).message));

    // ── Step 3: Delete the sessions themselves
    await client.query(
      "DELETE FROM sessions WHERE id = ANY($1::int[])",
      [ids],
    );

  } catch (err) {
    client.release();
    // Hard-fail: silent failures cause ongoing contamination.
    throw new Error(
      `[test-cleanup] Failed to delete ${ids.length} test sessions. ` +
        `DB may be contaminated. Fix this error before proceeding. ` +
        `Cause: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  client.release();
}

// ─── Registered-ID cleanup ───────────────────────────────────────────────────
// Deletes all sessions whose IDs were tracked during THIS run (afterAll path).
async function _deleteRegisteredSessions(ids: number[]): Promise<void> {
  return _deleteSessionIdsWithDeps(ids);
}

// ─── Crash-recovery cleanup ───────────────────────────────────────────────────
// Deletes sessions that match KNOWN test-artifact patterns regardless of whether
// their IDs were registered in _testSessionIds.  Called at the START of beforeAll
// so that rows left behind by a previously-crashed run are removed before new
// test writes begin.
//
// SCOPE: Only the most recent test run's orphans (sessions from the last 2 hours)
// to avoid spending the full hookTimeout budget cleaning up months of accumulated
// orphans from many previous crashed runs.
async function _cleanupOrphanedTestArtifacts(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("SET statement_timeout = '120s'");

    // Find sessions matching test-artifact signatures from the LAST 2 HOURS only.
    // This bounds the cleanup to a manageable set, avoiding the case where
    // 84 sessions × 38 FK tables × thousands of rows causes the hook to time out.
    const { rows: orphaned } = await client.query<{ id: number }>(`
      SELECT DISTINCT s.id FROM sessions s
      WHERE s.created_at > NOW() - INTERVAL '2 hours'
        AND s.status != 'in_progress'
        AND (
          s.standard_output  LIKE 'Standard AI baseline%'
          OR s.failure_reason LIKE 'idempotency test seed:%'
        )
      UNION
      SELECT DISTINCT pr.session_id FROM parse_runs pr
      JOIN api_keys ak ON ak.id = pr.api_key_id
      JOIN sessions s2 ON s2.id = pr.session_id
      WHERE ak.key_prefix LIKE 'rk_test_%'
        AND pr.session_id IS NOT NULL
        AND pr.created_at > NOW() - INTERVAL '2 hours'
        AND s2.status != 'in_progress'
    `);
    const ids = orphaned.map(r => r.id);

    if (ids.length === 0) {
      console.log("[test-cleanup] Crash-recovery: no recent orphaned test sessions found.");
      client.release();
      return;
    }

    console.log(`[test-cleanup] Crash-recovery: found ${ids.length} orphaned session(s) from the last 2h — cleaning up.`);
  } catch (err) {
    console.error(
      `[test-cleanup] Crash-recovery detection failed (non-fatal): ` +
        `${err instanceof Error ? err.message : String(err)}`,
    );
    client.release();
    return;
  }

  // Re-run detection to get IDs (client reuse after try/catch needs care)
  client.release();

  // Rerun within _deleteSessionIdsWithDeps for proper cleanup
  const client2 = await pool.connect();
  let ids2: number[] = [];
  try {
    await client2.query("SET statement_timeout = '120s'");
    const { rows } = await client2.query<{ id: number }>(`
      SELECT DISTINCT s.id FROM sessions s
      WHERE s.created_at > NOW() - INTERVAL '2 hours'
        AND s.status != 'in_progress'
        AND (
          s.standard_output  LIKE 'Standard AI baseline%'
          OR s.failure_reason LIKE 'idempotency test seed:%'
        )
      UNION
      SELECT DISTINCT pr.session_id FROM parse_runs pr
      JOIN api_keys ak ON ak.id = pr.api_key_id
      JOIN sessions s2 ON s2.id = pr.session_id
      WHERE ak.key_prefix LIKE 'rk_test_%'
        AND pr.session_id IS NOT NULL
        AND pr.created_at > NOW() - INTERVAL '2 hours'
        AND s2.status != 'in_progress'
    `);
    ids2 = rows.map(r => r.id);
  } catch (e) {
    console.error("[test-cleanup] Crash-recovery ID query failed:", e);
    client2.release();
    return;
  }
  client2.release();

  if (ids2.length === 0) return;

  try {
    await _deleteSessionIdsWithDeps(ids2);
    console.log(`[test-cleanup] Crash-recovery: removed ${ids2.length} orphaned test-artifact session(s).`);
  } catch (err) {
    console.error(
      `[test-cleanup] Crash-recovery cleanup failed (non-fatal) — orphaned rows may ` +
        `remain from a previous crashed run. Cause: ` +
        `${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function _deleteRegisteredProtocols(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const client = await pool.connect();
  try {
    await client.query(
      "DELETE FROM protocols WHERE id = ANY($1::int[])",
      [ids],
    );
  } catch (err) {
    // Non-fatal: dangling protocol rows do not appear in analytics.
    console.warn(
      `[test-cleanup] Could not delete ${ids.length} test protocols (non-fatal):`,
      err,
    );
  } finally {
    client.release();
  }
}

// ─── Vitest hooks ────────────────────────────────────────────────────────────

beforeAll(async () => {
  // Hard isolation guard: integration tests MUST run under NODE_ENV=test.
  // vitest.integration.config.ts sets env.NODE_ENV="test" unconditionally, AND
  // the integration-1627 workflow command explicitly prepends NODE_ENV=test, so
  // any bypass of the Vitest runner (direct node execution, misconfigured workflow,
  // or production environment) is caught here and the suite is aborted before
  // any DB writes occur.
  if (process.env.NODE_ENV !== "test") {
    throw new Error(
      `[test-isolation] Integration tests refused: NODE_ENV is '${process.env.NODE_ENV}' ` +
        `but must be 'test'. Run via: npx vitest run --config vitest.integration.config.ts`
    );
  }

  const dbUrl = process.env.DATABASE_URL || "";
  if (dbUrl.includes("production") || dbUrl.includes("prod")) {
    throw new Error(
      "SAFETY: Refusing to run tests against a production database. " +
        "Set DATABASE_URL to a development/test database."
    );
  }

  // Crash-recovery: delete any pattern-matched test artifacts left by a previously
  // crashed run BEFORE migrating or creating new rows.  This is what makes the
  // cleanup strategy crash-safe: the DB is always clean at run-start even if
  // afterAll never executed in the previous invocation.
  await _cleanupOrphanedTestArtifacts();

  const db = drizzle(pool);
  const migrationsFolder = path.resolve(process.cwd(), "migrations");
  await migrate(db, { migrationsFolder });
});

afterAll(async () => {
  const sessionIds = Array.from(_testSessionIds);
  const protocolIds = Array.from(_testProtocolIds);

  // Primary cleanup: delete all sessions tracked by ID during this run.
  // Hard-fail on error — contamination must not be silently tolerated.
  await _deleteRegisteredSessions(sessionIds);
  await _deleteRegisteredProtocols(protocolIds);

  // Belt-and-suspenders: also run pattern-based cleanup in case any session
  // slipped through the ID-tracking patches (e.g., a new creation path added
  // after this file was last updated).
  await _cleanupOrphanedTestArtifacts();

  _testSessionIds.clear();
  _testProtocolIds.clear();

  await pool.end();
});
