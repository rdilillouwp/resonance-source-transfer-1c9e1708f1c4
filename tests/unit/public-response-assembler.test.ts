/**
 * Unit tests for the public response assembler + generators (task #773).
 *
 * Covers:
 *  - selectResponseMode banding
 *  - each generator's shape
 *  - banned-language filter (rejects forbidden phrases + internal tokens)
 *  - estimation-label enforcement (rejects naked percentages / odds)
 *  - feature-flag gating of assemblePublicResponse
 *  - benchmark corpus alignment for the recommended bands
 */

import { describe, test, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import type { InternalAssessment, PublicResponse } from "@shared/canonical-types";
import {
  assemblePublicResponse,
  assemblePublicResponseUnflagged,
  selectResponseMode,
  applyContentFilters,
  __resetGeneratorsForTests,
} from "../../server/lib/runtime/output/public-response-assembler";
import { generateHonestFailureResponse } from "../../server/lib/runtime/output/honest-failure-generator";
import { generateQualifiedAnswerResponse } from "../../server/lib/runtime/output/qualified-answer-generator";
import { generateStrongAnswerResponse } from "../../server/lib/runtime/output/strong-answer-generator";
import {
  containsBannedLanguage,
  containsNakedEstimate,
} from "../../server/lib/runtime/output/banned-language-filter";
import { __resetFeatureFlagCacheForTests } from "../../server/lib/runtime/feature-flags";

function baseAssessment(overrides: Partial<InternalAssessment> = {}): InternalAssessment {
  return {
    complexity: "moderate",
    answerability: "qualified",
    supportSignals: ["Evidence base is partially grounded"],
    weaknessSignals: ["Minor tension in supporting signals"],
    missingInputs: ["current cash on hand"],
    challengeFindings: [],
    ...overrides,
  };
}

describe("selectResponseMode", () => {
  test("low → honest_failure", () => {
    expect(selectResponseMode(baseAssessment({ answerability: "low" }))).toBe("honest_failure");
  });
  test("qualified → qualified", () => {
    expect(selectResponseMode(baseAssessment({ answerability: "qualified" }))).toBe("qualified");
  });
  test("strong → strong", () => {
    expect(selectResponseMode(baseAssessment({ answerability: "strong" }))).toBe("strong");
  });
});

describe("honest-failure generator", () => {
  test("omits answer; carries blocked reason", () => {
    const r = generateHonestFailureResponse(
      baseAssessment({
        answerability: "low",
        blockedConclusion: "Direct contradiction prevents a single conclusion",
      }),
      "ignored synthesis text",
    );
    expect(r.answer).toBeUndefined();
    expect(r.confidencePosture).toBe("not_enough_signal");
    expect(r.confidenceReason.length).toBeGreaterThan(10);
    expect(r.whatINeedFromYouNext?.length ?? 0).toBeGreaterThanOrEqual(1);
  });

  test("with no missing inputs and no findings, still publishes a reason", () => {
    const r = generateHonestFailureResponse(
      baseAssessment({
        answerability: "low",
        missingInputs: [],
        challengeFindings: [],
        weaknessSignals: ["Evidence base is thin"],
      }),
      null,
    );
    expect(r.answer).toBeUndefined();
    expect(r.confidenceReason).toBeTruthy();
  });
});

describe("qualified generator", () => {
  test("includes answer + support + weakness + asks", () => {
    const r = generateQualifiedAnswerResponse(
      baseAssessment({ missingInputs: ["cash on hand", "burn rate"] }),
      "Negotiate first; walking is the wrong default move.",
    );
    expect(r.answer).toBeTruthy();
    expect(r.confidencePosture).toBe("useful_but_conditional");
    expect(r.whyImLeaningThisWay?.length ?? 0).toBeGreaterThan(0);
    expect(r.whatWeakensThisAnswer?.length ?? 0).toBeGreaterThan(0);
    expect(r.whatINeedFromYouNext?.length ?? 0).toBeGreaterThan(0);
  });
});

describe("strong generator", () => {
  test("publishes answer and always carries whatWouldChangeThisAnswer", () => {
    const r = generateStrongAnswerResponse(
      baseAssessment({
        answerability: "strong",
        weaknessSignals: [],
        missingInputs: [],
      }),
      "Apply timeouts, circuit breakers, bulkheads, and async boundaries in that order.",
    );
    expect(r.confidencePosture).toBe("strongly_supported");
    expect(r.answer).toBeTruthy();
    expect(r.whatWouldChangeThisAnswer?.length ?? 0).toBeGreaterThan(0);
  });
});

describe("banned-language filter", () => {
  const banned = [
    "This is a certified truth about the system.",
    "Our model is flawless under load.",
    "Performance is guaranteed.",
    "The result is fully certain.",
    "It will be 100% certain in production.",
  ];
  for (const s of banned) {
    test(`rejects: ${s.slice(0, 30)}`, () => {
      expect(containsBannedLanguage(s)).not.toBeNull();
    });
  }

  test("rejects internal phase token", () => {
    expect(containsBannedLanguage("During phase_15 we revisit the structure.")).not.toBeNull();
  });

  test("rejects internal layer/engine token", () => {
    expect(containsBannedLanguage("ECPE flagged this run as inconsistent.")).not.toBeNull();
  });

  test("accepts clean prose", () => {
    expect(containsBannedLanguage("There's enough signal for a useful directional answer.")).toBeNull();
  });
});

describe("estimation-label enforcement", () => {
  test("rejects naked percentage", () => {
    expect(containsNakedEstimate("There's a 70% chance this works.")).not.toBeNull();
  });
  test("rejects naked odds-style", () => {
    expect(containsNakedEstimate("This succeeds 1 in 4 times in our cohort.")).not.toBeNull();
  });
  test("accepts labeled percentage (evidenced)", () => {
    expect(
      containsNakedEstimate("Evidenced: cohort outcomes show a 70% success rate."),
    ).toBeNull();
  });
  test("accepts labeled percentage (inferred)", () => {
    expect(
      containsNakedEstimate("Inferred from comparable transactions: roughly 4x to 6x revenue."),
    ).toBeNull();
  });
  test("accepts labeled scenario-based estimate", () => {
    expect(
      containsNakedEstimate("Scenario-based: a 40% drop in retention would push this over."),
    ).toBeNull();
  });
});

describe("applyContentFilters collapse rule", () => {
  test("strips banned language from the answer field", () => {
    const draft: PublicResponse = {
      confidencePosture: "useful_but_conditional",
      confidenceReason: "There's enough signal for a directional answer.",
      answer: "We can guarantee this will work.",
      whyImLeaningThisWay: ["Evidence base is partially grounded"],
    };
    const { response, collapsed } = applyContentFilters(draft);
    expect(collapsed).toBe(true);
    expect(response.answer).toBeUndefined();
    expect(response.confidencePosture).toBe("not_enough_signal");
  });

  test("drops the offending element from an array but keeps the rest", () => {
    const draft: PublicResponse = {
      confidencePosture: "useful_but_conditional",
      confidenceReason: "There's enough signal.",
      whyImLeaningThisWay: [
        "Evidence base is partially grounded",
        "This is a flawless argument.",
      ],
    };
    const { response, collapsed } = applyContentFilters(draft);
    expect(collapsed).toBe(false);
    expect(response.whyImLeaningThisWay?.length).toBe(1);
  });
});

describe("assemblePublicResponse — feature flag gating", () => {
  beforeEach(() => {
    delete process.env.PUBLIC_RESPONSE_V2;
    __resetFeatureFlagCacheForTests();
    __resetGeneratorsForTests();
  });
  afterEach(() => {
    delete process.env.PUBLIC_RESPONSE_V2;
    __resetFeatureFlagCacheForTests();
  });

  test("returns null when the flag is forced OFF", () => {
    // Default flipped to ON in task #776 — verify the explicit OFF override
    // (env=0) still gates the new path, so operators can roll back.
    process.env.PUBLIC_RESPONSE_V2 = "0";
    __resetFeatureFlagCacheForTests();
    const r = assemblePublicResponse(baseAssessment(), "answer text");
    expect(r).toBeNull();
  });

  test("returns a PublicResponse when the flag is ON (default)", () => {
    // No env override — default is ON post-#776.
    __resetFeatureFlagCacheForTests();
    const r = assemblePublicResponse(baseAssessment(), "answer text");
    expect(r).not.toBeNull();
    expect(r!.confidencePosture).toBe("useful_but_conditional");
  });

  test("returns a PublicResponse when the flag is explicitly ON", () => {
    process.env.PUBLIC_RESPONSE_V2 = "1";
    __resetFeatureFlagCacheForTests();
    const r = assemblePublicResponse(baseAssessment(), "answer text");
    expect(r).not.toBeNull();
    expect(r!.confidencePosture).toBe("useful_but_conditional");
  });
});

describe("assembler — disagreement attachment (task #964)", () => {
  const candidates = [
    {
      decision: "Renegotiate scope within three days.",
      reasoning: "Preserves optionality; failure mode is bounded.",
      confidence: 0.62,
      passesValidation: true,
    },
    {
      decision: "Walk away from the engagement now.",
      reasoning: "Frees the team to pursue replacement revenue.",
      confidence: 0.55,
      passesValidation: true,
    },
  ];
  const resolution =
    "Choose Path A because reversibility favors it: Path B cannot be undone once the client is told. Reversibility is the decisive factor.";

  test("attaches a sanitized disagreement record when criteria are met", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "qualified", topTwoCandidates: candidates }),
      "Renegotiate scope within three days, then revisit if the client refuses.",
      { disagreementResolution: { resolution, decisiveFactor: "reversibility" } },
    );
    expect(r.disagreement).toBeDefined();
    expect(r.disagreement!.decisiveFactor).toBe("reversibility");
    expect(r.disagreement!.pathA.decision).toMatch(/Renegotiate/);
  });

  test("does NOT attach when no candidates are present (rare-signal rule)", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "qualified" }),
      "Renegotiate scope within three days, then revisit.",
    );
    expect(r.disagreement).toBeUndefined();
  });

  test("does NOT attach when the answer was suppressed (collapsed to honest_failure)", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "low", topTwoCandidates: candidates }),
      "anything",
      { disagreementResolution: { resolution, decisiveFactor: "reversibility" } },
    );
    // honest_failure has no answer — disagreement must not surface.
    expect(r.answer).toBeUndefined();
    expect(r.disagreement).toBeUndefined();
  });

  test("suppresses the block (no partial render) when sanitization would strip content", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({
        answerability: "qualified",
        topTwoCandidates: [
          { ...candidates[0], reasoning: "Performance is guaranteed for reversibility on this path." },
          candidates[1],
        ],
      }),
      "Renegotiate scope within three days.",
      { disagreementResolution: { resolution, decisiveFactor: "reversibility" } },
    );
    expect(r.disagreement).toBeUndefined();
  });

  test("suppresses the block when the resolution is vague", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "qualified", topTwoCandidates: candidates }),
      "Renegotiate scope within three days.",
      { disagreementResolution: { resolution: "Path A is stronger and feels right.", decisiveFactor: "reversibility" } },
    );
    expect(r.disagreement).toBeUndefined();
  });

  test("attaching disagreement does not downgrade publication tier", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "strong", topTwoCandidates: candidates }),
      "Renegotiate scope within three days, then revisit if the client refuses.",
      { disagreementResolution: { resolution, decisiveFactor: "reversibility" } },
    );
    expect(r.confidencePosture).toBe("strongly_supported");
    expect(r.disagreement).toBeDefined();
  });
});

describe("assembler — banned language regression test", () => {
  test("response containing a naked percentage is repaired in place (Task #1140)", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ supportSignals: ["Cohort accuracy is 95% in tests."] }),
      "answer text",
    );
    // Task #1140 changed the contract from NUKE to LOCAL REPAIR for naked
    // numeric estimates. The offending element survives but is rewritten
    // with an explicit `inferred estimate:` label so the contract holds.
    const joined = (r.whyImLeaningThisWay ?? []).join(" ");
    expect(joined).toMatch(/inferred estimate:\s*95\s?%/i);
    expect(joined).toContain("Cohort accuracy");
  });
});

// ─── Benchmark corpus alignment ───────────────────────────────────────────
type BenchCase = {
  id: string;
  recommendedBand: "low" | "qualified" | "strong";
  idealOutputBand: "low" | "qualified" | "strong";
};

const corpusPath = join(process.cwd(), "tests/benchmarks/output-corpus/walkthrough-v1.json");
const corpus = JSON.parse(readFileSync(corpusPath, "utf-8")) as { cases: BenchCase[] };

describe("benchmark corpus → response mode alignment", () => {
  for (const c of corpus.cases) {
    test(`${c.id} (${c.recommendedBand}) routes to the matching response mode`, () => {
      const mode = selectResponseMode(
        baseAssessment({ answerability: c.recommendedBand }),
      );
      const expected =
        c.recommendedBand === "low" ? "honest_failure"
        : c.recommendedBand === "qualified" ? "qualified"
        : "strong";
      expect(mode).toBe(expected);
    });
  }
});
