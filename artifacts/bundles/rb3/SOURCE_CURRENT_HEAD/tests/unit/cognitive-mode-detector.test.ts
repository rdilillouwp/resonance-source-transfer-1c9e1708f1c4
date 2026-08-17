/**
 * Task #1701 — Cognitive modes.
 *
 * Covers:
 *   Intent-prefix modes (highest priority):
 *     challenge: <input>  → CHALLENGE, confidence=high, intentPrefix="challenge"
 *     explore:   <input>  → EXPLORE,   confidence=high, intentPrefix="explore"
 *
 *   Auto-detectable modes (5):
 *     DECISION    — clear go/no-go or choice signals
 *     ANALYTICAL  — deep evaluation without binary decision
 *     COMPARATIVE — explicit comparison signals
 *     FACTUAL     — information/explanation signals
 *     REFLECTIVE  — emotional processing / value questions
 *
 *   Edge cases:
 *     Empty input → ANALYTICAL, low confidence
 *     Ambiguous input → ANALYTICAL, low confidence (default)
 *     serializeCognitiveModeForStorage output shape
 */

import { describe, test, expect } from "vitest";
import {
  detectCognitiveMode,
  serializeCognitiveModeForStorage,
  COGNITIVE_MODE_METADATA_KEY,
  type CognitiveMode,
} from "../../server/lib/runtime/cognitive-mode-detector";

// ── Intent-prefix modes ───────────────────────────────────────────────────────

describe("intent-prefix modes", () => {
  describe("challenge: prefix", () => {
    test("detects CHALLENGE mode with lowercase prefix", () => {
      const r = detectCognitiveMode("challenge: should I take this job offer?");
      expect(r.mode).toBe("CHALLENGE");
      expect(r.confidence).toBe("high");
      expect(r.intentPrefix).toBe("challenge");
    });
    test("detects CHALLENGE mode with mixed-case prefix", () => {
      const r = detectCognitiveMode("Challenge: Is the market really as bad as people say?");
      expect(r.mode).toBe("CHALLENGE");
      expect(r.intentPrefix).toBe("challenge");
    });
    test("strips prefix from strippedInput", () => {
      const r = detectCognitiveMode("challenge: should I leave my current role?");
      expect(r.strippedInput).toBe("should I leave my current role?");
      expect(r.strippedInput).not.toMatch(/^challenge:/i);
    });
    test("handles extra whitespace after prefix", () => {
      const r = detectCognitiveMode("challenge:    is this the right time?");
      expect(r.mode).toBe("CHALLENGE");
      expect(r.strippedInput).toBe("is this the right time?");
    });
    test("challenge: prefix takes priority over decision signals", () => {
      const r = detectCognitiveMode("challenge: should I take this job?");
      expect(r.mode).toBe("CHALLENGE");
      // Even though "should I take" is a DECISION signal, prefix wins
    });
  });

  describe("explore: prefix", () => {
    test("detects EXPLORE mode with lowercase prefix", () => {
      const r = detectCognitiveMode("explore: what are the possible approaches to solving this?");
      expect(r.mode).toBe("EXPLORE");
      expect(r.confidence).toBe("high");
      expect(r.intentPrefix).toBe("explore");
    });
    test("detects EXPLORE mode with mixed-case prefix", () => {
      const r = detectCognitiveMode("Explore: ways to improve team culture");
      expect(r.mode).toBe("EXPLORE");
      expect(r.intentPrefix).toBe("explore");
    });
    test("strips prefix from strippedInput", () => {
      const r = detectCognitiveMode("explore: what could I do to grow in this role?");
      expect(r.strippedInput).toBe("what could I do to grow in this role?");
    });
    test("explore: prefix takes priority over analytical signals", () => {
      const r = detectCognitiveMode("explore: analyze all the ways this could go wrong");
      expect(r.mode).toBe("EXPLORE");
    });
  });

  describe("no intent prefix — strippedInput equals trimmed input", () => {
    test("no prefix → strippedInput is the full trimmed input", () => {
      const input = "should I take this job?";
      const r = detectCognitiveMode(input);
      expect(r.intentPrefix).toBeNull();
      expect(r.strippedInput).toBe(input);
    });
  });
});

// ── Auto-detected modes ───────────────────────────────────────────────────────

describe("DECISION mode auto-detection", () => {
  test("'should I' → DECISION (high confidence)", () => {
    const r = detectCognitiveMode("should I take this job offer or stay at my current company?");
    expect(r.mode).toBe("DECISION");
    expect(r.confidence).not.toBe("low");
  });
  test("'should we' → DECISION", () => {
    const r = detectCognitiveMode("should we hire this candidate?");
    expect(r.mode).toBe("DECISION");
  });
  test("'do I take' → DECISION", () => {
    const r = detectCognitiveMode("do I take the promotion or decline it?");
    expect(r.mode).toBe("DECISION");
  });
  test("'is it worth it' → DECISION", () => {
    const r = detectCognitiveMode("is it worth it to move to a new city for this job?");
    expect(r.mode).toBe("DECISION");
  });
  test("'yes or no' → DECISION", () => {
    const r = detectCognitiveMode("yes or no: should I sign this contract today?");
    expect(r.mode).toBe("DECISION");
  });
  test("'which option should I choose' → DECISION", () => {
    const r = detectCognitiveMode("which option should I choose between staying and leaving?");
    expect(r.mode).toBe("DECISION");
  });
  test("'help me decide' → DECISION (weak signal)", () => {
    const r = detectCognitiveMode("help me decide whether to accept this offer.");
    expect(r.mode).toBe("DECISION");
  });
  test("'go or stay' → DECISION", () => {
    const r = detectCognitiveMode("go or stay? I've been offered a senior role elsewhere.");
    expect(r.mode).toBe("DECISION");
  });
});

describe("COMPARATIVE mode auto-detection", () => {
  test("'vs.' → COMPARATIVE", () => {
    const r = detectCognitiveMode("startup vs. large company — which is better for early career growth?");
    expect(r.mode).toBe("COMPARATIVE");
  });
  test("'compare' → COMPARATIVE", () => {
    const r = detectCognitiveMode("compare the two approaches and tell me which is better");
    expect(r.mode).toBe("COMPARATIVE");
  });
  test("'pros and cons' → COMPARATIVE", () => {
    const r = detectCognitiveMode("what are the pros and cons of freelancing vs. employment?");
    expect(r.mode).toBe("COMPARATIVE");
  });
  test("'differences between' → COMPARATIVE", () => {
    const r = detectCognitiveMode("what are the differences between equity and salary compensation?");
    expect(r.mode).toBe("COMPARATIVE");
  });
  test("'which is better' → COMPARATIVE", () => {
    const r = detectCognitiveMode("which is better for long-term wealth: real estate or index funds?");
    expect(r.mode).toBe("COMPARATIVE");
  });
  test("'tradeoffs' → COMPARATIVE", () => {
    const r = detectCognitiveMode("what are the tradeoffs between speed and quality in this project?");
    expect(r.mode).toBe("COMPARATIVE");
  });
});

describe("ANALYTICAL mode auto-detection", () => {
  test("'evaluate' → ANALYTICAL", () => {
    const r = detectCognitiveMode("evaluate the risks of expanding into a new market now");
    expect(r.mode).toBe("ANALYTICAL");
  });
  test("'analyze' → ANALYTICAL", () => {
    const r = detectCognitiveMode("analyze my situation and tell me what you see");
    expect(r.mode).toBe("ANALYTICAL");
  });
  test("'what are the implications' → ANALYTICAL", () => {
    const r = detectCognitiveMode("what are the implications of this decision for my team?");
    expect(r.mode).toBe("ANALYTICAL");
  });
  test("'break this down' → ANALYTICAL", () => {
    const r = detectCognitiveMode("break this down for me — what's really going on?");
    expect(r.mode).toBe("ANALYTICAL");
  });
  test("'root cause' → ANALYTICAL", () => {
    const r = detectCognitiveMode("what is the root cause of the performance drop?");
    expect(r.mode).toBe("ANALYTICAL");
  });
  test("'how do I think about this' → ANALYTICAL", () => {
    const r = detectCognitiveMode("how do I think about the risk here?");
    expect(r.mode).toBe("ANALYTICAL");
  });
});

describe("FACTUAL mode auto-detection", () => {
  test("question starting with 'what is' → FACTUAL", () => {
    const r = detectCognitiveMode("what is the average salary for a senior software engineer in London?");
    expect(r.mode).toBe("FACTUAL");
  });
  test("question starting with 'how much' → FACTUAL", () => {
    const r = detectCognitiveMode("how much equity is typical for a Series A startup?");
    expect(r.mode).toBe("FACTUAL");
  });
  test("'explain' → FACTUAL", () => {
    const r = detectCognitiveMode("explain how vesting schedules work");
    expect(r.mode).toBe("FACTUAL");
  });
  test("'tell me about' → FACTUAL", () => {
    const r = detectCognitiveMode("tell me about the tax implications of exercising stock options");
    expect(r.mode).toBe("FACTUAL");
  });
  test("'what does X mean' → FACTUAL", () => {
    const r = detectCognitiveMode("what does a 4-year cliff vesting schedule mean?");
    expect(r.mode).toBe("FACTUAL");
  });
  test("'how does it work' → FACTUAL", () => {
    const r = detectCognitiveMode("how does carried interest work in private equity?");
    expect(r.mode).toBe("FACTUAL");
  });
});

describe("REFLECTIVE mode auto-detection", () => {
  test("grief signal → REFLECTIVE", () => {
    const r = detectCognitiveMode("I'm dealing with grief after losing my father and don't know how to move on");
    expect(r.mode).toBe("REFLECTIVE");
  });
  test("values signal → REFLECTIVE", () => {
    const r = detectCognitiveMode("what do I really value in my work and life?");
    expect(r.mode).toBe("REFLECTIVE");
  });
  test("relationship signal → REFLECTIVE", () => {
    const r = detectCognitiveMode("I'm going through a breakup and don't know what to do");
    expect(r.mode).toBe("REFLECTIVE");
  });
  test("'how do I move on' → REFLECTIVE", () => {
    const r = detectCognitiveMode("how do I move on after a painful professional failure?");
    expect(r.mode).toBe("REFLECTIVE");
  });
  test("'I'm struggling' → REFLECTIVE", () => {
    const r = detectCognitiveMode("I'm struggling with whether to prioritize my career or my family right now");
    expect(r.mode).toBe("REFLECTIVE");
  });
  test("'what is right for me' → REFLECTIVE", () => {
    const r = detectCognitiveMode("what's the right thing to do for me here?");
    expect(r.mode).toBe("REFLECTIVE");
  });
});

// ── Priority and tie-breaking ─────────────────────────────────────────────────

describe("mode priority — tie-breaking", () => {
  test("DECISION beats ANALYTICAL when both score", () => {
    // Both "should I" (DECISION) and "evaluate" (ANALYTICAL) present
    const r = detectCognitiveMode("should I evaluate this offer more carefully before deciding?");
    expect(r.mode).toBe("DECISION");
  });
  test("COMPARATIVE beats ANALYTICAL when both score", () => {
    const r = detectCognitiveMode("compare these two options and analyze the tradeoffs");
    expect(r.mode).toBe("COMPARATIVE");
  });
});

// ── Edge cases ────────────────────────────────────────────────────────────────

describe("edge cases", () => {
  test("empty string → ANALYTICAL, low confidence", () => {
    const r = detectCognitiveMode("");
    expect(r.mode).toBe("ANALYTICAL");
    expect(r.confidence).toBe("low");
    expect(r.intentPrefix).toBeNull();
  });
  test("whitespace only → ANALYTICAL, low confidence", () => {
    const r = detectCognitiveMode("   \n  ");
    expect(r.mode).toBe("ANALYTICAL");
    expect(r.confidence).toBe("low");
  });
  test("single word → ANALYTICAL, low confidence (default)", () => {
    const r = detectCognitiveMode("help");
    expect(r.mode).toBe("ANALYTICAL");
    expect(r.confidence).toBe("low");
  });
  test("ambiguous long text with no strong signals → ANALYTICAL, low confidence", () => {
    const r = detectCognitiveMode("I have a situation at work that is somewhat complex and needs attention.");
    expect(r.mode).toBe("ANALYTICAL");
    expect(r.confidence).toBe("low");
  });
  test("all 7 possible modes are valid return values", () => {
    const allModes: CognitiveMode[] = ["DECISION", "ANALYTICAL", "COMPARATIVE", "FACTUAL", "REFLECTIVE", "CHALLENGE", "EXPLORE"];
    expect(allModes).toContain(detectCognitiveMode("should I go?").mode);
    expect(allModes).toContain(detectCognitiveMode("challenge: test this").mode);
    expect(allModes).toContain(detectCognitiveMode("explore: ideas").mode);
  });
});

// ── serializeCognitiveModeForStorage ─────────────────────────────────────────

describe("serializeCognitiveModeForStorage", () => {
  test("returns an object with required shape", () => {
    const r = detectCognitiveMode("should I take this offer?");
    const serialized = serializeCognitiveModeForStorage(r);
    expect(serialized).toHaveProperty("mode");
    expect(serialized).toHaveProperty("confidence");
    expect(serialized).toHaveProperty("intentPrefix");
    expect(serialized).toHaveProperty("detectedAt");
  });
  test("mode field matches CognitiveMode type", () => {
    const r = detectCognitiveMode("explore: what are my options?");
    const serialized = serializeCognitiveModeForStorage(r);
    expect(serialized.mode).toBe("EXPLORE");
  });
  test("intentPrefix is null for auto-detected modes", () => {
    const r = detectCognitiveMode("should I accept?");
    const serialized = serializeCognitiveModeForStorage(r);
    expect(serialized.intentPrefix).toBeNull();
  });
  test("intentPrefix is 'challenge' for challenge: prefix", () => {
    const r = detectCognitiveMode("challenge: is this a good idea?");
    const serialized = serializeCognitiveModeForStorage(r);
    expect(serialized.intentPrefix).toBe("challenge");
  });
  test("detectedAt is a valid ISO timestamp", () => {
    const r = detectCognitiveMode("should I accept?");
    const serialized = serializeCognitiveModeForStorage(r);
    expect(typeof serialized.detectedAt).toBe("string");
    expect(new Date(serialized.detectedAt as string).toISOString()).toBe(serialized.detectedAt);
  });
  test("COGNITIVE_MODE_METADATA_KEY constant is 'cognitiveMode'", () => {
    expect(COGNITIVE_MODE_METADATA_KEY).toBe("cognitiveMode");
  });
});
