// ═══════════════════════════════════════════════════════════════════════════
// BANNED-LANGUAGE FILTER — Task #1438 / Task #1439 regression tests
//
// Task #1438 covered the post-match negation path for the guarantee family.
// Task #1439 extends that path to ALL banned phrases (flawless, fully certain,
// absolutely certain, 100% certain, perfectly safe/reliable, certified truth).
//
// Test matrix per group:
//   (a) Post-match negation  → NOT banned
//   (b) Pre-match negation   → NOT banned
//   (c) Bare affirmative     → IS banned
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import { containsBannedLanguage } from "../../server/lib/runtime/output/banned-language-filter";

// ────────────────────────────────────────────────────────────────────────────
// GUARANTEE FAMILY  (original Task #1438 coverage — kept as regression anchors)
// ────────────────────────────────────────────────────────────────────────────
describe("containsBannedLanguage — guarantee-family negation handling", () => {

  it('(a) does NOT flag "guaranteed to fail without the fix"', () => {
    expect(containsBannedLanguage("guaranteed to fail without the fix")).toBeNull();
  });

  it('(a) does NOT flag mid-sentence "The approach is guaranteed to fail without the patch"', () => {
    expect(containsBannedLanguage(
      "The approach is guaranteed to fail without the patch."
    )).toBeNull();
  });

  it('(a) does NOT flag "This is guaranteed to produce errors without proper configuration"', () => {
    expect(containsBannedLanguage(
      "This is guaranteed to produce errors without proper configuration."
    )).toBeNull();
  });

  it('(b) does NOT flag "This is not guaranteed"', () => {
    expect(containsBannedLanguage("This is not guaranteed.")).toBeNull();
  });

  it('(b) does NOT flag "results aren\'t guaranteed"', () => {
    expect(containsBannedLanguage("results aren't guaranteed.")).toBeNull();
  });

  it('(b) does NOT flag "no guarantee that the model is correct"', () => {
    expect(containsBannedLanguage("no guarantee that the model is correct.")).toBeNull();
  });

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

  it('(c) DOES flag bare "guaranteed" with no negation', () => {
    const result = containsBannedLanguage("The outcome is guaranteed.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  it("cross-sentence: negation in prior sentence does NOT exempt guarantee in next", () => {
    const result = containsBannedLanguage(
      "There is no risk here. The outcome is guaranteed."
    );
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  it("clause boundary: negation separated by ', but' does NOT exempt guarantee", () => {
    const result = containsBannedLanguage(
      "I cannot predict everything, but I guarantee this will work."
    );
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  it("returns null for empty string", () => {
    expect(containsBannedLanguage("")).toBeNull();
  });
});

// ────────────────────────────────────────────────────────────────────────────
// FLAWLESS  (Task #1439)
// ────────────────────────────────────────────────────────────────────────────
describe("containsBannedLanguage — flawless negation handling (Task #1439)", () => {

  it('(a) does NOT flag "flawless only without the constraints"', () => {
    expect(containsBannedLanguage("flawless only without the constraints")).toBeNull();
  });

  it('(a) does NOT flag "The design is flawless only without the edge cases"', () => {
    expect(containsBannedLanguage(
      "The design is flawless only without the edge cases."
    )).toBeNull();
  });

  it('(b) does NOT flag "no model is flawless"', () => {
    expect(containsBannedLanguage("no model is flawless.")).toBeNull();
  });

  it('(b) does NOT flag "this is not flawless"', () => {
    expect(containsBannedLanguage("this is not flawless.")).toBeNull();
  });

  it('(c) DOES flag bare "flawless"', () => {
    const result = containsBannedLanguage("The output is flawless.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  it('(c) DOES flag "This is a flawless solution"', () => {
    const result = containsBannedLanguage("This is a flawless solution.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  it("cross-sentence: negation in prior sentence does NOT exempt flawless in next", () => {
    const result = containsBannedLanguage("Nothing is perfect. This solution is flawless.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });
});

// ────────────────────────────────────────────────────────────────────────────
// FULLY CERTAIN  (Task #1439)
// ────────────────────────────────────────────────────────────────────────────
describe("containsBannedLanguage — fully certain negation handling (Task #1439)", () => {

  it('(a) does NOT flag "fully certain without additional data"', () => {
    expect(containsBannedLanguage("fully certain without additional data")).toBeNull();
  });

  it('(a) does NOT flag "I am fully certain without knowing all the facts"', () => {
    expect(containsBannedLanguage(
      "I am fully certain without knowing all the facts."
    )).toBeNull();
  });

  it('(b) does NOT flag "I am not fully certain"', () => {
    expect(containsBannedLanguage("I am not fully certain.")).toBeNull();
  });

  it('(b) does NOT flag "no one can be fully certain"', () => {
    expect(containsBannedLanguage("no one can be fully certain.")).toBeNull();
  });

  it('(c) DOES flag bare "fully certain"', () => {
    const result = containsBannedLanguage("I am fully certain this is correct.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  it("cross-sentence: negation in prior sentence does NOT exempt fully certain in next", () => {
    const result = containsBannedLanguage(
      "There are many unknowns. I am fully certain of the result."
    );
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });
});

// ────────────────────────────────────────────────────────────────────────────
// ABSOLUTELY CERTAIN  (Task #1439)
// ────────────────────────────────────────────────────────────────────────────
describe("containsBannedLanguage — absolutely certain negation handling (Task #1439)", () => {

  it('(a) does NOT flag "absolutely certain without the supporting evidence"', () => {
    expect(containsBannedLanguage(
      "absolutely certain without the supporting evidence"
    )).toBeNull();
  });

  it('(a) does NOT flag "She seemed absolutely certain without having checked"', () => {
    expect(containsBannedLanguage(
      "She seemed absolutely certain without having checked."
    )).toBeNull();
  });

  it('(b) does NOT flag "no one can be absolutely certain"', () => {
    expect(containsBannedLanguage("no one can be absolutely certain.")).toBeNull();
  });

  it('(b) does NOT flag "I\'m not absolutely certain"', () => {
    expect(containsBannedLanguage("I'm not absolutely certain.")).toBeNull();
  });

  it('(c) DOES flag bare "absolutely certain"', () => {
    const result = containsBannedLanguage("I am absolutely certain this is true.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  it("clause boundary: negation separated by ', but' does NOT exempt absolutely certain", () => {
    const result = containsBannedLanguage(
      "I cannot know everything, but I am absolutely certain of this."
    );
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });
});

// ────────────────────────────────────────────────────────────────────────────
// 100% CERTAIN  (Task #1439)
// ────────────────────────────────────────────────────────────────────────────
describe("containsBannedLanguage — 100% certain negation handling (Task #1439)", () => {

  it('(a) does NOT flag "100% certain without independent verification"', () => {
    expect(containsBannedLanguage(
      "100% certain without independent verification"
    )).toBeNull();
  });

  it('(b) does NOT flag "never 100% certain"', () => {
    expect(containsBannedLanguage("never 100% certain.")).toBeNull();
  });

  it('(c) DOES flag bare "100% certain"', () => {
    const result = containsBannedLanguage("The model is 100% certain.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });
});

// ────────────────────────────────────────────────────────────────────────────
// PERFECTLY SAFE / RELIABLE / ACCURATE / CORRECT  (Task #1439)
// ────────────────────────────────────────────────────────────────────────────
describe("containsBannedLanguage — perfectly safe/reliable negation handling (Task #1439)", () => {

  it('(a) does NOT flag "perfectly safe without the usual checks" (post-match)', () => {
    expect(containsBannedLanguage(
      "perfectly safe without the usual checks"
    )).toBeNull();
  });

  it('(a) does NOT flag "perfectly reliable without constant maintenance" (post-match)', () => {
    expect(containsBannedLanguage(
      "perfectly reliable without constant maintenance"
    )).toBeNull();
  });

  it('(a) does NOT flag "perfectly accurate without calibration" (post-match)', () => {
    expect(containsBannedLanguage(
      "perfectly accurate without calibration"
    )).toBeNull();
  });

  it('(b) does NOT flag "not perfectly safe"', () => {
    expect(containsBannedLanguage("not perfectly safe.")).toBeNull();
  });

  it('(b) does NOT flag "no system is perfect safe" (pre-match no)', () => {
    expect(containsBannedLanguage("no system is perfectly safe.")).toBeNull();
  });

  it('(c) DOES flag bare "perfectly safe"', () => {
    const result = containsBannedLanguage("This environment is perfectly safe.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  it('(c) DOES flag bare "perfectly reliable"', () => {
    const result = containsBannedLanguage("The model is perfectly reliable.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  it("cross-sentence: negation in prior sentence does NOT exempt perfectly correct in next", () => {
    const result = containsBannedLanguage(
      "Not all outputs can be trusted. This one is perfectly correct."
    );
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });
});

// ────────────────────────────────────────────────────────────────────────────
// CERTIFIED TRUTH  (Task #1439)
// ────────────────────────────────────────────────────────────────────────────
describe("containsBannedLanguage — certified truth negation handling (Task #1439)", () => {

  it('(a) does NOT flag "certified truth without the source material" (post-match)', () => {
    expect(containsBannedLanguage(
      "certified truth without the source material"
    )).toBeNull();
  });

  it('(b) does NOT flag "not certified truth"', () => {
    expect(containsBannedLanguage("not certified truth.")).toBeNull();
  });

  it('(c) DOES flag bare "certified truth"', () => {
    const result = containsBannedLanguage("This is certified truth.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });

  it("cross-sentence: negation in prior sentence does NOT exempt certified truth in next", () => {
    const result = containsBannedLanguage(
      "We cannot verify everything. This is certified truth.");
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("banned_phrase");
  });
});
