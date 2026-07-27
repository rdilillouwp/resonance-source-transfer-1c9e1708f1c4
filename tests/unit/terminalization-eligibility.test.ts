// ─────────────────────────────────────────────────────────────────────────────
// TERMINALIZATION ELIGIBILITY — Unit regression tests
// Task #2445: Single terminalization and synthesis-eligibility authority
//
// Tests the 12 required cases:
//   1. All phases settled + synthesis completed → eligible
//   2. Unsettled phase(s) with gatePassedPhaseCount > 0 → defer (car-02 class)
//   3. Unsettled phase(s) with gatePassedPhaseCount === 0 → defer
//   4. Synthesis in progress (scheduled) → defer
//   5. Synthesis in progress (running) → defer
//   6. Synthesis required + eligible artifacts + not scheduled → schedule_synthesis
//   7. User cancelled → eligible (legitimate blocker)
//   8. Hard safety block → eligible (legitimate blocker)
//   9. Provider exhausted → eligible (legitimate blocker)
//  10. Synthesis irrecoverably failed → eligible (legitimate blocker)
//  11. Synthesis cancelled → eligible (legitimate blocker)
//  12. Zero eligible artifacts, not_scheduled, no blocker → defer
// ─────────────────────────────────────────────────────────────────────────────

import { describe, it, expect } from "vitest";
import {
  evaluateTerminalizationEligibility,
  TERMINALIZATION_ELIGIBILITY_VERSION,
  ZERO_ARTIFACT_HARD_CUTOFF_MS,
  type TerminalizationEligibilityEvidence,
} from "../../server/lib/runtime/terminalization-eligibility";

function baseEvidence(
  overrides: Partial<TerminalizationEligibilityEvidence> = {},
): TerminalizationEligibilityEvidence {
  return {
    sessionId: 99999,
    reachablePlannedPhaseIds: ["phase_1", "phase_2", "phase_3"],
    terminalPhaseIds: ["phase_1", "phase_2", "phase_3"],
    unsettledPhaseIds: [],
    canonicalEligibleArtifactIds: ["art_synthesis_1"],
    rejectedArtifacts: [],
    synthesisRequired: true,
    synthesisState: "completed",
    providerExhausted: false,
    userCancelled: false,
    hardSafetyBlocked: false,
    ...overrides,
  };
}

describe("evaluateTerminalizationEligibility", () => {
  it("exports TERMINALIZATION_ELIGIBILITY_VERSION", () => {
    expect(TERMINALIZATION_ELIGIBILITY_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  // Case 1: All phases settled + synthesis completed → eligible
  it("Case 1: all phases settled + synthesis completed → eligible:proceed", () => {
    const result = evaluateTerminalizationEligibility(baseEvidence());
    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
  });

  // Case 2: Unsettled phase(s) with gatePassedPhaseCount > 0 → defer (car-02 class)
  // This is the primary regression case: 17/18 phases passed, 1 unsettled.
  // The previous barrier only fired on gatePassedPhaseCount === 0 — this
  // verifies the fix regardless of how many phases already passed.
  it("Case 2 (car-02): 17/18 phases passed + 1 unsettled → defer regardless of passed count", () => {
    const ev = baseEvidence({
      reachablePlannedPhaseIds: Array.from({ length: 18 }, (_, i) => `phase_${i + 1}`),
      terminalPhaseIds: Array.from({ length: 17 }, (_, i) => `phase_${i + 1}`),
      unsettledPhaseIds: ["phase_18"],
      synthesisState: "not_scheduled",
      canonicalEligibleArtifactIds: [],
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("unsettled_reachable_phases");
    expect(result.details?.count).toBe(1);
    expect(result.details?.unsettledPhaseIds).toContain("phase_18");
  });

  // Case 3: Unsettled phase(s) with gatePassedPhaseCount === 0 → defer
  // (original barrier case — must still work)
  it("Case 3: 0 phases passed + unsettled phases → defer", () => {
    const ev = baseEvidence({
      reachablePlannedPhaseIds: ["phase_1", "phase_2"],
      terminalPhaseIds: [],
      unsettledPhaseIds: ["phase_1", "phase_2"],
      synthesisState: "not_scheduled",
      canonicalEligibleArtifactIds: [],
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("unsettled_reachable_phases");
    expect(result.details?.count).toBe(2);
  });

  // Case 4: Synthesis in progress (scheduled) → defer
  it("Case 4: synthesis scheduled → defer", () => {
    const ev = baseEvidence({ synthesisState: "scheduled", unsettledPhaseIds: [] });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("synthesis_in_progress");
  });

  // Case 5: Synthesis in progress (running) → defer
  it("Case 5: synthesis running → defer", () => {
    const ev = baseEvidence({ synthesisState: "running", unsettledPhaseIds: [] });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("synthesis_in_progress");
  });

  // Case 6: Synthesis required + eligible artifacts + not scheduled → schedule_synthesis
  it("Case 6: synthesis required + eligible artifacts + not_scheduled → schedule_synthesis", () => {
    const ev = baseEvidence({
      synthesisRequired: true,
      synthesisState: "not_scheduled",
      canonicalEligibleArtifactIds: ["phase_output_7", "phase_output_12"],
      unsettledPhaseIds: [],
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.action).toBe("schedule_synthesis");
    expect(result.reason).toBe("synthesis_required_but_not_scheduled");
    expect(result.details?.eligibleArtifactCount).toBe(2);
  });

  // Case 7: User cancelled → eligible (legitimate blocker, highest priority)
  it("Case 7: user cancelled → eligible (I-4 override)", () => {
    const ev = baseEvidence({
      userCancelled: true,
      unsettledPhaseIds: ["phase_5", "phase_6"],
      synthesisState: "running",
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
    expect(result.blockerType).toBe("user_cancelled");
  });

  // Case 8: Hard safety block → eligible (legitimate blocker)
  it("Case 8: hard safety block → eligible (I-4 override)", () => {
    const ev = baseEvidence({
      hardSafetyBlocked: true,
      unsettledPhaseIds: ["phase_3"],
      synthesisState: "scheduled",
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
    expect(result.blockerType).toBe("hard_safety_block");
  });

  // Case 9: Provider exhausted → eligible (legitimate blocker)
  it("Case 9: provider exhausted → eligible (I-4 override)", () => {
    const ev = baseEvidence({
      providerExhausted: true,
      canonicalEligibleArtifactIds: [],
      synthesisState: "not_scheduled",
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
    expect(result.blockerType).toBe("provider_exhausted");
  });

  // Case 10: Synthesis irrecoverably failed → eligible (legitimate blocker)
  it("Case 10: synthesis_failed → eligible (I-4 override)", () => {
    const ev = baseEvidence({
      synthesisState: "failed",
      canonicalEligibleArtifactIds: [],
      unsettledPhaseIds: [],
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
    expect(result.blockerType).toBe("synthesis_failed");
  });

  // Case 11: Synthesis cancelled → eligible (legitimate blocker)
  it("Case 11: synthesis_cancelled → eligible (I-4 override)", () => {
    const ev = baseEvidence({
      synthesisState: "cancelled",
      canonicalEligibleArtifactIds: [],
      unsettledPhaseIds: [],
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
    expect(result.blockerType).toBe("synthesis_cancelled");
  });

  // Case 12: Zero eligible artifacts, not_scheduled, no blocker, not synthesisRequired → defer
  it("Case 12: zero eligible artifacts + not_scheduled + no blocker → defer", () => {
    const ev = baseEvidence({
      synthesisRequired: false,
      synthesisState: "not_scheduled",
      canonicalEligibleArtifactIds: [],
      unsettledPhaseIds: [],
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("zero_eligible_artifacts_no_explicit_terminal_blocker");
  });

  // Additional: unsettled phases take priority over synthesis-in-progress
  it("unsettled phases take priority over synthesis running", () => {
    const ev = baseEvidence({
      unsettledPhaseIds: ["phase_7"],
      synthesisState: "running",
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("unsettled_reachable_phases");
  });

  // Additional: I-4 takes priority over unsettled phases
  it("user_cancelled takes priority over unsettled phases (I-4)", () => {
    const ev = baseEvidence({
      userCancelled: true,
      unsettledPhaseIds: ["phase_3", "phase_4"],
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(true);
    expect(result.blockerType).toBe("user_cancelled");
  });

  // Additional: synthesis not_required + eligible artifacts + all phases settled → eligible
  it("synthesis not_required + eligible artifacts → eligible", () => {
    const ev = baseEvidence({
      synthesisRequired: false,
      synthesisState: "not_required",
      canonicalEligibleArtifactIds: ["phase_output_3"],
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
  });

  // ── Step 5a: all-artifacts-invalid blocker ─────────────────────────────────
  it("synthesis completed + zero eligible + rejected artifacts → all_artifacts_invalid (proceed)", () => {
    const ev = baseEvidence({
      synthesisState: "completed",
      canonicalEligibleArtifactIds: [],
      rejectedArtifacts: [
        { artifactId: "art_1", phaseId: "phase_24", phaseAttemptId: null, reason: "output_contract_gate_rejected" },
        { artifactId: "art_2", phaseId: "phase_24", phaseAttemptId: null, reason: "safety_refusal" },
      ],
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
    expect(result.blockerType).toBe("all_artifacts_invalid");
    expect(result.reason).toBe("legitimate_blocker:all_artifacts_rejected_post_synthesis");
  });

  it("all-artifacts-invalid: legitimate blocker takes priority over it (user cancelled)", () => {
    const ev = baseEvidence({
      userCancelled: true,
      synthesisState: "completed",
      canonicalEligibleArtifactIds: [],
      rejectedArtifacts: [{ artifactId: "art_1", phaseId: "phase_24", phaseAttemptId: null, reason: "gate_rejected" }],
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(true);
    expect(result.blockerType).toBe("user_cancelled");
  });

  // ── Step 5b: invariant_failure ─────────────────────────────────────────────
  it("synthesis completed + zero eligible + zero rejected → invariant_failure", () => {
    const ev = baseEvidence({
      synthesisState: "completed",
      canonicalEligibleArtifactIds: [],
      rejectedArtifacts: [],
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.action).toBe("invariant_failure");
    expect(result.reason).toBe("invariant_failure:synthesis_completed_with_no_artifacts");
  });

  it("invariant_failure does not fire when synthesis state is not_scheduled", () => {
    const ev = baseEvidence({
      synthesisState: "not_scheduled",
      canonicalEligibleArtifactIds: [],
      rejectedArtifacts: [],
      synthesisRequired: false,
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("zero_eligible_artifacts_no_explicit_terminal_blocker");
  });

  // ── Case 13: knowledgeGapSession blocker (Task #2445 Finding #2) ─────────
  // A session conclusively identified as a genuine knowledge gap must be
  // allowed to terminalize immediately, even if phases are unsettled or
  // synthesis was never scheduled. The blocker overrides I-1 (unsettled phases).
  it("knowledgeGapSession overrides unsettled phases and defers to proceed", () => {
    const ev = baseEvidence({
      unsettledPhaseIds: ["phase_5", "phase_6", "phase_7"],
      synthesisState: "not_scheduled",
      synthesisRequired: false,
      canonicalEligibleArtifactIds: [],
      rejectedArtifacts: [],
      knowledgeGapSession: true,
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(true);
    expect(result.action).toBe("proceed");
    expect(result.blockerType).toBe("knowledge_gap_session");
  });

  it("knowledgeGapSession is checked before unsettled-phases step (Step 1 ordering)", () => {
    // Verify priority: Step 1 (knowledge_gap) fires before Step 2 (unsettled phases).
    const withKnowledgeGap = evaluateTerminalizationEligibility(baseEvidence({
      unsettledPhaseIds: ["phase_X"],
      knowledgeGapSession: true,
      synthesisState: "not_scheduled",
      synthesisRequired: false,
      canonicalEligibleArtifactIds: [],
    }));
    const withoutKnowledgeGap = evaluateTerminalizationEligibility(baseEvidence({
      unsettledPhaseIds: ["phase_X"],
      knowledgeGapSession: false,
      synthesisState: "not_scheduled",
      synthesisRequired: false,
      canonicalEligibleArtifactIds: [],
    }));
    expect(withKnowledgeGap.eligible).toBe(true);
    expect(withKnowledgeGap.action).toBe("proceed");
    expect(withoutKnowledgeGap.eligible).toBe(false);
    expect(withoutKnowledgeGap.action).toBe("defer");
    expect(withoutKnowledgeGap.reason).toBe("unsettled_reachable_phases");
  });

  // ── Task #2505: hard-cutoff force-close path (step 5c) ────────────────────
  // Case 12b: zero eligible artifacts + sessionCreatedAt past hard cutoff → forceClose=true
  it("Case 12b: zero eligible artifacts + past hard cutoff → forceClose=true (step 5c)", () => {
    const pastCutoffDate = new Date(Date.now() - (ZERO_ARTIFACT_HARD_CUTOFF_MS + 60_000));
    const ev = baseEvidence({
      synthesisRequired: false,
      synthesisState: "not_scheduled",
      canonicalEligibleArtifactIds: [],
      unsettledPhaseIds: [],
      sessionCreatedAt: pastCutoffDate,
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.forceClose).toBe(true);
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("past_cutoff_zero_artifacts");
    expect(result.details?.ageMs).toBeGreaterThan(ZERO_ARTIFACT_HARD_CUTOFF_MS);
  });

  // Case 12c: zero eligible artifacts + sessionCreatedAt under hard cutoff → plain defer (no forceClose)
  it("Case 12c: zero eligible artifacts + under hard cutoff → defer (no forceClose)", () => {
    const underCutoffDate = new Date(Date.now() - (ZERO_ARTIFACT_HARD_CUTOFF_MS - 60_000));
    const ev = baseEvidence({
      synthesisRequired: false,
      synthesisState: "not_scheduled",
      canonicalEligibleArtifactIds: [],
      unsettledPhaseIds: [],
      sessionCreatedAt: underCutoffDate,
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.forceClose).toBeUndefined();
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("zero_eligible_artifacts_no_explicit_terminal_blocker");
  });

  // Case 12d: zero eligible artifacts + no sessionCreatedAt → plain defer (unchanged behavior)
  it("Case 12d: zero eligible artifacts + no sessionCreatedAt → defer (forceClose path not activated)", () => {
    const ev = baseEvidence({
      synthesisRequired: false,
      synthesisState: "not_scheduled",
      canonicalEligibleArtifactIds: [],
      unsettledPhaseIds: [],
      // No sessionCreatedAt — forceClose path must not activate without it
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.forceClose).toBeUndefined();
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("zero_eligible_artifacts_no_explicit_terminal_blocker");
  });

  // Case 12e: forceClose does NOT fire when there are unsettled phases (step 2 wins first)
  it("Case 12e: unsettled phases + past cutoff → step 2 wins, forceClose never fires", () => {
    const pastCutoffDate = new Date(Date.now() - (ZERO_ARTIFACT_HARD_CUTOFF_MS + 60_000));
    const ev = baseEvidence({
      synthesisRequired: false,
      synthesisState: "not_scheduled",
      canonicalEligibleArtifactIds: [],
      unsettledPhaseIds: ["phase_3"],
      sessionCreatedAt: pastCutoffDate,
    });
    const result = evaluateTerminalizationEligibility(ev);
    expect(result.eligible).toBe(false);
    expect(result.forceClose).toBeUndefined();
    expect(result.action).toBe("defer");
    expect(result.reason).toBe("unsettled_reachable_phases");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// WIRING TESTS — buildTerminalDecisionEvidenceFromSession synthesisRequired
// Task #2445 Finding #1: synthesisRequired MUST be route-family derived,
// not conflated with synthesisAttempted. These tests verify the builder
// populates the field correctly so the CPA precheck uses real evidence.
// ─────────────────────────────────────────────────────────────────────────────
import {
  buildTerminalDecisionEvidenceFromSession,
} from "../../server/lib/runtime/terminal-outcome/canonical-publication-decision";

describe("buildTerminalDecisionEvidenceFromSession — synthesisRequired wiring", () => {
  it("synthesisRequired=true when session.routeFamily is set", () => {
    const session = { id: 1, routeFamily: "strategic_decision", adaptiveIntelligence: {} };
    const evidence = buildTerminalDecisionEvidenceFromSession(session);
    expect(evidence.synthesisRequired).toBe(true);
  });

  it("synthesisRequired=true when ai.lockedRouteFamily is set (no session.routeFamily)", () => {
    const session = {
      id: 2,
      adaptiveIntelligence: { lockedRouteFamily: "personal_decision" },
    };
    const evidence = buildTerminalDecisionEvidenceFromSession(session);
    expect(evidence.synthesisRequired).toBe(true);
  });

  it("synthesisRequired=true when synthesisAttempted=true even if no routeFamily", () => {
    const session = {
      id: 3,
      adaptiveIntelligence: { synthesisAttempted: true },
    };
    const evidence = buildTerminalDecisionEvidenceFromSession(session);
    expect(evidence.synthesisRequired).toBe(true);
  });

  it("synthesisRequired=false when no routeFamily and no synthesisAttempted", () => {
    const session = { id: 4, adaptiveIntelligence: {} };
    const evidence = buildTerminalDecisionEvidenceFromSession(session);
    expect(evidence.synthesisRequired).toBe(false);
  });

  it("synthesisAttempted stamp is authoritative and independent of synthesisRequired", () => {
    // synthesisRequired=false (no route family) but synthesisAttempted=false too:
    // the evaluator should see both correctly and not conflate them.
    const session = { id: 5, adaptiveIntelligence: { synthesisAttempted: false } };
    const evidence = buildTerminalDecisionEvidenceFromSession(session);
    expect(evidence.synthesisRequired).toBe(false);
    expect(evidence.synthesisAttempted).toBe(false);
  });
});
