/**
 * #2900 — exact PostgreSQL proof for nested degradation persistence.
 *
 * This exercises the production writer used by the quality gate and the
 * canonical reader used by finalization.  It deliberately covers the 42P18
 * failure shape: both JSON object keys are bound parameters.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { storage } from "../../server/storage";
import { listDegradedSubsystems } from "../../server/lib/runtime/adaptive-subsystem-degradation";

interface QualityGateDegradation {
  degraded: boolean;
  reason: string;
  attempt: number;
}

describe("#2900 adaptive subsystem merge — exact qualityGate path", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task2900 Adaptive Subsystem Merge Protocol",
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

  async function loadAI(sessionId: number): Promise<Record<string, unknown>> {
    const row = await storage.getSession(sessionId);
    return (row?.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
  }

  it("creates the missing nested object and is readable by finalization", async () => {
    const sessionId = await makeSession();
    const qualityGate: QualityGateDegradation = {
      degraded: true,
      reason: "truncated_response",
      attempt: 1,
    };

    await expect(
      storage.mergeAdaptiveSubsystemEntry(
        sessionId,
        "degradedSubsystems",
        "qualityGate",
        qualityGate,
      ),
    ).resolves.not.toThrow();

    const ai = await loadAI(sessionId);
    expect((ai.degradedSubsystems as Record<string, unknown>).qualityGate).toEqual(qualityGate);
    expect(listDegradedSubsystems(ai)).toContain("qualityGate");
  });

  it("preserves sibling subsystem entries", async () => {
    const sessionId = await makeSession();
    await storage.mergeAdaptiveSubsystemEntry(
      sessionId,
      "degradedSubsystems",
      "ecre",
      { degraded: true, reason: "timeout" },
    );
    await storage.mergeAdaptiveSubsystemEntry(
      sessionId,
      "degradedSubsystems",
      "qualityGate",
      { degraded: true, reason: "parse_error", attempt: 1 },
    );

    const ai = await loadAI(sessionId);
    const degraded = ai.degradedSubsystems as Record<string, unknown>;
    expect(degraded.ecre).toEqual({ degraded: true, reason: "timeout" });
    expect(degraded.qualityGate).toEqual({
      degraded: true,
      reason: "parse_error",
      attempt: 1,
    });
    expect(listDegradedSubsystems(ai)).toEqual(["ecre", "qualityGate"]);
  });

  it("repeated writes replace only the selected leaf", async () => {
    const sessionId = await makeSession();
    await storage.mergeAdaptiveSubsystemEntry(
      sessionId,
      "degradedSubsystems",
      "qualityGate",
      { degraded: true, reason: "first", attempt: 1 },
    );
    await storage.mergeAdaptiveSubsystemEntry(
      sessionId,
      "degradedSubsystems",
      "qualityGate",
      { degraded: true, reason: "second", attempt: 2 },
    );

    const ai = await loadAI(sessionId);
    expect((ai.degradedSubsystems as Record<string, unknown>).qualityGate).toEqual({
      degraded: true,
      reason: "second",
      attempt: 2,
    });
  });

  it("concurrent writes to different leaf keys do not clobber each other", async () => {
    const sessionId = await makeSession();
    await Promise.all([
      storage.mergeAdaptiveSubsystemEntry(
        sessionId,
        "degradedSubsystems",
        "qualityGate",
        { degraded: true, reason: "truncated_response", attempt: 1 },
      ),
      storage.mergeAdaptiveSubsystemEntry(
        sessionId,
        "degradedSubsystems",
        "constraintSelection",
        { degraded: true, reason: "structured_pairwise_fallback" },
      ),
    ]);

    const ai = await loadAI(sessionId);
    const degraded = ai.degradedSubsystems as Record<string, unknown>;
    expect(degraded.qualityGate).toMatchObject({ degraded: true });
    expect(degraded.constraintSelection).toMatchObject({ degraded: true });
    expect(listDegradedSubsystems(ai)).toEqual([
      "constraintSelection",
      "qualityGate",
    ]);
  });

  it("a recovered leaf no longer degrades finalization while siblings remain", async () => {
    const sessionId = await makeSession();
    await storage.mergeAdaptiveSubsystemEntry(
      sessionId,
      "degradedSubsystems",
      "qualityGate",
      { degraded: true, reason: "truncated_response", attempt: 1 },
    );
    await storage.mergeAdaptiveSubsystemEntry(
      sessionId,
      "degradedSubsystems",
      "ecre",
      { degraded: true, reason: "timeout" },
    );
    await storage.mergeAdaptiveSubsystemEntry(
      sessionId,
      "degradedSubsystems",
      "qualityGate",
      { degraded: false, reason: "compact_retry_recovered", attempt: 2 },
    );

    const ai = await loadAI(sessionId);
    expect(listDegradedSubsystems(ai)).toEqual(["ecre"]);
  });
});
