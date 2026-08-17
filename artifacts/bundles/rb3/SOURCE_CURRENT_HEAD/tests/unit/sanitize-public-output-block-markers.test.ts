// ═══════════════════════════════════════════════════════════════════════════
// SANITIZE PUBLIC OUTPUT — Block-marker regression tests (Task #1281)
//
// Evidence: P12 (SID 250) and P13 (SID 251) from the #1280 quality
// evaluation delivered `synthesizedOutput` bodies that contained
// `<!-- BLOCK_EXECUTIVE_BRIEF -->`, `<!-- BLOCK_CORE_READ -->`, and
// `<!-- BLOCK_FULL_ANALYSIS -->` verbatim — visible to the paying user.
//
// Regression suite covering four mandatory cases (task spec §"Done looks like"):
//   Case 1 — Single block: open + close markers stripped, surrounding
//             content preserved without alteration.
//   Case 2 — Nested blocks: a block comment whose content itself contains
//             another block comment pair — all four markers stripped.
//   Case 3 — Malformed/partial: an unclosed `<!-- BLOCK_` opener (no
//             closing `-->`) is stripped and does not corrupt surrounding
//             content.
//   Case 4 — Multi-block: multiple distinct block pairs in a single body
//             are all stripped.
//
// Additional (Case 5): confirms that `containsBlockMarkers` returns false
// on the output of `sanitizePublicOutput` for the P12/P13 fixture bodies.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import {
  sanitizePublicOutput,
  containsBlockMarkers,
} from "@shared/sanitize-public-output";

describe("sanitizePublicOutput — Task #1281 block-marker regression", () => {
  describe("Case 1 — single block: open + close markers stripped", () => {
    it("strips <!-- BLOCK_EXECUTIVE_BRIEF --> open marker", () => {
      const input = "Before <!-- BLOCK_EXECUTIVE_BRIEF --> After";
      const result = sanitizePublicOutput(input);
      expect(result).not.toContain("BLOCK_EXECUTIVE_BRIEF");
      expect(result).not.toContain("<!--");
      expect(result).toContain("Before");
      expect(result).toContain("After");
    });

    it("strips <!-- /BLOCK_EXECUTIVE_BRIEF --> close marker", () => {
      const input = "Before <!-- /BLOCK_EXECUTIVE_BRIEF --> After";
      const result = sanitizePublicOutput(input);
      expect(result).not.toContain("BLOCK_EXECUTIVE_BRIEF");
      expect(result).not.toContain("<!--");
      expect(result).toContain("Before");
      expect(result).toContain("After");
    });

    it("strips <!-- BLOCK_CORE_READ --> open marker", () => {
      const input = "Lead text <!-- BLOCK_CORE_READ --> Body content";
      const result = sanitizePublicOutput(input);
      expect(result).not.toContain("BLOCK_CORE_READ");
      expect(result).not.toContain("<!--");
      expect(result).toContain("Lead text");
      expect(result).toContain("Body content");
    });

    it("strips <!-- BLOCK_FULL_ANALYSIS --> open marker", () => {
      const input = "<!-- BLOCK_FULL_ANALYSIS --> Analysis here <!-- /BLOCK_FULL_ANALYSIS -->";
      const result = sanitizePublicOutput(input);
      expect(result).not.toContain("BLOCK_FULL_ANALYSIS");
      expect(result).not.toContain("<!--");
      expect(result).toContain("Analysis here");
    });

    it("preserves all surrounding content unchanged when a single pair is stripped", () => {
      const body = "The burnout/misalignment distinction is the core contribution.";
      const input = `<!-- BLOCK_EXECUTIVE_BRIEF -->${body}<!-- /BLOCK_EXECUTIVE_BRIEF -->`;
      const result = sanitizePublicOutput(input);
      expect(result).toBe(body);
    });

    it("containsBlockMarkers returns false after sanitization of a single pair", () => {
      const input = "Hello <!-- BLOCK_CORE_READ --> world <!-- /BLOCK_CORE_READ -->.";
      expect(containsBlockMarkers(sanitizePublicOutput(input))).toBe(false);
    });
  });

  describe("Case 2 — nested block markers fully stripped", () => {
    it("strips an outer block whose body contains an inner block pair", () => {
      const input = [
        "<!-- BLOCK_EXECUTIVE_BRIEF -->",
        "Outer content start",
        "<!-- BLOCK_CORE_READ -->",
        "Inner content",
        "<!-- /BLOCK_CORE_READ -->",
        "Outer content end",
        "<!-- /BLOCK_EXECUTIVE_BRIEF -->",
      ].join("\n");

      const result = sanitizePublicOutput(input);
      expect(result).not.toContain("BLOCK_EXECUTIVE_BRIEF");
      expect(result).not.toContain("BLOCK_CORE_READ");
      expect(result).not.toContain("<!--");
      expect(result).not.toContain("-->");
      expect(result).toContain("Outer content start");
      expect(result).toContain("Inner content");
      expect(result).toContain("Outer content end");
    });

    it("strips three levels of nesting", () => {
      const input =
        "<!-- BLOCK_FULL_ANALYSIS -->" +
        "Level 1 " +
        "<!-- BLOCK_EXECUTIVE_BRIEF -->" +
        "Level 2 " +
        "<!-- BLOCK_CORE_READ -->" +
        "Level 3" +
        "<!-- /BLOCK_CORE_READ -->" +
        "<!-- /BLOCK_EXECUTIVE_BRIEF -->" +
        "<!-- /BLOCK_FULL_ANALYSIS -->";

      const result = sanitizePublicOutput(input);
      expect(result).not.toContain("BLOCK_");
      expect(result).not.toContain("<!--");
      expect(result).toContain("Level 1");
      expect(result).toContain("Level 2");
      expect(result).toContain("Level 3");
    });

    it("containsBlockMarkers returns false after stripping nested markers", () => {
      const input =
        "<!-- BLOCK_EXECUTIVE_BRIEF -->outer<!-- BLOCK_CORE_READ -->inner<!-- /BLOCK_CORE_READ --><!-- /BLOCK_EXECUTIVE_BRIEF -->";
      expect(containsBlockMarkers(sanitizePublicOutput(input))).toBe(false);
    });
  });

  describe("Case 3 — malformed / partial block stripped without corrupting content", () => {
    it("strips a bare <!-- BLOCK_ opener with no closing -->", () => {
      const input = "Before <!-- BLOCK_ After";
      const result = sanitizePublicOutput(input);
      expect(result).not.toContain("BLOCK_");
      expect(result).not.toContain("<!--");
      expect(result).toContain("Before");
      expect(result).toContain("After");
    });

    it("strips <!-- BLOCK_EXECUTIVE_BRIEF (no closing -->) and preserves surrounding text", () => {
      const input = "Prefix <!-- BLOCK_EXECUTIVE_BRIEF Suffix text";
      const result = sanitizePublicOutput(input);
      expect(result).not.toContain("BLOCK_EXECUTIVE_BRIEF");
      expect(result).not.toContain("<!--");
      expect(result).toContain("Prefix");
      expect(result).toContain("Suffix text");
    });

    it("strips <!-- BLOCK_CORE_READ (no closing -->) at end of string", () => {
      const input = "Body of the answer <!-- BLOCK_CORE_READ";
      const result = sanitizePublicOutput(input);
      expect(result).not.toContain("BLOCK_CORE_READ");
      expect(result).not.toContain("<!--");
      expect(result).toContain("Body of the answer");
    });

    it("strips <!-- BLOCK_FULL_ANALYSIS (no closing -->) at start of string", () => {
      const input = "<!-- BLOCK_FULL_ANALYSIS The actual answer here.";
      const result = sanitizePublicOutput(input);
      expect(result).not.toContain("BLOCK_FULL_ANALYSIS");
      expect(result).not.toContain("<!--");
      expect(result).toContain("The actual answer here.");
    });

    it("does not corrupt text that follows a malformed partial opener on the same line", () => {
      const answer =
        "If you feel the urge to leave your job, start by testing whether rest alleviates dissatisfaction.";
      const input = `<!-- BLOCK_EXECUTIVE_BRIEF ${answer}`;
      const result = sanitizePublicOutput(input);
      expect(result).toBe(answer);
    });
  });

  describe("Case 4 — multi-block output: all distinct pairs stripped", () => {
    it("strips all three known block pairs in a realistic P12-style output", () => {
      const executiveBrief = "Test whether rest alleviates your dissatisfaction.";
      const coreRead =
        "Burnout arises from overextension and is frequently resolved by rest. " +
        "Misalignment reflects fundamental incompatibility with your goals.";
      const fullAnalysis =
        "Prioritize recovery first. If exhaustion eases but dissatisfaction persists, " +
        "the need for change dominates and leaving becomes justified.";

      const input = [
        "<!-- BLOCK_EXECUTIVE_BRIEF -->",
        executiveBrief,
        "<!-- /BLOCK_EXECUTIVE_BRIEF -->",
        "<!-- BLOCK_CORE_READ -->",
        coreRead,
        "<!-- /BLOCK_CORE_READ -->",
        "<!-- BLOCK_FULL_ANALYSIS -->",
        fullAnalysis,
        "<!-- /BLOCK_FULL_ANALYSIS -->",
      ].join("\n");

      const result = sanitizePublicOutput(input);
      expect(result).not.toContain("BLOCK_EXECUTIVE_BRIEF");
      expect(result).not.toContain("BLOCK_CORE_READ");
      expect(result).not.toContain("BLOCK_FULL_ANALYSIS");
      expect(result).not.toContain("<!--");
      expect(result).not.toContain("-->");
      expect(result).toContain(executiveBrief);
      expect(result).toContain(coreRead);
      expect(result).toContain(fullAnalysis);
    });

    it("strips multiple independent block pairs interspersed with prose", () => {
      const input =
        "Intro paragraph.\n" +
        "<!-- BLOCK_EXECUTIVE_BRIEF -->Brief content.<!-- /BLOCK_EXECUTIVE_BRIEF -->\n" +
        "Bridge text.\n" +
        "<!-- BLOCK_CORE_READ -->Core content.<!-- /BLOCK_CORE_READ -->\n" +
        "Conclusion.";

      const result = sanitizePublicOutput(input);
      expect(result).not.toContain("BLOCK_");
      expect(result).not.toContain("<!--");
      expect(result).toContain("Intro paragraph.");
      expect(result).toContain("Brief content.");
      expect(result).toContain("Bridge text.");
      expect(result).toContain("Core content.");
      expect(result).toContain("Conclusion.");
    });

    it("containsBlockMarkers returns false on a fully sanitized multi-block body", () => {
      const input =
        "<!-- BLOCK_EXECUTIVE_BRIEF -->A<!-- /BLOCK_EXECUTIVE_BRIEF -->" +
        "<!-- BLOCK_CORE_READ -->B<!-- /BLOCK_CORE_READ -->" +
        "<!-- BLOCK_FULL_ANALYSIS -->C<!-- /BLOCK_FULL_ANALYSIS -->";
      expect(containsBlockMarkers(sanitizePublicOutput(input))).toBe(false);
    });
  });

  describe("Case 5 — P12/P13 fixture bodies produce clean output", () => {
    const P12_RAW_FRAGMENT =
      "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" +
      "If you feel the urge to leave your job but are uncertain whether it is due to " +
      "burnout or a genuine need for change, start by testing whether rest and recovery " +
      "alleviate your dissatisfaction.\n" +
      "<!-- /BLOCK_EXECUTIVE_BRIEF -->\n" +
      "<!-- BLOCK_CORE_READ -->\n" +
      "Burnout arises from overextension, stress, or depletion and is frequently resolved " +
      "by rest, boundary-setting, or external support. Misalignment reflects a fundamental " +
      "incompatibility between your current role and long-term personal or career goals.\n" +
      "<!-- /BLOCK_CORE_READ -->\n" +
      "<!-- BLOCK_FULL_ANALYSIS -->\n" +
      "Prioritize recovery first through time off, reduced workload, or self-care. " +
      "If exhaustion eases but dissatisfaction persists, the need for change dominates.\n" +
      "<!-- /BLOCK_FULL_ANALYSIS -->";

    const P13_RAW_FRAGMENT =
      "Before confronting a distant friend, ensure you have enough emotional clarity to " +
      "distinguish a momentary lapse from a sustained pattern.\n" +
      "<!-- BLOCK_EXECUTIVE_BRIEF -->Confront when you can name a specific repeated behaviour." +
      "<!-- /BLOCK_EXECUTIVE_BRIEF -->" +
      "<!-- BLOCK_FULL_ANALYSIS -->Give space when the distance began suddenly without context." +
      "<!-- /BLOCK_FULL_ANALYSIS -->";

    it("P12 fixture: applying sanitizer produces a body with no BLOCK_* markers", () => {
      const result = sanitizePublicOutput(P12_RAW_FRAGMENT);
      expect(containsBlockMarkers(result)).toBe(false);
      expect(result).not.toMatch(/BLOCK_EXECUTIVE_BRIEF|BLOCK_CORE_READ|BLOCK_FULL_ANALYSIS/);
      expect(result.length).toBeGreaterThan(50);
    });

    it("P13 fixture: applying sanitizer produces a body with no BLOCK_* markers", () => {
      const result = sanitizePublicOutput(P13_RAW_FRAGMENT);
      expect(containsBlockMarkers(result)).toBe(false);
      expect(result).not.toMatch(/BLOCK_EXECUTIVE_BRIEF|BLOCK_FULL_ANALYSIS/);
      expect(result).toContain("Before confronting a distant friend");
    });

    it("P12 fixture: substantive prose content is preserved after sanitization", () => {
      const result = sanitizePublicOutput(P12_RAW_FRAGMENT);
      expect(result).toContain("start by testing whether rest and recovery");
      expect(result).toContain("Misalignment reflects a fundamental");
      expect(result).toContain("Prioritize recovery first");
    });

    it("P13 fixture: substantive prose content is preserved after sanitization", () => {
      const result = sanitizePublicOutput(P13_RAW_FRAGMENT);
      expect(result).toContain("Confront when you can name a specific repeated behaviour.");
      expect(result).toContain("Give space when the distance began suddenly");
    });
  });

  describe("idempotency and edge cases", () => {
    it("running sanitizePublicOutput twice produces the same result", () => {
      const input =
        "<!-- BLOCK_EXECUTIVE_BRIEF -->content<!-- /BLOCK_EXECUTIVE_BRIEF -->" +
        "<!-- BLOCK_CORE_READ -->more<!-- /BLOCK_CORE_READ -->";
      const once = sanitizePublicOutput(input);
      const twice = sanitizePublicOutput(once);
      expect(twice).toBe(once);
    });

    it("a string that is ONLY block markers sanitizes to an empty string", () => {
      const input =
        "<!-- BLOCK_EXECUTIVE_BRIEF --><!-- /BLOCK_EXECUTIVE_BRIEF -->" +
        "<!-- BLOCK_CORE_READ --><!-- /BLOCK_CORE_READ -->" +
        "<!-- BLOCK_FULL_ANALYSIS --><!-- /BLOCK_FULL_ANALYSIS -->";
      expect(sanitizePublicOutput(input)).toBe("");
    });

    it("a clean answer with no markers passes through unchanged", () => {
      const clean =
        "The burnout/misalignment distinction is the core non-obvious contribution: " +
        "burnout is resolved by rest; misalignment persists regardless.";
      expect(sanitizePublicOutput(clean)).toBe(clean);
    });

    it("lowercase html comments are not stripped (only SCREAMING_SNAKE names are internal)", () => {
      const input = "Some text <!-- this is a user comment --> more text.";
      const result = sanitizePublicOutput(input);
      expect(result).toContain("this is a user comment");
    });
  });
});
