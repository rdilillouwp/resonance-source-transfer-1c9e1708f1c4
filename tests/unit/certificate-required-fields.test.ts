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

  it("confidence is OMITTED (not null, not 0) when confidenceScore is null", () => {
    const s = baseState({
      stability: { ...baseState().stability, confidenceScore: null },
    });
    const m = projectCertificateRequiredFields(s);
    expect("confidence" in m).toBe(false);

    // R6 rejects undefined with the canonical "got undefined" reason.
    const v = CERTIFICATE_FIELD_VALIDATORS.find(x => x.field === "confidence")!;
    const r = v.validate((m as Record<string, unknown>).confidence);
    expect(r.ok).toBe(false);
  });

  it("confidence is OMITTED when confidenceScore is non-finite", () => {
    const s = baseState({
      stability: { ...baseState().stability, confidenceScore: Number.POSITIVE_INFINITY },
    });
    expect("confidence" in projectCertificateRequiredFields(s)).toBe(false);

    const s2 = baseState({
      stability: { ...baseState().stability, confidenceScore: Number.NaN },
    });
    expect("confidence" in projectCertificateRequiredFields(s2)).toBe(false);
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
