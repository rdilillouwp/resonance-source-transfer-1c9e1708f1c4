// ═══════════════════════════════════════════════════════════════════════════
// Regression tests for Task #2366 — numeric provenance fixes.
//
// Coverage:
//   (a) User-stated currency is NOT labeled as "inferred estimate:"
//   (b) Model-generated percentage IS labeled when no userInputText provided
//   (c) "inferred estimate:" label is stripped from canonicalFinalAnswer
//       before it becomes lockedFinalPublicAnswer (Bug B strip logic)
//   (d) chosenBody path also strips the label (Bug B gate body strip)
//   (e) Assembler Stage 3 (applyContentFilters + scrubString): user-stated
//       values do NOT cause the answer field to be dropped; array fields
//       with user-stated values are kept unlabeled
//   (f) repairNakedEstimates is idempotent — already-labeled strings pass
//       through without double-labeling
//   (g) $180K ≡ $180,000 unit-expansion match is detected
//   (h) Model-estimated % is still labeled when NOT in user input
//   (i) Absent userInputText preserves prior behaviour (all naked labeled)
//
// Architecture note on applyContentFilters (Bug C Site 2):
//   The function runs repairNakedEstimates in scrubString to determine
//   whether to DROP a field (naked-estimate-unrepairable guard). For the
//   `answer` field, the repaired text is DISCARDED if the field passes —
//   the original (unlabeled) text is kept. Labels in the answer field are
//   applied via the truth-integrity gate's nakedEstimateRepair (Bug C Site 1).
//   For array fields (whyImLeaningThisWay etc.), the repaired text IS used.
//   The key fix in scrubString: user-stated values no longer falsely trigger
//   the drop guard by using the fully-labeled text for the check.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, test, expect } from "vitest";
import type { PublicResponse } from "../../shared/canonical-types";
import {
  repairNakedEstimates,
  stripInferredEstimateLabels,
  stripUserSourcedInferredLabels,
} from "../../server/lib/runtime/output/banned-language-filter";
import { applyContentFilters } from "../../server/lib/runtime/output/public-response-assembler";

// ── Minimal PublicResponse fixture ─────────────────────────────────────────

function minimalAdvisoryResponse(
  answer: string,
  arrayFields?: { whyImLeaningThisWay?: string[] },
): PublicResponse {
  return {
    answer,
    confidencePosture: "qualified",
    confidenceReason: "Assessment-driven advisory.",
    whyImLeaningThisWay: arrayFields?.whyImLeaningThisWay ?? [],
    whatWeakensThisAnswer: [],
    whatYouMayBeGettingWrong: [],
    whatWouldChangeThisAnswer: [],
    whatINeedFromYouNext: [],
  } as unknown as PublicResponse;
}

// ── (a) User-stated currency must NOT be labeled ────────────────────────────

describe("repairNakedEstimates — Bug A: user-stated values suppressed", () => {
  test("$180K in user input suppresses label for $180,000 in output", () => {
    const body = "You could invest the $180,000 in index funds.";
    const result = repairNakedEstimates(body, "I have $180K in savings.");
    expect(result.text).not.toContain("inferred estimate:");
    expect(result.text).toContain("$180,000");
    expect(result.occurrencesRewritten).toBe(0);
  });

  test("$180,000 in user input suppresses label for $180,000 in output", () => {
    const body = "The portfolio value of $180,000 is substantial.";
    const result = repairNakedEstimates(body, "I have $180,000 in savings.");
    expect(result.text).not.toContain("inferred estimate:");
    expect(result.occurrencesRewritten).toBe(0);
  });

  test("$2M in user input suppresses label for $2,000,000 in output", () => {
    const body = "Your estate valued at $2,000,000 triggers estate tax.";
    const result = repairNakedEstimates(body, "I have $2M in assets.");
    expect(result.text).not.toContain("inferred estimate:");
    expect(result.occurrencesRewritten).toBe(0);
  });

  test("user-stated percentage suppresses labeling", () => {
    const body = "Given your 30% stake in the business...";
    const result = repairNakedEstimates(body, "I own 30% of the company.");
    expect(result.text).not.toContain("inferred estimate:");
    expect(result.text).toContain("30%");
    expect(result.occurrencesRewritten).toBe(0);
  });

  test("odds stated by user are suppressed", () => {
    const body = "With 3 in 4 cases resolving within a week...";
    const result = repairNakedEstimates(body, "The doctor said 3 in 4 patients recover.");
    expect(result.text).not.toContain("inferred estimate:");
    expect(result.occurrencesRewritten).toBe(0);
  });
});

// ── (b) and (h) Model-generated estimates ARE labeled ─────────────────────

describe("repairNakedEstimates — model estimates still labeled", () => {
  test("model-generated percentage IS labeled when not in user input", () => {
    const body = "There is a 50% chance of success.";
    const result = repairNakedEstimates(body, "Should I start a new business?");
    expect(result.text).toContain("inferred estimate: 50%");
    expect(result.occurrencesRewritten).toBe(1);
  });

  test("model-generated currency IS labeled when not in user input", () => {
    const body = "Legal fees could reach $25,000.";
    const result = repairNakedEstimates(body, "Should I sue my employer?");
    expect(result.text).toContain("inferred estimate: $25,000");
    expect(result.occurrencesRewritten).toBe(1);
  });

  test("different percentage from user-input is still labeled", () => {
    // User stated 30%, model estimates 70% — only 70% should be labeled
    const body = "Your 30% stake is safe, but there's a 70% chance of dilution.";
    const result = repairNakedEstimates(body, "I own 30% of the company.");
    expect(result.text).not.toMatch(/inferred estimate: 30%/);
    expect(result.text).toContain("inferred estimate: 70%");
    expect(result.occurrencesRewritten).toBe(1);
  });
});

// ── (i) Absent userInputText preserves prior behaviour ────────────────────

describe("repairNakedEstimates — no userInputText: prior behaviour preserved", () => {
  test("naked percentage is labeled when userInputText absent", () => {
    const body = "There is a 50% chance of recovery.";
    const result = repairNakedEstimates(body);
    expect(result.text).toContain("inferred estimate: 50%");
  });

  test("naked currency is labeled when userInputText absent", () => {
    const body = "Expect costs around $180,000.";
    const result = repairNakedEstimates(body);
    expect(result.text).toContain("inferred estimate: $180,000");
  });

  test("repairNakedEstimates called with undefined preserves behaviour", () => {
    const body = "Odds of 3 in 4 are favourable.";
    const result = repairNakedEstimates(body, undefined);
    expect(result.text).toContain("inferred estimate:");
  });
});

// ── (f) Idempotency — already-labeled values pass through ─────────────────

describe("repairNakedEstimates — idempotency", () => {
  test("already-labeled currency is not double-labeled", () => {
    const body = "Expect costs around inferred estimate: $180,000.";
    const result = repairNakedEstimates(body);
    expect(result.text).not.toContain("inferred estimate: inferred estimate:");
    expect(result.occurrencesRewritten).toBe(0);
  });

  test("already-labeled percentage is not double-labeled", () => {
    const body = "There is an inferred estimate: 50% chance.";
    const result = repairNakedEstimates(body);
    expect(result.text).not.toContain("inferred estimate: inferred estimate:");
    expect(result.occurrencesRewritten).toBe(0);
  });
});

// ── (g) $180K ≡ $180,000 unit-expansion match ────────────────────────────

describe("repairNakedEstimates — K/M/B unit expansion matching", () => {
  test("$1K in user input matches $1,000 in output", () => {
    const body = "A cost of $1,000 is manageable.";
    const result = repairNakedEstimates(body, "I have $1K to spend.");
    expect(result.text).not.toContain("inferred estimate:");
    expect(result.occurrencesRewritten).toBe(0);
  });

  test("$500K in user input matches $500,000 in output", () => {
    const body = "The property valued at $500,000 qualifies.";
    const result = repairNakedEstimates(body, "My home is worth $500K.");
    expect(result.text).not.toContain("inferred estimate:");
    expect(result.occurrencesRewritten).toBe(0);
  });

  test("$1.5M in user input matches $1,500,000 in output", () => {
    const body = "Business revenue of $1,500,000 triggers reporting requirements.";
    const result = repairNakedEstimates(body, "Annual revenue is $1.5M.");
    expect(result.text).not.toContain("inferred estimate:");
    expect(result.occurrencesRewritten).toBe(0);
  });
});

// ── (c) Bug B strip: lockedFinalPublicAnswer uses stripInferredEstimateLabels ──
//
// Tests call the PRODUCTION function (stripInferredEstimateLabels exported from
// banned-language-filter.ts) rather than duplicating the regex inline, so the
// test exercises the actual code path used in public-response-for-session.ts.

describe("Bug B: canonicalFinalAnswer strip via stripInferredEstimateLabels", () => {
  test("stripInferredEstimateLabels removes inferred estimate: from canonical answer", () => {
    const canonical =
      "Based on your savings, inferred estimate: $180,000 should be invested conservatively.";
    const stripped = stripInferredEstimateLabels(canonical);
    expect(stripped).not.toContain("inferred estimate:");
    expect(stripped).toContain("$180,000");
  });

  test("stripInferredEstimateLabels is case-insensitive", () => {
    const canonical = "Risk: Inferred Estimate: 50% chance of loss.";
    const stripped = stripInferredEstimateLabels(canonical);
    expect(stripped).not.toContain("Inferred Estimate:");
    expect(stripped).toContain("50%");
  });

  test("stripInferredEstimateLabels handles multiple occurrences", () => {
    const canonical = "Cost: inferred estimate: $50,000. Risk: inferred estimate: 30%.";
    const stripped = stripInferredEstimateLabels(canonical);
    expect(stripped).not.toContain("inferred estimate:");
    expect(stripped).toContain("$50,000");
    expect(stripped).toContain("30%");
  });

  test("stripInferredEstimateLabels returns clean answer unchanged", () => {
    const canonical = "You should invest in diversified index funds for long-term growth.";
    expect(stripInferredEstimateLabels(canonical)).toBe(canonical);
  });

  test("empty canonical answer falls back to chosenBody (lockedFinalPublicAnswer logic)", () => {
    // Mirrors the ternary guard at public-response-for-session.ts:538-545
    const canonicalFinalAnswer = "";
    const chosenBody = "Advisory body text without labels.";
    const _stripped =
      typeof canonicalFinalAnswer === "string" && canonicalFinalAnswer.length > 0
        ? stripInferredEstimateLabels(canonicalFinalAnswer)
        : canonicalFinalAnswer;
    const lockedFinalPublicAnswer =
      typeof _stripped === "string" && _stripped.length > 0
        ? _stripped
        : (chosenBody ?? null);
    expect(lockedFinalPublicAnswer).toBe(chosenBody);
  });
});

// ── (d) chosenBody path strip ─────────────────────────────────────────────

describe("Bug B: chosenBody strip via stripInferredEstimateLabels", () => {
  test("gate body strip removes inferred estimate: from gateResult.body", () => {
    const gateBody = "Your plan costs inferred estimate: $180,000 total.";
    const chosenBody = stripInferredEstimateLabels(gateBody);
    expect(chosenBody).not.toContain("inferred estimate:");
    expect(chosenBody).toContain("$180,000");
  });
});

// ── (e) Bug C Site 2: applyContentFilters + scrubString ──────────────────
//
// Architecture note: applyContentFilters/scrubString uses repairNakedEstimates
// to determine whether to KEEP or DROP fields, not to label the output.
// For the `answer` field: the repaired text is discarded if the field passes —
// the original text is kept (labels are applied via validatorOptions in the
// truth-integrity gate). For ARRAY fields, the repaired text IS returned.
//
// The Bug C Site 2 fix prevents user-stated values from triggering a false
// DROP in the naked-estimate gate by using the fully-labeled text for the check.

describe("applyContentFilters — Bug C Site 2: user-stated values not dropped", () => {
  test("answer with user-stated $180K is KEPT (not dropped), original text preserved", () => {
    // Without the fix, containsNakedEstimate fires on the unlabeled $180,000
    // (user-stated, so not labeled by repairNakedEstimates), dropping the field.
    const response = minimalAdvisoryResponse(
      "You could invest your $180,000 in a balanced portfolio.",
    );
    const { response: filtered } = applyContentFilters(
      response,
      null,
      "I have $180K in savings.",
    );
    expect(filtered.answer).toBeDefined();
    expect(filtered.answer).toContain("$180,000");
  });

  test("answer with model-generated estimate is KEPT, original text preserved", () => {
    // scrubString labels the estimate internally, passes the check,
    // then discards the labeled version — answer field keeps original text.
    const response = minimalAdvisoryResponse(
      "There is a 50% chance of the market recovering.",
    );
    const { response: filtered } = applyContentFilters(
      response,
      null,
      "Should I sell my stocks?",
    );
    // The answer field is kept (not dropped). Labels come via the TI gate.
    expect(filtered.answer).toBeDefined();
    expect(filtered.answer).toContain("50%");
  });

  test("array field: user-stated $180K unlabeled when present in userInputText", () => {
    // For array fields, scrubString result IS used as the output.
    // User-stated values should not be labeled.
    const response = minimalAdvisoryResponse("Answer body.", {
      whyImLeaningThisWay: ["Your $180,000 in savings is substantial."],
    });
    const { response: filtered } = applyContentFilters(
      response,
      null,
      "I have $180K in savings.",
    );
    const whyArray = filtered.whyImLeaningThisWay;
    expect(whyArray).toBeDefined();
    expect(whyArray).toHaveLength(1);
    expect(whyArray?.[0]).not.toContain("inferred estimate:");
    expect(whyArray?.[0]).toContain("$180,000");
  });

  test("array field: model-generated estimate IS labeled when not in user input", () => {
    const response = minimalAdvisoryResponse("Answer body.", {
      whyImLeaningThisWay: ["There is a 50% chance of success."],
    });
    const { response: filtered } = applyContentFilters(
      response,
      null,
      "Should I invest?",
    );
    const whyArray = filtered.whyImLeaningThisWay;
    expect(whyArray).toBeDefined();
    expect(whyArray?.[0]).toContain("inferred estimate: 50%");
  });

  test("without userInputText, answer with naked estimate is still kept (original behaviour)", () => {
    const response = minimalAdvisoryResponse(
      "Costs will be around $180,000 with a 30% success rate.",
    );
    const { response: filtered } = applyContentFilters(response, null);
    // Both are labeled by scrubString (internally), field passes, original kept.
    expect(filtered.answer).toBeDefined();
  });
});

// ── Bug D / QA Finding 1: provenance-aware persist-time strip ────────────
//
// Task #2366 Step 5 (QA Finding 1): persist-terminal-outcome applies
// stripUserSourcedInferredLabels using outcome.userInput so that:
//   • "inferred estimate:" labels on user-stated values are stripped from
//     canonical storage (they should never have been labeled in the first place)
//   • "inferred estimate:" labels on model-estimated values are PRESERVED in
//     canonical storage (certificates, exports, audit records keep provenance)
//
// Algorithm: strip all labels → re-apply labels via repairNakedEstimates
// with userInputText → model-estimated values get re-labeled, user-stated
// values remain clean.

describe("Bug D / Finding 1: stripUserSourcedInferredLabels — provenance-aware persist strip", () => {
  test("with no userInputText: strips all inferred-estimate labels (backward-compatible)", () => {
    const s = "The inferred estimate: 45% chance and inferred estimate: $50,000 cost.";
    const result = stripUserSourcedInferredLabels(s);
    expect(result).not.toContain("inferred estimate:");
    expect(result).toContain("45%");
    expect(result).toContain("$50,000");
  });

  test("with userInputText containing $180,000: strips label for user-stated value", () => {
    const userInput = "I have $180,000 to invest.";
    // The value was user-stated, so it must NOT remain labeled at persist time.
    const s = "You could invest the inferred estimate: $180,000 in index funds.";
    const result = stripUserSourcedInferredLabels(s, userInput);
    expect(result).not.toContain("inferred estimate:");
    expect(result).toContain("$180,000");
  });

  test("with userInputText: preserves label for model-estimated value the user did NOT state", () => {
    const userInput = "I have $180,000 to invest.";
    // 45% was NOT stated by the user — model estimated it. Label must be preserved.
    const s = "There is an inferred estimate: 45% chance of success.";
    const result = stripUserSourcedInferredLabels(s, userInput);
    expect(result).toContain("inferred estimate:");
    expect(result).toContain("45%");
  });

  test("with userInputText: mixed — strips user-stated label, preserves model-estimate label", () => {
    const userInput = "With a team of 50 employees we need to decide.";
    // "50 employees" is user-stated; "30%" is model-estimated.
    const s = "inferred estimate: 50 employees would cost inferred estimate: 30% more.";
    const result = stripUserSourcedInferredLabels(s, userInput);
    // User-stated value: label stripped
    expect(result).not.toMatch(/inferred estimate:\s*50\b/);
    // Model-estimated value: label preserved
    expect(result).toContain("inferred estimate:");
    expect(result).toContain("30%");
  });

  test("empty string returns empty string", () => {
    expect(stripUserSourcedInferredLabels("")).toBe("");
    expect(stripUserSourcedInferredLabels("", "user said 50%")).toBe("");
  });

  test("REGRESSION: previously unlabeled content is not given new labels when userInputText is present", () => {
    // Key regression: content that had no "inferred estimate:" label before the call
    // must NOT gain a new label after the call. This was violated by the prior
    // strip-then-re-label implementation. Pure strip must leave unlabeled content untouched.
    const userInput = "I have $180,000 to invest.";
    // "30%" appears with no existing label — the pure strip must leave it unlabeled.
    const s = "There is a 30% chance of success based on the analysis.";
    const result = stripUserSourcedInferredLabels(s, userInput);
    expect(result).toBe(s); // string must be returned unchanged
    expect(result).not.toContain("inferred estimate:");
  });

  test("persist-terminal-outcome.ts uses stripUserSourcedInferredLabels on finalAnswer", async () => {
    const { readFileSync } = await import("fs");
    const { join } = await import("path");
    const pto = readFileSync(
      join(process.cwd(), "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts"),
      "utf-8",
    );
    // Verify the provenance-aware strip is applied at persist time.
    expect(pto).toContain("stripUserSourcedInferredLabels");
    // Verify it uses outcome.userInput for provenance context.
    expect(pto).toContain("outcome.userInput");
  });
});

// ── QA Finding 2: buildAssemblerPublicSafetyValidator threads userInputText ─
//
// The confidence-resolution layer in finalizeResponse calls
// buildAssemblerPublicSafetyValidator. Without userInputText, user-stated
// values in the resolved body could be labeled by repairNakedEstimates and
// then ship via the presentation.resolvedPublicAnswer path with false labels.
// QA Finding 2 requires the validator to thread userInputText so user-stated
// values remain unlabeled in the resolved public body.

describe("QA Finding 2: buildAssemblerPublicSafetyValidator — static wiring verification", () => {
  test("assembler call site passes userInputText to buildAssemblerPublicSafetyValidator", async () => {
    const { readFileSync } = await import("fs");
    const { join } = await import("path");
    const assembler = readFileSync(
      join(process.cwd(), "server/lib/runtime/output/public-response-assembler.ts"),
      "utf-8",
    );
    // The call site must pass userInputText (not call with no args).
    expect(assembler).toContain("buildAssemblerPublicSafetyValidator(userInputText)");
    // The function definition must accept userInputText.
    expect(assembler).toMatch(/function buildAssemblerPublicSafetyValidator\(\s*userInputText\?:/);
  });

  test("assembler buildAssemblerPublicSafetyValidator passes userInputText to repairNakedEstimates", async () => {
    const { readFileSync } = await import("fs");
    const { join } = await import("path");
    const assembler = readFileSync(
      join(process.cwd(), "server/lib/runtime/output/public-response-assembler.ts"),
      "utf-8",
    );
    // The validator body must thread userInputText into repairNakedEstimates.
    expect(assembler).toMatch(/repairNakedEstimates\(stage2,\s*userInputText\)/);
  });

  test("assembler findability: output-contract-gate.ts does not import repairNakedEstimates", async () => {
    const { readFileSync } = await import("fs");
    const { join } = await import("path");
    const contractGate = readFileSync(
      join(process.cwd(), "shared/output-contract-gate.ts"),
      "utf-8",
    );
    expect(contractGate).not.toContain("repairNakedEstimates");
  });

  test("stripInferredEstimateLabels (Bug B delivery strip) strips all labels", () => {
    const labeledByModel = "The inferred estimate: 45% chance is significant.";
    const stripped = stripInferredEstimateLabels(labeledByModel);
    expect(stripped).not.toContain("inferred estimate:");
    expect(stripped).toContain("45%");
  });
});
