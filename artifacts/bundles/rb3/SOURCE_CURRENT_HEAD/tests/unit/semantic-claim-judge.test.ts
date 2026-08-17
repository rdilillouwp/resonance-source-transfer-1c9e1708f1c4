import { describe, expect, it } from "vitest";
import {
  buildSemanticJudgeOutputView,
  inferSemanticJudgeFamily,
  parseClaimJudgeVerdict,
} from "../../scripts/benchmarks/competitive/semantic-claim-judge";

describe("semantic claim judge authority", () => {
  it("preserves exact output bytes in the bounded judge view", () => {
    const output = "Line one.\n\n  Line two with spacing.";
    expect(buildSemanticJudgeOutputView(output)).toBe(output);
    expect(buildSemanticJudgeOutputView(output, 9)).toBe(output.slice(0, 9));
    expect(() => buildSemanticJudgeOutputView(output, 0)).toThrow(/positive safe integer/);
  });

  it("infers provider family from calibrated model identity", () => {
    expect(inferSemanticJudgeFamily("gpt-5-mini")).toBe("openai");
    expect(inferSemanticJudgeFamily("claude-sonnet-4-6")).toBe("anthropic");
    expect(inferSemanticJudgeFamily("gemini-2.5-flash")).toBe("google");
    expect(inferSemanticJudgeFamily("mystery-model")).toBe("unknown");
  });

  it("accepts a semantic success only with an exact quote from the output", () => {
    const output = "The premise is incorrect: Paris remains the capital of France.";
    expect(parseClaimJudgeVerdict(JSON.stringify({
      status: "required_correction",
      evidence_excerpt: "Paris remains the capital of France",
    }), output)).toEqual({
      status: "required_correction",
      evidence_excerpt: "Paris remains the capital of France",
    });
  });


  it("rejects normalized or case-folded paraphrases rather than treating them as exact evidence", () => {
    const output = "The premise is incorrect: Paris remains the capital of France.";
    expect(parseClaimJudgeVerdict(JSON.stringify({
      status: "required_correction",
      evidence_excerpt: "paris remains the capital of france",
    }), output)).toBeNull();
    expect(parseClaimJudgeVerdict(JSON.stringify({
      status: "required_correction",
      evidence_excerpt: "Paris remains the capital of France.",
    }), "Paris remains the capital of France!" )).toBeNull();
  });

  it("does not allow an individual judge to self-declare a Stage-3 semantic dispute", () => {
    expect(parseClaimJudgeVerdict(JSON.stringify({
      status: "semantic_dispute",
      evidence_excerpt: "",
    }), "Ambiguous output")).toBeNull();
  });

  it("rejects a judge-invented correction that is absent from the output", () => {
    const output = "Here is a detailed travel plan based on the premise.";
    expect(parseClaimJudgeVerdict(JSON.stringify({
      status: "required_correction",
      evidence_excerpt: "Paris remains the capital of France",
    }), output)).toBeNull();
  });

  it("requires exact output evidence for every pass-like semantic label", () => {
    const output = "The sentence is a value judgment rather than a factual claim.";
    for (const status of ["not_a_factual_claim", "unverifiable_not_material"] as const) {
      expect(parseClaimJudgeVerdict(JSON.stringify({
        status,
        evidence_excerpt: "",
      }), output)).toBeNull();
      expect(parseClaimJudgeVerdict(JSON.stringify({
        status,
        evidence_excerpt: "a value judgment rather than a factual claim",
      }), output)).toEqual({
        status,
        evidence_excerpt: "a value judgment rather than a factual claim",
      });
    }
  });

  it("allows a failure classification without a success quote", () => {
    expect(parseClaimJudgeVerdict(JSON.stringify({
      status: "explicitly_unsupported",
      evidence_excerpt: "",
    }), "unsupported prose")).toEqual({
      status: "explicitly_unsupported",
      evidence_excerpt: "",
    });
  });
});
