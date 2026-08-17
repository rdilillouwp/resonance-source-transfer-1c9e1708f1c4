// ═══════════════════════════════════════════════════════════════════════════
// WATCHDOG CLOSURE END-TO-END — Task #1675
//
// Engineers a controlled stuck session via storage.createSession() + a raw
// DB timestamp backdate, then verifies the full cleanupStaleSessions() path:
//
//   1. Session transitions from in_progress → failed
//   2. publication_state is non-NULL (= "failed") — Task #1631 fix active
//   3. audit_logs contains a WATCHDOG_CANONICAL_FAILURE_CLOSURE row with
//      source='cleanupStaleSessions' — observable trail for incident forensics
//
// This is the first test to actually exercise the watchdog path against a real
// PostgreSQL row; prior tests (INV-10 in watchdog-publication-closure-1630.test.ts)
// were static source-text assertions only.
//
// NULL route_profile note: cleanupStaleSessions uses the raw SQL predicate
// `route_profile NOT IN ('test_mode', 'sequential_test')`. In SQL, NULL NOT IN (...)
// evaluates to NULL (falsy), so sessions with a null route_profile are silently
// excluded from the user-session sweep. Fixture sessions must use an explicit
// non-excluded route_profile value. This is tracked as follow-up task #1682.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, beforeAll } from "vitest";
import { eq, and, desc } from "drizzle-orm";
import { db } from "../../server/db";
import { sessions, auditLogs } from "@shared/schema";
import { storage } from "../../server/storage";

// ─── Shared fixture ───────────────────────────────────────────────────────

let protocolId: number;

beforeAll(async () => {
  const protocol = await storage.createProtocol({
    name: "Task1675 Watchdog E2E Protocol",
    version: "1.0",
    description: "Fixture for watchdog-closure-e2e-1675 tests",
    definition: { phases: [{ id: "phase_1", name: "p1" }] },
  });
  protocolId = protocol.id;
});

// ─── Helper: seedStuckSession ─────────────────────────────────────────────
// Creates an in_progress session that looks genuinely stuck:
//   - Uses storage.createSession() then backdates activity timestamps via raw DB
//   - route_profile set to 'qualitative-advisory' (must be non-null and non-excluded
//     because SQL NULL NOT IN (...) = NULL which is falsy — see module comment)
//   - hasUserInput = true (bypass ghost-session watchdog)
//   - Not registered in session-tracker (no provider call has been made)
//
// cleanupStaleSessions query: status='in_progress' AND route_profile NOT IN
// ('test_mode','sequential_test') AND COALESCE(last_phase_completed_at, created_at)
// < progressCutoff (15 min ago). We backdate 16 min to be safely over the threshold.

async function seedStuckSession(staleMinutesAgo = 16): Promise<number> {
  const session = await storage.createSession({
    protocolId,
    provider: "openai",
    status: "in_progress",
  });
  const id = session.id;

  const staleTimestamp = new Date(Date.now() - staleMinutesAgo * 60 * 1000);

  await db
    .update(sessions)
    .set({
      hasUserInput: true,
      routeProfile: "qualitative-advisory",
      lastPhaseCompletedAt: staleTimestamp,
      createdAt: staleTimestamp,
    })
    .where(eq(sessions.id, id));

  return id;
}

// ─── Helper: getSessionRow ────────────────────────────────────────────────

async function getSessionRow(sessionId: number) {
  const [row] = await db
    .select({
      status: sessions.status,
      publicationState: sessions.publicationState,
      failureReason: sessions.failureReason,
    })
    .from(sessions)
    .where(eq(sessions.id, sessionId));
  return row ?? null;
}

// ─── Helper: getWatchdogAuditLog ─────────────────────────────────────────
// Polls for the WATCHDOG_CANONICAL_FAILURE_CLOSURE audit log row.
// The audit call in cleanupStaleSessions is fire-and-forget (.catch(() => {})),
// so it may not be written by the time cleanupStaleSessions() resolves. We
// wait up to 2 000 ms polling every 100 ms.

async function getWatchdogAuditLog(
  sessionId: number,
  timeoutMs = 2000,
): Promise<{ action: string; details: unknown } | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await db
      .select({ action: auditLogs.action, details: auditLogs.details })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.sessionId, sessionId),
          eq(auditLogs.action, "WATCHDOG_CANONICAL_FAILURE_CLOSURE"),
        ),
      )
      .orderBy(desc(auditLogs.id))
      .limit(1);

    if (row) return row;
    await new Promise(r => setTimeout(r, 100));
  }
  return null;
}

// ═══════════════════════════════════════════════════════════════════════════
// SCENARIO A — Basic watchdog closure
// A single session with no phase activity, backdated 16 min.
// Asserts the three invariants from the task spec.
// ═══════════════════════════════════════════════════════════════════════════

describe("Scenario A — Basic stuck session: watchdog fires and closes canonically", () => {
  it(
    "cleanupStaleSessions transitions the session to status=failed",
    async () => {
      const sessionId = await seedStuckSession(16);

      const cleaned = await storage.cleanupStaleSessions();

      expect(
        cleaned,
        "cleanupStaleSessions must report ≥ 1 cleaned session",
      ).toBeGreaterThanOrEqual(1);

      const row = await getSessionRow(sessionId);
      expect(row, "session row must exist after cleanup").not.toBeNull();
      expect(
        row!.status,
        "session status must be 'failed' after watchdog cleanup",
      ).toBe("failed");
    },
    30_000,
  );

  it(
    "publication_state is non-NULL (= 'failed') after watchdog closure — Task #1631 fix active",
    async () => {
      const sessionId = await seedStuckSession(16);

      await storage.cleanupStaleSessions();

      const row = await getSessionRow(sessionId);
      expect(
        row!.publicationState,
        "publication_state must not be null — Task #1631 COALESCE guard must be active",
      ).not.toBeNull();
      expect(
        row!.publicationState,
        "publication_state must equal 'failed' for a watchdog-closed session",
      ).toBe("failed");
    },
    30_000,
  );

  it(
    "WATCHDOG_CANONICAL_FAILURE_CLOSURE audit log is written with source='cleanupStaleSessions'",
    async () => {
      const sessionId = await seedStuckSession(16);

      await storage.cleanupStaleSessions();

      // The audit call is fire-and-forget; poll up to 2 000 ms.
      const auditRow = await getWatchdogAuditLog(sessionId, 2000);

      expect(
        auditRow,
        "WATCHDOG_CANONICAL_FAILURE_CLOSURE audit row must appear in audit_logs",
      ).not.toBeNull();

      const details = auditRow!.details as Record<string, unknown>;
      expect(
        details,
        "audit row details must be a non-null object",
      ).not.toBeNull();

      expect(
        details.source,
        "audit details.source must equal 'cleanupStaleSessions'",
      ).toBe("cleanupStaleSessions");

      expect(
        details.reason,
        "audit details.reason must equal 'WATCHDOG_STUCK_SESSION'",
      ).toBe("WATCHDOG_STUCK_SESSION");

      expect(
        "priorPublicationState" in details,
        "audit details must include priorPublicationState field",
      ).toBe(true);
    },
    30_000,
  );
});

// ═══════════════════════════════════════════════════════════════════════════
// SCENARIO B — Already-terminal session is NOT re-closed
// A session already at status='completed' (non-null publication_state)
// must be skipped by cleanupStaleSessions regardless of its timestamps.
// This guards the COALESCE preservation path (Task #1631).
// ═══════════════════════════════════════════════════════════════════════════

describe("Scenario B — Already-terminal session is skipped by cleanupStaleSessions", () => {
  it(
    "a completed session with old timestamps is not re-failed by cleanupStaleSessions",
    async () => {
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
      });
      const id = session.id;

      const staleTimestamp = new Date(Date.now() - 20 * 60 * 1000);
      await db
        .update(sessions)
        .set({
          status: "completed",
          publicationState: "certified",
          hasUserInput: true,
          routeProfile: "qualitative-advisory",
          lastPhaseCompletedAt: staleTimestamp,
          createdAt: staleTimestamp,
        })
        .where(eq(sessions.id, id));

      await storage.cleanupStaleSessions();

      const row = await getSessionRow(id);
      expect(
        row!.status,
        "completed session must remain 'completed' — cleanupStaleSessions must filter on status=in_progress",
      ).toBe("completed");
      expect(
        row!.publicationState,
        "publication_state must remain 'certified' — must not be overwritten by watchdog",
      ).toBe("certified");
    },
    30_000,
  );
});

// ═══════════════════════════════════════════════════════════════════════════
// SCENARIO C — test_mode session is excluded from user-session cleanup
// A test_mode session older than 15 min but younger than 30 min must NOT
// be cleaned up by the user-session rule (Rule 1a) — it is governed by
// Rule 1c (30-min cutoff) instead.
// ═══════════════════════════════════════════════════════════════════════════

describe("Scenario C — test_mode sessions use their own 30-min cutoff, not the 15-min user rule", () => {
  it(
    "a test_mode session 16 min old (under the 30-min test cutoff) must not be cleaned by cleanupStaleSessions",
    async () => {
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
      });
      const id = session.id;

      const staleTimestamp = new Date(Date.now() - 16 * 60 * 1000);
      await db
        .update(sessions)
        .set({
          hasUserInput: true,
          routeProfile: "test_mode",
          lastPhaseCompletedAt: staleTimestamp,
          createdAt: staleTimestamp,
        })
        .where(eq(sessions.id, id));

      await storage.cleanupStaleSessions();

      const row = await getSessionRow(id);
      expect(
        row!.status,
        "test_mode session at 16 min must still be in_progress (30-min cutoff not reached)",
      ).toBe("in_progress");
    },
    30_000,
  );
});
