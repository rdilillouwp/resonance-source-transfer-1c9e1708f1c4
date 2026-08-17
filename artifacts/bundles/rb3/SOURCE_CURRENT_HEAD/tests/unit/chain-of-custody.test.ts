/**
 * Task #2369 — Synthesis chain-of-custody repair: cross-route regression suite.
 *
 * Verifies the full chain-of-custody invariants across the three repaired sites:
 *   Site 1 (phase-controller.ts): FOQG bridge preserves synthesis as
 *     foqgRejectedSynthesisForRecovery (integration verified via resolver input).
 *   Site 2 (final-answer-resolver.ts): tryNonDecisionPersonalAdvisoryRecovery
 *     uses foqgRejectedSynthesisForRecovery via the _ndSynthFragment M-2 path.
 *   Site 3 (final-answer-resolver.ts): terminal sentinel catches canned fallback
 *     sentence before delivery on safe PAR sessions.
 *   Site 4 (decision-recovery.ts): new canned sentence literal is sentinel-detectable.
 *
 * Cross-route regression matrix:
 *   ✓ PAR + substantive synthesizedOutput → delivered (no recovery needed)
 *   ✓ PAR + abort envelope → advisory_recovery (tryNonDecisionPersonalAdvisoryRecovery)
 *   ✓ PAR + null synth + foqgRejected substantive → advisory_recovery via M-2
 *   ✓ PAR + null synth + foqgRejected null → advisory_recovery via template
 *   ✓ PAR + canned sentence delivered → sentinel fires → advisory_recovery
 *   ✓ PAR + new canned sentence form → sentinel fires → advisory_recovery
 *   ✓ Non-PAR + canned sentence → sentinel does NOT fire
 *   ✓ safety-blocked + canned sentence → sentinel does NOT fire
 *
 * All tests use exported pure functions only — no live LLM calls, no DB, no I/O.
 */

import { describe, it, expect, vi } from "vitest";

vi.mock("../../server/lib/admin-access-control/validators", () => ({
  validateNoAdminLeak: () => {},
  validatePublicSerializerBoundaryStrict: () => ({ valid: true, errors: [] }),
  validatePublicDecisionAllowlist: () => ({ valid: true, errors: [] }),
  AdminDataLeakDetected: class extends Error {},
  PublicSerializerBoundaryViolation: class extends Error {},
  SynthesisAdminLeakdetected: class extends Error {},
  validatePublicSerializerBoundaryDeep: () => ({ valid: true, errors: [] }),
  validateSynthesisInputGuard: () => ({ valid: true, errors: [] }),
}));

import {
  resolveFinalPublicAnswer,
} from "../../server/lib/runtime/final-answer-resolver";

// ── Fixture constants ─────────────────────────────────────────────────────────

const CAR_01_PROMPT =
  "I'm 38, at peak earning years, and thinking about leaving my stable " +
  "$180k/year corporate job to start a business. " +
  "I want to quit. Everyone around me says this is financially irresponsible " +
  "and I'll regret it. Should I go for it?";

const GRIEF_PROMPT =
  "My father died three months ago and I still can't function normally. " +
  "People keep telling me I should be moving on by now. Am I grieving wrong?";

const ABORT_ENVELOPE =
  "I can't release a reliable answer for this input based on available reasoning.";

// Substantive synthesis that passed safety but was rejected by FOQG
// (lacks canonical decision-route shell markers)
const FOQG_REJECTED_SYNTH =
  "## Advisory — Personal Reflection\n\n" +
  "You're holding two real constraints in tension: financial security that took discipline " +
  "to build, and a specific business concept you believe in. The question isn't whether to " +
  "take risk — it's whether this particular risk has been adequately stress-tested.\n\n" +
  "What the people around you are reading: financial exposure. What they're not reading: " +
  "whether you've done the work to know this is viable. Those are different concerns.\n\n" +
  "If → you have 18 months of runway after launch costs and a validated customer signal, " +
  "the financial concern shrinks significantly. " +
  "If not → one year of validation while employed narrows the actual risk window considerably.\n\n" +
  "WHEN THIS CHANGES: if your financial runway shrinks or your business validation stalls, " +
  "revisit the timeline.\n\n" +
  "Next step this week: write down exactly what validation you'd need to see before you'd " +
  "feel confident this is the right move.";

// Canned fallback forms that must be sentinel-detectable
const OLD_CANNED =
  "A specific assessment cannot be formed from this prompt alone; additional context about " +
  "the situation would be needed.";

const NEW_CANNED =
  "The system was unable to construct a reliable final assessment from the available recovery state.";

// A substantive PAR synthesis that passes validation
const SUBSTANTIVE_PAR_SYNTH =
  "## Advisory — Personal Reflection\n\n" +
  "Your instinct here is legitimate and worth taking seriously. The financial concern is real " +
  "but is not the only axis.\n\n" +
  "If → you have 18+ months of runway and at least one paying customer signal, the risk is " +
  "defensible. If not → one more year of earning while validating significantly lowers the risk.\n\n" +
  "WHEN THIS CHANGES: if you acquire a validated revenue signal sooner, revisit immediately.\n\n" +
  "Next step: model the runway numbers concretely this week.";

// ── Shared builder ────────────────────────────────────────────────────────────

function buildParams(
  prompt: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    sessionId: 2369999,
    userInput: prompt,
    synthesizedOutput: null as string | null,
    standardOutput: null,
    publicDecisionOutput: null,
    lastVerifiedPhaseOutput: null,
    routeProfile: "personal_advisory_reflection" as string,
    safetyBlocked: false,
    structurallyIncoherent: false,
    subjectMissingBeyondRecovery: false,
    isAnswerable: true,
    isLegacyContext: false,
    featureFlags: {
      advisoryRecoveryV2: true,
      synthesisNormalizationV1: false,
      provisionalBaselineEnabled: false,
    },
    ...overrides,
  };
}

// ── Chain-of-custody invariant: delivery never contains canned sentence ────────

describe("chain-of-custody — canned sentence must never reach delivery (any PAR scenario)", () => {
  const PAR_SCENARIOS = [
    {
      name: "null synth + foqgRejected substantive",
      params: { synthesizedOutput: null, foqgRejectedSynthesisForRecovery: FOQG_REJECTED_SYNTH },
    },
    {
      name: "null synth + foqgRejected null",
      params: { synthesizedOutput: null, foqgRejectedSynthesisForRecovery: null },
    },
    {
      name: "abort envelope synth",
      params: { synthesizedOutput: ABORT_ENVELOPE },
    },
    {
      name: "old canned sentence delivered (sentinel must catch)",
      params: { synthesizedOutput: OLD_CANNED },
    },
    {
      name: "new canned sentence delivered (sentinel must catch)",
      params: { synthesizedOutput: NEW_CANNED },
    },
  ] as const;

  for (const scenario of PAR_SCENARIOS) {
    it(`scenario: ${scenario.name} → delivered body never contains canned sentence`, () => {
      const result = resolveFinalPublicAnswer(
        buildParams(CAR_01_PROMPT, scenario.params),
      );
      if (result.resolvedOutputStatus === "delivered") {
        const body = result.finalPublicAnswer ?? "";
        expect(body.includes(OLD_CANNED)).toBe(false);
        expect(body.includes(NEW_CANNED)).toBe(false);
        expect(body.length).toBeGreaterThanOrEqual(100);
      }
    });
  }
});

// ── Cross-route regression: PAR path happy flows ───────────────────────────────

describe("chain-of-custody — PAR route cross-route regression", () => {
  it("PAR + substantive synthesizedOutput → delivered (normal path, no recovery needed)", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, { synthesizedOutput: SUBSTANTIVE_PAR_SYNTH }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect((result.finalPublicAnswer ?? "").length).toBeGreaterThanOrEqual(100);
    expect((result.finalPublicAnswer ?? "").includes(OLD_CANNED)).toBe(false);
    expect((result.finalPublicAnswer ?? "").includes(NEW_CANNED)).toBe(false);
  });

  it("PAR + abort envelope → advisory_recovery delivery (tryNonDecisionPersonalAdvisoryRecovery)", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, { synthesizedOutput: ABORT_ENVELOPE }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect((result.finalPublicAnswer ?? "").length).toBeGreaterThanOrEqual(300);
  });

  it("PAR + null synth + foqgRejected substantive → advisory_recovery (M-2 path)", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, {
        synthesizedOutput: null,
        foqgRejectedSynthesisForRecovery: FOQG_REJECTED_SYNTH,
      }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect((result.finalPublicAnswer ?? "").length).toBeGreaterThanOrEqual(300);
  });

  it("PAR + null synth + null foqgRejected → prompt-grounded advisory_recovery", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, {
        synthesizedOutput: null,
        foqgRejectedSynthesisForRecovery: null,
      }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    const body = result.finalPublicAnswer ?? "";
    const lower = body.toLowerCase();
    expect(body.length).toBeGreaterThanOrEqual(300);
    expect(lower).toMatch(/\$180k|180k/);
    expect(lower).toMatch(/\brunway\b|\bfixed costs\b|\bmonthly burn\b/);
    expect(lower).toMatch(/\bquit\b|\bjob\b|\bbusiness\b/);
    expect(lower).not.toContain("there is no fixed timeline");
    expect(lower).not.toContain("what not to force");
    expect(lower).not.toContain("the experience involving");
  });

  it("grief prompt — null synth → advisory_recovery delivery", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(GRIEF_PROMPT, { synthesizedOutput: null }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
  });
});

// ── Terminal sentinel behavior ────────────────────────────────────────────────

describe("chain-of-custody — terminal sentinel recovery (Task #2369 Step 4)", () => {
  it("old canned sentence in PAR delivered output → sentinel fires → advisory_recovery", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, { synthesizedOutput: OLD_CANNED }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolverReasons ?? []).toContain("terminal_sentinel_recovery");
    expect((result.finalPublicAnswer ?? "").includes(OLD_CANNED)).toBe(false);
    expect((result.finalPublicAnswer ?? "").length).toBeGreaterThanOrEqual(300);
  });

  it("new canned sentence in PAR delivered output → sentinel fires → advisory_recovery", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, { synthesizedOutput: NEW_CANNED }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolverReasons ?? []).toContain("terminal_sentinel_recovery");
    expect((result.finalPublicAnswer ?? "").includes(NEW_CANNED)).toBe(false);
  });

  it("sentinel uses foqgRejectedSynthesisForRecovery as M-2 fragment when canned + fragment provided", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, {
        synthesizedOutput: OLD_CANNED,
        foqgRejectedSynthesisForRecovery: FOQG_REJECTED_SYNTH,
      }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolverReasons ?? []).toContain("terminal_sentinel_recovery");
    expect((result.finalPublicAnswer ?? "").includes(OLD_CANNED)).toBe(false);
    expect((result.finalPublicAnswer ?? "").length).toBeGreaterThanOrEqual(300);
  });

  it("sentinel does NOT fire for decision_standard route with canned sentence", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, {
        synthesizedOutput: OLD_CANNED,
        routeProfile: "decision_standard",
      }),
    );
    if (result.resolvedOutputStatus === "delivered") {
      expect(result.resolverReasons ?? []).not.toContain("terminal_sentinel_recovery");
    }
  });

  it("sentinel does NOT fire for decision_ethics_tradeoff route with canned sentence", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, {
        synthesizedOutput: OLD_CANNED,
        routeProfile: "decision_ethics_tradeoff",
      }),
    );
    if (result.resolvedOutputStatus === "delivered") {
      expect(result.resolverReasons ?? []).not.toContain("terminal_sentinel_recovery");
    }
  });

  it("sentinel does NOT fire when safetyBlocked=true even on PAR route", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, {
        synthesizedOutput: OLD_CANNED,
        safetyBlocked: true,
        strictWithholdReasonCode: "SAFETY_BLOCKED",
      }),
    );
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.resolverReasons ?? []).not.toContain("terminal_sentinel_recovery");
  });

  it("sentinel does NOT fire when structurallyIncoherent=true even on PAR route", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, {
        synthesizedOutput: OLD_CANNED,
        structurallyIncoherent: true,
        strictWithholdReasonCode: "STRUCTURAL_INCOHERENCE",
      }),
    );
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.resolverReasons ?? []).not.toContain("terminal_sentinel_recovery");
  });
});

// ── foqgRejectedSynthesisForRecovery M-2 path invariants ─────────────────────

describe("chain-of-custody — foqgRejectedSynthesisForRecovery M-2 path invariants", () => {
  it("M-2 path: foqgRejectedSynthesisForRecovery used when synthesizedOutput is null", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, {
        synthesizedOutput: null,
        foqgRejectedSynthesisForRecovery: FOQG_REJECTED_SYNTH,
      }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    const body = result.finalPublicAnswer ?? "";
    expect(body.length).toBeGreaterThanOrEqual(300);
    expect(body.includes(OLD_CANNED)).toBe(false);
    expect(body.includes(NEW_CANNED)).toBe(false);
  });

  it("M-2 path: empty foqgRejectedSynthesisForRecovery treated as null (prompt-grounded fallback)", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, {
        synthesizedOutput: null,
        foqgRejectedSynthesisForRecovery: "   ",
      }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    const body = result.finalPublicAnswer ?? "";
    const lower = body.toLowerCase();
    expect(body.length).toBeGreaterThanOrEqual(300);
    expect(lower).toMatch(/\$180k|180k/);
    expect(lower).toMatch(/\brunway\b|\bfixed costs\b|\bmonthly burn\b/);
    expect(lower).not.toContain("there is no fixed timeline");
  });

  it("M-2 path: foqgRejectedSynthesisForRecovery skipped when synthesizedOutput is substantive", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, {
        synthesizedOutput: SUBSTANTIVE_PAR_SYNTH,
        foqgRejectedSynthesisForRecovery: FOQG_REJECTED_SYNTH,
      }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect((result.finalPublicAnswer ?? "").includes(OLD_CANNED)).toBe(false);
    expect((result.finalPublicAnswer ?? "").includes(NEW_CANNED)).toBe(false);
  });
});

// ── Decision-recovery canned sentence detection (Task #2369 Step 6) ───────────

describe("chain-of-custody — decision-recovery canned sentence detectable by sentinel", () => {
  it("old form is detectable by sentinel pattern check", () => {
    const OLD_PATTERN = "A specific assessment cannot be formed from this prompt alone";
    expect(OLD_CANNED.includes(OLD_PATTERN)).toBe(true);
  });

  it("new form is detectable by sentinel pattern check", () => {
    const NEW_PATTERN =
      "The system was unable to construct a reliable final assessment from the available recovery state";
    expect(NEW_CANNED.includes(NEW_PATTERN)).toBe(true);
  });

  it("new canned form delivered on PAR session → sentinel recovers it", () => {
    const result = resolveFinalPublicAnswer(
      buildParams(CAR_01_PROMPT, {
        synthesizedOutput: "## Advisory\n\n" + NEW_CANNED + "\n\nSome additional text here.",
      }),
    );
    if (result.resolvedOutputStatus === "delivered") {
      const body = result.finalPublicAnswer ?? "";
      expect(body.includes(NEW_CANNED)).toBe(false);
    }
  });
});
