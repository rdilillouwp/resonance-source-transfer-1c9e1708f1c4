/**
 * Task #1021 — Single-source executionCoverage.
 *
 * After Task #1017 there were two paths feeding `executionCoverage` into the
 * canonical resolver: phase-controller's certified-write site computed it
 * inline from `getPhaseExecutions` + persisted skip records, and the
 * finalization-gate's `computeFinalizationGate` re-computed it slightly
 * later. The values could diverge if a phase finished mid-window.
 *
 * Task #1021 funnels both write sites through
 * `computeAndPersistExecutionCoverage`, which writes the canonical record to
 * `adaptiveIntelligence.executionCoverage` exactly once per run. Subsequent
 * callers read the persisted record and return it verbatim.
 *
 * This test pins the agreement contract:
 *   1. The helper persists `ai.executionCoverage` on first call.
 *   2. A second helper call returns the same persisted record (write-once).
 *   3. `computeFinalizationGate` (the healing pass) reports the same coverage
 *      that the helper persisted — proving phase-controller's certified
 *      write and finalization-gate's healing pass agree on coverage.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";
import {
  computeAndPersistExecutionCoverage,
  computeFinalizationGate,
} from "../../server/lib/runtime/finalization-gate";
import type { PhaseSkipRecord } from "../../server/lib/runtime/phase-classification";

describe("Task #1021 — executionCoverage single-sourced from ai.executionCoverage", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task1021 Single-Source Coverage Protocol",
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
    // Three-phase route; one phase passed, one skipped pre-route, one
    // missing entirely — gives a coverage map with non-trivial ratios.
    await storage.updateSessionPhaseRoute(session.id, [
      "phase_a",
      "phase_b",
      "phase_c",
    ]);
    await storage.createPhaseExecution({
      sessionId: session.id,
      phaseId: "phase_a",
      version: 1,
      status: "passed",
      attempts: 1,
      promptText: null,
      responseText: null,
      validationResult: null,
      qualityScore: null,
      providerUsed: "openai",
      modelUsed: null,
      latencyMs: null,
      tokenCount: null,
      cost: null,
      errorReason: null,
    } as any);
    const skipRecords: PhaseSkipRecord[] = [
      {
        phaseId: "phase_pre",
        classification: "REQUIRED_ENFORCEMENT_PHASE",
        reason: "domain_hard_exclusion",
        trustImpact: "pre-route enforcement skipped",
      },
    ];
    await storage.updateSessionAdaptiveIntelligence(session.id, {
      skipRecords,
      enforcementGateFailures: ["phase_b"],
    });
    return session.id;
  }

  it("persists ai.executionCoverage exactly once and returns it on subsequent calls", async () => {
    const sessionId = await makeSession();

    const first = await computeAndPersistExecutionCoverage(sessionId);
    expect(first, "first call should compute & persist").not.toBeNull();

    const sessionAfterFirst = await storage.getSession(sessionId);
    const aiAfterFirst =
      (sessionAfterFirst?.adaptiveIntelligence as Record<string, unknown>) ?? {};
    expect(
      aiAfterFirst.executionCoverage,
      "ai.executionCoverage must be persisted",
    ).toEqual(first);

    // Mutate phaseExecutions AFTER persistence — the second call must NOT
    // recompute. Single-source means the persisted record is the canonical
    // value for the rest of the run.
    await storage.createPhaseExecution({
      sessionId,
      phaseId: "phase_b",
      version: 1,
      status: "passed",
      attempts: 1,
      promptText: null,
      responseText: null,
      validationResult: null,
      qualityScore: null,
      providerUsed: "openai",
      modelUsed: null,
      latencyMs: null,
      tokenCount: null,
      cost: null,
      errorReason: null,
    } as any);

    const second = await computeAndPersistExecutionCoverage(sessionId);
    expect(second, "second call should return persisted record verbatim").toEqual(
      first,
    );
  });

  it("phase-controller's certified write and finalization-gate's healing pass agree on coverage", async () => {
    const sessionId = await makeSession();

    // Simulate the phase-controller's certified-delivery write site:
    // funnel through the single-source helper.
    const certifiedWriteCoverage =
      await computeAndPersistExecutionCoverage(sessionId);
    expect(certifiedWriteCoverage).not.toBeNull();

    // Simulate the finalization-gate's healing pass — it also funnels
    // through `computeAndPersistExecutionCoverage` (returning the same
    // persisted record) when computing the gate result.
    const gateResult = await computeFinalizationGate(sessionId);
    expect(
      gateResult.details.executionCoverage,
      "finalization-gate must report the persisted canonical coverage",
    ).toEqual(certifiedWriteCoverage);

    // And the persisted ai.executionCoverage still equals the canonical
    // record both observers used.
    const finalSession = await storage.getSession(sessionId);
    const finalAi =
      (finalSession?.adaptiveIntelligence as Record<string, unknown>) ?? {};
    expect(finalAi.executionCoverage).toEqual(certifiedWriteCoverage);
  });
});
