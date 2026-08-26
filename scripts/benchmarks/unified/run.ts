#!/usr/bin/env tsx
import { execSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  BENCHMARK_ANTHROPIC_JUDGE_MODEL,
  BENCHMARK_JUDGE_MODEL,
  BENCHMARK_JUDGE_PANEL_IDENTITY,
  PART1B_CALIBRATION_HASH,
  PART1B_CALIBRATION_VERSION,
} from "./benchmark-config";
import { collectCompetitor, loadFrozenHistoricalAnswer } from "./competitors";
import {
  hashFixtureCatalog,
  HISTORICAL_FIXTURE_VERSION,
  REAL_LIFE_FIXTURE_VERSION,
  selectFixtures,
} from "./fixtures";
import { judgePanel } from "./judges";
import type { ModelId } from "./model-types";
import { buildUnifiedReport, writeUnifiedReport } from "./report";
import { UNIFIED_RUBRIC_HASH, UNIFIED_RUBRIC_VERSION } from "./rubric";
import { ResonanceRuntimeClient } from "./runtime-client";
import { BenchmarkServer } from "./server-lifecycle";
import type {
  BenchmarkFailureStage,
  BenchmarkMethodologyIdentity,
  BenchmarkSectionId,
  OpeningInspectionReceipt,
  ServerMode,
  UnifiedBenchmarkConfig,
  UnifiedBenchmarkFixture,
  UnifiedBenchmarkManifest,
  UnifiedCollectedAnswer,
  UnifiedJudgeResult,
} from "./types";
import {
  PUBLIC_OUTPUT_COLLECTION_CONTRACT_VERSION,
  UNIFIED_BENCHMARK_AGGREGATION_VERSION,
  UNIFIED_BENCHMARK_METHODOLOGY_VERSION,
  UNIFIED_BENCHMARK_SCHEMA_VERSION,
} from "./types";

const SUPPORTED_MODELS: ModelId[] = ["resonance", "gpt-5", "claude-sonnet-4-5", "gemini-2.5-flash"];

interface CliOptions {
  config: UnifiedBenchmarkConfig;
  outputDir: string;
  inviteCodes: string[];
  bypassToken: string;
  frozenOutputDir: string;
  baselinePath: string | null;
}

async function main(): Promise<void> {
  const cli = parseArgs(process.argv.slice(2));
  const commitHash = gitSha();
  const sourceIdentity = gitSourceIdentity(commitHash);
  if (sourceIdentity.workingTreeDirty) {
    throw new Error("Unified benchmark requires a clean working tree");
  }
  const fixtures = selectFixtures({
    sections: cli.config.sections,
    fixtureIds: cli.config.fixtureIds,
    limit: cli.config.limit,
  });
  const fixtureCatalogHash = hashFixtureCatalog(fixtures);
  const methodologyIdentity = buildMethodologyIdentity({ fixtureCatalogHash, config: cli.config });
  const runId = buildRunId(commitHash);
  fs.mkdirSync(cli.outputDir, { recursive: true });

  let activeFailureStage: BenchmarkFailureStage = "pre_order";
  let server: BenchmarkServer | null = null;
  try {
    const openingInspection = runOpeningInspection({
      commitHash,
      outputDir: cli.outputDir,
      required: cli.config.models.includes("resonance") && !cli.config.skipReadiness,
    });
    const historicalBaselinePath = resolveHistoricalBaseline(cli.baselinePath, cli.outputDir);
    const manifest: UnifiedBenchmarkManifest = {
      schemaVersion: UNIFIED_BENCHMARK_SCHEMA_VERSION,
      runId,
      commitHash,
      sourceIdentity,
      createdAtIso: new Date().toISOString(),
      fixtureCatalogHash,
      historicalFixtureVersion: HISTORICAL_FIXTURE_VERSION,
      realLifeFixtureVersion: REAL_LIFE_FIXTURE_VERSION,
      historicalBaselinePath,
      openingInspection,
      methodologyIdentity,
      judgeAuthority: {
        panelIdentity: BENCHMARK_JUDGE_PANEL_IDENTITY,
        requestedJudgeA: {
          judgeId: "judge_a",
          requestedProvider: "openai",
          requestedModel: BENCHMARK_JUDGE_MODEL,
          calibrationVersion: PART1B_CALIBRATION_VERSION,
          calibrationHash: PART1B_CALIBRATION_HASH,
        },
        requestedJudgeB: {
          judgeId: "judge_b",
          requestedProvider: "anthropic",
          requestedModel: BENCHMARK_ANTHROPIC_JUDGE_MODEL,
          calibrationVersion: PART1B_CALIBRATION_VERSION,
          calibrationHash: PART1B_CALIBRATION_HASH,
        },
      },
      config: cli.config,
      runtimeContract: {
        resonanceEntryPoint: "/api/public/run",
        publicResponseEntryPoint: "/api/sessions/:id/public-response",
        sameRuntimePathForEveryResonanceOrder: true,
        specialCanaryPath: false,
        specialSmokePath: false,
        specialPilotPath: false,
      },
    };
    writeJson(path.join(cli.outputDir, "manifest.json"), manifest);
    writeJson(path.join(cli.outputDir, "fixtures.json"), fixtures);

    server = new BenchmarkServer({
      mode: cli.config.serverMode,
      baseUrl: cli.config.baseUrl,
      outputDir: cli.outputDir,
      expectedCommitHash: commitHash,
    });
    if (cli.config.models.includes("resonance")) {
      if (cli.inviteCodes.length === 0) {
        throw new Error("RESONANCE collection requires BENCHMARK_INVITE_CODES or --invite-codes");
      }
      await server.start();
    }

    activeFailureStage = "kitchen";
    const answers = await collectAll({ runId, commitHash, fixtures, cli, server });

    const scores: UnifiedJudgeResult[] = [];
    let judgeFailureCount = 0;
    if (!cli.config.skipJudges) {
      activeFailureStage = "judging";
      const answerGroups = groupAnswersByFixtureRepetition(answers);
      const jobs = [...answerGroups.values()].map((group) => async () => {
        const fixture = fixtures.find((candidate) => candidate.id === group.fixtureId);
        if (!fixture) throw new Error(`Missing fixture ${group.fixtureId}`);
        try {
          const result = await judgePanel({
            runId,
            fixture,
            repetition: group.repetition,
            answers: group.answers,
            selectedModels: cli.config.models,
          });
          scores.push(result);
          writeScore(cli.outputDir, result);
          if (result.authorityStatus !== "authoritative") judgeFailureCount += 1;
        } catch (error) {
          judgeFailureCount += 1;
          writeJson(path.join(cli.outputDir, "judge-errors", `${group.fixtureId}--r${group.repetition}.json`), {
            runId,
            fixtureId: group.fixtureId,
            repetition: group.repetition,
            failureStage: "judging",
            error: error instanceof Error ? error.message : String(error),
            at: new Date().toISOString(),
          });
        }
      });
      await runJobs(jobs, Math.min(2, cli.config.concurrency), null);
    }

    activeFailureStage = "reporting";
    const report = buildUnifiedReport({
      manifest,
      fixtures,
      answers,
      scores,
      judgeFailureCount,
      baselinePath: historicalBaselinePath,
    });
    writeUnifiedReport(cli.outputDir, report);

    const preOrderFailures = answers.filter((answer) => answer.failureStage === "pre_order").length;
    console.log("\nUnified benchmark finished.");
    console.log(`Run: ${runId}`);
    console.log(`Orders: ${answers.length}`);
    console.log(`Judged panels: ${scores.length}`);
    console.log(`Pre-order failures: ${preOrderFailures}`);
    console.log(`Report: ${path.resolve(cli.outputDir, "BENCHMARK-REPORT.md")}`);

    if (preOrderFailures > 0 || judgeFailureCount > 0) process.exitCode = 1;
  } catch (error) {
    writeJson(path.join(cli.outputDir, "benchmark-failure.json"), {
      schemaVersion: UNIFIED_BENCHMARK_SCHEMA_VERSION,
      runId,
      failureStage: activeFailureStage,
      error: error instanceof Error ? error.message : String(error),
      at: new Date().toISOString(),
    });
    throw error;
  } finally {
    await server?.stop();
  }
}

function buildMethodologyIdentity(input: {
  fixtureCatalogHash: string;
  config: UnifiedBenchmarkConfig;
}): BenchmarkMethodologyIdentity {
  return {
    version: UNIFIED_BENCHMARK_METHODOLOGY_VERSION,
    fixtureCatalogHash: input.fixtureCatalogHash,
    rubricVersion: UNIFIED_RUBRIC_VERSION,
    rubricHash: UNIFIED_RUBRIC_HASH,
    judgePanelIdentity: BENCHMARK_JUDGE_PANEL_IDENTITY,
    judgeCalibrationVersion: PART1B_CALIBRATION_VERSION,
    judgeCalibrationHash: PART1B_CALIBRATION_HASH,
    aggregationVersion: UNIFIED_BENCHMARK_AGGREGATION_VERSION,
    selectedModelSet: [...input.config.models],
    repetitionPolicy: {
      repetitions: input.config.repetitions,
      historicalCompetitors: input.config.historicalCompetitors,
    },
    publicOutputCollectionContractVersion: PUBLIC_OUTPUT_COLLECTION_CONTRACT_VERSION,
  };
}

async function collectAll(input: {
  runId: string;
  commitHash: string;
  fixtures: UnifiedBenchmarkFixture[];
  cli: CliOptions;
  server: BenchmarkServer;
}): Promise<UnifiedCollectedAnswer[]> {
  const runtimeClient = new ResonanceRuntimeClient({
    baseUrl: input.cli.config.baseUrl,
    bypassToken: input.cli.bypassToken,
    maxSessionMs: input.cli.config.maxSessionMs,
    serverSignal: input.server.signal,
  });
  const answers: UnifiedCollectedAnswer[] = [];
  let inviteIndex = 0;
  const jobs: Array<() => Promise<void>> = [];

  for (const fixture of input.fixtures) {
    for (const model of input.cli.config.models) {
      const frozenHistorical =
        fixture.section === "historical" &&
        model !== "resonance" &&
        input.cli.config.historicalCompetitors === "frozen";
      const repetitions = frozenHistorical ? 1 : input.cli.config.repetitions;
      for (let repetition = 1; repetition <= repetitions; repetition++) {
        jobs.push(async () => {
          let answer: UnifiedCollectedAnswer;
          if (model === "resonance") {
            const inviteCode = input.cli.inviteCodes[inviteIndex++ % input.cli.inviteCodes.length];
            answer = await runtimeClient.collect({
              runId: input.runId,
              fixture,
              repetition,
              inviteCode,
              commitHash: input.commitHash,
            });
          } else if (frozenHistorical) {
            answer = loadFrozenHistoricalAnswer({
              runId: input.runId,
              fixture,
              model,
              outputDir: input.cli.frozenOutputDir,
              commitHash: input.commitHash,
            });
          } else {
            answer = await collectCompetitor({
              runId: input.runId,
              fixture,
              repetition,
              model,
              commitHash: input.commitHash,
            });
          }
          answers.push(answer);
          writeAnswer(input.cli.outputDir, answer);
          const label = `${answer.section}/${answer.fixtureId}/${answer.model}/r${answer.repetition}`;
          console.log(`${answer.status === "answered" ? "[DONE]" : "[FAIL]"} ${label} ${Math.round(answer.durationMs / 1000)}s`);
        });
      }
    }
  }

  await runJobs(
    jobs,
    input.cli.config.concurrency,
    input.cli.config.earlyStopFailures === null
      ? null
      : () => answers.filter((answer) => answer.status === "infrastructure_error").length >= input.cli.config.earlyStopFailures!,
  );
  return answers;
}

function groupAnswersByFixtureRepetition(answers: UnifiedCollectedAnswer[]): Map<string, {
  fixtureId: string;
  repetition: number;
  answers: UnifiedCollectedAnswer[];
}> {
  const groups = new Map<string, { fixtureId: string; repetition: number; answers: UnifiedCollectedAnswer[] }>();
  for (const answer of answers) {
    const key = `${answer.fixtureId}::${answer.repetition}`;
    const group = groups.get(key) ?? { fixtureId: answer.fixtureId, repetition: answer.repetition, answers: [] };
    group.answers.push(answer);
    groups.set(key, group);
  }
  return groups;
}

async function runJobs(
  jobs: Array<() => Promise<void>>,
  concurrency: number,
  shouldStop: (() => boolean) | null,
): Promise<void> {
  for (let offset = 0; offset < jobs.length; offset += concurrency) {
    if (shouldStop?.()) break;
    await Promise.all(jobs.slice(offset, offset + concurrency).map((job) => job()));
  }
}

function parseArgs(args: string[]): CliOptions {
  validateCliFlags(args);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    process.exit(0);
  }
  const get = (flag: string) => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : undefined;
  };
  if (get("--judge-a") || get("--judge-b")) {
    throw new Error("Judge identities are controlled by the calibrated benchmark authority and cannot be locally overridden");
  }
  const sections = parseCsv(get("--sections") ?? "historical,real-life").map(normalizeSection);
  const models = parseCsv(get("--models") ?? "resonance,gpt-5,claude-sonnet-4-5") as ModelId[];
  for (const model of models) if (!SUPPORTED_MODELS.includes(model)) throw new Error(`Unsupported model: ${model}`);
  const repetitions = positiveInt(get("--repetitions") ?? "1", "--repetitions");
  const concurrency = positiveInt(get("--concurrency") ?? "3", "--concurrency");
  const limit = optionalPositiveInt(get("--limit"), "--limit");
  const earlyStopFailures = optionalPositiveInt(get("--early-stop-failures"), "--early-stop-failures");
  const maxMinutes = get("--max-session-minutes");
  const maxSessionMs = maxMinutes === undefined ? null : positiveNumber(maxMinutes, "--max-session-minutes") * 60_000;
  const serverMode = (get("--server-mode") ?? "managed") as ServerMode;
  if (serverMode !== "managed" && serverMode !== "external") throw new Error("--server-mode must be managed or external");
  const historicalCompetitors = (get("--historical-competitors") ?? "frozen") as "frozen" | "live";
  if (historicalCompetitors !== "frozen" && historicalCompetitors !== "live") {
    throw new Error("--historical-competitors must be frozen or live");
  }
  const outputDir = get("--output") ?? path.join("benchmarks", "unified", timestampLabel());
  const inviteRaw = get("--invite-codes") ?? process.env.BENCHMARK_INVITE_CODES ?? "";
  return {
    config: {
      sections: [...new Set(sections)],
      models: [...new Set(models)],
      repetitions,
      concurrency,
      fixtureIds: get("--fixture") ? parseCsv(get("--fixture")!) : null,
      limit,
      earlyStopFailures,
      historicalCompetitors,
      serverMode,
      baseUrl: get("--base-url") ?? "http://127.0.0.1:5101",
      maxSessionMs,
      skipJudges: args.includes("--skip-judges"),
      skipReadiness: args.includes("--skip-readiness"),
    },
    outputDir,
    inviteCodes: parseCsv(inviteRaw),
    bypassToken: get("--bypass-token") ?? process.env.VALIDATION_BYPASS_TOKEN ?? "",
    frozenOutputDir: get("--frozen-outputs") ?? "benchmarks/competitive/outputs",
    baselinePath: get("--baseline") ?? null,
  };
}


function validateCliFlags(args: string[]): void {
  const valueFlags = new Set([
    "--sections", "--models", "--fixture", "--limit", "--repetitions",
    "--concurrency", "--early-stop-failures", "--server-mode", "--base-url",
    "--invite-codes", "--historical-competitors", "--frozen-outputs",
    "--baseline", "--max-session-minutes", "--output", "--bypass-token",
    "--judge-a", "--judge-b",
  ]);
  const booleanFlags = new Set(["--help", "-h", "--skip-judges", "--skip-readiness"]);
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (booleanFlags.has(flag)) continue;
    if (valueFlags.has(flag)) {
      if (index + 1 >= args.length || args[index + 1].startsWith("--")) {
        throw new Error(`${flag} requires a value`);
      }
      index += 1;
      continue;
    }
    throw new Error(`Unsupported benchmark option: ${flag}. Small and full runs use the same unified runner parameters.`);
  }
}

function normalizeSection(value: string): BenchmarkSectionId {
  if (value === "historical") return "historical";
  if (value === "real-life" || value === "real_life") return "real_life";
  throw new Error(`Unknown benchmark section: ${value}`);
}

function printHelp(): void {
  console.log(`RESONANCE unified benchmark\n\n` +
    `One runner, one runtime path. Small and full services differ only by parameters.\n\n` +
    `Options:\n` +
    `  --sections historical,real-life\n` +
    `  --models resonance,gpt-5,claude-sonnet-4-5\n` +
    `  --fixture rel-01,real-011\n` +
    `  --limit N\n` +
    `  --repetitions N\n` +
    `  --concurrency N\n` +
    `  --early-stop-failures N\n` +
    `  --server-mode managed|external\n` +
    `  --base-url http://127.0.0.1:5101\n` +
    `  --invite-codes CODE1,CODE2\n` +
    `  --historical-competitors frozen|live\n` +
    `  --frozen-outputs benchmarks/competitive/outputs\n` +
    `  --baseline path/to/benchmark-report.json\n` +
    `  --max-session-minutes N\n` +
    `  --skip-judges\n` +
    `  --skip-readiness\n` +
    `  --output benchmarks/unified/<run>\n`);
}

function writeAnswer(outputDir: string, answer: UnifiedCollectedAnswer): void {
  writeJson(path.join(outputDir, "answers", answer.section, answer.fixtureId, `${answer.model}--r${answer.repetition}.json`), answer);
}

function writeScore(outputDir: string, score: UnifiedJudgeResult): void {
  writeJson(path.join(outputDir, "scores", score.section, score.fixtureId, `panel--r${score.repetition}.json`), score);
}

function writeJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function parseCsv(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function positiveInt(value: string, flag: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`${flag} must be a positive integer`);
  return parsed;
}

function optionalPositiveInt(value: string | undefined, flag: string): number | null {
  return value === undefined ? null : positiveInt(value, flag);
}

function positiveNumber(value: string, flag: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${flag} must be a positive number`);
  return parsed;
}

function runOpeningInspection(input: {
  commitHash: string;
  outputDir: string;
  required: boolean;
}): OpeningInspectionReceipt {
  const receiptPath = path.join(input.outputDir, "opening-inspection.json");
  if (!input.required) {
    const receipt: OpeningInspectionReceipt = {
      required: false,
      status: "skipped",
      command: null,
      durationMs: null,
      completedAtIso: null,
    };
    writeJson(receiptPath, receipt);
    return receipt;
  }

  const startedAt = Date.now();
  const argv = ["tsx", "scripts/readiness/run-current-head-readiness.ts", "--skip-live"];
  const command = `npx ${argv.join(" ")}`;
  const result = spawnSync("npx", argv, {
    cwd: process.cwd(),
    env: { ...process.env, RESONANCE_EXPECTED_HEAD: input.commitHash },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 3 * 60 * 60_000,
  });
  const durationMs = Date.now() - startedAt;
  fs.writeFileSync(path.join(input.outputDir, "opening-inspection.stdout.log"), result.stdout ?? "");
  fs.writeFileSync(path.join(input.outputDir, "opening-inspection.stderr.log"), result.stderr ?? "");
  if (result.error || result.status !== 0) {
    writeJson(receiptPath, {
      required: true,
      status: "failed",
      command,
      durationMs,
      completedAtIso: new Date().toISOString(),
      exitCode: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
    });
    throw new Error(`Opening inspection failed before any order was submitted (exit=${String(result.status)}). See ${receiptPath}.`);
  }
  const receipt: OpeningInspectionReceipt = {
    required: true,
    status: "passed",
    command,
    durationMs,
    completedAtIso: new Date().toISOString(),
  };
  writeJson(receiptPath, receipt);
  return receipt;
}

function resolveHistoricalBaseline(explicitPath: string | null, currentOutputDir: string): string | null {
  if (explicitPath) return explicitPath;
  const candidates: string[] = [];
  const unifiedRoot = path.join("benchmarks", "unified");
  if (fs.existsSync(unifiedRoot)) {
    for (const entry of fs.readdirSync(unifiedRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(unifiedRoot, entry.name, "benchmark-report.json");
      if (path.resolve(candidate) !== path.resolve(currentOutputDir, "benchmark-report.json") && fs.existsSync(candidate)) {
        candidates.push(candidate);
      }
    }
  }
  candidates.sort((left, right) => fs.statSync(right).mtimeMs - fs.statSync(left).mtimeMs);
  return candidates[0] ?? null;
}

function gitSourceIdentity(head: string): UnifiedBenchmarkManifest["sourceIdentity"] {
  try {
    const tree = execSync("git rev-parse HEAD^{tree}", { encoding: "utf8" }).trim();
    const status = execSync("git status --porcelain", { encoding: "utf8" });
    const workingTreeDirty = status.trim().length > 0;
    const sourceFingerprint = createHash("sha256")
      .update(`head\0${head}\0tree\0${tree}\0`)
      .digest("hex");
    return { head, tree, sourceFingerprint, workingTreeDirty };
  } catch {
    return { head, tree: "unknown", sourceFingerprint: "unknown", workingTreeDirty: true };
  }
}

function gitSha(): string {
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function buildRunId(commitHash: string): string {
  return `unified-${timestampLabel()}-${commitHash.slice(0, 12)}`;
}

function timestampLabel(): string {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
