/**
 * Task #1078 — regression coverage for `mapLegacyTier` and
 * `mapToLegacyTier`'s defense-in-depth audit emission on the
 * default arm of their `switch` statements.
 *
 * Background: prior to #1078 both functions silently returned a
 * sensible fallback (MEDIUM / "standard") on the `default:` arm. The
 * coercion result was a real tier — no `undefined` leaked downstream
 * — but the coercion itself was invisible: a caller passing a
 * typo'd or stringly-typed value (only reachable via an `as` cast,
 * see `final-answer-synthesizer.ts:6964`) silently got the fallback
 * with no warning, no audit row, and no telemetry. A future refactor
 * of the call site could start emitting non-union strings and the
 * silent coercion would mask the root cause.
 *
 * Coverage mirrors `tests/unit/execution-budget-tier-clamp.test.ts`:
 *   1. Known legacy tiers ("express" | "standard" | "deep") map to
 *      their declared GovernorTier (LOW / MEDIUM / HIGH) unchanged
 *      and emit no audit row.
 *   2. Known governor tiers ("LOW" | "MEDIUM" | "HIGH") map back to
 *      their declared legacy tier unchanged and emit no audit row.
 *   3. An off-union legacy value (cast through `as unknown as
 *      "express" | "standard" | "deep"`) clamps to the documented
 *      safe default ("MEDIUM") and emits a `legacy_tier_normalized`
 *      audit row when a sessionId is provided. The row carries
 *      `direction: "legacy_to_governor"`.
 *   4. An off-union governor value clamps to the documented safe
 *      default ("standard") and emits a `legacy_tier_normalized`
 *      audit row carrying `direction: "governor_to_legacy"`.
 *   5. The same clamps happen silently (no audit row) when no
 *      sessionId is plumbed in — so call sites without a session
 *      aren't penalized.
 *   6. A non-finite sessionId (NaN) is treated like an absent one.
 *   7. Other off-union shapes (empty string, undefined, null cast
 *      through the type) all clamp to the same safe default.
 *
 * See `docs/audit/governor-tier-keyed-lookups-1076.md` §3.3 for the
 * audit classification that flagged these branches.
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
  mapLegacyTier,
  mapToLegacyTier,
  SAFE_DEFAULT_LEGACY_GOVERNOR_TIER,
  SAFE_DEFAULT_LEGACY_TIER,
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

describe("mapLegacyTier — Task #1078 unknown-tier audit emission", () => {
  it("returns LOW for legacy='express' and emits no audit row", async () => {
    expect(mapLegacyTier("express")).toBe("LOW");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns MEDIUM for legacy='standard' and emits no audit row", async () => {
    expect(mapLegacyTier("standard")).toBe("MEDIUM");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns HIGH for legacy='deep' and emits no audit row", async () => {
    expect(mapLegacyTier("deep")).toBe("HIGH");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("ignores the sessionId option on the happy path (known tier)", async () => {
    expect(mapLegacyTier("express", { sessionId: 123 })).toBe("LOW");
    expect(mapLegacyTier("standard", { sessionId: 123 })).toBe("MEDIUM");
    expect(mapLegacyTier("deep", { sessionId: 123 })).toBe("HIGH");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("clamps an off-union string to the safe default and emits the audit row", async () => {
    const t = mapLegacyTier(
      "EXPRESSO" as unknown as "express" | "standard" | "deep",
      { sessionId: 12345 },
    );

    expect(t).toBe(SAFE_DEFAULT_LEGACY_GOVERNOR_TIER);
    expect(SAFE_DEFAULT_LEGACY_GOVERNOR_TIER).toBe("MEDIUM");

    await flushAsyncLogger();

    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const [sid, action, details] = logSessionEventMock.mock.calls[0];
    expect(sid).toBe(12345);
    expect(action).toBe("legacy_tier_normalized");
    expect(details).toMatchObject({
      originalTier: "EXPRESSO",
      originalTierType: "string",
      direction: "legacy_to_governor",
      normalizedTier: "MEDIUM",
    });
    expect(typeof (details as Record<string, unknown>).reason).toBe("string");
  });

  it("still clamps without emitting an audit row when no sessionId is provided", async () => {
    const t = mapLegacyTier(
      "bogus" as unknown as "express" | "standard" | "deep",
    );
    expect(t).toBe(SAFE_DEFAULT_LEGACY_GOVERNOR_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("ignores a non-finite sessionId (NaN) and still clamps", async () => {
    const t = mapLegacyTier(
      "WAT" as unknown as "express" | "standard" | "deep",
      { sessionId: Number.NaN },
    );
    expect(t).toBe(SAFE_DEFAULT_LEGACY_GOVERNOR_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("treats a null sessionId option as absent", async () => {
    const t = mapLegacyTier(
      "WAT" as unknown as "express" | "standard" | "deep",
      { sessionId: null },
    );
    expect(t).toBe(SAFE_DEFAULT_LEGACY_GOVERNOR_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("clamps undefined cast through the type without throwing", async () => {
    const t = mapLegacyTier(
      undefined as unknown as "express" | "standard" | "deep",
      { sessionId: 7 },
    );
    expect(t).toBe(SAFE_DEFAULT_LEGACY_GOVERNOR_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalTierType).toBe("undefined");
    expect(details.normalizedTier).toBe("MEDIUM");
    expect(details.direction).toBe("legacy_to_governor");
  });

  it("clamps null cast through the type without throwing", async () => {
    const t = mapLegacyTier(
      null as unknown as "express" | "standard" | "deep",
      { sessionId: 8 },
    );
    expect(t).toBe(SAFE_DEFAULT_LEGACY_GOVERNOR_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalTierType).toBe("object");
    expect(details.normalizedTier).toBe("MEDIUM");
  });

  it("clamps the empty string cast through the type", async () => {
    const t = mapLegacyTier(
      "" as unknown as "express" | "standard" | "deep",
      { sessionId: 9 },
    );
    expect(t).toBe(SAFE_DEFAULT_LEGACY_GOVERNOR_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalTier).toBe("");
    expect(details.originalTierType).toBe("string");
  });

  it("does not throw when logSessionEvent rejects (best-effort emission)", async () => {
    logSessionEventMock.mockRejectedValueOnce(new Error("audit DB down"));

    const t = mapLegacyTier(
      "ZZZ" as unknown as "express" | "standard" | "deep",
      { sessionId: 1 },
    );
    expect(t).toBe(SAFE_DEFAULT_LEGACY_GOVERNOR_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
  });
});

describe("mapToLegacyTier — Task #1078 unknown-tier audit emission", () => {
  it("returns 'express' for governor='LOW' and emits no audit row", async () => {
    expect(mapToLegacyTier("LOW")).toBe("express");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns 'standard' for governor='MEDIUM' and emits no audit row", async () => {
    expect(mapToLegacyTier("MEDIUM")).toBe("standard");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns 'deep' for governor='HIGH' and emits no audit row", async () => {
    expect(mapToLegacyTier("HIGH")).toBe("deep");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("ignores the sessionId option on the happy path (known tier)", async () => {
    expect(mapToLegacyTier("LOW", { sessionId: 123 })).toBe("express");
    expect(mapToLegacyTier("MEDIUM", { sessionId: 123 })).toBe("standard");
    expect(mapToLegacyTier("HIGH", { sessionId: 123 })).toBe("deep");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("clamps an off-union governor tier to the safe default and emits the audit row", async () => {
    const t = mapToLegacyTier(
      "MYSTERY" as unknown as GovernorTier,
      { sessionId: 4242 },
    );

    expect(t).toBe(SAFE_DEFAULT_LEGACY_TIER);
    expect(SAFE_DEFAULT_LEGACY_TIER).toBe("standard");

    await flushAsyncLogger();

    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const [sid, action, details] = logSessionEventMock.mock.calls[0];
    expect(sid).toBe(4242);
    expect(action).toBe("legacy_tier_normalized");
    expect(details).toMatchObject({
      originalTier: "MYSTERY",
      originalTierType: "string",
      direction: "governor_to_legacy",
      normalizedTier: "standard",
    });
    expect(typeof (details as Record<string, unknown>).reason).toBe("string");
  });

  it("still clamps without emitting an audit row when no sessionId is provided", async () => {
    const t = mapToLegacyTier("bogus" as unknown as GovernorTier);
    expect(t).toBe(SAFE_DEFAULT_LEGACY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("ignores a non-finite sessionId (NaN) and still clamps", async () => {
    const t = mapToLegacyTier(
      "WAT" as unknown as GovernorTier,
      { sessionId: Number.NaN },
    );
    expect(t).toBe(SAFE_DEFAULT_LEGACY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("clamps undefined cast through the type without throwing", async () => {
    const t = mapToLegacyTier(
      undefined as unknown as GovernorTier,
      { sessionId: 7 },
    );
    expect(t).toBe(SAFE_DEFAULT_LEGACY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalTierType).toBe("undefined");
    expect(details.normalizedTier).toBe("standard");
    expect(details.direction).toBe("governor_to_legacy");
  });

  it("clamps null cast through the type without throwing", async () => {
    const t = mapToLegacyTier(
      null as unknown as GovernorTier,
      { sessionId: 8 },
    );
    expect(t).toBe(SAFE_DEFAULT_LEGACY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalTierType).toBe("object");
    expect(details.normalizedTier).toBe("standard");
  });

  it("clamps a lowercase 'medium' (case-sensitive lookup) to the safe default", async () => {
    // GovernorTier is uppercase; a refactor that lowercased the tier
    // would land here. The clamp must catch it.
    const t = mapToLegacyTier(
      "medium" as unknown as GovernorTier,
      { sessionId: 11 },
    );
    expect(t).toBe(SAFE_DEFAULT_LEGACY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalTier).toBe("medium");
    expect(details.direction).toBe("governor_to_legacy");
  });

  it("does not throw when logSessionEvent rejects (best-effort emission)", async () => {
    logSessionEventMock.mockRejectedValueOnce(new Error("audit DB down"));

    const t = mapToLegacyTier(
      "ZZZ" as unknown as GovernorTier,
      { sessionId: 1 },
    );
    expect(t).toBe(SAFE_DEFAULT_LEGACY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
  });
});
