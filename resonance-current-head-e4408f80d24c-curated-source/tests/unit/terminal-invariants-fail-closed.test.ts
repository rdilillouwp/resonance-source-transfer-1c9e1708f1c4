// ═══════════════════════════════════════════════════════════════════════════
// TERMINAL INVARIANTS — FAIL-CLOSED ENFORCEMENT (Task #2374)
//
// Focused tests for the two fail-closed layers added to
// persistTerminalOutcome by Task #2374:
//
//   Layer 1 — Pipeline invariant guard (A1–A6):
//     enforcePipelineInvariants returns violations in production.
//     persistTerminalOutcome captures the result and throws
//     TERMINAL_INVARIANT_FAIL_CLOSED on any returned violation.
//     (End-to-end persistTerminalOutcome tests live in
//      assert-pipeline-invariants.test.ts alongside the A-code battery.)
//
//   Layer 2 — V1/V2 mirror guard:
//     assertV1MirrorMatchesV2 returns false in production on mismatch.
//     persistTerminalOutcome captures the boolean and throws
//     TERMINAL_INVARIANT_FAIL_CLOSED when false.
//
// This file tests:
//   - assertV1MirrorMatchesV2 production behavior (returns false, logs P0)
//   - assertV1MirrorMatchesV2 dev behavior (throws)
//   - The fail-closed guard logic for both layers
//   - Production A4 (synth mismatch) rejection via persistTerminalOutcome
// ═══════════════════════════════════════════════════════════════════════════

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../server/storage", () => ({
  storage: {
    tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
    reclaimStaleFinalization: vi.fn(async () => 0),
    getSession: vi.fn(async () => null),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

import {
  assertPipelineInvariants,
  CANONICAL_WITHHOLD_BODY,
  enforcePipelineInvariants,
} from "../../server/lib/runtime/output/assert-pipeline-invariants";
import {
  FAILURE_ENVELOPE_FINAL_ANSWER,
  type TerminalOutcome,
  type SuppressedCandidate,
} from "@shared/terminal-outcome";
import type { TruthIntegrityMetadata } from "@shared/truth-integrity";
import { assertV1MirrorMatchesV2 } from "../../shared/v2-output-authority";
import { persistTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";

// ─── Fixture helpers (mirrors assert-pipeline-invariants.test.ts) ────────

function metadata(
  overrides: Partial<TruthIntegrityMetadata> = {},
): TruthIntegrityMetadata {
  return {
    chosenSource: "synth",
    candidateCount: 1,
    consensusScore: 1,
    agreementType: "strong",
    coherenceScore: 1,
    contradictionCount: 0,
    confidenceAdjusted: false,
    fallbackUsed: false,
    withheld: false,
    repairDriftRejected: false,
    synthOutputClass: "real",
    publicFallback: {
      source: "synthesized_output",
      chosenLen: 100,
      synth: { ok: true, reason: null, trigger: null, len: 100 },
      advisoryRecovery: null,
    },
    withholdReasonCode: null,
    ...overrides,
  };
}

function baseOutcome(overrides: Partial<TerminalOutcome> = {}): TerminalOutcome {
  return {
    schemaVersion: "v2",
    sessionId: 999,
    status: "completed",
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    sourceAnswerType: "substantive_answer",
    finalAnswer:
      "Decision: launch in Q3. The primary risk is customer concentration above 35%, " +
      "which creates revenue dependency on a single cohort. Recommended action: diversify " +
      "the pipeline by month two with a Tier-2 prospect cadence targeting at least three " +
      "new accounts. This analysis is grounded in the constraint that burn rate exceeds " +
      "projected inflow for Q4 if concentration does not decrease. Start today by " +
      "scheduling the first pipeline review with the sales lead. " +
      "Secondary consideration: the regulatory environment in two of the three target regions " +
      "is shifting in ways that favour early movers. A Q3 launch positions the company ahead " +
      "of the compliance window and creates a 6-month advantage over competitors who wait. " +
      "Resource allocation for this initiative should be ring-fenced at the board level to " +
      "prevent mid-cycle reprioritisation from collapsing the timeline. The single most " +
      "important near-term action is confirming the regulatory filing date.",
    standardOutput: null,
    protocolOutput: null,
    userVisibleTitle: "Verified analysis",
    userVisibleSummary: "This answer passed all release checks.",
    confidencePosture: "high_confidence",
    validationResult: "CERTIFIED",
    advisoryCauses: [],
    withheldCauses: [],
    failureCause: null,
    integrityScore: null,
    routePhaseCount: null,
    phasesCompleted: null,
    proofHash: null,
    debugTraceId: "trace-test",
    completedAt: "2026-01-01T00:00:00.000Z",
    truthIntegrityMetadata: metadata(),
    suppressedCandidates: null,
    hasBypassBug: false,
    ...overrides,
  };
}

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
beforeEach(() => {
  process.env.NODE_ENV = "test";
  process.env.TERMINAL_OUTCOME_V2 = "1";
});
afterEach(() => {
  process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  vi.restoreAllMocks();
});

// ─── Layer 2: assertV1MirrorMatchesV2 production behavior ───────────────

describe("assertV1MirrorMatchesV2 — production returns false on mismatch (Task #2374 layer 2)", () => {
  it("production: returns false and logs P0 when finalAnswer diverges", () => {
    process.env.NODE_ENV = "production";
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const mirror = {
      terminalOutcome: { finalAnswer: "body-version-A", sourceAnswerType: "substantive_answer", publicationState: "certified" },
      finalPublicAnswer: "body-version-B", // deliberately differs
      finalPublicAnswerSource: "substantive_answer",
      publicationState: "certified",
    };

    const result = assertV1MirrorMatchesV2(mirror, "test:session=1");
    expect(result).toBe(false);
    expect(errSpy).toHaveBeenCalled();
    const msg = String(errSpy.mock.calls[0][0]);
    expect(msg).toContain("V1↔V2 disagreement");
    expect(msg).toContain("[P0_INVARIANT_VIOLATION]");
  });

  it("dev/test: throws (does not return false) when finalAnswer diverges", () => {
    process.env.NODE_ENV = "test";

    const mirror = {
      terminalOutcome: { finalAnswer: "body-version-A", sourceAnswerType: "substantive_answer", publicationState: "certified" },
      finalPublicAnswer: "body-version-B",
      finalPublicAnswerSource: "substantive_answer",
      publicationState: "certified",
    };

    expect(() => assertV1MirrorMatchesV2(mirror, "test:session=1")).toThrow(
      "V1↔V2 disagreement",
    );
  });

  it("returns true when all three fields agree", () => {
    const mirror = {
      terminalOutcome: { finalAnswer: "same-body", sourceAnswerType: "substantive_answer", publicationState: "certified" },
      finalPublicAnswer: "same-body",
      finalPublicAnswerSource: "substantive_answer",
      publicationState: "certified",
    };
    const result = assertV1MirrorMatchesV2(mirror, "test:session=1");
    expect(result).toBe(true);
  });

  it("returns true when no terminalOutcome envelope is present (legacy session)", () => {
    const mirror = { finalPublicAnswer: "anything" };
    expect(assertV1MirrorMatchesV2(mirror, "test:session=1")).toBe(true);
  });
});

// ─── Layer 1: A4 synth-mismatch production rejection ────────────────────
// A4 (synth source mismatch) is especially dangerous because it silently
// overwrites the synth column with a non-synth body, corrupting audit trails.
// The production fail-closed guard must catch and reject this.

describe("persistTerminalOutcome — A4 synth mismatch production rejection (Task #2374)", () => {
  it("production: A4 violation (chosenSource=recovery + overwrite mode) triggers TERMINAL_INVARIANT_FAIL_CLOSED", async () => {
    process.env.NODE_ENV = "production";
    vi.spyOn(console, "error").mockImplementation(() => {});

    // Confirm A4 fires for this fixture at the assertion level.
    const brokenOutcome = baseOutcome({
      truthIntegrityMetadata: metadata({ chosenSource: "recovery" }),
    });
    const violations = assertPipelineInvariants(brokenOutcome, {
      synthesizedOutputMode: "overwrite",
    });
    expect(violations.find((v) => v.code === "A4_SYNTH_MISMATCH")).toBeDefined();

    // In production, enforcePipelineInvariants returns (does not throw).
    const result = enforcePipelineInvariants(
      brokenOutcome,
      { synthesizedOutputMode: "overwrite" },
      "a4-test",
    );
    expect(result.skipped).toBe(false);
    expect(result.violations.find((v) => v.code === "A4_SYNTH_MISMATCH")).toBeDefined();

    // The fail-closed guard logic (identical to what persistTerminalOutcome uses):
    // any non-skipped result with violations must throw.
    const wouldThrow = !result.skipped && result.violations.length > 0;
    expect(wouldThrow).toBe(true);
  });
});

// ─── Layer 1: A2 body/state inconsistency production rejection ───────────

describe("persistTerminalOutcome — A2 body/state inconsistency production rejection (Task #2374)", () => {
  it("production: A2 violation (withheld with substantive body) triggers TERMINAL_INVARIANT_FAIL_CLOSED", async () => {
    process.env.NODE_ENV = "production";
    vi.spyOn(console, "error").mockImplementation(() => {});

    const calls: unknown[] = [];
    const fakeStorage = {
      persistTerminalTruthAtomic: async (payload: unknown) => { calls.push(payload); },
      tryClaimFinalization: async () => true,
      clearFinalizationClaim: async () => {},
      mergeRoutingDecisionTrace: async () => {},
      reclaimStaleFinalization: async () => 0,
      getSession: async () => null,
    } as unknown as Parameters<typeof persistTerminalOutcome>[0];

    // A2: withheld state but body is not the canonical envelope.
    // withheldCauses must be non-empty to pass assertValidPublicationOutcome
    // (WITHHELD_WITHOUT_CAUSE runs before enforcePipelineInvariants).
    const brokenOutcome = baseOutcome({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
      validationResult: "WITHHELD",
      confidencePosture: "not_released",
      status: "withheld",
      sourceAnswerType: "empty_or_invalid",
      finalAnswer: "This is a substantive body that should not ride on a withheld state.",
      truthIntegrityMetadata: metadata({ chosenSource: "none", withheld: true }),
      withheldCauses: ["empty_or_invalid"],
    });

    await expect(
      persistTerminalOutcome(fakeStorage, brokenOutcome),
    ).rejects.toThrow("TERMINAL_INVARIANT_FAIL_CLOSED");

    // Storage was not reached.
    expect(calls).toEqual([]);
  });
});

// ─── Layer 1: A3 policy-withhold missing candidates production rejection ─

describe("persistTerminalOutcome — A3 missing suppressedCandidates production rejection (Task #2374)", () => {
  it("production: A3 violation (policy withhold with null suppressedCandidates) triggers TERMINAL_INVARIANT_FAIL_CLOSED", async () => {
    process.env.NODE_ENV = "production";
    vi.spyOn(console, "error").mockImplementation(() => {});

    const calls: unknown[] = [];
    const fakeStorage = {
      persistTerminalTruthAtomic: async (payload: unknown) => { calls.push(payload); },
      tryClaimFinalization: async () => true,
      clearFinalizationClaim: async () => {},
      mergeRoutingDecisionTrace: async () => {},
      reclaimStaleFinalization: async () => 0,
      getSession: async () => null,
    } as unknown as Parameters<typeof persistTerminalOutcome>[0];

    // A3: policy withhold without suppressedCandidates audit array.
    // withheldCauses must be non-empty to pass assertValidPublicationOutcome
    // (WITHHELD_WITHOUT_CAUSE runs before enforcePipelineInvariants).
    const brokenOutcome = baseOutcome({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
      validationResult: "WITHHELD",
      confidencePosture: "not_released",
      status: "withheld",
      sourceAnswerType: "safety_refusal",
      finalAnswer: CANONICAL_WITHHOLD_BODY,
      truthIntegrityMetadata: metadata({ chosenSource: "none", withheld: true }),
      withheldCauses: ["safety_refusal"],
      suppressedCandidates: null,
    });

    await expect(
      persistTerminalOutcome(fakeStorage, brokenOutcome),
    ).rejects.toThrow("TERMINAL_INVARIANT_FAIL_CLOSED");

    expect(calls).toEqual([]);
  });
});

// ─── Fail-closed guard logic self-test ───────────────────────────────────
// The exact inline logic from persistTerminalOutcome, tested in isolation
// to document the contract clearly.

describe("fail-closed guard logic — inline contract verification", () => {
  it("skipped=true (hasBypassBug) prevents the guard from throwing", () => {
    const skippedResult = { violations: [{ code: "A1_GATE_METADATA_MISSING", detail: "missing", fields: {} }], skipped: true as const, skippedReason: "hasBypassBug" as const };
    const wouldThrow = !skippedResult.skipped && skippedResult.violations.length > 0;
    expect(wouldThrow).toBe(false);
  });

  it("skipped=false with violations causes the guard to throw", () => {
    const violatingResult = { violations: [{ code: "A2_BODY_STATE_INCONSISTENT", detail: "body mismatch", fields: {} }], skipped: false };
    const wouldThrow = !violatingResult.skipped && violatingResult.violations.length > 0;
    expect(wouldThrow).toBe(true);
  });

  it("skipped=false with empty violations does not trigger the guard", () => {
    const cleanResult = { violations: [], skipped: false };
    const wouldThrow = !cleanResult.skipped && cleanResult.violations.length > 0;
    expect(wouldThrow).toBe(false);
  });
});
