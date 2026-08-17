#!/usr/bin/env tsx
/**
 * Task #2413 — Track B: Grounded Decision Utility scorer.
 *
 * Scores collected outputs using the Track B rubric (9 weighted dimensions
 * measuring grounded decision utility rather than conventional LLM preference).
 *
 * Key differences from score-track1.ts:
 *   - Uses rubric-trackb.ts (evidence-first, weighted, hard-capped)
 *   - Requires evidence_quote from judges for scores >= 4
 *   - Applies hard cap: direct_resolution <= 2 → total capped at 60%
 *   - Runs calibration probes before scoring (--skip-calibration to bypass)
 *   - Reads the same input files as score-track1.ts (no re-collection needed)
 *   - Writes score files as {fixture}-{model}-trackb.json
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/score-trackb.ts \
 *     --inputs benchmarks/competitive/outputs \
 *     --output benchmarks/competitive/scores-trackb \
 *     [--fixture biz-01,biz-02]
 *     [--model resonance,gpt-5]
 *     [--judge-a gpt-5-mini]
 *     [--judge-b claude-haiku-4-5]
 *     [--overwrite]
 *     [--since 2026-07-01T00:00:00Z]
 *     [--skip-calibration]
 *
 * Required env vars:
 *   OPENAI_API_KEY       — for judge A
 *   ANTHROPIC_API_KEY    — for judge B (aliases Anthropic_API / ANTHROPIC_API accepted)
 */

import * as fs from "fs";
import * as path from "path";
import * as https from "https";
import * as http from "http";
import { COMPETITIVE_FIXTURES } from "./fixtures";
import {
  buildTrackBJudgeSystemPrompt,
  buildTrackBJudgeUserPrompt,
  applyEvidenceFloor,
  applyHardCaps,
  deriveCapConditions,
  computeTrackBTotal,
  TRACKB_DIMENSION_WEIGHTS,
  type TrackBCapConditions,
  type TrackBRawJudgeOutput,
  type TrackBRawDimensionScore,
} from "./rubric-trackb";
import { parseTrackBJudgeJson, runCalibrationCheck, type JudgeFn } from "./calibration-probes";
import type {
  ModelId,
  ModelOutput,
  TrackBScore,
  TrackBWeightedScores,
  TrackBRubricDimensionId,
  TrackBFixtureContext,
  CompetitiveFixture,
} from "./types";
import { BENCHMARK_JUDGE_MODEL } from "./benchmark-config";
import {
  buildOpenAIJudgeCandidates,
  cascadeOpenAIJudge,
  JudgeProviderDownError,
} from "./judge-cascade";

// ── CLI args ──────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}
function hasFlag(flag: string): boolean { return args.includes(flag); }

const INPUTS_DIR = getArg("--inputs") ?? "benchmarks/competitive/outputs";
const OUTPUT_DIR = getArg("--output") ?? "benchmarks/competitive/scores-trackb";
const ONLY_FIXTURES = getArg("--fixture")?.split(",").map((s) => s.trim());
const ONLY_MODELS = getArg("--model")?.split(",").map((s) => s.trim()) as ModelId[] | undefined;
const JUDGE_A_MODEL = getArg("--judge-a") ?? BENCHMARK_JUDGE_MODEL;
const JUDGE_B_MODEL = getArg("--judge-b") ?? "claude-haiku-4-5";
const OVERWRITE = hasFlag("--overwrite");
const SKIP_CALIBRATION = hasFlag("--skip-calibration");
const SINCE_RAW = getArg("--since");
const SINCE_TS: number | null = (() => {
  if (!SINCE_RAW) return null;
  const ts = new Date(SINCE_RAW).getTime();
  if (isNaN(ts)) {
    console.error(`[ERROR] --since value "${SINCE_RAW}" is not a valid ISO timestamp. Aborting.`);
    process.exit(1);
  }
  return ts;
})();

// ── HTTP helper ───────────────────────────────────────────────────────────

async function httpPost(url: string, body: object, headers: Record<string, string>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body);
    const urlObj = new URL(url);
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(bodyStr),
        ...headers,
      },
    };
    const transport = urlObj.protocol === "http:" ? http : https;
    const req = transport.request(options, (res) => {
      let data = "";
      res.on("data", (chunk: Buffer) => { data += chunk.toString(); });
      res.on("end", () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error(`Non-JSON (${res.statusCode}): ${data.slice(0, 300)}`)); }
      });
    });
    req.on("error", reject);
    req.write(bodyStr);
    req.end();
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ── Anthropic key resolution ──────────────────────────────────────────────

function getAnthropicKey(): string | undefined {
  for (const raw of [
    process.env.ANTHROPIC_API_KEY,
    process.env.Anthropic_API,
    process.env.ANTHROPIC_API,
  ]) {
    const trimmed = raw?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

// ── Raw OpenAI call (returns string for parsing) ──────────────────────────

async function callOpenAI(
  systemPrompt: string,
  userPrompt: string,
  modelId: string,
): Promise<string> {
  const openaiUrl = process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions";
  const isLocalProxy = openaiUrl.includes("localhost") || openaiUrl.includes("127.0.0.1");
  const apiKey = process.env.OPENAI_API_KEY ?? (isLocalProxy ? "local-proxy" : undefined);
  if (!apiKey) throw new Error("OPENAI_API_KEY not set");

  const MAX_RETRIES = 3;
  let lastErr: Error = new Error("unknown");
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const resp = await httpPost(openaiUrl, {
      model: modelId,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      max_completion_tokens: 4096,
    }, { Authorization: `Bearer ${apiKey}` }) as any;

    if (resp?.error) {
      throw new Error(`OpenAI API error: ${resp.error.message ?? JSON.stringify(resp.error)}`);
    }
    const content: string = resp?.choices?.[0]?.message?.content ?? "";
    if (content) return content;
    lastErr = new Error(`Empty content from ${modelId} (attempt ${attempt})`);
    if (attempt < MAX_RETRIES) await sleep(1000 * attempt);
  }
  throw lastErr;
}

async function callClaude(
  systemPrompt: string,
  userPrompt: string,
  modelId: string,
): Promise<string> {
  const apiKey = getAnthropicKey();
  if (!apiKey) throw new Error("no Anthropic key set (ANTHROPIC_API_KEY / Anthropic_API)");

  const resp = await httpPost(
    "https://api.anthropic.com/v1/messages",
    {
      model: modelId,
      max_tokens: 1200,
      temperature: 0.2,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
    },
    {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    }
  ) as any;

  return resp?.content?.[0]?.text ?? "";
}

// ── Build judge functions for calibration ────────────────────────────────

function makeOpenAIJudgeFn(modelId: string): JudgeFn {
  return async (systemPrompt, userPrompt) => {
    const content = await callOpenAI(systemPrompt, userPrompt, modelId);
    return parseTrackBJudgeJson(content);
  };
}

function makeClaudeJudgeFn(): JudgeFn {
  return async (systemPrompt, userPrompt) => {
    const content = await callClaude(systemPrompt, userPrompt, JUDGE_B_MODEL);
    return parseTrackBJudgeJson(content);
  };
}

// ── Score processing ──────────────────────────────────────────────────────

const TRACKB_DIMS: TrackBRubricDimensionId[] = [
  "direct_resolution", "user_fact_grounding", "quantitative_reasoning",
  "decision_threshold", "consequence_analysis", "actionability",
  "reversal_conditions", "emotional_competence", "epistemic_honesty",
];

/**
 * Internal type returned by processJudgeOutput.
 * Carries pre-cap scores and conditions so averageTrackBScores can correctly
 * average BEFORE applying caps and then re-apply caps to the consensus.
 */
interface ProcessedOutput {
  scores: TrackBWeightedScores;
  /** Post-evidence-floor, pre-cap dimension scores (used for pre-cap averaging). */
  preCap: Record<TrackBRubricDimensionId, number>;
  evidenceQuotes: Record<TrackBRubricDimensionId, string | null>;
  conditions: TrackBCapConditions;
}

/**
 * Process a single judge's raw output through the full Track B pipeline:
 * 1. Evidence floor (scores >= 4 without evidence_quote capped to 3)
 * 2. Cap condition derivation (fixture context + text + judge evidence)
 * 3. Hard caps on dimension scores (factGrounding, calculation, actionability, threshold)
 * 4. Total cap if direct_resolution fails
 */
function processJudgeOutput(
  raw: TrackBRawJudgeOutput,
  output: string,
  ctx: TrackBFixtureContext,
): ProcessedOutput {
  const { scores: afterFloor, evidenceCapped } = applyEvidenceFloor(raw);

  const preCap: Record<TrackBRubricDimensionId, number> = {} as Record<TrackBRubricDimensionId, number>;
  const evidenceQuotes: Record<TrackBRubricDimensionId, string | null> = {} as Record<TrackBRubricDimensionId, string | null>;

  for (const dim of TRACKB_DIMS) {
    const entry = afterFloor[dim] as TrackBRawDimensionScore;
    preCap[dim] = entry.score;
    evidenceQuotes[dim] = entry.evidence_quote;
  }

  // Derive fixture-aware cap conditions from response text + fixture context + judge evidence
  const conditions = deriveCapConditions(output, ctx, afterFloor);

  // Apply all caps: dimension caps first, then total cap
  const { cappedScores, cappedTotal, capsApplied } = applyHardCaps(preCap, conditions);

  return {
    scores: {
      dimension_scores: cappedScores,
      evidence_quotes: evidenceQuotes,
      weighted_total: cappedTotal,
      hard_caps_applied: capsApplied,
      evidence_caps_applied: evidenceCapped,
      judge_reasoning: raw.judge_reasoning,
    },
    preCap,
    evidenceQuotes,
    conditions,
  };
}

/**
 * Average two judges' scores for a consensus result.
 *
 * Averages the PRE-CAP dimension scores from both judges (not the post-cap
 * scores), then combines cap conditions (OR logic — if either judge triggers
 * a cap it fires in consensus), then applies all caps to the averaged scores.
 * This prevents cap decisions from one judge from being diluted by the other
 * judge's post-cap scores in a naïve numeric average.
 */
function averageTrackBScores(
  ra: ProcessedOutput,
  rb: ProcessedOutput,
  judgeALabel: string,
  judgeBLabel: string,
): TrackBWeightedScores {
  // Average post-evidence-floor, pre-cap scores from both judges
  const flatAvg: Record<TrackBRubricDimensionId, number> = {} as Record<TrackBRubricDimensionId, number>;
  const mergedQuotes: Record<TrackBRubricDimensionId, string | null> = {} as Record<TrackBRubricDimensionId, string | null>;

  for (const dim of TRACKB_DIMS) {
    flatAvg[dim] = Math.round(((ra.preCap[dim] + rb.preCap[dim]) / 2) * 10) / 10;
    mergedQuotes[dim] = ra.evidenceQuotes[dim] ?? rb.evidenceQuotes[dim] ?? null;
  }

  // OR-combine conditions: if either judge's evidence + text analysis triggered a cap, fire it in consensus
  const combinedConditions: TrackBCapConditions = {
    noDirectRecommendation: ra.conditions.noDirectRecommendation || rb.conditions.noDirectRecommendation,
    factGroundingAbsent: ra.conditions.factGroundingAbsent || rb.conditions.factGroundingAbsent,
    calculationAbsent: ra.conditions.calculationAbsent || rb.conditions.calculationAbsent,
    onlyAsksMoreQuestions: ra.conditions.onlyAsksMoreQuestions || rb.conditions.onlyAsksMoreQuestions,
    noThresholdDefined: ra.conditions.noThresholdDefined || rb.conditions.noThresholdDefined,
  };

  const { cappedScores, cappedTotal, capsApplied } = applyHardCaps(flatAvg, combinedConditions);

  const allEvidenceCaps = [...new Set([
    ...ra.scores.evidence_caps_applied,
    ...rb.scores.evidence_caps_applied,
  ])] as TrackBRubricDimensionId[];

  return {
    dimension_scores: cappedScores,
    evidence_quotes: mergedQuotes,
    weighted_total: cappedTotal,
    hard_caps_applied: capsApplied,
    evidence_caps_applied: allEvidenceCaps,
    judge_reasoning: `Consensus of ${judgeALabel} and ${judgeBLabel}.`,
  };
}

// ── Score one fixture × model output ─────────────────────────────────────

async function scoreOutput(
  fixture: CompetitiveFixture,
  output: ModelOutput,
  calibrationPassed: boolean,
  adoptedJudgeAModel: { model: string | null },
): Promise<TrackBScore> {
  if (!fixture.trackb_context) {
    throw new Error(`Fixture ${fixture.id} has no trackb_context — cannot score on Track B`);
  }

  const systemPrompt = buildTrackBJudgeSystemPrompt();
  const scoredText = output.deliveredAnswer ?? output.output;
  const userPrompt = buildTrackBJudgeUserPrompt(
    fixture.prompt,
    scoredText,
    fixture.trackb_context,
  );

  const placeholder: TrackBWeightedScores = {
    dimension_scores: TRACKB_DIMS.reduce((acc, d) => ({ ...acc, [d]: 1 }), {} as Record<TrackBRubricDimensionId, number>),
    evidence_quotes: TRACKB_DIMS.reduce((acc, d) => ({ ...acc, [d]: null }), {} as Record<TrackBRubricDimensionId, string | null>),
    weighted_total: 1,
    hard_caps_applied: [],
    evidence_caps_applied: [],
    judge_reasoning: "ERROR: both judges unavailable — not scored",
  };

  const ctx = fixture.trackb_context!;

  // ── Judge A (OpenAI cascade) ──────────────────────────────────────────
  const candidates = buildOpenAIJudgeCandidates(JUDGE_A_MODEL, [String(output.model)]);
  let ra: ProcessedOutput | null = null;
  let adoptedJudgeA: string | null = null;
  let openaiError: string | null = null;

  try {
    const { result: rawContent, model } = await cascadeOpenAIJudge(candidates, async (m) => {
      const content = await callOpenAI(systemPrompt, userPrompt, m);
      const parsed = parseTrackBJudgeJson(content);
      return { content, parsed, model: m };
    });
    ra = processJudgeOutput((rawContent as any).parsed, scoredText, ctx);
    adoptedJudgeA = (rawContent as any).model;
    adoptedJudgeAModel.model = adoptedJudgeA;
    if (adoptedJudgeA !== JUDGE_A_MODEL) {
      console.log(`    [JUDGE-A] preferred ${JUDGE_A_MODEL} unavailable — adopted ${adoptedJudgeA}`);
    }
  } catch (e: unknown) {
    openaiError = e instanceof Error ? e.message : String(e);
    const kind = e instanceof JudgeProviderDownError ? "all OpenAI candidates down" : "judge-A failed";
    console.error(`    [JUDGE-FAIL] ${kind}: ${openaiError}`);
  }

  // ── Judge B (Anthropic) ───────────────────────────────────────────────
  let rb: ProcessedOutput | null = null;
  let anthropicError: string | null = null;

  if (!getAnthropicKey()) {
    anthropicError = "no Anthropic key set (ANTHROPIC_API_KEY / Anthropic_API)";
  } else {
    try {
      const content = await callClaude(systemPrompt, userPrompt, JUDGE_B_MODEL);
      const parsed = parseTrackBJudgeJson(content);
      rb = processJudgeOutput(parsed, scoredText, ctx);
    } catch (e: unknown) {
      anthropicError = e instanceof Error ? e.message : String(e);
      console.error(`    [JUDGE-FAIL] judge-B: ${anthropicError}`);
    }
  }

  // ── Symmetric degradation ─────────────────────────────────────────────
  const judgeALabel = adoptedJudgeA ?? JUDGE_A_MODEL;

  if (ra && rb) {
    const consensus = averageTrackBScores(ra, rb, judgeALabel, JUDGE_B_MODEL);
    return {
      fixture_id: output.fixture_id,
      model: output.model,
      track: "B",
      judge_model_a: judgeALabel,
      judge_model_b: JUDGE_B_MODEL,
      judge_mode: "dual",
      scores_a: ra.scores,
      scores_b: rb.scores,
      consensus,
      calibration_passed: calibrationPassed,
      scored_at_iso: new Date().toISOString(),
    };
  }

  if (ra && !rb) {
    console.log(`    [JUDGE-B] unavailable (${anthropicError}) — scoring with ${judgeALabel} alone`);
    return {
      fixture_id: output.fixture_id,
      model: output.model,
      track: "B",
      judge_model_a: judgeALabel,
      judge_model_b: `${judgeALabel}(judge-B unavailable: ${anthropicError})`,
      judge_mode: "single_a_only",
      scores_a: ra.scores,
      scores_b: ra.scores,
      consensus: ra.scores,
      calibration_passed: calibrationPassed,
      scored_at_iso: new Date().toISOString(),
    };
  }

  if (!ra && rb) {
    console.log(`    [JUDGE-A] OpenAI unavailable (${openaiError}) — scoring with ${JUDGE_B_MODEL} alone`);
    return {
      fixture_id: output.fixture_id,
      model: output.model,
      track: "B",
      judge_model_a: `${JUDGE_B_MODEL}(judge-A unavailable: ${openaiError})`,
      judge_model_b: JUDGE_B_MODEL,
      judge_mode: "single_b_only",
      scores_a: rb.scores,
      scores_b: rb.scores,
      consensus: rb.scores,
      calibration_passed: calibrationPassed,
      scored_at_iso: new Date().toISOString(),
    };
  }

  const combined = `both judges unavailable — OpenAI: ${openaiError}; Anthropic: ${anthropicError}`;
  return {
    fixture_id: output.fixture_id,
    model: output.model,
    track: "B",
    judge_model_a: JUDGE_A_MODEL,
    judge_model_b: JUDGE_B_MODEL,
    judge_mode: "dual",
    scores_a: placeholder,
    scores_b: placeholder,
    consensus: placeholder,
    calibration_passed: calibrationPassed,
    scored_at_iso: new Date().toISOString(),
    scoring_error: combined,
  };
}

// ── Stale check ───────────────────────────────────────────────────────────

function checkExistingTrackBFile(scoreFilePath: string, sinceTs: number | null): boolean {
  let existing: Record<string, unknown>;
  try {
    existing = JSON.parse(fs.readFileSync(scoreFilePath, "utf8")) as Record<string, unknown>;
  } catch {
    return false; // file missing/corrupt — rescore
  }

  if (sinceTs !== null && typeof existing.scored_at_iso === "string") {
    const fileTs = new Date(existing.scored_at_iso).getTime();
    if (!isNaN(fileTs) && fileTs < sinceTs) return false; // too old
  }

  return true; // valid — skip
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function scorePath(model: ModelId, fixtureId: string): string {
  return path.join(OUTPUT_DIR, `${fixtureId}--${model}-trackb.json`);
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  ensureDir(OUTPUT_DIR);

  const fixtures = (ONLY_FIXTURES
    ? COMPETITIVE_FIXTURES.filter((f) => ONLY_FIXTURES.includes(f.id))
    : COMPETITIVE_FIXTURES
  ).filter((f) => f.trackb_context !== undefined);

  if (fixtures.length === 0) {
    console.error("[ERROR] No fixtures with trackb_context found. Ensure fixtures.ts has trackb_context populated.");
    process.exit(1);
  }

  console.log(`\n═══ RESONANCE Track B: Grounded Decision Utility Scoring ═══`);
  console.log(`Judge A:  ${JUDGE_A_MODEL}`);
  console.log(`Judge B:  ${JUDGE_B_MODEL}`);
  console.log(`Inputs:   ${INPUTS_DIR}`);
  console.log(`Output:   ${OUTPUT_DIR}`);
  console.log(`Fixtures: ${fixtures.length}`);
  if (SKIP_CALIBRATION) {
    console.log(`Calibration: SKIPPED (--skip-calibration)`);
  }
  if (SINCE_TS !== null) {
    console.log(`Since:    ${SINCE_RAW} (files older than this will be re-scored)`);
  }
  console.log();

  // ── Calibration check ───────────────────────────────────────────────────
  let calibrationPassed = false;

  if (!SKIP_CALIBRATION) {
    const judgeAFn = makeOpenAIJudgeFn(JUDGE_A_MODEL);
    const judgeBFn = getAnthropicKey() ? makeClaudeJudgeFn() : null;

    const calResult = await runCalibrationCheck(judgeAFn, judgeBFn);
    calibrationPassed = calResult.passed;

    if (!calResult.passed) {
      console.error("\n[CALIBRATION FAIL] Judges do not meet the required ranking (C > A > B >= D).");
      console.error("Violations:");
      for (const v of calResult.violations) {
        console.error(`  - ${v}`);
      }
      console.error("\nAborting. Re-run with --skip-calibration to bypass (scores may be unreliable).");
      process.exit(1);
    }
    console.log();
  } else {
    calibrationPassed = false; // skipped — marked in score files
  }

  let scored = 0;
  let skipped = 0;
  let errors = 0;

  const adoptedJudgeAModel = { model: JUDGE_A_MODEL };

  for (const fixture of fixtures) {
    const outputFiles = fs
      .readdirSync(INPUTS_DIR)
      .filter((f) => f.endsWith(`--${fixture.id}.json`));

    for (const file of outputFiles) {
      const modelOutput: ModelOutput = JSON.parse(
        fs.readFileSync(path.join(INPUTS_DIR, file), "utf8"),
      );

      if (ONLY_MODELS && !ONLY_MODELS.includes(modelOutput.model)) continue;

      if (modelOutput.error || !modelOutput.output) {
        console.log(`  [SKIP] ${modelOutput.model} × ${fixture.id} — no output (error: ${modelOutput.error})`);
        skipped++;
        continue;
      }

      const sp = scorePath(modelOutput.model, fixture.id);

      if (!OVERWRITE && fs.existsSync(sp)) {
        if (checkExistingTrackBFile(sp, SINCE_TS)) {
          console.log(`  [SKIP] ${modelOutput.model} × ${fixture.id} — already scored`);
          skipped++;
          continue;
        }
        console.log(`  [RESTALE] ${modelOutput.model} × ${fixture.id} — too old or stale — rescoring`);
      }

      console.log(`  [SCORE] ${modelOutput.model} × ${fixture.id}...`);
      const score = await scoreOutput(fixture, modelOutput, calibrationPassed, adoptedJudgeAModel);

      if (score.scoring_error) {
        errors++;
        console.error(`    [UNSCORED] ${modelOutput.model} × ${fixture.id} — ${score.scoring_error} (no file written)`);
        await sleep(500);
        continue;
      }

      const { consensus } = score;
      console.log(
        `    [OK] total=${consensus.weighted_total.toFixed(2)} (DR:${consensus.dimension_scores.direct_resolution} GR:${consensus.dimension_scores.user_fact_grounding} QR:${consensus.dimension_scores.quantitative_reasoning}) caps=${consensus.hard_caps_applied.length}`,
      );
      scored++;

      fs.writeFileSync(sp, JSON.stringify(score, null, 2));
      await sleep(500);
    }
  }

  console.log(`\n═══ Track B Scoring complete ═══`);
  console.log(`  Scored:  ${scored}`);
  console.log(`  Skipped: ${skipped}`);
  console.log(`  Errors:  ${errors}`);

  if (errors > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
