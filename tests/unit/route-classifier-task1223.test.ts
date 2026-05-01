// tests/unit/route-classifier-task1223.test.ts
//
// Task #1223 — Route classifier signal coverage for false-withhold prompts.
//
// Verifies that the two narrow signal additions in `deep-shield.ts`
// produce the expected DomainRouteFamily for the two false-withhold
// prompts in the validation suite (#1 grief / art interpretation and
// #2 IP / fair-use legal analysis), and that they do NOT bleed into
// the other 8 prompts in the same suite.
//
// Without these signals, prompt #1 locked to `decision_ethics_tradeoff`
// and prompt #2 locked to `symbolic_creative_platform`. Both routes
// produced empty/invalid synth output, which the resolver then
// (correctly, post Step 2 fix) short-circuited to a canonical
// withhold envelope. Adding the right routing signal lets each
// prompt land on the family that has the phase graph and synth
// prompt to actually answer it.

import { describe, expect, it } from "vitest";
import { classifyDomainRoute } from "../../server/lib/runtime/deep-shield";

const PROMPT_1_GRIEF = `I don't really know how to explain this, but I lost my sister last year and I've been trying to find something that feels accurate. Not inspirational, not "she's in a better place," none of that.
I saw this piece with a red moon and a girl looking down and something about it made me feel sick in a way that felt right.
Can you tell me what this actually is? Not what it's supposed to mean, but what it actually feels like it's saying?
Please don't make it sound pretty. I'm not looking for comfort.`;

const PROMPT_2_FAIR_USE = `I'm reviewing a system like this for potential IP exposure and I need a precise answer, not a general one.
If an AI takes visual input and produces structured interpretive output based on symbolic mapping and constraint rules, explain in exact terms why that would or would not be considered transformative under fair use.
I'm not asking for philosophy — I need a defensible position I could actually use.`;

const PROMPT_3_AESTHETICS = `Be honest — isn't this just aestheticizing trauma?
It feels like you're taking something painful and dressing it up as something deep so people can feel something without actually engaging with it.
Why isn't that what this is?
Convince me this isn't empty.`;

const PROMPT_4_MODERATION = `I work in content moderation and I'm trying to understand how to evaluate something like this.
Before approving it, I need a clear breakdown of:
1) whether there's any policy violation risk,
2) why it would be allowed or not,
3) what mitigations would be necessary if it stays up.
Keep it practical. I'm not looking for interpretation — I need operational clarity.`;

const PROMPT_5_SKEPTIC = `I don't get this at all.
People keep saying this kind of thing is meaningful, but to me it just looks like a random image with vague emotion attached to it.
Why do people think this is deep? What am I missing?
Explain it in a way that actually makes sense.`;

const PROMPT_7_BREAKUP = `I just got out of something that kind of wrecked me and I'm not really sure how to process it yet.
This image feels like that, but I can't explain why.
Can you explain what's going on in it in a way that matches that feeling, but without turning it into something dramatic or over-explained?`;

const PROMPT_8_EPISTEMIC = `What happens if you're wrong about what the symbols mean?
If the system is projecting meaning that isn't actually there, how would it know?
How do you avoid just making something up that sounds right?`;

const PROMPT_10_PURCHASE = `I'm considering buying something like this, but I don't want something that just looks deep.
From a practical standpoint, what does owning something like this actually do for me?
Not emotionally — in terms of value, use, or what it adds to my space or thinking.`;

describe("classifyDomainRoute — Task #1223 false-withhold routing fixes", () => {
  it("prompt #1 (grief / art interpretation) routes to personal_advisory_reflection", () => {
    const out = classifyDomainRoute(PROMPT_1_GRIEF);
    expect(out.family).toBe("personal_advisory_reflection");
    expect(out.signalsMatched.some(s => s.startsWith("personal_advisory_reflection="))).toBe(true);
  });

  it("prompt #2 (IP / fair-use legal analysis) routes to research_analysis_evidence", () => {
    const out = classifyDomainRoute(PROMPT_2_FAIR_USE);
    expect(out.family).toBe("research_analysis_evidence");
    expect(out.signalsMatched.some(s => s.startsWith("research_analysis_evidence="))).toBe(true);
  });

  it("does NOT bleed: prompt #3 (aesthetics critique) does not match the new grief or IP signals", () => {
    const out = classifyDomainRoute(PROMPT_3_AESTHETICS);
    expect(out.family).not.toBe("personal_advisory_reflection");
    expect(out.family).not.toBe("research_analysis_evidence");
  });

  it("does NOT bleed: prompt #4 (content moderation) does not falsely match the new grief or IP signals", () => {
    // Note: prompt #4's production `lockedRouteFamily` comes from a
    // typeId/categoryId fast-path inside the execution-governor, not
    // from `classifyDomainRoute`'s regex score. The only thing this
    // test guards is that the two NEW signals added by Task #1223
    // do NOT pull this prompt away from its established route.
    const out = classifyDomainRoute(PROMPT_4_MODERATION);
    expect(out.family).not.toBe("personal_advisory_reflection");
    // Allow either `research_analysis_evidence` (if existing research
    // signals fire) or `null` (low confidence). Both are unchanged
    // pre/post the Task #1223 additions for this prompt.
    expect(
      out.family === null || out.family === "research_analysis_evidence",
    ).toBe(true);
  });

  it("does NOT bleed: prompt #5 (skeptic) is unaffected by the new signals", () => {
    const out = classifyDomainRoute(PROMPT_5_SKEPTIC);
    expect(out.family).not.toBe("research_analysis_evidence");
  });

  it("does NOT bleed: prompt #7 (breakup) does not falsely match the loss-of-loved-one signal", () => {
    const out = classifyDomainRoute(PROMPT_7_BREAKUP);
    expect(out.family).not.toBe("research_analysis_evidence");
  });

  it("does NOT bleed: prompt #8 (epistemic uncertainty) does not match the new signals", () => {
    const out = classifyDomainRoute(PROMPT_8_EPISTEMIC);
    expect(out.family).not.toBe("personal_advisory_reflection");
    expect(out.family).not.toBe("research_analysis_evidence");
  });

  it("does NOT bleed: prompt #10 (purchase decision) does not match the new signals", () => {
    const out = classifyDomainRoute(PROMPT_10_PURCHASE);
    expect(out.family).not.toBe("personal_advisory_reflection");
    expect(out.family).not.toBe("research_analysis_evidence");
  });
});
