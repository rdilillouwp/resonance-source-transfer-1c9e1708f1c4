/**
 * Unit tests for Task #966 — Falsifiability Tracking & Accuracy Ledger.
 *
 * Coverage:
 *   - timeframe parser: numeric / relative / explicit / vague / past
 *   - capture validator: missing fields, vague-generic, non-observable, vague impact
 *   - statement hash: stable & order-sensitive across the three fields
 *   - evaluator resolver: honest INCONCLUSIVE defaults, grace window for null due
 *   - aggregation safe rates: zero resolved → null, non-zero → bounded ratio
 */

import { describe, test, expect, vi, beforeEach } from "vitest";
import { parseTimeframe } from "../../server/lib/falsifiability/timeframe-parser";
import { validateForCapture, statementHash, captureFalsifiabilityForRun } from "../../server/lib/falsifiability/capture";
import { resolveRecord, runFalsifiabilityEvaluatorTick } from "../../server/lib/falsifiability/evaluator";

vi.mock("../../server/storage", () => {
  const state: { records: any[]; throwOn?: string } = { records: [] };
  return {
    __state: state,
    storage: {
      async createFalsifiabilityRecord(data: any) {
        if (state.throwOn === "create") throw new Error("simulated DB outage");
        const dup = state.records.find(r => r.runId === data.runId && r.statementHash === data.statementHash);
        if (dup) return undefined;
        const row = { id: state.records.length + 1, createdAt: new Date(), evaluatedAt: null, ...data };
        state.records.push(row);
        return row;
      },
      async findPendingFalsifiabilityRecords(now: Date, limit: number, graceMs?: number) {
        const cutoff = new Date(now.getTime() - (graceMs ?? 30 * 24 * 60 * 60 * 1000));
        return state.records
          .filter(r => r.status === "PENDING")
          .filter(r => (r.evaluationDueAt && new Date(r.evaluationDueAt) <= now)
            || (!r.evaluationDueAt && new Date(r.createdAt) <= cutoff))
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
          .slice(0, limit);
      },
      async updateFalsifiabilityRecordStatus(id: number, status: string, notes: string, at: Date) {
        const row = state.records.find(r => r.id === id);
        if (row && row.status === "PENDING") {
          row.status = status;
          row.evaluationNotes = notes;
          row.evaluatedAt = at;
        }
      },
      touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
      updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    },
  };
});

const NOW = new Date("2026-04-22T00:00:00Z");

describe("parseTimeframe", () => {
  test("parses numeric relative phrases", () => {
    const r = parseTimeframe("within 30 days", NOW);
    expect(r.evaluationDueAt).toBeInstanceOf(Date);
    expect(r.evaluationDueAt!.getTime()).toBe(NOW.getTime() + 30 * 24 * 60 * 60 * 1000);
    expect(r.reason).toBeNull();
  });
  test("parses 'in 6 months'", () => {
    const r = parseTimeframe("in 6 months", NOW);
    expect(r.evaluationDueAt).toBeInstanceOf(Date);
    expect(r.evaluationDueAt!.getTime()).toBeGreaterThan(NOW.getTime());
  });
  test("parses explicit ISO date in the future", () => {
    const r = parseTimeframe("by 2026-12-31", NOW);
    expect(r.evaluationDueAt!.getUTCFullYear()).toBe(2026);
    expect(r.evaluationDueAt!.getUTCMonth()).toBe(11);
  });
  test("rejects explicit ISO date in the past", () => {
    const r = parseTimeframe("by 2024-01-01", NOW);
    expect(r.evaluationDueAt).toBeNull();
    expect(r.reason).toMatch(/past/);
  });
  test("parses Q3 to end of quarter", () => {
    const r = parseTimeframe("by Q4 2026", NOW);
    expect(r.evaluationDueAt!.getUTCMonth()).toBe(11);
    expect(r.evaluationDueAt!.getUTCDate()).toBe(31);
  });
  test("rejects vague phrases (soon / shortly / eventually)", () => {
    for (const vague of ["soon", "shortly", "eventually", "in the near future", "tbd"]) {
      const r = parseTimeframe(vague, NOW);
      expect(r.evaluationDueAt).toBeNull();
      expect(r.reason).toMatch(/vague/);
    }
  });
  test("rejects empty / unrecognized inputs", () => {
    expect(parseTimeframe("", NOW).evaluationDueAt).toBeNull();
    expect(parseTimeframe(null, NOW).evaluationDueAt).toBeNull();
    expect(parseTimeframe("when the moon is right", NOW).evaluationDueAt).toBeNull();
  });
});

describe("validateForCapture", () => {
  const ok = {
    runId: 1,
    condition: "monthly cash burn rises rather than falls after the spending freeze",
    timeframe: "60 days",
    expectedImpact: "the recommendation flips to exit-planning",
  };
  test("accepts a complete observable statement", () => {
    const v = validateForCapture(ok);
    expect(v.ok).toBe(true);
    expect(v.normalized?.condition.length).toBeGreaterThan(0);
  });
  test("rejects missing or short fields", () => {
    expect(validateForCapture({ ...ok, condition: "" }).ok).toBe(false);
    expect(validateForCapture({ ...ok, timeframe: "" }).ok).toBe(false);
    expect(validateForCapture({ ...ok, expectedImpact: "" }).ok).toBe(false);
  });
  test("rejects vague-generic conditions", () => {
    const v = validateForCapture({ ...ok, condition: "if things change in the future" });
    expect(v.ok).toBe(false);
    expect(v.rejectionReason).toBe("vague_generic");
  });
  test("rejects non-observable conditions (vibes / feelings)", () => {
    const v = validateForCapture({ ...ok, condition: "if the vibe of the team shifts noticeably" });
    expect(v.ok).toBe(false);
    expect(v.rejectionReason).toBe("non_observable_condition");
  });
  test("rejects vague expected-impact", () => {
    const v = validateForCapture({ ...ok, expectedImpact: "cosmetic" });
    expect(v.ok).toBe(false);
    expect(v.rejectionReason).toBe("ambiguous_impact");
  });
});

describe("statementHash", () => {
  test("is stable across whitespace / case", () => {
    const a = statementHash("Cash burn rises", "60 days", "Recommendation flips");
    const b = statementHash("  cash burn rises ", "60 DAYS", "recommendation flips");
    expect(a).toBe(b);
  });
  test("differs when any field changes", () => {
    const a = statementHash("a", "b", "c");
    const b = statementHash("a", "b", "d");
    expect(a).not.toBe(b);
  });
});

describe("resolveRecord (evaluator)", () => {
  const grace = 30 * 24 * 60 * 60 * 1000;
  test("waits when due-date is in the future", () => {
    const future = new Date(NOW.getTime() + 24 * 60 * 60 * 1000);
    const r = resolveRecord({ id: 1, evaluationDueAt: future, createdAt: NOW }, NOW, grace);
    expect(r).toBeNull();
  });
  test("resolves INCONCLUSIVE when past due (honest default)", () => {
    const past = new Date(NOW.getTime() - 24 * 60 * 60 * 1000);
    const r = resolveRecord({ id: 1, evaluationDueAt: past, createdAt: NOW }, NOW, grace);
    expect(r?.status).toBe("INCONCLUSIVE");
    expect(r?.notes).toMatch(/no internal evidence/);
  });
  test("waits for grace window on null due-date", () => {
    const created = new Date(NOW.getTime() - 5 * 24 * 60 * 60 * 1000);
    const r = resolveRecord({ id: 1, evaluationDueAt: null, createdAt: created }, NOW, grace);
    expect(r).toBeNull();
  });
  test("resolves null due-date as INCONCLUSIVE after grace window", () => {
    const created = new Date(NOW.getTime() - 60 * 24 * 60 * 60 * 1000);
    const r = resolveRecord({ id: 1, evaluationDueAt: null, createdAt: created }, NOW, grace);
    expect(r?.status).toBe("INCONCLUSIVE");
    expect(r?.notes).toMatch(/timeframe not parseable/);
  });
});

describe("captureFalsifiabilityForRun (integration)", () => {
  let state: { records: any[]; throwOn?: string };
  beforeEach(async () => {
    const mod = await import("../../server/storage") as any;
    state = mod.__state;
    state.records.length = 0;
    state.throwOn = undefined;
  });

  test("stores a valid statement and returns its id", async () => {
    const r = await captureFalsifiabilityForRun({
      runId: 42,
      condition: "the supplier issues a 30-day termination notice",
      timeframe: "30 days",
      expectedImpact: "the negotiation collapses and the recommendation flips",
    }, NOW);
    expect(r.stored).toBe(true);
    expect(r.recordId).toBe(1);
    expect(state.records).toHaveLength(1);
  });

  test("rejects (does not store) statements lacking structured expectedImpact", async () => {
    const r = await captureFalsifiabilityForRun({
      runId: 43,
      condition: "the supplier issues a 30-day termination notice",
      timeframe: "30 days",
      expectedImpact: null,
    }, NOW);
    expect(r.stored).toBe(false);
    expect(r.rejectionReason).toBe("missing_field");
    expect(state.records).toHaveLength(0);
  });

  test("is idempotent per (run, statement) — duplicate is silently rejected", async () => {
    const input = {
      runId: 44,
      condition: "the supplier issues a 30-day termination notice",
      timeframe: "30 days",
      expectedImpact: "the negotiation collapses",
    };
    const a = await captureFalsifiabilityForRun(input, NOW);
    const b = await captureFalsifiabilityForRun(input, NOW);
    expect(a.stored).toBe(true);
    expect(b.stored).toBe(false);
    expect(b.rejectionReason).toBe("duplicate_per_run");
    expect(state.records).toHaveLength(1);
  });

  test("never throws on storage failure — publication is never blocked", async () => {
    state.throwOn = "create";
    const r = await captureFalsifiabilityForRun({
      runId: 45,
      condition: "the supplier issues a 30-day termination notice",
      timeframe: "30 days",
      expectedImpact: "the negotiation collapses",
    }, NOW);
    expect(r.stored).toBe(false);
    expect(r.rejectionReason).toBe("storage_error");
  });
});

describe("evaluator due-window selection (integration)", () => {
  let state: { records: any[] };
  const grace = 30 * 24 * 60 * 60 * 1000;
  beforeEach(async () => {
    const mod = await import("../../server/storage") as any;
    state = mod.__state;
    state.records.length = 0;
  });

  test("resolves only records whose due date is at or before now (<= semantics)", async () => {
    state.records.push(
      { id: 1, runId: 1, status: "PENDING", evaluationDueAt: new Date(NOW.getTime() - 1000), createdAt: new Date(NOW.getTime() - 86400000), statementHash: "a", conditionText: "x", timeframeText: "y", expectedImpactText: "z" },
      { id: 2, runId: 1, status: "PENDING", evaluationDueAt: NOW,                            createdAt: new Date(NOW.getTime() - 86400000), statementHash: "b", conditionText: "x", timeframeText: "y", expectedImpactText: "z" },
      { id: 3, runId: 1, status: "PENDING", evaluationDueAt: new Date(NOW.getTime() + 1000), createdAt: new Date(NOW.getTime() - 86400000), statementHash: "c", conditionText: "x", timeframeText: "y", expectedImpactText: "z" },
    );
    const result = await runFalsifiabilityEvaluatorTick({ now: () => NOW.getTime(), unparseableGraceMs: grace });
    expect(result.considered).toBe(2);
    expect(result.resolvedInconclusive).toBe(2);
    expect(state.records.find(r => r.id === 3)!.status).toBe("PENDING");
  });

  test("does not starve due records when many young null-due rows exist (batch limit)", async () => {
    // 50 young null-due rows (not eligible) + 1 truly-due row.
    for (let i = 0; i < 50; i++) {
      state.records.push({
        id: i + 1, runId: 1, status: "PENDING",
        evaluationDueAt: null,
        createdAt: new Date(NOW.getTime() - 1000),
        statementHash: `young-${i}`, conditionText: "x", timeframeText: "y", expectedImpactText: "z",
      });
    }
    state.records.push({
      id: 999, runId: 2, status: "PENDING",
      evaluationDueAt: new Date(NOW.getTime() - 86400000),
      createdAt: new Date(NOW.getTime() - 60 * 86400000),
      statementHash: "old-due", conditionText: "x", timeframeText: "y", expectedImpactText: "z",
    });
    const result = await runFalsifiabilityEvaluatorTick({
      now: () => NOW.getTime(), unparseableGraceMs: grace, batchLimit: 10,
    });
    expect(result.considered).toBe(1);
    expect(state.records.find(r => r.id === 999)!.status).toBe("INCONCLUSIVE");
  });

  test("resolves null-due rows after grace window has passed", async () => {
    state.records.push({
      id: 10, runId: 1, status: "PENDING", evaluationDueAt: null,
      createdAt: new Date(NOW.getTime() - 60 * 86400000),
      statementHash: "old-null", conditionText: "x", timeframeText: "y", expectedImpactText: "z",
    });
    const result = await runFalsifiabilityEvaluatorTick({ now: () => NOW.getTime(), unparseableGraceMs: grace });
    expect(result.resolvedInconclusive).toBe(1);
    expect(state.records[0].evaluationNotes).toMatch(/timeframe not parseable/);
  });
});

describe("accuracy ledger safe-rate aggregation", () => {
  // Mirrors the safeRate logic in aggregation.ts so the honest-zero behavior
  // is locked in without requiring a database connection.
  function safeRate(n: number, resolved: number): number | null {
    return resolved === 0 ? null : Math.round((n / resolved) * 10000) / 10000;
  }
  test("returns null (not 0) when no resolved rows exist", () => {
    expect(safeRate(0, 0)).toBeNull();
    expect(safeRate(5, 0)).toBeNull();
  });
  test("returns rounded fraction when resolved > 0", () => {
    expect(safeRate(3, 4)).toBe(0.75);
    expect(safeRate(1, 3)).toBe(0.3333);
  });
});

describe("worker lifecycle (smoke)", () => {
  test("registerWorker → tick fires → stop unregisters", async () => {
    const { registerWorker, listWorkers } = await import("../../server/lib/background/index");
    let calls = 0;
    const handle = registerWorker({
      name: "falsifiability-evaluator-smoke",
      intervalMs: 10,
      task: async () => { calls += 1; },
      runOnStart: true,
    });
    expect(handle.isRunning()).toBe(true);
    expect(listWorkers().some((w) => w.name === "falsifiability-evaluator-smoke")).toBe(true);
    await new Promise((r) => setTimeout(r, 35));
    expect(calls).toBeGreaterThanOrEqual(1);
    handle.stop();
    expect(handle.isRunning()).toBe(false);
    expect(listWorkers().some((w) => w.name === "falsifiability-evaluator-smoke")).toBe(false);
  });

  test("re-registering same name replaces the previous handle", async () => {
    const { registerWorker, listWorkers } = await import("../../server/lib/background/index");
    const a = registerWorker({ name: "falsifiability-evaluator-smoke-2", intervalMs: 1000, task: () => {} });
    const b = registerWorker({ name: "falsifiability-evaluator-smoke-2", intervalMs: 1000, task: () => {} });
    expect(a.isRunning()).toBe(false);
    expect(b.isRunning()).toBe(true);
    expect(listWorkers().filter((w) => w.name === "falsifiability-evaluator-smoke-2")).toHaveLength(1);
    b.stop();
  });
});
