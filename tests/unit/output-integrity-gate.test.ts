// ═══════════════════════════════════════════════════════════════════════════
// OUTPUT INTEGRITY GATE — Task #1358 regression tests
//
// Covers BREACH_OUTPUT_COLLAPSE detection for all three breach conditions:
//   (a) empty output
//   (b) output < 750 chars absolute
//   (c) output < 40% of baseline when baseline > 3,000 chars
// And all gate-bypass conditions:
//   (d) publicationState = withheld
//   (e) publicationState = failed
//   (f) synthesisStatus = skipped_with_reason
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

  // ── Breach condition (b): below absolute minimum (benchmark mode only) ──
  // The 750-char absolute floor is a QA benchmark condition guard. In production
  // (benchmarkMode=false/omitted) short but valid outputs are allowed. Pass
  // benchmarkMode: true to activate the absolute-minimum enforcement.

  it("(b1) breaches when outputLen < 750 in benchmarkMode (short advisory stub)", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(371),  // Beta 35's observed compressed output
      baselineOutput: null,
      publicationState: "advisory",
      benchmarkMode: true,
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
    expect(result.breachType).toBe("BREACH_OUTPUT_COLLAPSE");
    expect(result.outputLen).toBe(371);
  });

  it("(b2) breaches at exactly 749 chars in benchmarkMode (boundary — 1 below minimum)", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(ABSOLUTE_MIN_CHARS - 1),
      baselineOutput: null,
      publicationState: "certified",
      benchmarkMode: true,
    });
    expect(result.passed).toBe(false);
    expect(result.breach).toBe(true);
  });

  it("(b2a) passes at 749 chars in production mode (benchmarkMode not set — no absolute floor)", () => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: str(ABSOLUTE_MIN_CHARS - 1),
      baselineOutput: null,
      publicationState: "certified",
    });
    // In production, short but non-empty outputs are valid (no absolute floor applied).
    expect(result.passed).toBe(true);
    expect(result.breach).toBe(false);
  });

  it("(b3) passes at exactly 750 chars (boundary — at minimum, both modes)", () => {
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
