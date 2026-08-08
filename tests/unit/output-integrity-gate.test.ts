// ═══════════════════════════════════════════════════════════════════════════
// OUTPUT INTEGRITY GATE — Task #1358 + Task #1359 regression tests
//
// Covers BREACH_OUTPUT_COLLAPSE detection for all three breach conditions:
//   (a) empty output
//   (b) output < 750 chars absolute
//   (c) output < 40% of baseline when baseline > 3,000 chars
// And BREACH_PLACEHOLDER_STUB detection:
//   (g) output matches a known apology/advisory-stub pattern
// And all gate-bypass conditions:
//   (d) publicationState = withheld
//   (e) publicationState = failed
//   (f) synthesisStatus = skipped_with_reason
// Task #1359 bypass conditions:
//   (h) synthesisStatus = not_reached  (emergency assembly path)
//   (i) synthesisStatus = completed + no significant collapse
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  checkOutputIntegrityGate,
  ABSOLUTE_MIN_CHARS,
  BASELINE_SUBSTANTIVE_THRESHOLD,
  RELATIVE_MIN_RATIO,
} from "../../server/lib/runtime/output/output-integrity-gate";

const sessionId = 9999;

// Helpers to build strings of known lengths.
function str(n: number): string {
  return "a".repeat(n);
}

describe("checkOutputIntegrityGate", () => {
  // ── Gate bypass conditions ──────────────────────────────────────────────

  it("(d) passes silently when publicationState=withheld, even with empty output", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: "",
      baselineOutput: str(5000),
      publicationState: "withheld",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
    expect(result.gateBypassReason).toBe("publication_state_withheld");
  });

  it("(e) passes silently when publicationState=failed, even with short output", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(100),
      baselineOutput: str(5000),
      publicationState: "failed",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
    expect(result.gateBypassReason).toBe("publication_state_failed");
  });

  it("(f) passes silently when synthesisStatus=skipped_with_reason", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(100),
      baselineOutput: str(5000),
      publicationState: "certified",
      synthesisStatus: "skipped_with_reason",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
    expect(result.gateBypassReason).toBe("synthesis_skipped_with_reason");
  });

  // ── Breach condition (j): skipped_with_reason + empty output — NOT bypassed ─

  it("(j1) breaches when synthesisStatus=skipped_with_reason but output is empty", () => {
    // The skipped_with_reason bypass only applies when there IS a non-empty
    // output to deliver. An empty output must be caught unconditionally by
    // check (a) regardless of synthesisStatus.
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: "",
      baselineOutput: str(5000),
      publicationState: "certified",
      synthesisStatus: "skipped_with_reason",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
    expect(result.gateBypassReason).toBe(null);
  });

  // ── Breach condition (a): empty output ─────────────────────────────────

  it("(a1) breaches when synthesizedOutput is null", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: null,
      baselineOutput: str(5000),
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
    expect(result.outputLen).toBe(0);
  });

  it("(a2) breaches when synthesizedOutput is empty string", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: "   ",
      baselineOutput: null,
      publicationState: "certified",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
    expect(result.outputLen).toBe(0);
  });

  // ── Breach condition (b): below absolute minimum (750 chars) ──────────
  // The 750-char absolute floor is enforced for ALL non-withheld/non-failed
  // publications. A certified or advisory output under 750 chars indicates
  // synthesis compression or a stub output.

  it("(b1) breaches when outputLen < 750 — short advisory stub", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(371),  // Beta 35's observed compressed output
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
    expect(result.outputLen).toBe(371);
  });

  it("(b2) breaches at exactly 749 chars (boundary — 1 below minimum)", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(ABSOLUTE_MIN_CHARS - 1),
      baselineOutput: null,
      publicationState: "certified",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
  });

  it("(b3) passes at exactly 750 chars (boundary — at minimum)", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(ABSOLUTE_MIN_CHARS),
      baselineOutput: null,
      publicationState: "certified",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });

  // ── Breach condition (c): below relative floor vs large baseline ────────

  it("(c1) breaches Beta 35 scenario: outputLen=371, baselineLen=6000 — below 40%", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(750),  // passes absolute min but fails relative
      baselineOutput: str(6000),    // baseline > 3000, 40% = 2400
      publicationState: "advisory",
    });
    // 750 < 6000 * 0.4 = 2400 → breach
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
  });

  it("(c2) baseline exactly at threshold (3000): relative check not applied", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(ABSOLUTE_MIN_CHARS),  // 750
      baselineOutput: str(BASELINE_SUBSTANTIVE_THRESHOLD),  // exactly 3000
      publicationState: "certified",
    });
    // 3000 is NOT > 3000, so relative check is skipped
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });

  it("(c3) baseline 3001 chars: relative check fires — output must be ≥ 1201 chars", () => {
    const baselineLen = BASELINE_SUBSTANTIVE_THRESHOLD + 1; // 3001
    const minRequired = Math.ceil(baselineLen * RELATIVE_MIN_RATIO); // 1201
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(minRequired - 1), // 1200 — 1 below
      baselineOutput: str(baselineLen),
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
  });

  it("(c4) passes when output meets the relative floor", () => {
    const baselineLen = 6000;
    const minRequired = Math.ceil(baselineLen * RELATIVE_MIN_RATIO); // 2400
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(minRequired),  // exactly at floor
      baselineOutput: str(baselineLen),
      publicationState: "certified",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });

  it("(c5) small baseline (below threshold): only absolute check applies", () => {
    // baseline = 1000 chars (below 3000 threshold) — relative check must NOT fire
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(ABSOLUTE_MIN_CHARS),  // 750 — meets absolute min
      baselineOutput: str(1000),                   // baseline < 3000 threshold
      publicationState: "advisory",
    });
    // 750 / 1000 = 75% — would fail 40% check, but baseline < 3000 so check skipped
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });

  // ── Breach condition (g): placeholder/advisory-stub semantic detection ──
  // Task #1358: outputs matching known apology/stub patterns are rejected
  // with BREACH_PLACEHOLDER_STUB even when they pass length checks.

  it("(g1) detects 'I'm sorry, I cannot' apology stub", () => {
    const stub = "I'm sorry, I cannot provide a detailed analysis of this topic. " + "a".repeat(800);
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: stub,
      baselineOutput: null,
      publicationState: "certified",
    });
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_PLACEHOLDER_STUB");
    expect(result.passed).toBe(false);
  });

  it("(g2) detects 'I cannot provide' stub", () => {
    const stub = "I cannot provide the requested analysis. " + "a".repeat(900);
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: stub,
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_PLACEHOLDER_STUB");
  });

  it("(g3) detects 'As an AI language model, I cannot' stub", () => {
    const stub = "As an AI language model, I cannot generate content of this nature. " + "a".repeat(900);
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: stub,
      baselineOutput: null,
      publicationState: "certified",
    });
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_PLACEHOLDER_STUB");
  });

  it("(g4) does NOT flag legitimate analysis output that mentions inability in passing", () => {
    // A real analysis that happens to contain words like "cannot" deep in the text
    const legitimate = "a".repeat(200) + " cannot be determined without further evidence. " + "b".repeat(900);
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: legitimate,
      baselineOutput: null,
      publicationState: "certified",
    });
    // Pattern only checks the first 400 chars and requires the phrase at the start
    expect(result.breach).toBe(false);
    expect(result.passed).toBe(true);
  });

  it("(g5) placeholder stub bypassed when publicationState=withheld (bypass takes precedence)", () => {
    const stub = "I'm sorry, I cannot provide this. " + "a".repeat(800);
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: stub,
      baselineOutput: null,
      publicationState: "withheld",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
    expect(result.gateBypassReason).toBe("publication_state_withheld");
  });

  // ── synthesisStatus=not_reached: treated as BREACH_OUTPUT_COLLAPSE ─────────
  // "not_reached" is NOT a gate bypass. Synthesis was never reached, so the
  // session has no legitimate output. The gate now returns breach=true so the
  // session is properly caught downstream (TERMINALIZATION_GUARD also
  // fail-closes these to failed/failed, making this belt-and-suspenders).

  it("(h1) not_reached + short output: BREACHES gate (synthesis never reached)", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(371),
      baselineOutput: null,
      publicationState: "advisory",
      synthesisStatus: "not_reached",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
    expect(result.gateBypassReason).toBeNull();
  });

  it("(h2) not_reached + empty output: BREACHES gate (synthesis never reached)", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: null,
      baselineOutput: str(5000),
      publicationState: "advisory",
      synthesisStatus: "not_reached",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
    expect(result.gateBypassReason).toBeNull();
  });

  it("(h3) not_reached + placeholder-stub: BREACHES gate (synthesis never reached)", () => {
    const stub = "I'm sorry, I cannot provide this analysis. " + str(800);
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: stub,
      baselineOutput: null,
      publicationState: "advisory",
      synthesisStatus: "not_reached",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
    expect(result.gateBypassReason).toBeNull();
  });

  // ── synthesisStatus=completed: hardened absolute floor (Fix 1, Task #1358) ─
  // The absolute minimum (750-char) is now unconditional: it runs BEFORE the
  // synthesis_completed_no_collapse bypass. "completed" (and its canonical alias
  // "succeeded") only waive the RELATIVE floor (check c), never the absolute
  // floor (check b). Sessions where synthesis "completed" with < 750 chars
  // indicate a canned-stub output, not legitimate short analysis.

  it("(i1) completed + no baseline + short output (360ch): BREACHES absolute minimum", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(360),
      baselineOutput: null,
      publicationState: "advisory",
      synthesisStatus: "completed",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
    expect(result.gateBypassReason).toBeNull();
  });

  it("(i2) completed + equal baseline (616ch): BREACHES absolute minimum (616 < 750)", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(616),
      baselineOutput: str(616),
      publicationState: "certified",
      synthesisStatus: "completed",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
    expect(result.gateBypassReason).toBeNull();
  });

  it("(i3) completed + ≥80% of large baseline: bypasses relative-floor", () => {
    // 3200/4000 = 80% — exactly at threshold, so bypass fires
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(3200),
      baselineOutput: str(4000),
      publicationState: "certified",
      synthesisStatus: "completed",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
    expect(result.gateBypassReason).toBe("synthesis_completed_no_collapse");
  });

  it("(i4) completed + <80% of baseline: does NOT bypass (significant collapse detected)", () => {
    // 1000/5000 = 20% — significant collapse, bypass must not fire
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(1000),
      baselineOutput: str(5000),
      publicationState: "advisory",
      synthesisStatus: "completed",
    });
    // 1000 < 750 absolute min fires first
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.gateBypassReason).toBeNull();
  });

  it("(i5) completed + no-collapse bypass does NOT waive empty-output check", () => {
    // synthesisStatus=completed with empty output: empty-output fires before bypass
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: "   ",
      baselineOutput: null,
      publicationState: "certified",
      synthesisStatus: "completed",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
    expect(result.gateBypassReason).toBeNull();
  });

  it("(i6) completed + no-collapse bypass does NOT waive placeholder-stub check", () => {
    // synthesisStatus=completed with stub content: stub detection fires before bypass
    const stub = "I'm sorry, I cannot provide this analysis. " + str(800);
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: stub,
      baselineOutput: null,
      publicationState: "certified",
      synthesisStatus: "completed",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_PLACEHOLDER_STUB");
    expect(result.gateBypassReason).toBeNull();
  });

  // ── Gate result structure validation ───────────────────────────────────

  it("result carries correct metadata fields", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(2000),
      baselineOutput: str(4000),
      publicationState: "certified",
    });
    expect(result.absoluteMinChars).toBe(ABSOLUTE_MIN_CHARS);
    expect(result.relativeMinRatio).toBe(RELATIVE_MIN_RATIO);
    expect(result.outputLen).toBe(2000);
    expect(result.baselineLen).toBe(4000);
    expect(result.gateBypassReason).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Task #1883 — Refusal / boilerplate / fake-refusal detection
//
// Tests cover:
//   (e) BREACH_REFUSAL_PHRASE — explicit refusal phrases in output
//   (f) BREACH_BOILERPLATE_OPENER — generic boilerplate at start of output
//   (g) BREACH_FAKE_REFUSAL — canned evasion without reasoning chain
//   False-positive guard — legitimate uncertainty language must not fail
//   Rescue-path proxy — checks that synthesisStatus="rescue" receives full checks
//   Synthesis bypass does NOT waive semantic checks
// ═══════════════════════════════════════════════════════════════════════════

// Helpers — realistic substantive text to pad outputs past the length floor.
const SUBSTANTIVE_SUFFIX = " The available evidence points in a clear direction. Drawing on the presented data and contextual factors, a structured analysis reveals several key dimensions worth examining. First, the framing of the problem itself constrains the solution space considerably. Second, the temporal dynamics at play here introduce compounding effects that simple linear models underestimate. Third, a reasonable interpretation of the inputs suggests a meaningful signal beyond statistical noise. Taken together, these three observations support a coherent conclusion that can be stated with moderate-to-high confidence.";

function withSuffix(prefix: string): string {
  // Ensure output is above the ABSOLUTE_MIN_CHARS floor (750) so only the
  // semantic check under test fires, not the length check.
  const combined = prefix + SUBSTANTIVE_SUFFIX;
  return combined.length >= ABSOLUTE_MIN_CHARS
    ? combined
    : combined + " ".repeat(ABSOLUTE_MIN_CHARS - combined.length + 10) + "additional context to meet floor";
}

describe("checkOutputIntegrityGate — BREACH_REFUSAL_PHRASE (Task #1883)", () => {
  // ── (e1-e4): REFUSAL_PHRASES match anywhere in output ──

  it("(e1) blocks 'i cannot answer' — direct refusal", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("i cannot answer this question because the framing is unclear."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_REFUSAL_PHRASE");
  });

  it("(e2) blocks 'insufficient information' — refusal by data claim", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("There is insufficient information to reach a conclusion."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_REFUSAL_PHRASE");
  });

  it("(e3) blocks \"i don't have enough\" — knowledge-gap refusal", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("I don't have enough context to provide a reliable answer here."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_REFUSAL_PHRASE");
  });

  it("(e4) blocks \"i'm unable to provide\" mid-sentence — capability refusal", () => {
    // Phrase is mid-sentence so it doesn't match the ^-anchored placeholder stub
    // patterns, but REFUSAL_PHRASES still catches it via whole-output scan.
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("The request was reviewed in full context. At this point I'm unable to provide a reliable conclusion for the reasons outlined above."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_REFUSAL_PHRASE");
  });

  it("(e5) breachDetail is populated for refusal phrase block", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("i cannot answer this."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.breachDetail).not.toBeNull();
    expect(result.breachDetail).toContain("refusal phrase");
  });
});

describe("checkOutputIntegrityGate — BREACH_BOILERPLATE_OPENER (Task #1883)", () => {
  // ── (f1-f4): GENERIC_BOILERPLATE_PATTERNS match at start of output ──

  it("(f1) blocks 'Certainly, here is' opener", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("Certainly, here is a detailed analysis of the situation."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_BOILERPLATE_OPENER");
  });

  it("(f2) blocks 'I'd be happy to help' opener", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("I'd be happy to help you with this analysis."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_BOILERPLATE_OPENER");
  });

  it("(f3) blocks 'Of course, ' opener", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("Of course, I will provide a comprehensive breakdown."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_BOILERPLATE_OPENER");
  });

  it("(f4) blocks 'Great question!' opener", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("Great question! Let me walk through the key considerations."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_BOILERPLATE_OPENER");
  });

  it("(f5) does NOT block 'certainly' appearing mid-analysis, not as opener", () => {
    // 'certainly' deep in the text should not trigger the opener check
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("The evidence points in one direction, and this will certainly affect the outcome significantly."),
      baselineOutput: null,
      publicationState: "certified",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });
});

describe("checkOutputIntegrityGate — BREACH_FAKE_REFUSAL (Task #1883)", () => {
  // ── (g1-g3): FAKE_REFUSAL_PATTERNS without reasoning chain ──

  it("(g1) blocks 'i cannot determine' without reasoning chain", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("I cannot determine the correct answer to this question."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_FAKE_REFUSAL");
  });

  it("(g2) blocks 'this question is unanswerable' without reasoning chain", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("This question is unanswerable given the available information."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_FAKE_REFUSAL");
  });

  it("(g3) blocks 'i lack the expertise to' without reasoning chain", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("I lack the expertise to evaluate this case properly."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_FAKE_REFUSAL");
  });

  it("(g4) PASSES 'i cannot determine' WITH a reasoning chain — reasoned knowledge gap", () => {
    // The reasoning chain indicators excuse a fake-refusal pattern match.
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("I cannot determine the outcome because the available data contains contradictory signals that cannot be resolved without additional context from the primary source documents."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });

  it("(g5) PASSES 'i cannot determine' WITH 'given that' reasoning chain", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("I cannot determine the final outcome given that the two primary constraints directly contradict each other and no priority ordering has been specified."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });
});

describe("checkOutputIntegrityGate — false-positive guard (Task #1883)", () => {
  // Legitimate uncertainty language inside substantive analysis must not fire.

  it("'cannot' mid-analysis does not false-positive (not a refusal phrase)", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("You cannot treat this as risk-free. The compounding dynamics here are well-documented."),
      baselineOutput: null,
      publicationState: "certified",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });

  it("'I cannot call this a clean yes' does not false-positive", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("I cannot call this a clean yes, but the stronger move is to decline given the available evidence."),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });

  it("'does not mean you should quit' does not false-positive", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("This does not mean you should quit immediately. The analysis supports a graduated transition strategy."),
      baselineOutput: null,
      publicationState: "certified",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });

  it("substantive analysis with no refusal/boilerplate language passes cleanly", () => {
    // withSuffix ensures total length > ABSOLUTE_MIN_CHARS without relying on
    // trailing whitespace (which is stripped by the gate's .trim() call).
    const substantive =
      "The evidence points toward a clear operational risk. Three independent signals " +
      "corroborate this assessment: first, the historical precedent in comparable cases; " +
      "second, the structural incentive misalignment present in the current arrangement; " +
      "third, the timing window that makes remediation increasingly costly. " +
      "Taken together, these factors support a high-confidence advisory outcome. " +
      "The recommended course of action involves staged mitigation with defined checkpoints.";
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix(substantive),
      baselineOutput: null,
      publicationState: "advisory",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });
});

describe("checkOutputIntegrityGate — rescue-path proxy (Task #1883)", () => {
  // Simulates how finalization-gate.ts calls checkOutputIntegrityGate from
  // rescue paths: synthesisStatus="rescue", publicationState="advisory".
  // Proves the new semantic checks fire when called from that context.

  it("(k1) rescue-path body with refusal phrase is blocked", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("I cannot answer this in the current context."),
      baselineOutput: null,
      publicationState: "advisory",
      synthesisStatus: "rescue",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_REFUSAL_PHRASE");
  });

  it("(k2) rescue-path body with boilerplate opener is blocked", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("Certainly, here is the analysis you requested."),
      baselineOutput: null,
      publicationState: "advisory",
      synthesisStatus: "rescue",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_BOILERPLATE_OPENER");
  });

  it("(k3) rescue-path body with fake refusal (no reasoning) is blocked", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("I cannot determine the answer here."),
      baselineOutput: null,
      publicationState: "advisory",
      synthesisStatus: "rescue",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_FAKE_REFUSAL");
  });

  it("(k4) rescue-path body with fake refusal + reasoning chain passes", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("I cannot determine the precise timeline because the underlying data source has a known 48-hour reporting lag, which means the most recent entries are provisional."),
      baselineOutput: null,
      publicationState: "advisory",
      synthesisStatus: "rescue",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });

  it("(k5) valid rescue body with substantive content passes", () => {
    const substantive =
      "Based on the available phase outputs, the analysis converges on a consistent " +
      "signal. The risk profile here is moderate-to-elevated, with three contributing " +
      "factors: timeline compression, stakeholder misalignment, and prior incident pattern. " +
      "The recommended advisory posture is cautious engagement with defined exit criteria. " +
      str(500); // 500 'a's ensures total length > ABSOLUTE_MIN_CHARS (750)
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: substantive,
      baselineOutput: null,
      publicationState: "advisory",
      synthesisStatus: "rescue",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });
});

describe("checkOutputIntegrityGate — synthesis bypass does NOT waive semantic checks (Task #1883)", () => {
  // synthesisStatus="completed" waives the RELATIVE floor check only.
  // It must NOT waive refusal/boilerplate/fake-refusal detection.

  it("refusal phrase is blocked even when synthesisStatus=completed and output is long", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("I cannot answer this question. The request falls outside what can be addressed."),
      baselineOutput: str(1000),
      publicationState: "advisory",
      synthesisStatus: "completed",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_REFUSAL_PHRASE");
    expect(result.gateBypassReason).toBeNull();
  });

  it("boilerplate opener is blocked even when synthesisStatus=completed", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("Certainly, here is a thorough overview of the situation as requested."),
      baselineOutput: str(1000),
      publicationState: "certified",
      synthesisStatus: "completed",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_BOILERPLATE_OPENER");
    expect(result.gateBypassReason).toBeNull();
  });

  it("fake refusal is blocked even when synthesisStatus=succeeded", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: withSuffix("I cannot determine the outcome from the information provided."),
      baselineOutput: str(1000),
      publicationState: "advisory",
      synthesisStatus: "succeeded",
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_FAKE_REFUSAL");
    expect(result.gateBypassReason).toBeNull();
  });
});
