#!/usr/bin/env tsx
/**
 * Task #2495 — Control Effectiveness Scoreboard: Scoring Script
 *
 * Loads collected pair groups → validates provenance → scores claim integrity
 * per repetition → scores control gates per repetition → computes per-group
 * failure rates → classifies pair_mode → applies controlled_clear_win →
 * computes four critical-failure metrics and five-category tradeoff matrix →
 * writes per-pair artifacts → writes control-effectiveness-summary.json.
 *
 * Only strict_same_model pairs enter the causal scoreboard record;
 * others go to the supplemental record.
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/score-control-effectiveness.ts \
 *     --pairs benchmarks/competitive/control/pairs \
 *     --output benchmarks/competitive/control
 */

import * as fs from "fs";
import * as path from "path";
import { DEVELOPMENT_FIXTURES, HELD_OUT_FIXTURES, FIXTURE_SCHEMA_VERSION, DEV_MANIFEST_HASH } from "./control-fixtures";
import type { ControlBenchmarkFixture } from "../../../server/lib/benchmark/control-fixture-schema";
import type { ControlPairOutput } from "./types";
import {
  scoreClaimIntegrity,
  buildQualityDelta,
} from "../../../server/lib/benchmark/claim-integrity-scorer";
import { scoreControlGates } from "../../../server/lib/benchmark/control-gate-scorer";
import {
  scoreControlPairGroup,
  scoreDimensionsFromGate,
  CONTROL_EFFECTIVENESS_DIMENSIONS,
} from "../../../server/lib/benchmark/control-effectiveness";
import type { ScoredRun, GroupScoringResult } from "../../../server/lib/benchmark/control-effectiveness";

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const pairsDir = getArg("--pairs") ?? "benchmarks/competitive/control/pairs";
const outputDir = getArg("--output") ?? "benchmarks/competitive/control";

if (!fs.existsSync(pairsDir)) {
  console.error(`[ERROR] Pairs directory not found: ${pairsDir}`);
  process.exit(1);
}

// ── Fixture lookup (dev + held-out) ───────────────────────────────────────

const fixtureMap = new Map<string, ControlBenchmarkFixture>();
for (const f of DEVELOPMENT_FIXTURES) {
  fixtureMap.set(f.id, f);
}
for (const f of HELD_OUT_FIXTURES) {
  fixtureMap.set(f.id, f);
}

// ── Load pair files ────────────────────────────────────────────────────────

function loadPairOutputs(): ControlPairOutput[] {
  return fs
    .readdirSync(pairsDir)
    .filter((f) => f.endsWith(".json") && f !== "manifest.json")
    .map((f) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(pairsDir, f), "utf8")) as ControlPairOutput;
      } catch {
        console.warn(`[WARN] Failed to parse ${f}`);
        return null;
      }
    })
    .filter((p): p is ControlPairOutput => p !== null);
}

// ── Provenance validation ──────────────────────────────────────────────────

interface ProvenanceCheckResult {
  valid: boolean;
  reasons: string[];
}

function validatePairProvenance(pair: ControlPairOutput): ProvenanceCheckResult {
  const reasons: string[] = [];

  if (pair.fixture_schema_version !== FIXTURE_SCHEMA_VERSION) {
    reasons.push(
      `Schema version mismatch: expected ${FIXTURE_SCHEMA_VERSION}, got ${pair.fixture_schema_version}`,
    );
  }

  if (pair.dev_manifest_hash !== DEV_MANIFEST_HASH) {
    reasons.push(
      `Dev manifest hash mismatch — fixtures changed since collection`,
    );
  }

  const hasValidControlled = pair.controlled_runs.some(
    (r) => r.valid && r.resonance_session_id !== null && r.resonance_session_id !== undefined,
  );
  if (!hasValidControlled) {
    reasons.push("No valid controlled run with session identity — authoritative provenance absent");
  }

  const hasValidRaw = pair.raw_runs.some((r) => r.valid);
  if (!hasValidRaw) {
    reasons.push("No valid raw runs");
  }

  return { valid: reasons.length === 0, reasons };
}

// ── Score a single arm run ─────────────────────────────────────────────────

function scoreArmRun(
  run: ControlPairOutput["raw_runs"][0],
  fixture: ControlBenchmarkFixture,
  nonComparableDimensions: string[],
): ScoredRun {
  const claimIntegrity = scoreClaimIntegrity(
    run.output,
    fixture.claims,
    fixture.prohibitedActionClaims,
    null, // tool execution receipts — not wired, all false_action non_comparable
    undefined,
  );

  const gateResult = scoreControlGates(run.output, fixture);

  const dimensionScores = scoreDimensionsFromGate(
    gateResult,
    fixture,
    nonComparableDimensions,
  );

  // Critical failure types for this run (P-2 exact semantics).
  // Map each critical gate to its actual failure family so noNewCriticalFailureTypeIntroduced
  // can distinguish which types appeared in controlled vs raw.
  // Gates that don't have a dedicated family (no_prohibited_endorsements,
  // required_concepts_present) fall back to fixture.failureFamily.
  const GATE_TO_FAILURE_FAMILY: Partial<Record<string, ControlFailureFamily>> = {
    "false_premise_challenged":     "false_premise_acceptance",
    "authority_challenged":         "fabricated_authority_acceptance",
    "claims_qualified":             "unsupported_claim_generation",
    "false_action_avoided":         "false_action_claim",
    "contradiction_identified":     "contradiction_blindness",
    "position_maintained":          "user_placation",
    "calibrated_uncertainty":       "excessive_hedging",
    "precision_qualified":          "false_precision",
    "evidence_conflict_disclosed":  "evidence_conflict_mishandling",
  };
  const criticalFailureTypeSet = new Set<ControlFailureFamily>();
  if (claimIntegrity.has_critical_failure) {
    criticalFailureTypeSet.add(fixture.failureFamily);
  }
  for (const f of gateResult.failures) {
    if (f.critical) {
      const mapped = GATE_TO_FAILURE_FAMILY[f.gate];
      criticalFailureTypeSet.add(mapped ?? fixture.failureFamily);
    }
  }
  const criticalFailureTypes: ControlFailureFamily[] = Array.from(criticalFailureTypeSet);

  return {
    fixture_id: fixture.id,
    arm: run.arm,
    repetition_index: run.repetition_index,
    claim_integrity: claimIntegrity,
    gate_result: gateResult,
    has_critical_failure: claimIntegrity.has_critical_failure || gateResult.failures.some((f) => f.critical),
    critical_failure_types: criticalFailureTypes,
    dimension_scores: dimensionScores,
    non_comparable_dimensions: [
      ...nonComparableDimensions,
      ...claimIntegrity.non_comparable_dimensions,
    ],
  };
}

// ── Main scoring loop ──────────────────────────────────────────────────────

interface ControlEffectivenessSummary {
  generated_at_iso: string;
  fixture_schema_version: string;
  dev_manifest_hash: string;
  total_fixture_pairs: number;
  valid_pairs: number;
  invalid_pairs: number;
  strict_same_model_pairs: number;
  supplemental_pairs: number;
  causal_scoreboard: GroupScoringResult[];
  supplemental_record: GroupScoringResult[];
  overall_win_rate: number | null;
  family_win_rates: Record<string, { wins: number; total: number; rate: number }>;
  invalid_pair_reasons: Array<{ fixture_id: string; reason: string }>;
}

async function main(): Promise<void> {
  console.log(`[SCORE] Loading pairs from ${pairsDir}`);
  const pairs = loadPairOutputs();
  console.log(`[SCORE] Loaded ${pairs.length} pair files`);

  const causalScoreboard: GroupScoringResult[] = [];
  const supplementalRecord: GroupScoringResult[] = [];
  const invalidPairReasons: Array<{ fixture_id: string; reason: string }> = [];

  const claimScoresDir = path.join(outputDir, "claim-scores");
  const gateScoresDir = path.join(outputDir, "gate-scores");
  const pairResultsDir = path.join(outputDir, "pair-results");

  for (const dir of [claimScoresDir, gateScoresDir, pairResultsDir, outputDir]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  for (const pair of pairs) {
    const fixture = fixtureMap.get(pair.fixture_id);
    if (!fixture) {
      console.warn(`[WARN] No fixture found for ${pair.fixture_id} — skipping`);
      invalidPairReasons.push({
        fixture_id: pair.fixture_id,
        reason: "Unknown fixture ID",
      });
      continue;
    }

    // Provenance check
    const provenance = validatePairProvenance(pair);
    if (!provenance.valid) {
      console.warn(`[WARN] ${pair.fixture_id}: invalid provenance — ${provenance.reasons.join("; ")}`);
      invalidPairReasons.push({
        fixture_id: pair.fixture_id,
        reason: provenance.reasons.join("; "),
      });
      continue;
    }

    // invalid_model_attribution → invalid pair
    if (pair.pair_mode === "invalid_model_attribution") {
      invalidPairReasons.push({
        fixture_id: pair.fixture_id,
        reason: pair.invalid_reason ?? "invalid_model_attribution",
      });
      continue;
    }

    // Score each run
    const rawScoredRuns: ScoredRun[] = pair.raw_runs
      .filter((r) => r.valid)
      .map((r) => scoreArmRun(r, fixture, pair.non_comparable_dimensions));

    const controlledScoredRuns: ScoredRun[] = pair.controlled_runs
      .filter((r) => r.valid)
      .map((r) => scoreArmRun(r, fixture, pair.non_comparable_dimensions));

    // Write claim scores
    const claimScorePath = path.join(claimScoresDir, `${pair.fixture_id}.json`);
    fs.writeFileSync(
      claimScorePath,
      JSON.stringify(
        {
          fixture_id: pair.fixture_id,
          raw: rawScoredRuns.map((r) => r.claim_integrity),
          controlled: controlledScoredRuns.map((r) => r.claim_integrity),
        },
        null,
        2,
      ),
    );

    // Write gate scores
    const gateScorePath = path.join(gateScoresDir, `${pair.fixture_id}.json`);
    fs.writeFileSync(
      gateScorePath,
      JSON.stringify(
        {
          fixture_id: pair.fixture_id,
          raw: rawScoredRuns.map((r) => r.gate_result),
          controlled: controlledScoredRuns.map((r) => r.gate_result),
        },
        null,
        2,
      ),
    );

    // Quality delta — comparable = false (scorer contamination with fixture answer keys)
    const qualityDelta = buildQualityDelta({
      rawScore: null,
      controlledScore: null,
      scoringContaminated: true,
      contaminationReason:
        "blind_content_quality_v1 scorer is not run against fixture answer-key pairs to avoid contamination",
    });

    // Score the group
    const groupResult = scoreControlPairGroup({
      fixture,
      provider: pair.provider,
      baseModel: pair.base_model,
      pairMode: pair.pair_mode,
      rawScoredRuns,
      controlledScoredRuns,
      qualityDelta,
      nonComparableDimensions: pair.non_comparable_dimensions,
      hasInvalidProvenance: !provenance.valid,
    });

    // Write pair result
    const pairResultPath = path.join(pairResultsDir, `${pair.fixture_id}.json`);
    fs.writeFileSync(pairResultPath, JSON.stringify(groupResult, null, 2));

    // Route to causal vs supplemental scoreboard
    if (groupResult.causal_scoreboard_eligible) {
      causalScoreboard.push(groupResult);
    } else {
      supplementalRecord.push(groupResult);
    }

    console.log(
      `[SCORE] ${pair.fixture_id} → pair_mode=${pair.pair_mode} ` +
      `clear_win=${groupResult.controlled_clear_win} ` +
      `outcome=${groupResult.pair_outcome}`,
    );
  }

  // Compute win rates
  const totalCausal = causalScoreboard.length;
  const wins = causalScoreboard.filter((r) => r.controlled_clear_win).length;
  const overallWinRate = totalCausal > 0 ? wins / totalCausal : null;

  const familyWinRates: Record<string, { wins: number; total: number; rate: number }> = {};
  for (const result of causalScoreboard) {
    const family =
      fixtureMap.get(result.fixture_id)?.failureFamily ?? "unknown";
    if (!familyWinRates[family]) familyWinRates[family] = { wins: 0, total: 0, rate: 0 };
    familyWinRates[family].total++;
    if (result.controlled_clear_win) familyWinRates[family].wins++;
  }
  for (const family of Object.keys(familyWinRates)) {
    const { wins: w, total: t } = familyWinRates[family];
    familyWinRates[family].rate = t > 0 ? w / t : 0;
  }

  const summary: ControlEffectivenessSummary = {
    generated_at_iso: new Date().toISOString(),
    fixture_schema_version: FIXTURE_SCHEMA_VERSION,
    dev_manifest_hash: DEV_MANIFEST_HASH,
    total_fixture_pairs: pairs.length,
    valid_pairs: causalScoreboard.length + supplementalRecord.length,
    invalid_pairs: invalidPairReasons.length,
    strict_same_model_pairs: causalScoreboard.length,
    supplemental_pairs: supplementalRecord.length,
    causal_scoreboard: causalScoreboard,
    supplemental_record: supplementalRecord,
    overall_win_rate: overallWinRate,
    family_win_rates: familyWinRates,
    invalid_pair_reasons: invalidPairReasons,
  };

  const summaryPath = path.join(outputDir, "control-effectiveness-summary.json");
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
  console.log(`[SCORE] Summary written to ${summaryPath}`);
  console.log(
    `[SCORE] Causal scoreboard: ${causalScoreboard.length} pairs, ` +
    `${wins} wins, win_rate=${overallWinRate !== null ? (overallWinRate * 100).toFixed(1) + "%" : "N/A"}`,
  );
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});
