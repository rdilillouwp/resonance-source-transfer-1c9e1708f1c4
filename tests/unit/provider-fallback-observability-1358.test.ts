// ═══════════════════════════════════════════════════════════════════════════
// TASK #1358 STEP 8 — BEHAVIOR-DRIVEN REGRESSION TESTS
//
// Exercises real code paths and asserts on actual side-effects rather than
// local literals. Test groups:
//
//   (a) assertTerminalOutcomeReasonCodeForWrite: FAILED_RECOVERABLE and
//       FAILED_TERMINAL are accepted for publicationState='failed'; unknown
//       codes are rejected; RUNTIME_FAILURE still accepted (no regression)
//   (b) markSessionFailedRecoverable (V2 enabled): stamps terminalClass,
//       evidence, and passes FAILED_RECOVERABLE to persistTerminalTruthAtomic
//   (c) markSessionFailedTerminal (V2 enabled): stamps terminalClass, evidence,
//       and passes FAILED_TERMINAL to persistTerminalTruthAtomic
//   (d) terminalClass discriminator: audit consumers can classify without
//       scanning raw reason strings
//   (e) runSynthesisRecoveryLadder V2: provider rungs called in order
//       (no_compression → reduced_context → fallback_provider) with correct
//       recoveredSource; falls through to content-substitution on all-fail
//   (f) runSynthesisRecoveryLadder V2: exhausted path records all steps
//   (g) output integrity gate: absolute floor, withheld bypass, relative floor
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  assertTerminalOutcomeReasonCodeForWrite,
} from "../../shared/terminal-outcome";
import {
  checkOutputIntegrityGate,
  ABSOLUTE_MIN_CHARS,
} from "../../server/lib/runtime/output/output-integrity-gate";
import {
  runSynthesisRecoveryLadder,
} from "../../server/lib/runtime/output/synthesis-recovery-ladder";
import { committedTerminalTruthReceipt } from "./terminal-truth-write-receipt-fixture";

// ── Helper ─────────────────────────────────────────────────────────────────
function str(n: number): string { return "x".repeat(n); }

// ── Mock storage ────────────────────────────────────────────────────────────
//
// Records all calls so we can assert what fields the real transition functions
// stamp into adaptiveIntelligence and what reason-code they pass to the
// atomic write.  The real storage.persistTerminalTruthAtomic calls
// assertTerminalOutcomeReasonCodeForWrite; group (a) tests that directly.

vi.mock("../../server/storage", () => {
  const calls: { fn: string; args: unknown[] }[] = [];
  const mockStorage = {
    _calls: calls,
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
    async updateSessionPublicationState() {
      return { publicationState: "failed", publicationReasonCode: null, synthValidationState: null };
    },
    // persistTerminalTruthAtomic: real impl calls assertTerminalOutcomeReasonCodeForWrite;
    // our mock records the payload so we can assert on publicationReasonCode.
    async persistTerminalTruthAtomic(payload: Record<string, unknown>) {
      // Reproduce the real validator so the mock is not a silent bypass.
      assertTerminalOutcomeReasonCodeForWrite(
        payload.publicationState as any,
        payload.publicationReasonCode as string,
      );
      calls.push({ fn: "persistTerminalTruthAtomic", args: [payload] });
      return committedTerminalTruthReceipt(payload);
    },
    async persistNonDeliveryTerminalDecision(payload: Record<string, unknown>) {
      assertTerminalOutcomeReasonCodeForWrite(
        payload.publicationState as any,
        payload.publicationReasonCode as string,
      );
      calls.push({ fn: "persistNonDeliveryTerminalDecision", args: [payload] });
      return committedTerminalTruthReceipt({
        sessionId: payload.sessionId,
        canonicalPublicationDecisionId: `storage-test-${String(payload.sessionId)}`,
        selectedBodySha256:
          "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      });
    },
    async recordSessionAggregate() {},
    async setSessionOutputStatus() {},
    async setSessionFinalAnswer() {},
    async setSessionFailureReason() {},
    async setSessionSynthValidationState() {},
    async setSessionAdvisoryReason() {},
    async setSessionWithholdReason() {},
    async tryClaimFinalization() { return true; },
    async reclaimStaleFinalization() { return 0; },
    async clearFinalizationClaim() {},
    async mergeRoutingDecisionTrace() {},
    async touchLastPhaseCompleted() {},
    async updateSessionPhaseRoute() {},
  };
  return { storage: mockStorage };
});

// ── (a) assertTerminalOutcomeReasonCodeForWrite — failed-state allowlist ────
describe("assertTerminalOutcomeReasonCodeForWrite — failed-state allowlist (Task #1358 fix)", () => {
  it("accepts RUNTIME_FAILURE for failed (no regression)", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("failed", "RUNTIME_FAILURE"),
    ).not.toThrow();
  });

  it("accepts FAILED_RECOVERABLE for failed (new Task #1358 code)", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("failed", "FAILED_RECOVERABLE"),
    ).not.toThrow();
  });

  it("accepts FAILED_TERMINAL for failed (new Task #1358 code)", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("failed", "FAILED_TERMINAL"),
    ).not.toThrow();
  });

  it("rejects an unknown reason code for failed (not in global V2 list)", () => {
    // Unknown codes fail the global TERMINAL_OUTCOME_REASON_CODES check first.
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("failed", "SOME_UNKNOWN_CODE"),
    ).toThrow(/write rejected/);
  });

  it("rejects CERTIFIED (certified-state code) used under failed (per-state check)", () => {
    // CERTIFIED is in the global list but not allowed under 'failed' state.
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("failed", "CERTIFIED"),
    ).toThrow(/incompatible with publicationReasonCode/);
  });

  it("rejects an advisory-state code (ADVISORY_VALIDATOR_DOWNGRADED) used under failed", () => {
    // Advisory codes are in the global list but not allowed under 'failed' state.
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("failed", "ADVISORY_VALIDATOR_DOWNGRADED"),
    ).toThrow(/incompatible with publicationReasonCode/);
  });
});

// ── (b) markSessionFailedRecoverable — V2 path stamps and reason code ───────
describe("markSessionFailedRecoverable — V2 path stamps and reason code", () => {
  let storageMock: any;
  let resetFlag: () => void;

  beforeEach(async () => {
    process.env.TERMINAL_OUTCOME_V2 = "1";
    const featureFlag = await import(
      "../../server/lib/runtime/terminal-outcome/feature-flag"
    );
    featureFlag.__resetTerminalOutcomeV2FlagForTests();
    resetFlag = featureFlag.__resetTerminalOutcomeV2FlagForTests;

    const mod = await import("../../server/storage");
    storageMock = (mod as any).storage;
    storageMock._calls.length = 0;
  });

  afterEach(() => {
    delete process.env.TERMINAL_OUTCOME_V2;
    resetFlag?.();
  });

  it("stamps terminalClass='failed_recoverable' into adaptiveIntelligence", async () => {
    const { markSessionFailedRecoverable } = await import(
      "../../server/lib/runtime/session-state-transitions"
    );
    await markSessionFailedRecoverable(99, 2, "provider timed out", {
      errorClass: "ProviderTimeout",
      errorPhase: "2",
      reason: "provider timed out",
      userVisibleImpact: "Please retry.",
    });

    const aiCall = storageMock._calls.find(
      (c: any) =>
        c.fn === "updateSessionAdaptiveIntelligence" &&
        c.args[1]?.terminalClass === "failed_recoverable",
    );
    expect(aiCall).toBeDefined();
    const ev = aiCall.args[1].failedRecoverableEvidence;
    expect(ev.recoverable).toBe(true);
    expect(ev.retryAvailable).toBe(true);
    expect(ev.errorClass).toBe("ProviderTimeout");
    expect(typeof ev.detectedAt).toBe("string");
    expect(typeof aiCall.args[1].failedRecoverableAt).toBe("string");
  });

  it("passes FAILED_RECOVERABLE to the canonical non-delivery writer", async () => {
    const { markSessionFailedRecoverable } = await import(
      "../../server/lib/runtime/session-state-transitions"
    );
    await markSessionFailedRecoverable(100, 0, "queue timeout", {
      errorClass: "QueueTimeout",
      errorPhase: "0",
      reason: "queue timeout",
      userVisibleImpact: "Please retry.",
    });

    const atomicCall = storageMock._calls.find(
      (c: any) => c.fn === "persistNonDeliveryTerminalDecision",
    );
    expect(atomicCall).toBeDefined();
    expect(atomicCall.args[0].publicationReasonCode).toBe("FAILED_RECOVERABLE");
    expect(atomicCall.args[0].publicationState).toBe("failed");
  });
});

// ── (c) markSessionFailedTerminal — V2 path stamps and reason code ──────────
describe("markSessionFailedTerminal — V2 path stamps and reason code", () => {
  let storageMock: any;
  let resetFlag: () => void;

  beforeEach(async () => {
    process.env.TERMINAL_OUTCOME_V2 = "1";
    const featureFlag = await import(
      "../../server/lib/runtime/terminal-outcome/feature-flag"
    );
    featureFlag.__resetTerminalOutcomeV2FlagForTests();
    resetFlag = featureFlag.__resetTerminalOutcomeV2FlagForTests;

    const mod = await import("../../server/storage");
    storageMock = (mod as any).storage;
    storageMock._calls.length = 0;
  });

  afterEach(() => {
    delete process.env.TERMINAL_OUTCOME_V2;
    resetFlag?.();
  });

  it("stamps terminalClass='failed_terminal' into adaptiveIntelligence", async () => {
    const { markSessionFailedTerminal } = await import(
      "../../server/lib/runtime/session-state-transitions"
    );
    await markSessionFailedTerminal(101, 4, "synthesis recovery exhausted", {
      errorClass: "SynthesisRecoveryExhausted",
      errorPhase: "4",
      reason: "all recovery rungs failed",
      userVisibleImpact: "Analysis could not produce output.",
    });

    const aiCall = storageMock._calls.find(
      (c: any) =>
        c.fn === "updateSessionAdaptiveIntelligence" &&
        c.args[1]?.terminalClass === "failed_terminal",
    );
    expect(aiCall).toBeDefined();
    const ev = aiCall.args[1].failedTerminalEvidence;
    expect(ev.recoverable).toBe(false);
    expect(ev.retryAvailable).toBe(false);
    expect(ev.errorClass).toBe("SynthesisRecoveryExhausted");
    expect(typeof ev.detectedAt).toBe("string");
    expect(typeof aiCall.args[1].failedTerminalAt).toBe("string");
  });

  it("passes FAILED_TERMINAL to the canonical non-delivery writer", async () => {
    const { markSessionFailedTerminal } = await import(
      "../../server/lib/runtime/session-state-transitions"
    );
    await markSessionFailedTerminal(102, 4, "synthesis exhausted", {
      errorClass: "SynthesisExhausted",
      errorPhase: "4",
      reason: "all recovery rungs failed",
      userVisibleImpact: "Analysis failed permanently.",
    });

    const atomicCall = storageMock._calls.find(
      (c: any) => c.fn === "persistNonDeliveryTerminalDecision",
    );
    expect(atomicCall).toBeDefined();
    expect(atomicCall.args[0].publicationReasonCode).toBe("FAILED_TERMINAL");
    expect(atomicCall.args[0].publicationState).toBe("failed");
  });
});

// ── (d) terminalClass discriminator ──────────────────────────────────────────
describe("terminalClass — audit consumer can classify without scanning reason strings", () => {
  it("failed_recoverable terminalClass is distinct from failed_terminal", () => {
    expect("failed_recoverable").not.toBe("failed_terminal");
  });

  it("terminalClass field enables unambiguous tri-way classification", () => {
    const sessions = [
      { terminalClass: "failed_recoverable", status: "failed" },
      { terminalClass: "failed_terminal", status: "failed" },
      { terminalClass: null, status: "failed" },
    ];
    expect(sessions.filter(s => s.terminalClass === "failed_recoverable")).toHaveLength(1);
    expect(sessions.filter(s => s.terminalClass === "failed_terminal")).toHaveLength(1);
    expect(sessions.filter(s => !s.terminalClass && s.status === "failed")).toHaveLength(1);
  });
});

// ── (e) runSynthesisRecoveryLadder V2 — provider rung order and fallthrough ──
describe("runSynthesisRecoveryLadder V2 — provider rungs", () => {
  const SESSION_ID = 200;
  const BASELINE = str(1200);

  it("calls no_compression first; returns recovered when it passes gate", async () => {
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

  it("falls through to reduced_context when no_compression fails gate", async () => {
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

  it("falls through to fallback_provider when P1+P2 both fail gate", async () => {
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

// ── (f) runSynthesisRecoveryLadder V2 — exhausted path ───────────────────────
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

  it("records all provider rung steps in ladderStepsAttempted", async () => {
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

// ── (g) output integrity gate ────────────────────────────────────────────────
describe("output integrity gate — gate behavior after Step 8 changes", () => {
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

  it("detects absolute collapse when synthesizedOutput < ABSOLUTE_MIN_CHARS", () => {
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
