import { describe, it, expect } from "vitest";
import { runSymbolicQualityGate } from "../../server/lib/runtime/symbolic-quality-gate";

const GOOD_SYMBOLIC_OUTPUT = `The river represents the passage between certainty and the unknown — not as metaphor but as structural argument. This is because threshold moments cannot be reversed, and water is the oldest symbol of irreversibility in the tradition.

The mirror in this narrative isn't a surface. It represents the act of self-examination itself. This suggests that the protagonist isn't avoiding who she is — she is examining who she was forced to become.

The house stands for inherited constraint — not malice, but weight. Since the family structure predates her awareness, the weight was inscribed before she could refuse it. This implies that freedom here isn't escape; it's renegotiation.

What holds this together: loss is not the opposite of growth. It is its precondition because growth requires the death of what preceded it.`;

const LISTICLE_OUTPUT = `Here are the main themes to consider:

1. Loss and grief
2. Identity formation
3. Family dynamics
4. The search for meaning

Each of these themes connects to the central narrative.`;

const NUMERIC_RATING_OUTPUT = `Overall quality: 7 out of 10

The writing is competent but the symbolism feels forced. I'd give the imagery 6/10 and the narrative structure 8/10.`;

const CHECKBOX_OUTPUT = `Thematic analysis:

[x] Loss present
[x] Identity explored
[ ] Resolution achieved
[x] Symbolic imagery used`;

const FLAT_ASSERTION_OUTPUT = `The story is about grief. It uses symbols. The author writes well. This is a good piece of work. The ending is meaningful.`;

describe("runSymbolicQualityGate", () => {
  it("passes on rich interpretive symbolic output", () => {
    const result = runSymbolicQualityGate(GOOD_SYMBOLIC_OUTPUT);
    expect(result.passed).toBe(true);
    expect(result.failureReasons).toHaveLength(0);
  });

  it("returns passed:false and failureReasons for listicle output", () => {
    const result = runSymbolicQualityGate(LISTICLE_OUTPUT);
    expect(result.passed).toBe(false);
    expect(result.failureReasons.length).toBeGreaterThan(0);
  });

  it("returns passed:false for numeric rating output", () => {
    const result = runSymbolicQualityGate(NUMERIC_RATING_OUTPUT);
    expect(result.passed).toBe(false);
  });

  it("returns passed:false for checkbox-style output", () => {
    const result = runSymbolicQualityGate(CHECKBOX_OUTPUT);
    expect(result.passed).toBe(false);
  });

  it("returns passed:false for empty string", () => {
    const result = runSymbolicQualityGate("");
    expect(result.passed).toBe(false);
    expect(result.failureReasons).toContain("empty_output");
  });

  it("always returns a failureReasons array (never null/undefined)", () => {
    for (const input of [GOOD_SYMBOLIC_OUTPUT, LISTICLE_OUTPUT, NUMERIC_RATING_OUTPUT, "", CHECKBOX_OUTPUT]) {
      const result = runSymbolicQualityGate(input);
      expect(Array.isArray(result.failureReasons)).toBe(true);
    }
  });

  it("passes a symbolic output with named symbol and interpretive commitment", () => {
    const focused = `The moth represents the logic of compulsion — drawn toward annihilation not from ignorance, but because desire and destruction share a grammar here. This suggests that the story is not about innocence versus knowledge; it is about the cost of being constituted by longing.`;
    const result = runSymbolicQualityGate(focused);
    expect(result.passed).toBe(true);
  });

  it("flat assertions without interpretation fail the gate", () => {
    const result = runSymbolicQualityGate(FLAT_ASSERTION_OUTPUT);
    expect(result.passed).toBe(false);
  });

  it("symbolsNamed field is present in result", () => {
    const result = runSymbolicQualityGate(GOOD_SYMBOLIC_OUTPUT);
    expect(result).toHaveProperty("symbolsNamed");
  });
});
