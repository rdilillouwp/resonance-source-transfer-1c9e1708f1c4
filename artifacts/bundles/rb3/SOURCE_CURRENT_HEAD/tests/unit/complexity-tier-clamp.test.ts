/**
 * Task #1079 — regression coverage for `mapComplexityToTier`'s
 * defense-in-depth audit emission on the default arm of its `switch`
 * statement.
 *
 * Background: prior to #1079 the function silently returned MEDIUM on
 * the `default:` arm. The coercion result was a real tier — no
 * `undefined` leaked downstream — but the coercion itself was
 * invisible: a caller passing a typo'd or stringly-typed complexity
 * value (only reachable via an `as` cast at the call site, since
 * `PromptComplexity` is a literal union "simple" | "moderate" |
 * "heavy") silently got MEDIUM with no warning, no audit row, and no
 * telemetry. This is the last sibling silent-coercion in the
 * governor / routing surface (cf. Tasks #1075 / #1076 / #1078).
 *
 * Coverage mirrors `tests/unit/legacy-tier-clamp.test.ts`:
 *   1. Known complexity values ("simple" | "moderate" | "heavy") map
 *      to their declared GovernorTier (LOW / MEDIUM / HIGH) unchanged
 *      and emit no audit row.
 *   2. An off-union complexity (cast through `as unknown as
 *      PromptComplexity`) clamps to `SAFE_DEFAULT_COMPLEXITY_TIER`
 *      ("MEDIUM") and emits a `complexity_tier_normalized` audit row
 *      when a sessionId is provided.
 *   3. The same clamp happens silently (no audit row) when no
 *      sessionId is plumbed in — so call sites without a session
 *      aren't penalized.
 *   4. A non-finite sessionId (NaN) is treated like an absent one.
 *   5. A null sessionId is treated like an absent one.
 *   6. Other off-union shapes (empty string, undefined, null cast
 *      through the type) all clamp to the same safe default.
 *   7. Best-effort emission: when `logSessionEvent` rejects, the
 *      lookup still returns the safe default and does not throw.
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
  mapComplexityToTier,
  SAFE_DEFAULT_COMPLEXITY_TIER,
} from "../../server/lib/runtime/output/adaptive-routing";
import type { PromptComplexity } from "../../shared/canonical-types";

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

describe("mapComplexityToTier — Task #1079 unknown-complexity audit emission", () => {
  it("returns LOW for complexity='simple' and emits no audit row", async () => {
    expect(mapComplexityToTier("simple")).toBe("LOW");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns MEDIUM for complexity='moderate' and emits no audit row", async () => {
    expect(mapComplexityToTier("moderate")).toBe("MEDIUM");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("returns HIGH for complexity='heavy' and emits no audit row", async () => {
    expect(mapComplexityToTier("heavy")).toBe("HIGH");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("ignores the sessionId option on the happy path (known complexity)", async () => {
    expect(mapComplexityToTier("simple", { sessionId: 123 })).toBe("LOW");
    expect(mapComplexityToTier("moderate", { sessionId: 123 })).toBe("MEDIUM");
    expect(mapComplexityToTier("heavy", { sessionId: 123 })).toBe("HIGH");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("clamps an off-union string to the safe default and emits the audit row", async () => {
    const t = mapComplexityToTier(
      "EXTREME" as unknown as PromptComplexity,
      { sessionId: 12345 },
    );

    expect(t).toBe(SAFE_DEFAULT_COMPLEXITY_TIER);
    expect(SAFE_DEFAULT_COMPLEXITY_TIER).toBe("MEDIUM");

    await flushAsyncLogger();

    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const [sid, action, details] = logSessionEventMock.mock.calls[0];
    expect(sid).toBe(12345);
    expect(action).toBe("complexity_tier_normalized");
    expect(details).toMatchObject({
      originalComplexity: "EXTREME",
      originalComplexityType: "string",
      normalizedTier: "MEDIUM",
    });
    expect(typeof (details as Record<string, unknown>).reason).toBe("string");
  });

  it("still clamps without emitting an audit row when no sessionId is provided", async () => {
    const t = mapComplexityToTier("bogus" as unknown as PromptComplexity);
    expect(t).toBe(SAFE_DEFAULT_COMPLEXITY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("ignores a non-finite sessionId (NaN) and still clamps", async () => {
    const t = mapComplexityToTier(
      "WAT" as unknown as PromptComplexity,
      { sessionId: Number.NaN },
    );
    expect(t).toBe(SAFE_DEFAULT_COMPLEXITY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("treats a null sessionId option as absent", async () => {
    const t = mapComplexityToTier(
      "WAT" as unknown as PromptComplexity,
      { sessionId: null },
    );
    expect(t).toBe(SAFE_DEFAULT_COMPLEXITY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("clamps undefined cast through the type without throwing", async () => {
    const t = mapComplexityToTier(
      undefined as unknown as PromptComplexity,
      { sessionId: 7 },
    );
    expect(t).toBe(SAFE_DEFAULT_COMPLEXITY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalComplexityType).toBe("undefined");
    expect(details.normalizedTier).toBe("MEDIUM");
  });

  it("clamps null cast through the type without throwing", async () => {
    const t = mapComplexityToTier(
      null as unknown as PromptComplexity,
      { sessionId: 8 },
    );
    expect(t).toBe(SAFE_DEFAULT_COMPLEXITY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalComplexityType).toBe("object");
    expect(details.normalizedTier).toBe("MEDIUM");
  });

  it("clamps the empty string cast through the type", async () => {
    const t = mapComplexityToTier(
      "" as unknown as PromptComplexity,
      { sessionId: 9 },
    );
    expect(t).toBe(SAFE_DEFAULT_COMPLEXITY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalComplexity).toBe("");
    expect(details.originalComplexityType).toBe("string");
  });

  it("clamps a capitalised 'Simple' (case-sensitive lookup) to the safe default", async () => {
    // PromptComplexity is lowercase; a refactor that capitalised the
    // classifier output would land here. The clamp must catch it.
    const t = mapComplexityToTier(
      "Simple" as unknown as PromptComplexity,
      { sessionId: 11 },
    );
    expect(t).toBe(SAFE_DEFAULT_COMPLEXITY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const details = logSessionEventMock.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(details.originalComplexity).toBe("Simple");
    expect(details.normalizedTier).toBe("MEDIUM");
  });

  it("does not throw when logSessionEvent rejects (best-effort emission)", async () => {
    logSessionEventMock.mockRejectedValueOnce(new Error("audit DB down"));

    const t = mapComplexityToTier(
      "ZZZ" as unknown as PromptComplexity,
      { sessionId: 1 },
    );
    expect(t).toBe(SAFE_DEFAULT_COMPLEXITY_TIER);

    await flushAsyncLogger();
    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
  });
});
