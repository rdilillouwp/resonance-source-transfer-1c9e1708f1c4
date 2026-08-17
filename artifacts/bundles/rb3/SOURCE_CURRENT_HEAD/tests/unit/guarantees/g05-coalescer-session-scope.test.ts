// ═══════════════════════════════════════════════════════════════════════════
// G5 — No cross-session reuse of provider work.
//
// User-visible claim: each session's answer is produced by work performed
// FOR that session — byte-identical concurrent requests from two different
// sessions never share an upstream provider call.
//
// P1 (causal production): coalesceInFlight keys in-flight coalescing by
//     session scope (`s:<scope>|<fingerprint>`); calls with unknown session
//     identity fail closed and bypass coalescing entirely.
// P2 (receipt provability): coalescer metrics record originator / waiter /
//     bypass counts, making the no-cross-session property observable, and
//     failure transparency guarantees a coalesced waiter can never receive
//     a success its originator did not actually produce.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  coalesceInFlight,
  getCoalescerMetrics,
  resetCoalescerMetrics,
  __resetInFlightForTests,
} from "../../../server/lib/runtime/providers/coalescer";
import type { ProviderRequestFingerprint } from "../../../server/lib/runtime/providers/request-fingerprint";
import type { ModelCallResult } from "../../../server/lib/runtime/providers/openai";

function fp(hash: string): ProviderRequestFingerprint {
  return {
    provider_key: "openai",
    model_key: "gpt-4o",
    phase_id: "phase_1",
    subcall_type: "main",
    credential_scope: "test-scope",
    attempt: 1,
    prompt_hash: "p".padEnd(64, "0"),
    hash,
  };
}

function result(output: string): ModelCallResult {
  return {
    output,
    promptTokens: 1,
    completionTokens: 1,
    model: "gpt-4o",
    finishReason: "stop",
  } as ModelCallResult;
}

/** Executor whose settlement is controlled by the test, so two calls can
 *  genuinely overlap in flight. */
function controlledExecutor() {
  let resolveFn!: (v: ModelCallResult) => void;
  let rejectFn!: (e: unknown) => void;
  let calls = 0;
  const executor = () => {
    calls++;
    return new Promise<ModelCallResult>((res, rej) => {
      resolveFn = res;
      rejectFn = rej;
    });
  };
  return {
    executor,
    resolve: (v: ModelCallResult) => resolveFn(v),
    reject: (e: unknown) => rejectFn(e),
    get calls() {
      return calls;
    },
  };
}

/** Executor that resolves immediately, counting invocations. */
function instantExecutor() {
  let calls = 0;
  const executor = () => {
    calls++;
    return Promise.resolve(result(`r${calls}`));
  };
  return {
    executor,
    get calls() {
      return calls;
    },
  };
}

const SAVED_ENV: Record<string, string | undefined> = {};

beforeEach(() => {
  SAVED_ENV.COALESCING_DISABLED = process.env.COALESCING_DISABLED;
  SAVED_ENV.REAL_WORK_REEARN_V1 = process.env.REAL_WORK_REEARN_V1;
  delete process.env.COALESCING_DISABLED;
  delete process.env.REAL_WORK_REEARN_V1; // default: session scoping ON
  __resetInFlightForTests();
  resetCoalescerMetrics();
});

afterEach(() => {
  for (const [k, v] of Object.entries(SAVED_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  __resetInFlightForTests();
  resetCoalescerMetrics();
});

describe("G5/P1 — session scoping causally isolates provider work", () => {
  it("SAME session, identical fingerprints in flight → one upstream call, second joins as waiter", async () => {
    const exec = controlledExecutor();
    const p1 = coalesceInFlight(fp("fp-same"), exec.executor, 11);
    const p2 = coalesceInFlight(fp("fp-same"), exec.executor, 11);
    exec.resolve(result("shared"));
    const [o1, o2] = await Promise.all([p1, p2]);

    expect(exec.calls).toBe(1);
    expect(o1.coalesced).toBe(false);
    expect(o2.coalesced).toBe(true);
    expect(o1.result.output).toBe("shared");
    expect(o2.result.output).toBe("shared");
    // The in-flight key carries the session scope — the receipt of scoping.
    expect(o2.fingerprintHash).toBe("s:11|fp-same");
  });

  it("DIFFERENT sessions, identical fingerprints in flight → two independent upstream calls, zero sharing", async () => {
    const execA = controlledExecutor();
    const execB = controlledExecutor();
    const p1 = coalesceInFlight(fp("fp-cross"), execA.executor, 11);
    const p2 = coalesceInFlight(fp("fp-cross"), execB.executor, 22);
    execA.resolve(result("for-session-11"));
    execB.resolve(result("for-session-22"));
    const [o1, o2] = await Promise.all([p1, p2]);

    expect(execA.calls).toBe(1);
    expect(execB.calls).toBe(1);
    expect(o1.coalesced).toBe(false);
    expect(o2.coalesced).toBe(false);
    // Each session receives the work performed for IT.
    expect(o1.result.output).toBe("for-session-11");
    expect(o2.result.output).toBe("for-session-22");
  });

  it("UNKNOWN session identity fails closed: bypasses coalescing entirely rather than pooling anonymously", async () => {
    const exec = instantExecutor();
    const o1 = await coalesceInFlight(fp("fp-unscoped"), exec.executor, undefined);
    const o2 = await coalesceInFlight(fp("fp-unscoped"), exec.executor, null);
    expect(exec.calls).toBe(2);
    expect(o1.coalesced).toBe(false);
    expect(o2.coalesced).toBe(false);
    expect(getCoalescerMetrics().unscopedBypassed).toBe(2);
  });

  it("legacy kill switch (REAL_WORK_REEARN_V1=0) documents the guarded behavior: cross-session coalescing returns", async () => {
    // This pins that the guarantee is enforced BY the flag being ON (its
    // default). If the flag-off path ever became the default again, the
    // cross-session isolation test above would be the canary.
    process.env.REAL_WORK_REEARN_V1 = "0";
    const exec = controlledExecutor();
    const p1 = coalesceInFlight(fp("fp-legacy"), exec.executor, 11);
    const p2 = coalesceInFlight(fp("fp-legacy"), exec.executor, 22);
    exec.resolve(result("legacy-shared"));
    const [o1, o2] = await Promise.all([p1, p2]);
    expect(exec.calls).toBe(1);
    expect(o1.coalesced).toBe(false);
    expect(o2.coalesced).toBe(true);
    expect(o2.fingerprintHash).toBe("fp-legacy"); // no session prefix
  });
});

describe("G5/P2 — metrics receipt and failure transparency", () => {
  it("metrics record originator vs waiter vs bypass counts (observable no-cross-session receipt)", async () => {
    const exec = controlledExecutor();
    const p1 = coalesceInFlight(fp("fp-metrics"), exec.executor, 31);
    const p2 = coalesceInFlight(fp("fp-metrics"), exec.executor, 31);
    exec.resolve(result("ok"));
    await Promise.all([p1, p2]);

    const m = getCoalescerMetrics();
    expect(m.totalCalls).toBe(2);
    expect(m.originatorCalls).toBe(1);
    expect(m.coalescedWaiters).toBe(1);
    expect(m.unscopedBypassed).toBe(0);
    expect(m.killSwitchBypassed).toBe(0);
  });

  it("operator kill switch (COALESCING_DISABLED=1) disables sharing entirely — and the bypass is metered", async () => {
    process.env.COALESCING_DISABLED = "1";
    const exec = instantExecutor();
    const o1 = await coalesceInFlight(fp("fp-kill"), exec.executor, 11);
    const o2 = await coalesceInFlight(fp("fp-kill"), exec.executor, 11);
    expect(exec.calls).toBe(2);
    expect(o1.coalesced).toBe(false);
    expect(o2.coalesced).toBe(false);
    expect(getCoalescerMetrics().killSwitchBypassed).toBe(2);
  });

  it("failure transparency: a coalesced waiter receives the originator's REJECTION, never a masked success", async () => {
    const exec = controlledExecutor();
    const boom = new Error("provider boom (guarantees harness)");
    const p1 = coalesceInFlight(fp("fp-fail"), exec.executor, 41);
    const p2 = coalesceInFlight(fp("fp-fail"), exec.executor, 41);
    // Attach handlers before rejecting to avoid unhandled-rejection noise.
    const r1 = p1.then(
      () => "resolved",
      (e: unknown) => e,
    );
    const r2 = p2.then(
      () => "resolved",
      (e: unknown) => e,
    );
    exec.reject(boom);
    expect(await r1).toBe(boom);
    expect(await r2).toBe(boom);
    expect(exec.calls).toBe(1);
  });

  it("coalescing never spans settled calls: after the originator settles, the next identical call re-executes", async () => {
    const exec = instantExecutor();
    const o1 = await coalesceInFlight(fp("fp-settle"), exec.executor, 51);
    const o2 = await coalesceInFlight(fp("fp-settle"), exec.executor, 51);
    expect(exec.calls).toBe(2); // second is a fresh originator, not a stale join
    expect(o1.coalesced).toBe(false);
    expect(o2.coalesced).toBe(false);
  });
});
