import { describe, it, expect } from "vitest";
import { isLowDepthCandidate } from "../lib/low-depth-classifier";

describe("isLowDepthCandidate", () => {
  describe("returns true for simple factual one-liners", () => {
    const trueCases = [
      "What is the capital of France?",
      "Who invented the telephone?",
      "What is the largest planet?",
      "When was the Eiffel Tower built?",
      "Where is Mount Everest?",
      "How many continents are there?",
      "How tall is the Eiffel Tower?",
      "Capital of Japan",
      "Population of Brazil",
      "Define osmosis",
      "Spell receive",
      "Translate hello to Spanish",
      "What is the CEO of Apple?",
      "Who was the first president?",
      "Largest ocean on Earth?",
      "Smallest country in the world?",
      "Name 5 elements",
      "List 3 continents",
      "Who painted the Mona Lisa?",
      "What is the speed of light?",
      "Founder of Microsoft",
      "Author of Hamlet",
      "How far is the moon?",
      "How old is the Earth?",
      "What is the currency of Japan?",
      "President of the United States?",
      "Tallest building in the world?",
      "Fastest land animal?",
      "Deepest ocean trench?",
    ];

    for (const input of trueCases) {
      it(`"${input}" → true`, () => {
        expect(isLowDepthCandidate(input)).toBe(true);
      });
    }
  });

  describe("returns false for conceptual prompts (never flattened)", () => {
    const falseCases = [
      "What is entropy?",
      "What is consciousness?",
      "Define identity",
      "What is meaning?",
      "What is belief?",
      "What is recursion?",
      "What is self?",
      "Define trauma",
      "What is contradiction?",
      "Explain symbolic language",
    ];

    for (const input of falseCases) {
      it(`blocklisted concept: "${input}" → false`, () => {
        expect(isLowDepthCandidate(input)).toBe(false);
      });
    }
  });

  describe("returns false for interpretation-required prompts", () => {
    const falseCases = [
      "What is love?",
      "What is justice?",
      "What is truth?",
      "What is freedom?",
      "What is happiness?",
      "What is philosophy?",
      "What is existence?",
      "What is reality?",
      "Define morality",
      "Define wisdom",
      "What is art?",
      "What is culture?",
      "What is democracy?",
      "What is religion?",
      "What is spirituality?",
      "What is nature?",
    ];

    for (const input of falseCases) {
      it(`interpretive concept: "${input}" → false`, () => {
        expect(isLowDepthCandidate(input)).toBe(false);
      });
    }
  });

  describe("returns false for analysis triggers", () => {
    const falseCases = [
      "Analyze the poem",
      "Compare cats and dogs",
      "Evaluate this argument",
      "Examine the evidence",
      "Critique the design",
      "Investigate the claim",
      "Discuss the theory",
      "Interpret the results",
      "What are the implications of climate change?",
      "Pros and cons of remote work",
      "How does gravity affect orbits?",
    ];

    for (const input of falseCases) {
      it(`analysis trigger: "${input}" → false`, () => {
        expect(isLowDepthCandidate(input)).toBe(false);
      });
    }
  });

  describe("returns false for why-questions", () => {
    const falseCases = [
      "Why is the sky blue?",
      "Why do birds migrate?",
      "Why does ice float?",
      "Why is water wet?",
    ];

    for (const input of falseCases) {
      it(`why-question: "${input}" → false`, () => {
        expect(isLowDepthCandidate(input)).toBe(false);
      });
    }
  });

  describe("returns false for quoted/embedded content", () => {
    const falseCases = [
      'He said "hello" to me',
      'What does "cogito ergo sum" mean?',
      "Analyze this: the quick brown fox jumps over the lazy dog",
      "Summarize this: once upon a time in a land far away",
    ];

    for (const input of falseCases) {
      it(`quoted/embedded: "${input}" → false`, () => {
        expect(isLowDepthCandidate(input)).toBe(false);
      });
    }
  });

  describe("returns false for ambiguous prompts", () => {
    const falseCases = [
      "help",
      "What is that thing?",
      "Can something change it?",
      "hmm what now",
      "idk maybe",
    ];

    for (const input of falseCases) {
      it(`ambiguous: "${input}" → false`, () => {
        expect(isLowDepthCandidate(input)).toBe(false);
      });
    }
  });

  describe("returns false for multi-task prompts", () => {
    const falseCases = [
      "First do this and also do that",
      "Define osmosis and also photosynthesis",
      "Tell me about entropy and its effects",
      "Additionally explain the process",
    ];

    for (const input of falseCases) {
      it(`multi-task: "${input}" → false`, () => {
        expect(isLowDepthCandidate(input)).toBe(false);
      });
    }
  });

  describe("edge cases", () => {
    it("rejects empty input", () => {
      expect(isLowDepthCandidate("")).toBe(false);
      expect(isLowDepthCandidate("   ")).toBe(false);
    });

    it("rejects prompts over 12 words", () => {
      expect(isLowDepthCandidate("What is the capital of the country that was formerly known as Persia today?")).toBe(false);
    });

    it("rejects prompts that look simple but contain blocklisted concepts", () => {
      expect(isLowDepthCandidate("What is entropy?")).toBe(false);
      expect(isLowDepthCandidate("Define consciousness")).toBe(false);
      expect(isLowDepthCandidate("What is self?")).toBe(false);
      expect(isLowDepthCandidate("Define belief")).toBe(false);
      expect(isLowDepthCandidate("What is trauma?")).toBe(false);
    });

    it("rejects significance/symbolism prompts", () => {
      expect(isLowDepthCandidate("The significance of this event")).toBe(false);
      expect(isLowDepthCandidate("What does it mean for society?")).toBe(false);
    });

    it("does not match non-factual short questions without factual pattern", () => {
      expect(isLowDepthCandidate("Tell me everything")).toBe(false);
      expect(isLowDepthCandidate("Explain please")).toBe(false);
    });

    it("preserves whitespace-only rejection", () => {
      expect(isLowDepthCandidate("  \t  ")).toBe(false);
    });
  });
});
