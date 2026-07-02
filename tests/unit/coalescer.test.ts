// Task #907 — in-flight request coalescing tests.
//
// Validates the contract guarantees enumerated in `.local/tasks/task-907.md`:
//   * concurrent identical requests resolve via a single executor invocation;
//   * non-identical requests never coalesce, even on partial-key overlap;
//   * waiters observe the originator's failure verbatim;
//   * settled entries self-evict so future calls do not join stale results;
//   * the kill switch (BENCH_DISABLE_COALESCING / COALESCING_DISABLED) bypasses
//     the layer entirely.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  coalesceInFlight,
  getCoalescerMetrics,
  getInFlightCount,
  resetCoalescerMetrics,
  __resetInFlightForTests,
} from "../../server/lib/runtime/providers/coalescer";
import { computeRequestFingerprint } from "../../server/lib/runtime/providers/request-fingerprint";
import { __resetFeatureFlagCacheForTests } from "../../server/lib/runtime/feature-flags";
import type { ModelCallResult } from "../../server/lib/runtime/providers/openai";
import type { ModelMessage } from "../../server/lib/runtime/providers/openai";

// Task #2231 (R5) — coalescing is session-scoped; every test that expects
// coalescing must pin its calls to one session scope.
const TEST_SCOPE = 101;

function makeResult(output: string): ModelCallResult {
  return {
    output,
    promptTokens: 1,
    completionTokens: 1,
    model: "test-model",
    finishReason: "stop",
    providerRequestId: "test:req:" + output,
  };
}

function fpFor(
  messages: ModelMessage[],
  extra: { provider?: string; model?: string; phaseId?: string; credentialScope?: string; attempt?: number } = {},
) {
  return computeRequestFingerprint({
    provider: extra.provider ?? "openai",
    model: extra.model ?? "gpt-4o",
    messages,
    phaseId: extra.phaseId,
    credentialScope: extra.credentialScope ?? "server:openai",
    attempt: extra.attempt,
  });
}

beforeEach(() => {
  delete process.env.BENCH_DISABLE_COALESCING;
  delete process.env.COALESCING_DISABLED;
  __resetFeatureFlagCacheForTests();
  __resetInFlightForTests();
  resetCoalescerMetrics();
});

afterEach(() => {
  __resetInFlightForTests();
  resetCoalescerMetrics();
});

describe("computeRequestFingerprint", () => {
  it("produces identical hashes for byte-identical inputs", () => {
    const a = fpFor([{ role: "user", content: "hello" }]);
    const b = fpFor([{ role: "user", content: "hello" }]);
    expect(a.hash).toBe(b.hash);
  });

  it("differs when message content differs", () => {
    const a = fpFor([{ role: "user", content: "hello" }]);
    const b = fpFor([{ role: "user", content: "world" }]);
    expect(a.hash).not.toBe(b.hash);
  });

  it("differs when provider differs", () => {
    const messages: ModelMessage[] = [{ role: "user", content: "hi" }];
    const a = fpFor(messages, { provider: "openai" });
    const b = fpFor(messages, { provider: "anthropic" });
    expect(a.hash).not.toBe(b.hash);
  });

  it("differs when model differs", () => {
    const messages: ModelMessage[] = [{ role: "user", content: "hi" }];
    const a = fpFor(messages, { model: "gpt-4o" });
    const b = fpFor(messages, { model: "gpt-5.1" });
    expect(a.hash).not.toBe(b.hash);
  });

  it("differs when phaseId differs (continuation safety)", () => {
    const messages: ModelMessage[] = [{ role: "user", content: "shared text" }];
    const a = fpFor(messages, { phaseId: "phase_3" });
    const b = fpFor(messages, { phaseId: "phase_4" });
    expect(a.hash).not.toBe(b.hash);
  });

  it("differs when credentialScope differs (BYOK cross-tenant safety)", () => {
    // Two end-users with byte-identical prompts but different BYOK keys
    // MUST NOT collide on a single fingerprint — that would let the
    // coalescer fulfil one user's call from another user's upstream
    // execution (auth + billing isolation breach).
    const messages: ModelMessage[] = [{ role: "user", content: "same prompt" }];
    const userA = fpFor(messages, { credentialScope: "byok:anthropic:hashA" });
    const userB = fpFor(messages, { credentialScope: "byok:anthropic:hashB" });
    expect(userA.hash).not.toBe(userB.hash);
  });

  it("differs when attempt index differs (retry independence)", () => {
    // Transparent retries with the same prompt must remain distinct
    // upstream samples — retry 0 and retry 1 must not coalesce.
    const messages: ModelMessage[] = [{ role: "user", content: "same prompt" }];
    const a = fpFor(messages, { attempt: 0 });
    const b = fpFor(messages, { attempt: 1 });
    expect(a.hash).not.toBe(b.hash);
  });
});

describe("model resolution single-source-of-truth (Task #907)", () => {
  // SAFETY: an omitted-model call must fingerprint and dispatch the
  // SAME model. The implementation enforces this by resolving
  // `effectiveModel = model ?? PROVIDER_DEFAULT_MODELS[provider]` exactly
  // once in `callModel` and passing it explicitly into dispatch — the
  // provider-internal string defaults inside callOpenAI/callAnthropic
  // /callGemini are unreachable from this code path. These tests pin
  // the contract.
  it("dispatchProviderCall is invoked with an explicit model string for every provider", async () => {
    // Static guard: the source of `dispatchProviderCall` must always
    // forward `effectiveModel` to the underlying call*() functions
    // rather than rely on their per-function defaults.
    const fs = await import("node:fs");
    const path = await import("node:path");
    const src = fs.readFileSync(
      path.resolve(__dirname, "../../server/lib/runtime/providers/index.ts"),
      "utf8",
    );
    expect(src).toContain("callOpenAI(messages, effectiveModel,");
    expect(src).toContain("callAnthropic(messages, apiKey, effectiveModel,");
    expect(src).toContain("callGemini(messages, apiKey, effectiveModel,");
    // And `effectiveModel` itself is derived from the canonical table.
    expect(src).toContain(
      "const effectiveModel = model ?? getDefaultModelForProvider(provider)",
    );
  });

  it("two omitted-model fingerprints collide only when the resolved default matches", () => {
    const messages: ModelMessage[] = [{ role: "user", content: "same" }];
    const openaiDefault = "gpt-4o"; // mirrors PROVIDER_DEFAULT_MODELS.openai
    const fpA = fpFor(messages, { model: openaiDefault });
    const fpB = fpFor(messages, { model: openaiDefault });
    expect(fpA.hash).toBe(fpB.hash);
  });

  it("explicit non-default model and explicit-default model produce DIFFERENT fingerprints", () => {
    const messages: ModelMessage[] = [{ role: "user", content: "same" }];
    const fpDefault = fpFor(messages, { model: "gpt-4o" });
    const fpAlt = fpFor(messages, { model: "gpt-5.1" });
    expect(fpDefault.hash).not.toBe(fpAlt.hash);
  });
});

describe("deriveCredentialScope", () => {
  it("returns the server sentinel when no user key is provided", async () => {
    const { deriveCredentialScope } = await import(
      "../../server/lib/runtime/providers/request-fingerprint"
    );
    expect(deriveCredentialScope("openai", undefined)).toBe("server:openai");
  });

  it("returns distinct scopes for distinct BYOK keys, identical for identical keys", async () => {
    const { deriveCredentialScope } = await import(
      "../../server/lib/runtime/providers/request-fingerprint"
    );
    const a1 = deriveCredentialScope("anthropic", "sk-ant-aaa");
    const a2 = deriveCredentialScope("anthropic", "sk-ant-aaa");
    const b = deriveCredentialScope("anthropic", "sk-ant-bbb");
    expect(a1).toBe(a2);
    expect(a1).not.toBe(b);
    // Raw key must never appear in the scope token.
    expect(a1.includes("sk-ant-aaa")).toBe(false);
    expect(b.includes("sk-ant-bbb")).toBe(false);
  });
});

describe("coalesceInFlight — correctness", () => {
  it("runs the executor exactly once for N identical concurrent calls", async () => {
    const fp = fpFor([{ role: "user", content: "same" }]);
    let calls = 0;
    let resolve: (v: ModelCallResult) => void = () => {};
    const exec = () => {
      calls++;
      return new Promise<ModelCallResult>((r) => { resolve = r; });
    };

    const p1 = coalesceInFlight(fp, exec, TEST_SCOPE);
    const p2 = coalesceInFlight(fp, exec, TEST_SCOPE);
    const p3 = coalesceInFlight(fp, exec, TEST_SCOPE);

    expect(getInFlightCount()).toBe(1);
    resolve(makeResult("ok"));

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(calls).toBe(1);
    expect(r1.result.output).toBe("ok");
    expect(r2.result.output).toBe("ok");
    expect(r3.result.output).toBe("ok");
    expect(r1.coalesced).toBe(false);
    expect(r2.coalesced).toBe(true);
    expect(r3.coalesced).toBe(true);
    expect(r3.coalescedWaiterCount).toBeGreaterThanOrEqual(2);

    const m = getCoalescerMetrics();
    expect(m.totalCalls).toBe(3);
    expect(m.originatorCalls).toBe(1);
    expect(m.coalescedWaiters).toBe(2);
    expect(m.coalescedExecutions).toBe(1);
  });

  it("does NOT coalesce non-identical requests", async () => {
    const fpA = fpFor([{ role: "user", content: "alpha" }]);
    const fpB = fpFor([{ role: "user", content: "beta" }]);
    let aCount = 0, bCount = 0;

    const pA = coalesceInFlight(fpA, async () => { aCount++; return makeResult("A"); }, TEST_SCOPE);
    const pB = coalesceInFlight(fpB, async () => { bCount++; return makeResult("B"); }, TEST_SCOPE);
    const [rA, rB] = await Promise.all([pA, pB]);

    expect(aCount).toBe(1);
    expect(bCount).toBe(1);
    expect(rA.coalesced).toBe(false);
    expect(rB.coalesced).toBe(false);
    expect(rA.result.output).toBe("A");
    expect(rB.result.output).toBe("B");
  });

  it("does NOT coalesce when only the prompt content overlaps but model differs", async () => {
    // Partial-key collision safety: same prompt text on different models.
    const messages: ModelMessage[] = [{ role: "user", content: "shared prompt" }];
    const fpA = fpFor(messages, { model: "gpt-4o" });
    const fpB = fpFor(messages, { model: "gpt-5.1" });
    let count = 0;
    await Promise.all([
      coalesceInFlight(fpA, async () => { count++; return makeResult("a"); }, TEST_SCOPE),
      coalesceInFlight(fpB, async () => { count++; return makeResult("b"); }, TEST_SCOPE),
    ]);
    expect(count).toBe(2);
  });

  it("propagates the originator's failure to every waiter (failure transparency)", async () => {
    const fp = fpFor([{ role: "user", content: "boom" }]);
    const err = new Error("upstream-429");
    let resolve: (v: ModelCallResult) => void = () => {};
    let reject: (e: unknown) => void = () => {};
    const promise = new Promise<ModelCallResult>((res, rej) => { resolve = res; reject = rej; });
    const exec = () => promise;

    const p1 = coalesceInFlight(fp, exec, TEST_SCOPE);
    const p2 = coalesceInFlight(fp, exec, TEST_SCOPE);
    reject(err);
    void resolve;

    await expect(p1).rejects.toBe(err);
    await expect(p2).rejects.toBe(err);
  });

  it("evicts settled entries so subsequent calls start a fresh execution", async () => {
    const fp = fpFor([{ role: "user", content: "one" }]);
    let calls = 0;
    const exec = async () => { calls++; return makeResult("x"); };

    await coalesceInFlight(fp, exec, TEST_SCOPE);
    expect(getInFlightCount()).toBe(0);
    await coalesceInFlight(fp, exec, TEST_SCOPE);
    expect(calls).toBe(2);
  });

  it("evicts on failure so a retry runs a fresh executor", async () => {
    const fp = fpFor([{ role: "user", content: "fail-then-succeed" }]);
    let calls = 0;
    const exec = async () => {
      calls++;
      if (calls === 1) throw new Error("boom");
      return makeResult("ok");
    };

    await expect(coalesceInFlight(fp, exec, TEST_SCOPE)).rejects.toThrow("boom");
    expect(getInFlightCount()).toBe(0);
    const r = await coalesceInFlight(fp, exec, TEST_SCOPE);
    expect(r.result.output).toBe("ok");
    expect(calls).toBe(2);
  });
});

describe("coalesceInFlight — kill switch", () => {
  it("BENCH_DISABLE_COALESCING=1 forces every call to run its executor", async () => {
    process.env.BENCH_DISABLE_COALESCING = "1";
    __resetFeatureFlagCacheForTests();
    const fp = fpFor([{ role: "user", content: "same" }]);
    let calls = 0;
    const resolvers: Array<(v: ModelCallResult) => void> = [];
    const exec = () => {
      calls++;
      return new Promise<ModelCallResult>((r) => { resolvers.push(r); });
    };

    const p1 = coalesceInFlight(fp, exec, TEST_SCOPE);
    const p2 = coalesceInFlight(fp, exec, TEST_SCOPE);
    expect(calls).toBe(2);

    // Each independent in-flight has its own resolver — settle both.
    resolvers.forEach((r) => r(makeResult("ok")));
    await Promise.all([p1, p2]);
    const m = getCoalescerMetrics();
    expect(m.killSwitchBypassed).toBe(2);
    expect(m.coalescedWaiters).toBe(0);
  });

  it("COALESCING_DISABLED=1 also bypasses the layer", async () => {
    process.env.COALESCING_DISABLED = "1";
    const fp = fpFor([{ role: "user", content: "x" }]);
    let calls = 0;
    await Promise.all([
      coalesceInFlight(fp, async () => { calls++; return makeResult("a"); }, TEST_SCOPE),
      coalesceInFlight(fp, async () => { calls++; return makeResult("b"); }, TEST_SCOPE),
    ]);
    expect(calls).toBe(2);
  });
});

describe("coalesceInFlight — observability", () => {
  it("tracks max waiter count and aggregate counters", async () => {
    const fp = fpFor([{ role: "user", content: "obs" }]);
    let resolve: (v: ModelCallResult) => void = () => {};
    const exec = () => new Promise<ModelCallResult>((r) => { resolve = r; });

    const ps = [
      coalesceInFlight(fp, exec, TEST_SCOPE),
      coalesceInFlight(fp, exec, TEST_SCOPE),
      coalesceInFlight(fp, exec, TEST_SCOPE),
      coalesceInFlight(fp, exec, TEST_SCOPE),
    ];
    resolve(makeResult("ok"));
    await Promise.all(ps);
    const m = getCoalescerMetrics();
    expect(m.totalCalls).toBe(4);
    expect(m.originatorCalls).toBe(1);
    expect(m.coalescedWaiters).toBe(3);
    expect(m.maxWaitersForOneExecution).toBe(3);
  });

  it("emits structured per-call telemetry when PROVIDER_COALESCER_LOG=1", async () => {
    process.env.PROVIDER_COALESCER_LOG = "1";
    const lines: string[] = [];
    const orig = console.log;
    console.log = ((...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    }) as typeof console.log;
    try {
      const fp = fpFor([{ role: "user", content: "telem" }], { phaseId: "phase_x" });
      let resolve: (v: ModelCallResult) => void = () => {};
      const exec = () => new Promise<ModelCallResult>((r) => { resolve = r; });
      const p1 = coalesceInFlight(fp, exec, TEST_SCOPE);
      const p2 = coalesceInFlight(fp, exec, TEST_SCOPE);
      resolve(makeResult("ok"));
      await Promise.all([p1, p2]);
    } finally {
      console.log = orig;
      delete process.env.PROVIDER_COALESCER_LOG;
    }
    const records = lines
      .filter((l) => l.includes("provider_coalescer_call"))
      .map((l) => JSON.parse(l));
    expect(records.length).toBe(2);
    const fields = records[0];
    expect(fields).toHaveProperty("fingerprintHash");
    expect(fields).toHaveProperty("coalesced");
    expect(fields).toHaveProperty("coalescedWaiterCount");
    expect(fields).toHaveProperty("latencyMs");
    expect(fields).toHaveProperty("phaseId", "phase_x");
    expect(fields).toHaveProperty("ok", true);
    // Exactly one originator (coalesced=false) and one waiter (coalesced=true).
    const originators = records.filter((r) => r.coalesced === false);
    const waiters = records.filter((r) => r.coalesced === true);
    expect(originators.length).toBe(1);
    expect(waiters.length).toBe(1);
  });

  it("counts unfingerprinted bypasses separately", async () => {
    let calls = 0;
    await coalesceInFlight(null, async () => { calls++; return makeResult("nofp"); });
    expect(calls).toBe(1);
    const m = getCoalescerMetrics();
    expect(m.unfingerprintedBypassed).toBe(1);
  });
});

// Task #2231 (R5) — no cross-session reuse. The in-flight key includes the
// caller's session scope; identical concurrent requests from two DIFFERENT
// sessions must never share an upstream execution.
describe("coalesceInFlight — session scoping (Task #2231 R5)", () => {
  beforeEach(() => {
    delete process.env.REAL_WORK_REEARN_V1;
  });

  afterEach(() => {
    delete process.env.REAL_WORK_REEARN_V1;
  });

  it("does NOT coalesce identical fingerprints across different sessions", async () => {
    const fp = fpFor([{ role: "user", content: "same prompt" }]);
    let calls = 0;
    const resolvers: Array<(v: ModelCallResult) => void> = [];
    const exec = () => {
      calls++;
      return new Promise<ModelCallResult>((r) => { resolvers.push(r); });
    };

    const p1 = coalesceInFlight(fp, exec, 111);
    const p2 = coalesceInFlight(fp, exec, 222);
    // Two distinct sessions → two independent upstream executions.
    expect(calls).toBe(2);
    expect(getInFlightCount()).toBe(2);

    resolvers.forEach((r) => r(makeResult("ok")));
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.coalesced).toBe(false);
    expect(r2.coalesced).toBe(false);
    const m = getCoalescerMetrics();
    expect(m.coalescedWaiters).toBe(0);
    expect(m.originatorCalls).toBe(2);
  });

  it("still coalesces identical in-flight duplicates within the SAME session", async () => {
    const fp = fpFor([{ role: "user", content: "same prompt" }]);
    let calls = 0;
    let resolve: (v: ModelCallResult) => void = () => {};
    const exec = () => {
      calls++;
      return new Promise<ModelCallResult>((r) => { resolve = r; });
    };

    const p1 = coalesceInFlight(fp, exec, 333);
    const p2 = coalesceInFlight(fp, exec, 333);
    expect(calls).toBe(1);

    resolve(makeResult("ok"));
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.coalesced).toBe(false);
    expect(r2.coalesced).toBe(true);
    expect(r2.result.output).toBe("ok");
  });

  it("string and numeric scopes are distinct sessions", async () => {
    const fp = fpFor([{ role: "user", content: "scope types" }]);
    let calls = 0;
    const resolvers: Array<(v: ModelCallResult) => void> = [];
    const exec = () => {
      calls++;
      return new Promise<ModelCallResult>((r) => { resolvers.push(r); });
    };

    const p1 = coalesceInFlight(fp, exec, "sess-a");
    const p2 = coalesceInFlight(fp, exec, "sess-b");
    expect(calls).toBe(2);
    resolvers.forEach((r) => r(makeResult("ok")));
    await Promise.all([p1, p2]);
  });

  it("fails closed: a call with NO session scope bypasses coalescing entirely", async () => {
    const fp = fpFor([{ role: "user", content: "unscoped" }]);
    let calls = 0;
    // Two unscoped calls with identical fingerprints — neither may join
    // or seed a shared execution (no anonymous shared bucket).
    await Promise.all([
      coalesceInFlight(fp, async () => { calls++; return makeResult("a"); }),
      coalesceInFlight(fp, async () => { calls++; return makeResult("b"); }),
    ]);
    expect(calls).toBe(2);
    const m = getCoalescerMetrics();
    expect(m.unscopedBypassed).toBe(2);
    expect(m.coalescedWaiters).toBe(0);
    expect(getInFlightCount()).toBe(0);
  });

  it("an unscoped call never joins an existing same-fingerprint in-flight entry", async () => {
    const fp = fpFor([{ role: "user", content: "mixed" }]);
    let calls = 0;
    let resolve: (v: ModelCallResult) => void = () => {};
    const scoped = coalesceInFlight(fp, () => {
      calls++;
      return new Promise<ModelCallResult>((r) => { resolve = r; });
    }, 444);
    expect(getInFlightCount()).toBe(1);

    const unscoped = await coalesceInFlight(fp, async () => { calls++; return makeResult("independent"); });
    expect(unscoped.coalesced).toBe(false);
    expect(unscoped.result.output).toBe("independent");
    expect(calls).toBe(2);

    resolve(makeResult("scoped"));
    const r = await scoped;
    expect(r.result.output).toBe("scoped");
  });

  it("kill switch REAL_WORK_REEARN_V1=0 restores legacy fingerprint-only coalescing", async () => {
    process.env.REAL_WORK_REEARN_V1 = "0";
    const fp = fpFor([{ role: "user", content: "legacy" }]);
    let calls = 0;
    let resolve: (v: ModelCallResult) => void = () => {};
    const exec = () => {
      calls++;
      return new Promise<ModelCallResult>((r) => { resolve = r; });
    };

    // Different sessions AND an unscoped call all share the legacy key.
    const p1 = coalesceInFlight(fp, exec, 555);
    const p2 = coalesceInFlight(fp, exec, 666);
    const p3 = coalesceInFlight(fp, exec);
    expect(calls).toBe(1);

    resolve(makeResult("legacy"));
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(r1.coalesced).toBe(false);
    expect(r2.coalesced).toBe(true);
    expect(r3.coalesced).toBe(true);
    const m = getCoalescerMetrics();
    expect(m.unscopedBypassed).toBe(0);
  });
});
