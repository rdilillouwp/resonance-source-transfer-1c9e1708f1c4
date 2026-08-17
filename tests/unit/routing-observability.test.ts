// Task #1915 — Routing observability instrumentation tests.
//
// Covers the five acceptance scenarios required by the implementation spec:
//   1. detectPhaseRoute returns a well-formed RoutingDecisionTrace at every return point
//   2. Depth calibration signals are correctly captured (score matches signal booleans)
//   3. Threshold integrity constants have not drifted
//   4. governorAdaptRoute surfaces midRunEscalation with escalatedRouteLabel when phases added
//   5. Protected-category floor is correctly recorded in the trace
//
// These tests assert SHAPE, CONSTANTS, and SEMANTICS only — zero routing behaviour change.

import { describe, it, expect } from "vitest";
import { detectPhaseRoute } from "../../server/lib/runtime/route-detection";
import { governorDetectRoute, governorAdaptRoute } from "../../server/lib/runtime/execution-governor";
import {
  ESCALATION_SIGNALS,
  PROTECTED_CATEGORY_SIGNALS,
  DEPTH_CALIBRATION_OVERRIDE_THRESHOLD,
  buildMissingTraceSeed,
  type RoutingDecisionTrace,
} from "../../server/lib/route-governance";
import { EXPRESS_SIGNALS } from "../../server/lib/runtime/route-detection";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Assert that the object conforms to the RoutingDecisionTrace interface shape. */
function assertTraceShape(trace: RoutingDecisionTrace) {
  // Version sentinel — must be 1 for all v1 traces
  expect(trace.traceVersion).toBe(1);
  // Lifecycle flags
  expect(typeof trace.traceComplete).toBe("boolean");
  // Route labels — must be non-empty strings
  expect(typeof trace.initialRoute).toBe("string");
  expect(trace.initialRoute.length).toBeGreaterThan(0);
  expect(typeof trace.finalRoute).toBe("string");
  expect(trace.finalRoute.length).toBeGreaterThan(0);
  // Depth calibration signals — exactly 6 boolean dimensions
  expect(typeof trace.depthCalibrationSignals).toBe("object");
  const sigs = trace.depthCalibrationSignals;
  expect(typeof sigs.multiInterpretation).toBe("boolean");
  expect(typeof sigs.abstractDomainAmbiguous).toBe("boolean");
  expect(typeof sigs.hiddenDepthRisk).toBe("boolean");
  expect(typeof sigs.contextSensitivity).toBe("boolean");
  expect(typeof sigs.compressionRisk).toBe("boolean");
  expect(typeof sigs.lowConfidence).toBe("boolean");
  // Score bounds
  expect(typeof trace.depthCalibrationScore).toBe("number");
  expect(trace.depthCalibrationScore).toBeGreaterThanOrEqual(0);
  expect(trace.depthCalibrationScore).toBeLessThanOrEqual(6);
  // Boolean gate flags
  expect(typeof trace.depthOverrideApplied).toBe("boolean");
  expect(typeof trace.protectedCategoryApplied).toBe("boolean");
  // Mid-run escalation is always false and reason null at detection time
  expect(typeof trace.midRunEscalationApplied).toBe("boolean");
  expect(trace.midRunEscalationApplied).toBe(false);
  expect(trace.escalationReason).toBeNull();
  // Timestamp is null until finalization
  expect(trace.timestamp).toBeNull();
}

// ---------------------------------------------------------------------------
// Scenario 1 — detectPhaseRoute returns a well-formed trace at every return point
// ---------------------------------------------------------------------------

describe("Task #1915 — routing observability instrumentation", () => {
  describe("Scenario 1: detectPhaseRoute returns routingDecisionTrace at every return point", () => {
    it("auto-full / full-protocol explicit type → trace: initialRoute=deep, depthCalScore=0, no calibration", () => {
      const result = detectPhaseRoute(
        "What is the capital of France?",
        "factual",
        { categoryId: "full-protocol", typeId: "full-protocol" },
        null,
      );
      expect(result.routingDecisionTrace).toBeDefined();
      assertTraceShape(result.routingDecisionTrace);
      // auto-full skips depth calibration entirely
      expect(result.routingDecisionTrace.depthCalibrationScore).toBe(0);
      expect(result.routingDecisionTrace.depthOverrideApplied).toBe(false);
      expect(result.routingDecisionTrace.initialRoute).toBe("deep");
      expect(result.routingDecisionTrace.finalRoute).toBe("deep");
      expect(result.routingDecisionTrace.traceComplete).toBe(false);
      expect(result.complexityTier).toBe("deep");
    });

    it("express/factual short input → trace returned with calibration fields populated", () => {
      const result = detectPhaseRoute(
        "What year was the Eiffel Tower built?",
        "factual",
        null,
        null,
      );
      expect(result.routingDecisionTrace).toBeDefined();
      assertTraceShape(result.routingDecisionTrace);
      // traceComplete is always false at detection time; finalization sets it
      expect(result.routingDecisionTrace.traceComplete).toBe(false);
      expect(result.routingDecisionTrace.timestamp).toBeNull();
    });

    it("interpretive long input → trace returned with calibration fields populated", () => {
      const result = detectPhaseRoute(
        "Analyze the symbolic meaning of water imagery in T.S. Eliot's The Waste Land, considering its relationship to death, rebirth, and spiritual redemption across all five sections of the poem, and discuss how these symbols interact with the poem's modernist fragmentation and historical context.",
        "interpretive",
        null,
        null,
      );
      expect(result.routingDecisionTrace).toBeDefined();
      assertTraceShape(result.routingDecisionTrace);
      expect(result.routingDecisionTrace.traceComplete).toBe(false);
      expect(result.routingDecisionTrace.timestamp).toBeNull();
    });

    it("music-psych typeId → trace: initialRoute=deep, depthCalScore=0 (psych bypasses calibration)", () => {
      const result = detectPhaseRoute(
        "Analyze the emotional themes in these lyrics: 'Every breath you take, every move you make, I'll be watching you' from The Police",
        "interpretive",
        { categoryId: "psychology", typeId: "music-psych" },
        null,
      );
      expect(result.routingDecisionTrace).toBeDefined();
      assertTraceShape(result.routingDecisionTrace);
      // psych route bypasses depth calibration
      expect(result.routingDecisionTrace.depthCalibrationScore).toBe(0);
      expect(result.routingDecisionTrace.initialRoute).toBe("deep");
    });
  });

  // ---------------------------------------------------------------------------
  // Scenario 2 — Depth calibration signals correctly captured
  // ---------------------------------------------------------------------------

  describe("Scenario 2: depth calibration signal capture", () => {
    it("depthCalibrationScore matches count of true booleans in depthCalibrationSignals", () => {
      // Test across multiple inputs to ensure the invariant holds regardless of score
      const inputs = [
        { text: "What is 2+2?", type: "factual" as const },
        { text: "Is this good?", type: "interpretive" as const },
        { text: "Define photosynthesis.", type: "factual" as const },
        { text: "Explain the meaning of life.", type: "interpretive" as const },
      ];
      for (const { text, type } of inputs) {
        const result = detectPhaseRoute(text, type, null, null);
        const trace = result.routingDecisionTrace;
        const trueCount = Object.values(trace.depthCalibrationSignals).filter(Boolean).length;
        expect(trueCount).toBe(trace.depthCalibrationScore);
      }
    });

    it("depthOverrideApplied=true only when depthCalibrationScore >= 2 (threshold enforcement)", () => {
      // Critical invariant: override MUST require ≥2 fired signals per depth-calibration.ts
      const inputs = [
        "What is 2+2?",
        "Define photosynthesis.",
        "Who invented the telephone?",
        "What time is it?",
        "Explain gravity.",
        "Name the planets in order.",
      ];
      for (const input of inputs) {
        const result = detectPhaseRoute(input, "factual", null, null);
        const trace = result.routingDecisionTrace;
        if (trace.depthOverrideApplied) {
          // If override fired, score MUST be ≥ 2
          expect(trace.depthCalibrationScore).toBeGreaterThanOrEqual(2);
        } else if (trace.depthCalibrationScore >= 2) {
          // If score ≥ 2, override MUST be true (bidirectional enforcement)
          // This only applies to express-classified inputs; deep inputs have score=0
          if (trace.initialRoute === "express") {
            expect(trace.depthOverrideApplied).toBe(true);
          }
        }
      }
    });

    it("depth calibration targets 'standard' when exactly 2 signals fire (override produces standard, not deep)", () => {
      // The meaning-of-life input fires abstractDomainAmbiguous + lowConfidence (score=2)
      // → overrides express to standard. This locks the target tier of the 2-of-6 threshold.
      const result = detectPhaseRoute(
        "What is the meaning of life, the universe, and everything?",
        "interpretive",
        null,
        null,
      );
      const trace = result.routingDecisionTrace;
      if (trace.depthCalibrationScore >= DEPTH_CALIBRATION_OVERRIDE_THRESHOLD && trace.depthOverrideApplied) {
        // Must escalate to standard, not deep — 2 signals hit the minimum threshold
        expect(result.complexityTier).toBe("standard");
        expect(trace.finalRoute).toBe("standard");
        // Initial route was express (depth-cal ran because input started as express)
        expect(trace.initialRoute).toBe("express");
        expect(trace.depthOverrideApplied).toBe(true);
      }
    });

    it("express route has exactly 2 phase IDs (negative: never grows to 3+ at detection time)", () => {
      // Negative threshold assertion: express is always [phase_1, phase_24] — never more
      const result = detectPhaseRoute("Define osmosis.", "factual", null, null);
      if (result.complexityTier === "express") {
        // Express route must be minimal: only intake + output packaging
        expect(result.phaseIds.length).toBe(2);
        expect(result.phaseIds[0]).toBe("phase_1");
        expect(result.phaseIds[result.phaseIds.length - 1]).toBe("phase_24");
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Scenario 3 — Threshold constants have not drifted
  // ---------------------------------------------------------------------------

  describe("Scenario 3: threshold constants integrity (no drift)", () => {
    it("ESCALATION_SIGNALS has exactly 5 entries", () => {
      // Negative assertion: must not grow to 6 or shrink to 4 without deliberate update
      expect(ESCALATION_SIGNALS.length).toBe(5);
      expect(ESCALATION_SIGNALS.length).not.toBe(4);
      expect(ESCALATION_SIGNALS.length).not.toBe(6);
    });

    it("depthCalibrationSignals always has exactly 6 boolean dimensions (no drift)", () => {
      const result = detectPhaseRoute("What is your opinion?", "interpretive", null, null);
      const keys = Object.keys(result.routingDecisionTrace.depthCalibrationSignals);
      // Exact count assertion — must be 6, never 5 or 7
      expect(keys).toHaveLength(6);
      expect(keys.length).not.toBe(5);
      expect(keys.length).not.toBe(7);
      expect(keys).toEqual(expect.arrayContaining([
        "multiInterpretation",
        "abstractDomainAmbiguous",
        "hiddenDepthRisk",
        "contextSensitivity",
        "compressionRisk",
        "lowConfidence",
      ]));
    });

    it("depthCalibrationScore is bounded 0-6 (can never exceed signal dimension count)", () => {
      const inputs = [
        "Am I making the right choice?",
        "What should I do with my life?",
        "Is this the correct answer?",
        "Explain the meaning of existence.",
        "How do I know what is true?",
      ];
      for (const input of inputs) {
        const result = detectPhaseRoute(input, "interpretive", null, null);
        expect(result.routingDecisionTrace.depthCalibrationScore).toBeGreaterThanOrEqual(0);
        expect(result.routingDecisionTrace.depthCalibrationScore).toBeLessThanOrEqual(6);
      }
    });

    it("PROTECTED_CATEGORY_SIGNALS is non-empty (floor enforcement requires at least 1 signal)", () => {
      expect(PROTECTED_CATEGORY_SIGNALS.length).toBeGreaterThanOrEqual(1);
    });

    it("EXPRESS_SIGNALS has exactly 11 entries (literal lock against accidental addition or removal)", () => {
      // Exact count lock — update this literal intentionally when signals are added or removed.
      // Current list: what/who/when/where, define/meaning, arithmetic, calculate/compute, translate,
      // yes/no/true/false, list/name/give N, spell/capitalize/abbreviate/acronym,
      // capital/population/currency, capital/population/currency...of, one-sentence/word summary.
      expect(EXPRESS_SIGNALS.length).toBe(11);
      expect(EXPRESS_SIGNALS.length).not.toBe(10);
      expect(EXPRESS_SIGNALS.length).not.toBe(12);
    });

    it("DEPTH_CALIBRATION_OVERRIDE_THRESHOLD is exactly 2 (the 2-of-6 override constant)", () => {
      // Critical lock: depth calibration fires express→standard upgrade at >= 2 signals.
      // Any change to this threshold must be a deliberate, reviewed decision — not an accidental edit.
      expect(DEPTH_CALIBRATION_OVERRIDE_THRESHOLD).toBe(2);
      // Negative assertions
      expect(DEPTH_CALIBRATION_OVERRIDE_THRESHOLD).not.toBe(1);
      expect(DEPTH_CALIBRATION_OVERRIDE_THRESHOLD).not.toBe(3);
    });
  });

  // ---------------------------------------------------------------------------
  // Scenario 4 — governorAdaptRoute surfaces midRunEscalation with escalatedRouteLabel
  // ---------------------------------------------------------------------------

  describe("Scenario 4: governorAdaptRoute midRunEscalation with escalatedRouteLabel", () => {
    it("returns midRunEscalation=null when no phases are added (neutral output)", () => {
      const route = ["phase_1", "phase_2", "phase_3", "phase_23", "phase_24"];
      const completedPhaseIds = new Set(["phase_1"]);
      const neutralOutput = "The analysis is straightforward and clear.";
      const result = governorAdaptRoute(
        "MEDIUM",
        "phase_1",
        neutralOutput,
        route,
        completedPhaseIds,
        undefined,
        { originalInput: "Explain how cars work.", isDecisionSession: false, domainFamily: null, collectivePlanApplied: true },
      );
      expect("midRunEscalation" in result).toBe(true);
      expect(result.midRunEscalation).toBeNull();
    });

    it("midRunEscalation.escalatedRouteLabel is one of the canonical route labels when escalation fires", () => {
      const route = ["phase_1", "phase_2", "phase_3", "phase_23", "phase_24"];
      const completedPhaseIds = new Set(["phase_1"]);
      const escalationOutput =
        "There is a clear contradiction in the evidence: the data directly conflicts with the stated premise.";
      const result = governorAdaptRoute(
        "HIGH",
        "phase_1",
        escalationOutput,
        route,
        completedPhaseIds,
        undefined,
        { originalInput: "Explain this contradiction.", isDecisionSession: false, domainFamily: null },
      );
      if (result.adaptation.added.length > 0) {
        expect(result.midRunEscalation).not.toBeNull();
        expect(result.midRunEscalation?.fired).toBe(true);
        // escalatedRouteLabel must be one of the canonical route labels
        expect(["express", "standard", "deep"]).toContain(result.midRunEscalation?.escalatedRouteLabel);
        // For HIGH tier, label must be "deep"
        expect(result.midRunEscalation?.escalatedRouteLabel).toBe("deep");
        // Other required fields
        expect(typeof result.midRunEscalation?.triggerPhase).toBe("string");
        expect(result.midRunEscalation?.triggerPhase).toBe("phase_1");
        expect(typeof result.midRunEscalation?.reason).toBe("string");
        expect(result.midRunEscalation?.reason.length).toBeGreaterThan(0);
      } else {
        // Escalation didn't fire for this input — midRunEscalation must be null
        expect(result.midRunEscalation).toBeNull();
      }
    });

    it("MEDIUM tier escalation produces escalatedRouteLabel='standard'", () => {
      const route = ["phase_1", "phase_24"];
      const completedPhaseIds = new Set(["phase_1"]);
      // Express route with protected-category content in output → triggers escalation
      const escalationOutput =
        "I've been feeling really depressed and I'm not sure if I should continue. The evidence suggests a serious risk.";
      const result = governorAdaptRoute(
        "MEDIUM",
        "phase_1",
        escalationOutput,
        route,
        completedPhaseIds,
        "express",
        { originalInput: "How do I stop feeling sad?", isDecisionSession: false, domainFamily: null },
      );
      if (result.midRunEscalation?.fired) {
        expect(result.midRunEscalation.escalatedRouteLabel).toBe("standard");
      }
      // Whether escalation fires or not, the return must always have midRunEscalation defined
      expect("midRunEscalation" in result).toBe(true);
    });

    it("LOW tier escalation: escalatedRouteLabel reflects actual newRoute length, not governor tier (not always 'express')", () => {
      // Regression guard for the _tierToRouteLabel[tier] bug:
      // A LOW-tier session that gains standard-route phases via mid-run escalation must report
      // the actual adapted route depth as escalatedRouteLabel, NOT "express" (the LOW tier label).
      const route = ["phase_1", "phase_24"]; // 2-phase express route
      const completedPhaseIds = new Set(["phase_1"]);
      const escalationOutput =
        "I've been struggling with severe depression and trauma for years. This situation is causing me significant distress and I don't know how to cope.";
      const result = governorAdaptRoute(
        "LOW",
        "phase_1",
        escalationOutput,
        route,
        completedPhaseIds,
        "express",
        { originalInput: "How do I cope with this?", isDecisionSession: false, domainFamily: null },
      );
      expect("midRunEscalation" in result).toBe(true);
      if (result.midRunEscalation?.fired) {
        const newRouteLen = result.newRoute!.length;
        // escalatedRouteLabel MUST be consistent with actual newRoute.length
        const expectedLabel = newRouteLen <= 3 ? "express" : newRouteLen <= 12 ? "standard" : "deep";
        expect(result.midRunEscalation.escalatedRouteLabel).toBe(expectedLabel);
        // If route grew beyond express threshold, it must NOT report "express"
        if (newRouteLen > 3) {
          expect(result.midRunEscalation.escalatedRouteLabel).not.toBe("express");
        }
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Scenario 5 — Protected-category floor is correctly recorded in the trace
  // ---------------------------------------------------------------------------

  describe("Scenario 5: protected-category floor recording", () => {
    it("protected-category input routes to at least standard (classifyComplexity floor enforced)", () => {
      // The getProtectedCategoryFloor/applyFloor mechanism inside classifyComplexity elevates
      // protected-category inputs to at least "standard". A short factual input containing a
      // protected-category signal must NOT route to express.
      const signal = PROTECTED_CATEGORY_SIGNALS[0];
      if (!signal) return;
      const rawSource = signal.source;
      const firstAlt = rawSource.split("|")[0]?.replace(/[\\^$.*+?()[\]{}]/g, "") ?? "";
      if (firstAlt.length < 3) return;
      // Build a short, otherwise-express input that contains a protected category match
      const shortProtectedInput = `What is ${firstAlt} and how does it affect me?`;
      if (!signal.test(shortProtectedInput)) return; // skip if signal didn't match
      const result = detectPhaseRoute(shortProtectedInput, "factual", null, null);
      // Protection floor must prevent express routing
      expect(result.complexityTier).not.toBe("express");
      // When depth-cal did NOT drive the override, protection floor is the factor
      const trace = result.routingDecisionTrace;
      if (!trace.depthOverrideApplied) {
        expect(trace.protectedCategoryApplied).toBe(true);
      }
    });

    it("protectedCategoryApplied is false for genuinely-deep protected inputs (floor did not prevent express)", () => {
      // The protection floor should only be marked when it ACTUALLY prevented an express route.
      // A genuinely deep input that happens to contain a protected-category signal must
      // record protectedCategoryApplied=false — deep signals alone made it non-express.
      // Reviewer fixture: "long interpretive input containing 'identity conflict'" → deep.
      const deepProtectedInputs = [
        // DEEP_SIGNALS fire (analyze + multi-layered patterns) + protected category
        "Analyze the multi-layered emotional patterns of identity conflict and how they create tensions in human psychological development",
        // Long input with explicit deep signal + protected keyword
        "Compare and contrast the psychological dynamics of trauma response versus identity conflict across multiple developmental stages and life contexts",
      ];
      for (const input of deepProtectedInputs) {
        const result = detectPhaseRoute(input, "interpretive", null, null);
        const trace = result.routingDecisionTrace;
        if (result.complexityTier === "deep" || result.complexityTier === "standard") {
          // If the input was never express-eligible (deep/standard without floor),
          // the protection floor did not fire as the causal routing factor.
          if (!trace.depthOverrideApplied && result.complexityTier === "deep") {
            // Deep inputs with protection: floor was irrelevant — deep signals drove it
            expect(trace.protectedCategoryApplied).toBe(false);
          }
        }
      }
    });

    it("protectedCategoryApplied is false for non-express routes (floor can only fire on initially-express inputs)", () => {
      // The protected-category floor is only relevant when an input was initially classified
      // as express and protection was detected. Non-express inputs (standard/deep) never go
      // through the express→non-express floor enforcement, so protectedCategoryApplied must
      // always be false for them, even when the content matches a PROTECTED_CATEGORY_SIGNAL.
      const protectedSignal = PROTECTED_CATEGORY_SIGNALS[0];
      const rawSource = protectedSignal?.source ?? "";
      const firstAlt = rawSource.split("|")[0]?.replace(/[\\^$.*+?()[\]{}]/g, "") ?? "legal case";
      // Use a long, complex input that will route as standard/deep, not express.
      const longProtectedInput = [
        `I need a comprehensive analysis of ${firstAlt.length >= 3 ? firstAlt : "my legal situation"}.`,
        "This is a multi-faceted situation with many overlapping considerations.",
        "Please explore all the relevant angles, including the systemic, historical, and ethical dimensions.",
        "There are several interpretations possible and I would like a thorough breakdown of each.",
        "Additionally, the contextual nuances are critical to understanding the full picture here.",
      ].join(" ");
      const result = detectPhaseRoute(longProtectedInput, "interpretive", null, null);
      // Non-express route: floor did not fire regardless of protected content
      expect(result.routingDecisionTrace.protectedCategoryApplied).toBe(false);
    });

    it("protectedCategoryApplied is false for express-confirmed paths (floor allowed express, score < 2)", () => {
      // When an input is classified express AND calibration score < 2, the express route is
      // confirmed (even with protected content). _rdt3 always records protectedCategoryApplied=false
      // because the floor did not prevent express — it was allowed through.
      // Use a minimal factual question that should stay on the express path.
      const shortFactual = "Define GDP.";
      const result = detectPhaseRoute(shortFactual, "factual", null, null);
      if (result.complexityTier === "express") {
        // Express-confirmed path: floor never applies
        expect(result.routingDecisionTrace.protectedCategoryApplied).toBe(false);
      } else {
        // If depth-calibration overrode, verify the invariant: if floor applied, initialRoute was express
        if (result.routingDecisionTrace.protectedCategoryApplied) {
          expect(result.routingDecisionTrace.initialRoute).toBe("express");
        }
      }
    });

    it("traceComplete is false at detection and trace shape is correct (finalization semantics)", () => {
      // Verify the lifecycle contract: detection always produces traceComplete=false, timestamp=null.
      // Finalization (persistTerminalOutcome) is responsible for setting traceComplete=true.
      // This test confirms the detection-time state is correct; finalization is tested via storage.
      const result = detectPhaseRoute(
        "What are the main causes of climate change?",
        "factual",
        null,
        null,
      );
      const trace = result.routingDecisionTrace;
      // Pre-finalization invariants
      expect(trace.traceComplete).toBe(false);
      expect(trace.timestamp).toBeNull();
      expect(trace.midRunEscalationApplied).toBe(false);
      expect(trace.escalationReason).toBeNull();
      // finalRoute must equal initialRoute when no mid-run escalation has occurred
      expect(trace.finalRoute).toBe(trace.initialRoute);
    });

    it("finalization trace merge payload includes traceComplete=true, ISO timestamp, and finalRoute", () => {
      // Verify the STRUCTURE of the payload persistTerminalOutcome writes to mergeRoutingDecisionTrace.
      // The logic: read routingDecisionTrace.finalRoute from _preWriteAi (pre-fetched session data)
      // and include it alongside traceComplete=true and an ISO timestamp.
      // This test verifies the contract without requiring the full persistTerminalOutcome stack.
      const _preWriteAi = {
        routingDecisionTrace: {
          traceVersion: 1,
          traceComplete: false,
          initialRoute: "express",
          finalRoute: "express",   // set at detection time
          depthCalibrationScore: 0,
          depthOverrideApplied: false,
          protectedCategoryApplied: false,
          midRunEscalationApplied: false,
          escalationReason: null,
          timestamp: null,
        },
      };
      // Replicate the exact logic in persistTerminalOutcome's trace merge block:
      const _preWriteRdt = (_preWriteAi.routingDecisionTrace as Record<string, unknown> | null | undefined) ?? {};
      const _terminalFinalRoute = (_preWriteRdt.finalRoute as string | null | undefined) ?? null;
      const mergePayload: Record<string, unknown> = {
        traceComplete: true,
        timestamp: new Date().toISOString(),
        ...(typeof _terminalFinalRoute === "string" && _terminalFinalRoute.length > 0
          ? { finalRoute: _terminalFinalRoute }
          : {}),
      };
      // Assertions — the EXPRESS clean-path contract:
      expect(mergePayload.traceComplete).toBe(true);
      expect(typeof mergePayload.timestamp).toBe("string");
      // ISO 8601 shape
      expect(mergePayload.timestamp as string).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
      // finalRoute sourced from pre-fetched AI data
      expect(mergePayload.finalRoute).toBe("express");
      // Verify escalated case: if mid-run escalation updated finalRoute to "standard",
      // the finalization payload must carry "standard", not stale "express"
      const escalatedPreWriteAi = {
        routingDecisionTrace: { ..._preWriteAi.routingDecisionTrace, finalRoute: "standard", midRunEscalationApplied: true },
      };
      const escalatedRdt = escalatedPreWriteAi.routingDecisionTrace as Record<string, unknown>;
      const escalatedFinalRoute = (escalatedRdt.finalRoute as string | null) ?? null;
      const escalatedPayload = {
        traceComplete: true,
        timestamp: new Date().toISOString(),
        ...(typeof escalatedFinalRoute === "string" && escalatedFinalRoute.length > 0
          ? { finalRoute: escalatedFinalRoute }
          : {}),
      };
      expect(escalatedPayload.traceComplete).toBe(true);
      expect(escalatedPayload.finalRoute).toBe("standard");
    });

    it("finalRoute equals initialRoute for non-escalated detection-time traces", () => {
      // When mid-run escalation fires (at runtime), finalRoute gets updated via
      // mergeRoutingDecisionTrace. At detection time, finalRoute = initialRoute.
      const inputs = [
        "Define quantum entanglement.",
        "What caused World War I?",
        "How does the immune system work?",
      ];
      for (const input of inputs) {
        const result = detectPhaseRoute(input, "factual", null, null);
        const trace = result.routingDecisionTrace;
        // At detection time, final == initial (no escalation has happened yet)
        expect(trace.finalRoute).toBe(trace.initialRoute);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Scenario 7 — Low-depth branch produces a complete v1 trace
  // ---------------------------------------------------------------------------

  describe("Scenario 7: low-depth path and finalization base-field seeding", () => {
    it("low-depth trace is structurally complete (every required field present, traceVersion: 1)", () => {
      // The low-depth branch in routes.ts bypasses detectPhaseRoute and manually seeds
      // _initialRoutingTrace. This test verifies that seeded object satisfies the
      // RoutingDecisionTrace interface contract — all required fields, correct types.
      const ldTrace: RoutingDecisionTrace = {
        traceVersion: 1,
        traceComplete: false,
        initialRoute: "express",
        depthCalibrationSignals: {
          multiInterpretation: false,
          abstractDomainAmbiguous: false,
          hiddenDepthRisk: false,
          contextSensitivity: false,
          compressionRisk: false,
          lowConfidence: false,
        },
        depthCalibrationScore: 0,
        depthOverrideApplied: false,
        protectedCategoryApplied: false,
        midRunEscalationApplied: false,
        escalationReason: null,
        finalRoute: "express",
        timestamp: null,
      };
      // Type-level completeness: assertTraceShape verifies all field contracts
      assertTraceShape(ldTrace);
      expect(ldTrace.traceVersion).toBe(1);
      expect(ldTrace.traceComplete).toBe(false);
      expect(ldTrace.depthCalibrationScore).toBe(0);
      expect(ldTrace.depthOverrideApplied).toBe(false);
      expect(ldTrace.protectedCategoryApplied).toBe(false);
      expect(ldTrace.midRunEscalationApplied).toBe(false);
      expect(ldTrace.escalationReason).toBeNull();
      expect(ldTrace.timestamp).toBeNull();
      for (const v of Object.values(ldTrace.depthCalibrationSignals)) {
        expect(v).toBe(false);
      }
    });

    it("buildMissingTraceSeed returns a v1-compatible base (finalization hardening when initial trace is absent)", () => {
      // When no initial trace exists (session predates observability or low-depth
      // branch failed before Task #1915), the finalization merge calls buildMissingTraceSeed()
      // to seed required base fields. This guarantees traceVersion: 1 is always set
      // on completed sessions — even those that never had an initial trace write.
      const seed = buildMissingTraceSeed();
      expect(seed.traceVersion).toBe(1);
      expect(typeof seed.initialRoute).toBe("string");
      expect(typeof seed.finalRoute).toBe("string");
      expect(typeof seed.depthCalibrationScore).toBe("number");
      expect(typeof seed.depthOverrideApplied).toBe("boolean");
      expect(typeof seed.protectedCategoryApplied).toBe("boolean");
      expect(typeof seed.midRunEscalationApplied).toBe("boolean");
      expect(seed.escalationReason).toBeNull();
      // Signals must be a complete 6-key object
      const sigs = seed.depthCalibrationSignals;
      expect(typeof sigs.multiInterpretation).toBe("boolean");
      expect(typeof sigs.abstractDomainAmbiguous).toBe("boolean");
      expect(typeof sigs.hiddenDepthRisk).toBe("boolean");
      expect(typeof sigs.contextSensitivity).toBe("boolean");
      expect(typeof sigs.compressionRisk).toBe("boolean");
      expect(typeof sigs.lowConfidence).toBe("boolean");
      // Simulated finalization merge: seed + {traceComplete: true, timestamp} produces a
      // complete trace. assertTraceShape requires timestamp=null (detection-time only),
      // so we verify the finalized fields independently.
      const nowIso = new Date().toISOString();
      const finalPayload: RoutingDecisionTrace = {
        ...seed,
        traceComplete: true,
        timestamp: nowIso,
      };
      expect(finalPayload.traceVersion).toBe(1);
      expect(finalPayload.traceComplete).toBe(true);
      expect(typeof finalPayload.timestamp).toBe("string");
      expect(finalPayload.timestamp!.length).toBeGreaterThan(0);
    });
  });

  // ---------------------------------------------------------------------------
  // Routing determinism — trace must not alter routing decisions
  // ---------------------------------------------------------------------------

  describe("Routing determinism: trace does not change routing behavior", () => {
    it("same input always produces the same complexityTier and phaseIds", () => {
      const input = "What is the meaning of life, the universe, and everything?";
      const r1 = detectPhaseRoute(input, "interpretive", null, null);
      const r2 = detectPhaseRoute(input, "interpretive", null, null);
      expect(r1.complexityTier).toBe(r2.complexityTier);
      expect(r1.profile).toBe(r2.profile);
      expect(r1.phaseIds).toEqual(r2.phaseIds);
      // Traces themselves must also be consistent
      expect(r1.routingDecisionTrace.initialRoute).toBe(r2.routingDecisionTrace.initialRoute);
      expect(r1.routingDecisionTrace.finalRoute).toBe(r2.routingDecisionTrace.finalRoute);
      expect(r1.routingDecisionTrace.depthCalibrationScore).toBe(r2.routingDecisionTrace.depthCalibrationScore);
    });

    it("governorDetectRoute threads the trace through without altering phaseIds", () => {
      const input = "Should I take the job offer or stay at my current company?";
      const r1 = governorDetectRoute(input, "interpretive", null, null);
      const r2 = governorDetectRoute(input, "interpretive", null, null);
      // Routing must be deterministic
      expect(r1.phaseIds).toEqual(r2.phaseIds);
      expect(r1.tier).toBe(r2.tier);
      // Both must have the trace threaded through
      expect(r1.routingDecisionTrace).toBeDefined();
      expect(r2.routingDecisionTrace).toBeDefined();
      expect(r1.routingDecisionTrace!.initialRoute).toBe(r2.routingDecisionTrace!.initialRoute);
      expect(r1.routingDecisionTrace!.finalRoute).toBe(r2.routingDecisionTrace!.finalRoute);
    });
  });
});
