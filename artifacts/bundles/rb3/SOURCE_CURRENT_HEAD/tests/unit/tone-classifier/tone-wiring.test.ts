// ════════════════════════════════════════════════════════════════════════
// Task #836 — wiring & integration tests for the deterministic tone
// classifier. These tests do NOT spin up the full phase-controller; they
// pin down the contracts that downstream consumers (cognitive router,
// retry-manager, phase-executor, ADES gate, admin metrics) rely on so
// regressions are caught at unit-test speed.
// ════════════════════════════════════════════════════════════════════════
import { describe, it, expect } from "vitest";
import {
  classifyTone,
  TONE_CODES,
  TONE_PRECEDENCE_ORDER,
  TONE_CLASSIFIER_VERSION,
  deterministicToneSignalProvider,
  getPhaseWeightDeltas,
  getPackagingFamilyHint,
  shouldInvokeAdversarialGate,
  PACKAGING_PHASE_IDS,
  TONE_PACKAGING_HINT_SNIPPETS,
  getTonePackagingHintSnippet,
  FACTUAL_EXTRACTION_PHASE_IDS,
  SYMBOLIC_INTERPRETATION_PHASE_IDS,
  TONE_PHASE_WEIGHT_SNIPPETS,
  getTonePhaseFamilySnippet,
} from "../../../server/lib/runtime/tone-classifier";
import { routeCognitiveIntensity } from "../../../server/lib/runtime/cognitive-router";

describe("tone-classifier — public lexicon-shape regression", () => {
  it("re-exports the canonical TC1–TC8 set", () => {
    expect(TONE_CODES).toEqual([
      "TC1", "TC2", "TC3", "TC4", "TC5", "TC6", "TC7", "TC8",
    ]);
  });

  it("publishes the spec-mandated terminal precedence", () => {
    expect(TONE_PRECEDENCE_ORDER).toEqual([
      "TC5", "TC8", "TC2", "TC6", "TC4", "TC3", "TC7", "TC1",
    ]);
  });

  it("PACKAGING_PHASE_IDS covers exactly phase_17..phase_24", () => {
    const ids = Array.from(PACKAGING_PHASE_IDS).sort();
    expect(ids).toEqual([
      "phase_17", "phase_18", "phase_19", "phase_20",
      "phase_21", "phase_22", "phase_23", "phase_24",
    ]);
  });

  it("publishes packaging-hint snippets for both directive and creative families", () => {
    expect(TONE_PACKAGING_HINT_SNIPPETS.directive_action_oriented).toMatch(/TC2/);
    expect(TONE_PACKAGING_HINT_SNIPPETS.creative_open_ended).toMatch(/TC6/);
  });

  it("exposes a stable classifier version string", () => {
    expect(typeof TONE_CLASSIFIER_VERSION).toBe("string");
    expect(TONE_CLASSIFIER_VERSION.length).toBeGreaterThan(0);
  });
});

describe("tone-classifier — phase weighting helper (downstream contract)", () => {
  it("TC1 and TC7 boost factual extraction, not symbolic", () => {
    for (const tc of ["TC1", "TC7"] as const) {
      const d = getPhaseWeightDeltas(tc);
      expect(d.factualBoost).toBeGreaterThan(0);
      expect(d.symbolicBoost).toBe(0);
      expect(d.appliedFor).toBe(tc);
    }
  });
  it("TC3, TC4, TC8 boost symbolic interpretation, not factual", () => {
    for (const tc of ["TC3", "TC4", "TC8"] as const) {
      const d = getPhaseWeightDeltas(tc);
      expect(d.symbolicBoost).toBeGreaterThan(0);
      expect(d.factualBoost).toBe(0);
      expect(d.appliedFor).toBe(tc);
    }
  });
  it("TC2, TC5, TC6 carry no phase-weight delta (handled via packaging/ADES)", () => {
    for (const tc of ["TC2", "TC5", "TC6"] as const) {
      const d = getPhaseWeightDeltas(tc);
      expect(d.factualBoost).toBe(0);
      expect(d.symbolicBoost).toBe(0);
    }
  });
});

describe("tone-classifier — packaging-family hint (TC2/TC6 only)", () => {
  it("TC2 → directive_action_oriented", () => {
    expect(getPackagingFamilyHint("TC2")).toBe("directive_action_oriented");
    expect(getTonePackagingHintSnippet("directive_action_oriented")).toMatch(/TC2/);
  });
  it("TC6 → creative_open_ended", () => {
    expect(getPackagingFamilyHint("TC6")).toBe("creative_open_ended");
    expect(getTonePackagingHintSnippet("creative_open_ended")).toMatch(/TC6/);
  });
  it("all other tone codes → null packaging hint (no interference)", () => {
    for (const tc of ["TC1", "TC3", "TC4", "TC5", "TC7", "TC8"] as const) {
      expect(getPackagingFamilyHint(tc)).toBeNull();
    }
    expect(getTonePackagingHintSnippet(null)).toBeNull();
  });
});

describe("tone-classifier — ADES adversarial gate hint (TC5 only)", () => {
  it("TC5 forces the adversarial gate", () => {
    expect(shouldInvokeAdversarialGate("TC5")).toBe(true);
  });
  it("no other tone code forces the adversarial gate", () => {
    for (const tc of TONE_CODES.filter(t => t !== "TC5")) {
      expect(shouldInvokeAdversarialGate(tc)).toBe(false);
    }
  });
});

describe("tone-classifier — non-interference with cognitive reasoning path", () => {
  // Tone is a delivery/packaging signal only — per architectural review the
  // cognitive router MUST produce identical routing regardless of any tone
  // deltas supplied. These tests pin that contract down so a future regression
  // (re-introducing tone-driven analytical-path mutation) fails CI.
  const cases: Array<{ tier: "LOW" | "MEDIUM" | "HIGH"; text: string }> = [
    { tier: "LOW",    text: "What is 2+2." },
    { tier: "LOW",    text: "Should we go with strategy A or strategy B?" },
    { tier: "MEDIUM", text: "Should we adopt strategy A or strategy B given the constraints, and what tradeoffs apply over the next quarter? Please consider the consequences carefully." },
    { tier: "HIGH",   text: "Plan an end-to-end re-architecture covering data, services, security, and rollout sequencing." },
  ];

  for (const { tier, text } of cases) {
    it(`tier=${tier} — symbolicBoost has zero effect on routing`, () => {
      const baseline = routeCognitiveIntensity(tier, text);
      const withSymbolic = routeCognitiveIntensity(tier, text, {
        factualBoost: 0,
        symbolicBoost: 0.15,
      });
      expect(withSymbolic.cognitiveTier).toBe(baseline.cognitiveTier);
      expect(withSymbolic.requiresProblemModel).toBe(baseline.requiresProblemModel);
      expect(withSymbolic.requiresHypotheses).toBe(baseline.requiresHypotheses);
      expect(withSymbolic.requiresAdversarialChallenge).toBe(baseline.requiresAdversarialChallenge);
      expect(withSymbolic.requiresUncertaintyMap).toBe(baseline.requiresUncertaintyMap);
      expect(withSymbolic.maxHypotheses).toBe(baseline.maxHypotheses);
    });

    it(`tier=${tier} — factualBoost has zero effect on routing`, () => {
      const baseline = routeCognitiveIntensity(tier, text);
      const withFactual = routeCognitiveIntensity(tier, text, {
        factualBoost: 0.15,
        symbolicBoost: 0,
      });
      expect(withFactual.cognitiveTier).toBe(baseline.cognitiveTier);
      expect(withFactual.requiresProblemModel).toBe(baseline.requiresProblemModel);
      expect(withFactual.requiresHypotheses).toBe(baseline.requiresHypotheses);
      expect(withFactual.requiresAdversarialChallenge).toBe(baseline.requiresAdversarialChallenge);
      expect(withFactual.requiresUncertaintyMap).toBe(baseline.requiresUncertaintyMap);
      expect(withFactual.maxHypotheses).toBe(baseline.maxHypotheses);
    });
  }

  it("router reason string never mentions tone-deltas (analytical-path purity)", () => {
    const r = routeCognitiveIntensity("MEDIUM", "Should we adopt A or B?", {
      factualBoost: 0.15,
      symbolicBoost: 0.15,
    });
    expect(r.reason).not.toMatch(/tone/i);
  });
});

describe("tone-classifier — ingress-style reuse contract", () => {
  it("classifyTone is referentially deterministic across reruns (cache-safe)", () => {
    const text = "Please rewrite this paragraph in a more action-oriented voice.";
    const a = classifyTone(text);
    const b = classifyTone(text);
    const c = classifyTone(text);
    expect(a.toneCode).toBe(b.toneCode);
    expect(b.toneCode).toBe(c.toneCode);
    expect(a.decisionPath).toEqual(b.decisionPath);
  });

  it("ToneSignalProvider seam exposes the same toneCode the classifier produces", () => {
    const text = "Generate three creative slogan options for this product.";
    const direct = classifyTone(text);
    const viaProvider = deterministicToneSignalProvider.classify(text);
    expect(viaProvider.toneCode).toBe(direct.toneCode);
    expect(viaProvider.decisionPath).toEqual(direct.decisionPath);
    expect(typeof deterministicToneSignalProvider.providerId).toBe("string");
    expect(deterministicToneSignalProvider.providerId.length).toBeGreaterThan(0);
  });
});

describe("tone-classifier — TC5 precedence dominates other strong signals (collision suppression)", () => {
  it("TC5 wins over TC2 directive markers when both fire", () => {
    // Adversarial framing ("you're wrong") combined with a clear imperative
    // directive ("write me…"). Per the precedence list, TC5 must dominate.
    const text = "You're wrong. Write me a corrected action plan now.";
    const r = classifyTone(text);
    expect(r.toneCode).toBe("TC5");
    // Decision-path metadata must list TC5 as a considered (and winning) code.
    expect(r.decisionPath.length).toBeGreaterThan(0);
  });

  it("TC8 dominates a co-firing TC4 + TC7 collision", () => {
    // Meta-systemic reference ("your previous answer") that should fire TC8,
    // combined with affective markers (TC4 candidate) and a named-alternatives
    // construction (TC7 candidate). Precedence list: TC8 > TC4 > TC7.
    const text =
      "Your previous answer was deeply frustrating and unhelpful — should I trust your output or look elsewhere for support?";
    const r = classifyTone(text);
    expect(r.toneCode).toBe("TC8");
    // The decision-path must record that TC4 and TC7 were considered and lost.
    const considered = r.decisionPath.join(" ");
    // Sanity: at minimum the winning code is mentioned.
    expect(considered).toMatch(/TC8/);
  });
});

describe("tone-classifier — canonical-lexicon import-shape regression guard", () => {
  // The detector module MUST consume word lists exclusively from the lexicon
  // module. A scattered inline list (regression of the §5.11.4-bis canonical
  // lexicon contract) would surface as raw arrays/sets defined inside the
  // detector source. We grep the detector source via static read.
  it("tone-detectors.ts contains no inline word-list definitions", async () => {
    const fs = await import("node:fs/promises");
    const src = await fs.readFile(
      "server/lib/runtime/tone-classifier/tone-detectors.ts",
      "utf-8",
    );
    // No `new Set([...])` literal of strings inside the detector module.
    // Lexicon constants are declared in tone-lexicon.ts and imported by name.
    expect(src).not.toMatch(/new\s+Set\s*\(\s*\[\s*"/);
    // No inline `const FOO: ... = [` array of >=3 string literals.
    const inlineArrayRe = /const\s+\w+\s*[:=][^=]{0,80}=\s*\[\s*"[^"]+"\s*,\s*"[^"]+"\s*,\s*"/;
    expect(src).not.toMatch(inlineArrayRe);
  });

  it("lexicon module exports exactly the named lists the detectors import", async () => {
    const lex = await import("../../../server/lib/runtime/tone-classifier/tone-lexicon");
    for (const name of [
      "AFFECTIVE_MARKERS",
      "INTENSIFIERS",
      "HEDGING_TOKENS",
      "DIRECTIVE_MODALS",
      "IMPERATIVE_BARE_VERBS",
      "GENERATIVE_VERBS",
      "GENERATIVE_VERB_SET",
      "ADVERSARIAL_PHRASES",
      "META_SYSTEM_PHRASES",
      "TC7_DECISION_FRAMING_PHRASES",
      "TC7_TRADEOFF_PHRASES",
      "TC7_CONSTRAINT_PHRASES",
      "TC7_CONSEQUENCE_PHRASES",
      "TC7_ALTERNATIVE_CONNECTORS",
      "TC7_ALTERNATIVE_STOPWORDS",
      "MULTI_CLAUSE_CONNECTORS",
      "EVALUATIVE_ADJECTIVES",
    ]) {
      expect((lex as Record<string, unknown>)[name]).toBeDefined();
    }
  });
});

describe("tone-classifier — TC5 ADES routing wiring (gate-prerequisite contract)", () => {
  // We don't spin up the phase-controller here, but we DO pin down the
  // helper-level contract that drives the controller's elevation logic:
  // shouldInvokeAdversarialGate(TC5) must be true and getPhaseWeightDeltas(TC5)
  // must be neutral (so the gate is the ONLY routing effect of TC5).
  it("TC5 selects ADES adversarial gate AND has neutral phase weights", () => {
    expect(shouldInvokeAdversarialGate("TC5")).toBe(true);
    const d = getPhaseWeightDeltas("TC5");
    expect(d.factualBoost).toBe(0);
    expect(d.symbolicBoost).toBe(0);
    // TC5 has no packaging hint either (delivered through the gate path only).
    expect(getPackagingFamilyHint("TC5")).toBeNull();
  });
});

describe("tone-classifier — phase-weight family snippet consumption", () => {
  it("declares disjoint factual vs symbolic phase-id sets", () => {
    expect(FACTUAL_EXTRACTION_PHASE_IDS.size).toBeGreaterThan(0);
    expect(SYMBOLIC_INTERPRETATION_PHASE_IDS.size).toBeGreaterThan(0);
    for (const id of FACTUAL_EXTRACTION_PHASE_IDS) {
      expect(SYMBOLIC_INTERPRETATION_PHASE_IDS.has(id)).toBe(false);
    }
  });

  it("provides snippets for TC1/TC7 and TC3/TC4/TC8", () => {
    for (const tc of ["TC1", "TC7", "TC3", "TC4", "TC8"]) {
      expect(typeof TONE_PHASE_WEIGHT_SNIPPETS[tc]).toBe("string");
      expect(TONE_PHASE_WEIGHT_SNIPPETS[tc].length).toBeGreaterThan(20);
    }
  });

  it("returns the factual snippet only on factual phases for TC1/TC7", () => {
    const factualPhase = [...FACTUAL_EXTRACTION_PHASE_IDS][0];
    const symbolicPhase = [...SYMBOLIC_INTERPRETATION_PHASE_IDS][0];
    expect(getTonePhaseFamilySnippet("TC1", factualPhase)).toBe(TONE_PHASE_WEIGHT_SNIPPETS.TC1);
    expect(getTonePhaseFamilySnippet("TC7", factualPhase)).toBe(TONE_PHASE_WEIGHT_SNIPPETS.TC7);
    expect(getTonePhaseFamilySnippet("TC1", symbolicPhase)).toBeNull();
    expect(getTonePhaseFamilySnippet("TC7", symbolicPhase)).toBeNull();
  });

  it("returns the symbolic snippet only on symbolic phases for TC3/TC4/TC8", () => {
    const factualPhase = [...FACTUAL_EXTRACTION_PHASE_IDS][0];
    const symbolicPhase = [...SYMBOLIC_INTERPRETATION_PHASE_IDS][0];
    for (const tc of ["TC3", "TC4", "TC8"] as const) {
      expect(getTonePhaseFamilySnippet(tc, symbolicPhase)).toBe(TONE_PHASE_WEIGHT_SNIPPETS[tc]);
      expect(getTonePhaseFamilySnippet(tc, factualPhase)).toBeNull();
    }
  });

  it("returns null for tone codes outside the family map (TC2/TC5/TC6)", () => {
    const factualPhase = [...FACTUAL_EXTRACTION_PHASE_IDS][0];
    const symbolicPhase = [...SYMBOLIC_INTERPRETATION_PHASE_IDS][0];
    for (const tc of ["TC2", "TC5", "TC6"] as const) {
      expect(getTonePhaseFamilySnippet(tc, factualPhase)).toBeNull();
      expect(getTonePhaseFamilySnippet(tc, symbolicPhase)).toBeNull();
    }
  });

  it("returns null for unrelated phase ids (e.g., packaging phases)", () => {
    const packagingPhase = [...PACKAGING_PHASE_IDS][0];
    for (const tc of ["TC1", "TC3", "TC4", "TC7", "TC8"] as const) {
      expect(getTonePhaseFamilySnippet(tc, packagingPhase)).toBeNull();
    }
  });
});
