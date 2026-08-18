/**
 * Task #2376 — Session Execution Plan: regression tests.
 *
 * Covers: build+seal, hash validation, legacy adapter, plan-exclusive resolver path.
 */

import { describe, it, expect } from "vitest";
import {
  buildAndSealExecutionPlan,
  validateExecutionPlanHash,
  createLegacyExecutionPlanAdapter,
  resealExecutionPlanForRouteExtension,
} from "../../../server/lib/runtime/session-execution-plan";
import { resolveCanonicalRouteAuthority } from "../../../server/lib/runtime/phase-classification";
import type { SessionExecutionPlan } from "../../../server/lib/runtime/types";

// ── T1: buildAndSealExecutionPlan produces a plan with correct hash ──────────

describe("buildAndSealExecutionPlan", () => {
  it("T1: produces a frozen plan with a valid SHA-256 hash", () => {
    const plan = buildAndSealExecutionPlan({
      sessionId: 42,
      lockedRouteFamily: "strategic_decision",
      effectiveFamily: "strategic_decision",
      isDecisionRoute: true,
      isPersonalAdvisory: false,
      routeAuthoritySource: "lockedRouteFamily",
    });

    expect(plan.schemaVersion).toBe(1);
    expect(plan.sessionId).toBe(42);
    expect(plan.lockedRouteFamily).toBe("strategic_decision");
    expect(plan.isDecisionRoute).toBe(true);
    expect(plan.isPersonalAdvisory).toBe(false);
    expect(typeof plan.planHash).toBe("string");
    expect(plan.planHash.length).toBe(64); // SHA-256 hex = 64 chars
    expect(plan.routePolicy.certificationEligible).toBe(true);
    expect(plan.routePolicy.synthesisPolicy).toBe("full_ladder");
    expect(Object.isFrozen(plan)).toBe(true);
  });

  // T2: validateExecutionPlanHash returns true for an intact plan
  it("T2: validateExecutionPlanHash returns true for an unmodified plan", () => {
    const plan = buildAndSealExecutionPlan({
      sessionId: 99,
      lockedRouteFamily: "personal_advisory_reflection",
      effectiveFamily: "personal_advisory_reflection",
      isDecisionRoute: false,
      isPersonalAdvisory: true,
      routeAuthoritySource: "lockedRouteFamily",
    });

    expect(validateExecutionPlanHash(plan)).toBe(true);
  });

  // T3: validateExecutionPlanHash returns false when plan is tampered
  it("T3: validateExecutionPlanHash returns false for a tampered plan", () => {
    const plan = buildAndSealExecutionPlan({
      sessionId: 7,
      lockedRouteFamily: "strategic_decision",
      effectiveFamily: "strategic_decision",
      isDecisionRoute: true,
      isPersonalAdvisory: false,
      routeAuthoritySource: "lockedRouteFamily",
    });

    // Tamper: swap isDecisionRoute via a spread (bypassing freeze for test purposes)
    const tampered = { ...plan, isDecisionRoute: false } as SessionExecutionPlan;
    expect(validateExecutionPlanHash(tampered)).toBe(false);
  });

  // T4: validateExecutionPlanHash returns false for null/undefined
  it("T4: validateExecutionPlanHash returns false for null / undefined", () => {
    expect(validateExecutionPlanHash(null)).toBe(false);
    expect(validateExecutionPlanHash(undefined)).toBe(false);
  });

  it("reissues membership, prerequisites, budget accounting, and lineage for an additive revision", () => {
    const initial = buildAndSealExecutionPlan({
      sessionId: 101,
      lockedRouteFamily: "diagnostic_software_architecture",
      effectiveFamily: "diagnostic_software_architecture",
      isDecisionRoute: false,
      isPersonalAdvisory: false,
      routeAuthoritySource: "lockedRouteFamily",
      phaseRoute: ["phase_1", "phase_19", "phase_24"],
      preferredBudget: { maxCalls: 8, maxTimeMs: 120_000, source: "tier_budget" },
      featureEnabled: true,
      collectivePlanApplied: true,
    });

    const revised = resealExecutionPlanForRouteExtension(initial, {
      candidatePhaseIds: ["phase_1", "psych_1", "psych_2", "phase_19", "phase_24"],
      addedPhaseIds: ["psych_1", "psych_2"],
      reason: "Passed-phase evidence made the music-psych overlay material",
      sealedAt: "2026-08-17T12:00:00.000Z",
    });

    expect(validateExecutionPlanHash(revised)).toBe(true);
    expect(revised.planId).not.toBe(initial.planId);
    expect(revised.supersedesPlanId).toBe(initial.planId);
    expect(revised.planRevision).toBe(2);
    expect(revised.createdAt).toBe(initial.createdAt);
    expect(revised.sealedAt).toBe("2026-08-17T12:00:00.000Z");
    expect(revised.phaseRoute).toEqual(["phase_1", "psych_1", "psych_2", "phase_19", "phase_24"]);
    expect(revised.phaseEligibility.map((phase) => phase.eligibility)).toEqual([
      "required", "required", "required", "required", "required",
    ]);
    expect(revised.phaseEligibility.find((phase) => phase.phaseId === "psych_2")?.prerequisitePhaseIds)
      .toEqual(["psych_1"]);
    expect(revised.budgetAllocation?.maxCalls).toBeGreaterThanOrEqual(initial.budgetAllocation?.maxCalls ?? 0);
    expect(initial.phaseRoute).toEqual(["phase_1", "phase_19", "phase_24"]);
  });

  it("rejects an execution-plan revision that reorders sealed phases", () => {
    const initial = buildAndSealExecutionPlan({
      sessionId: 102,
      lockedRouteFamily: "research_analysis_evidence",
      effectiveFamily: "research_analysis_evidence",
      isDecisionRoute: false,
      isPersonalAdvisory: false,
      routeAuthoritySource: "lockedRouteFamily",
      phaseRoute: ["phase_1", "phase_19", "phase_24"],
      featureEnabled: true,
      collectivePlanApplied: true,
    });

    expect(() => resealExecutionPlanForRouteExtension(initial, {
      candidatePhaseIds: ["phase_19", "phase_1", "psych_1", "phase_24"],
      addedPhaseIds: ["psych_1"],
      reason: "test",
    })).toThrow("removed or reordered sealed phases");
  });

  it("promotes an expanded express plan to required collective eligibility", () => {
    const express = buildAndSealExecutionPlan({
      sessionId: 103,
      lockedRouteFamily: "personal_advisory_reflection",
      effectiveFamily: "personal_advisory_reflection",
      isDecisionRoute: false,
      isPersonalAdvisory: true,
      routeAuthoritySource: "lockedRouteFamily",
      phaseRoute: ["phase_1", "phase_24"],
      preferredBudget: { maxCalls: 8, maxTimeMs: 120_000, source: "route_override" },
      featureEnabled: true,
      collectivePlanApplied: false,
    });

    const expanded = resealExecutionPlanForRouteExtension(express, {
      candidatePhaseIds: ["phase_1", "phase_7", "phase_24"],
      addedPhaseIds: ["phase_7"],
      reason: "Intake revealed a non-atomic deliverable",
      collectivePlanApplied: true,
    });

    expect(expanded.budgetPolicy?.collectivePlanApplied).toBe(true);
    expect(expanded.phaseEligibility.find((phase) => phase.phaseId === "phase_7")?.eligibility)
      .toBe("required");
    expect(validateExecutionPlanHash(expanded)).toBe(true);
  });
});

// ── createLegacyExecutionPlanAdapter ────────────────────────────────────────

describe("createLegacyExecutionPlanAdapter", () => {
  // T5: uses lockedRouteFamily when present
  it("T5: uses lockedRouteFamily as the canonical family when present", () => {
    const plan = createLegacyExecutionPlanAdapter({
      sessionId: 1,
      lockedRouteFamily: "personal_decision",
      domainFamily: "decision_ethics_tradeoff",
      routeProfile: "decision",
      isDecisionSession: false,
    });

    expect(plan.lockedRouteFamily).toBe("personal_decision");
    expect(plan.routeAuthoritySource).toBe("lockedRouteFamily");
    expect(validateExecutionPlanHash(plan)).toBe(true);
  });

  // T6: PAR adapter produces isPersonalAdvisory=true
  it("T6: produces isPersonalAdvisory=true for personal_advisory_reflection sessions", () => {
    const plan = createLegacyExecutionPlanAdapter({
      sessionId: 2,
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
    });

    expect(plan.isPersonalAdvisory).toBe(true);
    expect(plan.isDecisionRoute).toBe(false);
    expect(plan.routePolicy.synthesisPolicy).toBe("bounded_retry");
    expect(plan.routePolicy.certificationEligible).toBe(false);
    expect(plan.routePolicy.advisoryRecoveryEnabled).toBe(true);
    expect(validateExecutionPlanHash(plan)).toBe(true);
  });
});

// ── resolveCanonicalRouteAuthority — plan-exclusive path ────────────────────

describe("resolveCanonicalRouteAuthority with executionPlan", () => {
  // T7: valid plan takes the plan-exclusive path and returns plan authority
  it("T7: a valid executionPlan produces source='execution_plan' and ignores fallback signals", () => {
    const plan = buildAndSealExecutionPlan({
      sessionId: 5,
      lockedRouteFamily: "personal_advisory_reflection",
      effectiveFamily: "personal_advisory_reflection",
      isDecisionRoute: false,
      isPersonalAdvisory: true,
      routeAuthoritySource: "lockedRouteFamily",
    });

    // Pass a CONTRADICTING lockedRouteFamily — the plan must win
    const authority = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "strategic_decision",
      isDecisionSession: true,
      executionPlan: plan,
    });

    expect(authority.source).toBe("execution_plan");
    expect(authority.routeAuthoritySource).toBe("execution_plan");
    expect(authority.isDecisionRoute).toBe(false);
    expect(authority.isPersonalAdvisory).toBe(true);
    expect(authority.effectiveFamily).toBe("personal_advisory_reflection");
    expect(authority.conflictDetected).toBe(false);
  });

  // T8: an invalid-hash plan falls through to legacy resolution
  it("T8: a tampered plan falls back to legacy lockedRouteFamily resolution", () => {
    const plan = buildAndSealExecutionPlan({
      sessionId: 6,
      lockedRouteFamily: "personal_advisory_reflection",
      effectiveFamily: "personal_advisory_reflection",
      isDecisionRoute: false,
      isPersonalAdvisory: true,
      routeAuthoritySource: "lockedRouteFamily",
    });

    const tampered = { ...plan, isDecisionRoute: true } as SessionExecutionPlan;

    // Legacy signals: decision route, no lockedRouteFamily
    const authority = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "strategic_decision",
      isDecisionSession: false,
      executionPlan: tampered,
    });

    // Tampered plan is rejected; falls back to lockedRouteFamily signal
    expect(authority.source).toBe("lockedRouteFamily");
    expect(authority.effectiveFamily).toBe("strategic_decision");
    expect(authority.isDecisionRoute).toBe(true);
  });
});
