import { describe, it, expect } from "vitest";
import {
  validateOutputContract,
  attemptOutputContractRepair,
} from "../../shared/output-contract-gate";

const CANNED_LEAD = "I can't release a reliable answer for this.";
const CANNED_BODY = `${CANNED_LEAD} The system was unable to construct a reliable final assessment from the available recovery state.`;
const SUBSTANTIVE_BODY = `
## Advisory — Personal Reflection

Based on your situation, here is my recommendation.

**What you should do:** Take action on the most pressing issue first, then evaluate.

**Why this makes sense:** Given the circumstances you've described, a phased approach reduces risk.

**When to reconsider:** If the situation changes significantly, revisit this assessment.

This advice applies specifically to your circumstances as described. If key facts change, this framing may shift.

Verify before acting: Confirm the core assumptions hold before committing to a path.
`.trim();

describe("output-contract-gate: canned sentinel bypasses A3/A4/A5 structural checks", () => {
  it("returns NO_DELIVERY_CANDIDATE for canned withhold body — advisory route", () => {
    const result = validateOutputContract(
      CANNED_BODY,
      { userInput: "Should I leave my job?" },
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("NO_DELIVERY_CANDIDATE");
    // Must NOT fire A3 — that would be misleading (sentinel lacks structure by design)
    expect(result.failedAssertions).not.toContain(
      "A3_PERSONAL_ADVISORY_QUALITY_FLOOR",
    );
  });

  it("returns NO_DELIVERY_CANDIDATE for canned sentinel — certified route", () => {
    const result = validateOutputContract(
      CANNED_BODY,
      { userInput: "What is the capital of France?" },
      "factual_retrieval",
      "certified",
    );
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("NO_DELIVERY_CANDIDATE");
    expect(result.failedAssertions).not.toContain("A4_MINIMUM_SUBSTANCE");
  });

  it("does NOT flag NO_DELIVERY_CANDIDATE for substantive advisory body", () => {
    const result = validateOutputContract(
      SUBSTANTIVE_BODY,
      { userInput: "Should I leave my job?" },
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("NO_DELIVERY_CANDIDATE");
  });

  it("attemptOutputContractRepair returns body unchanged for NO_DELIVERY_CANDIDATE", () => {
    const repaired = attemptOutputContractRepair(
      CANNED_BODY,
      ["NO_DELIVERY_CANDIDATE"],
      { userInput: "Should I leave my job?" },
      "personal_advisory_reflection",
    );
    // Repair must not modify or expand the sentinel body
    expect(repaired).toBe(CANNED_BODY);
  });

  it("NO_DELIVERY_CANDIDATE failure is distinct from A3 failure", () => {
    // A3 fires on a real but structurally weak body, not on the sentinel
    const weakBody = "Here are some things to consider:\n" + "- Be yourself\n".repeat(10);
    const weakResult = validateOutputContract(
      weakBody,
      { userInput: "Should I leave my job?" },
      "personal_advisory_reflection",
      "advisory",
    );
    // May have A3 but must not have NO_DELIVERY_CANDIDATE
    expect(weakResult.failedAssertions).not.toContain("NO_DELIVERY_CANDIDATE");
  });
});
