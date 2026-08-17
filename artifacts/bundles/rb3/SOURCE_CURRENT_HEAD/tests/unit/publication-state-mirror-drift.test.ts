// ═══════════════════════════════════════════════════════════════════════════
// Task #1031 — Eliminate publication state drift.
//
// `sessions.publication_state` is the SINGLE decision authority. The
// `adaptiveIntelligence.publicationState` JSON mirror must only ever
// reflect a successful column write. These tests pin the contract:
//
//   1. `persistCanonicalTerminalState` must call
//      `updateSessionPublicationState` BEFORE
//      `updateSessionAdaptiveIntelligence` for every branch that resolves
//      a canonical publication state (success + HARDLOCK fail-closed).
//
//   2. If the column write throws (e.g. strict-withhold guard rejects),
//      no AI-envelope mirror is written for that attempt.
//
//   3. The AI-envelope mirror writes only the publicationState /
//      publicationReasonCode / synthValidationState values returned by
//      the column-write receipt — never derived/divergent values.
//
//   4. Gate-fail / certified / fail-closed branches in phase-controller
//      all gate the mirror on a successful column write.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

// Task #1058: under TERMINAL_OUTCOME_V2 the column-before-mirror ordering
// these tests pin is moot — V2 uses a single atomic transaction
// (`storage.persistTerminalTruthAtomic`) and the legacy two-write path is
// unreachable. These tests intentionally pin the V1 ROLLBACK path's
// invariant, so we force V2 OFF for the duration of this file. The mock
// storage below intentionally omits `persistTerminalTruthAtomic` to
// document that the V2 dispatch must NEVER fire here; if a future change
// accidentally enables V2 inside this file, the missing-method TypeError
// will fail the test loudly instead of silently passing.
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

describe("Task #1031 — publication-state column is the single decision authority", () => {
  it("certified success path writes column BEFORE mirror", async () => {
    await persistCanonicalTerminalState(42, "completed", "certified", "delivered");
    const writeOrder = calls
      .map(c => c.fn)
      .filter(
        f =>
          f === "updateSessionPublicationState" ||
          f === "updateSessionAdaptiveIntelligence",
      );
    expect(writeOrder[0]).toBe("updateSessionPublicationState");
    expect(writeOrder).toContain("updateSessionAdaptiveIntelligence");
    expect(writeOrder.indexOf("updateSessionPublicationState"))
      .toBeLessThan(writeOrder.indexOf("updateSessionAdaptiveIntelligence"));
    expect(mockRow.publicationState).toBe("certified");
    expect((mockRow.adaptiveIntelligence as any).publicationState).toBe("certified");
  });

  it("aborts the mirror when the strict-withhold guard rejects the column write", async () => {
    state.rejectColumnWrite = true;
    await persistCanonicalTerminalState(42, "completed", "certified", "delivered");
    const aiCall = calls.find(
      c =>
        c.fn === "updateSessionAdaptiveIntelligence" &&
        typeof (c.args[1] as any)?.publicationState === "string",
    );
    expect(aiCall).toBeUndefined();
    expect(mockRow.publicationState).toBeNull();
    expect((mockRow.adaptiveIntelligence as any).publicationState).toBeUndefined();
    // Should have audited the abort.
    expect(
      calls.some(
        c =>
          c.fn === "createAuditLog" &&
          (c.args[0] as any)?.action === "publication_state_mirror_aborted_no_column_write",
      ),
    ).toBe(true);
  });

  it("HARDLOCK fail-closed branch routes through column write first", async () => {
    // finalStatus/outputStatus that does NOT map to any canonical state
    // forces the validator to reject and the function to fail-closed to HARDLOCK.
    await persistCanonicalTerminalState(42, "completed", "bogus_final", "bogus_output");
    expect(mockRow.publicationState).toBe("withheld");
    const aiMirror = calls.find(
      c =>
        c.fn === "updateSessionAdaptiveIntelligence" &&
        (c.args[1] as any)?.terminalState === "HARDLOCK",
    );
    expect(aiMirror).toBeDefined();
    expect((aiMirror!.args[1] as any).publicationState).toBe("withheld");
  });

  it("HARDLOCK fail-closed branch aborts mirror when column write throws", async () => {
    state.rejectColumnWrite = true;
    state.rejectionMessage = "strict-withhold-code rejected";
    await persistCanonicalTerminalState(42, "completed", "bogus_final", "bogus_output");
    expect(mockRow.publicationState).toBeNull();
    const aiHardlock = calls.find(
      c =>
        c.fn === "updateSessionAdaptiveIntelligence" &&
        (c.args[1] as any)?.terminalState === "HARDLOCK",
    );
    expect(aiHardlock).toBeUndefined();
  });

  it("AI-envelope mirror writes ONLY the values returned by the column-write receipt", async () => {
    await persistCanonicalTerminalState(42, "completed", "knowledge_gap", "withheld");
    // Column write must have happened.
    const colCall = calls.find(c => c.fn === "updateSessionPublicationState");
    expect(colCall).toBeDefined();
    const aiCall = calls.find(
      c =>
        c.fn === "updateSessionAdaptiveIntelligence" &&
        typeof (c.args[1] as any)?.publicationState === "string",
    );
    expect(aiCall).toBeDefined();
    const colArgs = colCall!.args[1] as any;
    const aiArgs = aiCall!.args[1] as any;
    expect(aiArgs.publicationState).toBe(colArgs.publicationState);
    expect(aiArgs.publicationReasonCode).toBe(colArgs.publicationReasonCode);
    expect(aiArgs.synthValidationState).toBe(colArgs.synthValidationState);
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
