// tests/unit/constraint-selection/proxy-expansion.test.ts
//
// Unit tests for PROXY_EXPANSION_MAP handling introduced to prevent proxy
// expansions from overwriting the candidate's literal `constraint` field.
// Covers:
//   TC-PE-01  _testExpandProxyConstraint("money") returns the expansion string
//   TC-PE-02  candidate construction preserves constraint === "money" and
//             derivedContext === expansion; no candidate has constraint replaced
//   TC-PE-03  map-size guard — fails if entries are added or removed without
//             updating this file
//   TC-PE-04  parameterized full-map sweep — all 8 entries fire correctly
//   TC-PE-05  null-path negative control — unmatched input returns null

import { describe, it, expect } from "vitest";
import {
  _testExpandProxyConstraint,
  _testProxyExpansionMap,
  extractConstraintsFromPhaseOutputs,
} from "../../../server/lib/runtime/constraint-selection-engine";
import type { DecisionState } from "../../../server/lib/runtime/decision-state";

// ─── shared fixture ────────────────────────────────────────────────────────────

const literal = "money";
const expectedDerivedContext =
  "financial shortfall leading to inability to meet mandatory obligations (mortgage, childcare, debt)";

// ─── TC-PE-01 — direct proxy expansion fires ──────────────────────────────────

describe("TC-PE-01 — _testExpandProxyConstraint returns expansion for 'money'", () => {
  it("result equals the expected expansion string", () => {
    const result = _testExpandProxyConstraint(literal);
    expect(result).toBe(expectedDerivedContext);
  });

  it("result is not null", () => {
    const result = _testExpandProxyConstraint(literal);
    expect(result).not.toBeNull();
  });

  it("result is not the literal term", () => {
    const result = _testExpandProxyConstraint(literal);
    expect(result).not.toBe(literal);
  });
});

// ─── TC-PE-02 — candidate construction preserves both fields ──────────────────

describe("TC-PE-02 — candidate construction preserves constraint literal and derivedContext", () => {
  it("at least one candidate has constraint === 'money' and derivedContext === expansion", async () => {
    const decisionState = {
      dominantConstraint: "money",
      activeConstraints: [],
    } as unknown as DecisionState;

    const candidates = await extractConstraintsFromPhaseOutputs(
      [],
      "should I proceed",
      decisionState,
    );

    const match = candidates.find(
      c => c.constraint === literal && c.derivedContext === expectedDerivedContext,
    );
    expect(match).toBeDefined();
  });

  it("no candidate has constraint replaced by the expansion string", async () => {
    const decisionState = {
      dominantConstraint: "money",
      activeConstraints: [],
    } as unknown as DecisionState;

    const candidates = await extractConstraintsFromPhaseOutputs(
      [],
      "should I proceed",
      decisionState,
    );

    const replaced = candidates.find(c => c.constraint === expectedDerivedContext);
    expect(replaced).toBeUndefined();
  });
});

// ─── TC-PE-03 — map-size guard ────────────────────────────────────────────────
//
// If a new entry is added or an existing entry is removed, this assertion fails,
// requiring the maintainer to update CASES below intentionally.

describe("TC-PE-03 — PROXY_EXPANSION_MAP size guard", () => {
  it("map has exactly 8 entries", () => {
    expect(_testProxyExpansionMap).toHaveLength(8);
  });
});

// ─── TC-PE-04 — full-map parameterized sweep ──────────────────────────────────
//
// Fixture inputs are strings that match each entry's regex — NOT internal
// conceptual labels. Multi-word entries use spaces (not underscores) because
// the patterns use \s* which matches whitespace only, not `_`.
//
//   /^financial\s*stress$/i → "financial stress"  (NOT "financial_stress")
//   /^job\s*security$/i     → "job security"      (NOT "job_security")

const CASES: [string, string][] = [
  [
    "financial stress",
    "loss of stable income leading to inability to cover essential living expenses",
  ],
  [
    "career",
    "career stagnation leading to reduced earning capacity and inability to meet financial obligations",
  ],
  [
    "family",
    "family disruption leading to reduced stability for dependents during critical periods",
  ],
  [
    "health",
    "health deterioration leading to inability to work and loss of income stability",
  ],
  [
    "money",
    "financial shortfall leading to inability to meet mandatory obligations (mortgage, childcare, debt)",
  ],
  [
    "time",
    "time constraint expiration leading to permanent loss of available options",
  ],
  [
    "job security",
    "loss of employment stability leading to inability to cover fixed financial commitments",
  ],
  [
    "stability",
    "loss of structural stability leading to cascading failures across dependent systems",
  ],
];

describe("TC-PE-04 — full-map sweep: all entries expand correctly", () => {
  for (const [input, expectedExpansion] of CASES) {
    it(`"${input}" expands to the correct expansion and does not return the literal`, () => {
      const result = _testExpandProxyConstraint(input);
      expect(result).toBe(expectedExpansion);
      expect(result).not.toBeNull();
      expect(result).not.toBe(input);
    });
  }
});

// ─── TC-PE-05 — null-path negative control ────────────────────────────────────
//
// Proves unmatched input returns null. Guards against a future regex mistake
// that accidentally makes every input match.

describe("TC-PE-05 — unmatched input returns null", () => {
  it("_testExpandProxyConstraint returns null for an input that matches no pattern", () => {
    expect(_testExpandProxyConstraint("totally_unknown_constraint")).toBeNull();
  });
});
