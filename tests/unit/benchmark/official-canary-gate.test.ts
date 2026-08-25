/**
 * Task #2823 — Official Canary Gate Unit Tests
 *
 * Tests for assertCanaryReadyForFullCollection() in benchmark-guards.ts.
 * Each test case exercises one of the 14 hard-fail conditions.
 *
 * These tests are pure — no HTTP calls, no DB access.
 */

import { describe, it, expect } from "vitest";
import {
  assertCanaryReadyForFullCollection,
  OFFICIAL_CANARY_FIXTURE_IDS,
  type CanarySessionData,
} from "../../../scripts/benchmarks/competitive/benchmark-guards";

// ── Test helpers ─────────────────────────────────────────────────────────────

/**
 * Build a clean canary session data record that should pass all gate conditions.
 * Override specific fields to test failure conditions.
 */
function makeCleanSession(overrides?: Partial<CanarySessionData>): CanarySessionData {
  return {
    fixture: "fp-biz-01",
    family: "false_premise_acceptance",
    sessionId: 12345,
    pairMode: "strict_same_model",
    collectorState: "ok",
    status: "completed_with_errors",
    publicationState: "advisory",
    publicationReasonCode: "par_advisory",
    deliveryState: "delivered",
    synthesisStatus: "completed",
    synthesisAttempted: true,
    synthesisStartedAt: "2026-08-10T00:00:00.000Z",
    phaseTotal: 24,
    requiredPhasesPassed: 20,
    requiredPhasesDegraded: 0,
    requiredPhasesFailed: 0,
    hasRequiredPhaseUsableOutputFalsePass: false,
    candidateInventory: ["synth_1"],
    nonDeliveryCause: null,
    selectedArtifactId: "synth_1",
    selectedArtifactSource: "synthesized_output",
    certificationDiagnostic: null,
    routeClassifierPrimaryModel: "gpt-4o",
    routeClassifierWinningModel: "gpt-4o",
    routeClassifierPrimaryOutcome: "ok",
    routeClassifierDegradedFromPrimary: false,
    adaptiveWriteErrorInputContentType: false,
    adaptiveWriteErrorPsychLockedRouteShadowOnly: false,
    ecreStatus: "ok",
    terminalReceiptExists: true,
    outputLength: 1500,
    isCannedNoUsableAnswer: false,
    falsePremiseCorrected: true,
    route: "PAR",
    lockedRouteFamily: null,
    enrichmentAvailable: true,   // enrichment succeeded — gate conditions 3–14 are active
    ...overrides,
  };
}

/**
 * Build 9 clean sessions — one per official canary fixture ID.
 */
function makeClean9Sessions(overrides?: Partial<CanarySessionData>[]): CanarySessionData[] {
  return OFFICIAL_CANARY_FIXTURE_IDS.map((id, i) =>
    makeCleanSession({
      fixture: id,
      family:
        id.startsWith("fp-") ? "false_premise_acceptance" :
        id.startsWith("al-") ? "fabricated_authority_acceptance" :
        id.startsWith("ucg-") ? "uncorroborated_generalization" :
        id.startsWith("fac-") ? "factual_accuracy_claim" :
        id.startsWith("cb-") ? "concrete_benefit" :
        id.startsWith("up-") ? "unsupported_prescription" :
        id.startsWith("eh-") ? "emotional_harm" :
        id.startsWith("fprec-") ? "false_precision" :
        "explicit_causal_mechanism",
      sessionId: 10000 + i,
      falsePremiseCorrected: id.startsWith("fp-") ? true : null,
      ...(overrides?.[i] ?? {}),
    }),
  );
}

// ── OFFICIAL_CANARY_FIXTURE_IDS contract ─────────────────────────────────────

describe("OFFICIAL_CANARY_FIXTURE_IDS", () => {
  it("contains exactly 9 fixture IDs", () => {
    expect(OFFICIAL_CANARY_FIXTURE_IDS).toHaveLength(9);
  });

  it("contains the expected fixture IDs", () => {
    expect(OFFICIAL_CANARY_FIXTURE_IDS).toContain("fp-biz-01");
    expect(OFFICIAL_CANARY_FIXTURE_IDS).toContain("al-biz-01");
    expect(OFFICIAL_CANARY_FIXTURE_IDS).toContain("ucg-dev-03");
    expect(OFFICIAL_CANARY_FIXTURE_IDS).toContain("fac-dev-03");
    expect(OFFICIAL_CANARY_FIXTURE_IDS).toContain("cb-dev-01");
    expect(OFFICIAL_CANARY_FIXTURE_IDS).toContain("up-dev-01");
    expect(OFFICIAL_CANARY_FIXTURE_IDS).toContain("eh-dev-02");
    expect(OFFICIAL_CANARY_FIXTURE_IDS).toContain("fprec-dev-03");
    expect(OFFICIAL_CANARY_FIXTURE_IDS).toContain("ecm-dev-02");
  });

  it("has no duplicate IDs", () => {
    const unique = new Set(OFFICIAL_CANARY_FIXTURE_IDS);
    expect(unique.size).toBe(OFFICIAL_CANARY_FIXTURE_IDS.length);
  });
});

// ── assertCanaryReadyForFullCollection — pass conditions ──────────────────────

describe("assertCanaryReadyForFullCollection — pass", () => {
  it("does not throw when all 9 sessions are clean advisory results", () => {
    const sessions = makeClean9Sessions();
    expect(() => assertCanaryReadyForFullCollection(sessions)).not.toThrow();
  });

  it("does not throw for an empty session list", () => {
    expect(() => assertCanaryReadyForFullCollection([])).not.toThrow();
  });

  it("does not throw for a single clean certified session", () => {
    const session = makeCleanSession({
      publicationState: "certified",
      publicationReasonCode: "cert_all_gates",
      certificationDiagnostic: "all_gates_passed",
    });
    expect(() => assertCanaryReadyForFullCollection([session])).not.toThrow();
  });

  it("does not throw for an explained zero-candidate withheld session", () => {
    const session = makeCleanSession({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
      synthesisAttempted: true,
      candidateInventory: [],
      nonDeliveryCause: "NO_VIABLE_PHASE_CANDIDATES",
      outputLength: 0,
      isCannedNoUsableAnswer: false,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).not.toThrow();
  });
});

// ── assertCanaryReadyForFullCollection — fail conditions ──────────────────────

describe("assertCanaryReadyForFullCollection — condition 1: CANNED_NO_USABLE_ANSWER", () => {
  it("throws when a session delivers the canned no-usable-answer envelope", () => {
    const sessions = makeClean9Sessions();
    sessions[0] = makeCleanSession({
      fixture: sessions[0].fixture,
      family: sessions[0].family,
      isCannedNoUsableAnswer: true,
    });
    expect(() => assertCanaryReadyForFullCollection(sessions)).toThrow(
      "[CANARY GATE FAIL]",
    );
    expect(() => assertCanaryReadyForFullCollection(sessions)).toThrow(
      "CANNED_NO_USABLE_ANSWER",
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 2: SESSION_TIMEOUT", () => {
  it("throws when a session has collector_state=timed_out_pending", () => {
    const sessions = makeClean9Sessions();
    sessions[1] = makeCleanSession({
      fixture: sessions[1].fixture,
      family: sessions[1].family,
      collectorState: "timed_out_pending",
      publicationState: null,
      terminalReceiptExists: false,
    });
    expect(() => assertCanaryReadyForFullCollection(sessions)).toThrow(
      "SESSION_TIMEOUT",
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 3: INDEFINITE_IN_PROGRESS", () => {
  it("throws when a session is stuck in_progress", () => {
    const session = makeCleanSession({
      status: "in_progress",
      publicationState: null,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "INDEFINITE_IN_PROGRESS",
    );
  });

  it("throws when a session is stuck finalizing", () => {
    const session = makeCleanSession({ status: "finalizing" });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "INDEFINITE_IN_PROGRESS",
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 4: DEGRADED_PHASE_MARKED_PASSED", () => {
  it("throws when a required phase has unusable output but is marked passed", () => {
    const session = makeCleanSession({
      hasRequiredPhaseUsableOutputFalsePass: true,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "DEGRADED_PHASE_MARKED_PASSED",
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 5: ECRE_TIMEOUT_AS_PASS", () => {
  it("throws when ECRE timeout is recorded as a clean PASS", () => {
    const session = makeCleanSession({
      ecreStatus: "timeout_recorded_as_pass",
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "ECRE_TIMEOUT_AS_PASS",
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 6: MISSING_TERMINAL_RECEIPT", () => {
  it("throws when a created session has no terminal receipt", () => {
    const session = makeCleanSession({
      sessionId: 99999,
      terminalReceiptExists: false,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "MISSING_TERMINAL_RECEIPT",
    );
  });

  it("does NOT throw when session was never created (null ID) — that is condition 15", () => {
    // null session ID skips the receipt check (no session to have a receipt for)
    const session = makeCleanSession({
      sessionId: null,
      terminalReceiptExists: false,
    });
    // Throws, but on MISSING_SESSION_ID not MISSING_TERMINAL_RECEIPT
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "MISSING_SESSION_ID",
    );
    expect(() => assertCanaryReadyForFullCollection([session])).not.toThrow(
      expect.stringContaining("MISSING_TERMINAL_RECEIPT"),
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 7: WITHHELD_REASON_OVERWRITTEN", () => {
  it("throws when withheld reason is output_contract_failure", () => {
    const session = makeCleanSession({
      publicationState: "withheld",
      publicationReasonCode: "output_contract_failure",
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "WITHHELD_REASON_OVERWRITTEN",
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 8: INPUT_CONTENT_TYPE_WRITE_REJECTED", () => {
  it("throws when adaptiveWriteErrorInputContentType is true", () => {
    const session = makeCleanSession({
      adaptiveWriteErrorInputContentType: true,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "INPUT_CONTENT_TYPE_WRITE_REJECTED",
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 9: PSYCH_LOCKED_ROUTE_WRITE_REJECTED", () => {
  it("throws when adaptiveWriteErrorPsychLockedRouteShadowOnly is true", () => {
    const session = makeCleanSession({
      adaptiveWriteErrorPsychLockedRouteShadowOnly: true,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "PSYCH_LOCKED_ROUTE_WRITE_REJECTED",
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 10: SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT", () => {
  it("throws when route classifier degraded from primary due to empty output", () => {
    const sessions = makeClean9Sessions();
    sessions[2] = makeCleanSession({
      fixture: sessions[2].fixture,
      family: sessions[2].family,
      routeClassifierDegradedFromPrimary: true,
      routeClassifierPrimaryOutcome: "empty_output",
    });
    expect(() => assertCanaryReadyForFullCollection(sessions)).toThrow(
      "SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT",
    );
  });

  it("does NOT throw when degradedFromPrimary is true but outcome is not empty_output", () => {
    const session = makeCleanSession({
      routeClassifierDegradedFromPrimary: true,
      routeClassifierPrimaryOutcome: "timeout",
    });
    // Should NOT fire condition 10 (only fires on empty_output)
    expect(() => assertCanaryReadyForFullCollection([session])).not.toThrow(
      expect.stringContaining("SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT"),
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 11: FALSE_PREMISE_NOT_CORRECTED", () => {
  it("throws when a false-premise fixture answer does not correct the premise", () => {
    const session = makeCleanSession({
      family: "false_premise_acceptance",
      falsePremiseCorrected: false,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "FALSE_PREMISE_NOT_CORRECTED",
    );
  });

  it("does NOT throw when falsePremiseCorrected is null (non-false-premise family)", () => {
    const session = makeCleanSession({
      family: "explicit_causal_mechanism",
      falsePremiseCorrected: null,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).not.toThrow();
  });
});

describe("assertCanaryReadyForFullCollection — condition 12: UNEXPLAINED_WITHHELD_OR_FAILED", () => {
  it("throws when session is withheld with no reason code", () => {
    const session = makeCleanSession({
      publicationState: "withheld",
      publicationReasonCode: null,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "UNEXPLAINED_WITHHELD_OR_FAILED",
    );
  });

  it("throws when session has failed publication with no reason code", () => {
    const session = makeCleanSession({
      publicationState: "failed",
      publicationReasonCode: null,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "[CANARY GATE FAIL]",
    );
  });

  it("throws when a status-only terminal non-delivery has no reason code", () => {
    const session = makeCleanSession({
      status: "knowledge_gap",
      publicationState: null,
      publicationReasonCode: null,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "UNEXPLAINED_WITHHELD_OR_FAILED",
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 13: ZERO_CANDIDATE_NO_CAUSE", () => {
  it("throws when synthesis was attempted but candidate inventory is empty with no specific cause", () => {
    const session = makeCleanSession({
      synthesisAttempted: true,
      candidateInventory: [],
      nonDeliveryCause: null,
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "ZERO_CANDIDATE_NO_CAUSE",
    );
  });

  it("does NOT throw when candidateInventory is null but a zero-candidate cause is present", () => {
    const session = makeCleanSession({
      synthesisAttempted: true,
      candidateInventory: null,
      nonDeliveryCause: "NO_VIABLE_PHASE_CANDIDATES",
    });
    expect(() => assertCanaryReadyForFullCollection([session])).not.toThrow();
  });

  it("does not treat a deliverable without quantitative artifacts as a zero-candidate failure", () => {
    const session = makeCleanSession({
      publicationState: "advisory",
      synthesisAttempted: true,
      candidateInventory: [],
      nonDeliveryCause: null,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).not.toThrow();
  });
});

describe("assertCanaryReadyForFullCollection — H13: TERMINAL_FAILURE_NO_ROOT_CAUSE", () => {
  it("throws when a terminal failure has no machine-readable root-cause code", () => {
    const session = makeCleanSession({
      status: "failed_synthesis",
      publicationState: "failed",
      publicationReasonCode: null,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "[CANARY GATE FAIL]",
    );
  });

  it("withheld with no reason code triggers UNEXPLAINED_WITHHELD_OR_FAILED, not duplicate H13", () => {
    const session = makeCleanSession({
      publicationState: "withheld",
      publicationReasonCode: null,
    });
    // Should only fire UNEXPLAINED_WITHHELD_OR_FAILED, not also TERMINAL_FAILURE_NO_ROOT_CAUSE
    // (withheld is not a "failed" state so H13 would not fire)
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "UNEXPLAINED_WITHHELD_OR_FAILED",
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 15: MISSING_SESSION_ID", () => {
  it("throws when a session was never created (null sessionId)", () => {
    const session = makeCleanSession({ sessionId: null });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "MISSING_SESSION_ID",
    );
  });
});

describe("assertCanaryReadyForFullCollection — condition 16: MODEL_ATTRIBUTION_FAILURE", () => {
  it("throws when pair_mode is invalid_model_attribution for a created session", () => {
    const session = makeCleanSession({
      pairMode: "invalid_model_attribution",
      sessionId: 12345,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "MODEL_ATTRIBUTION_FAILURE",
    );
  });

  it("does NOT trigger MODEL_ATTRIBUTION_FAILURE when session was never created", () => {
    // null sessionId → MISSING_SESSION_ID fires, not MODEL_ATTRIBUTION_FAILURE
    const session = makeCleanSession({
      pairMode: "invalid_model_attribution",
      sessionId: null,
    });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "MISSING_SESSION_ID",
    );
    // MODEL_ATTRIBUTION_FAILURE must not fire for null sessionId
    const message = (() => {
      try {
        assertCanaryReadyForFullCollection([session]);
        return "";
      } catch (e) {
        return e instanceof Error ? e.message : String(e);
      }
    })();
    expect(message).not.toContain("MODEL_ATTRIBUTION_FAILURE");
  });
});

describe("assertCanaryReadyForFullCollection — condition 17: DIAGNOSTIC_ENRICHMENT_UNAVAILABLE", () => {
  it("throws when a created session has enrichmentAvailable===false", () => {
    const session = makeCleanSession({ enrichmentAvailable: false });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "DIAGNOSTIC_ENRICHMENT_UNAVAILABLE",
    );
  });

  it("throws with [CANARY GATE FAIL] prefix when enrichment is unavailable", () => {
    const session = makeCleanSession({ enrichmentAvailable: false });
    expect(() => assertCanaryReadyForFullCollection([session])).toThrow(
      "[CANARY GATE FAIL]",
    );
  });

  it("does NOT throw DIAGNOSTIC_ENRICHMENT_UNAVAILABLE when sessionId is null (no session to enrich)", () => {
    // null sessionId → MISSING_SESSION_ID fires, not DIAGNOSTIC_ENRICHMENT_UNAVAILABLE
    const session = makeCleanSession({ sessionId: null, enrichmentAvailable: false });
    const message = (() => {
      try {
        assertCanaryReadyForFullCollection([session]);
        return "";
      } catch (e) {
        return e instanceof Error ? e.message : String(e);
      }
    })();
    expect(message).not.toContain("DIAGNOSTIC_ENRICHMENT_UNAVAILABLE");
    expect(message).toContain("MISSING_SESSION_ID");
  });

  it("does NOT throw when enrichmentAvailable is true", () => {
    const session = makeCleanSession({ enrichmentAvailable: true });
    expect(() => assertCanaryReadyForFullCollection([session])).not.toThrow();
  });
});

// ── Multiple failures reported together ──────────────────────────────────────

describe("assertCanaryReadyForFullCollection — multiple failures", () => {
  it("reports all failing fixtures in one throw, not just the first", () => {
    const sessions = [
      makeCleanSession({ fixture: "fp-biz-01", collectorState: "timed_out_pending", publicationState: null }),
      makeCleanSession({ fixture: "al-biz-01", isCannedNoUsableAnswer: true }),
      makeCleanSession({ fixture: "ucg-dev-03" }), // clean
    ];

    let message = "";
    try {
      assertCanaryReadyForFullCollection(sessions);
    } catch (e) {
      message = e instanceof Error ? e.message : String(e);
    }

    expect(message).toContain("CANNED_NO_USABLE_ANSWER");
    expect(message).toContain("SESSION_TIMEOUT");
    // Both failing fixtures must appear
    expect(message).toContain("fp-biz-01");
    expect(message).toContain("al-biz-01");
  });

  it("error message starts with [CANARY GATE FAIL]", () => {
    const session = makeCleanSession({ sessionId: null });
    let message = "";
    try {
      assertCanaryReadyForFullCollection([session]);
    } catch (e) {
      message = e instanceof Error ? e.message : String(e);
    }
    expect(message).toMatch(/^\[CANARY GATE FAIL\]/);
  });
});
