import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const readSource = (relativePath: string): string =>
  fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");

describe("provider timeout abort guards", () => {
  it("semantic verifier aborts the provider call instead of racing an orphaned call", () => {
    const source = readSource("server/lib/runtime/semantic-verifier.ts");
    const helperIndex = source.indexOf("async function runWithProgressTimeout");
    const callIndex = source.indexOf("runWithProgressTimeout(\n    (signal, onProgress) => callSemanticVerifierModel", helperIndex);
    const signalIndex = source.indexOf("signal,", callIndex);
    const externalAbortIndex = source.indexOf('externalSignal?.addEventListener("abort"', helperIndex);

    expect(helperIndex).toBeGreaterThanOrEqual(0);
    expect(callIndex).toBeGreaterThan(helperIndex);
    expect(signalIndex).toBeGreaterThan(callIndex);
    expect(externalAbortIndex).toBeGreaterThan(helperIndex);
    expect(source).not.toContain("Promise.race");
  });

  it("live input analyzer aborts its low-latency provider call on timeout", () => {
    const source = readSource("server/lib/runtime/live-input-analyzer.ts");
    const helperIndex = source.indexOf("async function runLiveAnalysisWithAbortTimeout");
    const callIndex = source.indexOf("runLiveAnalysisWithAbortTimeout<ModelCallResult>(", helperIndex);
    const modelCallIndex = source.indexOf("signal => callModel", callIndex);
    const signalIndex = source.indexOf("signal,", modelCallIndex);
    const raceIndex = source.indexOf("Promise.race", source.indexOf("export async function analyzeLiveInput"));

    expect(helperIndex).toBeGreaterThanOrEqual(0);
    expect(callIndex).toBeGreaterThan(helperIndex);
    expect(modelCallIndex).toBeGreaterThan(callIndex);
    expect(signalIndex).toBeGreaterThan(modelCallIndex);
    expect(raceIndex).toBe(-1);
  });
});
