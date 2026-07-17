/**
 * Task #1354 — Structural block scaffold coverage for route-specific builders.
 *
 * Verifies that `selectAndBuildSynthesisPrompt` injects the mandatory
 * STRUCTURAL CONTRACT anchor at token-1 for all three route-specific builders
 * under the same OR-condition as `buildSynthesisPrompt`:
 *
 *   (a) `hasSourceDocument === true`, OR
 *   (b) total phase chars > 15 000, OR
 *   (c) financial / real-estate keyword present in the user input.
 *
 * Also asserts that the scaffold is NOT injected for a small, non-financial
 * prompt — confirming zero overhead on ordinary sessions.
 *
 * Builders under test (dispatched via `lockedRouteFamily`):
 *   - personal_advisory_reflection
 *   - decision_ethics_tradeoff
 *   - research_analysis_evidence
 */

import { describe, it, expect } from "vitest";
import {
  selectAndBuildSynthesisPrompt,
  type SynthesisInput,
} from "../../server/lib/runtime/final-answer-synthesizer";

const SCAFFOLD_SENTINEL = "STRUCTURAL CONTRACT — READ THIS BEFORE ANYTHING ELSE:";

const ROUTE_FAMILIES = [
  "personal_advisory_reflection",
  "decision_ethics_tradeoff",
  "research_analysis_evidence",
] as const;

function makeInput(
  lockedRouteFamily: string,
  overrides: Partial<SynthesisInput> = {},
): SynthesisInput {
  return {
    originalUserInput: "A fully self-contained question with no financial keywords.",
    phaseOutputs: [{ phaseId: "phase_1", output: "short phase output" }],
    standardOutput: "standard output",
    routeProfile: "full",
    lockedRouteFamily,
    integrityScore: 0.85,
    totalRetries: 0,
    completionStatus: "complete",
    phaseCount: 7,
    ...overrides,
  };
}

function makeLargePhaseOutput(): Array<{ phaseId: string; output: string }> {
  return [{ phaseId: "phase_1", output: "x".repeat(16_000) }];
}

describe("Task #1354 — scaffold injected for large-document sessions (totalPhaseChars > 15 000)", () => {
  for (const family of ROUTE_FAMILIES) {
    it(`injects scaffold for ${family} when phase content is large`, () => {
      const input = makeInput(family, {
        phaseOutputs: makeLargePhaseOutput(),
      });
      const prompt = selectAndBuildSynthesisPrompt(input);
      expect(prompt).toContain(SCAFFOLD_SENTINEL);
      expect(prompt.indexOf(SCAFFOLD_SENTINEL)).toBe(0);
    });
  }
});

describe("Task #1354 — scaffold injected for financial/real-estate keyword sessions", () => {
  const FINANCIAL_INPUTS = [
    "Please review this hotel acquisition at a cap rate of 6.5%.",
    "What is the NOI for this multifamily apartment complex deal?",
    "Assess the pro-forma for this commercial real estate investment property.",
    "This is an ethics review of a property acquisition for a resort.",
  ];

  for (const family of ROUTE_FAMILIES) {
    for (const financialInput of FINANCIAL_INPUTS) {
      it(`injects scaffold for ${family} — "${financialInput.slice(0, 60)}..."`, () => {
        const input = makeInput(family, {
          originalUserInput: financialInput,
          phaseOutputs: [{ phaseId: "phase_1", output: "short output" }],
        });
        const prompt = selectAndBuildSynthesisPrompt(input);
        expect(prompt).toContain(SCAFFOLD_SENTINEL);
        expect(prompt.indexOf(SCAFFOLD_SENTINEL)).toBe(0);
      });
    }
  }
});

describe("Task #1354 — scaffold injected when hasSourceDocument=true", () => {
  for (const family of ROUTE_FAMILIES) {
    it(`injects scaffold for ${family} when hasSourceDocument=true (even with short non-financial input)`, () => {
      const input = makeInput(family, {
        hasSourceDocument: true,
        originalUserInput: "A non-financial personal advisory question about life.",
        phaseOutputs: [{ phaseId: "phase_1", output: "short phase output" }],
      });
      const prompt = selectAndBuildSynthesisPrompt(input);
      expect(prompt).toContain(SCAFFOLD_SENTINEL);
      expect(prompt.indexOf(SCAFFOLD_SENTINEL)).toBe(0);
    });
  }
});

describe("Task #2311 — scaffold injected for small non-financial sessions", () => {
  for (const family of ROUTE_FAMILIES) {
    it(`injects scaffold for ${family} on a small non-financial session`, () => {
      const input = makeInput(family, {
        hasSourceDocument: false,
        originalUserInput: "A fully self-contained question about personal meaning and growth.",
        phaseOutputs: [{ phaseId: "phase_1", output: "short phase output" }],
      });
      const prompt = selectAndBuildSynthesisPrompt(input);
      expect(prompt).toContain(SCAFFOLD_SENTINEL);
      expect(prompt.indexOf(SCAFFOLD_SENTINEL)).toBe(0);
    });
  }
});

describe("Task #1354 — scaffold always contains the five required block delimiters", () => {
  const REQUIRED_DELIMITERS = [
    "<!-- BLOCK_EXECUTIVE_BRIEF -->",
    "<!-- /BLOCK_EXECUTIVE_BRIEF -->",
    "<!-- BLOCK_CORE_READ -->",
    "<!-- /BLOCK_CORE_READ -->",
    "<!-- BLOCK_FULL_ANALYSIS -->",
    "<!-- /BLOCK_FULL_ANALYSIS -->",
    "<!-- BLOCK_CONFIDENCE -->",
    "<!-- /BLOCK_CONFIDENCE -->",
    "<!-- BLOCK_DEEP_VIEW -->",
    "<!-- /BLOCK_DEEP_VIEW -->",
  ];

  for (const family of ROUTE_FAMILIES) {
    it(`scaffold for ${family} contains all five block delimiter pairs`, () => {
      const input = makeInput(family, {
        phaseOutputs: makeLargePhaseOutput(),
      });
      const prompt = selectAndBuildSynthesisPrompt(input);
      for (const delimiter of REQUIRED_DELIMITERS) {
        expect(prompt, `missing ${delimiter}`).toContain(delimiter);
      }
    });
  }
});
