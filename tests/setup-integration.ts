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
// Deletes rows from all tables referencing sessions (NO ACTION FKs — cascade
// never made it into the migrations despite being declared in the Drizzle schema).
// Runs in a single transaction; throws on any error so contamination cannot
// accumulate silently.
async function _deleteSessionIdsWithDeps(ids: number[]): Promise<void> {
  if (ids.length === 0) return;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Discover non-cascade FK tables at runtime (schema-evolution safe).
    const { rows: nonCascade } = await client.query<{
      table_name: string;
      column_name: string;
    }>(`
      SELECT DISTINCT kcu.table_name, kcu.column_name
      FROM information_schema.table_constraints   tc
      JOIN information_schema.key_column_usage     kcu
        ON  tc.constraint_name  = kcu.constraint_name
        AND tc.table_schema     = kcu.table_schema
      JOIN information_schema.referential_constraints rc
        ON  tc.constraint_name  = rc.constraint_name
      JOIN information_schema.constraint_column_usage ccu
        ON  rc.unique_constraint_name = ccu.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND ccu.table_name     = 'sessions'
        AND tc.table_schema    = 'public'
        AND rc.delete_rule    != 'CASCADE'
    `);

    for (const { table_name, column_name } of nonCascade) {
      await client.query(
        `DELETE FROM "${table_name}" WHERE "${column_name}" = ANY($1::int[])`,
        [ids],
      );
    }

    await client.query(
      "DELETE FROM sessions WHERE id = ANY($1::int[])",
      [ids],
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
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
// test writes begin.  This is the key mechanism that makes the cleanup strategy
// crash-safe: even if afterAll never ran in a previous invocation, the next
// beforeAll will purge the orphaned rows.
async function _cleanupOrphanedTestArtifacts(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Find all sessions matching known test-artifact signatures.
    const { rows: orphaned } = await client.query<{ id: number }>(`
      SELECT id FROM sessions
      WHERE
        standard_output  LIKE 'Standard AI baseline%'
        OR failure_reason LIKE 'idempotency test seed:%'
    `);
    const ids = orphaned.map(r => r.id);

    if (ids.length === 0) {
      await client.query("ROLLBACK");
      client.release();
      return;
    }

    // Discover non-cascade FK tables at runtime.
    const { rows: nonCascade } = await client.query<{
      table_name: string;
      column_name: string;
    }>(`
      SELECT DISTINCT kcu.table_name, kcu.column_name
      FROM information_schema.table_constraints   tc
      JOIN information_schema.key_column_usage     kcu
        ON  tc.constraint_name  = kcu.constraint_name
        AND tc.table_schema     = kcu.table_schema
      JOIN information_schema.referential_constraints rc
        ON  tc.constraint_name  = rc.constraint_name
      JOIN information_schema.constraint_column_usage ccu
        ON  rc.unique_constraint_name = ccu.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND ccu.table_name     = 'sessions'
        AND tc.table_schema    = 'public'
        AND rc.delete_rule    != 'CASCADE'
    `);

    for (const { table_name, column_name } of nonCascade) {
      await client.query(
        `DELETE FROM "${table_name}" WHERE "${column_name}" = ANY($1::int[])`,
        [ids],
      );
    }

    await client.query(
      "DELETE FROM sessions WHERE id = ANY($1::int[])",
      [ids],
    );

    await client.query("COMMIT");
    console.log(
      `[test-cleanup] Crash-recovery: removed ${ids.length} orphaned test-artifact ` +
        `session(s) before run start.`,
    );
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
    // Non-fatal: crash-recovery is best-effort.  The run-start safety guard below
    // will still catch a dirty DB via the analytics filter.  Log clearly so an
    // operator can investigate.
    console.error(
      `[test-cleanup] Crash-recovery cleanup failed (non-fatal) — orphaned rows may ` +
        `remain from a previous crashed run. Cause: ` +
        `${err instanceof Error ? err.message : String(err)}`,
    );
    return;
  }
  client.release();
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
