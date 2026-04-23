/**
 * Task #1006 — End-to-end advisory-recovery wiring through `finalizeSession`.
 *
 * Task #1001 unit-tested the contracts in isolation:
 *   - `decidePublicationState` returns `ADVISORY_AMBIGUITY_ROUTED` for non-R6
 *     referee blockers on decision-shaped prompts, and
 *     `ADVISORY_R6_FIELD_PROJECTION_GAP` for R6-only blockers.
 *   - `recoverDecisionUnderUncertainty` + `buildDecisionRecoveryLog` produce a
 *     parity-locked telemetry shape on both phase-gate and resolver call sites.
 *   - `buildAdvisoryArtifact` wraps the recovered AdvisoryArtifact into a
 *     canonical `ArtifactDocument` with all five sections.
 *
 * Task #995 wired those contracts into the runtime at the phase-gate path
 * (phase-controller.ts:658-749). What was missing was true end-to-end coverage
 * that drives a real session through `finalizeSession` and asserts the
 * persisted database state matches the unit contracts on EACH entry path.
 *
 * COVERAGE
 *   (1) Non-R6 advisory escape via PHASE-GATE path
 *       Decision-shaped prompt + zero phase_passed audits → phase-gate fires →
 *       advisory recovery delivers via the shared helper.
 *
 *   (2) R6-only blocker via CROSS-PHASE REFEREE GATE-FAIL path
 *       Decision-shaped prompt + planted R6-only referee outcome → cross-phase
 *       referee withholds → publication engine routes to advisory →
 *       gate-fail branch flows through the same shared advisory-recovery
 *       helper as phase-gate.
 *
 *   (3) Non-R6 (R5 advisory escape) blocker via CROSS-PHASE REFEREE GATE-FAIL path
 *       Same as (2) but with a non-R6 referee blocker so the publication
 *       engine returns `ADVISORY_AMBIGUITY_ROUTED`.
 *
 * Each case asserts the same four-part contract so any future refactor that
 * desyncs the two entry paths (phase-gate vs gate-fail) is caught immediately:
 *   (a) finalPublicAnswerSource === "advisory_recovery"
 *   (b) adaptiveIntelligence.decisionRecoveryLog persisted with
 *       recovery_result === "advisory"
 *   (c) sessions.artifactDocument written via updateSessionArtifactDocument
 *       with all 5 canonical sections (validateArtifact passes)
 *   (d) sessions.publicationState === "advisory" with the case-appropriate
 *       publicationReasonCode (`ADVISORY_AMBIGUITY_ROUTED` for non-R6,
 *       `ADVISORY_R6_FIELD_PROJECTION_GAP` for R6-only).
 *
 * NOTES (drift this test surfaced and the same change fixed)
 * ----------------------------------------------------------
 *  - `phase-controller.ts` was emitting the SHORT rule id ("R6") into
 *    `publicationDecisionRefereeBlockers` from
 *    `refereeOutcome.action.blockingVerdicts.map(v => v.ruleId)`, while both
 *    the gate-fail R6-only check and `decidePublicationState`'s R6 predicate
 *    compare against the LONG canonical id
 *    (`R6_CERTIFICATE_PRECONDITION_VIOLATION`). The mismatch silently demoted
 *    every R6-only advisory escape to WITHHELD with
 *    `WITHHELD_CROSS_PHASE_CONTRADICTION` — exactly the drift the unit
 *    contracts (Task #1001) said could not happen. Fixed by sourcing long
 *    ids from `refereeOutcome.firings`.
 *  - The gate-fail advisory branch was rendering through
 *    `renderAdvisoryPayload(synthesizedOutput)` and labeling source
 *    `cross_phase_referee_held_output`, with no `decisionRecoveryLog` and no
 *    canonical `ArtifactDocument` write. The phase-gate branch already used
 *    the shared `recoverDecisionUnderUncertainty` + `buildAdvisoryArtifact`
 *    helpers. Brought to parity in the same change so the user-visible
 *    artifact, telemetry, and source label are identical regardless of
 *    which gate first detected the gap.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";
import { finalizeSession } from "../../server/lib/runtime/phase-controller";
import {
  CROSS_PHASE_CONTRADICTION_WITHHOLD,
} from "../../server/lib/runtime/cross-phase-contradiction-referee";
import { validateArtifact } from "../../shared/artifact-contract";

const DECISION_SHAPED_PROMPT =
  "Should I sign the 3-year lease at $2,400/mo with an 8% annual escalator, or walk away from the deal?";

const SUBSTANTIVE_SYNTH =
  "BOTTOM LINE: Sign the lease only with a year-3 cap rider, otherwise walk. " +
  "WHAT MATTERS MOST: the rent escalator pushes year-3 monthly past the user's " +
  "stated $2,500 ceiling, which is the dominant constraint of this decision. " +
  "WHERE THIS GETS UNSTABLE: if the landlord refuses the rider, the deal " +
  "violates the cap and must be rejected outright. " +
  "WHEN THE ANSWER CHANGES: a written rider capping year-3 rent at $2,500 " +
  "or a successful re-negotiation of the escalator schedule.";

const MIN_CERT_FIELDS = {
  decision: "Sign the lease with a year-3 cap rider, otherwise walk.",
  why: "Year-3 escalator otherwise exceeds the stated $2,500 monthly ceiling.",
  next_action: "Request a written rider capping year-3 rent at $2,500.",
};

describe("Task #1006 — finalizeSession advisory recovery (E2E)", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task1006 Advisory Recovery E2E Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  it("(1) phase-gate path: decision-shaped prompt with zero phase_passed audits → advisory_recovery wired end-to-end", async () => {
    // Set up a session whose phaseRoute requires three phases but has zero
    // phase_passed audit logs — phase completion ratio = 0/3 < 0.70 → the
    // phase gate fires FAILED_PHASE_GATE, which triggers the Task #995
    // advisory-recovery branch (phase-controller.ts:588-749).
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1", "phase_2", "phase_3"]);
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
    });

    // Drive finalization end-to-end.
    await finalizeSession(sessionId, DECISION_SHAPED_PROMPT);

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();
    const ai = (after!.adaptiveIntelligence as Record<string, unknown>) || {};

    // (a) finalPublicAnswerSource is the canonical advisory_recovery source.
    expect(ai.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(ai.deliveryState).toBe("delivered");
    expect(ai.terminalClass).toBeNull();
    expect(ai.isHardWithheld).toBe(false);

    // (b) decisionRecoveryLog persisted with the shared-helper shape.
    const log = ai.decisionRecoveryLog as Record<string, unknown> | undefined;
    expect(log).toBeDefined();
    expect(log!.recovery_attempted).toBe(true);
    expect(log!.recovery_result).toBe("advisory");
    expect(log!.decision_shape_detected).toBe(true);
    expect(log!.decision_shape_kind).not.toBeNull();
    expect(log!.confidence_level).toBe("LOW");
    expect(log!.withhold_reason_code).toBeNull();

    // (d) Publication-state columns reflect the dedicated Task #999 reason
    // code for ambiguity-routed advisory escapes.
    expect(after!.publicationState).toBe("advisory");
    expect(after!.publicationReasonCode).toBe("ADVISORY_AMBIGUITY_ROUTED");
    expect(after!.synthValidationState).toBe("field_projection_gap");

    // (c) Canonical ArtifactDocument written via updateSessionArtifactDocument
    // with all five sections present and validateArtifact passing cleanly.
    const doc = after!.artifactDocument as Record<string, unknown> | null;
    expect(doc).toBeDefined();
    expect(doc).not.toBeNull();
    expect(doc!.state).toBe("advisory");
    expect(doc!.executiveVerdict).toBeDefined();
    expect(doc!.confidenceAndTrust).toBeDefined();
    expect(doc!.coreAnswer).toBeDefined();
    expect(doc!.decisionGuidance).toBeDefined();
    expect(doc!.supportingProof).toBeDefined();
    const v = validateArtifact(doc as unknown as Parameters<typeof validateArtifact>[0]);
    expect(v.forceWithhold).toBe(false);
  });

  it("(2) gate-fail R6-only path: planted R6 referee outcome → ADVISORY_R6_FIELD_PROJECTION_GAP, full advisory_recovery wiring", async () => {
    // Set up a session that PASSES the phase gate (1/1 phase_passed) so the
    // runtime walks through to the delivery gate. Plant a substantive
    // synthesizedOutput, the three core certificate fields the publication-
    // state engine treats as the minimum advisory threshold, and a
    // crossPhaseRefereeOutcome whose sole blocking rule is R6 — exactly the
    // shape the gate-fail R6 branch (phase-controller.ts:3142-3324) routes
    // through `decidePublicationState`.
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1"]);
    await storage.createAuditLog({
      sessionId,
      action: "phase_passed",
      details: { phaseId: "phase_1" },
    });
    await storage.updateSessionSynthesizedOutput(sessionId, SUBSTANTIVE_SYNTH);
    await storage.updateSessionStandardOutput(sessionId, SUBSTANTIVE_SYNTH);
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      // Plant the referee outcome the delivery gate consumes. The runtime
      // re-runs the referee from the session snapshot before the gate, so
      // we seed a snapshot whose ONLY fired rule is R6.
      //
      // phase-controller.ts:2912-2971 re-projects `certificateRequiredFields`
      // from `decisionState` via `projectCertificateRequiredFields` and
      // makes the projection authoritative (per-key delete at 2942-2946).
      // To leave the three CORE fields populated (so `hasCoreDecisionFields`
      // returns true) while leaving the three SECONDARY fields empty (so
      // R6's per-field validator fires on exactly those three), we populate
      // the source DecisionState fields the projector reads:
      //   decision     ← finalDecision
      //   why          ← dominantConstraint
      //   next_action  ← execution.doThisNow
      // and deliberately leave primaryRisk / stability.reversalThreshold /
      // stability.confidenceScore blank so R6 trips on those exact three.
      decisionState: {
        sessionId,
        finalDecision: MIN_CERT_FIELDS.decision,
        dominantConstraint: MIN_CERT_FIELDS.why,
        execution: { doThisNow: MIN_CERT_FIELDS.next_action },
        primaryRisk: "",
        stability: { reversalThreshold: "", confidenceScore: null },
        pressure: { criticalFailureMode: "", breakpoint: "" },
      },
      terminalState: "VALID_DECISION",
      decisionValidation: {
        allPassed: false,
        results: {
          requiredFieldsHard: { valid: false, errorCount: 3, warningCount: 0 },
          stateCompleteness: { valid: true, errorCount: 0, warningCount: 0 },
        },
      },
      finalConfidence: 0.78,
      crossPhaseRefereeOutcome: {
        actionKind: "withhold",
        rawActionKind: "withhold",
        skipCode: CROSS_PHASE_CONTRADICTION_WITHHOLD,
        blockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
        snapshotHash: "task1006-r6-only",
        evaluatedAt: Date.now(),
        dispositiveRule: "R6_CERTIFICATE_PRECONDITION_VIOLATION",
      },
    });

    await finalizeSession(sessionId, DECISION_SHAPED_PROMPT);

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();

    // (d) Publication-state columns: R6-only blocker → dedicated R6 reason.
    expect(after!.publicationState).toBe("advisory");
    expect(after!.publicationReasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(after!.synthValidationState).toBe("field_projection_gap");

    // The AI envelope mirror reflects the same authoritative codes.
    const ai = (after!.adaptiveIntelligence as Record<string, unknown>) || {};
    expect(ai.publicationState).toBe("advisory");
    expect(ai.publicationReasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(ai.deliveryState).toBe("delivered_advisory");

    // (a) Same canonical advisory_recovery source as the phase-gate path.
    expect(ai.finalPublicAnswerSource).toBe("advisory_recovery");

    // (b) decisionRecoveryLog persisted with the shared-helper shape.
    const log = ai.decisionRecoveryLog as Record<string, unknown> | undefined;
    expect(log).toBeDefined();
    expect(log!.recovery_attempted).toBe(true);
    expect(log!.recovery_result).toBe("advisory");
    expect(log!.decision_shape_detected).toBe(true);
    expect(log!.confidence_level).toBe("LOW");

    // (c) Canonical 5-section ArtifactDocument written via updateSessionArtifactDocument.
    const doc = after!.artifactDocument as Record<string, unknown> | null;
    expect(doc).not.toBeNull();
    expect(doc!.state).toBe("advisory");
    expect(doc!.executiveVerdict).toBeDefined();
    expect(doc!.confidenceAndTrust).toBeDefined();
    expect(doc!.coreAnswer).toBeDefined();
    expect(doc!.decisionGuidance).toBeDefined();
    expect(doc!.supportingProof).toBeDefined();
    const v = validateArtifact(doc as unknown as Parameters<typeof validateArtifact>[0]);
    expect(v.forceWithhold).toBe(false);
  });

  it("(3) gate-fail non-R6 path: planted R5 cross-phase referee blocker → ADVISORY_AMBIGUITY_ROUTED, full advisory_recovery wiring", async () => {
    // Mirror of test (2) but with a non-R6 blocking referee outcome (R5
    // confidence-floor failure). The publication engine recognizes the
    // non-R6 cross-phase blocker on a decision-shaped prompt and routes
    // through the Task #995 advisory escape, returning
    // ADVISORY_AMBIGUITY_ROUTED. The gate-fail branch then flows through
    // the same shared `recoverDecisionUnderUncertainty` /
    // `buildAdvisoryArtifact` helpers as the phase-gate path so all four
    // contract fields land identically regardless of which gate detected
    // the gap. R5's evaluator fires when finalConfidence < 0.5 (the floor).
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1"]);
    await storage.createAuditLog({
      sessionId,
      action: "phase_passed",
      details: { phaseId: "phase_1" },
    });
    await storage.updateSessionSynthesizedOutput(sessionId, SUBSTANTIVE_SYNTH);
    await storage.updateSessionStandardOutput(sessionId, SUBSTANTIVE_SYNTH);
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      // Same DecisionState shape as test (2) so the certificate projection
      // populates the three core fields and `hasCoreDecisionFields`
      // returns true. Cert fields here are NOT what trips the gate — R5
      // is.
      decisionState: {
        sessionId,
        finalDecision: MIN_CERT_FIELDS.decision,
        dominantConstraint: MIN_CERT_FIELDS.why,
        execution: { doThisNow: MIN_CERT_FIELDS.next_action },
        primaryRisk: "exists",
        stability: { reversalThreshold: "exists", confidenceScore: 0.42 },
        pressure: { criticalFailureMode: "exists", breakpoint: "exists" },
      },
      terminalState: "VALID_DECISION",
      decisionValidation: {
        allPassed: true,
        results: {
          requiredFieldsHard: { valid: true, errorCount: 0, warningCount: 0 },
          stateCompleteness: { valid: true, errorCount: 0, warningCount: 0 },
        },
      },
      // R5 trips when finalConfidence is below the 0.5 floor.
      finalConfidence: 0.42,
      crossPhaseRefereeOutcome: {
        actionKind: "withhold",
        rawActionKind: "withhold",
        skipCode: CROSS_PHASE_CONTRADICTION_WITHHOLD,
        blockingRules: ["R5_CONFIDENCE_FLOOR_VIOLATION"],
        snapshotHash: "task1006-non-r6",
        evaluatedAt: Date.now(),
        dispositiveRule: "R5_CONFIDENCE_FLOOR_VIOLATION",
      },
    });

    await finalizeSession(sessionId, DECISION_SHAPED_PROMPT);

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();

    // (d) Publication-state: non-R6 cross-phase blocker → ambiguity routed.
    expect(after!.publicationState).toBe("advisory");
    expect(after!.publicationReasonCode).toBe("ADVISORY_AMBIGUITY_ROUTED");
    expect(after!.synthValidationState).toBe("field_projection_gap");

    const ai = (after!.adaptiveIntelligence as Record<string, unknown>) || {};
    expect(ai.publicationState).toBe("advisory");
    expect(ai.publicationReasonCode).toBe("ADVISORY_AMBIGUITY_ROUTED");
    expect(ai.deliveryState).toBe("delivered_advisory");

    // (a) Same canonical advisory_recovery source as the other two paths.
    expect(ai.finalPublicAnswerSource).toBe("advisory_recovery");

    // (b) decisionRecoveryLog persisted with the shared-helper shape.
    const log = ai.decisionRecoveryLog as Record<string, unknown> | undefined;
    expect(log).toBeDefined();
    expect(log!.recovery_attempted).toBe(true);
    expect(log!.recovery_result).toBe("advisory");
    expect(log!.decision_shape_detected).toBe(true);
    expect(log!.confidence_level).toBe("LOW");

    // (c) Canonical 5-section ArtifactDocument.
    const doc = after!.artifactDocument as Record<string, unknown> | null;
    expect(doc).not.toBeNull();
    expect(doc!.state).toBe("advisory");
    expect(doc!.executiveVerdict).toBeDefined();
    expect(doc!.confidenceAndTrust).toBeDefined();
    expect(doc!.coreAnswer).toBeDefined();
    expect(doc!.decisionGuidance).toBeDefined();
    expect(doc!.supportingProof).toBeDefined();
    const v = validateArtifact(doc as unknown as Parameters<typeof validateArtifact>[0]);
    expect(v.forceWithhold).toBe(false);
  });
});
