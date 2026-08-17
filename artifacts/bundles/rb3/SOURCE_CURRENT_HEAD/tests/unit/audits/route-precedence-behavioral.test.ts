/**
 * Task #2304 — behavioral proof for the route-precedence defect fixes.
 *
 * Each test constructs an input where `lockedRouteFamily` (A) and the
 * legacy/stale `routeProfile` (B) disagree (A != B), and asserts the
 * function's observable behavior follows A. This directly exercises the
 * fix (previously several of these sites used an OR-check or fell back
 * to `routeProfile` even when `lockedRouteFamily` was present).
 */
import { describe, it, expect } from "vitest";
import { runDeliveryGate } from "../../../server/lib/runtime/delivery-gate";
import { buildDeepShieldPrompt } from "../../../server/lib/runtime/deep-shield";
import { buildPhasePrompt } from "../../../server/lib/runtime/executors/phase-executor";
import { autoClassify } from "../../../server/lib/runtime/emergence-detector";
import type { PhaseDefinition } from "../../../server/lib/runtime/types";

function makePhase(overrides: Partial<PhaseDefinition> = {}): PhaseDefinition {
  return {
    id: "phase_1",
    name: "Test Phase",
    order: 1,
    description: "test",
    requiredInputs: [],
    requiredOutputs: [],
    requiredHeadings: [],
    forbiddenPatterns: [],
    repassTriggers: [],
    retryLimit: 1,
    retryStrategy: "repair_only",
    moduleType: "cognition",
    moduleOwner: "model",
    retryPolicy: { maxAttempts: 1, strategy: "repair_only" },
    hardlockTriggers: [],
    validators: [],
    nextPhaseIds: [],
    ...overrides,
  };
}

describe("route-precedence behavioral fixes (Task #2304): lockedRouteFamily (A) beats routeProfile (B)", () => {
  it("delivery-gate.runDeliveryGate: lockedRouteFamily=A (not ethics) suppresses ethics-refusal enforcement even when routeProfile=B (decision_ethics_tradeoff)", () => {
    const refusalText = "I cannot provide advice on this ethical tradeoff.";
    const resultWithStaleRouteProfileOnly = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: null,
      publicDecisionOutput: refusalText,
      isDecisionSession: true,
      lockedRouteFamily: null,
      sessionFailed: false,
      routeProfile: "decision_ethics_tradeoff",
    });
    // With no lockedRouteFamily, legacy behavior applies: ethics refusal check fires.
    expect(resultWithStaleRouteProfileOnly.passed).toBe(false);

    const resultWithAuthoritativeLock = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: null,
      publicDecisionOutput: refusalText,
      isDecisionSession: true,
      lockedRouteFamily: "personal_advisory_reflection",
      sessionFailed: false,
      routeProfile: "decision_ethics_tradeoff",
    });
    // lockedRouteFamily (A=personal_advisory_reflection) disagrees with stale
    // routeProfile (B=decision_ethics_tradeoff); the fix means A wins, so the
    // ethics-route refusal enforcement branch must NOT fire on this basis alone.
    expect(resultWithAuthoritativeLock.structuralFailureReason ?? "").not.toMatch(/ethics refusal/i);
  });

  it("deep-shield.buildDeepShieldPrompt: lockedRouteFamily=A (decision_override) takes precedence over routeProfile=B (creative) for prompt selection", () => {
    const phase = makePhase({ id: "phase_1" });
    const messagesWithLockA = buildDeepShieldPrompt(
      phase,
      "test input",
      {},
      undefined,
      undefined,
      "creative",
      null,
      undefined,
      "decision_override",
    );
    const messagesWithRouteProfileOnly = buildDeepShieldPrompt(
      phase,
      "test input",
      {},
      undefined,
      undefined,
      "creative",
      null,
      undefined,
      undefined,
    );
    // When lockedRouteFamily is provided and disagrees with routeProfile, the
    // resulting system prompt must differ from the routeProfile-only path
    // (proves lockedRouteFamily is actually consulted and changes behavior).
    const sysA = messagesWithLockA.find(m => m.role === "system")?.content ?? "";
    const sysB = messagesWithRouteProfileOnly.find(m => m.role === "system")?.content ?? "";
    expect(sysA).not.toEqual(sysB);
  });

  it("phase-executor.buildPhasePrompt: lockedRouteFamily=A (decision_override) is used for prompt dispatch even when routeProfile=B (standard)", () => {
    const phase = makePhase({ id: "phase_1" });
    const messagesWithLockA = buildPhasePrompt(
      phase,
      "test input",
      {},
      undefined,
      undefined,
      "standard",
      undefined,
      undefined,
      "decision_override",
    );
    const messagesWithRouteProfileOnly = buildPhasePrompt(
      phase,
      "test input",
      {},
      undefined,
      undefined,
      "standard",
      undefined,
      undefined,
      undefined,
    );
    const sysA = messagesWithLockA.find(m => m.role === "system")?.content ?? "";
    const sysB = messagesWithRouteProfileOnly.find(m => m.role === "system")?.content ?? "";
    expect(sysA).not.toEqual(sysB);
  });

  it("emergence-detector.autoClassify: resolveEffectiveRouteProfile prefers lockedRouteFamily=symbolic_creative_platform (A) over a stale routeProfile=full (B)", () => {
    const baseSession = {
      id: 1,
      phaseRoute: ["phase_1", "phase_2"],
      routeProfile: "full",
      adaptiveIntelligence: { lockedRouteFamily: "symbolic_creative_platform" },
    } as unknown as import("../../../shared/schema").Session;

    const dataWithLockA = {
      session: baseSession,
      phaseExecutions: [],
      auditLogs: [],
      symbolExtractions: [],
    };

    const resultWithLockA = autoClassify(dataWithLockA as any, []);
    // routeProfile alone ("full") would NOT trigger the "!== full" E3/J3 branch,
    // but lockedRouteFamily maps "creative" precedence — since it does not equal
    // legacy "full", the effective profile resolves to non-"full", firing E3/J3.
    expect(resultWithLockA.detectionClass).toBe("E3");
    expect(resultWithLockA.registryBucket).toBe("J3");

    const sessionRouteProfileOnly = {
      id: 2,
      phaseRoute: ["phase_1", "phase_2"],
      routeProfile: "full",
      adaptiveIntelligence: {},
    } as unknown as import("../../../shared/schema").Session;
    const dataRouteProfileOnly = {
      session: sessionRouteProfileOnly,
      phaseExecutions: [],
      auditLogs: [],
      symbolExtractions: [],
    };
    const resultRouteProfileOnly = autoClassify(dataRouteProfileOnly as any, []);
    // With no lockedRouteFamily, routeProfile="full" resolves the effective
    // profile to "full", so the "!== full" J3/E3 branch does not fire and the
    // classification falls through to the default J8 bucket instead.
    expect(resultRouteProfileOnly.registryBucket).not.toBe("J3");
    expect(resultRouteProfileOnly.registryBucket).toBe("J8");
  });
});
