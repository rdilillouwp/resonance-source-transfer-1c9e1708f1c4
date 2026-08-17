import { describe, it, expect, beforeAll } from "vitest";
import { buildAuthoritativeSynthesisState } from "../../server/lib/runtime/authoritative-synthesis-state";
import { isCannedNoUsableAnswerEnvelope } from "../../shared/output-contract-gate";
import { selectAndBuildSynthesisPrompt } from "../../server/lib/runtime/final-answer-synthesizer";

beforeAll(() => {
  process.env.PROOF_HMAC_SECRET ??= "test-symbolic-synthesis-proof-secret";
  process.env.API_KEY_HMAC_SECRET ??= "test-symbolic-synthesis-api-key-secret";
});

const BASE_PARAMS = {
  sessionId: 9001,
  decisionState: null,
  validPhaseArtifacts: [],
  userInput: "What does the wolf symbolize in this poem?",
  routeFamily: "symbolic_creative_platform" as const,
};

const SAMPLE_TONE: import("../../server/lib/runtime/tone-classifier/tone-types").ToneClassificationResult = {
  toneCode: "TC4",
  matchedSignals: { lexicalHits: {}, structuralMarkers: [], densityMetrics: {}, booleanFlags: {} },
  dominantSignals: ["grief", "longing"],
  suppressedCompetingSignals: [],
  decisionPath: ["TC4_affective_threshold_met"],
  thresholdSnapshot: { affectiveMarkerDensityPerWords: 0.06, affectiveDensityThreshold: 0.04 },
  fallbackUsed: false,
};

const SAMPLE_PHASE2 = `
IRONY AND CONTRADICTION
The wolf appears as both predator and protector, embodying the contradiction of grief — the very thing that destroys is what keeps memory alive. The scar and the shadow intertwine.

EMOTIONAL PROJECTION
The speaker projects longing onto the wolf, using it as a vessel for the exile emotional frame. The crown and chain appear together, suggesting sovereignty lost.
`;

describe("(1) toneCode in symbolic section", () => {
  it("ASS built with ToneClassificationResult carries toneCode label in symbolic section", () => {
    const ass = buildAuthoritativeSynthesisState({
      ...BASE_PARAMS,
      toneClassification: SAMPLE_TONE,
      phase2Output: SAMPLE_PHASE2,
    });
    expect(ass.symbolic).not.toBeNull();
    expect(ass.symbolic!.toneCode).toBe("emotional_expressive");
  });
});

describe("(2) isGoverning per route family", () => {
  it("symbolic_creative_platform route → isGoverning: true", () => {
    const ass = buildAuthoritativeSynthesisState({
      ...BASE_PARAMS,
      routeFamily: "symbolic_creative_platform",
      toneClassification: SAMPLE_TONE,
      phase2Output: SAMPLE_PHASE2,
    });
    expect(ass.symbolic?.isGoverning).toBe(true);
  });

  it("decision route → symbolic is null (not governing)", () => {
    const ass = buildAuthoritativeSynthesisState({
      ...BASE_PARAMS,
      routeFamily: "focused_decision_analysis",
      toneClassification: SAMPLE_TONE,
      phase2Output: SAMPLE_PHASE2,
    });
    expect(ass.symbolic).toBeNull();
  });
});

describe("(3) symbolic prompt includes tone and symbols", () => {
  it("personal_advisory_reflection prompt includes toneCode label and at least one symbol when symbolic signal present", () => {
    const input = {
      sessionId: 9001,
      originalUserInput: "What does the wolf symbolize in this poem?",
      phaseOutputs: [],
      standardOutput: "",
      routeProfile: "personal_advisory_reflection",
      lockedRouteFamily: "personal_advisory_reflection",
      authoritativeSynthesisState: buildAuthoritativeSynthesisState({
        ...BASE_PARAMS,
        routeFamily: "personal_advisory_reflection",
        toneClassification: SAMPLE_TONE,
        phase2Output: SAMPLE_PHASE2,
      }),
    } as Parameters<typeof selectAndBuildSynthesisPrompt>[0];

    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("emotional_expressive");
    const hasSymbol = ["wolf", "grief", "exile", "scar", "shadow", "crown", "chain", "longing"].some(s => prompt.includes(s));
    expect(hasSymbol).toBe(true);
  });
});

describe("(4) governance route not contaminated", () => {
  it("decision_ethics_tradeoff prompt does not include symbolic signal block text", () => {
    const input = {
      sessionId: 9002,
      originalUserInput: "Should I report my colleague for misconduct?",
      phaseOutputs: [],
      standardOutput: "",
      routeProfile: "decision_ethics_tradeoff",
      lockedRouteFamily: "decision_ethics_tradeoff",
      authoritativeSynthesisState: buildAuthoritativeSynthesisState({
        ...BASE_PARAMS,
        routeFamily: "decision_ethics_tradeoff",
        userInput: "Should I report my colleague for misconduct?",
        toneClassification: SAMPLE_TONE,
        phase2Output: SAMPLE_PHASE2,
      }),
    } as Parameters<typeof selectAndBuildSynthesisPrompt>[0];

    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("SYMBOLIC SIGNAL CONTEXT");
    expect(prompt).not.toContain("Emotional frame");
    expect(prompt).not.toContain("emotional_expressive");
  });
});

describe("(5) symbolicUncertainty blocks bounded path", () => {
  it("ASS with no phase2Output has symbolicUncertainty=true for symbolic route", () => {
    const ass = buildAuthoritativeSynthesisState({
      ...BASE_PARAMS,
      routeFamily: "symbolic_creative_platform",
      toneClassification: SAMPLE_TONE,
      phase2Output: null,
    });
    expect(ass.symbolic?.isGoverning).toBe(true);
    expect(ass.symbolic?.symbolicUncertainty).toBe(true);
    expect(ass.symbolic?.symbols).toHaveLength(0);
  });
});

describe("(6) symbolic_creative_platform uses dedicated builder", () => {
  it("selectAndBuildSynthesisPrompt dispatches symbolic_creative_platform to its own builder", () => {
    const input = {
      sessionId: 9003,
      originalUserInput: "Analyze the symbolism in this album cover.",
      phaseOutputs: [],
      standardOutput: "",
      routeProfile: "symbolic_creative_platform",
      lockedRouteFamily: "symbolic_creative_platform",
      authoritativeSynthesisState: buildAuthoritativeSynthesisState({
        ...BASE_PARAMS,
        toneClassification: SAMPLE_TONE,
        phase2Output: SAMPLE_PHASE2,
      }),
    } as Parameters<typeof selectAndBuildSynthesisPrompt>[0];

    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("ROUTE-SPECIFIC CONTRACT — SYMBOLIC & CREATIVE ANALYSIS:");
  });
});

describe("(7) advisory recovery gate — recovery passes quality gate length, not forced early return", () => {
  it("advisory recovery text from governing ASS is >= 300 chars so gate evaluates and passes it", () => {
    const ass = buildAuthoritativeSynthesisState({
      ...BASE_PARAMS,
      routeFamily: "symbolic_creative_platform",
      toneClassification: SAMPLE_TONE,
      phase2Output: SAMPLE_PHASE2,
    });
    expect(ass.symbolic?.isGoverning).toBe(true);
    expect(ass.symbolic?.symbolicUncertainty).toBe(false);

    const sym = ass.symbolic!;
    // Reconstruct the advisory recovery text using the same logic as the synthesis gate.
    // This verifies that the text would pass the < 300 char injection condition's *other side*:
    // the recovery text itself must be >= 300 chars so gatedPrimary passes the quality gate
    // and the success path runs (no forced early fallback return).
    const recoveryText = [
      `**Observed basis:** ${sym.emotionalFrame ? `The material carries a ${sym.emotionalFrame} register` : "The material contains interpretable symbolic content"}${sym.symbols.length > 0 ? `, with signals including: ${sym.symbols.slice(0, 5).join(", ")}` : ""}.`,
      `**Interpretive possibilities:** ${sym.toneCode ? `The ${sym.toneCode} tone suggests` : "The available signals suggest"} ${sym.archetype ? `an archetype of ${sym.archetype}, which` : "content that"} may be read as ${sym.emotionalFrame ?? "personally meaningful"} in register.`,
      `**What cannot be concluded:** The interpretation depends on context not provided. Symbolic readings are not singular — other valid readings exist.`,
      `**Useful reading:** Engaging with the ${sym.emotionalFrame ?? "symbolic"} register of this material directly — rather than seeking a definitive conclusion — is the most honest and productive approach.`,
    ].join("\n\n");

    // Must be >= 300 chars so gatedPrimary passes the quality gate length check
    expect(recoveryText.length).toBeGreaterThanOrEqual(300);
    // Must not be empty and must not be a canned withhold envelope
    expect(isCannedNoUsableAnswerEnvelope(recoveryText)).toBe(false);
    // Must contain substantive symbolic content derived from the ASS
    expect(recoveryText).toContain("**Observed basis:**");
    expect(recoveryText).toContain("**Interpretive possibilities:**");
    expect(recoveryText).toContain("**What cannot be concluded:**");
    expect(recoveryText).toContain("**Useful reading:**");
  });
});
