/**
 * Task #1187 (Step 2) — atomic JSONB narrow-field updates.
 *
 * Verifies the new `updateSessionAdaptiveIntelligenceField` storage path:
 *   - persists the value under the named key without rewriting the rest
 *     of the `adaptive_intelligence` blob,
 *   - rejects field names that are not in the narrow allow-list,
 *   - is race-safe: two concurrent writes to DIFFERENT narrow keys both
 *     persist (no read-modify-write clobber),
 *   - leaves guarded keys (`publicationState`, `lockedRouteFamily`,
 *     `executionCoverage`) untouched and intact.
 */

import { describe, it, expect, beforeAll } from "vitest";
import {
  storage,
  ADAPTIVE_INTELLIGENCE_NARROW_FIELDS,
} from "../../server/storage";

describe("Task #1187 (Step 2) — adaptive_intelligence narrow-field writes", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task1187 Narrow Field Update Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  async function makeSession(): Promise<number> {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    return session.id;
  }

  it("allow-list includes deliveryState and toneCodeSelected", () => {
    expect(ADAPTIVE_INTELLIGENCE_NARROW_FIELDS.has("deliveryState")).toBe(true);
    expect(ADAPTIVE_INTELLIGENCE_NARROW_FIELDS.has("toneCodeSelected")).toBe(true);
    // Guarded keys MUST NOT be in the narrow path.
    expect(ADAPTIVE_INTELLIGENCE_NARROW_FIELDS.has("publicationState")).toBe(false);
    expect(ADAPTIVE_INTELLIGENCE_NARROW_FIELDS.has("lockedRouteFamily")).toBe(false);
    expect(ADAPTIVE_INTELLIGENCE_NARROW_FIELDS.has("executionCoverage")).toBe(false);
  });

  it("persists a value under a narrow key (single-field write)", async () => {
    const sessionId = await makeSession();
    await storage.updateSessionAdaptiveIntelligenceField(
      sessionId,
      "deliveryState",
      "delivered",
    );
    const row = await storage.getSession(sessionId);
    const ai = row?.adaptiveIntelligence as Record<string, unknown> | null;
    expect(ai?.deliveryState).toBe("delivered");
  });

  it("does not clobber a sibling key written by the legacy path", async () => {
    const sessionId = await makeSession();

    // Seed an unrelated, GUARDED-style key via the legacy writer first.
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      lockedRouteFamily: "domain.life_decision",
    });

    // Now narrow-write deliveryState. The legacy field must remain intact.
    await storage.updateSessionAdaptiveIntelligenceField(
      sessionId,
      "deliveryState",
      "delivered",
    );

    const row = await storage.getSession(sessionId);
    const ai = (row?.adaptiveIntelligence as Record<string, unknown>) ?? {};
    expect(ai.deliveryState).toBe("delivered");
    expect(ai.lockedRouteFamily).toBe("domain.life_decision");
  });

  it("rejects a field name outside the allow-list", async () => {
    const sessionId = await makeSession();
    await expect(
      storage.updateSessionAdaptiveIntelligenceField(
        sessionId,
        "publicationState",
        "withheld",
      ),
    ).rejects.toThrow(/narrow allow-list/);
    await expect(
      storage.updateSessionAdaptiveIntelligenceField(
        sessionId,
        "executionCoverage",
        { ratio: 1 },
      ),
    ).rejects.toThrow(/narrow allow-list/);
  });

  it("is race-safe: two concurrent writes to DIFFERENT narrow keys both persist", async () => {
    const sessionId = await makeSession();

    await Promise.all([
      storage.updateSessionAdaptiveIntelligenceField(
        sessionId,
        "deliveryState",
        "delivered",
      ),
      storage.updateSessionAdaptiveIntelligenceField(
        sessionId,
        "toneCodeSelected",
        "DIRECT_ANCHORED",
      ),
    ]);

    const row = await storage.getSession(sessionId);
    const ai = (row?.adaptiveIntelligence as Record<string, unknown>) ?? {};
    expect(ai.deliveryState).toBe("delivered");
    expect(ai.toneCodeSelected).toBe("DIRECT_ANCHORED");
  });

  it("last write wins on the SAME narrow key (sanity)", async () => {
    const sessionId = await makeSession();
    await storage.updateSessionAdaptiveIntelligenceField(
      sessionId,
      "deliveryState",
      "delivered",
    );
    await storage.updateSessionAdaptiveIntelligenceField(
      sessionId,
      "deliveryState",
      "delivered_advisory",
    );
    const row = await storage.getSession(sessionId);
    const ai = (row?.adaptiveIntelligence as Record<string, unknown>) ?? {};
    expect(ai.deliveryState).toBe("delivered_advisory");
  });

  it("allows inputContentType as an atomic narrow write", async () => {
    const sessionId = await makeSession();
    await expect(
      storage.updateSessionAdaptiveIntelligenceField(
        sessionId,
        "inputContentType",
        "factual",
      ),
    ).resolves.not.toThrow();
    const row = await storage.getSession(sessionId);
    const ai = (row?.adaptiveIntelligence as Record<string, unknown>) ?? {};
    expect(ai.inputContentType).toBe("factual");
  });

  it("allows psychLockedRouteShadowOnly as an atomic narrow write", async () => {
    const sessionId = await makeSession();
    await expect(
      storage.updateSessionAdaptiveIntelligenceField(
        sessionId,
        "psychLockedRouteShadowOnly",
        true,
      ),
    ).resolves.not.toThrow();
    const row = await storage.getSession(sessionId);
    const ai = (row?.adaptiveIntelligence as Record<string, unknown>) ?? {};
    expect(ai.psychLockedRouteShadowOnly).toBe(true);
  });
});
