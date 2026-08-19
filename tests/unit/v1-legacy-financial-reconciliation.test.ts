import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockPool, mockClient, mockStorage } = vi.hoisted(() => ({
  mockClient: { query: vi.fn(), release: vi.fn() },
  mockPool: { query: vi.fn(), connect: vi.fn() },
  mockStorage: {
    getSession: vi.fn(),
    getActivePublicationRecord: vi.fn(),
  },
}));

vi.mock("../../server/db", () => ({ pool: mockPool }));
vi.mock("../../server/storage", () => ({ storage: mockStorage }));

import {
  LEGACY_V1_DUPLICATE_RELEASE_CORRECTION_TYPE,
  LEGACY_V1_USAGE_CORRECTION_TYPE,
  legacyV1CandidateProfileIsClear,
  reconcileLegacyV1FinancialDispositions,
} from "../../server/lib/v1-parse-run-billing";

const runCreatedAt = new Date("2026-08-15T12:00:00.000Z");
const cutoffDate = new Date("2026-08-19T00:00:00.000Z");
const baseRun = {
  id: 299,
  status: "failed",
  org_id: 7,
  tier_id: 2,
  credits_cost: 3,
  session_id: null,
  idempotency_key: "legacy-key-299",
  request_fingerprint_sha256: null,
  created_at: runCreatedAt,
};
const reservation = {
  id: 801,
  org_id: 7,
  amount: -3,
  type: "reservation",
  description: "Reserved for parse run (idempotency: legacy-key-299)",
  parse_run_id: null,
  reverses_ledger_id: null,
  created_at: runCreatedAt,
};

function profile(overrides: Record<string, unknown> = {}) {
  return {
    id: 299,
    status: "failed",
    org_exists: true,
    current_period_start: new Date("2026-08-01T00:00:00.000Z"),
    reservation_count: 1,
    bound_reservation_count: 0,
    reservation_created_at: runCreatedAt,
    billing_count: 0,
    exact_legacy_billing_count: 0,
    linked_ledger_count: 0,
    raw_release_count: 0,
    linked_release_count: 0,
    reversal_count: 0,
    duplicate_correction_count: 0,
    usage_correction_count: 0,
    related_disposition_count: 0,
    ...overrides,
  };
}

let lockedRun = { ...baseRun };
let reservationRows = [reservation];
let ledgerRows: Array<Record<string, unknown>> = [];
let orgPeriodStart: Date | null = new Date("2026-08-01T00:00:00.000Z");
let lockedSessionRows: Array<Record<string, unknown>> = [];
let activePublicationRows: Array<Record<string, unknown>> = [];

beforeEach(() => {
  lockedRun = { ...baseRun };
  reservationRows = [reservation];
  ledgerRows = [];
  lockedSessionRows = [];
  activePublicationRows = [];
  orgPeriodStart = new Date("2026-08-01T00:00:00.000Z");
  mockPool.connect.mockResolvedValue(mockClient);
  mockPool.query.mockResolvedValue({ rows: [profile()] });
  mockClient.query.mockImplementation(async (query: string) => {
    if (query.includes("FROM parse_runs WHERE id = $1 FOR UPDATE")) return { rows: [lockedRun] };
    if (query.includes("type = 'reservation'") && query.includes("FOR UPDATE")) {
      return { rows: reservationRows };
    }
    if (query.includes("FROM billing_events WHERE parse_run_id")) return { rows: [] };
    if (query.includes("OR reverses_ledger_id = $2")) return { rows: ledgerRows };
    if (query.includes("FROM organizations WHERE id = $1 FOR UPDATE")) {
      return { rows: [{ id: 7, monthly_credits_used: 9, current_period_start: orgPeriodStart }] };
    }
    if (query.includes("FROM sessions WHERE id = $1 FOR UPDATE")) return { rows: lockedSessionRows };
    if (query.includes("FROM publication_records") && query.includes("FOR SHARE")) {
      return { rows: activePublicationRows };
    }
    if (query.includes("UPDATE organizations")) return { rows: [{ id: 7 }] };
    if (query.includes("INSERT INTO credits_ledger")) return { rows: [{ id: 900 }] };
    if (query.includes("UPDATE parse_runs")) return { rows: [{ id: 299 }] };
    return { rows: [] };
  });
});

afterEach(() => vi.clearAllMocks());

describe("legacy V1 financial reconciliation", () => {
  it("repairs a missing refund with one evidence-linked reversal and period-aware usage restore", async () => {
    const result = await reconcileLegacyV1FinancialDispositions({ cutoffDate, forceScan: true });

    expect(result).toEqual({ examined: 1, repaired: 1, alreadyClear: 0, blocked: 0, errors: 0 });
    const reversal = mockClient.query.mock.calls.find(([query]) =>
      String(query).includes("'reservation_reversal'")
    );
    expect(reversal?.[1]).toEqual([
      7, 3, "Reversed legacy reservation for failed parse run 299", 299, 801,
    ]);
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("UPDATE organizations"))).toBe(true);
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("SET parse_run_id"))).toBe(false);
  });

  it("keeps microsecond reservation timestamp equality inside Postgres during revalidation", async () => {
    lockedRun = { ...baseRun, created_at: "2026-08-15T12:00:00.123456" };

    const result = await reconcileLegacyV1FinancialDispositions({ cutoffDate, forceScan: true });

    expect(result).toEqual({ examined: 1, repaired: 1, alreadyClear: 0, blocked: 0, errors: 0 });
    const reservationLookup = mockClient.query.mock.calls.find(([query]) =>
      String(query).includes("type = 'reservation'") && String(query).includes("FOR UPDATE")
    );
    expect(String(reservationLookup?.[0])).toContain("SELECT exact_run.created_at");
    expect(String(reservationLookup?.[0])).not.toContain("created_at = $5");
    expect(reservationLookup?.[1]).toEqual([
      299,
      7,
      3,
      "Reserved for parse run (idempotency: legacy-key-299)",
    ]);
  });

  it("leaves a linked-only net-zero release outside the current period unchanged", async () => {
    mockPool.query.mockResolvedValue({ rows: [profile({
      current_period_start: new Date("2026-09-01T00:00:00.000Z"),
      linked_ledger_count: 1,
      linked_release_count: 1,
      related_disposition_count: 1,
    })] });

    const result = await reconcileLegacyV1FinancialDispositions({ cutoffDate, forceScan: true });

    expect(result).toEqual({ examined: 1, repaired: 0, alreadyClear: 1, blocked: 0, errors: 0 });
    expect(mockPool.connect).not.toHaveBeenCalled();
  });

  it("adds only the negative append-only correction for the duplicate-release pair", async () => {
    mockPool.query.mockResolvedValue({ rows: [profile({
      linked_ledger_count: 1,
      raw_release_count: 1,
      linked_release_count: 1,
      related_disposition_count: 2,
    })] });
    ledgerRows = [
      { id: 802, org_id: 7, amount: 3, type: "release", description: "Released for failed parse run 299", parse_run_id: null, reverses_ledger_id: null },
      { id: 803, org_id: 7, amount: 3, type: "release", description: "Released credits for failed parse run 299", parse_run_id: 299, reverses_ledger_id: null },
    ];

    const result = await reconcileLegacyV1FinancialDispositions({ cutoffDate, forceScan: true });

    expect(result.repaired).toBe(1);
    const correction = mockClient.query.mock.calls.find(([, params]) =>
      Array.isArray(params) && params.includes(LEGACY_V1_DUPLICATE_RELEASE_CORRECTION_TYPE)
    );
    expect(correction?.[1]).toEqual([
      7, 3, LEGACY_V1_DUPLICATE_RELEASE_CORRECTION_TYPE,
      "Corrected duplicate legacy release for failed parse run 299", 299,
    ]);
    expect(String(correction?.[0])).toContain("-$2::numeric");
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("UPDATE organizations"))).toBe(false);
  });

  it("repairs a current-period linked-only release with usage only and a zero-amount marker", async () => {
    mockPool.query.mockResolvedValue({ rows: [profile({
      linked_ledger_count: 1,
      linked_release_count: 1,
      related_disposition_count: 1,
    })] });
    ledgerRows = [{
      id: 803, org_id: 7, amount: 3, type: "release",
      description: "Released credits for failed parse run 299",
      parse_run_id: 299, reverses_ledger_id: null,
    }];

    const result = await reconcileLegacyV1FinancialDispositions({ cutoffDate, forceScan: true });

    expect(result.repaired).toBe(1);
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("UPDATE organizations"))).toBe(true);
    const marker = mockClient.query.mock.calls.find(([, params]) =>
      Array.isArray(params) && params.includes(LEGACY_V1_USAGE_CORRECTION_TYPE)
    );
    expect(marker?.[1]).toEqual([
      7, LEGACY_V1_USAGE_CORRECTION_TYPE,
      "Corrected legacy release monthly usage for failed parse run 299", 299,
    ]);
  });

  it("demotes an unbilled legacy success only after locking an exact durable non-delivery session", async () => {
    lockedRun = { ...baseRun, status: "succeeded", session_id: 71 };
    mockPool.query.mockResolvedValue({ rows: [profile({ status: "succeeded" })] });
    lockedSessionRows = [{
      status: "failed", final_status: "failed", output_status: "failed",
      publication_state: "failed", terminal_decision_id: "terminal-71",
      terminal_decision_body_sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      terminal_committed_at: new Date("2026-08-15T12:05:00.000Z"),
      terminal_commit_source: "runtime_failure",
    }];

    const result = await reconcileLegacyV1FinancialDispositions({ cutoffDate, forceScan: true });

    expect(result.repaired).toBe(1);
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("FROM sessions WHERE id = $1 FOR UPDATE"))).toBe(true);
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("SET status = 'failed'"))).toBe(true);
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("'reservation_reversal'"))).toBe(true);
  });

  it("blocks ambiguous reservation evidence and rolls back without any financial mutation", async () => {
    reservationRows = [reservation, { ...reservation, id: 802 }];

    const result = await reconcileLegacyV1FinancialDispositions({ cutoffDate, forceScan: true });

    expect(result.blocked).toBe(1);
    expect(mockClient.query).toHaveBeenCalledWith("ROLLBACK");
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("INSERT INTO credits_ledger"))).toBe(false);
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("UPDATE organizations"))).toBe(false);
  });

  it("blocks when the DB-side exact timestamp reservation lookup returns no row", async () => {
    reservationRows = [];

    const result = await reconcileLegacyV1FinancialDispositions({ cutoffDate, forceScan: true });

    expect(result.blocked).toBe(1);
    const reservationLookup = mockClient.query.mock.calls.find(([query]) =>
      String(query).includes("type = 'reservation'") && String(query).includes("FOR UPDATE")
    );
    expect(String(reservationLookup?.[0])).toContain("SELECT exact_run.created_at");
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("INSERT INTO credits_ledger"))).toBe(false);
  });

  it("blocks an unbilled legacy success when an active publication exists", async () => {
    lockedRun = { ...baseRun, status: "succeeded", session_id: 71 };
    mockPool.query.mockResolvedValue({ rows: [profile({ status: "succeeded" })] });
    lockedSessionRows = [{
      status: "failed", final_status: "failed", output_status: "failed",
      publication_state: "failed", terminal_decision_id: "terminal-71",
      terminal_decision_body_sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      terminal_committed_at: new Date(), terminal_commit_source: "runtime_failure",
    }];
    activePublicationRows = [{ id: 55 }];

    const result = await reconcileLegacyV1FinancialDispositions({ cutoffDate, forceScan: true });

    expect(result.blocked).toBe(1);
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("INSERT INTO credits_ledger"))).toBe(false);
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("UPDATE parse_runs"))).toBe(false);
  });

  it("never repairs a post-cutover NULL-fingerprint row even if a stale prefilter snapshot includes it", async () => {
    lockedRun = { ...baseRun, created_at: cutoffDate };

    const result = await reconcileLegacyV1FinancialDispositions({ cutoffDate, forceScan: true });

    expect(result.repaired).toBe(0);
    expect(mockClient.query.mock.calls.some(([query]) => String(query).includes("INSERT INTO credits_ledger"))).toBe(false);
    expect(mockClient.query).toHaveBeenCalledWith("ROLLBACK");
  });

  it("skips a second in-process scan after a clean startup pass", async () => {
    mockPool.query.mockResolvedValue({ rows: [] });
    await reconcileLegacyV1FinancialDispositions({ cutoffDate, forceScan: true });
    mockPool.query.mockClear();

    const second = await reconcileLegacyV1FinancialDispositions({ cutoffDate });

    expect(second).toEqual({ examined: 0, repaired: 0, alreadyClear: 0, blocked: 0, errors: 0 });
    expect(mockPool.query).not.toHaveBeenCalled();
  });
});

describe("legacy V1 profile classifier", () => {
  it("accepts all exact clear profiles and rejects an unknown linked ledger row", () => {
    expect(legacyV1CandidateProfileIsClear(profile({
      linked_ledger_count: 1, reversal_count: 1, related_disposition_count: 1,
    }))).toBe(true);
    expect(legacyV1CandidateProfileIsClear(profile({
      raw_release_count: 1, related_disposition_count: 1,
    }))).toBe(true);
    expect(legacyV1CandidateProfileIsClear(profile({
      current_period_start: new Date("2026-09-01T00:00:00.000Z"),
      linked_ledger_count: 1, linked_release_count: 1, related_disposition_count: 1,
    }))).toBe(true);
    expect(legacyV1CandidateProfileIsClear(profile({
      linked_ledger_count: 2, raw_release_count: 1, linked_release_count: 1,
      duplicate_correction_count: 1, related_disposition_count: 3,
    }))).toBe(true);
    expect(legacyV1CandidateProfileIsClear(profile({
      linked_ledger_count: 2, linked_release_count: 1, related_disposition_count: 1,
    }))).toBe(false);
  });
});
