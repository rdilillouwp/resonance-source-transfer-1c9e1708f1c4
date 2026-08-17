// ═══════════════════════════════════════════════════════════════════════════
// Task #1257 §8 — Source-label invariants at the resolver/finalization
// boundary. Two hard rules:
//   I1. Advisory or certified must NOT carry source `withhold_message`.
//   I2. Synthesized output ≥ 200 chars must NOT carry source
//       `provisional_baseline_fallback`.
// In dev/test the helper throws; in production it logs P0 and returns
// the violation so the chokepoint can fail-closed.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import { assertSourceLabelInvariants } from "../../shared/v2-output-authority";

describe("Task #1257 §8 — source-label invariants", () => {
  it("passes when certified carries a substantive synth source", () => {
    expect(
      assertSourceLabelInvariants({
        publicationState: "certified",
        source: "synth",
        synthesizedOutput: "x".repeat(500),
        context: "test:certified-synth",
      }),
    ).toBeNull();
  });

  it("passes when withheld carries withhold_message", () => {
    expect(
      assertSourceLabelInvariants({
        publicationState: "withheld",
        source: "withhold_message",
        synthesizedOutput: null,
        context: "test:withheld",
      }),
    ).toBeNull();
  });

  it("I1 — throws when advisory carries withhold_message source", () => {
    expect(() =>
      assertSourceLabelInvariants({
        publicationState: "advisory",
        source: "withhold_message",
        synthesizedOutput: "x".repeat(50),
        context: "test:I1-advisory",
      }),
    ).toThrow(/advisory_certified_with_withhold_message/);
  });

  it("I1 — throws when certified carries withhold_message source", () => {
    expect(() =>
      assertSourceLabelInvariants({
        publicationState: "certified",
        source: "withhold_message",
        synthesizedOutput: "x".repeat(50),
        context: "test:I1-certified",
      }),
    ).toThrow(/advisory_certified_with_withhold_message/);
  });

  it("I2 — throws on substantive synth + provisional_baseline_fallback", () => {
    expect(() =>
      assertSourceLabelInvariants({
        publicationState: "certified",
        source: "provisional_baseline_fallback",
        synthesizedOutput: "x".repeat(200),
        context: "test:I2-200",
      }),
    ).toThrow(/substantive_synth_with_baseline_fallback/);
  });

  it("I2 — passes when synth < 200 chars (boundary)", () => {
    expect(
      assertSourceLabelInvariants({
        publicationState: "advisory",
        source: "provisional_baseline_fallback",
        synthesizedOutput: "x".repeat(199),
        context: "test:I2-boundary",
      }),
    ).toBeNull();
  });

  it("I2 — passes for canonical_synthesized_output regardless of length", () => {
    expect(
      assertSourceLabelInvariants({
        publicationState: "certified",
        source: "canonical_synthesized_output",
        synthesizedOutput: "x".repeat(5000),
        context: "test:I2-canonical",
      }),
    ).toBeNull();
  });

  it("case-insensitive: PublicationState=CERTIFIED + source=WITHHOLD_MESSAGE still trips I1", () => {
    expect(() =>
      assertSourceLabelInvariants({
        publicationState: "CERTIFIED",
        source: "WITHHOLD_MESSAGE",
        synthesizedOutput: null,
        context: "test:I1-uppercase",
      }),
    ).toThrow(/advisory_certified_with_withhold_message/);
  });
});
