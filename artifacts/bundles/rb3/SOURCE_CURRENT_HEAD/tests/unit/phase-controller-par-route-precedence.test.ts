/**
 * Task #2511 — regression coverage for the three PAR route precedence fixes
 * in phase-controller.ts.
 *
 * All three sites now use resolveCanonicalRouteAuthority() from
 * phase-classification.ts instead of manual OR / ?? fallback chains.
 * These tests directly exercise the resolver with the divergent-lock inputs
 * that previously caused the bug: a session where `routeProfile` is
 * "personal_advisory_reflection" but `lockedRouteFamily` explicitly chose a
 * different route (or vice-versa).
 *
 * Sites tested:
 *   1. _isParRouteForPhaseGate  → resolver.isPersonalAdvisory
 *   2. _isParRouteForCapExh     → resolver.isPersonalAdvisory
 *   3. _qgRouteFamily           → resolver.effectiveFamily
 */
import { describe, it, expect } from "vitest";
import { resolveCanonicalRouteAuthority } from "../../server/lib/runtime/phase-classification";

describe("PAR route detection — divergent-lock precedence (Task #2511)", () => {
  // ── Sites 1 & 2: _isParRouteForPhaseGate / _isParRouteForCapExh ──────────
  // These use resolver.isPersonalAdvisory.

  it("lock=decision_ethics, routeProfile=PAR → isPersonalAdvisory=false (lock wins)", () => {
    const auth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "decision_ethics_tradeoff",
      isDecisionSession: false,
      routeProfile: "personal_advisory_reflection",
      consumerName: "test-phase-gate",
    });
    expect(auth.isPersonalAdvisory).toBe(false);
  });

  it("lock=PAR, routeProfile=decision_ethics → isPersonalAdvisory=true (lock wins)", () => {
    const auth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "personal_advisory_reflection",
      isDecisionSession: false,
      routeProfile: "decision_ethics_tradeoff",
      consumerName: "test-phase-gate",
    });
    expect(auth.isPersonalAdvisory).toBe(true);
  });

  it("lock=null, routeProfile=PAR → isPersonalAdvisory=true (Tier-4 routeProfile fallback)", () => {
    const auth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: null,
      isDecisionSession: false,
      routeProfile: "personal_advisory_reflection",
      consumerName: "test-phase-gate",
    });
    expect(auth.isPersonalAdvisory).toBe(true);
  });

  it("lock=null, routeProfile=null → isPersonalAdvisory=false (unclassified)", () => {
    const auth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: null,
      isDecisionSession: false,
      routeProfile: null,
      consumerName: "test-phase-gate",
    });
    expect(auth.isPersonalAdvisory).toBe(false);
  });

  it("lock=PAR, routeProfile=null → isPersonalAdvisory=true (lock is authoritative with no routeProfile)", () => {
    const auth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "personal_advisory_reflection",
      isDecisionSession: false,
      routeProfile: null,
      consumerName: "test-cap-exh",
    });
    expect(auth.isPersonalAdvisory).toBe(true);
  });

  // ── Site 3: _qgRouteFamily uses resolver.effectiveFamily ─────────────────

  it("lock=decision_ethics, domainFamily=PAR → effectiveFamily=decision_ethics (lock wins over domain)", () => {
    const auth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "decision_ethics_tradeoff",
      isDecisionSession: false,
      domainFamily: "personal_advisory_reflection",
      consumerName: "test-quality-gate",
    });
    expect(auth.effectiveFamily).toBe("decision_ethics_tradeoff");
  });

  it("lock=null, domainFamily=PAR → effectiveFamily=PAR (Tier-3 domainFamily)", () => {
    const auth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: null,
      isDecisionSession: false,
      domainFamily: "personal_advisory_reflection",
      consumerName: "test-quality-gate",
    });
    expect(auth.effectiveFamily).toBe("personal_advisory_reflection");
  });

  it("lock=null, domainFamily=null, routeProfile=PAR → effectiveFamily=PAR (Tier-4 routeProfile)", () => {
    const auth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: null,
      isDecisionSession: false,
      domainFamily: null,
      routeProfile: "personal_advisory_reflection",
      consumerName: "test-quality-gate",
    });
    expect(auth.effectiveFamily).toBe("personal_advisory_reflection");
  });

  it("lock=null, domainFamily=PAR, routeProfile=decision_ethics → effectiveFamily=PAR (Tier-3 wins over Tier-4)", () => {
    const auth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: null,
      isDecisionSession: false,
      domainFamily: "personal_advisory_reflection",
      routeProfile: "decision_ethics_tradeoff",
      consumerName: "test-quality-gate",
    });
    expect(auth.effectiveFamily).toBe("personal_advisory_reflection");
  });

  // ── Sites 1 & 2 domainFamily (Tier-3) divergence coverage ────────────────
  // Exercises the gap the reviewer caught: no-lock/no-plan where domainFamily
  // and routeProfile disagree.

  it("lock=null, plan=null, domainFamily=PAR, routeProfile=decision_ethics → isPersonalAdvisory=true (Tier-3 wins)", () => {
    const auth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: null,
      isDecisionSession: false,
      domainFamily: "personal_advisory_reflection",
      routeProfile: "decision_ethics_tradeoff",
      consumerName: "test-phase-gate-domain",
    });
    expect(auth.isPersonalAdvisory).toBe(true);
  });

  it("lock=null, plan=null, domainFamily=decision_ethics, routeProfile=PAR → isPersonalAdvisory=false (Tier-3 wins)", () => {
    const auth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: null,
      isDecisionSession: false,
      domainFamily: "decision_ethics_tradeoff",
      routeProfile: "personal_advisory_reflection",
      consumerName: "test-phase-gate-domain",
    });
    expect(auth.isPersonalAdvisory).toBe(false);
  });
});
