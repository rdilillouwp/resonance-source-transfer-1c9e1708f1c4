import { describe, expect, it } from "vitest";
import { classifyInterruptedRecovery } from "@shared/interrupted-recovery-classification";

const versions = { execution: "current-exec", protocol: "current-proto" };
const now = Date.UTC(2025, 0, 1, 12, 0, 0);
const staleHeartbeat = new Date(now - 61 * 60 * 1000);

describe("interrupted recovery classification", () => {
  it("resumes only when stale durable liveness has a trusted checkpoint", () => {
    const result = classifyInterruptedRecovery(
      { executionVersion: versions.execution, protocolVersion: versions.protocol },
      [
        { action: "heartbeat", createdAt: staleHeartbeat },
        { action: "semantic_phase_rerun_succeeded", createdAt: staleHeartbeat },
      ],
      versions,
      { now },
    );

    expect(result).toMatchObject({ action: "resume", trustedCheckpoint: true });
    expect(result.reason).toContain("liveness_stale");
  });

  it("restarts fresh when stale liveness has no trusted receipt", () => {
    const result = classifyInterruptedRecovery(
      { executionVersion: versions.execution, protocolVersion: versions.protocol },
      [{ action: "heartbeat", createdAt: staleHeartbeat }],
      versions,
      { now },
    );

    expect(result).toMatchObject({ action: "restart_fresh", trustedCheckpoint: false });
    expect(result.reason).toContain("checkpoint=unavailable");
  });

  it("fails closed rather than stealing a fresh durable lease", () => {
    const result = classifyInterruptedRecovery(
      { executionVersion: versions.execution, protocolVersion: versions.protocol },
      [
        { action: "heartbeat", createdAt: new Date(now - 10_000) },
        { action: "phase_passed", createdAt: staleHeartbeat },
      ],
      versions,
      { now },
    );

    expect(result.action).toBe("skip");
    expect(result.reason).toContain("liveness_fresh");
  });
});