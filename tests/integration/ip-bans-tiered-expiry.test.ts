/**
 * tests/integration/ip-bans-tiered-expiry.test.ts
 *
 * Task #1202 Phase A — verifies the tiered expiry ladder applied by
 * `recordIpOffense` and the auto-expiry filter in `getIpBan`.
 *
 * Tier ladder (from server/storage.ts SQL CASE in `recordIpOffense`):
 *   offenseCount  =  1  → 1 hour
 *   offenseCount  =  2  → 6 hours
 *   offenseCount  >= 3  → 7 days  (also flips `is_permanent = true`)
 *
 * These tests touch the live test DB. They isolate per-IP using a
 * unique suffix and clean up after themselves so they're safe to
 * re-run and to interleave with other integration tests.
 */
import { afterEach, describe, expect, it } from "vitest";
import { storage } from "../../server/storage";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const cleanup: string[] = [];
afterEach(async () => {
  while (cleanup.length > 0) {
    const ip = cleanup.pop()!;
    try { await storage.removeIpBan(ip); } catch { /* best-effort */ }
  }
});

describe("ip_bans tiered expiry (#1202)", () => {
  it("first offense sets expires_at ≈ 1 hour out", async () => {
    const ip = `t1202-tier1-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    cleanup.push(ip);
    const ban = await storage.recordIpOffense(ip);
    expect(ban.offenseCount).toBe(1);
    expect(ban.expiresAt).toBeInstanceOf(Date);
    const dt = ban.expiresAt!.getTime() - Date.now();
    // Tier 1 = 1h. Allow ±5 minutes for clock + DB skew.
    expect(dt).toBeGreaterThan(HOUR - 5 * 60 * 1000);
    expect(dt).toBeLessThan(HOUR + 5 * 60 * 1000);
  });

  it("second offense escalates to ≈ 6 hours", async () => {
    const ip = `t1202-tier2-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    cleanup.push(ip);
    await storage.recordIpOffense(ip);
    const ban = await storage.recordIpOffense(ip);
    expect(ban.offenseCount).toBe(2);
    expect(ban.expiresAt).toBeInstanceOf(Date);
    const dt = ban.expiresAt!.getTime() - Date.now();
    expect(dt).toBeGreaterThan(6 * HOUR - 10 * 60 * 1000);
    expect(dt).toBeLessThan(6 * HOUR + 10 * 60 * 1000);
  });

  it("third offense escalates to ≈ 7 days and flips is_permanent", async () => {
    const ip = `t1202-tier3-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    cleanup.push(ip);
    await storage.recordIpOffense(ip);
    await storage.recordIpOffense(ip);
    const ban = await storage.recordIpOffense(ip);
    expect(ban.offenseCount).toBe(3);
    expect(ban.isPermanent).toBe(true);
    expect(ban.expiresAt).toBeInstanceOf(Date);
    const dt = ban.expiresAt!.getTime() - Date.now();
    expect(dt).toBeGreaterThan(7 * DAY - 30 * 60 * 1000);
    expect(dt).toBeLessThan(7 * DAY + 30 * 60 * 1000);
  });

  it("getIpBan filters expired rows (treats them as no ban)", async () => {
    const ip = `t1202-expired-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    cleanup.push(ip);
    await storage.recordIpOffense(ip);
    // Force the row to look expired: rewrite expires_at to the past.
    // Done via the storage helper if exposed; otherwise touch via raw SQL.
    // We rely on getIpBan's filter, so the cleanest test is to set
    // expires_at to the past directly.
    const { db } = await import("../../server/db");
    const { sql } = await import("drizzle-orm");
    await db.execute(
      sql`UPDATE ip_bans SET expires_at = now() - interval '1 hour' WHERE ip = ${ip}`,
    );
    const result = await storage.getIpBan(ip);
    expect(result).toBeUndefined();
  });

  it("getIpBan returns the row when expires_at is still in the future", async () => {
    const ip = `t1202-active-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    cleanup.push(ip);
    await storage.recordIpOffense(ip);
    const result = await storage.getIpBan(ip);
    expect(result).toBeDefined();
    expect(result!.ip).toBe(ip);
    expect(result!.expiresAt).toBeInstanceOf(Date);
  });

  it("getIpBan returns the row when expires_at is NULL (legacy permanent ban)", async () => {
    const ip = `t1202-legacy-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    cleanup.push(ip);
    await storage.recordIpOffense(ip);
    const { db } = await import("../../server/db");
    const { sql } = await import("drizzle-orm");
    await db.execute(sql`UPDATE ip_bans SET expires_at = NULL WHERE ip = ${ip}`);
    const result = await storage.getIpBan(ip);
    expect(result).toBeDefined();
    expect(result!.ip).toBe(ip);
    expect(result!.expiresAt).toBeNull();
  });
});
