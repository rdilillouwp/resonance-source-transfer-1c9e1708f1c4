// Task #759 — routing-decision snapshot regression test.
//
// Asserts that for a fixed corpus of representative inputs, the Governor
// and its helpers produce routing decisions identical to the captured
// pre-consolidation baseline at:
//   server/__tests__/runtime/__fixtures__/governor-routing-baseline.json
//
// If any assertion here changes, the baseline must also be updated
// deliberately and the change called out in task notes — it represents a
// real behavior change, not a structural refactor side effect.
//
// In addition to the per-input snapshot checks, the test verifies the
// Governor's entry point (governorDetectRoute) runs end to end on a real
// input and yields a route attributed to authority "governor" — proving
// routing actually flows through the Governor rather than around it.

import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  classifyInput,
  preflightSufficiency,
  applyPreflightToTier,
  governorDetectRoute,
  registerLegacyRouteDelegates,
  type GovernorTier,
} from "../../lib/runtime/execution-governor";
import { classifyDecisionInput } from "../../lib/runtime/decision-route-authority";
import { classifyRouteFamily } from "../../lib/runtime/route-families";
import { routeCognitiveIntensity } from "../../lib/runtime/cognitive-router";

interface BaselineEntry {
  input: string;
  governorTier: GovernorTier;
  isDecision: boolean;
  decisionConfidence: string;
  routeFamily: string;
  cognitiveTier: string;
}

interface Baseline {
  schemaVersion: number;
  decisions: BaselineEntry[];
}

function loadBaseline(): Baseline {
  const path = join(__dirname, "__fixtures__", "governor-routing-baseline.json");
  const raw = readFileSync(path, "utf-8");
  return JSON.parse(raw) as Baseline;
}

function snapshot(input: string) {
  const cls = classifyInput(input);
  const pre = preflightSufficiency(input);
  const governorTier = applyPreflightToTier(pre, cls.tier);
  const decision = classifyDecisionInput(input);
  const family = classifyRouteFamily(input);
  const cognitive = routeCognitiveIntensity(governorTier, input);
  return {
    governorTier,
    isDecision: decision.isDecision,
    decisionConfidence: decision.confidence,
    routeFamily: family.routeFamily,
    cognitiveTier: cognitive.cognitiveTier,
  };
}

describe("Governor routing snapshot (Task #759 consolidation regression)", () => {
  const baseline = loadBaseline();

  it("baseline file is well-formed", () => {
    expect(baseline.schemaVersion).toBe(1);
    expect(baseline.decisions.length).toBeGreaterThanOrEqual(7);
  });

  for (const entry of baseline.decisions) {
    it(`matches baseline for: ${entry.input.slice(0, 60)}`, () => {
      const got = snapshot(entry.input);
      expect(got).toEqual({
        governorTier: entry.governorTier,
        isDecision: entry.isDecision,
        decisionConfidence: entry.decisionConfidence,
        routeFamily: entry.routeFamily,
        cognitiveTier: entry.cognitiveTier,
      });
    });
  }

  describe("Governor is the actual call path (not just exported)", () => {
    beforeAll(() => {
      // Register no-op legacy delegates so governorDetectRoute can run.
      // The point is to prove the Governor entry point owns the routing
      // pipeline — it accepts these as helpers, drives them, and stamps
      // its own authority on the result.
      registerLegacyRouteDelegates(
        (input, _ct, _at, _gc) => ({
          profile: "analysis",
          phaseIds: ["phase_1", "phase_2", "phase_3", "phase_5", "phase_6", "phase_24"],
          rationale: ["test stub legacy detect"],
          complexityTier: "standard",
          routeMutationLog: null,
          routeDepthLabel: "Standard Analysis",
        }),
        (_completedPhaseId, _spineOutput, _currentRoute, _completedPhaseIds) => ({
          added: [],
          removed: [],
          reasons: [],
        }),
        (currentRoute, _adaptation, _completedPhaseIds) => [...currentRoute],
      );
    });

    it("governorDetectRoute returns a route stamped with authority='governor'", () => {
      const result = governorDetectRoute(
        "Should I take the new job or stay where I am?",
        "interpretive",
        null,
        null,
      );
      expect(result.authority).toBe("governor");
      expect(result.phaseIds.length).toBeGreaterThan(0);
      expect(["LOW", "MEDIUM", "HIGH"]).toContain(result.tier);
      // Decision-route enforcement is owned by the Governor; this input
      // is decision-typed, so the Governor must mark it as such.
      expect(result.isDecisionSession).toBe(true);
    });
  });
});
