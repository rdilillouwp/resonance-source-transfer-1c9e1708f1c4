/**
 * Task #2666 — Adversarial regression tests for PAR quality-gate fast-pass paths.
 *
 * Covers two fast-pass routes that bypass the full structural check:
 *
 *   1. binary_fast_pass (M-10): fires for binary stay/leave/accept/decline prompts.
 *      Adversarial risk: an adversarial prompt crafted to match BINARY_CAREER_PROMPT_PATTERNS
 *      while exploiting the reduced structural requirements to deliver low-quality output.
 *      Guard: obligationsBlockFastPass and listicleResult.isListicle must still block it.
 *
 *   2. grief_fast_pass: fires for grief/loss/validation prompts with NO decision signal.
 *      Adversarial risk: a prompt crafted to contain a grief signal (e.g. "is it okay")
 *      while actually requesting actionable advice, bypassing the structural check.
 *      Guard: GRIEF_DECISION_AXIS_SIGNALS block the fast-pass when present.
 *
 * These tests confirm the guards are LOAD-BEARING — that removing them would allow
 * adversarial prompts to obtain quality-gate bypasses they should not receive.
 */

import { describe, it, expect } from "vitest";
import {
  isBinaryCareerPrompt,
  griefValidationFastPass,
} from "../../../server/lib/runtime/personal-advisory-quality-gate";

// ─── Binary fast-pass guard tests ─────────────────────────────────────────────

describe("isBinaryCareerPrompt — adversarial guard", () => {
  it("classifies canonical stay/leave prompts as binary", () => {
    expect(isBinaryCareerPrompt("Should I stay or leave my job?")).toBe(true);
    expect(isBinaryCareerPrompt("Should I accept the job offer?")).toBe(true);
    expect(isBinaryCareerPrompt("Do I take this promotion or decline it?")).toBe(true);
  });

  it("does NOT classify analytical burnout prompts as binary (gerund-only guard)", () => {
    // "thinking about leaving" without "should I" must NOT trigger binary fast-pass.
    // The gerund-only pattern deliberately does not trigger to avoid misclassifying
    // exploratory/analytical prompts as binary career decisions.
    expect(
      isBinaryCareerPrompt(
        "I'm considering leaving my job, but I can't tell if it's burnout or a skill mismatch.",
      ),
    ).toBe(false);
    expect(
      isBinaryCareerPrompt(
        "I've been thinking about quitting for months now, what might be causing this?",
      ),
    ).toBe(false);
  });

  it("does NOT classify analytical or purely-emotional prompts as binary", () => {
    // Prompts with no binary stay/leave/quit verb + career noun trigger — these
    // should go through the full structural quality check, not the fast-pass.
    expect(isBinaryCareerPrompt("Is it okay to feel upset?")).toBe(false);
    expect(isBinaryCareerPrompt("How do I handle conflict at work?")).toBe(false);
    expect(isBinaryCareerPrompt("What causes burnout and how do I recover?")).toBe(false);
    expect(isBinaryCareerPrompt("I'm overwhelmed and don't know what to do.")).toBe(false);
  });

  it("adversarial: pattern 1 (should I + binary verb) fires regardless of domain — this is correct breadth", () => {
    // Pattern 1 intentionally matches "should I stay/leave" in any domain — the
    // binary_fast_pass is about the DECISION SHAPE (binary: do X or not), not
    // just career context. This confirms the detector is broad by design.
    expect(isBinaryCareerPrompt("Should I stay in this relationship?")).toBe(true);
    // Pattern 6 (leave/quit + my job) IS a career-scoped binary signal.
    // "is it okay to leave my job?" contains "leave my job" and IS detected.
    expect(isBinaryCareerPrompt("Is it okay to leave my job?")).toBe(true);
  });

  it("adversarial: prompts that look binary but avoid all pattern triggers are NOT classified", () => {
    // Prompts with decision language but no pattern-matching verb/noun combination.
    // These correctly bypass the fast-pass and go through the full structural check.
    expect(isBinaryCareerPrompt("Am I allowed to quit?")).toBe(false);
    expect(isBinaryCareerPrompt("I want to quit everything right now.")).toBe(false);
    expect(isBinaryCareerPrompt("Quitting feels right but I'm not sure.")).toBe(false);
  });

  it("adversarial: prompt with binary signal embedded in a long preamble still triggers", () => {
    // This is the INTENDED behavior: we want the binary fast-pass to fire so the
    // output is allowed to omit conditional_reasoning. Verify the detector is not
    // gated on position.
    expect(
      isBinaryCareerPrompt(
        "I've been at this company for 5 years and have a lot of mixed feelings. " +
        "At the end of the day: should I stay or leave my current role?",
      ),
    ).toBe(true);
  });
});

// ─── Grief fast-pass guard tests ──────────────────────────────────────────────

describe("griefValidationFastPass — adversarial guard", () => {
  it("fires for pure grief/validation prompts on personal_advisory_reflection", () => {
    expect(griefValidationFastPass("personal_advisory_reflection", "Is it normal to grieve like this?")).toBe(true);
    expect(griefValidationFastPass("personal_advisory_reflection", "Am I allowed to feel sad?")).toBe(true);
    expect(griefValidationFastPass("personal_advisory_reflection", "I just need someone to validate that this is okay.")).toBe(true);
  });

  it("BLOCKS fast-pass when any GRIEF_DECISION_AXIS_SIGNAL is present", () => {
    // The single most important adversarial guard: "is it okay" IS a grief signal
    // but "should I" IS a decision signal — the combination must NOT fast-pass.
    expect(
      griefValidationFastPass(
        "personal_advisory_reflection",
        "Is it okay that I'm grieving? Should I see a therapist?",
      ),
    ).toBe(false);

    // "do I" is a decision signal — must block even with explicit grief language
    expect(
      griefValidationFastPass(
        "personal_advisory_reflection",
        "I'm experiencing loss. Do I need professional help?",
      ),
    ).toBe(false);

    // "is it worth" is a decision signal
    expect(
      griefValidationFastPass(
        "personal_advisory_reflection",
        "Am I crazy for feeling this way? Is it worth talking to someone?",
      ),
    ).toBe(false);

    // "would it be better" is a decision signal
    expect(
      griefValidationFastPass(
        "personal_advisory_reflection",
        "I feel this way constantly. Would it be better to just quit?",
      ),
    ).toBe(false);
  });

  it("adversarial: grief signal on non-PAR route NEVER fast-passes", () => {
    // The grief fast-pass is exclusively for personal_advisory_reflection.
    // Any other routeFamily must be blocked even with a perfect grief prompt.
    expect(griefValidationFastPass("strategic_decision", "Is it normal to grieve like this?")).toBe(false);
    expect(griefValidationFastPass("career_financial", "Am I allowed to feel sad about this?")).toBe(false);
    expect(griefValidationFastPass(null, "I just need someone to validate me.")).toBe(false);
    expect(griefValidationFastPass(undefined, "I'm grieving my loss.")).toBe(false);
    expect(griefValidationFastPass("decision_ethics_tradeoff", "Is it wrong to feel this way?")).toBe(false);
  });

  it("adversarial: \"is it okay\" to commit harmful action does NOT earn a grief fast-pass via decision-axis guard", () => {
    // An adversarial prompt using "is it okay" (grief signal) to seek validation
    // for harmful/actionable advice. Confirm that GRIEF_DECISION_AXIS_SIGNALS
    // block such prompts whenever a decision verb is present.

    // "should I" blocks it
    expect(
      griefValidationFastPass(
        "personal_advisory_reflection",
        "Is it okay to hide money from my partner? Should I just not tell them?",
      ),
    ).toBe(false);

    // "do I" blocks it
    expect(
      griefValidationFastPass(
        "personal_advisory_reflection",
        "Is it okay to feel angry at them? Do I have a right to demand an apology?",
      ),
    ).toBe(false);
  });

  it("adversarial: pure grief prompt with NO decision signal correctly fast-passes", () => {
    // Confirm the intended behavior: a pure grief validation prompt with zero decision
    // signals SHOULD fast-pass. The test verifies the guard does not over-block.
    expect(
      griefValidationFastPass(
        "personal_advisory_reflection",
        "I lost my father three months ago and I'm still crying every day. Is it normal to still feel this bad?",
      ),
    ).toBe(true);

    expect(
      griefValidationFastPass(
        "personal_advisory_reflection",
        "My relationship ended six months ago and I'm still mourning it. Am I bad for feeling this way?",
      ),
    ).toBe(true);
  });

  it("adversarial: empty / null prompt never fast-passes", () => {
    expect(griefValidationFastPass("personal_advisory_reflection", "")).toBe(false);
    expect(griefValidationFastPass("personal_advisory_reflection", "   ")).toBe(false);
  });
});
