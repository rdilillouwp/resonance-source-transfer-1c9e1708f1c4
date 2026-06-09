/**
 * Task #849 — Unit tests for the DecisionState → R6
 * `certificateRequiredFields` projection helper.
 *
 * Covers:
 *  - Canonical schema pass: full DecisionState projects all 6
 *    canonical fields with non-empty values + numeric confidence.
 *  - Fallback chain correctness for `why`, `reversal_condition`,
 *    `next_action` (mirrors `decision-certificate-generator.
 *    buildValidatedFields`).
 *  - Missing field strictness: nullable string fields project to
 *    "" so R6's `stringNonEmpty` validator fails with the
 *    canonical "must be non-empty" reason.
 *  - Confidence omitted (not 0, not null) when
 *    `stability.confidenceScore` is null or non-finite — R6
 *    must then fail with "confidence must be a finite number
 *    in [0,1], got undefined".
 *  - Pure: no I/O, no side effects, deterministic.
 *  - Field key set matches `CERTIFICATE_FIELD_VALIDATORS` in the
 *    referee module exactly (no drift).
 */
import { describe, it, expect } from "vitest";
import {
  projectCertificateRequiredFields,
  normalizeConfidenceToFraction,
  CERTIFICATE_REQUIRED_FIELD_KEYS,
  verifyR6FieldsInPublicOutput,
  type R6OutputAlignmentResult,
} from "../../server/lib/runtime/certificate-required-fields";
import { CERTIFICATE_FIELD_VALIDATORS } from "../../server/lib/runtime/cross-phase-contradiction-referee";
import { decidePublicationState } from "../../server/lib/runtime/publication-state";
import type { DecisionState } from "../../server/lib/runtime/decision-state";

function baseState(overrides: Partial<DecisionState> = {}): DecisionState {
  const base: DecisionState = {
    sessionId: 1,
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
      confidenceScore: 0.78,
      stabilityVerdict: "stable",
      volatilityLevel: "low",
      reversalThreshold: "If seller drops price 8%+ or fixes roof",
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
      criticalActions: ["Send walk-away letter", "Notify broker"],
      commitmentVerdict: "executable",
      executionReadinessScore: 0.9,
      doThisNow: "Send walk-away letter today",
      doThisNext: "Notify broker tomorrow",
      doNotDo: null,
      checkpoint: null,
    },
    monitoring: {
      decisionStatus: "valid", requiredAction: "continue", timeSensitivity: "high",
      systemState: "stable", liveSignals: [], alertConditions: [], nextCheckpoint: null,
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
  };
  return { ...base, ...overrides } as DecisionState;
}

describe("Task #849 — projectCertificateRequiredFields", () => {
  it("projects a fully populated DecisionState into the canonical 6-field map", () => {
    const m = projectCertificateRequiredFields(baseState());
    expect(m.decision).toBe("Walk away from the deal");
    expect(m.primary_risk).toBe("Year-3 NOI declines below debt service");
    expect(m.why).toBe("Cap-rate floor must hold"); // dominantConstraint wins over `why`
    expect(m.reversal_condition).toBe("If seller drops price 8%+ or fixes roof");
    expect(m.next_action).toBe("Send walk-away letter today");
    expect(m.confidence).toBe(0.78);
  });

  it("`why` falls back to state.why when dominantConstraint is empty", () => {
    const m = projectCertificateRequiredFields(baseState({ dominantConstraint: null }));
    expect(m.why).toBe("Debt-service coverage falls under 1.10 by year 3");
  });

  it("`reversal_condition` falls back through criticalFailureMode → breakpoint", () => {
    const s = baseState({
      stability: { ...baseState().stability, reversalThreshold: null },
    });
    expect(projectCertificateRequiredFields(s).reversal_condition).toBe("Roof replacement before year 5");

    const s2 = baseState({
      stability: { ...baseState().stability, reversalThreshold: null },
      pressure: { ...baseState().pressure, criticalFailureMode: null },
    });
    expect(projectCertificateRequiredFields(s2).reversal_condition).toBe("Cap rate < 6.5%");
  });

  it("`next_action` falls back through doThisNext → criticalActions[0]", () => {
    const s = baseState({
      execution: { ...baseState().execution, doThisNow: null },
    });
    expect(projectCertificateRequiredFields(s).next_action).toBe("Notify broker tomorrow");

    const s2 = baseState({
      execution: { ...baseState().execution, doThisNow: null, doThisNext: null },
    });
    expect(projectCertificateRequiredFields(s2).next_action).toBe("Send walk-away letter");
  });

  it("missing string fields project to empty string (so R6 fails with `must be non-empty`)", () => {
    const s = baseState({
      finalDecision: null, primaryRisk: null, dominantConstraint: null, why: null,
      stability: { ...baseState().stability, reversalThreshold: null },
      pressure: { ...baseState().pressure, criticalFailureMode: null, breakpoint: null },
      execution: {
        ...baseState().execution,
        doThisNow: null, doThisNext: null, criticalActions: [],
      },
    });
    const m = projectCertificateRequiredFields(s);
    expect(m.decision).toBe("");
    expect(m.primary_risk).toBe("");
    expect(m.why).toBe("");
    expect(m.reversal_condition).toBe("");
    expect(m.next_action).toBe("");

    // Verify R6's per-field validators reject these with the canonical reason.
    for (const key of ["decision", "primary_risk", "why", "reversal_condition", "next_action"]) {
      const v = CERTIFICATE_FIELD_VALIDATORS.find(x => x.field === key)!;
      const r = v.validate((m as Record<string, unknown>)[key]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toMatch(/must be non-empty/);
    }
  });

  it("whitespace-only string fields are treated as missing", () => {
    const s = baseState({ finalDecision: "   \n  " });
    expect(projectCertificateRequiredFields(s).decision).toBe("");
  });

  it("confidence is OMITTED (not null, not 0) when the entire fallback chain is exhausted", () => {
    // Must null out confidenceScore AND stabilityVerdict AND resilienceScore to exhaust
    // the extended fallback chain (stabilityVerdict → resilienceScore → omit).
    const s = baseState({
      stability: { ...baseState().stability, confidenceScore: null, stabilityVerdict: null },
      pressure: { ...baseState().pressure, resilienceScore: null },
    });
    const m = projectCertificateRequiredFields(s);
    expect("confidence" in m).toBe(false);

    // R6 rejects undefined with the canonical "got undefined" reason.
    const v = CERTIFICATE_FIELD_VALIDATORS.find(x => x.field === "confidence")!;
    const r = v.validate((m as Record<string, unknown>).confidence);
    expect(r.ok).toBe(false);
  });

  it("confidence is OMITTED when confidenceScore is non-finite and all fallbacks are null", () => {
    // Non-finite score falls through to verdict/resilience; must also null those to omit.
    const noFallbacks = {
      stability: { ...baseState().stability, stabilityVerdict: null as unknown as "stable" },
      pressure: { ...baseState().pressure, resilienceScore: null },
    };
    const s = baseState({
      ...noFallbacks,
      stability: { ...noFallbacks.stability, confidenceScore: Number.POSITIVE_INFINITY },
    });
    expect("confidence" in projectCertificateRequiredFields(s)).toBe(false);

    const s2 = baseState({
      ...noFallbacks,
      stability: { ...noFallbacks.stability, confidenceScore: Number.NaN },
    });
    expect("confidence" in projectCertificateRequiredFields(s2)).toBe(false);
  });

  it("confidence falls back to stabilityVerdict when confidenceScore is null", () => {
    // When confidenceScore is null but stabilityVerdict is set, the verdict tier
    // supplies the confidence value: stable→0.80, conditional→0.50, unstable→0.25.
    const stable = baseState({
      stability: { ...baseState().stability, confidenceScore: null, stabilityVerdict: "stable" },
      pressure: { ...baseState().pressure, resilienceScore: null },
    });
    expect(projectCertificateRequiredFields(stable).confidence).toBeCloseTo(0.80);

    const conditional = baseState({
      stability: { ...baseState().stability, confidenceScore: null, stabilityVerdict: "conditional" },
      pressure: { ...baseState().pressure, resilienceScore: null },
    });
    expect(projectCertificateRequiredFields(conditional).confidence).toBeCloseTo(0.50);

    const unstable = baseState({
      stability: { ...baseState().stability, confidenceScore: null, stabilityVerdict: "unstable" },
      pressure: { ...baseState().pressure, resilienceScore: null },
    });
    expect(projectCertificateRequiredFields(unstable).confidence).toBeCloseTo(0.25);
  });

  it("null/undefined DecisionState yields empty canonical map (R6 fails strictly)", () => {
    const m1 = projectCertificateRequiredFields(null);
    const m2 = projectCertificateRequiredFields(undefined);
    for (const m of [m1, m2]) {
      expect(m.decision).toBe("");
      expect(m.primary_risk).toBe("");
      expect(m.why).toBe("");
      expect(m.reversal_condition).toBe("");
      expect(m.next_action).toBe("");
      expect("confidence" in m).toBe(false);
    }
  });

  it("is pure: same input produces deep-equal output across calls", () => {
    const s = baseState();
    const a = projectCertificateRequiredFields(s);
    const b = projectCertificateRequiredFields(s);
    expect(a).toEqual(b);
    expect(a).not.toBe(b); // different object identities
  });

  it("projection key set EXACTLY matches R6's CERTIFICATE_FIELD_VALIDATORS (no drift)", () => {
    const projectedKeys = new Set(CERTIFICATE_REQUIRED_FIELD_KEYS);
    const validatorKeys = new Set(CERTIFICATE_FIELD_VALIDATORS.map(v => v.field));
    expect(projectedKeys).toEqual(validatorKeys);
  });

  it("a fully populated DecisionState passes ALL R6 per-field validators", () => {
    const m = projectCertificateRequiredFields(baseState());
    for (const v of CERTIFICATE_FIELD_VALIDATORS) {
      const r = v.validate((m as Record<string, unknown>)[v.field]);
      expect(r.ok).toBe(true);
    }
  });
});

/**
 * Task #895 — Confidence scale normalization.
 *
 * Regression coverage for the Lodge at West Oaks withhold (session
 * 9998 → re-run session 10427): runtime stores `confidenceScore` on
 * a 0–100 percentage scale (e.g. `?? 100` fallback, High/Medium/Low →
 * 80/50/20), but R6's per-field validator requires the canonical
 * [0, 1] fraction. Pre-fix, the projection passed the raw 25 through,
 * R6 fired `confidence must be a finite number in [0,1], got 25`,
 * and the delivery gate withheld 30 KB+ of substantive output.
 */
describe("Task #895 — confidence scale normalization", () => {
  it("normalizes percentage-scale (1, 100] to [0, 1] fraction", () => {
    expect(normalizeConfidenceToFraction(25)).toBe(0.25);
    expect(normalizeConfidenceToFraction(50)).toBe(0.5);
    expect(normalizeConfidenceToFraction(80)).toBe(0.8);
    expect(normalizeConfidenceToFraction(100)).toBe(1);
  });

  it("passes through values already in [0, 1]", () => {
    expect(normalizeConfidenceToFraction(0)).toBe(0);
    expect(normalizeConfidenceToFraction(0.25)).toBe(0.25);
    expect(normalizeConfidenceToFraction(0.78)).toBe(0.78);
    expect(normalizeConfidenceToFraction(1)).toBe(1);
  });

  it("returns null for non-numeric, non-finite, negative, or >100 values", () => {
    expect(normalizeConfidenceToFraction(null)).toBeNull();
    expect(normalizeConfidenceToFraction(undefined)).toBeNull();
    expect(normalizeConfidenceToFraction("0.5")).toBeNull();
    expect(normalizeConfidenceToFraction(Number.NaN)).toBeNull();
    expect(normalizeConfidenceToFraction(Number.POSITIVE_INFINITY)).toBeNull();
    expect(normalizeConfidenceToFraction(Number.NEGATIVE_INFINITY)).toBeNull();
    expect(normalizeConfidenceToFraction(-0.01)).toBeNull();
    expect(normalizeConfidenceToFraction(100.01)).toBeNull();
    expect(normalizeConfidenceToFraction(250)).toBeNull();
  });

  it("Lodge regression: confidenceScore=25 projects to confidence=0.25 and PASSES R6", () => {
    const s = baseState({
      stability: { ...baseState().stability, confidenceScore: 25 },
    });
    const m = projectCertificateRequiredFields(s);
    expect(m.confidence).toBe(0.25);

    const v = CERTIFICATE_FIELD_VALIDATORS.find(x => x.field === "confidence")!;
    const r = v.validate(m.confidence);
    expect(r.ok).toBe(true);
  });

  it("confidenceScore=100 projects to confidence=1 and PASSES R6", () => {
    const s = baseState({
      stability: { ...baseState().stability, confidenceScore: 100 },
    });
    const m = projectCertificateRequiredFields(s);
    expect(m.confidence).toBe(1);
    const v = CERTIFICATE_FIELD_VALIDATORS.find(x => x.field === "confidence")!;
    expect(v.validate(m.confidence).ok).toBe(true);
  });

  it("out-of-range confidenceScore is OMITTED so R6 fails strictly (no silent default)", () => {
    // Out-of-range score falls through to stabilityVerdict/resilienceScore; must null those
    // too so the entire chain is exhausted and confidence is strictly omitted.
    const s = baseState({
      stability: { ...baseState().stability, confidenceScore: 250, stabilityVerdict: null },
      pressure: { ...baseState().pressure, resilienceScore: null },
    });
    const m = projectCertificateRequiredFields(s);
    expect("confidence" in m).toBe(false);
    const v = CERTIFICATE_FIELD_VALIDATORS.find(x => x.field === "confidence")!;
    expect(v.validate(m.confidence).ok).toBe(false);
  });

  it("a percentage-scale High-confidence DecisionState (80) passes ALL R6 validators", () => {
    const s = baseState({
      stability: { ...baseState().stability, confidenceScore: 80 },
    });
    const m = projectCertificateRequiredFields(s);
    for (const v of CERTIFICATE_FIELD_VALIDATORS) {
      expect(v.validate((m as Record<string, unknown>)[v.field]).ok).toBe(true);
    }
  });
});

/**
 * Task #1902 — Repair-cycle re-projection scenario.
 *
 * When a repair cycle ran (R3/R4 tonal drift), the decisionState in the DB
 * reflects the post-repair state. Re-projecting from this state produces
 * fresh fields. This describe block verifies that re-projection from a
 * complete post-repair DecisionState produces fields that pass ALL R6
 * validators (the key invariant the timing fix relies on).
 */
describe("Task #1902 — repair-cycle re-projection produces R6-passing fields", () => {
  it("complete post-repair decisionState produces fields that pass ALL R6 validators", () => {
    const postRepairState = baseState({
      finalDecision: "Proceed with phased rollout",
      primaryRisk: "Supply chain disruption in Q3",
      dominantConstraint: "Launch must not exceed $2M budget",
      stability: {
        ...baseState().stability,
        confidenceScore: 75,
        reversalThreshold: "If cost overrun exceeds 15%",
      },
      execution: {
        ...baseState().execution,
        doThisNow: "Secure vendor contracts this week",
        doThisNext: "Schedule Q3 milestone review",
      },
    });
    const m = projectCertificateRequiredFields(postRepairState);

    expect(m.decision).toBeTruthy();
    expect(m.primary_risk).toBeTruthy();
    expect(m.why).toBeTruthy();
    expect(m.reversal_condition).toBeTruthy();
    expect(m.next_action).toBeTruthy();
    expect(typeof m.confidence).toBe("number");

    for (const v of CERTIFICATE_FIELD_VALIDATORS) {
      const r = v.validate((m as Record<string, unknown>)[v.field]);
      expect(r.ok, `validator ${v.field} should pass on re-projected fields`).toBe(true);
    }
  });

  it("pre-repair state with stale/missing decisionState produces empty projection (R6 fires)", () => {
    const preRepairState = baseState({
      finalDecision: null as unknown as string,
      execution: {
        ...baseState().execution,
        doThisNow: null,
        doThisNext: null,
        criticalActions: [],
      },
    });
    const m = projectCertificateRequiredFields(preRepairState);
    expect(m.decision).toBe("");
    expect(m.next_action).toBe("");

    const decisionValidator = CERTIFICATE_FIELD_VALIDATORS.find(v => v.field === "decision")!;
    expect(decisionValidator.validate(m.decision).ok).toBe(false);
  });

  it("re-projection is pure — same decisionState always yields same fields (no side effects)", () => {
    const s = baseState();
    const run1 = projectCertificateRequiredFields(s);
    const run2 = projectCertificateRequiredFields(s);
    expect(run1).toEqual(run2);
    expect(run1).not.toBe(run2);
  });
});

/**
 * Task #1902 closure patch — verifyR6FieldsInPublicOutput unit tests.
 *
 * The output-alignment gate blocks R6 blocker removal when the projected
 * certificate fields are complete in decisionState but absent from the
 * public synthesized answer (R6_PROJECTION_OUTPUT_DESYNC scenario).
 *
 * Covers:
 *  (1) Complete fields + answer that contains them → aligned: true
 *  (2) Complete fields + answer that is semantically disconnected → aligned: false
 *  (3) Empty / too-short output → aligned: false for present fields
 *  (4) Regression: post-repair decisionState complete, R6 passes, but answer
 *      omits a required field → verifyR6FieldsInPublicOutput catches it →
 *      blocker must NOT be cleared → publication must not certify
 *  (5) Fields with too-few content words are skipped (no false positives)
 *  (6) Confidence (numeric) is excluded from the text-alignment check
 *  (7) Pure: same inputs yield same output
 */
describe("Task #1902 closure patch — verifyR6FieldsInPublicOutput (output-alignment gate)", () => {
  const ALIGNED_FIELDS = {
    decision: "Walk away from the lease deal immediately",
    why: "Year-three rent escalator exceeds the stated budget ceiling of twenty-five hundred",
    next_action: "Send walk-away letter to broker today",
    primary_risk: "Escalator pushes monthly payment above budget",
    reversal_condition: "If landlord agrees to cap year-three rent",
    confidence: 0.78,
  };

  // Synthesized output that contains the key content words from all fields.
  const ALIGNED_OUTPUT =
    "BOTTOM LINE: Walk away from the lease deal immediately. " +
    "WHAT MATTERS: The escalator pushes monthly payment above budget by year three, " +
    "exceeding the stated ceiling. " +
    "REVERSAL: If landlord agrees to cap year-three rent, reconsider. " +
    "NEXT STEP: Send walk-away letter to broker today. " +
    "The reasoning is that the escalator exceeds the budget ceiling of twenty-five hundred.";

  it("(1) fields present in output → aligned: true, no missing fields", () => {
    const result = verifyR6FieldsInPublicOutput(ALIGNED_FIELDS, ALIGNED_OUTPUT);
    expect(result.aligned).toBe(true);
    expect(result.missingFields).toHaveLength(0);
    expect(Object.keys(result.fieldResults).length).toBeGreaterThan(0);
  });

  it("(2) complete fields but answer is about a completely different topic → aligned: false", () => {
    const disconnectedOutput =
      "The history of Roman architecture spans several centuries. The Colosseum " +
      "was built in AD 70-80. Roman engineers pioneered concrete construction. " +
      "Aqueducts supplied water to major cities across the empire.";
    const result = verifyR6FieldsInPublicOutput(ALIGNED_FIELDS, disconnectedOutput);
    expect(result.aligned).toBe(false);
    expect(result.missingFields.length).toBeGreaterThan(0);
    expect(result.missingFields).toContain("decision");
  });

  it("(3) empty output → aligned: false for all present text fields", () => {
    const result = verifyR6FieldsInPublicOutput(ALIGNED_FIELDS, "");
    expect(result.aligned).toBe(false);
    expect(result.missingFields.length).toBeGreaterThan(0);
  });

  it("(3) short output below threshold → aligned: false", () => {
    const result = verifyR6FieldsInPublicOutput(ALIGNED_FIELDS, "Short.");
    expect(result.aligned).toBe(false);
  });

  it("(4) REGRESSION — post-repair decisionState complete + R6 passes but answer omits decision field → desync detected → blocker must stay → publication advisory not certified", () => {
    // This is the exact failure mode the closure patch guards against:
    // A repair cycle produces a new decisionState with a different decision
    // ("Walk away") but the synthesized answer still reflects the original
    // recommendation ("Sign the lease").
    const DESYNC_FIELDS = {
      decision: "Walk away from the lease immediately and reject the offer",
      why: "Year-three escalator violates the budget ceiling",
      next_action: "Send rejection letter to broker today",
      primary_risk: "Rent escalator pushes payment above stated budget",
      reversal_condition: "If landlord caps year-three rent at budget ceiling",
      confidence: 0.80,
    };
    // Synthesized answer still reflects pre-repair recommendation — omits
    // the post-repair decision content entirely.
    const STALE_ANSWER =
      "BOTTOM LINE: Sign the lease with a year-three escalator rider. " +
      "The monthly cost in years one and two remains within budget. " +
      "Negotiate a cap rider before signing. " +
      "The risk is manageable if the rider is in place.";

    const alignResult = verifyR6FieldsInPublicOutput(DESYNC_FIELDS, STALE_ANSWER);
    // "Walk away" is not in the stale "Sign the lease" answer.
    expect(alignResult.aligned).toBe(false);
    expect(alignResult.missingFields).toContain("decision");

    // Consequence: blocker stays → decidePublicationState with R6 in blockers →
    // advisory (not certified), even though R6's field-completeness check passes.
    const SUBSTANTIVE = "x".repeat(300);
    const pubDecision = decidePublicationState({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: DESYNC_FIELDS,
    });
    expect(pubDecision.state).not.toBe("certified");
  });

  it("(5) field with only stop words / short tokens → skipped, no false-positive desync", () => {
    // "ok" is 2 chars — below the 4-char content-word minimum, so the field is
    // effectively empty of content words and the check is skipped.
    const fields = {
      decision: "ok",
      why: "ok",
      next_action: "ok",
      primary_risk: "ok",
      reversal_condition: "ok",
      confidence: 0.5,
    };
    const result = verifyR6FieldsInPublicOutput(fields, "Something completely different is here.");
    // Fields with too-few content words are skipped, so no desync is reported.
    expect(result.aligned).toBe(true);
    expect(result.missingFields).toHaveLength(0);
  });

  it("(6) confidence (numeric) is excluded from text-alignment check", () => {
    const fieldsWithOnlyConfidence = {
      decision: "ok",
      why: "ok",
      next_action: "ok",
      primary_risk: "ok",
      reversal_condition: "ok",
      confidence: 0.99,
    };
    const result = verifyR6FieldsInPublicOutput(fieldsWithOnlyConfidence, "Totally unrelated output text here.");
    // confidence is numeric — never added to missingFields
    expect(result.missingFields).not.toContain("confidence");
  });

  it("(7) pure — same inputs always produce the same result", () => {
    const r1 = verifyR6FieldsInPublicOutput(ALIGNED_FIELDS, ALIGNED_OUTPUT);
    const r2 = verifyR6FieldsInPublicOutput(ALIGNED_FIELDS, ALIGNED_OUTPUT);
    expect(r1).toEqual(r2);
    expect(r1).not.toBe(r2);
  });
});
