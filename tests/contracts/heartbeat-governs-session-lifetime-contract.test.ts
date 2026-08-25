import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

describe("heartbeat-governed session lifetime contract", () => {
  it("official evidence keeps cleanup canonical and collector liveness-owned", () => {
    const evidence = read("scripts/benchmarks/competitive/official-live-evidence.ts");
    expect(evidence).toContain("/api/public/sessions/${input.sessionId}/stop");
    expect(evidence).toContain("stopOwnedBenchmarkSession");
  });

  it("current-head readiness is non-live and cannot launch benchmark children", () => {
    const source = read("scripts/readiness/run-current-head-readiness.ts");
    expect(source).toContain('verification_scope: "non_live_only"');
    expect(source).toContain('"READY_FOR_DEVELOPMENT_CANARY"');
    expect(source).not.toContain("benchmark:control:official");
    expect(source).not.toContain("release-gate.ts");
    expect(source).not.toContain("readiness:pilot");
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
