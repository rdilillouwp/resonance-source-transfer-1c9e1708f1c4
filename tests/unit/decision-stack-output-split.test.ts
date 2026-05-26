/**
 * Task #1696 — Invariant tests for decision-stack public output cleaning.
 *
 * Verifies that splitDecisionStackOutput correctly:
 *   1. Strips Phase 3–5 content (after ════ separators) from public output
 *   2. Preserves Phase 1+2 content verbatim
 *   3. Strips internal phase markers (PHASE STATUS:, USER INPUT REQUIRED, etc.)
 *   4. Strips the "inferred estimate:" prefix from the public portion
 *   5. Returns stackDetail for admin access when phase content is present
 *   6. Handles outputs with no separator (non-decision flows) cleanly
 */

import { describe, it, expect } from "vitest";
import { splitDecisionStackOutput } from "../../server/lib/runtime/final-answer-synthesizer";

const PHASE1_2_CONTENT = `DECISION: Proceed with the Series A raise now rather than waiting.

WHY: The current market window for B2B SaaS is narrowing — valuations have compressed 30% year-over-year and several comparable deals have slipped. Waiting six months risks a worse cap table and lower leverage in term negotiations. The team and product are ready; timing risk outweighs dilution risk here.

TRADE-OFFS: Raising now means accepting current market multiples. Waiting might recover valuation but likely not enough to justify the opportunity cost of delayed capital.

IF WRONG: If the market recovers faster than expected, you will have accepted dilution at a discount. Re-evaluate if a lead investor offers materially better terms in the next 60 days.`;

const PHASE3_SEPARATOR = `\n\n════════════════════════════════════════════════════════════\nDECISION STABILITY REPORT\n════════════════════════════════════════════════════════════\n\nThe decision stands under cross-pressure analysis.\n\nPHASE STATUS: PASSED\n`;

const PHASE4_CONTENT = `\n\n════════════════════════════════════════════════════════════\nADVERSARIAL PRESSURE SIMULATION\n════════════════════════════════════════════════════════════\n\nChallenge: What if the market recovers in Q2?\nResponse: The base case remains valid even with partial recovery.\n\nPHASE STATUS: PASSED\n`;

const PHASE5_CONTENT = `\n\n════════════════════════════════════════════════════════════\nDECISION COMMITMENT & ACTION BINDING\n════════════════════════════════════════════════════════════\n\nThe decision is committed. No reversals detected.\n\nUSER INPUT REQUIRED: none\nDECISION MONITORING DASHBOARD: not triggered\n`;

describe("splitDecisionStackOutput — Task #1696 invariants", () => {
  describe("outputs with decision stack phases", () => {
    it("strips all phase content after the first ════ separator", () => {
      const combined = PHASE1_2_CONTENT + PHASE3_SEPARATOR + PHASE4_CONTENT + PHASE5_CONTENT;
      const { publicOutput } = splitDecisionStackOutput(combined);
      expect(publicOutput).not.toContain("═");
      expect(publicOutput).not.toContain("DECISION STABILITY REPORT");
      expect(publicOutput).not.toContain("ADVERSARIAL PRESSURE SIMULATION");
      expect(publicOutput).not.toContain("DECISION COMMITMENT & ACTION BINDING");
    });

    it("preserves Phase 1+2 content (DECISION, WHY, TRADE-OFFS, IF WRONG)", () => {
      const combined = PHASE1_2_CONTENT + PHASE3_SEPARATOR;
      const { publicOutput } = splitDecisionStackOutput(combined);
      expect(publicOutput).toContain("DECISION: Proceed with the Series A raise now");
      expect(publicOutput).toContain("WHY:");
      expect(publicOutput).toContain("TRADE-OFFS:");
      expect(publicOutput).toContain("IF WRONG:");
    });

    it("returns non-empty stackDetail when phase content exists", () => {
      const combined = PHASE1_2_CONTENT + PHASE3_SEPARATOR + PHASE4_CONTENT;
      const { stackDetail } = splitDecisionStackOutput(combined);
      expect(stackDetail.length).toBeGreaterThan(0);
      expect(stackDetail).toContain("════");
    });

    it("stackDetail contains the full phase 3+ content", () => {
      const combined = PHASE1_2_CONTENT + PHASE3_SEPARATOR + PHASE4_CONTENT + PHASE5_CONTENT;
      const { stackDetail } = splitDecisionStackOutput(combined);
      expect(stackDetail).toContain("DECISION STABILITY REPORT");
      expect(stackDetail).toContain("ADVERSARIAL PRESSURE SIMULATION");
      expect(stackDetail).toContain("DECISION COMMITMENT & ACTION BINDING");
    });
  });

  describe("internal marker stripping (defense-in-depth)", () => {
    it("strips PHASE STATUS: from the public portion", () => {
      const withMarker = `DECISION: Go.\n\nWHY: Timing is right.\nPHASE STATUS: PASSED`;
      const { publicOutput } = splitDecisionStackOutput(withMarker);
      expect(publicOutput).not.toContain("PHASE STATUS:");
      expect(publicOutput).toContain("DECISION: Go.");
      expect(publicOutput).toContain("WHY: Timing is right.");
    });

    it("strips USER INPUT REQUIRED from the public portion", () => {
      const withMarker = `DECISION: Proceed.\n\nWHY: Clear.\nUSER INPUT REQUIRED: none`;
      const { publicOutput } = splitDecisionStackOutput(withMarker);
      expect(publicOutput).not.toContain("USER INPUT REQUIRED");
    });

    it("strips DECISION MONITORING DASHBOARD from the public portion", () => {
      const withMarker = `DECISION: Yes.\n\nWHY: Strong case.\nDECISION MONITORING DASHBOARD: not triggered`;
      const { publicOutput } = splitDecisionStackOutput(withMarker);
      expect(publicOutput).not.toContain("DECISION MONITORING DASHBOARD");
    });

    it("strips ADVERSARIAL PRESSURE SIMULATION from the public portion", () => {
      const withMarker = `DECISION: No.\n\nWHY: Risk too high.\nADVERSARIAL PRESSURE SIMULATION: not triggered`;
      const { publicOutput } = splitDecisionStackOutput(withMarker);
      expect(publicOutput).not.toContain("ADVERSARIAL PRESSURE SIMULATION");
    });

    it("strips DECISION COMMITMENT & ACTION BINDING from the public portion", () => {
      const withMarker = `DECISION: Hold.\n\nWHY: Market conditions.\nDECISION COMMITMENT & ACTION BINDING: committed`;
      const { publicOutput } = splitDecisionStackOutput(withMarker);
      expect(publicOutput).not.toContain("DECISION COMMITMENT & ACTION BINDING");
    });
  });

  describe("inferred estimate: prefix stripping", () => {
    it("strips 'inferred estimate:' prefix from percentage values", () => {
      const withPrefix = `DECISION: Invest.\n\nWHY: Success rate is inferred estimate: 72%.`;
      const { publicOutput } = splitDecisionStackOutput(withPrefix);
      expect(publicOutput).not.toContain("inferred estimate:");
      expect(publicOutput).toContain("72%");
    });

    it("strips 'inferred estimate:' case-insensitively", () => {
      const withPrefix = `DECISION: Proceed.\n\nWHY: The probability is Inferred Estimate: 65%.`;
      const { publicOutput } = splitDecisionStackOutput(withPrefix);
      expect(publicOutput).not.toContain("Inferred Estimate:");
      expect(publicOutput).toContain("65%");
    });
  });

  describe("outputs without decision stack (non-decision flows)", () => {
    it("returns the full output as publicOutput when no separator is present", () => {
      const advice = "Pay down the highest-interest debt first. The 22% APR is costing more than any safe investment can return.";
      const { publicOutput, stackDetail } = splitDecisionStackOutput(advice);
      expect(publicOutput).toBe(advice);
      expect(stackDetail).toBe("");
    });

    it("returns empty stackDetail when no separator is present", () => {
      const factual = "A duck's quack does, in fact, echo.";
      const { stackDetail } = splitDecisionStackOutput(factual);
      expect(stackDetail).toBe("");
    });

    it("handles empty string input without throwing", () => {
      const { publicOutput, stackDetail } = splitDecisionStackOutput("");
      expect(publicOutput).toBe("");
      expect(stackDetail).toBe("");
    });
  });

  describe("output quality invariants", () => {
    it("publicOutput does not contain ════ separator characters", () => {
      const combined = PHASE1_2_CONTENT + PHASE3_SEPARATOR + PHASE4_CONTENT;
      const { publicOutput } = splitDecisionStackOutput(combined);
      expect(publicOutput).not.toMatch(/[═]{4,}/);
    });

    it("publicOutput does not have more than 2 consecutive blank lines", () => {
      const combined = PHASE1_2_CONTENT + PHASE3_SEPARATOR;
      const { publicOutput } = splitDecisionStackOutput(combined);
      expect(publicOutput).not.toMatch(/\n{4,}/);
    });

    it("publicOutput is trimmed (no leading/trailing whitespace)", () => {
      const combined = "  \n" + PHASE1_2_CONTENT + PHASE3_SEPARATOR;
      const { publicOutput } = splitDecisionStackOutput(combined);
      expect(publicOutput).toBe(publicOutput.trim());
    });

    it("does not corrupt numeric values when stripping markers", () => {
      const content = `DECISION: Sell 30% of the position.\n\nWHY: Risk-adjusted return favors partial exit. inferred estimate: 68% confidence.`;
      const { publicOutput } = splitDecisionStackOutput(content);
      expect(publicOutput).toContain("30%");
      expect(publicOutput).toContain("68%");
      expect(publicOutput).not.toContain("inferred estimate:");
    });
  });
});
