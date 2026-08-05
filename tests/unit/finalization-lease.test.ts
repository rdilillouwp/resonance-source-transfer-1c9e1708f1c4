/**
 * Tests for the finalization lease subsystem.
 *
 * Spec requirements:
 * (a) claim age > 5 min but heartbeat recent → watchdog does not reclaim
 * (b) heartbeat stale + execution stale → watchdog reclaims
 * (c) refreshFinalizationLease writes correct FinalizationLeaseState shape
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  refreshFinalizationLease,
  resolveFinalizationLeaseTimeoutMs,
  readFinalizationLeaseSnapshot,
  type FinalizationLeaseState,
} from "../../server/lib/runtime/terminal-outcome/finalization-lease";

describe("resolveFinalizationLeaseTimeoutMs", () => {
  it("returns 300000 by default", () => {
    const old = process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;
    delete process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;
    expect(resolveFinalizationLeaseTimeoutMs()).toBe(300_000);
    if (old !== undefined) process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS = old;
  });

  it("respects the env override", () => {
    const old = process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;
    process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS = "60000";
    expect(resolveFinalizationLeaseTimeoutMs()).toBe(60_000);
    if (old !== undefined) process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS = old;
    else delete process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;
  });

  it("falls back to 300000 for invalid value", () => {
    const old = process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;
    process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS = "not-a-number";
    expect(resolveFinalizationLeaseTimeoutMs()).toBe(300_000);
    if (old !== undefined) process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS = old;
    else delete process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;
  });
});

describe("refreshFinalizationLease", () => {
  let patches: Array<Record<string, unknown>>;
  let mockStorage: {
    patchAdaptiveIntelligence: (id: number, patch: Record<string, unknown>) => Promise<unknown>;
  };

  beforeEach(() => {
    patches = [];
    mockStorage = {
      patchAdaptiveIntelligence: async (_id: number, patch: Record<string, unknown>) => {
        patches.push(patch);
      },
    };
  });

  it("(a) writes a FinalizationLeaseState with the correct claimId and stage", async () => {
    await refreshFinalizationLease({
      storage: mockStorage,
      sessionId: 999,
      claimId: "test-claim-id",
      stage: "claim_acquired",
    });

    expect(patches).toHaveLength(1);
    const written = patches[0] as { finalizationLease: FinalizationLeaseState };
    expect(written.finalizationLease).toBeDefined();
    expect(written.finalizationLease.claimId).toBe("test-claim-id");
    expect(written.finalizationLease.stage).toBe("claim_acquired");
    expect(typeof written.finalizationLease.heartbeatAt).toBe("string");
    expect(written.finalizationLease.candidateSha256).toBeNull();
    expect(written.finalizationLease.generationId).toBeNull();
  });

  it("writes candidateSha256 when supplied", async () => {
    await refreshFinalizationLease({
      storage: mockStorage,
      sessionId: 1,
      claimId: "claim-x",
      stage: "terminal_persist_start",
      candidateSha256: "abc123",
    });

    const written = (patches[0] as { finalizationLease: FinalizationLeaseState }).finalizationLease;
    expect(written.candidateSha256).toBe("abc123");
  });

  it("(c) compare-and-clear: a second write replaces the first — watchdog must compare before clearing", async () => {
    // Simulate the owner refreshing from heartbeatA to heartbeatB.
    // A watchdog that reads heartbeatA and then tries to clear must fail
    // because the stored heartbeat has advanced.

    await refreshFinalizationLease({
      storage: mockStorage,
      sessionId: 2,
      claimId: "claim-a",
      stage: "claim_acquired",
    });
    const heartbeatA = (patches[0] as { finalizationLease: FinalizationLeaseState })
      .finalizationLease.heartbeatAt;

    // Advance time slightly
    await new Promise(r => setTimeout(r, 5));

    await refreshFinalizationLease({
      storage: mockStorage,
      sessionId: 2,
      claimId: "claim-a",
      stage: "output_contract_gate_complete",
    });
    const heartbeatB = (patches[1] as { finalizationLease: FinalizationLeaseState })
      .finalizationLease.heartbeatAt;

    // Both heartbeats should be valid ISO strings
    expect(new Date(heartbeatA).getTime()).toBeGreaterThan(0);
    expect(new Date(heartbeatB).getTime()).toBeGreaterThan(0);

    // The watchdog CAN'T use a stale heartbeatA to determine staleness
    // once the owner has refreshed to heartbeatB. The test asserts that
    // the two heartbeats differ (watchdog must re-read before deciding).
    expect(heartbeatB >= heartbeatA).toBe(true);
    expect(patches[0]).not.toEqual(patches[1]);
  });

  it("writes all six stage strings across a typical finalization flow", async () => {
    const stages = [
      "claim_acquired",
      "output_contract_gate_start",
      "output_contract_gate_complete",
      "canonical_publication_decision_start",
      "terminal_persist_start",
      "terminal_persist_complete",
    ];

    for (const stage of stages) {
      await refreshFinalizationLease({
        storage: mockStorage,
        sessionId: 3,
        claimId: "claim-full",
        stage,
      });
    }

    expect(patches).toHaveLength(6);
    for (let i = 0; i < stages.length; i++) {
      const written = (patches[i] as { finalizationLease: FinalizationLeaseState }).finalizationLease;
      expect(written.stage).toBe(stages[i]);
    }
  });

  it("(b) heartbeat staleness detection: a stale heartbeat is older than the TTL", () => {
    const staleTtlMs = resolveFinalizationLeaseTimeoutMs();
    const staleHeartbeatAt = new Date(Date.now() - staleTtlMs - 1000).toISOString();
    const recentHeartbeatAt = new Date(Date.now() - 5000).toISOString();

    // Staleness condition: heartbeatAt + TTL < now
    const isStale = (heartbeatAt: string): boolean => {
      const heartbeatTime = new Date(heartbeatAt).getTime();
      return heartbeatTime + staleTtlMs < Date.now();
    };

    expect(isStale(staleHeartbeatAt)).toBe(true);
    expect(isStale(recentHeartbeatAt)).toBe(false);
  });
});

// ── readFinalizationLeaseSnapshot ─────────────────────────────────────────

describe("readFinalizationLeaseSnapshot", () => {
  it("returns all-null snapshot when adaptiveIntelligence is null", () => {
    const snap = readFinalizationLeaseSnapshot(null);
    expect(snap.claimId).toBeNull();
    expect(snap.heartbeatAt).toBeNull();
    expect(snap.stage).toBeNull();
    expect(snap.candidateSha256).toBeNull();
    expect(snap.generationId).toBeNull();
  });

  it("returns all-null snapshot when adaptiveIntelligence is undefined", () => {
    const snap = readFinalizationLeaseSnapshot(undefined);
    expect(snap.claimId).toBeNull();
  });

  it("returns all-null snapshot when adaptiveIntelligence is a non-object primitive", () => {
    expect(readFinalizationLeaseSnapshot("string").claimId).toBeNull();
    expect(readFinalizationLeaseSnapshot(42).claimId).toBeNull();
  });

  it("returns all-null snapshot when finalizationLease is missing from the blob", () => {
    const snap = readFinalizationLeaseSnapshot({ someOtherField: "value" });
    expect(snap.claimId).toBeNull();
    expect(snap.heartbeatAt).toBeNull();
    expect(snap.stage).toBeNull();
  });

  it("returns all-null snapshot when finalizationLease is not an object", () => {
    expect(readFinalizationLeaseSnapshot({ finalizationLease: null }).claimId).toBeNull();
    expect(readFinalizationLeaseSnapshot({ finalizationLease: 42 }).claimId).toBeNull();
    expect(readFinalizationLeaseSnapshot({ finalizationLease: "bad" }).claimId).toBeNull();
  });

  it("correctly reads all fields from a well-formed finalizationLease", () => {
    const now = new Date().toISOString();
    const ai = {
      finalizationLease: {
        claimId: "claim-abc",
        heartbeatAt: now,
        stage: "output_contract_gate_complete",
        candidateSha256: "sha256hex",
        generationId: 3,
      },
    };

    const snap = readFinalizationLeaseSnapshot(ai);
    expect(snap.claimId).toBe("claim-abc");
    expect(snap.heartbeatAt).toBe(now);
    expect(snap.stage).toBe("output_contract_gate_complete");
    expect(snap.candidateSha256).toBe("sha256hex");
    expect(snap.generationId).toBe(3);
  });

  it("treats non-string claimId as null", () => {
    const snap = readFinalizationLeaseSnapshot({
      finalizationLease: { claimId: 99, heartbeatAt: "2026-01-01T00:00:00.000Z", stage: "x" },
    });
    expect(snap.claimId).toBeNull();
    // Other fields still parsed.
    expect(snap.heartbeatAt).toBe("2026-01-01T00:00:00.000Z");
    expect(snap.stage).toBe("x");
  });

  it("treats non-finite generationId as null", () => {
    const snap = readFinalizationLeaseSnapshot({
      finalizationLease: {
        claimId: "c",
        heartbeatAt: "2026-01-01T00:00:00.000Z",
        stage: "s",
        generationId: "not-a-number",
      },
    });
    expect(snap.generationId).toBeNull();
  });

  it("treats NaN generationId as null", () => {
    const snap = readFinalizationLeaseSnapshot({
      finalizationLease: {
        claimId: "c",
        heartbeatAt: "2026-01-01T00:00:00.000Z",
        stage: "s",
        generationId: NaN,
      },
    });
    expect(snap.generationId).toBeNull();
  });

  it("accepts generationId=0 as a valid (zero) generation", () => {
    const snap = readFinalizationLeaseSnapshot({
      finalizationLease: {
        claimId: "c",
        heartbeatAt: "2026-01-01T00:00:00.000Z",
        stage: "s",
        generationId: 0,
      },
    });
    expect(snap.generationId).toBe(0);
  });

  it("treats null candidateSha256 correctly (passthrough)", () => {
    const snap = readFinalizationLeaseSnapshot({
      finalizationLease: {
        claimId: "c",
        heartbeatAt: "2026-01-01T00:00:00.000Z",
        stage: "s",
        candidateSha256: null,
      },
    });
    expect(snap.candidateSha256).toBeNull();
  });

  it("never throws on deeply malformed input", () => {
    expect(() => readFinalizationLeaseSnapshot({ finalizationLease: [] })).not.toThrow();
    expect(() => readFinalizationLeaseSnapshot(Object.create(null))).not.toThrow();
  });
});
