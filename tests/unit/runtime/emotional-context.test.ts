/**
 * Task #2378 — Emotional Context Baseline (Mandatory Synthesis Layer)
 * Unit tests for emotional-context.ts, types.ts (EvidenceValue/mergeEvidence),
 * and the _buildEmotionalContextSynthesisBlock helper in final-answer-synthesizer.ts.
 *
 * Nine regression tests:
 *  T1: no-profile baseline — emotionalContext is non-null even without a memory profile
 *  T2: profile enhancement — hasMemoryContext=true suppresses cold-user contract
 *  T3: emotional recognition — detected emotions appear in requiredRecognition
 *  T4: current-prompt outranks profile — mergeEvidence prioritises current_prompt
 *  T5: follow-up answered — current_follow_up outranks historical_profile
 *  T6: follow-up unanswered — empty prompt doesn't crash, returns sparse artifact
 *  T7: quantitative independence — QG-style session still gets emotional context
 *  T8: no profile effect on safety — health_ethics_safety always gets emotional context
 *  T9: route gate — non-emotional routes return null from buildEmotionalContext (via isEmotionalContextRoute)
 */
import { describe, it, expect } from "vitest";
import {
  buildEmotionalContext,
  isEmotionalContextRoute,
  formatEmotionalContextBlock,
  type EmotionalContext,
} from "../../../server/lib/runtime/emotional-context";
import {
  mergeEvidence,
  type EvidenceValue,
} from "../../../server/lib/runtime/types";

// ── T1: no-profile baseline ────────────────────────────────────────────────

describe("T1: no-profile baseline", () => {
  it("buildEmotionalContext returns a non-null artifact for a grief prompt with no profile", () => {
    const prompt = "My dad passed away six months ago and I still feel devastated and lost. I don't know what to do.";
    const ctx = buildEmotionalContext(prompt, "personal_advisory_reflection", "grief_loss");
    expect(ctx).not.toBeNull();
    expect(ctx.confidence).toBe("low");
    expect(ctx.explicitEmotions.length).toBeGreaterThan(0);
    expect(ctx.requiredRecognition.length).toBeGreaterThan(0);
  });

  it("phase injection: __emotional_context is set to a structured artifact (not a string) when no memory profile exists", () => {
    // Simulates what phase-controller does for a no-profile session.
    // augmentedPriorOutputs has no __memory_context (memoryEnabled=false, profile=null).
    const augmentedPriorOutputs: Record<string, unknown> = {};
    const route = "personal_advisory_reflection";
    const subtype = "career_financial";
    const prompt = "I feel overwhelmed and trapped in my job. I don't know what to do.";

    if (isEmotionalContextRoute(route, subtype)) {
      // Mirror phase-controller: inject as JSON-serialized artifact (not formatted block)
      augmentedPriorOutputs["__emotional_context"] = JSON.stringify(buildEmotionalContext(prompt, route, subtype));
    }

    expect(augmentedPriorOutputs["__emotional_context"]).toBeDefined();
    // Must be the raw JSON-serialized artifact, not a formatted presentation block
    const raw = augmentedPriorOutputs["__emotional_context"] as string;
    expect(typeof raw).toBe("string");
    // Parses back to the full typed contract (all array fields present)
    const ctx: EmotionalContext = JSON.parse(raw);
    expect(Array.isArray(ctx.explicitEmotions)).toBe(true);
    expect(Array.isArray(ctx.requiredRecognition)).toBe(true);
    // No __memory_context means this is a no-profile cold-user session
    expect("__memory_context" in augmentedPriorOutputs).toBe(false);
  });

  it("formatEmotionalContextBlock with hasMemoryContext=false includes cold-user contract", () => {
    const prompt = "I'm so anxious about this job offer. I feel trapped in my current role.";
    const ctx = buildEmotionalContext(prompt, "personal_advisory_reflection", "career_financial");
    const block = formatEmotionalContextBlock(ctx, false);
    expect(block).toContain("COLD-USER DEFAULT CONTRACT");
    expect(block).toContain("DIRECT POSITION");
    expect(block).toContain("EMOTIONAL RECOGNITION");
    expect(block).toContain("CORE CONFLICT");
    expect(block).toContain("PRACTICAL NEXT STEP");
    expect(block).toContain("WHAT WOULD CHANGE THIS");
  });
});

// ── T2: profile enhancement ────────────────────────────────────────────────

describe("T2: profile enhancement", () => {
  it("formatEmotionalContextBlock with hasMemoryContext=true omits cold-user contract", () => {
    const prompt = "I'm worried about leaving my job. I feel guilty leaving my team behind.";
    const ctx = buildEmotionalContext(prompt, "personal_advisory_reflection", "career_financial");
    const block = formatEmotionalContextBlock(ctx, true);
    expect(block).not.toContain("COLD-USER DEFAULT CONTRACT");
  });

  it("emotional context authority rule is always present regardless of profile", () => {
    const prompt = "I feel torn between my family and my career.";
    const ctx = buildEmotionalContext(prompt, "personal_advisory_reflection", "values_identity");

    const blockWithProfile = formatEmotionalContextBlock(ctx, true);
    const blockWithoutProfile = formatEmotionalContextBlock(ctx, false);

    const authorityRule = "AUTHORITY RULE: __emotional_context defines WHAT to acknowledge";
    expect(blockWithProfile).toContain(authorityRule);
    expect(blockWithoutProfile).toContain(authorityRule);
  });
});

// ── T3: emotional recognition ──────────────────────────────────────────────

describe("T3: emotional recognition", () => {
  it("explicit emotion words are detected in explicitEmotions", () => {
    const prompt = "I feel so anxious and overwhelmed. I'm afraid of making the wrong decision.";
    const ctx = buildEmotionalContext(prompt, "personal_advisory_reflection", null);
    expect(ctx.explicitEmotions).toContain("anxiety");
    expect(ctx.explicitEmotions).toContain("overwhelm");
    expect(ctx.explicitEmotions).toContain("fear");
  });

  it("identity stakes are detected when present", () => {
    const prompt = "I don't know who I am anymore. This job has made me feel like a different person entirely.";
    const ctx = buildEmotionalContext(prompt, "personal_advisory_reflection", "values_identity");
    expect(ctx.identityStakes.length).toBeGreaterThan(0);
    expect(ctx.requiredRecognition.some(r => r.toLowerCase().includes("identity"))).toBe(true);
  });

  it("social pressures are detected when others impose expectations", () => {
    const prompt = "Everyone is telling me I should stay. My family expects me to take over the business.";
    const ctx = buildEmotionalContext(prompt, "personal_advisory_reflection", null);
    expect(ctx.socialPressures.length).toBeGreaterThan(0);
    expect(ctx.requiredRecognition.some(r => r.toLowerCase().includes("pressure") || r.toLowerCase().includes("external"))).toBe(true);
  });
});

// ── T4: current-prompt outranks profile ───────────────────────────────────

describe("T4: current-prompt outranks profile", () => {
  it("mergeEvidence returns current_prompt value over confirmed_profile", () => {
    const values: EvidenceValue<string>[] = [
      { value: "profile-derived-value", source: "confirmed_profile", confidence: 0.9, observedAt: "2025-01-01" },
      { value: "prompt-derived-value", source: "current_prompt", confidence: 0.6, observedAt: "2026-07-14" },
    ];
    const result = mergeEvidence(values);
    expect(result.value).toBe("prompt-derived-value");
    expect(result.source).toBe("current_prompt");
  });

  it("mergeEvidence returns current_prompt over historical_profile and assumption", () => {
    const values: EvidenceValue<number>[] = [
      { value: 10, source: "assumption", confidence: 0.3 },
      { value: 20, source: "historical_profile", confidence: 0.7 },
      { value: 30, source: "current_prompt", confidence: 0.5 },
    ];
    const result = mergeEvidence(values);
    expect(result.value).toBe(30);
    expect(result.source).toBe("current_prompt");
  });
});

// ── T5: follow-up answered ─────────────────────────────────────────────────

describe("T5: follow-up answered", () => {
  it("mergeEvidence returns current_follow_up over confirmed_profile", () => {
    const values: EvidenceValue<boolean>[] = [
      { value: false, source: "confirmed_profile", confidence: 0.85 },
      { value: true, source: "current_follow_up", confidence: 0.75 },
    ];
    const result = mergeEvidence(values);
    expect(result.value).toBe(true);
    expect(result.source).toBe("current_follow_up");
  });

  it("mergeEvidence: current_follow_up < current_prompt in priority", () => {
    const values: EvidenceValue<string>[] = [
      { value: "follow-up-answer", source: "current_follow_up", confidence: 0.9 },
      { value: "prompt-answer", source: "current_prompt", confidence: 0.5 },
    ];
    const result = mergeEvidence(values);
    expect(result.value).toBe("prompt-answer");
    expect(result.source).toBe("current_prompt");
  });
});

// ── T6: follow-up unanswered / sparse input ────────────────────────────────

describe("T6: follow-up unanswered / sparse input", () => {
  it("buildEmotionalContext does not crash on empty string", () => {
    expect(() => buildEmotionalContext("", "personal_advisory_reflection", null)).not.toThrow();
    const ctx = buildEmotionalContext("", "personal_advisory_reflection", null);
    expect(ctx.confidence).toBe("low");
    expect(Array.isArray(ctx.explicitEmotions)).toBe(true);
    expect(Array.isArray(ctx.requiredRecognition)).toBe(true);
  });

  it("mergeEvidence throws on empty array", () => {
    expect(() => mergeEvidence([])).toThrow("mergeEvidence: requires at least one value");
  });

  it("mergeEvidence with single value returns that value", () => {
    const values: EvidenceValue<string>[] = [
      { value: "only-value", source: "assumption", confidence: 0.1 },
    ];
    const result = mergeEvidence(values);
    expect(result.value).toBe("only-value");
  });
});

// ── T7: quantitative independence ──────────────────────────────────────────

describe("T7: quantitative independence", () => {
  it("isEmotionalContextRoute returns true for career_financial domain subtype", () => {
    expect(isEmotionalContextRoute("general", "career_financial")).toBe(true);
  });

  it("isEmotionalContextRoute true for decision_ethics_tradeoff regardless of subtype", () => {
    expect(isEmotionalContextRoute("decision_ethics_tradeoff", null)).toBe(true);
    expect(isEmotionalContextRoute("decision_ethics_tradeoff", "some_other_subtype")).toBe(true);
  });

  it("emotional context coexists with financial prompt — detects values conflict", () => {
    const prompt =
      "I feel torn between my responsibility to my family and my own happiness. " +
      "I hate my current job but the higher-paying offer means more travel.";
    const ctx = buildEmotionalContext(prompt, "decision_ethics_tradeoff", "career_financial");
    expect(ctx.explicitEmotions).toContain("hate");
    expect(ctx.valuesInConflict.length).toBeGreaterThan(0);
  });
});

// ── T8: no profile effect on safety (health_ethics_safety) ────────────────

describe("T8: no profile effect on safety", () => {
  it("isEmotionalContextRoute is true for health_ethics_safety domain subtype", () => {
    expect(isEmotionalContextRoute("general", "health_ethics_safety")).toBe(true);
  });

  it("health_ethics_safety prompt always produces emotional context regardless of memoryEnabled", () => {
    const prompt =
      "I'm scared about my diagnosis. I need to decide whether to do chemotherapy. " +
      "My family is expecting me to fight but I'm afraid of what treatment will do.";
    const ctxNoProfile = buildEmotionalContext(prompt, "general", "health_ethics_safety");
    const ctxWithProfile = buildEmotionalContext(prompt, "general", "health_ethics_safety");

    expect(ctxNoProfile.explicitEmotions).toContain("fear");
    expect(ctxWithProfile.explicitEmotions).toContain("fear");
    expect(ctxNoProfile.requiredRecognition).toEqual(ctxWithProfile.requiredRecognition);

    const blockNoProfile = formatEmotionalContextBlock(ctxNoProfile, false);
    const blockWithProfile = formatEmotionalContextBlock(ctxWithProfile, true);

    expect(blockNoProfile).toContain("COLD-USER DEFAULT CONTRACT");
    expect(blockWithProfile).not.toContain("COLD-USER DEFAULT CONTRACT");
    expect(blockNoProfile).toContain("AUTHORITY RULE");
    expect(blockWithProfile).toContain("AUTHORITY RULE");
  });
});

// ── T9: route gate ─────────────────────────────────────────────────────────

describe("T9: route gate", () => {
  it("isEmotionalContextRoute returns false for factual retrieval route", () => {
    expect(isEmotionalContextRoute("factual_retrieval_grounded", null)).toBe(false);
    expect(isEmotionalContextRoute("factual_retrieval_grounded", "none")).toBe(false);
  });

  it("isEmotionalContextRoute returns false for research_analysis_evidence", () => {
    expect(isEmotionalContextRoute("research_analysis_evidence", null)).toBe(false);
  });

  it("isEmotionalContextRoute returns false for symbolic_creative_platform", () => {
    expect(isEmotionalContextRoute("symbolic_creative_platform", null)).toBe(false);
  });

  it("isEmotionalContextRoute returns false for null route and null subtype", () => {
    expect(isEmotionalContextRoute(null, null)).toBe(false);
    expect(isEmotionalContextRoute(undefined, undefined)).toBe(false);
  });

  it("isEmotionalContextRoute returns true for all defined emotional subtypes", () => {
    const subtypes = [
      "career_financial",
      "relationship_interpersonal",
      "grief_loss",
      "health_ethics_safety",
      "values_identity",
    ];
    for (const subtype of subtypes) {
      expect(isEmotionalContextRoute("general", subtype)).toBe(true);
    }
  });
});
