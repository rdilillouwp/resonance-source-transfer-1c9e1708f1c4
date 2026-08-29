/**
 * Task #2319 — Fix fake-success on rejected terminal write.
 *
 * server/storage.ts:updateSessionStatus() has a production-only refusal
 * branch: when a caller passes a terminal status without going through the
 * canonical V2 terminal writer (and without adminOverride), the write to the
 * DB is refused. Previously this branch returned a fabricated
 * `{ id, status } as any` object — shaped exactly like a successful write to
 * the rejected target status — even though nothing was persisted. Any caller
 * that trusted the returned session object would believe the session reached
 * a status it never actually reached.
 *
 * The fix lives in `DatabaseStorage.handleRejectedTerminalWrite()`, which is
 * called by the production branch of the guard in updateSessionStatus(). This
 * test calls that method directly (it is a private implementation detail,
 * not part of the public IStorage contract) against the real, DB-connected
 * `storage` singleton to confirm:
 *   1. The returned session reflects the REAL current row (unchanged status),
 *      not the rejected target status.
 *   2. A durable, queryable `terminal_write_rejected` audit log row is
 *      created for the rejection.
 *
 * Note: the guard's V2-flag detection in updateSessionStatus() itself relies
 * on a lazy `require()` of a relative TS module path, which does not resolve
 * under the test runner's module loader (it works fine under tsx/production).
 * That is a pre-existing, out-of-scope testability gap in the guard's flag
 * detection (Task #1610), not in the return-value/audit-log fix this task
 * owns — hence testing handleRejectedTerminalWrite() directly rather than
 * relying on the outer guard to activate end-to-end in this environment.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";

describe("Task #2319 — rejected terminal write returns real state, not a fabricated success", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task2319 Terminal Write Rejection Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  it("returns the session's real current row (not the rejected target status) and records a durable audit event", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });

    const result = await (storage as any).handleRejectedTerminalWrite(session.id, "failed");

    // The write must NOT have been applied: the returned object must reflect
    // the session's genuine current status, not the rejected "failed" target.
    expect(result.status).not.toBe("failed");
    expect(result.status).toBe("in_progress");
    expect(result.id).toBe(session.id);

    // Confirm the DB itself was never mutated (belt-and-suspenders on top of
    // trusting the returned object).
    const realRow = await storage.getSession(session.id);
    expect(realRow?.status).toBe("in_progress");

    // A durable, queryable audit record must exist for the rejection.
    const auditLogs = await storage.getAuditLogs(session.id);
    const rejection = auditLogs.find((log) => log.action === "terminal_write_rejected");
    expect(rejection).toBeDefined();
    expect((rejection?.details as Record<string, unknown> | null)?.attemptedStatus).toBe("failed");
  });

  it("does not fabricate a returned object shaped like the rejected status when the underlying session is in a different real state", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    await storage.updateSessionStatus(session.id, "finalizing");

    const result = await (storage as any).handleRejectedTerminalWrite(session.id, "knowledge_gap");

    expect(result.status).toBe("finalizing");
    expect(result.status).not.toBe("knowledge_gap");

    const auditLogs = await storage.getAuditLogs(session.id);
    const rejections = auditLogs.filter((log) => log.action === "terminal_write_rejected");
    expect(rejections.length).toBeGreaterThan(0);
    expect((rejections[rejections.length - 1]?.details as Record<string, unknown> | null)?.attemptedStatus).toBe("knowledge_gap");
  });

  it("throws instead of fabricating a result when the session genuinely does not exist", async () => {
    const nonExistentId = 999_999_999;
    await expect(
      (storage as any).handleRejectedTerminalWrite(nonExistentId, "failed"),
    ).rejects.toThrow(/not found/i);
  });
});
