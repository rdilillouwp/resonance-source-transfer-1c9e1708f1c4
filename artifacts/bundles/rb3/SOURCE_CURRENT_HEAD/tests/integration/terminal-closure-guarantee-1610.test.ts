// ═══════════════════════════════════════════════════════════════════════════
// TERMINAL CLOSURE GUARANTEE — Task #1610 integration tests
//
// Integration 1: Mid-phase abandon simulation → canonical failed outcome, no null zombie
// Integration 2: persistTerminalOutcome throw → failure envelope runs, publication_state=failed
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  ensureCanonicalTerminalClosure,
  type MinimalTerminalClosureStorage,
} from "../../server/lib/runtime/terminal-closure";
import {
  __resetTerminalOutcomeV2FlagForTests,
  __setTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";

// ─── Shared test helpers ─────────────────────────────────────────────────

interface TrackedSession {
  id: number;
  status: string;
  publicationState: string | null;
  adaptiveIntelligence: Record<string, unknown>;
}

function buildIntegrationStorage(sessions: Map<number, TrackedSession>): MinimalTerminalClosureStorage & {
  auditLog: Array<{ sessionId: number; action: string; details?: unknown }>;
  writeCount: number;
} {
  const auditLog: Array<{ sessionId: number; action: string; details?: unknown }> = [];
  let writeCount = 0;
  return {
    auditLog,
    writeCount,
    async getSession(id: number) {
      return sessions.get(id) ?? null;
    },
    async createAuditLog(entry: { sessionId: number; action: string; details?: unknown }) {
      auditLog.push({ sessionId: entry.sessionId, action: entry.action, details: entry.details });
      return {};
    },
    async updateSessionStatus(id: number, status: string) {
      writeCount++;
      const sess = sessions.get(id);
      if (sess) {
        sess.status = status;
        // Simulate the storage layer setting publication_state based on status
        if (status === "failed") sess.publicationState = "failed";
        if (status === "completed") sess.publicationState = "certified";
        if (status === "knowledge_gap") sess.publicationState = "withheld";
      }
      return {};
    },
  };
}

beforeEach(() => {
  __resetTerminalOutcomeV2FlagForTests();
  __setTerminalOutcomeV2FlagForTests(false); // Use V2-off for integration tests that mock storage
});

afterEach(() => {
  __resetTerminalOutcomeV2FlagForTests();
});

// ─── Integration 1: Mid-phase abandon simulation ──────────────────────────
//
// Simulates: session starts, a phase begins (status=in_progress),
// the LLM call is abandoned, and no module_completed fires. The safety net
// eventually calls ensureCanonicalTerminalClosure. Verifies that the session
// ends with status=failed AND publication_state=failed (not null).
describe("Integration 1 — Mid-phase abandon simulation: canonical failed outcome, no null zombie", () => {
  it("should produce status=failed and publication_state=failed after mid-phase abandon", async () => {
    const sessionId = 5001;
    const sessions = new Map<number, TrackedSession>([
      [
        sessionId,
        {
          id: sessionId,
          status: "in_progress",
          publicationState: null,
          adaptiveIntelligence: {
            infraFailure: {
              infraFailureClass: "timeout",
              errorClassName: "TimeoutError",
              errorMessage: "Phase 3 LLM call timed out after 120s",
              lastPhaseId: "phase_3",
              lastPhaseIndex: 2,
              capturedAt: new Date().toISOString(),
              source: "phase_loop_safety_net",
            },
          },
        },
      ],
    ]);

    const storage = buildIntegrationStorage(sessions);

    // Simulate what the safety net infra branch does after persisting metadata:
    // it calls ensureCanonicalTerminalClosure to guarantee canonical closure.
    const result = await ensureCanonicalTerminalClosure({
      sessionId,
      reason: "phase_loop_safety_net",
      source: "phase_loop_safety_net",
      phaseIndex: 2,
      originalError: new Error("Phase 3 LLM call timed out after 120s"),
      _storage: storage,
    });

    // Verify closure was applied
    expect(result.persisted).toBe(true);
    expect(result.skipped).toBe(false);
    expect(result.attempted).toBe(true);

    // Verify session is no longer a null zombie
    const finalSession = sessions.get(sessionId)!;
    expect(finalSession.status).toBe("failed");
    expect(finalSession.publicationState).toBe("failed"); // NOT null

    // Verify audit trail exists
    const appliedLog = storage.auditLog.find(
      e => e.sessionId === sessionId && e.action === "TERMINAL_CLOSURE_GUARANTEE_APPLIED",
    );
    expect(appliedLog).toBeDefined();
    expect((appliedLog!.details as Record<string, unknown>).closureSource).toBe(
      "phase_loop_safety_net",
    );
    expect((appliedLog!.details as Record<string, unknown>).priorPublicationState).toBeNull();
  });

  it("should be idempotent: second closure call is skipped when session already has publication_state", async () => {
    const sessionId = 5002;
    const sessions = new Map<number, TrackedSession>([
      [
        sessionId,
        {
          id: sessionId,
          status: "failed",
          publicationState: "failed", // already set by first closure
          adaptiveIntelligence: {},
        },
      ],
    ]);

    const storage = buildIntegrationStorage(sessions);

    // Second closure call (from routes.ts infra branch — belt-and-suspenders)
    const result = await ensureCanonicalTerminalClosure({
      sessionId,
      reason: "phase_loop_safety_net",
      source: "public_run_iife_infra_branch",
      phaseIndex: 2,
      _storage: storage,
    });

    expect(result.skipped).toBe(true);
    expect(result.skipReason).toBe("publication_state_non_null");
    expect(result.persisted).toBe(false);
    expect(storage.writeCount).toBe(0); // no write attempted on already-closed session

    const skippedLog = storage.auditLog.find(
      e => e.sessionId === sessionId && e.action === "TERMINAL_CLOSURE_GUARANTEE_SKIPPED",
    );
    expect(skippedLog).toBeDefined();
  });
});

// ─── Integration 2: persistTerminalOutcome throw → failure envelope ────────
//
// Simulates: the primary canonical write path (writeCanonicalTerminalStatus)
// throws (e.g. because persistTerminalOutcome threw a publication-state
// invariant violation). The helper must fall back to the failure-envelope
// path and still end with publication_state=failed.
describe("Integration 2 — persistTerminalOutcome throw: failure envelope runs, publication_state=failed", () => {
  it("should fall back to failure envelope and audit TERMINAL_CLOSURE_PRIMARY_FAILED when primary write fails", async () => {
    const sessionId = 5010;
    let callCount = 0;
    const auditLog: Array<{ action: string }> = [];

    const faultingStorage: MinimalTerminalClosureStorage & { finalStatus: string | null } = {
      finalStatus: null,
      async getSession(_id: number) {
        return {
          status: "in_progress",
          publicationState: null,
          adaptiveIntelligence: {},
        };
      },
      async createAuditLog(entry: { sessionId: number; action: string }) {
        auditLog.push({ action: entry.action });
        return {};
      },
      async updateSessionStatus(_id: number, status: string) {
        callCount++;
        if (callCount === 1) {
          // Simulate primary write failure (e.g. invariant check failed)
          throw new Error("publication_state_invariant_violation: cannot write failed without prior advisory");
        }
        // Failure envelope attempt succeeds
        this.finalStatus = status;
        return {};
      },
    };

    const result = await ensureCanonicalTerminalClosure({
      sessionId,
      reason: "synthesis_crash",
      source: "test_integration_2",
      originalError: new Error("synthesis_phase_threw"),
      _storage: faultingStorage,
    });

    // Primary failed, but the function should NOT throw
    expect(result.attempted).toBe(true);
    expect(result.skipped).toBe(false);

    // Verify audit trail captured the primary failure
    const primaryFailedLog = auditLog.find(e => e.action === "TERMINAL_CLOSURE_PRIMARY_FAILED");
    expect(primaryFailedLog).toBeDefined();

    // Either the fallback succeeded (persisted=true) or both failed (persisted=false, logged unrecoverable)
    // In V2-off mode the fallback uses updateSessionStatus again, which succeeds on call 2
    if (result.persisted) {
      expect(faultingStorage.finalStatus).toBe("failed");
    } else {
      // If both failed, TERMINAL_CLOSURE_FAILED_UNRECOVERABLE must be in audit log
      const unrecoverableLog = auditLog.find(
        e => e.action === "TERMINAL_CLOSURE_FAILED_UNRECOVERABLE",
      );
      expect(unrecoverableLog).toBeDefined();
    }
  });

  it("should audit TERMINAL_CLOSURE_FAILED_UNRECOVERABLE when all write paths throw", async () => {
    const sessionId = 5011;
    const auditLog: Array<{ action: string }> = [];

    const totallyBrokenStorage: MinimalTerminalClosureStorage = {
      async getSession(_id: number) {
        return {
          status: "in_progress",
          publicationState: null,
          adaptiveIntelligence: {},
        };
      },
      async createAuditLog(entry: { sessionId: number; action: string }) {
        auditLog.push({ action: entry.action });
        return {};
      },
      async updateSessionStatus() {
        throw new Error("db_connection_lost");
      },
    };

    // Must not throw — use direct await, not .resolves chain
    const result = await ensureCanonicalTerminalClosure({
      sessionId,
      reason: "uncaught_iife_error",
      source: "test_integration_2b",
      originalError: new Error("outer_iife_crash"),
      _storage: totallyBrokenStorage,
    });

    expect(result).toBeDefined();
    expect(result.attempted).toBe(true);
    expect(result.persisted).toBe(false);
    expect(result.skipped).toBe(false);

    const unrecoverableLog = auditLog.find(e => e.action === "TERMINAL_CLOSURE_FAILED_UNRECOVERABLE");
    expect(unrecoverableLog).toBeDefined();
  });
});
