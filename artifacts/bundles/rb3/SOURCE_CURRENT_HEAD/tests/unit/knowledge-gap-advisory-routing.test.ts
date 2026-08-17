/**
 * Regression tests — Task #1300/#1302 (Bug-F + Bug-G)
 *
 * Verifies that:
 *   1. First-person advisory prompts (P12, P14) are correctly classified as
 *      analytical/interpretive so the early-exit knowledge_gap check is skipped
 *      at phase_1/attempt_0.
 *   2. Outputs that hedge about situational context but provide substantive
 *      advisory content are NOT mis-classified as knowledge gaps.
 *   3. Genuine knowledge gap cases (named-entity absent from training data) still
 *      fire correctly.
 *   4. Short/fragmentary prompts (<30 chars) still return false from the prompt guard.
 *
 * All tests use exported pure functions only — no live LLM calls, no DB, no I/O.
 */

import { describe, test, expect } from "vitest";
import {
  isAnalyticalOrInterpretivePrompt,
  detectKnowledgeGap,
} from "../../server/lib/runtime/knowledge-gap-detector";

// ─── Prompt constants (verbatim from QA-1280 run) ────────────────────────────

const P12_PROMPT =
  "I'm considering leaving my job, but I can't tell if it's burnout or a real need for change. How do I make that decision responsibly?";

const P14_PROMPT =
  "I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?";

// ─── 1. isAnalyticalOrInterpretivePrompt — P12 and P14 (Bug-F fix) ──────────

describe("isAnalyticalOrInterpretivePrompt — Bug-F: first-person advisory prompts", () => {
  test("P12 verbatim prompt returns true (first-person + How do I)", () => {
    expect(isAnalyticalOrInterpretivePrompt(P12_PROMPT)).toBe(true);
  });

  test("P14 verbatim prompt returns true (first-person + How do I)", () => {
    expect(isAnalyticalOrInterpretivePrompt(P14_PROMPT)).toBe(true);
  });

  test("'I keep starting meaningful projects... Is this lack of discipline or misalignment?' returns true", () => {
    expect(
      isAnalyticalOrInterpretivePrompt(
        "I keep starting meaningful projects and abandoning them. Is this lack of discipline or a sign they are misaligned with my values?",
      ),
    ).toBe(true);
  });

  test("burnout-or-boredom prompt returns true", () => {
    expect(
      isAnalyticalOrInterpretivePrompt(
        "I feel completely drained at work but I can't tell if it's burnout or just boredom. How do I distinguish the two?",
      ),
    ).toBe(true);
  });

  test("'I've been struggling with...' first-person lead returns true", () => {
    expect(
      isAnalyticalOrInterpretivePrompt(
        "I've been struggling to make decisions under uncertainty — every option feels equally risky. What framework actually helps?",
      ),
    ).toBe(true);
  });

  test("'I want to improve my thinking...' first-person lead returns true", () => {
    expect(
      isAnalyticalOrInterpretivePrompt(
        "I want to improve my thinking and decision-making, but I don't trust generic advice. What actually works in practice?",
      ),
    ).toBe(true);
  });

  test("standalone 'how do i' prompt returns true", () => {
    expect(
      isAnalyticalOrInterpretivePrompt(
        "How do I actually follow through on something meaningful when I keep losing motivation?",
      ),
    ).toBe(true);
  });

  test("'Is this X or Y?' discrimination prompt returns true", () => {
    expect(
      isAnalyticalOrInterpretivePrompt(
        "Is this a problem of strategy or execution — and how do I tell the difference?",
      ),
    ).toBe(true);
  });
});

// ─── 2. isAnalyticalOrInterpretivePrompt — negative cases still hold ─────────

describe("isAnalyticalOrInterpretivePrompt — negative cases unchanged", () => {
  test("short fragmentary prompt 'explain' returns false", () => {
    expect(isAnalyticalOrInterpretivePrompt("explain")).toBe(false);
  });

  test("prompt shorter than 30 chars returns false", () => {
    expect(isAnalyticalOrInterpretivePrompt("Who is this artist?")).toBe(false);
  });

  test("named-entity lookup 'Tell me about [X]' returns false", () => {
    // Does not match any first-person lead, analytical lead, or scenario pattern.
    expect(
      isAnalyticalOrInterpretivePrompt(
        "Tell me about the artist Velendra Moraes and their major works.",
      ),
    ).toBe(false);
  });

  test("empty string returns false", () => {
    expect(isAnalyticalOrInterpretivePrompt("")).toBe(false);
  });
});

// ─── 3. detectKnowledgeGap — Bug-G: hedge + substantive content = false ──────

// Output that hedges about situational context but provides >400 chars of advice.
const ADVISORY_OUTPUT_WITH_HEDGE =
  "I don't have information about your specific situation or the exact projects you've started. " +
  "However, the pattern you describe — beginning with enthusiasm and losing momentum halfway through — " +
  "is one of the most documented behavioural challenges in goal pursuit research. " +
  "There are several evidence-based frameworks that address it directly. " +
  "First, examine whether the projects you choose are intrinsically motivating: if you select them " +
  "because they seem impressive rather than because you find them genuinely engaging, " +
  "low follow-through is statistically predictable and is not a character flaw. " +
  "Second, scope is usually the real culprit. Most abandoned projects stall because the next " +
  "action is undefined, not because motivation ran out. Break your current project into the " +
  "smallest possible deliverable unit and commit only to that unit. " +
  "Third, build external accountability: telling one specific person what you will ship by when " +
  "roughly doubles completion rates in studies of voluntary creative work. " +
  "What would change this answer: if the pattern is specifically linked to depression, ADHD, or " +
  "executive-function challenges, a clinical rather than a behavioural framework applies.";

describe("detectKnowledgeGap — Bug-G: hedge followed by substantive advice", () => {
  test("output with hedge + >400 chars of advice returns isKnowledgeGap: false", () => {
    const result = detectKnowledgeGap(ADVISORY_OUTPUT_WITH_HEDGE);
    expect(result.isKnowledgeGap).toBe(false);
  });

  test("output with hedge + >400 chars has low confidence", () => {
    const result = detectKnowledgeGap(ADVISORY_OUTPUT_WITH_HEDGE);
    expect(result.confidence).toBe("low");
  });
});

// ─── 4. detectKnowledgeGap — genuine named-entity gap still fires ─────────────

const NAMED_ENTITY_GAP_OUTPUT =
  "The artist 'Velendra Moraes' does not appear in my training data. " +
  "This name is not available in my training data and I was unable to locate " +
  "any verified records about this person or their works.";

describe("detectKnowledgeGap — genuine named-entity gap still fires", () => {
  test("named-entity gap output with STRONG pattern returns isKnowledgeGap: true", () => {
    const result = detectKnowledgeGap(NAMED_ENTITY_GAP_OUTPUT);
    expect(result.isKnowledgeGap).toBe(true);
  });

  test("named-entity gap output has medium or high confidence", () => {
    const result = detectKnowledgeGap(NAMED_ENTITY_GAP_OUTPUT);
    expect(["medium", "high"]).toContain(result.confidence);
  });
});

// ─── 4b. detectKnowledgeGap — STRONG pattern with advisory connective still fires ─
//
// Guard against future false-negative drift: if a STRONG gap phrase is present
// (e.g. "not available in my training data") but accompanied by advisory-sounding
// connective language, the substantive-content guard must NOT suppress it because
// the guard is explicitly gated to `matchedStrong.length === 0`.

const STRONG_WITH_ADVISORY_CONNECTIVE =
  "The artist 'Velendra Moraes' is not available in my training data. " +
  "However, based on the name and context you've provided, I can offer some " +
  "general guidance about how to research emerging or lesser-known artists. " +
  "Consider checking independent gallery listings, regional art databases, or " +
  "reaching out to curators in the relevant geographic area for more information.";

describe("detectKnowledgeGap — STRONG pattern survives advisory connective phrasing", () => {
  test("STRONG gap phrase + advisory connective language still returns isKnowledgeGap: true", () => {
    const result = detectKnowledgeGap(STRONG_WITH_ADVISORY_CONNECTIVE);
    expect(result.isKnowledgeGap).toBe(true);
  });

  test("STRONG gap phrase + advisory connective has medium or high confidence", () => {
    const result = detectKnowledgeGap(STRONG_WITH_ADVISORY_CONNECTIVE);
    expect(["medium", "high"]).toContain(result.confidence);
  });
});

// ─── 5. detectKnowledgeGap — short and clean outputs are unaffected ──────────

describe("detectKnowledgeGap — edge cases", () => {
  test("output shorter than MIN_OUTPUT_LENGTH_FOR_GAP returns false", () => {
    const result = detectKnowledgeGap("I don't know.");
    expect(result.isKnowledgeGap).toBe(false);
  });

  test("output longer than MAX_OUTPUT_LENGTH_FOR_GAP returns false", () => {
    const longOutput = "I don't have information about this. ".repeat(100);
    const result = detectKnowledgeGap(longOutput);
    expect(result.isKnowledgeGap).toBe(false);
  });

  test("clean advisory output with no gap patterns returns false", () => {
    const result = detectKnowledgeGap(
      "Based on what you've described, the most likely cause is misaligned expectations " +
      "rather than a fundamental incompatibility. Here are three steps to work through it: " +
      "First, document the specific friction points. Second, schedule a structured conversation. " +
      "Third, define a 30-day trial with measurable outcomes.",
    );
    expect(result.isKnowledgeGap).toBe(false);
  });
});
