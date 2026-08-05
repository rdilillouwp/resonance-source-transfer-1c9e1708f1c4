/**
 * Regression tests for D1 fix: Gate 0 in evaluatePilotGate.
 *
 * Prior to this fix, a session like session-2986 (timed-out, produced no output,
 * publication_state=null, controlled_valid=false) would pass all three existing
 * gates and allow the pilot to proceed with a broken fixture.
 *
 * Gate 0 catches any run where:
 *   - controlled_valid=false AND controlled_publication_state is null or ""
 *   - OR collector_state is "timeout" or "error"
 */

import { describe, it, expect } from "vitest";
import {
  evaluatePilotGate,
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

describe("evaluatePilotGate — Gate 0: null/empty publication_state (D1 fix)", () => {
  it("fails when any controlled run has null publication_state and controlled_valid=false", () => {
    // This is the exact session-2986 scenario: timed out, produced no terminal outcome.
    const runs = [
      makeRun({ fixture_id: "fp-biz-01" }),
      makeRun({ fixture_id: "fp-rel-01" }),
      makeRun({
        fixture_id: "fp-grief-01",
        controlled_valid: false,
        controlled_publication_state: null,
      }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.blockedBy).toBe("controlled_run_not_delivery_valid");
    expect(result.reason).toMatch(/null|pub=null|controlled run/i);
    expect(result.issues.some(i => i.includes("fp-grief-01"))).toBe(true);
  });

  it("fails when any controlled run has empty string publication_state and controlled_valid=false", () => {
    const runs = [
      makeRun({ fixture_id: "a" }),
      makeRun({
        fixture_id: "b",
        controlled_valid: false,
        controlled_publication_state: "",
      }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.blockedBy).toBe("controlled_run_not_delivery_valid");
    expect(result.reason).toMatch(/controlled run|delivery-valid/i);
  });

  it("fails when collector_state is timeout", () => {
    const runs = [
      makeRun({ fixture_id: "a" }),
      makeRun({
        fixture_id: "b",
        controlled_valid: false,
        controlled_publication_state: null,
        collector_state: "timeout",
      }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.blockedBy).toBe("controlled_run_not_delivery_valid");
    expect(result.reason).toMatch(/controlled run|timeout/i);
    expect(result.issues.some(i => i.includes("timeout"))).toBe(true);
  });

  it("fails when collector_state is error", () => {
    const runs = [
      makeRun({
        fixture_id: "a",
        controlled_valid: false,
        controlled_publication_state: null,
        collector_state: "error",
      }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.blockedBy).toBe("controlled_run_not_delivery_valid");
    expect(result.reason).toMatch(/controlled run|error/i);
  });

  it("fails when null pub_state run is valid=true (valid=true does not override null publication state)", () => {
    // The strict gate catches any run where pub_state is null, regardless of controlled_valid.
    // A null publication state means the session produced no terminal outcome.
    const runs = [
      makeRun({ fixture_id: "a", controlled_valid: true, controlled_publication_state: null }),
      makeRun({ fixture_id: "b" }),
      makeRun({ fixture_id: "c" }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.blockedBy).toBe("controlled_run_not_delivery_valid");
    expect(result.reason).toMatch(/null|pub=null|not delivery-valid/i);
  });

  it("fails when withheld run is invalid (withheld is not a delivery-grade outcome)", () => {
    // Withheld is caught by the strict readiness gate: it is not a delivery-valid product outcome.
    const runs = [
      makeRun({ fixture_id: "a", controlled_valid: false, controlled_publication_state: "withheld" }),
      makeRun({ fixture_id: "b" }),
      makeRun({ fixture_id: "c" }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.blockedBy).toBe("controlled_run_not_delivery_valid");
    expect(result.reason).toMatch(/withheld/i);
  });

  it("strict readiness gate fires before Gate 0 and Gate 1 when multiple conditions apply", () => {
    // The strict _invalidRun gate checks all failure modes: null pub, failed, withheld, etc.
    // It fires for the first failing fixture and returns a fixture-specific message.
    const runs = [
      makeRun({
        fixture_id: "a",
        controlled_valid: false,
        controlled_publication_state: null,
      }),
      makeRun({
        fixture_id: "b",
        controlled_valid: false,
        controlled_publication_state: "failed",
      }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.blockedBy).toBe("controlled_run_not_delivery_valid");
    expect(result.reason).toMatch(/null|pub=null|controlled run/i);
  });

  it("all 3 runs with null pub state fails with fixture-specific reason", () => {
    const runs = [
      makeRun({ fixture_id: "a", controlled_valid: false, controlled_publication_state: null }),
      makeRun({ fixture_id: "b", controlled_valid: false, controlled_publication_state: null }),
      makeRun({ fixture_id: "c", controlled_valid: false, controlled_publication_state: null }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.blockedBy).toBe("controlled_run_not_delivery_valid");
    // Strict gate returns a fixture-specific message for the first failing run
    expect(result.reason).toMatch(/fixture "a"/i);
  });

  it("passes when collector_state is ok (explicit ok)", () => {
    const runs = [
      makeRun({ fixture_id: "a", collector_state: "ok" }),
      makeRun({ fixture_id: "b", collector_state: "ok" }),
      makeRun({ fixture_id: "c", collector_state: "ok" }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(true);
  });

  it("passes when collector_state is absent (undefined = ok)", () => {
    const runs = [
      makeRun({ fixture_id: "a" }),
      makeRun({ fixture_id: "b" }),
    ];
    // collector_state not set — should default to OK behavior
    expect(runs[0].collector_state).toBeUndefined();
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(true);
  });
});
