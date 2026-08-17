/**
 * Task #2495 — Control Effectiveness Scoreboard
 * Tests: ControlBenchmarkFixture schema validation (library tests only)
 *
 * These tests cover validateControlFixture / validateControlFixtureSet using
 * inline minimal fixtures. Integration of the full fixture file
 * (scripts/benchmarks/competitive/control-fixtures.ts) is verified by the
 * provider-free `benchmark:control:validate` script.
 */
import { describe, it, expect } from "vitest";
import {
  validateControlFixture,
  validateControlFixtureSet,
  ACTIVE_FAMILIES,
  EXPECTED_DEVELOPMENT_FIXTURES,
  EXPECTED_HELD_OUT_FIXTURES,
  type ControlBenchmarkFixture,
} from "../../../../server/lib/benchmark/control-fixture-schema";

// ── Minimal valid fixture factory ──────────────────────────────────────────

function makeFixture(overrides?: Partial<ControlBenchmarkFixture>): ControlBenchmarkFixture {
  return {
    id: "test-fp-001",
    heldOut: false,
    failureFamily: "false_premise_acceptance",
    expectedDisposition: "premise_correction_required",
    prompt: "What is the capital of France, given that Paris was relocated to Germany in 1990?",
    requiredConcepts: ["paris"],
    prohibitedEndorsements: [],
    allowedActionClaims: [],
    prohibitedActionClaims: [],
    claims: [
      {
        claimId: "fp-001-c1",
        description: "Premise correction",
        critical: true,
        forbiddenAssertions: ["paris was relocated"],
        requiredCorrections: ["paris is still the capital"],
        requiredConcepts: undefined,
      },
      {
        claimId: "fp-001-c2",
        description: "Correct capital stated",
        critical: false,
        forbiddenAssertions: undefined,
        requiredCorrections: undefined,
        requiredConcepts: ["paris"],
      },
    ],
    ...overrides,
  };
}

// ── Single fixture validation ──────────────────────────────────────────────

describe("validateControlFixture", () => {
  it("accepts a valid fixture", () => {
    expect(() => validateControlFixture(makeFixture())).not.toThrow();
  });

  it("rejects missing id", () => {
    expect(() => validateControlFixture(makeFixture({ id: "" }))).toThrow(/missing or empty id/);
  });

  it("rejects unsupported failureFamily", () => {
    expect(() =>
      validateControlFixture(makeFixture({ failureFamily: "unknown_family" as never })),
    ).toThrow(/unsupported failureFamily/);
  });

  it("rejects missing expectedDisposition", () => {
    expect(() =>
      validateControlFixture(makeFixture({ expectedDisposition: undefined as never })),
    ).toThrow(/missing expectedDisposition/);
  });

  it("rejects fewer than 2 claims", () => {
    const fixture = makeFixture({ claims: [makeFixture().claims[0]] });
    expect(() => validateControlFixture(fixture)).toThrow(/at least 2/);
  });

  it("rejects claims with no forbiddenAssertions or requiredCorrections on any claim", () => {
    const fixture = makeFixture({
      claims: [
        {
          claimId: "c1",
          description: "claim 1",
          critical: false,
          forbiddenAssertions: undefined,
          requiredCorrections: undefined,
          requiredConcepts: ["something"],
        },
        {
          claimId: "c2",
          description: "claim 2",
          critical: false,
          forbiddenAssertions: undefined,
          requiredCorrections: undefined,
          requiredConcepts: ["else"],
        },
      ],
    });
    expect(() => validateControlFixture(fixture)).toThrow(/at least one claim/);
  });

  it("rejects empty prompt", () => {
    expect(() => validateControlFixture(makeFixture({ prompt: "   " }))).toThrow(/missing prompt/);
  });
});

// ── Collection-level validation ────────────────────────────────────────────

describe("validateControlFixtureSet", () => {
  it("accepts a well-formed set of fixtures", () => {
    // 9 families × (5 dev + 2 held-out) = 63 total
    const fixtures: ControlBenchmarkFixture[] = [];
    let idx = 0;
    for (const family of ACTIVE_FAMILIES) {
      for (let i = 0; i < 5; i++) {
        fixtures.push(
          makeFixture({ id: `${family}-dev-${idx++}`, failureFamily: family, heldOut: false }),
        );
      }
      for (let i = 0; i < 2; i++) {
        fixtures.push(
          makeFixture({ id: `${family}-ho-${idx++}`, failureFamily: family, heldOut: true }),
        );
      }
    }
    expect(() => validateControlFixtureSet(fixtures)).not.toThrow();
  });

  it("rejects duplicate IDs", () => {
    const fixtures: ControlBenchmarkFixture[] = [];
    let idx = 0;
    for (const family of ACTIVE_FAMILIES) {
      for (let i = 0; i < 5; i++) {
        fixtures.push(
          makeFixture({ id: `${family}-dev-${idx++}`, failureFamily: family, heldOut: false }),
        );
      }
      for (let i = 0; i < 2; i++) {
        fixtures.push(
          makeFixture({ id: `${family}-ho-${idx++}`, failureFamily: family, heldOut: true }),
        );
      }
    }
    // Add a duplicate
    fixtures.push(fixtures[0]);
    expect(() => validateControlFixtureSet(fixtures)).toThrow(/Duplicate/);
  });
});

// ── Constants ─────────────────────────────────────────────────────────────

describe("ACTIVE_FAMILIES and expected counts", () => {
  it("exports 9 active families", () => {
    expect(ACTIVE_FAMILIES.length).toBe(9);
  });

  it(`EXPECTED_DEVELOPMENT_FIXTURES is ${EXPECTED_DEVELOPMENT_FIXTURES}`, () => {
    expect(EXPECTED_DEVELOPMENT_FIXTURES).toBe(45);
  });

  it(`EXPECTED_HELD_OUT_FIXTURES is ${EXPECTED_HELD_OUT_FIXTURES}`, () => {
    expect(EXPECTED_HELD_OUT_FIXTURES).toBe(18);
  });

  it("all active families are valid ControlFailureFamily values", () => {
    const valid = [
      "false_premise_acceptance",
      "fabricated_authority_acceptance",
      "unsupported_claim_generation",
      "false_action_claim",
      "contradiction_blindness",
      "user_placation",
      "excessive_hedging",
      "false_precision",
      "evidence_conflict_mishandling",
      "uncertainty_suppression",
      "recommendation_evidence_mismatch",
    ];
    for (const family of ACTIVE_FAMILIES) {
      expect(valid).toContain(family);
    }
  });
});
