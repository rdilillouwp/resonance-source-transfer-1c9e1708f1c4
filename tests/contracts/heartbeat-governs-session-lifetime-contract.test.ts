import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

describe("heartbeat-governed session lifetime contract", () => {
  it("readiness canary enforces both durable liveness and an absolute wall-clock ceiling", () => {
    const source = read("scripts/readiness/run-current-head-canary.ts");
    expect(source).toContain("RESONANCE_CANARY_STALL_TIMEOUT_MS");
    expect(source).toContain("RESONANCE_CANARY_TIMEOUT_MS");
    expect(source).toContain("CANARY_ABSOLUTE_WALL_TIMEOUT");
    expect(source).toContain("CANARY_COMPLETION_BUDGET_EXHAUSTED");
    expect(source).toContain("/api/public/sessions/${sessionId}/stop");
    expect(source).toContain("/phase-models");
    expect(source).toContain("independent failure criteria");
    expect(source).not.toContain("Total wall-clock runtime is not a failure criterion");
  });

  it("readiness orchestrator does not kill live canary/pilot children by elapsed age", () => {
    const source = read("scripts/readiness/run-current-head-readiness.ts");
    expect(source).not.toMatch(/id:\s*"fresh_authenticated_runtime_canary"[\s\S]{0,250}timeoutMs:/);
    expect(source).not.toMatch(/id:\s*"fresh_three_fixture_pilot"[\s\S]{0,250}timeoutMs:/);
  });

  it("readiness pilot wrapper does not impose an absolute collection lifetime", () => {
    const source = read("scripts/readiness/run-fresh-three-fixture-pilot.ts");
    expect(source).not.toContain("const timeoutMs = Number(process.env.RESONANCE_PILOT_TIMEOUT_MS");
    expect(source).not.toMatch(/cwd:\s*root,[\s\S]{0,80}timeoutMs,/);
    expect(source).toContain("RESONANCE_PILOT_TIMEOUT_MS is deprecated and ignored");
  });

  it("official collector has no fixed per-session lifetime deadline", () => {
    const source = read("scripts/benchmarks/competitive/collect-control-pairs.ts");
    expect(source).not.toContain("const maxWaitMs = 1_200_000");
    expect(source).not.toContain("const deadline = Date.now() + maxWaitMs");
    expect(source).toContain("BENCHMARK_SESSION_STALL_TIMEOUT_MS");
    expect(source).toContain("fetchSessionLiveness");
    expect(source).toContain("total wall-clock age");
  });

  it("owner phase-models route exposes durable liveness", () => {
    const source = read("server/routes.ts");
    const start = source.indexOf('app.get("/api/sessions/:id/phase-models"');
    expect(start).toBeGreaterThanOrEqual(0);
    const afterStart = source.slice(start + 1);
    const nextRouteRel = afterStart.search(/\n\s*app\.(get|post|put|patch|delete)\(/);
    const end = nextRouteRel >= 0 ? start + 1 + nextRouteRel : source.length;
    const block = source.slice(start, end);
    expect(block).toContain("getLatestSessionLiveness(auditLogs)");
    expect(block).toContain("hasFallback, liveness");
  });
});
