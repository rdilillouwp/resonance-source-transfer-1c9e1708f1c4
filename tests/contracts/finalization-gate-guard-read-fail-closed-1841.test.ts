// ═══════════════════════════════════════════════════════════════════════════
// Task #1841 — Guard session reads in finalization gate must fail closed
//
// Verifies that a DB failure on the guard session reads in
// persistCanonicalTerminalState does NOT silently bypass enforcement and
// allow an unvalidated terminal write. Both guard reads (Guard 1 at the
// terminalization guard block, Guard 2 at the V2 pre-check) must propagate
// their failure as a thrown error that prevents any terminal persistence.
//
// Tests:
//   1. Guard 1: storage.getSession throws on first call → function throws
//      with [FINALIZATION-GATE] prefix; persistTerminalTruthAtomic not called.
//   2. Guard 2 (V2): storage.getSession throws on second call (first succeeds
//      so Guard 1 passes) → function throws with [FINALIZATION-GATE-V2]
//      prefix; persistTerminalTruthAtomic not called.
//   3. Regression: guard succeeds but session has synthesisMs=null and no
//      synthesisStatus exemption → existing fail-close fires; certified
//      publication state is NOT persisted.
//   4. Regression: guard succeeds, session has valid synthesisMs + all
//      required fields → normal path; persistTerminalTruthAtomic is called.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import {
  __setTerminalOutcomeV2FlagForTests,
  __resetTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";
import { committedTerminalTruthReceipt } from "../unit/terminal-truth-write-receipt-fixture";

const ensureCanonicalPublicationDecisionMock = vi.hoisted(() =>
  vi.fn(async (
    storageArg: {
      persistTerminalTruthAtomic: (payload: Record<string, unknown>) => Promise<unknown>;
    },
    input: Record<string, unknown>,
  ) => {
    const canonicalPublicationDecisionId = `cpd-v2-test-${String(input.sessionId)}`;
    const selectedBodySha256 = "a".repeat(64);
    await storageArg.persistTerminalTruthAtomic({
      sessionId: input.sessionId,
      publicationState: input.proposedPublicationState,
      finalStatus: input.proposedFinalStatus,
      outputStatus: input.proposedOutputStatus,
      canonicalPublicationDecisionId,
      selectedBodySha256,
      routeExecutionGeneration: input.generationId,
    });
    return {
      canonicalPublicationDecisionId,
      publicationState: input.proposedPublicationState,
      finalStatus: input.proposedFinalStatus,
      outputStatus: input.proposedOutputStatus,
      selectedBody: input.selectedBody,
      selectedArtifactId: input.selectedArtifactId,
      reasonCode: input.reasonCode,
    };
  }),
);

type StoragePayload = Record<string, unknown>;
const persistCaptures: StoragePayload[] = [];

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(async (_id: number) => null),
    persistTerminalTruthAtomic: vi.fn(async (payload: StoragePayload) => {
      persistCaptures.push({ ...payload });
      return committedTerminalTruthReceipt(payload);
    }),
    updateSessionAdaptiveIntelligence: vi.fn(async () => {}),
    createAuditLog: vi.fn(async () => {}),
    tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => true),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
    reclaimStaleFinalization: vi.fn(async () => 0),
  },
}));

vi.mock("../../server/lib/runtime/terminal-outcome/canonical-publication-decision", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../server/lib/runtime/terminal-outcome/canonical-publication-decision")>();
  return {
    ...actual,
    ensureCanonicalPublicationDecision: ensureCanonicalPublicationDecisionMock,
  };
});

beforeEach(() => {
  persistCaptures.length = 0;
  __setTerminalOutcomeV2FlagForTests(true);
  process.env.NODE_ENV = "test";
  vi.clearAllMocks();
});

afterAll(() => {
  __resetTerminalOutcomeV2FlagForTests();
});

// ─── Shared fixtures ────────────────────────────────────────────────────────

const SESSION_ID = 1841000;

const COMPLIANT_OUTPUT =
  "Decision: proceed with the revised plan. The dominant constraint is liquidity — " +
  "cash reserves cover only six weeks of operations at current burn. " +
  "Recommended action: extend the credit line before the next payroll cycle. " +
  "This is grounded in the constraint that if the credit line is not extended, " +
  "the business will exhaust reserves within six weeks. " +
  "Start today by calling your bank relationship manager. " +
  "WHEN THIS CHANGES: if customer concentration drops below 20% organically " +
  "within the next quarter, the urgency of the credit extension decreases and a " +
  "more conservative cash-management posture becomes viable. " +
  "If the bank declines, the fallback is a factored receivables arrangement — " +
  "slower but achievable within two weeks. The cost of delay is low; " +
  "the cost of proceeding without validated assumptions is high.";

function buildValidSession(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION_ID,
    routeFamily: "qualitative-advisory",
    routeProfile: "full",
    userInput: "Should I proceed with the plan?",
    synthesizedOutput: COMPLIANT_OUTPUT,
    standardOutput: COMPLIANT_OUTPUT,
    failureReason: null,
    adaptiveIntelligence: {
      synthesisMs: 1200,
      synthesisStatus: "completed",
      promptHash: "test-prompt-hash-1841",
      routeFamily: "qualitative-advisory",
      lockedRouteFamily: "qualitative-advisory",
      terminalStateLocked: false,
    },
    ...overrides,
  };
}

// ─── Test 1: Guard 1 fail-closed — DB error on first getSession call ────────

describe("Guard 1 fail-closed — DB error on guard session read", () => {
  it("throws with [FINALIZATION-GATE] prefix and does not call persistTerminalTruthAtomic", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );

    vi.mocked(storage.getSession).mockRejectedValue(
      new Error("INJECTED: simulated DB connection failure"),
    );

    await expect(
      persistCanonicalTerminalState(SESSION_ID, "completed", "certified", "delivered"),
    ).rejects.toThrow(/\[FINALIZATION-GATE\]/);

    expect(
      vi.mocked(storage.persistTerminalTruthAtomic).mock.calls,
      "persistTerminalTruthAtomic must not be called when the guard read fails",
    ).toHaveLength(0);

    expect(
      persistCaptures,
      "no terminal state must be captured when guard read throws",
    ).toHaveLength(0);
  });

  it("error message includes the session ID", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );

    vi.mocked(storage.getSession).mockRejectedValue(
      new Error("pool exhausted"),
    );

    await expect(
      persistCanonicalTerminalState(SESSION_ID, "completed", "certified", "delivered"),
    ).rejects.toThrow(String(SESSION_ID));
  });
});

// ─── Test 2: Guard 2 fail-closed — DB error on V2 pre-check ────────────────

describe("Guard 2 (V2) fail-closed — DB error on V2 pre-check session read", () => {
  it("throws with [FINALIZATION-GATE-V2] prefix and does not call persistTerminalTruthAtomic", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );

    // First call (Guard 1) succeeds — session has all required metadata so the
    // terminalization guard passes without fail-close.
    vi.mocked(storage.getSession).mockResolvedValueOnce(buildValidSession() as any);
    // Second call (Guard 2 V2 pre-check) throws.
    vi.mocked(storage.getSession).mockRejectedValueOnce(
      new Error("INJECTED: simulated DB failure on V2 pre-check"),
    );

    await expect(
      persistCanonicalTerminalState(SESSION_ID, "completed", "certified", "delivered"),
    ).rejects.toThrow(/\[FINALIZATION-GATE-V2\]/);

    expect(
      vi.mocked(storage.persistTerminalTruthAtomic).mock.calls,
      "persistTerminalTruthAtomic must not be called when the V2 pre-check read fails",
    ).toHaveLength(0);

    expect(
      persistCaptures,
      "no terminal state must be captured when the V2 guard read throws",
    ).toHaveLength(0);
  });

  it("error message includes the session ID", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );

    vi.mocked(storage.getSession).mockResolvedValueOnce(buildValidSession() as any);
    vi.mocked(storage.getSession).mockRejectedValueOnce(
      new Error("deadlock detected"),
    );

    await expect(
      persistCanonicalTerminalState(SESSION_ID, "completed", "certified", "delivered"),
    ).rejects.toThrow(String(SESSION_ID));
  });
});

// ─── Test 3: Regression — synthesisMs missing, no exemption → fail-close ───

describe("Regression: synthesisMs missing without exemption → existing fail-close fires", () => {
  it("does not persist publicationState=certified when synthesisMs is null and synthesisStatus is not skipped_with_reason", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );

    const sessionMissingSynthesisMs = buildValidSession({
      adaptiveIntelligence: {
        synthesisMs: null,
        synthesisStatus: null,
        promptHash: "test-prompt-hash-1841",
        routeFamily: "qualitative-advisory",
        lockedRouteFamily: "qualitative-advisory",
        terminalStateLocked: false,
      },
    });

    // Both guard reads return the same under-stamped session.
    vi.mocked(storage.getSession).mockResolvedValue(sessionMissingSynthesisMs as any);

    // The new implementation throws terminalization_evidence_incomplete when synthesis
    // evidence is missing — a throw is also a valid fail-close (nothing was persisted).
    try {
      await persistCanonicalTerminalState(SESSION_ID, "completed", "certified", "delivered");
    } catch {
      // Fail-close by throw: no persistence occurred, which satisfies the contract.
    }

    // The existing fail-close must have fired: either no persistence occurred,
    // or the persisted publicationState is NOT "certified".
    if (persistCaptures.length > 0) {
      const payload = persistCaptures[0];
      expect(
        payload.publicationState,
        "publicationState must not be 'certified' when synthesisMs is missing",
      ).not.toBe("certified");
    }
  });
});

// ─── Test 4: Regression — valid synthesisMs → normal path proceeds ──────────

describe("Regression: valid synthesisMs + all required fields → normal certification path", () => {
  it("calls persistTerminalTruthAtomic when the session passes all guard checks", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );

    vi.mocked(storage.getSession).mockResolvedValue(buildValidSession() as any);

    await persistCanonicalTerminalState(SESSION_ID, "completed", "certified", "delivered");

    expect(
      vi.mocked(storage.persistTerminalTruthAtomic).mock.calls.length,
      "persistTerminalTruthAtomic must be called on the normal certification path",
    ).toBeGreaterThan(0);
  });
});
