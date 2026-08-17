// ═══════════════════════════════════════════════════════════════════════════
// Task #1272 — Per-session orchestration wall-clock cap.
//
// Spec (PERF_DIAGNOSIS_1267.md §A):
//   Add an env-flag-gated per-session wall-clock cap (default 8 min,
//   configurable via SESSION_WALLCLOCK_CAP_MS). When exceeded, fail CLOSED
//   through the V2 chokepoint:
//     publicationState  = 'withheld'
//     publicationReasonCode = 'WITHHELD_ORCHESTRATION_TIMEOUT'
//     withheldCauses    = ['orchestration_timeout']
//
// These tests cover:
//   (a) WITHHELD_ORCHESTRATION_TIMEOUT in the global reason-code whitelist
//   (b) WITHHELD_ORCHESTRATION_TIMEOUT in the withheld bucket
//   (c) assertValidPublicationOutcome passes with the correct triple
//   (d) assertValidPublicationOutcome fails if withheldCauses is empty
//   (e) Bucket guard rejects the code for non-withheld states
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import {
  TERMINAL_OUTCOME_REASON_CODES,
  assertTerminalOutcomeReasonCodeForWrite,
  type TerminalOutcome,
  type TerminalOutcomePublicationState,
} from "../../shared/terminal-outcome";
import { assertValidPublicationOutcome } from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";

const TIMEOUT_REASON_CODE = "WITHHELD_ORCHESTRATION_TIMEOUT";
const TIMEOUT_CAUSE = "orchestration_timeout";
const CANONICAL_WITHHELD_BODY = "Based on what I can verify";

function makeWithheldTimeoutOutcome(
  overrides: Partial<TerminalOutcome> = {},
): TerminalOutcome {
  return {
    schemaVersion: "v2",
    sessionId: 99272,
    status: "withheld",
    publicationState: "withheld" as TerminalOutcomePublicationState,
    publicationReasonCode: TIMEOUT_REASON_CODE,
    sourceAnswerType: "empty_or_invalid",
    finalAnswer: CANONICAL_WITHHELD_BODY,
    standardOutput: null,
    protocolOutput: null,
    userVisibleTitle: "Session Ended",
    userVisibleSummary: "Session exceeded the orchestration time limit.",
    confidencePosture: "high_confidence",
    validationResult: "WITHHELD",
    advisoryCauses: [],
    withheldCauses: [TIMEOUT_CAUSE],
    failureCause: null,
    integrityScore: null,
    routePhaseCount: null,
    phasesCompleted: null,
    proofHash: null,
    debugTraceId: "trace-1272",
    completedAt: new Date().toISOString(),
    truthIntegrityMetadata: null,
    suppressedCandidates: null,
    hasBypassBug: false,
    ...overrides,
  };
}

describe("Task #1272 — orchestration wall-clock cap reason code", () => {
  // ── (a) Global whitelist ──────────────────────────────────────────────
  it("WITHHELD_ORCHESTRATION_TIMEOUT is in TERMINAL_OUTCOME_REASON_CODES", () => {
    expect(
      (TERMINAL_OUTCOME_REASON_CODES as readonly string[]).includes(
        TIMEOUT_REASON_CODE,
      ),
    ).toBe(true);
  });

  // ── (b) Bucket guard — withheld accepts the code ──────────────────────
  it("assertTerminalOutcomeReasonCodeForWrite passes for withheld state", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("withheld", TIMEOUT_REASON_CODE),
    ).not.toThrow();
  });

  // ── (c) Full triple passes assertValidPublicationOutcome ─────────────
  it("assertValidPublicationOutcome passes with correct timeout triple", () => {
    const outcome = makeWithheldTimeoutOutcome();
    expect(() =>
      assertValidPublicationOutcome(outcome, outcome.finalAnswer as string),
    ).not.toThrow();
  });

  // ── (d) Empty withheldCauses still fails the invariant ────────────────
  it("assertValidPublicationOutcome throws WITHHELD_WITHOUT_CAUSE when withheldCauses is empty", () => {
    const outcome = makeWithheldTimeoutOutcome({ withheldCauses: [] });
    expect(() =>
      assertValidPublicationOutcome(outcome, outcome.finalAnswer as string),
    ).toThrow(/WITHHELD_WITHOUT_CAUSE/);
  });

  // ── (e) Bucket guard — rejects for wrong states ───────────────────────
  it("assertTerminalOutcomeReasonCodeForWrite throws for certified state", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("certified", TIMEOUT_REASON_CODE),
    ).toThrow();
  });

  it("assertTerminalOutcomeReasonCodeForWrite throws for advisory state", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("advisory", TIMEOUT_REASON_CODE),
    ).toThrow();
  });

  it("assertTerminalOutcomeReasonCodeForWrite throws for failed state", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("failed", TIMEOUT_REASON_CODE),
    ).toThrow();
  });
});
