import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const readSource = (relativePath: string): string =>
  fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");

describe("cognitive provider-progress wiring", () => {
  it("applies the shared first-event and stream-idle watchdog to every cognitive provider call", () => {
    const cognitiveModules = [
      "server/lib/runtime/cognitive-model-builder.ts",
      "server/lib/runtime/hypothesis-generator.ts",
      "server/lib/runtime/adversarial-challenge.ts",
      "server/lib/runtime/consequence-simulation.ts",
    ];

    for (const modulePath of cognitiveModules) {
      const source = readSource(modulePath);
      expect(source, modulePath).toContain("COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS");
      expect(source, modulePath).toContain("progressWatchdog: COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS");
    }
  });

  it("keeps progress timeouts candidate-local so the canonical waterfall can continue", () => {
    const providerSource = readSource("server/lib/runtime/providers/index.ts");

    expect(providerSource).toContain("createProviderAttemptSignal(");
    expect(providerSource).toContain("provider === \"openai\"");
    expect(providerSource).toContain("noCoalesce: options.noCoalesce ?? Boolean(attemptSignal.onProgress ?? options.onProgress)");
    expect(providerSource).toContain("new RuntimeAttemptTimeoutError(");
  });

  it("does not let the benchmark runner fall back to the obsolete invite setting", () => {
    const benchmarkSource = readSource("scripts/benchmarks/run-suite.ts");

    expect(benchmarkSource).toContain("process.env.BENCHMARK_INVITE_CODES?.split(\",\")[0]?.trim()");
    expect(benchmarkSource).not.toContain("process.env.BENCH_INVITE_CODE");
  });
});