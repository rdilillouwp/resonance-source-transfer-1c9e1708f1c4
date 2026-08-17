import { describe, expect, it } from "vitest";
import {
  rewriteToAdvisory,
  injectConfidence,
  assertAdvisoryInvariant,
  selectCanonicalBody,
} from "../../server/lib/runtime/terminal-authority";

describe("terminal-authority pure helpers", () => {
  describe("rewriteToAdvisory", () => {
    it("strips recommendation language", () => {
      const input = "This is the recommended option, you should pick the best option with high confidence.";
      const out = rewriteToAdvisory(input);
      expect(out).not.toMatch(/\brecommended\b/i);
      expect(out).not.toMatch(/\bshould\b/i);
      expect(out).not.toMatch(/\bbest option\b/i);
      expect(out).not.toMatch(/\bhigh confidence\b/i);
    });

    it("rewrites BLOCK_EXECUTIVE_BRIEF to advisory framing", () => {
      const input = `<!-- BLOCK_EXECUTIVE_BRIEF -->
The strike is recommended.
<!-- /BLOCK_EXECUTIVE_BRIEF -->`;
      const out = rewriteToAdvisory(input);
      expect(out).toMatch(/No definitive recommendation can be made/);
      expect(out).not.toMatch(/strike is recommended/);
    });

    it("rewrites BLOCK_CONFIDENCE to advisory framing", () => {
      const input = `<!-- BLOCK_CONFIDENCE -->
High confidence in conclusion.
<!-- /BLOCK_CONFIDENCE -->`;
      const out = rewriteToAdvisory(input);
      expect(out).toMatch(/Confidence is insufficient/);
    });

    it("is a no-op on empty input", () => {
      expect(rewriteToAdvisory("")).toBe("");
    });
  });

  describe("injectConfidence", () => {
    it("inserts the system confidence into BLOCK_CONFIDENCE", () => {
      const input = `<!-- BLOCK_CONFIDENCE -->
old content
<!-- /BLOCK_CONFIDENCE -->`;
      const out = injectConfidence(input, "Medium");
      expect(out).toMatch(/System confidence: Medium/);
      expect(out).not.toMatch(/old content/);
    });

    it("is a no-op when no BLOCK_CONFIDENCE exists", () => {
      const input = "plain text without blocks";
      expect(injectConfidence(input, "High")).toBe(input);
    });
  });

  describe("assertAdvisoryInvariant (STEP 10)", () => {
    it("throws when an advisory body still contains 'recommended'", () => {
      expect(() =>
        assertAdvisoryInvariant("advisory", "the strike is recommended"),
      ).toThrow(/Invariant violation/);
    });

    it("throws on 'best option' under advisory", () => {
      expect(() => assertAdvisoryInvariant("advisory", "this is the best option")).toThrow();
    });

    it("does not throw on certified verdicts even with 'recommended'", () => {
      expect(() =>
        assertAdvisoryInvariant("certified", "this option is recommended"),
      ).not.toThrow();
    });

    it("does not throw when advisory body has been properly rewritten", () => {
      const rewritten = rewriteToAdvisory("This is recommended with high confidence.");
      expect(() => assertAdvisoryInvariant("advisory", rewritten)).not.toThrow();
    });
  });

  describe("selectCanonicalBody", () => {
    const baseSession: any = {
      synthesizedOutput: null,
      standardOutput: null,
      adaptiveIntelligence: null,
    };

    // Task #1250 (PUBLISH_MATRIX rule #3): selectCanonicalBody now emits
    // canonical FinalPublicAnswerSource labels rather than legacy
    // implementation-detail strings. The legacy string "synthesizedOutput"
    // leaked straight onto the live PUBLISH_MATRIX row #4 source column
    // when V2 was off — closed by mapping to canonical_synthesized_output
    // / validated_public_decision_output / provisional_baseline_fallback.
    it("prefers synthesizedOutput when present", () => {
      const r = selectCanonicalBody({
        ...baseSession,
        synthesizedOutput: "synthesized body content here",
      });
      expect(r.source).toBe("canonical_synthesized_output");
      expect(r.body).toMatch(/synthesized/);
    });

    it("falls back to V2 terminalOutcome.finalAnswer (Task #1262)", () => {
      const r = selectCanonicalBody({
        ...baseSession,
        synthesizedOutput: "",
        adaptiveIntelligence: {
          terminalOutcome: { finalAnswer: "the canonical answer body" },
        },
      });
      expect(r.source).toBe("validated_public_decision_output");
    });

    it("falls back to standardOutput last", () => {
      const r = selectCanonicalBody({
        ...baseSession,
        standardOutput: "vanilla baseline content",
      });
      expect(r.source).toBe("provisional_baseline_fallback");
    });

    it("returns empty + 'none' when nothing available", () => {
      const r = selectCanonicalBody(baseSession);
      expect(r.body).toBe("");
      expect(r.source).toBe("none");
    });

    it("ignores too-short candidates (<10 chars)", () => {
      const r = selectCanonicalBody({
        ...baseSession,
        synthesizedOutput: "short",
        adaptiveIntelligence: {
          terminalOutcome: { finalAnswer: "actually long enough body" },
        },
      });
      expect(r.source).toBe("validated_public_decision_output");
    });
  });
});
