import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const read = (path: string) => readFileSync(`${here}/../../../${path}`, "utf8");

describe("phaseOut recovery artifact scope contract", () => {
  it("threads the exact sealed plan scope into the phase audit writer", () => {
    const controller = read("server/lib/runtime/phase-controller.ts");
    const executor = read("server/lib/runtime/executors/phase-executor.ts");
    expect(controller).toContain("executionPlanId:");
    expect(controller).toContain("executionPlanRevision:");
    expect(executor).toContain("ctx.executionPlanId");
    expect(executor).toContain("ctx.executionPlanRevision");
  });

  it("stamps only non-null attempt identities in a generation-fenced plan scope", () => {
    const auditLogger = read("server/lib/runtime/audit-logger.ts");
    expect(auditLogger).toContain('typeof phaseAttemptId === "string"');
    expect(auditLogger).toContain('typeof planId === "string"');
    expect(auditLogger).toContain('typeof planRevision === "number"');
    expect(auditLogger).toContain("routeExecutionGeneration: capturedGeneration");
    expect(auditLogger).toContain("phaseAttemptId,");
    expect(auditLogger).toContain("planId,");
    expect(auditLogger).toContain("planRevision,");
  });

  it("has no unfenced legacy phaseOut write branch", () => {
    const auditLogger = read("server/lib/runtime/audit-logger.ts");
    const stampBlock = auditLogger.slice(
      auditLogger.indexOf("Task #2676 Fix C"),
      auditLogger.indexOf("return true;", auditLogger.indexOf("Task #2676 Fix C")),
    );
    expect(stampBlock).toContain("updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches");
    expect(stampBlock).toContain("await storage.updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches");
    expect(stampBlock).not.toContain(").then((written)");
    expect(stampBlock).not.toContain("updateSessionAdaptiveIntelligence(sessionId");
    expect(
      auditLogger.indexOf("await storage.updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches"),
    ).toBeLessThan(
      auditLogger.indexOf("await storage.createAuditLogIfGenerationMatches"),
    );
  });
});
