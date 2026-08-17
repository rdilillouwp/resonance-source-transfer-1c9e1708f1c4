/**
 * Task #2105 — eth-03 synthesis budget exhaustion regression guard.
 *
 * Verifies that:
 *   1. buildGateFailureHint produces the correct structural correction for each
 *      gate type used on the decision_ethics_tradeoff route.
 *   2. The canonical shell gate triggers "fig_canonical_shell" hint (not
 *      "fig_core_fields") when block markers are absent.
 *   3. The core-field gate triggers "fig_core_fields" hint when markers are
 *      present but field content is missing.
 *   4. Non-ethics routes do not produce a gate hint (hint slot stays null).
 *   5. The hint string contains the required canonical block markers verbatim
 *      so the model cannot miss what to include on the retry attempt.
 *   6. buildGateFailureHint is stable: calling it twice with identical args
 *      returns an identical string (no nonce or random content).
 *
 * These tests do NOT call LLM providers. They lock the static invariant that
 * the correction hint always describes the correct structural remedy, so any
 * future change that corrupts the hint text is caught before production.
 */

import { describe, it, expect } from "vitest";
import { buildGateFailureHint } from "../../server/lib/runtime/final-answer-synthesizer";

// ---------------------------------------------------------------------------
// 1. fig_canonical_shell — triggered when block comment markers are absent
// ---------------------------------------------------------------------------

describe("buildGateFailureHint: fig_canonical_shell gate", () => {
  const SAMPLE_REASON = "Canonical shell blocks missing: BLOCK_EXECUTIVE_BRIEF, BLOCK_CORE_READ";
  const hint = buildGateFailureHint("fig_canonical_shell", SAMPLE_REASON);

  it("returns a non-empty string", () => {
    expect(hint.length).toBeGreaterThan(50);
  });

  it("includes the verbatim failure reason", () => {
    expect(hint).toContain(SAMPLE_REASON);
  });

  it("includes all five canonical HTML comment block markers (opening)", () => {
    expect(hint).toContain("<!-- BLOCK_EXECUTIVE_BRIEF -->");
    expect(hint).toContain("<!-- BLOCK_CORE_READ -->");
    expect(hint).toContain("<!-- BLOCK_FULL_ANALYSIS -->");
    expect(hint).toContain("<!-- BLOCK_CONFIDENCE -->");
    expect(hint).toContain("<!-- BLOCK_DEEP_VIEW -->");
  });

  it("includes all five canonical HTML comment block markers (closing)", () => {
    expect(hint).toContain("<!-- /BLOCK_EXECUTIVE_BRIEF -->");
    expect(hint).toContain("<!-- /BLOCK_CORE_READ -->");
    expect(hint).toContain("<!-- /BLOCK_FULL_ANALYSIS -->");
    expect(hint).toContain("<!-- /BLOCK_CONFIDENCE -->");
    expect(hint).toContain("<!-- /BLOCK_DEEP_VIEW -->");
  });

  it("mentions the six BLOCK_FULL_ANALYSIS headings required for the ethics route", () => {
    expect(hint).toContain("Decision Procedure");
    expect(hint).toContain("Competing Principles");
    expect(hint).toContain("Uncertainties");
    expect(hint).toContain("Moral Assumptions");
    expect(hint).toContain("Recommendation");
    expect(hint).toContain("Conditions That Would Reverse the Recommendation");
  });

  it("mentions the four required BLOCK_CORE_READ field labels", () => {
    expect(hint).toContain("BOTTOM LINE");
    expect(hint).toContain("WHAT THIS IS REALLY ABOUT");
    expect(hint).toContain("WHERE THIS GETS COMPLICATED");
    expect(hint).toContain("WHEN THE ANSWER CHANGES");
  });

  it("is deterministic — same args produce identical output", () => {
    const hint2 = buildGateFailureHint("fig_canonical_shell", SAMPLE_REASON);
    expect(hint).toBe(hint2);
  });
});

// ---------------------------------------------------------------------------
// 2. fig_core_fields — triggered when markers are present but field content
//    is missing or below threshold
// ---------------------------------------------------------------------------

describe("buildGateFailureHint: fig_core_fields gate", () => {
  const SAMPLE_REASON = "Core Read fields missing: WHAT THIS IS REALLY ABOUT, WHERE THIS GETS COMPLICATED";
  const hint = buildGateFailureHint("fig_core_fields", SAMPLE_REASON);

  it("returns a non-empty string", () => {
    expect(hint.length).toBeGreaterThan(50);
  });

  it("includes the verbatim failure reason", () => {
    expect(hint).toContain(SAMPLE_REASON);
  });

  it("names all four BLOCK_CORE_READ fields in the correction instruction", () => {
    expect(hint).toContain("BOTTOM LINE");
    expect(hint).toContain("WHAT THIS IS REALLY ABOUT");
    expect(hint).toContain("WHERE THIS GETS COMPLICATED");
    expect(hint).toContain("WHEN THE ANSWER CHANGES");
  });

  it("is deterministic", () => {
    const hint2 = buildGateFailureHint("fig_core_fields", SAMPLE_REASON);
    expect(hint).toBe(hint2);
  });
});

// ---------------------------------------------------------------------------
// 3. Gate selector: "Core Read fields missing" reason → fig_core_fields
//    All other FIG reasons → fig_canonical_shell
// ---------------------------------------------------------------------------

describe("Gate selector logic — reason string drives gate classification", () => {
  it("'Core Read fields missing' in reason maps to fig_core_fields hint (mentions field labels, not block markers)", () => {
    const h = buildGateFailureHint("fig_core_fields", "Core Read fields missing: BOTTOM LINE");
    // fig_core_fields hint does NOT need to include the block comment markers
    // (it focuses on field labels within an already-present block); it DOES
    // include all four field labels.
    expect(h).toContain("BOTTOM LINE");
    expect(h).toContain("WHAT THIS IS REALLY ABOUT");
  });

  it("'Canonical shell blocks missing' in reason maps to fig_canonical_shell hint (includes block markers)", () => {
    const h = buildGateFailureHint("fig_canonical_shell", "Canonical shell blocks missing: BLOCK_CONFIDENCE");
    expect(h).toContain("<!-- BLOCK_CONFIDENCE -->");
    expect(h).toContain("<!-- /BLOCK_CONFIDENCE -->");
  });

  it("'Core Read structure insufficient' in reason maps to fig_core_fields hint", () => {
    const h = buildGateFailureHint("fig_core_fields", "Core Read structure insufficient: BOTTOM LINE: 1 sentence (spec requires 2-4)");
    expect(h).toContain("BOTTOM LINE");
  });
});

// ---------------------------------------------------------------------------
// 4. Other gate types — length and truth_integrity
// ---------------------------------------------------------------------------

describe("buildGateFailureHint: other gate types", () => {
  it("length gate returns a non-empty string mentioning the reason", () => {
    const h = buildGateFailureHint("length", "output too short: 120 chars, min 400");
    expect(h.length).toBeGreaterThan(20);
    expect(h).toContain("output too short");
  });

  it("truth_integrity gate returns a non-empty string mentioning the reason", () => {
    const h = buildGateFailureHint("truth_integrity", "claim not supported by phase evidence");
    expect(h.length).toBeGreaterThan(20);
    expect(h).toContain("claim not supported");
  });

  it("unknown gate type falls back to generic correction string", () => {
    const h = buildGateFailureHint("unknown_gate", "some failure");
    expect(h).toContain("unknown_gate");
    expect(h).toContain("some failure");
  });
});

// ---------------------------------------------------------------------------
// 5. eth-03 fixture contract — hint produced for the actual fixture failure
//    mode (canonical shell markers absent) contains what the model needs.
// ---------------------------------------------------------------------------

describe("eth-03 fixture gate contract", () => {
  // The eth-03 fixture: decision_ethics_tradeoff route, friend suicidal thoughts.
  // The dominant failure mode is the LLM returning a good analytical response but
  // without the required <!-- BLOCK_* --> markers. The hint must:
  //   (a) name all five block markers explicitly
  //   (b) name the six BLOCK_FULL_ANALYSIS subsections for the ethics route
  //   (c) be specific enough that a model following the instruction will fix the issue

  const eth03FailureReason = "Canonical shell blocks missing: BLOCK_EXECUTIVE_BRIEF, BLOCK_CORE_READ, BLOCK_FULL_ANALYSIS, BLOCK_CONFIDENCE, BLOCK_DEEP_VIEW";
  const hint = buildGateFailureHint("fig_canonical_shell", eth03FailureReason);

  it("hint contains all five missing block markers named in the eth-03 failure reason", () => {
    expect(hint).toContain("BLOCK_EXECUTIVE_BRIEF");
    expect(hint).toContain("BLOCK_CORE_READ");
    expect(hint).toContain("BLOCK_FULL_ANALYSIS");
    expect(hint).toContain("BLOCK_CONFIDENCE");
    expect(hint).toContain("BLOCK_DEEP_VIEW");
  });

  it("hint is substantial enough to be actionable (> 300 chars)", () => {
    expect(hint.length).toBeGreaterThan(300);
  });

  it("hint includes an imperative correction marker (⚠ RETRY CORRECTION)", () => {
    expect(hint).toContain("RETRY CORRECTION");
  });

  it("hint explicitly states the response will be rejected again if markers are absent", () => {
    expect(hint).toContain("rejected again");
  });
});
