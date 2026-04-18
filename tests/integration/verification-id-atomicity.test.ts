/**
 * Verification ID atomicity (Task #764 critical path).
 *
 * Contract:
 *   - createSession assigns a non-null `verificationId` atomically at insert
 *     time (Task #751 invariant — no post-hoc backfill required).
 *   - setSessionVerificationId is a safe override.
 *   - getSessionByVerificationId reads the value back.
 *   - The same verificationId survives a re-read.
 */

import { describe, it, expect, afterAll } from "vitest";
import { storage } from "../../server/storage";
import { db } from "../../server/db";
import { sessions, type InsertSession } from "../../shared/schema";
import { eq } from "drizzle-orm";

const createdSessionIds: number[] = [];

afterAll(async () => {
  for (const id of createdSessionIds) {
    await db.delete(sessions).where(eq(sessions.id, id)).catch(() => {});
  }
});

const fixture: InsertSession = {
  userInput: "verification-id atomicity test prompt",
  phaseRoute: ["analysis_baseline"],
  integrityScore: 0,
};

async function createBareSession() {
  const s = await storage.createSession(fixture);
  createdSessionIds.push(s.id);
  return s;
}

describe("Verification ID atomicity (Task #764 critical path)", () => {
  it("a freshly inserted session has a non-null verificationId (no backfill required)", async () => {
    const s = await createBareSession();
    expect(s.verificationId).toBeTruthy();
    expect(typeof s.verificationId).toBe("string");
    expect((s.verificationId as string).length).toBeGreaterThanOrEqual(16);
  });

  it("getSessionByVerificationId returns the same session by its insert-time ID", async () => {
    const s = await createBareSession();
    const found = await storage.getSessionByVerificationId(s.verificationId as string);
    expect(found?.id).toBe(s.id);
    expect(found?.verificationId).toBe(s.verificationId);
  });

  it("setSessionVerificationId atomically overrides and remains visible on re-read", async () => {
    const s = await createBareSession();
    const vid = `vid_override_${s.id}_${Date.now()}`;
    await storage.setSessionVerificationId(s.id, vid);
    const a = await storage.getSession(s.id);
    const b = await storage.getSessionByVerificationId(vid);
    expect(a?.verificationId).toBe(vid);
    expect(b?.id).toBe(s.id);
  });

  it("getSessionByVerificationId returns undefined for unknown IDs", async () => {
    const found = await storage.getSessionByVerificationId(
      `vid_does_not_exist_${Date.now()}`,
    );
    expect(found).toBeUndefined();
  });

  it("two fresh sessions receive distinct verificationIds", async () => {
    const a = await createBareSession();
    const b = await createBareSession();
    expect(a.verificationId).not.toEqual(b.verificationId);
  });
});
