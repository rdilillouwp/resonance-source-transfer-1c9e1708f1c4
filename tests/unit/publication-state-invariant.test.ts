// ═══════════════════════════════════════════════════════════════════════════
// Task #1265 — Publication-state invariant.
//
// Hard-fail contract enforced at the persist boundary
// (`assertValidPublicationOutcome`) and one resolver-level downgrade
// backstop. Stops the F-1 (`withheld_unspecified` / null reason-code)
// and F-2 (canned-envelope-as-advisory) failure modes from Task #1264.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it, vi, beforeEach } from "vitest";
import { assertValidPublicationOutcome, persistTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";
import { __resetTerminalOutcomeV2FlagForTests } from "../../server/lib/runtime/terminal-outcome/feature-flag";
import {
  CANONICAL_WITHHOLD_FINAL_ANSWER,
  type TerminalOutcome,
  type TerminalOutcomePublicationState,
} from "../../shared/terminal-outcome";

function makeOutcome(
  overrides: Partial<TerminalOutcome> & {
    publicationState: TerminalOutcomePublicationState;
  },
): TerminalOutcome {
  return {
    schemaVersion: "v2",
    sessionId: 12345,
    status:
      overrides.publicationState === "certified"
        ? "completed"
        : overrides.publicationState === "advisory"
          ? "completed_with_errors"
          : overrides.publicationState === "withheld"
            ? "withheld"
            : "failed",
    publicationState: overrides.publicationState,
    publicationReasonCode: "CERTIFIED",
    sourceAnswerType: "substantive_answer",
    finalAnswer: "ok body",
    standardOutput: null,
    protocolOutput: null,
    userVisibleTitle: "Title",
    userVisibleSummary: "Summary",
    confidencePosture: "high_confidence",
    validationResult: "CERTIFIED",
    advisoryCauses: [],
    withheldCauses: [],
    failureCause: null,
    integrityScore: null,
    routePhaseCount: null,
    phasesCompleted: null,
    proofHash: null,
    debugTraceId: "trace",
    completedAt: new Date().toISOString(),
    truthIntegrityMetadata: null,
    suppressedCandidates: null,
    hasBypassBug: false,
    ...overrides,
  };
}

describe("Task #1265 — assertValidPublicationOutcome", () => {
  // ── PUBLICATION_REASON_CODE_MISSING ─────────────────────────────────────
  it("throws when publicationReasonCode is empty", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "certified",
          publicationReasonCode: "",
          finalAnswer: "ok",
        }),
        "ok",
      ),
    ).toThrow(/PUBLICATION_REASON_CODE_MISSING/);
  });

  it("throws when publicationReasonCode is whitespace only", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "   ",
          advisoryCauses: ["something"],
          finalAnswer: "ok",
        }),
        "ok",
      ),
    ).toThrow(/PUBLICATION_REASON_CODE_MISSING/);
  });

  // ── WITHHELD_WITHOUT_CAUSE (F-1) ────────────────────────────────────────
  it("F-1: throws when withheld has empty withheldCauses", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "withheld",
          publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
          withheldCauses: [],
          finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
        }),
        CANONICAL_WITHHOLD_FINAL_ANSWER,
      ),
    ).toThrow(/WITHHELD_WITHOUT_CAUSE/);
  });

  it("F-1: throws when withheld has only blank-string causes", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "withheld",
          publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
          withheldCauses: ["", "  "],
          finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
        }),
        CANONICAL_WITHHOLD_FINAL_ANSWER,
      ),
    ).toThrow(/WITHHELD_WITHOUT_CAUSE/);
  });

  it("F-1: throws when withheld carries forbidden 'withheld_unspecified' placeholder", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "withheld",
          publicationReasonCode: "WITHHELD_OTHER",
          withheldCauses: ["withheld_unspecified"],
          finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
        }),
        CANONICAL_WITHHOLD_FINAL_ANSWER,
      ),
    ).toThrow(/WITHHELD_UNSPECIFIED_CAUSE/);
  });

  it("F-1: throws on case-insensitive 'WITHHELD_UNSPECIFIED'", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "withheld",
          publicationReasonCode: "WITHHELD_OTHER",
          withheldCauses: ["WITHHELD_UNSPECIFIED"],
          finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
        }),
        CANONICAL_WITHHOLD_FINAL_ANSWER,
      ),
    ).toThrow(/WITHHELD_UNSPECIFIED_CAUSE/);
  });

  it("passes withheld with a specific cause", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "withheld",
          publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
          withheldCauses: ["empty_or_invalid_output"],
          finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
        }),
        CANONICAL_WITHHOLD_FINAL_ANSWER,
      ),
    ).not.toThrow();
  });

  // ── ADVISORY_WITHOUT_CAUSE ──────────────────────────────────────────────
  it("throws when advisory has empty advisoryCauses", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
          advisoryCauses: [],
          finalAnswer: "real substantive answer body",
        }),
        "real substantive answer body",
      ),
    ).toThrow(/ADVISORY_WITHOUT_CAUSE/);
  });

  // ── F-2: CANNED_ENVELOPE_AS_ADVISORY ────────────────────────────────────
  it("F-2: throws when advisory body is the canonical canned envelope", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
          advisoryCauses: ["validator downgraded"],
          finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
        }),
        CANONICAL_WITHHOLD_FINAL_ANSWER,
      ),
    ).toThrow(/CANNED_ENVELOPE_AS_ADVISORY/);
  });

  it("F-2: throws when certified body is the canonical canned envelope", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "certified",
          publicationReasonCode: "CERTIFIED",
          finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
        }),
        CANONICAL_WITHHOLD_FINAL_ANSWER,
      ),
    ).toThrow(/CANNED_ENVELOPE_AS_CERTIFIED/);
  });

  it("passes advisory with a real substantive body and a cause", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
          advisoryCauses: ["validator downgraded"],
          finalAnswer: "Here is the substantive answer to your question.",
        }),
        "Here is the substantive answer to your question.",
      ),
    ).not.toThrow();
  });

  // ── FAILED_WITHOUT_REASON — OR semantics ───────────────────────────────
  it("failed: passes with reasonCode present and no failureCause", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "failed",
          publicationReasonCode: "RUNTIME_FAILURE",
          failureCause: null,
          finalAnswer: "failure envelope text",
        }),
        "failure envelope text",
      ),
    ).not.toThrow();
  });

  it("failed: passes with failureCause present and empty reasonCode", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "failed",
          publicationReasonCode: "",
          failureCause: "TimeoutError: model exceeded budget",
          finalAnswer: "failure envelope",
        }),
        "failure envelope",
      ),
    ).not.toThrow();
  });

  it("failed: passes when both failureCause and reasonCode are present", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "failed",
          publicationReasonCode: "RUNTIME_FAILURE",
          failureCause: "TimeoutError",
          finalAnswer: "failure envelope",
        }),
        "failure envelope",
      ),
    ).not.toThrow();
  });

  it("failed: throws when BOTH failureCause and reasonCode are empty", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "failed",
          publicationReasonCode: "",
          failureCause: null,
          finalAnswer: "failure envelope",
        }),
        "failure envelope",
      ),
    ).toThrow(/FAILED_WITHOUT_REASON/);
  });

  it("failed: throws when both are whitespace-only", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "failed",
          publicationReasonCode: "   ",
          failureCause: "  ",
          finalAnswer: "failure envelope",
        }),
        "failure envelope",
      ),
    ).toThrow(/FAILED_WITHOUT_REASON/);
  });

  // ── ADVISORY_WITH_EMPTY_BODY / CERTIFIED_WITH_EMPTY_BODY ───────────────
  it("throws when advisory body is null", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
          advisoryCauses: ["validator downgraded"],
          finalAnswer: null,
        }),
        null,
      ),
    ).toThrow(/ADVISORY_WITH_EMPTY_BODY/);
  });

  it("throws when advisory body is whitespace-only", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
          advisoryCauses: ["validator downgraded"],
          finalAnswer: "   \t\n  ",
        }),
        "   \t\n  ",
      ),
    ).toThrow(/ADVISORY_WITH_EMPTY_BODY/);
  });

  it("throws when certified body is null", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "certified",
          publicationReasonCode: "CERTIFIED",
          finalAnswer: null,
        }),
        null,
      ),
    ).toThrow(/CERTIFIED_WITH_EMPTY_BODY/);
  });

  it("throws when certified body is whitespace-only", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "certified",
          publicationReasonCode: "CERTIFIED",
          finalAnswer: "  ",
        }),
        "  ",
      ),
    ).toThrow(/CERTIFIED_WITH_EMPTY_BODY/);
  });

  // ── withheld cause normalization (alignment with deriveReasonColumns) ──
  it("withheld accepts first non-empty cause when leading entries are blank", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "withheld",
          publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
          withheldCauses: ["", "  ", "real_specific_cause"],
          finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
        }),
        CANONICAL_WITHHOLD_FINAL_ANSWER,
      ),
    ).not.toThrow();
  });

  // ── certified happy path ────────────────────────────────────────────────
  it("passes certified with substantive body", () => {
    expect(() =>
      assertValidPublicationOutcome(
        makeOutcome({
          publicationState: "certified",
          publicationReasonCode: "CERTIFIED",
          finalAnswer: "certified answer",
        }),
        "certified answer",
      ),
    ).not.toThrow();
  });
});

// ─── Task #1265 — Persist-boundary fail-closed test ──────────────────────────
// Confirms that `persistTerminalOutcome` throws BEFORE any
// `persistTerminalTruthAtomic` storage call when it receives a
// contradictory (publicationState, body, causes, reasonCode) triple.
// Matches the existing source-label-invariant fail-closed pattern:
// the chokepoint refuses to write and the storage writer is never reached.

describe("Task #1265 — persistTerminalOutcome fail-closed at persist boundary", () => {
  // Minimal mock storage — persistTerminalTruthAtomic must never be called
  // when assertValidPublicationOutcome detects a contradiction.
  function makeMockStorage(): {
    persistTerminalTruthAtomic: ReturnType<typeof vi.fn>;
    getSession: ReturnType<typeof vi.fn>;
    tryClaimFinalization: ReturnType<typeof vi.fn>;
    clearFinalizationClaim: ReturnType<typeof vi.fn>;
    mergeRoutingDecisionTrace: ReturnType<typeof vi.fn>;
    reclaimStaleFinalization: ReturnType<typeof vi.fn>;
    updateSessionAdaptiveIntelligence: ReturnType<typeof vi.fn>;
  } {
    return {
      persistTerminalTruthAtomic: vi.fn(async () => { throw new Error("storage should not be called"); }),
      getSession: vi.fn(async () => null),
      tryClaimFinalization: vi.fn(async () => true),
      clearFinalizationClaim: vi.fn(async () => {}),
      mergeRoutingDecisionTrace: vi.fn(async () => {}),
      reclaimStaleFinalization: vi.fn(async () => 0),
      updateSessionAdaptiveIntelligence: vi.fn(async () => {}),
    };
  }

  beforeEach(() => {
    // Ensure V2 flag is ON (default in all envs per Task #1255 / feature-flag.ts).
    process.env.TERMINAL_OUTCOME_V2 = "1";
    __resetTerminalOutcomeV2FlagForTests();
  });

  function makeFullOutcome(
    overrides: Partial<TerminalOutcome> & {
      publicationState: TerminalOutcomePublicationState;
    },
  ): TerminalOutcome {
    return {
      schemaVersion: "v2",
      sessionId: 99001,
      status:
        overrides.publicationState === "certified"
          ? "completed"
          : overrides.publicationState === "advisory"
            ? "completed_with_errors"
            : overrides.publicationState === "withheld"
              ? "withheld"
              : "failed",
      publicationState: overrides.publicationState,
      publicationReasonCode: "CERTIFIED",
      sourceAnswerType: "substantive_answer",
      finalAnswer: "substantive body",
      standardOutput: null,
      protocolOutput: null,
      userVisibleTitle: "Title",
      userVisibleSummary: "Summary",
      confidencePosture: "high_confidence",
      validationResult: "CERTIFIED",
      advisoryCauses: [],
      withheldCauses: [],
      failureCause: null,
      integrityScore: null,
      routePhaseCount: null,
      phasesCompleted: null,
      proofHash: null,
      debugTraceId: "trace-99001",
      completedAt: new Date().toISOString(),
      truthIntegrityMetadata: null,
      suppressedCandidates: null,
      hasBypassBug: false,
      ...overrides,
    };
  }

  it("F-1: throws before storage when withheld outcome has empty withheldCauses", async () => {
    const storage = makeMockStorage();
    const outcome = makeFullOutcome({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
      withheldCauses: [],
      finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
    });
    await expect(
      persistTerminalOutcome(storage as never, outcome),
    ).rejects.toThrow(/WITHHELD_WITHOUT_CAUSE/);
    expect(storage.persistTerminalTruthAtomic).not.toHaveBeenCalled();
  });

  it("F-2: rejects advisory before storage because positive legacy publication is retired", async () => {
    const storage = makeMockStorage();
    const outcome = makeFullOutcome({
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
      advisoryCauses: ["some cause"],
      finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
    });
    await expect(
      persistTerminalOutcome(storage as never, outcome),
    ).rejects.toThrow(/positive publication is retired/);
    expect(storage.persistTerminalTruthAtomic).not.toHaveBeenCalled();
  });

  it("rejects certified before storage because positive legacy publication is retired", async () => {
    const storage = makeMockStorage();
    const outcome = makeFullOutcome({
      publicationState: "certified",
      publicationReasonCode: "CERTIFIED",
      finalAnswer: null,
    });
    await expect(
      persistTerminalOutcome(storage as never, outcome),
    ).rejects.toThrow(/positive publication is retired/);
    expect(storage.persistTerminalTruthAtomic).not.toHaveBeenCalled();
  });

  it("throws before storage when failed has neither failureCause nor reasonCode", async () => {
    const storage = makeMockStorage();
    const outcome = makeFullOutcome({
      publicationState: "failed",
      publicationReasonCode: "",
      failureCause: null,
      finalAnswer: null,
    });
    await expect(
      persistTerminalOutcome(storage as never, outcome),
    ).rejects.toThrow(/FAILED_WITHOUT_REASON/);
    expect(storage.persistTerminalTruthAtomic).not.toHaveBeenCalled();
  });
});
