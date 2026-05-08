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

  // ── synthesisStatus=not_reached: emergency assembly path bypass (Task #1364) ──
  // "not_reached" IS a gate bypass with gateBypassReason="synthesis_not_reached".
  // Synthesis was never started, so length and stub checks are not meaningful.
  // In production the TERMINALIZATION_GUARD also fail-closes these sessions to
  // failed/failed (triggering the publicationState bypass before this check),
  // making this bypass belt-and-suspenders for direct invocation / legacy paths.

  it("(h1) not_reached + short output: BYPASSES gate (synthesis_not_reached)", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(371),
      baselineOutput: null,
      publicationState: "advisory",
      synthesisStatus: "not_reached",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
    expect(result.breachType).toBeNull();
    expect(result.gateBypassReason).toBe("synthesis_not_reached");
  });

  it("(h2) not_reached + empty output: BYPASSES gate (synthesis_not_reached)", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: null,
      baselineOutput: str(5000),
      publicationState: "advisory",
      synthesisStatus: "not_reached",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
    expect(result.breachType).toBeNull();
    expect(result.gateBypassReason).toBe("synthesis_not_reached");
  });

  it("(h3) not_reached + placeholder-stub: BYPASSES gate (synthesis_not_reached)", () => {
    const stub = "I'm sorry, I cannot provide this analysis. " + str(800);
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: stub,
      baselineOutput: null,
      publicationState: "advisory",
      synthesisStatus: "not_reached",
    });
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
    expect(result.breachType).toBeNull();
    expect(result.gateBypassReason).toBe("synthesis_not_reached");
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
