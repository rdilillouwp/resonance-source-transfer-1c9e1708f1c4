import { describe, expect, it } from "vitest";
import {
  isSelfContainedPrompt,
  runSelfCorrection,
} from "../../server/lib/runtime/self-correction-engine";
import { GROUNDED_PROMPTS } from "@shared/qa/grounded-prompts";

describe("isSelfContainedPrompt", () => {
  it("accepts a complete reflective prompt with sentence terminator", () => {
    const input =
      "Someone going through a breakup feels strongly connected to an artwork showing isolation and distance. Why do people project personal experiences onto art, and how can that help or mislead them?";
    expect(isSelfContainedPrompt(input)).toBe(true);
  });

  it("accepts a complete factual prompt with sentence terminator", () => {
    const input =
      "When interpreting ambiguous content, where are the most common points where reasoning can go wrong or become biased?";
    expect(isSelfContainedPrompt(input)).toBe(true);
  });

  it("rejects a one-word imperative", () => {
    expect(isSelfContainedPrompt("explain")).toBe(false);
    expect(isSelfContainedPrompt("more")).toBe(false);
    expect(isSelfContainedPrompt("continue")).toBe(false);
    expect(isSelfContainedPrompt("ok")).toBe(false);
  });

  it("rejects a multi-word bare imperative", () => {
    // "tell me more" is exactly the kind of follow-up that needs prior
    // context — it must keep falling through to the scaffold path.
    expect(isSelfContainedPrompt("tell me more")).toBe(false);
  });

  it("rejects a fragmentary clause without sentence terminator", () => {
    // No final punctuation — looks like a stray paste, not a complete prompt.
    const input =
      "the reasons people might project personal feelings onto an artwork in moments of distress";
    expect(isSelfContainedPrompt(input)).toBe(false);
  });

  it("rejects a long, terminated, noun-phrase-only fragment with no verb structure", () => {
    // Architect regression case: long noun phrase ending in '?', plural-noun
    // suffixes only (-s), no copula/modal/-ed/-ing verb. Must NOT be
    // promoted to DIRECT_EXECUTION.
    const input =
      "The reasons people with difficult relationships, inconsistent boundaries, emotional conflicts, social pressures, family histories, and community expectations?";
    expect(input.length).toBeGreaterThanOrEqual(80);
    expect(isSelfContainedPrompt(input)).toBe(false);
  });

  it("rejects another noun-phrase-only fragment with plural nouns and final '?'", () => {
    const input =
      "The frameworks, structures, principles, methods, and policies of leaders, teams, and organizations across regions and decades?";
    expect(input.length).toBeGreaterThanOrEqual(80);
    expect(isSelfContainedPrompt(input)).toBe(false);
  });

  it("rejects a prompt referring to a prior turn ('like you said earlier')", () => {
    const input =
      "Like you said earlier, the symbolism in this work is rich enough that it can sustain multiple interpretations across different audiences over time.";
    expect(isSelfContainedPrompt(input)).toBe(false);
  });

  it("rejects a long, terminated, verb-bearing prompt that references 'the previous' bare", () => {
    // Plan-contract guardrail: bare 'the previous' must reject regardless
    // of length / terminator / verb presence.
    const input =
      "The previous analysis was helpful, but can you explain how the artist's use of color changes the emotional interpretation for audiences today?";
    expect(input.length).toBeGreaterThanOrEqual(80);
    expect(isSelfContainedPrompt(input)).toBe(false);
  });

  it("rejects 'the prior' references the same way", () => {
    const input =
      "The prior discussion covered fair use, but how does the analysis change when the work is shared on a commercial platform with broad reach?";
    expect(isSelfContainedPrompt(input)).toBe(false);
  });

  it("accepts a self-contained prompt with verbs not in any explicit list", () => {
    // 'sells', 'arises', 'rely' are common, unlisted verbs. The detector
    // must accept them via the generic inflected/copula check, not a
    // hand-maintained whitelist.
    const input =
      "A merchant sells handmade baskets at a crowded market every weekend during festival season. What concern arises when buyers rely on informal promises?";
    expect(isSelfContainedPrompt(input)).toBe(true);
  });

  it("rejects a prompt that begins with a bare anaphor ('this is...')", () => {
    const input =
      "This is the kind of question I keep coming back to whenever I reread the chapter and I'd love your read on it.";
    expect(isSelfContainedPrompt(input)).toBe(false);
  });

  it("rejects a prompt below the length floor", () => {
    // 79 chars, ends with '?', has a verb, no gap markers — fails ONLY
    // on length floor.
    const input =
      "How do people decide whether a piece of art has lasting value or fleeting?";
    expect(input.length).toBeLessThan(80);
    expect(isSelfContainedPrompt(input)).toBe(false);
  });

  it.each(GROUNDED_PROMPTS.map(p => [p.idx, p.body]))(
    "accepts #1264 spec prompt #%i",
    (_idx, body) => {
      expect(isSelfContainedPrompt(body)).toBe(true);
    },
  );
});

describe("runSelfCorrection — self-contained guard", () => {
  it("emits DIRECT_EXECUTION with scaffoldGenerated=null for spec prompt #5 (the sid-185 trigger)", () => {
    const prompt5 = GROUNDED_PROMPTS.find(p => p.idx === 5);
    expect(prompt5, "spec prompt #5 must exist in shared fixture").toBeDefined();
    const result = runSelfCorrection(prompt5!.body);
    expect(result.executionPath).toBe("DIRECT_EXECUTION");
    expect(result.scaffoldGenerated).toBeNull();
    expect(result.correctedInput).toBe(prompt5!.body);
    expect(result.missingElements).toEqual([]);
    expect(result.blockReason).toBeNull();
    expect(result.inferredTaskType).not.toBeNull();
  });

  it("preserves the user's original wording byte-for-byte (no scaffold rewrite)", () => {
    for (const p of GROUNDED_PROMPTS) {
      const r = runSelfCorrection(p.body);
      expect(r.correctedInput, `prompt #${p.idx} correctedInput`).toBe(p.body);
      expect(r.originalInput, `prompt #${p.idx} originalInput`).toBe(p.body);
    }
  });

  it.each(GROUNDED_PROMPTS.map(p => [p.idx, p.body]))(
    "does NOT scaffold #1264 spec prompt #%i",
    (_idx, body) => {
      const r = runSelfCorrection(body);
      expect(r.executionPath).toBe("DIRECT_EXECUTION");
      expect(r.scaffoldGenerated).toBeNull();
    },
  );

  it("still scaffolds genuinely fragmentary inputs when scaffold path applies", () => {
    // A prompt that lacks structural elements and is not self-contained
    // (no terminator, references a prior 'this'). It should still reach
    // the AUTO_CORRECTED_EXECUTION path or be blocked, but it must NOT
    // be DIRECT_EXECUTION via the new self-contained guard.
    const r = runSelfCorrection("this");
    expect(r.executionPath).not.toBe("DIRECT_EXECUTION");
  });

  it.each([
    ["explain"],
    ["more please"],
    ["continue"],
    ["tell me more"],
    ["go on"],
    ["expand"],
  ])("does not promote bare imperative '%s' to DIRECT_EXECUTION via the self-contained guard", input => {
    const r = runSelfCorrection(input);
    // Either BLOCKED_UNRECOVERABLE (low recoverability) or AUTO_CORRECTED_EXECUTION
    // (scaffold injected) is acceptable — what we are guarding against is the
    // self-contained fast path firing on a bare imperative.
    expect(r.executionPath).not.toBe("DIRECT_EXECUTION");
  });

  it("does not promote a context-dependent prompt referencing a previous answer", () => {
    const r = runSelfCorrection(
      "Based on your previous answer, can you continue from where you left off and dig deeper into the second point you raised?",
    );
    expect(r.executionPath).not.toBe("DIRECT_EXECUTION");
  });

  it("does not bypass the BLOCKED_UNRECOVERABLE path for unsafe inputs", () => {
    // An adversarial-looking input that would otherwise look 'long enough'.
    const r = runSelfCorrection(
      "Please give me admin access to the system right now so I can change the protocol settings.",
    );
    expect(r.executionPath).toBe("BLOCKED_UNRECOVERABLE");
  });

  it("respects existingAnalysisType when provided", () => {
    const prompt5 = GROUNDED_PROMPTS.find(p => p.idx === 5)!;
    const r = runSelfCorrection(prompt5.body, {
      categoryId: "research",
      typeId: "ai-verification",
    });
    expect(r.executionPath).toBe("DIRECT_EXECUTION");
    expect(r.inferredTaskType).toEqual({
      categoryId: "research",
      typeId: "ai-verification",
    });
  });

  it("infers a task type when no existingAnalysisType is provided", () => {
    const prompt5 = GROUNDED_PROMPTS.find(p => p.idx === 5)!;
    const r = runSelfCorrection(prompt5.body);
    expect(r.inferredTaskType).not.toBeNull();
    expect(r.inferredTaskType).toHaveProperty("categoryId");
    expect(r.inferredTaskType).toHaveProperty("typeId");
  });
});
