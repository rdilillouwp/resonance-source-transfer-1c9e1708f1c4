#!/usr/bin/env tsx
import { execSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BENCHMARK_ANTHROPIC_JUDGE_MODEL,
  BENCHMARK_JUDGE_MODEL,
  BENCHMARK_JUDGE_PANEL_IDENTITY,
  PART1B_CALIBRATION_HASH,
  PART1B_CALIBRATION_VERSION,
} from "./benchmark-config";
import { collectCompetitor, loadFrozenHistoricalAnswer } from "./competitors";
import {
  answerArtifactHash,
  atomicWriteJson,
  atomicWriteText,
  authorityHash,
  commitPreparedArtifact,
  createDurableCell,
  deterministicCellId,
  DurableBenchmarkStore,
  hashTrackedBenchmarkSources,
  inviteFingerprint,
  prepareJsonArtifact,
  preparedArtifactPath,
  resolveDurableRunRoot,
  sanitizeDurableError,
  scoreArtifactHash,
  sha256,
  stableJson,
  validateReusableAnswer,
  validateReusableScore,
  type DurableCellRecord,
  type DurableCompletionRecord,
  type DurableRunRecord,
} from "./durable-state";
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
  UNIFIED_BENCHMARK_DURABILITY_VERSION,
} from "./types";

const SUPPORTED_MODELS: ModelId[] = ["resonance", "gpt-5", "claude-sonnet-4-5", "gemini-2.5-flash"];

interface CliOptions {
  config: UnifiedBenchmarkConfig;
  outputDir: string;
  runRoot: string;
  resume: boolean;
  resumeActive: boolean;
  requestedRunId: string | null;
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
  if (cli.config.models.includes("resonance") && cli.inviteCodes.length === 0) {
    throw new Error("RESONANCE collection requires BENCHMARK_INVITE_CODES or --invite-codes");
  }
  const judgeAuthority = buildJudgeAuthority();
  const runRoot = resolveDurableRunRoot(cli.runRoot);
  const activeRunId = cli.resume || cli.resumeActive ? DurableBenchmarkStore.activeRunId(runRoot) : null;
  if (cli.resumeActive) cli.resume = activeRunId !== null;
  const runId = cli.requestedRunId ?? activeRunId ?? buildRunId(commitHash);
  if (cli.resume && !cli.requestedRunId && !activeRunId) {
    throw new Error("No durable active benchmark run exists to resume");
  }
  const trackedBenchmarkSourceHashes = hashTrackedBenchmarkSources();
  const currentAuthorityHash = authorityHash({
    commitHash,
    tree: sourceIdentity.tree,
    sourceFingerprint: sourceIdentity.sourceFingerprint,
    trackedBenchmarkSourceHashes,
    fixtureCatalogHash,
    methodologyIdentity,
    judgeAuthority,
    config: cli.config,
    logicalRunId: runId,
  });
  const store = new DurableBenchmarkStore(runRoot, runId);
  cli.outputDir = store.runDir;

  let activeFailureStage: BenchmarkFailureStage = "pre_order";
  let server: BenchmarkServer | null = null;
  let leaseAcquired = false;
  let ownershipLoss: Error | null = null;
  store.onOwnershipLost((error) => {
    ownershipLoss = error;
  });
  const assertCoordinatorOwnership = (): void => {
    if (ownershipLoss) throw ownershipLoss;
    store.assertLeaseOwned();
  };
  try {
    let manifest: UnifiedBenchmarkManifest;
    let historicalBaselinePath: string | null;
    if (cli.resume) {
      if (!store.exists()) throw new Error(`Durable benchmark run ${runId} does not exist`);
      const durableRun = store.loadRun();
      if (durableRun.authorityHash !== currentAuthorityHash) {
        throw new Error("Resume blocked: commit, tree, benchmark sources, fixtures, models, methodology, judges, or CLI configuration changed");
      }
      if (durableRun.completion?.status === "completed") {
        validateCompletedDurableRun(store, durableRun, currentAuthorityHash, commitHash);
        console.log(`Logical benchmark run ${runId} is already complete and validated; no orders were submitted.`);
        return;
      }
      manifest = durableRun.manifest;
      historicalBaselinePath = manifest.historicalBaselinePath;
      const leaseResult = await store.acquireLease();
      leaseAcquired = true;
      store.markResumeEvent({
        event: "resumed",
        atIso: new Date().toISOString(),
        previousOwnerId: null,
      });
      if (leaseResult === "reclaimed") {
        store.markResumeEvent({
          event: "lease_reclaimed",
          atIso: new Date().toISOString(),
          previousOwnerId: null,
        });
      }
      manifest = {
        ...manifest,
        durability: {
          version: UNIFIED_BENCHMARK_DURABILITY_VERSION,
          resumed: true,
          completionStatus: "in_progress",
        },
      };
      store.saveRun({ ...store.loadRun(), manifest });
    } else {
      if (store.exists()) throw new Error(`Durable benchmark run ${runId} already exists; use --resume`);
      await store.acquireLease();
      leaseAcquired = true;
      fs.mkdirSync(cli.outputDir, { recursive: true, mode: 0o700 });
      const openingInspection = runOpeningInspection({
        commitHash,
        outputDir: cli.outputDir,
        required: cli.config.models.includes("resonance") && !cli.config.skipReadiness,
      });
      historicalBaselinePath = resolveHistoricalBaseline(cli.baselinePath, cli.outputDir);
      manifest = {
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
        judgeAuthority,
        config: cli.config,
        runtimeContract: {
          resonanceEntryPoint: "/api/public/run",
          publicResponseEntryPoint: "/api/sessions/:id/public-response",
          sameRuntimePathForEveryResonanceOrder: true,
          specialCanaryPath: false,
          specialSmokePath: false,
          specialPilotPath: false,
        },
        trackedBenchmarkSourceHashes,
        authorityHash: currentAuthorityHash,
        durability: {
          version: UNIFIED_BENCHMARK_DURABILITY_VERSION,
          resumed: false,
          completionStatus: "in_progress",
        },
      };
      const nowIso = new Date().toISOString();
      const durableRun: DurableRunRecord = {
        schemaVersion: "1.0.0",
        runId,
        manifest,
        authorityHash: currentAuthorityHash,
        resumed: false,
        resumeEvents: [],
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
        completion: null,
      };
      store.initialize(durableRun);
    }

    writeJson(path.join(cli.outputDir, "manifest.json"), manifest);
    writeJson(path.join(cli.outputDir, "fixtures.json"), fixtures);
    prepareDurableCells({ store, runId, commitHash, fixtures, cli, resume: cli.resume });

    server = new BenchmarkServer({
      mode: cli.config.serverMode,
      baseUrl: cli.config.baseUrl,
      outputDir: cli.outputDir,
      expectedCommitHash: commitHash,
    });
    const hasIncompleteResonance = store.listCells().some(
      (cell) => cell.kind === "order" && cell.model === "resonance" && cell.state !== "completed" && cell.state !== "judged",
    );
    if (hasIncompleteResonance) {
      await server.start();
    }

    activeFailureStage = "kitchen";
    const answers = await collectAll({
      runId,
      commitHash,
      fixtures,
      cli,
      server,
      store,
      assertCoordinatorOwnership,
    });

    const scores: UnifiedJudgeResult[] = [];
    let judgeFailureCount = 0;
    if (!cli.config.skipJudges) {
      activeFailureStage = "judging";
      const answerGroups = groupAnswersByFixtureRepetition(answers);
      const jobs = [...answerGroups.values()].map((group) => async () => {
        assertCoordinatorOwnership();
        const fixture = fixtures.find((candidate) => candidate.id === group.fixtureId);
        if (!fixture) throw new Error(`Missing fixture ${group.fixtureId}`);
        const cellId = deterministicCellId({
          kind: "judge",
          fixtureId: fixture.id,
          model: "judge_panel",
          repetition: group.repetition,
        });
        const cell = store.readCell(cellId);
        if (!cell) throw new Error(`Missing durable judge cell ${cellId}`);
        try {
          const reused = loadReusableScore(store, cell, cli.outputDir);
          if (reused) {
            scores.push(reused);
            return;
          }
          store.saveCell({ ...cell, state: "judging", error: null });
          const result = await judgePanel({
            runId,
            fixture,
            repetition: group.repetition,
            answers: group.answers,
            selectedModels: cli.config.models,
          });
          scores.push(result);
          persistScoreArtifact(store, cellId, cli.outputDir, result);
          if (result.authorityStatus !== "authoritative") judgeFailureCount += 1;
        } catch (error) {
          judgeFailureCount += 1;
          const current = store.readCell(cellId);
          if (current) store.saveCell({
            ...current,
            state: current.scoreHash ? current.state : "judging",
            error: sanitizeDurableError(error),
          });
          writeJson(path.join(cli.outputDir, "judge-errors", `${group.fixtureId}--r${group.repetition}.json`), {
            runId,
            fixtureId: group.fixtureId,
            repetition: group.repetition,
            failureStage: "judging",
            error: sanitizeDurableError(error),
            at: new Date().toISOString(),
          });
        }
      });
      await runJobs(jobs, Math.min(2, cli.config.concurrency), null);
    }

    activeFailureStage = "reporting";
    assertCoordinatorOwnership();
    const completion = buildDurableCompletion({
      store,
      manifest,
      answers,
      scores,
      skipJudges: cli.config.skipJudges,
    });
    manifest = {
      ...manifest,
      durability: {
        version: UNIFIED_BENCHMARK_DURABILITY_VERSION,
        resumed: store.loadRun().resumed,
        completionStatus: "completed",
      },
    };
    completion.manifestHash = sha256(stableJson(manifest));
    completion.completionHash = completionRecordHash(completion);
    store.saveRun({ ...store.loadRun(), manifest });
    writeJson(path.join(cli.outputDir, "manifest.json"), manifest);
    const report = buildUnifiedReport({
      manifest,
      fixtures,
      answers,
      scores,
      judgeFailureCount,
      baselinePath: historicalBaselinePath,
      durability: completion,
    });
    writeUnifiedReport(cli.outputDir, report);
    assertCoordinatorOwnership();
    store.setCompletion(completion);

    const preOrderFailures = answers.filter((answer) => answer.failureStage === "pre_order").length;
    console.log("\nUnified benchmark finished.");
    console.log(`Run: ${runId}`);
    console.log(`Orders: ${answers.length}`);
    console.log(`Judged panels: ${scores.length}`);
    console.log(`Pre-order failures: ${preOrderFailures}`);
    console.log(`Report: ${path.resolve(cli.outputDir, "BENCHMARK-REPORT.md")}`);

    if (preOrderFailures > 0 || judgeFailureCount > 0) process.exitCode = 1;
  } catch (error) {
    if (cli.outputDir) writeJson(path.join(cli.outputDir, "benchmark-failure.json"), {
      schemaVersion: UNIFIED_BENCHMARK_SCHEMA_VERSION,
      runId,
      failureStage: activeFailureStage,
      error: sanitizeDurableError(error, [...cli.inviteCodes, cli.bypassToken]),
      at: new Date().toISOString(),
    });
    throw error;
  } finally {
    await server?.stop();
    if (leaseAcquired) store.releaseLease();
  }
}

function buildJudgeAuthority(): UnifiedBenchmarkManifest["judgeAuthority"] {
  return {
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
  };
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
  store: DurableBenchmarkStore;
  assertCoordinatorOwnership: () => void;
}): Promise<UnifiedCollectedAnswer[]> {
  const answers: UnifiedCollectedAnswer[] = [];
  const jobs: Array<() => Promise<void>> = [];
  const knownSessionIds = new Set(
    input.store.listCells()
      .map((cell) => cell.sessionId)
      .filter((sessionId): sessionId is number => sessionId !== null),
  );

  for (const fixture of input.fixtures) {
    for (const model of input.cli.config.models) {
      const frozenHistorical =
        fixture.section === "historical" &&
        model !== "resonance" &&
        input.cli.config.historicalCompetitors === "frozen";
      const repetitions = frozenHistorical ? 1 : input.cli.config.repetitions;
      for (let repetition = 1; repetition <= repetitions; repetition++) {
        jobs.push(async () => {
          input.assertCoordinatorOwnership();
          const cellId = deterministicCellId({ fixtureId: fixture.id, model, repetition });
          let cell = input.store.readCell(cellId);
          if (!cell) throw new Error(`Missing durable order cell ${cellId}`);
          const reused = loadReusableAnswer(input.store, cell, input.cli.outputDir);
          if (reused) {
            answers.push(reused);
            return;
          }
          let answer: UnifiedCollectedAnswer;
          if (model === "resonance") {
            const inviteCode = input.cli.inviteCodes.find(
              (candidate) => inviteFingerprint(candidate) === cell!.inviteFingerprint,
            );
            if (!inviteCode) {
              throw new Error(`Resume blocked: no supplied invite matches durable cell ${cell.cellId}`);
            }
            const runtimeClient = new ResonanceRuntimeClient({
              baseUrl: input.cli.config.baseUrl,
              bypassToken: input.cli.bypassToken,
              maxSessionMs: input.cli.config.maxSessionMs,
              serverSignal: input.server.signal,
              durableCell: cell,
              knownSessionIds,
              assertCoordinatorOwnership: input.assertCoordinatorOwnership,
              authorizationKeyContext:
                process.env.BENCHMARK_AUTH_KEK ??
                process.env.SESSION_SECRET ??
                "",
              onCellCheckpoint: (patch) => {
                input.assertCoordinatorOwnership();
                const current = input.store.readCell(cellId);
                if (!current) throw new Error(`Durable cell ${cellId} disappeared`);
                const updated = { ...current, ...patch };
                input.store.saveCell(updated);
                cell = updated;
                if (updated.sessionId !== null) knownSessionIds.add(updated.sessionId);
              },
            });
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
          persistAnswerArtifact(input.store, cellId, input.cli.outputDir, answer);
          answers.push(answer);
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
  return answers.sort(compareAnswers);
}

function prepareDurableCells(input: {
  store: DurableBenchmarkStore;
  runId: string;
  commitHash: string;
  fixtures: UnifiedBenchmarkFixture[];
  cli: CliOptions;
  resume: boolean;
}): void {
  const expected: DurableCellRecord[] = [];
  let resonanceIndex = 0;
  for (const fixture of input.fixtures) {
    for (const model of input.cli.config.models) {
      const frozenHistorical = fixture.section === "historical" &&
        model !== "resonance" &&
        input.cli.config.historicalCompetitors === "frozen";
      const repetitions = frozenHistorical ? 1 : input.cli.config.repetitions;
      for (let repetition = 1; repetition <= repetitions; repetition += 1) {
        const inviteCode = model === "resonance"
          ? input.cli.inviteCodes[resonanceIndex++ % input.cli.inviteCodes.length]
          : undefined;
        expected.push(createDurableCell({
          runId: input.runId,
          fixture,
          model,
          repetition,
          commitHash: input.commitHash,
          inviteCode,
        }));
      }
    }
  }
  if (!input.cli.config.skipJudges) {
    const groups = new Map<string, { fixture: UnifiedBenchmarkFixture; repetition: number }>();
    for (const cell of expected) {
      groups.set(`${cell.fixtureId}:${cell.repetition}`, {
        fixture: input.fixtures.find((fixture) => fixture.id === cell.fixtureId)!,
        repetition: cell.repetition,
      });
    }
    for (const group of groups.values()) {
      expected.push(createDurableCell({
        runId: input.runId,
        fixture: group.fixture,
        model: "judge_panel",
        repetition: group.repetition,
        commitHash: input.commitHash,
        kind: "judge",
      }));
    }
  }

  const existing = input.store.listCells();
  if (input.resume && existing.length !== expected.length) {
    throw new Error(`Resume blocked: durable cell catalog count changed (${existing.length} stored, ${expected.length} expected)`);
  }
  for (const expectedCell of expected) {
    const stored = input.store.readCell(expectedCell.cellId);
    if (!stored) {
      if (input.resume) throw new Error(`Resume blocked: durable cell ${expectedCell.cellId} is missing`);
      input.store.saveCell(expectedCell);
      continue;
    }
    const immutableStored = immutableCellIdentity(stored);
    const immutableExpected = immutableCellIdentity(expectedCell);
    if (stableJson(immutableStored) !== stableJson(immutableExpected)) {
      throw new Error(`Resume blocked: durable cell identity mismatch for ${stored.cellId}`);
    }
  }
}

function immutableCellIdentity(cell: DurableCellRecord): unknown {
  return {
    schemaVersion: cell.schemaVersion,
    runId: cell.runId,
    cellId: cell.cellId,
    kind: cell.kind,
    fixtureId: cell.fixtureId,
    section: cell.section,
    category: cell.category,
    model: cell.model,
    repetition: cell.repetition,
    promptHash: cell.promptHash,
    commitHash: cell.commitHash,
    orderKey: cell.orderKey,
    inviteFingerprint: cell.inviteFingerprint,
  };
}

function loadReusableAnswer(
  store: DurableBenchmarkStore,
  cell: DurableCellRecord,
  outputDir: string,
): UnifiedCollectedAnswer | null {
  const defaultPath = answerRelativePath(cell.section, cell.fixtureId, cell.model as ModelId, cell.repetition);
  const relativePath = cell.answerPath ?? defaultPath;
  const filePath = path.join(outputDir, relativePath);
  const preparedPath = preparedArtifactPath(filePath);
  if (cell.state === "artifact_prepared" && !fs.existsSync(filePath)) {
    if (!fs.existsSync(preparedPath) || !cell.answerHash) {
      throw new Error(`Resume blocked: prepared answer artifact is incomplete for ${cell.cellId}`);
    }
    const preparedAnswer = JSON.parse(fs.readFileSync(preparedPath, "utf8")) as UnifiedCollectedAnswer;
    if (answerArtifactHash(preparedAnswer) !== cell.answerHash ||
      !validateReusableAnswer(preparedAnswer, cell, store.runId, cell.commitHash)) {
      throw new Error(`Resume blocked: prepared answer artifact is corrupt for ${cell.cellId}`);
    }
    commitPreparedArtifact(filePath);
  }
  if (!fs.existsSync(filePath)) {
    if (cell.answerHash || cell.state === "completed" || cell.state === "judged") {
      throw new Error(`Resume blocked: completed answer artifact is missing for ${cell.cellId}`);
    }
    return null;
  }
  const answer = JSON.parse(fs.readFileSync(filePath, "utf8")) as UnifiedCollectedAnswer;
  const actualHash = answerArtifactHash(answer);
  if (!cell.answerHash ||
    !validateReusableAnswer(answer, cell, store.runId, cell.commitHash) ||
    cell.answerHash !== actualHash) {
    throw new Error(`Resume blocked: answer artifact identity or hash mismatch for ${cell.cellId}`);
  }
  if (cell.state !== "completed") {
    store.saveCell({
      ...cell,
      state: "completed",
      answerPath: relativePath,
      answerHash: actualHash,
      error: null,
    });
  }
  return answer;
}

function loadReusableScore(
  store: DurableBenchmarkStore,
  cell: DurableCellRecord,
  outputDir: string,
): UnifiedJudgeResult | null {
  const defaultPath = scoreRelativePath(cell.section, cell.fixtureId, cell.repetition);
  const relativePath = cell.scorePath ?? defaultPath;
  const filePath = path.join(outputDir, relativePath);
  const preparedPath = preparedArtifactPath(filePath);
  if (cell.state === "artifact_prepared" && !fs.existsSync(filePath)) {
    if (!fs.existsSync(preparedPath) || !cell.scoreHash) {
      throw new Error(`Resume blocked: prepared judge artifact is incomplete for ${cell.cellId}`);
    }
    const preparedScore = JSON.parse(fs.readFileSync(preparedPath, "utf8")) as UnifiedJudgeResult;
    if (scoreArtifactHash(preparedScore) !== cell.scoreHash ||
      !validateReusableScore(preparedScore, cell, store.runId)) {
      throw new Error(`Resume blocked: prepared judge artifact is corrupt for ${cell.cellId}`);
    }
    commitPreparedArtifact(filePath);
  }
  if (!fs.existsSync(filePath)) {
    if (cell.scoreHash || cell.state === "judged") {
      throw new Error(`Resume blocked: completed judge artifact is missing for ${cell.cellId}`);
    }
    return null;
  }
  const score = JSON.parse(fs.readFileSync(filePath, "utf8")) as UnifiedJudgeResult;
  const actualHash = scoreArtifactHash(score);
  if (!cell.scoreHash ||
    !validateReusableScore(score, cell, store.runId) ||
    cell.scoreHash !== actualHash) {
    throw new Error(`Resume blocked: judge artifact identity or hash mismatch for ${cell.cellId}`);
  }
  if (cell.state !== "judged") {
    store.saveCell({
      ...cell,
      state: "judged",
      scorePath: relativePath,
      scoreHash: actualHash,
      error: null,
    });
  }
  return score;
}

function buildDurableCompletion(input: {
  store: DurableBenchmarkStore;
  manifest: UnifiedBenchmarkManifest;
  answers: UnifiedCollectedAnswer[];
  scores: UnifiedJudgeResult[];
  skipJudges: boolean;
}): DurableCompletionRecord {
  const cells = input.store.listCells();
  const orderCells = cells.filter((cell) => cell.kind === "order");
  const judgeCells = cells.filter((cell) => cell.kind === "judge");
  if (orderCells.length !== input.answers.length ||
    orderCells.some((cell) => cell.state !== "completed" || !cell.answerHash)) {
    throw new Error("Durable run cannot complete until every order cell has a hash-validated answer");
  }
  if (!input.skipJudges && (
    judgeCells.length !== input.scores.length ||
    judgeCells.some((cell) => cell.state !== "judged" || !cell.scoreHash)
  )) {
    throw new Error("Durable run cannot complete until every judge cell has a hash-validated receipt");
  }
  const artifacts = cells.map((cell) => ({
    cellId: cell.cellId,
    kind: cell.kind,
    artifactHash: cell.kind === "order" ? cell.answerHash! : cell.scoreHash!,
  })).sort((left, right) => left.cellId.localeCompare(right.cellId));
  const completion: DurableCompletionRecord = {
    schemaVersion: "1.0.0",
    runId: input.store.runId,
    status: "completed",
    ownershipState: "completion_sealed",
    resumed: input.store.loadRun().resumed,
    authorityHash: input.store.loadRun().authorityHash,
    manifestHash: sha256(stableJson(input.manifest)),
    cellCount: cells.length,
    completedCellCount: orderCells.length,
    judgedPanelCount: judgeCells.length,
    artifacts,
    completionHash: "",
    completedAtIso: new Date().toISOString(),
  };
  completion.completionHash = completionRecordHash(completion);
  return completion;
}

function completionRecordHash(completion: DurableCompletionRecord): string {
  const { completionHash: _excluded, ...canonical } = completion;
  return sha256(stableJson(canonical));
}

function safeArtifactPath(runDir: string, relativePath: string): string {
  const root = path.resolve(runDir);
  const candidate = path.resolve(root, relativePath);
  if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) {
    throw new Error("Durable artifact path escapes the logical run directory");
  }
  return candidate;
}

export function validateCompletedDurableRun(
  store: DurableBenchmarkStore,
  run: DurableRunRecord,
  expectedAuthorityHash: string,
  expectedCommitHash: string,
): void {
  const completion = run.completion;
  if (!completion ||
    completion.status !== "completed" ||
    completion.ownershipState !== "completion_sealed" ||
    completion.runId !== store.runId ||
    completion.authorityHash !== expectedAuthorityHash ||
    run.authorityHash !== expectedAuthorityHash) {
    throw new Error("Completed durable run has invalid identity, authority, or ownership state");
  }
  if (completion.manifestHash !== sha256(stableJson(run.manifest)) ||
    completion.completionHash !== completionRecordHash(completion)) {
    throw new Error("Completed durable run has an invalid manifest or completion hash");
  }

  const cells = store.listCells();
  const artifactReceipts = new Map(completion.artifacts.map((artifact) => [artifact.cellId, artifact]));
  if (artifactReceipts.size !== completion.artifacts.length ||
    cells.length !== completion.cellCount ||
    cells.length !== completion.artifacts.length) {
    throw new Error("Completed durable run has inconsistent cell or artifact counts");
  }

  let completedOrders = 0;
  let judgedPanels = 0;
  for (const cell of cells) {
    const receipt = artifactReceipts.get(cell.cellId);
    const relativePath = cell.kind === "order" ? cell.answerPath : cell.scorePath;
    const storedHash = cell.kind === "order" ? cell.answerHash : cell.scoreHash;
    if (!receipt ||
      receipt.kind !== cell.kind ||
      !relativePath ||
      !storedHash ||
      receipt.artifactHash !== storedHash) {
      throw new Error(`Completed durable artifact metadata is invalid for ${cell.cellId}`);
    }
    const artifactPath = safeArtifactPath(store.runDir, relativePath);
    if (!fs.existsSync(artifactPath)) {
      throw new Error(`Completed durable artifact is missing for ${cell.cellId}`);
    }
    if (cell.kind === "order") {
      const answer = JSON.parse(fs.readFileSync(artifactPath, "utf8")) as UnifiedCollectedAnswer;
      if (cell.state !== "completed" ||
        !validateReusableAnswer(answer, cell, store.runId, expectedCommitHash) ||
        answerArtifactHash(answer) !== storedHash) {
        throw new Error(`Completed durable answer is corrupt or mismatched for ${cell.cellId}`);
      }
      completedOrders += 1;
    } else {
      const score = JSON.parse(fs.readFileSync(artifactPath, "utf8")) as UnifiedJudgeResult;
      if (cell.state !== "judged" ||
        !validateReusableScore(score, cell, store.runId) ||
        scoreArtifactHash(score) !== storedHash) {
        throw new Error(`Completed durable judge receipt is corrupt or mismatched for ${cell.cellId}`);
      }
      judgedPanels += 1;
    }
  }
  if (completedOrders !== completion.completedCellCount ||
    judgedPanels !== completion.judgedPanelCount) {
    throw new Error("Completed durable run has inconsistent completion counts");
  }
}

function compareAnswers(left: UnifiedCollectedAnswer, right: UnifiedCollectedAnswer): number {
  return left.section.localeCompare(right.section) ||
    left.fixtureId.localeCompare(right.fixtureId) ||
    left.model.localeCompare(right.model) ||
    left.repetition - right.repetition;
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
    outputDir: "",
    runRoot: get("--run-root") ?? get("--output") ?? path.join("benchmarks", "unified", "runs"),
    resume: args.includes("--resume"),
    resumeActive: args.includes("--resume-active"),
    requestedRunId: get("--run-id") ?? null,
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
    "--judge-a", "--judge-b", "--run-root", "--run-id",
  ]);
  const booleanFlags = new Set(["--help", "-h", "--skip-judges", "--skip-readiness", "--resume", "--resume-active"]);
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
    `  --run-root benchmarks/unified/runs\n` +
    `  --resume\n` +
    `  --resume-active  Resume the active run, or start a new run when none exists\n` +
    `  --run-id unified-<timestamp>-<commit>\n`);
}

function answerRelativePath(
  section: BenchmarkSectionId,
  fixtureId: string,
  model: ModelId,
  repetition: number,
): string {
  return path.join("answers", section, fixtureId, `${model}--r${repetition}.json`);
}

function scoreRelativePath(section: BenchmarkSectionId, fixtureId: string, repetition: number): string {
  return path.join("scores", section, fixtureId, `panel--r${repetition}.json`);
}

function persistAnswerArtifact(
  store: DurableBenchmarkStore,
  cellId: string,
  outputDir: string,
  answer: UnifiedCollectedAnswer,
): void {
  const relativePath = answerRelativePath(answer.section, answer.fixtureId, answer.model, answer.repetition);
  const finalPath = path.join(outputDir, relativePath);
  const hash = answerArtifactHash(answer);
  prepareJsonArtifact(finalPath, answer);
  store.assertLeaseOwned();
  const current = store.readCell(cellId);
  if (!current) throw new Error(`Durable cell ${cellId} disappeared before answer receipt checkpoint`);
  store.saveCell({
    ...current,
    state: "artifact_prepared",
    answerPath: relativePath,
    answerHash: hash,
    error: null,
  });
  commitPreparedArtifact(finalPath);
  store.assertLeaseOwned();
  store.saveCell({ ...store.readCell(cellId)!, state: "completed" });
}

function persistScoreArtifact(
  store: DurableBenchmarkStore,
  cellId: string,
  outputDir: string,
  score: UnifiedJudgeResult,
): void {
  const relativePath = scoreRelativePath(score.section, score.fixtureId, score.repetition);
  const finalPath = path.join(outputDir, relativePath);
  const hash = scoreArtifactHash(score);
  prepareJsonArtifact(finalPath, score);
  store.assertLeaseOwned();
  const current = store.readCell(cellId);
  if (!current) throw new Error(`Durable cell ${cellId} disappeared before judge receipt checkpoint`);
  store.saveCell({
    ...current,
    state: "artifact_prepared",
    scorePath: relativePath,
    scoreHash: hash,
    error: null,
  });
  commitPreparedArtifact(finalPath);
  store.assertLeaseOwned();
  store.saveCell({ ...store.readCell(cellId)!, state: "judged" });
}

function writeJson(filePath: string, value: unknown): void {
  atomicWriteJson(filePath, value);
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
  atomicWriteText(path.join(input.outputDir, "opening-inspection.stdout.log"), result.stdout ?? "");
  atomicWriteText(path.join(input.outputDir, "opening-inspection.stderr.log"), result.stderr ?? "");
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exit(1);
  });
}
