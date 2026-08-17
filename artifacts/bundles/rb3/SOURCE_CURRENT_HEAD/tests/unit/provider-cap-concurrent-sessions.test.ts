// ═══════════════════════════════════════════════════════════════════════════
// CONCURRENT SESSIONS × PROVIDER CAP — integration-level regression tests
//
// Simulates three simultaneous user sessions, each dispatching parallel
// phases that all target OpenAI. Proves:
//   1. The per-provider ceiling (3) is never breached under 3×N-phase load.
//   2. All phases complete successfully — no false failures from queuing.
//   3. No global or provider slots leak after every session finishes.
//   4. Queued work drains completely without manual intervention.
//   5. A second wave of 3 sessions also completes after the first, proving
//      no permanent resource exhaustion.
//
// Tests operate directly on acquireProviderSlot / withConcurrencyThrottle
// exported from concurrency-throttle so the assertions are deterministic
// without mocking the full provider/session machinery.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, afterEach } from "vitest";

// Global cap = 8 (matches production default).
process.env.MAX_CONCURRENT_AI_CALLS = "8";
// OpenAI cap = 3 — the default this task establishes.
process.env.MAX_AI_CONCURRENT_OPENAI = "3";
// Generous timeout so queued work drains instead of timing out.
process.env.THROTTLE_QUEUE_TIMEOUT_MS = "30000";

vi.resetModules();
const {
  acquireProviderSlot,
  withConcurrencyThrottle,
  getConcurrencyStats,
  getProviderCapStats,
  WorkloadClass,
} = await import("../../server/lib/runtime/concurrency-throttle");

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ─── Simulation helper ───────────────────────────────────────────────────────
// Simulates one phase: acquire a global slot, then acquire a provider slot,
// hold both for `holdMs`, then release in the correct order (provider first,
// then global via withConcurrencyThrottle's finally block).

async function simulatePhase(
  sessionId: number,
  provider: string,
  holdMs = 60,
): Promise<void> {
  await withConcurrencyThrottle(
    async () => {
      const releaseProvider = await acquireProviderSlot(provider);
      try {
        await new Promise(r => setTimeout(r, holdMs));
      } finally {
        releaseProvider();
      }
    },
    { sessionId, workloadClass: WorkloadClass.PHASE },
  );
}

// Simulates one session dispatching `phasesPerSession` phases concurrently.
function simulateSession(
  sessionId: number,
  provider: string,
  phasesPerSession: number,
  holdMs = 60,
): Promise<PromiseSettledResult<void>[]> {
  return Promise.allSettled(
    Array.from({ length: phasesPerSession }, () =>
      simulatePhase(sessionId, provider, holdMs),
    ),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
describe("3 simultaneous sessions × 4 parallel OpenAI phases (cap = 3)", () => {

  it("provider active count never exceeds 3 during 3×4 = 12 concurrent phase calls", async () => {
    let peakProvider = 0;
    let concurrentProvider = 0;

    // Instrument acquireProviderSlot by counting overlapping acquisitions.
    // We wrap via the simulation helper below to track the high-water mark.
    const instrumentedPhase = async (sessionId: number) => {
      await withConcurrencyThrottle(
        async () => {
          const release = await acquireProviderSlot("openai");
          concurrentProvider++;
          peakProvider = Math.max(peakProvider, concurrentProvider);
          try {
            await new Promise(r => setTimeout(r, 60));
          } finally {
            concurrentProvider--;
            release();
          }
        },
        { sessionId, workloadClass: WorkloadClass.PHASE },
      );
    };

    // 3 sessions × 4 phases each = 12 concurrent phase calls.
    await Promise.all([
      Promise.allSettled(Array.from({ length: 4 }, () => instrumentedPhase(1001))),
      Promise.allSettled(Array.from({ length: 4 }, () => instrumentedPhase(1002))),
      Promise.allSettled(Array.from({ length: 4 }, () => instrumentedPhase(1003))),
    ]);

    expect(peakProvider).toBeLessThanOrEqual(3);
    expect(peakProvider).toBeGreaterThan(0);
  }, 30_000);

  it("all 12 phases complete — no false failures from provider queuing", async () => {
    const results = await Promise.all([
      simulateSession(2001, "openai", 4),
      simulateSession(2002, "openai", 4),
      simulateSession(2003, "openai", 4),
    ]);

    // Every settled result must be fulfilled.
    for (const sessionResults of results) {
      for (const r of sessionResults) {
        expect(r.status).toBe("fulfilled");
      }
    }
  }, 30_000);

  it("no global or provider slots leak after all sessions finish", async () => {
    await Promise.all([
      simulateSession(3001, "openai", 3),
      simulateSession(3002, "openai", 3),
      simulateSession(3003, "openai", 3),
    ]);

    const global = getConcurrencyStats();
    expect(global.active).toBe(0);
    expect(global.queued).toBe(0);

    const provider = getProviderCapStats();
    expect(provider.openai.active).toBe(0);
    expect(provider.openai.queued).toBe(0);
  }, 30_000);

  it("a second wave of 3 sessions completes after the first (no permanent exhaustion)", async () => {
    // Wave 1
    await Promise.all([
      simulateSession(4001, "openai", 3),
      simulateSession(4002, "openai", 3),
      simulateSession(4003, "openai", 3),
    ]);

    // Confirm clean state between waves.
    expect(getConcurrencyStats().active).toBe(0);
    expect(getProviderCapStats().openai.active).toBe(0);

    // Wave 2 — should complete without any leftover state from Wave 1.
    const wave2 = await Promise.allSettled([
      simulateSession(4004, "openai", 3),
      simulateSession(4005, "openai", 3),
      simulateSession(4006, "openai", 3),
    ]);

    for (const r of wave2) {
      expect(r.status).toBe("fulfilled");
    }

    expect(getConcurrencyStats().active).toBe(0);
    expect(getProviderCapStats().openai.active).toBe(0);
  }, 60_000);

});

// ─────────────────────────────────────────────────────────────────────────────
describe("mixed-provider sessions — OpenAI cap does not starve Anthropic", () => {

  it("3 OpenAI sessions + 3 Anthropic sessions all complete concurrently", async () => {
    const results = await Promise.allSettled([
      simulateSession(5001, "openai",    3),
      simulateSession(5002, "openai",    3),
      simulateSession(5003, "openai",    3),
      simulateSession(5004, "anthropic", 3),
      simulateSession(5005, "anthropic", 3),
      simulateSession(5006, "anthropic", 3),
    ]);

    for (const r of results) {
      expect(r.status).toBe("fulfilled");
    }

    expect(getProviderCapStats().openai.active).toBe(0);
    expect(getProviderCapStats().anthropic.active).toBe(0);
  }, 30_000);

});
