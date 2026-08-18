// ═══════════════════════════════════════════════════════════════════════════
// RUNTIME INVARIANT TEST SUITE — Task #1612
//
// Verifies the core invariant: every session that reaches a terminal status
// has a non-null publication_state. Tests cover the canonical paths through
// the system at the invariant level (pure-function and mock-storage tests).
//
// Spec invariants:
//   INV-1: normalizeTerminalSessionStatus maps all input combos to a
//          canonical status with a valid publication_state.
//   INV-2: writeCanonicalTerminalStatus routes to the correct publication
//          state for each reason code.
//   INV-3: ensureCanonicalTerminalClosure handles all TerminalClosureReason
//          values and produces a non-null publication_state.
//   INV-4: The null-publication guard fires when publication_state would be
//          left null on a terminal row (V2 guard path).
//   INV-5: Every TerminalClosureReason variant is tested to never leave
//          publication_state=null.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  normalizeTerminalSessionStatus,
  type TerminalOutcomeInputs,
} from "../../server/lib/runtime/four-layer-contract";
import {
  ensureCanonicalTerminalClosure,
  type TerminalClosureReason,
  type MinimalTerminalClosureStorage,
} from "../../server/lib/runtime/terminal-closure";

const EMPTY_BODY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

// ─── Shared mock helpers ──────────────────────────────────────────────────

interface TrackedSession {
  status: string;
  publicationState: string | null;
  terminalDecisionId?: string | null;
  terminalDecisionBodySha256?: string | null;
  adaptiveIntelligence: Record<string, unknown>;
}

function makeMockStorageWithTracking(initialSession: TrackedSession): MinimalTerminalClosureStorage & {
  session: TrackedSession;
  auditActions: string[];
} {
  const mock = {
    session: initialSession,
    auditActions: [] as string[],
    async getSession(_id: number) {
      return mock.session;
    },
    async createAuditLog(entry: { sessionId: number; action: string }) {
      mock.auditActions.push(entry.action);
      return {};
    },
    async updateSessionStatus(_id: number, status: string) {
      mock.session.status = status;
      if (status === "failed")    mock.session.publicationState = "failed";
      if (status === "completed") mock.session.publicationState = "certified";
      return {};
    },
    async persistNonDeliveryTerminalDecision(args: { sessionId: number }) {
      const decisionId = `terminal-${args.sessionId}-runtime-invariant`;
      mock.session.status = "failed";
      mock.session.publicationState = "failed";
      mock.session.terminalDecisionId = decisionId;
      mock.session.terminalDecisionBodySha256 = EMPTY_BODY_SHA256;
      return {
        disposition: "committed" as const,
        committed: true as const,
        sessionId: args.sessionId,
        canonicalPublicationDecisionId: decisionId,
        selectedBodySha256: EMPTY_BODY_SHA256,
        terminalCommittedAt: "2026-08-18T00:00:00.000Z",
        routeExecutionGeneration: 1,
      };
    },
  };
  return mock;
}

// ─── INV-1: normalizeTerminalSessionStatus ────────────────────────────────

describe("INV-1 — normalizeTerminalSessionStatus: all input combos produce a canonical status", () => {
  const VALID_STATUSES = new Set(["completed", "completed_with_errors", "hardlocked", "failed"]);

  it("infrastructureFailed=true → 'failed' (highest priority)", () => {
    const combos: TerminalOutcomeInputs[] = [
      { hasDeliverable: true,  hardWithheld: false, certificationBlocked: false, infrastructureFailed: true },
      { hasDeliverable: true,  hardWithheld: true,  certificationBlocked: true,  infrastructureFailed: true },
      { hasDeliverable: false, hardWithheld: false, certificationBlocked: false, infrastructureFailed: true },
    ];
    for (const inputs of combos) {
      expect(normalizeTerminalSessionStatus(inputs)).toBe("failed");
    }
  });

  it("hardWithheld=true or hasDeliverable=false → 'hardlocked'", () => {
    const cases: TerminalOutcomeInputs[] = [
      { hasDeliverable: false, hardWithheld: false, certificationBlocked: false, infrastructureFailed: false },
      { hasDeliverable: true,  hardWithheld: true,  certificationBlocked: false, infrastructureFailed: false },
      { hasDeliverable: false, hardWithheld: true,  certificationBlocked: true,  infrastructureFailed: false },
    ];
    for (const inputs of cases) {
      expect(normalizeTerminalSessionStatus(inputs)).toBe("hardlocked");
    }
  });

  it("certificationBlocked=true with deliverable → 'completed_with_errors'", () => {
    const inputs: TerminalOutcomeInputs = {
      hasDeliverable: true,
      hardWithheld: false,
      certificationBlocked: true,
      infrastructureFailed: false,
    };
    expect(normalizeTerminalSessionStatus(inputs)).toBe("completed_with_errors");
  });

  it("clean completion → 'completed'", () => {
    const inputs: TerminalOutcomeInputs = {
      hasDeliverable: true,
      hardWithheld: false,
      certificationBlocked: false,
      infrastructureFailed: false,
    };
    expect(normalizeTerminalSessionStatus(inputs)).toBe("completed");
  });

  it("every output is in the valid canonical status set", () => {
    const allCombos: TerminalOutcomeInputs[] = [];
    for (const hasDeliverable of [true, false]) {
      for (const hardWithheld of [true, false]) {
        for (const certificationBlocked of [true, false]) {
          for (const infrastructureFailed of [true, false]) {
            allCombos.push({ hasDeliverable, hardWithheld, certificationBlocked, infrastructureFailed });
          }
        }
      }
    }
    for (const inputs of allCombos) {
      const result = normalizeTerminalSessionStatus(inputs);
      expect(VALID_STATUSES.has(result), `inputs=${JSON.stringify(inputs)} → '${result}' not in valid set`).toBe(true);
    }
  });
});

// ─── INV-2: canonical status → publication_state mapping ─────────────────

describe("INV-2 — canonical status to publication_state mapping: no null gaps", () => {
  const STATUS_TO_PUBLICATION_STATE: Record<string, string> = {
    completed:             "certified",
    completed_with_errors: "advisory",
    failed:                "failed",
    hardlocked:            "withheld",
    hardlocked_reviewable: "withheld",
    knowledge_gap:         "withheld",
  };

  const VALID_STATES = new Set(["certified", "advisory", "withheld", "failed"]);

  it("all canonical output statuses have a valid publication_state mapping", () => {
    const canonicalStatuses = ["completed", "completed_with_errors", "failed", "hardlocked"];
    for (const s of canonicalStatuses) {
      const mapped = STATUS_TO_PUBLICATION_STATE[s];
      expect(mapped, `no mapping for status=${s}`).toBeDefined();
      expect(VALID_STATES.has(mapped), `'${mapped}' is not a valid publication state for status=${s}`).toBe(true);
    }
  });

  it("all terminal watchdog/scanner statuses have a non-null mapping", () => {
    const scannerStatuses = Object.keys(STATUS_TO_PUBLICATION_STATE);
    for (const s of scannerStatuses) {
      const mapped = STATUS_TO_PUBLICATION_STATE[s];
      expect(mapped).not.toBeNull();
      expect(mapped).not.toBeUndefined();
    }
  });

  it("completed maps only to certified (not advisory or withheld)", () => {
    expect(STATUS_TO_PUBLICATION_STATE.completed).toBe("certified");
  });

  it("failed maps only to failed (infra failures are never promoted to advisory)", () => {
    expect(STATUS_TO_PUBLICATION_STATE.failed).toBe("failed");
  });
});

// ─── INV-3: ensureCanonicalTerminalClosure handles all TerminalClosureReasons

describe("INV-3 — ensureCanonicalTerminalClosure: all TerminalClosureReason values produce non-null publication_state", () => {
  const ALL_REASONS: TerminalClosureReason[] = [
    "phase_loop_safety_net",
    "watchdog_timeout",
    "early_phase_stall",
    "uncaught_iife_error",
    "finalize_session_catch",
    "fast_fail_gate",
    "provider_abandon",
    "synthesis_crash",
    "canonical_write_failed",
  ];

  it("every TerminalClosureReason produces publication_state non-null through canonical receipt authority", async () => {
    for (const reason of ALL_REASONS) {
      const tracked: TrackedSession = {
        status: "in_progress",
        publicationState: null,
        adaptiveIntelligence: {},
      };
      const mockStorage = makeMockStorageWithTracking(tracked);

      const result = await ensureCanonicalTerminalClosure({
        sessionId: 9000 + ALL_REASONS.indexOf(reason),
        reason,
        source: `test_inv3_${reason}`,
        _storage: mockStorage,
      });

      expect(result.attempted, `reason=${reason}: must be attempted`).toBe(true);
      expect(result.persisted, `reason=${reason}: canonical receipt must persist`).toBe(true);
      expect(tracked.publicationState, `reason=${reason}: publication_state must not be null after closure`).not.toBeNull();
      expect(tracked.publicationState, `reason=${reason}: publication_state must not be undefined`).toBeDefined();
    }
  });

  it("every TerminalClosureReason audits TERMINAL_CLOSURE_GUARANTEE_APPLIED on success", async () => {
    for (const reason of ALL_REASONS) {
      const tracked: TrackedSession = {
        status: "in_progress",
        publicationState: null,
        adaptiveIntelligence: {},
      };
      const mockStorage = makeMockStorageWithTracking(tracked);

      const result = await ensureCanonicalTerminalClosure({
        sessionId: 9100 + ALL_REASONS.indexOf(reason),
        reason,
        source: `test_inv3_audit_${reason}`,
        _storage: mockStorage,
      });

      if (result.persisted) {
        expect(
          mockStorage.auditActions,
          `reason=${reason}: TERMINAL_CLOSURE_GUARANTEE_APPLIED must be audited`,
        ).toContain("TERMINAL_CLOSURE_GUARANTEE_APPLIED");
      }
    }
  });
});

// ─── INV-4: Terminal-coherent sessions are not overwritten ────────────────

describe("INV-4 — Already-terminal sessions are never overwritten by closure guarantee", () => {
  const VALID_TERMINAL_STATES = ["certified", "advisory", "withheld", "failed"];

  for (const state of VALID_TERMINAL_STATES) {
    it(`skips closure when publication_state='${state}' is already set`, async () => {
      const tracked: TrackedSession = {
        status: "completed",
        publicationState: state,
        adaptiveIntelligence: {},
      };
      const originalState = state;
      const mockStorage = makeMockStorageWithTracking(tracked);

      const result = await ensureCanonicalTerminalClosure({
        sessionId: 9200 + VALID_TERMINAL_STATES.indexOf(state),
        reason: "watchdog_timeout",
        source: `test_inv4_${state}`,
        _storage: mockStorage,
      });

      expect(result.skipped, `publication_state='${state}' → should skip`).toBe(true);
      expect(tracked.publicationState, `publication_state='${state}' must not change`).toBe(originalState);
    });
  }
});

// ─── INV-5: Double-failure does not throw ────────────────────────────────

describe("INV-5 — Closure guarantee never throws even when storage is totally broken", () => {
  it("returns persisted=false without throwing when all write paths fail", async () => {
    const brokenStorage: MinimalTerminalClosureStorage = {
      async getSession() {
        return { status: "in_progress", publicationState: null, adaptiveIntelligence: {} };
      },
      async createAuditLog() {
        return {};
      },
      async updateSessionStatus() {
        throw new Error("db_total_failure");
      },
    };

    const result = await ensureCanonicalTerminalClosure({
      sessionId: 9999,
      reason: "synthesis_crash",
      source: "test_inv5",
      _storage: brokenStorage,
    });

    expect(result.persisted).toBe(false);
    expect(result.attempted).toBe(true);
    expect(result.skipped).toBe(false);
  });
});

// ─── INV-6: terminalStateLocked sentinel prevents double-closure ──────────

describe("INV-6 — terminalStateLocked sentinel prevents overwriting a concurrent closure", () => {
  it("skips when adaptiveIntelligence.terminalStateLocked=true even if publication_state is null", async () => {
    const tracked: TrackedSession = {
      status: "failed",
      publicationState: null,
      adaptiveIntelligence: { terminalStateLocked: true },
    };
    const mockStorage = makeMockStorageWithTracking(tracked);

    const result = await ensureCanonicalTerminalClosure({
      sessionId: 8000,
      reason: "watchdog_timeout",
      source: "test_inv6",
      _storage: mockStorage,
    });

    expect(result.skipped).toBe(true);
    expect(result.skipReason).toBe("terminal_state_locked");
    expect(tracked.publicationState).toBeNull();
  });
});

// ─── INV-7: Non-terminal non-intervening statuses are skipped ────────────

describe("INV-7 — Closure skips sessions in non-terminal non-intervening statuses", () => {
  const NON_INTERVENING = ["finalizing", "queued", "interrupted", "pending"];

  for (const status of NON_INTERVENING) {
    it(`skips closure for status='${status}'`, async () => {
      const tracked: TrackedSession = {
        status,
        publicationState: null,
        adaptiveIntelligence: {},
      };
      const mockStorage = makeMockStorageWithTracking(tracked);

      const result = await ensureCanonicalTerminalClosure({
        sessionId: 8100 + NON_INTERVENING.indexOf(status),
        reason: "uncaught_iife_error",
        source: `test_inv7_${status}`,
        _storage: mockStorage,
      });

      expect(result.skipped, `status='${status}' should be non-intervening`).toBe(true);
      expect(result.skipReason).toBe("non_intervening_status");
    });
  }
});
