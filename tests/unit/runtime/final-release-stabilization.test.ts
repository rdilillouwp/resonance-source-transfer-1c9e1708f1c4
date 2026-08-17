import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import {
  buildRequiredCollectiveAuthorityFromRoute,
  deriveCanonicalDeliveryState,
  exactOrderedPhaseRouteMatch,
  mergeProgressiveCollectiveSnapshot,
} from "../../../server/lib/runtime/release-stabilization";

describe("final release stabilization contract", () => {
  it("seals every non-express route as required and order-sensitive", () => {
    const authority = buildRequiredCollectiveAuthorityFromRoute({ sessionId: 1, phaseIds: ["phase_1", "phase_2", "phase_24"], routeProfile: "api_focused", source: "test" });
    expect(authority.required).toBe(true);
    if (!authority.required) throw new Error("expected required authority");
    expect(authority.seal.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(exactOrderedPhaseRouteMatch(authority.phaseIds, ["phase_1", "phase_2", "phase_24"])).toBe(true);
    expect(exactOrderedPhaseRouteMatch(authority.phaseIds, ["phase_2", "phase_1", "phase_24"])).toBe(false);
  });

  it("persists clean and degraded completion as distinct logical dispositions", () => {
    const snapshot = mergeProgressiveCollectiveSnapshot({
      plannedPhaseIds: ["phase_1", "phase_2"],
      dispositions: [
        { phaseId: "phase_1", status: "passed", phaseStatus: "passed" },
        { phaseId: "phase_2", status: "passed", phaseStatus: "degraded", degradationReason: "semantic verifier timeout" },
      ],
      source: "test",
    });
    expect(snapshot.status).toBe("complete");
    expect(snapshot.completedPhaseIds).toEqual(["phase_1", "phase_2"]);
    expect(snapshot.degradedPhaseIds).toEqual(["phase_2"]);
    expect(snapshot.missingPhaseIds).toEqual([]);
    expect(snapshot.phaseDegradationRecords[0]?.severity).toBe("certification_blocking");
  });

  it("records failed and blocked perspectives as terminal dispositions rather than missing", () => {
    const snapshot = mergeProgressiveCollectiveSnapshot({
      plannedPhaseIds: ["phase_1", "phase_2", "phase_3"],
      dispositions: [
        { phaseId: "phase_1", status: "passed" },
        { phaseId: "phase_2", status: "failed" },
        { phaseId: "phase_3", status: "blocked", blockReason: "phase_2 failed" },
      ],
      source: "test",
    });
    expect(snapshot.status).toBe("partial_phase_failure");
    expect(snapshot.failedPhaseIds).toEqual(["phase_2"]);
    expect(snapshot.blockedPhaseIds).toEqual(["phase_3"]);
    expect(snapshot.missingPhaseIds).toEqual([]);
  });

  it("normalizes delivery state from canonical publication/output fields", () => {
    expect(deriveCanonicalDeliveryState("certified", "delivered")).toBe("delivered");
    expect(deriveCanonicalDeliveryState("advisory", "delivered")).toBe("delivered_advisory");
    expect(deriveCanonicalDeliveryState("withheld", "withheld")).toBe("withheld");
  });

  it("wires the release gate before heartbeat and progressive accounting after groups", () => {
    const controller = fs.readFileSync(path.resolve("server/lib/runtime/phase-controller.ts"), "utf8");
    // Search within runSessionToCompletion body so we compare call-site positions,
    // not import/declaration positions near the top of the file.
    const fnStart = controller.indexOf("export async function runSessionToCompletion(");
    expect(fnStart).toBeGreaterThan(-1);
    const fnBody = controller.slice(fnStart);
    expect(fnBody.indexOf("ensureRequiredCollectivePlanBeforeExecution")).toBeGreaterThan(-1);
    expect(fnBody.indexOf("ensureRequiredCollectivePlanBeforeExecution")).toBeLessThan(fnBody.indexOf("startExecutionHeartbeat"));
    expect(controller).toContain("persistProgressiveCollectiveSnapshot");
  });

  it("removes the old forensic source-download route", () => {
    const routes = fs.readFileSync(path.resolve("server/routes.ts"), "utf8");
    expect(routes).not.toContain("/api/forensic-dl/");
    expect(routes).not.toContain("RESONANCE_FORENSIC_BUNDLE");
  });
});
