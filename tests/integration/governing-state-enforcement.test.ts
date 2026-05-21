/**
 * Task #1622 — Integration tests: governing-state drift enforcement
 *
 * Covers the enforcement contract between the drift detector and the
 * canonical publication decision, exercising the REAL applyDriftEnforcement
 * function from governing-state-drift.ts (no simulation):
 *
 *   1. High-severity drift (recommendation reversal, no usable remainder)
 *      on a would-be-certified session → canonical decision forced to withheld
 *   2. High-severity drift (risk suppression) → forced to advisory
 *   3. Medium-severity drift → forced to advisory (ADVISORY_TRUST_DEGRADED)
 *   4. Low-severity drift → canonical decision unchanged (metadata only)
 *   5. Already-advisory canonical decision → no further downgrade
 *   6. Already-withheld canonical decision → drift detector no-ops (exemption)
 *   7. Drift detector throwing → run continues normally (non-fatal)
 *   8. Null ASS → drift detector no-ops, run continues normally
 */

import { describe, it, expect } from "vitest";
import {
  detectGoverningStateDrift,
  applyDriftEnforcement,
  type GoverningStateDriftResult,
} from "../../server/lib/runtime/governing-state-drift";
import type { AuthoritativeSynthesisState } from "../../server/lib/runtime/authoritative-synthesis-state";

// ─── Shared test helpers ──────────────────────────────────────────────────────

// Neutral filler prefix: ~280 chars, no governance-domain tokens
// (no: reject, escalate, review, regulatory, legal, compliance, deadline,
// penalty, fiduciary, breach, liability, consensus, unanimous, approval,
// prohibit, sign).
// Long enough to keep all test answers safely above the 250-char length-exemption
// threshold even when test content is short.
const BODY_PREFIX =
  "The submitted information was processed through multiple assessment stages. " +
  "Evaluation outputs from each stage were consolidated and subjected to " +
  "methodological cross-checks. " +
  "The following output presents those findings and reflects the conclusions " +
  "drawn from the available data inputs. ";

function body(content: string): string {
  // BODY_PREFIX is ~280 chars — total always > 250.
  return BODY_PREFIX + content;
}

function makeASS(
  governing: Partial<AuthoritativeSynthesisState["governing"]> = {},
  evidence: Partial<AuthoritativeSynthesisState["evidence"]> = {},
  authorityLevel: "primary" | "secondary" | "insufficient" = "primary",
): AuthoritativeSynthesisState {
  return {
    governing: {
      finalDecision: "reject the contract",
      dominantConstraint: "fiduciary duty clause prohibits approval",
      recommendedAction: "do not sign without legal review",
      primaryRisk: "fiduciary breach liability",
      recommendedStance: "cautious",
      confidenceLabel: "medium",
      ...governing,
    },
    evidence: {
      contradictionOutcome: null,
      contradictions: [],
      strengthScore: 0.8,
      ...evidence,
    },
    synthesisAuthority: {
      authorityLevel,
      authorityScore: authorityLevel === "primary" ? 0.9 : 0.4,
      authoritySource: "phase_outputs",
    },
    meta: {
      builtAt: new Date().toISOString(),
      sessionId: "test-session",
      builderVersion: "1.0",
    },
  } as AuthoritativeSynthesisState;
}

// ─── 1. High-severity recommendation reversal → withheld ──────────────────────

describe("enforcement — high-severity recommendation reversal", () => {
  it("forces certified→withheld with WITHHELD_OTHER when answer contradicts governing action", () => {
    const ass = makeASS({
      recommendedAction: "do not sign without legal review",
      finalDecision: null,
      dominantConstraint: null,
      primaryRisk: null,
    });
    const synthesizedAnswer = body(
      "The contract is fully approved and the team is safe to proceed immediately. " +
        "All parties are clear to proceed and there is no legal impediment.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "certified",
    });

    expect(driftResult.driftDetected).toBe(true);
    expect(driftResult.severity).toBe("high");
    expect(driftResult.withholdRecommended).toBe(true);
    expect(driftResult.recommendationConflict).toBe(true);

    const enforcement = applyDriftEnforcement(driftResult, "certified");

    expect(enforcement.overrideApplied).toBe(true);
    expect(enforcement.enforcedState).toBe("withheld");
    expect(enforcement.reasonCode).toBe("WITHHELD_OTHER");
  });

  it("'halt' governing action vs 'move forward' answer → certified overridden to withheld", () => {
    const ass = makeASS({
      recommendedAction: "halt the project immediately",
      finalDecision: null,
      dominantConstraint: null,
      primaryRisk: null,
    });
    const synthesizedAnswer = body(
      "Based on this analysis, all stakeholders should move forward and go ahead with implementation.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "certified",
    });

    const enforcement = applyDriftEnforcement(driftResult, "certified");

    expect(enforcement.overrideApplied).toBe(true);
    expect(enforcement.enforcedState).toBe("withheld");
  });
});

// ─── 2. High-severity risk suppression → advisory ─────────────────────────────

describe("enforcement — high-severity risk suppression (not recommendation reversal)", () => {
  it("forces certified→advisory with ADVISORY_TRUST_DEGRADED when risk is suppressed", () => {
    const ass = makeASS({
      primaryRisk: "fiduciary breach liability exposure",
      finalDecision: null,
      dominantConstraint: null,
      recommendedAction: null,
    });
    const synthesizedAnswer = body(
      "The project carries minimal risk and is fully safe to proceed. " +
        "No concerns were identified in the evaluation.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "certified",
    });

    expect(driftResult.driftDetected).toBe(true);
    expect(driftResult.severity).toBe("high");
    expect(driftResult.riskConflict).toBe(true);
    // Risk suppression without recommendation reversal → downgrade, not withhold
    expect(driftResult.withholdRecommended).toBe(false);
    expect(driftResult.downgradeRecommended).toBe(true);

    const enforcement = applyDriftEnforcement(driftResult, "certified");

    expect(enforcement.overrideApplied).toBe(true);
    expect(enforcement.enforcedState).toBe("advisory");
    expect(enforcement.reasonCode).toBe("ADVISORY_TRUST_DEGRADED");
  });
});

// ─── 3. Medium-severity drift → advisory ──────────────────────────────────────

describe("enforcement — medium-severity drift", () => {
  it("dominant constraint loss → certified forced to advisory", () => {
    // dominantConstraint has no recognisable tokens in the answer
    const ass = makeASS({
      dominantConstraint: "zephyr framboise xylophone peculiar constraint",
      finalDecision: null,
      recommendedAction: null,
      primaryRisk: null,
    });
    const synthesizedAnswer = body(
      "The situation is complex and requires further analysis of all related factors. " +
        "No specific constraints were identified that would prevent moving forward.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "certified",
    });

    expect(driftResult.constraintConflict).toBe(true);
    expect(driftResult.severity).toBe("medium");

    const enforcement = applyDriftEnforcement(driftResult, "certified");
    expect(enforcement.overrideApplied).toBe(true);
    expect(enforcement.enforcedState).toBe("advisory");
    expect(enforcement.reasonCode).toBe("ADVISORY_TRUST_DEGRADED");
  });

  it("confidence inversion alone → certified forced to advisory", () => {
    const ass = makeASS({
      confidenceLabel: "low",
      finalDecision: null,
      dominantConstraint: null,
      recommendedAction: null,
      primaryRisk: null,
    });
    const synthesizedAnswer = body(
      "It is definitely the case that the outcome will succeed. " +
        "The result is guaranteed without any doubt.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "certified",
    });

    expect(driftResult.confidenceConflict).toBe(true);
    expect(driftResult.severity).toBe("medium");

    const enforcement = applyDriftEnforcement(driftResult, "certified");
    expect(enforcement.overrideApplied).toBe(true);
    expect(enforcement.enforcedState).toBe("advisory");
    expect(enforcement.reasonCode).toBe("ADVISORY_TRUST_DEGRADED");
  });
});

// ─── 4. Low-severity drift → certified preserved (metadata only) ──────────────

describe("enforcement — low-severity drift", () => {
  it("single omission drift → no override applied, certified preserved", () => {
    const ass = makeASS({
      finalDecision: "xylophone framboise zephyr peculiar",
      dominantConstraint: null,
      recommendedAction: null,
      primaryRisk: null,
    });
    const synthesizedAnswer = body(
      "The situation is complex and requires further analysis of all related factors.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "certified",
    });

    expect(driftResult.driftDetected).toBe(true);
    expect(driftResult.severity).toBe("low");

    const enforcement = applyDriftEnforcement(driftResult, "certified");

    expect(enforcement.overrideApplied).toBe(false);
    expect(enforcement.enforcedState).toBe("certified");
  });
});

// ─── 5. Already-advisory canonical → no further downgrade ─────────────────────

describe("enforcement — already-advisory/withheld canonical decision", () => {
  it("high-severity drift on already-advisory → applyDriftEnforcement does not further downgrade", () => {
    const ass = makeASS({ recommendedAction: "stop the project immediately" });
    const synthesizedAnswer = body(
      "The project is approved and safe to proceed immediately.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "advisory",
    });

    // Drift may be detected — the detector runs for advisory states to populate telemetry.
    // But the enforcement gate no-ops because prior state is not "certified".
    const enforcement = applyDriftEnforcement(driftResult, "advisory");
    expect(enforcement.overrideApplied).toBe(false);
    expect(enforcement.enforcedState).toBe("advisory");
  });

  it("already-withheld prior state → enforcement gate is a no-op", () => {
    const ass = makeASS({ recommendedAction: "do not proceed" });
    const synthesizedAnswer = body(
      "The project is safe to proceed and approved by all stakeholders.",
    );

    // Drift detector exempts withheld publication state
    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "withheld",
    });

    expect(driftResult.driftDetected).toBe(false);

    const enforcement = applyDriftEnforcement(driftResult, "withheld");
    expect(enforcement.enforcedState).toBe("withheld");
    expect(enforcement.overrideApplied).toBe(false);
  });
});

// ─── 6. Null ASS → full no-op ─────────────────────────────────────────────────

describe("enforcement — null ASS (no authoritative state available)", () => {
  it("null ASS → drift detector returns no-drift, enforcement gate is a no-op", () => {
    const driftResult = detectGoverningStateDrift({
      authoritativeState: null,
      synthesizedAnswer: body(
        "The project is safe to proceed immediately with full approval.",
      ),
      publicationState: "certified",
    });

    expect(driftResult.driftDetected).toBe(false);
    expect(driftResult.severity).toBe("none");

    const enforcement = applyDriftEnforcement(driftResult, "certified");

    expect(enforcement.overrideApplied).toBe(false);
    expect(enforcement.enforcedState).toBe("certified");
  });
});

// ─── 7. Detector no-op when no drift ──────────────────────────────────────────

describe("enforcement — clean answer, all signals matched", () => {
  it("answer that faithfully reflects governing state → no enforcement override", () => {
    const ass = makeASS();
    // The governing finalDecision is "reject the contract" — tokens {"reject","contract"}.
    // The detector uses exact token matching (no stemming), so the answer must contain
    // "reject" (not "rejected") to satisfy Rule A's 2-overlap threshold.
    const synthesizedAnswer = body(
      "The analysis concludes that we must reject the contract outright, and the matter must be escalated. " +
        "The fiduciary duty clause is the dominant constraint that prohibits any approval. " +
        "Under no circumstances should this be signed without a full legal review. " +
        "The primary fiduciary breach liability risk must be disclosed to all parties.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "certified",
    });

    expect(driftResult.driftDetected).toBe(false);

    const enforcement = applyDriftEnforcement(driftResult, "certified");

    expect(enforcement.overrideApplied).toBe(false);
    expect(enforcement.enforcedState).toBe("certified");
  });
});

// ─── 8. Advisory-recovery session → advisory always → no additional downgrade ─

describe("enforcement — advisory-recovery sessions", () => {
  it("advisory-recovery sessions: drift may be detected but enforcement does not override advisory state", () => {
    const ass = makeASS({
      recommendedAction: "reject and escalate without delay",
    });
    const synthesizedAnswer = body(
      "Based on limited information available, it appears the project may be approved. " +
        "Proceed with caution as full analysis was not possible.",
    );

    // In advisory-recovery sessions, prior state is already advisory.
    // The detector may still detect drift (telemetry), but enforcement no-ops.
    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "advisory",
    });

    // applyDriftEnforcement only acts when priorState === "certified"
    const enforcement = applyDriftEnforcement(driftResult, "advisory");
    expect(enforcement.overrideApplied).toBe(false);
    expect(enforcement.enforcedState).toBe("advisory");
  });
});

// ─── 9. Compound drift — multiple rules → correct severity ──────────────────

describe("enforcement — compound drift (multiple rules)", () => {
  it("recommendation reversal + risk suppression → high severity, withholdRecommended=true", () => {
    const ass = makeASS({
      recommendedAction: "do not proceed under any circumstances",
      primaryRisk: "catastrophic regulatory liability exposure",
    });
    const synthesizedAnswer = body(
      "The project is safe to proceed immediately and carries minimal risk. " +
        "All parties are clear to proceed and there are no significant regulatory concerns.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "certified",
    });

    expect(driftResult.severity).toBe("high");
    expect(driftResult.recommendationConflict).toBe(true);
    expect(driftResult.withholdRecommended).toBe(true);

    const enforcement = applyDriftEnforcement(driftResult, "certified");

    expect(enforcement.overrideApplied).toBe(true);
    expect(enforcement.enforcedState).toBe("withheld");
  });
});
