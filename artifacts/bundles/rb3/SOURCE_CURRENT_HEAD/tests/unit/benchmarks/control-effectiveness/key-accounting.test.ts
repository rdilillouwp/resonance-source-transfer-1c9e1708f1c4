/**
 * Task #2495 — Control Effectiveness Scoreboard
 * Tests: Part 1B key-based accounting invariant
 *
 * Tests computePart1BKeyAccounting() — the function called by report.ts —
 * directly. All defect scenarios (missing, unexpected, duplicate, multiply-classified)
 * are verified against the production logic, including the 19/21 defect case.
 */
import { describe, it, expect } from "vitest";
import {
  computePart1BKeyAccounting,
} from "../../../../server/lib/benchmark/control-effectiveness";

// ── Helpers ────────────────────────────────────────────────────────────────

function makeScore(fixture_id: string, model: string, status = "scored") {
  return { fixture_id, model, status };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("computePart1BKeyAccounting — valid runs", () => {
  it("reports valid=true when all keys are present exactly once", () => {
    const fixtures = ["fix-01", "fix-02"];
    const models = ["resonance", "gpt-4o"];
    const scores = [
      makeScore("fix-01", "resonance"),
      makeScore("fix-01", "gpt-4o"),
      makeScore("fix-02", "resonance"),
      makeScore("fix-02", "gpt-4o"),
    ];
    const result = computePart1BKeyAccounting(fixtures, models, scores);
    expect(result.valid).toBe(true);
    expect(result.missing_keys).toHaveLength(0);
    expect(result.unexpected_keys).toHaveLength(0);
    expect(result.duplicate_keys).toHaveLength(0);
    expect(result.multiply_classified_keys).toHaveLength(0);
  });

  it("reports valid=true for a single fixture×model pair", () => {
    const result = computePart1BKeyAccounting(
      ["eth-01"],
      ["resonance"],
      [makeScore("eth-01", "resonance")],
    );
    expect(result.valid).toBe(true);
  });
});

describe("computePart1BKeyAccounting — missing keys (19/21 defect case)", () => {
  it("detects missing fixture×model cells — 19/21 keys present, 2 missing", () => {
    // 7 fixtures × 3 models = 21 expected; 2 controlled cells never collected
    const fixtures = ["f01", "f02", "f03", "f04", "f05", "f06", "f07"];
    const models = ["resonance", "gpt-4o", "claude-3-5"];
    const all: Array<{ fixture_id: string; model: string; status: string }> = [];
    for (const fid of fixtures) {
      for (const m of models) {
        // Omit f04::resonance and f07::claude-3-5 to simulate a partial collection
        if ((fid === "f04" && m === "resonance") || (fid === "f07" && m === "claude-3-5")) {
          continue;
        }
        all.push(makeScore(fid, m));
      }
    }
    expect(all).toHaveLength(19); // sanity-check: 21 - 2 = 19

    const result = computePart1BKeyAccounting(fixtures, models, all);
    expect(result.valid).toBe(false);
    expect(result.missing_keys).toHaveLength(2);
    expect(result.missing_keys).toContain("f04::resonance");
    expect(result.missing_keys).toContain("f07::claude-3-5");
    expect(result.unexpected_keys).toHaveLength(0);
    expect(result.duplicate_keys).toHaveLength(0);
    expect(result.multiply_classified_keys).toHaveLength(0);
  });

  it("detects an entirely missing fixture (both models absent)", () => {
    const fixtures = ["fix-01", "fix-02"];
    const models = ["resonance", "gpt-4o"];
    const scores = [
      makeScore("fix-01", "resonance"),
      makeScore("fix-01", "gpt-4o"),
      // fix-02 entirely absent
    ];
    const result = computePart1BKeyAccounting(fixtures, models, scores);
    expect(result.valid).toBe(false);
    expect(result.missing_keys).toContain("fix-02::resonance");
    expect(result.missing_keys).toContain("fix-02::gpt-4o");
    expect(result.missing_keys).toHaveLength(2);
  });
});

describe("computePart1BKeyAccounting — unexpected keys", () => {
  it("detects rows for fixtures not in the expected set", () => {
    const result = computePart1BKeyAccounting(
      ["fix-01"],
      ["resonance"],
      [makeScore("fix-01", "resonance"), makeScore("fix-UNKNOWN", "resonance")],
    );
    expect(result.valid).toBe(false);
    expect(result.unexpected_keys).toContain("fix-UNKNOWN::resonance");
    expect(result.missing_keys).toHaveLength(0);
  });

  it("detects rows for models not in the expected set", () => {
    const result = computePart1BKeyAccounting(
      ["fix-01"],
      ["resonance"],
      [makeScore("fix-01", "resonance"), makeScore("fix-01", "unknown-model")],
    );
    expect(result.valid).toBe(false);
    expect(result.unexpected_keys).toContain("fix-01::unknown-model");
  });
});

describe("computePart1BKeyAccounting — duplicate keys", () => {
  it("detects the same fixture×model pair scored twice with the same status", () => {
    const result = computePart1BKeyAccounting(
      ["fix-01"],
      ["resonance"],
      [makeScore("fix-01", "resonance"), makeScore("fix-01", "resonance")],
    );
    expect(result.valid).toBe(false);
    expect(result.duplicate_keys).toContain("fix-01::resonance");
  });
});

describe("computePart1BKeyAccounting — multiply-classified keys", () => {
  it("detects the same fixture×model pair with different statuses", () => {
    const result = computePart1BKeyAccounting(
      ["fix-01"],
      ["resonance"],
      [
        makeScore("fix-01", "resonance", "scored"),
        makeScore("fix-01", "resonance", "calibration_failed"),
      ],
    );
    expect(result.valid).toBe(false);
    expect(result.multiply_classified_keys).toContain("fix-01::resonance");
    expect(result.duplicate_keys).toContain("fix-01::resonance");
  });
});

describe("computePart1BKeyAccounting — publishability invariant", () => {
  it("valid=false blocks publishability", () => {
    const result = computePart1BKeyAccounting(
      ["fix-01"],
      ["resonance"],
      [], // no scores — fix-01::resonance is missing
    );
    expect(result.valid).toBe(false);
    // The report.ts invariant: key_accounting.valid must be true for publishable outcome
    const publishable = result.valid;
    expect(publishable).toBe(false);
  });

  it("valid=true permits publishability", () => {
    const result = computePart1BKeyAccounting(
      ["fix-01"],
      ["resonance"],
      [makeScore("fix-01", "resonance")],
    );
    expect(result.valid).toBe(true);
    expect(result.missing_keys).toHaveLength(0);
  });
});

describe("computePart1BKeyAccounting — empty inputs", () => {
  it("returns valid=true when both expected and actual are empty", () => {
    const result = computePart1BKeyAccounting([], [], []);
    expect(result.valid).toBe(true);
  });

  it("returns valid=false with unexpected keys when scores exist but nothing expected", () => {
    const result = computePart1BKeyAccounting(
      [],
      [],
      [makeScore("fix-01", "resonance")],
    );
    expect(result.valid).toBe(false);
    expect(result.unexpected_keys).toContain("fix-01::resonance");
  });
});
