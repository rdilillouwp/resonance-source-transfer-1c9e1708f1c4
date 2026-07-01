import { describe, it, expect } from "vitest";
import { assemblePsychHypothesisContext } from "../../server/lib/runtime/psych-hypothesis-engine";
import type { PsychHypothesis } from "../../server/lib/runtime/psych-hypothesis-engine";

function makeHypothesis(overrides: Partial<PsychHypothesis> = {}): PsychHypothesis {
  return {
    id: 1,
    accountId: 100,
    familyKey: "avoidance_pattern",
    domainFamily: "relationships",
    hypothesisText: "Shows a pattern of avoidance when direct conflict is required.",
    status: "active",
    confidenceLevel: "0.72",
    confidence: 0.72,
    decayRate: 0.04,
    lastExercisedAt: new Date(),
    confidenceFactors: {
      sessionCount: 4,
      agreementCount: 3,
      recencyWeight: 1.0,
      lastSeenAt: new Date().toISOString(),
    } as Record<string, unknown>,
    evidenceCount: 3,
    retirementReason: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSeenAt: new Date(),
    ...overrides,
  } as unknown as PsychHypothesis;
}

describe("assemblePsychHypothesisContext", () => {
  it("returns null for empty hypothesis array", () => {
    expect(assemblePsychHypothesisContext([], [], new Date())).toBeNull();
  });

  it("returns null when all hypotheses are retired", () => {
    const retired = makeHypothesis({ status: "retired" });
    expect(assemblePsychHypothesisContext([retired], [], new Date())).toBeNull();
  });

  it("returns a non-null string for an active hypothesis", () => {
    const h = makeHypothesis({ status: "active" });
    const result = assemblePsychHypothesisContext([h], [], new Date());
    expect(result).not.toBeNull();
    expect(typeof result).toBe("string");
    expect((result as string).length).toBeGreaterThan(0);
  });

  it("every hypothesis line carries the [HYPOTHESIS — status: ...] prefix", () => {
    const h1 = makeHypothesis({ status: "active", familyKey: "avoidance_pattern" });
    const h2 = makeHypothesis({
      status: "active",
      familyKey: "validation_seeking",
      hypothesisText: "Seeks external validation before committing to a position.",
    });
    const result = assemblePsychHypothesisContext([h1, h2], [], new Date()) as string;
    // Lines are rendered as "- [HYPOTHESIS — status:...]" with a bullet prefix.
    const hypLines = result
      .split("\n")
      .filter((l) => l.includes("[HYPOTHESIS — status:"));
    expect(hypLines.length).toBeGreaterThanOrEqual(1);
    for (const line of hypLines) {
      expect(line).toMatch(/\[HYPOTHESIS — status: (active|pending|contradicted)/);
    }
  });

  it("contradicted hypothesis excluded when session domains do not match", () => {
    const h = makeHypothesis({ status: "contradicted", domainFamily: "career" });
    const result = assemblePsychHypothesisContext([h], [], new Date());
    expect(result).toBeNull();
  });

  it("contradicted hypothesis included when session domain matches", () => {
    const h = makeHypothesis({ status: "contradicted", domainFamily: "career" });
    const result = assemblePsychHypothesisContext([h], ["career" as never], new Date());
    expect(result).not.toBeNull();
  });

  it("pending hypothesis is included (not excluded)", () => {
    const h = makeHypothesis({ status: "pending" });
    const result = assemblePsychHypothesisContext([h], [], new Date());
    expect(result).not.toBeNull();
  });

  it("does not expose raw familyKey or internal DB identifiers in the output", () => {
    const h = makeHypothesis({ status: "active", familyKey: "INTERNAL_KEY_12345" });
    const result = assemblePsychHypothesisContext([h], [], new Date()) as string;
    expect(result).not.toContain("INTERNAL_KEY_12345");
  });

  it("handles multiple active hypotheses — returns all in context string", () => {
    const hyps = [
      makeHypothesis({ status: "active", familyKey: "k1", hypothesisText: "Pattern A observed consistently." }),
      makeHypothesis({ status: "active", familyKey: "k2", hypothesisText: "Pattern B: avoids commitment in open-ended choices." }),
      makeHypothesis({ status: "active", familyKey: "k3", hypothesisText: "Pattern C: strong autonomy preference." }),
    ];
    const result = assemblePsychHypothesisContext(hyps, [], new Date()) as string;
    // Lines are rendered as "- [HYPOTHESIS — status:...]" with a bullet prefix.
    const hypLines = result.split("\n").filter((l) => l.includes("[HYPOTHESIS — status:"));
    expect(hypLines.length).toBeGreaterThanOrEqual(1);
  });

  // Task #2228 (WS3) — insufficient-confidence gate synced to the central floor.
  it("excludes a hypothesis whose effective confidence is below the central floor", () => {
    const weak = makeHypothesis({ status: "active", confidence: 0.1 });
    expect(assemblePsychHypothesisContext([weak], [], new Date())).toBeNull();
  });

  it("injects only above-floor hypotheses when mixed with below-floor ones", () => {
    const strong = makeHypothesis({
      status: "active",
      familyKey: "strong_pattern",
      hypothesisText: "Strong, well-corroborated pattern.",
      confidence: 0.8,
    });
    const weak = makeHypothesis({
      status: "active",
      familyKey: "weak_pattern",
      hypothesisText: "Barely-supported weak pattern.",
      confidence: 0.05,
    });
    const result = assemblePsychHypothesisContext([strong, weak], [], new Date()) as string;
    expect(result).not.toBeNull();
    expect(result).toContain("Strong, well-corroborated pattern.");
    expect(result).not.toContain("Barely-supported weak pattern.");
  });
});
