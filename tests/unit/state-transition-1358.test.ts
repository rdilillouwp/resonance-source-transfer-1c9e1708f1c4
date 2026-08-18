// ═══════════════════════════════════════════════════════════════════════════
// STATE TRANSITION — Task #1358 regression tests
//
// Covers the new markSessionFailedRecoverable and markSessionFailedTerminal
// helpers: verifies they write structured evidence to adaptiveIntelligence
// and invoke failSession (routing through the V2 path).
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Fake session store (module-level so vi.mock factory can access it) ───────

interface FakeSession {
  id: number;
  status: string;
  currentPhaseIndex: number;
  adaptiveIntelligence: Record<string, unknown>;
  finalStatus: string | null;
  outputStatus: string | null;
  failureReason: string | null;
  publicationState: string | null;
  terminalDecisionId: string | null;
  terminalDecisionBodySha256: string | null;
}

// Module-level to avoid hoisting issues.
const _sessions = new Map<number, FakeSession>();
const _aiUpdates: Array<{ id: number; data: Record<string, unknown> }> = [];
const _statusUpdates: Array<{ id: number; status: string }> = [];
const _finalizationUpdates: Array<{ id: number; fs: string; os: string; reason: string | null }> = [];

function makeSession(id: number): FakeSession {
  return {
    id,
    status: "in_progress",
    currentPhaseIndex: 3,
    adaptiveIntelligence: {},
    finalStatus: null,
    outputStatus: null,
    failureReason: null,
    publicationState: null,
    terminalDecisionId: null,
    terminalDecisionBodySha256: null,
  };
}

// ── Module mocks ─────────────────────────────────────────────────────────────
// vi.mock is hoisted — factory closures must reference module-level variables.

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(async (id: number) => _sessions.get(id) ?? null),
    updateSessionAdaptiveIntelligence: vi.fn(async (id: number, data: Record<string, unknown>) => {
      _aiUpdates.push({ id, data });
      const s = _sessions.get(id);
      if (s) s.adaptiveIntelligence = { ...s.adaptiveIntelligence, ...data };
    }),
    updateSessionFinalizationStatus: vi.fn(async (id: number, fs: string, os: string, reason: string | null) => {
      _finalizationUpdates.push({ id, fs, os, reason });
      const s = _sessions.get(id);
      if (s) { s.finalStatus = fs; s.outputStatus = os; s.failureReason = reason; }
    }),
    updateSessionStatus: vi.fn(async (id: number, status: string) => {
      _statusUpdates.push({ id, status });
      const s = _sessions.get(id);
      if (s) s.status = status;
      return s ?? { id, status } as any;
    }),
    persistNonDeliveryTerminalDecision: vi.fn(async (args: Record<string, unknown>) => {
      const id = Number(args.sessionId);
      const canonicalPublicationDecisionId = `cpd-v2-test-${id}`;
      const selectedBodySha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
      const failureReason = String(args.failureReason ?? "session_failed");
      const s = _sessions.get(id);
      if (s) {
        s.status = "failed";
        s.finalStatus = "failed";
        s.outputStatus = "failed";
        s.failureReason = failureReason;
        s.publicationState = "failed";
        s.terminalDecisionId = canonicalPublicationDecisionId;
        s.terminalDecisionBodySha256 = selectedBodySha256;
      }
      _statusUpdates.push({ id, status: "failed" });
      _finalizationUpdates.push({ id, fs: "failed", os: "failed", reason: failureReason });
      return {
        disposition: "committed" as const,
        committed: true as const,
        sessionId: id,
        canonicalPublicationDecisionId,
        selectedBodySha256,
        terminalCommittedAt: "2026-08-18T00:00:00.000Z",
        routeExecutionGeneration: 1,
      };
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
  isTerminalOutcomeV2Enabled: vi.fn(() => false),
  persistTerminalOutcome: vi.fn(async () => {}),
  buildFailureEnvelopeOutcome: vi.fn(() => ({
    publicationState: "failed",
    publicationReasonCode: "RUNTIME_FAILURE",
    finalAnswer: "Session could not be completed.",
    validationResult: "FAILED",
    advisoryCauses: [],
    withheldCauses: [],
    failureCause: "test",
    suppressedCandidates: [],
    sourceAnswerType: null,
    sessionId: 0,
  })),
  resolveTerminalOutcome: vi.fn(() => ({
    publicationState: "failed",
    publicationReasonCode: "RUNTIME_FAILURE",
    finalAnswer: "Session could not be completed.",
    validationResult: "FAILED",
    advisoryCauses: [],
    withheldCauses: [],
    failureCause: "test",
    suppressedCandidates: [],
    sourceAnswerType: null,
    sessionId: 0,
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

describe("markSessionFailedRecoverable", () => {
  beforeEach(() => {
    _sessions.clear();
    _aiUpdates.length = 0;
    _statusUpdates.length = 0;
    _finalizationUpdates.length = 0;
    vi.clearAllMocks();
    _sessions.set(1001, makeSession(1001));
  });

  it("writes failedRecoverableEvidence to adaptiveIntelligence", async () => {
    await markSessionFailedRecoverable(1001, 3, "AI throttle timeout", {
      errorClass: "ThrottleQueueTimeout",
      errorPhase: "phase_1",
      userVisibleImpact: "The analysis could not complete due to high load.",
    });

    const ev = _aiUpdates.find(u => u.id === 1001 && u.data.failedRecoverableEvidence);
    expect(ev).toBeDefined();
    const evidence = ev!.data.failedRecoverableEvidence as Record<string, unknown>;
    expect(evidence.errorClass).toBe("ThrottleQueueTimeout");
    expect(evidence.recoverable).toBe(true);
    expect(evidence.retryAvailable).toBe(true);
    expect(typeof evidence.detectedAt).toBe("string");
  });

  it("calls failSession (updating session status to failed)", async () => {
    await markSessionFailedRecoverable(1001, 3, "AI throttle timeout", {
      errorClass: "ThrottleQueueTimeout",
      userVisibleImpact: "High load.",
    });

    const s = _sessions.get(1001);
    expect(s?.status).toBe("failed");
  });

  it("stamps failedRecoverableAt timestamp", async () => {
    const before = Date.now();
    await markSessionFailedRecoverable(1001, 3, "test", {
      errorClass: "Test",
      userVisibleImpact: "Test impact.",
    });
    const after = Date.now();

    const ev = _aiUpdates.find(u => u.id === 1001 && u.data.failedRecoverableAt);
    expect(ev).toBeDefined();
    const ts = new Date(ev!.data.failedRecoverableAt as string).getTime();
    expect(ts).toBeGreaterThanOrEqual(before);
    expect(ts).toBeLessThanOrEqual(after);
  });

  it("failure reason includes [RECOVERABLE] prefix in finalization write", async () => {
    await markSessionFailedRecoverable(1001, 3, "queue timeout", {
      errorClass: "QueueTimeout",
      userVisibleImpact: "Timeout.",
    });

    const finUpdate = _finalizationUpdates.find(u => u.id === 1001);
    expect(finUpdate).toBeDefined();
    expect(finUpdate!.reason).toContain("[RECOVERABLE]");
  });
});

describe("markSessionFailedTerminal", () => {
  beforeEach(() => {
    _sessions.clear();
    _aiUpdates.length = 0;
    _statusUpdates.length = 0;
    _finalizationUpdates.length = 0;
    vi.clearAllMocks();
    _sessions.set(1002, makeSession(1002));
  });

  it("writes failedTerminalEvidence to adaptiveIntelligence", async () => {
    await markSessionFailedTerminal(1002, 5, "Synthesis recovery exhausted", {
      errorClass: "SynthesisRecoveryExhausted",
      errorPhase: "synthesis",
      userVisibleImpact: "Analysis could not be synthesized after multiple attempts.",
    });

    const ev = _aiUpdates.find(u => u.id === 1002 && u.data.failedTerminalEvidence);
    expect(ev).toBeDefined();
    const evidence = ev!.data.failedTerminalEvidence as Record<string, unknown>;
    expect(evidence.errorClass).toBe("SynthesisRecoveryExhausted");
    expect(evidence.recoverable).toBe(false);
    expect(evidence.retryAvailable).toBe(false);
    expect(typeof evidence.detectedAt).toBe("string");
  });

  it("calls failSession (updating session status to failed)", async () => {
    await markSessionFailedTerminal(1002, 5, "synthesis exhausted", {
      errorClass: "SynthesisExhausted",
      userVisibleImpact: "No output produced.",
    });

    const s = _sessions.get(1002);
    expect(s?.status).toBe("failed");
  });

  it("failure reason includes [TERMINAL] prefix", async () => {
    await markSessionFailedTerminal(1002, 5, "corruption unrecoverable", {
      errorClass: "CorruptionUnrecoverable",
      userVisibleImpact: "Output corrupted.",
    });

    const finUpdate = _finalizationUpdates.find(u => u.id === 1002);
    expect(finUpdate).toBeDefined();
    expect(finUpdate!.reason).toContain("[TERMINAL]");
  });
});
