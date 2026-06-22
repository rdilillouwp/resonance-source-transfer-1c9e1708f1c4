// tests/unit/constraint-selection/proxy-expansion.test.ts
//
// Unit tests for PROXY_EXPANSION_MAP handling introduced to prevent proxy
// expansions from overwriting the candidate's literal `constraint` field.
// Covers:
//   TC-PE-01  _testExpandProxyConstraint("money") returns the expansion string
//   TC-PE-02  candidate construction preserves constraint === "money" and
//             derivedContext === expansion; no candidate has constraint replaced

import { describe, it, expect } from "vitest";
import {
  _testExpandProxyConstraint,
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
