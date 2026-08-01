/**
 * Universal provider concurrency cap — regression suite.
 *
 * Verifies that EVERY configured provider (OpenAI, Anthropic, Gemini) and any
 * future/unknown provider is subject to the same per-provider slot enforcement
 * with no bypass path. Also covers:
 *   - ProviderCapTimeoutError is classified as retryable
 *   - Health probe short-timeout pattern
 *   - Cross-provider independence (saturating one doesn't stall others)
 *   - Concurrent load across all four provider buckets
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  acquireProviderSlot,
  getProviderLimit,
  resetProviderCapForTesting,
  ProviderCapTimeoutError,
} from "../../server/lib/runtime/concurrency-throttle";
import { classifyProviderError } from "../../server/lib/runtime/providers/index";

describe("Universal provider concurrency cap", () => {
  beforeEach(() => resetProviderCapForTesting());
  afterEach(() => resetProviderCapForTesting());

  // ─── getProviderLimit ─────────────────────────────────────────────────────

  describe("getProviderLimit — configured and default values", () => {
    it("returns 3 for openai", () => {
      expect(getProviderLimit("openai")).toBe(3);
    });

    it("returns 2 for anthropic", () => {
      expect(getProviderLimit("anthropic")).toBe(2);
    });

    it("returns 2 for gemini", () => {
      expect(getProviderLimit("gemini")).toBe(2);
    });

    it("returns DEFAULT_PROVIDER_CAP (2) for an unknown/future provider", () => {
      expect(getProviderLimit("future-llm")).toBe(2);
      expect(getProviderLimit("cohere")).toBe(2);
      expect(getProviderLimit("mistral")).toBe(2);
    });
  });

  // ─── Anthropic cap = 2 ───────────────────────────────────────────────────

  describe("Anthropic cap (default 2)", () => {
    it("admits the first two callers immediately", async () => {
      const r1 = await acquireProviderSlot("anthropic");
      const r2 = await acquireProviderSlot("anthropic");
      expect(typeof r1).toBe("function");
      expect(typeof r2).toBe("function");
      r1(); r2();
    });

    it("queues a third concurrent caller until a slot is released", async () => {
      const r1 = await acquireProviderSlot("anthropic");
      const r2 = await acquireProviderSlot("anthropic");
      const order: string[] = [];

      const p3 = acquireProviderSlot("anthropic").then(release => {
        order.push("third_admitted");
        release();
      });

      await new Promise(res => setTimeout(res, 10));
      order.push("before_release");
      r1();
      await p3;

      expect(order).toEqual(["before_release", "third_admitted"]);
      r2();
    });

    it("times out when cap is held and no slot freed before custom timeout", async () => {
      const r1 = await acquireProviderSlot("anthropic");
      const r2 = await acquireProviderSlot("anthropic");

      const t0 = Date.now();
      await expect(acquireProviderSlot("anthropic", 50)).rejects.toThrow(ProviderCapTimeoutError);
      expect(Date.now() - t0).toBeGreaterThanOrEqual(40);
      expect(Date.now() - t0).toBeLessThan(500);

      r1(); r2();
    });
  });

  // ─── Gemini cap = 2 ──────────────────────────────────────────────────────

  describe("Gemini cap (default 2)", () => {
    it("admits the first two callers immediately", async () => {
      const r1 = await acquireProviderSlot("gemini");
      const r2 = await acquireProviderSlot("gemini");
      r1(); r2();
    });

    it("queues a third concurrent caller and unblocks on release", async () => {
      const r1 = await acquireProviderSlot("gemini");
      const r2 = await acquireProviderSlot("gemini");

      let admitted = false;
      const p = acquireProviderSlot("gemini").then(r => { admitted = true; r(); });

      await new Promise(res => setTimeout(res, 10));
      expect(admitted).toBe(false); // still waiting

      r1();
      await p;
      expect(admitted).toBe(true);
      r2();
    });
  });

  // ─── Unknown/future provider cap = DEFAULT_PROVIDER_CAP (2) ─────────────

  describe("Unknown/future provider default cap (2)", () => {
    it("admits up to DEFAULT_PROVIDER_CAP concurrently for an unknown provider", async () => {
      const r1 = await acquireProviderSlot("future-llm");
      const r2 = await acquireProviderSlot("future-llm");
      expect(typeof r1).toBe("function");
      expect(typeof r2).toBe("function");
      r1(); r2();
    });

    it("queues beyond DEFAULT_PROVIDER_CAP for an unknown provider", async () => {
      const r1 = await acquireProviderSlot("future-llm");
      const r2 = await acquireProviderSlot("future-llm");

      let admitted = false;
      const p = acquireProviderSlot("future-llm", 200).then(r => { admitted = true; r(); });

      await new Promise(res => setTimeout(res, 10));
      expect(admitted).toBe(false);

      r1();
      await p;
      expect(admitted).toBe(true);
      r2();
    });

    it("two different unknown provider strings have independent caps", async () => {
      const cohere1 = await acquireProviderSlot("cohere");
      const cohere2 = await acquireProviderSlot("cohere");
      // mistral should still be free even though cohere is at cap
      const mistral1 = await acquireProviderSlot("mistral");
      const mistral2 = await acquireProviderSlot("mistral");
      expect(typeof mistral1).toBe("function");
      expect(typeof mistral2).toBe("function");
      cohere1(); cohere2(); mistral1(); mistral2();
    });
  });

  // ─── Cross-provider independence ──────────────────────────────────────────

  describe("Cross-provider independence", () => {
    it("saturating OpenAI (3 slots) does not block Anthropic (2 slots)", async () => {
      const oa1 = await acquireProviderSlot("openai");
      const oa2 = await acquireProviderSlot("openai");
      const oa3 = await acquireProviderSlot("openai");

      // OpenAI is full — Anthropic must still have 2 free slots
      const an1 = await acquireProviderSlot("anthropic");
      const an2 = await acquireProviderSlot("anthropic");
      expect(typeof an1).toBe("function");
      expect(typeof an2).toBe("function");

      oa1(); oa2(); oa3(); an1(); an2();
    });

    it("saturating Anthropic does not block Gemini", async () => {
      const an1 = await acquireProviderSlot("anthropic");
      const an2 = await acquireProviderSlot("anthropic");

      const g1 = await acquireProviderSlot("gemini");
      const g2 = await acquireProviderSlot("gemini");
      expect(typeof g1).toBe("function");
      expect(typeof g2).toBe("function");

      an1(); an2(); g1(); g2();
    });

    it("saturating all three known providers does not block an unknown provider", async () => {
      const oa1 = await acquireProviderSlot("openai");
      const oa2 = await acquireProviderSlot("openai");
      const oa3 = await acquireProviderSlot("openai");
      const an1 = await acquireProviderSlot("anthropic");
      const an2 = await acquireProviderSlot("anthropic");
      const g1  = await acquireProviderSlot("gemini");
      const g2  = await acquireProviderSlot("gemini");

      const fu1 = await acquireProviderSlot("new-provider");
      const fu2 = await acquireProviderSlot("new-provider");
      expect(typeof fu1).toBe("function");
      expect(typeof fu2).toBe("function");

      oa1(); oa2(); oa3(); an1(); an2(); g1(); g2(); fu1(); fu2();
    });
  });

  // ─── ProviderCapTimeoutError classification ───────────────────────────────

  describe("ProviderCapTimeoutError — retryable classification", () => {
    it("classifies ProviderCapTimeoutError as retryable for anthropic", () => {
      const err = new ProviderCapTimeoutError("anthropic", 50);
      const cls = classifyProviderError(err);
      expect(cls.isRetryable).toBe(true);
      expect(cls.isCreditsExhausted).toBe(false);
      expect(cls.isAuthFailure).toBe(false);
      expect(cls.isRateLimited).toBe(false);
    });

    it("classifies ProviderCapTimeoutError as retryable for openai", () => {
      const err = new ProviderCapTimeoutError("openai", 180_000);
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

    it("error thrown by acquireProviderSlot has the correct provider field", async () => {
      const r1 = await acquireProviderSlot("anthropic");
      const r2 = await acquireProviderSlot("anthropic");
      try {
        await acquireProviderSlot("anthropic", 30);
        expect.fail("should have thrown ProviderCapTimeoutError");
      } catch (err) {
        expect(err).toBeInstanceOf(ProviderCapTimeoutError);
        expect((err as ProviderCapTimeoutError).provider).toBe("anthropic");
        expect((err as ProviderCapTimeoutError).retryable).toBe(true);
      } finally {
        r1(); r2();
      }
    });
  });

  // ─── Health probe short-timeout pattern ──────────────────────────────────

  describe("Health probe short-timeout pattern (5 s window)", () => {
    it("acquires immediately when provider has free slots", async () => {
      const release = await acquireProviderSlot("openai", 5_000);
      expect(typeof release).toBe("function");
      release();
    });

    it("rejects quickly when provider is full (short timeout)", async () => {
      const r1 = await acquireProviderSlot("gemini");
      const r2 = await acquireProviderSlot("gemini");

      const t0 = Date.now();
      await expect(acquireProviderSlot("gemini", 30)).rejects.toBeInstanceOf(ProviderCapTimeoutError);
      expect(Date.now() - t0).toBeLessThan(500);

      r1(); r2();
    });

    it("short-timeout rejection does not corrupt the waiter queue (next release drains correctly)", async () => {
      const r1 = await acquireProviderSlot("gemini");
      const r2 = await acquireProviderSlot("gemini");

      // This probe times out and is removed from the queue
      await expect(acquireProviderSlot("gemini", 30)).rejects.toBeInstanceOf(ProviderCapTimeoutError);

      // A new waiter after the probe is gone should get the slot when r1 releases
      let got = false;
      const p = acquireProviderSlot("gemini").then(r => { got = true; r(); });
      r1();
      await p;
      expect(got).toBe(true);
      r2();
    });
  });

  // ─── Concurrent load across all four provider buckets ────────────────────

  describe("Concurrent load across all provider buckets simultaneously", () => {
    it("all providers can fill their caps at once without deadlock (9 slots)", async () => {
      // OpenAI=3, Anthropic=2, Gemini=2, Unknown=2 → 9 total
      const slots: (() => void)[] = [];
      const providers = [
        ...Array(3).fill("openai"),
        ...Array(2).fill("anthropic"),
        ...Array(2).fill("gemini"),
        ...Array(2).fill("new-provider"),
      ];
      for (const p of providers) {
        slots.push(await acquireProviderSlot(p));
      }
      expect(slots).toHaveLength(9);
      for (const release of slots) release();
    });

    it("a burst of 12 calls (3 per provider) completes fully via FIFO queuing", async () => {
      const completed: string[] = [];
      const providers = ["openai", "anthropic", "gemini", "new-provider"];

      const tasks = providers.flatMap(p =>
        Array(3).fill(null).map((_, i) =>
          acquireProviderSlot(p, 500).then(r => {
            completed.push(`${p}-${i}`);
            r();
          })
        )
      );

      await Promise.all(tasks);
      expect(completed).toHaveLength(12);
      // Every provider's tag must appear exactly 3 times
      for (const p of providers) {
        expect(completed.filter(c => c.startsWith(p))).toHaveLength(3);
      }
    });

    it("FIFO order is preserved within the same provider under load", async () => {
      const order: number[] = [];
      const r1 = await acquireProviderSlot("anthropic");
      const r2 = await acquireProviderSlot("anthropic");

      // Queue 5 more waiters in order
      const waiters = Array(5).fill(null).map((_, i) =>
        acquireProviderSlot("anthropic", 500).then(r => { order.push(i); r(); })
      );

      // Release original slots one by one to drain
      r1();
      await new Promise(res => setTimeout(res, 5));
      r2();
      await Promise.all(waiters);

      // FIFO: order must be [0, 1, 2, 3, 4]
      expect(order).toEqual([0, 1, 2, 3, 4]);
    });
  });
});
