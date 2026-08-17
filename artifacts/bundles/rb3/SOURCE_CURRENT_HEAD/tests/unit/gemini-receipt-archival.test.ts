/**
 * tests/unit/gemini-receipt-archival.test.ts
 *
 * Task #866 — Long-finished sessions have their raw Gemini receipt bodies
 * replaced with an "archived" truncation marker that preserves the body's
 * sha256. Covers the pure-function paths exercised by the
 * archival job and the verifier-side recognition of the new marker shape.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHash } from "node:crypto";

// The orchestration test below exercises archiveOldGeminiReceiptBodies(),
// which depends on the storage singleton. Mock it before importing the
// module under test so the import binds to the mocked storage.
vi.mock("../../server/storage", () => {
  const sessions: { id: number; updatedAt: Date | null; status: string }[] = [];
  const auditLogsBySession: Record<number, Array<{
    id: number;
    sessionId: number;
    action: string;
    details: Record<string, unknown> | null;
  }>> = {};
  const updates: Array<{ id: number; details: Record<string, unknown> }> = [];
  return {
    storage: {
      __testFixtures: { sessions, auditLogsBySession, updates },
      listFinishedSessionsOlderThan: async (
        cutoff: Date,
        terminalStatuses: string[],
      ) => sessions.filter(s =>
        terminalStatuses.includes(s.status) &&
        (s.updatedAt instanceof Date) &&
        s.updatedAt.getTime() < cutoff.getTime(),
      ),
      getAuditLogs: async (sessionId?: number) =>
        sessionId == null ? [] : (auditLogsBySession[sessionId] ?? []),
      updateAuditLogDetails: async (id: number, details: Record<string, unknown>) => {
        updates.push({ id, details });
        for (const arr of Object.values(auditLogsBySession)) {
          for (const row of arr) {
            if (row.id === id) row.details = details;
          }
        }
      },
      getSession: async () => undefined,
      createAuditLog: async () => ({ id: 0 }),
      touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
      updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    },
  };
});

import {
  archiveGeminiBodyMap,
  archiveOldGeminiReceiptBodies,
  capProviderReceiptBodies,
} from "../../server/lib/runtime/audit-logger";
import { verifyOne } from "../../scripts/verify-gemini-receipts";
// eslint-disable-next-line @typescript-eslint/no-var-requires
import { storage as mockedStorage } from "../../server/storage";

function geminiReceiptFor(body: string): string {
  return `gemini:resp-sha256:${createHash("sha256").update(body).digest("hex")}`;
}

describe("archiveGeminiBodyMap (#866)", () => {
  it("replaces a raw Gemini body with an archived marker that preserves bodySha256", () => {
    const body = '{"candidates":[{"content":{"parts":[{"text":"hi"}]}}]}';
    const receipt = geminiReceiptFor(body);
    const at = "2026-04-20T00:00:00.000Z";

    const { rewritten, archivedCount, bytesReclaimed, changed } = archiveGeminiBodyMap(
      { [receipt]: body },
      at,
    );

    expect(changed).toBe(true);
    expect(archivedCount).toBe(1);
    expect(bytesReclaimed).toBe(Buffer.byteLength(body, "utf8"));
    const marker = rewritten[receipt] as Record<string, unknown>;
    expect(marker.truncated).toBe(true);
    expect(marker.reason).toBe("archived");
    expect(marker.archivedAt).toBe(at);
    expect(marker.originalSize).toBe(Buffer.byteLength(body, "utf8"));
    // bodySha256 MUST equal the receipt's hex suffix so the hash chain is
    // intact even after the raw bytes are gone.
    expect(marker.bodySha256).toBe(receipt.split(":")[2]);
  });

  it("is idempotent: existing markers are passed through unchanged", () => {
    const body = "x".repeat(200_000); // big enough to trip cap
    const receipt = geminiReceiptFor(body);
    const capped = capProviderReceiptBodies({ [receipt]: body });

    const { rewritten, archivedCount, changed } = archiveGeminiBodyMap(
      capped,
      "2026-04-20T00:00:00.000Z",
    );

    expect(changed).toBe(false);
    expect(archivedCount).toBe(0);
    // Marker comes through with reason "oversize" untouched.
    const marker = rewritten[receipt] as Record<string, unknown>;
    expect(marker.reason).toBe("oversize");
  });

  it("ignores non-Gemini receipts and malformed Gemini receipts", () => {
    const okBody = '{"a":1}';
    const okReceipt = geminiReceiptFor(okBody);
    const malformedReceipt = "gemini:resp-sha256:not-hex";
    const openaiReceipt = "openai:req:req_123";

    const { rewritten, archivedCount, changed } = archiveGeminiBodyMap(
      {
        [openaiReceipt]: "ignored",
        [malformedReceipt]: "still-here",
        [okReceipt]: okBody,
      },
      "2026-04-20T00:00:00.000Z",
    );

    expect(changed).toBe(true);
    expect(archivedCount).toBe(1);
    expect(rewritten[openaiReceipt]).toBe("ignored");
    // Malformed receipt is left as-is so the verifier still surfaces it as
    // malformed_receipt rather than masking the issue.
    expect(rewritten[malformedReceipt]).toBe("still-here");
    expect((rewritten[okReceipt] as Record<string, unknown>).reason).toBe("archived");
  });

  it("orchestration: only finished sessions older than cutoff are archived; respects maxRows and dryRun", async () => {
    const fixtures = (mockedStorage as unknown as {
      __testFixtures: {
        sessions: Array<{ id: number; updatedAt: Date | null; status: string }>;
        auditLogsBySession: Record<number, Array<{ id: number; sessionId: number; action: string; details: Record<string, unknown> | null }>>;
        updates: Array<{ id: number; details: Record<string, unknown> }>;
      };
    }).__testFixtures;
    fixtures.sessions.length = 0;
    for (const k of Object.keys(fixtures.auditLogsBySession)) delete fixtures.auditLogsBySession[Number(k)];
    fixtures.updates.length = 0;

    const oldDate = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000); // 60d ago
    const recentDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000); // 5d ago
    fixtures.sessions.push({ id: 1, updatedAt: oldDate, status: "completed" });
    fixtures.sessions.push({ id: 2, updatedAt: oldDate, status: "completed_with_errors" });
    fixtures.sessions.push({ id: 3, updatedAt: recentDate, status: "completed" }); // too recent — skipped
    fixtures.sessions.push({ id: 4, updatedAt: oldDate, status: "running" }); // not terminal — skipped

    const body1 = '{"x":1}';
    const body2 = '{"y":2}';
    const r1 = geminiReceiptFor(body1);
    const r2 = geminiReceiptFor(body2);
    fixtures.auditLogsBySession[1] = [
      { id: 101, sessionId: 1, action: "phase_passed", details: { phaseId: "phase_2", providerReceiptBodies: { [r1]: body1 } } },
      { id: 102, sessionId: 1, action: "telemetry_event", details: { event: "module_completed" } }, // ignored action
    ];
    fixtures.auditLogsBySession[2] = [
      { id: 201, sessionId: 2, action: "phase_passed", details: { phaseId: "phase_3", providerReceiptBodies: { [r2]: body2 } } },
    ];
    fixtures.auditLogsBySession[3] = [
      { id: 301, sessionId: 3, action: "phase_passed", details: { phaseId: "phase_4", providerReceiptBodies: { [r1]: body1 } } },
    ];

    // dryRun first: counts only, no writes
    const dry = await archiveOldGeminiReceiptBodies({ ageDays: 30, dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(dry.sessionsScanned).toBe(2); // sessions 1 and 2 only
    expect(dry.rowsUpdated).toBe(2);
    expect(dry.bodiesArchived).toBe(2);
    expect(fixtures.updates.length).toBe(0);

    // maxRows caps writes
    const capped = await archiveOldGeminiReceiptBodies({ ageDays: 30, maxRows: 1 });
    expect(capped.rowsUpdated).toBe(1);
    expect(fixtures.updates.length).toBe(1);

    // Second full run finishes the remaining row, then is idempotent.
    const full = await archiveOldGeminiReceiptBodies({ ageDays: 30 });
    expect(full.rowsUpdated).toBe(1);
    const idempotent = await archiveOldGeminiReceiptBodies({ ageDays: 30 });
    expect(idempotent.rowsUpdated).toBe(0);

    // Recent + non-terminal sessions are untouched.
    expect((fixtures.auditLogsBySession[3][0].details as Record<string, unknown>).providerReceiptBodies)
      .toEqual({ [r1]: body1 });
  });

  it("produces a marker shape the verifier recognizes (oversize|archived)", () => {
    const body = "abc";
    const receipt = geminiReceiptFor(body);
    const { rewritten } = archiveGeminiBodyMap({ [receipt]: body }, "2026-04-20T00:00:00.000Z");
    const marker = rewritten[receipt] as Record<string, unknown>;
    // Mirrors the shape check in scripts/verify-gemini-receipts.ts isTruncatedMarker.
    expect(
      marker.truncated === true &&
        typeof marker.originalSize === "number" &&
        typeof marker.capBytes === "number" &&
        (marker.reason === "oversize" || marker.reason === "archived"),
    ).toBe(true);
  });

  it("verifyOne reports an archived marker as archived_skipped (not a failure)", () => {
    const body = '{"hello":"world"}';
    const receipt = geminiReceiptFor(body);
    const archivedAt = "2026-04-20T00:00:00.000Z";
    const { rewritten } = archiveGeminiBodyMap({ [receipt]: body }, archivedAt);
    const marker = rewritten[receipt];

    const check = verifyOne(receipt, marker);
    expect(check.status).toBe("archived_skipped");
    expect(check.expectedHex).toBe(receipt.split(":")[2]);
    expect(check.archivedAt).toBe(archivedAt);
    expect(check.originalSize).toBe(Buffer.byteLength(body, "utf8"));
  });
});
