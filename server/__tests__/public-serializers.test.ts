import { describe, test, expect } from "vitest";
import { serializeSessionStatusForPublic } from "../lib/admin-access-control/public-serializers";

describe("serializeSessionStatusForPublic", () => {
  const fullPayload: Record<string, unknown> = {
    sessionId: "test-123",
    status: "running",
    completedCount: 3,
    executionTrace: [{ phase: 1, status: "PASS" }],
    serverStartedAt: 1700000000000,
    serverCompletedAt: null,
    currentPhaseIndex: 2,
    totalRetries: 1,
    contentRetries: 0,
    knowledgeGapDetected: false,
    timeline: [{ name: "Phase 1", state: "done" }],
    qualityGatePassed: true,
    standardLoading: false,
    standardError: null,
    synthesisInProgress: false,
    estimatedCostUsd: null,
    estimatedWaterMl: null,
    routePhaseCount: 5,
    isAdmin: true,
  };

  test("includes ETA-critical fields for non-admin users", () => {
    const result = serializeSessionStatusForPublic(fullPayload);
    expect(result).toHaveProperty("completedCount", 3);
    expect(result).toHaveProperty("executionTrace");
    expect(result).toHaveProperty("serverStartedAt");
    expect(result).toHaveProperty("serverCompletedAt");
    expect(result).toHaveProperty("currentPhaseIndex");
    expect(result).toHaveProperty("routePhaseCount");
    expect(result).toHaveProperty("timeline");
  });

  test("includes runtime status fields", () => {
    const result = serializeSessionStatusForPublic(fullPayload);
    expect(result).toHaveProperty("totalRetries");
    expect(result).toHaveProperty("contentRetries");
    expect(result).toHaveProperty("knowledgeGapDetected");
    expect(result).toHaveProperty("qualityGatePassed");
    expect(result).toHaveProperty("standardLoading");
    expect(result).toHaveProperty("standardError");
    expect(result).toHaveProperty("synthesisInProgress");
    expect(result).toHaveProperty("estimatedCostUsd");
    expect(result).toHaveProperty("estimatedWaterMl");
  });

  test("excludes isAdmin from public serialization", () => {
    const result = serializeSessionStatusForPublic(fullPayload);
    expect(result).not.toHaveProperty("isAdmin");
  });

  test("strips unknown/unlisted keys", () => {
    const payload = { ...fullPayload, internalDebugData: "secret", rawPhaseOutputs: [] };
    const result = serializeSessionStatusForPublic(payload);
    expect(result).not.toHaveProperty("internalDebugData");
    expect(result).not.toHaveProperty("rawPhaseOutputs");
  });
});
