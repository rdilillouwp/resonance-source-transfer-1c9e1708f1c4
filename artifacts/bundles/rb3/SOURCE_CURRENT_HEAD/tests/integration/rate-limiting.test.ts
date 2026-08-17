import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";

describe("Persistent Rate Limiting", () => {
  beforeAll(async () => {
    await storage.cleanupExpiredRateLimits();
  });

  it("should allow first request within rate limit", async () => {
    const key = `test:rate:${Date.now()}`;
    const result = await storage.checkAndIncrementRateLimit(key, 5, 60000);
    expect(result.allowed).toBe(true);
    expect(result.current).toBe(1);
    expect(result.resetAt).toBeInstanceOf(Date);
  });

  it("should increment count on subsequent requests", async () => {
    const key = `test:rate:inc:${Date.now()}`;
    await storage.checkAndIncrementRateLimit(key, 5, 60000);
    const result2 = await storage.checkAndIncrementRateLimit(key, 5, 60000);
    expect(result2.allowed).toBe(true);
    expect(result2.current).toBe(2);
  });

  it("should reject when rate limit is exceeded", async () => {
    const key = `test:rate:exceed:${Date.now()}`;
    for (let i = 0; i < 3; i++) {
      const r = await storage.checkAndIncrementRateLimit(key, 3, 60000);
      expect(r.allowed).toBe(true);
    }
    const result = await storage.checkAndIncrementRateLimit(key, 3, 60000);
    expect(result.allowed).toBe(false);
    expect(result.current).toBeGreaterThan(3);
  });

  it("should allow requests after window expires", async () => {
    const key = `test:rate:expire:${Date.now()}`;
    await storage.checkAndIncrementRateLimit(key, 1, 1);
    await new Promise(r => setTimeout(r, 50));
    const result = await storage.checkAndIncrementRateLimit(key, 1, 60000);
    expect(result.allowed).toBe(true);
    expect(result.current).toBe(1);
  });

  it("should clean up expired entries", async () => {
    const key = `test:rate:cleanup:${Date.now()}`;
    await storage.checkAndIncrementRateLimit(key, 10, 1);
    await new Promise(r => setTimeout(r, 50));
    const cleaned = await storage.cleanupExpiredRateLimits();
    expect(cleaned).toBeGreaterThanOrEqual(1);
  });
});
