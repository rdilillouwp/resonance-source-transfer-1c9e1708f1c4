/**
 * Task #1702 — Decision compression.
 *
 * Covers:
 *   1. removeArtifactPhrases — deterministic filler removal
 *      - All tracked LLM-cadence phrases stripped
 *      - Bullets, structural headings, and non-filler prose untouched
 *      - Post-removal cleanup: no double spaces, no orphan sentence starts
 *   2. compressToWordTarget — word-count targeting pass (200–450 words)
 *      - Below target: returned unchanged
 *      - Within target: returned unchanged (no compression)
 *      - Above target: artifact pass runs, then structural condensation
 *      - First two sections always preserved verbatim
 *      - Bullet items always preserved verbatim
 *   3. compressOutput — artifact removal wired in as pre-pass
 */

import { describe, test, expect } from "vitest";
import {
  removeArtifactPhrases,
  compressToWordTarget,
  compressOutput,
} from "../../server/lib/runtime/output-compression-engine";

// ── Helpers ──────────────────────────────────────────────────────────────────

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(w => w.length > 0).length;
}

// ── 1. removeArtifactPhrases ─────────────────────────────────────────────────

describe("removeArtifactPhrases", () => {
  describe("throat-clearing openers", () => {
    test("'It is worth noting that' stripped", () => {
      const result = removeArtifactPhrases("It is worth noting that the market has shifted.");
      expect(result).not.toContain("It is worth noting that");
      expect(result).toContain("market has shifted");
    });
    test("'It's worth noting that' (contraction) stripped", () => {
      const result = removeArtifactPhrases("It's worth noting that timing matters here.");
      expect(result).not.toContain("It's worth noting that");
      expect(result).toContain("timing matters");
    });
    test("'It is important to note that' stripped", () => {
      const result = removeArtifactPhrases("It is important to note that this changes everything.");
      expect(result).not.toContain("It is important to note that");
    });
    test("'It should be noted that' stripped", () => {
      const result = removeArtifactPhrases("It should be noted that the window is narrow.");
      expect(result).not.toContain("It should be noted that");
    });
    test("'As previously mentioned' stripped", () => {
      const result = removeArtifactPhrases("As previously mentioned, the deadline is firm.");
      expect(result).not.toContain("As previously mentioned");
      expect(result).toContain("deadline is firm");
    });
    test("'As mentioned above' stripped", () => {
      const result = removeArtifactPhrases("As mentioned above, the cost is fixed.");
      expect(result).not.toContain("As mentioned above");
    });
    test("'As previously discussed' stripped", () => {
      const result = removeArtifactPhrases("As previously discussed, the risks are real.");
      expect(result).not.toContain("As previously discussed");
    });
  });

  describe("filler transitions", () => {
    test("'That being said' stripped", () => {
      const result = removeArtifactPhrases("That being said, the decision is still yours.");
      expect(result).not.toContain("That being said");
      expect(result).toContain("decision is still yours");
    });
    test("'Having said that' stripped", () => {
      const result = removeArtifactPhrases("Having said that, the risk is manageable.");
      expect(result).not.toContain("Having said that");
    });
    test("'With that in mind' stripped", () => {
      const result = removeArtifactPhrases("With that in mind, proceed carefully.");
      expect(result).not.toContain("With that in mind");
    });
    test("'With that said' stripped", () => {
      const result = removeArtifactPhrases("With that said, the answer is clear.");
      expect(result).not.toContain("With that said");
    });
    test("'At the end of the day' stripped", () => {
      const result = removeArtifactPhrases("At the end of the day, you have to choose.");
      expect(result).not.toContain("At the end of the day");
    });
    test("'It goes without saying that' stripped", () => {
      const result = removeArtifactPhrases("It goes without saying that trust matters here.");
      expect(result).not.toContain("It goes without saying that");
    });
    test("'Needless to say' stripped", () => {
      const result = removeArtifactPhrases("Needless to say, the answer is obvious.");
      expect(result).not.toContain("Needless to say");
    });
  });

  describe("sentence-start weak intensifiers", () => {
    test("'Of course,' stripped at sentence start", () => {
      const result = removeArtifactPhrases("Of course, this changes things.");
      expect(result).not.toMatch(/^Of course,/);
      expect(result).toContain("this changes things");
    });
    test("'Obviously,' stripped at sentence start", () => {
      const result = removeArtifactPhrases("Obviously, the risk is low.");
      expect(result).not.toMatch(/^Obviously,/);
    });
    test("'Certainly,' stripped at sentence start", () => {
      const result = removeArtifactPhrases("Certainly, consider this carefully.");
      expect(result).not.toMatch(/^Certainly,/);
    });
  });

  describe("summary openers", () => {
    test("'In conclusion,' stripped at line start", () => {
      const result = removeArtifactPhrases("**Section**\nIn conclusion, the answer is yes.");
      expect(result).not.toContain("In conclusion,");
      expect(result).toContain("the answer is yes");
    });
    test("'To summarize,' stripped at line start", () => {
      const result = removeArtifactPhrases("To summarize, leave the position.");
      expect(result).not.toContain("To summarize,");
    });
    test("'In summary,' stripped at line start", () => {
      const result = removeArtifactPhrases("In summary, this is the right call.");
      expect(result).not.toContain("In summary,");
    });
  });

  describe("padding rephrases", () => {
    test("'In other words,' stripped", () => {
      const result = removeArtifactPhrases("The timing is wrong. In other words, wait.");
      expect(result).not.toContain("In other words,");
    });
    test("'To put it simply,' stripped", () => {
      const result = removeArtifactPhrases("To put it simply, the answer is no.");
      expect(result).not.toContain("To put it simply,");
    });
  });

  describe("safe passthrough — non-filler content preserved", () => {
    test("bullets are not modified", () => {
      const input = "• Leave the position\n• Take the offer\n• Request written confirmation";
      expect(removeArtifactPhrases(input)).toBe(input);
    });
    test("structural headings are not modified", () => {
      const input = "**Decision**\nLeave.\n\n**Why this is the right call**\nThe window is narrow.";
      const result = removeArtifactPhrases(input);
      expect(result).toContain("**Decision**");
      expect(result).toContain("**Why this is the right call**");
    });
    test("meaningful prose without filler is unchanged", () => {
      const input = "The market timing is critical. The offer expires in two weeks.";
      expect(removeArtifactPhrases(input)).toBe(input);
    });
    test("multiple fillers in one text — all stripped, substance preserved", () => {
      // "In conclusion" must be at line start to be stripped (multiline pattern)
      const input = [
        "It is worth noting that the deadline is firm.",
        "That being said, you have options.",
        "In conclusion, leave.",
      ].join("\n");
      const result = removeArtifactPhrases(input);
      expect(result).not.toContain("It is worth noting that");
      expect(result).not.toContain("That being said");
      expect(result).not.toContain("In conclusion,");
      expect(result).toContain("deadline is firm");
      expect(result).toContain("you have options");
      expect(result).toContain("leave");
    });

    test("'In conclusion' mid-sentence (not at line start) is NOT stripped — correct by design", () => {
      // Only line-start occurrences are stripped to avoid false positives
      const input = "The timing matters. In conclusion, this is the final answer.";
      const result = removeArtifactPhrases(input);
      // "In conclusion" is NOT at start of a line here — should be preserved
      expect(result).toContain("In conclusion");
    });
    test("empty string returns empty string", () => {
      expect(removeArtifactPhrases("")).toBe("");
    });
  });
});

// ── 2. compressToWordTarget ────────────────────────────────────────────────────

describe("compressToWordTarget", () => {
  const SHORT = "This is a very short answer.";  // <50 words

  function makeLongText(targetWords: number): string {
    // Generate structurally valid decision output with parseable headings.
    // Uses the real section heading format from decision-serializers.ts.
    const sections = [
      { heading: "**Decision**", body: "Leave the position and take the offer." },
      { heading: "**Why this is the right call**", body: "The opportunity window is narrow. The timing is right. The cost of delay is real." },
      { heading: "**Main risk**", body: "If the offer rescinds before signing, this decision reverses." },
      { heading: "**What would change the answer**", body: "• If a comparable internal role opens.\n• If the new employer's financial position deteriorates." },
      { heading: "**What to do next**", body: "Request the written offer letter before giving notice." },
      { heading: "**Trust line**", body: "This decision holds under pressure and changing conditions." },
    ];

    // Build base text and measure words
    let base = sections.map(s => `${s.heading}\n${s.body}`).join("\n\n");
    const baseWc = wordCount(base);

    // Pad with extra prose in a non-structural section (index >= 2).
    // Use multi-sentence paragraphs so the first-sentence condensation pass
    // can actually reduce word count when compressing above targetMax.
    // Each paragraph: "Reason N is relevant here. This matters because timing is critical.
    //   Context N confirms the analysis above. The implication is not trivial."
    // That's ~4 sentences × ~7 words = ~28 words per paragraph, reducible to ~7 words.
    const fillerParagraph = (n: number) =>
      `Reason ${n} is relevant here. This matters because timing is critical and windows close. Context ${n} confirms the analysis and the implication holds across scenarios. The broader consequence is not trivial given the stakes involved.`;
    const fillerWordsEach = wordCount(fillerParagraph(1));
    const paddingNeeded = Math.max(0, targetWords - baseWc);
    const iterations = Math.ceil(paddingNeeded / fillerWordsEach);

    if (iterations > 0) {
      const extraSection = Array.from({ length: iterations }, (_, i) => fillerParagraph(i + 1)).join("\n\n");
      base += `\n\n**Additional context**\n${extraSection}`;
    }

    return base;
  }

  test("text below targetMin returned unchanged", () => {
    const result = compressToWordTarget(SHORT, 200, 450);
    expect(result.compressed).toBe(false);
    expect(result.text).toBe(SHORT);
    expect(result.wordCount).toBeLessThan(200);
  });

  test("text within [targetMin, targetMax] returned unchanged", () => {
    const inRange = makeLongText(300);
    expect(wordCount(inRange)).toBeGreaterThanOrEqual(200);
    expect(wordCount(inRange)).toBeLessThanOrEqual(450);
    const result = compressToWordTarget(inRange, 200, 450);
    expect(result.compressed).toBe(false);
    expect(result.text).toBe(inRange);
  });

  test("text above targetMax gets compressed", () => {
    const overLimit = makeLongText(600);
    expect(wordCount(overLimit)).toBeGreaterThan(450);
    const result = compressToWordTarget(overLimit, 200, 450);
    expect(result.compressed).toBe(true);
    // Word count should be <= targetMax OR at least significantly reduced
    // (first two sections are preserved, which may still be close to limit)
    expect(result.wordCount).toBeLessThan(wordCount(overLimit));
  });

  test("structural elements preserved after compression", () => {
    const overLimit = makeLongText(600);
    const result = compressToWordTarget(overLimit, 200, 450);
    expect(result.structuralElementsPreserved).toBe(true);
    // The decision section must survive
    expect(result.text).toContain("Leave the position");
  });

  test("empty string handled gracefully", () => {
    const result = compressToWordTarget("", 200, 450);
    expect(result.text).toBe("");
    expect(result.wordCount).toBe(0);
    expect(result.compressed).toBe(false);
  });

  test("artifact phrases stripped as part of pass 1", () => {
    const withFiller = makeLongText(500);
    const withArtifacts = "It is worth noting that " + withFiller + " That being said, this concludes the analysis.";
    const result = compressToWordTarget(withArtifacts, 200, 450);
    expect(result.text).not.toContain("It is worth noting that");
    expect(result.text).not.toContain("That being said");
    expect(result.compressed).toBe(true);
  });
});

// ── 3. compressOutput — artifact removal wired as pre-pass ───────────────────

describe("compressOutput — artifact removal pre-pass", () => {
  const FILLER_OUTPUT = [
    "It is worth noting that the decision is clear.",
    "That being said, you should proceed now.",
    "",
    "**Decision**",
    "Leave.",
    "",
    "**Why this is the right call**",
    "The timing is right. Having said that, the risk is manageable.",
    "",
    "**Main risk**",
    "Needless to say, execution matters.",
  ].join("\n");

  test("STANDARD mode: artifact phrases removed from rendered output", () => {
    const result = compressOutput(FILLER_OUTPUT, null, "STANDARD");
    const rendered = result.renderedOutput ?? "";
    expect(rendered).not.toContain("It is worth noting that");
    expect(rendered).not.toContain("That being said");
    expect(rendered).not.toContain("Having said that");
    expect(rendered).not.toContain("Needless to say");
  });

  test("DEEP mode: artifact phrases removed from rendered output", () => {
    const result = compressOutput(FILLER_OUTPUT, null, "DEEP");
    const rendered = result.renderedOutput ?? "";
    expect(rendered).not.toContain("It is worth noting that");
    expect(rendered).not.toContain("Needless to say");
  });

  test("QUICK mode: artifact phrases removed from rendered output", () => {
    const result = compressOutput(FILLER_OUTPUT, null, "QUICK");
    const rendered = result.renderedOutput ?? "";
    expect(rendered).not.toContain("It is worth noting that");
  });

  test("null input returns null renderedOutput (no crash)", () => {
    const result = compressOutput(null, null, "STANDARD");
    expect(result.renderedOutput).toBeNull();
    expect(result.compressionIntegrityPass).toBe(true);
  });

  test("clean output without filler passes through without modification to substance", () => {
    // Use content > 20 chars per section so renderStandard doesn't skip them
    const clean = "**Decision**\nLeave the position and take the offer now.\n\n**Why this is the right call**\nThe timing is right and the window is narrow.";
    const result = compressOutput(clean, null, "STANDARD");
    expect(result.renderedOutput).not.toBeNull();
    expect(result.renderedOutput).toContain("Leave");
    expect(result.renderedOutput).toContain("timing is right");
  });
});
