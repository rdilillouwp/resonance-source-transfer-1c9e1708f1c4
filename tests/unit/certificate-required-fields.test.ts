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
} from "../../server/lib/runtime/certificate-required-fields";
import { CERTIFICATE_FIELD_VALIDATORS } from "../../server/lib/runtime/cross-phase-contradiction-referee";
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
