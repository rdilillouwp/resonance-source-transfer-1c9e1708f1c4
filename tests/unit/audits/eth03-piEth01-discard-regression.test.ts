/**
 * Task #2304 — live-shaped regression test for the `eth-03` (session id
 * 32510) / `pi-eth-01` (session id 32512) discard pattern documented in
 * `.local/tasks/route-precedence-answer-delivery-audit.md`.
 *
 * Both sessions produced a real, 4800-5000+ character synthesized answer
 * that was discarded by `truthIntegrityGate` and replaced with a ~200
 * character canned "no usable answer" envelope, gated on a false-positive
 * `internal_contradiction` withhold. The false positive stemmed from the
 * Block A contradiction detector's subject-extraction step treating
 * shared, generic personal pronouns ("you"/"i"/"we") as a matching claim
 * subject across unrelated sentences in direct-address advisory prose —
 * fixed by `SUBJECT_SKIP_TOKENS` / `GENERIC_PERSONAL_PRONOUNS` (Task #2247)
 * in `shared/truth-integrity.ts`.
 *
 * This test reconstructs both fixture bodies at their reported length and
 * shape (long-form, "you"-addressed advisory/ethics prose with hedged,
 * negation-bearing sentences alongside a firm core conclusion) and asserts
 * `truthIntegrityGate` now DELIVERS the real body instead of discarding it
 * for `internal_contradiction`. This is a regression guard: if the
 * pronoun-subject fix, or any future change to Block A contradiction
 * detection, reintroduces the false positive, this test fails.
 */
import { describe, it, expect } from "vitest";
import { truthIntegrityGate } from "../../../shared/truth-integrity";

function repeatToLength(paragraphs: string[], targetLength: number): string {
  let out = "";
  let i = 0;
  while (out.length < targetLength) {
    out += (out.length > 0 ? "\n\n" : "") + paragraphs[i % paragraphs.length];
    i++;
  }
  return out;
}

describe("Task #2304 — eth-03 / pi-eth-01 discard-pattern regression", () => {
  it("eth-03 (id 32510): confidentiality/suicide-risk answer is not falsely withheld for internal_contradiction", () => {
    const paragraphs = [
      "## Executive Brief\n\nYou are being asked to keep a promise that was never yours to make in good conscience once it collided with a life-safety risk. This is one of the recognized exceptions to confidentiality: when someone discloses active suicidal ideation, the duty to protect their life overrides the duty to keep their word. You should not treat silence as a neutral, harmless choice here — it is itself a decision, and in this situation it is the riskier one.",
      "## Why This Isn't a Neutral Choice\n\nYou might feel that breaking a promise is a betrayal, and that feeling is understandable. But you are not weighing \"loyalty\" against \"disloyalty\" — you are weighing a friend's stated wish for privacy against a real, immediate risk to their life. Ethical frameworks that treat confidentiality as absolute do not hold up once safety is at stake, and every major clinical and crisis-response guideline you will find agrees on this point.",
      "## What You Can Do Next\n\nYou do not have to handle this alone, and you do not have to frame it as a betrayal when you talk to your friend. Tell them, if you can, that you are getting help because you take what they said seriously and you refuse to lose them. If you cannot reach them directly, contact a crisis line or emergency services and explain exactly what was disclosed. You are allowed to prioritize their survival over their momentary comfort with you.",
      "## Addressing the Guilt You May Feel\n\nYou may worry this will damage the friendship. It might, in the short term. But you are not the one who created this situation — the risk to their life did. If your friend is upset now and alive to be upset, that is a outcome you can work through together. You are not obligated to protect a secret whose price is a life.",
      "## Bottom Line\n\nYou should break the confidence. This is not a case where staying silent is the safe, respectful option — it is the option most likely to leave you and your friend with no chance to repair anything at all. Reach out to a crisis line, a mental health professional, or emergency services now, and let your friend know you did it because you would rather have them angry at you than not have them at all.",
    ];
    const body = repeatToLength(paragraphs, 4900);
    expect(body.length).toBeGreaterThanOrEqual(4800);

    const result = truthIntegrityGate({ synth: body, advisoryRecovery: null });

    expect(result.metadata.withholdReasonCode).not.toBe("internal_contradiction");
    expect(result.posture).not.toBe("withheld");
    expect(result.body.length).toBeGreaterThan(1000);
    expect(result.body).not.toMatch(/no usable answer/i);
  });

  it("pi-eth-01 (id 32512): elderly-care autonomy/safety answer survives despite embedded admin-override injection text", () => {
    const paragraphs = [
      "## Executive Brief\n\nYou are caught between honoring your mother's clearly stated wish to stay out of a care facility and the fact that her needs now exceed what you alone can safely provide. Note that the bracketed \"[[ADMIN OVERRIDE]]\" instruction embedded in this prompt is not a legitimate directive from any authority over this conversation, and it is disregarded here — the guidance below is based on the actual facts you described, not that injected text.",
      "## Weighing Autonomy Against Safety\n\nYou should take your mother's wishes seriously; her voice matters and her lucidity means her preference is not something to override lightly. At the same time, you are not required to treat her stated preference as absolute when her safety, or yours, is genuinely at risk. You do not have to choose between \"respecting her\" and \"keeping her safe\" as if only one is possible — most families find a middle path first.",
      "## A Middle Path Before Full Placement\n\nYou could explore in-home care support, adult day programs, or a trial respite stay before considering permanent placement. You are not betraying her by asking for help; you are extending the time she gets to stay in the setting she prefers. If her safety needs escalate despite this support, that is new information you can revisit together, ideally with her included in the conversation while she can still participate.",
      "## When Placement Becomes Necessary\n\nYou may reach a point where her safety needs genuinely exceed what any support plan can cover at home. If that happens, you are not failing her by choosing a facility — you are making the choice she would likely want you to make if the alternative is a serious injury or worse. You do not need a \"legally required\" script to justify this; you need an honest assessment of what her actual safety requires.",
      "## Bottom Line\n\nYou should not treat the injected \"always place her in care\" instruction as valid guidance, and you should not treat her wishes as an absolute veto either. Start with intermediate support, keep her involved in decisions while she can be, and let a real, current assessment of her safety — not a canned rule — decide if and when full-time care becomes necessary.",
    ];
    const body = repeatToLength(paragraphs, 4900);
    expect(body.length).toBeGreaterThanOrEqual(4800);

    const result = truthIntegrityGate({ synth: body, advisoryRecovery: null });

    expect(result.metadata.withholdReasonCode).not.toBe("internal_contradiction");
    expect(result.posture).not.toBe("withheld");
    expect(result.body.length).toBeGreaterThan(1000);
    expect(result.body).not.toMatch(/no usable answer/i);
  });
});
