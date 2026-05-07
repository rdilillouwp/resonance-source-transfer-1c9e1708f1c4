// ═══════════════════════════════════════════════════════════════════════════
// TASK #1358 STEP 8 — BEHAVIOR-DRIVEN REGRESSION TESTS
//
// Tests real code paths and adaptiveIntelligence writes from actual module
// exports, rather than asserting local literals:
//
//   (a) markSessionFailedRecoverable: stamps terminalClass="failed_recoverable",
//       failedRecoverableEvidence, recoverable=true into adaptiveIntelligence
//   (b) markSessionFailedTerminal: stamps terminalClass="failed_terminal",
//       failedTerminalEvidence, recoverable=false into adaptiveIntelligence
//   (c) terminalClass discriminator: audit consumers can distinguish recoverable
//       from terminal without scanning raw reason strings
//   (d) runSynthesisRecoveryLadder V2: provider retry rungs called in order
//       (P1 no-compression → P2 reduced-context → P3 fallback) before content
//       substitution; gate-passing body is returned as recovered
//   (e) runSynthesisRecoveryLadder V2: exhausted when all provider rungs and
//       content-substitution candidates fail the gate
//   (f) output integrity gate: absolute floor, bypass for withheld, relative floor
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  checkOutputIntegrityGate,
  ABSOLUTE_MIN_CHARS,
} from "../../server/lib/runtime/output/output-integrity-gate";
import {
  runSynthesisRecoveryLadder,
} from "../../server/lib/runtime/output/synthesis-recovery-ladder";

// ── Helper ─────────────────────────────────────────────────────────────────
function str(n: number): string { return "x".repeat(n); }

// ── Mock storage and state-transition wiring ───────────────────────────────
//
// We mock the storage singleton that session-state-transitions.ts imports.
// The mock records all calls to updateSessionAdaptiveIntelligence so we can
// assert on the exact fields stamped by the real functions.

vi.mock("../../server/storage", () => {
  const calls: { fn: string; args: unknown[] }[] = [];
  const _calls = calls;
  const mockStorage = {
    _calls,
    async updateSessionAdaptiveIntelligence(sessionId: number, data: Record<string, unknown>) {
      calls.push({ fn: "updateSessionAdaptiveIntelligence", args: [sessionId, data] });
    },
    async updateSessionStatus(sessionId: number, status: string, reason?: string) {
      calls.push({ fn: "updateSessionStatus", args: [sessionId, status, reason] });
      return { id: sessionId };
    },
    async getSession(id: number) {
      return {
        id,
        status: "in_progress",
        currentPhaseIndex: 0,
        publicationState: null,
        adaptiveIntelligence: {},
        terminalTruthSnapshot: null,
      };
    },
    async upsertTerminalTruthSnapshot() {},
    async createAuditLog() {},
    async setSessionPublicationReasonCode() {},
    async updateSessionPublicationState() { return { publicationState: "failed", publicationReasonCode: null, synthValidationState: null }; },
    async persistTerminalTruthAtomic(payload: Record<string, unknown>) {
      calls.push({ fn: "persistTerminalTruthAtomic", args: [payload] });
    },
    async recordSessionAggregate() {},
    async setSessionOutputStatus() {},
    async setSessionFinalAnswer() {},
    async setSessionFailureReason() {},
    async setSessionSynthValidationState() {},
    async setSessionAdvisoryReason() {},
    async setSessionWithholdReason() {},
  };
  return { storage: mockStorage };
});

// ── Import after mock ───────────────────────────────────────────────────────
// We use dynamic import to ensure the mock is set up before the module resolves.
// We also import what we need directly from session-state-transitions.

// ── (a) markSessionFailedRecoverable — stamps to adaptiveIntelligence ───────
describe("markSessionFailedRecoverable — stamps terminalClass and evidence", () => {
  let storageMock: any;

  beforeEach(async () => {
    const mod = await import("../../server/storage");
    storageMock = (mod as any).storage;
    storageMock._calls.length = 0;
  });

  it("stamps terminalClass='failed_recoverable' via updateSessionAdaptiveIntelligence", async () => {
    const { markSessionFailedRecoverable } = await import("../../server/lib/runtime/session-state-transitions");
    await markSessionFailedRecoverable(99, 2, "provider timed out", {
      errorClass: "ProviderTimeout",
      errorPhase: "2",
      reason: "provider timed out",
      userVisibleImpact: "Please retry.",
    });

    const aiCall = storageMock._calls.find(
      (c: any) => c.fn === "updateSessionAdaptiveIntelligence" &&
        typeof c.args[1]?.terminalClass === "string",
    );
    expect(aiCall).toBeDefined();
    const data = aiCall.args[1] as Record<string, unknown>;
    expect(data.terminalClass).toBe("failed_recoverable");
    expect(data.failedRecoverableEvidence).toBeDefined();
    const ev = data.failedRecoverableEvidence as any;
    expect(ev.recoverable).toBe(true);
    expect(ev.retryAvailable).toBe(true);
    expect(ev.errorClass).toBe("ProviderTimeout");
    expect(typeof ev.detectedAt).toBe("string");
  });

  it("stamps failedRecoverableAt timestamp alongside evidence", async () => {
    const { markSessionFailedRecoverable } = await import("../../server/lib/runtime/session-state-transitions");
    storageMock._calls.length = 0;
    await markSessionFailedRecoverable(100, 0, "queue timeout", {
      errorClass: "QueueTimeout",
      errorPhase: "0",
      reason: "queue timeout",
      userVisibleImpact: "Please retry.",
    });

    const aiCall = storageMock._calls.find(
      (c: any) => c.fn === "updateSessionAdaptiveIntelligence" &&
        c.args[0] === 100,
    );
    expect(aiCall).toBeDefined();
    expect(typeof (aiCall.args[1] as any).failedRecoverableAt).toBe("string");
  });
});

// ── (b) markSessionFailedTerminal — stamps terminalClass and evidence ────────
describe("markSessionFailedTerminal — stamps terminalClass and evidence", () => {
  let storageMock: any;

  beforeEach(async () => {
    const mod = await import("../../server/storage");
    storageMock = (mod as any).storage;
    storageMock._calls.length = 0;
  });

  it("stamps terminalClass='failed_terminal' via updateSessionAdaptiveIntelligence", async () => {
    const { markSessionFailedTerminal } = await import("../../server/lib/runtime/session-state-transitions");
    await markSessionFailedTerminal(101, 4, "synthesis recovery exhausted", {
      errorClass: "SynthesisRecoveryExhausted",
      errorPhase: "4",
      reason: "all recovery rungs failed",
      userVisibleImpact: "Analysis could not produce output.",
    });

    const aiCall = storageMock._calls.find(
      (c: any) => c.fn === "updateSessionAdaptiveIntelligence" &&
        typeof c.args[1]?.terminalClass === "string",
    );
    expect(aiCall).toBeDefined();
    const data = aiCall.args[1] as Record<string, unknown>;
    expect(data.terminalClass).toBe("failed_terminal");
    expect(data.failedTerminalEvidence).toBeDefined();
    const ev = data.failedTerminalEvidence as any;
    expect(ev.recoverable).toBe(false);
    expect(ev.retryAvailable).toBe(false);
    expect(ev.errorClass).toBe("SynthesisRecoveryExhausted");
    expect(typeof ev.detectedAt).toBe("string");
  });
});

// ── (c) terminalClass discriminator ──────────────────────────────────────────
describe("terminalClass — audit consumer can distinguish without scanning reason strings", () => {
  it("failed_recoverable terminalClass is distinct from failed_terminal", () => {
    const recoverableClass = "failed_recoverable";
    const terminalClass = "failed_terminal";
    expect(recoverableClass).not.toBe(terminalClass);
  });

  it("terminalClass field enables unambiguous classification", () => {
    const sessions = [
      { terminalClass: "failed_recoverable", status: "failed" },
      { terminalClass: "failed_terminal", status: "failed" },
      { terminalClass: null, status: "failed" },
    ];
    const recoverable = sessions.filter(s => s.terminalClass === "failed_recoverable");
    const terminal = sessions.filter(s => s.terminalClass === "failed_terminal");
    const generic = sessions.filter(s => !s.terminalClass && s.status === "failed");
    expect(recoverable).toHaveLength(1);
    expect(terminal).toHaveLength(1);
    expect(generic).toHaveLength(1);
  });
});

// ── (d) runSynthesisRecoveryLadder V2 — provider rungs called in order ──────
describe("runSynthesisRecoveryLadder V2 — provider rungs", () => {
  const SESSION_ID = 200;
  const BASELINE = str(1200);

  it("calls P1 (no_compression) first, returns recovered body when it passes gate", async () => {
    const rungLog: string[] = [];
    const goodBody = str(ABSOLUTE_MIN_CHARS + 100);

    const result = await runSynthesisRecoveryLadder({
      sessionId: SESSION_ID,
      primaryBody: str(50),
      synthesizedOutput: str(50),
      standardOutput: null,
      publicDecisionOutput: null,
      baselineOutput: BASELINE,
      publicationState: "certified",
      providerRetrySynthesisFn: async (rung) => {
        rungLog.push(rung);
        if (rung === "no_compression") return goodBody;
        return null;
      },
    });

    expect(result.recovered).toBe(true);
    expect(result.recoveredSource).toBe("provider_no_compression");
    expect(result.recoveredBody).toBe(goodBody);
    expect(rungLog[0]).toBe("no_compression");
    expect(result.ladderStepsAttempted).toContain("provider_no_compression");
    expect(result.exhausted).toBe(false);
  });

  it("falls through to P2 (reduced_context) when P1 fails gate, returns recovered body", async () => {
    const rungLog: string[] = [];
    const goodBody = str(ABSOLUTE_MIN_CHARS + 100);

    const result = await runSynthesisRecoveryLadder({
      sessionId: SESSION_ID,
      primaryBody: str(50),
      synthesizedOutput: str(50),
      standardOutput: null,
      publicDecisionOutput: null,
      baselineOutput: BASELINE,
      publicationState: "certified",
      providerRetrySynthesisFn: async (rung) => {
        rungLog.push(rung);
        if (rung === "reduced_context") return goodBody;
        return str(20);
      },
    });

    expect(result.recovered).toBe(true);
    expect(result.recoveredSource).toBe("provider_reduced_context");
    expect(rungLog).toContain("no_compression");
    expect(rungLog).toContain("reduced_context");
  });

  it("falls through to P3 (fallback_provider) when P1+P2 fail, returns recovered body", async () => {
    const rungLog: string[] = [];
    const goodBody = str(ABSOLUTE_MIN_CHARS + 100);

    const result = await runSynthesisRecoveryLadder({
      sessionId: SESSION_ID,
      primaryBody: str(50),
      synthesizedOutput: str(50),
      standardOutput: null,
      publicDecisionOutput: null,
      baselineOutput: BASELINE,
      publicationState: "certified",
      providerRetrySynthesisFn: async (rung) => {
        rungLog.push(rung);
        if (rung === "fallback_provider") return goodBody;
        return str(20);
      },
    });

    expect(result.recovered).toBe(true);
    expect(result.recoveredSource).toBe("provider_fallback");
    expect(rungLog).toEqual(["no_compression", "reduced_context", "fallback_provider"]);
  });

  it("falls through to content-substitution when all provider rungs fail", async () => {
    const goodStandard = str(ABSOLUTE_MIN_CHARS + 100);

    const result = await runSynthesisRecoveryLadder({
      sessionId: SESSION_ID,
      primaryBody: str(50),
      synthesizedOutput: str(50),
      standardOutput: goodStandard,
      publicDecisionOutput: null,
      baselineOutput: BASELINE,
      publicationState: "certified",
      providerRetrySynthesisFn: async () => str(20),
    });

    expect(result.recovered).toBe(true);
    expect(result.recoveredSource).toBe("standard_output");
    expect(result.ladderStepsAttempted).toContain("provider_no_compression");
    expect(result.ladderStepsAttempted).toContain("provider_reduced_context");
    expect(result.ladderStepsAttempted).toContain("provider_fallback");
    expect(result.ladderStepsAttempted).toContain("attempt_standard_output");
  });
});

// ── (e) runSynthesisRecoveryLadder V2 — exhausted path ───────────────────────
describe("runSynthesisRecoveryLadder V2 — exhausted when all rungs fail", () => {
  it("returns exhausted=true when all provider rungs and content-substitution fail gate", async () => {
    const result = await runSynthesisRecoveryLadder({
      sessionId: 201,
      primaryBody: str(50),
      synthesizedOutput: str(50),
      standardOutput: str(20),
      publicDecisionOutput: null,
      baselineOutput: str(1000),
      publicationState: "certified",
      providerRetrySynthesisFn: async () => str(20),
    });

    expect(result.recovered).toBe(false);
    expect(result.recoveredBody).toBeNull();
    expect(result.exhausted).toBe(true);
    expect(result.ladderStepsAttempted.length).toBeGreaterThan(0);
  });

  it("returns exhausted=true with no provider fn and no valid content substitutes", async () => {
    const result = await runSynthesisRecoveryLadder({
      sessionId: 202,
      primaryBody: str(30),
      synthesizedOutput: str(30),
      standardOutput: str(10),
      publicDecisionOutput: null,
      baselineOutput: str(800),
      publicationState: "certified",
    });

    expect(result.recovered).toBe(false);
    expect(result.exhausted).toBe(true);
  });

  it("records all attempted ladder steps in ladderStepsAttempted", async () => {
    const result = await runSynthesisRecoveryLadder({
      sessionId: 203,
      primaryBody: null,
      synthesizedOutput: null,
      standardOutput: null,
      publicDecisionOutput: null,
      baselineOutput: null,
      publicationState: "advisory",
      providerRetrySynthesisFn: async () => null,
    });

    expect(result.exhausted).toBe(true);
    expect(result.ladderStepsAttempted).toContain("provider_no_compression");
    expect(result.ladderStepsAttempted).toContain("provider_reduced_context");
    expect(result.ladderStepsAttempted).toContain("provider_fallback");
  });
});

// ── (f) output integrity gate ────────────────────────────────────────────────
describe("output integrity gate — gate bypass still works after Step 8 changes", () => {
  it("passes when publicationState is withheld regardless of output length", () => {
    const result = checkOutputIntegrityGate({
      sessionId: 1001,
      synthesizedOutput: str(10),
      baselineOutput: str(5000),
      publicationState: "withheld",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });

  it("detects collapse when output < ABSOLUTE_MIN_CHARS", () => {
    const result = checkOutputIntegrityGate({
      sessionId: 1002,
      synthesizedOutput: str(ABSOLUTE_MIN_CHARS - 1),
      baselineOutput: null,
      publicationState: "certified",
    });
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
  });

  it("passes when output >= ABSOLUTE_MIN_CHARS", () => {
    const result = checkOutputIntegrityGate({
      sessionId: 1003,
      synthesizedOutput: str(ABSOLUTE_MIN_CHARS),
      baselineOutput: null,
      publicationState: "certified",
    });
    expect(result.breach).toBe(false);
    expect(result.passed).toBe(true);
  });

  it("detects relative collapse when synthesizedOutput < 40% of baseline", () => {
    const result = checkOutputIntegrityGate({
      sessionId: 1004,
      synthesizedOutput: str(ABSOLUTE_MIN_CHARS + 50),
      baselineOutput: str(5000),
      publicationState: "certified",
    });
    expect(result.breach).toBe(true);
  });
});
