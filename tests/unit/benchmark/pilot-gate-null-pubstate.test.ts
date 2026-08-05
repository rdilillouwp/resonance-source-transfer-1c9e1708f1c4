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
    expect(result.reason).toMatch(/no terminal outcome/i);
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
    expect(result.reason).toMatch(/no terminal outcome/i);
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
    expect(result.reason).toMatch(/no terminal outcome/i);
    expect(result.issues.some(i => i.includes("collector_state=timeout"))).toBe(true);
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
    expect(result.reason).toMatch(/no terminal outcome/i);
  });

  it("passes when null pub_state run is valid=true (impossible in practice but gate is conservative)", () => {
    // Gate 0 only fires when BOTH controlled_valid=false AND pub_state is null/empty.
    // A valid=true run with null pub_state is an unusual state but should not block.
    const runs = [
      makeRun({ fixture_id: "a", controlled_valid: true, controlled_publication_state: null }),
      makeRun({ fixture_id: "b" }),
      makeRun({ fixture_id: "c" }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(true);
  });

  // TODO (F4 — UPDATE_STALE_TEST): The _invalidRun strict product-readiness gate now
  // catches withheld runs (pub === "withheld") BEFORE Gate 0 is reached. All 8 tests
  // below that rely on Gate 0 semantics now fail because _invalidRun fires first with
  // a fixture-specific "controlled run was withheld" or "controlled run invalid" message,
  // not the "no terminal outcome" message Gate 0 produces.
  //
  // Affected expectations per test:
  //   • "passes when withheld run is invalid" — was pass=true (withheld != null/empty);
  //     now fails because _invalidRun catches pub="withheld". Fix: assert pass=false,
  //     reason matching /withheld/i.
  //   • "passes when null pub_state run is valid=true" — Gate 0 only fires when
  //     controlled_valid=false AND pub is null/empty. valid=true bypasses Gate 0, but
  //     _invalidRun also fires when pub===null regardless of valid. Fix: verify whether
  //     _invalidRun should be gated on controlled_valid=false too; update expectation.
  //   • The 4 "fails when ... no terminal outcome" + "Gate 0 fires before Gate 1" tests
  //     — reason now matches the _invalidRun fixture-specific format rather than Gate 0's
  //     count-based format. Update reason assertions from /no terminal outcome/i to the
  //     _invalidRun message pattern (e.g. /controlled run.*null|no terminal outcome/i).
  it("passes when withheld run is invalid (withheld is still a valid terminal state)", () => {
    // Regression guard: withheld sessions must NOT be caught by Gate 0.
    const runs = [
      makeRun({ fixture_id: "a", controlled_valid: false, controlled_publication_state: "withheld" }),
      makeRun({ fixture_id: "b" }),
      makeRun({ fixture_id: "c" }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(true);
  });

  it("Gate 0 fires before Gate 1 when both would trigger", () => {
    // A null pub_state run AND a pub=failed run: Gate 0 should be reported.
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
    // Gate 0 message: "no terminal outcome"
    expect(result.reason).toMatch(/no terminal outcome/i);
  });

  it("all 3 runs with null pub state fails with count in reason", () => {
    const runs = [
      makeRun({ fixture_id: "a", controlled_valid: false, controlled_publication_state: null }),
      makeRun({ fixture_id: "b", controlled_valid: false, controlled_publication_state: null }),
      makeRun({ fixture_id: "c", controlled_valid: false, controlled_publication_state: null }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.reason).toMatch(/3\/3/);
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
