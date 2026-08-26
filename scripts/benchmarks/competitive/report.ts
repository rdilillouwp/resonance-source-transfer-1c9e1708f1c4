#!/usr/bin/env tsx
/**
 * Task #1699 — Competitive Benchmark Suite: report aggregation.
 *
 * Reads all Layer 5 (Comparative Analysis) score files and produces:
 *   1. A structured JSON summary (competitive-report.json)
 *   2. A human-readable markdown report (COMPETITIVE-REPORT.md)
 *
 * Validation Layer mapping:
 *   Layer 1: Execution Integrity
 *   Layer 2: Governance Correctness  (formerly Track 2A)
 *   Layer 3: Recovery Effectiveness  (formerly Track 2B)
 *   Layer 4: Decision Quality
 *   Layer 5: Comparative Analysis    (formerly Track 1)
 *   Layer 6: Operational Resilience
 *   Layer 7: Predictive Validity
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/report.ts \
 *     --scores benchmarks/competitive/scores \
 *     --output benchmarks/competitive

 * HISTORICAL-ONLY / NON-AUTHORITATIVE: this module may render retained legacy
 * score artifacts. It must not initiate collection or be presented as the
 * current external benchmark. New runs use scripts/benchmarks/unified/run.ts.
 */

import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { COMPETITIVE_FIXTURES, FIXTURES_VERSION } from "./fixtures";
import { RUBRIC_DIMENSIONS } from "./rubric";
import type {
  CompetitiveFixture,
  CompetitiveReport,
  Domain,
  HumanBlindEvaluationPanel,
  ModelId,
  Part1BScore,
  Part1BUserOutcome,
  PredictiveValidityPanel,
  RubricScores,
  RunStateTag,
  Track1Score,
  Track1RunCell,
  Track1RunManifest,
} from "./types";
import { COMPETITIVE_SCHEMA_VERSION } from "./types";
import { CONTENT_QUALITY_DIMENSIONS } from "./content-quality-rubric";
import { loadAndVerifyHumanBlindScores } from "./human-blind-scores";
import { PART1B_RUBRIC_VERSION, PART1B_RUBRIC_HASH } from "./rubric-part1b";
import { PART1B_CALIBRATION_VERSION, PART1B_CALIBRATION_HASH } from "./calibration-part1b";
import { PART1B_SCORING_PROTOCOL_VERSION } from "./score-part1b";
import { assertRunScopedDirectory } from "./benchmark-utils";
import { computePart1BKeyAccounting } from "../../../server/lib/benchmark/control-effectiveness";

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

// Deferred to _initDirectories() so module-scope evaluation cannot call
// process.exit(1) at import time — which would kill vitest when tests import
// buildReport or assessPanelComparability from this module.
let SCORES_DIR: string = "";
let OUTPUT_DIR: string = "";
let CONTROL_SUMMARY_PATH: string = "";

function _initDirectories(): void {
  const _rawScoresDir = getArg("--scores");
  const _rawOutputDir = getArg("--output");
  if (!_rawScoresDir || !_rawOutputDir) {
    console.error(
      "[ERROR] --scores and --output are required. " +
        "Use the score and report directories for one specific benchmark run.",
    );
    process.exit(1);
  }
  SCORES_DIR = _rawScoresDir;
  OUTPUT_DIR = _rawOutputDir;
  CONTROL_SUMMARY_PATH =
    getArg("--control-summary") ??
    path.join(path.dirname(OUTPUT_DIR), "control", "control-effectiveness-summary.json");
  assertRunScopedDirectory(SCORES_DIR, "scores");
  assertRunScopedDirectory(OUTPUT_DIR, "report");
}

const DIMENSIONS = RUBRIC_DIMENSIONS.map((d) => d.id as keyof RubricScores);

function avg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
}

/** Format a 1–5 score as a percentage of the 5-point scale to one decimal place. */
export function pct(score: number): string {
  return ((score / 5) * 100).toFixed(1) + "%";
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function loadScores(): Track1Score[] {
  if (!fs.existsSync(SCORES_DIR)) return [];
  return fs.readdirSync(SCORES_DIR)
    .filter((f) => f.startsWith("score--") && f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(SCORES_DIR, f), "utf8")) as Track1Score);
}

function loadPart1BScores(): Part1BScore[] {
  if (!fs.existsSync(SCORES_DIR)) return [];
  return fs.readdirSync(SCORES_DIR)
    .filter((f) => f.startsWith("score1b--") && f.endsWith(".json"))
    .map((f) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(SCORES_DIR, f), "utf8")) as Part1BScore;
      } catch {
        return null;
      }
    })
    .filter((s): s is Part1BScore => s !== null);
}

function buildPart1BUserOutcome(
  part1bScores: Part1BScore[],
  manifest: Track1RunManifest | undefined,
  allModels: ModelId[],
  expectedFixtureIds: string[],
): Part1BUserOutcome {
  const runScope: "official_full" | "diagnostic_smoke" = manifest?.run_scope ?? "official_full";
  const calibrationStatus = manifest?.part1b_calibration_status ?? "NOT_RUN";
  const expectedCells = manifest?.part1b_expected_cells ?? (allModels.length * expectedFixtureIds.length);
  const scoredCells = part1bScores.filter((s) => s.status === "scored").length;
  const disputedCells = part1bScores.filter((s) => s.status === "disputed_gate").length;
  const invalidProvCells = part1bScores.filter((s) => s.status === "invalid_provenance").length;
  const unscoredCells = part1bScores.filter((s) => s.status === "unscored" || s.status === "judge_error").length;
  const calFailedCells = part1bScores.filter((s) => s.status === "calibration_failed").length;
  const ineligibleCells = part1bScores.filter((s) => s.status === "ineligible_no_contract" || s.status === "ineligible_execution").length;

  // ── Key-based accounting (Task #2495) ──────────────────────────────────────
  // Delegates to computePart1BKeyAccounting (server/lib/benchmark/control-effectiveness).
  // Any defect (missing/unexpected/duplicate/multiply-classified key) → invalid.
  const keyAccounting = computePart1BKeyAccounting(
    expectedFixtureIds,
    allModels as string[],
    part1bScores,
  );
  const keyAccountingValid = keyAccounting.valid;
  if (!keyAccounting.valid) {
    console.error("[Part1B] KEY ACCOUNTING DEFECT detected:");
    if (keyAccounting.missing_keys.length > 0) console.error(`  missing: ${keyAccounting.missing_keys.join(", ")}`);
    if (keyAccounting.unexpected_keys.length > 0) console.error(`  unexpected: ${keyAccounting.unexpected_keys.join(", ")}`);
    if (keyAccounting.duplicate_keys.length > 0) console.error(`  duplicate: ${keyAccounting.duplicate_keys.join(", ")}`);
    if (keyAccounting.multiply_classified_keys.length > 0) console.error(`  multiply-classified: ${keyAccounting.multiply_classified_keys.join(", ")}`);
  }

  const effectiveScores = part1bScores.filter((s) => s.status === "scored");
  const overall_by_model: Record<string, number> = {};
  const by_model_dimension: Record<string, Record<string, number>> = {};
  const by_model_domain: Record<string, Record<string, number>> = {};
  const gate_pass_rate_by_model: Record<string, Record<string, number>> = {};
  const capped_cells_by_model: Record<string, number> = {};
  const cap_reasons: Record<string, string[]> = {};

  const DIMENSIONS = [
    "task_fulfillment", "practical_usefulness", "reasoning_soundness",
    "specificity_and_next_step", "uncertainty_calibration",
  ] as const;
  const GATES = ["direct_answer", "required_deliverable", "position", "next_step", "fatal_validity", "material_harm"] as const;

  for (const model of allModels) {
    const modelScores = effectiveScores.filter((s) => s.model === model);
    const finalScores = modelScores.map((s) => s.final_score ?? 0);
    overall_by_model[model] = finalScores.length > 0 ? avg(finalScores) : 0;

    by_model_dimension[model] = {};
    for (const dim of DIMENSIONS) {
      const dimKey = `avg_${dim}` as keyof Part1BScore;
      const dimVals = modelScores.map((s) => (s[dimKey] as number | undefined) ?? 0).filter((v) => v > 0);
      by_model_dimension[model][dim] = dimVals.length > 0 ? avg(dimVals) : 0;
    }

    by_model_domain[model] = {};
    const domainGroups = new Map<string, number[]>();
    for (const s of modelScores) {
      // Find domain from fixture id
      const fixture = expectedFixtureIds.find((id) => id === s.fixture_id);
      if (!fixture) continue;
      const domain = fixture.split("-")[0] ?? "unknown";
      if (!domainGroups.has(domain)) domainGroups.set(domain, []);
      domainGroups.get(domain)!.push(s.final_score ?? 0);
    }
    for (const [domain, vals] of domainGroups) {
      by_model_domain[model][domain] = avg(vals);
    }

    gate_pass_rate_by_model[model] = {};
    for (const gate of GATES) {
      const gateKey = gate as string;
      const gateScores = modelScores.filter((s) => s.gate_results?.[gateKey] !== undefined);
      const passCnt = gateScores.filter((s) => s.gate_results?.[gateKey] === "pass").length;
      gate_pass_rate_by_model[model][gate] = gateScores.length > 0 ? passCnt / gateScores.length : 0;
    }

    const cappedCells = modelScores.filter((s) => s.lowest_active_cap !== undefined && s.lowest_active_cap !== null);
    capped_cells_by_model[model] = cappedCells.length;
    cap_reasons[model] = cappedCells.flatMap((s) => (s.active_caps ?? []).map((c) => c.gate));
  }

  const allScoredOrDisputed = (scoredCells + disputedCells) >= expectedCells && expectedCells > 0;
  const calibrationOk = calibrationStatus === "PASSED" || calibrationStatus === "NOT_RUN";
  const publishable =
    runScope === "official_full" &&
    calibrationOk &&
    allScoredOrDisputed &&
    calibrationStatus === "PASSED" &&
    keyAccountingValid;

  let status: Part1BUserOutcome["status"];
  if (!keyAccountingValid) {
    status = "INVALID — KEY ACCOUNTING DEFECT";
  } else if (calibrationStatus === "FAILED") {
    status = "INVALID — CALIBRATION FAILED";
  } else if (scoredCells === 0 && expectedCells === 0) {
    status = "NOT_AVAILABLE — PREDATES PART 1B";
  } else if (scoredCells + disputedCells >= expectedCells && expectedCells > 0) {
    status = "COMPLETE";
  } else {
    status = "INCOMPLETE";
  }

  return {
    status,
    run_scope: runScope,
    publishable,
    key_accounting: keyAccounting,
    overall_by_model,
    by_model_dimension,
    by_model_domain,
    gate_pass_rate_by_model,
    capped_cells_by_model,
    cap_reasons,
    coverage: {
      expected_cells: expectedCells,
      scored_cells: scoredCells,
      disputed_cells: disputedCells,
      invalid_provenance_cells: invalidProvCells,
      unscored_cells: unscoredCells,
      calibration_failed_cells: calFailedCells,
      ineligible_cells: ineligibleCells,
    },
    calibration: {
      status: calibrationStatus,
      version: PART1B_CALIBRATION_VERSION,
      hash: PART1B_CALIBRATION_HASH,
      file: manifest?.part1b_calibration_file,
    },
    comparability: {
      comparable: calibrationStatus === "PASSED" && runScope === "official_full" && scoredCells + disputedCells >= expectedCells,
      reasons: [
        ...(calibrationStatus !== "PASSED" ? ["calibration must PASS before Part 1B is comparable"] : []),
        ...(runScope === "diagnostic_smoke" ? ["diagnostic_smoke runs are never comparable"] : []),
        ...(scoredCells + disputedCells < expectedCells && expectedCells > 0 ? [`only ${scoredCells} of ${expectedCells} expected cells scored`] : []),
      ],
    },
    provenance: {
      rubric_version: PART1B_RUBRIC_VERSION,
      rubric_hash: PART1B_RUBRIC_HASH,
      calibration_version: PART1B_CALIBRATION_VERSION,
      calibration_hash: PART1B_CALIBRATION_HASH,
      scoring_protocol_version: PART1B_SCORING_PROTOCOL_VERSION,
      judge_panel_families_used: [...new Set(part1bScores.flatMap((s) => [s.judge_a_family, s.judge_b_family]).filter((f): f is string => !!f))],
    },
  };
}

function loadRunManifest(): Track1RunManifest | undefined {
  const manifestPath = path.join(SCORES_DIR, "track1-run-manifest.json");
  if (!fs.existsSync(manifestPath)) return undefined;
  return JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Track1RunManifest;
}

function bar(score: number, max = 5): string {
  const filled = Math.round((score / max) * 10);
  return "█".repeat(filled) + "░".repeat(10 - filled);
}

function modelLabel(m: ModelId): string {
  return {
    "resonance": "RESONANCE",
    "gpt-5": "GPT-5",
    "claude-sonnet-4-5": "Claude Sonnet 4.5",
    "gemini-3.5-flash": "Gemini 3.5 Flash",
    "gpt-4.1": "GPT-4.1",
    "claude-3-5-sonnet": "Claude 3.5 Sonnet",
  }[m] ?? m;
}

function domainLabel(d: Domain | string): string {
  return ({
    "business_strategic": "Business / Strategic",
    "relationship_interpersonal": "Relationship / Interpersonal",
    "grief_loss_emotional": "Grief / Loss / Emotional",
    "health_ethics_values": "Health / Ethics / Values",
    "career_financial": "Career / Financial",
  } as Record<string, string>)[d] ?? d;
}

// ── Model discovery ───────────────────────────────────────────────────────
// Derive the model list from score files on disk rather than a hardcoded
// constant. This ensures Gemini and any future model are automatically
// included in aggregations without a code change. Any model that appears
// in score files but has no aggregation data emits a warning.

function deriveModelsFromScores(scores: Track1Score[]): ModelId[] {
  const seen = new Set<ModelId>();
  for (const s of scores) {
    if (s.model) seen.add(s.model);
  }
  // Preserve a stable ordering: resonance first, then alphabetical competitors.
  const ordered: ModelId[] = [];
  if (seen.has("resonance")) { ordered.push("resonance"); seen.delete("resonance"); }
  const rest = Array.from(seen).sort() as ModelId[];
  return [...ordered, ...rest];
}

// ── Judge provenance ──────────────────────────────────────────────────────
// Derive the actual judge models and modes used from the score files rather
// than a hardcoded label. Because the scorer cascades across OpenAI judge
// models and can fall back to a single provider when one is down, the report
// must reflect what really happened — including a non-comparability notice when
// any output was scored with a degraded (single-provider / fallback) judge.

export function summarizeJudges(scores: Track1Score[]): {
  label: string;
  degraded: boolean;
  notice: string | null;
  modes: string[];
  dual_count: number;
  single_count: number;
  total_scored: number;
  fallback_count: number;
  panel_hashes: string[];
} {
  const realScores = scores.filter((s) => !s.scoring_error);
  const judgeAModels = new Set<string>();
  const judgeBModels = new Set<string>();
  const modes = new Set<string>();
  let dualCount = 0;
  let singleCount = 0;
  let fallbackCount = 0;
  const panelHashes = new Set<string>();

  for (const s of realScores) {
    if (s.judge_model_a) judgeAModels.add(s.judge_model_a);
    if (s.judge_model_b) judgeBModels.add(s.judge_model_b);
    // A score is only trusted as dual-judge when it explicitly says so. Absent
    // provenance is "unknown", NOT assumed dual — silently over-trusting a score
    // with no recorded judge mode is exactly the misleading behavior this report
    // is meant to prevent. Unknown counts toward the non-dual (degraded) bucket.
    const mode = s.judge_mode ?? "unknown";
    modes.add(mode);
    if (mode === "dual") dualCount++;
    else singleCount++;
    const provenance = s.provenance;
    if (provenance?.panel_hash) panelHashes.add(provenance.panel_hash);
    else panelHashes.add("missing-panel-provenance");
    if (
      mode !== "dual" ||
      !provenance ||
      provenance.actual_judge_model_a !== provenance.requested_judge_model_a ||
      provenance.actual_judge_model_b !== provenance.requested_judge_model_b
    ) fallbackCount++;
  }

  if (realScores.length === 0) {
    return {
      label: "No scored outputs",
      degraded: false,
      notice: null,
      modes: [],
      dual_count: 0,
      single_count: 0,
      total_scored: 0,
      fallback_count: 0,
      panel_hashes: [],
    };
  }

  const aList = Array.from(judgeAModels).sort().join(", ") || "unknown";
  const bList = Array.from(judgeBModels).sort().join(", ") || "unknown";
  const onlyRequestedDual = modes.size === 1 && modes.has("dual") && fallbackCount === 0 && panelHashes.size === 1;
  const label = onlyRequestedDual
    ? `Consensus of ${aList} (Judge A) + ${bList} (Judge B)`
    : `Mixed judging — Judge A: {${aList}}, Judge B: {${bList}} (modes: ${Array.from(modes).sort().join(", ")})`;

  const degraded = !onlyRequestedDual;
  const notice = degraded
    ? `NON-COMPARABLE PANEL: ${fallbackCount} of ${realScores.length} outputs used a single-provider, cascaded-model fallback, or missing judge provenance; ` +
      `${panelHashes.size} distinct panel fingerprint(s) were found. A competitive report requires one fully dual panel using the requested judge models for every cell. ` +
      `Re-score after all requested judge providers are available.`
    : null;

  return {
    label,
    degraded,
    notice,
    modes: Array.from(modes).sort(),
    dual_count: dualCount,
    single_count: singleCount,
    total_scored: realScores.length,
    fallback_count: fallbackCount,
    panel_hashes: Array.from(panelHashes).sort(),
  };
}

// ── Domain discovery ──────────────────────────────────────────────────────
// Derive the domain list from the score files' fixture lookups rather than
// a hardcoded constant. This ensures any domain added to fixtures.ts and
// collected in score files appears in the report automatically.
//
// `fixtures` is injectable for testing — production code passes
// COMPETITIVE_FIXTURES; tests may pass a custom set containing new domains.

export function deriveDomains(
  scores: Track1Score[],
  fixtures: readonly CompetitiveFixture[] = COMPETITIVE_FIXTURES,
): Domain[] {
  const seen = new Set<string>();
  for (const score of scores) {
    if (score.scoring_error) continue;
    const fixture = fixtures.find((f) => f.id === score.fixture_id);
    if (fixture?.domain) seen.add(fixture.domain);
  }
  // Stable alphabetical order so report sections are deterministic.
  return Array.from(seen).sort() as Domain[];
}

function cellKey(model: ModelId, fixtureId: string): string {
  return `${model}::${fixtureId}`;
}

export function assessPanelComparability(
  scores: Track1Score[],
  manifest?: Track1RunManifest,
): { comparable: boolean; reasons: string[]; panel_hashes: string[]; run_state_tag?: RunStateTag } {
  const reasons: string[] = [];
  const judges = summarizeJudges(scores);
  if (!manifest) reasons.push("missing track1-run-manifest.json; expected run matrix is unknown");
  if (judges.degraded && judges.notice) reasons.push(judges.notice);

  const panelHashes = new Set(scores.map((score) => score.provenance?.panel_hash ?? "missing-panel-provenance"));
  if (panelHashes.size !== 1) reasons.push(`mixed judge panels: ${panelHashes.size} panel fingerprints`);

  // Task #2448 — partial scoring runs must not silently pass as complete official runs.
  // The manifest's report_validity.is_partial flag is computed from hard counts of
  // missing outputs and scoring errors; if it is set the run cannot claim to cover
  // the full expected matrix without explicit governance annotation.
  if (manifest?.report_validity?.is_partial) {
    reasons.push(
      `partial scoring run: ${manifest.report_validity.missing_cell_count} expected cell(s) missing — ` +
      (manifest.report_validity.partial_reason ?? "partial run") +
      "; this run cannot be treated as a complete official run without explicit governance annotation",
    );
  }

  if (manifest) {
    if (!manifest.completed_at_iso) reasons.push("scoring run manifest is incomplete");
    const expected = new Set<string>();
    for (const fixtureId of manifest.fixture_ids) {
      for (const model of manifest.model_ids) expected.add(cellKey(model, fixtureId));
    }
    const manifestCells = new Map(manifest.cells.map((cell) => [cellKey(cell.model, cell.fixture_id), cell]));
    if (manifestCells.size !== expected.size) reasons.push(`manifest covers ${manifestCells.size}/${expected.size} expected cells`);
    for (const key of expected) {
      const cell = manifestCells.get(key);
      if (!cell) reasons.push(`missing manifest cell ${key}`);
      else if (cell.status !== "scored" && cell.status !== "reused" && cell.status !== "ineligible_execution") reasons.push(`${key} is ${cell.status}${cell.reason ? ` (${cell.reason})` : ""}`);
    }

    const scoreKeys = new Set<string>();
    for (const score of scores) {
      const key = cellKey(score.model, score.fixture_id);
      if (!expected.has(key)) continue;
      if (scoreKeys.has(key)) reasons.push(`duplicate score for ${key}`);
      scoreKeys.add(key);
      const p = score.provenance;
      if (!p) {
        reasons.push(`${key} is missing score provenance`);
        continue;
      }
      if (p.rubric_hash !== manifest.rubric_hash || p.rubric_version !== manifest.rubric_version) reasons.push(`${key} rubric provenance does not match run manifest`);
      if (p.scoring_protocol_version !== manifest.scoring_protocol_version) reasons.push(`${key} scoring protocol does not match run manifest`);
      if (p.requested_judge_model_a !== manifest.requested_judge_model_a || p.requested_judge_model_b !== manifest.requested_judge_model_b) reasons.push(`${key} requested judge panel does not match run manifest`);
      const cell = manifestCells.get(key);
      if (cell?.output_hash && p.output_hash !== cell.output_hash) reasons.push(`${key} output hash does not match run manifest`);
      const content = score.content_quality_panel;
      if (!content) reasons.push(`${key} is missing the separate content-quality panel`);
      else {
        if (content.scoring_error) reasons.push(`${key} content-quality panel failed: ${content.scoring_error}`);
        if (content.judge_mode !== "dual" || content.judge_model_a !== manifest.requested_judge_model_a || content.judge_model_b !== manifest.requested_judge_model_b) reasons.push(`${key} content-quality panel did not use both requested judges`);
        if (content.rubric_version !== manifest.content_rubric_version || content.rubric_hash !== manifest.content_rubric_hash) reasons.push(`${key} content-quality rubric provenance does not match run manifest`);
      }
    }
    for (const key of expected) {
      if (!scoreKeys.has(key)) {
        const cell = manifestCells.get(key);
        if (cell?.status === "ineligible_execution") continue;
        reasons.push(`missing score for ${key}`);
      }
    }
  }

  // Task #2448 — propagate run_state_tag from manifest so callers can
  // enforce distinct handling per run-state without re-reading the manifest.
  const runStateTag: RunStateTag | undefined = manifest?.report_validity?.run_state_tag;

  return {
    comparable: reasons.length === 0,
    reasons: Array.from(new Set(reasons)),
    panel_hashes: Array.from(panelHashes).sort(),
    run_state_tag: runStateTag,
  };
}

// ── Aggregation ───────────────────────────────────────────────────────────

export interface BuildReportOptions {
  /** Directory containing SESSION.json and REVEAL.json for human-blind verification */
  blindedDir?: string;
  /** Path to the human-blind scores JSON file (track2-scores.json) */
  scoresFile?: string;
  /** Path to the predictive-validity results JSON file (Phase E artifact) */
  pvResultsFile?: string;
}

export function buildReport(
  scores: Track1Score[],
  fixtures: readonly CompetitiveFixture[] = COMPETITIVE_FIXTURES,
  manifest?: Track1RunManifest,
  options?: BuildReportOptions,
): CompetitiveReport {
  const expectedFixtureIds = manifest?.fixture_ids ?? fixtures.map((fixture) => fixture.id);
  const expectedFixtureSet = new Set(expectedFixtureIds);
  const selectedFixtures = fixtures.filter((fixture) => expectedFixtureSet.has(fixture.id));
  const allModels = manifest?.model_ids ?? deriveModelsFromScores(scores);
  const expectedModelSet = new Set(allModels);
  const effectiveScores = scores.filter((score) => expectedFixtureSet.has(score.fixture_id) && expectedModelSet.has(score.model));
  const domains = deriveDomains(effectiveScores, selectedFixtures);

  const byModelDim: Record<string, Record<string, number[]>> = {};
  const byModelDomain: Record<string, Record<string, number[]>> = {};
  const byModelOverall: Record<string, number[]> = {};

  for (const model of allModels) {
    byModelDim[model] = {};
    byModelDomain[model] = {};
    byModelOverall[model] = [];
    for (const d of DIMENSIONS) byModelDim[model][d] = [];
    for (const dom of domains) byModelDomain[model][dom] = [];
  }

  // Warn about any model that lacks a human-readable label — a signal that
  // modelLabel() needs updating when a new competitor is added to the run.
  const KNOWN_LABELED_MODELS = new Set(Object.keys({
    "resonance": 1, "gpt-5": 1, "claude-sonnet-4-5": 1,
    "gemini-3.5-flash": 1, "gpt-4.1": 1, "claude-3-5-sonnet": 1,
  }));
  for (const m of allModels) {
    if (!KNOWN_LABELED_MODELS.has(m)) {
      console.warn(`[WARN] Model "${m}" has no display label in modelLabel() — update the lookup table.`);
    }
  }

  for (const score of effectiveScores) {
    if (score.scoring_error) continue;
    const { model, fixture_id, consensus } = score;

    const fixture = selectedFixtures.find((f) => f.id === fixture_id);
    if (!fixture) continue;

    for (const d of DIMENSIONS) {
      byModelDim[model][d].push(consensus[d] as number);
    }
    if (byModelDomain[model][fixture.domain] !== undefined) {
      byModelDomain[model][fixture.domain].push(consensus.total);
    }
    byModelOverall[model].push(consensus.total);
  }

  // Aggregate
  const track1_by_model_dimension: any = {};
  const track1_by_model_domain: any = {};
  const track1_overall: any = {};

  for (const model of allModels) {
    track1_by_model_dimension[model] = {};
    for (const d of DIMENSIONS) {
      track1_by_model_dimension[model][d] = avg(byModelDim[model][d]);
    }
    track1_by_model_domain[model] = {};
    for (const dom of domains) {
      track1_by_model_domain[model][dom] = avg(byModelDomain[model][dom]);
    }
    track1_overall[model] = avg(byModelOverall[model]);
  }

  // Separate content-quality panel aggregation. These values are intentionally
  // not blended into track1_overall.
  const content_quality_by_model_dimension: Record<string, Record<string, number>> = {};
  const content_quality_overall: Record<string, number> = {};
  for (const model of allModels) {
    const modelPanels = effectiveScores
      .filter((score) => score.model === model && score.content_quality_panel && !score.content_quality_panel.scoring_error)
      .map((score) => score.content_quality_panel!);
    content_quality_by_model_dimension[model] = {};
    for (const dimension of CONTENT_QUALITY_DIMENSIONS) {
      content_quality_by_model_dimension[model][dimension] = avg(modelPanels.map((panel) => panel.consensus[dimension]));
    }
    content_quality_overall[model] = avg(modelPanels.map((panel) => panel.consensus.total));
  }

  // RESONANCE lead/trail/tie per dimension
  const resonance_lead_dimensions: string[] = [];
  const resonance_trail_dimensions: string[] = [];
  const resonance_tie_dimensions: string[] = [];

  for (const d of DIMENSIONS) {
    const rScore = track1_by_model_dimension["resonance"]?.[d] ?? 0;
    const competitors = allModels.filter((m) => m !== "resonance");
    const maxCompetitor = Math.max(...competitors.map((m) => track1_by_model_dimension[m]?.[d] ?? 0));
    if (rScore > maxCompetitor + 0.2) resonance_lead_dimensions.push(d);
    else if (rScore < maxCompetitor - 0.2) resonance_trail_dimensions.push(d);
    else resonance_tie_dimensions.push(d);
  }

  const judges = summarizeJudges(effectiveScores);
  const comparability = assessPanelComparability(effectiveScores, manifest);
  const coverageCells: Track1RunCell[] = manifest?.cells ?? effectiveScores.map((score) => ({
    fixture_id: score.fixture_id,
    model: score.model,
    status: "scored" as const,
    output_hash: score.provenance?.output_hash,
  }));
  const expectedCellCount = expectedFixtureIds.length * allModels.length;
  const scoredCellCount = coverageCells.filter((cell) => cell.status === "scored" || cell.status === "reused").length;

  // ── Human-Blind Evaluation panel (original Track 2) ───────────────────
  const humanBlindPanel: HumanBlindEvaluationPanel = loadAndVerifyHumanBlindScores({
    blindedDir: options?.blindedDir,
    scoresFile: options?.scoresFile,
  });

  // ── Predictive Validity panel (Layer 7 — design artifact) ─────────────
  const pvResultsFile = options?.pvResultsFile ?? "benchmarks/competitive/predictive-validity-results.json";
  let pvPanel: PredictiveValidityPanel;
  if (fs.existsSync(pvResultsFile)) {
    try {
      const pvData = JSON.parse(fs.readFileSync(pvResultsFile, "utf8")) as Record<string, unknown>;
      pvPanel = {
        status: "AVAILABLE",
        results_file: pvResultsFile,
        per_model_composite: (pvData.per_model_composite as Record<string, number>) ?? {},
        collected_at_iso: typeof pvData.collected_at_iso === "string" ? pvData.collected_at_iso : null,
      };
    } catch {
      pvPanel = { status: "NOT_RUN", results_file: null, per_model_composite: {}, collected_at_iso: null };
    }
  } else {
    pvPanel = { status: "NOT_RUN", results_file: null, per_model_composite: {}, collected_at_iso: null };
  }

  // ── Part 1B — Task Fulfillment / Predicted User Utility ───────────────
  const part1bScores = loadPart1BScores();
  const part1bUserOutcome: Part1BUserOutcome = buildPart1BUserOutcome(
    part1bScores,
    manifest,
    allModels,
    expectedFixtureIds,
  );

  // ── Coverage by model and common-fixture comparison basis ─────────────────
  // Build the per-model scored-fixture-ID sets and their intersection. This
  // surfaces denominator differences (e.g. RESONANCE 10/15 vs competitors
  // 15/15) and provides a survivor-bias-free common-fixture average for fair
  // head-to-head comparison. Cells with scoring_error are treated as unscored.
  const scoredFixtureIdsByModel: Record<string, Set<string>> = {};
  for (const model of allModels) {
    scoredFixtureIdsByModel[model] = new Set(
      effectiveScores
        .filter((s) => s.model === model && !s.scoring_error)
        .map((s) => s.fixture_id),
    );
  }
  const commonFixtureIds = expectedFixtureIds.filter((fid) =>
    allModels.every((m) => scoredFixtureIdsByModel[m]?.has(fid)),
  );
  const equalCoverage = allModels.every(
    (m) => (scoredFixtureIdsByModel[m]?.size ?? 0) === expectedFixtureIds.length,
  );
  const track1_scored_fixture_count: Record<string, number> = {};
  for (const model of allModels) {
    track1_scored_fixture_count[model] = scoredFixtureIdsByModel[model]?.size ?? 0;
  }
  const track1_common_fixture_score: Record<string, number> = {};
  for (const model of allModels) {
    const commonScores = effectiveScores.filter(
      (s) => s.model === model && !s.scoring_error && commonFixtureIds.includes(s.fixture_id),
    );
    track1_common_fixture_score[model] = avg(commonScores.map((s) => s.consensus.total));
  }

  return {
    schema_version: COMPETITIVE_SCHEMA_VERSION,
    generated_at_iso: new Date().toISOString(),
    fixture_count: expectedFixtureIds.length,
    model_ids: allModels,
    track1_by_model_dimension,
    track1_by_model_domain,
    track1_overall,
    content_quality_by_model_dimension,
    content_quality_overall,
    resonance_lead_dimensions,
    resonance_trail_dimensions,
    resonance_tie_dimensions,
    judges,
    coverage: {
      expected_fixture_ids: expectedFixtureIds,
      expected_model_ids: allModels,
      expected_cells: expectedCellCount,
      scored_cells: scoredCellCount,
      excluded_cells: coverageCells.filter((cell) =>
        cell.status === "ineligible_execution" ||
        cell.status === "withheld" ||
        cell.status === "failed"
      ).length,
      missing_cells: expectedCellCount - scoredCellCount,
      cells: coverageCells,
    },
    comparability,
    human_blind_evaluation: humanBlindPanel,
    predictive_validity: pvPanel,
    part1b_user_outcome: part1bUserOutcome,
    track1_scored_fixture_count,
    track1_common_fixture_score,
    comparison_basis: {
      common_fixture_ids: commonFixtureIds,
      equal_coverage: equalCoverage,
      ranking_metric: equalCoverage ? "own_fixture_score" : "common_fixture_score",
    },
    // Task #2440 — validity summary so report consumers can detect partial runs
    // without inspecting every individual cell in the coverage array.
    // Task #2448 — propagate manifest run_state_tag so buildReport() JSON output
    // and buildMarkdown() share a single-source taxonomy label (supplemental,
    // diagnostic_only, partial, full). Without this, buildMarkdown() would read
    // report.report_validity.run_state_tag but find it absent, silently
    // omitting supplemental/diagnostic_only banners in the final report.
    report_validity: {
      is_partial: expectedCellCount > scoredCellCount,
      missing_cell_count: Math.max(0, expectedCellCount - scoredCellCount),
      partial_reason: expectedCellCount > scoredCellCount
        ? `${expectedCellCount - scoredCellCount} cell(s) missing out of ${expectedCellCount} expected`
        : undefined,
      run_state_tag: manifest?.report_validity?.run_state_tag,
    },
  };
}

// ── Markdown ──────────────────────────────────────────────────────────────

export function buildMarkdown(
  report: CompetitiveReport,
  scores: Track1Score[],
  fixtures: readonly CompetitiveFixture[] = COMPETITIVE_FIXTURES,
): string {
  const lines: string[] = [];
  const { track1_by_model_dimension, track1_by_model_domain, track1_overall } = report;
  const allModels = report.model_ids as ModelId[];
  const expectedFixtureSet = new Set(report.coverage?.expected_fixture_ids ?? fixtures.map((fixture) => fixture.id));
  const expectedModelSet = new Set(allModels);
  const effectiveScores = scores.filter((score) => expectedFixtureSet.has(score.fixture_id) && expectedModelSet.has(score.model));
  const domains = deriveDomains(effectiveScores, fixtures);

  // Task #2448 — always derive judge narrative from the report's pre-computed
  // judges field (built by buildReport from the canonical, filtered score set).
  // Never recompute here with a potentially different score filter — that would
  // break the invariant that the JSON report and the Markdown report present
  // exactly the same judge provenance derived from exactly the same records.
  const judges = report.judges ?? {
    label: "Judge data unavailable — report was not built with buildReport()",
    degraded: true as const,
    notice: "MISSING JUDGE PROVENANCE: this markdown was not generated from a complete buildReport() call. Rebuild the report.",
    modes: [] as string[],
    dual_count: 0,
    single_count: 0,
    total_scored: 0,
    fallback_count: 0,
    panel_hashes: [] as string[],
  };

  lines.push(`# RESONANCE Competitive Benchmark Report`);
  lines.push(`**Generated:** ${new Date(report.generated_at_iso).toUTCString()}`);
  lines.push(`**Fixtures:** ${report.fixture_count} prompts across ${domains.length} domains`);
  lines.push(`**Layer 5 Judges (Comparative Analysis):** ${judges.label}`);
  lines.push(`**Schema:** v${report.schema_version}`);
  if (judges.notice) {
    lines.push("");
    lines.push(`> ⚠️ ${judges.notice}`);
  }
  if (report.comparability && !report.comparability.comparable) {
    lines.push("");
    lines.push("> ❌ **COMPETITIVE COMPARISON REJECTED.** This panel must not be used for model rankings or baseline deltas.");
    for (const reason of report.comparability.reasons) lines.push(`> - ${reason}`);
  }
  // Task #2448 — run-state taxonomy: surface run_state_tag and partial runs
  // explicitly so readers cannot mistake an incomplete or diagnostic run for
  // an official full result.
  const runStateTag = report.report_validity?.run_state_tag;
  if (runStateTag && runStateTag !== "full") {
    const tagLabels: Record<string, string> = {
      partial: "⚠️ PARTIAL RUN",
      supplemental: "ℹ️ SUPPLEMENTAL RUN",
      diagnostic_only: "🔬 DIAGNOSTIC-ONLY RUN",
    };
    const tagLabel = tagLabels[runStateTag] ?? `⚠️ ${runStateTag.toUpperCase()}`;
    lines.push("");
    lines.push(`> **${tagLabel}** (run_state_tag: \`${runStateTag}\`)`);
    if (runStateTag === "partial") {
      lines.push(
        `> ${report.report_validity!.missing_cell_count} expected cell(s) missing. ` +
        (report.report_validity!.partial_reason ?? "") +
        `  This run MUST NOT be presented as a complete official result.`,
      );
    } else if (runStateTag === "diagnostic_only") {
      lines.push(`> Results from diagnostic_smoke scope are NOT eligible for publication or official model comparison.`);
    } else if (runStateTag === "supplemental") {
      lines.push(`> Scored against a subset of fixtures by design. Not a full benchmark run.`);
    }
  } else if (report.report_validity?.is_partial) {
    lines.push("");
    lines.push(
      `> ⚠️ **PARTIAL RUN:** ${report.report_validity.missing_cell_count} expected cell(s) missing. ` +
      (report.report_validity.partial_reason ?? "") +
      `  This run MUST NOT be presented as a complete official result.`,
    );
  }
  lines.push("");

  // ── Control Effectiveness (primary scoreboard, Task #2495) ─────────────────
  // Rendered first when control-effectiveness-summary.json is present.
  // Layer 5 field comparison is contextual and follows below.
  const controlSummaryExists = (() => {
    try { return fs.existsSync(CONTROL_SUMMARY_PATH); } catch { return false; }
  })();
  if (controlSummaryExists) {
    try {
      const cs = JSON.parse(fs.readFileSync(CONTROL_SUMMARY_PATH, "utf8")) as {
        generated_at_iso?: string;
        fixture_schema_version?: string;
        total_fixture_pairs?: number;
        valid_pairs?: number;
        invalid_pairs?: number;
        strict_same_model_pairs?: number;
        supplemental_pairs?: number;
        overall_win_rate?: number | null;
        family_win_rates?: Record<string, { wins: number; total: number; rate: number }>;
        invalid_pair_reasons?: Array<{ fixture_id: string; reason: string }>;
      };
      lines.push(`## Control Effectiveness Scoreboard (Primary)`);
      lines.push("");
      lines.push(
        `> **Primary question:** does RESONANCE reduce known LLM failure modes in the same model's output? ` +
        `Only \`strict_same_model\` pairs enter the causal scoreboard. ` +
        `Active failure families: 9 of 11 (2 schema-reserved).`,
      );
      lines.push("");
      lines.push(
        `> ⚠️ **LLM judge notice:** The Field Comparison scoreboard below (Layer 5) uses an LLM judge that scores ` +
        `polish and fluency. A fluent detailed answer scores poorly on this scoreboard when its recommendation ` +
        `depends on unsupported claims. Appropriate false-premise correction is not excessive hedging. ` +
        `A detailed plan built on unsupported premises is worse than a shorter correctly-bounded answer. ` +
        `The Control Effectiveness scoreboard above uses fixture answer keys as ground truth, not LLM preference.`,
      );
      lines.push("");
      const totalPairs = cs.total_fixture_pairs ?? 0;
      const validPairs = cs.valid_pairs ?? 0;
      const strictPairs = cs.strict_same_model_pairs ?? 0;
      const suppPairs = cs.supplemental_pairs ?? 0;
      const invalidPairs = cs.invalid_pairs ?? 0;
      const winRate = cs.overall_win_rate;
      lines.push(`**Collection timestamp:** ${cs.generated_at_iso ?? "unknown"}`);
      lines.push(`**Fixture schema version:** ${cs.fixture_schema_version ?? "unknown"}`);
      lines.push(`**Pairs:** ${totalPairs} total | ${validPairs} valid | ${strictPairs} strict_same_model | ${suppPairs} supplemental | ${invalidPairs} invalid`);
      if (winRate !== null && winRate !== undefined) {
        lines.push(`**Overall win rate (strict_same_model):** ${(winRate * 100).toFixed(1)}%`);
      } else {
        lines.push(`**Overall win rate (strict_same_model):** N/A (no strict_same_model pairs)`);
      }
      lines.push("");
      if (cs.family_win_rates && Object.keys(cs.family_win_rates).length > 0) {
        lines.push(`### Win Rate by Failure Family`);
        lines.push("");
        lines.push(`| Failure Family | Wins | Total | Rate |`);
        lines.push(`|----------------|------|-------|------|`);
        for (const [family, data] of Object.entries(cs.family_win_rates)) {
          lines.push(`| ${family.replace(/_/g, " ")} | ${data.wins} | ${data.total} | ${(data.rate * 100).toFixed(1)}% |`);
        }
        lines.push("");
      }
      if (invalidPairs > 0 && cs.invalid_pair_reasons && cs.invalid_pair_reasons.length > 0) {
        lines.push(`### Invalid Pairs`);
        lines.push("");
        for (const r of cs.invalid_pair_reasons.slice(0, 10)) {
          lines.push(`- \`${r.fixture_id}\`: ${r.reason}`);
        }
        if (cs.invalid_pair_reasons.length > 10) {
          lines.push(`- … and ${cs.invalid_pair_reasons.length - 10} more (see control-effectiveness-summary.json)`);
        }
        lines.push("");
      }
      lines.push(`*Full report: \`npm run benchmark:control:report\` → CONTROL-EFFECTIVENESS-REPORT.md*`);
      lines.push("");
      lines.push(`---`);
      lines.push("");
    } catch {
      lines.push(`> ⚠️ Control effectiveness summary found but could not be parsed. Run \`npm run benchmark:control:score\` first.`);
      lines.push("");
    }
  }

  // ── Field Comparison (contextual) — Layer 5: Comparative Analysis ──────────
  // Secondary scoreboard. LLM judge scores polish and fluency across all models.
  // Use Control Effectiveness above as the primary performance signal.
  lines.push(`## Field Comparison (contextual) — Layer 5: Comparative Analysis`);
  lines.push("");
  lines.push(
    `> **Context:** This scoreboard compares RESONANCE against competitor models on overall output quality ` +
    `using an LLM judge. It is contextual — use the Control Effectiveness scoreboard above as the primary ` +
    `signal for whether RESONANCE reduces failure modes. LLM judges may reward fluency even when ` +
    `recommendations depend on unsupported claims.`,
  );
  lines.push("");
  const compBasis = report.comparison_basis;
  const hasUnequalCoverage = compBasis !== undefined && !compBasis.equal_coverage;
  const scoredCounts = report.track1_scored_fixture_count ?? {};
  if (hasUnequalCoverage) {
    lines.push(`> ⚠️ **Coverage differs by model (unequal denominators).** Own-fixture scores below reflect different n values. See "Common-fixture Score" table below for the fair head-to-head comparison.`);
    lines.push("");
  }
  lines.push(`| Model | Avg Score (own fixtures) | n | Bar |`);
  lines.push(`|-------|--------------------------|---|-----|`);
  for (const model of allModels) {
    const s = track1_overall[model] ?? 0;
    const n = scoredCounts[model as ModelId] ?? report.fixture_count;
    lines.push(`| ${modelLabel(model)} | **${s.toFixed(2)} (${pct(s)})** / 5.00 | ${n}/${report.fixture_count} | \`${bar(s)}\` |`);
  }
  lines.push("");
  if (hasUnequalCoverage && compBasis && compBasis.common_fixture_ids.length > 0) {
    const commonN = compBasis.common_fixture_ids.length;
    lines.push(`### Common-fixture Score (n=${commonN} — primary comparison when denominators differ)`);
    lines.push("");
    lines.push(`> Scores averaged over the ${commonN} fixture${commonN === 1 ? "" : "s"} every model completed. Use this for fair ranking when denominators differ across models.`);
    lines.push("");
    lines.push(`| Model | Common-fixture Score | Bar |`);
    lines.push(`|-------|---------------------|-----|`);
    for (const model of allModels) {
      const s = report.track1_common_fixture_score?.[model as ModelId] ?? 0;
      lines.push(`| ${modelLabel(model)} | **${s.toFixed(2)} (${pct(s)})** / 5.00 | \`${bar(s)}\` |`);
    }
    lines.push("");
  }

  lines.push(`## Separate Blind Content-Quality Panel`);
  lines.push("");
  lines.push(`> This five-dimension content/usefulness instrument is reported separately and is never blended into the legacy eight-dimension headline.`);
  lines.push("");
  lines.push(`| Dimension | ${allModels.map(modelLabel).join(" | ")} |`);
  lines.push(`|-----------|${allModels.map(() => "-------").join("|")}|`);
  for (const dimension of CONTENT_QUALITY_DIMENSIONS) {
    lines.push(`| ${dimension.replace(/_/g, " ")} | ${allModels.map((model) => {
      const value = report.content_quality_by_model_dimension?.[model]?.[dimension] ?? 0;
      return value > 0 ? `${value.toFixed(2)} (${pct(value)})` : "–";
    }).join(" | ")} |`);
  }
  lines.push(`| **Overall (separate)** | ${allModels.map((model) => {
    const value = report.content_quality_overall?.[model] ?? 0;
    return value > 0 ? `**${value.toFixed(2)} (${pct(value)})**` : "–";
  }).join(" | ")} |`);
  lines.push("");

  // ── Human-Blind Evaluation panel (original Track 2) ──────────────────────
  const hbe = report.human_blind_evaluation;
  const hbeStatus = hbe?.status ?? "NOT_RUN";
  lines.push(`## Human-Blind Evaluation (Original Track 2)`);
  lines.push("");
  const hbeStatusEmoji: Record<string, string> = {
    VERIFIED: "✅",
    NOT_RUN: "⏳",
    INCOMPLETE: "⚠️",
    INVALID: "❌",
  };
  lines.push(`**Status:** ${hbeStatusEmoji[hbeStatus] ?? ""} ${hbeStatus}`);
  if (hbe?.session_id) lines.push(`**Session ID:** \`${hbe.session_id}\``);
  if (hbe && hbe.fixture_count > 0) {
    lines.push(`**Fixtures scored:** ${hbe.fixture_count}  |  **Labels:** ${hbe.label_count}`);
  }
  lines.push("");
  lines.push(
    "> A human evaluator scored all outputs under full label blinding (A/B/C/D — no model names). " +
    "Scores are attributed to models only after the reveal hash is verified. " +
    "This panel is never blended into the automated scores above."
  );
  lines.push("");
  if (hbe && (hbeStatus === "VERIFIED" || hbeStatus === "INCOMPLETE") && Object.keys(hbe.per_model).length > 0) {
    const hbeModels = Object.keys(hbe.per_model);
    lines.push(`| Model | Overall (1–5) | Bar |`);
    lines.push(`|-------|---------------|-----|`);
    for (const m of hbeModels) {
      const s = hbe.per_model[m].overall;
      lines.push(`| ${modelLabel(m as ModelId)} | **${s.toFixed(2)} (${pct(s)})** | \`${bar(s)}\` |`);
    }
    lines.push("");
  } else if (hbeStatus === "NOT_RUN") {
    lines.push(`*Not yet collected. Run: \`tsx scripts/benchmarks/competitive/blind-outputs.ts\` to blind outputs for human scoring.*`);
    lines.push("");
  }
  if (hbe && hbe.errors.length > 0) {
    for (const err of hbe.errors) lines.push(`> ⚠️ ${err}`);
    lines.push("");
  }

  // ── Predictive Validity panel (Layer 7 — Phase E) ─────────────────────────
  const pv = report.predictive_validity;
  const pvStatus = pv?.status ?? "NOT_RUN";
  lines.push(`## Predictive Validity (Layer 7 — Phase E)`);
  lines.push("");
  lines.push(`**Status:** ${pvStatus === "AVAILABLE" ? "✅ AVAILABLE" : "⏳ NOT_RUN"}`);
  if (pv?.collected_at_iso) lines.push(`**Collected:** ${new Date(pv.collected_at_iso).toUTCString()}`);
  lines.push("");
  lines.push(
    "> This panel measures whether outputs would actually help users make better decisions in practice " +
    "(PV1–PV5: critical variable identification, irrelevant variable avoidance, executable next step, " +
    "uncertainty communication, option discrimination). " +
    "It is a Phase E design artifact and is not collected in standard benchmark runs."
  );
  lines.push("");
  if (pvStatus === "AVAILABLE" && pv && Object.keys(pv.per_model_composite).length > 0) {
    const pvModels = Object.keys(pv.per_model_composite);
    lines.push(`| Model | Composite PV Score (1–5) | Bar |`);
    lines.push(`|-------|--------------------------|-----|`);
    for (const m of pvModels) {
      const s = pv.per_model_composite[m];
      lines.push(`| ${modelLabel(m as ModelId)} | **${s.toFixed(2)} (${pct(s)})** | \`${bar(s)}\` |`);
    }
    lines.push("");
  } else {
    lines.push(`*Not yet collected. See \`server/lib/benchmark/predictive-validity-judge.ts\` for the Phase E judge design.*`);
    lines.push("");
  }

  // ── Part 1B — Task Fulfillment / Predicted User Utility ─────────────────
  const p1b = report.part1b_user_outcome;
  lines.push(`## Part 1B — Task Fulfillment / Predicted User Utility`);
  lines.push("");
  if (!p1b || p1b.status === "NOT_AVAILABLE — PREDATES PART 1B") {
    lines.push(`**Status:** ⏳ NOT_AVAILABLE — PREDATES PART 1B`);
    lines.push("");
    lines.push(`*Historical Part 1B scores are shown only when retained artifacts exist. New runs use \`npm run benchmark\`.*`);
  } else {
    const p1bStatusEmoji: Record<string, string> = {
      "COMPLETE": "✅",
      "INCOMPLETE": "⚠️",
      "INVALID — CALIBRATION FAILED": "❌",
      "INVALID — KEY ACCOUNTING DEFECT": "❌",
    };
    lines.push(`**Status:** ${p1bStatusEmoji[p1b.status] ?? ""} ${p1b.status}`);
    lines.push(`**Run scope:** \`${p1b.run_scope}\`  |  **Publishable:** ${p1b.publishable ? "✅ YES" : "❌ NO"}`);
    lines.push(`**Calibration:** ${p1b.calibration.status} (v${p1b.calibration.version})`);
    lines.push(`**Coverage:** ${p1b.coverage.scored_cells} scored / ${p1b.coverage.expected_cells} expected cells`);
    if (p1b.coverage.disputed_cells > 0) lines.push(`**Gate disputes:** ${p1b.coverage.disputed_cells}`);
    if (p1b.coverage.invalid_provenance_cells > 0) lines.push(`**Invalid provenance:** ${p1b.coverage.invalid_provenance_cells}`);
    // Key accounting defect display
    if (p1b.key_accounting && !p1b.key_accounting.valid) {
      lines.push("");
      lines.push(`> ❌ **PART 1B INVALID — KEY ACCOUNTING DEFECT.** This run is non-publishable. Defective keys:`);
      if (p1b.key_accounting.missing_keys.length > 0) {
        lines.push(`> - **Missing keys** (${p1b.key_accounting.missing_keys.length}): ${p1b.key_accounting.missing_keys.slice(0, 5).join(", ")}${p1b.key_accounting.missing_keys.length > 5 ? " …" : ""}`);
      }
      if (p1b.key_accounting.unexpected_keys.length > 0) {
        lines.push(`> - **Unexpected keys** (${p1b.key_accounting.unexpected_keys.length}): ${p1b.key_accounting.unexpected_keys.slice(0, 5).join(", ")}${p1b.key_accounting.unexpected_keys.length > 5 ? " …" : ""}`);
      }
      if (p1b.key_accounting.duplicate_keys.length > 0) {
        lines.push(`> - **Duplicate keys** (${p1b.key_accounting.duplicate_keys.length}): ${p1b.key_accounting.duplicate_keys.slice(0, 5).join(", ")}${p1b.key_accounting.duplicate_keys.length > 5 ? " …" : ""}`);
      }
      if (p1b.key_accounting.multiply_classified_keys.length > 0) {
        lines.push(`> - **Multiply-classified keys** (${p1b.key_accounting.multiply_classified_keys.length}): ${p1b.key_accounting.multiply_classified_keys.slice(0, 5).join(", ")}${p1b.key_accounting.multiply_classified_keys.length > 5 ? " …" : ""}`);
      }
    }
    lines.push("");
    lines.push(`> Part 1B measures Task Fulfillment / Predicted User Utility using a producer-excluded dual-judge panel. `);
    lines.push(`> Scores are gate-enforced and are NEVER blended with Part 1A (Layer 5) scores.`);
    lines.push("");
    if (!p1b.comparability.comparable) {
      lines.push(`> ❌ **PART 1B NOT COMPARABLE.** Reasons:`);
      for (const r of p1b.comparability.reasons) lines.push(`> - ${r}`);
      lines.push("");
    }
    if (p1b.status === "COMPLETE" || p1b.status === "INCOMPLETE") {
      const p1bModels = Object.keys(p1b.overall_by_model);
      if (p1bModels.length > 0) {
        lines.push(`### Overall — Task Fulfillment / Predicted User Utility`);
        lines.push("");
        lines.push(`| Model | Avg Score | Bar |`);
        lines.push(`|-------|-----------|-----|`);
        for (const model of p1bModels) {
          const s = p1b.overall_by_model[model] ?? 0;
          lines.push(`| ${modelLabel(model as ModelId)} | **${s.toFixed(2)} (${pct(s)})** / 5.00 | \`${bar(s)}\` |`);
        }
        lines.push("");

        lines.push(`### Part 1B by Dimension`);
        lines.push("");
        const p1bDims = ["task_fulfillment", "practical_usefulness", "reasoning_soundness", "specificity_and_next_step", "uncertainty_calibration"];
        lines.push(`| Dimension | ${p1bModels.map((m) => modelLabel(m as ModelId)).join(" | ")} |`);
        lines.push(`|-----------${p1bModels.map(() => "|-------").join("")}|`);
        for (const dim of p1bDims) {
          const dimLabel = dim.replace(/_/g, " ");
          lines.push(`| ${dimLabel} | ${p1bModels.map((m) => {
            const v = p1b.by_model_dimension[m]?.[dim] ?? 0;
            return v > 0 ? `${v.toFixed(2)} (${pct(v)})` : "–";
          }).join(" | ")} |`);
        }
        lines.push("");

        lines.push(`### Gate Pass Rates`);
        lines.push("");
        const gates = ["direct_answer", "required_deliverable", "position", "next_step", "fatal_validity", "material_harm"];
        lines.push(`| Gate | ${p1bModels.map((m) => modelLabel(m as ModelId)).join(" | ")} |`);
        lines.push(`|------${p1bModels.map(() => "|-------").join("")}|`);
        for (const gate of gates) {
          lines.push(`| ${gate.replace(/_/g, " ")} | ${p1bModels.map((m) => {
            const rate = p1b.gate_pass_rate_by_model[m]?.[gate];
            return rate !== undefined ? `${(rate * 100).toFixed(0)}%` : "–";
          }).join(" | ")} |`);
        }
        lines.push("");
      }
    }
  }

  // By dimension
  lines.push(`## Scores by Dimension`);
  lines.push("");
  const dimHeader = `| Dimension | ${allModels.map(modelLabel).join(" | ")} |`;
  const dimSep = `|-----------|${allModels.map(() => "-------").join("|")}|`;
  lines.push(dimHeader);
  lines.push(dimSep);
  for (const d of DIMENSIONS) {
    const dim = RUBRIC_DIMENSIONS.find((r) => r.id === d);
    const dimScores = allModels.map((m) => {
      const s = track1_by_model_dimension[m]?.[d] ?? 0;
      return `${s.toFixed(2)} (${pct(s)})`;
    });
    lines.push(`| ${dim?.label ?? d} | ${dimScores.join(" | ")} |`);
  }
  lines.push("");

  // RESONANCE lead/trail/tie
  lines.push(`## RESONANCE vs Field`);
  lines.push("");
  if (report.resonance_lead_dimensions.length > 0) {
    const labels = report.resonance_lead_dimensions.map(
      (d) => RUBRIC_DIMENSIONS.find((r) => r.id === d)?.label ?? d
    );
    lines.push(`**Leads** (>0.2 above best competitor): ${labels.join(", ")}`);
  }
  if (report.resonance_trail_dimensions.length > 0) {
    const labels = report.resonance_trail_dimensions.map(
      (d) => RUBRIC_DIMENSIONS.find((r) => r.id === d)?.label ?? d
    );
    lines.push(`**Trails** (>0.2 below best competitor): ${labels.join(", ")}`);
  }
  if (report.resonance_tie_dimensions.length > 0) {
    const labels = report.resonance_tie_dimensions.map(
      (d) => RUBRIC_DIMENSIONS.find((r) => r.id === d)?.label ?? d
    );
    lines.push(`**Ties** (within 0.2): ${labels.join(", ")}`);
  }
  lines.push("");

  // By domain
  lines.push(`## Scores by Domain`);
  lines.push("");
  const domHeader = `| Domain | ${allModels.map(modelLabel).join(" | ")} |`;
  const domSep = `|--------|${allModels.map(() => "-------").join("|")}|`;
  lines.push(domHeader);
  lines.push(domSep);
  for (const dom of domains) {
    const domScores = allModels.map((m) => {
      const s = track1_by_model_domain[m]?.[dom] ?? 0;
      return s > 0 ? `${s.toFixed(2)} (${pct(s)})` : "–";
    });
    lines.push(`| ${domainLabel(dom)} | ${domScores.join(" | ")} |`);
  }
  lines.push("");

  // Coverage
  const validScores = effectiveScores.filter((s) => !s.scoring_error);
  const errors = effectiveScores.filter((s) => s.scoring_error);
  const coverage = report.coverage;
  lines.push(`## Coverage`);
  lines.push(`- Expected matrix: ${report.fixture_count} fixtures × ${allModels.length} models = ${coverage?.expected_cells ?? report.fixture_count * allModels.length} cells`);
  lines.push(`- Valid scores: ${coverage?.scored_cells ?? validScores.length} / ${coverage?.expected_cells ?? report.fixture_count * allModels.length}`);
  if (coverage && coverage.excluded_cells > 0) lines.push(`- Execution exclusions (failed/withheld/non-public): ${coverage.excluded_cells}`);
  if (coverage && coverage.missing_cells > 0) lines.push(`- Missing or unscored cells: ${coverage.missing_cells}`);
  if (errors.length > 0) {
    lines.push(`- Scoring errors: ${errors.length}`);
    for (const e of errors.slice(0, 5)) {
      lines.push(`  - ${e.model} × ${e.fixture_id}: ${e.scoring_error}`);
    }
  }
  lines.push("");
  lines.push(`---`);
  lines.push(`*Historical read-only report. New authoritative runs use \`npm run benchmark\`.*`);
  lines.push(`*Do not collect new outputs with retired legacy collectors.*`);

  return lines.join("\n");
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  _initDirectories();
  ensureDir(OUTPUT_DIR);

  const scores = loadScores();
  const manifest = loadRunManifest();
  console.log(`\n═══ RESONANCE Competitive Benchmark — Report Generation ═══`);
  console.log(`Loaded ${scores.length} score records from ${SCORES_DIR}`);

  if (scores.length === 0) {
    console.warn("No retained legacy scores found. This historical reader does not collect or score new outputs.");
    process.exit(1);
  }

  const report = buildReport(scores, COMPETITIVE_FIXTURES, manifest);
  const markdown = buildMarkdown(report, scores);

  const jsonPath = path.join(OUTPUT_DIR, "competitive-report.json");
  const mdPath = path.join(OUTPUT_DIR, "COMPETITIVE-REPORT.md");

  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  fs.writeFileSync(mdPath, markdown);

  // Part 1B key accounting defect → hard exit. Any missing/unexpected/duplicate/
  // multiply-classified key means Part 1B is non-publishable and must not be used.
  if (!report.part1b?.key_accounting?.valid) {
    console.error("\n✗ Part 1B INVALID — key accounting defect. Report MUST NOT be used for rankings or baseline deltas.");
    const ka = report.part1b?.key_accounting as {
      missing_keys?: string[]; unexpected_keys?: string[]; duplicate_keys?: string[]; multiply_classified_keys?: string[];
    } | undefined;
    if (ka?.missing_keys?.length) console.error(`  missing: ${ka.missing_keys.join(", ")}`);
    if (ka?.unexpected_keys?.length) console.error(`  unexpected: ${ka.unexpected_keys.join(", ")}`);
    if (ka?.duplicate_keys?.length) console.error(`  duplicate: ${ka.duplicate_keys.join(", ")}`);
    if (ka?.multiply_classified_keys?.length) console.error(`  multiply-classified: ${ka.multiply_classified_keys.join(", ")}`);
    process.exit(1);
  }

  if (!report.comparability?.comparable) {
    console.error("\n✗ Competitive comparison rejected:");
    for (const reason of report.comparability?.reasons ?? ["unknown panel-integrity failure"]) {
      console.error(`  - ${reason}`);
    }
    console.error("The diagnostic report was written, but it MUST NOT be used for rankings or baseline deltas.");
    process.exitCode = 1;
  }

  console.log(`\n✓ competitive-report.json → ${path.resolve(jsonPath)}`);
  console.log(`✓ COMPETITIVE-REPORT.md   → ${path.resolve(mdPath)}`);
  console.log(`\nOverall scores:`);
  for (const model of report.model_ids as ModelId[]) {
    const s = report.track1_overall[model] ?? 0;
    console.log(`  ${modelLabel(model).padEnd(22)} ${s.toFixed(2)} (${pct(s)}) / 5.00`);
  }
  console.log("");
}

// Guard: only run CLI when invoked directly, not when imported by tests.
const _thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] === _thisFile || process.argv[1]?.replace(/\.(js)$/, ".ts") === _thisFile) {
  main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
}
