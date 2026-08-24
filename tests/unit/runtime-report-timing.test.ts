import { describe, expect, it } from "vitest";
import { extractRuntimeReport } from "../../server/lib/benchmark/runtime-report-extractor";

describe("runtime report timing projection", () => {
  it("labels legacy audit data unavailable instead of guessing timing", () => {
    const report = extractRuntimeReport(
      "legacy", 1, [{ id: 1, sessionId: 1, action: "phase_passed", details: { phaseId: "phase_1" } }],
      null, null, null,
    );
    expect(report.timing?.dimensions.phase_generation).toMatchObject({ availability: "unavailable" });
    expect(report.timing?.criticalPathWallTime).toMatchObject({ availability: "unavailable" });
  });

  it("derives critical path only from observed bounded receipts", () => {
    const report = extractRuntimeReport("observed", 2, [
      { id: 1, sessionId: 2, action: "runtime_timing", details: { dimension: "phase_generation", startMs: 100, endMs: 150 } },
      { id: 2, sessionId: 2, action: "runtime_timing", details: { dimension: "cognitive", startMs: 120, endMs: 220 } },
    ], null, null, null);
    expect(report.timing?.dimensions.phase_generation).toMatchObject({ availability: "observed", durationMs: 50 });
    expect(report.timing?.criticalPathWallTime).toMatchObject({ availability: "observed", durationMs: 120 });
  });

  it("selects the recovered authoritative generation rather than summing retries", () => {
    const report = extractRuntimeReport("recovery", 3, [
      { id: 1, sessionId: 3, action: "runtime_timing", details: {
        receiptId: "old", dimension: "phase_generation", generation: 4, attempt: 1, startMs: 0, endMs: 200,
      } },
      { id: 2, sessionId: 3, action: "runtime_timing", details: {
        receiptId: "new", dimension: "phase_generation", generation: 5, attempt: 1, startMs: 10, endMs: 30,
      } },
    ], null, null, null);
    expect(report.timing?.dimensions.phase_generation).toMatchObject({
      availability: "observed", generation: 5, durationMs: 20, eventCount: 1,
    });
  });

  it("excludes unrelated bounded receipts from a declared causal lineage", () => {
    const report = extractRuntimeReport("lineage", 4, [
      { id: 1, sessionId: 4, action: "runtime_timing", details: {
        receiptId: "ready", dimension: "dependency_ready", generation: 9, attempt: 1,
        causalParentReceiptIds: [], startMs: 0, endMs: 0,
      } },
      { id: 2, sessionId: 4, action: "runtime_timing", details: {
        receiptId: "phase", dimension: "phase_generation", generation: 9, attempt: 1,
        causalParentReceiptIds: ["ready"], startMs: 0, endMs: 20,
      } },
      { id: 3, sessionId: 4, action: "runtime_timing", details: {
        receiptId: "background", dimension: "cognitive", generation: 9, attempt: 77,
        causalParentReceiptIds: [], startMs: 0, endMs: 500,
      } },
    ], null, null, null);
    expect(report.timing?.criticalPathWallTime).toMatchObject({ availability: "observed", durationMs: 20 });
  });
});