/**
 * Universal provider concurrency cap — regression suite (corrected design).
 *
 * Design invariants being tested:
 *
 *   1. OpenAI is the only provider with a sub-limit (cap=3). It is the only
 *      provider that has shown empirical 429 burst problems on the managed key.
 *
 *   2. Anthropic, Gemini, and unknown providers default to MAX_CONCURRENT (no
 *      extra sub-limit). Blunt tight caps on these providers caused false failures
 *      for long-running phases (8–12 min) because queued callers timed out after
 *      the old 3-minute QUEUE_TIMEOUT_MS before the active slot was released.
 *
 *   3. PROVIDER_SLOT_TIMEOUT_MS (default 20 min) is the timeout for callers
 *      WAITING IN THE PROVIDER QUEUE. It is deliberately much longer than
 *      QUEUE_TIMEOUT_MS (3 min), which controls how long a caller waits to enter
 *      the GLOBAL queue. Once a caller has a global slot, it waits as long as any
 *      realistic phase can take (8–12 min) before failing.
 *
 *   4. Provider admission is work-conserving: a waiting caller is admitted
 *      immediately when a slot is released. No artificial delays.
 *
 *   5. ProviderCapTimeoutError is explicitly retryable (not misclassified by
 *      heuristic message matching).
 *
 *   6. Health probes use an explicit short timeout (~5 s) so they fail fast
 *      without blocking live session traffic.
 *
 *   7. Cross-provider pools are completely independent; OpenAI saturation does
 *      not stall Anthropic, Gemini, or any other provider.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  acquireProviderSlot,
  getProviderLimit,
  resetProviderCapForTesting,
  ProviderCapTimeoutError,
  PROVIDER_SLOT_TIMEOUT_MS,
} from "../../server/lib/runtime/concurrency-throttle";
import { classifyProviderError } from "../../server/lib/runtime/providers/index";

// MAX_CONCURRENT defaults to 8 when no env var is set.
const MAX_CONCURRENT_DEFAULT = 8;

describe("Universal provider concurrency cap", () => {
  beforeEach(() => resetProviderCapForTesting());
  afterEach(() => resetProviderCapForTesting());

  // ─── Invariant: PROVIDER_SLOT_TIMEOUT_MS >> QUEUE_TIMEOUT_MS ─────────────

  describe("PROVIDER_SLOT_TIMEOUT_MS safety invariant", () => {
    it("PROVIDER_SLOT_TIMEOUT_MS is at least 15 minutes (safely beyond longest phase)", () => {
      expect(PROVIDER_SLOT_TIMEOUT_MS).toBeGreaterThanOrEqual(15 * 60_000);
    });

    it("PROVIDER_SLOT_TIMEOUT_MS exceeds QUEUE_TIMEOUT_MS (3 min) by a large margin", () => {
      // QUEUE_TIMEOUT_MS = 180_000. Provider slot waiters must survive long phases.
      expect(PROVIDER_SLOT_TIMEOUT_MS).toBeGreaterThan(180_000 * 3);
    });
  });

  // ─── getProviderLimit — corrected default values ──────────────────────────

  describe("getProviderLimit — provider caps", () => {
    it("returns 3 for openai (only provider with a real burst/429 risk)", () => {
      expect(getProviderLimit("openai")).toBe(3);
    });

    it("returns MAX_CONCURRENT for anthropic (emergency/BYOK-only — no blunt cap)", () => {
      expect(getProviderLimit("anthropic")).toBe(MAX_CONCURRENT_DEFAULT);
    });

    it("returns MAX_CONCURRENT for gemini (fallback/BYOK provider — no blunt cap)", () => {
      expect(getProviderLimit("gemini")).toBe(MAX_CONCURRENT_DEFAULT);
    });

    it("returns MAX_CONCURRENT for unknown/future providers (no pre-emptive cap)", () => {
      expect(getProviderLimit("future-llm")).toBe(MAX_CONCURRENT_DEFAULT);
      expect(getProviderLimit("cohere")).toBe(MAX_CONCURRENT_DEFAULT);
      expect(getProviderLimit("mistral")).toBe(MAX_CONCURRENT_DEFAULT);
    });
  });

  // ─── OpenAI cap = 3 (the targeted burst prevention) ──────────────────────

  describe("OpenAI cap (3 slots) — three-user burst protection", () => {
    it("admits the first three callers immediately (filling the cap)", async () => {
      const r1 = await acquireProviderSlot("openai");
      const r2 = await acquireProviderSlot("openai");
      const r3 = await acquireProviderSlot("openai");
      expect(typeof r1).toBe("function");
      expect(typeof r2).toBe("function");
      expect(typeof r3).toBe("function");
      r1(); r2(); r3();
    });

    it("queues a fourth caller and does NOT admit it until a slot frees", async () => {
      const r1 = await acquireProviderSlot("openai");
      const r2 = await acquireProviderSlot("openai");
      const r3 = await acquireProviderSlot("openai");

      const order: string[] = [];
      const p4 = acquireProviderSlot("openai").then(release => {
        order.push("fourth_admitted");
        release();
      });

      // Let the event loop tick — fourth caller must still be queued
      await new Promise(res => setTimeout(res, 10));
      order.push("before_release");

      r1(); // free one slot
      await p4;

      expect(order).toEqual(["before_release", "fourth_admitted"]);
      r2(); r3();
    });

    it("releases admit immediately when a slot becomes free (work-conserving)", async () => {
      const r1 = await acquireProviderSlot("openai");
      const r2 = await acquireProviderSlot("openai");
      const r3 = await acquireProviderSlot("openai");

      let admitted = false;
      const p = acquireProviderSlot("openai").then(r => { admitted = true; r(); });

      await new Promise(res => setTimeout(res, 5));
      expect(admitted).toBe(false); // still waiting

      r1();
      await p;
      expect(admitted).toBe(true); // admitted immediately after release
      r2(); r3();
    });

    it("does NOT time out when the queued caller waits a moderate time before the slot frees", async () => {
      // This test verifies the work-conserving + no-false-timeout invariant.
      // A queued OpenAI call must succeed when the slot eventually opens.
      const r1 = await acquireProviderSlot("openai");
      const r2 = await acquireProviderSlot("openai");
      const r3 = await acquireProviderSlot("openai");

      let resolved = false;
      let rejected = false;
      const p = acquireProviderSlot("openai").then(r => { resolved = true; r(); }).catch(() => { rejected = true; });

      // Simulate a ~50 ms "wait" (represents a long phase at compressed test time)
      await new Promise(res => setTimeout(res, 50));
      expect(resolved).toBe(false); // still queued
      expect(rejected).toBe(false); // NOT timed out

      r1(); // release slot — queued caller should be admitted
      await p;

      expect(resolved).toBe(true);  // successfully admitted
      expect(rejected).toBe(false); // never failed
      r2(); r3();
    });

    it("times out quickly when an explicit short timeout is passed (for health probes)", async () => {
      const r1 = await acquireProviderSlot("openai");
      const r2 = await acquireProviderSlot("openai");
      const r3 = await acquireProviderSlot("openai");

      const t0 = Date.now();
      await expect(acquireProviderSlot("openai", 40)).rejects.toBeInstanceOf(ProviderCapTimeoutError);
      expect(Date.now() - t0).toBeGreaterThanOrEqual(30);
      expect(Date.now() - t0).toBeLessThan(500);

      r1(); r2(); r3();
    });

    it("FIFO: queued callers are admitted in the order they arrived", async () => {
      const r1 = await acquireProviderSlot("openai");
      const r2 = await acquireProviderSlot("openai");
      const r3 = await acquireProviderSlot("openai");

      const order: number[] = [];
      const waiters = [0, 1, 2, 3].map(i =>
        acquireProviderSlot("openai").then(r => { order.push(i); r(); })
      );

      await new Promise(res => setTimeout(res, 5));
      r1();
      await new Promise(res => setTimeout(res, 5));
      r2();
      await new Promise(res => setTimeout(res, 5));
      r3();
      await Promise.all(waiters);

      expect(order).toEqual([0, 1, 2, 3]);
    });
  });

  // ─── Anthropic: no blunt cap — long-phase safety ──────────────────────────

  describe("Anthropic: no blunt sub-limit (emergency/BYOK-only provider)", () => {
    it("admits more than 2 concurrent callers without queueing (no cap of 2)", async () => {
      // Regression: a previous version set Anthropic=2, which caused false failures
      // when two long-running phases each held an Anthropic slot for 8+ min.
      const r1 = await acquireProviderSlot("anthropic");
      const r2 = await acquireProviderSlot("anthropic");
      const r3 = await acquireProviderSlot("anthropic");
      const r4 = await acquireProviderSlot("anthropic");
      expect([r1, r2, r3, r4].every(r => typeof r === "function")).toBe(true);
      r1(); r2(); r3(); r4();
    });

    it("admits up to MAX_CONCURRENT callers without queueing any", async () => {
      const slots: (() => void)[] = [];
      for (let i = 0; i < MAX_CONCURRENT_DEFAULT; i++) {
        slots.push(await acquireProviderSlot("anthropic"));
      }
      expect(slots).toHaveLength(MAX_CONCURRENT_DEFAULT);
      for (const r of slots) r();
    });
  });

  // ─── Gemini: no blunt cap ─────────────────────────────────────────────────

  describe("Gemini: no blunt sub-limit (fallback/BYOK provider)", () => {
    it("admits more than 2 concurrent callers without queueing", async () => {
      const r1 = await acquireProviderSlot("gemini");
      const r2 = await acquireProviderSlot("gemini");
      const r3 = await acquireProviderSlot("gemini");
      const r4 = await acquireProviderSlot("gemini");
      expect([r1, r2, r3, r4].every(r => typeof r === "function")).toBe(true);
      r1(); r2(); r3(); r4();
    });
  });

  // ─── Unknown/future provider: no blunt pre-emptive cap ───────────────────

  describe("Unknown/future provider: no pre-emptive blunt cap", () => {
    it("admits more than 2 concurrent callers for an unknown provider", async () => {
      const r1 = await acquireProviderSlot("future-llm");
      const r2 = await acquireProviderSlot("future-llm");
      const r3 = await acquireProviderSlot("future-llm");
      expect([r1, r2, r3].every(r => typeof r === "function")).toBe(true);
      r1(); r2(); r3();
    });

    it("two different unknown provider strings have independent pools", async () => {
      // Saturate cohere's pool up to MAX_CONCURRENT — mistral must remain free
      const cohereSlots: (() => void)[] = [];
      for (let i = 0; i < MAX_CONCURRENT_DEFAULT; i++) {
        cohereSlots.push(await acquireProviderSlot("cohere"));
      }
      // mistral should still be instantly admitted (separate pool)
      const m1 = await acquireProviderSlot("mistral");
      const m2 = await acquireProviderSlot("mistral");
      expect(typeof m1).toBe("function");
      expect(typeof m2).toBe("function");
      for (const r of cohereSlots) r();
      m1(); m2();
    });
  });

  // ─── Cross-provider independence ──────────────────────────────────────────

  describe("Cross-provider independence", () => {
    it("saturating OpenAI (3 slots) does not block Anthropic", async () => {
      const oa1 = await acquireProviderSlot("openai");
      const oa2 = await acquireProviderSlot("openai");
      const oa3 = await acquireProviderSlot("openai");

      // OpenAI full — Anthropic must still admit freely
      const an1 = await acquireProviderSlot("anthropic");
      const an2 = await acquireProviderSlot("anthropic");
      const an3 = await acquireProviderSlot("anthropic");
      expect([an1, an2, an3].every(r => typeof r === "function")).toBe(true);

      oa1(); oa2(); oa3(); an1(); an2(); an3();
    });

    it("saturating OpenAI does not block Gemini", async () => {
      const oa1 = await acquireProviderSlot("openai");
      const oa2 = await acquireProviderSlot("openai");
      const oa3 = await acquireProviderSlot("openai");

      const g1 = await acquireProviderSlot("gemini");
      const g2 = await acquireProviderSlot("gemini");
      expect([g1, g2].every(r => typeof r === "function")).toBe(true);

      oa1(); oa2(); oa3(); g1(); g2();
    });

    it("saturating OpenAI does not block an unknown provider", async () => {
      const oa1 = await acquireProviderSlot("openai");
      const oa2 = await acquireProviderSlot("openai");
      const oa3 = await acquireProviderSlot("openai");

      const fu1 = await acquireProviderSlot("new-provider");
      const fu2 = await acquireProviderSlot("new-provider");
      expect([fu1, fu2].every(r => typeof r === "function")).toBe(true);

      oa1(); oa2(); oa3(); fu1(); fu2();
    });

    it("saturating all three named providers does not block other providers", async () => {
      const oa1 = await acquireProviderSlot("openai");
      const oa2 = await acquireProviderSlot("openai");
      const oa3 = await acquireProviderSlot("openai");
      const an1 = await acquireProviderSlot("anthropic");
      const g1  = await acquireProviderSlot("gemini");

      // Other providers must still be independent
      const x1 = await acquireProviderSlot("mystery-provider");
      const x2 = await acquireProviderSlot("mystery-provider");
      expect(typeof x1).toBe("function");
      expect(typeof x2).toBe("function");

      oa1(); oa2(); oa3(); an1(); g1(); x1(); x2();
    });
  });

  // ─── ProviderCapTimeoutError — retryable classification ───────────────────

  describe("ProviderCapTimeoutError — retryable for all providers", () => {
    it("classifies ProviderCapTimeoutError as retryable for openai", () => {
      const err = new ProviderCapTimeoutError("openai", 5_000);
      const cls = classifyProviderError(err);
      expect(cls.isRetryable).toBe(true);
      expect(cls.isCreditsExhausted).toBe(false);
      expect(cls.isAuthFailure).toBe(false);
      expect(cls.isRateLimited).toBe(false);
    });

    it("classifies ProviderCapTimeoutError as retryable for anthropic", () => {
      const err = new ProviderCapTimeoutError("anthropic", 5_000);
      const cls = classifyProviderError(err);
      expect(cls.isRetryable).toBe(true);
      expect(cls.isCreditsExhausted).toBe(false);
    });

    it("classifies ProviderCapTimeoutError as retryable for gemini", () => {
      const err = new ProviderCapTimeoutError("gemini", 5_000);
      const cls = classifyProviderError(err);
      expect(cls.isRetryable).toBe(true);
    });

    it("classifies ProviderCapTimeoutError as retryable for an unknown provider", () => {
      const err = new ProviderCapTimeoutError("future-llm", 5_000);
      const cls = classifyProviderError(err);
      expect(cls.isRetryable).toBe(true);
      expect(cls.isCreditsExhausted).toBe(false);
      expect(cls.isAuthFailure).toBe(false);
    });

    it("thrown error has the correct provider field and retryable flag", async () => {
      // Fill OpenAI cap (3) then trigger a timeout
      const r1 = await acquireProviderSlot("openai");
      const r2 = await acquireProviderSlot("openai");
      const r3 = await acquireProviderSlot("openai");
      try {
        await acquireProviderSlot("openai", 30);
        expect.fail("should have thrown ProviderCapTimeoutError");
      } catch (err) {
        expect(err).toBeInstanceOf(ProviderCapTimeoutError);
        expect((err as ProviderCapTimeoutError).provider).toBe("openai");
        expect((err as ProviderCapTimeoutError).retryable).toBe(true);
      } finally {
        r1(); r2(); r3();
      }
    });
  });

  // ─── Health probe short-timeout pattern ──────────────────────────────────

  describe("Health probe short-timeout pattern (explicit override)", () => {
    it("acquires immediately when provider has free slots (no wait)", async () => {
      const release = await acquireProviderSlot("openai", 5_000);
      expect(typeof release).toBe("function");
      release();
    });

    it("rejects quickly when OpenAI is full and a short timeout is passed", async () => {
      const r1 = await acquireProviderSlot("openai");
      const r2 = await acquireProviderSlot("openai");
      const r3 = await acquireProviderSlot("openai");

      const t0 = Date.now();
      await expect(acquireProviderSlot("openai", 30)).rejects.toBeInstanceOf(ProviderCapTimeoutError);
      expect(Date.now() - t0).toBeLessThan(500);

      r1(); r2(); r3();
    });

    it("short-timeout rejection does NOT corrupt the waiter queue", async () => {
      const r1 = await acquireProviderSlot("openai");
      const r2 = await acquireProviderSlot("openai");
      const r3 = await acquireProviderSlot("openai");

      // Probe times out and is removed from the queue
      await expect(acquireProviderSlot("openai", 30)).rejects.toBeInstanceOf(ProviderCapTimeoutError);

      // A new waiter should get the slot immediately when r1 releases
      let got = false;
      const p = acquireProviderSlot("openai").then(r => { got = true; r(); });
      r1();
      await p;
      expect(got).toBe(true);
      r2(); r3();
    });
  });

  // ─── 3-user burst: full production scenario ───────────────────────────────

  describe("3-user burst — full production scenario", () => {
    it("3 simultaneous sessions each acquire an OpenAI slot independently", async () => {
      // Models 3 real user sessions starting synthesis at the same time
      const slots: (() => void)[] = await Promise.all([
        acquireProviderSlot("openai"),
        acquireProviderSlot("openai"),
        acquireProviderSlot("openai"),
      ]);
      expect(slots).toHaveLength(3);
      for (const r of slots) r();
    });

    it("4th session queues behind 3 simultaneous sessions and is admitted after one finishes", async () => {
      const [r1, r2, r3] = await Promise.all([
        acquireProviderSlot("openai"),
        acquireProviderSlot("openai"),
        acquireProviderSlot("openai"),
      ]);

      const admitTimes: number[] = [];
      const t0 = Date.now();

      const session4 = acquireProviderSlot("openai").then(r => {
        admitTimes.push(Date.now() - t0);
        r();
      });

      await new Promise(res => setTimeout(res, 20));
      expect(admitTimes).toHaveLength(0); // still queued

      r1(); // free one slot
      await session4;

      expect(admitTimes).toHaveLength(1);
      expect(admitTimes[0]).toBeGreaterThan(15); // waited for r1 to release
      r2(); r3();
    });

    it("all four sessions eventually complete with no false failures", async () => {
      const completed: number[] = [];

      const runSession = async (id: number, releaseDelay: number) => {
        const release = await acquireProviderSlot("openai");
        await new Promise(res => setTimeout(res, releaseDelay));
        completed.push(id);
        release();
      };

      await Promise.all([
        runSession(1, 10),
        runSession(2, 10),
        runSession(3, 10),
        runSession(4, 10), // queues behind sessions 1-3
      ]);

      expect(completed.sort()).toEqual([1, 2, 3, 4]);
    });
  });

  // ─── Concurrent load across all provider pools ────────────────────────────

  describe("Concurrent load across all provider pools", () => {
    it("OpenAI fills at 3; all other named providers accept many more", async () => {
      // Fill OpenAI, then show other providers still have capacity
      const oa1 = await acquireProviderSlot("openai");
      const oa2 = await acquireProviderSlot("openai");
      const oa3 = await acquireProviderSlot("openai");

      // Should admit without queueing (each has MAX_CONCURRENT capacity)
      const anSlots: (() => void)[] = [];
      const gSlots: (() => void)[] = [];
      for (let i = 0; i < 4; i++) {
        anSlots.push(await acquireProviderSlot("anthropic"));
        gSlots.push(await acquireProviderSlot("gemini"));
      }

      expect(anSlots).toHaveLength(4);
      expect(gSlots).toHaveLength(4);

      oa1(); oa2(); oa3();
      for (const r of [...anSlots, ...gSlots]) r();
    });

    it("9 concurrent calls across openai(3) + anthropic(3) + gemini(3) all admitted without deadlock", async () => {
      const slots: (() => void)[] = [];
      const providers = [
        ...Array(3).fill("openai"),
        ...Array(3).fill("anthropic"),
        ...Array(3).fill("gemini"),
      ];
      for (const p of providers) {
        slots.push(await acquireProviderSlot(p));
      }
      expect(slots).toHaveLength(9);
      for (const release of slots) release();
    });

    it("a burst of 12 calls across 4 providers completes via FIFO queuing", async () => {
      const completed: string[] = [];
      const providers = ["openai", "anthropic", "gemini", "future-provider"];

      const tasks = providers.flatMap(p =>
        Array(3).fill(null).map((_, i) =>
          acquireProviderSlot(p, 2_000).then(r => {
            completed.push(`${p}-${i}`);
            r();
          })
        )
      );

      await Promise.all(tasks);
      expect(completed).toHaveLength(12);
      for (const p of providers) {
        expect(completed.filter(c => c.startsWith(p))).toHaveLength(3);
      }
    });
  });
});
