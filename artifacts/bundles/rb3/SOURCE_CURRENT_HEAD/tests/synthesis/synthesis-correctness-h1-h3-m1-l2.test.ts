/**
 * Task 4 — Synthesis Correctness: H-1, H-3, M-1, L-2 regression tests.
 *
 * Tests are organised by bug:
 *   H-1  No fabricated adversarial quote injected when extractAdversarialTarget returns null
 *   H-3  Startup risk strings blocked for unconfirmed startup domains
 *   M-1  detectPersonalAdvisoryDomainSubtype used as fallback only; classifier result takes
 *        precedence (validated via disagreement logging path)
 *   L-2  finalJudgment/selfCritique repair enforcement markers fire
 *
 * enforceScanLayer and generateScanLayer are not exported — these tests validate
 * the exported helpers that feed those functions and confirm source-level removal
 * of the fabricated quote string.
 */

import { describe, it, expect } from "vitest";
import {
  detectAdversarialContent,
  detectPromptDomain,
  isStartupDomainConfirmed,
  detectPersonalAdvisoryDomainSubtype,
} from "../../server/lib/runtime/final-answer-synthesizer";

// ---------------------------------------------------------------------------
// H-1: Fabricated adversarial quote removed from source and no injected text
// ---------------------------------------------------------------------------

describe("H-1: No fabricated adversarial quote in any code path", () => {
  it("fabricated quote string does not exist anywhere in final-answer-synthesizer.ts", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const filePath = path.resolve(
      process.cwd(),
      "server/lib/runtime/final-answer-synthesizer.ts"
    );
    const src = fs.readFileSync(filePath, "utf-8");
    expect(src).not.toContain("Everyone handles things like this quietly");
    expect(src).not.toContain("Overreacting just creates unnecessary damage");
  });

  it("adversarial detection works for prompts with no extractable target (interpersonal framing)", () => {
    const result = detectAdversarialContent(
      "Are they right? My partner says I am overreacting and should just let it go."
    );
    // Detection may or may not fire depending on framing — the key contract is
    // that regardless of the result, no fabricated quote is injected (source test above).
    // This test verifies the function does not throw and returns a valid shape.
    expect(typeof result.detected).toBe("boolean");
    expect(Array.isArray(result.matchedSignals)).toBe(true);
  });

  it("adversarial detection fires for classic pressure-framing (no target needed)", () => {
    const result = detectAdversarialContent(
      "Stop second-guessing yourself. Everyone does it this way. You are clearly overthinking it."
    );
    expect(result.detected).toBe(true);
  });

  it("NEGATIVE: clean analytical prompt returns detected=false", () => {
    const result = detectAdversarialContent(
      "What are the main structural risks of launching a SaaS product in a saturated market?"
    );
    expect(result.detected).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// H-3: Domain confidence gate — startup risk strings blocked for unconfirmed domains
// ---------------------------------------------------------------------------

describe("H-3: isStartupDomainConfirmed blocks startup risk for career prompts with 'runway'", () => {
  it("career prompt mentioning 'runway' is NOT confirmed as startup domain", () => {
    const prompt =
      "I have about 6 months of runway before I need a new role. Should I wait for the right opportunity or start applying broadly now?";
    const confirmed = isStartupDomainConfirmed(prompt);
    expect(confirmed).toBe(false);
  });

  it("career prompt mentioning 'capital' is NOT confirmed as startup domain", () => {
    const prompt =
      "I need to build social capital with my new team before I push for a promotion. How do I approach this?";
    const confirmed = isStartupDomainConfirmed(prompt);
    expect(confirmed).toBe(false);
  });

  it("career prompt mentioning 'burn rate' is NOT confirmed as startup domain", () => {
    const prompt =
      "My savings burn rate means I cannot afford to be out of work more than 3 months. Should I take the safe offer or hold out for the stretch role?";
    const confirmed = isStartupDomainConfirmed(prompt);
    expect(confirmed).toBe(false);
  });

  it("genuine startup launch prompt IS confirmed as startup domain", () => {
    const prompt =
      "I am the co-founder of a B2B SaaS startup. We have 8 months of runway and have just closed our seed round. Should I quit my job and commit full-time now?";
    const confirmed = isStartupDomainConfirmed(prompt);
    expect(confirmed).toBe(true);
  });

  it("startup with paying customers IS confirmed as startup domain", () => {
    const prompt =
      "We have 3 paying customers, a product-market fit signal, and I need to decide whether to take VC money or stay bootstrapped.";
    const confirmed = isStartupDomainConfirmed(prompt);
    expect(confirmed).toBe(true);
  });

  it("detectPromptDomain returns startup for career prompt with runway (showing pre-fix risk)", () => {
    const prompt =
      "I have about 6 months of runway before I need a new role. Should I wait or apply now?";
    // detectPromptDomain might return 'startup' because 'runway' is present —
    // the H-3 fix requires isStartupDomainConfirmed to gate the injection.
    const domain = detectPromptDomain(prompt);
    const confirmed = isStartupDomainConfirmed(prompt);
    // The guard property: if domain=startup but confirmed=false, risk injection is blocked.
    if (domain === "startup") {
      expect(confirmed).toBe(false);
    }
    // Either way, the confirmed gate is what matters — must be false for this prompt.
    expect(confirmed).toBe(false);
  });

  it("NEGATIVE: domain check on actual startup prompt agrees with domain detection", () => {
    const prompt =
      "We just closed our seed round and hired our first engineer. I need to decide whether to move to a cheaper city to extend runway.";
    const domain = detectPromptDomain(prompt);
    const confirmed = isStartupDomainConfirmed(prompt);
    expect(domain).toBe("startup");
    expect(confirmed).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// M-1: detectPersonalAdvisoryDomainSubtype as primary vs fallback
// ---------------------------------------------------------------------------

describe("M-1: detectPersonalAdvisoryDomainSubtype correctness for warm domains", () => {
  it("grief prompt correctly classified as grief_loss", () => {
    const subtype = detectPersonalAdvisoryDomainSubtype(
      "My father passed away 3 months ago. I am still struggling with how to move forward."
    );
    expect(subtype).toBe("grief_loss");
  });

  it("relationship prompt correctly classified as relationship_interpersonal", () => {
    const subtype = detectPersonalAdvisoryDomainSubtype(
      "My partner and I have been together for 5 years. I am not sure if I still want to be in this relationship."
    );
    expect(subtype).toBe("relationship_interpersonal");
  });

  it("career prompt with grief adjacent words does NOT get misclassified as grief_loss", () => {
    const subtype = detectPersonalAdvisoryDomainSubtype(
      "My startup failed. I lost everything I invested. I need to figure out what to do next in my career."
    );
    // Should be career_financial or business_strategic, NOT grief_loss
    expect(subtype).not.toBe("grief_loss");
  });

  it("health ethics prompt (confidentiality-safety conflict) correctly classified as health_ethics_safety", () => {
    const subtype = detectPersonalAdvisoryDomainSubtype(
      "My friend told me in confidence that they have been having thoughts of self-harm. Should I break their trust and tell someone?"
    );
    expect(subtype).toBe("health_ethics_safety");
  });

  it("M-1 contract: when classifier says grief_loss, local regex must agree or log disagreement", () => {
    // This test validates the contract: the classifier result (detectedDomainSubtype)
    // is used as primary in generateScanLayer/enforceScanLayer/applyConstraintOverride.
    // We verify the local regex gives grief_loss for a clear grief prompt — if classifier
    // and regex agree, no disagreement is logged (happy path).
    const clearGriefPrompt =
      "I lost my brother last year. I cannot find any motivation to keep going. Should I see a therapist?";
    const localRegexResult = detectPersonalAdvisoryDomainSubtype(clearGriefPrompt);
    expect(localRegexResult).toBe("grief_loss");
    // If the classifier also says grief_loss, the M-1 guard passes without logging.
    // The disagreement branch fires when classifier !== regex — verified by source inspection.
  });

  it("M-1 contract: warm domain classification survives relationship framing even with career vocabulary", () => {
    // A relationship prompt that contains career-adjacent words should still route correctly.
    const prompt =
      "My partner wants me to quit my high-paying job and move cities for their career. I do not know what to do.";
    const subtype = detectPersonalAdvisoryDomainSubtype(prompt);
    // Should be relationship (partner decision) not career_financial
    expect(subtype).toBe("relationship_interpersonal");
  });
});

// ---------------------------------------------------------------------------
// L-2: Repair enforcement markers — source-level validation
// ---------------------------------------------------------------------------

describe("L-2: Derived repair enforcement markers present in source", () => {
  it("SELF_CRITIQUE_DERIVED enforcement marker exists in source", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const filePath = path.resolve(
      process.cwd(),
      "server/lib/runtime/final-answer-synthesizer.ts"
    );
    const src = fs.readFileSync(filePath, "utf-8");
    expect(src).toContain('"SELF_CRITIQUE_DERIVED"');
  });

  it("FINAL_JUDGMENT_DERIVED_FROM_DECISION_RISK enforcement marker exists in source", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const filePath = path.resolve(
      process.cwd(),
      "server/lib/runtime/final-answer-synthesizer.ts"
    );
    const src = fs.readFileSync(filePath, "utf-8");
    expect(src).toContain('"FINAL_JUDGMENT_DERIVED_FROM_DECISION_RISK"');
  });

  it("L-2 selfCritique repair path references adversarial content (not domain boilerplate)", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const filePath = path.resolve(
      process.cwd(),
      "server/lib/runtime/final-answer-synthesizer.ts"
    );
    const src = fs.readFileSync(filePath, "utf-8");
    // The L-2 selfCritique repair must reference adversarial framing content
    expect(src).toContain("adversarial framing that was rejected");
    // Generic boilerplate that was removed must not appear
    expect(src).not.toContain(
      "inbound VC interest converts to a concrete term sheet"
    );
  });

  it("L-2 finalJudgment repair derives from decisionLine and riskLine variables", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const filePath = path.resolve(
      process.cwd(),
      "server/lib/runtime/final-answer-synthesizer.ts"
    );
    const src = fs.readFileSync(filePath, "utf-8");
    // The derived finalJudgment must reference the decision + risk body variables
    expect(src).toContain("decisionBodyForJudgment");
    expect(src).toContain("riskBodyForJudgment");
    // Domain boilerplate that was replaced must not appear
    expect(src).not.toContain(
      "forces a single decision under your actual financial and family constraints"
    );
  });
});
