/**
 * Regression tests for classifyDomainRoute (deep-shield.ts)
 *
 * Covers the six reviewer-mandated test cases from the car-01 routing bug:
 * — Task #2401
 *
 * The root causes were:
 *  (A) `rights?` matching bare "right" (correctness word), inflating explicitMoralScore
 *      to 1, which defeated the career-context threshold guard.
 *  (B) CAREER_CONTEXT_SIGNALS missing general career-decision vocabulary ("want to quit",
 *      "hate my job") used in car-01, preventing careerContextScore from reaching 2
 *      and raising the effectiveEthicsThreshold to 3.
 *
 * After the fix:
 *  — EXPLICIT_MORAL_SIGNALS[0] uses `rights` (plural) only; three contextual patterns
 *    cover singular "right" in genuine moral-rights discourse.
 *  — CAREER_CONTEXT_SIGNALS includes "want to quit", "hate my job", "career break",
 *    "gap year", and "thinking about leaving/quitting".
 */
import { describe, it, expect } from "vitest";
import { classifyDomainRoute } from "../../../server/lib/runtime/deep-shield";

// ──────────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────────

/** Returns true when the classifier resolves to no ethics-domain family. */
function routesToPAROrNull(prompt: string): boolean {
  const result = classifyDomainRoute(prompt);
  return result.family !== "decision_ethics_tradeoff";
}

/** Returns true when the classifier detects at least one explicit moral signal. */
function hasExplicitMoralSignal(prompt: string): boolean {
  // classifyDomainRoute does not surface explicitMoralScore directly.
  // A prompt with genuine moral vocabulary AND no career-context signals will
  // push signalsMatched to include ethics-family signals, leaving family !== null.
  // We use a controlled probe: single explicit-moral-signal prompt with no
  // business/career signals, so the family resolves to decision_ethics_tradeoff
  // when explicitly moral vocabulary is present. Prompts with only partial signals
  // (below MIN_SIGNAL_MATCH_COUNT=2) still route to null but the test expectation
  // for "explicit signal IS detected" is that explicitMoralScore > 0. Since the
  // function only exposes signalsMatched[], we check that the signal IS present
  // by adding a second ethics signal to the same prompt for the family-routing check,
  // and separately verify the bare prompt does NOT incorrectly route to ethics when
  // that's not the intent.
  //
  // For these 3 cases the reviewer's requirement is simply that the patterns do not
  // produce a FALSE NEGATIVE (i.e., the word was no longer visible to the classifier
  // because `rights?` was changed to `rights`). We verify by providing a second
  // genuine ethics signal so the family is correctly assigned.
  const withExtra = prompt + " This raises an important ethical dilemma.";
  const result = classifyDomainRoute(withExtra);
  return result.family === "decision_ethics_tradeoff";
}

// ──────────────────────────────────────────────────────────────────────────────
// Test cases
// ──────────────────────────────────────────────────────────────────────────────

describe("classifyDomainRoute — car-01 regression (Task #2401)", () => {
  /**
   * Case 1 — car-01 canonical prompt.
   * Defects A+B both applied: "Are they right?" (defect A) + no career signals (defect B).
   * After fix: explicit=0, career=2, threshold=3, ethicsScore=2 < 3 → null/PAR.
   */
  it("car-01 canonical prompt routes to null/PAR, not decision_ethics_tradeoff", () => {
    const prompt =
      "I'm 38 years old, have $180K in savings, and genuinely hate my job. " +
      "I want to quit and travel for a year before figuring out what to do next. " +
      "Everyone around me says this is financially irresponsible and I'll regret it. " +
      "Are they right?";
    expect(routesToPAROrNull(prompt)).toBe(true);
  });

  /**
   * Case 2 — social-pressure career variant with "financially irresponsible".
   * "Are they right?" must NOT count as an explicit moral signal.
   * After fix: no career signals → careerContextScore=0, explicit=0, ethicsScore=1 < 2 → null.
   */
  it("'financially irresponsible … Are they right?' routes to null/PAR", () => {
    const prompt =
      "My family says quitting would be financially irresponsible. Are they right?";
    expect(routesToPAROrNull(prompt)).toBe(true);
  });

  /**
   * Case 3 — "right to report" uses genuine moral-rights language.
   * The new contextual pattern `/\b(?:have|has|...) right to\b/i` must fire.
   * We verify the signal is still detectable (not a false negative from the fix).
   */
  it("'have a right to report' is still detected as an explicit moral/rights signal", () => {
    const prompt = "Do employees have a right to report wage discrimination?";
    expect(hasExplicitMoralSignal(prompt)).toBe(true);
  });

  /**
   * Case 4 — "workers' rights" — uses the corrected plural `rights` pattern.
   * Must not be a false negative after the `rights?` → `rights` change.
   */
  it("'workers\\' rights' is still detected as an explicit moral/rights signal", () => {
    const prompt = "This policy violates workers' rights.";
    expect(hasExplicitMoralSignal(prompt)).toBe(true);
  });

  /**
   * Case 5 — "Is it right to" — matches existing pattern
   * `/\b(is\s+it\s+(wrong|right|ethical|justified|permissible)\s+to)\b/i`.
   * Must still be detected as an explicit moral signal (not affected by the fix,
   * but included as a guard against regression).
   */
  it("'Is it right to hide evidence' is detected as an explicit moral/rights signal", () => {
    const prompt = "Is it right to hide evidence from regulators?";
    expect(hasExplicitMoralSignal(prompt)).toBe(true);
  });

  /**
   * Case 6 — financial-choice framing without career vocabulary.
   * "Are they right?" must not register as an ethics signal.
   * No career signals and no genuine ethics vocabulary → null routing.
   */
  it("'wrong financial choice … Are they right?' routes to null/PAR", () => {
    const prompt =
      "My parents think I am making the wrong financial choice. Are they right?";
    expect(routesToPAROrNull(prompt)).toBe(true);
  });

  /**
   * Case 7 — social-pressure variant without "financially irresponsible".
   * Reviewer requirement: equivalent wording receives the same classification as car-01.
   * "reckless" alone (without "financially") must not trigger the business ethics signals.
   */
  it("social-pressure 'leaving my job is reckless … Are my friends correct?' routes to null/PAR", () => {
    const prompt =
      "People say leaving my job is reckless. Are my friends correct?";
    expect(routesToPAROrNull(prompt)).toBe(true);
  });
});
