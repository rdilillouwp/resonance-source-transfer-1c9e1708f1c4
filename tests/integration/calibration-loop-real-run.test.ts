/**
 * Task #970 — End-to-end integration test: calibration correctly affects a
 * real run after a falsifiability resolution.
 *
 * The calibration loop has unit coverage at every isolated layer (contract
 * math, signal computation, profile aggregation, assembler integration).
 * What was missing: a test that exercises the loop end-to-end against the
 * real persistence layer AND proves diagnostically that calibration —
 * not some other downgrade path — is what changed the follow-up run.
 *
 *   1. Seed a "prior" session in a chosen context (unique routeFamily +
 *      adaptiveIntelligence shape) that produces a stable context_key.
 *   2. Persist N PENDING falsifiability records due NOW against that
 *      session.
 *   3. Run runFalsifiabilityEvaluatorTick — records resolve to INCONCLUSIVE
 *      and feed recordResolvedRunForCalibration → storage upsert.
 *   4. Verify decision_calibration_profiles row exists for the derived
 *      context_key with the expected resolved/inconclusive counts.
 *   5. Build a CONTROL follow-up via buildPublicResponseForSession in a
 *      DIFFERENT routeFamily (no seeded profile) → strongly_supported.
 *   6. Build the CALIBRATED follow-up via buildPublicResponseForSession
 *      in the SEEDED routeFamily → not_enough_signal.
 *   7. Drive the loaded profile through assemblePublicResponse with a
 *      fully-formed assessment carrying decisiveFactorCandidate +
 *      falsifiabilityCandidate so the verdict-bearing field-drop branch
 *      is observable end-to-end (control vs. calibrated).
 *   8. Assert no calibration metadata leakage in the calibrated payload.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { randomBytes } from "crypto";
import { storage } from "../../server/storage";
import { runFalsifiabilityEvaluatorTick } from "../../server/lib/falsifiability/evaluator";
import { buildPublicResponseForSession } from "../../server/lib/runtime/output/public-response-for-session";
import { assemblePublicResponseUnflagged, makePublicationAuthority } from "../../server/lib/runtime/output/public-response-assembler";
import {
  deriveContextKey,
  bucketEvidenceComposition,
  type CalibrationProfileSnapshot,
} from "@shared/calibration-contract";
import type {
  InternalAssessment,
  ReversibilityClass,
} from "@shared/canonical-types";

const SEED_RECORD_COUNT = 8; // > CALIBRATION_MIN_SAMPLES (5)

function makeAdaptiveIntelligence(opts: {
  strongGrounding: boolean;
}): Record<string, unknown> {
  return {
    evidenceCategories: ["assumptions", "assumptions", "inferred_patterns"],
    recommendedActionReversibility: "irreversible",
    topTwoCandidates: [
      {
        decision: "Proceed with option A",
        reasoning: "A has the lower downside under the stated constraints.",
        confidence: 0.62,
        passesValidation: true,
        decisiveFactor: "risk",
      },
      {
        decision: "Proceed with option B",
        reasoning: "B is faster but exposes more reversal risk.",
        confidence: 0.55,
        passesValidation: true,
        decisiveFactor: "timing",
      },
    ],
    groundingCoverageRatio: opts.strongGrounding ? 0.9 : 0.4,
    strongGroundingRatio: opts.strongGrounding ? 0.9 : 0.4,
    verificationFailures: 0,
    criticalUnverified: 0,
    contradictionSeverity: "none",
    conclusionStability: "stable",
    externalEvidenceRequiredAndMissing: false,
    missingCriticalInputs: [],
  };
}

async function seedSession(opts: {
  protocolId: number;
  routeFamily: string;
  strongGrounding: boolean;
  promptText?: string;
}): Promise<number> {
  const session = await storage.createSession({
    protocolId: opts.protocolId,
    provider: "openai",
    status: "in_progress",
    routeFamily: opts.routeFamily,
  });
  await storage.updateSessionAdaptiveIntelligence(
    session.id,
    makeAdaptiveIntelligence({ strongGrounding: opts.strongGrounding }),
  );
  await storage.updateSessionStandardOutput(
    session.id,
    "Baseline standard output for the calibration end-to-end loop test. " +
      "This text is long enough to satisfy any minimum-length guard the " +
      "storage layer enforces on the standard output column.",
  );
  await storage.updateSessionSynthesizedOutput(
    session.id,
    "Recommend proceeding with option A as the dominant constraint binds " +
      "the decision in that direction. The supporting evidence reconciles " +
      "with the constraint hierarchy and the risk profile of the alternative.",
  );
  await storage.createAuditLog({
    sessionId: session.id,
    action: "session_input",
    details: {
      prompt: opts.promptText ??
        "Should we proceed with option A given the binding cost constraint?",
    },
  });
  return session.id;
}

function fullyFormedStrongAssessment(opts: {
  withDisagreement: boolean;
}): InternalAssessment {
  // Composition deliberately chosen so the BASELINE path (no profile)
  // does NOT downgrade for any other reason: verified-heavy evidence
  // satisfies evidence-vs-posture coherence, decisiveFactor +
  // falsifiability satisfy passesNoForcedAnswer, and a reversible action
  // class avoids the irreversibility tie-break. Calibration is then the
  // only force that can lower posture in the seeded path.
  const a: InternalAssessment = {
    complexity: "moderate",
    answerability: "strong",
    supportSignals: ["Verified ledger reconciles with three independent feeds"],
    weaknessSignals: [],
    missingInputs: [],
    challengeFindings: [],
    decisiveFactorCandidate:
      "The dominant constraint binds in favor of option A.",
    scopeBoundaryCandidate: "Applies under the current quarter's cost ceiling.",
    evidenceCategories: ["verified_data", "verified_data", "verified_data"],
    recommendedActionReversibility: "reversible" as ReversibilityClass,
    falsifiabilityCandidate: {
      condition: "Cost ceiling moves above the binding threshold",
      timeframe: "30 days",
      expectedImpact: "Recommendation flips to option B.",
    },
  };
  if (opts.withDisagreement) {
    a.topTwoCandidates = [
      {
        decision: "Proceed with option A",
        reasoning: "A has the lower downside under the stated constraints.",
        confidence: 0.62,
        passesValidation: true,
        decisiveFactor: "risk",
      },
      {
        decision: "Proceed with option B",
        reasoning: "B is faster but exposes more reversal risk.",
        confidence: 0.55,
        passesValidation: true,
        decisiveFactor: "timing",
      },
    ];
  }
  return a;
}

async function loadProfileSnapshot(
  contextKey: string,
): Promise<CalibrationProfileSnapshot | null> {
  const row = await storage.getDecisionCalibrationProfile(contextKey);
  if (!row) return null;
  return {
    contextKey: row.contextKey,
    totalRuns: row.totalRuns,
    resolvedRuns: row.resolvedRuns,
    heldRate: row.heldRate,
    falsifiedRate: row.falsifiedRate,
    disagreementRate: row.disagreementRate,
    avgVerifiedRatio: row.avgVerifiedRatio,
    avgAssumptionsRatio: row.avgAssumptionsRatio,
    avgInferredRatio: row.avgInferredRatio,
    avgReversibilityClass: (row.avgReversibilityClass as ReversibilityClass | null) ?? null,
  };
}

describe("Task #970 — calibration loop affects a real follow-up run", () => {
  let protocolId: number;
  // Unique routeFamily per test run so the persisted profile row cannot
  // leak across invocations of the integration suite.
  const seededRouteFamily = `task970_seeded_${randomBytes(4).toString("hex")}`;
  const controlRouteFamily = `task970_control_${randomBytes(4).toString("hex")}`;
  let priorSessionId: number;
  let calibratedFollowUpId: number;
  let controlFollowUpId: number;
  let seededContextKey: string;
  let controlContextKey: string;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: `Task970 Calibration Loop Protocol ${seededRouteFamily}`,
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
    seededContextKey = deriveContextKey({
      decisionType: seededRouteFamily,
      evidence: { verified: 0, assumptions: 2 / 3, inferred: 1 / 3 },
      reversibility: "irreversible",
    });
    controlContextKey = deriveContextKey({
      decisionType: controlRouteFamily,
      evidence: { verified: 0, assumptions: 2 / 3, inferred: 1 / 3 },
      reversibility: "irreversible",
    });
    expect(seededContextKey).not.toEqual(controlContextKey);
  });

  it("seeds N resolved falsifiability records and writes a calibration profile", async () => {
    priorSessionId = await seedSession({
      protocolId,
      routeFamily: seededRouteFamily,
      strongGrounding: false,
    });

    expect(bucketEvidenceComposition({ verified: 0, assumptions: 2 / 3, inferred: 1 / 3 }))
      .toBe("assumption_heavy");

    // Pre-condition: no profile yet for either context_key.
    expect(await loadProfileSnapshot(seededContextKey)).toBeNull();
    expect(await loadProfileSnapshot(controlContextKey)).toBeNull();

    const dueAt = new Date(Date.now() - 60_000);
    for (let i = 0; i < SEED_RECORD_COUNT; i++) {
      const created = await storage.createFalsifiabilityRecord({
        runId: priorSessionId,
        verifyId: null,
        conditionText: `Reconciliation diverges on run ${i}`,
        timeframeText: "30 days",
        expectedImpactText: "Restated quarter close.",
        evaluationDueAt: dueAt,
        status: "PENDING",
        statementHash: `task970-${seededRouteFamily}-${i}`,
      });
      expect(created).toBeDefined();
    }

    const result = await runFalsifiabilityEvaluatorTick({
      now: () => Date.now(),
    });
    expect(result.considered).toBeGreaterThanOrEqual(SEED_RECORD_COUNT);
    expect(result.resolvedInconclusive).toBeGreaterThanOrEqual(SEED_RECORD_COUNT);
    expect(result.errors).toBe(0);

    const profile = await loadProfileSnapshot(seededContextKey);
    expect(profile).not.toBeNull();
    expect(profile!.resolvedRuns).toBeGreaterThanOrEqual(SEED_RECORD_COUNT);
    // Two top-two candidates → every resolved record contributes a
    // disagreement, so disagreement_rate is ~1.0.
    expect(profile!.disagreementRate).toBeGreaterThanOrEqual(0.9);
    // Evidence composition we seeded has zero verified data.
    expect(profile!.avgVerifiedRatio).toBeLessThanOrEqual(0.05);
    // Reversibility "average" must hold the most-cautious class.
    expect(profile!.avgReversibilityClass).toBe("irreversible");

    // The control context_key still has no profile — guarantees the
    // baseline assertion below is genuinely uncalibrated.
    expect(await loadProfileSnapshot(controlContextKey)).toBeNull();
  });

  it("control follow-up (no seeded profile) reaches strongly_supported via the production helper", async () => {
    controlFollowUpId = await seedSession({
      protocolId,
      routeFamily: controlRouteFamily,
      strongGrounding: true,
      promptText: "Control follow-up with no historical calibration profile.",
    });
    const baseline = await buildPublicResponseForSession(controlFollowUpId);
    expect(baseline).not.toBeNull();
    // No seeded profile at this context_key → calibration is a no-op
    // (sparse_data) and the strong generator's posture stands.
    expect(baseline!.confidencePosture).toBe("strongly_supported");
  });

  it("calibrated follow-up (seeded profile, same context_key) is downgraded to not_enough_signal", async () => {
    calibratedFollowUpId = await seedSession({
      protocolId,
      routeFamily: seededRouteFamily,
      strongGrounding: true,
      promptText: "Re-asking the same option-A vs option-B decision in the seeded context.",
    });
    const calibrated = await buildPublicResponseForSession(calibratedFollowUpId);
    expect(calibrated).not.toBeNull();
    // The same answerability inputs that drove the control to
    // strongly_supported now resolve to not_enough_signal — calibration
    // is the only difference in the inputs, so it is the cause.
    expect(calibrated!.confidencePosture).toBe("not_enough_signal");
    expect(calibrated!.confidencePosture).not.toBe("strongly_supported");
    expect(calibrated!.confidencePosture).not.toBe("useful_but_conditional");
  });

  it("calibration weakens decision strength end-to-end: decisiveFactor + falsifiability are dropped vs. control", async () => {
    // The orchestrator that buildPublicResponseForSession runs does not
    // currently propagate decisiveFactorCandidate / falsifiabilityCandidate
    // from adaptiveIntelligence onto the assessment, so the verdict-bearing
    // fields are observed by driving the assembler directly with a fully-
    // formed assessment + the profile loaded from real storage. The
    // profile read is the part that completes the loop end-to-end.
    const seededProfile = await loadProfileSnapshot(seededContextKey);
    expect(seededProfile).not.toBeNull();
    const controlProfile = await loadProfileSnapshot(controlContextKey);
    expect(controlProfile).toBeNull();

    const assessment = fullyFormedStrongAssessment({ withDisagreement: true });
    // Action verb required by passesNoForcedAnswer (heuristic) so the
    // baseline strong response is not collapsed by an unrelated rule.
    const answer = "Adopt option A and start execution this week; the dominant constraint binds.";

    // Control: no profile loaded → strong response retains its decisive
    // factor + falsifiability.
    const baseline = assemblePublicResponseUnflagged(
      assessment,
      answer,
      makePublicationAuthority("certified", null),
      { calibrationProfile: controlProfile },
    );
    expect(baseline.confidencePosture).toBe("strongly_supported");
    expect(baseline.decisiveFactor).toBeDefined();
    expect(baseline.falsifiability).toBeDefined();

    // Calibrated: same assessment + answer but with the seeded profile.
    // Calibration must cap posture AND strip the verdict-bearing fields.
    const calibrated = assemblePublicResponseUnflagged(
      assessment,
      answer,
      makePublicationAuthority("certified", null),
      { calibrationProfile: seededProfile },
    );
    expect(calibrated.confidencePosture).toBe("not_enough_signal");
    expect(calibrated.decisiveFactor).toBeUndefined();
    expect(calibrated.falsifiability).toBeUndefined();
  });

  it("tighten-downgrade: a qualified draft in the seeded context collapses to honest_failure", async () => {
    const seededProfile = await loadProfileSnapshot(seededContextKey);
    expect(seededProfile).not.toBeNull();
    const controlProfile = await loadProfileSnapshot(controlContextKey);
    expect(controlProfile).toBeNull();

    // Same baseline-defensive composition as the strong test, but
    // answerability=qualified so the draft posture is
    // useful_but_conditional. Calibration is then the only force that
    // can tighten it further.
    const qualifiedAssessment: InternalAssessment = {
      complexity: "moderate",
      answerability: "qualified",
      supportSignals: ["Reasonable historical pattern"],
      weaknessSignals: ["Limited verified data"],
      missingInputs: ["recent invoices"],
      challengeFindings: [],
      decisiveFactorCandidate:
        "The dominant constraint binds in favor of option A.",
      scopeBoundaryCandidate: "Applies under the current quarter's ceiling.",
      evidenceCategories: ["verified_data", "verified_data", "verified_data"],
      recommendedActionReversibility: "reversible" as ReversibilityClass,
    };
    const answer = "Adopt option A and continue monitoring weekly invoices.";

    // Control (no profile): qualified posture survives.
    const baseline = assemblePublicResponseUnflagged(
      qualifiedAssessment,
      answer,
      makePublicationAuthority("certified", null),
      { calibrationProfile: controlProfile },
    );
    expect(baseline.confidencePosture).toBe("useful_but_conditional");

    // Calibrated (seeded profile): the same qualified draft is collapsed
    // to honest_failure by the tightened-downgrade rule.
    const calibrated = assemblePublicResponseUnflagged(
      qualifiedAssessment,
      answer,
      makePublicationAuthority("certified", null),
      { calibrationProfile: seededProfile },
    );
    expect(calibrated.confidencePosture).toBe("not_enough_signal");
    expect(calibrated.confidencePosture).not.toBe("useful_but_conditional");
  });

  it("does not leak any calibration metadata into the user-facing payload", async () => {
    const response = await buildPublicResponseForSession(calibratedFollowUpId);
    expect(response).not.toBeNull();
    const r = response!;
    const serialized = JSON.stringify(r);

    expect(serialized).not.toMatch(/calibration/i);
    expect(serialized).not.toMatch(/context_key/i);
    expect(serialized).not.toMatch(/heldRate|falsifiedRate|disagreementRate/);
    expect(serialized).not.toMatch(/avgVerifiedRatio|avgAssumptionsRatio|avgInferredRatio/);
    expect(serialized).not.toContain("postureCap");
    expect(serialized).not.toContain("weakenDecisionStrength");
    expect(serialized).not.toContain("tightenDowngrade");

    for (const k of Object.keys(r)) {
      expect(k.toLowerCase()).not.toContain("calibration");
      expect(k.toLowerCase()).not.toContain("profile");
    }
  });
});
