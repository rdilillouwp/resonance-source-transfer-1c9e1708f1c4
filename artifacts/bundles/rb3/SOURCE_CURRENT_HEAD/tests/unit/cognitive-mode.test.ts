/**
 * Task #1701 — Cognitive Modes unit tests.
 *
 * Tests cover:
 *   1. detectAndStripCognitiveModePrefix — challenge:/explore: detection and stripping
 *   2. autoDetectCognitiveMode — 5 auto-detectable modes from domain fixtures
 *   3. detectCognitiveMode — prefix takes priority over auto-detection
 *   4. getCognitiveModeDeliveryProfile — all 7 modes return non-empty, structurally correct profiles
 *   5. Mode-specific anti-pattern absence — grief doesn't get urgency; business doesn't get therapy
 *   6. Default fallback — ambiguous input resolves to decisive, never undefined
 *   7. Integration with decision-compression — classifyCompressionMode now delegates to cognitive-mode
 */

import { describe, test, expect } from "vitest";
import {
  detectAndStripCognitiveModePrefix,
  autoDetectCognitiveMode,
  detectCognitiveMode,
  getCognitiveModeDeliveryProfile,
  type CognitiveMode,
} from "../../server/lib/runtime/cognitive-mode";

// ── 1. detectAndStripCognitiveModePrefix ─────────────────────────────────────

describe("detectAndStripCognitiveModePrefix", () => {
  test("detects 'challenge:' prefix and returns adversarial mode", () => {
    const { mode, strippedInput } = detectAndStripCognitiveModePrefix("challenge: should I quit my job?");
    expect(mode).toBe("adversarial");
    expect(strippedInput).toBe("should I quit my job?");
  });

  test("detects 'explore:' prefix and returns philosophical mode", () => {
    const { mode, strippedInput } = detectAndStripCognitiveModePrefix("explore: what is the nature of trust?");
    expect(mode).toBe("philosophical");
    expect(strippedInput).toBe("what is the nature of trust?");
  });

  test("prefix match is case-insensitive", () => {
    const { mode: m1 } = detectAndStripCognitiveModePrefix("CHALLENGE: should I go?");
    expect(m1).toBe("adversarial");
    const { mode: m2 } = detectAndStripCognitiveModePrefix("EXPLORE: what is meaning?");
    expect(m2).toBe("philosophical");
  });

  test("strips whitespace after prefix", () => {
    const { strippedInput } = detectAndStripCognitiveModePrefix("challenge:   should I quit?");
    expect(strippedInput).toBe("should I quit?");
  });

  test("returns null mode and original input when no prefix", () => {
    const { mode, strippedInput } = detectAndStripCognitiveModePrefix("should I take the new job?");
    expect(mode).toBeNull();
    expect(strippedInput).toBe("should I take the new job?");
  });

  test("partial prefix match does not trigger (no colon)", () => {
    const { mode } = detectAndStripCognitiveModePrefix("challenge should I go?");
    expect(mode).toBeNull();
  });

  test("empty string returns null mode", () => {
    const { mode, strippedInput } = detectAndStripCognitiveModePrefix("");
    expect(mode).toBeNull();
    expect(strippedInput).toBe("");
  });
});

// ── 2. autoDetectCognitiveMode ────────────────────────────────────────────────

const AUTO_DETECT_FIXTURES: Array<{ input: string; expectedMode: CognitiveMode; label: string }> = [
  { label: "grief/death", input: "My father died last month and I don't know what to do", expectedMode: "compassionate" },
  { label: "grief/grief keyword", input: "I am grieving the loss of my marriage", expectedMode: "compassionate" },
  { label: "relationship/divorce", input: "My husband wants a divorce and I'm not sure what to do", expectedMode: "compassionate" },
  { label: "relationship/breakup", input: "My girlfriend broke up with me after 3 years", expectedMode: "compassionate" },
  { label: "relationship/infidelity", input: "I found out my partner was cheating", expectedMode: "compassionate" },
  { label: "clinical/cancer", input: "I just got a cancer diagnosis. Should I do chemotherapy first?", expectedMode: "clinical" },
  { label: "clinical/medical", input: "My hospital recommended surgery. Is there an alternative treatment?", expectedMode: "clinical" },
  { label: "clinical/legal", input: "My attorney is recommending a lawsuit settlement. Should I accept?", expectedMode: "clinical" },
  { label: "reflective/ethics", input: "I witnessed misconduct. Should I whistleblow?", expectedMode: "reflective" },
  { label: "reflective/moral", input: "I'm struggling with the moral implications of my decision", expectedMode: "reflective" },
  { label: "reflective/meaning", input: "I keep asking myself: what is my purpose? Life feels meaningless", expectedMode: "reflective" },
  { label: "reflective/values", input: "This decision conflicts with my core values", expectedMode: "reflective" },
  { label: "strategic/startup", input: "Our startup has 6 months of runway left. Should we pivot?", expectedMode: "strategic" },
  { label: "strategic/founder", input: "As a founder should I take on Series A funding now?", expectedMode: "strategic" },
  { label: "strategic/B2B SaaS", input: "Our B2B SaaS ARR is flat. What should we change?", expectedMode: "strategic" },
  { label: "decisive/career (default)", input: "Should I quit my job and take the new offer?", expectedMode: "decisive" },
  { label: "decisive/financial (default)", input: "Should I pay off my debt or invest in an index fund?", expectedMode: "decisive" },
  { label: "decisive/generic (default)", input: "What should I do about this situation?", expectedMode: "decisive" },
];

describe("autoDetectCognitiveMode", () => {
  for (const { label, input, expectedMode } of AUTO_DETECT_FIXTURES) {
    test(`detects '${expectedMode}' mode — ${label}`, () => {
      expect(autoDetectCognitiveMode(input)).toBe(expectedMode);
    });
  }

  test("returns 'decisive' for empty input (safe default)", () => {
    expect(autoDetectCognitiveMode("")).toBe("decisive");
  });

  test("route profile 'strategic' biases toward strategic mode", () => {
    expect(autoDetectCognitiveMode("What should we focus on this quarter?", "strategic")).toBe("strategic");
  });

  test("compassionate takes priority over clinical (grief > medical)", () => {
    // A prompt about a terminally ill loved one who died — compassionate wins
    const result = autoDetectCognitiveMode("My mother died of cancer last week. Should I donate her organs?");
    expect(result).toBe("compassionate");
  });

  test("compassionate takes priority over reflective (grief > values)", () => {
    const result = autoDetectCognitiveMode("I'm grieving and questioning all my values and purpose");
    expect(result).toBe("compassionate");
  });
});

// ── 3. detectCognitiveMode ───────────────────────────────────────────────────

describe("detectCognitiveMode", () => {
  test("prefix mode takes priority over auto-detected mode", () => {
    // "challenge:" prefix on a grief prompt should return adversarial, not compassionate
    const { mode, synthesisInput } = detectCognitiveMode("challenge: my father died and I feel relieved");
    expect(mode).toBe("adversarial");
    expect(synthesisInput).toBe("my father died and I feel relieved");
  });

  test("explore: prefix on a strategic prompt returns philosophical", () => {
    const { mode, synthesisInput } = detectCognitiveMode("explore: is competition always good for business?");
    expect(mode).toBe("philosophical");
    expect(synthesisInput).toBe("is competition always good for business?");
  });

  test("no prefix — synthesisInput equals userInput", () => {
    const input = "should I quit my job?";
    const { synthesisInput } = detectCognitiveMode(input);
    expect(synthesisInput).toBe(input);
  });

  test("no prefix — auto-detection runs normally", () => {
    const { mode } = detectCognitiveMode("My wife left me after 10 years");
    expect(mode).toBe("compassionate");
  });

  test("routeProfile is passed through to auto-detection", () => {
    const { mode } = detectCognitiveMode("What should we focus on this quarter?", "strategic");
    expect(mode).toBe("strategic");
  });
});

// ── 4. getCognitiveModeDeliveryProfile ───────────────────────────────────────

const ALL_MODES: CognitiveMode[] = [
  "decisive", "strategic", "reflective", "compassionate",
  "clinical", "adversarial", "philosophical",
];

describe("getCognitiveModeDeliveryProfile", () => {
  for (const mode of ALL_MODES) {
    test(`returns non-empty string for mode '${mode}'`, () => {
      const profile = getCognitiveModeDeliveryProfile(mode);
      expect(typeof profile).toBe("string");
      expect(profile.trim().length).toBeGreaterThan(50);
    });

    test(`profile for '${mode}' contains COGNITIVE MODE header`, () => {
      const profile = getCognitiveModeDeliveryProfile(mode);
      expect(profile).toContain("COGNITIVE MODE");
    });

    test(`profile for '${mode}' contains FORBIDDEN section`, () => {
      const profile = getCognitiveModeDeliveryProfile(mode);
      expect(profile).toContain("FORBIDDEN");
    });

    test(`profile for '${mode}' contains action items policy`, () => {
      const profile = getCognitiveModeDeliveryProfile(mode);
      expect(profile).toMatch(/Action items:/i);
    });
  }

  test("decisive profile requires action items", () => {
    const profile = getCognitiveModeDeliveryProfile("decisive");
    expect(profile).toMatch(/Action items:.*REQUIRED/i);
  });

  test("strategic profile requires action items", () => {
    const profile = getCognitiveModeDeliveryProfile("strategic");
    expect(profile).toMatch(/Action items:.*REQUIRED/i);
  });

  test("clinical profile requires action items", () => {
    const profile = getCognitiveModeDeliveryProfile("clinical");
    expect(profile).toMatch(/Action items:.*REQUIRED/i);
  });

  test("adversarial profile requires action items", () => {
    const profile = getCognitiveModeDeliveryProfile("adversarial");
    expect(profile).toMatch(/Action items:.*REQUIRED/i);
  });

  test("reflective profile has optional action items", () => {
    const profile = getCognitiveModeDeliveryProfile("reflective");
    expect(profile).toMatch(/Action items:.*OPTIONAL/i);
  });

  test("compassionate profile excludes action items by default", () => {
    const profile = getCognitiveModeDeliveryProfile("compassionate");
    expect(profile).toMatch(/Action items:.*EXCLUDED/i);
  });

  test("philosophical profile excludes action items", () => {
    const profile = getCognitiveModeDeliveryProfile("philosophical");
    expect(profile).toMatch(/Action items:.*EXCLUDED/i);
  });
});

// ── 5. Mode-specific anti-pattern absence ────────────────────────────────────

describe("Anti-pattern enforcement — compassionate mode", () => {
  test("compassionate profile forbids urgency/cost-of-delay language", () => {
    const profile = getCognitiveModeDeliveryProfile("compassionate");
    expect(profile.toLowerCase()).toContain("cost of delay");
    expect(profile.toLowerCase()).toContain("timing window");
  });

  test("compassionate profile forbids opening with recommendation", () => {
    const profile = getCognitiveModeDeliveryProfile("compassionate");
    expect(profile).toContain("Opening with a recommendation");
  });

  test("compassionate profile forbids generic empathy placeholders", () => {
    const profile = getCognitiveModeDeliveryProfile("compassionate");
    expect(profile).toContain("Generic empathy");
  });
});

describe("Anti-pattern enforcement — decisive mode", () => {
  test("decisive profile forbids hedge words", () => {
    const profile = getCognitiveModeDeliveryProfile("decisive");
    expect(profile).toContain("might");
    expect(profile).toContain("potentially");
  });

  test("decisive profile requires opening with the decision", () => {
    const profile = getCognitiveModeDeliveryProfile("decisive");
    expect(profile).toContain("FIRST SENTENCE must contain the decision");
  });
});

describe("Anti-pattern enforcement — strategic mode", () => {
  test("strategic profile forbids therapeutic language", () => {
    const profile = getCognitiveModeDeliveryProfile("strategic");
    expect(profile.toLowerCase()).toContain("therapeutic language");
  });

  test("strategic profile forbids 'if you're the kind of person who'", () => {
    const profile = getCognitiveModeDeliveryProfile("strategic");
    expect(profile).toContain("if you're the kind of person");
  });
});

describe("Anti-pattern enforcement — adversarial mode", () => {
  test("adversarial profile forbids validating the user's preference first", () => {
    const profile = getCognitiveModeDeliveryProfile("adversarial");
    expect(profile).toContain("Validating the user's stated preference");
  });

  test("adversarial profile requires opening against the user's position", () => {
    const profile = getCognitiveModeDeliveryProfile("adversarial");
    expect(profile).toContain("argument against the user");
  });
});

describe("Anti-pattern enforcement — philosophical mode", () => {
  test("philosophical profile forbids resolving with a verdict", () => {
    const profile = getCognitiveModeDeliveryProfile("philosophical");
    expect(profile).toContain("Resolving the tension");
  });

  test("philosophical profile forbids mandatory action items", () => {
    const profile = getCognitiveModeDeliveryProfile("philosophical");
    expect(profile).toContain("EXCLUDED");
  });
});

// ── 6. Default fallback ───────────────────────────────────────────────────────

describe("Default fallback — ambiguous inputs resolve to decisive", () => {
  const AMBIGUOUS_INPUTS = [
    "What do you think about this?",
    "Tell me more about my options",
    "Help me understand the situation",
    "I need advice on something",
    "What would you recommend?",
  ];

  for (const input of AMBIGUOUS_INPUTS) {
    test(`'${input}' → decisive (safe default)`, () => {
      const { mode } = detectCognitiveMode(input);
      expect(mode).toBe("decisive");
    });
  }

  test("mode is never undefined or null for any input", () => {
    const inputs = [
      "", " ", "???", "a", "ok ok ok",
      "should I quit my job", "my dog died",
      "challenge: test", "explore: test",
    ];
    for (const input of inputs) {
      const { mode } = detectCognitiveMode(input);
      expect(mode).toBeTruthy();
      expect(ALL_MODES).toContain(mode);
    }
  });
});

// ── 7. Integration with decision-compression ──────────────────────────────────

describe("Integration — classifyCompressionMode delegates to cognitive-mode", () => {
  test("grief input returns compassionate compression mode", async () => {
    const { classifyCompressionMode } = await import("../../server/lib/runtime/decision-compression");
    expect(classifyCompressionMode("My father died last month")).toBe("compassionate");
  });

  test("startup input returns strategic compression mode", async () => {
    const { classifyCompressionMode } = await import("../../server/lib/runtime/decision-compression");
    expect(classifyCompressionMode("Our startup has 3 months runway left")).toBe("strategic");
  });

  test("medical input returns clinical compression mode", async () => {
    const { classifyCompressionMode } = await import("../../server/lib/runtime/decision-compression");
    expect(classifyCompressionMode("I just received a cancer diagnosis")).toBe("clinical");
  });

  test("values/ethics input returns reflective compression mode", async () => {
    const { classifyCompressionMode } = await import("../../server/lib/runtime/decision-compression");
    expect(classifyCompressionMode("This decision conflicts with my deepest moral values")).toBe("reflective");
  });

  test("career/job input returns decisive compression mode", async () => {
    const { classifyCompressionMode } = await import("../../server/lib/runtime/decision-compression");
    expect(classifyCompressionMode("Should I quit my job and take the new offer?")).toBe("decisive");
  });

  test("challenge: prefix input returns decisive (adversarial → decisive mapping)", async () => {
    const { classifyCompressionMode } = await import("../../server/lib/runtime/decision-compression");
    expect(classifyCompressionMode("challenge: should I quit my job?")).toBe("decisive");
  });

  test("explore: prefix input returns reflective (philosophical → reflective mapping)", async () => {
    const { classifyCompressionMode } = await import("../../server/lib/runtime/decision-compression");
    expect(classifyCompressionMode("explore: what is the meaning of trust?")).toBe("reflective");
  });
});
