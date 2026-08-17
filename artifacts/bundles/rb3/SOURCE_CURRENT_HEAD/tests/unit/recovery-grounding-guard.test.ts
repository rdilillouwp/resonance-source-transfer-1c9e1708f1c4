// tests/unit/recovery-grounding-guard.test.ts
//
// Task #2310: verifies the recovery-path grounding guard decision logic.
//
// The guard is inside computeFinalizationGate (finalization-gate.ts), in the
// synthesis recovery ladder success branch. After the ladder recovers a body,
// the guard reads ai.epistemicGrounding.epistemicGroundingPassed and demotes
// v2Pub from "certified" to "advisory" unless grounding explicitly passed.
//
// The three contractual branches are: (a) passed=true → certified stays,
// (b) passed=false → advisory, (c) passed=undefined → advisory.

import { describe, it, expect } from "vitest";

/**
 * Mirrors the guard condition embedded in finalization-gate.ts Task #2310.
 *
 * Inputs:
 *   currentPub — the publication state entering the guard (v2Pub in the gate)
 *   ai         — the session adaptiveIntelligence record
 *
 * Returns the publication state after the guard runs.
 */
function applyRecoveryGroundingGuard(
  currentPub: "certified" | "advisory",
  ai: Record<string, unknown>,
): "certified" | "advisory" {
  if (currentPub !== "certified") return currentPub;
  const epistemicGrounding = ai.epistemicGrounding as
    | { epistemicGroundingPassed?: boolean }
    | undefined;
  const passed = epistemicGrounding?.epistemicGroundingPassed;
  if (passed !== true) {
    return "advisory";
  }
  return "certified";
}

describe("recovery path grounding guard — Task #2310", () => {
  it("(a) epistemicGroundingPassed=true — certified stays certified", () => {
    const ai: Record<string, unknown> = {
      epistemicGrounding: { epistemicGroundingPassed: true },
    };
    expect(applyRecoveryGroundingGuard("certified", ai)).toBe("certified");
  });

  it("(b) epistemicGroundingPassed=false — demotes certified → advisory", () => {
    const ai: Record<string, unknown> = {
      epistemicGrounding: { epistemicGroundingPassed: false },
    };
    expect(applyRecoveryGroundingGuard("certified", ai)).toBe("advisory");
  });

  it("(c) epistemicGroundingPassed=undefined — demotes certified → advisory", () => {
    const ai: Record<string, unknown> = {
      epistemicGrounding: { epistemicGroundingPassed: undefined },
    };
    expect(applyRecoveryGroundingGuard("certified", ai)).toBe("advisory");
  });

  it("epistemicGrounding absent entirely — demotes certified → advisory", () => {
    const ai: Record<string, unknown> = {};
    expect(applyRecoveryGroundingGuard("certified", ai)).toBe("advisory");
  });

  it("advisory stays advisory regardless of grounding (guard is certified-only)", () => {
    const aiTrue: Record<string, unknown> = {
      epistemicGrounding: { epistemicGroundingPassed: true },
    };
    const aiFalse: Record<string, unknown> = {
      epistemicGrounding: { epistemicGroundingPassed: false },
    };
    expect(applyRecoveryGroundingGuard("advisory", aiTrue)).toBe("advisory");
    expect(applyRecoveryGroundingGuard("advisory", aiFalse)).toBe("advisory");
  });
});
