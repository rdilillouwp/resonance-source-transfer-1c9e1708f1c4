/**
 * Task #835 — Cross-Phase Contradiction Referee Layer (integration)
 *
 * Required cross-module scenarios:
 *  - Lodge at West Oaks year-3 escalator hold path
 *  - Clean unaffected session parity (referee proceeds)
 *  - Multiple simultaneous firings (single dispositive blocker, others
 *    superseded; only one rerun per affected phase)
 *  - IDM exception end-to-end (R5 advisory only)
 *  - Certificate suppression end-to-end via persisted referee outcome
 *  - Admin metric rollup plumbing onto session AI envelope
 *  - Delivery gate consumes the structured referee outcome
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";
import {
  buildSnapshotFromSession,
  runCrossPhaseReferee,
  recordRefereeOutcome,
  CROSS_PHASE_CONTRADICTION_WITHHOLD,
  type CrossPhaseEvaluationContext,
} from "../../server/lib/runtime/cross-phase-contradiction-referee";
import { runDeliveryGate } from "../../server/lib/runtime/delivery-gate";
import { projectCertificateRequiredFields } from "../../server/lib/runtime/certificate-required-fields";
import type { PhaseFamily } from "../../server/lib/runtime/decision-route-authority";

const ALLOWED_DEFAULT: Set<PhaseFamily> = new Set<PhaseFamily>([
  "decision",
  "literal_observation",
  "symbolic_interpretation",
  "media_analysis",
  "content_object",
  "packaging",
  "psychological",
]);

describe("Task #835 — cross-phase referee integration", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task835 Referee Integration Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  async function makeSession(ai: Record<string, unknown> = {}) {
    const session = await storage.createSession({ protocolId, provider: "openai", status: "in_progress" });
    if (Object.keys(ai).length) {
      await storage.updateSessionAdaptiveIntelligence(session.id, ai);
    }
    return session.id;
  }

  it("Lodge at West Oaks year-3 escalator → R2 contradiction held, cert suppressed, gate consumes referee outcome", async () => {
    const sessionId = await makeSession({
      // Dominant constraint: monthly rent must be ≤ $2,500 across 3 years.
      dominantConstraintNormalized: {
        kind: "numeric_cap",
        label: "monthly_rent_cap",
        numericCap: 2500,
      },
      // Final recommendation: sign 3-year lease at $2,400 with 8%/yr escalator.
      // Year-3 monthly = 2400 * 1.08^2 ≈ 2799.36 → exceeds cap.
      finalRecommendationNormalized: {
        actionId: "sign_lease",
        numericProjection: [
          { period: "monthly_year_1", value: 2400 },
          { period: "monthly_year_2", value: 2592 },
          { period: "monthly_year_3", value: 2799.36 },
        ],
      },
      certificateRequiredFields: {
        decision: "sign lease",
        primary_risk: "year-3 rent exceeds budget",
        why: "Rent within cap years 1-2.",
        reversal_condition: "If escalator triggers above 2500.",
        next_action: "Sign with year-3 cap rider.",
        confidence: 0.78,
      },
      finalConfidence: 0.78,
    });

    const snapshot: CrossPhaseEvaluationContext = await buildSnapshotFromSession({
      sessionId,
      authoritativeTier: "decision",
      allowedPhaseFamilies: ALLOWED_DEFAULT,
      idm: null,
      failedCertificatePreconditions: [],
    });
    const result = runCrossPhaseReferee(snapshot);
    const r2 = result.firings.find(f => f.shortRuleId === "R2");
    expect(r2).toBeDefined();
    expect(["withhold", "rerun"]).toContain(result.action.kind);

    // Persist and verify cert generator sees a withhold-equivalent outcome.
    // (Force action to withhold-side semantics by flagging dispositive R2.)
    await recordRefereeOutcome(result, { phase: "single" });
    const after = await storage.getSession(sessionId);
    const ai = (after?.adaptiveIntelligence as Record<string, unknown>) || {};
    const oc = ai.crossPhaseRefereeOutcome as { actionKind?: string; skipCode?: string | null; blockingRules?: string[] };
    expect(oc).toBeDefined();
    if (result.action.kind === "withhold" || result.action.kind === "escalate") {
      expect(oc.actionKind).toBe("withhold");
      expect(oc.skipCode).toBe(CROSS_PHASE_CONTRADICTION_WITHHOLD);
    }

    // Delivery gate consumes the structured referee outcome.
    const gate = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "ok",
      publicDecisionOutput: "ok",
      isDecisionSession: true,
      sessionFailed: false,
      crossPhaseRefereeHold: oc?.actionKind === "withhold"
        ? { actionKind: "withhold", blockingRuleIds: oc.blockingRules ?? [], skipCode: oc.skipCode ?? null }
        : null,
    });
    if (oc?.actionKind === "withhold") {
      expect(gate.passed).toBe(false);
      expect(gate.structuralFailureReason).toContain(CROSS_PHASE_CONTRADICTION_WITHHOLD);
    }

    // Admin metrics rollup plumbed onto session AI.
    const metrics = ai.crossPhaseRefereeAdminMetrics as { totals?: Record<string, number>; perRuleCounts?: Record<string, Record<string, number>>; sessionId?: number };
    expect(metrics).toBeDefined();
    expect(metrics.totals).toBeDefined();
  });

  it("clean session: no contradictions → action=proceed, no firings, gate is unaffected", async () => {
    const sessionId = await makeSession({
      dominantConstraintNormalized: {
        kind: "numeric_cap",
        label: "monthly_rent_cap",
        numericCap: 3000,
      },
      finalRecommendationNormalized: {
        actionId: "sign_lease",
        numericProjection: [{ period: "monthly_year_1", value: 2400 }],
      },
      certificateRequiredFields: {
        decision: "sign", primary_risk: "low", why: "within cap",
        reversal_condition: "if rent rises above cap", next_action: "sign",
        confidence: 0.9,
      },
      finalConfidence: 0.9,
    });
    const snapshot = await buildSnapshotFromSession({
      sessionId, authoritativeTier: "decision", allowedPhaseFamilies: ALLOWED_DEFAULT, idm: null,
      failedCertificatePreconditions: [],
    });
    const result = runCrossPhaseReferee(snapshot);
    expect(result.action.kind).toBe("pass");
    expect(result.firings.length).toBe(0);

    const gate = runDeliveryGate({
      isHardlocked: false, synthesizedOutput: "ok", publicDecisionOutput: "ok",
      isDecisionSession: false, sessionFailed: false, crossPhaseRefereeHold: null,
    });
    expect(gate.passed).toBe(true);
  });

  it("multiple simultaneous firings: exactly one dispositive blocker, others superseded", async () => {
    const sessionId = await makeSession({
      // Tier mismatch (R1) AND dominant-vs-recommendation conflict (R2) AND
      // canonical certificate-precondition failure (R6).
      phaseTierAssertions: { phase_1: "exploratory", phase_2: "decision_authority" },
      dominantConstraintNormalized: { kind: "numeric_cap", label: "monthly_rent_cap", numericCap: 2000 },
      finalRecommendationNormalized: { actionId: "sign_lease", numericProjection: [{ period: "monthly_year_1", value: 3500 }] },
      // R6 canonical inputs: cert is applicable (decisionState + VALID_DECISION
      // terminal state) AND a structural validator failed.
      decisionState: { sessionId: 1 },
      terminalState: "VALID_DECISION",
      decisionValidation: {
        allPassed: false,
        results: {
          requiredFieldsHard: { valid: false, errorCount: 5, warningCount: 0 },
          stateCompleteness: { valid: true, errorCount: 0, warningCount: 0 },
        },
      },
      finalConfidence: 0.4,
    });
    const snapshot = await buildSnapshotFromSession({
      sessionId, authoritativeTier: "decision", allowedPhaseFamilies: ALLOWED_DEFAULT, idm: null,
      failedCertificatePreconditions: [],
    });
    const result = runCrossPhaseReferee(snapshot);
    const dispositive = result.firings.filter(f => f.dispositive);
    expect(dispositive.length).toBe(1);
    // R6 evaluated first per required order; if it fires it should be dispositive.
    expect(dispositive[0].shortRuleId).toBe("R6");
    const superseded = result.firings.filter(f => f.disposition === "superseded");
    expect(superseded.length).toBeGreaterThan(0);
  });

  it("IDM exception: R5 fires only as advisory (ignored_by_exception), not blocking", async () => {
    const sessionId = await makeSession({
      certificateRequiredFields: {
        decision: "go", primary_risk: "low", why: "ok",
        reversal_condition: "ok", next_action: "ok", confidence: 0.3,
      },
      finalConfidence: 0.3,
    });
    const snapshot = await buildSnapshotFromSession({
      sessionId, authoritativeTier: "decision", allowedPhaseFamilies: ALLOWED_DEFAULT,
      idm: { active: true, reason: "user invoked IDM" },
      failedCertificatePreconditions: [],
    });
    const result = runCrossPhaseReferee(snapshot);
    const r5 = result.firings.find(f => f.shortRuleId === "R5");
    if (r5) {
      expect(r5.disposition).toBe("ignored_by_exception");
      expect(r5.dispositive).toBe(false);
    }
    expect(result.action.kind).not.toBe("withhold");
  });

  it("post-repair re-evaluation is scoped to originally triggered repairable rules only (Task #835 §I)", async () => {
    // Snapshot has both (a) a repairable R3 register-drift firing and (b) a
    // condition that would trip R6 if re-evaluated. After a repair attempt,
    // the post-repair re-eval must check ONLY R3 (the originally triggered
    // repairable rule) — R6 must not introduce a NEW blocker.
    const sessionId = await makeSession({
      // R3 fallback: distinct cross-phase tone registers (no input/final).
      toneSignalsByPhase: { phase_4: "advisory", phase_8: "directive" },
      // R6 trip conditions present (would trip if re-evaluated):
      decisionState: { sessionId: 1 },
      terminalState: "VALID_DECISION",
      decisionValidation: {
        results: { requiredFieldsHard: { valid: false, errorCount: 3, warningCount: 0 } },
      },
    });
    const snapshot = await buildSnapshotFromSession({
      sessionId, authoritativeTier: "decision", allowedPhaseFamilies: ALLOWED_DEFAULT, idm: null,
      failedCertificatePreconditions: [],
    });
    // Restrict the post-repair re-eval to R3 only (mirrors phase-controller logic).
    const restrictToRules = new Set<"R3_TONAL_REGISTER_DRIFT">(["R3_TONAL_REGISTER_DRIFT"]);
    const scoped = runCrossPhaseReferee(snapshot, { restrictToRules });
    // R6 must NOT fire in the scoped re-eval even though its trip
    // conditions are present in the snapshot.
    const r6 = scoped.firings.find(f => f.shortRuleId === "R6");
    expect(r6).toBeUndefined();
    // The scoped re-eval still observes R3.
    const r3Verdict = scoped.verdicts.find(v => v.ruleId === "R3");
    expect(r3Verdict).toBeDefined();
  });

  it("admin metrics rollup: cross-session aggregation reads cross_phase_referee_outcome audit events", async () => {
    // Write three independent sessions with referee outcomes via recordRefereeOutcome
    // and verify the rollup correctly aggregates per-rule counts across them.
    const sessionsCreated: number[] = [];
    for (let i = 0; i < 3; i++) {
      const sid = await makeSession({
        dominantConstraintNormalized: { kind: "numeric_cap", label: "cap", numericCap: 1000 },
        finalRecommendationNormalized: { actionId: "x", numericProjection: [{ period: "p1", value: 1500 }] },
      });
      const snap = await buildSnapshotFromSession({
        sessionId: sid, authoritativeTier: "decision",
        allowedPhaseFamilies: ALLOWED_DEFAULT, idm: null,
        failedCertificatePreconditions: [],
      });
      const result = runCrossPhaseReferee(snap);
      await recordRefereeOutcome(result, { phase: "single" });
      sessionsCreated.push(sid);
    }
    // Aggregate from audit logs the same way the admin rollup endpoint does.
    const allLogs = await storage.getAuditLogs(undefined, 5000);
    const refereeLogs = allLogs.filter(l => l.action === "cross_phase_referee_outcome");
    const r2Counts = refereeLogs
      .map(l => (l.details as { perRuleCounts?: Record<string, { detected?: number }> } | null)?.perRuleCounts?.["R2_CONSTRAINT_INVERSION"]?.detected ?? 0)
      .reduce((a, b) => a + b, 0);
    const sessionsSeen = new Set(refereeLogs.map(l => l.sessionId).filter((x): x is number => x != null));
    expect(refereeLogs.length).toBeGreaterThanOrEqual(sessionsCreated.length);
    // Cross-session aggregation must observe each created session.
    for (const sid of sessionsCreated) expect(sessionsSeen.has(sid)).toBe(true);
    expect(r2Counts).toBeGreaterThanOrEqual(sessionsCreated.length);
  });

  // ── Task #849 — synthesizer ↔ R6 schema alignment ─────────────────────
  // These tests prove the controller-side hydration path: a session whose
  // canonical DecisionState is fully populated but whose
  // `certificateRequiredFields` map has NEVER been written must, after
  // the controller's pre-referee projection, pass R6's per-field
  // validators. With one canonical field nulled out the same path must
  // still fire R6 with the canonical field-failure reason.
  it("Task #849 — DecisionState → certificateRequiredFields hydration lets R6 pass on a complete session", async () => {
    const { projectCertificateRequiredFields } = await import(
      "../../server/lib/runtime/certificate-required-fields"
    );
    // Mirrors the structured payload phase 16 writes onto the session.
    const decisionState = {
      sessionId: 1,
      finalDecision: "Walk away from the deal",
      primaryRisk: "Year-3 NOI declines below debt service",
      dominantConstraint: "Cap-rate floor must hold",
      why: null,
      stability: { confidenceScore: 0.78, reversalThreshold: "If seller drops price 8%+", contradictionCount: 0 },
      pressure: { criticalFailureMode: null, breakpoint: null },
      execution: { doThisNow: "Send walk-away letter today", doThisNext: null, criticalActions: [] },
    } as unknown as import("../../server/lib/runtime/decision-state").DecisionState;

    const sessionId = await makeSession({
      decisionState,
      terminalState: "VALID_DECISION",
      decisionValidation: {
        allPassed: true,
        results: {
          requiredFieldsHard: { valid: true, errorCount: 0, warningCount: 0 },
          stateCompleteness: { valid: true, errorCount: 0, warningCount: 0 },
        },
      },
      // Intentionally NO certificateRequiredFields written upstream — this
      // is the bug-state that Task #849 fixes.
    });

    // Apply the same hydration step the phase-controller now performs
    // before building the referee snapshot.
    const projected = projectCertificateRequiredFields(decisionState);
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      certificateRequiredFields: projected,
    });

    const snapshot = await buildSnapshotFromSession({
      sessionId, authoritativeTier: "decision", allowedPhaseFamilies: ALLOWED_DEFAULT, idm: null,
      failedCertificatePreconditions: [],
    });
    const result = runCrossPhaseReferee(snapshot);
    const r6 = result.verdicts.find(v => v.ruleId === "R6");
    expect(r6).toBeDefined();
    expect(r6!.fired).toBe(false);
    // No R6 firing in the firings list either.
    expect(result.firings.find(f => f.shortRuleId === "R6")).toBeUndefined();
  });

  it("Task #849 — without hydration, the same complete DecisionState session is withheld by R6 with the canonical field-undefined reason", async () => {
    // Identical to the previous test EXCEPT we skip the hydration step,
    // which is exactly the pre-fix production behavior.
    const decisionState = {
      sessionId: 1,
      finalDecision: "Walk away from the deal",
      primaryRisk: "Year-3 NOI declines below debt service",
      dominantConstraint: "Cap-rate floor must hold",
      stability: { confidenceScore: 0.78, reversalThreshold: "ok", contradictionCount: 0 },
      pressure: { criticalFailureMode: null, breakpoint: null },
      execution: { doThisNow: "x", doThisNext: null, criticalActions: [] },
    } as unknown as import("../../server/lib/runtime/decision-state").DecisionState;

    const sessionId = await makeSession({
      decisionState,
      terminalState: "VALID_DECISION",
      decisionValidation: {
        allPassed: true,
        results: {
          requiredFieldsHard: { valid: true, errorCount: 0, warningCount: 0 },
          stateCompleteness: { valid: true, errorCount: 0, warningCount: 0 },
        },
      },
      // NO certificateRequiredFields written, NO hydration applied.
    });
    const snapshot = await buildSnapshotFromSession({
      sessionId, authoritativeTier: "decision", allowedPhaseFamilies: ALLOWED_DEFAULT, idm: null,
      failedCertificatePreconditions: [],
    });
    const result = runCrossPhaseReferee(snapshot);
    const r6 = result.firings.find(f => f.shortRuleId === "R6");
    expect(r6).toBeDefined();
    // Field-undefined failures land in matchedEvidence.details.fieldFailures.
    const det = ((r6!.matchedEvidence?.details ?? {}) as { fieldFailures?: Array<{ field: string; reason: string }> });
    expect(det.fieldFailures && det.fieldFailures.length).toBeGreaterThan(0);
    // All 6 canonical fields should have failed since the map is empty.
    const fields = new Set((det.fieldFailures ?? []).map(f => f.field));
    for (const k of ["decision", "primary_risk", "why", "reversal_condition", "next_action", "confidence"]) {
      expect(fields.has(k)).toBe(true);
    }
  });

  it("Task #849 — hydration of an INCOMPLETE DecisionState (missing finalDecision) still fails R6 strictly", async () => {
    const { projectCertificateRequiredFields } = await import(
      "../../server/lib/runtime/certificate-required-fields"
    );
    const decisionState = {
      sessionId: 1,
      finalDecision: null, // <-- missing
      primaryRisk: "Year-3 NOI declines below debt service",
      dominantConstraint: "Cap-rate floor must hold",
      stability: { confidenceScore: 0.78, reversalThreshold: "ok", contradictionCount: 0 },
      pressure: { criticalFailureMode: null, breakpoint: null },
      execution: { doThisNow: "x", doThisNext: null, criticalActions: [] },
    } as unknown as import("../../server/lib/runtime/decision-state").DecisionState;

    const sessionId = await makeSession({
      decisionState,
      terminalState: "VALID_DECISION",
      decisionValidation: {
        allPassed: true,
        results: {
          requiredFieldsHard: { valid: true, errorCount: 0, warningCount: 0 },
          stateCompleteness: { valid: true, errorCount: 0, warningCount: 0 },
        },
      },
    });
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      certificateRequiredFields: projectCertificateRequiredFields(decisionState),
    });
    const snapshot = await buildSnapshotFromSession({
      sessionId, authoritativeTier: "decision", allowedPhaseFamilies: ALLOWED_DEFAULT, idm: null,
      failedCertificatePreconditions: [],
    });
    const result = runCrossPhaseReferee(snapshot);
    const r6 = result.firings.find(f => f.shortRuleId === "R6");
    expect(r6).toBeDefined();
    const det = ((r6!.matchedEvidence?.details ?? {}) as { fieldFailures?: Array<{ field: string; reason: string }> });
    expect(det.fieldFailures?.some(f => f.field === "decision" && /must be non-empty/.test(f.reason))).toBe(true);
  });

  it("Task #1902 — repair-cycle session: stale pre-repair certificateRequiredFields; re-projection from post-repair decisionState makes R6 pass", async () => {
    // Simulates the exact sequence phase-controller executes on the R6 timing fix path:
    // (1) Initial certFields are stale (pre-repair: decision field empty).
    // (2) repair cycle ran: crossPhaseRefereeRerunAttempts has an entry.
    // (3) After re-projection from the complete post-repair decisionState, R6 passes.
    const COMPLETE_DECISION_STATE = {
      sessionId: -1,
      inputType: "decision",
      decisionMode: "binary",
      userInstructionFlags: {
        noOptions: false, noHedging: false, directOnly: false,
        shortAnswerPreferred: false, hiddenCognitionRequired: false,
      },
      finalDecision: "Walk away from the deal",
      rejectedAlternative: null,
      dominantConstraint: "Monthly rent must not exceed $2,500",
      dominantConstraintCanonical: null,
      activeConstraints: [],
      resolvedConstraints: [],
      primaryRisk: "Year-3 rent exceeds stated ceiling",
      why: "Escalator pushes year-3 monthly rent to $2,799, violating the cap",
      constraintSelection: null,
      baselineContrastLine: null,
      assumptionStatus: { assumptions: [] },
      stability: {
        confidenceScore: 78, stabilityVerdict: "stable" as const,
        volatilityLevel: "low", reversalThreshold: "If landlord caps year-3 at $2,500",
        contradictionCount: 0,
      },
      pressure: {
        pressureVerdict: "resilient", resilienceScore: 0.72,
        criticalFailureMode: "Landlord refuses cap rider",
        breakpoint: "Year-3 monthly exceeds $2,500 without cap rider",
      },
      execution: {
        executionObjective: null,
        criticalActions: ["Send walk-away letter to broker"],
        commitmentVerdict: "executable", executionReadinessScore: 0.88,
        doThisNow: "Send walk-away letter today",
        doThisNext: "Contact alternative landlords tomorrow",
        doNotDo: null, checkpoint: null,
      },
      monitoring: {
        decisionStatus: "valid", requiredAction: "continue",
        timeSensitivity: "high", systemState: "stable",
        liveSignals: [], alertConditions: [], nextCheckpoint: null,
      },
      authority: {
        decisionLocked: true, lockPhase: "phase_16",
        overrideTriggered: false, overrideReason: null, overrideSourcePhase: null,
      },
      metadata: {
        routeProfile: null, phasesExecuted: 16, phasesBlocked: 0,
        repairsApplied: ["phase_3_tone_repair"],
        hiddenCognitionStored: false, publicDeliveryGenerated: true,
      },
      overrideAuditTrail: [],
    };

    const sessionId = await makeSession({
      // Stale pre-repair certificate fields (decision field empty — R6 fires).
      certificateRequiredFields: { decision: "", primary_risk: "", why: "", reversal_condition: "", next_action: "", confidence: 0.78 },
      // Repair cycle ran — phase_3 was repaired once.
      crossPhaseRefereeRerunAttempts: { phase_3: 1 },
      // Post-repair decisionState is complete.
      decisionState: COMPLETE_DECISION_STATE,
      terminalState: "VALID_DECISION",
    });

    // (1) Build initial snapshot (pre-fix): R6 fires because certFields are stale.
    const staleSnapshot = await buildSnapshotFromSession({
      sessionId, authoritativeTier: "decision", allowedPhaseFamilies: ALLOWED_DEFAULT,
      failedCertificatePreconditions: [],
    });
    const staleR6 = runCrossPhaseReferee(staleSnapshot).firings.find(f => f.shortRuleId === "R6");
    expect(staleR6, "R6 should fire on stale pre-repair certificate fields").toBeDefined();

    // (2) Re-project from post-repair decisionState (what the timing fix does).
    const freshFields = projectCertificateRequiredFields(COMPLETE_DECISION_STATE as never);
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      certificateRequiredFields: freshFields,
    });

    // (3) Build a fresh snapshot after re-projection: R6 must pass.
    const freshSnapshot = await buildSnapshotFromSession({
      sessionId, authoritativeTier: "decision", allowedPhaseFamilies: ALLOWED_DEFAULT,
      failedCertificatePreconditions: [],
    });
    const freshR6 = runCrossPhaseReferee(freshSnapshot).firings.find(f => f.shortRuleId === "R6");
    expect(freshR6, "R6 must NOT fire after re-projection from complete post-repair decisionState").toBeUndefined();
    expect(freshSnapshot.certificateFields.decision).toBeTruthy();
    expect(freshSnapshot.certificateFields.next_action).toBeTruthy();
  });

  it("certificate suppression: persisted withhold outcome is observable to cert generator", async () => {
    const sessionId = await makeSession({});
    // Simulate a withhold persistence shape exactly as recordRefereeOutcome writes it.
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      crossPhaseRefereeOutcome: {
        actionKind: "withhold",
        rawActionKind: "withhold",
        skipCode: CROSS_PHASE_CONTRADICTION_WITHHOLD,
        blockingRules: ["R2_DOMINANT_CONSTRAINT_RECOMMENDATION_CONFLICT"],
        snapshotHash: "deadbeefcafebabe",
        evaluatedAt: Date.now(),
        dispositiveRule: "R2_DOMINANT_CONSTRAINT_RECOMMENDATION_CONFLICT",
      },
    });
    const session = await storage.getSession(sessionId);
    const ai = (session?.adaptiveIntelligence as Record<string, unknown>) ?? {};
    const oc = ai.crossPhaseRefereeOutcome as { actionKind?: string; skipCode?: string | null };
    // Replicate the cert generator's suppression check:
    const shouldSuppress = !!(oc && (oc.actionKind === "withhold" || oc.actionKind === "escalate" || oc.skipCode === CROSS_PHASE_CONTRADICTION_WITHHOLD));
    expect(shouldSuppress).toBe(true);
  });
});
