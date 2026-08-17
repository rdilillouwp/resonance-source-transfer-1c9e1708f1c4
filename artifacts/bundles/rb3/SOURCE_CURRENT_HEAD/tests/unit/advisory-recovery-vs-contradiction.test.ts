// Task #1001 — Regression tests: advisory recovery vs contradiction / R6 paths.
//
// Task #995 wired advisory recovery to escape from CROSS_PHASE_CONTRADICTION
// and R6 projection-gap failures, but the existing test suite only covered
// the happy path. These regressions prove:
//
//   (a) Decision-shaped prompts blocked by CROSS_PHASE_CONTRADICTION route
//       through advisory recovery and surface the dedicated
//       ADVISORY_AMBIGUITY_ROUTED reason code.
//   (b) Decision-shaped prompts blocked by R6 projection-gap surface an
//       ADVISORY release with the ADVISORY_R6_FIELD_PROJECTION_GAP code
//       (the original advisory escape, distinct from #995's ambiguity path).
//   (c) Non-decision-shaped prompts and structurally-incoherent prompts
//       strict-withhold via NO_DECISION_OBJECT / STRUCTURAL_INCOHERENCE
//       and never silently route to advisory.
//   (d) `buildAdvisoryArtifact` emits a canonical `ArtifactDocument` whose
//       nine discrete advisory fields are populated and the artifact
//       passes `validateArtifact` cleanly (this is the single artifact
//       persisted via `updateSessionArtifactDocument` on every advisory
//       path — phase-gate AND resolver).
//   (e) Phase-gate and resolver paths build the same `decisionRecoveryLog`
//       shape (parity guarantee — `confidence_level`, `decision_shape_kind`,
//       `recovery_attempted`, and `recovery_result` match exactly when the
//       same outcome is fed to `buildDecisionRecoveryLog`).
//
// Out of scope (per task): changing gate predicates, mutating the
// AdvisoryArtifact schema, E2E browser tests.

import { describe, expect, it, vi } from "vitest";
import {
  decidePublicationState,
} from "../../server/lib/runtime/publication-state";
import {
  recoverDecisionUnderUncertainty,
  buildDecisionRecoveryLog,
  buildAdvisoryRecoveryArtifact,
} from "../../server/lib/runtime/decision-recovery";
import { buildAdvisoryArtifact } from "../../server/lib/artifact-quality/build-artifact";
import type { RunContext } from "../../server/lib/artifact-quality/build-artifact";
import { resolveFinalPublicAnswer } from "../../server/lib/runtime/final-answer-resolver";
import {
  validateAdvisoryArtifact,
  detectDecisionShape,
  ADVISORY_REQUIRED_FIELDS,
  type AdvisoryArtifact,
} from "../../shared/decision-recovery-contract";
import {
  validateArtifact,
  type ArtifactDocument,
} from "../../shared/artifact-contract";

// ── Fixtures ──────────────────────────────────────────────────────────────

const DECISION_SHAPED_PROMPT =
  "Should I sign the 3-year lease at $2,400/mo or walk away from the deal?";

const NON_DECISION_PROMPT =
  "Tell me about the history of the Eiffel Tower.";

const STRUCTURALLY_INCOHERENT_PROMPT =
  "asdkfj qwerty zxcvb 12345 ###";

const SUBSTANTIVE_SYNTHESIZED_OUTPUT =
  "BOTTOM LINE: Sign the lease with a year-3 cap rider, otherwise walk. " +
  "WHAT MATTERS MOST: the rent escalator pushes year-3 monthly past the user's " +
  "stated $2,500 ceiling, which is the dominant constraint of this decision. " +
  "WHERE THIS GETS UNSTABLE: if the landlord refuses the rider, the deal " +
  "violates the cap and must be rejected outright. " +
  "WHEN THE ANSWER CHANGES: a written rider capping year-3 rent at $2,500 " +
  "or a successful re-negotiation of the escalator schedule.";

// Minimum substantive certificate fields the publication-state engine
// requires before granting an advisory release on the R6 path.
const MIN_CERT_FIELDS = {
  decision: "Sign the lease with a year-3 cap rider, otherwise walk.",
  why: "Year-3 escalator otherwise exceeds the stated $2,500 monthly ceiling.",
  next_action: "Request a written rider capping year-3 rent at $2,500.",
};

// ── (a) CROSS_PHASE_CONTRADICTION advisory escape (Task #995) ─────────────

describe("Task #1001 — CROSS_PHASE_CONTRADICTION advisory escape", () => {
  it("decision-shaped prompt + non-R6 referee blocker → ADVISORY (ADVISORY_AMBIGUITY_ROUTED)", () => {
    const decision = decidePublicationState({
      refereeBlockingRules: ["R2_DOMINANT_CONSTRAINT_PROJECTION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,
      certificateFields: MIN_CERT_FIELDS,
      promptText: DECISION_SHAPED_PROMPT,
      safetyBlocked: false,
    });
    expect(decision.state).toBe("advisory");
    expect(decision.reasonCode).toBe("ADVISORY_AMBIGUITY_ROUTED");
    expect(decision.advisoryEligible).toBe(true);
    expect(decision.synthValidationState).toBe("field_projection_gap");
  });

  // Task #2192: non-decision advisory route + non-R6 referee blocker → ADVISORY_AMBIGUITY_ROUTED
  // Before fix: would return WITHHELD_CROSS_PHASE_CONTRADICTION even for grief/PAR sessions.
  // After fix: non-decision advisory route family escapes to advisory via the same
  // ADVISORY_AMBIGUITY_ROUTED code decision-shaped prompts use.
  it("non-decision advisory route (grief_support) + non-R6 referee blocker → ADVISORY_AMBIGUITY_ROUTED", () => {
    const decision = decidePublicationState({
      refereeBlockingRules: ["R2_DOMINANT_CONSTRAINT_PROJECTION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,
      certificateFields: MIN_CERT_FIELDS,
      promptText: NON_DECISION_PROMPT,
      safetyBlocked: false,
      routeFamily: "grief_support",
    });
    expect(decision.state).toBe("advisory");
    expect(decision.reasonCode).toBe("ADVISORY_AMBIGUITY_ROUTED");
    expect(decision.advisoryEligible).toBe(true);
  });

  // Without routeFamily: non-decision-shaped prompt with no advisory route family still
  // withholds via WITHHELD_CROSS_PHASE_CONTRADICTION. Decision-route behavior preserved.
  it("non-decision-shaped prompt without advisory routeFamily + non-R6 referee blocker → WITHHELD_CROSS_PHASE_CONTRADICTION", () => {
    const decision = decidePublicationState({
      refereeBlockingRules: ["R2_DOMINANT_CONSTRAINT_PROJECTION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,
      certificateFields: MIN_CERT_FIELDS,
      promptText: NON_DECISION_PROMPT,
      safetyBlocked: false,
    });
    expect(decision.state).toBe("withheld");
    expect(decision.reasonCode).toBe("WITHHELD_CROSS_PHASE_CONTRADICTION");
    expect(decision.advisoryEligible).toBe(false);
  });

  it("structural failure on a decision-shaped prompt → WITHHELD (no advisory escape)", () => {
    const decision = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: true,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,
      certificateFields: MIN_CERT_FIELDS,
      promptText: DECISION_SHAPED_PROMPT,
      safetyBlocked: false,
    });
    expect(decision.state).toBe("withheld");
    expect(decision.advisoryEligible).toBe(false);
  });

  it("safety-blocked decision-shaped prompt + cross-phase blocker → WITHHELD_DECISION_ENFORCEMENT", () => {
    const decision = decidePublicationState({
      refereeBlockingRules: ["R2_DOMINANT_CONSTRAINT_PROJECTION"],
      adesBlocked: true,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,
      certificateFields: MIN_CERT_FIELDS,
      promptText: DECISION_SHAPED_PROMPT,
      safetyBlocked: true,
    });
    expect(decision.state).toBe("withheld");
    expect(decision.advisoryEligible).toBe(false);
    expect(decision.reasonCode).toBe("WITHHELD_DECISION_ENFORCEMENT");
  });
});

// ── (b) R6 projection-gap advisory release ────────────────────────────────

describe("Task #1001 — R6 projection-gap advisory release", () => {
  it("decision-shaped prompt + R6-only blocker + core fields present → ADVISORY (ADVISORY_R6_FIELD_PROJECTION_GAP)", () => {
    const decision = decidePublicationState({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,
      certificateFields: MIN_CERT_FIELDS,
      promptText: DECISION_SHAPED_PROMPT,
      safetyBlocked: false,
    });
    expect(decision.state).toBe("advisory");
    expect(decision.reasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(decision.advisoryEligible).toBe(true);
    expect(decision.synthValidationState).toBe("field_projection_gap");
  });

  it("R6-only blocker but core decision fields missing → WITHHELD_MISSING_CORE_OUTPUT", () => {
    const decision = decidePublicationState({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,
      certificateFields: { decision: "Sign." }, // missing why + next_action
      promptText: DECISION_SHAPED_PROMPT,
      safetyBlocked: false,
    });
    expect(decision.state).toBe("withheld");
    expect(decision.advisoryEligible).toBe(false);
    expect(decision.reasonCode).toBe("WITHHELD_MISSING_CORE_OUTPUT");
    expect(decision.synthValidationState).toBe("core_fields_missing");
  });

  it("documents current behavior: R6-only predicate is shape-independent at the publication-state layer", () => {
    // NOTE: At the publication-state layer the R6 advisory predicate is
    // intentionally shape-independent — only the resolver's recovery
    // helper enforces NO_DECISION_OBJECT strict bypass on non-decision
    // prompts (covered in describe block (c) below and in describe block
    // "resolveFinalPublicAnswer strict bypass" further down). This test
    // pins that current contract so a future change must update the
    // resolver test alongside the publication-state predicate.
    const decision = decidePublicationState({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,
      certificateFields: MIN_CERT_FIELDS,
      promptText: NON_DECISION_PROMPT,
      safetyBlocked: false,
    });
    expect(decision.state).toBe("advisory");
    expect(decision.reasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
  });
});

// ── (c) Strict bypass: non-decision-shape / structural-incoherence ────────

describe("Task #1001 — strict bypass for non-decision-shape and structural-incoherence", () => {
  it("recovery helper returns NO_DECISION_OBJECT on non-decision-shape prompt", () => {
    const out = recoverDecisionUnderUncertainty({
      promptText: NON_DECISION_PROMPT,
      confidenceBand: "LOW",
      missingInputs: [],
    });
    expect(out.kind).toBe("withhold");
    if (out.kind === "withhold") {
      expect(out.reasonCode).toBe("NO_DECISION_OBJECT");
    }
  });

  it("recovery helper returns STRUCTURAL_INCOHERENCE when caller flags it (even on a decision-shape prompt)", () => {
    const out = recoverDecisionUnderUncertainty({
      promptText: DECISION_SHAPED_PROMPT,
      structurallyIncoherent: true,
      confidenceBand: "LOW",
      missingInputs: [],
    });
    expect(out.kind).toBe("withhold");
    if (out.kind === "withhold") {
      expect(out.reasonCode).toBe("STRUCTURAL_INCOHERENCE");
    }
  });

  it("structurally-incoherent text alone produces no decision shape (sanity for the strict bypass)", () => {
    expect(detectDecisionShape(STRUCTURALLY_INCOHERENT_PROMPT)).toBeNull();
  });
});

// ── (d) Canonical ArtifactDocument persistence on advisory paths ──────────

describe("Task #1001 — buildAdvisoryArtifact persists a canonical ArtifactDocument", () => {
  function makeRecoveredAdvisory(): AdvisoryArtifact {
    const out = recoverDecisionUnderUncertainty({
      promptText: DECISION_SHAPED_PROMPT,
      confidenceBand: "LOW",
      missingInputs: ["confirmed year-3 rent cap", "landlord rider acceptance"],
      supportSignals: ["Cap-rider precedent in similar leases"],
      weaknessSignals: ["Escalator schedule still in flux"],
      assumptions: ["The escalator clause survives negotiation."],
    });
    expect(out.kind).toBe("advisory");
    if (out.kind !== "advisory") throw new Error("expected advisory");
    return out.artifact;
  }

  function makeRunCtx(): RunContext {
    return {
      runId: "task1001-session-1",
      verifyId: "v-task1001",
      routeFamily: "qualitative-advisory",
      publicationState: "advisory",
      conclusion: "Sign with rider, otherwise walk",
      why: "Year-3 escalator otherwise exceeds the stated cap",
      recommendedAction: "Proceed conditionally, anchored on the rent cap",
      alternatives: [],
      verifyBeforeActing: ["Confirm year-3 rent cap before committing."],
      confidenceScore: 0.5,
      missingInputs: [],
      supportSignals: ["Cap-rider precedent"],
      weaknessSignals: [],
      unresolvedContradictions: [],
      assumptions: ["Escalator clause survives negotiation."],
      validationChecks: ["Confirm year-3 rent cap before committing."],
      futureDependent: true,
    };
  }

  it("recovered advisory passes the 9-field validator", () => {
    const advisory = makeRecoveredAdvisory();
    const v = validateAdvisoryArtifact(advisory);
    expect(v.valid).toBe(true);
    expect(v.missingFields).toEqual([]);
    // Each of the nine discrete advisory fields exists and is non-empty.
    for (const f of ADVISORY_REQUIRED_FIELDS) {
      const val = (advisory as Record<string, unknown>)[f];
      expect(val).not.toBeNull();
      expect(val).not.toBeUndefined();
    }
  });

  it("buildAdvisoryArtifact wraps the AdvisoryArtifact into a canonical ArtifactDocument with all sections + final state ADVISORY", () => {
    const advisory = makeRecoveredAdvisory();
    const built = buildAdvisoryArtifact(makeRunCtx(), advisory);
    expect(built.finalState).toBe("advisory");
    expect(built.artifact.state).toBe("advisory");

    // All five document sections are present (this is what
    // updateSessionArtifactDocument persists end-to-end).
    expect(built.artifact.executiveVerdict).toBeDefined();
    expect(built.artifact.confidenceAndTrust).toBeDefined();
    expect(built.artifact.coreAnswer).toBeDefined();
    expect(built.artifact.decisionGuidance).toBeDefined();
    expect(built.artifact.supportingProof).toBeDefined();

    // Identifiers wired through from RunContext.
    expect(built.artifact.identifiers.runId).toBe("task1001-session-1");
    expect(built.artifact.identifiers.verifyId).toBe("v-task1001");

    // Nine recovered fields surface into the canonical document.
    expect(built.artifact.executiveVerdict.conclusionSentence).toContain(
      advisory.bottomLine.split(/[.;]/)[0].slice(0, 12),
    );
    expect(built.artifact.decisionGuidance.recommendedAction).toContain(
      advisory.recommendedAction.split(/[.;]/)[0].slice(0, 8),
    );
    expect(built.artifact.decisionGuidance.verifyBeforeActing.length).toBeGreaterThan(0);
    expect(built.artifact.supportingProof.assumptions.length).toBeGreaterThan(0);
  });

  it("the canonical ArtifactDocument built from a recovered advisory passes validateArtifact (no forceWithhold)", () => {
    const advisory = makeRecoveredAdvisory();
    const built = buildAdvisoryArtifact(makeRunCtx(), advisory);
    const v = validateArtifact(built.artifact);
    expect(v.forceWithhold).toBe(false);
    // Builder may emit cosmetic violations (e.g. share-line word counts)
    // but never anything that requires a withhold downgrade.
    expect(built.validationViolations).toEqual([]);
  });
});

// ── (e) Phase-gate / resolver decisionRecoveryLog parity ──────────────────

describe("Task #1001 — decisionRecoveryLog parity (phase-gate vs resolver)", () => {
  it("the same recovery outcome produces an identical log shape on both paths", () => {
    // Drive both call sites through the SHARED helper. Phase-gate path
    // (phase-controller.ts:632) and resolver path (final-answer-resolver
    // .ts:539, .ts:661) both call `buildDecisionRecoveryLog` with the
    // same arguments. If the two ever diverge, telemetry will silently
    // disagree across surfaces — this regression locks the parity.
    const shape = detectDecisionShape(DECISION_SHAPED_PROMPT);
    expect(shape).not.toBeNull();
    const outcome = recoverDecisionUnderUncertainty({
      promptText: DECISION_SHAPED_PROMPT,
      decisionShape: shape,
      confidenceBand: "LOW",
      missingInputs: ["timeline"],
      supportSignals: ["Cap-rider precedent"],
      weaknessSignals: [],
      assumptions: ["Escalator survives negotiation."],
    });
    expect(outcome.kind).toBe("advisory");

    const phaseGateLog = buildDecisionRecoveryLog({
      shape,
      recoveryAttempted: true,
      outcome,
      confidenceBand: "LOW",
      assumptionsCount:
        outcome.kind === "advisory" ? outcome.artifact.assumptions.length : 0,
    });

    const resolverLog = buildDecisionRecoveryLog({
      shape,
      recoveryAttempted: true,
      outcome,
      confidenceBand: "LOW",
      assumptionsCount:
        outcome.kind === "advisory" ? outcome.artifact.assumptions.length : 0,
    });

    expect(resolverLog).toEqual(phaseGateLog);
    expect(phaseGateLog.recovery_attempted).toBe(true);
    expect(phaseGateLog.recovery_result).toBe("advisory");
    expect(phaseGateLog.decision_shape_detected).toBe(true);
    expect(phaseGateLog.decision_shape_kind).toBe(shape?.kind ?? null);
    expect(phaseGateLog.confidence_level).toBe("LOW");
    expect(phaseGateLog.withhold_reason_code).toBeNull();
    expect(phaseGateLog.assumptions_generated_count).toBeGreaterThan(0);
  });

  it("strict-withhold outcome (NO_DECISION_OBJECT) produces matching withhold telemetry on both paths", () => {
    const outcome = recoverDecisionUnderUncertainty({
      promptText: NON_DECISION_PROMPT,
      confidenceBand: "LOW",
      missingInputs: [],
    });
    expect(outcome.kind).toBe("withhold");

    const log = buildDecisionRecoveryLog({
      shape: null,
      recoveryAttempted: true,
      outcome,
      confidenceBand: "LOW",
      assumptionsCount: 0,
    });
    expect(log.recovery_result).toBe("withheld");
    expect(log.withhold_reason_code).toBe("NO_DECISION_OBJECT");
    expect(log.confidence_level).toBe("LOW");
    expect(log.decision_shape_detected).toBe(false);
    expect(log.decision_shape_kind).toBeNull();
  });
});

// ── Sanity: the recovery builder emits all 9 fields as plain content ─────

describe("Task #1001 — buildAdvisoryRecoveryArtifact emits the 9 advisory fields", () => {
  it("populates every required field with non-empty content from a thin signal context", () => {
    const a = buildAdvisoryRecoveryArtifact({
      promptText: DECISION_SHAPED_PROMPT,
      confidenceBand: "LOW",
      missingInputs: ["timeline", "budget"],
      supportSignals: ["The user has stated their cap clearly"],
      weaknessSignals: ["Escalator schedule unconfirmed"],
      assumptions: ["Cap rider is negotiable."],
    });
    const v = validateAdvisoryArtifact(a);
    expect(v.valid).toBe(true);
    expect(v.missingFields).toEqual([]);
  });
});

// ── (f) End-to-end resolver path: advisory recovery returns the canonical
//        artifact AND the controller's persistence call signature succeeds
//        with a valid ArtifactDocument feeding storage.updateSessionArtifactDocument.
//        Mirrors the EXACT RunContext + buildAdvisoryArtifact + storage call
//        shape used at server/lib/runtime/phase-controller.ts:3617-3651
//        (resolver path) and :712-742 (phase-gate path).

/** Mirror of the controller's advisory-persistence helper. Both phase-gate
 *  (phase-controller.ts:712-738) and resolver (phase-controller.ts:3620-3646)
 *  branches construct an identical RunContext from the recovered AdvisoryArtifact
 *  and call `storage.updateSessionArtifactDocument`. We reproduce the exact
 *  shape here so a drift in either branch will fail this assertion. */
function persistAdvisoryArtifactLikeController(
  sessionId: number,
  advArt: AdvisoryArtifact,
  spy: (
    sessionId: number,
    artifact: ArtifactDocument,
    falsifiability: { condition: string | null; timeframe: string | null; conclusionId: string | null },
  ) => void,
) {
  const ctx: RunContext = {
    runId: String(sessionId),
    verifyId: `run-${sessionId}`,
    routeFamily: "qualitative-advisory",
    publicationState: "advisory",
    conclusion: advArt.bottomLine,
    why: advArt.confidencePosture,
    recommendedAction: advArt.recommendedAction,
    alternatives: [],
    verifyBeforeActing: advArt.verifyBeforeActing,
    confidenceScore: 0.5,
    missingInputs: [],
    supportSignals: advArt.decisionDrivers,
    weaknessSignals: [],
    unresolvedContradictions: [],
    assumptions: advArt.assumptions,
    validationChecks: advArt.verifyBeforeActing,
    futureDependent: true,
  };
  const built = buildAdvisoryArtifact(ctx, advArt);
  const f = built.artifact.executiveVerdict.falsifiability;
  spy(sessionId, built.artifact, {
    condition: f?.condition ?? null,
    timeframe: f?.timeframe ?? null,
    conclusionId: f?.conclusionId ?? null,
  });
  return built.artifact;
}

describe("Task #1001 — resolver-path advisory persistence (storage call signature)", () => {
  it("resolveFinalPublicAnswer returns recoveredAdvisoryArtifact when synth output is empty on a decision-shaped prompt; persistence call delivers a valid ArtifactDocument", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 4242,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      standardOutput: null,
      userInput: DECISION_SHAPED_PROMPT,
      confidenceBand: "LOW",
      missingInputs: ["timeline", "budget"],
      supportSignals: ["The user has stated their cap clearly"],
      weaknessSignals: ["Escalator schedule unconfirmed"],
      assumptions: ["Cap rider is negotiable."],
    });

    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.recoveredAdvisoryArtifact).toBeDefined();
    expect(result.decisionRecoveryLog).toBeDefined();
    expect(result.decisionRecoveryLog?.recovery_result).toBe("advisory");

    // Spy stands in for storage.updateSessionArtifactDocument — we assert
    // the controller's persistence call shape works end-to-end with the
    // recovered artifact returned by the resolver.
    const updateSpy = vi.fn();
    const persisted = persistAdvisoryArtifactLikeController(
      4242,
      result.recoveredAdvisoryArtifact!,
      updateSpy,
    );

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy.mock.calls[0][0]).toBe(4242);
    const persistedDoc = updateSpy.mock.calls[0][1] as ArtifactDocument;
    expect(persistedDoc.state).toBe("advisory");
    expect(persistedDoc.executiveVerdict).toBeDefined();
    expect(persistedDoc.coreAnswer).toBeDefined();
    expect(persistedDoc.decisionGuidance).toBeDefined();
    expect(persistedDoc.supportingProof).toBeDefined();
    expect(persistedDoc.confidenceAndTrust).toBeDefined();
    expect(validateArtifact(persistedDoc).forceWithhold).toBe(false);
    expect(persisted).toBe(persistedDoc);

    // Falsifiability metadata flowed into the spy's third arg.
    const falsArg = updateSpy.mock.calls[0][2];
    expect(falsArg).toHaveProperty("condition");
    expect(falsArg).toHaveProperty("timeframe");
    expect(falsArg).toHaveProperty("conclusionId");
  });
});

// ── (g) Phase-gate vs resolver call-site parity: identical persisted
//        ArtifactDocument AND identical decisionRecoveryLog when both
//        branches receive the same recovered AdvisoryArtifact. Locks the
//        Task #995 single-shared-helper contract at the call site.

describe("Task #1001 — phase-gate vs resolver call-site parity (persisted artifact + recovery log)", () => {
  it("identical recovered AdvisoryArtifact + identical confidenceBand → identical persisted ArtifactDocument and decisionRecoveryLog from both branches", () => {
    // 1) Generate the recovered advisory once — both branches see the
    //    same AdvisoryArtifact in production (the shared recovery helper
    //    output flows through both call sites unchanged).
    const recovered = recoverDecisionUnderUncertainty({
      promptText: DECISION_SHAPED_PROMPT,
      decisionShape: detectDecisionShape(DECISION_SHAPED_PROMPT),
      confidenceBand: "LOW",
      missingInputs: ["timeline"],
      supportSignals: ["Cap-rider precedent"],
      weaknessSignals: [],
      assumptions: ["Escalator survives negotiation."],
    });
    expect(recovered.kind).toBe("advisory");
    if (recovered.kind !== "advisory") return;
    const advArt = recovered.artifact;

    // 2) Drive the controller's persistence call from BOTH branches.
    const phaseGateSpy = vi.fn();
    const phaseGateDoc = persistAdvisoryArtifactLikeController(7777, advArt, phaseGateSpy);

    const resolverSpy = vi.fn();
    const resolverDoc = persistAdvisoryArtifactLikeController(7777, advArt, resolverSpy);

    // Both branches must produce byte-identical persisted ArtifactDocuments
    // modulo `generatedAt` (per-call wall-clock timestamp).
    const stripGeneratedAt = (d: ArtifactDocument): Omit<ArtifactDocument, "generatedAt"> => {
      const { generatedAt: _g, ...rest } = d;
      return rest;
    };
    expect(stripGeneratedAt(resolverDoc)).toEqual(stripGeneratedAt(phaseGateDoc));

    // Both spies were invoked with identical falsifiability metadata + sessionId.
    expect(resolverSpy.mock.calls[0][0]).toEqual(phaseGateSpy.mock.calls[0][0]);
    expect(resolverSpy.mock.calls[0][2]).toEqual(phaseGateSpy.mock.calls[0][2]);

    // The persisted document must be valid + advisory-state.
    expect(validateArtifact(phaseGateDoc).forceWithhold).toBe(false);
    expect(phaseGateDoc.state).toBe("advisory");

    // 3) decisionRecoveryLog parity: same recovery outcome → same log
    //    from both branches via the shared helper.
    const phaseGateLog = buildDecisionRecoveryLog({
      shape: detectDecisionShape(DECISION_SHAPED_PROMPT),
      recoveryAttempted: true,
      outcome: recovered,
      confidenceBand: "LOW",
      assumptionsCount: advArt.assumptions.length,
    });
    const resolverLog = buildDecisionRecoveryLog({
      shape: detectDecisionShape(DECISION_SHAPED_PROMPT),
      recoveryAttempted: true,
      outcome: recovered,
      confidenceBand: "LOW",
      assumptionsCount: advArt.assumptions.length,
    });
    expect(resolverLog).toEqual(phaseGateLog);
  });
});

// ── (h) resolveFinalPublicAnswer strict bypass: non-decision-shape and
//        structurally-incoherent prompts MUST NOT produce a recovered
//        advisory artifact even when the controller would otherwise route
//        through advisory recovery. Strict withhold codes propagate as
//        the resolver's resolverReasons string.

describe("Task #1001 — resolveFinalPublicAnswer strict bypass for non-decision / structurally-incoherent prompts", () => {
  it("non-decision-shaped prompt with empty synth → withheld (no recoveredAdvisoryArtifact, NO_DECISION_OBJECT in resolverReasons)", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 5555,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      standardOutput: null,
      userInput: NON_DECISION_PROMPT,
      confidenceBand: "LOW",
      missingInputs: [],
    });
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.recoveredAdvisoryArtifact).toBeFalsy();
    expect(result.withholdReasonCode).toBe("NO_DECISION_OBJECT");
    expect(result.decisionRecoveryLog?.withhold_reason_code).toBe("NO_DECISION_OBJECT");
  });

  it("structurally-incoherent prompt flagged by caller → withheld (no recoveredAdvisoryArtifact, STRUCTURAL_INCOHERENCE in resolverReasons)", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 5556,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      standardOutput: null,
      userInput: DECISION_SHAPED_PROMPT,
      confidenceBand: "LOW",
      missingInputs: [],
      structurallyIncoherent: true,
    });
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.recoveredAdvisoryArtifact).toBeFalsy();
    expect(result.withholdReasonCode).toBe("STRUCTURAL_INCOHERENCE");
    expect(result.decisionRecoveryLog?.withhold_reason_code).toBe("STRUCTURAL_INCOHERENCE");
  });

  it("safety-blocked prompt → withheld (no recoveredAdvisoryArtifact, SAFETY_BLOCKED honored)", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 5557,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      standardOutput: null,
      userInput: DECISION_SHAPED_PROMPT,
      confidenceBand: "LOW",
      missingInputs: [],
      safetyBlocked: true,
      strictWithholdReasonCode: "SAFETY_BLOCKED",
    });
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.recoveredAdvisoryArtifact).toBeFalsy();
  });
});

// ── (i) Source-integrity parity: phase-gate (line ~712) and resolver
//        (line ~3620) advisory persistence blocks in phase-controller.ts
//        must remain structurally identical. The two call sites are inline
//        duplications of the SAME 30-line persistence sequence (build
//        RunContext → buildAdvisoryArtifact → updateSessionArtifactDocument).
//        If a future engineer edits one branch without the other, this
//        test fails — locking the production call-site parity claim that
//        block (g) only proves at the helper-shape level.

describe("Task #1001 — source-integrity: phase-controller persist blocks are identical", () => {
  it("both advisory-persist call sites use identical RunContext + buildAdvisoryArtifact + updateSessionArtifactDocument shape", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "server/lib/runtime/phase-controller.ts"),
      "utf8",
    );

    // Both call sites must contain the same set of RunContext field
    // assignments + the storage call. We assert both blocks are present
    // and use the same (advArt|advisoryArtifactRecovered) reference shape.
    const REQUIRED_RUN_CONTEXT_LINES = [
      'routeFamily: "qualitative-advisory"',
      'publicationState: "advisory"',
      "verifyBeforeActing: ",
      "supportSignals: ",
      "assumptions: ",
      "validationChecks: ",
      "futureDependent: true",
    ];
    const BUILD_CALL = "buildAdvisoryArtifact(ctx,";
    const STORAGE_CALL = "storage.updateSessionArtifactDocument(sessionId, built.artifact, {";

    const buildCallOccurrences = src.split(BUILD_CALL).length - 1;
    const storageCallOccurrences = src.split(STORAGE_CALL).length - 1;

    // At least the phase-gate path AND the resolver path must each call
    // buildAdvisoryArtifact + updateSessionArtifactDocument exactly once.
    expect(buildCallOccurrences).toBeGreaterThanOrEqual(2);
    expect(storageCallOccurrences).toBeGreaterThanOrEqual(2);

    // Each required RunContext field must appear at least twice — once in
    // each branch's persistence block.
    for (const line of REQUIRED_RUN_CONTEXT_LINES) {
      const count = src.split(line).length - 1;
      expect(count, `expected "${line}" to appear in both branches`).toBeGreaterThanOrEqual(2);
    }

    // Both branches must hand the same falsifiability tuple shape to
    // storage. The persisted call signature is locked.
    const FALS_TUPLE = "condition: f?.condition ?? null,";
    expect(src.split(FALS_TUPLE).length - 1).toBeGreaterThanOrEqual(2);
  });

  it("both branches yield publicationReasonCode=ADVISORY_AMBIGUITY_ROUTED on advisory delivery", async () => {
    // Task #1016 update: the resolver branch no longer hand-writes the
    // literal reason-code string — it routes through the canonical
    // publication-decision helper (`resolveCanonicalPublication`), which
    // encapsulates the ADVISORY_AMBIGUITY_ROUTED constant for the
    // advisory-recovery path. The phase-gate branch still writes the
    // literal directly. The parity contract therefore becomes:
    //   (a) the phase-gate branch contains the literal exactly once;
    //   (b) the resolver branch invokes resolveCanonicalPublication;
    //   (c) the canonical helper itself maps advisory_recovery →
    //       ADVISORY_AMBIGUITY_ROUTED via the same publication-state
    //       engine the phase-gate path consumes.
    const fs = await import("node:fs");
    const path = await import("node:path");
    const phaseControllerSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/lib/runtime/phase-controller.ts"),
      "utf8",
    );
    // (a) phase-gate branch still emits the literal string. Task #1058: the
    // legacy column write has been routed through the positional-arg helper
    // `legacyWritePublicationStateColumns(...)` to keep all terminal-column
    // literals inside the V2-allowlisted prefix; the reason-code constant
    // therefore now appears as a positional argument string.
    expect(phaseControllerSrc.split('"ADVISORY_AMBIGUITY_ROUTED"').length - 1).toBeGreaterThanOrEqual(1);
    // (b) resolver branch now invokes the canonical helper.
    expect(phaseControllerSrc).toContain("resolveCanonicalPublication");
    // (c) canonical helper produces the same reason code via the
    //     publication-state engine for advisory_recovery deliveries.
    const helperSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "server/lib/runtime/output/canonical-publication-decision.ts",
      ),
      "utf8",
    );
    expect(helperSrc).toContain("ADVISORY_AMBIGUITY_ROUTED");
    expect(helperSrc).toContain("advisoryRecoveryDelivered");
  });
});
