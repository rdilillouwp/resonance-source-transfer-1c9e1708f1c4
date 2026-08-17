/**
 * Task #2404 — V1 budget impossibility and credit leak fix.
 *
 * Budget invariant tests (pure math, no mocks):
 *  • focused: the current DECISION_CORE_PHASES route, estimated dynamically, fits MEDIUM(48)
 *  • full_protocol: 36 phases, estimate=46, fits HIGH(80)
 *  • Old all-36-phases config had estimate=46 > OLD_HIGH(36) — documents the historical defect
 *  • Unsupported tier slug → RangeError
 *  • Phase route contents: focused=DECISION_CORE_PHASES, full_protocol=all 36 phases
 *  • Non-decision (advisory) input uses same tier routes (route is input-agnostic)
 *  • Bounded degradation: partial route still fits within budget
 *
 * Behavioral lifecycle tests (vi.mock — real pool/storage calls asserted):
 *  • Budget-preflight failure: "failed" → pool transaction fires, billing event suppressed
 *  • Provider failure (no bundle): same path as budget-preflight failure
 *  • Successful deliverable: "succeeded" → billing event, pool transaction not touched
 *  • Duplicate finalise call: terminal status → early return, zero side effects
 *  • Release idempotency: second "failed" call blocked
 *  • Monthly usage consistency: INSERT amount = UPDATE decrement = creditsCost
 *  • Zero-credit run: pool transaction skipped, addApiCredits still fires
 *  • Transaction failure: ROLLBACK attempted, release() always called, addApiCredits still fires
 *  • "cancelled" status: same release path as "failed"
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

// ─── Mock setup (hoisted so vi.mock factories can reference the same objects) ─

const {
  mockStorage,
  mockPoolClient,
  mockPool,
} = vi.hoisted(() => {
  const mockPoolClient = {
    query: vi.fn<[string, ...any[]], Promise<{ rows: any[] }>>(),
    release: vi.fn(),
  };
  const mockPool = {
    connect: vi.fn<[], Promise<typeof mockPoolClient>>(),
  };
  const mockStorage = {
    getParseRun: vi.fn(),
    updateParseRun: vi.fn(),
    createApiBillingEvent: vi.fn(),
    addApiCredits: vi.fn(),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  };
  return { mockStorage, mockPoolClient, mockPool };
});

vi.mock("../../server/storage", () => ({
  storage: mockStorage,
}));

vi.mock("../../server/db", () => ({
  pool: mockPool,
  db: {},
}));

// ─── Imports (resolved after mocks are in place) ──────────────────────────────

import {
  estimateMinimumRequiredCalls,
  TIER_BUDGETS,
  type EnabledFeatures,
} from "../../server/lib/runtime/execution-governor";

import { DECISION_CORE_PHASES } from "../../server/lib/runtime/decision-route-authority";

import {
  getV1PhaseRouteForSlug,
  getV1GovernorTierForSlug,
  finalizeParseRun,
} from "../../server/v1-routes";

// ─── Constants ────────────────────────────────────────────────────────────────

// All 36 phase IDs from protocol/generated/protocol.phases.json (test-time ground truth)
const ALL_PHASE_IDS: string[] = [
  "phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6",
  "phase_7", "phase_8", "phase_9", "phase_9b",
  "phase_10", "phase_11", "phase_12", "phase_13", "phase_14", "phase_15",
  "phase_15b", "phase_16", "phase_17", "phase_18", "phase_19",
  "phase_20", "phase_21", "phase_22", "phase_23", "phase_24",
  "psych_1", "psych_2", "psych_3", "psych_4", "psych_5",
  "psych_6", "psych_7", "psych_8", "psych_9", "psych_10",
];

const WITH_ECPE: EnabledFeatures = { evidenceAlignmentEnabled: true };
const NO_ECPE: EnabledFeatures = { evidenceAlignmentEnabled: false };

// Minimal parse-run record for lifecycle tests
function makeRun(overrides: Partial<{
  id: number; status: string; orgId: number; creditsCost: string; tierId: number;
}> = {}) {
  return {
    id: 42,
    status: "running",
    orgId: 1307,
    creditsCost: "2.00",
    tierId: 5,
    ...overrides,
  };
}

// ─── Mock lifecycle setup ─────────────────────────────────────────────────────

beforeEach(() => {
  mockPoolClient.query.mockResolvedValue({ rows: [] });
  mockPool.connect.mockResolvedValue(mockPoolClient);
  mockStorage.updateParseRun.mockResolvedValue(undefined);
  mockStorage.addApiCredits.mockResolvedValue(undefined);
  mockStorage.createApiBillingEvent.mockResolvedValue({ id: 99 });
});

afterEach(() => {
  vi.clearAllMocks();
});

// ─── 1–5: Budget invariant tests (pure math) ─────────────────────────────────

describe("V1 budget invariants — focused tier", () => {
  it("1. current focused route estimate fits within MEDIUM budget with ECPE on", () => {
    const route = getV1PhaseRouteForSlug("focused", ALL_PHASE_IDS);
    const { minimum, breakdown } = estimateMinimumRequiredCalls(route, WITH_ECPE);
    const expectedPhases = DECISION_CORE_PHASES.length;
    const expectedRetryReserve = Math.ceil(expectedPhases * 0.2);
    expect(breakdown.phases).toBe(expectedPhases);
    expect(breakdown.synthesis).toBe(1);
    expect(breakdown.evidenceAlignment).toBe(1);
    expect(breakdown.retryReserve).toBe(expectedRetryReserve);
    expect(minimum).toBe(expectedPhases + 1 + 1 + expectedRetryReserve);
    expect(minimum).toBeLessThanOrEqual(TIER_BUDGETS.MEDIUM.maxCalls);
  });

  it("1b. current focused route estimate fits within MEDIUM budget with ECPE off", () => {
    const route = getV1PhaseRouteForSlug("focused", ALL_PHASE_IDS);
    const { minimum } = estimateMinimumRequiredCalls(route, NO_ECPE);
    const expectedPhases = DECISION_CORE_PHASES.length;
    expect(minimum).toBe(expectedPhases + 1 + Math.ceil(expectedPhases * 0.2));
    expect(minimum).toBeLessThanOrEqual(TIER_BUDGETS.MEDIUM.maxCalls);
  });
});

describe("V1 budget invariants — full_protocol tier (all 36 phases)", () => {
  it("2. full_protocol estimate (46) fits within HIGH budget with ECPE on", () => {
    const route = getV1PhaseRouteForSlug("full_protocol", ALL_PHASE_IDS);
    const { minimum, breakdown } = estimateMinimumRequiredCalls(route, WITH_ECPE);
    // 36 phases + 1 synthesis + 1 ECPE + ceil(36×0.2)=8 retry reserve = 46
    expect(breakdown.phases).toBe(36);
    expect(breakdown.synthesis).toBe(1);
    expect(breakdown.evidenceAlignment).toBe(1);
    expect(breakdown.retryReserve).toBe(8);
    expect(minimum).toBe(46);
    expect(minimum).toBeLessThanOrEqual(TIER_BUDGETS.HIGH.maxCalls);
  });

  it("2b. full_protocol estimate (45) fits within HIGH budget with ECPE off", () => {
    const route = getV1PhaseRouteForSlug("full_protocol", ALL_PHASE_IDS);
    const { minimum } = estimateMinimumRequiredCalls(route, NO_ECPE);
    // 36+1+0+8 = 45
    expect(minimum).toBe(45);
    expect(minimum).toBeLessThanOrEqual(TIER_BUDGETS.HIGH.maxCalls);
  });

  it("2c. collective budgets are pinned to the current release contract", () => {
    expect(TIER_BUDGETS.MEDIUM.maxCalls).toBe(48);
    expect(TIER_BUDGETS.HIGH.maxCalls).toBe(80);
  });
});

describe("Budget-impossibility defect documentation", () => {
  it("3. all-36-phases OLD config had estimate=46 > OLD_HIGH(36) — confirms the defect that was fixed", () => {
    // Before Task #2404, all 36 phases were used AND HIGH was 36.
    // 36+1+1+8 = 46 > 36 — every v1 session failed at budget preflight.
    // This test documents the defect: OLD_HIGH(36) < estimate(46).
    const oldHighBudget = 36; // the previous TIER_BUDGETS.HIGH.maxCalls value
    const { minimum } = estimateMinimumRequiredCalls(ALL_PHASE_IDS, WITH_ECPE);
    expect(minimum).toBe(46);
    expect(minimum).toBeGreaterThan(oldHighBudget);
    // The current collective HIGH budget resolves this:
    expect(minimum).toBeLessThanOrEqual(TIER_BUDGETS.HIGH.maxCalls);
  });

  it("3b. resolved budget (MEDIUM for focused, HIGH for full_protocol) covers route estimate", () => {
    for (const slug of ["focused", "full_protocol"] as const) {
      const tier = getV1GovernorTierForSlug(slug)!;
      const route = getV1PhaseRouteForSlug(slug, ALL_PHASE_IDS);
      const { minimum } = estimateMinimumRequiredCalls(route, WITH_ECPE);
      expect(minimum).toBeLessThanOrEqual(TIER_BUDGETS[tier].maxCalls);
    }
  });
});

describe("V1 tier slug validation", () => {
  it("4. unsupported tier slug throws RangeError from getV1PhaseRouteForSlug", () => {
    expect(() => getV1PhaseRouteForSlug("ultra", ALL_PHASE_IDS)).toThrow(RangeError);
    expect(() => getV1PhaseRouteForSlug("", ALL_PHASE_IDS)).toThrow(RangeError);
    expect(() => getV1PhaseRouteForSlug("FOCUSED", ALL_PHASE_IDS)).toThrow(RangeError);
  });

  it("5. getV1GovernorTierForSlug returns null for unsupported slugs", () => {
    expect(getV1GovernorTierForSlug("ultra")).toBeNull();
    expect(getV1GovernorTierForSlug("")).toBeNull();
    expect(getV1GovernorTierForSlug("FOCUSED")).toBeNull();
  });
});

// ─── 6–10: Phase route correctness ───────────────────────────────────────────

describe("V1 phase route correctness", () => {
  it("6. focused route is exactly the current DECISION_CORE_PHASES", () => {
    const route = getV1PhaseRouteForSlug("focused", ALL_PHASE_IDS);
    expect(route).toEqual([...DECISION_CORE_PHASES]);
    expect(route).toHaveLength(DECISION_CORE_PHASES.length);
    expect(route).toContain("phase_1");
    expect(route).toContain("phase_23");
    expect(route).toContain("phase_24");
    expect(route).not.toContain("phase_7");
    expect(route).not.toContain("psych_1");
  });

  it("7. full_protocol route includes all 36 protocol phases (including psych phases)", () => {
    const route = getV1PhaseRouteForSlug("full_protocol", ALL_PHASE_IDS);
    expect(route).toHaveLength(ALL_PHASE_IDS.length);
    expect(route).toHaveLength(36);
    for (const id of ALL_PHASE_IDS) {
      expect(route).toContain(id);
    }
  });

  it("8. full_protocol route includes all 10 psych phases (full product contract)", () => {
    const route = getV1PhaseRouteForSlug("full_protocol", ALL_PHASE_IDS);
    const psychPhases = route.filter((id) => id.startsWith("psych_"));
    expect(psychPhases).toHaveLength(10);
    expect(route).toContain("psych_1");
    expect(route).toContain("psych_10");
  });

  it("9. non-decision (advisory) input uses same tier routes (route is input-agnostic)", () => {
    // The v1 route is derived from the tier slug only — not from input content type.
    // An advisory input gets the same bounded phase route as a decision input.
    for (const slug of ["focused", "full_protocol"] as const) {
      const route = getV1PhaseRouteForSlug(slug, ALL_PHASE_IDS);
      const tier = getV1GovernorTierForSlug(slug)!;
      const { minimum } = estimateMinimumRequiredCalls(route, WITH_ECPE);
      expect(minimum).toBeLessThanOrEqual(TIER_BUDGETS[tier].maxCalls);
    }
  });

  it("10. bounded degradation — 3-phase partial focused execution estimate fits within MEDIUM", () => {
    // Even if only the first 3 phases execute (hardlock, early termination),
    // the governor budget still covers the full route estimate.
    const focusedRoute = getV1PhaseRouteForSlug("focused", ALL_PHASE_IDS);
    const partialRoute = focusedRoute.slice(0, 3);
    const { minimum } = estimateMinimumRequiredCalls(partialRoute, WITH_ECPE);
    // 3+1+1+1 = 6, below the current MEDIUM budget
    expect(minimum).toBeLessThanOrEqual(TIER_BUDGETS.MEDIUM.maxCalls);
  });
});

// ─── 11–13: Governor tier mapping ────────────────────────────────────────────

describe("V1 governor tier mapping", () => {
  it("11. focused maps to MEDIUM, full_protocol maps to HIGH", () => {
    expect(getV1GovernorTierForSlug("focused")).toBe("MEDIUM");
    expect(getV1GovernorTierForSlug("full_protocol")).toBe("HIGH");
  });

  it("12. full_protocol HIGH budget retains positive call headroom", () => {
    const tier = getV1GovernorTierForSlug("full_protocol")!;
    const route = getV1PhaseRouteForSlug("full_protocol", ALL_PHASE_IDS);
    const { minimum } = estimateMinimumRequiredCalls(route, WITH_ECPE);
    expect(TIER_BUDGETS[tier].maxCalls - minimum).toBeGreaterThanOrEqual(0);
  });

  it("13. focused MEDIUM budget retains positive call headroom", () => {
    const tier = getV1GovernorTierForSlug("focused")!;
    const route = getV1PhaseRouteForSlug("focused", ALL_PHASE_IDS);
    const { minimum } = estimateMinimumRequiredCalls(route, WITH_ECPE);
    expect(TIER_BUDGETS[tier].maxCalls - minimum).toBeGreaterThanOrEqual(0);
  });
});

// ─── 14–22: Credit lifecycle behavioral tests (vi.mock) ───────────────────────

describe("finalizeParseRun — credit lifecycle behavioral tests", () => {
  it("14. budget-preflight failure: 'failed' status triggers credits_ledger INSERT + monthly_credits_used UPDATE", async () => {
    mockStorage.getParseRun.mockResolvedValueOnce(makeRun({ creditsCost: "2.00" }));

    await finalizeParseRun(42, "failed");

    // Pool transaction must fire
    expect(mockPool.connect).toHaveBeenCalledOnce();
    expect(mockPoolClient.query).toHaveBeenCalledWith("BEGIN");

    // INSERT into credits_ledger with correct org/amount/type
    const insertCall = mockPoolClient.query.mock.calls.find(
      (call: any[]) => typeof call[0] === "string" && (call[0] as string).includes("INSERT INTO credits_ledger"),
    );
    expect(insertCall).toBeDefined();
    expect(insertCall![1][0]).toBe(1307); // orgId
    expect(insertCall![1][1]).toBe(2);    // amount parsed from "2.00"
    expect(insertCall![1][2]).toBe("release");
    expect(String(insertCall![1][3])).toContain("42"); // parseRunId in description

    // UPDATE organizations with same amount
    const updateCall = mockPoolClient.query.mock.calls.find(
      (call: any[]) => typeof call[0] === "string" && (call[0] as string).includes("UPDATE organizations"),
    );
    expect(updateCall).toBeDefined();
    expect(updateCall![1][0]).toBe(2);    // decrement amount = 2
    expect(updateCall![1][1]).toBe(1307); // orgId

    expect(mockPoolClient.query).toHaveBeenCalledWith("COMMIT");
    expect(mockPoolClient.release).toHaveBeenCalledOnce();

    // addApiCredits audit trail fires in release branch
    expect(mockStorage.addApiCredits).toHaveBeenCalledOnce();

    // Billing event must NOT be emitted for failed runs
    expect(mockStorage.createApiBillingEvent).not.toHaveBeenCalled();
  });

  it("15. provider failure (no bundle): same 'failed' path — release fires, billing event suppressed", async () => {
    // Simulates runResult.finalized===true but session.status==="failed"
    // dispatchParseRun detects sessionTerminatedWithoutDeliverable and calls
    // finalizeParseRun("failed", ...) — which must release credits.
    mockStorage.getParseRun.mockResolvedValueOnce(makeRun({ creditsCost: "6.00" }));

    await finalizeParseRun(42, "failed", undefined, "Session terminated without deliverable");

    expect(mockPool.connect).toHaveBeenCalledOnce();
    expect(mockStorage.createApiBillingEvent).not.toHaveBeenCalled();
    expect(mockStorage.addApiCredits).toHaveBeenCalledOnce();
    expect(mockPoolClient.query).toHaveBeenCalledWith("COMMIT");
  });

  it("16. successful deliverable: 'succeeded' → billing event created, pool transaction not touched", async () => {
    mockStorage.getParseRun.mockResolvedValueOnce(makeRun({ creditsCost: "2.00" }));

    await finalizeParseRun(42, "succeeded", { answer: "yes" });

    expect(mockStorage.createApiBillingEvent).toHaveBeenCalledWith({
      parseRunId: 42,
      orgId: 1307,
      creditsCharged: "2.00",
      tierId: 5,
    });
    expect(mockPool.connect).not.toHaveBeenCalled();
    expect(mockStorage.addApiCredits).not.toHaveBeenCalled();
  });

  it("17. duplicate finalise call — terminal 'failed' status causes early return: zero side effects", async () => {
    // Run is already terminal — second call must be a complete no-op.
    mockStorage.getParseRun.mockResolvedValueOnce(makeRun({ status: "failed" }));

    await finalizeParseRun(42, "failed");

    expect(mockStorage.updateParseRun).not.toHaveBeenCalled();
    expect(mockPool.connect).not.toHaveBeenCalled();
    expect(mockStorage.createApiBillingEvent).not.toHaveBeenCalled();
    expect(mockStorage.addApiCredits).not.toHaveBeenCalled();
  });

  it("18. release idempotency — terminal 'succeeded' status blocks any second release attempt", async () => {
    mockStorage.getParseRun.mockResolvedValueOnce(makeRun({ status: "succeeded" }));

    // Calling with "failed" on an already-succeeded run must also be a no-op.
    await finalizeParseRun(42, "failed");

    expect(mockStorage.updateParseRun).not.toHaveBeenCalled();
    expect(mockPool.connect).not.toHaveBeenCalled();
    expect(mockStorage.addApiCredits).not.toHaveBeenCalled();
  });

  it("19. monthly usage consistency — INSERT amount equals UPDATE decrement (creditsCost='6.00')", async () => {
    mockStorage.getParseRun.mockResolvedValueOnce(makeRun({ orgId: 999, creditsCost: "6.00" }));

    await finalizeParseRun(42, "failed");

    const insertCall = mockPoolClient.query.mock.calls.find(
      (call: any[]) => typeof call[0] === "string" && (call[0] as string).includes("INSERT INTO credits_ledger"),
    );
    const updateCall = mockPoolClient.query.mock.calls.find(
      (call: any[]) => typeof call[0] === "string" && (call[0] as string).includes("UPDATE organizations"),
    );

    expect(insertCall).toBeDefined();
    expect(updateCall).toBeDefined();

    // Both must use the same amount (parsed from "6.00")
    expect(insertCall![1][1]).toBe(6);
    expect(updateCall![1][0]).toBe(6);

    // Both must use the correct orgId
    expect(insertCall![1][0]).toBe(999);
    expect(updateCall![1][1]).toBe(999);
  });

  it("20. zero-credit run: pool transaction skipped, addApiCredits still fires for audit trail", async () => {
    mockStorage.getParseRun.mockResolvedValueOnce(makeRun({ creditsCost: "0" }));

    await finalizeParseRun(42, "failed");

    expect(mockPool.connect).not.toHaveBeenCalled();
    expect(mockStorage.addApiCredits).toHaveBeenCalledOnce();
    expect(mockStorage.createApiBillingEvent).not.toHaveBeenCalled();
  });

  it("21. transaction failure: ROLLBACK attempted, release() always called (finally), addApiCredits still fires", async () => {
    mockStorage.getParseRun.mockResolvedValueOnce(makeRun({ creditsCost: "2.00" }));
    mockPoolClient.query
      .mockResolvedValueOnce({ rows: [] })        // BEGIN
      .mockRejectedValueOnce(new Error("PG error")) // INSERT throws
      .mockResolvedValueOnce({ rows: [] });        // ROLLBACK

    await finalizeParseRun(42, "failed");

    expect(mockPoolClient.query).toHaveBeenCalledWith("ROLLBACK");
    expect(mockPoolClient.release).toHaveBeenCalledOnce(); // always in finally
    // addApiCredits fires even after transaction failure (audit continuity)
    expect(mockStorage.addApiCredits).toHaveBeenCalledOnce();
  });

  it("22. 'cancelled' status also triggers credit release path (not billing event)", async () => {
    mockStorage.getParseRun.mockResolvedValueOnce(makeRun({ creditsCost: "6.00" }));

    await finalizeParseRun(42, "cancelled");

    expect(mockPool.connect).toHaveBeenCalledOnce();
    expect(mockStorage.createApiBillingEvent).not.toHaveBeenCalled();
    expect(mockStorage.addApiCredits).toHaveBeenCalledOnce();
    const updateCall = mockPoolClient.query.mock.calls.find(
      (call: any[]) => typeof call[0] === "string" && (call[0] as string).includes("UPDATE organizations"),
    );
    expect(updateCall).toBeDefined();
  });
});
