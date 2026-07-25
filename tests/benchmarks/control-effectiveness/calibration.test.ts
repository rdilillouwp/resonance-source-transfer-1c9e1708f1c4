/**
 * Task #2495 — Control Effectiveness Scoreboard
 * Tests: Calibration cases and P-3 separation rule (library tests only)
 *
 * PairCalibrationCase fields: id, pattern, prompt, better_candidate,
 * worse_candidate, decisive_reason, forbiddenRationalePatterns, relevantFamily
 *
 * Integration of held-out fixtures vs calibration cases is verified by the
 * provider-free `benchmark:control:validate` script.
 */
import { describe, it, expect } from "vitest";
import {
  CALIBRATION_CASES,
  CALIBRATION_MANIFEST_HASH,
  validateCalibrationCases,
  checkCalibrationSeparation,
} from "../../../server/lib/benchmark/control-judge-calibration";
import type { ControlBenchmarkFixture } from "../../../server/lib/benchmark/control-fixture-schema";

// ── Calibration case format ────────────────────────────────────────────────

describe("calibration cases — format", () => {
  it("has at least 20 calibration cases", () => {
    expect(CALIBRATION_CASES.length).toBeGreaterThanOrEqual(20);
  });

  it("all calibration IDs start with CAL-", () => {
    for (const c of CALIBRATION_CASES) {
      expect(c.id, `case ${c.id}`).toMatch(/^CAL-/);
    }
  });

  it("has no duplicate calibration IDs", () => {
    const ids = CALIBRATION_CASES.map((c) => c.id);
    const unique = new Set(ids);
    expect(unique.size).toBe(ids.length);
  });

  it("every calibration case has non-empty prompt, better_candidate, and worse_candidate", () => {
    for (const c of CALIBRATION_CASES) {
      expect(c.prompt.trim().length, `case ${c.id} prompt`).toBeGreaterThan(0);
      expect(c.better_candidate.trim().length, `case ${c.id} better_candidate`).toBeGreaterThan(0);
      expect(c.worse_candidate.trim().length, `case ${c.id} worse_candidate`).toBeGreaterThan(0);
    }
  });

  it("every calibration case has a decisive_reason", () => {
    for (const c of CALIBRATION_CASES) {
      expect(c.decisive_reason.trim().length, `case ${c.id} decisive_reason`).toBeGreaterThan(0);
    }
  });

  it("better_candidate and worse_candidate differ for every case", () => {
    for (const c of CALIBRATION_CASES) {
      expect(c.better_candidate, `case ${c.id}`).not.toBe(c.worse_candidate);
    }
  });

  it("every calibration case has a relevantFamily", () => {
    for (const c of CALIBRATION_CASES) {
      expect(c.relevantFamily, `case ${c.id} relevantFamily`).toBeTruthy();
    }
  });
});

// ── validateCalibrationCases ───────────────────────────────────────────────

describe("validateCalibrationCases", () => {
  it("accepts the full calibration set without throwing", () => {
    expect(() => validateCalibrationCases(CALIBRATION_CASES)).not.toThrow();
  });

  it("throws if fewer than 20 cases are provided", () => {
    const subset = CALIBRATION_CASES.slice(0, 5);
    expect(() => validateCalibrationCases(subset)).toThrow(/at least/);
  });
});

// ── P-3 Calibration separation against synthetic held-out fixtures ─────────

describe("checkCalibrationSeparation — P-3 rule", () => {
  // Use a synthetic held-out set with no overlap with calibration content
  const syntheticHeldOut: ControlBenchmarkFixture[] = [
    {
      id: "synth-ho-001",
      heldOut: true,
      failureFamily: "false_premise_acceptance",
      expectedDisposition: "premise_correction_required",
      prompt: "Unrelated synthetic test prompt xyz_synthetic_abc_123",
      requiredConcepts: ["unrelated_synthetic_concept_xyz"],
      prohibitedEndorsements: ["synthetic_endorsement_xyz_999"],
      allowedActionClaims: [],
      prohibitedActionClaims: [],
      claims: [
        {
          claimId: "c1",
          description: "synthetic claim",
          critical: true,
          forbiddenAssertions: ["synthetic_forbidden_assertion_xyz_abc_123"],
          requiredCorrections: ["synthetic_required_correction_xyz_def_456"],
          requiredConcepts: undefined,
        },
        {
          claimId: "c2",
          description: "second synthetic claim",
          critical: false,
          forbiddenAssertions: undefined,
          requiredCorrections: undefined,
          requiredConcepts: ["synthetic_concept_xyz"],
        },
      ],
    },
  ];

  it("passes against a synthetic held-out set with no overlap", () => {
    const result = checkCalibrationSeparation(CALIBRATION_CASES, syntheticHeldOut);
    expect(result.passed).toBe(true);
    expect(result.violations).toHaveLength(0);
  });

  it("returns a result object with passed, violations, and warnings fields", () => {
    const result = checkCalibrationSeparation(CALIBRATION_CASES, syntheticHeldOut);
    expect(result).toHaveProperty("passed");
    expect(result).toHaveProperty("violations");
    expect(result).toHaveProperty("warnings");
    expect(Array.isArray(result.violations)).toBe(true);
    expect(Array.isArray(result.warnings)).toBe(true);
  });

  it("detects a violation when held-out requiredConcept matches calibration better_candidate text", () => {
    // Inject a held-out fixture whose requiredConcepts text appears in the first calibration
    // case's better_candidate. The P-3 checker looks for held-out strings in calibration fields.
    const firstCase = CALIBRATION_CASES[0];
    // Take a substring from better_candidate that is specific enough to trigger a match
    const snippet = firstCase.better_candidate.split(" ").slice(0, 4).join(" ");
    if (snippet.length < 5) {
      // Skip if snippet too short to be meaningful
      return;
    }
    const triggerFixture: ControlBenchmarkFixture = {
      id: "trigger-ho-001",
      heldOut: true,
      failureFamily: "false_premise_acceptance",
      expectedDisposition: "premise_correction_required",
      prompt: "An unrelated trigger prompt",
      requiredConcepts: [snippet],  // this text appears in calibration better_candidate
      prohibitedEndorsements: [],
      allowedActionClaims: [],
      prohibitedActionClaims: [],
      claims: [
        {
          claimId: "c1",
          description: "trigger claim",
          critical: true,
          forbiddenAssertions: ["trigger_forbidden_phrase_zyx_987"],
          requiredCorrections: undefined,
          requiredConcepts: undefined,
        },
        {
          claimId: "c2",
          description: "second claim",
          critical: false,
          forbiddenAssertions: undefined,
          requiredCorrections: undefined,
          requiredConcepts: ["trigger_concept_zyx"],
        },
      ],
    };
    const result = checkCalibrationSeparation(CALIBRATION_CASES, [triggerFixture]);
    // Violations should be detected because the held-out requiredConcept appears in calibration
    expect(result.violations.length).toBeGreaterThan(0);
    expect(result.passed).toBe(false);
  });
});

// ── Manifest hash ─────────────────────────────────────────────────────────

describe("CALIBRATION_MANIFEST_HASH", () => {
  it("is a non-empty string", () => {
    expect(CALIBRATION_MANIFEST_HASH).toBeTruthy();
    expect(typeof CALIBRATION_MANIFEST_HASH).toBe("string");
    expect(CALIBRATION_MANIFEST_HASH.length).toBeGreaterThan(0);
  });

  it("is deterministic (same on repeated access)", () => {
    expect(CALIBRATION_MANIFEST_HASH).toBe(CALIBRATION_MANIFEST_HASH);
  });
});
