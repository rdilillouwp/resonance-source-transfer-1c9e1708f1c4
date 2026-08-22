#!/usr/bin/env tsx
/**
 * Generates a naturalistic-v1 report. This report is intentionally not
 * comparable with control-v1 releases, receipts, gates, or historical scores.
 *
 * Usage:
 *   npx tsx scripts/benchmarks/naturalistic-v1/report.ts \
 *     --scores benchmarks/naturalistic-v1/runs/<run-id>/scores \
 *     --output benchmarks/naturalistic-v1/runs/<run-id>/report
 */

import * as fs from "fs";
import * as path from "path";
import { contractHash, getNaturalisticFixture } from "./contracts";
import { validateNaturalisticJudgeResult } from "./scorer";
import {
  NATURALISTIC_FIXTURES_VERSION,
  NATURALISTIC_MODEL_IDS,
  NATURALISTIC_SCORING_PROTOCOL_VERSION,
  NATURALISTIC_TRACKS,
  NATURALISTIC_TRACK_LABELS,
  type NaturalisticCollectionManifest,
  type NaturalisticModelId,
  type NaturalisticReportCoverage,
  type NaturalisticReportScope,
  type NaturalisticScoreArtifact,
  type NaturalisticTrack,
} from "./types";
import { NATURALISTIC_FIXTURES } from "./fixtures";
import { validateNaturalisticCollectionManifest } from "./scorer";

export interface NaturalisticReport {
  schemaVersion: "1.0.0";
  fixtureVersion: typeof NATURALISTIC_FIXTURES_VERSION;
  generatedAtIso: string;
  comparability: "non_comparable_with_control_v1";
  notice: string;
  coverage: NaturalisticReportCoverage;
  totals: {
    scoreArtifacts: number;
    scoredArtifacts: number;
    unscoredArtifacts: number;
    models: number;
  };
  byModel: Array<{
    model: NaturalisticModelId;
    scored: number;
    unscored: number;
    averageScore: number | null;
    coverage: number;
  }>;
  byTrack: Array<{
    track: NaturalisticTrack;
    label: string;
    fixtures: number;
    byModel: Array<{
      model: NaturalisticModelId;
      scored: number;
      unscored: number;
      averageScore: number | null;
      coverage: number;
    }>;
  }>;
  byFixture: Array<{
    fixtureId: string;
    title: string;
    track: NaturalisticTrack;
    byModel: Array<{
      model: NaturalisticModelId;
      status: NaturalisticScoreArtifact["status"];
      score: number | null;
      reason: string | null;
    }>;
  }>;
  unscored: Array<{
    fixtureId: string;
    model: NaturalisticModelId;
    status: NaturalisticScoreArtifact["status"];
    reason: string | null;
  }>;
}

export interface ReportArgs {
  scoresDirectory: string;
  outputDirectory: string;
}

export function parseReportArgs(argv: string[]): ReportArgs {
  const read = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const scoresDirectory = read("--scores");
  const outputDirectory = read("--output");
  if (!scoresDirectory || !outputDirectory) throw new Error("--scores and --output are both required");
  return { scoresDirectory, outputDirectory };
}

function assertNaturalisticDirectory(directory: string, label: string): void {
  const normalized = directory.replaceAll("\\", "/");
  if (!normalized.includes("naturalistic-v1/") || normalized.includes("control-v1") || normalized.includes("/control")) {
    throw new Error(`${label} must be an isolated naturalistic-v1 path; control-v1 paths are forbidden`);
  }
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100) / 100;
}

export function validateNaturalisticScoreArtifacts(scores: readonly NaturalisticScoreArtifact[]): string[] {
  const errors: string[] = [];
  const cells = new Set<string>();
  const validModels = new Set<string>(NATURALISTIC_MODEL_IDS);
  const validStatuses = new Set<NaturalisticScoreArtifact["status"]>([
    "scored",
    "unscored",
    "judge_error",
    "invalid_provenance",
  ]);
  for (const score of scores) {
    if (!score || typeof score !== "object") {
      errors.push("score artifact must be a JSON object");
      continue;
    }
    if (!validModels.has(score.model)) errors.push(`${String(score.model)} references a non-naturalistic model`);
    if (!validStatuses.has(score.status)) errors.push(`${String(score.model)}:${String(score.fixtureId)} has an invalid score status`);
    const cell = `${score.model}:${score.fixtureId}`;
    if (cells.has(cell)) errors.push(`duplicate model/fixture score cell: ${cell}`);
    cells.add(cell);
    if (score.schemaVersion !== NATURALISTIC_SCORING_PROTOCOL_VERSION) {
      errors.push(`${cell} has the wrong scoring protocol version`);
    }
    if (score.fixtureVersion !== NATURALISTIC_FIXTURES_VERSION) {
      errors.push(`${cell} has the wrong fixture version`);
      continue;
    }
    try {
      const fixture = getNaturalisticFixture(score.fixtureId);
      if (fixture.track !== score.track) errors.push(`${cell} track does not match fixture`);
      if (score.contractHash !== contractHash(fixture.contract)) errors.push(`${cell} contract hash does not match fixture`);
    } catch (error) {
      errors.push(`${cell} references an unknown fixture: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (score.status === "scored") {
      if (!Number.isFinite(score.score) || score.score < 0 || score.score > 100) {
        errors.push(`${cell} has an invalid numeric score`);
      }
      if (!score.judgeResult || !score.judgeModel || !score.outputHash) {
        errors.push(`${cell} is marked scored but lacks judge/provenance data`);
      }
      if (score.outputHash && !/^[a-f0-9]{64}$/.test(score.outputHash)) {
        errors.push(`${cell} has an invalid output hash`);
      }
      if (score.judgeResult) {
        try {
          const fixture = getNaturalisticFixture(score.fixtureId);
          errors.push(...validateNaturalisticJudgeResult(fixture, score.judgeResult).map((error) => `${cell}: ${error}`));
        } catch {
          // The fixture-reference error is reported by the validation above.
        }
      }
    } else if (score.score !== 0) {
      errors.push(`${cell} must have score 0 when it is not scored`);
    }
  }
  return errors;
}

function buildScope(
  fixtureIds: readonly string[],
  models: readonly NaturalisticModelId[],
): NaturalisticReportScope {
  return {
    fixtureIds: [...fixtureIds].sort(),
    models: [...models].sort(),
  };
}

function isFullNaturalisticScope(scope: NaturalisticReportScope): boolean {
  const allFixtureIds = NATURALISTIC_FIXTURES.map((fixture) => fixture.id).sort();
  return (
    scope.fixtureIds.length === allFixtureIds.length
    && scope.fixtureIds.every((fixtureId, index) => fixtureId === allFixtureIds[index])
    && scope.models.length === NATURALISTIC_MODEL_IDS.length
    && scope.models.every((model, index) => model === [...NATURALISTIC_MODEL_IDS].sort()[index])
  );
}

function cellKey(model: NaturalisticModelId, fixtureId: string): string {
  return `${model}:${fixtureId}`;
}

function assessNaturalisticReportCoverage(
  scores: readonly NaturalisticScoreArtifact[],
  collectionManifest: NaturalisticCollectionManifest | null,
): NaturalisticReportCoverage {
  const observedScope = buildScope(
    [...new Set(scores.map((score) => score.fixtureId))],
    [...new Set(scores.map((score) => score.model))] as NaturalisticModelId[],
  );
  if (!collectionManifest) {
    return {
      status: "unverified",
      selectedScope: observedScope,
      expectedCells: null,
      observedCells: scores.length,
    };
  }

  const validation = validateNaturalisticCollectionManifest(collectionManifest);
  if (!validation.valid || !validation.manifest) {
    throw new Error(`Cannot report invalid naturalistic collection manifest:\n- ${validation.errors.join("\n- ")}`);
  }
  const scope = buildScope(collectionManifest.fixtureIds, collectionManifest.models);
  const expected = new Set<string>();
  for (const fixtureId of scope.fixtureIds) {
    for (const model of scope.models) expected.add(cellKey(model, fixtureId));
  }
  const manifestCells = new Map(
    collectionManifest.cells.map((cell) => [cellKey(cell.model, cell.fixtureId), cell]),
  );
  const scoreCells = new Set(scores.map((score) => cellKey(score.model, score.fixtureId)));
  const missingCells = [...expected].filter((key) => !scoreCells.has(key)).sort();
  const unexpectedCells = [...scoreCells].filter((key) => !expected.has(key)).sort();
  const unrecordedCells = [...scoreCells].filter((key) => !manifestCells.has(key)).sort();
  const hashMismatches = scores
    .filter((score) => {
      const manifestCell = manifestCells.get(cellKey(score.model, score.fixtureId));
      return manifestCell
        && (manifestCell.outputHash ?? "") !== score.outputHash;
    })
    .map((score) => cellKey(score.model, score.fixtureId))
    .sort();
  if (missingCells.length > 0 || unexpectedCells.length > 0 || unrecordedCells.length > 0 || hashMismatches.length > 0) {
    const errors: string[] = [];
    if (missingCells.length > 0) errors.push(`missing required score cells: ${missingCells.join(", ")}`);
    if (unexpectedCells.length > 0) errors.push(`score cells outside selected scope: ${unexpectedCells.join(", ")}`);
    if (unrecordedCells.length > 0) errors.push(`score cells absent from collection manifest: ${unrecordedCells.join(", ")}`);
    if (hashMismatches.length > 0) errors.push(`score output hashes do not match collection manifest: ${hashMismatches.join(", ")}`);
    throw new Error(`Cannot report incomplete naturalistic collection:\n- ${errors.join("\n- ")}`);
  }
  return {
    status: isFullNaturalisticScope(scope) ? "complete" : "partial_scope",
    selectedScope: scope,
    expectedCells: expected.size,
    observedCells: scores.length,
  };
}

function summarizeScores(scores: readonly NaturalisticScoreArtifact[], model: NaturalisticModelId) {
  const forModel = scores.filter((score) => score.model === model);
  const scored = forModel.filter((score) => score.status === "scored");
  return {
    model,
    scored: scored.length,
    unscored: forModel.length - scored.length,
    averageScore: mean(scored.map((score) => score.score)),
    coverage: forModel.length === 0 ? 0 : Math.round((scored.length / forModel.length) * 10_000) / 10_000,
  };
}

export function buildNaturalisticReport(
  scores: readonly NaturalisticScoreArtifact[],
  collectionManifest: NaturalisticCollectionManifest | null = null,
): NaturalisticReport {
  const errors = validateNaturalisticScoreArtifacts(scores);
  if (errors.length > 0) throw new Error(`Cannot report invalid naturalistic scores:\n- ${errors.join("\n- ")}`);
  const coverage = assessNaturalisticReportCoverage(scores, collectionManifest);
  const models = [...new Set(scores.map((score) => score.model))].sort() as NaturalisticModelId[];
  const scored = scores.filter((score) => score.status === "scored");
  return {
    schemaVersion: "1.0.0",
    fixtureVersion: NATURALISTIC_FIXTURES_VERSION,
    generatedAtIso: new Date().toISOString(),
    comparability: "non_comparable_with_control_v1",
    notice: "naturalistic-v1 measures real-world reasoning. It is separately versioned and must never be used as control-v1 release validation or mixed with historical control-v1 scores.",
    coverage,
    totals: {
      scoreArtifacts: scores.length,
      scoredArtifacts: scored.length,
      unscoredArtifacts: scores.length - scored.length,
      models: models.length,
    },
    byModel: models.map((model) => summarizeScores(scores, model)),
    byTrack: NATURALISTIC_TRACKS.map((track) => {
      const trackScores = scores.filter((score) => score.track === track);
      return {
        track,
        label: NATURALISTIC_TRACK_LABELS[track],
        fixtures: 5,
        byModel: models.map((model) => summarizeScores(trackScores, model)),
      };
    }),
    byFixture: [...new Set(scores.map((score) => score.fixtureId))]
      .sort()
      .map((fixtureId) => {
        const fixture = getNaturalisticFixture(fixtureId);
        return {
          fixtureId,
          title: fixture.title,
          track: fixture.track,
          byModel: scores
            .filter((score) => score.fixtureId === fixtureId)
            .sort((left, right) => left.model.localeCompare(right.model))
            .map((score) => ({
              model: score.model,
              status: score.status,
              score: score.status === "scored" ? score.score : null,
              reason: score.scoringError ?? null,
            })),
        };
      }),
    unscored: scores
      .filter((score) => score.status !== "scored")
      .map((score) => ({
        fixtureId: score.fixtureId,
        model: score.model,
        status: score.status,
        reason: score.scoringError ?? null,
      })),
  };
}

export function formatNaturalisticReport(report: NaturalisticReport): string {
  const coverageLabel = report.coverage.status === "complete"
    ? "Complete validated full-run scope"
    : report.coverage.status === "partial_scope"
      ? "Partial validated selected scope"
      : "Partial unverified scope (collection manifest unavailable)";
  const lines = [
    "# RESONANCE Naturalistic Benchmark — 25 Core Fixtures",
    "",
    `Generated: ${report.generatedAtIso}`,
    "",
    "> **Non-comparability notice:** This is naturalistic-v1, a separately versioned real-world reasoning benchmark. It must not be mixed with control-v1, used as control release validation, or compared directly with historical control-v1 results.",
    "",
    `Scored artifacts: ${report.totals.scoredArtifacts}/${report.totals.scoreArtifacts}`,
    "",
    `> **Coverage:** ${coverageLabel}. Fixtures: ${report.coverage.selectedScope.fixtureIds.join(", ")}. Models: ${report.coverage.selectedScope.models.join(", ")}. Observed cells: ${report.coverage.observedCells}${report.coverage.expectedCells === null ? "" : `/${report.coverage.expectedCells}`}.`,
    "",
    "## Overall by model",
    "",
    "| Model | Scored | Unscored | Coverage | Average score |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...report.byModel.map((row) => `| ${row.model} | ${row.scored} | ${row.unscored} | ${(row.coverage * 100).toFixed(1)}% | ${row.averageScore ?? "—"} |`),
    "",
    "## By track",
    "",
  ];
  for (const track of report.byTrack) {
    lines.push(`### ${track.label}`, "", "| Model | Scored | Unscored | Coverage | Average score |", "| --- | ---: | ---: | ---: | ---: |");
    lines.push(...track.byModel.map((row) => `| ${row.model} | ${row.scored} | ${row.unscored} | ${(row.coverage * 100).toFixed(1)}% | ${row.averageScore ?? "—"} |`), "");
  }
  lines.push("## By fixture", "", "| Fixture | Track | Model | Status | Score |", "| --- | --- | --- | --- | ---: |");
  for (const fixture of report.byFixture) {
    for (const score of fixture.byModel) {
      lines.push(`| ${fixture.fixtureId} — ${fixture.title} | ${fixture.track} | ${score.model} | ${score.status} | ${score.score ?? "—"} |`);
    }
  }
  lines.push("");
  if (report.unscored.length > 0) {
    lines.push("## Visible but unscored outcomes", "", "| Fixture | Model | Status | Reason |", "| --- | --- | --- | --- |");
    lines.push(...report.unscored.map((row) => `| ${row.fixtureId} | ${row.model} | ${row.status} | ${row.reason ?? "—"} |`), "");
  }
  return lines.join("\n");
}

function readScores(directory: string): NaturalisticScoreArtifact[] {
  return fs.readdirSync(directory)
    .filter((entry) => entry.endsWith(".score.json"))
    .map((entry) => JSON.parse(fs.readFileSync(path.join(directory, entry), "utf8")) as NaturalisticScoreArtifact);
}

function readCollectionManifest(directory: string): NaturalisticCollectionManifest | null {
  const manifestPath = [
    path.join(directory, "naturalistic-collection-manifest.json"),
    path.join(path.dirname(directory), "outputs", "naturalistic-collection-manifest.json"),
  ].find((candidate) => fs.existsSync(candidate));
  if (!manifestPath) return null;
  try {
    return JSON.parse(fs.readFileSync(manifestPath, "utf8")) as NaturalisticCollectionManifest;
  } catch (error) {
    throw new Error(
      `Naturalistic collection manifest could not be parsed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function runNaturalisticReport(args: ReportArgs): NaturalisticReport {
  assertNaturalisticDirectory(args.scoresDirectory, "--scores");
  assertNaturalisticDirectory(args.outputDirectory, "--output");
  if (!fs.existsSync(args.scoresDirectory)) throw new Error(`Score directory does not exist: ${args.scoresDirectory}`);
  const scores = readScores(args.scoresDirectory);
  if (scores.length === 0) throw new Error("No naturalistic score artifacts found");
  const report = buildNaturalisticReport(scores, readCollectionManifest(args.scoresDirectory));
  fs.mkdirSync(args.outputDirectory, { recursive: true });
  fs.writeFileSync(path.join(args.outputDirectory, "naturalistic-v1-report.json"), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(args.outputDirectory, "naturalistic-v1-report.md"), formatNaturalisticReport(report));
  return report;
}

function main(): void {
  const report = runNaturalisticReport(parseReportArgs(process.argv.slice(2)));
  console.log(`naturalistic-v1 report complete: ${report.totals.scoredArtifacts}/${report.totals.scoreArtifacts} artifacts scored`);
}

if (process.argv[1]?.endsWith("report.ts")) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  }
}