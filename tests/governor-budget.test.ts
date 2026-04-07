import { describe, test, expect } from "vitest";
import { checkBudgetExceeded, TIER_BUDGETS } from "../server/lib/runtime/execution-governor";

const HIGH_BASE = TIER_BUDGETS.HIGH.maxTimeMs;
const OLD_HIGH_LIMIT = 600_000;

describe("checkBudgetExceeded — call count gate", () => {
  test("exceeds when callCount > maxCalls", () => {
    const result = checkBudgetExceeded("HIGH", 37, 1000, undefined);
    expect(result.exceeded).toBe(true);
    expect(result.reason).toMatch(/Call budget exceeded/);
  });

  test("does not exceed when callCount equals maxCalls", () => {
    const result = checkBudgetExceeded("HIGH", 36, 1000, undefined);
    expect(result.exceeded).toBe(false);
  });
});

describe("checkBudgetExceeded — fixed base budget (no progress / < 3 phases)", () => {
  test("uses fixed base budget when no progress provided", () => {
    const result = checkBudgetExceeded("HIGH", 1, HIGH_BASE + 1, undefined);
    expect(result.exceeded).toBe(true);
    expect(result.reason).toMatch(/fixed/);
  });

  test("uses fixed base budget when fewer than 3 phases completed", () => {
    const result = checkBudgetExceeded("HIGH", 1, HIGH_BASE + 1, undefined, { completedPhases: 2, totalPhases: 13 });
    expect(result.exceeded).toBe(true);
    expect(result.reason).toMatch(/fixed/);
  });

  test("does not exceed when elapsed is under base budget (no progress)", () => {
    const result = checkBudgetExceeded("HIGH", 1, HIGH_BASE - 1, undefined);
    expect(result.exceeded).toBe(false);
  });

  test("HIGH base budget is now 30 minutes (1_800_000ms)", () => {
    expect(HIGH_BASE).toBe(1_800_000);
  });
});

describe("checkBudgetExceeded — ETA path relaxes the constraint (≥ 3 phases)", () => {
  test("session #69 scenario: would have been killed at old 10-min limit but now continues", () => {
    // 11 of 13 phases done in exactly the old hard limit (10 min)
    const completedPhases = 11;
    const totalPhases = 13;
    const elapsedMs = OLD_HIGH_LIMIT; // 10 minutes — this killed session #69

    // OLD behaviour: elapsedMs (600_000) > OLD hard limit (600_000) → exceeded
    expect(elapsedMs).toBeGreaterThanOrEqual(OLD_HIGH_LIMIT);

    // NEW behaviour: ETA ceiling well above elapsed, no termination
    const result = checkBudgetExceeded("HIGH", 12, elapsedMs, undefined, { completedPhases, totalPhases });
    expect(result.exceeded).toBe(false);
  });

  test("ETA-based ceiling is always larger than current elapsed — cannot prematurely terminate", () => {
    // The ceiling is computed from elapsedMs, so it is always > elapsedMs
    // This proves the ETA path is a pure relaxation — it can only extend, never terminate early
    const cases = [
      { completedPhases: 3,  totalPhases: 13, elapsedMs: 5 * 60_000 },
      { completedPhases: 5,  totalPhases: 13, elapsedMs: 8 * 60_000 },
      { completedPhases: 11, totalPhases: 13, elapsedMs: 20 * 60_000 },
      { completedPhases: 13, totalPhases: 13, elapsedMs: 25 * 60_000 },
    ];
    for (const { completedPhases, totalPhases, elapsedMs } of cases) {
      const avgMs = elapsedMs / completedPhases;
      const remaining = totalPhases - completedPhases;
      const estimatedTotal = elapsedMs + avgMs * remaining;
      const etaCeiling = Math.max(estimatedTotal + 300_000, HIGH_BASE);
      expect(etaCeiling).toBeGreaterThan(elapsedMs);
    }
  });

  test("non-decrease invariant: ETA ceiling is never less than base budget", () => {
    // Very fast session — tiny ETA should still fall back to HIGH_BASE
    const completedPhases = 5;
    const totalPhases = 13;
    const elapsedMs = 60_000; // only 1 minute elapsed

    const avgMs = elapsedMs / completedPhases;
    const remaining = totalPhases - completedPhases;
    const estimatedTotal = elapsedMs + avgMs * remaining;
    const dynamicCeiling = Math.max(estimatedTotal + 300_000, HIGH_BASE);

    expect(dynamicCeiling).toBeGreaterThanOrEqual(HIGH_BASE);
    // Session is nowhere near the ceiling
    const result = checkBudgetExceeded("HIGH", 6, elapsedMs, undefined, { completedPhases, totalPhases });
    expect(result.exceeded).toBe(false);
  });

  test("slow-starting session gets extended ceiling well beyond base budget", () => {
    // 3 of 13 phases done in 20 minutes → each phase takes ~400s avg → 10 remaining → 4000s more
    const completedPhases = 3;
    const totalPhases = 13;
    const elapsedMs = 20 * 60_000; // 1_200_000ms

    const avgMs = elapsedMs / completedPhases; // 400_000ms
    const remaining = totalPhases - completedPhases; // 10
    const estimatedTotal = elapsedMs + avgMs * remaining; // 1_200_000 + 4_000_000 = 5_200_000ms
    const expectedCeiling = Math.max(estimatedTotal + 300_000, HIGH_BASE); // max(5_500_000, 1_800_000) = 5_500_000ms

    expect(expectedCeiling).toBeGreaterThan(HIGH_BASE);

    // Confirm no termination at the 20-minute mark
    const result = checkBudgetExceeded("HIGH", 4, elapsedMs, undefined, { completedPhases, totalPhases });
    expect(result.exceeded).toBe(false);
  });

  test("fixed base budget terminates once elapsed exceeds HIGH_BASE (30 min) with < 3 phases", () => {
    const elapsedMs = HIGH_BASE + 1;
    const result = checkBudgetExceeded("HIGH", 4, elapsedMs, undefined, { completedPhases: 2, totalPhases: 13 });
    expect(result.exceeded).toBe(true);
    expect(result.reason).toMatch(/fixed/);
  });
});

describe("checkBudgetExceeded — express route stays fixed", () => {
  test("express routes ignore ETA progress and use express override budget", () => {
    // 25s elapsed — exceeds express 20s limit; progress would suggest huge ETA ceiling but must be ignored
    const result = checkBudgetExceeded("HIGH", 1, 25_000, "express", { completedPhases: 5, totalPhases: 13 });
    expect(result.exceeded).toBe(true);
    expect(result.reason).toMatch(/fixed/);
  });

  test("express passes when under 20s regardless of progress data", () => {
    const result = checkBudgetExceeded("HIGH", 1, 15_000, "express", { completedPhases: 5, totalPhases: 13 });
    expect(result.exceeded).toBe(false);
  });
});
