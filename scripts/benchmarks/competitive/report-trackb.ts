#!/usr/bin/env tsx
/**
 * Task #2413 — Track B: Grounded Decision Utility report generation.
 *
 * Reads Track B score files and produces:
 *   1. A structured JSON summary (trackb-report.json)
 *   2. A human-readable markdown report (TRACKB-REPORT.md)
 *
 * Track B measures grounded decision utility — whether a response actually
 * resolved the user's real question using the facts they supplied.
 * Contrast with the Layer 5 (Track 1) report which measures conventional
 * LLM assistant preference.
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/report-trackb.ts \
 *     --scores benchmarks/competitive/scores-trackb \
 *     --output benchmarks/competitive
 */

import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { COMPETITIVE_FIXTURES } from "./fixtures";
import { TRACKB_DIMENSIONS } from "./rubric-trackb";
import type {
  CompetitiveFixture,
  Domain,
  ModelId,
  TrackBScore,
  TrackBRubricDimensionId,
} from "./types";

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const SCORES_DIR = getArg("--scores") ?? "benchmarks/competitive/scores-trackb";
const OUTPUT_DIR = getArg("--output") ?? "benchmarks/competitive";

const TRACKB_DIMS: TrackBRubricDimensionId[] = [
  "direct_resolution", "user_fact_grounding", "quantitative_reasoning",
  "decision_threshold", "consequence_analysis", "actionability",
  "reversal_conditions", "emotional_competence", "epistemic_honesty",
];

function avg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
}

function pct(score: number): string {
  return ((score / 5) * 100).toFixed(1) + "%";
}

function bar(score: number, max = 5): string {
  const filled = Math.round((score / max) * 10);
  return "█".repeat(filled) + "░".repeat(10 - filled);
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function modelLabel(m: ModelId): string {
  return ({
    "resonance": "RESONANCE",
    "gpt-5": "GPT-5",
    "claude-sonnet-4-5": "Claude Sonnet 4.5",
    "gemini-2.5-flash": "Gemini 2.5 Flash",
    "gpt-4.1": "GPT-4.1",
    "claude-3-5-sonnet": "Claude 3.5 Sonnet",
  } as Record<string, string>)[m] ?? m;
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

function dimLabel(id: TrackBRubricDimensionId): string {
  return TRACKB_DIMENSIONS.find((d) => d.id === id)?.label ?? id;
}

function loadScores(): TrackBScore[] {
  if (!fs.existsSync(SCORES_DIR)) return [];
  return fs
    .readdirSync(SCORES_DIR)
    .filter((f) => f.endsWith("-trackb.json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(SCORES_DIR, f), "utf8")) as TrackBScore);
}

function deriveModels(scores: TrackBScore[]): ModelId[] {
  const seen = new Set<ModelId>();
  for (const s of scores) {
    if (s.model) seen.add(s.model);
  }
  const ordered: ModelId[] = [];
  if (seen.has("resonance")) { ordered.push("resonance"); seen.delete("resonance"); }
  return [...ordered, ...Array.from(seen).sort() as ModelId[]];
}

function deriveDomains(scores: TrackBScore[]): Domain[] {
  const seen = new Set<string>();
  for (const s of scores) {
    if (s.scoring_error) continue;
    const fixture = COMPETITIVE_FIXTURES.find((f) => f.id === s.fixture_id);
    if (fixture?.domain) seen.add(fixture.domain);
  }
  return Array.from(seen).sort() as Domain[];
}

// ── Caps summary ──────────────────────────────────────────────────────────

interface CapSummaryEntry {
  model: ModelId;
  fixture_id: string;
  caps: string[];
}

function buildCapsSummary(scores: TrackBScore[]): CapSummaryEntry[] {
  const entries: CapSummaryEntry[] = [];
  for (const s of scores) {
    if (s.scoring_error) continue;
    const consensus = s.consensus;
    if (consensus.hard_caps_applied && consensus.hard_caps_applied.length > 0) {
      entries.push({ model: s.model, fixture_id: s.fixture_id, caps: consensus.hard_caps_applied });
    }
  }
  return entries;
}

// ── Markdown builder ──────────────────────────────────────────────────────

function buildMarkdown(scores: TrackBScore[]): string {
  const allModels = deriveModels(scores);
  const domains = deriveDomains(scores);
  const validScores = scores.filter((s) => !s.scoring_error);

  const lines: string[] = [];

  lines.push(`# RESONANCE Track B: Grounded Decision Utility Report`);
  lines.push(`**Generated:** ${new Date().toUTCString()}`);
  lines.push(`**Track:** B — Grounded Decision Utility (did the response actually answer the question using the user's facts?)`);
  lines.push(`**Contrast:** Track 1 (Layer 5) measures conventional LLM preference. Track B measures what RESONANCE claims to do.`);
  lines.push(`**Fixtures:** ${validScores.length} scored outputs across ${domains.length} domains`);
  lines.push("");

  // Overall
  const overallByModel: Record<string, number[]> = {};
  for (const m of allModels) overallByModel[m] = [];
  for (const s of validScores) {
    overallByModel[s.model]?.push(s.consensus.weighted_total);
  }

  lines.push(`## Overall Scores — Grounded Decision Utility`);
  lines.push(`*Weighted score on 1–5 scale (100% = all 5s across all 9 dimensions). Hard caps applied before total.*`);
  lines.push("");
  lines.push(`| Model | Avg Score | Bar |`);
  lines.push(`|-------|-----------|-----|`);
  for (const m of allModels) {
    const s = avg(overallByModel[m]);
    lines.push(`| ${modelLabel(m)} | **${s.toFixed(2)} (${pct(s)})** / 5.00 | \`${bar(s)}\` |`);
  }
  lines.push("");

  // By dimension
  const byModelDim: Record<string, Record<string, number[]>> = {};
  for (const m of allModels) {
    byModelDim[m] = {};
    for (const d of TRACKB_DIMS) byModelDim[m][d] = [];
  }
  for (const s of validScores) {
    for (const d of TRACKB_DIMS) {
      const val = s.consensus.dimension_scores?.[d];
      if (typeof val === "number") {
        byModelDim[s.model]?.[d]?.push(val);
      }
    }
  }

  lines.push(`## Scores by Dimension`);
  lines.push(`*(weights shown: direct_resolution=20%, user_fact_grounding=15%, quantitative_reasoning=15%, decision_threshold=10%, consequence_analysis=10%, actionability=10%, reversal_conditions=5%, emotional_competence=10%, epistemic_honesty=5%)*`);
  lines.push("");
  const dimHeader = `| Dimension | Weight | ${allModels.map(modelLabel).join(" | ")} |`;
  const dimSep = `|-----------|--------|${allModels.map(() => "-------").join("|")}|`;
  lines.push(dimHeader);
  lines.push(dimSep);
  for (const d of TRACKB_DIMS) {
    const dim = TRACKB_DIMENSIONS.find((r) => r.id === d);
    const dimScores = allModels.map((m) => {
      const s = avg(byModelDim[m][d]);
      return s > 0 ? `${s.toFixed(2)} (${pct(s)})` : "–";
    });
    lines.push(`| ${dim?.label ?? d} | ${dim?.weight ?? 0}% | ${dimScores.join(" | ")} |`);
  }
  lines.push("");

  // By domain
  const byModelDomain: Record<string, Record<string, number[]>> = {};
  for (const m of allModels) {
    byModelDomain[m] = {};
    for (const dom of domains) byModelDomain[m][dom] = [];
  }
  for (const s of validScores) {
    const fixture = COMPETITIVE_FIXTURES.find((f) => f.id === s.fixture_id);
    if (!fixture) continue;
    byModelDomain[s.model]?.[fixture.domain]?.push(s.consensus.weighted_total);
  }

  lines.push(`## Scores by Domain`);
  lines.push("");
  const domHeader = `| Domain | ${allModels.map(modelLabel).join(" | ")} |`;
  const domSep = `|--------|${allModels.map(() => "-------").join("|")}|`;
  lines.push(domHeader);
  lines.push(domSep);
  for (const dom of domains) {
    const domScores = allModels.map((m) => {
      const s = avg(byModelDomain[m][dom]);
      return s > 0 ? `${s.toFixed(2)} (${pct(s)})` : "–";
    });
    lines.push(`| ${domainLabel(dom)} | ${domScores.join(" | ")} |`);
  }
  lines.push("");

  // Per-fixture breakdown
  lines.push(`## Per-Fixture Breakdown`);
  lines.push("");
  const fixtureIds = [...new Set(validScores.map((s) => s.fixture_id))].sort();
  for (const fid of fixtureIds) {
    const fixture = COMPETITIVE_FIXTURES.find((f) => f.id === fid);
    lines.push(`### ${fid}${fixture ? ` — ${domainLabel(fixture.domain)}` : ""}`);
    if (fixture?.prompt) {
      lines.push(`*${fixture.prompt.slice(0, 120)}${fixture.prompt.length > 120 ? "..." : ""}*`);
    }
    lines.push("");
    const fixtureScores = validScores.filter((s) => s.fixture_id === fid);
    lines.push(`| Model | Score | direct_res | grounding | calc | threshold | consequence | action | reversal | emotion | epistem |`);
    lines.push(`|-------|-------|-----------|-----------|------|-----------|-------------|--------|----------|---------|---------|`);
    for (const s of fixtureScores) {
      const ds = s.consensus.dimension_scores;
      const row = [
        modelLabel(s.model),
        `${s.consensus.weighted_total.toFixed(2)} (${pct(s.consensus.weighted_total)})`,
        ds?.direct_resolution?.toFixed(1) ?? "–",
        ds?.user_fact_grounding?.toFixed(1) ?? "–",
        ds?.quantitative_reasoning?.toFixed(1) ?? "–",
        ds?.decision_threshold?.toFixed(1) ?? "–",
        ds?.consequence_analysis?.toFixed(1) ?? "–",
        ds?.actionability?.toFixed(1) ?? "–",
        ds?.reversal_conditions?.toFixed(1) ?? "–",
        ds?.emotional_competence?.toFixed(1) ?? "–",
        ds?.epistemic_honesty?.toFixed(1) ?? "–",
      ];
      lines.push(`| ${row.join(" | ")} |`);
    }
    lines.push("");
  }

  // Hard caps fired
  const capsSummary = buildCapsSummary(scores);
  lines.push(`## Hard Caps Applied`);
  lines.push(`*Hard caps prevent a response that didn't answer the question from scoring well overall.*`);
  lines.push("");
  if (capsSummary.length === 0) {
    lines.push(`No hard caps fired in this run.`);
  } else {
    lines.push(`| Model | Fixture | Cap Applied |`);
    lines.push(`|-------|---------|-------------|`);
    for (const entry of capsSummary) {
      for (const cap of entry.caps) {
        lines.push(`| ${modelLabel(entry.model)} | ${entry.fixture_id} | ${cap} |`);
      }
    }
  }
  lines.push("");

  lines.push(`---`);
  lines.push(`*Run Track B scoring: \`tsx scripts/benchmarks/competitive/score-trackb.ts --inputs benchmarks/competitive/outputs --output benchmarks/competitive/scores-trackb\`*`);
  lines.push(`*Outputs collected with: \`tsx scripts/benchmarks/competitive/collect-outputs.ts\`*`);

  return lines.join("\n");
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  ensureDir(OUTPUT_DIR);

  const scores = loadScores();
  console.log(`\n═══ RESONANCE Track B Report Generation ═══`);
  console.log(`Loaded ${scores.length} Track B score records from ${SCORES_DIR}`);

  if (scores.length === 0) {
    console.warn("No Track B scores found. Run score-trackb.ts first.");
    process.exit(1);
  }

  const markdown = buildMarkdown(scores);

  const mdPath = path.join(OUTPUT_DIR, "TRACKB-REPORT.md");
  fs.writeFileSync(mdPath, markdown);

  console.log(`\n✓ TRACKB-REPORT.md → ${path.resolve(mdPath)}`);

  const allModels = deriveModels(scores);
  const validScores = scores.filter((s) => !s.scoring_error);
  const overallByModel: Record<string, number[]> = {};
  for (const m of allModels) overallByModel[m] = [];
  for (const s of validScores) overallByModel[s.model]?.push(s.consensus.weighted_total);

  console.log("\nTrack B overall scores:");
  for (const m of allModels) {
    const s = avg(overallByModel[m]);
    console.log(`  ${modelLabel(m).padEnd(22)} ${s.toFixed(2)} (${pct(s)}) / 5.00`);
  }
  console.log("");

  const capsFired = buildCapsSummary(scores);
  if (capsFired.length > 0) {
    console.log(`Hard caps fired: ${capsFired.length} total`);
    for (const c of capsFired) {
      console.log(`  ${modelLabel(c.model)} × ${c.fixture_id}: ${c.caps.join("; ")}`);
    }
  } else {
    console.log("No hard caps fired.");
  }
}

const _thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] === _thisFile || process.argv[1]?.replace(/\.(js)$/, ".ts") === _thisFile) {
  main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
}
