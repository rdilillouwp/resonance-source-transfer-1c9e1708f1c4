/**
 * Task #897 follow-up — 5 high-signal tests for the certificate
 * normalizer + R6 / publication-state pipeline.
 *
 * These tests cover the surgical fix that prevents the Lodge-class
 * failure where a substantive synthesized answer was withheld
 * because the synthesizer emitted confidence on the 0..100 scale.
 */
import { describe, it, expect } from "vitest";
import {
  normalizeConfidence,
  normalizeCertificateFields,
} from "../../server/lib/runtime/certificate-normalizer";
import {
  buildSnapshotForTest,
  evaluateR6,
} from "../../server/lib/runtime/cross-phase-contradiction-referee";
import { decidePublicationState } from "../../server/lib/runtime/publication-state";

const SUBSTANTIVE_OUTPUT = "x".repeat(800);

const completeFields = {
  decision: "Buy the property at the listed price",
  primary_risk: "Roof replacement within five years",
  why: "Cap rate of 7.2% comfortably clears 6.5% threshold",
  reversal_condition: "Cap rate falls below 6.5%",
  next_action: "Notify broker tomorrow morning",
};

describe("Task #897 follow-up — certificate normalization & publication", () => {
  // ── Test 1 — confidence normalization ───────────────────────────────────
  it("normalizes confidence = 25 to 0.25 (and is not withheld in publication)", () => {
    expect(normalizeConfidence(25).value).toBeCloseTo(0.25);
    expect(normalizeConfidence("25").value).toBeCloseTo(0.25);
    expect(normalizeConfidence("25%").value).toBeCloseTo(0.25);
    expect(normalizeConfidence(0.25).value).toBeCloseTo(0.25);
    expect(normalizeConfidence(1).value).toBe(1);
    expect(normalizeConfidence(0).value).toBe(0);

    const result = normalizeCertificateFields({
      ...completeFields,
      confidence: 25,
    });
    expect(result.fields.confidence).toBeCloseTo(0.25);
    expect(result.changed).toBe(true);

    // After normalization, R6 has no field failures and publication
    // resolves to certified (not withheld).
    const snap = buildSnapshotForTest({
      certificateApplicable: true,
      certificateFields: result.fields as Record<string, unknown>,
    });
    const r6 = evaluateR6(snap);
    expect(r6.fired).toBe(false);

    const decision = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: result.fields,
    });
    expect(decision.state).toBe("certified");
  });

  // ── Test 2 — Lodge-style regression ─────────────────────────────────────
  it("Lodge-style regression: substantive answer + confidence 25 publishes (not withheld) and the synthesized answer is preserved", () => {
    // The synthesizer emits confidence on the wrong scale.
    const projectedRaw = { ...completeFields, confidence: 25 };
    const normalized = normalizeCertificateFields(projectedRaw);

    // R6 sees normalized fields → does not fire.
    const snap = buildSnapshotForTest({
      certificateApplicable: true,
      certificateFields: normalized.fields as Record<string, unknown>,
    });
    const r6 = evaluateR6(snap);
    expect(r6.fired).toBe(false);

    const decision = decidePublicationState({
      refereeBlockingRules: [], // R6 did not fire
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: normalized.fields,
    });
    expect(decision.state).not.toBe("withheld");
    expect(["certified", "advisory"]).toContain(decision.state);
    // Reason is the success reason, not a withhold reason.
    expect(decision.reasonCode).toBe("CERTIFIED");
  });

  // ── Test 3 — true contradiction still blocks ────────────────────────────
  it("a real cross-phase contradiction still WITHHOLDS regardless of normalization", () => {
    const normalized = normalizeCertificateFields({
      ...completeFields,
      confidence: 25,
    });
    const decision = decidePublicationState({
      // R2 = constraint inversion = real contradiction (non-R6 blocker)
      refereeBlockingRules: ["R2_CONSTRAINT_INVERSION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: normalized.fields,
    });
    expect(decision.state).toBe("withheld");
    expect(decision.reasonCode).toBe("WITHHELD_CROSS_PHASE_CONTRADICTION");
  });

  // ── Test 4 — missing answer still blocks ────────────────────────────────
  it("missing or trivial synthesized output still WITHHOLDS even with clean certificate fields", () => {
    const normalized = normalizeCertificateFields({
      ...completeFields,
      confidence: 0.85,
    });
    const decisionEmpty = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: null,
      certificateFields: normalized.fields,
    });
    expect(decisionEmpty.state).toBe("withheld");
    expect(decisionEmpty.reasonCode).toBe("WITHHELD_MISSING_CORE_OUTPUT");

    const decisionShort = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: "too short",
      certificateFields: normalized.fields,
    });
    expect(decisionShort.state).toBe("withheld");
  });

  // ── Test 5 — malformed confidence preserves the answer ─────────────────
  it("malformed confidence ('unknown') drops to null, preserves the answer, and publishes as ADVISORY (not generic apology)", () => {
    const normalized = normalizeCertificateFields({
      ...completeFields,
      confidence: "unknown",
    });
    expect(normalized.fields.confidence).toBeUndefined();
    expect(normalized.issues[0]?.code).toBe("confidence_unparseable");

    // R6 fires only on confidence (the certificate-quality issue).
    const snap = buildSnapshotForTest({
      certificateApplicable: true,
      certificateFields: normalized.fields as Record<string, unknown>,
    });
    const r6 = evaluateR6(snap);
    expect(r6.fired).toBe(true);
    const failed = (r6.evidence as { failed?: string[] }).failed ?? [];
    expect(failed).toEqual(["confidence"]);

    // Publication: only R6 fired AND core fields are present
    // → ADVISORY, with the synthesized answer preserved (not replaced).
    const decision = decidePublicationState({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: normalized.fields,
    });
    expect(decision.state).toBe("advisory");
    expect(decision.reasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(decision.advisoryEligible).toBe(true);
  });
});
