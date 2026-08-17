/**
 * Task #1076 — regression coverage for `getExecutionBudget` and
 * `checkBudgetExceeded`'s defense-in-depth clamp against unknown
 * `GovernorTier` values.
 *
 * Background: `execution-governor.ts` exposes two `Record<GovernorTier,
 * ExecutionBudget>`-driven entry points used at the runtime hot path:
 *
 *   - `getExecutionBudget(tier, routeProfile?)` — returns
 *     `{ ...TIER_BUDGETS[tier] }`. The spread is the silent-degrade
 *     instance: `{ ...undefined } === {}`, so a non-union `tier` would
 *     have produced a typed-as-`ExecutionBudget` empty object whose
 *     `maxCalls` and `maxTimeMs` are both `undefined`. Every downstream
 *     `count > budget.maxCalls` guard would then evaluate to `false`
 *     (the same shape as the #1072 silent-skip bug).
 *
 *   - `checkBudgetExceeded(tier, ...)` — reads `TIER_BUDGETS[tier]` then
 *     `.maxCalls` on the very next line. Today this throws on an
 *     unknown tier (loud failure), but the task brief flags it for the
 *     same hardening as a defense-in-depth measure.
 *
 * Coverage:
 *   1. Known tiers ("LOW" | "MEDIUM" | "HIGH") return their declared
 *      budgets unchanged and emit no audit row.
 *   2. An off-union tier value (cast through `as unknown as
 *      GovernorTier`) clamps to the documented safe default (LOW),
 *      still returns a finite `maxCalls` / `maxTimeMs`, and emits an
 *      `execution_tier_normalized` audit row when a sessionId is
 *      provided.
 *   3. The same clamp happens silently (no audit row) when no
 *      sessionId is plumbed in — so call sites without a session
 *      aren't penalized.
 *   4. Other off-union shapes (empty string, undefined, null cast
 *      through the type) all clamp to the same safe default.
 *   5. The returned budget is a fresh copy — mutating the result does
 *      not corrupt the module-scoped `TIER_BUDGETS` table.
 *   6. `routeProfile === "express"` continues to bypass the tier
 *      lookup entirely (uses `EXPRESS_BUDGET_OVERRIDE`).
 *   7. `checkBudgetExceeded` with an off-union tier returns a real
 *      `{ exceeded, reason }` decision (computed against the
 *      safe-default budget) instead of throwing, and the reason string
 *      reflects the *normalized* tier label.
 *
 * See `docs/audit/governor-tier-keyed-lookups-1076.md` for the full
 * audit trail.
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
  getExecutionBudget,
  checkBudgetExceeded,
  TIER_BUDGETS,
  EXPRESS_BUDGET_OVERRIDE,
  SAFE_DEFAULT_EXECUTION_TIER,
  type GovernorTier,
} from "../../server/lib/runtime/execution-governor";

async function flushAsyncLogger(): Promise<void> {
  // The normalizer invokes `logSessionEvent(...).catch(...)`
  // synchronously but does not `await` the returned promise (the
  // caller must not be blocked on advisory audit logging). Drain the
  // microtask queue so the mocked `logSessionEvent` call has been
  // observed before assertions run.
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  logSessionEventMock.mockClear();
});

describe("getExecutionBudget — Task #1076 unknown-tier clamp", () => {
  it("returns the declared LOW budget unchanged for tier='LOW'", () => {
    const b = getExecutionBudget("LOW");
    expect(b).toEqual(TIER_BUDGETS.LOW);
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns the declared MEDIUM budget unchanged for tier='MEDIUM'", () => {
    const b = getExecutionBudget("MEDIUM");
    expect(b).toEqual(TIER_BUDGETS.MEDIUM);
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns the declared HIGH budget unchanged for tier='HIGH'", () => {
    const b = getExecutionBudget("HIGH");
    expect(b).toEqual(TIER_BUDGETS.HIGH);
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns EXPRESS_BUDGET_OVERRIDE when routeProfile='express', regardless of tier", () => {
    const b1 = getExecutionBudget("HIGH", "express");
    const b2 = getExecutionBudget(
      "ZZZ" as unknown as GovernorTier,
      "express",
    );
    expect(b1).toEqual(EXPRESS_BUDGET_OVERRIDE);
    expect(b2).toEqual(EXPRESS_BUDGET_OVERRIDE);
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("clamps an off-union string to the safe default LOW and emits the audit row", async () => {
    const b = getExecutionBudget(
      "EXTREME" as unknown as GovernorTier,
      undefined,
      { sessionId: 12345 },
    );

    // Clamp must produce a finite, defined maxCalls / maxTimeMs so the
    // downstream `count > budget.maxCalls` guards in
    // `checkBudgetExceeded` cannot silently pass through.
    expect(b).toEqual(TIER_BUDGETS[SAFE_DEFAULT_EXECUTION_TIER]);
    expect(typeof b.maxCalls).toBe("number");
    expect(Number.isFinite(b.maxCalls)).toBe(true);
    expect(b.maxCalls).toBeGreaterThan(0);
    expect(typeof b.maxTimeMs).toBe("number");
    expect(Number.isFinite(b.maxTimeMs)).toBe(true);
    expect(b.maxTimeMs).toBeGreaterThan(0);
    expect(SAFE_DEFAULT_EXECUTION_TIER).toBe("LOW");

    await flushAsyncLogger();

    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const [sid, action, details] = logSessionEventMock.mock.calls[0];
    expect(sid).toBe(12345);
    expect(action).toBe("execution_tier_normalized");
    expect(details).toMatchObject({
      originalTier: "EXTREME",
      originalTierType: "string",
      normalizedTier: "LOW",
      normalizedMaxCalls: TIER_BUDGETS.LOW.maxCalls,
      normalizedMaxTimeMs: TIER_BUDGETS.LOW.maxTimeMs,
    });
    expect(typeof (details as Record<string, unknown>).reason).toBe("string");
  });

  it("still clamps without emitting an audit row when no sessionId is provided", async () => {
    const b = getExecutionBudget("bogus" as unknown as GovernorTier);
    expect(b).toEqual(TIER_BUDGETS[SAFE_DEFAULT_EXECUTION_TIER]);
    expect(typeof b.maxCalls).toBe("number");
    expect(b.maxCalls).toBeGreaterThan(0);

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("clamps undefined cast through the type without throwing", async () => {
    const b = getExecutionBudget(
      undefined as unknown as GovernorTier,
      undefined,
      { sessionId: 7 },
    );
    expect(b).toEqual(TIER_BUDGETS[SAFE_DEFAULT_EXECUTION_TIER]);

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
    const b = getExecutionBudget(
      null as unknown as GovernorTier,
      undefined,
      { sessionId: 8 },
    );
    expect(b).toEqual(TIER_BUDGETS[SAFE_DEFAULT_EXECUTION_TIER]);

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
    const b = getExecutionBudget(
      "" as unknown as GovernorTier,
      undefined,
      { sessionId: 9 },
    );
    expect(b).toEqual(TIER_BUDGETS[SAFE_DEFAULT_EXECUTION_TIER]);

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
    const b = getExecutionBudget(
      "WAT" as unknown as GovernorTier,
      undefined,
      { sessionId: Number.NaN },
    );
    expect(b).toEqual(TIER_BUDGETS[SAFE_DEFAULT_EXECUTION_TIER]);

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns a fresh copy — mutating the result does not corrupt the table", () => {
    const b1 = getExecutionBudget("HIGH");
    b1.maxCalls = 9_999;
    const b2 = getExecutionBudget("HIGH");
    expect(b2.maxCalls).toBe(TIER_BUDGETS.HIGH.maxCalls);
    expect(TIER_BUDGETS.HIGH.maxCalls).not.toBe(9_999);
  });

  it("returns a fresh copy on the clamp path too", () => {
    const b1 = getExecutionBudget("ZZZ" as unknown as GovernorTier);
    b1.maxCalls = 9_999;
    const b2 = getExecutionBudget("ZZZ" as unknown as GovernorTier);
    expect(b2.maxCalls).toBe(
      TIER_BUDGETS[SAFE_DEFAULT_EXECUTION_TIER].maxCalls,
    );
  });
});

describe("checkBudgetExceeded — Task #1076 unknown-tier clamp", () => {
  it("returns { exceeded: false } for a known tier well within budget", () => {
    const r = checkBudgetExceeded("MEDIUM", 1, 1_000);
    expect(r).toEqual({ exceeded: false, reason: null });
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns { exceeded: true } when callCount > budget.maxCalls for a known tier", () => {
    const lowMax = TIER_BUDGETS.LOW.maxCalls;
    const r = checkBudgetExceeded("LOW", lowMax + 1, 1_000);
    expect(r.exceeded).toBe(true);
    expect(r.reason).toContain("Call budget exceeded");
    expect(r.reason).toContain("LOW tier");
  });

  it("uses EXPRESS_BUDGET_OVERRIDE when routeProfile='express', regardless of tier", () => {
    const r = checkBudgetExceeded(
      "DOES_NOT_EXIST" as unknown as GovernorTier,
      EXPRESS_BUDGET_OVERRIDE.maxCalls + 1,
      1_000,
      "express",
    );
    expect(r.exceeded).toBe(true);
    expect(r.reason).toContain("Call budget exceeded");
    // Express path doesn't normalize, so no audit row is emitted.
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("clamps an off-union tier to LOW and returns a real decision (not a throw)", async () => {
    const r = checkBudgetExceeded(
      "MYSTERY" as unknown as GovernorTier,
      0,
      0,
      undefined,
      undefined,
      { sessionId: 4242 },
    );
    expect(r).toEqual({ exceeded: false, reason: null });

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const [sid, action, details] = logSessionEventMock.mock.calls[0];
    expect(sid).toBe(4242);
    expect(action).toBe("execution_tier_normalized");
    expect((details as Record<string, unknown>).normalizedTier).toBe("LOW");
  });

  it("clamps an off-union tier to LOW and reports the normalized tier label in the reason string", async () => {
    const lowMax = TIER_BUDGETS.LOW.maxCalls;
    const r = checkBudgetExceeded(
      "PARANORMAL" as unknown as GovernorTier,
      lowMax + 5,
      1_000,
      undefined,
      undefined,
      { sessionId: 99 },
    );
    expect(r.exceeded).toBe(true);
    // The reason carries the *normalized* tier label so downstream
    // audit / log consumers see the value actually used.
    expect(r.reason).toContain("LOW tier");
    expect(r.reason).not.toContain("PARANORMAL");

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
  });

  it("clamps undefined cast through the type without throwing", async () => {
    const r = checkBudgetExceeded(
      undefined as unknown as GovernorTier,
      0,
      0,
      undefined,
      undefined,
      { sessionId: 1 },
    );
    expect(r).toEqual({ exceeded: false, reason: null });

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalTierType).toBe("undefined");
    expect(details.normalizedTier).toBe("LOW");
  });

  it("still clamps without emitting an audit row when no sessionId is provided", async () => {
    const r = checkBudgetExceeded(
      "bogus" as unknown as GovernorTier,
      0,
      0,
    );
    expect(r).toEqual({ exceeded: false, reason: null });

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });
});
