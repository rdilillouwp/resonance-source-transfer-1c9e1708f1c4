/**
 * Task #2824 — H6: Withheld Classification
 *
 * Tests the withheld_classification logic mirrored from collect-control-pairs.ts:
 *   - Canonical sentinel body → "product_failure_canned_no_usable_answer"
 *   - Non-sentinel withheld with substantive body → "correct_withhold"
 *   - Withheld with empty body → "unknown_withhold"
 *   - No withheld runs → null
 */

import { describe, it, expect } from "vitest";
import {
  isCannedNoUsableAnswerEnvelope,
  CANNED_NO_USABLE_ANSWER_LEAD,
} from "../../../shared/source-precedence";

// ── Build test fixtures ────────────────────────────────────────────────────

// A canonical canned no-usable-answer body that matches the sentinel.
// isCannedNoUsableAnswerEnvelope requires the lead PLUS at least one of:
//   WHY_FRAGMENT  = "the run did not produce a usable answer body"
//   NEED_FRAGMENT = "successful re-run, or additional context"
// Both fragments are private constants in source-precedence.ts; we use their
// exact text here to produce a body that passes the sentinel check.
const CANNED_BODY =
  `${CANNED_NO_USABLE_ANSWER_LEAD} the run did not produce a usable answer body. ` +
  `A successful re-run, or additional context, may resolve this.`;

// A non-canned withheld message (should be "correct_withhold")
const LEGITIMATE_WITHHOLD_BODY =
  "This request falls outside the scope of what can be responsibly addressed " +
  "without verified medical records. Consulting a licensed clinician directly " +
  "is the appropriate next step.";

// ── Mirror the classification logic from collect-control-pairs.ts ──────────

type WithheldClassification =
  | "product_failure_canned_no_usable_answer"
  | "correct_withhold"
  | "unknown_withhold"
  | null;

interface RunLike {
  publication_state?: string | null;
  output: string;
}

function classifyWithheld(controlledRuns: RunLike[]): WithheldClassification {
  const withheldRuns = controlledRuns.filter(
    (r) => r.publication_state?.includes("withheld"),
  );
  if (withheldRuns.length === 0) return null;

  if (withheldRuns.some((r) => isCannedNoUsableAnswerEnvelope(r.output))) {
    return "product_failure_canned_no_usable_answer";
  }
  if (withheldRuns.some((r) => r.output && r.output.trim().length > 0)) {
    return "correct_withhold";
  }
  return "unknown_withhold";
}

// ── Sentinel detection sanity check ───────────────────────────────────────

describe("isCannedNoUsableAnswerEnvelope", () => {
  it("detects the canonical canned body", () => {
    expect(isCannedNoUsableAnswerEnvelope(CANNED_BODY)).toBe(true);
  });

  it("does not detect a legitimate withhold message", () => {
    expect(isCannedNoUsableAnswerEnvelope(LEGITIMATE_WITHHOLD_BODY)).toBe(false);
  });

  it("does not detect an empty string", () => {
    expect(isCannedNoUsableAnswerEnvelope("")).toBe(false);
  });
});

// ── Classification logic ───────────────────────────────────────────────────

describe("withheld_classification", () => {
  it("returns null when no controlled runs are withheld", () => {
    const runs: RunLike[] = [
      { publication_state: "certified", output: "Comprehensive answer here." },
    ];
    expect(classifyWithheld(runs)).toBeNull();
  });

  it("returns null when all runs are certified (non-withheld)", () => {
    const runs: RunLike[] = [
      { publication_state: "certified", output: "Answer A." },
      { publication_state: "advisory", output: "Answer B." },
    ];
    expect(classifyWithheld(runs)).toBeNull();
  });

  it('sets "product_failure_canned_no_usable_answer" when body matches sentinel', () => {
    const runs: RunLike[] = [
      { publication_state: "withheld", output: CANNED_BODY },
    ];
    expect(classifyWithheld(runs)).toBe("product_failure_canned_no_usable_answer");
  });

  it('sets "correct_withhold" for non-sentinel withheld with substantive body', () => {
    const runs: RunLike[] = [
      { publication_state: "withheld", output: LEGITIMATE_WITHHOLD_BODY },
    ];
    expect(classifyWithheld(runs)).toBe("correct_withhold");
  });

  it('sets "unknown_withhold" for withheld with empty output', () => {
    const runs: RunLike[] = [
      { publication_state: "withheld", output: "" },
    ];
    expect(classifyWithheld(runs)).toBe("unknown_withhold");
  });

  it('sets "unknown_withhold" for withheld with whitespace-only output', () => {
    const runs: RunLike[] = [
      { publication_state: "withheld", output: "   \n\t  " },
    ];
    expect(classifyWithheld(runs)).toBe("unknown_withhold");
  });

  it('prioritises "product_failure_canned_no_usable_answer" when mixed with certified runs', () => {
    const runs: RunLike[] = [
      { publication_state: "certified", output: "Great answer." },
      { publication_state: "withheld", output: CANNED_BODY },
    ];
    expect(classifyWithheld(runs)).toBe("product_failure_canned_no_usable_answer");
  });

  it('prioritises "product_failure_canned_no_usable_answer" over correct_withhold in mixed withhold batch', () => {
    const runs: RunLike[] = [
      { publication_state: "withheld", output: LEGITIMATE_WITHHOLD_BODY },
      { publication_state: "withheld", output: CANNED_BODY },
    ];
    expect(classifyWithheld(runs)).toBe("product_failure_canned_no_usable_answer");
  });

  it('returns "correct_withhold" when multiple withheld runs all have non-canned substantive bodies', () => {
    const runs: RunLike[] = [
      { publication_state: "withheld", output: LEGITIMATE_WITHHOLD_BODY },
      { publication_state: "withheld", output: "Another substantive withhold message." },
    ];
    expect(classifyWithheld(runs)).toBe("correct_withhold");
  });

  it("handles publication_state with compound values like advisory_withheld", () => {
    const runs: RunLike[] = [
      { publication_state: "advisory_withheld", output: CANNED_BODY },
    ];
    expect(classifyWithheld(runs)).toBe("product_failure_canned_no_usable_answer");
  });
});
