// ═══════════════════════════════════════════════════════════════════════════
// Task #2011 — C-3: PAR DG Budget Scope Regression Contract
//
// The personal_advisory_reflection (PAR) DG route is composed exclusively of
// psych_1–psych_10 phases. All psych phases are classified as
// OPTIONAL_ENHANCEMENT_PHASE in PHASE_CLASSIFICATION_REGISTRY. If any psych
// phase were ever reclassified to REQUIRED_ENFORCEMENT_PHASE — or if a
// standard REQUIRED_ENFORCEMENT_PHASE were ever added to PSYCH_PHASE_SEQUENCE
// — the DG budget cap (maxCalls=8) could starve required phases that appear
// after earlier optional ones have consumed the budget.
//
// This contract verifies:
//   1. Every phase in PSYCH_PHASE_SEQUENCE is registered in
//      PHASE_CLASSIFICATION_REGISTRY (no unknown phase IDs slip in).
//   2. Every phase in PSYCH_PHASE_SEQUENCE is classified as
//      OPTIONAL_ENHANCEMENT_PHASE, never REQUIRED_ENFORCEMENT_PHASE.
//   3. PSYCH_PHASE_SEQUENCE contains zero REQUIRED_ENFORCEMENT_PHASE entries
//      (aggregate invariant — budget starvation is structurally impossible).
//
// Acceptance: all assertions pass with zero changes to production code.
// Regression guard: any future developer adding a required psych phase must
//   update this contract test explicitly, forcing a deliberate review of the
//   DG budget cap consequences.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import { PSYCH_PHASE_SEQUENCE } from "../../server/lib/runtime/psych-phase-graph";
import {
  getPhaseClassification,
  isRequiredPhase,
  validatePhaseRoute,
} from "../../server/lib/runtime/phase-classification";

// ─── Suite 1: PAR route phase registration ───────────────────────────────────

describe("C-3: PAR DG budget scope — all psych phases are registered", () => {
  it("PSYCH_PHASE_SEQUENCE is non-empty", () => {
    expect(PSYCH_PHASE_SEQUENCE.length).toBeGreaterThan(0);
  });

  it("PSYCH_PHASE_SEQUENCE contains exactly 10 phases (psych_1 through psych_10)", () => {
    expect(PSYCH_PHASE_SEQUENCE.length).toBe(10);
  });

  it("all psych phases pass validatePhaseRoute (no unknown phase IDs)", () => {
    const result = validatePhaseRoute([...PSYCH_PHASE_SEQUENCE]);
    expect(result.valid).toBe(true);
    expect(result.unknownPhaseIds).toHaveLength(0);
  });
});

// ─── Suite 2: Every psych phase is OPTIONAL_ENHANCEMENT_PHASE ────────────────

describe("C-3: PAR DG budget scope — no psych phase is REQUIRED_ENFORCEMENT_PHASE", () => {
  for (const phaseId of PSYCH_PHASE_SEQUENCE) {
    it(`${phaseId} is classified as OPTIONAL_ENHANCEMENT_PHASE`, () => {
      expect(getPhaseClassification(phaseId)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
    });

    it(`${phaseId} is not a required phase (isRequiredPhase returns false)`, () => {
      expect(isRequiredPhase(phaseId)).toBe(false);
    });
  }
});

// ─── Suite 3: Aggregate invariant — budget starvation is impossible ───────────

describe("C-3: PAR DG budget scope — aggregate: zero REQUIRED_ENFORCEMENT_PHASE in PAR route", () => {
  it("PAR route (PSYCH_PHASE_SEQUENCE) contains zero REQUIRED_ENFORCEMENT_PHASE entries", () => {
    const requiredPhases = PSYCH_PHASE_SEQUENCE.filter(id =>
      getPhaseClassification(id) === "REQUIRED_ENFORCEMENT_PHASE"
    );
    expect(requiredPhases).toHaveLength(0);
  });

  it("all phases in PAR route are OPTIONAL_ENHANCEMENT_PHASE", () => {
    const optionalPhases = PSYCH_PHASE_SEQUENCE.filter(id =>
      getPhaseClassification(id) === "OPTIONAL_ENHANCEMENT_PHASE"
    );
    expect(optionalPhases).toHaveLength(PSYCH_PHASE_SEQUENCE.length);
  });

  it("DG budget starvation is structurally impossible: no required phase can be starved", () => {
    // If there are no required phases in the PAR route, the DG budget cap
    // (maxCalls=8) can only skip optional phases — never starve a required one.
    const hasAnyRequiredPhase = PSYCH_PHASE_SEQUENCE.some(id =>
      getPhaseClassification(id) === "REQUIRED_ENFORCEMENT_PHASE"
    );
    expect(hasAnyRequiredPhase).toBe(false);
  });
});

// ─── Suite 4: Standard REQUIRED phases are NOT present in the PAR route ──────

describe("C-3: PAR DG budget scope — standard required phases absent from PAR route", () => {
  // These are standard phases classified REQUIRED_ENFORCEMENT_PHASE.
  // Confirm none of them accidentally appear in the PAR psych route.
  const STANDARD_REQUIRED_PHASES = [
    "phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6",
    "phase_9", "phase_10", "phase_11", "phase_13", "phase_14", "phase_15",
    "phase_16", "phase_17", "phase_18", "phase_19", "phase_20",
    "phase_21", "phase_22", "phase_23", "phase_24",
  ];

  it("no standard REQUIRED_ENFORCEMENT_PHASE appears in PSYCH_PHASE_SEQUENCE", () => {
    const contamination = PSYCH_PHASE_SEQUENCE.filter(id =>
      STANDARD_REQUIRED_PHASES.includes(id)
    );
    expect(contamination).toHaveLength(0);
  });
});
