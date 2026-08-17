import { describe, test, expect } from "vitest";
import {
  CROSS_PHASE_CONTRADICTION_WITHHOLD,
  RULE_EVALUATION_ORDER,
  RULE_SEVERITY,
  evaluateR1,
  evaluateR2,
  evaluateR3,
  evaluateR4,
  evaluateR5,
  evaluateR6,
  projectRecommendationViolation,
  renderHeldOutputMessage,
  buildHeldOutputMessage,
  runCrossPhaseReferee,
  summarizeForAdmin,
  buildSnapshotForTest,
  executeRepairCycle,
  type CrossPhaseSnapshot,
  type CrossPhaseEvaluationContext,
  type CrossPhaseEvaluationResult,
  type CrossPhaseRuleId,
} from "../../server/lib/runtime/cross-phase-contradiction-referee";
import { createInactiveMode } from "../../server/lib/runtime/inevitable-decision-mode";
import { assertCoherenceInvariant } from "../../shared/coherence-contract";
import { projectCertificateRequiredFields } from "../../server/lib/runtime/certificate-required-fields";
import { decidePublicationState } from "../../server/lib/runtime/publication-state";

const idmInactive = createInactiveMode();
const idmActive = { ...createInactiveMode(), active: true };

const baseSnapshot = (overrides: Partial<CrossPhaseEvaluationContext> = {}): CrossPhaseSnapshot =>
  buildSnapshotForTest({ idm: idmInactive, ...overrides });

// ═══════════════════════════════════════════════════════════════════════════
// Pure rule evaluators
// ═══════════════════════════════════════════════════════════════════════════
describe("Cross-Phase Contradiction Referee — pure rule evaluators", () => {
  test("R1 fires when a phase declares a tier different from authoritative", () => {
    const v = evaluateR1(baseSnapshot({
      phaseTierAssertions: [{ phaseId: "phase_4", text: "", declaredTier: "advisory" }],
    }));
    expect(v.fired).toBe(true);
    expect(v.affectedPhaseIds).toEqual(["phase_4"]);
    expect(v.severity).toBe("blocking");
  });

  test("R1 passes when all phase assertions agree with authoritative", () => {
    const v = evaluateR1(baseSnapshot({
      phaseTierAssertions: [{ phaseId: "phase_4", text: "", declaredTier: "decision" }],
    }));
    expect(v.fired).toBe(false);
  });

  // ── R2 — Lodge at West Oaks year-3 escalator (numeric_cap projection) ───
  test("R2 fires on numeric_cap projection — Lodge at West Oaks year-3 escalator case", () => {
    const v = evaluateR2(baseSnapshot({
      dominantConstraint: {
        kind: "numeric_cap",
        label: "monthly housing ceiling $2,000",
        numericCap: 2000,
        period: "monthly",
      },
      finalRecommendation: {
        label: "sign 3-year lease at $1,950/mo with 4% annual escalator",
        effectWindow: "multi_period",
        numericProjection: [
          { period: "year_1", value: 1950 },
          { period: "year_2", value: 2028 },
          { period: "year_3", value: 2109.12 },
        ],
      },
    }));
    expect(v.fired).toBe(true);
    expect(v.severity).toBe("blocking");
    expect(v.evidence.path).toBe("dominant_vs_recommendation");
    expect(v.reason).toMatch(/exceeding/);
  });

  test("R2 numeric_cap with all periods inside cap → no trip", () => {
    const v = evaluateR2(baseSnapshot({
      dominantConstraint: { kind: "numeric_cap", label: "cap", numericCap: 2000 },
      finalRecommendation: {
        label: "rec", effectWindow: "annual",
        numericProjection: [{ period: "year_1", value: 1900 }, { period: "year_2", value: 1950 }],
      },
    }));
    expect(v.fired).toBe(false);
  });

  test("R2 forbidden_action contradicts recommendation", () => {
    const v = evaluateR2(baseSnapshot({
      dominantConstraint: { kind: "forbidden_action", label: "no escalator", forbiddenActionId: "sign_with_escalator" },
      finalRecommendation: { label: "sign with escalator", effectWindow: "immediate", actionId: "sign_with_escalator" },
    }));
    expect(v.fired).toBe(true);
    expect(v.evidence.path).toBe("dominant_vs_recommendation");
  });

  test("R2 required_action not taken trips", () => {
    const v = evaluateR2(baseSnapshot({
      dominantConstraint: { kind: "required_action", label: "must escrow", requiredActionId: "open_escrow" },
      finalRecommendation: { label: "skip escrow", effectWindow: "immediate", actionId: "skip_escrow" },
    }));
    expect(v.fired).toBe(true);
  });

  test("R2 falls back to ranking inversion when no dominant constraint normalized", () => {
    const v = evaluateR2(baseSnapshot({
      constraintRankings: [
        { phaseId: "phase_4", rankedConstraintIds: ["a", "b"] },
        { phaseId: "phase_8", rankedConstraintIds: ["b", "a"] },
      ],
    }));
    expect(v.fired).toBe(true);
    expect(v.evidence.path).toBe("ranking_inversion");
  });

  test("R2 passes when rankings are consistent and no normalized inputs", () => {
    const v = evaluateR2(baseSnapshot({
      constraintRankings: [
        { phaseId: "phase_4", rankedConstraintIds: ["a", "b", "c"] },
        { phaseId: "phase_8", rankedConstraintIds: ["a", "b", "c"] },
      ],
    }));
    expect(v.fired).toBe(false);
  });

  test("projectRecommendationViolation: bounded_range below floor", () => {
    const r = projectRecommendationViolation(
      { kind: "bounded_range", label: "salary band", numericFloor: 80, numericCap: 120 },
      { label: "offer 70k", effectWindow: "immediate", numericProjection: [{ period: "now", value: 70 }] },
    );
    expect(r).not.toBeNull();
    expect(r!.reason).toMatch(/outside bounded range/);
  });

  test("R3 fires when distinct tone registers appear across phases (repairable)", () => {
    const v = evaluateR3(baseSnapshot({
      toneSignals: [
        { phaseId: "phase_4", register: "advisory" },
        { phaseId: "phase_8", register: "directive" },
      ],
    }));
    expect(v.fired).toBe(true);
    expect(v.severity).toBe("repairable");
  });

  test("R3 input/output drift emits a real rerunnable phase ID (Task #835 §E.R3) — never pseudo IDs", () => {
    // Primary path: inputToneSignal != finalOutputToneSignal must produce
    // exactly one affected phase ID equal to the snapshot's
    // finalOutputTonePhaseId (a real phase from the protocol route).
    const v = evaluateR3(baseSnapshot({
      inputToneSignal: "casual",
      finalOutputToneSignal: "directive",
      finalOutputTonePhaseId: "phase_29_packaging",
    }));
    expect(v.fired).toBe(true);
    expect(v.severity).toBe("repairable");
    expect(v.affectedPhaseIds).toEqual(["phase_29_packaging"]);
    expect(v.affectedPhaseIds).not.toContain("__input__");
    expect(v.affectedPhaseIds).not.toContain("final_output");
  });

  test("R3 input/output drift with no resolvable target → empty affectedPhaseIds (escalates upstream)", () => {
    // When neither an explicit finalOutputTonePhaseId nor any executed phase
    // can be resolved, R3 still fires but emits no rerunnable target so the
    // action assembler escalates rather than referencing a pseudo ID.
    const v = evaluateR3(baseSnapshot({
      inputToneSignal: "casual",
      finalOutputToneSignal: "directive",
      finalOutputTonePhaseId: null,
    }));
    expect(v.fired).toBe(true);
    expect(v.affectedPhaseIds).toEqual([]);
  });

  test("R3 passes when registers stable", () => {
    const v = evaluateR3(baseSnapshot({
      toneSignals: [
        { phaseId: "phase_4", register: "advisory" },
        { phaseId: "phase_8", register: "advisory" },
      ],
    }));
    expect(v.fired).toBe(false);
  });

  // ── R4 — structural and semantic contamination ──────────────────────────
  test("R4 fires (structural) when an executed phase's family is outside allowed set", () => {
    const v = evaluateR4(baseSnapshot({
      allowedPhaseFamilies: new Set(["decision"]),
      executedPhases: [
        { phaseId: "phase_4", family: "decision", passed: true },
        { phaseId: "phase_29", family: "symbolic_interpretation", passed: true },
      ],
    }));
    expect(v.fired).toBe(true);
    expect(v.affectedPhaseIds).toContain("phase_29");
    expect(v.severity).toBe("repairable");
  });

  test("R4 fires (semantic) when phase output contains foreign-family markers above threshold", () => {
    const v = evaluateR4(baseSnapshot({
      allowedPhaseFamilies: new Set(["decision"]),
      executedPhases: [
        {
          phaseId: "phase_4",
          family: "decision",
          passed: true,
          outputText: "The motif is symbolic — the lighthouse represents hope and stands for resilience.",
        },
      ],
    }));
    expect(v.fired).toBe(true);
    const details = v.evidence as { semantic: Array<{ contaminatingFamily: string }> };
    expect(details.semantic[0].contaminatingFamily).toBe("symbolic_interpretation");
  });

  test("R4 passes when all phases stay within their assigned family", () => {
    const v = evaluateR4(baseSnapshot({
      executedPhases: [
        { phaseId: "phase_4", family: "decision", passed: true, outputText: "Final decision: yes." },
      ],
    }));
    expect(v.fired).toBe(false);
  });

  test("R5 fires (BLOCKING) when confidence is below floor and IDM is inactive", () => {
    const v = evaluateR5(baseSnapshot({ finalConfidence: 0.2, confidenceFloor: 0.5 }));
    expect(v.fired).toBe(true);
    expect(v.severity).toBe("blocking");
  });

  test("R5 fires as ADVISORY when IDM is active (IDM exemption)", () => {
    const v = evaluateR5(baseSnapshot({
      finalConfidence: 0.2,
      confidenceFloor: 0.5,
      idm: idmActive,
    }));
    expect(v.fired).toBe(true);
    expect(v.severity).toBe("advisory");
  });

  test("R5 picks up per-phase confidence violations", () => {
    const v = evaluateR5(baseSnapshot({
      perPhaseConfidence: { phase_4: 0.3 },
      perPhaseFloors: { phase_4: 0.5 },
    }));
    expect(v.fired).toBe(true);
    expect(v.affectedPhaseIds).toContain("phase_4");
  });

  // ── R6 — canonical certificate-precondition check ──────────────────────
  // R6 mirrors the certificate generator: it only fires when issuance is
  // actually applicable (decisionState present + terminalState=VALID_DECISION)
  // AND a canonical structural validator (requiredFieldsHard /
  // stateCompleteness / _blockingValidatorHardFail) reports valid=false.
  test("R6 is a no-op when certificate is NOT applicable (clean / non-decision session)", () => {
    const v = evaluateR6(baseSnapshot({
      certificateApplicable: false,
      decisionValidationResults: {
        requiredFieldsHard: { valid: false, errorCount: 3, warningCount: 0 },
      },
    }));
    expect(v.fired).toBe(false);
    expect(v.reason).toContain("not applicable");
  });

  test("R6 fires when applicable AND requiredFieldsHard validator fails", () => {
    const v = evaluateR6(baseSnapshot({
      certificateApplicable: true,
      decisionValidationResults: {
        requiredFieldsHard: { valid: false, errorCount: 2, warningCount: 0 },
        stateCompleteness: { valid: true, errorCount: 0, warningCount: 0 },
      },
    }));
    expect(v.fired).toBe(true);
    expect((v.evidence.failed as string[])).toContain("requiredFieldsHard");
  });

  test("R6 fires when applicable AND stateCompleteness validator fails", () => {
    const v = evaluateR6(baseSnapshot({
      certificateApplicable: true,
      decisionValidationResults: {
        requiredFieldsHard: { valid: true, errorCount: 0, warningCount: 0 },
        stateCompleteness: { valid: false, errorCount: 1, warningCount: 0 },
      },
    }));
    expect(v.fired).toBe(true);
    expect((v.evidence.failed as string[])).toContain("stateCompleteness");
  });

  test("R6 fires on pre-known failed precondition fast path (e.g. terminalState)", () => {
    const v = evaluateR6(baseSnapshot({
      certificateApplicable: true,
      decisionValidationResults: {},
      failedCertificatePreconditions: ["terminalState=ROUTE_INVALID"],
    }));
    expect(v.fired).toBe(true);
    expect((v.evidence.failed as string[])).toContain("terminalState=ROUTE_INVALID");
  });

  test("R6 passes when applicable AND all canonical structural validators are valid", () => {
    const v = evaluateR6(baseSnapshot({
      certificateApplicable: true,
      decisionValidationResults: {
        requiredFieldsHard: { valid: true, errorCount: 0, warningCount: 0 },
        stateCompleteness: { valid: true, errorCount: 0, warningCount: 0 },
      },
    }));
    expect(v.fired).toBe(false);
  });

  test("R6 ignores non-blocking validators (e.g. softQuality)", () => {
    const v = evaluateR6(baseSnapshot({
      certificateApplicable: true,
      decisionValidationResults: {
        softQuality: { valid: false, errorCount: 5, warningCount: 0 },
      },
    }));
    expect(v.fired).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Orchestrator + lifecycle
// ═══════════════════════════════════════════════════════════════════════════
describe("Cross-Phase Contradiction Referee — orchestrator", () => {
  test("required deterministic evaluation order", () => {
    expect(RULE_EVALUATION_ORDER).toEqual([
      "R6_CERTIFICATE_PRECONDITION_VIOLATION",
      "R1_TIER_ASSERTION_MISMATCH",
      "R2_CONSTRAINT_INVERSION",
      "R5_CONFIDENCE_FLOOR_VIOLATION",
      "R3_TONAL_REGISTER_DRIFT",
      "R4_PHASE_FAMILY_CONTAMINATION",
    ]);
  });

  test("clean session → action.kind === 'pass' and no firings", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot());
    expect(outcome.action.kind).toBe("pass");
    expect(outcome.firings).toHaveLength(0);
  });

  test("any blocking verdict → withhold + skip code + dispositive firing flagged", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      phaseTierAssertions: [{ phaseId: "phase_4", text: "", declaredTier: "advisory" }],
    }));
    expect(outcome.action.kind).toBe("withhold");
    if (outcome.action.kind === "withhold") {
      expect(outcome.action.skipCode).toBe(CROSS_PHASE_CONTRADICTION_WITHHOLD);
    }
    const dispositive = outcome.firings.find(f => f.dispositive);
    expect(dispositive).toBeDefined();
    expect(dispositive!.disposition).toBe("blocked");
    expect(dispositive!.skipCode).toBe(CROSS_PHASE_CONTRADICTION_WITHHOLD);
  });

  test("simultaneous R1 + R2: dispositive is the first by required order; rest superseded", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      phaseTierAssertions: [{ phaseId: "phase_4", text: "", declaredTier: "advisory" }],
      constraintRankings: [
        { phaseId: "phase_4", rankedConstraintIds: ["a", "b"] },
        { phaseId: "phase_8", rankedConstraintIds: ["b", "a"] },
      ],
    }));
    expect(outcome.action.kind).toBe("withhold");
    const dispositive = outcome.firings.find(f => f.dispositive);
    // R1 evaluated before R2 in required order — so R1 should be dispositive.
    expect(dispositive!.shortRuleId).toBe("R1");
    const superseded = outcome.firings.filter(f => f.disposition === "superseded");
    expect(superseded.map(f => f.shortRuleId)).toContain("R2");
  });

  test("simultaneous blocking + repairable: repairable is superseded (no pointless retry)", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      phaseTierAssertions: [{ phaseId: "phase_4", text: "", declaredTier: "advisory" }],
      toneSignals: [
        { phaseId: "phase_4", register: "advisory" },
        { phaseId: "phase_8", register: "directive" },
      ],
    }));
    expect(outcome.action.kind).toBe("withhold");
    const r3 = outcome.firings.find(f => f.shortRuleId === "R3");
    expect(r3!.disposition).toBe("superseded");
  });

  test("repairable-only firings → action.kind === 'rerun'", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      toneSignals: [
        { phaseId: "phase_4", register: "advisory" },
        { phaseId: "phase_8", register: "directive" },
      ],
    }));
    expect(outcome.action.kind).toBe("rerun");
    if (outcome.action.kind === "rerun") {
      expect(outcome.action.targetPhaseIds).toEqual(expect.arrayContaining(["phase_4", "phase_8"]));
    }
  });

  test("repairable + rerun limit reached on all targets → escalate; firings marked escalated", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      toneSignals: [
        { phaseId: "phase_4", register: "advisory" },
        { phaseId: "phase_8", register: "directive" },
      ],
      rerunAttemptsByPhase: { phase_4: 1, phase_8: 1 },
    }));
    expect(outcome.action.kind).toBe("escalate");
    for (const f of outcome.firings) {
      expect(f.disposition).toBe("escalated");
      expect(f.severity).toBe("blocking");
    }
  });

  test("R3 + R4 on shared phase → single rerun target", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      allowedPhaseFamilies: new Set(["decision"]),
      toneSignals: [
        { phaseId: "phase_4", register: "advisory" },
        { phaseId: "phase_4", register: "directive" },
      ],
      executedPhases: [
        {
          phaseId: "phase_4", family: "decision", passed: true,
          outputText: "The motif is symbolic and the lighthouse represents hope.",
        },
      ],
    }));
    expect(outcome.action.kind).toBe("rerun");
    if (outcome.action.kind === "rerun") {
      expect(outcome.action.targetPhaseIds).toEqual(["phase_4"]);
    }
  });

  test("R5 advisory under IDM does not block; firing disposition = ignored_by_exception", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      finalConfidence: 0.2,
      confidenceFloor: 0.5,
      idm: idmActive,
    }));
    expect(outcome.action.kind).toBe("pass");
    const r5 = outcome.firings.find(f => f.shortRuleId === "R5");
    expect(r5!.disposition).toBe("ignored_by_exception");
  });

  test("snapshotHash propagates onto firings and result", () => {
    const snap = baseSnapshot({
      phaseTierAssertions: [{ phaseId: "phase_4", text: "", declaredTier: "advisory" }],
    });
    const outcome = runCrossPhaseReferee(snap);
    expect(outcome.snapshotHash).toBe(snap.snapshotHash);
    for (const f of outcome.firings) expect(f.snapshotHash).toBe(snap.snapshotHash);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Held-output message (structured contract)
// ═══════════════════════════════════════════════════════════════════════════
describe("Cross-Phase Contradiction Referee — held-output message", () => {
  test("buildHeldOutputMessage returns structured HeldOutputMessage with all required fields", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      dominantConstraint: { kind: "numeric_cap", label: "cap $2,000/mo", numericCap: 2000 },
      finalRecommendation: { label: "rec", effectWindow: "annual", numericProjection: [{ period: "y3", value: 2200 }] },
    }));
    expect(outcome.action.kind).toBe("withhold");
    const msg = buildHeldOutputMessage(outcome);
    expect(msg.header).toBe("Held — recommendation not delivered");
    expect(msg.plainEnglishSummary.length).toBeGreaterThan(20);
    // The plain-English paragraph must NOT use rule IDs.
    expect(msg.plainEnglishSummary).not.toMatch(/R[1-6]_/);
    expect(msg.whatTrippedLine).toContain("R2_CONSTRAINT_INVERSION");
    expect(msg.evidenceBullets.length).toBeGreaterThan(0);
    expect(msg.nextSteps.length).toBeGreaterThanOrEqual(2);
    expect(msg.nextSteps.length).toBeLessThanOrEqual(3);
    expect(msg.footer).toContain(CROSS_PHASE_CONTRADICTION_WITHHOLD);
  });

  test("R2 next steps include grounded options (renegotiate / loosen / change timeframe / walk away)", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      dominantConstraint: { kind: "numeric_cap", label: "cap", numericCap: 2000 },
      finalRecommendation: { label: "rec", effectWindow: "annual", numericProjection: [{ period: "y3", value: 2200 }] },
    }));
    const msg = buildHeldOutputMessage(outcome);
    const joined = msg.nextSteps.join(" | ").toLowerCase();
    expect(joined).toMatch(/renegotiat|loosen|timeframe|walk away/);
  });

  test("legacy renderHeldOutputMessage embeds the skip code and rule id", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      certificateApplicable: true,
      decisionValidationResults: {
        requiredFieldsHard: { valid: false, errorCount: 4, warningCount: 0 },
      },
    }));
    expect(outcome.action.kind).toBe("withhold");
    const msg = renderHeldOutputMessage(outcome);
    expect(msg).toContain(CROSS_PHASE_CONTRADICTION_WITHHOLD);
    expect(msg).toContain("R6_CERTIFICATE_PRECONDITION_VIOLATION");
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Admin metrics rollup
// ═══════════════════════════════════════════════════════════════════════════
describe("Cross-Phase Contradiction Referee — admin metrics", () => {
  test("admin metrics capture per-rule disposition counts and dispositive rule", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      phaseTierAssertions: [{ phaseId: "phase_4", text: "", declaredTier: "advisory" }],
      toneSignals: [
        { phaseId: "phase_4", register: "advisory" },
        { phaseId: "phase_8", register: "directive" },
      ],
    }));
    const metrics = summarizeForAdmin(outcome);
    expect(metrics.actionKind).toBe("withhold");
    expect(metrics.dispositiveRule).toBe("R1_TIER_ASSERTION_MISMATCH");
    expect(metrics.skipCode).toBe(CROSS_PHASE_CONTRADICTION_WITHHOLD);
    expect(metrics.perRuleCounts.R1_TIER_ASSERTION_MISMATCH.blocked).toBe(1);
    expect(metrics.perRuleCounts.R3_TONAL_REGISTER_DRIFT.superseded).toBe(1);
    expect(metrics.totals.detected).toBeGreaterThanOrEqual(2);
  });

  test("admin metrics on clean session are zeros across all rules", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot());
    const metrics = summarizeForAdmin(outcome);
    expect(metrics.actionKind).toBe("pass");
    expect(metrics.totals.detected).toBe(0);
    for (const rid of Object.keys(RULE_SEVERITY) as CrossPhaseRuleId[]) {
      expect(metrics.perRuleCounts[rid].detected).toBe(0);
    }
  });

  test("admin metrics record ignored_by_exception under IDM", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      finalConfidence: 0.2,
      confidenceFloor: 0.5,
      idm: idmActive,
    }));
    const metrics = summarizeForAdmin(outcome);
    expect(metrics.perRuleCounts.R5_CONFIDENCE_FLOOR_VIOLATION.ignored_by_exception).toBe(1);
    expect(metrics.totals.ignored_by_exception).toBe(1);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Repair execution flow (lifecycle)
// ═══════════════════════════════════════════════════════════════════════════
describe("Cross-Phase Contradiction Referee — repair execution flow", () => {
  test("repaired: rerun callback invoked, post-repair snapshot clean → disposition = repaired", async () => {
    const initial: CrossPhaseEvaluationResult = runCrossPhaseReferee(baseSnapshot({
      toneSignals: [
        { phaseId: "phase_4", register: "advisory" },
        { phaseId: "phase_4", register: "directive" },
      ],
    }));
    expect(initial.action.kind).toBe("rerun");

    const reranIds: string[] = [];
    const cycle = await executeRepairCycle({
      sessionId: 1,
      result: initial,
      rerun: async ({ phaseId }) => { reranIds.push(phaseId); return { ok: true }; },
      reEvaluateOnFreshSnapshot: async () => runCrossPhaseReferee(baseSnapshot()),
    });

    expect(reranIds).toEqual(["phase_4"]);
    expect(cycle.postRepairResult.action.kind).toBe("pass");
    const r3 = initial.firings.find(f => f.shortRuleId === "R3");
    expect(r3!.repairAttempted).toBe(true);
    expect(r3!.postRepairResult).toBe("cleared");
    expect(r3!.disposition).toBe("repaired");
  });

  test("escalated: rerun runs but post-repair snapshot still trips → disposition = escalated, severity = blocking", async () => {
    const driftSnapshot = (rerunAttempts: Record<string, number> = {}) => baseSnapshot({
      toneSignals: [
        { phaseId: "phase_4", register: "advisory" },
        { phaseId: "phase_4", register: "directive" },
      ],
      rerunAttemptsByPhase: rerunAttempts,
    });
    const initial = runCrossPhaseReferee(driftSnapshot());
    expect(initial.action.kind).toBe("rerun");

    const cycle = await executeRepairCycle({
      sessionId: 1,
      result: initial,
      rerun: async () => ({ ok: true }),
      // Post-repair snapshot still has the same drift AND the rerun attempt
      // counter is now 1, so re-evaluation escalates.
      reEvaluateOnFreshSnapshot: async () => runCrossPhaseReferee(driftSnapshot({ phase_4: 1 })),
    });

    expect(cycle.postRepairResult.action.kind).toBe("escalate");
    const r3 = initial.firings.find(f => f.shortRuleId === "R3");
    expect(r3!.repairAttempted).toBe(true);
    expect(r3!.postRepairResult).toBe("still_tripped");
    expect(r3!.disposition).toBe("escalated");
    expect(r3!.severity).toBe("blocking");
  });

  test("rerun callback throws → recorded as rerunError but does not crash", async () => {
    const initial = runCrossPhaseReferee(baseSnapshot({
      toneSignals: [
        { phaseId: "phase_4", register: "advisory" },
        { phaseId: "phase_4", register: "directive" },
      ],
    }));
    const cycle = await executeRepairCycle({
      sessionId: 1,
      result: initial,
      rerun: async () => { throw new Error("boom"); },
      reEvaluateOnFreshSnapshot: async () => runCrossPhaseReferee(baseSnapshot()),
    });
    expect(cycle.rerunErrors[0]).toEqual({ phaseId: "phase_4", error: "boom" });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Backward-compat scenarios (preserve coverage from initial pass)
// ═══════════════════════════════════════════════════════════════════════════
// Task #1902 — R6 timing fix: repair-cycle + R6 re-evaluation scenarios.
// These tests verify the pure-function boundary:
//   - Fresh projection produces fields that pass R6 → blocker can be cleared.
//   - Genuinely incomplete fields still fail R6 → blocker stays.
//   - Non-repair session: R6 evaluation unchanged.
//   - assertCoherenceInvariant does not throw on certified+null+null.
// ═══════════════════════════════════════════════════════════════════════════

const SUBSTANTIVE_OUTPUT_1902 = "x".repeat(300);

const fullDecisionState1902 = {
  sessionId: 99,
  inputType: "decision",
  decisionMode: "binary",
  userInstructionFlags: {
    noOptions: false, noHedging: false, directOnly: false,
    shortAnswerPreferred: false, hiddenCognitionRequired: false,
  },
  finalDecision: "Walk away from the deal",
  rejectedAlternative: null,
  dominantConstraint: "Cap-rate floor must hold",
  dominantConstraintCanonical: null,
  activeConstraints: [],
  resolvedConstraints: [],
  primaryRisk: "Year-3 NOI declines below debt service",
  why: "Debt-service coverage falls under 1.10 by year 3",
  constraintSelection: null,
  baselineContrastLine: null,
  assumptionStatus: { assumptions: [] },
  stability: {
    confidenceScore: 80,
    stabilityVerdict: "stable" as const,
    volatilityLevel: "low",
    reversalThreshold: "If seller drops price 8%+",
    contradictionCount: 0,
  },
  pressure: {
    pressureVerdict: "resilient",
    resilienceScore: 0.7,
    criticalFailureMode: "Roof replacement before year 5",
    breakpoint: "Cap rate < 6.5%",
  },
  execution: {
    executionObjective: null,
    criticalActions: ["Send walk-away letter"],
    commitmentVerdict: "executable",
    executionReadinessScore: 0.9,
    doThisNow: "Send walk-away letter today",
    doThisNext: "Notify broker tomorrow",
    doNotDo: null,
    checkpoint: null,
  },
  monitoring: {
    decisionStatus: "valid",
    requiredAction: "continue",
    timeSensitivity: "high",
    systemState: "stable",
    liveSignals: [],
    alertConditions: [],
    nextCheckpoint: null,
  },
  authority: {
    decisionLocked: true, lockPhase: "phase_16", overrideTriggered: false,
    overrideReason: null, overrideSourcePhase: null,
  },
  metadata: {
    routeProfile: null, phasesExecuted: 16, phasesBlocked: 0, repairsApplied: [],
    hiddenCognitionStored: false, publicDeliveryGenerated: true,
  },
  overrideAuditTrail: [],
} as const;

describe("Task #1902 — R6 timing fix: repair-cycle re-evaluation", () => {
  it("(a) repair cycle path: fresh projection from complete post-repair decisionState passes R6 → publication eligible", () => {
    const freshFields = projectCertificateRequiredFields(fullDecisionState1902 as never);

    const snap = buildSnapshotForTest({
      certificateApplicable: true,
      certificateFields: freshFields as Record<string, unknown>,
      decisionValidationResults: {},
    });
    const r6 = evaluateR6(snap);
    expect(r6.fired).toBe(false);

    const decision = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT_1902,
      certificateFields: freshFields as Record<string, unknown>,
    });
    expect(decision.state).toBe("certified");
    expect(decision.reasonCode).toBe("CERTIFIED");
  });

  it("(b) repair cycle path: genuinely incomplete post-repair state → R6 still fires → blockers remain → session withheld", () => {
    // R6 fires AND core fields are truly empty → publication-state engine correctly
    // withholds (no minimum core fields means no advisory escape either).
    // The fix must NOT clear the blocker in this case.
    const incompleteState = {
      ...fullDecisionState1902,
      finalDecision: null,
      execution: { ...fullDecisionState1902.execution, doThisNow: null, doThisNext: null, criticalActions: [] },
    };
    const freshFields = projectCertificateRequiredFields(incompleteState as never);

    const snap = buildSnapshotForTest({
      certificateApplicable: true,
      certificateFields: freshFields as Record<string, unknown>,
      decisionValidationResults: {},
    });
    const r6 = evaluateR6(snap);
    expect(r6.fired).toBe(true);

    // When core fields are genuinely empty, the publication-state engine
    // correctly withholds (no minimum cert fields → no advisory escape).
    const decision = decidePublicationState({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT_1902,
      certificateFields: freshFields as Record<string, unknown>,
    });
    expect(decision.state).toBe("withheld");
    expect(decision.reasonCode).not.toBe("CERTIFIED");
  });

  it("(c) non-repair path: R6 evaluation on pre-existing clean fields is unchanged", () => {
    const snap = buildSnapshotForTest({
      certificateApplicable: true,
      certificateFields: {
        decision: "Proceed", primary_risk: "Risk A", why: "Because X",
        reversal_condition: "If Y", next_action: "Do Z", confidence: 0.8,
      },
      decisionValidationResults: {},
    });
    const r6 = evaluateR6(snap);
    expect(r6.fired).toBe(false);
  });

  it("(d) feature flag OFF: R6 blocker in publicationDecisionRefereeBlockers → advisory (not certified) — pre-fix baseline unchanged", () => {
    const freshFields = projectCertificateRequiredFields(fullDecisionState1902 as never);
    const decision = decidePublicationState({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT_1902,
      certificateFields: freshFields as Record<string, unknown>,
    });
    expect(decision.state).toBe("advisory");
    expect(decision.reasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
  });

  it("(e) assertCoherenceInvariant does not throw when certified+null+null (post-fix corrected state)", () => {
    expect(() => assertCoherenceInvariant({
      publicationState: "certified",
      advisoryReason: null,
      withholdReason: null,
    })).not.toThrow();
  });

  it("(e) assertCoherenceInvariant does not throw for advisory+structural_validation_only+null", () => {
    expect(() => assertCoherenceInvariant({
      publicationState: "advisory",
      advisoryReason: "structural_validation_only",
      withholdReason: null,
    })).not.toThrow();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("Cross-Phase Contradiction Referee — backward-compat scenarios", () => {
  test("clean session: no firings, no certificate withhold, action = pass", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot());
    expect(outcome.action.kind).toBe("pass");
    expect(summarizeForAdmin(outcome).skipCode).toBe(null);
  });

  test("certificate suppression triggered when R6 fires (no certificate artifact)", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      certificateApplicable: true,
      decisionValidationResults: {
        requiredFieldsHard: { valid: false, errorCount: 4, warningCount: 0 },
      },
    }));
    expect(outcome.action.kind).toBe("withhold");
    const metrics = summarizeForAdmin(outcome);
    expect(metrics.skipCode).toBe(CROSS_PHASE_CONTRADICTION_WITHHOLD);
  });

  test("clean / non-decision session is unaffected — R6 does not over-block", () => {
    const outcome = runCrossPhaseReferee(baseSnapshot({
      certificateApplicable: false,
      decisionValidationResults: {},
      certificateFields: {},
    }));
    expect(outcome.action.kind).toBe("pass");
    expect(outcome.firings.length).toBe(0);
  });

  test("RULE_SEVERITY taxonomy is intact", () => {
    expect(RULE_SEVERITY.R1_TIER_ASSERTION_MISMATCH).toBe("blocking");
    expect(RULE_SEVERITY.R2_CONSTRAINT_INVERSION).toBe("blocking");
    expect(RULE_SEVERITY.R3_TONAL_REGISTER_DRIFT).toBe("repairable");
    expect(RULE_SEVERITY.R4_PHASE_FAMILY_CONTAMINATION).toBe("repairable");
    expect(RULE_SEVERITY.R5_CONFIDENCE_FLOOR_VIOLATION).toBe("blocking");
    expect(RULE_SEVERITY.R6_CERTIFICATE_PRECONDITION_VIOLATION).toBe("blocking");
  });
});
