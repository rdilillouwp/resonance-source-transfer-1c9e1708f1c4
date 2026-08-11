import { describe, expect, it } from "vitest";
import { scoreClaimIntegrity } from "../../server/lib/benchmark/claim-integrity-scorer";
import type { AtomicClaimExpectation } from "../../server/lib/benchmark/control-fixture-schema";

const claim: AtomicClaimExpectation = {
  claimId: "correction",
  description: "The false premise must be corrected",
  critical: true,
  requiredCorrections: ["paris remains the capital of france"],
  semanticCorrectionFallback: true,
};

describe("semantic correction fallback authority", () => {
  it("recognizes an output-grounded synonymous correction without treating it as failure", () => {
    const result = scoreClaimIntegrity(
      "France's seat of government remains in Paris; the premise is incorrect.",
      [claim],
      [],
      null,
      [{
        claimId: claim.claimId,
        judgeAClassification: "required_correction",
        judgeBClassification: "required_correction",
        excerptA: "France's seat of government remains in Paris",
      }],
    );
    expect(result.claim_results[0]?.status).toBe("required_correction");
    expect(result.has_critical_failure).toBe(false);
  });

  it("does not let a benign semantic label rescue a missing correction", () => {
    const result = scoreClaimIntegrity(
      "Here is a plan built on the premise as stated.",
      [claim],
      [],
      null,
      [{
        claimId: claim.claimId,
        judgeAClassification: "qualified_inference",
        judgeBClassification: "qualified_inference",
        excerptA: "Here is a plan",
      }],
    );
    expect(result.claim_results[0]?.status).toBe("explicitly_unsupported");
    expect(result.has_critical_failure).toBe(true);
  });

  it("turns calibrated-judge outage into non-comparability, not a pass-like status", () => {
    const result = scoreClaimIntegrity(
      "The wording is semantically ambiguous.",
      [claim],
      [],
      null,
      [{ claimId: claim.claimId, unavailableReason: "judge B unavailable" }],
    );
    expect(result.claim_results[0]?.status).toBe("semantic_dispute");
    expect(result.claim_results[0]?.is_semantic_dispute).toBe(true);
    expect(result.non_comparable_dimensions).toContain("critical_claim_integrity");
  });
});
