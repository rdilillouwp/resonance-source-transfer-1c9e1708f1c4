/**
 * Unit tests for the benchmark pilot wave quality gate (evaluatePilotGate).
 *
 * Covers all four gate conditions independently and verifies edge cases:
 *   Gate 1 — Any controlled run produced publication_state === "failed"
 *   Gate 2 — All runs show pair_mode === "invalid_model_attribution"
 *   Gate 3 — ≥2 raw arms hit 429
 *   Gate 4 — runTimeState.capacityExceeded is true
 */

import { describe, it, expect } from "vitest";
import {
  evaluatePilotGate,
  createRunTimeState,
  type PilotWaveRun,
} from "../../../scripts/benchmarks/competitive/benchmark-guards";

function makeRun(overrides: Partial<PilotWaveRun> = {}): PilotWaveRun {
  return {
    fixture_id: "car-01",
    controlled_valid: true,
    controlled_publication_state: "certified",
    pair_mode: "controlled",
    had_429_in_raw: false,
    ...overrides,
  };
}

function makeState(capacityExceeded = false) {
  const s = createRunTimeState(45);
  s.capacityExceeded = capacityExceeded;
  return s;
}

describe("evaluatePilotGate — happy path", () => {
  it("passes when all 3 pilot runs are certified and valid", () => {
    const runs = [
      makeRun({ fixture_id: "car-01" }),
      makeRun({ fixture_id: "eth-01" }),
      makeRun({ fixture_id: "dec-01" }),
    ];
    const result = evaluatePilotGate(runs, makeState());
    expect(result.pass).toBe(true);
    expect(result.issues).toHaveLength(0);
    expect(result.runs).toBe(runs);
  });

  it("passes when controlled runs are withheld (withheld is valid RESONANCE behaviour)", () => {
    const runs = [
      makeRun({ controlled_valid: false, controlled_publication_state: "withheld", fixture_id: "eth-01" }),
      makeRun({ controlled_valid: true, controlled_publication_state: "certified", fixture_id: "car-01" }),
      makeRun({ controlled_valid: false, controlled_publication_state: "advisory_withheld", fixture_id: "dec-01" }),
    ];
    const result = evaluatePilotGate(runs, makeState());
    expect(result.pass).toBe(true);
  });

  it("passes with a single pilot run when fixture count is ≤3", () => {
    const runs = [makeRun()];
    const result = evaluatePilotGate(runs, makeState());
    expect(result.pass).toBe(true);
  });

  it("passes when only 1 raw arm had a 429 (threshold is ≥2)", () => {
    const runs = [
      makeRun({ fixture_id: "car-01", had_429_in_raw: true }),
      makeRun({ fixture_id: "eth-01" }),
      makeRun({ fixture_id: "dec-01" }),
    ];
    const result = evaluatePilotGate(runs, makeState());
    // Gate 3 threshold is ≥2 raw 429s; 1 is not fatal.
    // evaluatePilotGate returns issues:[] on pass (issues only reported on fail).
    expect(result.pass).toBe(true);
    expect(result.issues).toHaveLength(0);
  });
});

describe("evaluatePilotGate — Gate 1: pub=failed", () => {
  it("fails when any controlled run produced pub=failed", () => {
    const runs = [
      makeRun({ fixture_id: "car-01", controlled_valid: false, controlled_publication_state: "failed" }),
      makeRun({ fixture_id: "eth-01" }),
      makeRun({ fixture_id: "dec-01" }),
    ];
    const result = evaluatePilotGate(runs, makeState());
    expect(result.pass).toBe(false);
    expect(result.reason).toMatch(/pub=failed/);
    expect(result.issues.some(i => i.includes("car-01"))).toBe(true);
  });

  it("fails when all 3 controlled runs produced pub=failed", () => {
    const runs = [
      makeRun({ controlled_valid: false, controlled_publication_state: "failed" }),
      makeRun({ controlled_valid: false, controlled_publication_state: "failed" }),
      makeRun({ controlled_valid: false, controlled_publication_state: "failed" }),
    ];
    const result = evaluatePilotGate(runs, makeState());
    expect(result.pass).toBe(false);
    expect(result.reason).toMatch(/3\/3/);
  });
});

describe("evaluatePilotGate — Gate 2: all invalid_model_attribution", () => {
  it("fails when all runs show invalid_model_attribution", () => {
    const runs = [
      makeRun({ pair_mode: "invalid_model_attribution", fixture_id: "a" }),
      makeRun({ pair_mode: "invalid_model_attribution", fixture_id: "b" }),
      makeRun({ pair_mode: "invalid_model_attribution", fixture_id: "c" }),
    ];
    const result = evaluatePilotGate(runs, makeState());
    expect(result.pass).toBe(false);
    expect(result.reason).toMatch(/invalid_model_attribution/);
  });

  it("passes when only 2 of 3 runs show invalid_model_attribution", () => {
    const runs = [
      makeRun({ pair_mode: "invalid_model_attribution", fixture_id: "a" }),
      makeRun({ pair_mode: "invalid_model_attribution", fixture_id: "b" }),
      makeRun({ pair_mode: "controlled", fixture_id: "c" }),
    ];
    const result = evaluatePilotGate(runs, makeState());
    expect(result.pass).toBe(true);
  });

  it("does not trigger gate 2 with an empty runs array (no pilot ran)", () => {
    const result = evaluatePilotGate([], makeState());
    expect(result.pass).toBe(true);
  });
});

describe("evaluatePilotGate — Gate 3: raw 429 storm", () => {
  it("fails when ≥2 raw arms hit 429", () => {
    const runs = [
      makeRun({ fixture_id: "a", had_429_in_raw: true }),
      makeRun({ fixture_id: "b", had_429_in_raw: true }),
      makeRun({ fixture_id: "c" }),
    ];
    const result = evaluatePilotGate(runs, makeState());
    expect(result.pass).toBe(false);
    expect(result.reason).toMatch(/2\/3.*rate.?limit/i);
  });

  it("fails when all 3 raw arms hit 429", () => {
    const runs = [
      makeRun({ had_429_in_raw: true }),
      makeRun({ had_429_in_raw: true }),
      makeRun({ had_429_in_raw: true }),
    ];
    const result = evaluatePilotGate(runs, makeState());
    expect(result.pass).toBe(false);
  });
});

describe("evaluatePilotGate — Gate 4: capacity exceeded", () => {
  it("fails when runTimeState.capacityExceeded is true", () => {
    const runs = [
      makeRun({ fixture_id: "a" }),
      makeRun({ fixture_id: "b" }),
      makeRun({ fixture_id: "c" }),
    ];
    const result = evaluatePilotGate(runs, makeState(true));
    expect(result.pass).toBe(false);
    expect(result.reason).toMatch(/projection|capacity/i);
  });

  it("passes when capacityExceeded is false", () => {
    const runs = [makeRun(), makeRun(), makeRun()];
    const result = evaluatePilotGate(runs, makeState(false));
    expect(result.pass).toBe(true);
  });
});

describe("evaluatePilotGate — gate priority", () => {
  it("gate 1 (pub=failed) is reported even when gate 2 and 3 also fire", () => {
    // Gate 1 is checked first — its message should appear.
    const runs = [
      makeRun({ controlled_valid: false, controlled_publication_state: "failed", pair_mode: "invalid_model_attribution", had_429_in_raw: true }),
      makeRun({ controlled_valid: false, controlled_publication_state: "failed", pair_mode: "invalid_model_attribution", had_429_in_raw: true }),
      makeRun({ controlled_valid: false, controlled_publication_state: "failed", pair_mode: "invalid_model_attribution", had_429_in_raw: true }),
    ];
    const result = evaluatePilotGate(runs, makeState(true));
    expect(result.pass).toBe(false);
    expect(result.reason).toMatch(/pub=failed/);
  });
});
