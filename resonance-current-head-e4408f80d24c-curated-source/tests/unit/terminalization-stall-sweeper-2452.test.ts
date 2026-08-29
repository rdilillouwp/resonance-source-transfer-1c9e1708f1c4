// ─────────────────────────────────────────────────────────────────────────────
// STALL-SWEEPER TERMINALIZATION ELIGIBILITY GUARD — Task #2452 regression tests
//
// Verifies that the stall-sweeper and watchdog paths (ensureCanonicalTerminalClosure)
// correctly defer when synthesis is in progress, rather than writing an incorrect
// `failed` terminal state.
//
// Tested guard sites:
//   1. ensureCanonicalTerminalClosure (terminal-closure.ts) — canonical path:
//      synthesis in progress → skip (terminalization_eligibility_deferred)
//   2. ensureCanonicalTerminalClosure (terminal-closure.ts) — synthesis completed:
//      eligible → proceeds to write
//   3. ensureCanonicalTerminalClosure — synthesis "running" → skip
//   4. evaluateTerminalizationEligibility directly — verifies the predicate
//      that backs the computeFinalizationGate and persistTerminalOutcome guards
// ─────────────────────────────────────────────────────────────────────────────

import { describe, it, expect } from "vitest";
import {
  ensureCanonicalTerminalClosure,
  type MinimalTerminalClosureStorage,
} from "../../server/lib/runtime/terminal-closure";
import {
  evaluateTerminalizationEligibility,
} from "../../server/lib/runtime/terminalization-eligibility";

// ─── Mock storage helpers ─────────────────────────────────────────────────────

function makeMockStorage(opts: {
  synthesisStatus?: string;
  status?: string;
  publicationState?: string | null;
  updateShouldThrow?: boolean;
}): MinimalTerminalClosureStorage & {
  updateCallCount: number;
  auditActions: string[];
} {
  let currentStatus = opts.status ?? "in_progress";
  let currentPublicationState = opts.publicationState ?? null;
  let currentDecisionId: string | null = null;
  let currentBodySha256: string | null = null;
  const mock: MinimalTerminalClosureStorage & {
    updateCallCount: number;
    auditActions: string[];
  } = {
    updateCallCount: 0,
    auditActions: [],
    async getSession(_id: number) {
      return {
        status: currentStatus,
        publicationState: currentPublicationState,
        terminalDecisionId: currentDecisionId,
        terminalDecisionBodySha256: currentBodySha256,
        adaptiveIntelligence: opts.synthesisStatus
          ? { synthesisStatus: opts.synthesisStatus }
          : {},
      };
    },
    async createAuditLog(entry: { sessionId: number; action: string }) {
      mock.auditActions.push(entry.action);
      return {};
    },
    async updateSessionStatus(_id: number, _status: string, _phaseIndex?: number) {
      return {};
    },
    async persistNonDeliveryTerminalDecision(args) {
      mock.updateCallCount++;
      if (opts.updateShouldThrow) throw new Error("terminal_writer_mock_failure");
      currentStatus = "failed";
      currentPublicationState = "failed";
      currentDecisionId = `test-${args.sessionId}`;
      currentBodySha256 =
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
      return {
        disposition: "committed",
        committed: true,
        sessionId: args.sessionId,
        canonicalPublicationDecisionId: currentDecisionId,
        selectedBodySha256: currentBodySha256,
        terminalCommittedAt: "2026-08-18T00:00:00.000Z",
        routeExecutionGeneration: 1,
      };
    },
  };
  return mock;
}

// ─── Test setup ───────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// Suite 1 — terminal-closure.ts primary path defers when synthesis in progress
// ─────────────────────────────────────────────────────────────────────────────

describe("ensureCanonicalTerminalClosure — stall-sweeper eligibility guard (Task #2452)", () => {

  it("Case 1: synthesis scheduled → skips failed write with terminalization_eligibility_deferred", async () => {
    const store = makeMockStorage({ synthesisStatus: "scheduled" });
    const result = await ensureCanonicalTerminalClosure({
      sessionId: 99901,
      reason: "watchdog_timeout",
      _storage: store,
    });

    expect(result.skipped).toBe(true);
    expect(result.skipReason).toBe("terminalization_eligibility_deferred");
    expect(result.persisted).toBe(false);
    expect(store.updateCallCount).toBe(0);
    expect(store.auditActions).toContain("TERMINAL_CLOSURE_GUARANTEE_SKIPPED");
  });

  it("Case 2: synthesis running → skips failed write with terminalization_eligibility_deferred", async () => {
    const store = makeMockStorage({ synthesisStatus: "running" });
    const result = await ensureCanonicalTerminalClosure({
      sessionId: 99902,
      reason: "phase_loop_safety_net",
      _storage: store,
    });

    expect(result.skipped).toBe(true);
    expect(result.skipReason).toBe("terminalization_eligibility_deferred");
    expect(result.persisted).toBe(false);
    expect(store.updateCallCount).toBe(0);
  });

  it("Case 3: synthesis completed → eligible, proceeds to write", async () => {
    const store = makeMockStorage({ synthesisStatus: "completed" });
    const result = await ensureCanonicalTerminalClosure({
      sessionId: 99903,
      reason: "watchdog_timeout",
      _storage: store,
    });

    expect(result.persisted).toBe(true);
    expect(result.skipped).toBeFalsy();
    expect(store.updateCallCount).toBe(1);
    expect(store.auditActions).toContain("TERMINAL_CLOSURE_GUARANTEE_APPLIED");
  });

  it("Case 4: no synthesisStatus in AI → eligible (not_scheduled, no blocker), proceeds", async () => {
    const store = makeMockStorage({ synthesisStatus: undefined });
    const result = await ensureCanonicalTerminalClosure({
      sessionId: 99904,
      reason: "watchdog_timeout",
      _storage: store,
    });

    expect(result.persisted).toBe(true);
    expect(store.updateCallCount).toBe(1);
  });

  it("Case 5: synthesis failed (irrecoverable) → eligible (I-4), proceeds to write", async () => {
    const store = makeMockStorage({ synthesisStatus: "failed" });
    const result = await ensureCanonicalTerminalClosure({
      sessionId: 99905,
      reason: "synthesis_crash",
      _storage: store,
    });

    expect(result.persisted).toBe(true);
    expect(result.skipped).toBeFalsy();
    expect(store.updateCallCount).toBe(1);
  });

  it("Case 6: synthesis cancelled → eligible (I-4), proceeds to write", async () => {
    const store = makeMockStorage({ synthesisStatus: "cancelled" });
    const result = await ensureCanonicalTerminalClosure({
      sessionId: 99906,
      reason: "finalize_session_catch",
      _storage: store,
    });

    expect(result.persisted).toBe(true);
    expect(store.updateCallCount).toBe(1);
  });

  it("Case 7: provider_abandon reason → always eligible (I-4 providerExhausted), proceeds", async () => {
    const store = makeMockStorage({ synthesisStatus: "scheduled" });
    const result = await ensureCanonicalTerminalClosure({
      sessionId: 99907,
      reason: "provider_abandon",
      _storage: store,
    });

    expect(result.persisted).toBe(true);
    expect(store.updateCallCount).toBe(1);
  });

  it("Case 8: session already closed (publication_state set) → skips (idempotency, not eligibility check)", async () => {
    const store = makeMockStorage({
      synthesisStatus: "scheduled",
      publicationState: "advisory",
    });
    const result = await ensureCanonicalTerminalClosure({
      sessionId: 99908,
      reason: "watchdog_timeout",
      _storage: store,
    });

    expect(result.skipped).toBe(true);
    expect(result.skipReason).toBe("publication_state_non_null");
    expect(store.updateCallCount).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 2 — evaluateTerminalizationEligibility predicate correctness
//           (backs computeFinalizationGate and persistTerminalOutcome guards)
// ─────────────────────────────────────────────────────────────────────────────

describe("evaluateTerminalizationEligibility — computeFinalizationGate and persistTerminalOutcome guard predicates (Task #2452)", () => {

  it("synthesis scheduled → action=defer, eligible=false", () => {
    const result = evaluateTerminalizationEligibility({
      sessionId: 99910,
      reachablePlannedPhaseIds: [],
      terminalPhaseIds: [],
      unsettledPhaseIds: [],
      canonicalEligibleArtifactIds: [],
      rejectedArtifacts: [],
      synthesisRequired: true,
      synthesisState: "scheduled",
      providerExhausted: false,
      userCancelled: false,
      hardSafetyBlocked: false,
    });
    expect(result.eligible).toBe(false);
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("synthesis_in_progress");
  });

  it("synthesis running → action=defer, eligible=false", () => {
    const result = evaluateTerminalizationEligibility({
      sessionId: 99911,
      reachablePlannedPhaseIds: [],
      terminalPhaseIds: [],
      unsettledPhaseIds: [],
      canonicalEligibleArtifactIds: [],
      rejectedArtifacts: [],
      synthesisRequired: true,
      synthesisState: "running",
      providerExhausted: false,
      userCancelled: false,
      hardSafetyBlocked: false,
    });
    expect(result.eligible).toBe(false);
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("synthesis_in_progress");
  });

  it("synthesis scheduled + providerExhausted → I-4 override, eligible=true", () => {
    const result = evaluateTerminalizationEligibility({
      sessionId: 99912,
      reachablePlannedPhaseIds: [],
      terminalPhaseIds: [],
      unsettledPhaseIds: [],
      canonicalEligibleArtifactIds: [],
      rejectedArtifacts: [],
      synthesisRequired: true,
      synthesisState: "scheduled",
      providerExhausted: true,
      userCancelled: false,
      hardSafetyBlocked: false,
    });
    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
    expect(result.reason).toContain("provider_exhausted");
  });

  it("synthesis completed, eligible artifact present → eligible=true, action=proceed", () => {
    const result = evaluateTerminalizationEligibility({
      sessionId: 99913,
      reachablePlannedPhaseIds: ["phase_1", "phase_2"],
      terminalPhaseIds: ["phase_1", "phase_2"],
      unsettledPhaseIds: [],
      canonicalEligibleArtifactIds: ["art_1"],
      rejectedArtifacts: [],
      synthesisRequired: true,
      synthesisState: "completed",
      providerExhausted: false,
      userCancelled: false,
      hardSafetyBlocked: false,
    });
    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
  });

  it("all phases settled, synthesis not_scheduled, eligible artifacts present → schedule_synthesis", () => {
    const result = evaluateTerminalizationEligibility({
      sessionId: 99914,
      reachablePlannedPhaseIds: ["phase_1", "phase_2"],
      terminalPhaseIds: ["phase_1", "phase_2"],
      unsettledPhaseIds: [],
      canonicalEligibleArtifactIds: ["art_1"],
      rejectedArtifacts: [],
      synthesisRequired: true,
      synthesisState: "not_scheduled",
      providerExhausted: false,
      userCancelled: false,
      hardSafetyBlocked: false,
    });
    expect(result.eligible).toBe(false);
    expect(result.action).toBe("schedule_synthesis");
  });
});
