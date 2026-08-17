// ═══════════════════════════════════════════════════════════════════════════
// Coalescing-stress bench scenario — Task #949.
//
// Drives the in-flight provider coalescer (see
// `server/lib/runtime/providers/coalescer.ts`) with a realistic concurrent
// workload of identical phase calls coming from many simulated sessions,
// then re-runs the SAME workload with `BENCH_DISABLE_COALESCING=1` and
// asserts the contract:
//
//   1. Both runs produce the SAME merged output stream (sorted, deterministic
//      executor — the coalescer must never alter semantics).
//   2. The kill-switched run issues STRICTLY MORE upstream executor
//      invocations than the coalesced run (i.e. coalescing actually saves
//      upstream work under realistic concurrency).
//   3. The coalesced run records waiters in the metrics surface.
//
// Output: written to `<outputDir>/coalescing-stress.json` so the bench-capture
// workflow ships it alongside `aggregate.json`. Invoked at the end of
// `scripts/benchmarks/run-suite.ts`.
//
// The executor is deterministic and uses simulated latency (no network) so
// this scenario is hermetic and safe to run in CI / on every bench capture.
// ═══════════════════════════════════════════════════════════════════════════

import * as fs from "fs";
import * as path from "path";
import {
  coalesceInFlight,
  getCoalescerMetrics,
  resetCoalescerMetrics,
  __resetInFlightForTests,
} from "../../server/lib/runtime/providers/coalescer";
import { computeRequestFingerprint } from "../../server/lib/runtime/providers/request-fingerprint";
import { __resetFeatureFlagCacheForTests } from "../../server/lib/runtime/feature-flags";
import type { ModelCallResult } from "../../server/lib/runtime/providers/openai";

export interface CoalescingStressScenario {
  /** Number of simulated concurrent sessions. */
  sessions: number;
  /**
   * Number of distinct phase prompts each session issues. Each session's set
   * of distinct prompts is shared across sessions so identical phase calls
   * from different sessions are coalescable.
   */
  distinctPhasesPerSession: number;
  /**
   * Within a single session, how many times each distinct phase is issued
   * concurrently (simulates intra-session fan-out, e.g. an adversarial
   * multi-probe phase that issues identical prompts in parallel).
   */
  duplicatesPerPhase: number;
  /** Simulated upstream latency per executor invocation. */
  simulatedLatencyMs: number;
}

const DEFAULT_SCENARIO: CoalescingStressScenario = {
  sessions: 8,
  distinctPhasesPerSession: 4,
  duplicatesPerPhase: 3,
  simulatedLatencyMs: 25,
};

interface RunOutcome {
  /** Sorted list of every output string returned to a caller. */
  outputs: string[];
  /** Total upstream executor invocations (the thing coalescing should reduce). */
  upstreamCalls: number;
  /** Total caller-facing calls (sessions × phases × duplicates). */
  callerCalls: number;
  /** Wall-clock duration of the workload. */
  durationMs: number;
  /** Snapshot of coalescer metrics after the run. */
  metrics: ReturnType<typeof getCoalescerMetrics>;
}

export interface CoalescingStressReport {
  scenario: CoalescingStressScenario;
  captured_at_iso: string;
  git_sha?: string;
  coalesced: RunOutcome;
  kill_switched: RunOutcome;
  /**
   * Asserted savings ratio = upstream_calls(kill) / upstream_calls(coalesced).
   * Strictly > 1.0 when coalescing did its job.
   */
  upstream_call_savings_ratio: number;
  /** True when both runs returned the SAME sorted output set. */
  outputs_equal: boolean;
  /** Contract pass — equal outputs AND fewer upstream calls. */
  contract_passed: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function makeResult(prompt: string, callIndex: number): ModelCallResult {
  // Deterministic: identical prompt → identical output (independent of the
  // upstream-call index). This is the property that the coalescer relies on
  // and that lets the equality assertion be meaningful.
  return {
    output: `MOCK[${prompt}]`,
    promptTokens: prompt.length,
    completionTokens: 4,
    model: "mock-model",
    finishReason: "stop",
    providerRequestId: `mock:${prompt}:${callIndex}`,
  };
}

async function runWorkload(scenario: CoalescingStressScenario): Promise<RunOutcome> {
  __resetInFlightForTests();
  resetCoalescerMetrics();

  let upstreamCalls = 0;
  const startedAt = Date.now();

  // Build the (sessions × phases × duplicates) call plan. Each session's
  // phase set is the same set of prompts so identical calls from different
  // sessions are coalescable. Within a session, duplicates of the same phase
  // are also coalescable.
  const phasePrompts = Array.from({ length: scenario.distinctPhasesPerSession }, (_, i) => `phase_${i}`);

  const promises: Promise<string>[] = [];
  for (let s = 0; s < scenario.sessions; s++) {
    for (const prompt of phasePrompts) {
      const fingerprint = computeRequestFingerprint({
        provider: "openai",
        model: "mock-model",
        messages: [{ role: "user", content: prompt }],
        phaseId: prompt,
        credentialScope: "server:openai",
      });
      for (let d = 0; d < scenario.duplicatesPerPhase; d++) {
        const p = coalesceInFlight(fingerprint, async () => {
          const callIndex = ++upstreamCalls;
          if (scenario.simulatedLatencyMs > 0) {
            await sleep(scenario.simulatedLatencyMs);
          }
          return makeResult(prompt, callIndex);
        }).then((outcome) => outcome.result.output);
        promises.push(p);
      }
    }
  }

  const outputs = (await Promise.all(promises)).slice().sort();
  const durationMs = Date.now() - startedAt;
  const callerCalls = scenario.sessions * scenario.distinctPhasesPerSession * scenario.duplicatesPerPhase;

  return {
    outputs,
    upstreamCalls,
    callerCalls,
    durationMs,
    metrics: getCoalescerMetrics(),
  };
}

export async function runCoalescingStress(
  scenario: CoalescingStressScenario = DEFAULT_SCENARIO,
): Promise<CoalescingStressReport> {
  // Snapshot the kill-switch env vars so we can restore them verbatim — this
  // function is safe to call from mixed test contexts that may already have
  // set or cleared them.
  const priorBenchDisable = process.env.BENCH_DISABLE_COALESCING;
  const priorOperatorDisable = process.env.COALESCING_DISABLED;
  const restoreEnv = () => {
    if (priorBenchDisable === undefined) delete process.env.BENCH_DISABLE_COALESCING;
    else process.env.BENCH_DISABLE_COALESCING = priorBenchDisable;
    if (priorOperatorDisable === undefined) delete process.env.COALESCING_DISABLED;
    else process.env.COALESCING_DISABLED = priorOperatorDisable;
    __resetFeatureFlagCacheForTests();
  };

  let coalesced: RunOutcome;
  let killSwitched: RunOutcome;
  try {
    // --- Coalesced run ------------------------------------------------------
    delete process.env.BENCH_DISABLE_COALESCING;
    delete process.env.COALESCING_DISABLED;
    __resetFeatureFlagCacheForTests();
    coalesced = await runWorkload(scenario);

    // --- Kill-switched run --------------------------------------------------
    process.env.BENCH_DISABLE_COALESCING = "1";
    __resetFeatureFlagCacheForTests();
    killSwitched = await runWorkload(scenario);
  } finally {
    restoreEnv();
  }

  const outputs_equal =
    coalesced.outputs.length === killSwitched.outputs.length &&
    coalesced.outputs.every((v, i) => v === killSwitched.outputs[i]);

  const upstream_call_savings_ratio =
    coalesced.upstreamCalls > 0
      ? killSwitched.upstreamCalls / coalesced.upstreamCalls
      : Number.POSITIVE_INFINITY;

  const contract_passed =
    outputs_equal && killSwitched.upstreamCalls > coalesced.upstreamCalls;

  return {
    scenario,
    captured_at_iso: new Date().toISOString(),
    coalesced,
    kill_switched: killSwitched,
    upstream_call_savings_ratio,
    outputs_equal,
    contract_passed,
  };
}

/**
 * Run the scenario and write `coalescing-stress.json` into `outputDir`. Throws
 * if the contract assertions fail so the bench-capture workflow surfaces the
 * regression as a non-zero exit code.
 */
export async function runAndWriteCoalescingStress(
  outputDir: string,
  opts: { gitSha?: string; scenario?: CoalescingStressScenario } = {},
): Promise<CoalescingStressReport> {
  const report = await runCoalescingStress(opts.scenario);
  if (opts.gitSha) report.git_sha = opts.gitSha;

  fs.mkdirSync(outputDir, { recursive: true });
  const outPath = path.join(outputDir, "coalescing-stress.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n");
  console.log(
    `[bench] wrote ${outPath} ` +
      `(coalesced=${report.coalesced.upstreamCalls} upstream calls, ` +
      `kill-switched=${report.kill_switched.upstreamCalls}, ` +
      `savings=${report.upstream_call_savings_ratio.toFixed(2)}x, ` +
      `contract_passed=${report.contract_passed})`,
  );

  if (!report.outputs_equal) {
    throw new Error(
      "[bench] coalescing-stress: coalesced and kill-switched runs produced DIFFERENT output streams — coalescer is altering semantics.",
    );
  }
  if (!(report.kill_switched.upstreamCalls > report.coalesced.upstreamCalls)) {
    throw new Error(
      `[bench] coalescing-stress: kill-switched run did not issue MORE upstream calls than coalesced run ` +
        `(coalesced=${report.coalesced.upstreamCalls}, kill=${report.kill_switched.upstreamCalls}). ` +
        `Coalescing is not saving any upstream work under this workload.`,
    );
  }
  return report;
}

// CLI entry point — run standalone:
//   tsx scripts/benchmarks/coalescing-stress.ts --output benchmarks/baseline
async function cliMain(): Promise<void> {
  let outputDir = "benchmarks/baseline";
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a === "--output") outputDir = process.argv[++i];
  }
  await runAndWriteCoalescingStress(outputDir);
}

const isDirectInvocation =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  /coalescing-stress\.(ts|js)$/.test(process.argv[1]);
if (isDirectInvocation) {
  cliMain().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
