import { describe, it, expect } from "vitest";
import { applySynthesisCorrectionLayer } from "../lib/runtime/synthesis-correction-layer";
import type { DecisionState } from "../lib/runtime/decision-state";
import { DecisionTerminalState } from "../lib/runtime/decision-state";

function buildBaseState(overrides: Partial<DecisionState> = {}): DecisionState {
  return {
    sessionId: 1,
    inputType: "decision",
    decisionMode: "binary",
    userInstructionFlags: {
      wantsExploration: false,
      wantsDirectAnswer: true,
      prohibitsAssumptions: false,
      requiresEvidence: false,
      isFollowUp: false,
    },
    finalDecision: "Accept the offer.",
    rejectedAlternative: "Wait for a better offer.",
    dominantConstraint: "time pressure",
    dominantConstraintCanonical: null,
    activeConstraints: ["time pressure", "financial risk"],
    resolvedConstraints: ["time pressure"],
    primaryRisk: "You lose negotiating leverage if the seller finds another buyer within 48 hours.",
    why: null,
    constraintSelection: {
      candidates: [
        { constraint: "time pressure", category: "temporal", source: "extracted" },
        { constraint: "financial risk", category: "financial", source: "extracted" },
      ],
      eliminations: [
        { round: 1, winner: "time pressure", loser: "financial risk", reason: "Time pressure dominates because deadline is fixed" },
      ],
      dominant: "time pressure",
      selectionReason: "Fixed deadline overrides financial flexibility",
      discarded: ["financial risk"],
      tieBreakUsed: false,
      crossValidationPassed: true,
      reselectionTriggered: false,
      reselectionReason: null,
      originalDominant: null,
      newDominant: null,
    },
    baselineContrastLine: null,
    assumptionStatus: { assumptions: [] },
    stability: {
      confidenceScore: 0.8,
      stabilityVerdict: "stable",
      volatilityLevel: "low",
      reversalThreshold: "If deadline extends past Friday.",
      contradictionCount: 0,
    },
    pressure: {
      pressureVerdict: "resilient",
      resilienceScore: 0.85,
      criticalFailureMode: null,
      breakpoint: null,
    },
    execution: {
      executionObjective: "Finalize the offer acceptance.",
      criticalActions: ["Sign the contract"],
      commitmentVerdict: "executable",
      executionReadinessScore: 0.9,
      doThisNow: "Sign the contract today.",
      doThisNext: "Notify your attorney by end of day.",
      doNotDo: "Do not reopen negotiation.",
      checkpoint: "Contract signed by Friday.",
    },
    monitoring: {
      decisionStatus: "valid",
      requiredAction: "continue",
      timeSensitivity: "high",
      systemState: "stable",
      liveSignals: [],
      alertConditions: [],
      nextCheckpoint: null,
    },
    authority: {
      decisionLocked: false,
      lockPhase: null,
      overrideTriggered: false,
      overrideReason: null,
      overrideSourcePhase: null,
    },
    metadata: {
      routeProfile: "standard",
      phasesExecuted: 5,
      phasesBlocked: 0,
      repairsApplied: [],
      hiddenCognitionStored: true,
      publicDeliveryGenerated: false,
      userInput: "Should I accept this job offer with a 48-hour deadline?",
    },
    overrideAuditTrail: [],
    ...overrides,
  };
}

describe("Output Psychological Sharpening (#391)", () => {
  describe("(a) dependency/child critical-window scenario", () => {
    it("produces single-sentence fields with no hedging language", () => {
      const state = buildBaseState({
        finalDecision: "Enroll the child in the closer school now.",
        dominantConstraint: "enrollment window closes in 3 days",
        activeConstraints: ["enrollment window closes in 3 days", "commute distance", "curriculum quality"],
        primaryRisk: "You lose the enrollment spot if you delay past the 3 day window.",
        stability: {
          confidenceScore: 0.8,
          stabilityVerdict: "stable",
          volatilityLevel: "low",
          reversalThreshold: "If the school extends enrollment past 3 days.",
          contradictionCount: 0,
        },
        constraintSelection: {
          candidates: [
            { constraint: "enrollment window closes in 3 days", category: "temporal", source: "extracted" },
            { constraint: "commute distance", category: "logistical", source: "extracted" },
          ],
          eliminations: [{ round: 1, winner: "enrollment window closes in 3 days", loser: "commute distance", reason: "Deadline is irreversible" }],
          dominant: "enrollment window closes in 3 days",
          selectionReason: "Enrollment window is a hard cutoff",
          discarded: ["commute distance", "curriculum quality"],
          tieBreakUsed: false,
          crossValidationPassed: true,
          reselectionTriggered: false,
          reselectionReason: null,
          originalDominant: null,
          newDominant: null,
        },
        metadata: {
          routeProfile: "standard",
          phasesExecuted: 5,
          phasesBlocked: 0,
          repairsApplied: [],
          hiddenCognitionStored: true,
          publicDeliveryGenerated: false,
          userInput: "Should I enroll my kid in the closer school? The window closes in 3 days.",
        },
      });

      const result = applySynthesisCorrectionLayer(state);
      expect(result.success).toBe(true);
      expect(result.output).toBeTruthy();

      const hedgingWords = ["perhaps", "maybe", "might", "could potentially", "it seems", "generally"];
      for (const hedge of hedgingWords) {
        expect(result.output!.toLowerCase()).not.toContain(hedge);
      }

      if (result.correctedFields) {
        for (const field of ["decision", "primaryRisk", "why", "whatWouldMakeThisWrong", "doThisNext"] as const) {
          const val = result.correctedFields[field];
          if (val.trim()) {
            const sentenceCount = val.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 0).length;
            expect(sentenceCount).toBeLessThanOrEqual(1);
          }
        }
      }
    });

    it("does not leak discarded constraints into WHY field", () => {
      const state = buildBaseState({
        finalDecision: "Enroll the child in the closer school now.",
        dominantConstraint: "enrollment window closes in 3 days",
        why: "The enrollment window closes in 3 days and commute distance matters.",
        constraintSelection: {
          candidates: [
            { constraint: "enrollment window closes in 3 days", category: "temporal", source: "extracted" },
            { constraint: "commute distance", category: "logistical", source: "extracted" },
          ],
          eliminations: [{ round: 1, winner: "enrollment window closes in 3 days", loser: "commute distance", reason: "Deadline is irreversible" }],
          dominant: "enrollment window closes in 3 days",
          selectionReason: "Hard cutoff",
          discarded: ["commute distance"],
          tieBreakUsed: false,
          crossValidationPassed: true,
          reselectionTriggered: false,
          reselectionReason: null,
          originalDominant: null,
          newDominant: null,
        },
        metadata: {
          routeProfile: "standard",
          phasesExecuted: 5,
          phasesBlocked: 0,
          repairsApplied: [],
          hiddenCognitionStored: true,
          publicDeliveryGenerated: false,
          userInput: "Should I enroll my kid in the closer school?",
        },
      });

      const result = applySynthesisCorrectionLayer(state);
      if (result.correctedFields) {
        expect(result.correctedFields.why.toLowerCase()).not.toContain("commute distance");
      }
    });
  });

  describe("(b) financial-only scenario", () => {
    it("produces decisive output without advisory language", () => {
      const state = buildBaseState({
        finalDecision: "Sell the stock position today.",
        dominantConstraint: "30-day trailing stop triggered",
        activeConstraints: ["30-day trailing stop triggered", "tax implications"],
        primaryRisk: "You lose money if the stock rebounds after you sell.",
        constraintSelection: {
          candidates: [
            { constraint: "30-day trailing stop triggered", category: "financial", source: "extracted" },
            { constraint: "tax implications", category: "financial", source: "extracted" },
          ],
          eliminations: [{ round: 1, winner: "30-day trailing stop triggered", loser: "tax implications", reason: "Stop-loss is a pre-committed rule" }],
          dominant: "30-day trailing stop triggered",
          selectionReason: "Pre-committed rule overrides tax optimization",
          discarded: ["tax implications"],
          tieBreakUsed: false,
          crossValidationPassed: true,
          reselectionTriggered: false,
          reselectionReason: null,
          originalDominant: null,
          newDominant: null,
        },
        stability: {
          confidenceScore: 0.85,
          stabilityVerdict: "stable",
          volatilityLevel: "low",
          reversalThreshold: "If the stock reaches a price above your trailing stop within 30 days.",
          contradictionCount: 0,
        },
        execution: {
          executionObjective: "Execute the sell order.",
          criticalActions: ["Place market sell order"],
          commitmentVerdict: "executable",
          executionReadinessScore: 0.95,
          doThisNow: "Submit the sell order by end of today.",
          doThisNext: "Submit the sell order by end of today.",
          doNotDo: "Do not set a new trailing stop on the same position.",
          checkpoint: "Order confirmed before close.",
        },
        metadata: {
          routeProfile: "standard",
          phasesExecuted: 5,
          phasesBlocked: 0,
          repairsApplied: [],
          hiddenCognitionStored: true,
          publicDeliveryGenerated: false,
          userInput: "My 30-day trailing stop just triggered on my stock. Should I sell?",
        },
      });

      const result = applySynthesisCorrectionLayer(state);
      expect(result.success).toBe(true);
      expect(result.output).toBeTruthy();

      const advisoryPatterns = ["you might want to", "it would be wise to", "you should consider", "it's worth noting"];
      for (const pattern of advisoryPatterns) {
        expect(result.output!.toLowerCase()).not.toContain(pattern);
      }
    });
  });

  describe("(c) reversal-heavy scenario", () => {
    it("ensures reversal is concrete with number or binary event", () => {
      const state = buildBaseState({
        finalDecision: "Sign the 2-year lease.",
        dominantConstraint: "current rent is 40% below market rate",
        activeConstraints: ["current rent is 40% below market rate", "neighborhood safety concerns"],
        primaryRisk: "You lose flexibility if comparable rents drop after you sign the 2-year lease.",
        stability: {
          confidenceScore: 0.7,
          stabilityVerdict: "conditional",
          volatilityLevel: "medium",
          reversalThreshold: "If comparable rents drops below your locked rate within 2 years.",
          contradictionCount: 0,
        },
        constraintSelection: {
          candidates: [
            { constraint: "current rent is 40% below market rate", category: "financial", source: "extracted" },
            { constraint: "neighborhood safety concerns", category: "safety", source: "extracted" },
          ],
          eliminations: [{ round: 1, winner: "current rent is 40% below market rate", loser: "neighborhood safety concerns", reason: "Financial commitment is binding" }],
          dominant: "current rent is 40% below market rate",
          selectionReason: "Binding financial commitment",
          discarded: ["neighborhood safety concerns"],
          tieBreakUsed: false,
          crossValidationPassed: true,
          reselectionTriggered: false,
          reselectionReason: null,
          originalDominant: null,
          newDominant: null,
        },
        metadata: {
          routeProfile: "standard",
          phasesExecuted: 5,
          phasesBlocked: 0,
          repairsApplied: [],
          hiddenCognitionStored: true,
          publicDeliveryGenerated: false,
          userInput: "Should I sign a 2-year lease when rent is 40% below market rate?",
        },
      });

      const result = applySynthesisCorrectionLayer(state);
      expect(result.success).toBe(true);

      if (result.correctedFields) {
        const reversal = result.correctedFields.whatWouldMakeThisWrong;
        if (reversal.trim()) {
          const hasConcreteMarker = /\d/.test(reversal) || /\b(if|when|unless)\b/i.test(reversal);
          expect(hasConcreteMarker).toBe(true);
        }
      }
    });
  });

  describe("(d) sparse-input scenario", () => {
    it("caps confidence appropriately for missing tradeoff data", () => {
      const state = buildBaseState({
        finalDecision: "Go with option A.",
        dominantConstraint: "deadline",
        activeConstraints: ["deadline"],
        primaryRisk: "You miss the deadline if you wait.",
        constraintSelection: {
          candidates: [{ constraint: "deadline", category: "temporal", source: "extracted" }],
          eliminations: [],
          dominant: "deadline",
          selectionReason: "Only constraint",
          discarded: [],
          tieBreakUsed: false,
          crossValidationPassed: true,
          reselectionTriggered: false,
          reselectionReason: null,
          originalDominant: null,
          newDominant: null,
        },
        stability: {
          confidenceScore: 0.5,
          stabilityVerdict: "conditional",
          volatilityLevel: "medium",
          reversalThreshold: null,
          contradictionCount: 0,
        },
        metadata: {
          routeProfile: "standard",
          phasesExecuted: 3,
          phasesBlocked: 2,
          repairsApplied: [],
          hiddenCognitionStored: true,
          publicDeliveryGenerated: false,
          userInput: "Should I go with A?",
        },
      });

      const result = applySynthesisCorrectionLayer(state);
      if (result.correctedFields) {
        expect(["Low", "Medium"]).toContain(result.correctedFields.confidence);
        expect(result.correctedFields.confidence).not.toBe("High");
      }
    });
  });

  describe("(e) tie-break / instability scenario", () => {
    it("caps confidence to Medium when tie-break was used", () => {
      const state = buildBaseState({
        finalDecision: "Take the morning flight.",
        dominantConstraint: "arrival time",
        activeConstraints: ["arrival time", "ticket cost"],
        primaryRisk: "You pay $200 more if the afternoon flight drops in price within 24 hours.",
        constraintSelection: {
          candidates: [
            { constraint: "arrival time", category: "temporal", source: "extracted" },
            { constraint: "ticket cost", category: "financial", source: "extracted" },
          ],
          eliminations: [{ round: 1, winner: "arrival time", loser: "ticket cost", reason: "Tie-break: arrival time selected by recency" }],
          dominant: "arrival time",
          selectionReason: "Tie-break applied",
          discarded: ["ticket cost"],
          tieBreakUsed: true,
          crossValidationPassed: true,
          reselectionTriggered: false,
          reselectionReason: null,
          originalDominant: null,
          newDominant: null,
        },
        stability: {
          confidenceScore: 0.6,
          stabilityVerdict: "conditional",
          volatilityLevel: "medium",
          reversalThreshold: "If afternoon flight price drops below $300.",
          contradictionCount: 1,
        },
        metadata: {
          routeProfile: "standard",
          phasesExecuted: 5,
          phasesBlocked: 0,
          repairsApplied: [],
          hiddenCognitionStored: true,
          publicDeliveryGenerated: false,
          userInput: "Should I take the morning or afternoon flight?",
        },
      });

      const result = applySynthesisCorrectionLayer(state);
      if (result.correctedFields) {
        expect(["Low", "Medium"]).toContain(result.correctedFields.confidence);
        expect(result.correctedFields.confidence).not.toBe("High");
      }
    });

    it("caps confidence to Low when instability is detected", () => {
      const state = buildBaseState({
        finalDecision: "Take the morning flight.",
        dominantConstraint: "arrival time",
        activeConstraints: ["arrival time", "ticket cost"],
        primaryRisk: "You pay $200 more if the afternoon flight drops in price within 24 hours.",
        constraintSelection: {
          candidates: [
            { constraint: "arrival time", category: "temporal", source: "extracted" },
            { constraint: "ticket cost", category: "financial", source: "extracted" },
          ],
          eliminations: [{ round: 1, winner: "arrival time", loser: "ticket cost", reason: "Slight edge" }],
          dominant: "arrival time",
          selectionReason: "Marginal preference",
          discarded: ["ticket cost"],
          tieBreakUsed: false,
          crossValidationPassed: true,
          reselectionTriggered: false,
          reselectionReason: null,
          originalDominant: null,
          newDominant: null,
        },
        stability: {
          confidenceScore: 0.3,
          stabilityVerdict: "unstable",
          volatilityLevel: "high",
          reversalThreshold: null,
          contradictionCount: 3,
        },
        metadata: {
          routeProfile: "standard",
          phasesExecuted: 5,
          phasesBlocked: 0,
          repairsApplied: [],
          hiddenCognitionStored: true,
          publicDeliveryGenerated: false,
          userInput: "Should I take the morning or afternoon flight?",
        },
      });

      const result = applySynthesisCorrectionLayer(state);
      if (result.correctedFields) {
        expect(result.correctedFields.confidence).toBe("Low");
      }
    });
  });

  describe("structural enforcement", () => {
    it("strips hedging words from decision field", () => {
      const state = buildBaseState({
        finalDecision: "Perhaps accept the offer.",
        primaryRisk: "You might lose leverage if the seller finds another buyer.",
      });

      const result = applySynthesisCorrectionLayer(state);
      if (result.correctedFields) {
        expect(result.correctedFields.decision.toLowerCase()).not.toContain("perhaps");
        const corrections = result.corrections.join(" ").toLowerCase();
        expect(corrections).toContain("banned language");
      }
    });

    it("rejects multi-sentence fields and regenerates from state", () => {
      const state = buildBaseState({
        finalDecision: "Accept the offer. This is the best option. Don't wait.",
      });

      const result = applySynthesisCorrectionLayer(state);
      if (result.correctedFields) {
        const decisionSentences = result.correctedFields.decision.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 0);
        expect(decisionSentences.length).toBeLessThanOrEqual(1);
      }
    });

    it("handles empty state gracefully with best-effort or hard-fail", () => {
      const state = buildBaseState({
        finalDecision: "",
        primaryRisk: "",
        why: "",
        dominantConstraint: null,
        activeConstraints: [],
        constraintSelection: null,
        execution: {
          executionObjective: null,
          criticalActions: [],
          commitmentVerdict: null,
          executionReadinessScore: null,
          doThisNow: null,
          doThisNext: null,
          doNotDo: null,
          checkpoint: null,
        },
        stability: {
          confidenceScore: null,
          stabilityVerdict: null,
          volatilityLevel: null,
          reversalThreshold: null,
          contradictionCount: 0,
        },
        metadata: {
          routeProfile: null,
          phasesExecuted: 0,
          phasesBlocked: 0,
          repairsApplied: [],
          hiddenCognitionStored: false,
          publicDeliveryGenerated: false,
          userInput: "",
        },
      });

      const result = applySynthesisCorrectionLayer(state);
      if (result.hardFail) {
        expect(result.success).toBe(false);
        expect(result.hardFailReason).toBeDefined();
      } else {
        expect(result.correctedFields).toBeDefined();
        expect(result.corrections.length).toBeGreaterThan(0);
      }
    });

    it("records banned language corrections when hedging words are present", () => {
      const state = buildBaseState({
        finalDecision: "Potentially accept the offer.",
        primaryRisk: "You could possibly lose leverage if the seller finds another buyer within 48 hours.",
      });

      const result = applySynthesisCorrectionLayer(state);
      const hasBannedCorrection = result.corrections.some(c => c.includes("banned language") || c.includes("removed internal language"));
      expect(hasBannedCorrection).toBe(true);
    });

    it("detects advisory language patterns and strips them", () => {
      const state = buildBaseState({
        finalDecision: "You might want to accept the offer.",
      });

      const result = applySynthesisCorrectionLayer(state);
      if (result.correctedFields) {
        expect(result.correctedFields.decision.toLowerCase()).not.toContain("you might want to");
      }
    });

    it("flags reversal that does not demonstrate pairwise sufficiency against next-best constraint", () => {
      const state = buildBaseState({
        finalDecision: "Accept the offer.",
        dominantConstraint: "deadline pressure from employer",
        primaryRisk: "You lose the offer if you delay past the 48 hour deadline.",
        stability: {
          confidenceScore: 0.8,
          stabilityVerdict: "stable",
          volatilityLevel: "low",
          reversalThreshold: "The deadline pressure from employer expires within 48 hours.",
          contradictionCount: 0,
        },
        constraintSelection: {
          candidates: [
            { constraint: "deadline pressure from employer", category: "temporal", source: "extracted" },
            { constraint: "competing salary benchmarking data", category: "financial", source: "extracted" },
          ],
          eliminations: [{ round: 1, winner: "deadline pressure from employer", loser: "competing salary benchmarking data", reason: "Deadline is fixed" }],
          dominant: "deadline pressure from employer",
          selectionReason: "Fixed deadline",
          discarded: ["competing salary benchmarking data"],
          tieBreakUsed: false,
          crossValidationPassed: true,
          reselectionTriggered: false,
          reselectionReason: null,
          originalDominant: null,
          newDominant: null,
        },
        metadata: {
          routeProfile: "standard",
          phasesExecuted: 5,
          phasesBlocked: 0,
          repairsApplied: [],
          hiddenCognitionStored: true,
          publicDeliveryGenerated: false,
          userInput: "Should I accept this job offer with a 48 hour deadline from my employer?",
        },
      });

      const result = applySynthesisCorrectionLayer(state);
      const hasReversalViolation = result.corrections.some(c =>
        c.includes("REVERSAL SUFFICIENCY") || c.includes("reversalInsufficientToOverturn")
      );
      expect(hasReversalViolation).toBe(true);

      if (result.hardFail) {
        expect(result.hardFailReason).toContain("SHARPENING_VALIDATION_EXHAUSTED");
      }
    });

    it("hard-blocks multi-action DO THIS NEXT as critical violation", () => {
      const state = buildBaseState({
        execution: {
          executionObjective: "Finalize the offer.",
          criticalActions: ["Sign the contract and also call the lawyer and then review the budget"],
          commitmentVerdict: "executable",
          executionReadinessScore: 0.9,
          doThisNow: "Sign the contract and also call the lawyer and then review the budget.",
          doThisNext: "Sign the contract and also call the lawyer and then review the budget.",
          doNotDo: "Do not delay.",
          checkpoint: "Contract signed.",
        },
      });

      const result = applySynthesisCorrectionLayer(state);
      const hasActionCorrection = result.corrections.some(c =>
        c.includes("SINGLE-ACTION") || c.includes("ACTION")
      );
      expect(hasActionCorrection).toBe(true);

      if (!result.success) {
        expect(result.hardFail).toBe(true);
        expect(result.hardFailReason).toContain("SHARPENING_VALIDATION_EXHAUSTED");
      }
    });
  });
});

describe("Inevitability Deterministic Reversal (#402)", () => {
  describe("deterministic reversal fallback under decisionInevitable=true", () => {
    it("uses deterministic reversal and does not produce SHARPENING_VALIDATION_EXHAUSTED", () => {
      const state = buildBaseState({
        dominantConstraint: "time pressure",
        stability: {
          confidenceScore: 0.8,
          stabilityVerdict: "stable",
          volatilityLevel: "low",
          reversalThreshold: "If the deadline extends past Friday the entire deal structure collapses.",
          contradictionCount: 0,
        },
      });

      const result = applySynthesisCorrectionLayer(state, { decisionInevitable: true });

      expect(result.terminalState).not.toBe(DecisionTerminalState.SHARPENING_VALIDATION_EXHAUSTED);

      if (result.success && result.correctedFields) {
        expect(result.correctedFields.whatWouldMakeThisWrong.trim().length).toBeGreaterThan(0);
      }
    });

    it("falls back to deterministic reversal from breakpoint when reversalThreshold is empty", () => {
      const state = buildBaseState({
        dominantConstraint: "time pressure",
        stability: {
          confidenceScore: 0.7,
          stabilityVerdict: "conditional",
          volatilityLevel: "medium",
          reversalThreshold: null,
          contradictionCount: 1,
        },
        pressure: {
          pressureVerdict: "strained",
          resilienceScore: 0.5,
          criticalFailureMode: null,
          breakpoint: "Monthly expenses exceed $8,000 before new revenue arrives.",
        },
      });

      const result = applySynthesisCorrectionLayer(state, { decisionInevitable: true });

      expect(result.terminalState).not.toBe(DecisionTerminalState.SHARPENING_VALIDATION_EXHAUSTED);

      const hasDeterministicCorrection = result.corrections.some(c =>
        c.includes("deterministic") || c.includes("REVERSAL")
      );
      expect(result.success || hasDeterministicCorrection).toBe(true);
    });

    it("deterministic reversal source precedence: reversalThreshold > breakpoint > criticalFailureMode", () => {
      const state = buildBaseState({
        dominantConstraint: "regulatory deadline",
        stability: {
          confidenceScore: 0.75,
          stabilityVerdict: "stable",
          volatilityLevel: "low",
          reversalThreshold: "If the filing deadline moves to next quarter the penalty doubles.",
          contradictionCount: 0,
        },
        pressure: {
          pressureVerdict: "resilient",
          resilienceScore: 0.8,
          criticalFailureMode: "Regulatory fine exceeds annual compliance budget threshold.",
          breakpoint: "Filing costs exceed allocated budget by more than 15 percent.",
        },
      });

      const result = applySynthesisCorrectionLayer(state, { decisionInevitable: true });

      if (result.success && result.correctedFields) {
        expect(result.correctedFields.whatWouldMakeThisWrong).toContain("filing deadline");
      }
    });
  });

  describe("non-inevitable sessions remain unchanged", () => {
    it("does not use deterministic reversal when decisionInevitable is false", () => {
      const state = buildBaseState({
        dominantConstraint: "time pressure",
        stability: {
          confidenceScore: 0.8,
          stabilityVerdict: "stable",
          volatilityLevel: "low",
          reversalThreshold: "If the deadline extends past Friday the entire deal structure collapses.",
          contradictionCount: 0,
        },
      });

      const resultWithout = applySynthesisCorrectionLayer(state);
      const resultFalse = applySynthesisCorrectionLayer(state, { decisionInevitable: false });

      const hasDeterministic = (r: typeof resultWithout) =>
        r.corrections.some(c => c.includes("deterministic"));

      expect(hasDeterministic(resultWithout)).toBe(false);
      expect(hasDeterministic(resultFalse)).toBe(false);
    });

    it("produces identical output with and without options when not inevitable", () => {
      const state = buildBaseState();

      const resultDefault = applySynthesisCorrectionLayer(state);
      const resultExplicit = applySynthesisCorrectionLayer(state, { decisionInevitable: false });

      expect(resultDefault.success).toBe(resultExplicit.success);
      if (resultDefault.correctedFields && resultExplicit.correctedFields) {
        expect(resultDefault.correctedFields.whatWouldMakeThisWrong).toBe(resultExplicit.correctedFields.whatWouldMakeThisWrong);
      }
    });
  });

  describe("inevitable with no deterministic sources", () => {
    it("falls back to standard pipeline when no deterministic reversal sources exist", () => {
      const state = buildBaseState({
        dominantConstraint: null,
        stability: {
          confidenceScore: 0.6,
          stabilityVerdict: "conditional",
          volatilityLevel: "medium",
          reversalThreshold: null,
          contradictionCount: 0,
        },
        pressure: {
          pressureVerdict: "fragile",
          resilienceScore: 0.3,
          criticalFailureMode: null,
          breakpoint: null,
        },
        assumptionStatus: { assumptions: [] },
        monitoring: {
          decisionStatus: "valid",
          requiredAction: "continue",
          timeSensitivity: "high",
          systemState: "stable",
          liveSignals: [],
          alertConditions: [],
          nextCheckpoint: null,
        },
      });

      const result = applySynthesisCorrectionLayer(state, { decisionInevitable: true });

      const hasDeterministic = result.corrections.some(c => c.includes("deterministic"));
      expect(hasDeterministic).toBe(false);
    });
  });
});
