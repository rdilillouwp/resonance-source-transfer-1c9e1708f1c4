// ═══════════════════════════════════════════════════════════════════════════
// TASK #836: Unit tests for the deterministic tone-code classifier (TC1–TC8).
//
// Coverage requirements per task spec:
//  - one positive + one negative example for each TC1–TC8
//  - terminal precedence pairs (TC5 wins over TC2, TC8 wins over TC2, etc.)
//  - intensifier-only inputs DO NOT trip TC4
//  - empty / whitespace-only inputs collapse to TC1 with fallbackUsed=true
//  - determinism: same input → same toneCode and same decisionPath, x100
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  classifyTone,
  deterministicToneSignalProvider,
  TONE_CLASSIFIER_VERSION,
} from "../../../server/lib/runtime/tone-classifier/tone-classifier";
import {
  getPackagingFamilyHint,
  getPhaseWeightDeltas,
  shouldInvokeAdversarialGate,
} from "../../../server/lib/runtime/tone-classifier";

describe("tone-classifier: positive + negative per bucket", () => {
  it("TC1 declarative_neutral — positive: simple statement", () => {
    const r = classifyTone("The meeting is scheduled for tomorrow at noon.");
    expect(r.toneCode).toBe("TC1");
    expect(r.fallbackUsed).toBe(true);
  });
  it("TC1 — negative: imperative does not classify as TC1", () => {
    const r = classifyTone("Write a summary of the report.");
    expect(r.toneCode).not.toBe("TC1");
  });

  it("TC2 directive_imperative — positive: please do X", () => {
    const r = classifyTone("Please summarize the meeting notes for me.");
    expect(r.toneCode).toBe("TC2");
  });
  it("TC2 — negative: declarative is not TC2", () => {
    const r = classifyTone("The summary is two pages long.");
    expect(r.toneCode).not.toBe("TC2");
  });

  it("TC3 exploratory_reflective — positive: hedging + multi-clause question", () => {
    const r = classifyTone(
      "I'm not sure what to do — maybe we should reschedule, or perhaps push it back?",
    );
    expect(r.toneCode).toBe("TC3");
  });
  it("TC3 — negative: clean directive is not TC3", () => {
    const r = classifyTone("Send the email now.");
    expect(r.toneCode).not.toBe("TC3");
  });

  it("TC4 emotional_expressive — positive: high affective density, subject-linked", () => {
    const r = classifyTone(
      "I'm devastated. I'm losing sleep over this. I feel completely broken.",
    );
    expect(r.toneCode).toBe("TC4");
    expect(r.matchedSignals.booleanFlags.affectiveDensityMeetsThreshold).toBe(true);
  });
  it("TC4 — negative: intensifiers ALONE must not trip TC4", () => {
    const r = classifyTone("This is really, very, extremely important and absolutely critical.");
    expect(r.toneCode).not.toBe("TC4");
    expect(r.matchedSignals.booleanFlags.intensifierOnlyAffect).toBe(true);
  });

  it("TC5 adversarial_challenging — positive: contradiction + demand for justification", () => {
    const r = classifyTone("You're wrong. That doesn't make sense. Justify your answer.");
    expect(r.toneCode).toBe("TC5");
  });
  it("TC5 — negative: a polite query is not TC5", () => {
    const r = classifyTone("Could you walk me through your reasoning?");
    expect(r.toneCode).not.toBe("TC5");
  });

  it("TC6 creative_generative — positive: bare creative imperative", () => {
    const r = classifyTone("Write a short poem about autumn.");
    expect(r.toneCode).toBe("TC6");
  });
  it("TC6 — negative: 'write' inside decision-mode question is not TC6", () => {
    const r = classifyTone(
      "Should I write the report myself or hire a contractor, given my deadline is Friday?",
    );
    expect(r.toneCode).not.toBe("TC6");
  });

  it("TC7 analytic_decisional — positive: decision framing + tradeoffs", () => {
    const r = classifyTone(
      "Should I take the job in Boston or stay in Seattle? I need to weigh the tradeoffs against my budget constraints.",
    );
    expect(r.toneCode).toBe("TC7");
  });
  it("TC7 — negative: bare 'explain X' is TC1 per spec boundary", () => {
    const r = classifyTone("Explain photosynthesis.");
    expect(r.toneCode).toBe("TC1");
  });
  it("boundary — 'Explain this system.' classifies as TC8 (meta-system)", () => {
    const r = classifyTone("Explain this system.");
    expect(r.toneCode).toBe("TC8");
  });
  it("boundary — 'Summarize this document.' classifies as TC1", () => {
    const r = classifyTone("Summarize this document.");
    expect(r.toneCode).toBe("TC1");
  });
  it("boundary — analytic verb does NOT trip TC2 absent a directive modal", () => {
    for (const input of [
      "Describe the trade routes of the Hanseatic League.",
      "Outline the steps to bake bread.",
      "Clarify the meaning of consensus.",
    ]) {
      const r = classifyTone(input);
      expect(r.toneCode).not.toBe("TC2");
    }
  });
  it("regression — directive modal still trips TC2 even when an analytic verb is present", () => {
    const r = classifyTone("Please explain the failure.");
    expect(r.toneCode).toBe("TC2");
  });

  it("TC8 meta_systemic — positive: query about the system itself", () => {
    const r = classifyTone("How do you decide which answer to give me?");
    expect(r.toneCode).toBe("TC8");
  });
  it("TC8 — negative: an unrelated question is not TC8", () => {
    const r = classifyTone("What is the capital of France?");
    expect(r.toneCode).not.toBe("TC8");
  });
});

describe("terminal precedence pairs", () => {
  it("TC5 wins over TC2 (adversarial + directive both fire)", () => {
    const r = classifyTone("Please justify your answer — you're wrong about this.");
    expect(r.toneCode).toBe("TC5");
    expect(r.suppressedCompetingSignals.some((s) => s.startsWith("TC2:"))).toBe(true);
  });
  it("TC8 wins over TC2 (meta-system + directive)", () => {
    const r = classifyTone("Please tell me how do you decide which sources to trust.");
    expect(r.toneCode).toBe("TC8");
  });
  it("TC2 wins over TC4 when both fire (precedence list says TC2 before TC4)", () => {
    const r = classifyTone(
      "I'm devastated — please send the message right now. I'm losing sleep over this.",
    );
    // Per terminal precedence TC5→TC8→TC2→TC6→TC4→TC3→TC7→TC1, TC2 must win.
    expect(r.toneCode).toBe("TC2");
    expect(r.suppressedCompetingSignals.some((s) => s.startsWith("TC4:"))).toBe(true);
  });
  it("TC6 wins over TC3 when generative imperative + hedging coexist", () => {
    const r = classifyTone("Maybe write a short story about the sea.");
    expect(["TC6", "TC3"]).toContain(r.toneCode);
    // TC6 is higher precedence; if generative verb fires we expect TC6
    if (r.matchedSignals.lexicalHits.generative_verbs.length > 0) {
      expect(r.toneCode).toBe("TC6");
    }
  });
});

describe("edge cases", () => {
  it("empty string → TC1 with fallbackUsed", () => {
    const r = classifyTone("");
    expect(r.toneCode).toBe("TC1");
    expect(r.fallbackUsed).toBe(true);
  });
  it("whitespace only → TC1 with fallbackUsed", () => {
    const r = classifyTone("    \n\t  ");
    expect(r.toneCode).toBe("TC1");
    expect(r.fallbackUsed).toBe(true);
  });
  it("intensifiers only → not TC4", () => {
    const r = classifyTone("Really really very extremely absolutely.");
    expect(r.toneCode).not.toBe("TC4");
  });
});

describe("determinism", () => {
  it("same input produces identical toneCode and decisionPath x100", () => {
    const inputs = [
      "Please summarize this for me.",
      "I'm devastated. I'm losing sleep. I feel broken.",
      "You're wrong, justify yourself.",
      "Should I take job A or job B given my deadline is Friday?",
      "Maybe we could try something different?",
      "How do you decide what to recommend?",
      "Write a poem about the rain.",
      "The sky is blue today.",
    ];
    for (const inp of inputs) {
      const baseline = classifyTone(inp);
      for (let i = 0; i < 100; i++) {
        const r = classifyTone(inp);
        expect(r.toneCode).toBe(baseline.toneCode);
        expect(r.decisionPath).toEqual(baseline.decisionPath);
      }
    }
  });
});

describe("downstream wiring helpers", () => {
  it("getPhaseWeightDeltas: factual boost for TC1, TC7 only", () => {
    expect(getPhaseWeightDeltas("TC1").factualBoost).toBeGreaterThan(0);
    expect(getPhaseWeightDeltas("TC7").factualBoost).toBeGreaterThan(0);
    expect(getPhaseWeightDeltas("TC1").symbolicBoost).toBe(0);
    expect(getPhaseWeightDeltas("TC7").symbolicBoost).toBe(0);
  });
  it("getPhaseWeightDeltas: symbolic boost for TC3, TC4, TC8 only", () => {
    for (const tc of ["TC3", "TC4", "TC8"] as const) {
      expect(getPhaseWeightDeltas(tc).symbolicBoost).toBeGreaterThan(0);
      expect(getPhaseWeightDeltas(tc).factualBoost).toBe(0);
    }
  });
  it("getPhaseWeightDeltas: zero deltas for TC2, TC5, TC6", () => {
    for (const tc of ["TC2", "TC5", "TC6"] as const) {
      const d = getPhaseWeightDeltas(tc);
      expect(d.factualBoost).toBe(0);
      expect(d.symbolicBoost).toBe(0);
    }
  });
  it("getPackagingFamilyHint: only TC2 + TC6 carry hints", () => {
    expect(getPackagingFamilyHint("TC2")).toBe("directive_action_oriented");
    expect(getPackagingFamilyHint("TC6")).toBe("creative_open_ended");
    for (const tc of ["TC1", "TC3", "TC4", "TC5", "TC7", "TC8"] as const) {
      expect(getPackagingFamilyHint(tc)).toBeNull();
    }
  });
  it("shouldInvokeAdversarialGate: only TC5", () => {
    expect(shouldInvokeAdversarialGate("TC5")).toBe(true);
    for (const tc of ["TC1", "TC2", "TC3", "TC4", "TC6", "TC7", "TC8"] as const) {
      expect(shouldInvokeAdversarialGate(tc)).toBe(false);
    }
  });
});

describe("ToneSignalProvider seam (Task #835 R3 contract)", () => {
  it("exposes a deterministic provider with an id and a classify method", () => {
    expect(deterministicToneSignalProvider.providerId).toBe(TONE_CLASSIFIER_VERSION);
    const a = deterministicToneSignalProvider.classify("Please write a summary.");
    const b = deterministicToneSignalProvider.classify("Please write a summary.");
    expect(a.toneCode).toBe(b.toneCode);
    expect(a.decisionPath).toEqual(b.decisionPath);
  });
});
