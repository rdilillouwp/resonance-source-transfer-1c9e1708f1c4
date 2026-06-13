/**
 * tests/unit/resolve-canonical-route-authority.test.ts
 *
 * Unit tests for resolveCanonicalRouteAuthority — Task #1957.
 *
 * Covers:
 *   1. PAR conflict resolution (primary bug: lockedRouteFamily=PAR + isDecisionSession=true)
 *   2. Known decision families resolve correctly
 *   3. Non-decision families resolve correctly
 *   4. Fallback to isDecisionSession when lockedRouteFamily is absent
 *   5. effectiveFamily field accuracy
 *   6. Conflict detection precision
 */
import { describe, it, expect } from "vitest";
import { resolveCanonicalRouteAuthority } from "../../server/lib/runtime/phase-classification";

describe("resolveCanonicalRouteAuthority", () => {
  describe("PAR conflict resolution — Task #1957 primary fix", () => {
    it("returns isDecisionRoute=false for PAR even when isDecisionSession=true (stale flag)", () => {
      const result = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "personal_advisory_reflection",
        isDecisionSession: true,
      });
      expect(result.isDecisionRoute).toBe(false);
      expect(result.isPersonalAdvisory).toBe(true);
      expect(result.source).toBe("lockedRouteFamily");
      expect(result.conflictDetected).toBe(true);
      expect(result.conflictDetail).toBeTruthy();
    });

    it("returns isPersonalAdvisory=true and isDecisionRoute=false when PAR with isDecisionSession=false", () => {
      const result = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "personal_advisory_reflection",
        isDecisionSession: false,
      });
      expect(result.isDecisionRoute).toBe(false);
      expect(result.isPersonalAdvisory).toBe(true);
      expect(result.conflictDetected).toBe(false);
    });

    it("conflict detail message identifies the contradiction clearly", () => {
      const result = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "personal_advisory_reflection",
        isDecisionSession: true,
        sessionId: 99,
      });
      expect(result.conflictDetail).toContain("lockedRouteFamily");
      expect(result.conflictDetail).toContain("non-decision");
      expect(result.conflictDetail).toContain("authority");
    });
  });

  describe("known decision families", () => {
    it("strategic_decision → isDecisionRoute=true", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "strategic_decision", isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(true);
      expect(r.conflictDetected).toBe(false);
      expect(r.source).toBe("lockedRouteFamily");
    });

    it("personal_decision → isDecisionRoute=true", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "personal_decision", isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(true);
    });

    it("decision_ethics_tradeoff → isDecisionRoute=true", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "decision_ethics_tradeoff", isDecisionSession: true });
      expect(r.isDecisionRoute).toBe(true);
      expect(r.conflictDetected).toBe(false);
    });

    it("future family with 'decision' in name → isDecisionRoute=true by heuristic", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "executive_decision", isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(true);
    });
  });

  describe("non-decision families", () => {
    it("general → isDecisionRoute=false", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "general", isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(false);
      expect(r.isPersonalAdvisory).toBe(false);
    });

    it("relational_emotional + stale isDecisionSession=true → isDecisionRoute=false (conflict detected)", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "relational_emotional", isDecisionSession: true });
      expect(r.isDecisionRoute).toBe(false);
      expect(r.conflictDetected).toBe(true);
    });

    it("career_reflective + stale isDecisionSession=true → isDecisionRoute=false (conflict detected)", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "career_reflective", isDecisionSession: true });
      expect(r.isDecisionRoute).toBe(false);
      expect(r.conflictDetected).toBe(true);
    });

    it("reflective_philosophical → isDecisionRoute=false", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "reflective_philosophical", isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(false);
    });
  });

  describe("fallback to isDecisionSession when lockedRouteFamily is absent", () => {
    it("null lockedRouteFamily + isDecisionSession=true → isDecisionRoute=true", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: null, isDecisionSession: true });
      expect(r.isDecisionRoute).toBe(true);
      expect(r.source).toBe("isDecisionSession_flag");
      expect(r.effectiveFamily).toBeNull();
      expect(r.conflictDetected).toBe(false);
    });

    it("null lockedRouteFamily + isDecisionSession=false → isDecisionRoute=false, source=none", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: null, isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(false);
      expect(r.source).toBe("none");
    });

    it("undefined lockedRouteFamily treated identically to null", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: undefined, isDecisionSession: true });
      expect(r.isDecisionRoute).toBe(true);
      expect(r.effectiveFamily).toBeNull();
    });

    it("empty-string lockedRouteFamily treated as absent (falls back to flag)", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "", isDecisionSession: true });
      expect(r.isDecisionRoute).toBe(true);
      expect(r.effectiveFamily).toBeNull();
      expect(r.source).toBe("isDecisionSession_flag");
    });
  });

  describe("effectiveFamily field", () => {
    it("returns the locked family when present", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "strategic_decision", isDecisionSession: true });
      expect(r.effectiveFamily).toBe("strategic_decision");
    });

    it("returns null when lockedRouteFamily is absent", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: null, isDecisionSession: true });
      expect(r.effectiveFamily).toBeNull();
    });
  });

  describe("conflict detection precision — no false positives", () => {
    it("no conflict when lockedRouteFamily is decision and isDecisionSession=true", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "strategic_decision", isDecisionSession: true });
      expect(r.conflictDetected).toBe(false);
      expect(r.conflictDetail).toBeNull();
    });

    it("no conflict when lockedRouteFamily is non-decision and isDecisionSession=false", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "general", isDecisionSession: false });
      expect(r.conflictDetected).toBe(false);
    });

    it("no conflict when lockedRouteFamily is absent regardless of isDecisionSession", () => {
      const r1 = resolveCanonicalRouteAuthority({ lockedRouteFamily: null, isDecisionSession: true });
      const r2 = resolveCanonicalRouteAuthority({ lockedRouteFamily: null, isDecisionSession: false });
      expect(r1.conflictDetected).toBe(false);
      expect(r2.conflictDetected).toBe(false);
    });
  });
});
