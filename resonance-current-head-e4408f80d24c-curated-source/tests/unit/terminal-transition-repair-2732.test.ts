// ─────────────────────────────────────────────────────────────────────────────
// Terminal-Transition Repair — Task #2732
//
// Covers the behavioural contract added by the terminal-transition repair:
//   • A skipped persistence write (claim denied) must surface as skipped=true
//     on the returned TerminalTransitionResult — never as a silent success.
//   • Missing sessions must fail explicitly.
//   • A locked terminal state that matches the requested publication state is
//     treated as idempotent success (lockedIdempotent=true).
//   • A locked terminal state that does NOT match the requested publication
//     state is rejected with skipped=true (not silently overwritten).
//   • Successful writes return neither flag.
//   • Repeated idempotent calls on an advisory session return lockedIdempotent.
//   • markSessionFailedRecoverable and markSessionFailedTerminal propagate the
//     skip signal through the full call chain.
//
// The fixture drives the canonical positive-publication and non-delivery
// receipt seams while exercising the layer above: v2RouteTerminal and its
// seven exported wrappers.
// ─────────────────────────────────────────────────────────────────────────────

import { describe, it, expect, vi, beforeEach } from "vitest";

const authorityMocks = vi.hoisted(() => ({
  persistTerminalOutcome: vi.fn(),
  runCanonicalPublicationForSession: vi.fn(),
  persistNonDeliveryTerminalDecision: vi.fn(),
}));

const RESOLVED_ANSWER_SHA256 = "f6ec2ffdec41a0a401947d429d5a6751b8592c0a7313d49d1224655753c038d6";
const EMPTY_BODY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

// ── Module mocks ─────────────────────────────────────────────────────────────
// Must be hoisted — vi.mock calls are moved to the top of the module by the
// vitest transform regardless of where they appear in source order.

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    persistNonDeliveryTerminalDecision: authorityMocks.persistNonDeliveryTerminalDecision,
  },
}));

vi.mock("../../server/lib/runtime/terminal-outcome", () => ({
  isTerminalOutcomeV2Enabled: vi.fn().mockReturnValue(true),
  persistTerminalOutcome: authorityMocks.persistTerminalOutcome,
  resolveTerminalOutcome: vi.fn().mockReturnValue({
    sessionId: 42,
    publicationState: "certified",
    advisoryCauses: [],
    status: "completed",
    publicationReasonCode: "CERTIFIED",
    validationResult: "passed",
    finalAnswer: "resolved answer",
  }),
  buildFailureEnvelopeOutcome: vi.fn().mockReturnValue({
    sessionId: 42,
    publicationState: "failed",
    advisoryCauses: [],
    status: "failed",
    publicationReasonCode: "RUNTIME_FAILURE",
    validationResult: "failed",
    finalAnswer: null,
  }),
}));

vi.mock("../../server/lib/runtime/terminal-outcome/canonical-publication-decision", () => ({
  runCanonicalPublicationForSession: authorityMocks.runCanonicalPublicationForSession,
}));

// ── Shared helpers ────────────────────────────────────────────────────────────

// Returns a minimal session row with the supplied status and optional lock flag.
function makeSession(
  status: string,
  terminalStateLocked: boolean = false,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 42,
    status,
    synthesizedOutput: "synthesized",
    standardOutput: "standard",
    routeFamily: null,
    finalStatus: null,
    adaptiveIntelligence: { terminalStateLocked } as Record<string, unknown>,
    ...overrides,
  };
}

// ── Imports (after mocks) ─────────────────────────────────────────────────────

import { storage as _storage } from "../../server/storage";
import {
  persistTerminalOutcome as _persistTerminalOutcome,
} from "../../server/lib/runtime/terminal-outcome";
import {
  markSessionCompleted,
  degradeSession,
  withholdSession,
  failSession,
  hardlockSession,
  markSessionFailedRecoverable,
  markSessionFailedTerminal,
} from "../../server/lib/runtime/session-state-transitions";

const storage = _storage as unknown as {
  getSession: ReturnType<typeof vi.fn>;
  updateSessionAdaptiveIntelligence: ReturnType<typeof vi.fn>;
};

const persistTerminalOutcome = _persistTerminalOutcome as ReturnType<typeof vi.fn>;

// ─────────────────────────────────────────────────────────────────────────────

describe("terminal-transition-repair-2732 — v2RouteTerminal result propagation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: persistence succeeds (no skip).
    persistTerminalOutcome.mockResolvedValue({
      sessionId: 42,
      publicationState: "certified",
    });
    authorityMocks.runCanonicalPublicationForSession.mockImplementation(
      async (storageArg: { getSession: (id: number) => Promise<Record<string, unknown> | null> }, sessionId: number, options?: { maximumPublicationState?: string }) => {
        const controlled = await authorityMocks.persistTerminalOutcome();
        const publicationState = options?.maximumPublicationState === "advisory"
          ? "advisory"
          : controlled?.publicationState === "advisory"
            ? "advisory"
            : "certified";
        const canonicalPublicationDecisionId = `cpd-v2-test-${sessionId}-${publicationState}`;
        if (controlled?.skipped !== true) {
          const row = await storageArg.getSession(sessionId);
          if (row) {
            row.status = publicationState === "advisory" ? "completed_with_errors" : "completed";
            row.publicationState = publicationState;
            row.terminalDecisionId = canonicalPublicationDecisionId;
            row.terminalDecisionBodySha256 = RESOLVED_ANSWER_SHA256;
            const ai = (row.adaptiveIntelligence ?? {}) as Record<string, unknown>;
            ai.terminalStateLocked = true;
            row.adaptiveIntelligence = ai;
          }
        }
        return {
          decision: {
            publicationState,
            selectedBody: "resolved answer",
            reasonCode: publicationState === "advisory" ? "TEST_ADVISORY" : "TEST_CERTIFIED",
          },
          persisted: { canonicalPublicationDecisionId },
        };
      },
    );
    authorityMocks.persistNonDeliveryTerminalDecision.mockImplementation(
      async (args: Record<string, unknown>) => {
        const controlled = await authorityMocks.persistTerminalOutcome();
        const sessionId = Number(args.sessionId);
        const publicationState = String(args.publicationState);
        const canonicalPublicationDecisionId = `cpd-v2-test-${sessionId}-${publicationState}`;
        if (controlled?.skipped === true) {
          return {
            disposition: "conflict" as const,
            committed: false as const,
            sessionId,
            canonicalPublicationDecisionId,
            selectedBodySha256: EMPTY_BODY_SHA256,
            conflictReason: "claim_denied" as const,
            existingCanonicalPublicationDecisionId: null,
            existingSelectedBodySha256: null,
          };
        }
        const row = await storage.getSession(sessionId);
        if (row) {
          const terminalClass = String(args.terminalClass ?? "failed");
          row.status = terminalClass === "hardlocked_reviewable"
            ? "hardlocked_reviewable"
            : terminalClass === "hardlocked"
              ? "hardlocked"
              : terminalClass === "knowledge_gap"
                ? "knowledge_gap"
                : "failed";
          row.publicationState = publicationState;
          row.terminalDecisionId = canonicalPublicationDecisionId;
          row.terminalDecisionBodySha256 = EMPTY_BODY_SHA256;
          const ai = (row.adaptiveIntelligence ?? {}) as Record<string, unknown>;
          ai.terminalStateLocked = true;
          row.adaptiveIntelligence = ai;
        }
        return {
          disposition: "committed" as const,
          committed: true as const,
          sessionId,
          canonicalPublicationDecisionId,
          selectedBodySha256: EMPTY_BODY_SHA256,
          terminalCommittedAt: "2026-08-18T00:00:00.000Z",
          routeExecutionGeneration: 1,
        };
      },
    );
  });

  // ── (1) Skipped write: claim denied ────────────────────────────────────────
  describe("skipped write — persistTerminalOutcome returns skipped:true", () => {
    beforeEach(() => {
      storage.getSession.mockResolvedValue(makeSession("in_progress"));
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "certified",
        skipped: true,
      });
    });

    it("markSessionCompleted returns skipped:true and status=failed", async () => {
      const result = await markSessionCompleted(42, 0);
      expect(result.skipped, "skipped flag must be set").toBe(true);
      expect(result.status, "status must be FAILED on skipped write").toBe("failed");
      expect(result.lockedIdempotent, "lockedIdempotent must not be set").toBeUndefined();
    });

    it("degradeSession returns skipped:true and status=failed", async () => {
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "advisory",
        skipped: true,
      });
      const result = await degradeSession(42, 0, "trust_degraded");
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
    });

    it("withholdSession returns skipped:true and status=failed", async () => {
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "withheld",
        skipped: true,
      });
      const result = await withholdSession(42, 0, "ades_withhold");
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
    });

    it("failSession returns skipped:true and status=failed", async () => {
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "failed",
        skipped: true,
      });
      const result = await failSession(42, 0, "infra_error");
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
    });

    it("markSessionFailedRecoverable propagates skipped:true through the chain", async () => {
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "failed",
        skipped: true,
      });
      const result = await markSessionFailedRecoverable(42, 0, "transient_error", {
        errorClass: "QueuedSessionTimeout",
        reason: "watchdog recovery",
        userVisibleImpact: "Please retry.",
      });
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
      expect(result.lockedIdempotent).toBeUndefined();
    });

    it("markSessionFailedTerminal propagates skipped:true through the chain", async () => {
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "failed",
        skipped: true,
      });
      const result = await markSessionFailedTerminal(42, 0, "permanent_error", {
        errorClass: "BudgetExhausted",
        reason: "no output",
        userVisibleImpact: "Analysis could not complete.",
      });
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
    });
  });

  // ── (2) Authorized write: normal success ───────────────────────────────────
  describe("authorized write — persistTerminalOutcome succeeds without skipped flag", () => {
    beforeEach(() => {
      storage.getSession.mockResolvedValue(makeSession("in_progress"));
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "certified",
        // skipped is absent
      });
    });

    it("markSessionCompleted returns correct status with no skip or idempotent flag", async () => {
      const result = await markSessionCompleted(42, 0);
      expect(result.status).toBe("completed");
      expect(result.skipped).toBeUndefined();
      expect(result.lockedIdempotent).toBeUndefined();
    });

    it("degradeSession returns completed_with_errors with no flags", async () => {
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "advisory",
      });
      const result = await degradeSession(42, 0, "downgrade_reason");
      expect(result.status).toBe("completed_with_errors");
      expect(result.skipped).toBeUndefined();
      expect(result.lockedIdempotent).toBeUndefined();
    });

    it("withholdSession returns knowledge_gap with no flags", async () => {
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "withheld",
      });
      const result = await withholdSession(42, 0, "withhold_reason");
      expect(result.status).toBe("knowledge_gap");
      expect(result.skipped).toBeUndefined();
    });

    it("hardlockSession (non-reviewable) returns hardlocked with no flags", async () => {
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "failed",
      });
      const result = await hardlockSession(42, 0, "integrity_violation");
      expect(result.status).toBe("hardlocked");
      expect(result.skipped).toBeUndefined();
    });

    it("hardlockSession (reviewable) returns hardlocked_reviewable with no flags", async () => {
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "failed",
      });
      const result = await hardlockSession(42, 0, "integrity_violation", true);
      expect(result.status).toBe("hardlocked_reviewable");
      expect(result.skipped).toBeUndefined();
    });
  });

  // ── (3) Missing session ────────────────────────────────────────────────────
  describe("missing session — getSession returns null", () => {
    beforeEach(() => {
      storage.getSession.mockResolvedValue(null);
    });

    it("markSessionCompleted returns skipped:true when session is not found", async () => {
      const result = await markSessionCompleted(9999, 0);
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
      // persistence must not have been called
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });

    it("degradeSession returns skipped:true when session is not found", async () => {
      const result = await degradeSession(9999, 0, "reason");
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });

    it("markSessionFailedRecoverable returns skipped:true when session is not found", async () => {
      const result = await markSessionFailedRecoverable(9999, 0, "reason", {
        errorClass: "TestClass",
        reason: "test",
        userVisibleImpact: "n/a",
      });
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });

    it("markSessionCompleted returns skipped:true when getSession throws", async () => {
      storage.getSession.mockRejectedValue(new Error("db connection failed"));
      const result = await markSessionCompleted(9999, 0);
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });
  });

  // ── (4) Locked — compatible state (idempotent success) ────────────────────
  describe("locked terminal state — compatible publication state", () => {
    it("markSessionCompleted returns lockedIdempotent=true when session is already certified (completed)", async () => {
      storage.getSession.mockResolvedValue(
        makeSession("completed", true /* terminalStateLocked */),
      );
      const result = await markSessionCompleted(42, 0);
      expect(result.lockedIdempotent).toBe(true);
      expect(result.status).toBe("completed");
      expect(result.skipped).toBeUndefined();
      // persistence must NOT have been called — no write needed
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });

    it("degradeSession returns lockedIdempotent=true when session is already advisory (completed_with_errors)", async () => {
      storage.getSession.mockResolvedValue(
        makeSession("completed_with_errors", true),
      );
      const result = await degradeSession(42, 0, "repeat_degrade");
      expect(result.lockedIdempotent).toBe(true);
      expect(result.status).toBe("completed_with_errors");
      expect(result.skipped).toBeUndefined();
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });

    it("withholdSession returns lockedIdempotent=true when session is already withheld (knowledge_gap)", async () => {
      storage.getSession.mockResolvedValue(makeSession("knowledge_gap", true));
      const result = await withholdSession(42, 0, "repeat_withhold");
      expect(result.lockedIdempotent).toBe(true);
      expect(result.status).toBe("knowledge_gap");
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });

    it("failSession returns lockedIdempotent=true when session is already failed", async () => {
      storage.getSession.mockResolvedValue(makeSession("failed", true));
      const result = await failSession(42, 0, "repeat_fail");
      expect(result.lockedIdempotent).toBe(true);
      expect(result.status).toBe("failed");
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });

    it("failSession rejects a hardlocked withheld session as incompatible with failed", async () => {
      storage.getSession.mockResolvedValue(makeSession("hardlocked", true));
      const result = await failSession(42, 0, "repeat_fail_on_hardlocked");
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
      expect(result.lockedIdempotent).toBeUndefined();
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });
  });

  // ── (5) Locked — incompatible state (must reject with skipped) ────────────
  describe("locked terminal state — incompatible publication state", () => {
    it("markSessionCompleted returns skipped:true when session is locked as advisory", async () => {
      // Session is locked as advisory (completed_with_errors) — requesting certified is incompatible.
      storage.getSession.mockResolvedValue(
        makeSession("completed_with_errors", true),
      );
      const result = await markSessionCompleted(42, 0);
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
      expect(result.lockedIdempotent).toBeUndefined();
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });

    it("degradeSession returns skipped:true when session is locked as certified", async () => {
      storage.getSession.mockResolvedValue(makeSession("completed", true));
      const result = await degradeSession(42, 0, "downgrade_attempt");
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });

    it("withholdSession returns skipped:true when session is locked as failed", async () => {
      storage.getSession.mockResolvedValue(makeSession("failed", true));
      const result = await withholdSession(42, 0, "incompatible_withhold");
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });

    it("markSessionCompleted returns skipped:true when session is locked as withheld (incompatible)", async () => {
      storage.getSession.mockResolvedValue(makeSession("knowledge_gap", true));
      const result = await markSessionCompleted(42, 0);
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });
  });

  // ── (6) Repeated idempotent calls — advisory session ──────────────────────
  describe("repeated idempotent calls — advisory session", () => {
    it("second degradeSession call on advisory-locked session returns lockedIdempotent without writing", async () => {
      // First call: write succeeds.
      storage.getSession.mockResolvedValue(makeSession("in_progress", false));
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "advisory",
      });
      const first = await degradeSession(42, 0, "initial_degrade");
      expect(first.status).toBe("completed_with_errors");
      expect(first.skipped).toBeUndefined();
      expect(persistTerminalOutcome).toHaveBeenCalledTimes(1);

      // Second call: session now locked as advisory.
      storage.getSession.mockResolvedValue(makeSession("completed_with_errors", true));
      const second = await degradeSession(42, 0, "repeat_degrade");
      expect(second.lockedIdempotent).toBe(true);
      expect(second.status).toBe("completed_with_errors");
      expect(second.skipped).toBeUndefined();
      // No second persistence write.
      expect(persistTerminalOutcome).toHaveBeenCalledTimes(1);
    });
  });

  // ── (7) Watchdog propagation: markSessionFailedRecoverable / Terminal ──────
  describe("watchdog propagation — skipped write does not surface as recovery success", () => {
    it("markSessionFailedRecoverable with skipped persistence returns skipped:true (watchdog must not emit audit)", async () => {
      storage.getSession.mockResolvedValue(makeSession("in_progress"));
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "failed",
        skipped: true,
      });

      const result = await markSessionFailedRecoverable(42, 0, "watchdog_condition_b", {
        errorClass: "QueuedSessionTimeout",
        reason: "queued 10 min",
        userVisibleImpact: "Please retry.",
      });

      // The result must expose the skip so the watchdog can gate its audit log.
      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
      // Verify the contract: lockedIdempotent is not set on a claim-denied skip.
      expect(result.lockedIdempotent).toBeUndefined();
    });

    it("markSessionFailedTerminal with skipped persistence returns skipped:true", async () => {
      storage.getSession.mockResolvedValue(makeSession("in_progress"));
      persistTerminalOutcome.mockResolvedValue({
        sessionId: 42,
        publicationState: "failed",
        skipped: true,
      });

      const result = await markSessionFailedTerminal(42, 0, "watchdog_condition_a", {
        errorClass: "UnknownStatusRecovery",
        reason: "unknown status",
        userVisibleImpact: "Analysis marked failed.",
      });

      expect(result.skipped).toBe(true);
      expect(result.status).toBe("failed");
    });

    it("markSessionFailedRecoverable on locked-compatible failed session returns lockedIdempotent (watchdog sees no-op)", async () => {
      // Session is already locked as failed — watchdog should treat this as an
      // idempotent no-op, not emit a recovery event.
      storage.getSession.mockResolvedValue(makeSession("failed", true));

      const result = await markSessionFailedRecoverable(42, 0, "watchdog_condition_d", {
        errorClass: "LongRunningSession",
        reason: "45 min",
        userVisibleImpact: "Please retry.",
      });

      expect(result.lockedIdempotent).toBe(true);
      expect(result.status).toBe("failed");
      expect(result.skipped).toBeUndefined();
      expect(persistTerminalOutcome).not.toHaveBeenCalled();
    });
  });
});
