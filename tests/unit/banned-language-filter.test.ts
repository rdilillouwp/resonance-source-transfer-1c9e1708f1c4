// ═══════════════════════════════════════════════════════════════════════════
// BANNED-LANGUAGE FILTER — Task #1438 regression tests
//
// Covers the post-match negation path (_isGuaranteeSafeInContext) that
// exempts guarantee-family words when a negation token appears AFTER the
// match in the same sentence (e.g. "guaranteed to fail without the fix").
// This path is complementary to the pre-match negation check (isNegatedHit)
// which is already exercised by other tests.
//
// Test matrix:
//   (a) "guaranteed to fail without the fix"  → NOT banned (post-match neg)
//   (b) "This is not guaranteed"              → NOT banned (pre-match neg)
//   (c) "I guarantee you'll love it"          → IS banned  (bare affirmative)
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import { containsBannedLanguage } from "../../server/lib/runtime/output/banned-language-filter";

describe("containsBannedLanguage — guarantee-family negation handling", () => {

  // ── (a) Post-match negation: "guaranteed to fail without the fix" ──────
  // The word "without" appears AFTER "guaranteed" in the same sentence.
  // _isGuaranteeSafeInContext must recognise "without" as a governing
  // negation token and mark the hit as safe.
  it('(a) does NOT flag "guaranteed to fail without the fix"', () => {
    const result = containsBannedLanguage("guaranteed to fail without the fix");
    expect(result).toBeNull();
  });

  it('(a) does NOT flag mid-sentence variant "The approach is guaranteed to fail without the patch"', () => {
    const result = containsBannedLanguage(
      "The approach is guaranteed to fail without the patch."
    );
    expect(result).toBeNull();
  });

  it('(a) does NOT flag "This is guaranteed to produce errors without proper configuration"', () => {
    const result = containsBannedLanguage(
      "This is guaranteed to produce errors without proper configuration."
    );
    expect(result).toBeNull();
  });

  // ── (b) Pre-match negation: "This is not guaranteed" ──────────────────
  // Standard negation lead-in — already covered by isNegatedHit, but
  // included here as an explicit regression anchor for the full pipeline.
  it('(b) does NOT flag "This is not guaranteed"', () => {
    const result = containsBannedLanguage("This is not guaranteed.");
    expect(result).toBeNull();
  });

  it('(b) does NOT flag "results aren\'t guaranteed"', () => {
    const result = containsBannedLanguage("results aren't guaranteed.");
    expect(result).toBeNull();
  });

  it('(b) does NOT flag "no guarantee that the model is correct"', () => {
    const result = containsBannedLanguage("no guarantee that the model is correct.");
    expect(result).toBeNull();
  });

  // ── (c) Bare affirmative: "I guarantee you'll love it" ─────────────────
  // No negation before or after — must be flagged as banned.
  it('(c) DOES flag "I guarantee you\'ll love it"', () => {
    const result = containsBannedLanguage("I guarantee you'll love it.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  it('(c) DOES flag "This analysis is guaranteed to be correct"', () => {
    const result = containsBannedLanguage("This analysis is guaranteed to be correct.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  it('(c) DOES flag bare "guaranteed" with no negation anywhere in sentence', () => {
    const result = containsBannedLanguage("The outcome is guaranteed.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  // ── Edge cases ──────────────────────────────────────────────────────────
  // Cross-sentence: negation in prior sentence must not exempt guarantee
  // in a following sentence.
  it("cross-sentence: negation in prior sentence does NOT exempt bare guarantee in next sentence", () => {
    const result = containsBannedLanguage(
      "There is no risk here. The outcome is guaranteed."
    );
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  // Clause boundary: "I cannot predict everything, but I guarantee this will work."
  // The "cannot" is separated from "guarantee" by a clause boundary (", but"),
  // so the guarantee must still be flagged.
  it("clause boundary: negation separated by ', but' does NOT exempt guarantee", () => {
    const result = containsBannedLanguage(
      "I cannot predict everything, but I guarantee this will work."
    );
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  // Null / empty input must not throw.
  it("returns null for empty string", () => {
    expect(containsBannedLanguage("")).toBeNull();
  });
});
