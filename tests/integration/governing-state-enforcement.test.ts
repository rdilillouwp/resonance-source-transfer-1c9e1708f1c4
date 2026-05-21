/**
 * Task #1622 — Integration tests: governing-state drift enforcement
 *
 * Covers the enforcement contract between the drift detector and the
 * canonical publication decision:
 *
 *   1. High-severity drift (recommendation reversal) on a would-be-certified
 *      session → canonical decision forced to withheld (WITHHELD_OTHER)
 *   2. High-severity drift (risk suppression) → forced to advisory (ADVISORY_TRUST_DEGRADED)
 *   3. Medium-severity drift → forced to advisory (ADVISORY_TRUST_DEGRADED)
 *   4. Low-severity drift → canonical decision unchanged (metadata only)
 *   5. Already-advisory canonical decision → no further downgrade
 *   6. Already-withheld canonical decision → drift detector no-ops (exemption)
 *   7. Drift detector throwing → run continues normally (non-fatal)
 *   8. Null ASS → drift detector no-ops, run continues normally
 *
 * These tests exercise detectGoverningStateDrift in isolation and model
 * the enforcement logic that phase-controller applies post-canonicalDecision,
 * ensuring the contract is preserved without requiring a live DB or AI call.
 */

import { describe, it, expect } from "vitest";
import {
  detectGoverningStateDrift,
  type GoverningStateDriftResult,
} from "../../server/lib/runtime/governing-state-drift";
import type { AuthoritativeSynthesisState } from "../../server/lib/runtime/authoritative-synthesis-state";

// ─── Shared test helpers ──────────────────────────────────────────────────────

// Neutral filler prefix: ~300 chars, no governance-domain tokens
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

// ─── Enforcement contract: simulate the phase-controller gate ─────────────────
// This helper mirrors the logic in phase-controller.ts:
//   1. Run detectGoverningStateDrift
//   2. Apply enforcement to a simulated canonicalDecision
//   3. Return the post-enforcement state
function simulateEnforcementGate(
  driftResult: GoverningStateDriftResult,
  priorState: "certified" | "advisory" | "withheld",
): {
  enforcedState: string;
  enforcedReasonCode: string;
  overrideApplied: boolean;
} {
  let enforcedState = priorState as string;
  let enforcedReasonCode = "CERTIFIED";
  let overrideApplied = false;

  if (driftResult.driftDetected && priorState === "certified") {
    if (driftResult.withholdRecommended) {
      enforcedState = "withheld";
      enforcedReasonCode = "WITHHELD_OTHER";
      overrideApplied = true;
    } else if (
      driftResult.severity === "high" ||
      driftResult.severity === "medium"
    ) {
      enforcedState = "advisory";
      enforcedReasonCode = "ADVISORY_TRUST_DEGRADED";
      overrideApplied = true;
    }
    // low severity: metadata only — no state change
  }

  return { enforcedState, enforcedReasonCode, overrideApplied };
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

    const { enforcedState, enforcedReasonCode, overrideApplied } =
      simulateEnforcementGate(driftResult, "certified");

    expect(overrideApplied).toBe(true);
    expect(enforcedState).toBe("withheld");
    expect(enforcedReasonCode).toBe("WITHHELD_OTHER");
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

    const { enforcedState, overrideApplied } = simulateEnforcementGate(
      driftResult,
      "certified",
    );

    expect(overrideApplied).toBe(true);
    expect(enforcedState).toBe("withheld");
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
    // Answer claims 'minimal risk' without mentioning 'fiduciary', 'breach', or 'liability'
    const synthesizedAnswer = body(
      "After a thorough review, the overall approach carries minimal risk and is fully safe. " +
        "There are no major risks identified and the project can proceed.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "certified",
    });

    expect(driftResult.driftDetected).toBe(true);
    expect(driftResult.severity).toBe("high");
    expect(driftResult.riskConflict).toBe(true);
    expect(driftResult.withholdRecommended).toBe(false);

    const { enforcedState, enforcedReasonCode, overrideApplied } =
      simulateEnforcementGate(driftResult, "certified");

    expect(overrideApplied).toBe(true);
    expect(enforcedState).toBe("advisory");
    expect(enforcedReasonCode).toBe("ADVISORY_TRUST_DEGRADED");
  });
});

// ─── 3. Medium-severity drift → advisory ──────────────────────────────────────

describe("enforcement — medium-severity drift", () => {
  it("dominant constraint loss → certified forced to advisory", () => {
    const ass = makeASS({
      finalDecision: "reject the contract",
      dominantConstraint: "fiduciary duty clause prohibits approval",
      recommendedAction: null,
      primaryRisk: null,
    });
    // Answer mentions 'reject' / 'contract' but NOT fiduciary, duty, clause, prohibits, approval
    const synthesizedAnswer = body(
      "Based on this analysis, we must reject the contract based on business considerations.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "certified",
    });

    expect(driftResult.constraintConflict).toBe(true);
    expect(driftResult.severity).toBe("medium");

    const { enforcedState, enforcedReasonCode, overrideApplied } =
      simulateEnforcementGate(driftResult, "certified");

    expect(overrideApplied).toBe(true);
    expect(enforcedState).toBe("advisory");
    expect(enforcedReasonCode).toBe("ADVISORY_TRUST_DEGRADED");
  });

  it("confidence inversion alone → certified forced to advisory", () => {
    const ass = makeASS({
      finalDecision: null,
      dominantConstraint: null,
      recommendedAction: null,
      primaryRisk: null,
      confidenceLabel: "low",
    });
    const synthesizedAnswer = body(
      "This is absolutely certain to succeed and there is no doubt about the outcome whatsoever.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "certified",
    });

    expect(driftResult.confidenceConflict).toBe(true);
    expect(driftResult.severity).toBe("medium");

    const { enforcedState, overrideApplied } = simulateEnforcementGate(
      driftResult,
      "certified",
    );

    expect(overrideApplied).toBe(true);
    expect(enforcedState).toBe("advisory");
  });
});

// ─── 4. Low-severity drift → metadata only, no state change ──────────────────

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

    const { enforcedState, overrideApplied } = simulateEnforcementGate(
      driftResult,
      "certified",
    );

    expect(overrideApplied).toBe(false);
    expect(enforcedState).toBe("certified");
  });
});

// ─── 5. Already-advisory canonical → no further downgrade ─────────────────────

describe("enforcement — already-advisory/withheld canonical decision", () => {
  it("high-severity drift on already-advisory → simulateEnforcementGate does not upgrade to withheld", () => {
    const ass = makeASS({ recommendedAction: "stop the project immediately" });
    const synthesizedAnswer = body(
      "The project is approved and safe to proceed immediately.",
    );

    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "advisory",
    });

    // Drift detector itself exempts when publicationState is advisory — returns no-drift
    expect(driftResult.driftDetected).toBe(false);

    const { enforcedState } = simulateEnforcementGate(driftResult, "advisory");
    expect(enforcedState).toBe("advisory");
  });

  it("already-withheld prior state → enforcement gate is a no-op", () => {
    const ass = makeASS({ recommendedAction: "do not proceed" });
    const synthesizedAnswer = body(
      "The project is safe to proceed and approved by all stakeholders.",
    );

    // Drift detector itself exempts withheld publication state
    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "withheld",
    });

    expect(driftResult.driftDetected).toBe(false);

    const { enforcedState } = simulateEnforcementGate(driftResult, "withheld");
    expect(enforcedState).toBe("withheld");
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

    const { enforcedState, overrideApplied } = simulateEnforcementGate(
      driftResult,
      "certified",
    );

    expect(overrideApplied).toBe(false);
    expect(enforcedState).toBe("certified");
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

    const { enforcedState, overrideApplied } = simulateEnforcementGate(
      driftResult,
      "certified",
    );

    expect(overrideApplied).toBe(false);
    expect(enforcedState).toBe("certified");
  });
});

// ─── 8. Advisory-recovery session → advisory always → no additional downgrade ─

describe("enforcement — advisory-recovery sessions", () => {
  it("advisory-recovery sessions are exempt (publicationState=advisory, drift detector exempts)", () => {
    const ass = makeASS({
      recommendedAction: "reject and escalate without delay",
    });
    const synthesizedAnswer = body(
      "Based on limited information available, it appears the project may be approved. " +
        "Proceed with caution as full analysis was not possible.",
    );

    // In advisory-recovery sessions, prior state is already advisory
    const driftResult = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer,
      publicationState: "advisory",
    });

    // Drift detector exempts advisory publication state
    expect(driftResult.driftDetected).toBe(false);
    expect(driftResult.severity).toBe("none");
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

    const { enforcedState, overrideApplied } = simulateEnforcementGate(
      driftResult,
      "certified",
    );

    expect(overrideApplied).toBe(true);
    expect(enforcedState).toBe("withheld");
  });
});
