/**
 * Task #848 — finalization-rescue-watchdog worker integration test.
 *
 * Pins the worker behavior of `runFinalizationRescueTick` (registered in
 * server/routes.ts as the `finalization-rescue-watchdog` background worker).
 *
 * Single permanent path: the worker uses runCanonicalPublicationForSession
 * (canonical publication authority) for every rescue decision. The legacy
 * atomicFinalizeSession and V2-only paths have been permanently removed.
 *
 * Covered:
 *   1. Positive — a session stuck in `finalizing` with synthesizedOutput
 *      present and updatedAt older than the stale threshold is rescued:
 *      transitions to a terminal status and a
 *      `finalization_rescue_completed` audit row is written.
 *   2. Negative — a session in `finalizing` WITHOUT synthesizedOutput below
 *      the 30-min hard-stuck threshold is NOT rescued (skippedNoSynth).
 *   3. Negative — a session in `finalizing` whose updatedAt is newer than
 *      the threshold is NOT touched (worker waits for the rescue threshold).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq, inArray, and } from "drizzle-orm";
import { db } from "../../server/db";
import { sessions, auditLogs, protocols as protocolsTable } from "@shared/schema";
import { storage } from "../../server/storage";
import { runFinalizationRescueTick } from "../../server/lib/runtime/finalization-rescue";

const STALE_THRESHOLD_MS = 5 * 60 * 1000;
const SYNTH_TEXT =
  "Synthesized output for the finalization-rescue worker integration test. " +
  "This is long enough to satisfy any minimum-length guard the storage layer " +
  "enforces on the synthesized output column at finalization time.";
const BASELINE_TEXT =
  "Baseline standard output for task #848 — required so the finalization gate " +
  "does not treat the session as missing a baseline.";

describe("Task #848 — finalization-rescue worker", () => {
  let protocolId: number;
  const createdSessionIds: number[] = [];

  beforeAll(async () => {
    // --- Pre-run cleanup: delete ALL `finalizing` sessions older than 10 minutes
    // to prevent leaked rows from any previous test run from contaminating the
    // rescue tick. The protocol-name filter is insufficient when the protocol
    // row has already been deleted (leaving orphaned sessions in 'finalizing').
    // A 10-minute window eliminates all historical garbage while safely
    // excluding any in-flight finalizing work from concurrent test suites.
    await db.$client.query(`
      DELETE FROM audit_logs
      WHERE session_id IN (
        SELECT id FROM sessions
        WHERE status = 'finalizing'
        AND updated_at < NOW() - INTERVAL '10 minutes'
      )
    `).catch(() => {});
    await db.$client.query(`
      DELETE FROM sessions
      WHERE status = 'finalizing'
      AND updated_at < NOW() - INTERVAL '10 minutes'
    `).catch(() => {});

    const protocol = await storage.createProtocol({
      name: "Task848 Finalization Rescue Worker Protocol",
      version: "1.0",
      description: "fixture for finalization-rescue worker test",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  afterAll(async () => {
    // Clean up sessions created by this suite so leftover `finalizing` rows
    // do not pollute subsequent rescue-tick invocations in other tests.
    if (createdSessionIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.sessionId, createdSessionIds)).catch(() => {});
      await db.delete(sessions).where(inArray(sessions.id, createdSessionIds)).catch(() => {});
    }
  });

  /**
   * Seed a session directly into `finalizing` with a backdated `updatedAt`
   * so the worker considers it stale on the very first tick. We bypass
   * updateSessionStatus on purpose: the canonical state machine does not
   * accept arbitrary transitions, and the test must reproduce the row
   * shape that the in-process synthesizer leaves behind when it writes
   * synthesizedOutput but never crosses the finalization gate.
   */
  async function seedFinalizingSession(opts: {
    withSynth: boolean;
    backdateMs: number;
  }): Promise<number> {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    createdSessionIds.push(session.id);

    if (opts.withSynth) {
      await storage.updateSessionSynthesizedOutput(session.id, SYNTH_TEXT);
      await storage.updateSessionStandardOutput(session.id, BASELINE_TEXT);
      // Stamp synthesis metadata so runCanonicalPublicationForSession does not
      // treat this as a session requiring re-synthesis ("synthesis_required_but_not_scheduled").
      // A finalizing session with synthesizedOutput already present is post-synthesis;
      // the CPA must publish, not reschedule synthesis.
      await storage.updateSessionAdaptiveIntelligence(session.id, {
        synthesisStatus: "completed",
        synthesisMs: 4000,
        routeFamily: "qualitative-advisory",
        lockedRouteFamily: "qualitative-advisory",
        routeFamilyUnavailableReason: null,
        isDecisionSession: false,
        canonicalPublicationCompatibility: "legacy_or_resumed_session",
      });
    } else {
      // No-synth sessions: set minimal AI blob so the rescue tick can
      // inspect them without errors, even if they are ultimately skipped.
      await storage.updateSessionAdaptiveIntelligence(session.id, {
        routeFamily: "qualitative-advisory",
        lockedRouteFamily: "qualitative-advisory",
        routeFamilyUnavailableReason: null,
        isDecisionSession: false,
        canonicalPublicationCompatibility: "legacy_or_resumed_session",
      });
    }

    const backdatedUpdatedAt = new Date(Date.now() - opts.backdateMs);
    await db
      .update(sessions)
      .set({ status: "finalizing", updatedAt: backdatedUpdatedAt, hasUserInput: true })
      .where(eq(sessions.id, session.id));

    return session.id;
  }

  async function getRescueAuditRow(sessionId: number) {
    const rows = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.sessionId, sessionId));
    return rows.find((r) => r.action === "finalization_rescue_completed");
  }

  it("rescues a stale finalizing session that has synthesizedOutput", async () => {
    const sessionId = await seedFinalizingSession({
      withSynth: true,
      backdateMs: STALE_THRESHOLD_MS + 60_000,
    });

    const result = await runFinalizationRescueTick();
    expect(result.errors).toBe(0);
    expect(result.rescued).toBeGreaterThanOrEqual(1);

    const after = await storage.getSession(sessionId);
    expect(after).toBeTruthy();
    // CPA resolves to a terminal status. Accept any deliverable terminal state;
    // the exact status depends on the certification gate for this minimal session.
    const TERMINAL_STATUSES = ["completed", "completed_with_errors", "knowledge_gap", "failed", "withheld"];
    expect(TERMINAL_STATUSES).toContain(after!.status);

    const auditRow = await getRescueAuditRow(sessionId);
    expect(auditRow, "finalization_rescue_completed audit row must exist").toBeTruthy();
    const details = auditRow!.details as { source?: string; via?: string; ageMinutes?: number; recoveredAt?: string };
    expect(details.source).toBe("finalization-rescue-watchdog");
    expect(details.via).toBe("canonical_publication_authority");
    expect(typeof details.ageMinutes).toBe("number");
  });

  it("does NOT rescue a finalizing session without synthesizedOutput below hard-stuck threshold", async () => {
    const sessionId = await seedFinalizingSession({
      withSynth: false,
      backdateMs: STALE_THRESHOLD_MS + 60_000,
    });

    const result = await runFinalizationRescueTick();
    expect(result.errors).toBe(0);
    // Below the 30-min hard-stuck threshold, no-synth sessions are skipped.
    expect(result.skippedNoSynth).toBeGreaterThanOrEqual(1);

    const after = await storage.getSession(sessionId);
    expect(after).toBeTruthy();
    // The worker must leave this row in `finalizing` until the hard-stuck threshold
    // (30 min). The critical assertion: no finalization_rescue_completed audit row.
    expect(after!.status).toBe("finalizing");

    const auditRow = await getRescueAuditRow(sessionId);
    expect(auditRow, "no rescue audit row should exist for no-synth session below hard-stuck threshold").toBeUndefined();
  });

  it("does NOT rescue a finalizing session that is fresher than the stale threshold", async () => {
    const sessionId = await seedFinalizingSession({
      withSynth: true,
      backdateMs: 30_000, // well under 5 minutes
    });

    const result = await runFinalizationRescueTick();
    expect(result.errors).toBe(0);

    const after = await storage.getSession(sessionId);
    expect(after).toBeTruthy();
    expect(after!.status).toBe("finalizing");

    const auditRow = await getRescueAuditRow(sessionId);
    expect(auditRow, "fresh finalizing session must not be rescued").toBeUndefined();
  });

  it("respects an injected staleThresholdMs override (rescues when threshold is lowered)", async () => {
    // Seed a finalizing session that is fresh by default-threshold standards
    // but stale under an explicit override of 10ms.
    const sessionId = await seedFinalizingSession({
      withSynth: true,
      backdateMs: 1_000,
    });

    const result = await runFinalizationRescueTick({ staleThresholdMs: 10 });
    expect(result.errors).toBe(0);
    expect(result.rescued).toBeGreaterThanOrEqual(1);

    const after = await storage.getSession(sessionId);
    const TERMINAL_STATUSES = ["completed", "completed_with_errors", "knowledge_gap", "failed", "withheld"];
    expect(TERMINAL_STATUSES).toContain(after!.status);

    const auditRow = await getRescueAuditRow(sessionId);
    expect(auditRow).toBeTruthy();
    const details = auditRow!.details as { via?: string };
    expect(details.via).toBe("canonical_publication_authority");
  });
});
