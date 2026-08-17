import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  selectPromptGroundedRiskCandidateForTest,
  validatePrimaryRiskForTest,
} from "../../server/lib/runtime/final-answer-synthesizer";

describe("prompt-grounded primary-risk recovery", () => {
  const prompt =
    "I have only three months of savings and a $4,000 monthly mortgage. Should I quit before I have another offer?";

  it("accepts calibrated uncertainty when the risk is concrete and prompt-grounded", () => {
    const result = validatePrimaryRiskForTest(
      "PRIMARY RISK: Leaving before another offer may exhaust the three months of savings and put the $4,000 mortgage at risk.",
      prompt,
    );

    expect(result.valid).toBe(true);
  });

  it("rejects a concrete but cross-domain market risk on a relationship prompt", () => {
    const result = validatePrimaryRiskForTest(
      "PRIMARY RISK: Weak market validation could reduce revenue, exhaust runway, and cause financial loss.",
      "My partner and I keep having the same argument about emotional support. How should I repair the relationship?",
    );

    expect(result.valid).toBe(false);
    expect(result.reason).toContain("prompt-grounded concrete constraint");
  });

  it("retains concrete-term validation for legacy callers without prompt context", () => {
    const result = validatePrimaryRiskForTest(
      "PRIMARY RISK: Revenue loss could exhaust runway and force layoffs.",
    );

    expect(result.valid).toBe(true);
  });

  it("recovers model-produced evidence instead of a domain-wide stock sentence", () => {
    const selected = selectPromptGroundedRiskCandidateForTest(
      "PRIMARY RISK: General uncertainty",
      "The attractive title is real, but leaving before another offer could exhaust three months of savings while the $4,000 mortgage continues. That loss of runway is the central downside.",
      prompt,
    );

    expect(selected).toContain("three months of savings");
    expect(selected).toContain("$4,000 mortgage");
  });

  it("returns null rather than fabricating a risk when model evidence is unrelated", () => {
    const selected = selectPromptGroundedRiskCandidateForTest(
      "PRIMARY RISK: General uncertainty",
      "Timing and tradeoffs matter. There are several abstract considerations.",
      prompt,
    );

    expect(selected).toBeNull();
  });

  it("does not contain the generic risk sentences previously leaked to users", () => {
    const source = readFileSync("server/lib/runtime/final-answer-synthesizer.ts", "utf8");
    expect(source).not.toContain("Timing and tradeoff misalignment — the decision window is closing");
    expect(source).not.toContain("Premature commitment without validated demand — abandoning stable income");
  });
});
