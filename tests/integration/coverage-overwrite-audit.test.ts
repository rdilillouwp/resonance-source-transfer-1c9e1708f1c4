/**
 * Task #1022 — Storage-level assertion that a divergent attempt to
 * overwrite a locked `executionCoverage` record is rejected AND emits a
 * `coverage_overwrite_attempted` audit log carrying both the existing
 * and the rejected payloads.
 *
 * The unit suite (`tests/unit/coverage-overwrite-guard.test.ts`) pins
 * the pure decision; this test pins the storage-level integration —
 * specifically that the side effect (audit emission) actually happens
 * when the guard rejects.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";

const COVERAGE_A = {
  enforcement_coverage_ratio: 0.5,
  route_required_enforcement_skipped: false,
  required_phases: ["phase_a", "phase_b"],
  executed_phases: ["phase_a"],
  skipped_phases: [],
};

const COVERAGE_B = {
  enforcement_coverage_ratio: 1.0,
  route_required_enforcement_skipped: false,
  required_phases: ["phase_a", "phase_b"],
  executed_phases: ["phase_a", "phase_b"],
  skipped_phases: [],
};

describe("Task #1022 — storage-level executionCoverage lock & audit", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task1022 Coverage Overwrite Lock Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  async function makeSession(): Promise<number> {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    return session.id;
  }

  it("rejects divergent overwrite, preserves canonical record, emits audit log", async () => {
    const sessionId = await makeSession();

    // First write seeds the canonical record.
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      executionCoverage: COVERAGE_A,
    });

    // Second write attempts to mutate it — must be rejected.
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      executionCoverage: COVERAGE_B,
    });

    const session = await storage.getSession(sessionId);
    const ai =
      (session?.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
    expect(
      ai.executionCoverage,
      "persisted record must remain the canonical first-write value",
    ).toEqual(COVERAGE_A);

    const audits = await storage.getAuditLogs(sessionId);
    const overwriteAudits = audits.filter(
      (a) => a.action === "coverage_overwrite_attempted",
    );
    expect(
      overwriteAudits.length,
      "exactly one coverage_overwrite_attempted audit log",
    ).toBe(1);

    const details = overwriteAudits[0].details as {
      task?: number;
      existing?: unknown;
      rejected?: unknown;
    } | null;
    expect(details).not.toBeNull();
    expect(details?.task).toBe(1022);
    expect(details?.existing).toEqual(COVERAGE_A);
    expect(details?.rejected).toEqual(COVERAGE_B);
  });

  it("does not emit an audit log for an idempotent (deeply-equal) re-write", async () => {
    const sessionId = await makeSession();

    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      executionCoverage: COVERAGE_A,
    });
    // Identical re-write — should be a no-op, no audit.
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      executionCoverage: { ...COVERAGE_A },
    });

    const audits = await storage.getAuditLogs(sessionId);
    const overwriteAudits = audits.filter(
      (a) => a.action === "coverage_overwrite_attempted",
    );
    expect(overwriteAudits.length).toBe(0);
  });
});
