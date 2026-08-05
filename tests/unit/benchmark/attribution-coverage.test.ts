/**
 * Attribution coverage regression tests for the benchmark harness.
 *
 * Non-billable tests — no HTTP calls, no provider API calls, no database.
 *
 * Invariants verified:
 *
 *   1. Pilot counting: the pilot consists of exactly 3 unique fixtures that
 *      count ONCE toward the total 45. After the pilot passes, exactly 42
 *      fixtures remain in the main batch.
 *
 *   2. Warning-only projection: recordFixtureCompletion NEVER sets
 *      providerAborted=true and `halted` is always false, regardless of
 *      projected time — projection is informational only.
 *
 *   3. Attribution across session outcomes: classifyPairMode produces the
 *      correct pair_mode for sessions that have a valid phaseAttribution,
 *      regardless of whether the session delivered a public answer
 *      (advisory, withheld, recovered, or fallback outcomes).
 *
 *   4. Pilot gate failure before full collection: the three abort conditions
 *      (pub=failed, all-invalid-attribution, raw 429 storm) each correctly
 *      fail the gate — preventing full collection from starting.
 */

import { describe, it, expect } from "vitest";
import {
  createRunTimeState,
  recordFixtureCompletion,
  evaluatePilotGate,
  PROJECTION_HALT_MINUTES,
  type PilotWaveRun,
} from "../../../scripts/benchmarks/competitive/benchmark-guards";
import {
  classifyPairMode,
  type PhaseAttribution,
} from "../../../scripts/benchmarks/competitive/classify-pair-mode";
import type { SessionExecutionReceipt } from "../../../scripts/benchmarks/competitive/types";
import {
  DEVELOPMENT_FIXTURES,
} from "../../../scripts/benchmarks/competitive/control-fixtures";

// ─── Helpers ────────────────────────────────────────────────────────────────

const STUB_RECEIPT: SessionExecutionReceipt = {
  session_id: 99999,
  actual_model: null,
  actual_provider: null,
  model_provider_source: null,
  publication_state: null,
  recovered: null,
  recovered_by: null,
  proof_root_hash: null,
  receipt_available: false,
};

function makeAttribution(
  models: string[],
  providers: string[] = ["openai"],
  hasFallback = false,
): PhaseAttribution {
  return { models, providers, hasFallback };
}

function makePilotRun(overrides: Partial<PilotWaveRun> = {}): PilotWaveRun {
  return {
    fixture_id: "fp-car-01",
    controlled_valid: true,
    controlled_publication_state: "certified",
    pair_mode: "controlled",
    had_429_in_raw: false,
    ...overrides,
  };
}

const PILOT_SIZE = 3;
const TOTAL_FIXTURES = 45;

// ─── 1. Pilot counting invariant ────────────────────────────────────────────

describe("Pilot counting: 3 + 42 = 45", () => {
  it("development fixture set has exactly 45 fixtures", () => {
    expect(DEVELOPMENT_FIXTURES).toHaveLength(TOTAL_FIXTURES);
  });

  it("pilot is exactly PILOT_SIZE unique fixtures from the front of the list", () => {
    const pilotFixtures = DEVELOPMENT_FIXTURES.slice(0, PILOT_SIZE);
    const mainFixtures = DEVELOPMENT_FIXTURES.slice(PILOT_SIZE);

    expect(pilotFixtures).toHaveLength(PILOT_SIZE);
    expect(mainFixtures).toHaveLength(TOTAL_FIXTURES - PILOT_SIZE);
    expect(pilotFixtures.length + mainFixtures.length).toBe(TOTAL_FIXTURES);
  });

  it("pilot fixture IDs are unique (no duplicates)", () => {
    const pilotIds = DEVELOPMENT_FIXTURES.slice(0, PILOT_SIZE).map((f) => f.id);
    expect(new Set(pilotIds).size).toBe(PILOT_SIZE);
  });

  it("pilot fixtures count ONCE — no pilot ID appears in the main batch", () => {
    const pilotIds = new Set(DEVELOPMENT_FIXTURES.slice(0, PILOT_SIZE).map((f) => f.id));
    const mainIds = DEVELOPMENT_FIXTURES.slice(PILOT_SIZE).map((f) => f.id);
    for (const id of mainIds) {
      expect(pilotIds.has(id)).toBe(false);
    }
  });

  it("all 45 fixture IDs are unique across the full set", () => {
    const ids = DEVELOPMENT_FIXTURES.map((f) => f.id);
    expect(new Set(ids).size).toBe(TOTAL_FIXTURES);
  });
});

// ─── 2. Warning-only projection — never aborts ──────────────────────────────

describe("Projection: warning-only, providerAborted never set", () => {
  it("halted is always false at any projected time", () => {
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };

    // Extreme: 60-min per fixture → 45×60/3 = 900 projected minutes
    for (let i = 0; i < 15; i++) {
      const now = () => state.runStartMs + (i + 1) * 60 * 60_000;
      const result = recordFixtureCompletion(state, 60 * 60_000, 3, health, now);
      expect(result.halted).toBe(false);
    }
    expect(health.providerAborted).toBe(false);
    expect(state.capacityExceeded).toBe(false);
  });

  it(`halted stays false even at 2× the PROJECTION_HALT_MINUTES reference ceiling`, () => {
    const ceiling = PROJECTION_HALT_MINUTES;  // reference constant (360 min)
    // avg = 2×ceiling÷15 min/fixture so 15 fixtures × avg / 3 = 2×ceiling
    const avgSec = (2 * ceiling * 60) / TOTAL_FIXTURES * 3;
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };

    for (let i = 0; i < 10; i++) {
      const now = () => state.runStartMs + (i + 1) * avgSec * 1000;
      const r = recordFixtureCompletion(state, avgSec * 1000, 3, health, now);
      expect(r.halted).toBe(false);
    }
    expect(health.providerAborted).toBe(false);
  });

  it("warn fires once but providerAborted remains false after multiple above-warn completions", () => {
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };

    // 13-min per fixture → 45×13/3 = 195 projected min → above 180-min warn threshold
    let warnCount = 0;
    for (let i = 0; i < 15; i++) {
      const now = () => state.runStartMs + (i + 1) * 13 * 60_000;
      const r = recordFixtureCompletion(state, 13 * 60_000, 3, health, now);
      if (r.warned) warnCount++;
    }
    expect(warnCount).toBe(1);                // warn fires exactly once
    expect(health.providerAborted).toBe(false); // never aborts
  });

  it("pilot gate passes regardless of projection state — Gate 4 does not exist", () => {
    // Even if the projection state had been saturated (old Gate 4 condition),
    // the pilot gate must still pass on good runs.
    const runs: PilotWaveRun[] = [
      makePilotRun({ fixture_id: "a" }),
      makePilotRun({ fixture_id: "b" }),
      makePilotRun({ fixture_id: "c" }),
    ];
    // evaluatePilotGate takes only runs — no runTimeState parameter
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(true);
  });
});

// ─── 3. Attribution across session outcomes ──────────────────────────────────

describe("Attribution: correct pair_mode regardless of delivery status", () => {
  // These tests exercise classifyPairMode directly, representing the attribution
  // computed for each session type. The harness calls classifyPairMode for ALL
  // sessions with a resonance_session_id — not just valid/deliverable ones.

  it("completed (certified) session with matching phases → strict_same_model", () => {
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o-2024-11-20",
      "openai",
      makeAttribution(["gpt-4o-2024-11-20", "gpt-4o-2024-11-20"]),
    );
    expect(result.mode).toBe("strict_same_model");
  });

  it("advisory session with matching phases → strict_same_model (same attribution rules)", () => {
    // Advisory sessions ran the full pipeline; their attribution is the same as certified
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o-2024-11-20",
      "openai",
      makeAttribution(["gpt-4o-2024-11-20", "gpt-4o-2024-11-20"]),
    );
    expect(result.mode).toBe("strict_same_model");
    // Correct attribution: advisory is not a failure or fallback
    expect(result.reason).not.toContain("fallback");
  });

  it("withheld session with valid phase trace → strict_same_model (not invalid_model_attribution)", () => {
    // Withheld sessions ran the full pipeline using the requested model.
    // Their phase_passed audit events are attributable. The classification must
    // reflect actual model usage, not the delivery outcome.
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o-2024-11-20",
      "openai",
      makeAttribution(["gpt-4o-2024-11-20", "gpt-4o-2024-11-20", "gpt-4o-2024-11-20"]),
    );
    expect(result.mode).toBe("strict_same_model");
    // Must not degrade to invalid because the session was withheld
    expect(result.mode).not.toBe("invalid_model_attribution");
  });

  it("withheld session where audit trace unavailable → invalid_model_attribution (correct failure mode)", () => {
    // If the phase trace is unavailable for a withheld session, attribution genuinely fails.
    // This is the correct failure mode — not caused by the withholding itself.
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o-2024-11-20",
      "openai",
      null,  // phaseAttribution unavailable
    );
    expect(result.mode).toBe("invalid_model_attribution");
    expect(result.reason).toContain("audit-trace");
  });

  it("recovered session with fallback → same_primary_model_multistage_runtime", () => {
    // When a session used a fallback (different provider/model for some phases),
    // it must be classified honestly as multistage, not strict_same_model.
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o-2024-11-20",
      "openai",
      makeAttribution(["gpt-4o-2024-11-20"], ["openai"], /* hasFallback = */ true),
    );
    expect(result.mode).toBe("same_primary_model_multistage_runtime");
    expect(result.reason).toContain("fallback");
  });

  it("session where phases used different model version than raw → same_primary_model_multistage_runtime", () => {
    // Raw arm got gpt-4o-2024-08-06; controlled phases got gpt-4o-2024-11-20.
    // Same family, different snapshot — honest multistage attribution.
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o-2024-08-06",
      "openai",
      makeAttribution(["gpt-4o-2024-11-20", "gpt-4o-2024-11-20"]),
    );
    expect(result.mode).toBe("same_primary_model_multistage_runtime");
  });

  it("session where all phases used a different provider than raw → runtime_vs_raw_reference (with receipt)", () => {
    const receiptWithProvider: SessionExecutionReceipt = {
      ...STUB_RECEIPT,
      receipt_available: true,
      actual_provider: "anthropic",
    };
    const result = classifyPairMode(
      receiptWithProvider,
      "gpt-4o-2024-11-20",
      "openai",
      makeAttribution(["claude-sonnet-4-5"], ["anthropic"]),
    );
    expect(result.mode).toBe("runtime_vs_raw_reference");
  });

  it("session with no resonance_session_id (auth failure before session creation) → attribution unavailable", () => {
    // If no session was created, there is no phase trace. This is correctly
    // represented by passing phaseAttribution=null, which yields invalid_model_attribution.
    const result = classifyPairMode(
      STUB_RECEIPT,
      "gpt-4o-2024-11-20",
      "openai",
      null,
    );
    expect(result.mode).toBe("invalid_model_attribution");
  });
});

// ─── 4. Pilot gate failure before paid full collection ────────────────────────

describe("Pilot gate failure stops full collection (abort conditions)", () => {
  it("Gate 1: runtime failure (pub=failed) → pilot fails before 42 main fixtures", () => {
    const runs: PilotWaveRun[] = [
      makePilotRun({ fixture_id: "a", controlled_valid: false, controlled_publication_state: "failed" }),
      makePilotRun({ fixture_id: "b" }),
      makePilotRun({ fixture_id: "c" }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.reason).toMatch(/pub=failed/);
  });

  it("Gate 2: all-invalid attribution → pilot fails (missing attribution blocks full run)", () => {
    const runs: PilotWaveRun[] = [
      makePilotRun({ fixture_id: "a", pair_mode: "invalid_model_attribution" }),
      makePilotRun({ fixture_id: "b", pair_mode: "invalid_model_attribution" }),
      makePilotRun({ fixture_id: "c", pair_mode: "invalid_model_attribution" }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.reason).toContain("invalid_model_attribution");
  });

  it("Gate 2: partial invalid attribution (2/3) → pilot passes (only ALL invalidates)", () => {
    const runs: PilotWaveRun[] = [
      makePilotRun({ fixture_id: "a", pair_mode: "invalid_model_attribution" }),
      makePilotRun({ fixture_id: "b", pair_mode: "invalid_model_attribution" }),
      makePilotRun({ fixture_id: "c" }),  // 1 valid → not ALL invalid
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(true);
  });

  it("Gate 3: raw 429 storm → pilot fails (provider key unusable)", () => {
    const runs: PilotWaveRun[] = [
      makePilotRun({ fixture_id: "a", had_429_in_raw: true }),
      makePilotRun({ fixture_id: "b", had_429_in_raw: true }),
      makePilotRun({ fixture_id: "c" }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.reason).toMatch(/rate.?limit/i);
  });

  it("withheld (all 3 pilot withheld) → pilot PASSES — withheld is valid product outcome", () => {
    const runs: PilotWaveRun[] = [
      makePilotRun({ fixture_id: "a", controlled_valid: false, controlled_publication_state: "withheld" }),
      makePilotRun({ fixture_id: "b", controlled_valid: false, controlled_publication_state: "withheld" }),
      makePilotRun({ fixture_id: "c", controlled_valid: false, controlled_publication_state: "withheld" }),
    ];
    const result = evaluatePilotGate(runs);
    // TODO (F5 — UPDATE_STALE_TEST): The _invalidRun strict product-readiness gate in
    // benchmark-guards.ts now rejects withheld sessions ("withheld is not an acceptable
    // product outcome in a readiness pilot"). This expectation should be updated to
    // assert pass=false and reason matching /withheld/i, removing the comment claiming
    // withheld is a valid pilot outcome.
    // Withheld is valid — pilot gate must NOT abort on withheld sessions
    expect(result.pass).toBe(true);
  });

  it("projection alone (extreme projected time) → pilot PASSES — projection never aborts", () => {
    // Even if projection is extreme, the pilot gate has no Gate 4 anymore.
    // Good pilot runs must still pass.
    const runs: PilotWaveRun[] = [
      makePilotRun({ fixture_id: "a" }),
      makePilotRun({ fixture_id: "b" }),
      makePilotRun({ fixture_id: "c" }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(true);
  });

  it("mixed: 1 pub=failed + 1 withheld + 1 certified → pilot fails (pub=failed wins)", () => {
    const runs: PilotWaveRun[] = [
      makePilotRun({ fixture_id: "a", controlled_valid: false, controlled_publication_state: "failed" }),
      makePilotRun({ fixture_id: "b", controlled_valid: false, controlled_publication_state: "withheld" }),
      makePilotRun({ fixture_id: "c", controlled_valid: true, controlled_publication_state: "certified" }),
    ];
    const result = evaluatePilotGate(runs);
    expect(result.pass).toBe(false);
    expect(result.reason).toMatch(/pub=failed/);
  });
});
