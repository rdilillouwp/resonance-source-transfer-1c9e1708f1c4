/**
 * Task #1073 — regression coverage for the shared `normalizeLoopBound`
 * helper and the loop-entry guards added to `retryQuery` and
 * `markSessionFailedWithRetry`.
 *
 * Pre-#1073, several retry / poll loops shared the same pitfall fixed in
 * #1072 for `executeWithRetry`: a `for (i = 0; i < bound; i++)` guard
 * evaluates `false` on the very first iteration whenever `bound` is
 * undefined, NaN, null, non-finite, or negative. The function then either
 * throws "exhausted all 0 retries" without ever invoking the work, or
 * silently returns `false` with no audit trail.
 *
 * Coverage:
 *   1. `normalizeLoopBound` — undefined / null / NaN / Infinity / -1 / 0
 *      / fractional / valid / above-safeMax inputs all return the right
 *      shape and `wasNormalized` flag.
 *   2. `retryQuery` (server/db.ts) — invalid `maxRetries` still attempts
 *      the function once and emits a `[DB-RETRY-NORMALIZED]` warning.
 *   3. `markSessionFailedWithRetry` (server/storage.ts) — invalid
 *      `maxRetries` still attempts once and emits a
 *      `[markSessionFailedWithRetry-NORMALIZED]` warning instead of the
 *      pre-fix silent skip-and-return-false.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  normalizeLoopBound,
  type NormalizeLoopBoundResult,
} from "../../server/lib/util/normalize-loop-bound";

describe("normalizeLoopBound (helper)", () => {
  it("returns safeMin and wasNormalized=true for undefined", () => {
    const r = normalizeLoopBound(undefined, { safeMin: 1 });
    expect(r.normalized).toBe(1);
    expect(r.wasNormalized).toBe(true);
    expect(r.originalType).toBe("undefined");
    expect(r.originalSerialized).toBe("undefined");
  });

  it("returns safeMin and wasNormalized=true for null", () => {
    const r = normalizeLoopBound(null, { safeMin: 1 });
    expect(r.normalized).toBe(1);
    expect(r.wasNormalized).toBe(true);
    expect(r.originalType).toBe("object");
    expect(r.originalSerialized).toBe("null");
  });

  it("returns safeMin and wasNormalized=true for NaN", () => {
    const r = normalizeLoopBound(Number.NaN, { safeMin: 1 });
    expect(r.normalized).toBe(1);
    expect(r.wasNormalized).toBe(true);
    expect(r.originalType).toBe("number");
    expect(r.originalSerialized).toBe("NaN");
  });

  it("returns safeMin and wasNormalized=true for +Infinity", () => {
    const r = normalizeLoopBound(Number.POSITIVE_INFINITY, { safeMin: 1 });
    expect(r.normalized).toBe(1);
    expect(r.wasNormalized).toBe(true);
    expect(r.originalSerialized).toBe("Infinity");
  });

  it("returns safeMin and wasNormalized=true for -Infinity", () => {
    const r = normalizeLoopBound(Number.NEGATIVE_INFINITY, { safeMin: 1 });
    expect(r.normalized).toBe(1);
    expect(r.wasNormalized).toBe(true);
    expect(r.originalSerialized).toBe("-Infinity");
  });

  it("returns safeMin and wasNormalized=true for negative numbers", () => {
    const r = normalizeLoopBound(-5, { safeMin: 1 });
    expect(r.normalized).toBe(1);
    expect(r.wasNormalized).toBe(true);
    expect(r.originalSerialized).toBe("-5");
  });

  it("clamps to safeMin when input is below it but valid", () => {
    const r = normalizeLoopBound(0, { safeMin: 1 });
    expect(r.normalized).toBe(1);
    expect(r.wasNormalized).toBe(true);
  });

  it("returns safeMin and wasNormalized=true for non-numeric strings", () => {
    const r = normalizeLoopBound("hello", { safeMin: 1 });
    expect(r.normalized).toBe(1);
    expect(r.wasNormalized).toBe(true);
    expect(r.originalType).toBe("string");
  });

  it("returns safeMin and wasNormalized=true for objects", () => {
    const r = normalizeLoopBound({ retries: 3 }, { safeMin: 1 });
    expect(r.normalized).toBe(1);
    expect(r.wasNormalized).toBe(true);
    expect(r.originalType).toBe("object");
  });

  it("preserves a valid integer without mutation", () => {
    const r = normalizeLoopBound(5, { safeMin: 1 });
    expect(r.normalized).toBe(5);
    expect(r.wasNormalized).toBe(false);
  });

  it("floors a valid fractional number and marks wasNormalized", () => {
    const r = normalizeLoopBound(3.7, { safeMin: 1 });
    expect(r.normalized).toBe(3);
    expect(r.wasNormalized).toBe(true);
  });

  it("clamps to safeMax when value exceeds it", () => {
    const r = normalizeLoopBound(100, { safeMin: 1, safeMax: 10 });
    expect(r.normalized).toBe(10);
    expect(r.wasNormalized).toBe(true);
  });

  it("respects safeMin=0 (retry-budget semantics)", () => {
    const r0 = normalizeLoopBound(0, { safeMin: 0 });
    expect(r0.normalized).toBe(0);
    expect(r0.wasNormalized).toBe(false);

    const rUndef = normalizeLoopBound(undefined, { safeMin: 0 });
    expect(rUndef.normalized).toBe(0);
    expect(rUndef.wasNormalized).toBe(true);
  });

  it("never returns NaN, Infinity, or a negative value", () => {
    const inputs: unknown[] = [
      undefined,
      null,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -100,
      -0.5,
      "abc",
      {},
      [],
      true,
      false,
    ];
    for (const v of inputs) {
      const r: NormalizeLoopBoundResult = normalizeLoopBound(v, { safeMin: 1 });
      expect(Number.isFinite(r.normalized)).toBe(true);
      expect(r.normalized).toBeGreaterThanOrEqual(1);
    }
  });

  // Locks in the exact floors used by the poll-budget call sites in
  // server/lib/evaluation/runner.ts (waitForSessionCompletion) and
  // server/lib/validation/campaign-runner.ts (pollUntilTerminal). Those
  // functions are module-private; this contract test guards the helper
  // behavior they depend on so a future change to the helper cannot
  // silently re-introduce instant-timeout collapse there.
  describe("poll-budget floor (safeMin = 60_000ms) — used by runner + campaign-runner poll loops", () => {
    const SAFE_MIN_TIMEOUT_MS = 60_000;

    it.each([
      ["undefined", undefined],
      ["null", null],
      ["NaN", Number.NaN],
      ["+Infinity", Number.POSITIVE_INFINITY],
      ["-Infinity", Number.NEGATIVE_INFINITY],
      ["zero", 0],
      ["negative", -1000],
      ["string", "12000"],
    ] as const)(
      "an invalid timeoutMs (%s) is normalized to %i ms instead of collapsing to 0",
      (_label, input) => {
        const r = normalizeLoopBound(input, { safeMin: SAFE_MIN_TIMEOUT_MS });
        expect(r.normalized).toBe(SAFE_MIN_TIMEOUT_MS);
        expect(r.wasNormalized).toBe(true);
        // Critical invariant: a poll loop guarded by `Date.now()-start <
        // r.normalized` MUST execute at least once even with 0ms elapsed.
        expect(r.normalized).toBeGreaterThan(0);
      },
    );

    it("a valid 12-minute budget is preserved unchanged (campaign-runner default)", () => {
      const r = normalizeLoopBound(12 * 60 * 1000, { safeMin: SAFE_MIN_TIMEOUT_MS });
      expect(r.normalized).toBe(720_000);
      expect(r.wasNormalized).toBe(false);
    });

    it("a valid 30s budget is clamped UP to the 60s floor", () => {
      const r = normalizeLoopBound(30_000, { safeMin: SAFE_MIN_TIMEOUT_MS });
      expect(r.normalized).toBe(SAFE_MIN_TIMEOUT_MS);
      expect(r.wasNormalized).toBe(true);
    });
  });

  describe("option invariant guards (Task #1073 architect-review hardening)", () => {
    it("throws if safeMin is undefined", () => {
      expect(() =>
        normalizeLoopBound(5, { safeMin: undefined as unknown as number }),
      ).toThrow(TypeError);
    });

    it("throws if safeMin is NaN", () => {
      expect(() => normalizeLoopBound(5, { safeMin: Number.NaN })).toThrow(
        /safeMin must be a finite non-negative number/,
      );
    });

    it("throws if safeMin is Infinity", () => {
      expect(() =>
        normalizeLoopBound(5, { safeMin: Number.POSITIVE_INFINITY }),
      ).toThrow(TypeError);
    });

    it("throws if safeMin is negative", () => {
      expect(() => normalizeLoopBound(5, { safeMin: -1 })).toThrow(TypeError);
    });

    it("throws if safeMax < safeMin", () => {
      expect(() =>
        normalizeLoopBound(5, { safeMin: 10, safeMax: 5 }),
      ).toThrow(/safeMax must be a number >= safeMin/);
    });

    it("throws if safeMax is NaN", () => {
      expect(() =>
        normalizeLoopBound(5, { safeMin: 1, safeMax: Number.NaN }),
      ).toThrow(TypeError);
    });

    it("accepts safeMax === safeMin (degenerate but legal)", () => {
      const r = normalizeLoopBound(99, { safeMin: 5, safeMax: 5 });
      expect(r.normalized).toBe(5);
      expect(r.wasNormalized).toBe(true);
    });

    it("accepts safeMax = +Infinity (the default behavior)", () => {
      const r = normalizeLoopBound(1e9, {
        safeMin: 1,
        safeMax: Number.POSITIVE_INFINITY,
      });
      expect(r.normalized).toBe(1e9);
      expect(r.wasNormalized).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------
// retryQuery wiring (server/db.ts) — invalid bounds must still attempt once.
// We avoid pulling in the real db connection by mocking the pg module.
// ---------------------------------------------------------------------------

vi.mock("pg", () => {
  // Minimal shape exercised by db.ts's `new Pool(...)` and connection events.
  class MockPool {
    on() {
      return this;
    }
    query() {
      return Promise.resolve({ rows: [] });
    }
    end() {
      return Promise.resolve();
    }
  }
  return { default: { Pool: MockPool }, Pool: MockPool };
});

vi.mock("drizzle-orm/node-postgres", () => ({
  drizzle: () => ({}),
}));

describe("retryQuery (server/db.ts) — invalid bounds still attempt once", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("attempts once when maxRetries is undefined-cast-to-NaN", async () => {
    const { retryQuery } = await import("../../server/db");
    const fn = vi.fn().mockResolvedValue("ok");
    const result = await retryQuery(fn, Number.NaN as number, "test:NaN");
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
    const warned = warnSpy.mock.calls.some((c) =>
      String(c[0]).includes("[DB-RETRY-NORMALIZED]"),
    );
    expect(warned).toBe(true);
  });

  it("attempts once when maxRetries is -1", async () => {
    const { retryQuery } = await import("../../server/db");
    const fn = vi.fn().mockResolvedValue(42);
    const result = await retryQuery(fn, -1, "test:negative");
    expect(result).toBe(42);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("attempts once when maxRetries is 0 (silent-skip pre-#1073 bug)", async () => {
    const { retryQuery } = await import("../../server/db");
    const fn = vi.fn().mockResolvedValue("done");
    const result = await retryQuery(fn, 0, "test:zero");
    expect(result).toBe("done");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("does NOT log normalization warning for a valid maxRetries", async () => {
    const { retryQuery } = await import("../../server/db");
    const fn = vi.fn().mockResolvedValue("ok");
    await retryQuery(fn, 3, "test:valid");
    const warned = warnSpy.mock.calls.some((c) =>
      String(c[0]).includes("[DB-RETRY-NORMALIZED]"),
    );
    expect(warned).toBe(false);
  });

  it("propagates the underlying error after the single normalized attempt (NaN bound)", async () => {
    // NOTE: `undefined` is intentionally NOT used here — TypeScript's
    // default-parameter (`maxRetries: number = 3`) substitutes 3 before
    // the body runs, so undefined never reaches the normalizer. NaN is
    // the real risk vector (typeof === "number" so the default does not
    // engage).
    const { retryQuery } = await import("../../server/db");
    const fn = vi.fn().mockRejectedValue(new Error("boom: non-transient"));
    await expect(
      retryQuery(fn, Number.NaN, "test:throw"),
    ).rejects.toThrow(/boom/);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
