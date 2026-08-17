// Task #949 — pin the coalescing-stress bench scenario contract.
//
// The bench harness scenario at `scripts/benchmarks/coalescing-stress.ts` is
// the canonical artifact, but we also exercise it from the integration suite
// so the contract is enforced on every CI integration run, not only when the
// bench-capture workflow is invoked.

import { describe, expect, it } from "vitest";
import {
  runCoalescingStress,
  type CoalescingStressScenario,
} from "../../scripts/benchmarks/coalescing-stress";

describe("Task #949 — coalescing-stress bench scenario", () => {
  it("coalesces concurrent identical phase calls and matches the kill-switched output stream", async () => {
    const scenario: CoalescingStressScenario = {
      sessions: 6,
      distinctPhasesPerSession: 3,
      duplicatesPerPhase: 4,
      simulatedLatencyMs: 15,
    };
    const report = await runCoalescingStress(scenario);

    // Total caller-facing calls.
    const expectedCallerCalls =
      scenario.sessions * scenario.distinctPhasesPerSession * scenario.duplicatesPerPhase;
    expect(report.coalesced.callerCalls).toBe(expectedCallerCalls);
    expect(report.kill_switched.callerCalls).toBe(expectedCallerCalls);

    // Equal output stream — coalescer must never alter semantics.
    expect(report.outputs_equal).toBe(true);
    expect(report.coalesced.outputs).toEqual(report.kill_switched.outputs);

    // With perfect coalescing the originator count would be exactly
    // distinctPhasesPerSession (one per fingerprint), but we only assert the
    // weaker, contract-level property: kill-switched issues STRICTLY MORE
    // upstream calls than the coalesced run.
    expect(report.kill_switched.upstreamCalls).toBeGreaterThan(
      report.coalesced.upstreamCalls,
    );
    expect(report.upstream_call_savings_ratio).toBeGreaterThan(1);

    // Coalescer metrics must record the waiters that joined in-flight calls.
    expect(report.coalesced.metrics.coalescedWaiters).toBeGreaterThan(0);
    expect(report.coalesced.metrics.coalescedExecutions).toBeGreaterThan(0);

    // The kill-switched run must report bypasses, not waiters.
    expect(report.kill_switched.metrics.killSwitchBypassed).toBe(expectedCallerCalls);
    expect(report.kill_switched.metrics.coalescedWaiters).toBe(0);

    expect(report.contract_passed).toBe(true);
  });
});
