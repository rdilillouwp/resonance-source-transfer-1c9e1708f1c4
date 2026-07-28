/**
 * Task #2661 — Part 1B matrix accounting tests.
 *
 * Verifies the hard guards added to computePart1BKeyAccounting in Step 10,
 * including the new impossible-state throw when scoredCells > expectedKeys.size.
 */

import { describe, it, expect } from "vitest";
import { computePart1BKeyAccounting } from "../../../server/lib/benchmark/control-effectiveness";

// ── helpers ────────────────────────────────────────────────────────────────

function score(fixture_id: string, model: string, status = "passed") {
  return { fixture_id, model, status };
}

const FIXTURES = ["fix-01", "fix-02", "fix-03"];
const MODELS = ["gpt-4o", "claude-3"];

// ── tests ──────────────────────────────────────────────────────────────────

describe("computePart1BKeyAccounting", () => {
  it("complete matrix → valid with no issues", () => {
    const scores = FIXTURES.flatMap((fid) =>
      MODELS.map((m) => score(fid, m))
    );
    const result = computePart1BKeyAccounting(FIXTURES, MODELS, scores);
    expect(result.valid).toBe(true);
    expect(result.missing_keys).toHaveLength(0);
    expect(result.unexpected_keys).toHaveLength(0);
    expect(result.duplicate_keys).toHaveLength(0);
    expect(result.multiply_classified_keys).toHaveLength(0);
  });

  it("missing one cell → missing_keys includes that cell", () => {
    const scores = FIXTURES.flatMap((fid) =>
      MODELS.map((m) => score(fid, m))
    ).filter((s) => !(s.fixture_id === "fix-01" && s.model === "gpt-4o"));

    const result = computePart1BKeyAccounting(FIXTURES, MODELS, scores);
    expect(result.valid).toBe(false);
    expect(result.missing_keys).toContain("fix-01::gpt-4o");
  });

  it("all cells missing → all expected keys in missing_keys", () => {
    const result = computePart1BKeyAccounting(FIXTURES, MODELS, []);
    expect(result.valid).toBe(false);
    expect(result.missing_keys).toHaveLength(FIXTURES.length * MODELS.length);
  });

  it("unexpected cell (one unexpected + one missing, same total count) → unexpected_keys", () => {
    // Start with a complete matrix, then SWAP one expected key for an unexpected one.
    // This keeps discoveredKeys.size === expectedKeys.size so the impossible-state
    // guard does not fire, while still exercising the unexpected_keys detection.
    const scores = FIXTURES.flatMap((fid) =>
      MODELS.map((m) => score(fid, m))
    ).filter((s) => !(s.fixture_id === "fix-03" && s.model === "claude-3"));
    // Replace the removed entry with an unexpected key
    scores.push(score("fix-01", "gemini-pro"));

    const result = computePart1BKeyAccounting(FIXTURES, MODELS, scores);
    expect(result.valid).toBe(false);
    expect(result.unexpected_keys).toContain("fix-01::gemini-pro");
    expect(result.missing_keys).toContain("fix-03::claude-3");
  });

  it("duplicate cell (same fixture×model twice, same status) → duplicate_keys", () => {
    const scores = FIXTURES.flatMap((fid) =>
      MODELS.map((m) => score(fid, m))
    );
    // Duplicate one cell
    scores.push(score("fix-02", "claude-3"));

    const result = computePart1BKeyAccounting(FIXTURES, MODELS, scores);
    expect(result.valid).toBe(false);
    expect(result.duplicate_keys).toContain("fix-02::claude-3");
  });

  it("multiply-classified key (same fixture×model, different statuses) → multiply_classified_keys", () => {
    const scores = FIXTURES.flatMap((fid) =>
      MODELS.map((m) => score(fid, m))
    );
    // Add same cell with a different status
    scores.push(score("fix-03", "gpt-4o", "failed"));

    const result = computePart1BKeyAccounting(FIXTURES, MODELS, scores);
    expect(result.valid).toBe(false);
    expect(result.multiply_classified_keys).toContain("fix-03::gpt-4o");
  });

  it("scoredCells > expectedKeys.size → throws impossible-state error", () => {
    // Use a SMALLER expected set but a LARGER score set
    const smallFixtures = ["fix-01"];
    const allScores = FIXTURES.flatMap((fid) =>
      MODELS.map((m) => score(fid, m))
    );
    // smallFixtures × MODELS = 2 expected keys, but allScores = 6 keys
    expect(() =>
      computePart1BKeyAccounting(smallFixtures, MODELS, allScores)
    ).toThrow(/impossible state/);
  });

  it("empty fixtures and models with no scores → valid (trivially complete)", () => {
    const result = computePart1BKeyAccounting([], [], []);
    expect(result.valid).toBe(true);
    expect(result.missing_keys).toHaveLength(0);
  });
});
