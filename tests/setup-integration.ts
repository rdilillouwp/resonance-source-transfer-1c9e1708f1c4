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

// Patch storage.createSession — runs before any test file, so the patched
// version is the one every test file receives via the shared module cache.
const _origCreateSession = storage.createSession.bind(storage);
(storage as any).createSession = async function (
  ...args: Parameters<typeof storage.createSession>
): ReturnType<typeof storage.createSession> {
  const session = await _origCreateSession(...args);
  _testSessionIds.add(session.id);
  return session;
};

// Patch storage.createProtocol so fixture protocols are cleaned up too.
const _origCreateProtocol = storage.createProtocol.bind(storage);
(storage as any).createProtocol = async function (
  ...args: Parameters<typeof storage.createProtocol>
): ReturnType<typeof storage.createProtocol> {
  const protocol = await _origCreateProtocol(...args);
  _testProtocolIds.add(protocol.id);
  return protocol;
};

// ─── Cleanup helper ──────────────────────────────────────────────────────────
// Deletes all registered test sessions.  Uses information_schema to
// dynamically discover every FK table that references sessions WITHOUT an
// ON DELETE CASCADE rule, deletes from those tables first, then deletes the
// session rows (which cascades audit_logs, phase_executions, synthesis_attempts,
// and every other cascade-linked table automatically).
async function _deleteRegisteredSessions(ids: number[]): Promise<void> {
  if (ids.length === 0) return;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Discover non-cascade FK tables referencing sessions at runtime.
    // This stays correct as the schema evolves.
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

    // Delete sessions — ON DELETE CASCADE handles the rest.
    await client.query(
      "DELETE FROM sessions WHERE id = ANY($1::int[])",
      [ids],
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    console.warn(
      `[test-cleanup] Failed to delete ${ids.length} test sessions:`,
      err,
    );
  } finally {
    client.release();
  }
}

async function _deleteRegisteredProtocols(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const client = await pool.connect();
  try {
    // Sessions referencing these protocols must be gone before deleting protocols.
    await client.query(
      "DELETE FROM protocols WHERE id = ANY($1::int[])",
      [ids],
    );
  } catch (err) {
    // Non-fatal — a dangling protocol row does not affect analytics.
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
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "SAFETY: Refusing to run tests in production environment. " +
        "Set NODE_ENV to 'development' or 'test'."
    );
  }

  const dbUrl = process.env.DATABASE_URL || "";
  if (dbUrl.includes("production") || dbUrl.includes("prod")) {
    throw new Error(
      "SAFETY: Refusing to run tests against a production database. " +
        "Set DATABASE_URL to a development/test database."
    );
  }

  const db = drizzle(pool);
  const migrationsFolder = path.resolve(process.cwd(), "migrations");
  await migrate(db, { migrationsFolder });
});

afterAll(async () => {
  const sessionIds = Array.from(_testSessionIds);
  const protocolIds = Array.from(_testProtocolIds);

  await _deleteRegisteredSessions(sessionIds);
  await _deleteRegisteredProtocols(protocolIds);

  _testSessionIds.clear();
  _testProtocolIds.clear();

  await pool.end();
});
