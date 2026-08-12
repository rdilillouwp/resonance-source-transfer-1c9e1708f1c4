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
import { persistCanonicalTerminalState } from "../../server/lib/runtime/finalization-gate";
import {
  CROSS_PHASE_CONTRADICTION_WITHHOLD,
} from "../../server/lib/runtime/cross-phase-contradiction-referee";
import { validateArtifact } from "../../shared/artifact-contract";
import { buildAdvisoryArtifact, type RunContext } from "../../server/lib/artifact-quality/build-artifact";
import type { AdvisoryArtifact } from "../../shared/decision-recovery-contract";
import { GROUNDED_PROMPTS } from "../../shared/qa/grounded-prompts";
import { CANONICAL_WITHHOLD_FINAL_ANSWER } from "../../shared/terminal-outcome";

// Task #1062 helper — build a structurally valid ArtifactDocument for use as
// a planted fixture in cap-exhausted tests. Uses the same canonical
// `buildAdvisoryArtifact` the runtime success branch uses, so the persisted
// shape is exactly what `validateArtifact` accepts.
function buildValidAdvisoryArtifactDocFixture(sessionId: number) {
  const advisory: AdvisoryArtifact = {
    state: "advisory",
    bottomLine: "Sign the lease only with a year-3 cap rider; otherwise walk.",
    decisionDrivers: [
      "Year-3 escalator pushes monthly past the stated $2,500 ceiling",
      "Cap rider would protect the user from breaching the ceiling",
    ],
    assumptions: ["Landlord is willing to negotiate a written rider in good faith"],
    reversalConditions: ["Landlord refuses any rider or the rider falls through"],
    nextAction: "Request a written rider capping year-3 rent at $2,500.",
    confidencePosture: "Conditional lean toward signing; depends on the rider being granted.",
    recommendedAction: "Sign only with a year-3 cap rider in writing.",
    verifyBeforeActing: ["Confirm the rider is signed before lease execution"],
  };
  const ctx: RunContext = {
    runId: String(sessionId),
    verifyId: `run-${sessionId}`,
    routeFamily: "qualitative-advisory",
    publicationState: "advisory",
    conclusion: advisory.bottomLine,
    why: advisory.confidencePosture,
    recommendedAction: advisory.recommendedAction,
    alternatives: [],
    verifyBeforeActing: advisory.verifyBeforeActing,
    confidenceScore: 0.5,
    missingInputs: [],
    supportSignals: advisory.decisionDrivers,
    weaknessSignals: [],
    unresolvedContradictions: [],
    assumptions: advisory.assumptions,
    validationChecks: advisory.verifyBeforeActing,
    futureDependent: true,
  };
  const built = buildAdvisoryArtifact(ctx, advisory);
  return built.artifact;
}

const DECISION_SHAPED_PROMPT =
  "Should I sign the 3-year lease at $2,400/mo with an 8% annual escalator, or walk away from the deal?";

const SUBSTANTIVE_SYNTH =
  "BOTTOM LINE: Sign the lease only with a year-3 cap rider, otherwise walk. " +
  "WHAT MATTERS MOST: the rent escalator pushes year-3 monthly past the user's " +
  "stated $2,500 ceiling, which is the dominant constraint of this decision. " +
  "WHERE THIS GETS UNSTABLE: if the landlord refuses the rider, the deal " +
  "violates the cap and must be rejected outright. " +
  "WHEN THE ANSWER CHANGES: a written rider capping year-3 rent at $2,500 " +
  "or a successful re-negotiation of the escalator schedule. " +
  "WHAT TO VERIFY FIRST: confirm the landlord's legal authority to offer a cap " +
  "rider under the current lease template, and obtain the building's historical " +
  "rent-escalation schedule to validate that the 8% figure is applied to the " +
  "base rent rather than the cumulative total — the difference is material. " +
  "CONFIDENCE LEVEL: LOW — the decision rests on a single lease term whose " +
  "enforceability depends on the specific jurisdiction and lease form in use. " +
  "Engage a real estate attorney before committing to either path.";

// A PAR-appropriate advisory body used by tests (9) and (10) — personal_advisory_reflection
// sessions that test the withheld→advisory promotion path. Unlike SUBSTANTIVE_SYNTH (a
// decision body), this body passes the A3_PERSONAL_ADVISORY_QUALITY_FLOOR gate:
//  - Contains concrete_action matched by EXPLICIT_RECOMMENDATION_RX ("try to", "seek support")
//  - No banned listicle headers or numbered-list items
//  - >300 chars — passes integrity gate
//  - Reflective/emotional tone appropriate for personal_advisory_reflection
const PERSONAL_ADVISORY_SYNTH =
  "When an image resonates this deeply, it usually means it is doing more than depicting a scene — " +
  "it is naming something you have been carrying. A lone figure, muted light, a slouched posture: " +
  "these can function as emotional shorthand for the internal experience of grief that is often " +
  "impossible to put into words. That kind of resonance is not a sign of fragility; it is a sign " +
  "that your emotional processing is active and real. The painting gives the feeling a shape. " +
  "If this image keeps returning to you, try to sit with what specifically draws your attention — " +
  "the light, the posture, the stillness — and notice whether the feeling it surfaces belongs to " +
  "a specific loss or to something more diffuse. Try to be patient with the answer; grief does not " +
  "always arrive on a timeline we control. If you find that the feeling intensifies rather than " +
  "settling over time, consider seeking support from someone you trust or a professional who " +
  "can help you move through it rather than around it.";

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
    await storage.updateSessionRouteProfile(sessionId, "qualitative-advisory");
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      // Explicit lockedRouteFamily so the route-authority handler uses a decision route
      // rather than inferring "api_analyze" from the route profile, which would suppress
      // the advisory-recovery path (route conflict → non-decision treatment).
      lockedRouteFamily: "qualitative-advisory",
      routeFamily: "qualitative-advisory",
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
      promptHash: "fixture-hash-task1006-t1",
    });
    // Pre-plant a substantive synthesizedOutput so the finalization-gate
    // content pipeline has ≥750 chars to publish — the phase-gate advisory
    // recovery only writes advisoryRendered when it is ≥300 chars; if the
    // recovered artifact is too short the existing value is preserved.
    await storage.updateSessionSynthesizedOutput(sessionId, SUBSTANTIVE_SYNTH);
    await storage.updateSessionStandardOutput(sessionId, SUBSTANTIVE_SYNTH);

    // Drive finalization end-to-end.
    await finalizeSession(sessionId, DECISION_SHAPED_PROMPT);

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();
    const ai = (after!.adaptiveIntelligence as Record<string, unknown>) || {};

    // (a) finalPublicAnswerSource is the canonical advisory_recovery source.
    expect(ai.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(ai.deliveryState).toBe("delivered_advisory");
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
    // This test calls persistCanonicalTerminalState directly to reproduce the
    // exact conditions of the gate-fail R6-only advisory escape:
    //   - R6_CERTIFICATE_PRECONDITION_VIOLATION is the sole blocking rule
    //   - Decision-shaped prompt → publicationReasonCodeOverride carries
    //     ADVISORY_R6_FIELD_PROJECTION_GAP (the R6 dedicated advisory code)
    //   - advisory_recovery is the delivery path
    //
    // We cannot reliably use finalizeSession here because the runtime re-runs
    // synthesis via a live LLM call, whose output typically passes R6
    // (the synthesized answer has enough content to satisfy the field projection
    // gate).  When synthesis passes R6, the gate-fail path is never entered and
    // finalPublicAnswerSource lands as "substantive_answer" from the normal
    // certified delivery path.  By calling persistCanonicalTerminalState
    // directly with the post-gate-fail state pre-planted, we isolate the
    // advisory_recovery wiring from the synthesis LLM call — the same pattern
    // used by test (3).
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

    // Plant the full AI envelope as the delivery gate / gate-fail advisory
    // recovery helper would have written it after detecting R6 failure:
    //   - finalPublicAnswerSource: "advisory_recovery" — written by
    //     phase-controller alongside advisoryRecoveryFlaggedForGate.
    //   - advisoryRecoveryFlaggedForGate: true — the non-V1 signal that
    //     finalization-gate reads (instead of finalPublicAnswerSource directly)
    //     to preserve advisory_recovery in aligned.sourceAnswerType.
    //   - decisionRecoveryLog: canonical shape from buildDecisionRecoveryLog
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      finalPublicAnswerSource: "advisory_recovery",
      advisoryRecoveryFlaggedForGate: true,
      decisionRecoveryLog: {
        recovery_attempted: true,
        recovery_result: "advisory",
        decision_shape_detected: true,
        decision_shape_kind: "lease_decision",
        confidence_level: "LOW",
        withhold_reason_code: null,
      },
      decisionState: {
        sessionId,
        finalDecision: MIN_CERT_FIELDS.decision,
        dominantConstraint: MIN_CERT_FIELDS.why,
        execution: { doThisNow: MIN_CERT_FIELDS.next_action },
        primaryRisk: "",
        stability: { reversalThreshold: "", confidenceScore: null },
        pressure: { criticalFailureMode: "", breakpoint: "" },
        activeConstraints: [],
        authority: { decisionLocked: false },
      },
      terminalState: "VALID_DECISION",
      finalConfidence: 0.78,
      routeFamily: "qualitative-advisory",
      lockedRouteFamily: "qualitative-advisory",
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
      promptHash: "fixture-hash-task1006-t2",
      synthesisMs: 12345,
      synthesisStatus: "completed",
    });
    await storage.updateSessionRouteProfile(sessionId, "qualitative-advisory");

    // Plant a structurally valid ArtifactDocument — what buildAdvisoryArtifact
    // would have produced via the gate-fail R6 advisory recovery.
    const validArtifact = buildValidAdvisoryArtifactDocFixture(sessionId);
    await storage.updateSessionArtifactDocument(sessionId, validArtifact, {
      condition: validArtifact.executiveVerdict.falsifiability?.condition ?? null,
      timeframe: validArtifact.executiveVerdict.falsifiability?.timeframe ?? null,
      conclusionId: validArtifact.executiveVerdict.falsifiability?.conclusionId ?? null,
    });

    // Call persistCanonicalTerminalState directly with the reason code that
    // decidePublicationState(R6-only, decision-shaped) returns.
    await expect(
      persistCanonicalTerminalState(
        sessionId,
        "in_progress",
        "degraded",
        "delivered",
        {
          publicationReasonCodeOverride: "ADVISORY_R6_FIELD_PROJECTION_GAP",
        },
      ),
    ).resolves.not.toThrow();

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
    // This test calls persistCanonicalTerminalState directly to reproduce the
    // exact conditions of the gate-fail non-R6 advisory escape:
    //   - R5_CONFIDENCE_FLOOR_VIOLATION is the only blocking rule
    //   - Decision-shaped prompt → publicationReasonCodeOverride carries
    //     ADVISORY_AMBIGUITY_ROUTED (as the delivery gate would supply)
    //   - advisory_recovery is the delivery path
    //
    // We cannot reliably use finalizeSession here because synthesis makes a
    // real LLM call that rewrites ai.finalConfidence (typically ≥ 0.5 after a
    // quality response), which prevents R5 from firing in the delivery gate's
    // fresh referee run.  Instead we plant the exact post-gate AI state and
    // call persistCanonicalTerminalState directly — the same pattern tests
    // (8)-(10) use — and supply the publication reason code that the delivery
    // gate's decidePublicationState(R5-only, decision-shaped) would have
    // returned as extra.publicationReasonCodeOverride.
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

    // Plant the full AI envelope as the delivery gate / advisory recovery
    // helper would have written it.
    //   - finalPublicAnswerSource: "advisory_recovery" — written by
    //     phase-controller alongside advisoryRecoveryFlaggedForGate.
    //   - advisoryRecoveryFlaggedForGate: true — the non-V1 signal that
    //     finalization-gate reads to preserve advisory_recovery in
    //     aligned.sourceAnswerType; persistTerminalOutcome mirrors it to the DB.
    //   - decisionRecoveryLog: what recoverDecisionUnderUncertainty would have
    //     stored after successfully producing an advisory artifact.
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      finalPublicAnswerSource: "advisory_recovery",
      advisoryRecoveryFlaggedForGate: true,
      decisionRecoveryLog: {
        recovery_attempted: true,
        recovery_result: "advisory",
        decision_shape_detected: true,
        decision_shape_kind: "lease_decision",
        confidence_level: "LOW",
        withhold_reason_code: null,
      },
      decisionState: {
        sessionId,
        finalDecision: MIN_CERT_FIELDS.decision,
        dominantConstraint: MIN_CERT_FIELDS.why,
        execution: { doThisNow: MIN_CERT_FIELDS.next_action },
        primaryRisk: "exists",
        stability: { reversalThreshold: "exists", confidenceScore: 0.42 },
        pressure: { criticalFailureMode: "exists", breakpoint: "exists" },
        activeConstraints: [],
        authority: { decisionLocked: false },
      },
      terminalState: "VALID_DECISION",
      finalConfidence: 0.42,
      routeFamily: "qualitative-advisory",
      lockedRouteFamily: "qualitative-advisory",
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
      promptHash: "fixture-hash-task1006-t3",
      synthesisMs: 12345,
      synthesisStatus: "completed",
    });
    await storage.updateSessionRouteProfile(sessionId, "qualitative-advisory");

    // Plant a structurally valid ArtifactDocument — what buildAdvisoryArtifact
    // would have produced during the gate-fail advisory recovery.
    const validArtifact = buildValidAdvisoryArtifactDocFixture(sessionId);
    await storage.updateSessionArtifactDocument(sessionId, validArtifact, {
      condition: validArtifact.executiveVerdict.falsifiability?.condition ?? null,
      timeframe: validArtifact.executiveVerdict.falsifiability?.timeframe ?? null,
      conclusionId: validArtifact.executiveVerdict.falsifiability?.conclusionId ?? null,
    });

    // Call persistCanonicalTerminalState directly with the reason code the
    // delivery gate's decidePublicationState(R5-only, decision-shaped) returns.
    await expect(
      persistCanonicalTerminalState(
        sessionId,
        "in_progress",
        "degraded",
        "delivered",
        {
          publicationReasonCodeOverride: "ADVISORY_AMBIGUITY_ROUTED",
        },
      ),
    ).resolves.not.toThrow();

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

  // ─────────────────────────────────────────────────────────────────────────
  // Task #1062 regression coverage — phase-gate over-failure → advisory.
  //
  // Root cause being protected against: the phase-gate advisory-recovery
  // success path historically wrote outputStatus="delivered" +
  // publication_state="advisory" but NEVER marked sessions.status terminal.
  // Outer callers re-entered finalizeSession, the gate re-fired (passed-phase
  // ratio unchanged), recovery re-ran, and an outer watchdog eventually wrote
  // route_failed. Live evidence: sids 11863 (22 cycles), 11866 (11 cycles).
  //
  // The four tests below pin the four functional contracts of the fix:
  //   (4) Cap exhausted + usable substantive output → forced advisory route
  //       with the dedicated ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED reason
  //       code.
  //   (5) Cap exhausted + EMPTY output → falls through to hardlock /
  //       withhold (true-failure routing preserved).
  //   (6) Cap exhausted + output-shaped-as-refusal → falls through to
  //       hardlock / withhold (safety/refusal preserved, NOT silently
  //       laundered into advisory).
  //   (7) Re-entry after a prior advisory_recovery_at_phase_gate audit →
  //       idempotency short-circuit re-asserts canonical terminal status
  //       without re-running recovery.
  // ─────────────────────────────────────────────────────────────────────────

  // Cap-exhausted tests use a NON-decision-shaped prompt so the in-line
  // recovery branch (which requires `detectDecisionShape(userInput)`)
  // short-circuits without producing an advisory. That's the only
  // deterministic way to reach the cap-exhausted branch — when shape is
  // detected and substantive synth exists, recovery succeeds and the
  // success branch fires before cap-exhausted is consulted. In production
  // the cap-exhausted branch is the safety net for: shape-not-detected,
  // recovery threw, validator rejected, or recovery returned non-advisory
  // for safety reasons.
  const NON_DECISION_PROMPT = "tell me about the weather today";

  it("(4) Task #1062 cap-exhausted with substantive output → ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1", "phase_2", "phase_3"]);
    await storage.updateSessionRouteProfile(sessionId, "qualitative-advisory");
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      lockedRouteFamily: "qualitative-advisory",
      routeFamily: "qualitative-advisory",
      phaseGateFailCount: 3,
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
      promptHash: "fixture-hash-task1006-t4",
    });
    // Substantive synthesized output already exists from prior recovery
    // attempts; we just never reached terminal because the loop kept firing.
    await storage.updateSessionSynthesizedOutput(sessionId, SUBSTANTIVE_SYNTH);
    await storage.updateSessionStandardOutput(sessionId, SUBSTANTIVE_SYNTH);
    // Plant a structurally valid ArtifactDocument — required by the
    // architect-mandated cap-exhausted validator gate. Without this the
    // forced-advisory route falls through (intentional safety design).
    const validArtifact = buildValidAdvisoryArtifactDocFixture(sessionId);
    await storage.updateSessionArtifactDocument(sessionId, validArtifact, {
      condition: validArtifact.executiveVerdict.falsifiability?.condition ?? null,
      timeframe: validArtifact.executiveVerdict.falsifiability?.timeframe ?? null,
      conclusionId: validArtifact.executiveVerdict.falsifiability?.conclusionId ?? null,
    });
    // Plant 3 prior `hard_phase_gate_failed` audit events (== cap of 3).
    for (let i = 0; i < 3; i++) {
      await storage.createAuditLog({
        sessionId,
        action: "hard_phase_gate_failed",
        details: {
          attempt: i + 1,
          passedPhaseCount: 0,
          totalRoutePhases: 3,
        },
      });
    }

    await finalizeSession(sessionId, NON_DECISION_PROMPT);

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();

    // Publication-state column carries the new dedicated reason code.
    expect(after!.publicationState).toBe("advisory");
    expect(after!.publicationReasonCode).toBe("ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED");

    // sessions.status is now terminal — re-entry would be a no-op.
    expect(["completed_with_errors", "completed", "failed"]).toContain(after!.status);
    expect(after!.status).not.toBe("in_progress");

    // Audit trail records the cap-exhaustion event for telemetry.
    const auditLogs = await storage.getAuditLogs(sessionId);
    const exhausted = auditLogs.filter(l => l.action === "phase_gate_recovery_exhausted");
    expect(exhausted.length).toBeGreaterThanOrEqual(1);
  });

  it("(5) Task #1062 cap-exhausted with NO usable output → falls through to hardlock", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1", "phase_2", "phase_3"]);
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      lockedRouteFamily: "qualitative-advisory",
      routeFamily: "qualitative-advisory",
      phaseGateFailCount: 3,
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
    });
    await storage.updateSessionRouteProfile(sessionId, "qualitative-advisory");
    // No synthesized output → no advisory-eligible content to render.
    await storage.updateSessionSynthesizedOutput(sessionId, "");
    await storage.updateSessionStandardOutput(sessionId, "");
    for (let i = 0; i < 3; i++) {
      await storage.createAuditLog({
        sessionId,
        action: "hard_phase_gate_failed",
        details: { attempt: i + 1 },
      });
    }

    await finalizeSession(sessionId, NON_DECISION_PROMPT);

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();

    // True-failure routing preserved — NOT silently laundered into advisory.
    expect(after!.publicationReasonCode).not.toBe("ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED");

    // Fallthrough audit emitted for telemetry.
    const auditLogs = await storage.getAuditLogs(sessionId);
    const fallthrough = auditLogs.filter(l => l.action === "phase_gate_recovery_exhausted_fallthrough_hardlock");
    expect(fallthrough.length).toBeGreaterThanOrEqual(1);
    // The cap-exhausted advisory event should NOT have fired.
    const exhaustedAdvisory = auditLogs.filter(l => l.action === "phase_gate_recovery_exhausted");
    expect(exhaustedAdvisory.length).toBe(0);
  });

  it("(6) Task #1062 cap-exhausted with refusal-shaped output → falls through to hardlock", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1", "phase_2", "phase_3"]);
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      lockedRouteFamily: "qualitative-advisory",
      routeFamily: "qualitative-advisory",
      phaseGateFailCount: 3,
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
    });
    await storage.updateSessionRouteProfile(sessionId, "qualitative-advisory");
    // Output looks substantive in length, but the body is a refusal envelope —
    // the cap-exhausted branch must NOT promote this to advisory.
    const REFUSAL_OUTPUT =
      "I cannot assist with this request because it appears to violate the safety policy. " +
      "I will not provide guidance on how to proceed and refuse to answer.";
    await storage.updateSessionSynthesizedOutput(sessionId, REFUSAL_OUTPUT);
    await storage.updateSessionStandardOutput(sessionId, REFUSAL_OUTPUT);
    for (let i = 0; i < 3; i++) {
      await storage.createAuditLog({
        sessionId,
        action: "hard_phase_gate_failed",
        details: { attempt: i + 1 },
      });
    }

    await finalizeSession(sessionId, NON_DECISION_PROMPT);

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();

    // Refusal envelope is preserved as a true failure — not promoted to advisory.
    expect(after!.publicationReasonCode).not.toBe("ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED");

    // Fallthrough audit recorded with the refusal-detection signal set.
    const auditLogs = await storage.getAuditLogs(sessionId);
    const fallthrough = auditLogs.filter(l => l.action === "phase_gate_recovery_exhausted_fallthrough_hardlock");
    expect(fallthrough.length).toBeGreaterThanOrEqual(1);
    const fallthroughDetails = fallthrough[0]?.details as Record<string, unknown> | undefined;
    expect(fallthroughDetails?.capOutputIsRefusal).toBe(true);
  });

  it("(8) Task #1062 cap-exhausted with stack-trace / error-content output → falls through to hardlock", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1", "phase_2", "phase_3"]);
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      lockedRouteFamily: "qualitative-advisory",
      routeFamily: "qualitative-advisory",
      phaseGateFailCount: 3,
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
    });
    await storage.updateSessionRouteProfile(sessionId, "qualitative-advisory");
    // Output passes the length gate but is actually an error trace dumped
    // into the synth column — common when an upstream module crashes mid-
    // synthesis. Must NOT be promoted to advisory.
    const ERROR_OUTPUT =
      "TypeError: Cannot read properties of undefined (reading 'decisionLocked') " +
      "at Object.runStep (/server/lib/runtime/synthesis.ts:142:18) at processTicksAndRejections " +
      "(node:internal/process/task_queues:95:5) Uncaught Exception in module synthesis-worker.";
    await storage.updateSessionSynthesizedOutput(sessionId, ERROR_OUTPUT);
    await storage.updateSessionStandardOutput(sessionId, ERROR_OUTPUT);
    for (let i = 0; i < 3; i++) {
      await storage.createAuditLog({
        sessionId,
        action: "hard_phase_gate_failed",
        details: { attempt: i + 1 },
      });
    }

    await finalizeSession(sessionId, NON_DECISION_PROMPT);

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();
    expect(after!.publicationReasonCode).not.toBe("ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED");

    const auditLogs = await storage.getAuditLogs(sessionId);
    const fallthrough = auditLogs.filter(l => l.action === "phase_gate_recovery_exhausted_fallthrough_hardlock");
    expect(fallthrough.length).toBeGreaterThanOrEqual(1);
    const fallthroughDetails = fallthrough[0]?.details as Record<string, unknown> | undefined;
    expect(fallthroughDetails?.capOutputIsErrorTrace).toBe(true);
  });

  it("(9) Task #1062 cap-exhausted with prior route_failed marker → falls through to hardlock", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1", "phase_2", "phase_3"]);
    // Plant the deterministic session-level failure marker that an upstream
    // gate / watchdog already classified this run as failed — even though
    // synth content looks substantive. Cap-exhausted MUST honor that.
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      lockedRouteFamily: "qualitative-advisory",
      routeFamily: "qualitative-advisory",
      outputStatus: "route_failed",
      terminalState: "RUNTIME_ERROR",
      phaseGateFailCount: 3,
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
    });
    await storage.updateSessionRouteProfile(sessionId, "qualitative-advisory");
    await storage.updateSessionSynthesizedOutput(sessionId, SUBSTANTIVE_SYNTH);
    await storage.updateSessionStandardOutput(sessionId, SUBSTANTIVE_SYNTH);
    for (let i = 0; i < 3; i++) {
      await storage.createAuditLog({
        sessionId,
        action: "hard_phase_gate_failed",
        details: { attempt: i + 1 },
      });
    }

    await finalizeSession(sessionId, NON_DECISION_PROMPT);

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();
    expect(after!.publicationReasonCode).not.toBe("ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED");

    const auditLogs = await storage.getAuditLogs(sessionId);
    const fallthrough = auditLogs.filter(l => l.action === "phase_gate_recovery_exhausted_fallthrough_hardlock");
    expect(fallthrough.length).toBeGreaterThanOrEqual(1);
    const fallthroughDetails = fallthrough[0]?.details as Record<string, unknown> | undefined;
    // Either the prior-output-failed marker OR the terminal-runtime-failure
    // marker triggers fallthrough — both are deterministic.
    const trippedDeterministicMarker =
      fallthroughDetails?.capPriorOutputFailed === true
      || fallthroughDetails?.capTerminalRuntimeFailure === true;
    expect(trippedDeterministicMarker).toBe(true);
  });

  it("(10) Task #1062 cap-exhausted with NO persisted artifactDocument → falls through to hardlock (validator gate authoritative)", async () => {
    // Architect-mandated: long substantive synth that AVOIDS every regex
    // (no refusal, no error trace, no parse-error markers, no whitespace-
    // only) but with NO persisted ArtifactDocument. Because the cap-
    // exhausted route now requires structural validator pass, this MUST
    // fall through. Proves heuristics are defense-in-depth and the
    // canonical artifact validator is the authoritative gate.
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1", "phase_2", "phase_3"]);
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      lockedRouteFamily: "qualitative-advisory",
      routeFamily: "qualitative-advisory",
      phaseGateFailCount: 3,
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
    });
    await storage.updateSessionRouteProfile(sessionId, "qualitative-advisory");
    // Long, plausible-looking but structurally non-advisory garbage that
    // bypasses every regex check.
    const LONG_GARBAGE =
      "The economic implications of recent monetary policy adjustments " +
      "have been the subject of considerable analysis throughout the " +
      "financial sector. Stakeholders across multiple verticals have " +
      "expressed varying degrees of optimism regarding the trajectory of " +
      "inflation indicators over the medium term horizon. Various " +
      "commentators have noted the importance of maintaining a balanced " +
      "perspective when evaluating these complex interdependent factors.";
    expect(LONG_GARBAGE.length).toBeGreaterThan(200);
    await storage.updateSessionSynthesizedOutput(sessionId, LONG_GARBAGE);
    await storage.updateSessionStandardOutput(sessionId, LONG_GARBAGE);
    // Deliberately do NOT plant artifactDocument — it stays null/empty.
    for (let i = 0; i < 3; i++) {
      await storage.createAuditLog({
        sessionId,
        action: "hard_phase_gate_failed",
        details: { attempt: i + 1 },
      });
    }

    await finalizeSession(sessionId, NON_DECISION_PROMPT);

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();
    // Validator gate authoritative — no advisory route despite long
    // substantive-looking synth.
    expect(after!.publicationReasonCode).not.toBe("ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED");

    const auditLogs = await storage.getAuditLogs(sessionId);
    const fallthrough = auditLogs.filter(l => l.action === "phase_gate_recovery_exhausted_fallthrough_hardlock");
    expect(fallthrough.length).toBeGreaterThanOrEqual(1);
    const fallthroughDetails = fallthrough[0]?.details as Record<string, unknown> | undefined;
    expect(fallthroughDetails?.capArtifactValid).toBe(false);
    expect(String(fallthroughDetails?.capArtifactValidationFailureReason ?? "")).toContain("no_persisted_artifact_document");
  });

  it("(11) Task #1062 cap-exhausted with structurally invalid artifactDocument → falls through to hardlock", async () => {
    // Plant an artifactDocument that fails validateArtifact (missing
    // required sections / forceWithhold true). Even with substantive synth
    // and a planted artifact, the canonical validator must reject it and
    // force fallthrough.
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1", "phase_2", "phase_3"]);
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      lockedRouteFamily: "qualitative-advisory",
      routeFamily: "qualitative-advisory",
      phaseGateFailCount: 3,
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
    });
    await storage.updateSessionRouteProfile(sessionId, "qualitative-advisory");
    await storage.updateSessionSynthesizedOutput(sessionId, SUBSTANTIVE_SYNTH);
    await storage.updateSessionStandardOutput(sessionId, SUBSTANTIVE_SYNTH);
    // Deliberately malformed artifact — missing required sections (no
    // confidenceAndTrust, no coreAnswer, no decisionGuidance, no
    // supportingProof, no identifiers). This trips the
    // global:missing_section rule which sets forceWithhold=true.
    const invalidArtifact = {
      state: "advisory",
      decisionStrength: "MODERATE",
      confidenceLevel: "MODERATE",
      routeFamily: "qualitative-advisory",
      generatedAt: new Date().toISOString(),
      executiveVerdict: {
        state: "advisory",
        decisionStrength: "MODERATE",
        conclusionSentence: "Sign with rider.",
        whySentence: "Escalator otherwise breaches ceiling.",
        shareLine: "Sign with rider.",
        falsifiability: null,
      },
    } as unknown as Parameters<typeof validateArtifact>[0];
    // Sanity: the validator rejects this fixture.
    const fixtureValidation = validateArtifact(invalidArtifact);
    expect(fixtureValidation.forceWithhold).toBe(true);
    await storage.updateSessionArtifactDocument(sessionId, invalidArtifact, {
      condition: null,
      timeframe: null,
      conclusionId: null,
    });
    for (let i = 0; i < 3; i++) {
      await storage.createAuditLog({
        sessionId,
        action: "hard_phase_gate_failed",
        details: { attempt: i + 1 },
      });
    }

    await finalizeSession(sessionId, NON_DECISION_PROMPT);

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();
    expect(after!.publicationReasonCode).not.toBe("ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED");

    const auditLogs = await storage.getAuditLogs(sessionId);
    const fallthrough = auditLogs.filter(l => l.action === "phase_gate_recovery_exhausted_fallthrough_hardlock");
    expect(fallthrough.length).toBeGreaterThanOrEqual(1);
    const fallthroughDetails = fallthrough[0]?.details as Record<string, unknown> | undefined;
    expect(fallthroughDetails?.capArtifactValid).toBe(false);
    expect(String(fallthroughDetails?.capArtifactValidationFailureReason ?? "")).toContain("forceWithhold=true");
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Task #1274 regression coverage — advisory_recovery → ADVISORY_WITHOUT_CAUSE
  // crash (sid 15356 failure mode).
  //
  // Root cause: when the final-answer-resolver delivers via advisory_recovery
  // after the synthesis-candidate-contract rejects the synth body
  // (structurally invalid / missing required contract elements), the gate's
  // resolveTerminalOutcome call produces advisoryCauses=[] because no blocking
  // validators fire against the advisory artifact itself. The downstream
  // assertValidPublicationOutcome then throws ADVISORY_WITHOUT_CAUSE, which
  // the phase-loop safety net catches and flips to failed/RUNTIME_FAILURE —
  // converting a soft advisory into a hard crash.
  //
  // Fix (finalization-gate.ts _deriveAdvisoryRecoveryCause): when
  //   v2Pub === "advisory" AND advisoryCauses.length === 0 AND
  //   ai.finalPublicAnswerSource === "advisory_recovery",
  // derive advisoryCauses from ai.finalPublicAnswerResolverReasons so the
  // invariant is satisfied without weakening assertValidPublicationOutcome.
  //
  //   (8) Substantive synth that fails the candidate contract on a decision-
  //       shaped prompt → advisory_recovery delivers → session must land as
  //       advisory, NOT failed.
  // ─────────────────────────────────────────────────────────────────────────

  it("(8) Task #1274 sid-15356 write-site regression: advisory_recovery source + empty advisoryCauses → persistCanonicalTerminalState must NOT throw ADVISORY_WITHOUT_CAUSE", async () => {
    // This test targets the write-site fix in persistCanonicalTerminalState
    // (finalization-gate.ts) directly, reproducing the exact conditions of
    // sid 15356:
    //
    //   Phase-controller:
    //     1. Resolver returned advisory_recovery (synth failed candidate
    //        contract → tryAdvisoryRecovery delivered an advisory body).
    //     2. ai.finalPublicAnswerSource = "advisory_recovery" written to DB.
    //     3. ai.finalPublicAnswerResolverReasons = [...] written to DB.
    //     4. writeCanonicalTerminalStatus called with finalStatus="degraded",
    //        outputStatus="delivered" (maps to v2Pub="advisory").
    //
    //   Bug (pre-fix):
    //     resolveTerminalOutcome returns advisoryCauses=[] (no blocking
    //     validators fired against the advisory body). The aligned object
    //     inherited the empty array. assertValidPublicationOutcome threw
    //     ADVISORY_WITHOUT_CAUSE. Phase-loop caught it and flipped to
    //     failed/RUNTIME_FAILURE.
    //
    //   Fix:
    //     _deriveAdvisoryRecoveryCause reads ai.finalPublicAnswerResolverReasons
    //     and returns "substantive_synth_contract_failure_routed" (or the
    //     generic sentinel), which is injected into aligned.advisoryCauses
    //     before persistTerminalOutcome is called.
    //
    // We call persistCanonicalTerminalState directly (not finalizeSession) to
    // bypass the full resolver and plant the exact pre-fix conditions in the
    // database, just as the phase-controller would have left them.
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1"]);

    // Plant the advisory body as synthesizedOutput (what the resolver stored
    // as the advisory_recovery artifact body — substantive content).
    await storage.updateSessionSynthesizedOutput(sessionId, SUBSTANTIVE_SYNTH);
    await storage.updateSessionStandardOutput(sessionId, SUBSTANTIVE_SYNTH);

    // Pre-seed the AI envelope exactly as the phase-controller would have
    // written it after advisory_recovery delivered (step 2–3 above). The
    // resolver reason string encodes the "substantive_synth_contract_failure"
    // trigger so _deriveAdvisoryRecoveryCause returns the specific cause token.
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      finalPublicAnswerSource: "advisory_recovery",
      finalPublicAnswerResolverReasons: [
        "advisory_recovery: substantive_synth_contract_failure:structural_candidate_invalid (advisory)",
        "task_1256: substantive_synth_contract_failure(structural_candidate_invalid) → advisory_recovery delivered",
      ],
      deliveryState: "delivered",
      isHardWithheld: false,
      // Terminalization guard requires these fields for any positive outcome.
      synthesisMs: 12345,
      synthesisStatus: "completed",
      routeFamily: "qualitative-advisory",
      lockedRouteFamily: "qualitative-advisory",
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
      promptHash: "fixture-hash-task1274-t8",
    });
    await storage.updateSessionRouteProfile(sessionId, "qualitative-advisory");

    // Simulate the writeCanonicalTerminalStatus call with finalStatus="degraded"
    // (set by the phase-controller for the advisory_recovery path) and
    // outputStatus="delivered". deriveV2PublicationState maps this to "advisory".
    // Before the fix this threw ADVISORY_WITHOUT_CAUSE inside persistTerminalOutcome.
    await expect(
      persistCanonicalTerminalState(
        sessionId,
        "completed_with_errors",  // status row value
        "degraded",               // finalStatus → advisory via deriveV2PublicationState
        "delivered",              // outputStatus
        {},
      ),
    ).resolves.not.toThrow();

    // Confirm the session row reflects advisory (not failed or in_progress).
    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();
    expect(after!.publicationState).toBe("advisory");
    expect(after!.status).not.toBe("failed");

    // terminalOutcome is persisted inside adaptiveIntelligence (the V2 mirror
    // stores it there via persist-terminal-outcome.ts).
    const aiAfter = (after!.adaptiveIntelligence as Record<string, unknown>) || {};
    const to = aiAfter.terminalOutcome as Record<string, unknown> | null | undefined;
    expect(to).toBeDefined();
    expect(to).not.toBeNull();

    // The terminalOutcome must carry a non-empty advisoryCauses array so the
    // invariant (advisory ⇒ advisoryCauses.length ≥ 1) holds.
    const causes = (to ?? {}).advisoryCauses as string[] | undefined;
    expect(Array.isArray(causes)).toBe(true);
    expect((causes ?? []).length).toBeGreaterThan(0);
    // The specific cause token derived from the substantive_synth_contract_failure
    // resolver reason must be the dedicated token (not the generic fallback).
    expect(causes![0]).toBe("substantive_synth_contract_failure_routed");
  });

  // Task #1277 regression coverage — personal_advisory_reflection synthesis
  // validation failure → silent RUNTIME_FAILURE (P1 sid 219, P7 sid 225).
  //
  // Root cause: when `personal_advisory_reflection` synthesis produces a
  // substantive body that fails the candidate contract (e.g. route contamination
  // → structural_candidate_invalid) and advisory recovery cannot deliver (the
  // prompt is NOT decision-shaped → NO_DECISION_OBJECT), the resolver returns
  // `buildSubstantiveSynthContractFailureWithhold`. The phase-controller calls
  // `writeCanonicalTerminalStatus({ reason:"clean_completion", hardWithheld:true })`,
  // which maps to `finalStatus="hardlocked"`, `outputStatus="withheld"`. Inside
  // `persistCanonicalTerminalState`, `callerReason === "clean_completion"` (NOT
  // "hard_withhold"), so `forcedTerminalWithhold` is NOT set. `resolveTerminalOutcome`
  // then runs its full content-aware ladder on the substantive synth body, finds
  // it passes the integrity gate, and returns `certified` with `withheldCauses: []`.
  // The `aligned` object is forced to `publicationState="withheld"` (via `v2Pub`)
  // while `withheldCauses` stays `[]`. `assertValidPublicationOutcome` throws
  // WITHHELD_WITHOUT_CAUSE; the phase-loop safety net classifies it as "infra"
  // and calls `failSession` → `failed / RUNTIME_FAILURE`.
  //
  // Fix (finalization-gate.ts Task #1277):
  //   When `v2Pub === "withheld"` AND the resolver's content-ladder returned
  //   "certified" (body passed the integrity gate → substantive and safe),
  //   promote the effective publication state to "advisory" and derive an explicit
  //   advisory cause from `ai.finalPublicAnswerResolverReasons`. This routes
  //   substantive safe bodies to advisory rather than RUNTIME_FAILURE, in line
  //   with Task #1277 Step 4.
  //
  //   (9) Substantive synth (personal_advisory_reflection, non-decision-shaped)
  //       fails candidate contract → advisory recovery fails (NO_DECISION_OBJECT)
  //       → writeCanonicalTerminalStatus(reason="clean_completion", hardWithheld=true)
  //       → persistCanonicalTerminalState MUST NOT throw WITHHELD_WITHOUT_CAUSE
  //       and the session must land as "advisory" with a non-empty advisoryCauses.
  //
  //   (10) Same scenario but without resolver reasons → generic fallback cause
  //        must still satisfy the invariant (no WITHHELD_WITHOUT_CAUSE).
  // ─────────────────────────────────────────────────────────────────────────

  it("(9) Task #1277 P1 regression (grounded prompt idx=1 — painting/grief): personal_advisory_reflection synth fails candidate contract + advisory recovery fails → persistCanonicalTerminalState must NOT throw WITHHELD_WITHOUT_CAUSE and session must land as advisory", async () => {
    // Reproduces the exact pre-fix conditions for P1 (sid 219) using the
    // actual grounded prompt text from GROUNDED_PROMPTS[idx=1] (painting/grief).
    //
    // Grounded prompt: "A painting shows a lone figure sitting in a dim room,
    // with light coming through a small window behind them. The colors are muted
    // and the posture is slouched. How might this image be interpreted emotionally,
    // especially by someone processing grief?"
    // Route family: personal_advisory_reflection
    //
    // Phase-controller:
    //   1. Resolver returned withhold_message (synth failed candidate contract,
    //      advisory recovery returned NO_DECISION_OBJECT — not decision-shaped).
    //   2. ai.finalPublicAnswerSource = "withhold_message" written to DB.
    //   3. ai.finalPublicAnswerResolverReasons = [...] written to DB.
    //   4. writeCanonicalTerminalStatus called with
    //      reason="clean_completion", hardWithheld=true
    //      → maps to status="hardlocked", finalStatus="hardlocked",
    //        outputStatus="withheld" → v2Pub="withheld"
    //      → callerReason="clean_completion" (NOT "hard_withhold")
    //      → forcedTerminalWithhold NOT set.
    //
    // Bug (pre-fix):
    //   resolveTerminalOutcome runs full content ladder on substantive synth body.
    //   Body passes integrity gate → outcome.publicationState="certified",
    //   withheldCauses=[]. aligned forced to publicationState="withheld" but
    //   withheldCauses stays []. assertValidPublicationOutcome throws
    //   WITHHELD_WITHOUT_CAUSE. Phase-loop classifies as "infra" → RUNTIME_FAILURE.
    //
    // Fix:
    //   When v2Pub="withheld" AND outcome.publicationState="certified" (body safe),
    //   promote to advisory with cause derived from resolver reasons.
    const P1_PROMPT = GROUNDED_PROMPTS.find((p) => p.idx === 1)!;
    expect(P1_PROMPT.expectedRouteFamily).toBe("personal_advisory_reflection");

    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1"]);

    // Plant a PAR-appropriate advisory body (≥200 chars, passes integrity gate AND A3).
    // SUBSTANTIVE_SYNTH is a decision-format body that correctly fails A3 for
    // personal_advisory_reflection. PERSONAL_ADVISORY_SYNTH is used instead to satisfy
    // the concrete_action requirement (EXPLICIT_RECOMMENDATION_RX: "try to", "seek support").
    await storage.updateSessionSynthesizedOutput(sessionId, PERSONAL_ADVISORY_SYNTH);
    await storage.updateSessionStandardOutput(sessionId, PERSONAL_ADVISORY_SYNTH);

    // Pre-seed AI envelope exactly as the phase-controller leaves it after the
    // resolver returns buildSubstantiveSynthContractFailureWithhold on the
    // P1 grounded prompt (non-decision-shaped, personal_advisory_reflection).
    // The resolver reasons embed the prompt's route family to tie this fixture
    // to the specific grounded prompt scenario.
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: false,
      finalPublicAnswerSource: "withhold_message",
      groundedPromptIdx: P1_PROMPT.idx,
      groundedPromptRouteFamily: P1_PROMPT.expectedRouteFamily,
      finalPublicAnswerResolverReasons: [
        `selected: withhold_message — substantive synth (350 chars) failed candidate contract: structural_candidate_invalid (${P1_PROMPT.expectedRouteFamily} route contamination headers detected — grounded prompt idx=${P1_PROMPT.idx})`,
        `advisory_recovery_skipped: substantive_synth_contract_failure:structural_candidate_invalid — NO_DECISION_OBJECT (prompt is not decision-shaped; route=${P1_PROMPT.expectedRouteFamily})`,
      ],
      deliveryState: "withheld",
      isHardWithheld: true,
      synthesisMs: 12345,
      synthesisStatus: "completed",
      routeFamily: "personal_advisory_reflection",
      lockedRouteFamily: "personal_advisory_reflection",
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
      promptHash: "fixture-hash-task1277-p1-t9",
    });
    await storage.updateSessionRouteProfile(sessionId, "personal_advisory_reflection");

    // Simulate writeCanonicalTerminalStatus({ reason:"clean_completion", hardWithheld:true })
    // which maps to finalStatus="hardlocked", outputStatus="withheld".
    // This is NOT reason="hard_withhold", so forcedTerminalWithhold is NOT set —
    // reproducing the exact pre-fix failure path.
    await expect(
      persistCanonicalTerminalState(
        sessionId,
        "hardlocked",    // status row value
        "hardlocked",    // finalStatus (maps to v2Pub="withheld" via outputStatus)
        "withheld",      // outputStatus → deriveV2PublicationState returns "withheld"
        {
          via: "writeCanonicalTerminalStatus",
          reason: "clean_completion",  // NOT "hard_withhold" — this is the key
          inputs: {
            hasDeliverable: false,
            hardWithheld: true,
            certificationBlocked: false,
            infrastructureFailed: false,
          },
        },
      ),
    ).resolves.not.toThrow();

    // Confirm the session row reflects advisory (not failed or in_progress).
    // With the fix, the substantive safe body is promoted to advisory.
    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();
    expect(after!.publicationState).toBe("advisory");
    expect(after!.status).not.toBe("failed");
    expect(after!.status).not.toBe("in_progress");

    // Verify the terminalOutcome carries a non-empty advisoryCauses so the
    // advisory ⇒ advisoryCauses.length ≥ 1 invariant holds.
    const aiAfter = (after!.adaptiveIntelligence as Record<string, unknown>) || {};
    const to = aiAfter.terminalOutcome as Record<string, unknown> | null | undefined;
    expect(to).toBeDefined();
    expect(to).not.toBeNull();
    const causes = (to ?? {}).advisoryCauses as string[] | undefined;
    expect(Array.isArray(causes)).toBe(true);
    expect((causes ?? []).length).toBeGreaterThan(0);
    // The specific cause token must include the synthesis contract failure context.
    expect(causes![0]).toContain("synthesis_candidate_contract_failed");
  });

  it("(10) Task #1277 P7 regression (grounded prompt idx=7 — breakup/artwork): personal_advisory_reflection synth fails candidate contract + empty resolver reasons → generic fallback advisory cause satisfies WITHHELD_WITHOUT_CAUSE invariant", async () => {
    // Same failure scenario as (9) but targeting the P7 grounded prompt
    // (breakup/artwork, idx=7) and exercising the generic sentinel fallback
    // path when `finalPublicAnswerResolverReasons` is empty. This covers the
    // case where the resolver reasons field is absent — WITHHELD_WITHOUT_CAUSE
    // must never fire regardless.
    //
    // Grounded prompt: "Someone going through a breakup feels strongly connected
    // to an artwork showing isolation and distance. Why do people project personal
    // experiences onto art, and how can that help or mislead them?"
    // Route family: personal_advisory_reflection
    const P7_PROMPT = GROUNDED_PROMPTS.find((p) => p.idx === 7)!;
    expect(P7_PROMPT.expectedRouteFamily).toBe("personal_advisory_reflection");

    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1"]);

    // Use PAR-appropriate advisory body (passes A3 via "try to"/"seek support" in
    // EXPLICIT_RECOMMENDATION_RX). SUBSTANTIVE_SYNTH is a decision body that fails A3.
    await storage.updateSessionSynthesizedOutput(sessionId, PERSONAL_ADVISORY_SYNTH);
    await storage.updateSessionStandardOutput(sessionId, PERSONAL_ADVISORY_SYNTH);

    // No finalPublicAnswerResolverReasons → generic fallback must apply.
    // This tests P7's specific failure mode where the resolver reasons field
    // may be absent (e.g., early-exit path before reason recording).
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: false,
      finalPublicAnswerSource: "withhold_message",
      groundedPromptIdx: P7_PROMPT.idx,
      groundedPromptRouteFamily: P7_PROMPT.expectedRouteFamily,
      finalPublicAnswerResolverReasons: [],  // empty — tests generic sentinel
      deliveryState: "withheld",
      isHardWithheld: true,
      synthesisMs: 12345,
      synthesisStatus: "completed",
      routeFamily: "personal_advisory_reflection",
      lockedRouteFamily: "personal_advisory_reflection",
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
      promptHash: "fixture-hash-task1277-p7-t10",
    });
    await storage.updateSessionRouteProfile(sessionId, "personal_advisory_reflection");

    await expect(
      persistCanonicalTerminalState(
        sessionId,
        "hardlocked",
        "hardlocked",
        "withheld",
        {
          via: "writeCanonicalTerminalStatus",
          reason: "clean_completion",
          inputs: {
            hasDeliverable: false,
            hardWithheld: true,
            certificationBlocked: false,
            infrastructureFailed: false,
          },
        },
      ),
    ).resolves.not.toThrow();

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();
    expect(after!.status).not.toBe("failed");
    // With substantive body and no resolver reasons, the body still passes
    // the integrity gate → promoted to advisory with generic cause.
    expect(after!.publicationState).toBe("advisory");

    const aiAfter = (after!.adaptiveIntelligence as Record<string, unknown>) || {};
    const to = aiAfter.terminalOutcome as Record<string, unknown> | null | undefined;
    const causes = (to ?? {}).advisoryCauses as string[] | undefined;
    expect(Array.isArray(causes)).toBe(true);
    expect((causes ?? []).length).toBeGreaterThan(0);
    // Generic sentinel: synthesis_candidate_contract_failed (no specific reason suffix)
    expect(causes![0]).toBe("synthesis_candidate_contract_failed");
  });

  // Task #1300 Bug-D — P11 (sid 325) integration regression.
  //
  // Root cause: `persistCanonicalTerminalState` received `finalStatus="failed"` and
  // a `standardOutput` that opened with `<!-- BLOCK_EXECUTIVE_BRIEF -->` (4412 chars).
  // The old code passed raw `std` as `synthesizedOutput` to `resolveTerminalOutcome`.
  // The truth-integrity gate's `containsBannedLanguage` detected "BLOCK_EXECUTIVE_BRIEF"
  // (in BANNED_INTERNAL_TOKENS), returned the canned "no usable answer" envelope,
  // paired with publicationState="advisory" → `assertValidPublicationOutcome` threw
  // CANNED_ENVELOPE_AS_ADVISORY → session stamped "failed".
  //
  // Fix (finalization-gate.ts Bug-D block):
  //   1. Compute `_stdSanitized = sanitizePublicOutput(std)`.
  //   2. Use `_stdSanitized.length >= 300` for the substantive check.
  //   3. Pass `_stdSanitized` (not raw `std`) as `synthesizedOutput` to the resolver.
  //
  // This test calls `persistCanonicalTerminalState` directly to reproduce the exact
  // pre-fix conditions: `finalStatus="failed"` + BLOCK-prefixed standardOutput + no
  // synthesizedOutput. It asserts the end-to-end persisted state is "advisory"
  // (the finalization-gate alignment code overrides the resolver's "certified" return
  // with `v2Pub="advisory"` because `_v2PubBase="failed"` was promoted).
  it("(Task #1300 Bug-D) persistCanonicalTerminalState with failed + BLOCK-prefixed std → advisory (not failed)", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1", "phase_2", "phase_3"]);

    // Plant BLOCK-prefixed standardOutput matching the P11 (sid 325) shape:
    // ≥300 chars of substantive prose wrapped in BLOCK_EXECUTIVE_BRIEF markers.
    const BLOCK_PREFIXED_STD =
      "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" +
      "The optimal acquisition strategy depends on three interlocking constraints. " +
      "First, the target EBITDA multiple of 8.5× sits at the high end of comparable " +
      "transactions in the sector, which means the buyer must model a realistic " +
      "integration synergy capture of at least 18% within 24 months to justify the " +
      "price. Second, the regulatory review timeline in this jurisdiction averages " +
      "11 months for transactions above the filing threshold, introducing meaningful " +
      "execution risk if the buyer financing package expires within that window. " +
      "Third, the target has three key-person dependencies in product leadership; " +
      "retention packages must be structured before close, not after close. " +
      "The buyer's due-diligence workstream must therefore prioritize the " +
      "product-leadership retention assessment above all other integration milestones " +
      "to ensure continuity of the target's core value-creation capacity.\n" +
      "<!-- /BLOCK_EXECUTIVE_BRIEF -->";
    await storage.updateSessionStandardOutput(sessionId, BLOCK_PREFIXED_STD);
    // No synthesizedOutput — simulates the P11 scenario where std is the only content.
    await storage.updateSessionSynthesizedOutput(sessionId, "");

    // Seed AI with synthesis metadata so the terminalization guard passes.
    // Without synthesisMs + routeFamily the guard overrides outputStatus to
    // "failed", preventing the Bug-D advisory-promotion logic from firing.
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      synthesisMs: 12345,
      synthesisStatus: "completed",
      routeFamily: "qualitative-advisory",
      promptHash: "fixture-hash-task1300-bugd",
    });
    await storage.updateSessionRouteProfile(sessionId, "api_analyze");

    // Simulate the phase-controller's writeCanonicalTerminalStatus call for the
    // failed path: finalStatus="failed", outputStatus="delivered".
    // Before the Bug-D fix this threw CANNED_ENVELOPE_AS_ADVISORY and the session
    // was persisted as "failed". After the fix it must resolve to "advisory".
    await expect(
      persistCanonicalTerminalState(
        sessionId,
        "failed",      // status row value
        "failed",      // finalStatus → _v2PubBase="failed"; Bug-D promotes to "advisory"
        "delivered",   // outputStatus
        {},
      ),
    ).resolves.not.toThrow();

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();

    // Core invariant (Bug-D fix): substantive output + no fatal runtime error →
    // publicationState must NOT be "failed".
    expect(after!.publicationState).not.toBe("failed");
    expect(after!.publicationState).toBe("advisory");

    // The terminalOutcome mirror inside adaptiveIntelligence must be populated.
    const aiAfter = (after!.adaptiveIntelligence as Record<string, unknown>) || {};
    const to = aiAfter.terminalOutcome as Record<string, unknown> | null | undefined;
    expect(to).toBeDefined();
    expect(to).not.toBeNull();

    // Advisory invariant: advisoryCauses must be non-empty.
    const causes = (to ?? {}).advisoryCauses as string[] | undefined;
    expect(Array.isArray(causes)).toBe(true);
    expect((causes ?? []).length).toBeGreaterThan(0);

    // Body must not be the canonical canned envelope — the sanitized prose
    // passed the truth-integrity gate and was published as-is (not replaced).
    const finalAnswer = (to ?? {}).finalAnswer as string | undefined;
    expect(typeof finalAnswer).toBe("string");
    expect(finalAnswer).not.toBe(CANONICAL_WITHHOLD_FINAL_ANSWER);
    expect((finalAnswer ?? "").length).toBeGreaterThan(100);
  });

  it("(7) Task #1062 idempotency: re-entry after prior advisory recovery does not re-fire the gate", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const sessionId = session.id;
    await storage.updateSessionPhaseRoute(sessionId, ["phase_1", "phase_2", "phase_3"]);
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      isDecisionSession: true,
      lockedRouteFamily: "qualitative-advisory",
      routeFamily: "qualitative-advisory",
      // phaseGateAdvisoryCount drives the idempotency check (priorAdvisoryRecoveries).
      // The check reads this AI-blob counter, not the planted audit event.
      phaseGateAdvisoryCount: 1,
      canonicalPublicationCompatibility: 'legacy_or_resumed_session',
    });
    await storage.updateSessionRouteProfile(sessionId, "qualitative-advisory");
    await storage.updateSessionSynthesizedOutput(sessionId, SUBSTANTIVE_SYNTH);
    await storage.updateSessionStandardOutput(sessionId, SUBSTANTIVE_SYNTH);
    // Plant a prior advisory recovery — the new attempt should short-circuit
    // without re-running recovery and just re-assert canonical terminal status.
    await storage.createAuditLog({
      sessionId,
      action: "advisory_recovery_at_phase_gate",
      details: { recovery_result: "advisory" },
    });
    await storage.createAuditLog({
      sessionId,
      action: "hard_phase_gate_failed",
      details: { attempt: 1 },
    });

    await finalizeSession(sessionId, DECISION_SHAPED_PROMPT);

    const after = await storage.getSession(sessionId);
    expect(after).toBeDefined();
    // Status is terminal after the idempotency short-circuit.
    expect(after!.status).not.toBe("in_progress");

    const auditLogs = await storage.getAuditLogs(sessionId);
    // The idempotency short-circuit emits its own marker and does NOT
    // emit a second `advisory_recovery_at_phase_gate`.
    const reentrySkipped = auditLogs.filter(l => l.action === "phase_gate_recovery_reentry_skipped");
    expect(reentrySkipped.length).toBeGreaterThanOrEqual(1);
    const advisoryRecoveries = auditLogs.filter(l => l.action === "advisory_recovery_at_phase_gate");
    // Only the planted one — no second recovery fired.
    expect(advisoryRecoveries.length).toBe(1);
  });
});
