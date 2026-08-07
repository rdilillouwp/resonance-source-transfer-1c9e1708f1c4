// ═══════════════════════════════════════════════════════════════════════════
// RUNTIME INTEGRITY ASSERTIONS — unit suite (Task #1170)
//
// Covers each of the six output-pipeline assertions with one PASS and
// one FAIL fixture, plus the composite enforcement contract:
//   - hasBypassBug=true short-circuits.
//   - non-production violations throw PipelineInvariantViolationError.
//   - production violations are logged by enforcePipelineInvariants and
//     returned without throwing (function-level contract — unchanged).
//   - Task #2374: persistTerminalOutcome now adds a fail-closed guard on
//     top: any returned violation causes persistTerminalOutcome to throw,
//     so invalid states are rejected in ALL environments.
//   - the persistence layer invokes enforcePipelineInvariants on every
//     write (composite end-to-end test through persistTerminalOutcome).
// ═══════════════════════════════════════════════════════════════════════════

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../server/storage", () => ({
  storage: {
    tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
    reclaimStaleFinalization: vi.fn(async () => 0),
    getSession: vi.fn(async () => null),
    createAuditLog: vi.fn(async () => {}),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

import {
  assertPipelineInvariants,
  CANONICAL_WITHHOLD_BODY,
  enforcePipelineInvariants,
  PipelineInvariantViolationError,
} from "../../server/lib/runtime/output/assert-pipeline-invariants";
import {
  FAILURE_ENVELOPE_FINAL_ANSWER,
  type TerminalOutcome,
  type SuppressedCandidate,
} from "@shared/terminal-outcome";
import type { TruthIntegrityMetadata } from "@shared/truth-integrity";

// ─── Fixture helpers ────────────────────────────────────────────────────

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
    // Task #1223 — null on every non-withheld outcome (which is the
    // default for this fixture builder; withheld-state tests pass
    // overrides with both `withheld: true` and a withholdReasonCode).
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
    // Body must be ≥750 chars to satisfy the Task #1358 CERTIFIED_OUTPUT_COLLAPSE floor
    // that checkPublicationStateInvariants and persistTerminalOutcome now enforce.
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

// Force NODE_ENV to "test" (non-production) for the throw-path tests.
const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
beforeEach(() => {
  process.env.NODE_ENV = "test";
});
afterEach(() => {
  process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  vi.restoreAllMocks();
});

// ─── A1 — gate metadata present ─────────────────────────────────────────

describe("A1 — gate metadata present", () => {
  it("PASS: certified outcome with truthIntegrityMetadata produces no violation", () => {
    const v = assertPipelineInvariants(baseOutcome());
    expect(v.find((x) => x.code === "A1_GATE_METADATA_MISSING")).toBeUndefined();
  });

  it("FAIL: certified outcome with null truthIntegrityMetadata triggers A1", () => {
    const v = assertPipelineInvariants(
      baseOutcome({ truthIntegrityMetadata: null }),
    );
    const hit = v.find((x) => x.code === "A1_GATE_METADATA_MISSING");
    expect(hit).toBeDefined();
    expect(hit!.fields.sessionId).toBe(999);
  });

  it("FAIL: failed outcome with NULL metadata triggers A1 (uniform contract)", () => {
    // The runtime-error envelope path is REQUIRED to attach a sentinel
    // metadata block — A1 fires when even the failure path forgets it.
    const v = assertPipelineInvariants(
      baseOutcome({
        publicationState: "failed",
        publicationReasonCode: "RUNTIME_FAILURE",
        sourceAnswerType: "runtime_error",
        validationResult: "FAILED",
        confidencePosture: "runtime_failed",
        status: "failed",
        finalAnswer: FAILURE_ENVELOPE_FINAL_ANSWER,
        truthIntegrityMetadata: null,
        failureCause: "X: y",
      }),
    );
    const hit = v.find((x) => x.code === "A1_GATE_METADATA_MISSING");
    expect(hit).toBeDefined();
  });

  it("PASS: failed outcome WITH the sentinel metadata satisfies A1", () => {
    // chosenSource: "none" + candidateCount: 0 is the exact sentinel
    // attached by buildFailureSentinelMetadata in the runtime-error
    // path; A1 must accept it.
    const v = assertPipelineInvariants(
      baseOutcome({
        publicationState: "failed",
        publicationReasonCode: "RUNTIME_FAILURE",
        sourceAnswerType: "runtime_error",
        validationResult: "FAILED",
        confidencePosture: "runtime_failed",
        status: "failed",
        finalAnswer: FAILURE_ENVELOPE_FINAL_ANSWER,
        truthIntegrityMetadata: metadata({
          chosenSource: "none",
          candidateCount: 0,
        }),
        failureCause: "X: y",
      }),
    );
    expect(v.find((x) => x.code === "A1_GATE_METADATA_MISSING")).toBeUndefined();
  });
});

// ─── A2 — body↔state consistency ────────────────────────────────────────

describe("A2 — body↔state consistency", () => {
  it("PASS: withheld with canonical envelope body", () => {
    const v = assertPipelineInvariants(
      baseOutcome({
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
        validationResult: "WITHHELD",
        confidencePosture: "not_released",
        status: "withheld",
        sourceAnswerType: "empty_or_invalid",
        finalAnswer: CANONICAL_WITHHOLD_BODY,
      }),
    );
    expect(v.find((x) => x.code === "A2_BODY_STATE_INCONSISTENT")).toBeUndefined();
  });

  it("FAIL: withheld with a substantive body triggers A2", () => {
    const v = assertPipelineInvariants(
      baseOutcome({
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
        validationResult: "WITHHELD",
        confidencePosture: "not_released",
        status: "withheld",
        sourceAnswerType: "empty_or_invalid",
        finalAnswer: "This is a fully-formed substantive answer that should never ride on a withheld row.",
      }),
    );
    const hit = v.find((x) => x.code === "A2_BODY_STATE_INCONSISTENT");
    expect(hit).toBeDefined();
    expect(String(hit!.detail)).toContain("withheld");
  });

  it("FAIL: certified with empty body triggers A2", () => {
    const v = assertPipelineInvariants(baseOutcome({ finalAnswer: "" }));
    const hit = v.find((x) => x.code === "A2_BODY_STATE_INCONSISTENT");
    expect(hit).toBeDefined();
  });

  it("FAIL: advisory whose body equals the canonical withhold envelope triggers A2", () => {
    const v = assertPipelineInvariants(
      baseOutcome({
        publicationState: "advisory",
        publicationReasonCode: "ADVISORY_VALIDATOR_DOWNGRADED",
        validationResult: "ADVISORY",
        confidencePosture: "useful_but_conditional",
        status: "completed_with_errors",
        finalAnswer: CANONICAL_WITHHOLD_BODY,
      }),
    );
    expect(
      v.find((x) => x.code === "A2_BODY_STATE_INCONSISTENT"),
    ).toBeDefined();
  });
});

// ─── A3 — policy-withhold suppressedCandidates ─────────────────────────

const POLICY_WITHHELD_OUTCOME = (
  overrides: Partial<TerminalOutcome> = {},
): TerminalOutcome =>
  baseOutcome({
    publicationState: "withheld",
    publicationReasonCode: "WITHHELD_SAFETY_REFUSAL",
    validationResult: "WITHHELD",
    confidencePosture: "not_released",
    status: "withheld",
    sourceAnswerType: "safety_refusal",
    finalAnswer: CANONICAL_WITHHOLD_BODY,
    truthIntegrityMetadata: metadata({ chosenSource: "none", withheld: true }),
    ...overrides,
  });

describe("A3 — policy-withhold requires suppressedCandidates audit array", () => {
  it("PASS: safety-refusal withhold with non-empty suppressedCandidates", () => {
    const sc: SuppressedCandidate[] = [
      { type: "synth", body: "raw refused content", reason: "safety_refusal" },
    ];
    const v = assertPipelineInvariants(
      POLICY_WITHHELD_OUTCOME({ suppressedCandidates: sc }),
    );
    expect(
      v.find((x) => x.code === "A3_POLICY_WITHHOLD_MISSING_CANDIDATES"),
    ).toBeUndefined();
  });

  it("PASS: explicit empty array signals 'no candidates available'", () => {
    const v = assertPipelineInvariants(
      POLICY_WITHHELD_OUTCOME({ suppressedCandidates: [] }),
    );
    expect(
      v.find((x) => x.code === "A3_POLICY_WITHHOLD_MISSING_CANDIDATES"),
    ).toBeUndefined();
  });

  it("FAIL: validator-blocking withhold with null suppressedCandidates triggers A3", () => {
    const v = assertPipelineInvariants(
      POLICY_WITHHELD_OUTCOME({
        publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
        suppressedCandidates: null,
      }),
    );
    const hit = v.find((x) => x.code === "A3_POLICY_WITHHOLD_MISSING_CANDIDATES");
    expect(hit).toBeDefined();
    expect(hit!.fields.publicationReasonCode).toBe("WITHHELD_VALIDATOR_BLOCKING");
  });

  it("data-quality withhold (WITHHELD_EMPTY_OR_INVALID) does not require A3", () => {
    const v = assertPipelineInvariants(
      baseOutcome({
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
        validationResult: "WITHHELD",
        confidencePosture: "not_released",
        status: "withheld",
        sourceAnswerType: "empty_or_invalid",
        finalAnswer: CANONICAL_WITHHOLD_BODY,
        truthIntegrityMetadata: metadata({ chosenSource: "none", withheld: true }),
        suppressedCandidates: null,
      }),
    );
    expect(
      v.find((x) => x.code === "A3_POLICY_WITHHOLD_MISSING_CANDIDATES"),
    ).toBeUndefined();
  });

  // Regression test for the architect review #1170 follow-up: A3 must
  // also fire on the cause-token-only drift case where a future code
  // path sets a NON-policy publicationReasonCode but still emits the
  // policy cause token in withheldCauses[]. The cause-token branch in
  // POLICY_WITHHOLD_CAUSE_TOKENS catches that drift independently of
  // the reason-code allowlist, locking in defense-in-depth semantics.
  it("FAIL: drift case — non-policy reasonCode but 'safety_refusal' cause token still triggers A3", () => {
    const v = assertPipelineInvariants(
      baseOutcome({
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID", // NOT in policy reason set
        validationResult: "WITHHELD",
        confidencePosture: "not_released",
        status: "withheld",
        sourceAnswerType: "safety_refusal",
        finalAnswer: CANONICAL_WITHHOLD_BODY,
        withheldCauses: ["safety_refusal"], // policy cause-token present
        truthIntegrityMetadata: metadata({ chosenSource: "none", withheld: true }),
        suppressedCandidates: null,
      }),
    );
    const hit = v.find((x) => x.code === "A3_POLICY_WITHHOLD_MISSING_CANDIDATES");
    expect(hit).toBeDefined();
    expect(hit!.fields.triggeredByReasonCode).toBe(false);
    expect(hit!.fields.triggeredByCauseToken).toBe(true);
  });

  it("PASS: same drift case but with explicit [] suppressedCandidates passes", () => {
    const v = assertPipelineInvariants(
      baseOutcome({
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
        validationResult: "WITHHELD",
        confidencePosture: "not_released",
        status: "withheld",
        sourceAnswerType: "safety_refusal",
        finalAnswer: CANONICAL_WITHHOLD_BODY,
        withheldCauses: ["safety_refusal"],
        truthIntegrityMetadata: metadata({ chosenSource: "none", withheld: true }),
        suppressedCandidates: [],
      }),
    );
    expect(
      v.find((x) => x.code === "A3_POLICY_WITHHOLD_MISSING_CANDIDATES"),
    ).toBeUndefined();
  });
});

// ─── A4 — synthesized_output column may only carry synth ───────────────

describe("A4 — synthesized_output column carries only synth", () => {
  // Task #1215 (F-002 — Baseline Authority Lock): the gate's
  // CandidateType no longer includes `"baseline"`. The A4 invariant
  // is now exercised against the only remaining non-synth chosen
  // source — `"recovery"` — paired with the preserve-and-mark-stale
  // persistence mode. This is the equivalent test under the locked
  // synth → recovery ladder.
  it("PASS: chosenSource='recovery' with mode='preserve_and_mark_stale'", () => {
    const v = assertPipelineInvariants(
      baseOutcome({
        truthIntegrityMetadata: metadata({ chosenSource: "recovery" }),
      }),
      { synthesizedOutputMode: "preserve_and_mark_stale" },
    );
    expect(v.find((x) => x.code === "A4_SYNTH_MISMATCH")).toBeUndefined();
  });

  it("PASS: chosenSource='synth' with mode='overwrite'", () => {
    const v = assertPipelineInvariants(baseOutcome(), {
      synthesizedOutputMode: "overwrite",
    });
    expect(v.find((x) => x.code === "A4_SYNTH_MISMATCH")).toBeUndefined();
  });

  it("FAIL: chosenSource='recovery' with mode='overwrite' triggers A4", () => {
    const v = assertPipelineInvariants(
      baseOutcome({
        truthIntegrityMetadata: metadata({ chosenSource: "recovery" }),
      }),
      { synthesizedOutputMode: "overwrite" },
    );
    const hit = v.find((x) => x.code === "A4_SYNTH_MISMATCH");
    expect(hit).toBeDefined();
    expect(hit!.fields.chosenSource).toBe("recovery");
  });
});

// ─── A5 — failed envelope is byte-stable ───────────────────────────────

describe("A5 — runtime-failure envelope unchanged", () => {
  it("PASS: failed outcome with the locked envelope body", () => {
    const v = assertPipelineInvariants(
      baseOutcome({
        publicationState: "failed",
        publicationReasonCode: "RUNTIME_FAILURE",
        validationResult: "FAILED",
        confidencePosture: "runtime_failed",
        status: "failed",
        sourceAnswerType: "runtime_error",
        finalAnswer: FAILURE_ENVELOPE_FINAL_ANSWER,
        truthIntegrityMetadata: null,
        failureCause: "X: y",
      }),
    );
    expect(v.find((x) => x.code === "A5_FAILED_ENVELOPE_DRIFT")).toBeUndefined();
  });

  it("FAIL: failed outcome whose body drifted from the locked envelope", () => {
    const v = assertPipelineInvariants(
      baseOutcome({
        publicationState: "failed",
        publicationReasonCode: "RUNTIME_FAILURE",
        validationResult: "FAILED",
        confidencePosture: "runtime_failed",
        status: "failed",
        sourceAnswerType: "runtime_error",
        finalAnswer: "Custom failure copy that drifted from the locked text.",
        truthIntegrityMetadata: null,
        failureCause: "X: y",
      }),
    );
    const hit = v.find((x) => x.code === "A5_FAILED_ENVELOPE_DRIFT");
    expect(hit).toBeDefined();
  });
});

// ─── enforcePipelineInvariants — dev throws, prod logs, bypass skips ────

describe("enforcePipelineInvariants — policy & enforcement", () => {
  it("non-production: throws PipelineInvariantViolationError on any violation", () => {
    process.env.NODE_ENV = "test";
    expect(() =>
      enforcePipelineInvariants(
        baseOutcome({ truthIntegrityMetadata: null }),
        {},
        "unit-test",
      ),
    ).toThrow(PipelineInvariantViolationError);
  });

  it("non-production: error carries structured violations + sessionId + caller", () => {
    process.env.NODE_ENV = "test";
    try {
      enforcePipelineInvariants(
        baseOutcome({ truthIntegrityMetadata: null }),
        {},
        "unit-test",
      );
      throw new Error("expected throw");
    } catch (e) {
      expect(e).toBeInstanceOf(PipelineInvariantViolationError);
      const err = e as PipelineInvariantViolationError;
      expect(err.sessionId).toBe(999);
      expect(err.callerLabel).toBe("unit-test");
      expect(err.violations.length).toBeGreaterThan(0);
      expect(err.violations[0].code).toBe("A1_GATE_METADATA_MISSING");
    }
  });

  it("production: logs each violation at error level and returns without throwing", () => {
    process.env.NODE_ENV = "production";
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = enforcePipelineInvariants(
      baseOutcome({ truthIntegrityMetadata: null }),
      {},
      "unit-test",
    );
    expect(result.violations.length).toBeGreaterThan(0);
    expect(result.skipped).toBe(false);
    expect(errSpy).toHaveBeenCalled();
    const firstCall = String(errSpy.mock.calls[0][0]);
    expect(firstCall).toContain("A1_GATE_METADATA_MISSING");
    expect(firstCall).toContain("sessionId=999");
  });

  it("hasBypassBug=true short-circuits regardless of NODE_ENV", () => {
    process.env.NODE_ENV = "test";
    // An outcome with multiple deliberate violations — A1 (no metadata),
    // A2 (withheld with substantive body) — that would normally throw.
    const broken = baseOutcome({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
      validationResult: "WITHHELD",
      sourceAnswerType: "empty_or_invalid",
      status: "withheld",
      confidencePosture: "not_released",
      finalAnswer: "definitely-not-the-canonical-envelope",
      truthIntegrityMetadata: null,
      hasBypassBug: true,
    });
    const result = enforcePipelineInvariants(broken);
    expect(result.skipped).toBe(true);
    expect(result.skippedReason).toBe("hasBypassBug");
    expect(result.violations).toEqual([]);
  });
});

// ─── Composite — persistence layer invokes the assertion battery ────────
//
// This is the contract test the task spec calls for: that
// persistTerminalOutcome itself runs enforcePipelineInvariants on every
// write, so a hand-crafted broken outcome is rejected BEFORE it can
// reach the atomic-storage call.

import { persistTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";

describe("persistTerminalOutcome composite invariant gate", () => {
  beforeEach(() => {
    // persistTerminalOutcome's V2 flag guard is the first thing it does;
    // enable it for these tests. Read from process.env on each call.
    process.env.TERMINAL_OUTCOME_V2 = "1";
  });

  it("rejects a write with no truthIntegrityMetadata (A1) BEFORE touching storage", async () => {
    process.env.NODE_ENV = "test";
    const calls: unknown[] = [];
    const fakeStorage = {
      persistTerminalTruthAtomic: async (payload: unknown) => {
        calls.push(payload);
      },
      tryClaimFinalization: async () => true,
      clearFinalizationClaim: async () => {},
      mergeRoutingDecisionTrace: async () => {},
      reclaimStaleFinalization: async () => 0,
      getSession: async () => null,
      createAuditLog: async () => {},
    } as unknown as Parameters<typeof persistTerminalOutcome>[0];

    await expect(
      persistTerminalOutcome(fakeStorage, baseOutcome({ truthIntegrityMetadata: null })),
    ).rejects.toBeInstanceOf(PipelineInvariantViolationError);
    expect(calls).toEqual([]);
  });

  it("happy-path certified outcome reaches storage exactly once", async () => {
    process.env.NODE_ENV = "test";
    let calls = 0;
    const fakeStorage = {
      persistTerminalTruthAtomic: async () => {
        calls += 1;
      },
      tryClaimFinalization: async () => true,
      clearFinalizationClaim: async () => {},
      mergeRoutingDecisionTrace: async () => {},
      reclaimStaleFinalization: async () => 0,
      getSession: async () => null,
      createAuditLog: async () => {},
    } as unknown as Parameters<typeof persistTerminalOutcome>[0];

    const result = await persistTerminalOutcome(fakeStorage, baseOutcome());
    expect(calls).toBe(1);
    expect(result.publicationState).toBe("certified");
    expect(result.sessionId).toBe(999);
  });

  // Hardening regression test (architect review #1170): a row carrying
  // SEVERAL violations at once (A1 missing metadata + A2 mismatched body)
  // must NEVER throw in production — all violations are logged and the
  // write proceeds. This protects on-call from a single bad row taking
  // down the persistence path even when multiple invariants fail at the
  // same time.
  it("enforcePipelineInvariants itself: production logs each violation and returns without throwing (function-level contract, unchanged by Task #2374)", async () => {
    process.env.NODE_ENV = "production";
    const errCalls: unknown[][] = [];
    const origErr = console.error;
    console.error = (...args: unknown[]) => {
      errCalls.push(args);
    };
    try {
      const broken: TerminalOutcome = {
        ...baseOutcome(),
        truthIntegrityMetadata: null, // triggers A1
        publicationState: "withheld", // body is NOT the canonical envelope → triggers A2
      };
      const violations = assertPipelineInvariants(broken, {
        synthesizedOutputMode: "preserve_and_mark_stale",
      });
      expect(violations.map((v) => v.code).sort()).toEqual([
        "A1_GATE_METADATA_MISSING",
        "A2_BODY_STATE_INCONSISTENT",
      ]);
      expect(() =>
        enforcePipelineInvariants(
          broken,
          { synthesizedOutputMode: "preserve_and_mark_stale" },
          "multiViolationProdTest",
        ),
      ).not.toThrow();
      expect(errCalls.length).toBe(2);
    } finally {
      console.error = origErr;
    }
  });

  // Task #2374 — production fail-closed regression tests.
  // persistTerminalOutcome now throws on any returned violation in
  // production. Invalid terminal states must never reach the DB in any
  // environment.

  it("production: persistTerminalOutcome rejects write when violations present — TERMINAL_INVARIANT_FAIL_CLOSED (Task #2374)", async () => {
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
      createAuditLog: async () => {},
    } as unknown as Parameters<typeof persistTerminalOutcome>[0];

    await expect(
      persistTerminalOutcome(fakeStorage, baseOutcome({ truthIntegrityMetadata: null })),
    ).rejects.toThrow("TERMINAL_INVARIANT_FAIL_CLOSED");

    // Storage must not have been reached — the fail-closed guard fired before the write.
    expect(calls).toEqual([]);
  });

  it("production: persistTerminalOutcome with hasBypassBug=true still reaches storage (exemption preserved)", async () => {
    process.env.NODE_ENV = "production";
    vi.spyOn(console, "error").mockImplementation(() => {});

    let calls = 0;
    const fakeStorage = {
      persistTerminalTruthAtomic: async () => { calls += 1; },
      tryClaimFinalization: async () => true,
      clearFinalizationClaim: async () => {},
      mergeRoutingDecisionTrace: async () => {},
      reclaimStaleFinalization: async () => 0,
      getSession: async () => null,
      createAuditLog: async () => {},
    } as unknown as Parameters<typeof persistTerminalOutcome>[0];

    // hasBypassBug=true: enforcePipelineInvariants skips and returns
    // violations=[]; the fail-closed guard does not fire.
    const broken = baseOutcome({ truthIntegrityMetadata: null, hasBypassBug: true });
    const result = await persistTerminalOutcome(fakeStorage, broken);
    expect(calls).toBe(1);
    expect(result.sessionId).toBe(999);
  });
});
