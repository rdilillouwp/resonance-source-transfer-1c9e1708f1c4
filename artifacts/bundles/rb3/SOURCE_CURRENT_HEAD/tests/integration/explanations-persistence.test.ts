/**
 * Task #972 — Persistence + reuse + staleness + visibility + concurrency tests
 * for the admin "Explain It" outputs.
 *
 * These exercise the storage layer and the resolveExplanation service directly
 * (no HTTP), avoiding the need for an admin session or live LLM. The generator
 * callback is stubbed so we can deterministically count how many times the
 * "expensive" LLM path was invoked.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { storage } from "../../server/storage";
import { db } from "../../server/db";
import { explanations } from "../../shared/schema";
import { eq, and } from "drizzle-orm";
import {
  resolveExplanation,
  hashExplanationSource,
} from "../../server/lib/runtime/explanation-service";

const TARGET_TYPE = "session" as const;

async function freshTargetId(): Promise<string> {
  // Use a high-numbered synthetic targetId we know real sessions will not
  // collide with, namespaced per test via Date.now().
  const id = `test-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  await db.delete(explanations).where(and(eq(explanations.targetType, TARGET_TYPE), eq(explanations.targetId, id)));
  return id;
}

describe("Task #972 — persisted Explain It outputs", () => {
  describe("storage primitives", () => {
    it("hashExplanationSource is stable across key ordering", () => {
      const a = hashExplanationSource({ x: 1, y: [2, 3], z: { a: "b" } });
      const b = hashExplanationSource({ z: { a: "b" }, y: [2, 3], x: 1 });
      expect(a).toBe(b);
    });

    it("hashExplanationSource changes when source changes", () => {
      const a = hashExplanationSource({ x: 1 });
      const b = hashExplanationSource({ x: 2 });
      expect(a).not.toBe(b);
    });

    it("partial unique index prevents two active rows for the same hash", async () => {
      const targetId = await freshTargetId();
      const sourceHash = "deadbeef" + Math.random().toString(16).slice(2, 10);

      const first = await storage.claimExplanationGeneration({
        targetType: TARGET_TYPE, targetId, sourceHash, generatedBy: "test", modelFingerprint: "test",
      });
      expect(first).toBeDefined();

      const second = await storage.claimExplanationGeneration({
        targetType: TARGET_TYPE, targetId, sourceHash, generatedBy: "test", modelFingerprint: "test",
      });
      // Loser must observe undefined — the partial unique index rejected the
      // second insert via ON CONFLICT DO NOTHING.
      expect(second).toBeUndefined();

      // Cleanup
      await db.delete(explanations).where(eq(explanations.id, first!.id));
    });

    it("marking stale releases the unique index slot", async () => {
      const targetId = await freshTargetId();
      const sourceHash = "feedface" + Math.random().toString(16).slice(2, 10);

      const first = await storage.claimExplanationGeneration({
        targetType: TARGET_TYPE, targetId, sourceHash, generatedBy: "t", modelFingerprint: "t",
      });
      expect(first).toBeDefined();
      await storage.completeExplanationGeneration(first!.id, "body-1");

      await storage.markExplanationsStaleForTarget(TARGET_TYPE, targetId);

      // After marking stale, we can claim again with the same hash.
      const second = await storage.claimExplanationGeneration({
        targetType: TARGET_TYPE, targetId, sourceHash, generatedBy: "t", modelFingerprint: "t",
      });
      expect(second).toBeDefined();
      expect(second!.id).not.toBe(first!.id);

      await db.delete(explanations).where(eq(explanations.targetType, TARGET_TYPE)).where(eq(explanations.targetId, targetId));
    });
  });

  describe("resolveExplanation", () => {
    it("persists the body and reuses it on the second call (no second LLM hit)", async () => {
      const targetId = await freshTargetId();
      const source = { sessionId: 1, status: "completed" };
      let calls = 0;

      const a = await resolveExplanation({
        targetType: TARGET_TYPE, targetId,
        sourceHash: hashExplanationSource(source),
        generatedBy: "test", modelFingerprint: "openai:gpt-4o",
        generate: async () => { calls++; return { body: "explained body v1" }; },
      });
      expect(a.explanation.body).toBe("explained body v1");
      expect(a.reused).toBe(false);

      const b = await resolveExplanation({
        targetType: TARGET_TYPE, targetId,
        sourceHash: hashExplanationSource(source),
        generatedBy: "test", modelFingerprint: "openai:gpt-4o",
        generate: async () => { calls++; return { body: "should-not-run" }; },
      });
      expect(b.explanation.body).toBe("explained body v1");
      expect(b.reused).toBe(true);
      expect(calls).toBe(1);

      await db.delete(explanations).where(eq(explanations.targetType, TARGET_TYPE)).where(eq(explanations.targetId, targetId));
    });

    it("regenerates when the source hash changes (stale invalidation)", async () => {
      const targetId = await freshTargetId();
      let calls = 0;

      await resolveExplanation({
        targetType: TARGET_TYPE, targetId,
        sourceHash: hashExplanationSource({ v: 1 }),
        generatedBy: "t", modelFingerprint: "m",
        generate: async () => { calls++; return { body: "v1" }; },
      });

      const second = await resolveExplanation({
        targetType: TARGET_TYPE, targetId,
        sourceHash: hashExplanationSource({ v: 2 }),
        generatedBy: "t", modelFingerprint: "m",
        generate: async () => { calls++; return { body: "v2" }; },
      });
      expect(second.explanation.body).toBe("v2");
      expect(calls).toBe(2);

      await db.delete(explanations).where(eq(explanations.targetType, TARGET_TYPE)).where(eq(explanations.targetId, targetId));
    });

    it("forceRegenerate bypasses cache and produces a new row", async () => {
      const targetId = await freshTargetId();
      const sourceHash = hashExplanationSource({ v: "fixed" });
      let calls = 0;

      const first = await resolveExplanation({
        targetType: TARGET_TYPE, targetId, sourceHash,
        generatedBy: "t", modelFingerprint: "m",
        generate: async () => { calls++; return { body: "first" }; },
      });
      const second = await resolveExplanation({
        targetType: TARGET_TYPE, targetId, sourceHash,
        forceRegenerate: true,
        generatedBy: "t", modelFingerprint: "m",
        generate: async () => { calls++; return { body: "second" }; },
      });

      expect(calls).toBe(2);
      expect(second.explanation.body).toBe("second");
      expect(second.regenerated).toBe(true);
      expect(second.explanation.id).not.toBe(first.explanation.id);

      await db.delete(explanations).where(eq(explanations.targetType, TARGET_TYPE)).where(eq(explanations.targetId, targetId));
    });

    it("concurrent callers only invoke the generator once", async () => {
      const targetId = await freshTargetId();
      const sourceHash = hashExplanationSource({ concurrent: true });
      let calls = 0;

      const generate = async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 100));
        return { body: "race-winner" };
      };

      const [a, b, c] = await Promise.all([
        resolveExplanation({ targetType: TARGET_TYPE, targetId, sourceHash, generatedBy: "t", modelFingerprint: "m", generate }),
        resolveExplanation({ targetType: TARGET_TYPE, targetId, sourceHash, generatedBy: "t", modelFingerprint: "m", generate }),
        resolveExplanation({ targetType: TARGET_TYPE, targetId, sourceHash, generatedBy: "t", modelFingerprint: "m", generate }),
      ]);

      expect(calls).toBe(1);
      // All three callers see the same canonical body.
      expect(a.explanation.body).toBe("race-winner");
      expect(b.explanation.body).toBe("race-winner");
      expect(c.explanation.body).toBe("race-winner");

      await db.delete(explanations).where(eq(explanations.targetType, TARGET_TYPE)).where(eq(explanations.targetId, targetId));
    });

    it("failures are persisted as status=failed and do not block future attempts", async () => {
      const targetId = await freshTargetId();
      const sourceHash = hashExplanationSource({ failpath: true });

      await expect(resolveExplanation({
        targetType: TARGET_TYPE, targetId, sourceHash,
        generatedBy: "t", modelFingerprint: "m",
        generate: async () => { throw new Error("LLM blew up"); },
      })).rejects.toThrow("LLM blew up");

      // The failed row should not occupy the unique slot — a retry succeeds.
      const retry = await resolveExplanation({
        targetType: TARGET_TYPE, targetId, sourceHash,
        generatedBy: "t", modelFingerprint: "m",
        generate: async () => ({ body: "recovered" }),
      });
      expect(retry.explanation.status).toBe("ready");
      expect(retry.explanation.body).toBe("recovered");

      await db.delete(explanations).where(eq(explanations.targetType, TARGET_TYPE)).where(eq(explanations.targetId, targetId));
    });
  });

  describe("public visibility gating", () => {
    it("getPublicExplanationForSession returns nothing until visibility is set to public", async () => {
      const sid = Math.floor(Math.random() * 1_000_000_000) + 5_000_000_000; // synthetic, well above real session ids
      await db.delete(explanations).where(and(eq(explanations.targetType, "session"), eq(explanations.targetId, String(sid))));

      const claimed = await storage.claimExplanationGeneration({
        targetType: "session", targetId: String(sid),
        sourceHash: "abcd1234", generatedBy: "t", modelFingerprint: "m",
      });
      await storage.completeExplanationGeneration(claimed!.id, "secret internal body");

      const internalLeak = await storage.getPublicExplanationForSession(sid);
      expect(internalLeak).toBeUndefined();

      await storage.setExplanationVisibility(claimed!.id, "public");
      const exposed = await storage.getPublicExplanationForSession(sid);
      expect(exposed?.body).toBe("secret internal body");

      // Marking back to internal hides it again.
      await storage.setExplanationVisibility(claimed!.id, "internal");
      const hidden = await storage.getPublicExplanationForSession(sid);
      expect(hidden).toBeUndefined();

      await db.delete(explanations).where(eq(explanations.id, claimed!.id));
    });
  });
});
