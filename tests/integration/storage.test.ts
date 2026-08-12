import { describe, it, expect } from "vitest";
import { storage } from "../../server/storage";
import { db } from "../../server/db";
import { sessions } from "../../shared/schema";
import { eq } from "drizzle-orm";

describe("Session Creation", () => {
  let protocolId: number;

  it("should create a protocol", async () => {
    const protocol = await storage.createProtocol({
      name: "Test Protocol",
      version: "1.0",
      description: "A test protocol",
      definition: { phases: [{ id: "phase_1", name: "Test Phase" }] },
    });
    expect(protocol.id).toBeDefined();
    expect(protocol.name).toBe("Test Protocol");
    protocolId = protocol.id;
  });

  it("should create a session linked to a protocol", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    expect(session.id).toBeDefined();
    expect(session.protocolId).toBe(protocolId);
    expect(session.status).toBe("in_progress");
    expect(session.provider).toBe("openai");
    expect(session.currentPhaseIndex).toBe(0);
  });

  it("should list sessions", async () => {
    const sessions = await storage.getSessions();
    expect(Array.isArray(sessions)).toBe(true);
    expect(sessions.length).toBeGreaterThan(0);
  });

  it("should update session status", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    // Mark legacy-compatible so CPA-V1 guard allows updateSessionStatus (a legacy
    // terminal writer). This test validates the status-update behavior, not the CPA path.
    await storage.updateSessionAdaptiveIntelligence(session.id, {
      canonicalPublicationCompatibility: "legacy_or_resumed_session",
    });
    await storage.updateSessionSynthesizedOutput(session.id, "The recommended decision is to proceed with the adjusted plan. This output satisfies the minimum length requirement for the synthesized output guard in the storage layer and is used only in tests.");
    // Task #751: completion now requires standardOutput (baseline) or hardlocked.
    await storage.updateSessionStandardOutput(session.id, "Baseline standard output for test purposes — required for status='completed' under task #751 invariant.");
    // DB constraint sessions_terminal_publication_state_not_null requires a non-null
    // publication_state when transitioning to 'completed'. Pre-seed it via a direct
    // update so updateSessionStatus can proceed without a constraint violation.
    // (In production, persistCanonicalTerminalState sets both together atomically.)
    await db.update(sessions).set({ publicationState: "certified" }).where(eq(sessions.id, session.id));
    const updated = await storage.updateSessionStatus(session.id, "completed", 1);
    expect(updated.status).toBe("completed");
    expect(updated.currentPhaseIndex).toBe(1);
  });
});

describe("Admin Auth Attempts", () => {
  const testIp = `test-auth-${Date.now()}`;

  it("should return undefined for unknown IP", async () => {
    const result = await storage.getAuthAttempt(`nonexistent-${Date.now()}`);
    expect(result).toBeUndefined();
  });

  it("should track auth attempts", async () => {
    const resetAt = new Date(Date.now() + 15 * 60 * 1000);
    await storage.upsertAuthAttempt(testIp, 1, resetAt);
    const attempt = await storage.getAuthAttempt(testIp);
    expect(attempt).toBeDefined();
    expect(attempt!.count).toBe(1);
  });

  it("should increment auth attempt count", async () => {
    const resetAt = new Date(Date.now() + 15 * 60 * 1000);
    await storage.upsertAuthAttempt(testIp, 3, resetAt);
    const attempt = await storage.getAuthAttempt(testIp);
    expect(attempt).toBeDefined();
    expect(attempt!.count).toBe(3);
  });

  it("should clear auth attempts", async () => {
    await storage.clearAuthAttempt(testIp);
    const attempt = await storage.getAuthAttempt(testIp);
    expect(attempt).toBeUndefined();
  });
});

describe("IP Ban Management", () => {
  const testIp = `test-ban-${Date.now()}`;

  it("should record IP offense and return ban info", async () => {
    const ban = await storage.recordIpOffense(testIp);
    expect(ban).toBeDefined();
    expect(ban.ip).toBe(testIp);
    expect(ban.offenseCount).toBeGreaterThanOrEqual(1);
  });

  it("should retrieve IP ban", async () => {
    const ban = await storage.getIpBan(testIp);
    expect(ban).toBeDefined();
    expect(ban!.ip).toBe(testIp);
  });

  it("should list IP bans", async () => {
    const bans = await storage.listIpBans();
    expect(Array.isArray(bans)).toBe(true);
    expect(bans.some(b => b.ip === testIp)).toBe(true);
  });

  it("should remove IP ban", async () => {
    await storage.removeIpBan(testIp);
    const ban = await storage.getIpBan(testIp);
    expect(ban).toBeUndefined();
  });
});

describe("Settings", () => {
  it("should set and get a setting", async () => {
    const key = `test_setting_${Date.now()}`;
    await storage.setSetting(key, "test_value");
    const value = await storage.getSetting(key);
    expect(value).toBe("test_value");
  });

  it("should return null for missing setting", async () => {
    const value = await storage.getSetting(`nonexistent_${Date.now()}`);
    expect(value).toBeNull();
  });
});

describe("Invite Codes", () => {
  it("should create an invite code", async () => {
    const invite = await storage.createInviteCode("Test Invite", 5);
    expect(invite).toBeDefined();
    expect(invite.label).toBe("Test Invite");
    expect(invite.maxUses).toBe(5);
  });

  it("should list invite codes", async () => {
    const invites = await storage.listInviteCodes();
    expect(Array.isArray(invites)).toBe(true);
    expect(invites.length).toBeGreaterThan(0);
  });

  it("should redeem an invite code and return a token", async () => {
    const invite = await storage.createInviteCode("Redeem Test", 3);
    const result = await storage.redeemInviteCode(invite.code);
    expect(result).not.toBeNull();
    expect(result!.token).toBeDefined();
    expect(result!.remainingUses).toBe(2);
  });

  it("should increment use count and exhaust invite code", async () => {
    const invite = await storage.createInviteCode("Exhaust Test", 1);
    const result = await storage.redeemInviteCode(invite.code);
    expect(result).not.toBeNull();

    const incremented = await storage.incrementInviteCodeUseCount(invite.id);
    expect(incremented).toBe(true);

    await storage.markSessionTokenUsed(result!.token);

    const exhausted = await storage.redeemInviteCode(invite.code);
    if (exhausted === null) {
      expect(exhausted).toBeNull();
    } else {
      expect(exhausted.fullyUsed).toBe(true);
      expect(exhausted.remainingUses).toBe(0);
    }
  });
});

describe("Audit Logs", () => {
  it("should create and retrieve audit logs", async () => {
    const log = await storage.createAuditLog({
      sessionId: null,
      action: "test_action",
      details: { test: true },
    });
    expect(log.id).toBeDefined();
    expect(log.action).toBe("test_action");

    const logs = await storage.getAuditLogs(undefined, 5);
    expect(logs.length).toBeGreaterThan(0);
  });
});
