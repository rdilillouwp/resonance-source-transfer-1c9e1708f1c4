/**
 * Task #2730 — Regression tests: psych shadow lock synthesis/delivery contamination.
 *
 * These tests verify that resolvePsychShadowSafeLockedRouteFamily() correctly
 * strips the shadow PAR lock from the AI blob before it reaches:
 *   - synthesis (synthLockedRouteFamily derivation)
 *   - delivery gate (lockedRouteFamily + routeProfile params)
 *   - canonical publication decision (lockedRouteFamilyFromAI / isNonDecisionAdvisory)
 *
 * Root cause of failures F-05 through F-09 in official benchmark run
 * control-20260803T231236Z-94ea65ee:
 *   - Sessions with decision_ethics_tradeoff route had psychLockedRouteShadowOnly=true
 *     in their AI blob (written by routes.ts psych shadow relevance scoring), AND
 *     lockedRouteFamily="personal_advisory_reflection" (shadow PAR lock).
 *   - Synthesis/delivery used lockedRouteFamily raw → PAR output template applied
 *     to decision sessions, isEthicsRoute=false, isNonDecisionAdvisory=true.
 */

import { describe, it, expect } from "vitest";
import { resolvePsychShadowSafeLockedRouteFamily } from "../../server/lib/runtime/phase-classification";

describe("resolvePsychShadowSafeLockedRouteFamily", () => {
  // ─── Defense 1: explicit psychLockedRouteShadowOnly flag ─────────────────

  it("returns DB routeFamily when psychLockedRouteShadowOnly=true (F-05 decision_ethics case)", () => {
    const ai = {
      lockedRouteFamily: "personal_advisory_reflection",
      psychLockedRouteShadowOnly: true,
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(
      ai,
      "decision_ethics_tradeoff",
      null,
    );
    expect(result).toBe("decision_ethics_tradeoff");
  });

  it("returns routeProfile fallback when psychLockedRouteShadowOnly=true and dbRouteFamily is null", () => {
    const ai = {
      lockedRouteFamily: "personal_advisory_reflection",
      psychLockedRouteShadowOnly: true,
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(
      ai,
      null,
      "decision_ethics_tradeoff",
    );
    expect(result).toBe("decision_ethics_tradeoff");
  });

  it("returns null when psychLockedRouteShadowOnly=true and both dbRouteFamily and routeProfile are null", () => {
    const ai = {
      lockedRouteFamily: "personal_advisory_reflection",
      psychLockedRouteShadowOnly: true,
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(ai, null, null);
    expect(result).toBeNull();
  });

  // ─── Defense 2: structural (older sessions without explicit flag) ─────────

  it("returns DB routeFamily when DB route is non-PAR even without explicit flag (F-05 legacy case)", () => {
    const ai = {
      lockedRouteFamily: "personal_advisory_reflection",
      // psychLockedRouteShadowOnly absent — older session
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(
      ai,
      "decision_ethics_tradeoff",
      null,
    );
    expect(result).toBe("decision_ethics_tradeoff");
  });

  it("returns DB routeFamily when DB route is strategic_decision (structural defense)", () => {
    const ai = {
      lockedRouteFamily: "personal_advisory_reflection",
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(
      ai,
      "strategic_decision",
      null,
    );
    expect(result).toBe("strategic_decision");
  });

  // ─── Fast path: genuine PAR lock must NOT be stripped ────────────────────

  it("returns PAR when lock is genuine (no shadow flag, no conflicting DB route)", () => {
    const ai = {
      lockedRouteFamily: "personal_advisory_reflection",
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(
      ai,
      null, // DB route is null (genuine PAR — advisory session)
      "personal_advisory_reflection",
    );
    expect(result).toBe("personal_advisory_reflection");
  });

  it("returns PAR when DB routeFamily is also PAR (no contradiction)", () => {
    const ai = {
      lockedRouteFamily: "personal_advisory_reflection",
      psychLockedRouteShadowOnly: false,
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(
      ai,
      "personal_advisory_reflection",
      null,
    );
    expect(result).toBe("personal_advisory_reflection");
  });

  it("returns PAR when psychLockedRouteShadowOnly=false explicitly", () => {
    const ai = {
      lockedRouteFamily: "personal_advisory_reflection",
      psychLockedRouteShadowOnly: false,
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(ai, null, null);
    expect(result).toBe("personal_advisory_reflection");
  });

  // ─── Non-PAR lockedRouteFamily must pass through unchanged ───────────────

  it("fast-paths non-PAR lockedRouteFamily without shadow check", () => {
    const ai = {
      lockedRouteFamily: "strategic_decision",
      psychLockedRouteShadowOnly: true, // flag present but irrelevant (non-PAR)
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(
      ai,
      "decision_ethics_tradeoff",
      null,
    );
    // strategic_decision is not PAR — no shadow check; return raw lockedRouteFamily
    expect(result).toBe("strategic_decision");
  });

  it("fast-paths null lockedRouteFamily", () => {
    const ai = {
      lockedRouteFamily: undefined,
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(
      ai,
      "decision_ethics_tradeoff",
      null,
    );
    expect(result).toBeNull();
  });

  it("fast-paths empty string lockedRouteFamily to null", () => {
    const ai = {
      lockedRouteFamily: "",
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(
      ai,
      "decision_ethics_tradeoff",
      null,
    );
    expect(result).toBeNull();
  });

  // ─── Edge cases from the benchmark fixtures ──────────────────────────────

  it("handles eth-03 fixture: decision_ethics_tradeoff DB route overrides shadow PAR", () => {
    // Represents sessions 2947/2950/2954 from the failed benchmark run.
    // They had lockedRouteFamily=PAR (shadow) + routeFamily=decision_ethics_tradeoff (DB).
    const ai = {
      lockedRouteFamily: "personal_advisory_reflection",
      psychLockedRouteShadowOnly: true,
      routeProfile: "decision_ethics_tradeoff",
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(
      ai,
      "decision_ethics_tradeoff", // DB session.routeFamily
      "decision_ethics_tradeoff", // session.routeProfile
    );
    expect(result).toBe("decision_ethics_tradeoff");
  });

  it("handles research_analysis_evidence fixture: DB non-PAR route takes precedence", () => {
    const ai = {
      lockedRouteFamily: "personal_advisory_reflection",
      psychLockedRouteShadowOnly: true,
    };
    const result = resolvePsychShadowSafeLockedRouteFamily(
      ai,
      "research_analysis_evidence",
      null,
    );
    expect(result).toBe("research_analysis_evidence");
  });

  it("handles non-trivial psychLockedRouteShadowOnly coercion — only true boolean clears shadow", () => {
    // psychLockedRouteShadowOnly="true" (string) should NOT be treated as shadow
    // (defense 1 requires strict === true). Structural defense (DB route) takes over.
    const ai = {
      lockedRouteFamily: "personal_advisory_reflection",
      psychLockedRouteShadowOnly: "true", // string, not boolean
    };
    // Structural defense applies because dbRouteFamily is decision_ethics
    const result = resolvePsychShadowSafeLockedRouteFamily(
      ai,
      "decision_ethics_tradeoff",
      null,
    );
    expect(result).toBe("decision_ethics_tradeoff");
  });

  it("psychLockedRouteShadowOnly='true' string + null DB route = genuine PAR (no structural override)", () => {
    const ai = {
      lockedRouteFamily: "personal_advisory_reflection",
      psychLockedRouteShadowOnly: "true", // string — NOT shadow
    };
    // No structural override (DB is null) → return raw PAR
    const result = resolvePsychShadowSafeLockedRouteFamily(ai, null, null);
    expect(result).toBe("personal_advisory_reflection");
  });
});
