/**
 * Task #1075 — regression coverage for `getSynthesisBudget`'s
 * defense-in-depth clamp against unknown `GovernorTier` values.
 *
 * Background: `final-answer-synthesizer.ts` reads its attempt cap from
 * `getSynthesisBudget(governorTier).maxAttempts` and four downstream
 * guards then compare via `attemptCount >= governorMaxAttempts`. If any
 * future refactor allowed a non-union string to reach the lookup, the
 * pre-#1075 code returned `undefined.maxAttempts === undefined` and
 * `number >= undefined` is always `false` — so every budget guard would
 * silently pass through. That is the same shape as the #1072 silent-skip
 * bug, just defended today only by TypeScript at compile time.
 *
 * Coverage:
 *   1. Known tiers ("LOW" | "MEDIUM" | "HIGH") return their declared
 *      budgets unchanged and emit no audit row.
 *   2. An off-union tier value (cast through `as unknown as GovernorTier`)
 *      clamps to the documented safe default (LOW), still returns a
 *      finite `maxAttempts`, and emits a `synthesis_tier_normalized`
 *      audit row when a sessionId is provided.
 *   3. The same clamp happens silently (no audit row) when no sessionId
 *      is plumbed in — so call sites without a session aren't penalized.
 *   4. Other off-union shapes (empty string, undefined, null cast through
 *      the type) all clamp to the same safe default rather than throwing
 *      or returning a budget with `undefined.maxAttempts`.
 *   5. The returned budget is a fresh copy — mutating the result does
 *      not corrupt the module-scoped `TIER_SYNTHESIS_BUDGETS` table.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

const logSessionEventMock = vi.fn().mockResolvedValue(undefined);

vi.mock("../../server/lib/runtime/audit-logger", async () => {
  const actual = await vi.importActual<
    typeof import("../../server/lib/runtime/audit-logger")
  >("../../server/lib/runtime/audit-logger");
  return {
    ...actual,
    logSessionEvent: (...args: unknown[]) => logSessionEventMock(...args),
  };
});

import {
  getSynthesisBudget,
  TIER_SYNTHESIS_BUDGETS,
  SAFE_DEFAULT_SYNTHESIS_TIER,
  type GovernorTier,
} from "../../server/lib/runtime/execution-governor";

async function flushAsyncLogger(): Promise<void> {
  // `getSynthesisBudget` invokes `logSessionEvent(...).catch(...)`
  // synchronously but does not `await` the returned promise (the
  // caller must not be blocked on advisory audit logging). Drain the
  // microtask queue so the mocked `logSessionEvent` call has been
  // observed before assertions run. Two `await Promise.resolve()` ticks
  // are enough to settle both the call itself and its chained `.catch`.
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  logSessionEventMock.mockClear();
});

describe("getSynthesisBudget — Task #1075 unknown-tier clamp", () => {
  it("returns the declared LOW budget unchanged for tier='LOW'", () => {
    const b = getSynthesisBudget("LOW");
    expect(b).toEqual(TIER_SYNTHESIS_BUDGETS.LOW);
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns the declared MEDIUM budget unchanged for tier='MEDIUM'", () => {
    const b = getSynthesisBudget("MEDIUM");
    expect(b).toEqual(TIER_SYNTHESIS_BUDGETS.MEDIUM);
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns the declared HIGH budget unchanged for tier='HIGH'", () => {
    const b = getSynthesisBudget("HIGH");
    expect(b).toEqual(TIER_SYNTHESIS_BUDGETS.HIGH);
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("clamps an off-union string to the safe default LOW and emits the audit row", async () => {
    const b = getSynthesisBudget(
      "EXTREME" as unknown as GovernorTier,
      { sessionId: 12345 },
    );

    // Clamp must produce a finite, defined maxAttempts so the downstream
    // `attemptCount >= governorMaxAttempts` guards in
    // final-answer-synthesizer.ts cannot silently pass through.
    expect(b).toEqual(TIER_SYNTHESIS_BUDGETS[SAFE_DEFAULT_SYNTHESIS_TIER]);
    expect(typeof b.maxAttempts).toBe("number");
    expect(Number.isFinite(b.maxAttempts)).toBe(true);
    expect(b.maxAttempts).toBeGreaterThan(0);
    expect(SAFE_DEFAULT_SYNTHESIS_TIER).toBe("LOW");

    await flushAsyncLogger();

    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const [sid, action, details] = logSessionEventMock.mock.calls[0];
    expect(sid).toBe(12345);
    expect(action).toBe("synthesis_tier_normalized");
    expect(details).toMatchObject({
      originalTier: "EXTREME",
      originalTierType: "string",
      normalizedTier: "LOW",
      normalizedMaxAttempts: TIER_SYNTHESIS_BUDGETS.LOW.maxAttempts,
      normalizedPolicy: TIER_SYNTHESIS_BUDGETS.LOW.policy,
    });
    expect(typeof (details as Record<string, unknown>).reason).toBe("string");
  });

  it("still clamps without emitting an audit row when no sessionId is provided", async () => {
    const b = getSynthesisBudget("bogus" as unknown as GovernorTier);
    expect(b).toEqual(TIER_SYNTHESIS_BUDGETS[SAFE_DEFAULT_SYNTHESIS_TIER]);
    expect(typeof b.maxAttempts).toBe("number");
    expect(b.maxAttempts).toBeGreaterThan(0);

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("clamps undefined cast through the type without throwing", async () => {
    const b = getSynthesisBudget(
      undefined as unknown as GovernorTier,
      { sessionId: 7 },
    );
    expect(b).toEqual(TIER_SYNTHESIS_BUDGETS[SAFE_DEFAULT_SYNTHESIS_TIER]);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalTierType).toBe("undefined");
    expect(details.normalizedTier).toBe("LOW");
  });

  it("clamps null cast through the type without throwing", async () => {
    const b = getSynthesisBudget(
      null as unknown as GovernorTier,
      { sessionId: 8 },
    );
    expect(b).toEqual(TIER_SYNTHESIS_BUDGETS[SAFE_DEFAULT_SYNTHESIS_TIER]);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalTierType).toBe("object");
    expect(details.normalizedTier).toBe("LOW");
  });

  it("clamps the empty string cast through the type", async () => {
    const b = getSynthesisBudget(
      "" as unknown as GovernorTier,
      { sessionId: 9 },
    );
    expect(b).toEqual(TIER_SYNTHESIS_BUDGETS[SAFE_DEFAULT_SYNTHESIS_TIER]);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalTier).toBe("");
    expect(details.originalTierType).toBe("string");
  });

  it("ignores a non-finite sessionId (NaN) and still clamps", async () => {
    const b = getSynthesisBudget(
      "WAT" as unknown as GovernorTier,
      { sessionId: Number.NaN },
    );
    expect(b).toEqual(TIER_SYNTHESIS_BUDGETS[SAFE_DEFAULT_SYNTHESIS_TIER]);

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns a fresh copy — mutating the result does not corrupt the table", () => {
    const b1 = getSynthesisBudget("HIGH");
    b1.maxAttempts = 9_999;
    const b2 = getSynthesisBudget("HIGH");
    expect(b2.maxAttempts).toBe(TIER_SYNTHESIS_BUDGETS.HIGH.maxAttempts);
    expect(TIER_SYNTHESIS_BUDGETS.HIGH.maxAttempts).not.toBe(9_999);
  });

  it("returns a fresh copy on the clamp path too", () => {
    const b1 = getSynthesisBudget("ZZZ" as unknown as GovernorTier);
    b1.maxAttempts = 9_999;
    const b2 = getSynthesisBudget("ZZZ" as unknown as GovernorTier);
    expect(b2.maxAttempts).toBe(
      TIER_SYNTHESIS_BUDGETS[SAFE_DEFAULT_SYNTHESIS_TIER].maxAttempts,
    );
  });
});
