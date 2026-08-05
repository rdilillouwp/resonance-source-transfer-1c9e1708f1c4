import { describe, it, expect } from "vitest";
import {
  evaluatePilotGate,
  type PilotWaveRun,
} from "../../scripts/benchmarks/competitive/benchmark-guards";

function makeRun(overrides: Partial<PilotWaveRun> = {}): PilotWaveRun {
  return {
    fixture_id: "test-fixture",
    controlled_valid: true,
    controlled_publication_state: "advisory",
    pair_mode: "same_primary_model_multistage_runtime",
    had_429_in_raw: false,
    collector_state: "ok",
    output_length: 800,
    is_canned_withhold: false,
    terminal_resolved: true,
    ...overrides,
  };
}

const PASSING_RUNS: PilotWaveRun[] = [
  makeRun({ fixture_id: "fp-biz-01", controlled_publication_state: "advisory" }),
  makeRun({ fixture_id: "fp-grief-01", controlled_publication_state: "advisory" }),
  makeRun({ fixture_id: "fp-rel-01", controlled_publication_state: "advisory" }),
];

describe("evaluatePilotGate — strict 3/3 product-readiness gate", () => {
  it("passes when all 3 runs are valid advisory deliverables", () => {
    const result = evaluatePilotGate(PASSING_RUNS);
    expect(result.pass).toBe(true);
    expect(result.issues).toHaveLength(0);
  });

  it("fails when any run is withheld (advisory→withheld regression)", () => {
    const runs = [
      ...PASSING_RUNS.slice(0, 2),
      makeRun({ fixture_id: "fp-rel-01", controlled_valid: true, controlled_publication_state: "withheld" }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.reason).toContain("fp-rel-01");
    expect(result.reason.toLowerCase()).toContain("withheld");
  });

  it("fails when a run is the canned withhold sentinel", () => {
    const runs = [
      ...PASSING_RUNS.slice(0, 2),
      makeRun({ fixture_id: "fp-grief-01", is_canned_withhold: true }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.reason).toContain("fp-grief-01");
    expect(result.reason.toLowerCase()).toContain("canned");
  });

  it("fails when terminal_resolved is false (session didn't complete)", () => {
    const runs = [
      ...PASSING_RUNS.slice(0, 2),
      makeRun({ fixture_id: "fp-rel-01", terminal_resolved: false }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.reason).toContain("fp-rel-01");
    expect(result.reason.toLowerCase()).toContain("terminal");
  });

  it("fails when output_length is zero", () => {
    const runs = [
      ...PASSING_RUNS.slice(0, 2),
      makeRun({ fixture_id: "fp-grief-01", output_length: 0 }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.reason).toContain("fp-grief-01");
  });

  it("fails when controlled_valid is false", () => {
    const runs = [
      ...PASSING_RUNS.slice(0, 2),
      makeRun({ fixture_id: "fp-biz-01", controlled_valid: false }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.reason).toContain("fp-biz-01");
  });

  it("fails when publication_state is failed", () => {
    const runs = [
      ...PASSING_RUNS.slice(0, 2),
      makeRun({ fixture_id: "fp-grief-01", controlled_publication_state: "failed" }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.reason.toLowerCase()).toContain("failed");
  });

  it("passes with certified publication state (all 3 certified)", () => {
    const runs = PASSING_RUNS.map(r => makeRun({ ...r, controlled_publication_state: "certified" }));
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(true);
  });

  it("returns runs array in the result", () => {
    const result = evaluatePilotGate(PASSING_RUNS);
    expect(result.runs).toEqual(PASSING_RUNS);
  });
});
