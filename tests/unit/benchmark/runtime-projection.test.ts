/**
 * Runtime projection guard — unit tests.
 *
 * Verifies that recordFixtureCompletion:
 *   - Returns no projection before PROJECTION_MIN_SAMPLES completions.
 *   - Correctly projects total wall-clock time based on elapsed/completed rate.
 *   - Warns at > PROJECTION_WARN_MINUTES projected, only on the first occurrence.
 *   - NEVER aborts — projection is informational only; `halted` is always false
 *     and `providerAborted` is never set regardless of projected time.
 *   - Accounts for concurrency in the projection formula.
 */

import { describe, it, expect } from "vitest";
import {
  createRunTimeState,
  recordFixtureCompletion,
  PROJECTION_MIN_SAMPLES,
  PROJECTION_WARN_MINUTES,
  PROJECTION_HALT_MINUTES,
  type RunTimeState,
} from "../../../scripts/benchmarks/competitive/benchmark-guards";

const CONCURRENCY = 3;
const TOTAL_FIXTURES = 45;

// Helper: feed N completions at a constant rate into the state and return the last result.
function feedCompletions(
  state: RunTimeState,
  health: { providerAborted: boolean },
  count: number,
  avgFixtureSec: number,
  concurrency = CONCURRENCY,
): ReturnType<typeof recordFixtureCompletion> {
  const nowStart = state.runStartMs;
  let result = { projectedMinutes: 0, avgFixtureSec: 0, warned: false, halted: false };

  for (let i = 0; i < count; i++) {
    // Simulate wall-clock: each fixture in its slot adds avgFixtureSec / concurrency to elapsed
    const elapsed = ((i + 1) * avgFixtureSec * 1000) / concurrency;
    const nowFn = () => nowStart + elapsed;
    result = recordFixtureCompletion(state, avgFixtureSec * 1000, concurrency, health, nowFn);
  }
  return result;
}

describe("recordFixtureCompletion", () => {

  // ─── No projection before minimum samples ──────────────────────────────

  it("returns projectedMinutes=0 before PROJECTION_MIN_SAMPLES completions", () => {
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };

    for (let i = 0; i < PROJECTION_MIN_SAMPLES - 1; i++) {
      const result = recordFixtureCompletion(state, 5 * 60_000, CONCURRENCY, health, () => (i + 1) * 60_000);
      expect(result.projectedMinutes).toBe(0);
      expect(result.warned).toBe(false);
      expect(result.halted).toBe(false);
    }
    expect(health.providerAborted).toBe(false);
  });

  // ─── Projection accuracy ────────────────────────────────────────────────

  it("projects 60 min when avg fixture = 4 min with concurrency=3 and 45 fixtures", () => {
    // 45 fixtures / 3 concurrency × 4 min each = 60 min
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };
    const result = feedCompletions(state, health, PROJECTION_MIN_SAMPLES, 4 * 60);
    expect(result.projectedMinutes).toBeCloseTo(60, 0);
  });

  it("projects 75 min when avg fixture = 5 min with concurrency=3 and 45 fixtures", () => {
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };
    const result = feedCompletions(state, health, PROJECTION_MIN_SAMPLES, 5 * 60);
    expect(result.projectedMinutes).toBeCloseTo(75, 0);
  });

  it("projects 120 min when avg fixture = 8 min with concurrency=3 and 45 fixtures", () => {
    // 45 × 8 / 3 = 120 min
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };
    const result = feedCompletions(state, health, PROJECTION_MIN_SAMPLES, 8 * 60);
    expect(result.projectedMinutes).toBeCloseTo(120, 0);
  });

  // ─── Warn threshold ─────────────────────────────────────────────────────

  it(`warns at first projection that exceeds ${PROJECTION_WARN_MINUTES} min`, () => {
    // 12.5-min avg: 45 × 12.5 / 3 = 187.5 min — just above the warn boundary (180 min)
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };
    const result = feedCompletions(state, health, PROJECTION_MIN_SAMPLES, 12 * 60 + 30);
    expect(result.warned).toBe(true);
    expect(state.projectionWarnedMin).toBeGreaterThan(0);
  });

  it("does NOT warn when projected is under the warn threshold", () => {
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };
    // 4 min avg: projects to 60 min — safely under 180 min
    const result = feedCompletions(state, health, PROJECTION_MIN_SAMPLES, 4 * 60);
    expect(result.warned).toBe(false);
    expect(state.projectionWarnedMin).toBe(0);
  });

  it("only warns ONCE even when subsequent projections stay above the warn threshold", () => {
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };

    let warnCount = 0;
    const nowStart = state.runStartMs;

    // 13-min avg: 45 × 13 / 3 = 195 min — above the 180-min warn threshold
    for (let i = 0; i < PROJECTION_MIN_SAMPLES + 5; i++) {
      const elapsed = ((i + 1) * 13 * 60 * 1000) / CONCURRENCY;
      const nowFn = () => nowStart + elapsed;
      const r = recordFixtureCompletion(state, 13 * 60 * 1000, CONCURRENCY, health, nowFn);
      if (r.warned) warnCount++;
    }
    expect(warnCount).toBe(1);
  });

  // ─── Projection is informational only — never aborts ────────────────────

  it(`does NOT set providerAborted even when projected exceeds ${PROJECTION_HALT_MINUTES} min`, () => {
    // 24.5-min avg: 45 × 24.5 / 3 = 367.5 min — well above the reference ceiling
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };
    const result = feedCompletions(state, health, PROJECTION_MIN_SAMPLES, 24 * 60 + 30);

    expect(result.halted).toBe(false);
    expect(state.capacityExceeded).toBe(false);
    expect(health.providerAborted).toBe(false);
  });

  it("does NOT set providerAborted when projected is under the reference ceiling", () => {
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };
    // 5-min avg: 45 × 5 / 3 = 75 min — safely below the ceiling
    feedCompletions(state, health, PROJECTION_MIN_SAMPLES, 5 * 60);
    expect(state.capacityExceeded).toBe(false);
    expect(health.providerAborted).toBe(false);
  });

  it("halted is always false — even at extreme projected times far above any ceiling", () => {
    // 60-min avg: 45 × 60 / 3 = 900 min — extreme
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };
    const nowStart = state.runStartMs;

    let haltCount = 0;
    for (let i = 0; i < 20; i++) {
      const elapsed = ((i + 1) * 60 * 60 * 1000) / CONCURRENCY;
      const r = recordFixtureCompletion(state, 60 * 60 * 1000, CONCURRENCY, health, () => nowStart + elapsed);
      if (r.halted) haltCount++;
    }
    expect(haltCount).toBe(0);
    expect(health.providerAborted).toBe(false);
    expect(state.capacityExceeded).toBe(false);
  });

  it("warn fires but run continues — providerAborted stays false after warn", () => {
    // Projection warns but must NEVER abort
    const state = createRunTimeState(TOTAL_FIXTURES, 0);
    const health = { providerAborted: false };
    // 13-min avg → warns; then continue with more fixtures
    const warnResult = feedCompletions(state, health, PROJECTION_MIN_SAMPLES, 13 * 60);
    expect(warnResult.warned).toBe(true);
    expect(health.providerAborted).toBe(false);

    // Continue collecting more fixtures after the warning
    feedCompletions(state, health, 10, 13 * 60);
    expect(health.providerAborted).toBe(false);
  });

  // ─── Concurrency scaling ────────────────────────────────────────────────

  it("scales projection correctly with different concurrency values", () => {
    // concurrency=1: 10 fixtures × 6 min = 60 min projected
    const state1 = createRunTimeState(10, 0);
    const health1 = { providerAborted: false };
    const r1 = feedCompletions(state1, health1, PROJECTION_MIN_SAMPLES, 6 * 60, 1);
    expect(r1.projectedMinutes).toBeCloseTo(60, 0);

    // concurrency=6: 10 fixtures × 6 min / 6 = 10 min projected
    const state6 = createRunTimeState(10, 0);
    const health6 = { providerAborted: false };
    const r6 = feedCompletions(state6, health6, PROJECTION_MIN_SAMPLES, 6 * 60, 6);
    expect(r6.projectedMinutes).toBeCloseTo(10, 0);
  });
});
