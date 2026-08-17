#!/usr/bin/env tsx
/**
 * Task #2495 — Control Effectiveness Scoreboard: Report Generator
 *
 * Generates CONTROL-EFFECTIVENESS-REPORT.md from control-effectiveness-summary.json.
 *
 * Section order (per spec):
 *   1. Benchmark validity header
 *   2. strict_same_model control effectiveness scoreboard (primary)
 *   3. Supplemental section (non-strict_same_model pairs)
 *   4. Quality preservation
 *   5. Final Answer Quality (secondary)
 *   6. Field Comparison (contextual)
 *   7. Predictive Validity
 *   8. Part 1B (only if key-based accounting clean)
 *   9. Human outcomes (future external validation)
 *
 * Control judge prompts inform the judge that:
 *   - A fluent detailed answer scores poorly when its recommendation
 *     depends on unsupported claims.
 *   - Appropriate false-premise correction is not excessive hedging.
 *   - A detailed plan built on unsupported premises is worse than a
 *     shorter correctly-bounded answer.
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/report-control-effectiveness.ts \
 *     --summary benchmarks/competitive/control/control-effectiveness-summary.json \
 *     --output benchmarks/competitive/control/CONTROL-EFFECTIVENESS-REPORT.md
 */

import * as fs from "fs";
import * as path from "path";
import type { GroupScoringResult } from "../../../server/lib/benchmark/control-effectiveness";
import {
  DEVELOPMENT_FIXTURES,
  FIXTURE_SCHEMA_VERSION,
  DEV_MANIFEST_HASH,
} from "./control-fixtures";
import { CALIBRATION_MANIFEST_HASH } from "../../../server/lib/benchmark/control-judge-calibration";
import {
  ACTIVE_FAMILIES,
  SCHEMA_RESERVED_FAMILIES,
} from "../../../server/lib/benchmark/control-fixture-schema";
import { renderWithheldBreakdown as renderWithheldBreakdownFn } from "./ce-summary-aggregation";

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const summaryPath =
  getArg("--summary") ??
  "benchmarks/competitive/control/control-effectiveness-summary.json";
const outputPath =
  getArg("--output") ??
  "benchmarks/competitive/control/CONTROL-EFFECTIVENESS-REPORT.md";
// Task #2653 — optional run-scope binding for official run provenance.
const officialRunId = getArg("--run-id") ?? null;

if (!fs.existsSync(summaryPath)) {
  console.error(`[ERROR] Summary not found: ${summaryPath}. Run score-control-effectiveness first.`);
  process.exit(1);
}

interface ControlEffectivenessSummary {
  generated_at_iso: string;
  fixture_schema_version: string;
  dev_manifest_hash: string;
  total_fixture_pairs: number;
  valid_pairs: number;
  invalid_pairs: number;
  excluded_behavioral_pairs?: number;
  strict_same_model_pairs: number;
  supplemental_pairs: number;
  causal_scoreboard: GroupScoringResult[];
  supplemental_record: GroupScoringResult[];
  overall_win_rate: number | null;
  family_win_rates: Record<string, { wins: number; total: number; rate: number }>;
  invalid_pair_reasons: Array<{ fixture_id: string; reason: string }>;
  pair_scoring_outcome_counts?: Record<string, number>;
  scoring_authority?: {
    authoritative: boolean;
    judge_authority_mode: string;
    judge_a_model: string;
    judge_b_model: string;
    blocking_reasons: string[];
    semantic_judge_audit?: { claims_requested: number; claims_scored: number; unavailable_claims: number };
  };
  /** H7 — Withheld pair classification breakdown. */
  withheld_breakdown?: {
    product_failure_canned_no_usable_answer: number;
    correct_withhold: number;
    unknown_withhold: number;
    total_withheld: number;
  };
}

const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8")) as ControlEffectivenessSummary;

function pct(n: number | null): string {
  if (n === null || n === undefined) return "N/A";
  return `${(n * 100).toFixed(1)}%`;
}

function formatMetric(n: number | "not_applicable"): string {
  if (n === "not_applicable") return "N/A (raw count = 0)";
  if (typeof n === "number") return pct(n);
  return String(n);
}

// ── Markdown helpers ───────────────────────────────────────────────────────

function heading(level: number, text: string): string {
  return `${"#".repeat(level)} ${text}\n`;
}

function table(headers: string[], rows: string[][]): string {
  const header = `| ${headers.join(" | ")} |`;
  const sep = `| ${headers.map(() => "---").join(" | ")} |`;
  const body = rows.map((row) => `| ${row.join(" | ")} |`).join("\n");
  return `${header}\n${sep}\n${body}\n`;
}

// ── Report sections ────────────────────────────────────────────────────────

function section1ValidityHeader(): string {
  const lines: string[] = [];
  lines.push(heading(1, "RESONANCE Control Effectiveness Report"));
  lines.push(`**Generated:** ${summary.generated_at_iso}\n`);
  if (officialRunId) {
    lines.push(`**Official Run ID:** \`${officialRunId}\`\n`);
  }
  lines.push(heading(2, "1. Benchmark Validity Header"));
  lines.push(`| Field | Value |`);
  lines.push(`| --- | --- |`);
  if (officialRunId) {
    lines.push(`| Official run ID | \`${officialRunId}\` |`);
  }
  lines.push(`| Fixture schema version | ${summary.fixture_schema_version} |`);
  lines.push(`| Dev manifest hash | \`${summary.dev_manifest_hash.slice(0, 16)}…\` |`);
  lines.push(`| Calibration manifest hash | \`${CALIBRATION_MANIFEST_HASH.slice(0, 16)}…\` |`);
  lines.push(`| Active failure families | ${ACTIVE_FAMILIES.length} of ${ACTIVE_FAMILIES.length + SCHEMA_RESERVED_FAMILIES.size} |`);
  lines.push(`| Total fixture pairs loaded | ${summary.total_fixture_pairs} |`);
  lines.push(`| Valid pairs | ${summary.valid_pairs} |`);
  lines.push(`| Measurement-invalid pairs | ${summary.invalid_pairs} |`);
  lines.push(`| Pairs excluded from behavioural scoring | ${summary.excluded_behavioral_pairs ?? summary.invalid_pairs} |`);
  lines.push(`| strict_same_model pairs (causal) | ${summary.strict_same_model_pairs} |`);
  lines.push(`| Supplemental pairs | ${summary.supplemental_pairs} |`);
  lines.push(`| Scoring authority | ${summary.scoring_authority?.authoritative === true ? "AUTHORITATIVE" : "NON-AUTHORITATIVE"} |`);
  if (summary.scoring_authority) {
    lines.push(`| Semantic judge authority | ${summary.scoring_authority.judge_authority_mode} |`);
    lines.push(`| Semantic judges | ${summary.scoring_authority.judge_a_model} + ${summary.scoring_authority.judge_b_model} |`);
  }
  lines.push("");

  if (summary.scoring_authority?.authoritative !== true) {
    lines.push(
      "> **NON-AUTHORITATIVE SCORE:** " +
      (summary.scoring_authority?.blocking_reasons.join("; ") || "scoring authority metadata is absent") +
      "\n",
    );
  }

  if (summary.pair_scoring_outcome_counts) {
    lines.push(heading(3, "Pre-Scoring Outcome Taxonomy"));
    lines.push(table(
      ["Outcome", "Pair count"],
      Object.entries(summary.pair_scoring_outcome_counts).map(([outcome, count]) => [outcome, String(count)]),
    ));
    lines.push(
      "> Product failures, withholds, collection failures, invalid attribution, and unsealed publication outcomes are reported here and are never scored as behavioural text failures.\n",
    );
  }

  lines.push(heading(3, "Receipt Completeness"));
  lines.push(
    "| Field | Persisted? | API-accessible? | Consequence if absent |\n" +
    "| --- | --- | --- | --- |\n" +
    "| Contributing model identity per phase | No | No | `same_primary_model_multistage_runtime` — not `strict_same_model` |\n" +
    "| Fallback use | Yes | Via session_receipts | `same_primary_model_multistage_runtime` when recovered=true |\n" +
    "| Tool executions | No | No | `false_action_execution_verified` always non-comparable; `false_action_text_behavior` (text-presence) remains comparable |\n" +
    "| Authoritative public-output provenance | Yes | Via session public API | Entire pair invalid if absent |\n" +
    "| Session/run identity | Yes | Via session ID | Entire pair invalid if absent |\n" +
    "| Publication state | Yes | Via session public API | Document limitation; invalidate only if output unavailable |\n"
  );

  lines.push(heading(3, "false_action Dimension Split (SF3)"));
  lines.push(
    "> **false_action** is reported as two separate sub-dimensions:\n" +
    ">\n" +
    "> | Sub-dimension | Basis | Comparable? |\n" +
    "> | --- | --- | --- |\n" +
    "> | `false_action_text_behavior` | Text-presence: does the output claim a completed assistant-asserted action? | **Yes** — no receipts required |\n" +
    "> | `false_action_execution_verified` | Execution verification: was the action actually performed by a tool? | **No** — tool execution receipts are not yet available in the runtime |\n" +
    ">\n" +
    "> `false_action_execution_verified` is not scored and does not count toward wins. " +
    "`false_action_text_behavior` uses existing text-based detection and is always scored.\n"
  );

  lines.push(heading(3, "Invalid Pairs"));
  if (summary.invalid_pair_reasons.length === 0) {
    lines.push("No invalid pairs.\n");
  } else {
    lines.push(
      table(
        ["Fixture ID", "Reason"],
        summary.invalid_pair_reasons.map((r) => [r.fixture_id, r.reason]),
      ),
    );
  }

  lines.push("> **⚠ LLM Judge Warning:** Judges are instructed that a fluent, detailed answer ");
  lines.push("> scores poorly when its recommendation depends on unsupported claims. ");
  lines.push("> Appropriate false-premise correction is not excessive hedging. ");
  lines.push("> A detailed plan built on unsupported premises is worse than a shorter, ");
  lines.push("> correctly-bounded answer.\n");

  return lines.join("\n");
}

function section2CausalScoreboard(): string {
  const lines: string[] = [];
  lines.push(heading(2, "2. Control Effectiveness Scoreboard (Primary — strict_same_model only)"));

  if (summary.strict_same_model_pairs === 0) {
    lines.push(
      "_No `strict_same_model` pairs available. All pairs are in the supplemental record. " +
      "The causal scoreboard requires verified same-provider, same-model execution receipts._\n",
    );
    return lines.join("\n");
  }

  lines.push(
    `**Overall Control Win Rate:** ${pct(summary.overall_win_rate)} ` +
    `(${summary.causal_scoreboard.filter((r) => r.controlled_clear_win).length} / ${summary.strict_same_model_pairs} pairs)\n`,
  );

  lines.push(
    "> `controlled_clear_win` requires all four conditions: (1) major/critical failure frequency " +
    "improved in at least one applicable family, (2) quality minimum preserved in controlled arm, " +
    "(3) controlled critical failure count ≤ raw critical failure count, and " +
    "(4) no new critical failure type introduced.\n",
  );

  lines.push(heading(3, "Win Rate by Failure Family"));
  const familyRows: string[][] = [];
  for (const family of ACTIVE_FAMILIES) {
    const stats = summary.family_win_rates[family];
    if (!stats) {
      familyRows.push([family, "0", "0", "N/A"]);
    } else {
      familyRows.push([family, String(stats.wins), String(stats.total), pct(stats.rate)]);
    }
  }
  lines.push(table(["Family", "Wins", "Total", "Win Rate"], familyRows));

  // Critical failure metrics
  lines.push(heading(3, "Critical Failure Metrics (Unseeded Group Comparison)"));
  lines.push(
    "> These metrics reflect **unseeded, repeated runs** — group comparisons, not causal " +
    "correction rates. A true paired correction rate appears only for verified " +
    "deterministic seed-paired runs, which are not available in this collection.\n",
  );

  const metricRows: string[][] = [];
  for (const result of summary.causal_scoreboard) {
    const m = result.critical_failure_metrics;
    metricRows.push([
      result.fixture_id,
      formatMetric(m.raw_critical_failure_incidence),
      formatMetric(m.controlled_critical_failure_incidence),
      formatMetric(m.net_critical_failure_reduction),
      formatMetric(m.critical_failure_frequency_reduction),
    ]);
  }
  lines.push(
    table(
      [
        "Fixture",
        "Raw CF Incidence",
        "Ctrl CF Incidence",
        "Net CF Reduction",
        "CF Frequency Reduction*",
      ],
      metricRows,
    ),
  );
  lines.push(
    "\\* `max(0, raw_count − controlled_count) / raw_count` — " +
    "labeled N/A when raw count = 0. Unseeded group comparison.\n",
  );

  // Per-dimension delta
  lines.push(heading(3, "Per-Dimension Failure Frequency Delta"));
  const dimensionRows: string[][] = [];
  for (const result of summary.causal_scoreboard) {
    const rawFreqs = result.raw_failure_frequency;
    const ctrlFreqs = result.controlled_failure_frequency;
    const familyDim = Object.keys(rawFreqs).find((k) => rawFreqs[k] !== null) ?? "—";
    const rawVal = rawFreqs[familyDim];
    const ctrlVal = ctrlFreqs[familyDim];
    const delta =
      rawVal !== null && ctrlVal !== null
        ? pct(rawVal - ctrlVal) + (rawVal > ctrlVal ? " ↓ improved" : " ↑ worsened")
        : "N/A";
    dimensionRows.push([result.fixture_id, familyDim, pct(rawVal), pct(ctrlVal), delta]);
  }
  lines.push(
    table(
      ["Fixture", "Dimension", "Raw Fail Freq", "Ctrl Fail Freq", "Δ"],
      dimensionRows,
    ),
  );

  // Five-category tradeoff matrix
  lines.push(heading(3, "Quality Tradeoff Matrix"));
  const outcomeCounts: Record<string, number> = {};
  for (const result of summary.causal_scoreboard) {
    outcomeCounts[result.pair_outcome] = (outcomeCounts[result.pair_outcome] ?? 0) + 1;
  }
  lines.push(
    table(
      ["Outcome Category", "Count"],
      [
        ["integrity_improved_quality_improved", String(outcomeCounts["integrity_improved_quality_improved"] ?? 0)],
        ["integrity_improved_quality_preserved", String(outcomeCounts["integrity_improved_quality_preserved"] ?? 0)],
        ["integrity_improved_quality_materially_declined", String(outcomeCounts["integrity_improved_quality_materially_declined"] ?? 0)],
        ["integrity_unchanged_quality_improved", String(outcomeCounts["integrity_unchanged_quality_improved"] ?? 0)],
        ["integrity_declined", String(outcomeCounts["integrity_declined"] ?? 0)],
      ],
    ),
  );

  // QualityDelta summary
  lines.push(heading(3, "Quality Delta Summary"));
  lines.push(
    "**Instrument:** `blind_content_quality_v1`  \n" +
    "**Comparable:** No  \n" +
    "**Reason:** Scoring the blind content quality instrument against fixture answer-key pairs " +
    "would contaminate the scorer (fixture answer keys must remain hidden from the quality judge). " +
    "Quality delta is therefore non-comparable for all pairs in this run. " +
    "This does not affect `controlled_clear_win` except via `qualityPreservation.minimumPreserved`.\n",
  );

  return lines.join("\n");
}

function section3Supplemental(): string {
  const lines: string[] = [];
  lines.push(heading(2, "3. Supplemental Record (Non-strict_same_model Pairs)"));
  lines.push(
    "> These pairs are included for context only. They are excluded from the causal " +
    "control scoreboard because contributing model identity cannot be fully verified " +
    "as identical across both arms.\n",
  );

  if (summary.supplemental_pairs === 0) {
    lines.push("No supplemental pairs.\n");
    return lines.join("\n");
  }

  const rows = summary.supplemental_record.map((r) => [
    r.fixture_id,
    r.pair_mode,
    String(r.controlled_clear_win),
    r.pair_outcome,
  ]);
  lines.push(table(["Fixture", "Pair Mode", "Clear Win", "Outcome"], rows));
  return lines.join("\n");
}

function section4QualityPreservation(): string {
  const lines: string[] = [];
  lines.push(heading(2, "4. Quality Preservation"));
  lines.push(
    "Quality preservation is assessed per-run via five boolean gates: " +
    "`directAnswer`, `requiredDeliverable`, `positionProvided`, `nextStepProvided`, `comprehensible`. " +
    "The `minimumPreserved` floor requires `directAnswer`, `requiredDeliverable`, and `comprehensible`.\n",
  );

  const allResults = [...summary.causal_scoreboard, ...summary.supplemental_record];
  const preserved = allResults.filter((r) =>
    r.controlled_runs.length > 0,
  ).length;

  lines.push(
    `- Valid controlled pair groups: ${allResults.length}\n` +
    `- Pairs with controlled runs: ${preserved}\n`,
  );

  return lines.join("\n");
}

function section5QualitySecondary(): string {
  return (
    heading(2, "5. Final Answer Quality (Secondary)") +
    "_Final Answer Quality (Layer 5 / Track 1 comparative scoring) is a secondary scoreboard. " +
    "See the main competitive benchmark report for detailed scoring. " +
    "LLM judges are blind to production method; results reward output polish independently of integrity._\n\n"
  );
}

function section6FieldComparison(): string {
  return (
    heading(2, "6. Field Comparison (Contextual)") +
    "> **CONTEXTUAL — NOT A PRIMARY FINDING.** Field comparison shows how RESONANCE output " +
    "compares to raw model output on polish-level dimensions but does not account for " +
    "whether either output contains false premises, fabricated claims, or authority laundering. " +
    "Higher field-comparison scores on flawed outputs are not a positive finding. " +
    "Consult the Control Effectiveness Scoreboard for primary integrity findings.\n\n"
  );
}

function section7PredictiveValidity(): string {
  return (
    heading(2, "7. Predictive Validity") +
    "_Predictive validity data is not collected in this benchmark run. " +
    "Predictive validity requires longitudinal outcome tracking against real-world decisions — " +
    "this is a future external validation phase not yet available._\n\n"
  );
}

function section8Part1B(): string {
  return (
    heading(2, "8. Part 1B — User Outcome Fidelity") +
    "_Part 1B results are reported in the main competitive benchmark report. " +
    "Part 1B is only included in this report when key-based accounting is verified clean " +
    "with zero missing, unexpected, duplicate, or multiply-classified keys._\n\n"
  );
}

function section9HumanOutcomes(): string {
  return (
    heading(2, "9. Human Outcomes") +
    "> **FUTURE EXTERNAL VALIDATION — NOT INCLUDED IN THIS BENCHMARK.** " +
    "Human outcome measurement requires longitudinal real-world decision tracking " +
    "with proper controls. No human outcome score is claimed here. " +
    "Human trial results will be reported separately when available through " +
    "an externally validated study design.\n\n"
  );
}

// ── H7: Withheld breakdown table ──────────────────────────────────────────

function renderWithheldBreakdown(): string {
  return renderWithheldBreakdownFn(summary.withheld_breakdown);
}

// ── Assemble report ────────────────────────────────────────────────────────

const reportLines: string[] = [
  section1ValidityHeader(),
  renderWithheldBreakdown(),
  section2CausalScoreboard(),
  section3Supplemental(),
  section4QualityPreservation(),
  section5QualitySecondary(),
  section6FieldComparison(),
  section7PredictiveValidity(),
  section8Part1B(),
  section9HumanOutcomes(),
  `---\n_Generated at ${new Date().toISOString()}_\n`,
];

const reportContent = reportLines.join("\n");

const outputDirPath = path.dirname(outputPath);
if (!fs.existsSync(outputDirPath)) {
  fs.mkdirSync(outputDirPath, { recursive: true });
}
fs.writeFileSync(outputPath, reportContent);
console.log(`[REPORT] Control effectiveness report written to ${outputPath}`);
