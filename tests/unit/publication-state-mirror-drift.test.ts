// ═══════════════════════════════════════════════════════════════════════════
// Task #1031 — Eliminate publication state drift.
//
// The canonical atomic terminal writer is the SINGLE decision authority. The
// legacy two-write column/mirror path is retired: a compatibility caller must
// fail closed without manufacturing either half of a terminal decision.
//
// Direct storage mirror writes remain guarded against disagreement with the
// committed publication-state column.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

// The feature flag no longer restores legacy terminal-write authority. Keep it
// OFF here to prove even a stale compatibility configuration fails closed.
const _ORIGINAL_V2_FLAG = process.env.TERMINAL_OUTCOME_V2;
process.env.TERMINAL_OUTCOME_V2 = "false";
afterEach(() => {
  process.env.TERMINAL_OUTCOME_V2 = "false";
});
afterAll(() => {
  if (_ORIGINAL_V2_FLAG === undefined) {
    delete process.env.TERMINAL_OUTCOME_V2;
  } else {
    process.env.TERMINAL_OUTCOME_V2 = _ORIGINAL_V2_FLAG;
  }
});

vi.mock("../../server/storage", () => {
  type Call = { fn: string; args: unknown[] };
  const calls: Call[] = [];
  const mockSessionRow: {
    id: number;
    status: string;
    publicationState: string | null;
    publicationReasonCode: string | null;
    synthValidationState: string | null;
    adaptiveIntelligence: Record<string, unknown> | null;
  } = {
    id: 42,
    status: "completed",
    publicationState: null,
    publicationReasonCode: null,
    synthValidationState: null,
    adaptiveIntelligence: {
      // promptHash required so the terminalization guard's promptHash-on-positive-outcome
      // anomaly check does not fire and insert an extra updateSessionAdaptiveIntelligence call
      // ahead of the updateSessionPublicationState write (which the write-order test verifies).
      promptHash: "mock-prompt-hash-abc123",
      synthesisMs: 4200,
    },
    // routeProfile required so the terminalization guard's routeProfile-on-positive-outcome
    // fail-close does not fire and insert an extra updateSessionAdaptiveIntelligence call
    // ahead of the updateSessionPublicationState write (which the write-order test verifies).
    routeProfile: "ANALYTICAL",
  };

  const state = {
    rejectColumnWrite: false,
    rejectionMessage: "strict guard rejected withhold code",
  };

  return {
    __mockSessionRow: mockSessionRow,
    __state: state,
    __calls: calls as Call[],
    storage: {
      async getSession(id: number) {
        calls.push({ fn: "getSession", args: [id] });
        return { ...mockSessionRow };
      },
      async updateSessionPublicationState(sessionId: number, fields: any) {
        calls.push({ fn: "updateSessionPublicationState", args: [sessionId, fields] });
        if (state.rejectColumnWrite) {
          throw new Error(state.rejectionMessage);
        }
        mockSessionRow.publicationState = fields.publicationState;
        mockSessionRow.publicationReasonCode = fields.publicationReasonCode;
        mockSessionRow.synthValidationState = fields.synthValidationState;
        return {
          sessionId,
          publicationState: fields.publicationState,
          publicationReasonCode: fields.publicationReasonCode,
          synthValidationState: fields.synthValidationState,
        };
      },
      async updateSessionAdaptiveIntelligence(sessionId: number, data: Record<string, unknown>) {
        calls.push({ fn: "updateSessionAdaptiveIntelligence", args: [sessionId, data] });
        // Mirror the contract enforcement from server/storage.ts: reject
        // any AI-envelope write whose `publicationState` disagrees with
        // the persisted column.
        if (typeof data.publicationState === "string") {
          const colPub = mockSessionRow.publicationState;
          if (colPub !== data.publicationState) {
            throw new Error(
              `[storage:updateSessionAdaptiveIntelligence] publication-state mirror rejected for session ${sessionId}: column='${colPub ?? "<null>"}' incoming='${data.publicationState}'`,
            );
          }
        }
        const merged = {
          ...((mockSessionRow.adaptiveIntelligence as Record<string, unknown> | null) ?? {}),
          ...data,
        };
        mockSessionRow.adaptiveIntelligence = merged;
      },
      async createAuditLog(_data: any) {
        calls.push({ fn: "createAuditLog", args: [_data] });
      },
        touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
        updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
        updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
        updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
        writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
    },
  };
});

import { persistCanonicalTerminalState } from "../../server/lib/runtime/finalization-gate";

const storageMock = await import("../../server/storage");
const mockRow = (storageMock as any).__mockSessionRow as {
  publicationState: string | null;
  publicationReasonCode: string | null;
  synthValidationState: string | null;
  adaptiveIntelligence: Record<string, unknown> | null;
};
const state = (storageMock as any).__state as {
  rejectColumnWrite: boolean;
  rejectionMessage: string;
};
const calls = (storageMock as any).__calls as { fn: string; args: unknown[] }[];

beforeEach(() => {
  calls.length = 0;
  mockRow.publicationState = null;
  mockRow.publicationReasonCode = null;
  mockRow.synthValidationState = null;
  // Task #1358: terminalization guard enforces synthesisMs AND routeFamily (or
  // routeFamilyUnavailableReason) are present for certified/advisory outcomes.
  // Populate both so the guard passes cleanly; tests that want to exercise
  // guard enforcement can clear these fields explicitly before calling
  // persistCanonicalTerminalState.
  mockRow.adaptiveIntelligence = {
    synthesisMs: 100,
    routeFamily: "test_analytical",
    // Task #1358: promptHash present so the terminalization guard's
    // promptHash-on-positive-outcome anomaly stamp does not fire and insert
    // an extra updateSessionAdaptiveIntelligence call ahead of the
    // updateSessionPublicationState write that the order test verifies.
    promptHash: "mock-prompt-hash-abc123",
  };
  state.rejectColumnWrite = false;
  state.rejectionMessage = "strict guard rejected withhold code";
});

describe("Task #1031 — legacy two-write publication path is retired", () => {
  it("does not raw-write either column or mirror when canonical evidence is insufficient", async () => {
    await expect(
      persistCanonicalTerminalState(42, "completed", "certified", "delivered"),
    ).rejects.toThrow(/terminalization_evidence_incomplete/);
    expect(calls.some(c => c.fn === "updateSessionPublicationState")).toBe(false);
    expect(calls.some(
      c => c.fn === "updateSessionAdaptiveIntelligence" &&
        typeof (c.args[1] as any)?.publicationState === "string",
    )).toBe(false);
    expect(mockRow.publicationState).toBeNull();
    expect((mockRow.adaptiveIntelligence as any).publicationState).toBeUndefined();
    expect(calls.some(
      c => c.fn === "createAuditLog" &&
        (c.args[0] as any)?.action === "publication_state_mirror_aborted_no_column_write",
    )).toBe(false);
  });

  it("never reaches the retired raw column writer even when its mock is configured to reject", async () => {
    state.rejectColumnWrite = true;
    await expect(
      persistCanonicalTerminalState(42, "completed", "certified", "delivered"),
    ).rejects.toThrow(/terminalization_evidence_incomplete/);
    const aiCall = calls.find(
      c =>
        c.fn === "updateSessionAdaptiveIntelligence" &&
        typeof (c.args[1] as any)?.publicationState === "string",
    );
    expect(aiCall).toBeUndefined();
    expect(mockRow.publicationState).toBeNull();
    expect((mockRow.adaptiveIntelligence as any).publicationState).toBeUndefined();
    // The legacy writer was not attempted, so there is no legacy abort audit.
    expect(
      calls.some(
        c =>
          c.fn === "createAuditLog" &&
          (c.args[0] as any)?.action === "publication_state_mirror_aborted_no_column_write",
      ),
    ).toBe(false);
  });

  it("invalid tuples fail loudly before the retired HARDLOCK column/mirror path", async () => {
    // finalStatus/outputStatus that does NOT map to any canonical state
    // forces the validator to reject and the function to fail-closed to HARDLOCK.
    await expect(
      persistCanonicalTerminalState(42, "completed", "bogus_final", "bogus_output"),
    ).rejects.toThrow(/cannot derive terminal state/);
    expect(mockRow.publicationState).toBeNull();
    const aiMirror = calls.find(
      c =>
        c.fn === "updateSessionAdaptiveIntelligence" &&
        (c.args[1] as any)?.terminalState === "HARDLOCK",
    );
    expect(aiMirror).toBeUndefined();
  });

  it("invalid tuples cannot reach the retired HARDLOCK writer even when it would throw", async () => {
    state.rejectColumnWrite = true;
    state.rejectionMessage = "strict-withhold-code rejected";
    await expect(
      persistCanonicalTerminalState(42, "completed", "bogus_final", "bogus_output"),
    ).rejects.toThrow(/cannot derive terminal state/);
    expect(mockRow.publicationState).toBeNull();
    const aiHardlock = calls.find(
      c =>
        c.fn === "updateSessionAdaptiveIntelligence" &&
        (c.args[1] as any)?.terminalState === "HARDLOCK",
    );
    expect(aiHardlock).toBeUndefined();
  });

  it("does not manufacture a raw mirror when a canonical knowledge-gap write cannot complete", async () => {
    await expect(
      persistCanonicalTerminalState(42, "completed", "knowledge_gap", "withheld"),
    ).rejects.toThrow();
    const colCall = calls.find(c => c.fn === "updateSessionPublicationState");
    expect(colCall).toBeUndefined();
    const aiCall = calls.find(
      c =>
        c.fn === "updateSessionAdaptiveIntelligence" &&
        typeof (c.args[1] as any)?.publicationState === "string",
    );
    expect(aiCall).toBeUndefined();
    expect(mockRow.publicationState).toBeNull();
  });

  it("AI-envelope mirror that disagrees with the column is rejected at the storage boundary", async () => {
    // Pre-seed the column to a specific publication state.
    mockRow.publicationState = "certified";
    const { storage } = await import("../../server/storage");
    await expect(
      storage.updateSessionAdaptiveIntelligence(42, {
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_OTHER",
      }),
    ).rejects.toThrow(/publication-state mirror rejected/);
  });

  it("AI-envelope mirror is rejected when the column has not been written yet (null column)", async () => {
    // Column starts null in beforeEach. Any caller who tries to mirror a
    // publicationState without first persisting it through
    // updateSessionPublicationState must be rejected.
    mockRow.publicationState = null;
    const { storage } = await import("../../server/storage");
    await expect(
      storage.updateSessionAdaptiveIntelligence(42, {
        publicationState: "advisory",
        publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
      }),
    ).rejects.toThrow(/publication-state mirror rejected/);
    expect((mockRow.adaptiveIntelligence as any).publicationState).toBeUndefined();
  });

  it("AI-envelope mirror that agrees with the column is accepted", async () => {
    mockRow.publicationState = "certified";
    const { storage } = await import("../../server/storage");
    await expect(
      storage.updateSessionAdaptiveIntelligence(42, {
        publicationState: "certified",
        publicationReasonCode: "CERTIFIED",
      }),
    ).resolves.toBeUndefined();
    expect((mockRow.adaptiveIntelligence as any).publicationState).toBe("certified");
  });
});
