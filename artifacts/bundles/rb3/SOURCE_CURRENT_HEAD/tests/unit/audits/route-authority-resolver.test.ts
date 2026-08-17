/**
 * Task #2356 — Route authority resolver invariant tests.
 *
 * Five invariant cases that verify resolveCanonicalRouteAuthority and
 * reconcileEffectiveFamilyConsistency behave exactly as specified:
 *
 *   1. lockedRouteFamily wins over domainFamily and routeProfile
 *   2. domainFamily wins over routeProfile when no lock is present
 *   3. isDecisionSession fills last-resort "decision" when all sources absent
 *   4. Conflict detection fires when lock ≠ domainFamily
 *   5. reconcileEffectiveFamilyConsistency detects stale stored family and
 *      returns ok=false with a reconstructed authority
 */

import { describe, it, expect } from "vitest";
import {
  resolveCanonicalRouteAuthority,
  reconcileEffectiveFamilyConsistency,
  type RouteAuthorityResolution,
  type FamilyConsistencyResult,
} from "../../../server/lib/runtime/phase-classification";

// ---------------------------------------------------------------------------
// Invariant 1 — lockedRouteFamily is the highest-authority signal
// ---------------------------------------------------------------------------
describe("Invariant 1: lockedRouteFamily wins over domainFamily and routeProfile", () => {
  it("returns lockedRouteFamily as effectiveFamily regardless of other signals", () => {
    const result: RouteAuthorityResolution = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "personal_advisory_reflection",
      isDecisionSession: true,
      domainFamily: "decision_ethics_tradeoff",
      routeProfile: "decision_ethics_tradeoff",
      consumerName: "test_invariant_1",
    });

    expect(result.effectiveFamily).toBe("personal_advisory_reflection");
    expect(result.routeAuthoritySource).toBe("lockedRouteFamily");
    expect(result.routeAuthorityVersion).toBe("v1");
  });

  it("returns ethics lock even when isDecisionSession=false", () => {
    const result = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "decision_ethics_tradeoff",
      isDecisionSession: false,
      consumerName: "test_invariant_1b",
    });

    expect(result.effectiveFamily).toBe("decision_ethics_tradeoff");
    expect(result.routeAuthoritySource).toBe("lockedRouteFamily");
  });
});

// ---------------------------------------------------------------------------
// Invariant 2 — domainFamily wins over routeProfile when no lock is present
// ---------------------------------------------------------------------------
describe("Invariant 2: domainFamily wins over routeProfile when lockedRouteFamily is absent", () => {
  it("uses domainFamily when lockedRouteFamily is null", () => {
    const result = resolveCanonicalRouteAuthority({
      lockedRouteFamily: null,
      isDecisionSession: false,
      domainFamily: "symbolic_creative_platform",
      routeProfile: "decision",
      consumerName: "test_invariant_2",
    });

    expect(result.effectiveFamily).toBe("symbolic_creative_platform");
    expect(result.routeAuthoritySource).toBe("domainFamily_classifier");
  });

  it("uses domainFamily when lockedRouteFamily is undefined", () => {
    const result = resolveCanonicalRouteAuthority({
      isDecisionSession: false,
      domainFamily: "decision_ethics_tradeoff",
      routeProfile: "decision",
      consumerName: "test_invariant_2b",
    });

    expect(result.effectiveFamily).toBe("decision_ethics_tradeoff");
    expect(result.routeAuthoritySource).toBe("domainFamily_classifier");
  });
});

// ---------------------------------------------------------------------------
// Invariant 3 — isDecisionSession fills "decision" as last resort
// ---------------------------------------------------------------------------
describe("Invariant 3: isDecisionSession fills last-resort when all direct sources absent", () => {
  it("returns 'decision' effectiveFamily when only isDecisionSession=true", () => {
    const result = resolveCanonicalRouteAuthority({
      lockedRouteFamily: null,
      isDecisionSession: true,
      consumerName: "test_invariant_3",
    });

    expect(result.effectiveFamily).toBe("decision");
    expect(result.routeAuthoritySource).toBe("isDecisionSession_flag");
  });

  it("returns null effectiveFamily when nothing is available", () => {
    const result = resolveCanonicalRouteAuthority({
      lockedRouteFamily: null,
      isDecisionSession: false,
      consumerName: "test_invariant_3b",
    });

    expect(result.effectiveFamily).toBeNull();
    expect(result.routeAuthoritySource).toBe("unclassified");
  });
});

// ---------------------------------------------------------------------------
// Invariant 4 — conflictDetected fires when lock ≠ domainFamily
// ---------------------------------------------------------------------------
describe("Invariant 4: conflictDetected fires when lockedRouteFamily ≠ domainFamily", () => {
  it("sets conflictDetected=true when lock and domain disagree", () => {
    const result = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "personal_advisory_reflection",
      isDecisionSession: false,
      domainFamily: "decision_ethics_tradeoff",
      consumerName: "test_invariant_4",
    });

    expect(result.conflictDetected).toBe(true);
    expect(result.rejectedFamily).toBe("decision_ethics_tradeoff");
    expect(result.effectiveFamily).toBe("personal_advisory_reflection");
  });

  it("sets conflictDetected=false when lock and domain agree", () => {
    const result = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "decision_ethics_tradeoff",
      isDecisionSession: false,
      domainFamily: "decision_ethics_tradeoff",
      consumerName: "test_invariant_4b",
    });

    expect(result.conflictDetected).toBe(false);
    expect(result.rejectedFamily).toBeNull();
  });

  it("sets conflictDetected=false when domainFamily is absent", () => {
    const result = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "personal_advisory_reflection",
      isDecisionSession: false,
      consumerName: "test_invariant_4c",
    });

    expect(result.conflictDetected).toBe(false);
    expect(result.rejectedFamily).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Invariant 5 — reconcileEffectiveFamilyConsistency detects lock/domain conflicts
// ---------------------------------------------------------------------------
describe("Invariant 5: reconcileEffectiveFamilyConsistency detects lock vs domainFamily conflict", () => {
  it("returns ok=true when lockedRouteFamily matches domainFamily (no conflict)", () => {
    const result: FamilyConsistencyResult = reconcileEffectiveFamilyConsistency({
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: "personal_advisory_reflection",
      isDecisionSession: false,
    });

    expect(result.ok).toBe(true);
  });

  it("returns ok=false + reconstructed=true when lock and domain disagree (canonical conflict)", () => {
    const result: FamilyConsistencyResult = reconcileEffectiveFamilyConsistency({
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: "decision_ethics_tradeoff",
      isDecisionSession: false,
    });

    expect(result.ok).toBe(false);
    expect(result.reconstructed).toBe(true);
    if (!result.ok && result.reconstructed) {
      expect(result.authority.effectiveFamily).toBe("personal_advisory_reflection");
      expect(result.authority.routeAuthoritySource).toBe("lockedRouteFamily");
    }
  });

  it("returns ok=true when both lock and domain are null (no conflict, null resolution)", () => {
    const result: FamilyConsistencyResult = reconcileEffectiveFamilyConsistency({
      lockedRouteFamily: null,
      domainFamily: null,
      isDecisionSession: false,
    });

    expect(result.ok).toBe(true);
  });

  it("returns ok=false + reconstructed=true when lock=PAR but domain=ethics (PAR-reclassification conflict)", () => {
    const result: FamilyConsistencyResult = reconcileEffectiveFamilyConsistency({
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: "decision_ethics_tradeoff",
      isDecisionSession: true,
    });

    expect(result.ok).toBe(false);
    expect(result.reconstructed).toBe(true);
    if (!result.ok && result.reconstructed) {
      expect(result.authority.effectiveFamily).toBe("personal_advisory_reflection");
      expect(result.authority.rejectedFamily).toBe("decision_ethics_tradeoff");
    }
  });

  // Required test case 1 (from task spec): PAR lock + ethics domain → effectiveFamily=PAR, audit event emitted
  it("emits route_effective_family_mismatch audit event when PAR lock overrides ethics domain (task required case 1)", () => {
    const emittedEvents: Array<{ action: string; details: Record<string, unknown> }> = [];
    const result: FamilyConsistencyResult = reconcileEffectiveFamilyConsistency({
      sessionId: "test-session-001",
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: "decision_ethics_tradeoff",
      isDecisionSession: false,
      emitAuditEvent: (event) => emittedEvents.push(event),
    });

    expect(result.ok).toBe(false);
    if (!result.ok && result.reconstructed) {
      expect(result.authority.effectiveFamily).toBe("personal_advisory_reflection");
      expect(result.authority.conflictDetected).toBe(true);
    }
    expect(emittedEvents).toHaveLength(1);
    expect(emittedEvents[0].action).toBe("route_effective_family_mismatch");
    expect(emittedEvents[0].details.effectiveFamily).toBe("personal_advisory_reflection");
    expect(emittedEvents[0].details.rejectedFamily).toBe("decision_ethics_tradeoff");
  });

  // Required test case 2 (from task spec): Ethics lock + PAR domain → effectiveFamily=ethics, audit event emitted
  it("emits route_effective_family_mismatch audit event when ethics lock overrides PAR domain (task required case 2)", () => {
    const emittedEvents: Array<{ action: string; details: Record<string, unknown> }> = [];
    const result: FamilyConsistencyResult = reconcileEffectiveFamilyConsistency({
      sessionId: "test-session-002",
      lockedRouteFamily: "decision_ethics_tradeoff",
      domainFamily: "personal_advisory_reflection",
      isDecisionSession: false,
      emitAuditEvent: (event) => emittedEvents.push(event),
    });

    expect(result.ok).toBe(false);
    if (!result.ok && result.reconstructed) {
      expect(result.authority.effectiveFamily).toBe("decision_ethics_tradeoff");
      expect(result.authority.conflictDetected).toBe(true);
    }
    expect(emittedEvents).toHaveLength(1);
    expect(emittedEvents[0].action).toBe("route_effective_family_mismatch");
    expect(emittedEvents[0].details.effectiveFamily).toBe("decision_ethics_tradeoff");
    expect(emittedEvents[0].details.rejectedFamily).toBe("personal_advisory_reflection");
  });

  // Verify no audit event is emitted when there is no conflict
  it("does NOT emit audit event when lock matches domain (no conflict)", () => {
    const emittedEvents: Array<{ action: string; details: Record<string, unknown> }> = [];
    reconcileEffectiveFamilyConsistency({
      lockedRouteFamily: "decision_ethics_tradeoff",
      domainFamily: "decision_ethics_tradeoff",
      isDecisionSession: false,
      emitAuditEvent: (event) => emittedEvents.push(event),
    });

    expect(emittedEvents).toHaveLength(0);
  });
});
