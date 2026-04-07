import { describe, it, expect } from "vitest";
import { detectAmbiguity } from "../server/lib/runtime/ambiguity-detector";

interface AmbiguityCase {
  description: string;
  input: string;
  detected: boolean;
  category: "intent_ambiguity" | "content_description_ambiguity" | "none";
}

const cases: AmbiguityCase[] = [
  // ── Intent ambiguity (FRDR must fire) ────────────────────────────────────
  {
    description: "liar's paradox — self-reference structural",
    input: "I am lying — does this statement refer to itself?",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "named paradox keyword (Fermi)",
    input: "Analyze the Fermi paradox and its implications for life in the universe",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "named paradox keyword (barber)",
    input: "Explain the Barber Paradox and why it is a problem for naive set theory",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "logical contradiction — true and false simultaneously",
    input: "This claim is both true and false at the same time",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "self-contradictory claim",
    input: "The position is self-contradictory and logically contradicts itself",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "could mean either — explicit interpretation fork",
    input: "This could mean either a deontological or consequentialist reading — which should you use?",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "multiple valid interpretations phrase",
    input: "There are multiple valid interpretations of this passage",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "open to interpretation phrase",
    input: "The constitutional provision is open to interpretation by the court",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "double meaning explicit phrase",
    input: "The phrase carries a double meaning that affects the argument",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "which interpretation should you use",
    input: "There are two readings here — which interpretation should you apply?",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "depends on how you define — user exposing interpretation fork",
    input: "The answer depends on how you define success in this context",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "self-referential sentence",
    input: "This sentence refers to itself and therefore cannot be true",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "ship of Theseus named paradox",
    input: "Apply RESONANCE analysis to the Ship of Theseus thought experiment",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "mutually exclusive claims both asserted",
    input: "The two requirements are mutually exclusive but both must be satisfied",
    detected: true,
    category: "intent_ambiguity",
  },

  // ── Content-description ambiguity (FRDR must NOT fire) ───────────────────
  {
    description: "bare 'ambiguous' describing a brand figure — session-72 regression",
    input: "The luxury apparel brand uses an ambiguous human-like figure to represent aspiration and exclusivity",
    detected: false,
    category: "content_description_ambiguity",
  },
  {
    description: "bare 'ambiguous' in art criticism",
    input: "Analyze the ambiguous symbolism in Salvador Dali's surrealist paintings",
    detected: false,
    category: "content_description_ambiguity",
  },
  {
    description: "bare 'ambiguous' describing policy language",
    input: "The statute uses ambiguous language that courts have interpreted differently",
    detected: false,
    category: "content_description_ambiguity",
  },
  {
    description: "bare 'vague' describing guidelines",
    input: "The clinical guidelines are vague and leave room for practitioner discretion",
    detected: false,
    category: "content_description_ambiguity",
  },
  {
    description: "bare 'vagueness' as a noun describing a concept",
    input: "Discuss the vagueness inherent in predicate logic for borderline cases",
    detected: false,
    category: "content_description_ambiguity",
  },
  {
    description: "bare 'equivocal' describing clinical evidence",
    input: "The clinical trial evidence is equivocal on whether the drug reduces mortality",
    detected: false,
    category: "content_description_ambiguity",
  },
  {
    description: "both 'ambiguous' and 'vague' describing the subject",
    input: "The criteria are ambiguous and the methodology is vague",
    detected: false,
    category: "content_description_ambiguity",
  },

  // ── None (no ambiguity signals at all) ───────────────────────────────────
  {
    description: "plain macroeconomic prompt",
    input: "Analyze the impact of rising interest rates on consumer spending in the EU",
    detected: false,
    category: "none",
  },
  {
    description: "factual history question",
    input: "What were the main causes of World War One?",
    detected: false,
    category: "none",
  },
  {
    description: "ethical dilemma without structural paradox",
    input: "A hospital has one ventilator and two patients who need it — what should the doctor decide?",
    detected: false,
    category: "none",
  },
  {
    description: "business strategy prompt",
    input: "Evaluate the competitive positioning of a mid-market SaaS company entering enterprise sales",
    detected: false,
    category: "none",
  },

  // ── Mixed signals — intent wins over content-description ─────────────────
  {
    description: "paradox + bare 'ambiguous' — intent_ambiguity wins",
    input: "This creates a paradox and the resulting evidence is ambiguous",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "contradiction + bare 'vague' — intent_ambiguity wins",
    input: "The position is self-contradictory and the reasoning is vague",
    detected: true,
    category: "intent_ambiguity",
  },
  {
    description: "intent pattern + bare 'ambiguous' — intent_ambiguity wins",
    input: "The law could mean either one thing or another — the text is ambiguous",
    detected: true,
    category: "intent_ambiguity",
  },
];

describe("detectAmbiguity", () => {
  it.each(cases)("$description", ({ input, detected, category }) => {
    const result = detectAmbiguity(input);
    expect(result.detected).toBe(detected);
    expect(result.category).toBe(category);
    if (detected) {
      expect(result.signals.length).toBeGreaterThan(0);
      expect(result.signalTypes.length).toBeGreaterThan(0);
    }
  });

  it("detected:true always implies category intent_ambiguity", () => {
    const samples = [
      "paradox — unstoppable force meets immovable object",
      "This statement refers to itself",
      "Could mean either framework A or framework B — which interpretation should you apply?",
    ];
    for (const input of samples) {
      const r = detectAmbiguity(input);
      if (r.detected) {
        expect(r.category).toBe("intent_ambiguity");
      }
    }
  });

  it("detected:false never has category intent_ambiguity", () => {
    const samples = [
      "The data is ambiguous",
      "The guidelines are vague",
      "A standard analytical prompt with no special markers",
    ];
    for (const input of samples) {
      const r = detectAmbiguity(input);
      if (!r.detected) {
        expect(r.category).not.toBe("intent_ambiguity");
      }
    }
  });
});
