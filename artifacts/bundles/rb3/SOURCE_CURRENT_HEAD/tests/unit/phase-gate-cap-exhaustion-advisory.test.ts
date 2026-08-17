// Task #1809 — Unit tests for the cap-exhaustion advisory path in the
// phase-gate. The cap-exhaustion block now routes through
// recoverDecisionUnderUncertainty with synthesizedOutput wired in so that
// pickLean RC-B can derive a non-canned recommendedAction from the
// synthesis body, consistent with the 4 primary call sites wired in #1806.
import { describe, expect, it } from "vitest";
import {
  recoverDecisionUnderUncertainty,
  CANNED_LEAN_FALLBACK,
} from "../../server/lib/runtime/decision-recovery";
import { detectDecisionShape } from "../../shared/decision-recovery-contract";

// A substantive synthesizedOutput body simulating what the run produced
// before cap-exhaustion fired.
const SUBSTANTIVE_SYNTH =
  "BOTTOM LINE: You should negotiate the acquisition offer rather than walk away immediately. " +
  "The 4x valuation is below market for your growth trajectory, but a complete rejection risks " +
  "losing the deal entirely. A structured counter at 6x with earnout provisions anchored to " +
  "12-month post-close performance is the standard approach in this range. " +
  "Validate your burn rate and runway before entering counter-offer discussions.";

const DECISION_PROMPT =
  "We just received an acquisition offer at 4x revenue. I think we're worth 8x. Do I negotiate or walk?";

describe("Task #1809 — cap-exhaustion recoverDecisionUnderUncertainty with synthesizedOutput", () => {
  it("produces a non-canned recommendedAction when synthesizedOutput is substantive", () => {
    const shape = detectDecisionShape(DECISION_PROMPT);
    const outcome = recoverDecisionUnderUncertainty({
      promptText: DECISION_PROMPT,
      ...(shape ? { decisionShape: shape } : {}),
      confidenceBand: "LOW",
      missingInputs: [],
      synthesizedOutput: SUBSTANTIVE_SYNTH,
    });
    expect(outcome.kind).toBe("advisory");
    if (outcome.kind === "advisory") {
      expect(outcome.artifact.recommendedAction).not.toBe(CANNED_LEAN_FALLBACK);
      expect(outcome.artifact.recommendedAction.length).toBeGreaterThan(10);
    }
  });

  it("falls back to CANNED_LEAN_FALLBACK when synthesizedOutput is absent", () => {
    const shape = detectDecisionShape(DECISION_PROMPT);
    const outcome = recoverDecisionUnderUncertainty({
      promptText: DECISION_PROMPT,
      ...(shape ? { decisionShape: shape } : {}),
      confidenceBand: "LOW",
      missingInputs: [],
    });
    expect(outcome.kind).toBe("advisory");
    if (outcome.kind === "advisory") {
      expect(outcome.artifact.recommendedAction).toBe(CANNED_LEAN_FALLBACK);
    }
  });

  it("RC-B extracts from BOTTOM LINE section when present", () => {
    const synthWithBottomLine =
      "BOTTOM LINE: Negotiate with a structured counter-offer at 6x revenue. " +
      "Additional analysis follows below with supporting evidence.";
    const shape = detectDecisionShape(DECISION_PROMPT);
    const outcome = recoverDecisionUnderUncertainty({
      promptText: DECISION_PROMPT,
      ...(shape ? { decisionShape: shape } : {}),
      confidenceBand: "LOW",
      missingInputs: [],
      synthesizedOutput: synthWithBottomLine,
    });
    expect(outcome.kind).toBe("advisory");
    if (outcome.kind === "advisory") {
      expect(outcome.artifact.recommendedAction).not.toBe(CANNED_LEAN_FALLBACK);
    }
  });

  it("RC-B falls through to first sentence when no BOTTOM LINE header", () => {
    const synthNoHeader =
      "Negotiating from a position of clarity is the correct approach here. " +
      "The 4x offer undervalues growth trajectory by at least 30 percent based on comparable exits. " +
      "A structured counter anchored to trailing ARR multiples is standard for this deal size.";
    const shape = detectDecisionShape(DECISION_PROMPT);
    const outcome = recoverDecisionUnderUncertainty({
      promptText: DECISION_PROMPT,
      ...(shape ? { decisionShape: shape } : {}),
      confidenceBand: "LOW",
      missingInputs: [],
      synthesizedOutput: synthNoHeader,
    });
    expect(outcome.kind).toBe("advisory");
    if (outcome.kind === "advisory") {
      expect(outcome.artifact.recommendedAction).not.toBe(CANNED_LEAN_FALLBACK);
    }
  });

  it("still returns withhold NO_DECISION_OBJECT for non-decision prompts even with synthesizedOutput", () => {
    const outcome = recoverDecisionUnderUncertainty({
      promptText: "The capital of Germany",
      confidenceBand: "LOW",
      missingInputs: [],
      synthesizedOutput: SUBSTANTIVE_SYNTH,
    });
    expect(outcome.kind).toBe("withhold");
    if (outcome.kind === "withhold") {
      expect(outcome.reasonCode).toBe("NO_DECISION_OBJECT");
    }
  });
});
