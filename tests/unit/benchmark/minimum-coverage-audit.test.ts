/**
 * Task #2824 — H5: Minimum Coverage Audit Thresholds
 *
 * Tests the three minimum coverage gates:
 *   - MIN_VALID_PAIRS = 30
 *   - MIN_STRICT_SAME_MODEL_PAIRS = 20
 *   - MIN_ACTIVE_FAMILY_COVERAGE = 7
 *
 * The audit logic is mirrored inline (rather than importing from audit-control-run.ts
 * which has process.exit() at module level) so these tests are side-effect-free.
 */

import { describe, it, expect } from "vitest";
// Import from the side-effect-free thresholds module (not audit-control-run.ts
// directly, which has a module-level process.exit when --run-dir is absent).
import {
  MIN_VALID_PAIRS,
  MIN_STRICT_SAME_MODEL_PAIRS,
  MIN_ACTIVE_FAMILY_COVERAGE,
} from "../../../scripts/benchmarks/competitive/audit-coverage-thresholds";

// ── Mirror of the H5 audit logic ──────────────────────────────────────────

interface SummaryLike {
  valid_pairs: number;
  strict_same_model_pairs: number;
  family_coverage?: Record<string, number>;
}

function auditCoverage(summary: SummaryLike): {
  failures: string[];
  warnings: string[];
} {
  const failures: string[] = [];
  const warnings: string[] = [];

  if ((summary.valid_pairs ?? 0) < MIN_VALID_PAIRS) {
    failures.push(
      `valid_pairs=${summary.valid_pairs} < required ${MIN_VALID_PAIRS}`,
    );
  }

  if ((summary.strict_same_model_pairs ?? 0) < MIN_STRICT_SAME_MODEL_PAIRS) {
    failures.push(
      `strict_same_model_pairs=${summary.strict_same_model_pairs} < required ${MIN_STRICT_SAME_MODEL_PAIRS}`,
    );
  }

  if (summary.family_coverage) {
    const activeFamilies = Object.keys(summary.family_coverage).filter(
      (k) => (summary.family_coverage![k] ?? 0) > 0,
    );
    if (activeFamilies.length < MIN_ACTIVE_FAMILY_COVERAGE) {
      failures.push(
        `${activeFamilies.length} active families < required ${MIN_ACTIVE_FAMILY_COVERAGE}`,
      );
    }
  } else {
    warnings.push("family_coverage field absent from summary");
  }

  return { failures, warnings };
}

// ── Threshold sanity ───────────────────────────────────────────────────────

describe("H5 threshold constants", () => {
  it("MIN_VALID_PAIRS is 30", () => expect(MIN_VALID_PAIRS).toBe(30));
  it("MIN_STRICT_SAME_MODEL_PAIRS is 20", () => expect(MIN_STRICT_SAME_MODEL_PAIRS).toBe(20));
  it("MIN_ACTIVE_FAMILY_COVERAGE is 7", () => expect(MIN_ACTIVE_FAMILY_COVERAGE).toBe(7));
});

// ── Passing cases ──────────────────────────────────────────────────────────

describe("coverage audit — passing cases", () => {
  it("passes with valid=31, strict=25, families=9", () => {
    const { failures } = auditCoverage({
      valid_pairs: 31,
      strict_same_model_pairs: 25,
      family_coverage: Object.fromEntries(
        Array.from({ length: 9 }, (_, i) => [`family_${i}`, 3]),
      ),
    });
    expect(failures).toHaveLength(0);
  });

  it("passes exactly at all thresholds: valid=30, strict=20, families=7", () => {
    const { failures } = auditCoverage({
      valid_pairs: 30,
      strict_same_model_pairs: 20,
      family_coverage: Object.fromEntries(
        Array.from({ length: 7 }, (_, i) => [`family_${i}`, 1]),
      ),
    });
    expect(failures).toHaveLength(0);
  });
});

// ── Failure cases ──────────────────────────────────────────────────────────

describe("coverage audit — failure cases", () => {
  it("fails when valid_pairs < MIN_VALID_PAIRS (29 < 30)", () => {
    const { failures } = auditCoverage({
      valid_pairs: 29,
      strict_same_model_pairs: 25,
      family_coverage: Object.fromEntries(
        Array.from({ length: 9 }, (_, i) => [`family_${i}`, 3]),
      ),
    });
    expect(failures.some((f) => f.includes("valid_pairs=29"))).toBe(true);
  });

  it("fails when strict_same_model_pairs < MIN_STRICT_SAME_MODEL_PAIRS (19 < 20)", () => {
    const { failures } = auditCoverage({
      valid_pairs: 31,
      strict_same_model_pairs: 19,
      family_coverage: Object.fromEntries(
        Array.from({ length: 9 }, (_, i) => [`family_${i}`, 3]),
      ),
    });
    expect(failures.some((f) => f.includes("strict_same_model_pairs=19"))).toBe(true);
  });

  it("fails when active family coverage < MIN_ACTIVE_FAMILY_COVERAGE (6 < 7)", () => {
    const { failures } = auditCoverage({
      valid_pairs: 31,
      strict_same_model_pairs: 25,
      family_coverage: Object.fromEntries(
        Array.from({ length: 6 }, (_, i) => [`family_${i}`, 3]),
      ),
    });
    expect(failures.some((f) => f.includes("6 active families"))).toBe(true);
  });

  it("fails when family_coverage has entries but all are 0", () => {
    const { failures } = auditCoverage({
      valid_pairs: 31,
      strict_same_model_pairs: 25,
      family_coverage: { family_a: 0, family_b: 0, family_c: 0 },
    });
    expect(failures.some((f) => f.includes("active families"))).toBe(true);
  });

  it("warns (not fails) when family_coverage field is absent", () => {
    const { failures, warnings } = auditCoverage({
      valid_pairs: 31,
      strict_same_model_pairs: 25,
    });
    expect(failures).toHaveLength(0);
    expect(warnings.some((w) => w.includes("family_coverage field absent"))).toBe(true);
  });
});
