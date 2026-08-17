// ═══════════════════════════════════════════════════════════════════════════
// G10 — Earned recommendations survive an advisory downgrade.
//
// User-visible claim: when a recommendation was legitimately earned before a
// non-answer-critical downgrade, the delivered advisory KEEPS the
// recommendation with measured confidence instead of gutting it.
//
// P1 (causal production): rewriteToAdvisory (earned=true, Task #2231 R3)
//     preserves the recommendation language and the executive brief the
//     analysis actually earned, converting only certification-level
//     confidence claims to measured form.
// P2 (receipt provability): assertAdvisoryInvariant with recommendation-
//     earned=true admits preserved recommendation language while still
//     rejecting any surviving unmeasured high-confidence claim — the earned
//     receipt is re-checkable under its own (weaker but explicit) invariant.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  rewriteToAdvisory,
  assertAdvisoryInvariant,
} from "../../../server/lib/runtime/terminal-authority";

const EARNED_BODY = [
  "## Executive Brief",
  "<!-- BLOCK_EXECUTIVE_BRIEF -->",
  "Option A is recommended. You should proceed this quarter — it is the best option available.",
  "<!-- /BLOCK_EXECUTIVE_BRIEF -->",
  "",
  "## Analysis",
  "The recommendation rests on three converging signals with high confidence.",
  "",
  "<!-- BLOCK_CONFIDENCE -->",
  "High confidence: all validators passed.",
  "<!-- /BLOCK_CONFIDENCE -->",
].join("\n");

describe("G10/P1 — earned downgrades preserve the recommendation the analysis produced", () => {
  it("keeps 'recommended', 'should', and 'best option' intact", () => {
    const out = rewriteToAdvisory(EARNED_BODY, "high", null, { earned: true });
    expect(out).toMatch(/\brecommended\b/i);
    expect(out).toMatch(/\bshould\b/i);
    expect(out).toMatch(/\bbest option\b/i);
  });

  it("keeps the earned executive brief instead of replacing it with no-recommendation framing", () => {
    const out = rewriteToAdvisory(EARNED_BODY, "high", null, { earned: true });
    expect(out).toMatch(/Option A is recommended/);
    expect(out).not.toMatch(/No definitive recommendation can be made/);
  });

  it("converts 'high confidence' claims to MEASURED confidence (no certification-level claim survives)", () => {
    const out = rewriteToAdvisory(EARNED_BODY, "high", null, { earned: true });
    expect(out).not.toMatch(/\bhigh confidence\b/i);
    expect(out).toMatch(/measured confidence/i);
  });

  it("the confidence block explains the advisory status without disowning the recommendation", () => {
    const out = rewriteToAdvisory(EARNED_BODY, "high", null, {
      earned: true,
      downgradeCause: ["certificate_render_failed"],
    });
    expect(out).toMatch(/advisory rather than certified/);
    expect(out).toMatch(/certificate_render_failed/);
    expect(out).toMatch(/The recommendation itself reflects the completed analysis/);
  });

  it("medium measured confidence is labeled as medium, not inflated", () => {
    const out = rewriteToAdvisory("Result stated with high confidence.", "medium", null, { earned: true });
    expect(out).toMatch(/medium confidence/i);
    expect(out).not.toMatch(/\bhigh confidence\b/i);
  });

  it("contrast with unearned: the SAME body under earned=false loses its recommendation", () => {
    const unearned = rewriteToAdvisory(EARNED_BODY, "low");
    expect(unearned).not.toMatch(/\brecommended\b/i);
    expect(unearned).not.toMatch(/\bbest option\b/i);
  });
});

describe("G10/P2 — the earned receipt is re-checkable under its explicit invariant", () => {
  it("the earned rewrite PASSES assertAdvisoryInvariant(earned=true) while keeping its recommendation", () => {
    const out = rewriteToAdvisory(EARNED_BODY, "high", null, { earned: true });
    expect(out).toMatch(/\brecommended\b/i); // recommendation survived …
    expect(() => assertAdvisoryInvariant("advisory", out, true)).not.toThrow(); // … and the receipt still verifies
  });

  it("an earned advisory that still claims high confidence FAILS the invariant", () => {
    expect(() =>
      assertAdvisoryInvariant("advisory", "Proceed with option A. High confidence in this result.", true),
    ).toThrow(/high confidence/i);
  });

  it("earned bodies would FAIL the strict unearned invariant — proving the earned path is an explicit, distinct contract", () => {
    const out = rewriteToAdvisory(EARNED_BODY, "high", null, { earned: true });
    expect(() => assertAdvisoryInvariant("advisory", out, false)).toThrow(
      /recommendation language/,
    );
  });

  it("the earned rewrite is deterministic — the same receipt is reproduced on every run", () => {
    const a = rewriteToAdvisory(EARNED_BODY, "high", null, { earned: true, downgradeCause: ["x"] });
    const b = rewriteToAdvisory(EARNED_BODY, "high", null, { earned: true, downgradeCause: ["x"] });
    expect(b).toBe(a);
  });
});
