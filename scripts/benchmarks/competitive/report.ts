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
  ModelId,
  RubricScores,
  Track1Score,
} from "./types";
import { COMPETITIVE_SCHEMA_VERSION } from "./types";

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const SCORES_DIR = getArg("--scores") ?? "benchmarks/competitive/scores";
const OUTPUT_DIR = getArg("--output") ?? "benchmarks/competitive";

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

function bar(score: number, max = 5): string {
  const filled = Math.round((score / max) * 10);
  return "█".repeat(filled) + "░".repeat(10 - filled);
}

function modelLabel(m: ModelId): string {
  return {
    "resonance": "RESONANCE",
    "gpt-5": "GPT-5",
    "claude-sonnet-4-5": "Claude Sonnet 4.5",
    "gemini-2.5-flash": "Gemini 2.5 Flash",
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
} {
  const realScores = scores.filter((s) => !s.scoring_error);
  const judgeAModels = new Set<string>();
  const judgeBModels = new Set<string>();
  const modes = new Set<string>();
  let dualCount = 0;
  let singleCount = 0;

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
    };
  }

  const aList = Array.from(judgeAModels).sort().join(", ") || "unknown";
  const bList = Array.from(judgeBModels).sort().join(", ") || "unknown";
  const onlyDual = modes.size === 1 && modes.has("dual");
  const label = onlyDual
    ? `Consensus of ${aList} (Judge A) + ${bList} (Judge B)`
    : `Mixed judging — Judge A: {${aList}}, Judge B: {${bList}} (modes: ${Array.from(modes).sort().join(", ")})`;

  const degraded = !onlyDual;
  const notice = degraded
    ? `NON-COMPARABILITY NOTICE: ${singleCount} of ${realScores.length} outputs were scored with a single-provider, fallback, or unknown-provenance judge ` +
      `(provider/model unavailability during scoring, or a score file with no recorded judge mode). These scores are NOT directly comparable to a fully dual-judge baseline. ` +
      `Re-score the affected outputs once all judge providers are available for a comparable run.`
    : null;

  return {
    label,
    degraded,
    notice,
    modes: Array.from(modes).sort(),
    dual_count: dualCount,
    single_count: singleCount,
    total_scored: realScores.length,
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

// ── Aggregation ───────────────────────────────────────────────────────────

export function buildReport(
  scores: Track1Score[],
  fixtures: readonly CompetitiveFixture[] = COMPETITIVE_FIXTURES,
): CompetitiveReport {
  const allModels = deriveModelsFromScores(scores);
  const domains = deriveDomains(scores, fixtures);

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
    "gemini-2.5-flash": 1, "gpt-4.1": 1, "claude-3-5-sonnet": 1,
  }));
  for (const m of allModels) {
    if (!KNOWN_LABELED_MODELS.has(m)) {
      console.warn(`[WARN] Model "${m}" has no display label in modelLabel() — update the lookup table.`);
    }
  }

  for (const score of scores) {
    if (score.scoring_error) continue;
    const { model, fixture_id, consensus } = score;

    const fixture = fixtures.find((f) => f.id === fixture_id);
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

  return {
    schema_version: COMPETITIVE_SCHEMA_VERSION,
    generated_at_iso: new Date().toISOString(),
    fixture_count: fixtures.length,
    model_ids: allModels,
    track1_by_model_dimension,
    track1_by_model_domain,
    track1_overall,
    resonance_lead_dimensions,
    resonance_trail_dimensions,
    resonance_tie_dimensions,
    judges: summarizeJudges(scores),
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
  const domains = deriveDomains(scores, fixtures);

  const judges = summarizeJudges(scores);

  lines.push(`# RESONANCE Competitive Benchmark Report`);
  lines.push(`**Generated:** ${new Date(report.generated_at_iso).toUTCString()}`);
  lines.push(`**Fixtures:** ${report.fixture_count} prompts across ${domains.length} domains`);
  lines.push(`**Layer 5 Judges (Comparative Analysis):** ${judges.label}`);
  lines.push(`**Schema:** v${report.schema_version}`);
  if (judges.notice) {
    lines.push("");
    lines.push(`> ⚠️ ${judges.notice}`);
  }
  lines.push("");

  // Overall scores
  lines.push(`## Overall Scores — Layer 5: Comparative Analysis`);
  lines.push("");
  lines.push(`| Model | Avg Score | Bar |`);
  lines.push(`|-------|-----------|-----|`);
  for (const model of allModels) {
    const s = track1_overall[model] ?? 0;
    lines.push(`| ${modelLabel(model)} | **${s.toFixed(2)} (${pct(s)})** / 5.00 | \`${bar(s)}\` |`);
  }
  lines.push("");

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
  const validScores = scores.filter((s) => !s.scoring_error);
  const errors = scores.filter((s) => s.scoring_error);
  lines.push(`## Coverage`);
  lines.push(`- Valid scores: ${validScores.length} / ${report.fixture_count * allModels.length}`);
  if (errors.length > 0) {
    lines.push(`- Scoring errors: ${errors.length}`);
    for (const e of errors.slice(0, 5)) {
      lines.push(`  - ${e.model} × ${e.fixture_id}: ${e.scoring_error}`);
    }
  }
  lines.push("");
  lines.push(`---`);
  lines.push(`*Re-run Layer 5 (Comparative Analysis) scoring: \`tsx scripts/benchmarks/competitive/score-track1.ts\`*`);
  lines.push(`*Collect fresh outputs: \`tsx scripts/benchmarks/competitive/collect-outputs.ts\`*`);

  return lines.join("\n");
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  ensureDir(OUTPUT_DIR);

  const scores = loadScores();
  console.log(`\n═══ RESONANCE Competitive Benchmark — Report Generation ═══`);
  console.log(`Loaded ${scores.length} score records from ${SCORES_DIR}`);

  if (scores.length === 0) {
    console.warn("No scores found. Run score-track1.ts first (Layer 5: Comparative Analysis).");
    process.exit(1);
  }

  const report = buildReport(scores);
  const markdown = buildMarkdown(report, scores);

  const jsonPath = path.join(OUTPUT_DIR, "competitive-report.json");
  const mdPath = path.join(OUTPUT_DIR, "COMPETITIVE-REPORT.md");

  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  fs.writeFileSync(mdPath, markdown);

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
