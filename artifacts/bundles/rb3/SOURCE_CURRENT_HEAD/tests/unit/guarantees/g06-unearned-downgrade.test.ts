// ═══════════════════════════════════════════════════════════════════════════
// G6 — Unearned downgrades strip recommendation language.
//
// User-visible claim: when a session is downgraded to advisory WITHOUT
// having earned a recommendation, the delivered body contains no definitive
// recommendation or high-confidence language.
//
// P1 (causal production): rewriteToAdvisory (earned=false) deterministically
//     rewrites recommendation/confidence vocabulary and replaces the
//     executive-brief and confidence blocks — the advisory framing the user
//     sees is produced by this rewrite of the real body.
// P2 (receipt provability): assertAdvisoryInvariant re-checks the FINAL body
//     against the forbidden vocabulary and throws if certified language
//     survived — the delivered receipt is re-checkable at any time.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  rewriteToAdvisory,
  assertAdvisoryInvariant,
} from "../../../server/lib/runtime/terminal-authority";

const CERTIFIED_STYLE_BODY = [
  "## Executive Brief",
  "<!-- BLOCK_EXECUTIVE_BRIEF -->",
  "Option A is recommended with high confidence. It is the best option available.",
  "<!-- /BLOCK_EXECUTIVE_BRIEF -->",
  "",
  "## Analysis",
  "You should proceed with option A this quarter. The recommendation rests on three converging signals.",
  "",
  "<!-- BLOCK_CONFIDENCE -->",
  "High confidence: all validators passed.",
  "<!-- /BLOCK_CONFIDENCE -->",
].join("\n");

describe("G6/P1 — unearned rewrite strips definitive language", () => {
  it("strips 'recommended', 'recommendation', 'best option', and 'should' on decision routes", () => {
    const out = rewriteToAdvisory(CERTIFIED_STYLE_BODY, "low");
    expect(out).not.toMatch(/\brecommended\b/i);
    expect(out).not.toMatch(/\bbest option\b/i);
    expect(out).not.toMatch(/\bshould\b/i);
    // "recommendation" → "tentative consideration" in the Analysis section (outside the replaced block)
    expect(out).toMatch(/tentative consideration/);
    // "should" → "may" in the Analysis section
    expect(out).toMatch(/\bmay\b/);
    // The exec-brief block is replaced wholesale — no recommendation language survives it
    expect(out).toMatch(/No definitive recommendation can be made/);
  });

  it("removes every high-confidence claim", () => {
    const out = rewriteToAdvisory(CERTIFIED_STYLE_BODY, "low");
    expect(out).not.toMatch(/\bhigh confidence\b/i);
    // The confidence block is replaced wholesale with the insufficient-confidence template
    expect(out).toMatch(/Confidence is insufficient for a definitive recommendation/);
  });

  it("replaces the executive brief with explicit no-recommendation framing", () => {
    const out = rewriteToAdvisory(CERTIFIED_STYLE_BODY, "low");
    expect(out).toMatch(/No definitive recommendation can be made under current uncertainty/);
  });

  it("replaces the confidence block with insufficient-confidence framing", () => {
    const out = rewriteToAdvisory(CERTIFIED_STYLE_BODY, "low");
    expect(out).toMatch(/Confidence is insufficient for a definitive recommendation/);
  });

  it("non-decision advisory routes keep supportive 'should' but still lose recommendation claims (Task #2192)", () => {
    const grief =
      "You should not blame yourself for what happened. Option A is recommended with high confidence.";
    const out = rewriteToAdvisory(grief, "low", "personal_advisory_reflection");
    expect(out).toMatch(/\bshould not blame yourself\b/i); // supportive language preserved
    expect(out).not.toMatch(/\brecommended\b/i);
    expect(out).not.toMatch(/\bhigh confidence\b/i);
  });

  it("empty body passes through unchanged (no fabricated advisory text)", () => {
    expect(rewriteToAdvisory("", "low")).toBe("");
  });
});

describe("G6/P2 — the delivered receipt is re-checkable via assertAdvisoryInvariant", () => {
  it("the ORIGINAL certified-style body FAILS the advisory invariant", () => {
    expect(() => assertAdvisoryInvariant("advisory", CERTIFIED_STYLE_BODY, false)).toThrow(
      /recommendation language/,
    );
  });

  it("the rewritten body PASSES the advisory invariant (rewrite → invariant composition holds)", () => {
    const out = rewriteToAdvisory(CERTIFIED_STYLE_BODY, "low");
    expect(() => assertAdvisoryInvariant("advisory", out, false)).not.toThrow();
  });

  it("the invariant only polices advisory verdicts — certified bodies are out of scope", () => {
    expect(() => assertAdvisoryInvariant("certified", CERTIFIED_STYLE_BODY, false)).not.toThrow();
  });

  it("the rewrite is deterministic and idempotent — re-running it reproduces the identical receipt", () => {
    const once = rewriteToAdvisory(CERTIFIED_STYLE_BODY, "low");
    const again = rewriteToAdvisory(CERTIFIED_STYLE_BODY, "low");
    const twice = rewriteToAdvisory(once, "low");
    expect(again).toBe(once);
    expect(() => assertAdvisoryInvariant("advisory", twice, false)).not.toThrow();
  });
});
