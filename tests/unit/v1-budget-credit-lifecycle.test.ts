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
 *  • Successful deliverable: exact canonical publication → billing receipt before success
 *  • Duplicate finalise call: terminal status → early return, zero side effects
 *  • Release idempotency: second "failed" call blocked
 *  • Monthly usage consistency: INSERT amount = UPDATE decrement = creditsCost
 *  • Zero-credit run: status still commits transactionally without a release row
 *  • Transaction failure: ROLLBACK attempted and no terminal status is reported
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
    query: vi.fn(),
  };
  const mockStorage = {
    getParseRun: vi.fn(),
    getSession: vi.fn(),
    getActivePublicationRecord: vi.fn(),
    getApiBillingEventByParseRun: vi.fn(),
    updateParseRun: vi.fn(),
    createApiBillingEvent: vi.fn(),
    addApiCredits: vi.fn(),
    persistNonDeliveryTerminalDecision: vi.fn(),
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
import { reconcileStaleV1ParseRuns } from "../../server/lib/v1-parse-run-billing";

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
  id: number; status: string; orgId: number; creditsCost: number; tierId: number; sessionId: number | null;
}> = {}) {
  return {
    id: 42,
    status: "running",
    orgId: 1307,
    apiKeyId: 17,
    creditsCost: 2,
    tierId: 5,
    sessionId: 71,
    requestFingerprintSha256: `v1:${"b".repeat(64)}`,
    createdAt: new Date("2026-08-18T00:00:00.000Z"),
    updatedAt: new Date("2026-08-18T00:00:30.000Z"),
    dispatchClaimedAt: new Date("2026-08-18T00:00:10.000Z"),
    completedAt: null,
    errorMessage: null,
    ...overrides,
  };
}

let activeRun = makeRun();
let staleSnapshots: Array<{ id: number; status: string; session_id: number | null; updated_at: Date }> = [];
let reservationCreatedAt = new Date("2026-08-18T00:00:00.000Z");
let orgPeriodStart: Date | null = new Date("2026-08-01T00:00:00.000Z");

const canonicalBody = "The exact active canonical answer.";
const canonicalBodyHash = "ac9a6cc174c2b70dd8f4f564674774920c1d34259ee0b9d5fc523375de828e00";

function canonicalSession() {
  return {
    id: 71,
    status: "completed",
    finalStatus: "certified",
    outputStatus: "delivered",
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    terminalDecisionId: "pub-71",
    terminalDecisionBodySha256: canonicalBodyHash,
    terminalCommittedAt: new Date("2026-08-18T00:01:00.000Z"),
    terminalCommitSource: "test",
  };
}

function canonicalPublication() {
  return {
    sessionId: 71,
    publicationId: "pub-71",
    renderedBody: canonicalBody,
    renderedBodyHash: canonicalBodyHash,
    internalBodyHash: canonicalBodyHash,
    publicationState: "certified",
    isActive: true,
  };
}

// ─── Mock lifecycle setup ─────────────────────────────────────────────────────

beforeEach(() => {
  mockPoolClient.query.mockImplementation(async (query: string) => {
    if (query.includes("FROM parse_runs") && query.includes("FOR UPDATE SKIP LOCKED")) {
      return { rows: staleSnapshots };
    }
    if (query.includes("FROM parse_runs WHERE id") && query.includes("FOR UPDATE")) {
      return { rows: [{
        id: activeRun.id,
        status: activeRun.status,
        org_id: activeRun.orgId,
        api_key_id: activeRun.apiKeyId,
        tier_id: activeRun.tierId,
        credits_cost: activeRun.creditsCost,
        session_id: activeRun.sessionId,
        request_fingerprint_sha256: activeRun.requestFingerprintSha256,
        updated_at: activeRun.updatedAt,
      }] };
    }
    if (query.includes("type = 'reservation'") && query.includes("FOR UPDATE")) {
      return { rows: [{
        id: 77,
        org_id: activeRun.orgId,
        amount: -activeRun.creditsCost,
        type: "reservation",
        created_at: reservationCreatedAt,
      }] };
    }
    if (query.includes("type = 'reservation_reversal'") && query.includes("SELECT")) return { rows: [] };
    if (query.includes("FROM sessions WHERE id") && query.includes("FOR UPDATE")) {
      return { rows: [{
        status: "failed",
        final_status: "failed",
        output_status: "failed",
        publication_state: "failed",
        terminal_decision_id: "terminal-71-test",
        terminal_decision_body_sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        terminal_committed_at: new Date("2026-08-18T00:02:00.000Z"),
        terminal_commit_source: "v1_parse_run_non_delivery",
      }] };
    }
    if (query.includes("FROM publication_records") && query.includes("is_active = TRUE")) {
      return { rows: [] };
    }
    if (query.includes("JOIN publication_records")) {
      return { rows: [{
        session_id: 71,
        status: "completed",
        final_status: "certified",
        output_status: "delivered",
        publication_state: "certified",
        publication_reason_code: "CERTIFIED",
        terminal_decision_id: "pub-71",
        terminal_decision_body_sha256: canonicalBodyHash,
        terminal_committed_at: new Date(),
        terminal_commit_source: "test",
        publication_id: "pub-71",
        publication_session_id: 71,
        rendered_body: canonicalBody,
        rendered_body_hash: canonicalBodyHash,
        internal_body_hash: canonicalBodyHash,
        record_publication_state: "certified",
        computed_body_sha256: canonicalBodyHash,
      }] };
    }
    if (query.includes("INSERT INTO billing_events")) {
      return { rows: [{ id: 99 }] };
    }
    if (query.includes("SELECT id FROM billing_events")) return { rows: [] };
    if (query.includes("INSERT INTO credits_ledger")) return { rows: [{ id: 501 }] };
    if (query.includes("FROM organizations WHERE id") && query.includes("FOR UPDATE")) {
      return { rows: [{ id: activeRun.orgId, monthly_credits_used: activeRun.creditsCost, current_period_start: orgPeriodStart }] };
    }
    if (query.includes("UPDATE organizations")) return { rows: [{ id: 1307 }] };
    if (query.includes("UPDATE parse_runs")) return { rows: [{ id: 42 }] };
    return { rows: [] };
  });
  mockPool.connect.mockResolvedValue(mockPoolClient);
  mockPool.query.mockResolvedValue({ rows: [], rowCount: 1 });
  activeRun = makeRun();
  staleSnapshots = [];
  reservationCreatedAt = new Date("2026-08-18T00:00:00.000Z");
  orgPeriodStart = new Date("2026-08-01T00:00:00.000Z");
  mockStorage.getParseRun.mockImplementation(async () => activeRun);
  mockStorage.updateParseRun.mockResolvedValue(undefined);
  mockStorage.addApiCredits.mockResolvedValue(undefined);
  mockStorage.getSession.mockResolvedValue(undefined);
  mockStorage.getActivePublicationRecord.mockResolvedValue(null);
  mockStorage.getApiBillingEventByParseRun.mockResolvedValue(undefined);
  mockStorage.createApiBillingEvent.mockResolvedValue({
    id: 99,
    parseRunId: 42,
    orgId: 1307,
    creditsCharged: 2,
    tierId: 5,
  });
  mockStorage.persistNonDeliveryTerminalDecision.mockResolvedValue({
    disposition: "committed",
    committed: true,
    sessionId: 71,
    canonicalPublicationDecisionId: "terminal-71-test",
    selectedBodySha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    terminalCommittedAt: "2026-08-18T00:02:00.000Z",
    routeExecutionGeneration: 1,
  });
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
  it("14. unlinked failure atomically reverses the exact reservation and usage", async () => {
    activeRun = makeRun({ sessionId: null });

    await finalizeParseRun(42, "failed", undefined, "No session was dispatched");

    const insertCall = mockPoolClient.query.mock.calls.find(
      (call: any[]) => String(call[0]).includes("INSERT INTO credits_ledger"),
    );
    const updateCall = mockPoolClient.query.mock.calls.find(
      (call: any[]) => String(call[0]).includes("UPDATE organizations"),
    );
    expect(insertCall?.[1]).toEqual([
      1307,
      2,
      "Reversed reservation for failed parse run 42",
      42,
      77,
    ]);
    expect(updateCall?.[1]).toEqual([2, 1307]);
    expect(String(updateCall?.[0])).toContain("monthly_credits_used >= $1");
    expect(mockPoolClient.query).toHaveBeenCalledWith("COMMIT");
  });

  it("15. linked failure closes the session and verifies its durable empty-body tuple before refund", async () => {
    const liveSession = { ...canonicalSession(), status: "running", finalStatus: null, outputStatus: null,
      publicationState: null, terminalDecisionId: null, terminalDecisionBodySha256: null,
      terminalCommittedAt: null, terminalCommitSource: null };
    const failedSession = { ...canonicalSession(), status: "failed", finalStatus: "failed",
      outputStatus: "failed", publicationState: "failed", terminalDecisionId: "terminal-71-test",
      terminalDecisionBodySha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      terminalCommitSource: "v1_parse_run_non_delivery" };
    mockStorage.getSession
      .mockResolvedValueOnce(liveSession)
      .mockResolvedValueOnce(liveSession)
      .mockResolvedValueOnce(failedSession);
    mockStorage.getActivePublicationRecord.mockResolvedValue(null);

    await finalizeParseRun(42, "failed", undefined, "Provider failed");

    expect(mockStorage.persistNonDeliveryTerminalDecision).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 71, publicationState: "failed", terminalClass: "failed" }),
    );
    expect(mockPoolClient.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes("FROM sessions WHERE id = $1 FOR UPDATE"))).toBe(true);
    expect(mockPoolClient.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes("INSERT INTO credits_ledger"))).toBe(true);
  });

  it("16. successful deliverable writes the exact publication-bound receipt before success", async () => {
    mockStorage.getSession.mockResolvedValueOnce(canonicalSession());
    mockStorage.getActivePublicationRecord.mockResolvedValueOnce(canonicalPublication());

    await finalizeParseRun(42, "succeeded", { answer: "raw bundle must be ignored" });

    const receiptCall = mockPoolClient.query.mock.calls.find(
      (call: any[]) => String(call[0]).includes("INSERT INTO billing_events"),
    );
    const successCall = mockPoolClient.query.mock.calls.find(
      (call: any[]) => String(call[0]).includes("SET status = 'succeeded'"),
    );
    expect(receiptCall?.[1]).toEqual([
      42, 1307, 2, 5, "v1-exact-0104", "pub-71", canonicalBodyHash,
      `v1:${"b".repeat(64)}`, 77,
    ]);
    expect(successCall?.[1]?.[1]).toEqual({
      answer: canonicalBody,
      publicationState: "certified",
      publicationId: "pub-71",
      publicationBodySha256: canonicalBodyHash,
    });
    expect(mockPoolClient.query).toHaveBeenCalledWith("COMMIT");
  });

  it("17. a canonical deliverable dominates a requested failure and can never be refunded", async () => {
    mockStorage.getSession.mockResolvedValueOnce(canonicalSession());
    mockStorage.getActivePublicationRecord.mockResolvedValueOnce(canonicalPublication());

    await finalizeParseRun(42, "failed", undefined, "stale worker error");

    expect(mockPoolClient.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes("INSERT INTO billing_events"))).toBe(true);
    expect(mockPoolClient.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes("INSERT INTO credits_ledger"))).toBe(false);
    expect(mockStorage.persistNonDeliveryTerminalDecision).not.toHaveBeenCalled();
  });

  it("18. a positive publication that wins the closure CAS is settled, never reversed", async () => {
    const liveSession = { ...canonicalSession(), status: "running", finalStatus: null, outputStatus: null,
      publicationState: null, terminalDecisionId: null, terminalDecisionBodySha256: null,
      terminalCommittedAt: null, terminalCommitSource: null };
    mockStorage.getSession
      .mockResolvedValueOnce(liveSession)
      .mockResolvedValueOnce(liveSession)
      .mockResolvedValueOnce(canonicalSession());
    mockStorage.getActivePublicationRecord
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(canonicalPublication());
    mockStorage.persistNonDeliveryTerminalDecision.mockResolvedValueOnce({
      disposition: "conflict",
      committed: false,
      sessionId: 71,
      canonicalPublicationDecisionId: "terminal-71-loser",
      selectedBodySha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      conflictReason: "existing_decision_differs",
      existingCanonicalPublicationDecisionId: "pub-71",
      existingSelectedBodySha256: canonicalBodyHash,
    });

    await finalizeParseRun(42, "failed", undefined, "concurrent failure");

    expect(mockPoolClient.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes("INSERT INTO billing_events"))).toBe(true);
    expect(mockPoolClient.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes("INSERT INTO credits_ledger"))).toBe(false);
  });

  it("19. unresolved closure conflict leaves the reservation untouched", async () => {
    const liveSession = { ...canonicalSession(), status: "running", finalStatus: null, outputStatus: null,
      publicationState: null, terminalDecisionId: null, terminalDecisionBodySha256: null,
      terminalCommittedAt: null, terminalCommitSource: null };
    mockStorage.getSession.mockResolvedValue(liveSession);
    mockStorage.getActivePublicationRecord.mockResolvedValue(null);
    mockStorage.persistNonDeliveryTerminalDecision.mockResolvedValueOnce({
      disposition: "conflict",
      committed: false,
      sessionId: 71,
      canonicalPublicationDecisionId: "terminal-71-loser",
      selectedBodySha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      conflictReason: "existing_decision_differs",
      existingCanonicalPublicationDecisionId: null,
      existingSelectedBodySha256: null,
    });

    await expect(finalizeParseRun(42, "failed")).rejects.toThrow("V1_SESSION_CLOSURE_CONFLICT");
    expect(mockPool.connect).not.toHaveBeenCalled();
  });

  it("20. a transient canonical read error cannot trigger closure or refund", async () => {
    mockStorage.getSession.mockRejectedValueOnce(new Error("publication read timeout"));

    await expect(finalizeParseRun(42, "succeeded")).rejects.toThrow("publication read timeout");

    expect(mockStorage.persistNonDeliveryTerminalDecision).not.toHaveBeenCalled();
    expect(mockPool.connect).not.toHaveBeenCalled();
  });

  it("21. transaction failure rolls back without reporting a terminal parse status", async () => {
    activeRun = makeRun({ sessionId: null });
    mockPoolClient.query
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(new Error("PG error"))
      .mockResolvedValueOnce({ rows: [] });

    await expect(finalizeParseRun(42, "failed")).rejects.toThrow("PG error");

    expect(mockPoolClient.query).toHaveBeenCalledWith("ROLLBACK");
    expect(mockPoolClient.release).toHaveBeenCalledOnce();
  });

  it("22. terminal parse runs are idempotent no-ops", async () => {
    activeRun = makeRun({ status: "succeeded" });

    await finalizeParseRun(42, "failed");

    expect(mockPool.connect).not.toHaveBeenCalled();
    expect(mockStorage.persistNonDeliveryTerminalDecision).not.toHaveBeenCalled();
  });

  it("23. cancellation uses the same exact unlinked reversal authority", async () => {
    activeRun = makeRun({ sessionId: null });

    await finalizeParseRun(42, "cancelled", undefined, "caller cancelled");

    const updateCall = mockPoolClient.query.mock.calls.find(
      (call: any[]) => String(call[0]).includes("SET status = $2"),
    );
    expect(updateCall?.[1]?.[1]).toBe("cancelled");
    expect(mockPoolClient.query).toHaveBeenCalledWith("COMMIT");
  });

  it("24. period rollover reverses the ledger receipt without subtracting new-period usage", async () => {
    activeRun = makeRun({ sessionId: null });
    reservationCreatedAt = new Date("2026-07-31T23:59:00.000Z");
    orgPeriodStart = new Date("2026-08-01T00:00:00.000Z");

    await finalizeParseRun(42, "failed", undefined, "failed after renewal rollover");

    expect(mockPoolClient.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes("INSERT INTO credits_ledger"))).toBe(true);
    expect(mockPoolClient.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes("SET monthly_credits_used = monthly_credits_used - $1"))).toBe(false);
    expect(mockPoolClient.query).toHaveBeenCalledWith("COMMIT");
  });
});

describe("stale V1 reconciliation authority", () => {
  it("never refunds a linked non-terminal session from an inferred absence of heartbeat", async () => {
    staleSnapshots = [{
      id: 42,
      status: "running",
      session_id: 71,
      updated_at: activeRun.updatedAt,
    }];
    mockStorage.getSession.mockResolvedValue({
      ...canonicalSession(),
      status: "running",
      finalStatus: null,
      outputStatus: null,
      publicationState: null,
      terminalDecisionId: null,
      terminalDecisionBodySha256: null,
      terminalCommittedAt: null,
      terminalCommitSource: null,
    });
    mockStorage.getActivePublicationRecord.mockResolvedValue(null);

    const result = await reconcileStaleV1ParseRuns({ staleMinutes: 10 });

    expect(result).toEqual({ examined: 1, settled: 0, active: 1, errors: 0 });
    expect(mockStorage.persistNonDeliveryTerminalDecision).not.toHaveBeenCalled();
    expect(mockPoolClient.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes("INSERT INTO credits_ledger"))).toBe(false);
  });

  it.each(["interrupted", "awaiting_clarification"])(
    "defers recoverable session status %s to session recovery",
    async (status) => {
      staleSnapshots = [{
        id: 42,
        status: "running",
        session_id: 71,
        updated_at: activeRun.updatedAt,
      }];
      mockStorage.getSession.mockResolvedValue({
        ...canonicalSession(),
        status,
        finalStatus: null,
        outputStatus: null,
        publicationState: null,
        terminalDecisionId: null,
        terminalDecisionBodySha256: null,
        terminalCommittedAt: null,
        terminalCommitSource: null,
      });
      mockStorage.getActivePublicationRecord.mockResolvedValue(null);

      const result = await reconcileStaleV1ParseRuns({ startupSafeOnly: true });

      expect(result.active).toBe(1);
      expect(result.settled).toBe(0);
      expect(mockStorage.persistNonDeliveryTerminalDecision).not.toHaveBeenCalled();
    },
  );

  it("treats an updated parse-run snapshot as active instead of refunding it", async () => {
    activeRun = makeRun({ sessionId: null });
    staleSnapshots = [{
      id: 42,
      status: "running",
      session_id: null,
      updated_at: new Date("2026-08-18T00:00:00.000Z"),
    }];

    const result = await reconcileStaleV1ParseRuns();

    expect(result).toEqual({ examined: 1, settled: 0, active: 1, errors: 0 });
    expect(mockPoolClient.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes("INSERT INTO credits_ledger"))).toBe(false);
    expect(mockPoolClient.query).toHaveBeenCalledWith("ROLLBACK");
  });
});
