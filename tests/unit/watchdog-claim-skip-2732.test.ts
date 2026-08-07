// ═══════════════════════════════════════════════════════════════════════════
// WATCHDOG CLAIM SKIP — Task #2732
//
// Verifies the invariant: when persistTerminalOutcome returns {skipped:true}
// (finalization claim denied — another writer holds the lock), the result
// propagates all the way back through v2RouteTerminal →
// markSessionFailedRecoverable so the watchdog caller sees skipped:true
// instead of a silent void success.
//
// Root cause: sessions cycling failed_recoverable ↔ in_progress indefinitely
// because the watchdog believed its terminal write succeeded even when the
// claim gate rejected it.
//
// Three invariants:
//   INV-1  markSessionFailedRecoverable with V2 enabled + claim denied
//          returns {status:"failed", skipped:true}, not void/success
//   INV-2  markSessionFailedTerminal with V2 enabled + claim denied
//          returns {status:"failed", skipped:true}, not void/success
//   INV-3  a successfully-committed write (claim granted) returns no
//          skipped flag, confirming skipped is not always set
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Fake session ─────────────────────────────────────────────────────────────

interface FakeSession {
  id: number;
  status: string;
  currentPhaseIndex: number;
  adaptiveIntelligence: Record<string, unknown>;
  synthesizedOutput: string | null;
  standardOutput: string | null;
  routeFamily: string | null;
  finalizationClaimedBy: string | null;
  finalStatus: string | null;
  outputStatus: string | null;
  failureReason: string | null;
}

const _sessions = new Map<number, FakeSession>();
const _aiUpdates: Array<{ id: number; data: Record<string, unknown> }> = [];

function makeSession(id: number, overrides: Partial<FakeSession> = {}): FakeSession {
  return {
    id,
    status: "in_progress",
    currentPhaseIndex: 3,
    adaptiveIntelligence: {},
    synthesizedOutput: null,
    standardOutput: null,
    routeFamily: null,
    finalizationClaimedBy: null,
    finalStatus: null,
    outputStatus: null,
    failureReason: null,
    ...overrides,
  };
}

// ── Mutable flags (set per-test) ─────────────────────────────────────────────

// Whether persistTerminalOutcome simulates a claim-denied skip.
let _persistShouldSkip = true;
// Whether the V2 flag is on.
let _v2Enabled = true;

// ── Module mocks ─────────────────────────────────────────────────────────────

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(async (id: number) => _sessions.get(id) ?? null),
    updateSessionAdaptiveIntelligence: vi.fn(async (id: number, data: Record<string, unknown>) => {
      _aiUpdates.push({ id, data });
      const s = _sessions.get(id);
      if (s) s.adaptiveIntelligence = { ...s.adaptiveIntelligence, ...data };
    }),
    updateSessionFinalizationStatus: vi.fn(async () => {}),
    updateSessionStatus: vi.fn(async (id: number, status: string) => {
      const s = _sessions.get(id);
      if (s) s.status = status;
      return s ?? { id, status };
    }),
    tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
    reclaimStaleFinalization: vi.fn(async () => 0),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("../../server/lib/runtime/terminal-outcome", () => ({
  isTerminalOutcomeV2Enabled: vi.fn(() => _v2Enabled),
  persistTerminalOutcome: vi.fn(async (storage: unknown, outcome: { sessionId: number; publicationState: string }) => {
    if (_persistShouldSkip) {
      return {
        sessionId: outcome.sessionId,
        publicationState: outcome.publicationState,
        skipped: true as const,
      };
    }
    return {
      sessionId: outcome.sessionId,
      publicationState: outcome.publicationState,
    };
  }),
  buildFailureEnvelopeOutcome: vi.fn((args: { sessionId: number }) => ({
    sessionId: args.sessionId,
    publicationState: "failed",
    publicationReasonCode: "RUNTIME_FAILURE",
    finalAnswer: "Session could not be completed.",
    validationResult: "FAILED",
    advisoryCauses: [],
    withheldCauses: [],
    failureCause: "test",
    suppressedCandidates: [],
    sourceAnswerType: null,
    status: "failed",
  })),
  resolveTerminalOutcome: vi.fn((args: { sessionId: number }) => ({
    sessionId: args.sessionId,
    publicationState: "failed",
    publicationReasonCode: "RUNTIME_FAILURE",
    finalAnswer: "Session could not be completed.",
    validationResult: "FAILED",
    advisoryCauses: [],
    withheldCauses: [],
    failureCause: "test",
    suppressedCandidates: [],
    sourceAnswerType: null,
    status: "failed",
  })),
}));

vi.mock("../../server/lib/runtime/execution-context", () => ({
  mirrorSessionStatusToSnapshot: vi.fn(),
}));

import {
  markSessionFailedRecoverable,
  markSessionFailedTerminal,
} from "../../server/lib/runtime/session-state-transitions";

// ── Tests ────────────────────────────────────────────────────────────────────

describe("INV-1 — markSessionFailedRecoverable: V2 + claim denied → skipped propagates", () => {
  beforeEach(() => {
    _sessions.clear();
    _aiUpdates.length = 0;
    _persistShouldSkip = true;
    _v2Enabled = true;
    vi.clearAllMocks();
    _sessions.set(2001, makeSession(2001));
  });

  it("returns {status:'failed', skipped:true} when persistTerminalOutcome reports claim denied", async () => {
    const result = await markSessionFailedRecoverable(2001, 3, "watchdog_timeout", {
      errorClass: "WatchdogTimeout",
      errorPhase: "3",
      userVisibleImpact: "Session timed out. Please retry.",
    });

    expect(result.skipped).toBe(true);
    expect(result.status).toBe("failed");
    // lockedIdempotent must not be set — this is a denied claim, not an idempotent repeat
    expect(result.lockedIdempotent).toBeUndefined();
  });

  it("does NOT update session status in storage when the claim is denied (no silent success)", async () => {
    const { storage } = await import("../../server/storage");
    await markSessionFailedRecoverable(2001, 3, "watchdog_timeout", {
      errorClass: "WatchdogTimeout",
      userVisibleImpact: "Timeout.",
    });

    // updateSessionStatus should NOT have been called because the write was skipped
    // (V2 path does not call updateSessionStatus separately — the atomic write
    // in persistTerminalOutcome is the single writer, and it was skipped)
    expect(storage.updateSessionStatus).not.toHaveBeenCalled();
  });

  it("still writes evidence to adaptiveIntelligence before attempting the terminal write", async () => {
    await markSessionFailedRecoverable(2001, 3, "watchdog_timeout", {
      errorClass: "WatchdogTimeout",
      userVisibleImpact: "Timeout.",
    });

    // Evidence is stamped into AI blob regardless of whether the terminal write succeeds —
    // this is intentional so admin can see the failure reason even on a claim-denied path.
    const evidenceUpdate = _aiUpdates.find(u => u.id === 2001 && u.data.failedRecoverableEvidence);
    expect(evidenceUpdate).toBeDefined();
    const ev = evidenceUpdate!.data.failedRecoverableEvidence as Record<string, unknown>;
    expect(ev.errorClass).toBe("WatchdogTimeout");
    expect(ev.recoverable).toBe(true);
    expect(ev.retryAvailable).toBe(true);
  });

  it("skipped result is distinct from a lockedIdempotent result", async () => {
    const result = await markSessionFailedRecoverable(2001, 3, "watchdog_timeout", {
      errorClass: "WatchdogTimeout",
      userVisibleImpact: "Timeout.",
    });

    expect(result.skipped).toBe(true);
    expect(result.lockedIdempotent).toBeUndefined();
  });
});

describe("INV-2 — markSessionFailedTerminal: V2 + claim denied → skipped propagates", () => {
  beforeEach(() => {
    _sessions.clear();
    _aiUpdates.length = 0;
    _persistShouldSkip = true;
    _v2Enabled = true;
    vi.clearAllMocks();
    _sessions.set(2002, makeSession(2002));
  });

  it("returns {status:'failed', skipped:true} when persistTerminalOutcome reports claim denied", async () => {
    const result = await markSessionFailedTerminal(2002, 5, "corruption_unrecoverable", {
      errorClass: "CorruptionUnrecoverable",
      errorPhase: "synthesis",
      userVisibleImpact: "Analysis could not be completed. The session has been marked as failed.",
    });

    expect(result.skipped).toBe(true);
    expect(result.status).toBe("failed");
    expect(result.lockedIdempotent).toBeUndefined();
  });

  it("does NOT call updateSessionStatus when claim is denied on the V2 path", async () => {
    const { storage } = await import("../../server/storage");
    await markSessionFailedTerminal(2002, 5, "corruption", {
      errorClass: "Corruption",
      userVisibleImpact: "No output.",
    });

    expect(storage.updateSessionStatus).not.toHaveBeenCalled();
  });
});

describe("INV-3 — successfully-committed write: skipped is not set", () => {
  beforeEach(() => {
    _sessions.clear();
    _aiUpdates.length = 0;
    _persistShouldSkip = false;   // claim granted — write succeeds
    _v2Enabled = true;
    vi.clearAllMocks();
    _sessions.set(2003, makeSession(2003));
  });

  it("markSessionFailedRecoverable returns no skipped flag when claim is granted", async () => {
    const result = await markSessionFailedRecoverable(2003, 3, "watchdog_timeout", {
      errorClass: "WatchdogTimeout",
      userVisibleImpact: "Timeout.",
    });

    expect(result.skipped).toBeUndefined();
    expect(result.status).toBe("failed");
  });

  it("markSessionFailedTerminal returns no skipped flag when claim is granted", async () => {
    const result = await markSessionFailedTerminal(2003, 3, "terminal_failure", {
      errorClass: "TerminalFailure",
      userVisibleImpact: "No output.",
    });

    expect(result.skipped).toBeUndefined();
    expect(result.status).toBe("failed");
  });

  it("skipped=undefined is the confirmed-commit signal — watchdog must treat undefined as success", () => {
    // This test documents the API contract for watchdog callers:
    //   result.skipped === true  → write was denied; do NOT emit success audit events
    //   result.skipped === undefined  → write committed; emit WATCHDOG_CANONICAL_FAILURE_CLOSURE
    //   result.lockedIdempotent === true  → session already in compatible state; no-op
    const claimDenied = { status: "failed" as const, skipped: true as const };
    const claimGranted = { status: "failed" as const };
    const idempotent   = { status: "failed" as const, lockedIdempotent: true as const };

    expect(claimDenied.skipped).toBe(true);
    expect((claimGranted as { skipped?: true }).skipped).toBeUndefined();
    expect((idempotent as { skipped?: true }).skipped).toBeUndefined();
    expect(idempotent.lockedIdempotent).toBe(true);
  });
});
