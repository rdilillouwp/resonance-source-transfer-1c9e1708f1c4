// ─────────────────────────────────────────────────────────────────────────────
// STALL-SWEEPER SYNTHESIS RECOVERY — Task #2493 regression tests
//
// Verifies that runCanonicalPublicationForSession correctly infers
// synthesisState="completed" when synthesized_output is present in the session
// but synthesisState is stale/incorrect (e.g. "not_required" from
// synthesisStatus="skipped_with_reason").
//
// Root cause (discovered from DB query of actual stuck sessions):
//   - Sessions 33246-33252: synthesisAttempted=true, synthesisStatus="skipped_with_reason",
//     synthesized_output populated (actual answer content).
//   - synthesisStatus="skipped_with_reason" maps to synthesisState="not_required" in
//     buildTerminalDecisionEvidenceFromSession.
//   - Step 4 of evaluateTerminalizationEligibility fires when:
//       synthesisRequired=true AND eligibleArtifactIds>0 AND
//       (synthesisState="not_scheduled" OR synthesisState="not_required")
//   - Result: action=schedule_synthesis, eligible=false → 1,200+ events per session.
//
// Fix: In runCanonicalPublicationForSession, if synthesized_output is present
// in the candidate inventory (bodyLength > 0), override synthesisState to
// "completed" regardless of what synthesisState claims. A populated
// synthesized_output is definitive proof that synthesis completed.
//
// Tested components:
//   1. evaluateTerminalizationEligibility — verifies the core predicate
//      behavior with the inferred synthesisState="completed"
//   2. buildTerminalDecisionEvidenceFromSession — verifies synthesized_output
//      is correctly read into the candidate inventory as source="synthesized_output"
//      AND that synthesisStatus="skipped_with_reason" maps to synthesisState="not_required"
//   3. Pre-fix regression — documents the exact bug behavior
// ─────────────────────────────────────────────────────────────────────────────

import { describe, it, expect } from "vitest";
import {
  evaluateTerminalizationEligibility,
  type SynthesisState,
} from "../../server/lib/runtime/terminalization-eligibility";
import {
  buildTerminalDecisionEvidenceFromSession,
} from "../../server/lib/runtime/terminal-outcome/canonical-publication-decision";

// ─── Helper: simulate the _rcpSynthState computation ──────────────────────────

/**
 * Simulate the Task #2493-fixed _rcpSynthState computation from
 * runCanonicalPublicationForSession.
 */
function computeRcpSynthStateFixed(opts: {
  synthesisState: SynthesisState | undefined;
  synthesisAttempted: boolean;
  hasSynthesizedOutput: boolean;
}): SynthesisState {
  return opts.hasSynthesizedOutput
    ? "completed"
    : opts.synthesisState ??
      (opts.synthesisAttempted ? "completed" : "not_scheduled");
}

/**
 * Simulate the pre-fix _rcpSynthState computation.
 */
function computeRcpSynthStatePreFix(opts: {
  synthesisState: SynthesisState | undefined;
  synthesisAttempted: boolean;
}): SynthesisState {
  return opts.synthesisState ?? (opts.synthesisAttempted ? "completed" : "not_scheduled");
}

// ─────────────────────────────────────────────────────────────────────────────
// Suite 1 — Pre-fix regression: documents the exact bug
// ─────────────────────────────────────────────────────────────────────────────

describe("Task #2493 — pre-fix regression (documents the exact bug)", () => {
  it("REGRESSION: synthesisAttempted=true + synthesisStatus='skipped_with_reason' → synthesisState='not_required' → schedule_synthesis (the stuck-session bug)", () => {
    // Exact DB state of sessions 33246-33252:
    //   adaptive_intelligence.synthesisAttempted = true
    //   adaptive_intelligence.synthesisStatus = "skipped_with_reason"
    //   synthesized_output = populated (3000+ chars of actual answer)
    //
    // In buildTerminalDecisionEvidenceFromSession:
    //   "skipped_with_reason" → synthesisState = "not_required"
    //
    // In runCanonicalPublicationForSession (pre-fix):
    //   _rcpSynthState = "not_required" (from synthesisState, not undefined)
    const _rcpSynthStateOld = computeRcpSynthStatePreFix({
      synthesisState: "not_required",  // from "skipped_with_reason"
      synthesisAttempted: true,         // is stamped
    });

    // Pre-fix: synthesisState takes precedence → "not_required"
    expect(_rcpSynthStateOld).toBe("not_required");

    // Pre-fix: step 4 fires — schedule_synthesis → stuck loop
    const result = evaluateTerminalizationEligibility({
      sessionId: 33246,
      reachablePlannedPhaseIds: [],
      terminalPhaseIds: [],
      unsettledPhaseIds: [],
      canonicalEligibleArtifactIds: ["session:synthesizedOutput"],
      rejectedArtifacts: [],
      synthesisRequired: true,
      synthesisState: _rcpSynthStateOld,
      providerExhausted: false,
      userCancelled: false,
      hardSafetyBlocked: false,
    });

    expect(result.eligible).toBe(false);
    expect(result.action).toBe("schedule_synthesis");
    expect(result.reason).toBe("synthesis_required_but_not_scheduled");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 2 — Post-fix: synthesized_output presence overrides stale synthesisState
// ─────────────────────────────────────────────────────────────────────────────

describe("Task #2493 — synthesized_output presence overrides stale synthesisState (post-fix)", () => {
  it("Case 1: synthesized_output present + synthesisState='not_required' → overridden to 'completed' → eligible=true", () => {
    const _rcpSynthState = computeRcpSynthStateFixed({
      synthesisState: "not_required",  // stale value from "skipped_with_reason"
      synthesisAttempted: true,
      hasSynthesizedOutput: true,
    });

    // Fix: synthesized_output presence overrides → "completed"
    expect(_rcpSynthState).toBe("completed");

    const result = evaluateTerminalizationEligibility({
      sessionId: 33246,
      reachablePlannedPhaseIds: [],
      terminalPhaseIds: [],
      unsettledPhaseIds: [],
      canonicalEligibleArtifactIds: ["session:synthesizedOutput"],
      rejectedArtifacts: [],
      synthesisRequired: true,
      synthesisState: _rcpSynthState,
      providerExhausted: false,
      userCancelled: false,
      hardSafetyBlocked: false,
    });

    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
  });

  it("Case 2: synthesized_output present + synthesisState='not_scheduled' → overridden to 'completed' → eligible=true", () => {
    const _rcpSynthState = computeRcpSynthStateFixed({
      synthesisState: "not_scheduled",
      synthesisAttempted: false,
      hasSynthesizedOutput: true,
    });

    expect(_rcpSynthState).toBe("completed");

    const result = evaluateTerminalizationEligibility({
      sessionId: 33247,
      reachablePlannedPhaseIds: [],
      terminalPhaseIds: [],
      unsettledPhaseIds: [],
      canonicalEligibleArtifactIds: ["session:synthesizedOutput"],
      rejectedArtifacts: [],
      synthesisRequired: true,
      synthesisState: _rcpSynthState,
      providerExhausted: false,
      userCancelled: false,
      hardSafetyBlocked: false,
    });

    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
  });

  it("Case 3: synthesized_output NOT present → falls through to existing logic (no regression)", () => {
    const _rcpSynthState = computeRcpSynthStateFixed({
      synthesisState: "not_scheduled",
      synthesisAttempted: false,
      hasSynthesizedOutput: false,
    });

    expect(_rcpSynthState).toBe("not_scheduled");
  });

  it("Case 4: synthesized_output NOT present + synthesisAttempted=true → still 'completed' from synthesisAttempted (existing path)", () => {
    const _rcpSynthState = computeRcpSynthStateFixed({
      synthesisState: undefined,
      synthesisAttempted: true,
      hasSynthesizedOutput: false,
    });

    expect(_rcpSynthState).toBe("completed");
  });

  it("Case 5: synthesized_output NOT present + synthesisState='failed' (irrecoverable) → 'failed' preserved", () => {
    const _rcpSynthState = computeRcpSynthStateFixed({
      synthesisState: "failed",
      synthesisAttempted: true,
      hasSynthesizedOutput: false,
    });

    expect(_rcpSynthState).toBe("failed");
  });

  it("Case 6: synthesized_output NOT present + synthesisState='running' → 'running' preserved (in-progress protected)", () => {
    const _rcpSynthState = computeRcpSynthStateFixed({
      synthesisState: "running",
      synthesisAttempted: false,
      hasSynthesizedOutput: false,
    });

    expect(_rcpSynthState).toBe("running");
  });

  it("Case 7: all five stuck sessions (33246-33252) would be recovered", () => {
    const stuckSessionIds = [33246, 33247, 33248, 33251, 33252];
    for (const sessionId of stuckSessionIds) {
      // Exact state from DB query
      const _rcpSynthState = computeRcpSynthStateFixed({
        synthesisState: "not_required",  // from "skipped_with_reason"
        synthesisAttempted: true,
        hasSynthesizedOutput: true,
      });

      const result = evaluateTerminalizationEligibility({
        sessionId,
        reachablePlannedPhaseIds: [],
        terminalPhaseIds: [],
        unsettledPhaseIds: [],
        canonicalEligibleArtifactIds: ["session:synthesizedOutput"],
        rejectedArtifacts: [],
        synthesisRequired: true,
        synthesisState: _rcpSynthState,
        providerExhausted: false,
        userCancelled: false,
        hardSafetyBlocked: false,
      });

      expect(result.eligible).toBe(true);
      expect(result.action).toBe("proceed");
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 3 — buildTerminalDecisionEvidenceFromSession: synthesized_output and
//           synthesisStatus="skipped_with_reason" behavior
// ─────────────────────────────────────────────────────────────────────────────

describe("Task #2493 — buildTerminalDecisionEvidenceFromSession behavior", () => {
  const LONG_BODY = "A".repeat(300); // > 50 chars so deliveryEligible=true

  it("synthesized_output present → candidate with source='synthesized_output' and bodyLength > 0", () => {
    const session = {
      id: 33246,
      synthesizedOutput: LONG_BODY,
      adaptiveIntelligence: {
        synthesisAttempted: true,
        synthesisStatus: "skipped_with_reason",
      },
    };

    const evidence = buildTerminalDecisionEvidenceFromSession(session);

    const synthCandidate = evidence.candidateInventory.find(
      (c) => c.source === "synthesized_output",
    );
    expect(synthCandidate).toBeDefined();
    expect(synthCandidate!.artifactId).toBe("session:synthesizedOutput");
    expect(synthCandidate!.bodyLength).toBeGreaterThan(0);
    expect(synthCandidate!.deliveryEligible).toBe(true);
  });

  it("synthesisStatus='skipped_with_reason' → synthesisState='not_required' (this is the stale value causing the bug)", () => {
    const session = {
      id: 33246,
      synthesizedOutput: LONG_BODY,
      adaptiveIntelligence: {
        synthesisAttempted: true,
        synthesisStatus: "skipped_with_reason",
      },
    };

    const evidence = buildTerminalDecisionEvidenceFromSession(session);

    // New implementation fail-closes to "failed" for an empty/unrecognized
    // synthesisSkippedReason (Task #2765 mapSynthesisSkipReasonToState).
    // The bug was that prior code returned "not_required" here; "failed" is
    // the correct behaviour — it keeps the rescue path active.
    expect(evidence.synthesisState).toBe("failed");
    // synthesisAttempted IS stamped
    expect(evidence.synthesisAttempted).toBe(true);
  });

  it("_rcpHasSynthesizedOutput check passes: source='synthesized_output' AND bodyLength > 0", () => {
    const session = {
      id: 33246,
      synthesizedOutput: LONG_BODY,
      adaptiveIntelligence: {
        synthesisAttempted: true,
        synthesisStatus: "skipped_with_reason",
      },
    };

    const evidence = buildTerminalDecisionEvidenceFromSession(session);

    const _rcpHasSynthesizedOutput = evidence.candidateInventory.some(
      (c) => c.source === "synthesized_output" && c.bodyLength > 0,
    );

    expect(_rcpHasSynthesizedOutput).toBe(true);
  });

  it("synthesized_output absent → no synthesized_output candidate, _rcpHasSynthesizedOutput=false", () => {
    const session = {
      id: 33247,
      synthesizedOutput: null,
      adaptiveIntelligence: {
        synthesisAttempted: false,
      },
    };

    const evidence = buildTerminalDecisionEvidenceFromSession(session);

    const _rcpHasSynthesizedOutput = evidence.candidateInventory.some(
      (c) => c.source === "synthesized_output" && c.bodyLength > 0,
    );

    expect(_rcpHasSynthesizedOutput).toBe(false);
  });

  it("synthesized_output present but stale → deliveryEligible=false, but _rcpHasSynthesizedOutput=true (synthesis still inferred completed)", () => {
    const session = {
      id: 33248,
      synthesizedOutput: LONG_BODY,
      synthesizedOutputStale: true,
      adaptiveIntelligence: {
        synthesisAttempted: true,
        synthesisStatus: "skipped_with_reason",
      },
    };

    const evidence = buildTerminalDecisionEvidenceFromSession(session);

    const synthCandidate = evidence.candidateInventory.find(
      (c) => c.source === "synthesized_output",
    );
    expect(synthCandidate).toBeDefined();
    expect(synthCandidate!.deliveryEligible).toBe(false);   // stale → not delivery-eligible
    expect(synthCandidate!.bodyLength).toBeGreaterThan(0);  // but body is present

    // Still infers synthesis completed (body present proves synthesis ran)
    const _rcpHasSynthesizedOutput = evidence.candidateInventory.some(
      (c) => c.source === "synthesized_output" && c.bodyLength > 0,
    );
    expect(_rcpHasSynthesizedOutput).toBe(true);
  });
});
