#!/usr/bin/env tsx
/**
 * Task #1699 — Competitive Benchmark Suite: Layer 5 (Comparative Analysis) automated scoring.
 *
 * Scores all collected outputs using a CONSENSUS of two neutral LLM judges:
 *   Judge A: GPT-4.1-mini     (neutral, cheap, current; distinct from GPT-5 being evaluated)
 *   Judge B: Claude Haiku 3   (independent model family; Anthropic key required)
 *
 * Note on judge neutrality: GPT-5 is evaluated but we use GPT-4.1-mini as judge
 * (a distinct model optimized differently). Claude Haiku is used as judge B for
 * cross-family neutrality. The consensus average reduces single-model bias.
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/score-track1.ts \
 *     --inputs benchmarks/competitive/outputs \
 *     --output benchmarks/competitive/scores \
 *     --run-scope official_full \              # official_full (default) or diagnostic_smoke
 *     [--fixture biz-01,biz-02]
 *     [--model resonance,gpt-5]
 *     [--judge-a gpt-5-mini]                   # override judge A model
 *     [--judge-b claude-haiku-4-5]             # override judge B model
 *     [--since 2026-06-25T00:00:00Z]           # treat score files older than this as stale
 *
 * --run-scope controls Part 1B publishability:
 *   official_full     — publishable when calibration passes and all cells scored (default)
 *   diagnostic_smoke  — never publishable; for local smoke-testing only
 *
 * Required env vars:
 *   OPENAI_API_KEY      — for judge A (GPT-4.1-mini)
 *   ANTHROPIC_API_KEY   — for judge B (Claude Haiku); aliases Anthropic_API / ANTHROPIC_API also accepted
 */

import * as fs from "fs";
import * as path from "path";
import * as https from "https";
import * as http from "http";
import { fileURLToPath } from "url";
import { COMPETITIVE_FIXTURES } from "./fixtures";
import { buildJudgeSystemPrompt, buildJudgeUserPrompt, computeTotal } from "./rubric";
import type { ContentQualityPanelScore, FixtureSnapshot, ModelId, ModelOutput, Track1Score, RubricScoresWithTotal, CompetitiveFixture } from "./types";
import { COMPETITIVE_SCHEMA_VERSION } from "./types";
import type { CollectionRunManifest, Track1RunCell, Track1RunManifest, Track1RecoveryExport, RunStateTag } from "./types";
import { BENCHMARK_JUDGE_MODEL } from "./benchmark-config";
import {
  SCORING_PROTOCOL_VERSION,
  RUBRIC_VERSION,
  classifyOutputForScoring,
  contentRubricHash,
  fixtureHash,
  outputHash,
  panelHash,
  rubricHash,
  sha256,
  validateCollectedArtifact,
  verifyFixtureSnapshotsAgainstCurrentHead,
} from "./provenance";
import type { FixtureHashMismatch } from "./provenance";
import { FIXTURES_VERSION } from "./fixtures";
import {
  CONTENT_QUALITY_RUBRIC_VERSION,
  averageContentQuality,
  buildContentQualitySystemPrompt,
  buildContentQualityUserPrompt,
  parseContentQualityJson,
  type ContentQualityScores,
} from "./content-quality-rubric";
import {
  buildOpenAIJudgeCandidates,
  cascadeOpenAIJudge,
  JudgeProviderDownError,
} from "./judge-cascade";
import { scorePart1BCell, PART1B_SCORING_PROTOCOL_VERSION } from "./score-part1b";
import {
  runPart1BCalibration,
  PART1B_CALIBRATION_VERSION,
  PART1B_CALIBRATION_HASH,
  type CalibrationResult,
} from "./calibration-part1b";
import {
  selectJudgePanel,
  callJudge,
  normalizeProviderFamily,
  modelIdToProducerFamily,
  runJudgePreflight,
  type JudgeCallFn,
  type JudgeFamily,
} from "./judge-registry-part1b";
import { contractHash, sha256 as provSha256, part1bRubricHashFn } from "./provenance";
import { PART1B_RUBRIC_VERSION, PART1B_RUBRIC_HASH } from "./rubric-part1b";
import type { JudgeCallDiagnostic, JudgeFinalClassification, Part1BCellRecord, Part1BScore } from "./types";
import { generateRunId, atomicWriteJson, assertRunScopedDirectory } from "./benchmark-utils";
import { assertOfficialFullJudgeArgs } from "./preflight-roundtrip";

// ── CLI args ──────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}
function hasFlag(flag: string): boolean { return args.includes(flag); }

const _rawInputsDir = getArg("--inputs");
const _rawOutputDir = getArg("--output");
// Mutable: assigned inside main() after validation so that importing this module
// for its exported functions (checkExistingScoreFile, assessTrack1JudgePanels, etc.)
// does not trigger a process.exit when --inputs/--output are absent.
// All helper functions that reference INPUTS_DIR/OUTPUT_DIR are only ever called
// from main(), which always assigns them before use.
let INPUTS_DIR = "";
let OUTPUT_DIR = "";
const VALIDATE_ONLY = hasFlag("--validate-only");
const ONLY_FIXTURES = getArg("--fixture")?.split(",").map((s) => s.trim());
const ONLY_MODELS = getArg("--model")?.split(",").map((s) => s.trim()) as ModelId[] | undefined;
const JUDGE_A_MODEL = getArg("--judge-a") ?? BENCHMARK_JUDGE_MODEL;
const JUDGE_B_MODEL = getArg("--judge-b") ?? process.env.JUDGE_B_MODEL ?? "claude-sonnet-4-6";
const OVERWRITE = hasFlag("--overwrite");

// Task #2421 — Part 1B: run-scope flag determines publishability.
// diagnostic_smoke: never publishable; official_full: publishable when all cells scored.
const RUN_SCOPE_RAW = getArg("--run-scope");
const RUN_SCOPE: "official_full" | "diagnostic_smoke" =
  RUN_SCOPE_RAW === "diagnostic_smoke" ? "diagnostic_smoke" : "official_full";
// Task #2108 — --since <ISO>: re-score any file whose scored_at_iso is older than
// the given timestamp, even if it already exists. This lets the operator invalidate
// scores produced from a previous (stale) collection run without deleting score files.
const SINCE_ISO = getArg("--since");
const sinceMs: number | null = SINCE_ISO ? new Date(SINCE_ISO).getTime() : null;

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

const RUBRIC_HASH = rubricHash();
const CONTENT_RUBRIC_HASH = contentRubricHash();

// Task #2440 — scoring run identifier, generated once at process startup.
// Recorded in every score artifact so an audit trail links scores → scorer run.
const SCORE_RUN_ID = generateRunId();

// ── Judge call diagnostic helpers ────────────────────────────────────────

/**
 * Classify an error message into JudgeCallDiagnostic transport / final fields.
 * Returns null on success (errMsg is null).
 */
function classifyJudgeError(errMsg: string | null): {
  transportStatus: JudgeCallDiagnostic["transportStatus"];
  finalClassification: JudgeFinalClassification;
  providerErrorClass: string | null;
} {
  if (!errMsg) {
    return { transportStatus: "ok", finalClassification: "success", providerErrorClass: null };
  }
  if (/timeout|timed out/i.test(errMsg)) {
    return { transportStatus: "timeout", finalClassification: "timeout", providerErrorClass: "timeout" };
  }
  if (/ECONNREFUSED|ENOTFOUND|connection/i.test(errMsg)) {
    return { transportStatus: "connection_error", finalClassification: "transport_error", providerErrorClass: "connection_error" };
  }
  if (/429|rate.?limit|quota.?exceeded|exceeded.*quota/i.test(errMsg)) {
    return { transportStatus: "http_error", finalClassification: "quota_exhausted", providerErrorClass: "rate_limit" };
  }
  if (/401|invalid.?api.?key|invalid.?key|unauthorized|authentication/i.test(errMsg)) {
    return { transportStatus: "http_error", finalClassification: "auth_error", providerErrorClass: "auth_error" };
  }
  if (/parse|json|syntax/i.test(errMsg)) {
    return { transportStatus: "ok", finalClassification: "json_parse_error", providerErrorClass: "parse_error" };
  }
  return { transportStatus: "unknown", finalClassification: "unknown", providerErrorClass: "unknown" };
}

/**
 * Write a JudgeCallDiagnostic artifact atomically.
 * Path: <OUTPUT_DIR>/runs/<cohortId>/diagnostics/judges/<fixtureId>/<slot>/attempt-NNN.json
 * Failures are logged but never rethrow — diagnostics must not break scoring.
 */
function writeDiagnostic(
  sourceCollectionRunId: string | null,
  scoreRunId: string,
  fixtureId: string,
  judgeSlot: "A" | "B",
  attemptNumber: number,
  intendedProvider: string,
  intendedModel: string,
  actualProvider: string | null,
  actualModel: string | null,
  requestStartedAt: string,
  responseReceivedAt: string | null,
  errMsg: string | null,
  parseSucceeded: boolean,
): void {
  try {
    const { randomBytes } = require("crypto") as typeof import("crypto");
    const diagnosticId = randomBytes(8).toString("hex");
    const cohortDir = sourceCollectionRunId ?? "unknown";
    const diagPath = path.join(
      OUTPUT_DIR,
      "runs",
      cohortDir,
      "diagnostics",
      "judges",
      fixtureId,
      judgeSlot,
      `attempt-${String(attemptNumber).padStart(3, "0")}.json`,
    );
    const { transportStatus, finalClassification, providerErrorClass } = classifyJudgeError(errMsg);
    const diag: JudgeCallDiagnostic = {
      diagnosticSchemaVersion: "1.0.0",
      diagnosticId,
      collectionRunId: sourceCollectionRunId,
      scoreRunId,
      fixtureId,
      judgeSlot,
      attemptNumber,
      retryReason: null,
      intendedProvider,
      intendedModel,
      actualProvider,
      actualModel,
      cascadeStep: 1,
      requestStartedAt,
      responseReceivedAt,
      requestHash: null,
      responseHash: null,
      httpStatus: null,
      providerRequestId: null,
      finishReason: null,
      stopReason: null,
      promptTokens: null,
      completionTokens: null,
      truncated: false,
      transportStatus,
      providerErrorClass,
      providerErrorMessage: errMsg ? errMsg.slice(0, 200) : null,
      rawResponseRef: null,
      rawResponseHash: null,
      jsonExtractionStatus: errMsg ? "failed" : "ok",
      jsonExtractionMethod: errMsg ? null : "parseScorerJson",
      parseStatus: parseSucceeded ? "ok" : "failed",
      parseError: parseSucceeded ? null : (errMsg ?? "unknown parse failure"),
      schemaValidationStatus: "skipped",
      schemaValidationIssues: [],
      finalClassification,
      retriedAfter: null,
      fallbackAfter: null,
      adoptedModel: actualModel,
      previousDiagnosticId: null,
    };
    atomicWriteJson(diagPath, diag);
  } catch (diagErr) {
    console.warn(`  [DIAG-WARN] Failed to write judge diagnostic for ${fixtureId}/${judgeSlot}: ${diagErr instanceof Error ? diagErr.message : String(diagErr)}`);
  }
}

// ── HTTP helper ───────────────────────────────────────────────────────────

async function httpPost(url: string, body: object, headers: Record<string, string>, timeoutMs = 20000): Promise<unknown> {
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
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Judge request timed out after ${timeoutMs}ms`));
    });
    req.on("error", reject);
    req.write(bodyStr);
    req.end();
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ── Stale-check logic ─────────────────────────────────────────────────────

export type StaleReason =
  | "session_mismatch"
  | "too_old"
  | "missing_provenance"
  | "output_hash_mismatch"
  | "fixture_mismatch"
  | "rubric_mismatch"
  | "judge_panel_mismatch"
  | "scoring_protocol_mismatch"
  | "corrupt_score"
  | null;

export interface ExpectedScoreProvenance {
  scoring_protocol_version: string;
  output_hash: string;
  fixture_hash: string;
  fixtures_version: string;
  rubric_version: string;
  rubric_hash: string;
  content_rubric_version: string;
  content_rubric_hash: string;
  requested_judge_model_a: string;
  requested_judge_model_b: string;
}

/**
 * Checks whether an existing score file should be treated as stale.
 *
 * Returns:
 *   "session_mismatch" — the file's recorded sessionId differs from the
 *                        current session being scored (file is from a prior
 *                        collection run).
 *   "too_old"         — the file's scored_at_iso predates the --since
 *                        threshold supplied by the operator.
 *   null              — the file is valid; skip scoring.
 *
 * Either currentSessionId or sinceTs (or both) must be provided for any
 * stale detection to occur. If neither is provided the function always
 * returns null (preserving the legacy skip-all behaviour).
 */
export function checkExistingScoreFile(
  scoreFilePath: string,
  currentSessionId: number | null,
  sinceTs: number | null,
  expected?: ExpectedScoreProvenance,
): StaleReason {
  let existing: Record<string, unknown>;
  try {
    existing = JSON.parse(fs.readFileSync(scoreFilePath, "utf8")) as Record<string, unknown>;
  } catch {
    return expected ? "corrupt_score" : null;
  }

  if (
    currentSessionId !== null &&
    "sessionId" in existing &&
    existing.sessionId !== null &&
    existing.sessionId !== currentSessionId
  ) {
    return "session_mismatch";
  }

  if (sinceTs !== null && typeof existing.scored_at_iso === "string") {
    const fileTs = new Date(existing.scored_at_iso).getTime();
    if (!isNaN(fileTs) && fileTs < sinceTs) {
      return "too_old";
    }
  }

  if (expected) {
    const p = existing.provenance as Record<string, unknown> | undefined;
    if (!p) return "missing_provenance";
    if (p.scoring_protocol_version !== expected.scoring_protocol_version) return "scoring_protocol_mismatch";
    if (p.output_hash !== expected.output_hash) return "output_hash_mismatch";
    if (p.fixture_hash !== expected.fixture_hash || p.fixtures_version !== expected.fixtures_version) return "fixture_mismatch";
    if (p.rubric_version !== expected.rubric_version || p.rubric_hash !== expected.rubric_hash) return "rubric_mismatch";
    if (p.content_rubric_version !== expected.content_rubric_version || p.content_rubric_hash !== expected.content_rubric_hash) return "rubric_mismatch";
    if (
      p.requested_judge_model_a !== expected.requested_judge_model_a ||
      p.requested_judge_model_b !== expected.requested_judge_model_b
    ) return "judge_panel_mismatch";
    // A degraded or cascaded panel is useful diagnostically, but must be retried
    // when generating a comparable competitive panel.
    if (
      existing.judge_mode !== "dual" ||
      p.actual_judge_model_a !== expected.requested_judge_model_a ||
      p.actual_judge_model_b !== expected.requested_judge_model_b
    ) return "judge_panel_mismatch";
    const content = existing.content_quality_panel as Record<string, unknown> | undefined;
    if (!content || content.rubric_version !== expected.content_rubric_version || content.rubric_hash !== expected.content_rubric_hash) return "rubric_mismatch";
    if (
      content.scoring_error || content.judge_mode !== "dual" ||
      content.judge_model_a !== expected.requested_judge_model_a ||
      content.judge_model_b !== expected.requested_judge_model_b
    ) return "judge_panel_mismatch";
  }

  return null;
}

function expectedScoreProvenance(fixture: CompetitiveFixture, output: ModelOutput): ExpectedScoreProvenance {
  return {
    scoring_protocol_version: SCORING_PROTOCOL_VERSION,
    output_hash: outputHash(output),
    fixture_hash: fixtureHash(fixture),
    fixtures_version: FIXTURES_VERSION,
    rubric_version: RUBRIC_VERSION,
    rubric_hash: RUBRIC_HASH,
    content_rubric_version: CONTENT_QUALITY_RUBRIC_VERSION,
    content_rubric_hash: CONTENT_RUBRIC_HASH,
    requested_judge_model_a: JUDGE_A_MODEL,
    requested_judge_model_b: JUDGE_B_MODEL,
  };
}

function bindScoreProvenance(
  score: Track1Score,
  expected: ExpectedScoreProvenance,
): Track1Score {
  const actualA = score.judge_model_a;
  const actualB = score.judge_model_b;
  score.provenance = {
    ...expected,
    actual_judge_model_a: actualA,
    actual_judge_model_b: actualB,
    panel_hash: panelHash({
      scoringProtocolVersion: expected.scoring_protocol_version,
      rubricHash: expected.rubric_hash,
      requestedJudgeA: expected.requested_judge_model_a,
      requestedJudgeB: expected.requested_judge_model_b,
      actualJudgeA: actualA,
      actualJudgeB: actualB,
      judgeMode: score.judge_mode ?? "unknown",
    }),
  };
  return score;
}

type PrimaryJudgePanelState = Pick<
  Track1Score,
  "judge_mode" | "judge_model_a" | "judge_model_b" | "scoring_error"
>;

type ContentJudgePanelState = Pick<
  ContentQualityPanelScore,
  "judge_mode" | "judge_model_a" | "judge_model_b" | "scoring_error"
>;

export interface Track1PanelOutcome {
  status: "scored" | "scoring_error";
  reason?: string;
}

/**
 * A competitive cell is successful only when both independent instruments used
 * the exact requested dual-provider panel. Fallback/cascaded scores remain useful
 * diagnostics, but are not comparable benchmark results.
 */
export function assessTrack1JudgePanels(
  primary: PrimaryJudgePanelState,
  content: ContentJudgePanelState,
  requestedJudgeA: string,
  requestedJudgeB: string,
): Track1PanelOutcome {
  const failures: string[] = [];
  const primaryFailures: string[] = [];
  if (primary.scoring_error) primaryFailures.push(primary.scoring_error);
  if (primary.judge_mode !== "dual") primaryFailures.push(`mode=${primary.judge_mode ?? "missing"}`);
  if (primary.judge_model_a !== requestedJudgeA || primary.judge_model_b !== requestedJudgeB) {
    primaryFailures.push(
      `requested ${requestedJudgeA} + ${requestedJudgeB}, actual ${primary.judge_model_a} + ${primary.judge_model_b}`,
    );
  }
  if (primaryFailures.length > 0) {
    failures.push(`primary 8D panel not comparable (${primaryFailures.join("; ")})`);
  }

  const contentFailures: string[] = [];
  if (content.scoring_error) contentFailures.push(content.scoring_error);
  if (content.judge_mode !== "dual") contentFailures.push(`mode=${content.judge_mode}`);
  if (content.judge_model_a !== requestedJudgeA || content.judge_model_b !== requestedJudgeB) {
    contentFailures.push(
      `requested ${requestedJudgeA} + ${requestedJudgeB}, actual ${content.judge_model_a} + ${content.judge_model_b}`,
    );
  }
  if (contentFailures.length > 0) {
    failures.push(`content-quality panel not comparable (${contentFailures.join("; ")})`);
  }

  return failures.length > 0
    ? { status: "scoring_error", reason: failures.join(" | ") }
    : { status: "scored" };
}

// ── Scoring helpers ───────────────────────────────────────────────────────

function parseScorerJson(raw: string): RubricScoresWithTotal {
  const cleaned = raw.replace(/```json\n?/g, "").replace(/```/g, "").trim();
  const obj = JSON.parse(cleaned);
  const required = ["usefulness", "trustworthiness", "specificity", "emotional_intelligence",
    "actionability", "decisiveness", "nuance", "after_effect"];
  for (const key of required) {
    if (typeof obj[key] !== "number" || obj[key] < 1 || obj[key] > 5) {
      throw new Error(`Invalid score for "${key}": ${obj[key]}`);
    }
  }
  return {
    ...obj,
    total: computeTotal(obj),
  };
}

function averageScores(a: RubricScoresWithTotal, b: RubricScoresWithTotal): RubricScoresWithTotal {
  const dims = ["usefulness", "trustworthiness", "specificity", "emotional_intelligence",
    "actionability", "decisiveness", "nuance", "after_effect"] as const;
  const avg: Record<string, number> = {};
  for (const d of dims) {
    avg[d] = Math.round(((a[d] + b[d]) / 2) * 10) / 10;
  }
  return {
    usefulness: avg.usefulness as any,
    trustworthiness: avg.trustworthiness as any,
    specificity: avg.specificity as any,
    emotional_intelligence: avg.emotional_intelligence as any,
    actionability: avg.actionability as any,
    decisiveness: avg.decisiveness as any,
    nuance: avg.nuance as any,
    after_effect: avg.after_effect as any,
    total: computeTotal(avg),
    judge_reasoning: `Consensus of two judges.`,
  };
}

// ── Judge A: GPT-4.1-mini ─────────────────────────────────────────────────

async function judgeWithOpenAI(
  systemPrompt: string,
  userPrompt: string,
  modelId: string
): Promise<RubricScoresWithTotal> {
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
      // gpt-5-mini (the default Judge A) is an extended-thinking model: reasoning
      // tokens count against this budget before any JSON is emitted. A tight
      // ceiling can exhaust the budget and yield empty content (a sibling scorer
      // hit exactly this at 150). 4096 leaves ample room; raising an unhit ceiling
      // does not change already-fitting responses, so non-truncated scores stay
      // comparable.
      max_completion_tokens: 4096,
    }, { Authorization: `Bearer ${apiKey}` }) as any;

    if (resp?.error) {
      lastErr = new Error(`OpenAI API error: ${resp.error.message ?? JSON.stringify(resp.error)}`);
      // Don't retry API errors (bad params etc.) — only parse errors
      throw lastErr;
    }
    const content = resp?.choices?.[0]?.message?.content ?? "";
    try {
      return parseScorerJson(content);
    } catch (parseErr: unknown) {
      lastErr = parseErr instanceof Error ? parseErr : new Error(String(parseErr));
      if (attempt < MAX_RETRIES) {
        console.warn(`    [RETRY ${attempt}/${MAX_RETRIES}] judge-A parse error: ${lastErr.message}`);
        await new Promise(r => setTimeout(r, 1000 * attempt));
      }
    }
  }
  throw lastErr;
}

// ── Anthropic key resolution ──────────────────────────────────────────────
// The Anthropic judge key may be provided under different secret names across
// environments. Accept the canonical name first, then known aliases so a
// present-but-differently-named key still enables the cross-family judge B
// instead of silently degrading the panel to a single (same-family) judge.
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

// ── Judge B: Claude Haiku (Anthropic) ────────────────────────────────────

async function judgeWithClaude(
  systemPrompt: string,
  userPrompt: string,
  modelId: string
): Promise<RubricScoresWithTotal> {
  const apiKey = getAnthropicKey();
  if (!apiKey) throw new Error("no Anthropic key set (ANTHROPIC_API_KEY / Anthropic_API)");

  const resp = await httpPost(
    "https://api.anthropic.com/v1/messages",
    {
      model: modelId,
      max_tokens: 600,
      temperature: 0.2,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
    },
    {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    }
  ) as any;

  const content: string = resp?.content?.[0]?.text ?? "";
  return parseScorerJson(content);
}

async function judgeContentWithOpenAI(system: string, user: string, modelId: string): Promise<ContentQualityScores> {
  const openaiUrl = process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions";
  const isLocalProxy = openaiUrl.includes("localhost") || openaiUrl.includes("127.0.0.1");
  const apiKey = process.env.OPENAI_API_KEY ?? (isLocalProxy ? "local-proxy" : undefined);
  if (!apiKey) throw new Error("OPENAI_API_KEY not set");
  const resp = await httpPost(openaiUrl, {
    model: modelId,
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
    max_completion_tokens: 4096,
  }, { Authorization: `Bearer ${apiKey}` }) as any;
  if (resp?.error) throw new Error(`OpenAI API error: ${resp.error.message ?? JSON.stringify(resp.error)}`);
  return parseContentQualityJson(resp?.choices?.[0]?.message?.content ?? "");
}

async function judgeContentWithClaude(system: string, user: string, modelId: string): Promise<ContentQualityScores> {
  const apiKey = getAnthropicKey();
  if (!apiKey) throw new Error("no Anthropic key set (ANTHROPIC_API_KEY / Anthropic_API)");
  const resp = await httpPost("https://api.anthropic.com/v1/messages", {
    model: modelId, max_tokens: 700, temperature: 0.2, system,
    messages: [{ role: "user", content: user }],
  }, { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }) as any;
  if (resp?.error) throw new Error(`Anthropic API error: ${resp.error.message ?? JSON.stringify(resp.error)}`);
  return parseContentQualityJson(resp?.content?.[0]?.text ?? "");
}

async function scoreContentQuality(fixture: CompetitiveFixture, output: ModelOutput): Promise<ContentQualityPanelScore> {
  const system = buildContentQualitySystemPrompt();
  const user = buildContentQualityUserPrompt(
    fixture.prompt,
    output.deliveredAnswer ?? output.output,
    fixture.evaluator_context,
  );
  const candidates = buildOpenAIJudgeCandidates(JUDGE_A_MODEL, [String(output.model)]);
  let scoresA: ContentQualityScores | null = null;
  let scoresB: ContentQualityScores | null = null;
  let actualA = JUDGE_A_MODEL;
  let errorA: string | null = null;
  let errorB: string | null = null;

  const [contentA, contentB] = await Promise.allSettled([
    cascadeOpenAIJudge(candidates, (model) => judgeContentWithOpenAI(system, user, model)),
    judgeContentWithClaude(system, user, JUDGE_B_MODEL),
  ]);
  if (contentA.status === "fulfilled") { scoresA = contentA.value.result; actualA = contentA.value.model; }
  else { errorA = contentA.reason instanceof Error ? contentA.reason.message : String(contentA.reason); }
  if (contentB.status === "fulfilled") { scoresB = contentB.value; }
  else { errorB = contentB.reason instanceof Error ? contentB.reason.message : String(contentB.reason); }

  const mode = scoresA && scoresB ? "dual" : scoresA ? "single_a_only" : "single_b_only";
  const actualB = JUDGE_B_MODEL;
  const hash = panelHash({
    scoringProtocolVersion: SCORING_PROTOCOL_VERSION,
    rubricHash: CONTENT_RUBRIC_HASH,
    requestedJudgeA: JUDGE_A_MODEL, requestedJudgeB: JUDGE_B_MODEL,
    actualJudgeA: actualA, actualJudgeB: actualB, judgeMode: mode,
  });
  if (scoresA && scoresB) return {
    judge_model_a: actualA, judge_model_b: actualB, judge_mode: "dual",
    scores_a: scoresA, scores_b: scoresB, consensus: averageContentQuality(scoresA, scoresB),
    rubric_version: CONTENT_QUALITY_RUBRIC_VERSION, rubric_hash: CONTENT_RUBRIC_HASH, panel_hash: hash,
  };
  const one = scoresA ?? scoresB;
  if (one) return {
    judge_model_a: actualA, judge_model_b: actualB, judge_mode: mode,
    scores_a: one, scores_b: one, consensus: one,
    rubric_version: CONTENT_QUALITY_RUBRIC_VERSION, rubric_hash: CONTENT_RUBRIC_HASH, panel_hash: hash,
    scoring_error: `content panel degraded — OpenAI: ${errorA ?? "ok"}; Anthropic: ${errorB ?? "ok"}`,
  };
  const placeholder: ContentQualityScores = {
    practical_helpfulness: 1, reasoning_soundness: 1, decision_clarity: 1,
    emotional_appropriateness: 1, confidence_expression: 1, total: 1,
    judge_reasoning: "ERROR: content-quality judges unavailable",
  };
  return {
    judge_model_a: actualA, judge_model_b: actualB, judge_mode: "single_a_only",
    scores_a: placeholder, scores_b: placeholder, consensus: placeholder,
    rubric_version: CONTENT_QUALITY_RUBRIC_VERSION, rubric_hash: CONTENT_RUBRIC_HASH, panel_hash: hash,
    scoring_error: `content judges unavailable — OpenAI: ${errorA}; Anthropic: ${errorB}`,
  };
}

// ── Score one output ──────────────────────────────────────────────────────

async function scoreOutput(
  fixture: CompetitiveFixture,
  output: ModelOutput,
  diagCtx?: { sourceCollectionRunId: string | null },
): Promise<Track1Score> {
  const system = buildJudgeSystemPrompt();
  // H-5: inject fixture.evaluator_context as authoritative rubric frame
  // Task #2380: use deliveredAnswer (canonical delivered answer) when available;
  // fall back to output for pre-2380 collected files that lack the field.
  const scoredText = output.deliveredAnswer ?? output.output;
  const user = buildJudgeUserPrompt(fixture.prompt, scoredText, fixture.evaluator_context);

  // Placeholder used ONLY for the both-judges-down return below. It is never
  // written to disk (the main loop skips writing on scoring_error) and is never
  // averaged into a real consensus — a down provider must not fabricate a score.
  const placeholder: RubricScoresWithTotal = {
    usefulness: 1, trustworthiness: 1, specificity: 1, emotional_intelligence: 1,
    actionability: 1, decisiveness: 1, nuance: 1, after_effect: 1,
    total: 1, judge_reasoning: "ERROR: both judges unavailable — not scored",
  };

  // ── Judge A (OpenAI) + Judge B (Anthropic) — run in parallel ─────────────
  // Bias rule: SOFT-defer the model under evaluation so the GPT judge is not the
  // same model that produced the output — unless nothing else is reachable, in
  // which case availability wins (the run must never break on an outage).
  const candidates = buildOpenAIJudgeCandidates(JUDGE_A_MODEL, [String(output.model)]);
  let scores_a: RubricScoresWithTotal | null = null;
  let adoptedJudgeA: string | null = null;
  let openaiError: string | null = null;
  let scores_b: RubricScoresWithTotal | null = null;
  let anthropicError: string | null = null;

  const anthropicKey = getAnthropicKey();
  // Task #2440 — capture timing bracket around both parallel judge calls
  // so each JudgeCallDiagnostic artifact has accurate latency data.
  const judgeRequestStartedAt = new Date().toISOString();
  const [judgeASettled, judgeBSettled] = await Promise.allSettled([
    cascadeOpenAIJudge(candidates, (m) => judgeWithOpenAI(system, user, m)),
    anthropicKey
      ? judgeWithClaude(system, user, JUDGE_B_MODEL)
      : Promise.reject(new Error("no Anthropic key set (ANTHROPIC_API_KEY / Anthropic_API)")),
  ]);
  const judgeResponseReceivedAt = new Date().toISOString();

  if (judgeASettled.status === "fulfilled") {
    scores_a = judgeASettled.value.result;
    adoptedJudgeA = judgeASettled.value.model;
    if (adoptedJudgeA !== JUDGE_A_MODEL) {
      console.log(`    [JUDGE-A] preferred ${JUDGE_A_MODEL} unavailable — adopted ${adoptedJudgeA}`);
    }
  } else {
    openaiError = judgeASettled.reason instanceof Error ? judgeASettled.reason.message : String(judgeASettled.reason);
    const kind = judgeASettled.reason instanceof JudgeProviderDownError ? "all OpenAI candidates down" : "judge-A failed";
    console.error(`    [JUDGE-FAIL] ${kind}: ${openaiError}`);
  }

  if (judgeBSettled.status === "fulfilled") {
    scores_b = judgeBSettled.value;
  } else {
    anthropicError = judgeBSettled.reason instanceof Error ? judgeBSettled.reason.message : String(judgeBSettled.reason);
    if (anthropicKey) {
      console.error(`    [JUDGE-FAIL] judge-B: ${anthropicError}`);
    }
  }

  // Task #2440 — write JudgeCallDiagnostic artifacts for both slots.
  if (diagCtx) {
    writeDiagnostic(
      diagCtx.sourceCollectionRunId, SCORE_RUN_ID,
      output.fixture_id, "A", 1,
      "openai", JUDGE_A_MODEL,
      judgeASettled.status === "fulfilled" ? "openai" : null,
      judgeASettled.status === "fulfilled" ? (adoptedJudgeA ?? null) : null,
      judgeRequestStartedAt, judgeResponseReceivedAt,
      judgeASettled.status === "rejected" ? openaiError : null,
      judgeASettled.status === "fulfilled",
    );
    writeDiagnostic(
      diagCtx.sourceCollectionRunId, SCORE_RUN_ID,
      output.fixture_id, "B", 1,
      "anthropic", JUDGE_B_MODEL,
      judgeBSettled.status === "fulfilled" ? "anthropic" : null,
      judgeBSettled.status === "fulfilled" ? JUDGE_B_MODEL : null,
      judgeRequestStartedAt, judgeResponseReceivedAt,
      judgeBSettled.status === "rejected" ? anthropicError : null,
      judgeBSettled.status === "fulfilled",
    );
  }

  // ── Symmetric degradation ────────────────────────────────────────────────
  // dual → average both real judges. single_* → the one real judge alone
  // (NEVER averaged with a sentinel). both down → scoring_error, no file.
  if (scores_a && scores_b) {
    const consensus = averageScores(scores_a, scores_b);
    consensus.judge_reasoning = `Consensus of ${adoptedJudgeA} and ${JUDGE_B_MODEL}.`;
    return {
      fixture_id: output.fixture_id,
      model: output.model,
      judge_model_a: adoptedJudgeA as string,
      judge_model_b: JUDGE_B_MODEL,
      judge_mode: "dual",
      scores_a,
      scores_b,
      consensus,
      scored_at_iso: new Date().toISOString(),
    };
  }

  if (scores_a && !scores_b) {
    console.log(`    [JUDGE-B] unavailable (${anthropicError}) — scoring with judge-A (${adoptedJudgeA}) alone`);
    return {
      fixture_id: output.fixture_id,
      model: output.model,
      judge_model_a: adoptedJudgeA as string,
      judge_model_b: `${adoptedJudgeA}(judge-B unavailable: ${anthropicError})`,
      judge_mode: "single_a_only",
      scores_a,
      scores_b: scores_a,
      consensus: scores_a,
      scored_at_iso: new Date().toISOString(),
    };
  }

  if (!scores_a && scores_b) {
    console.log(`    [JUDGE-A] OpenAI unavailable (${openaiError}) — scoring with judge-B (${JUDGE_B_MODEL}) alone`);
    return {
      fixture_id: output.fixture_id,
      model: output.model,
      judge_model_a: `${JUDGE_B_MODEL}(judge-A unavailable: ${openaiError})`,
      judge_model_b: JUDGE_B_MODEL,
      judge_mode: "single_b_only",
      scores_a: scores_b,
      scores_b,
      consensus: scores_b,
      scored_at_iso: new Date().toISOString(),
    };
  }

  // Both judges unavailable — cannot produce a legitimate score.
  const combined = `both judges unavailable — OpenAI: ${openaiError}; Anthropic: ${anthropicError}`;
  return {
    fixture_id: output.fixture_id,
    model: output.model,
    judge_model_a: JUDGE_A_MODEL,
    judge_model_b: JUDGE_B_MODEL,
    judge_mode: "dual",
    scores_a: placeholder,
    scores_b: placeholder,
    consensus: placeholder,
    scored_at_iso: new Date().toISOString(),
    scoring_error: combined,
  };
}

// ── Fixture snapshot integrity ─────────────────────────────────────────────
// Task #2448 — FixtureHashMismatch and verifyFixtureSnapshotsAgainstCurrentHead
// have been moved to provenance.ts so score-track2.ts can share them without
// creating a circular dependency. Re-exported here for backward compatibility.
export type { FixtureHashMismatch } from "./provenance";
export { verifyFixtureSnapshotsAgainstCurrentHead } from "./provenance";

// ── Scored-answer resolver ─────────────────────────────────────────────────
/**
 * Resolve which field was actually used as the scored text, returning both
 * the text and its provenance source label atomically so they are always
 * consistent.
 *
 * - `deliveredAnswer` (non-null, non-undefined): the canonical delivery-chain
 *   output. Used when present (may be an empty string in edge cases).
 * - `output_legacy` (null or absent): the raw collection output field.
 *
 * Uses `!= null` (catches both null and undefined) rather than the prior
 * `!== undefined` check, which mislabeled `null` as "deliveredAnswer" while
 * the `??` operator in the scoring call correctly fell back to `output`.
 *
 * Exported for unit tests that verify label/text consistency.
 */
export function resolveScoredAnswer(output: {
  deliveredAnswer?: string | null;
  output: string;
}): { text: string; source: "deliveredAnswer" | "output_legacy" } {
  if (output.deliveredAnswer != null) {
    return { text: output.deliveredAnswer, source: "deliveredAnswer" };
  }
  return { text: output.output, source: "output_legacy" };
}

/**
 * Task #2454 — FIX 2: gate that rejects artifacts where both the
 * delivery-chain answer and the raw output field are absent.
 *
 * Returns `{ scorable: true, text, source }` when a usable answer exists,
 * or `{ scorable: false, reason }` when both fields are absent, preventing
 * an empty-string sentinel score from being produced and counted as a real result.
 *
 * Exported for unit tests.
 */
export function resolveScoreableAnswer(output: {
  deliveredAnswer?: string | null;
  output: string;
}): { scorable: true; text: string; source: "deliveredAnswer" | "output_legacy" } | { scorable: false; reason: string } {
  if (output.deliveredAnswer == null && (!output.output || output.output.trim() === "")) {
    return { scorable: false, reason: "no_usable_answer:deliveredAnswer_null_output_empty" };
  }
  const resolved = resolveScoredAnswer(output);
  return { scorable: true, text: resolved.text, source: resolved.source };
}

// ── Main ──────────────────────────────────────────────────────────────────

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function scorePath(model: ModelId, fixtureId: string): string {
  return path.join(OUTPUT_DIR, `score--${model}--${fixtureId}.json`);
}

function discoverInputModels(fixtures: readonly CompetitiveFixture[]): ModelId[] {
  if (!fs.existsSync(INPUTS_DIR)) return [];
  const fixtureIds = new Set(fixtures.map((fixture) => fixture.id));
  const seen = new Set<ModelId>();
  for (const file of fs.readdirSync(INPUTS_DIR).filter((name) => name.endsWith(".json") && !name.endsWith(".receipt.json"))) {
    try {
      const output = JSON.parse(fs.readFileSync(path.join(INPUTS_DIR, file), "utf8")) as ModelOutput;
      if (output.model && fixtureIds.has(output.fixture_id)) seen.add(output.model);
    } catch { /* an invalid artifact is surfaced as a missing matrix cell below */ }
  }
  const models = Array.from(seen).sort();

  if (models.includes("resonance")) {
    return ["resonance", ...models.filter((model) => model !== "resonance")] as ModelId[];
  }
  return models as ModelId[];
}

/**
 * Warns at startup if any competitor model has no entry in modelIdToProducerFamily().
 * Called after models are resolved from any source (CLI, manifest, or discovery)
 * so the warning fires regardless of how the run was invoked.
 */
function warnUnknownProviderFamilies(models: readonly ModelId[]): void {
  for (const model of models) {
    if (model === "resonance") continue;
    if (modelIdToProducerFamily(model) === "unknown") {
      console.warn(
        `[WARN] Competitor model "${model}" has no provider family mapping in judge-registry-part1b.ts. ` +
        `Every Part 1B cell for this model will receive status=invalid_provenance. ` +
        `Add "${model}" to modelIdToProducerFamily() in ` +
        `scripts/benchmarks/competitive/judge-registry-part1b.ts before running a publishable score.`,
      );
    }
  }
}

function loadCollectionManifest(): CollectionRunManifest | undefined {
  const manifestPath = path.join(INPUTS_DIR, "collection-run-manifest.json");
  if (!fs.existsSync(manifestPath)) return undefined;
  return JSON.parse(fs.readFileSync(manifestPath, "utf8")) as CollectionRunManifest;
}

function writeRunManifest(manifest: Track1RunManifest): void {
  fs.writeFileSync(
    path.join(OUTPUT_DIR, "track1-run-manifest.json"),
    JSON.stringify(manifest, null, 2),
  );
}

/**
 * Task #2448 — Write a recovery export alongside the run manifest.
 * The recovery export contains:
 *   - fixture_snapshots: text + hashes from the collection manifest so
 *     fixture integrity can be verified without reading HEAD.
 *   - scored_cells: per-cell provenance hashes (output_hash, selected_answer_hash,
 *     score_hash, judge models, report_inclusion) sufficient to independently
 *     verify a score without replaying judge calls.
 *   - run_state_tag: explicit governance lifecycle label.
 *
 * Written to track1-recovery-export.json in the output directory. Silently
 * skipped if the output directory does not exist (e.g. dry-run tests).
 */
function writeRecoveryExport(recovery: Track1RecoveryExport): void {
  if (!fs.existsSync(OUTPUT_DIR)) return;
  fs.writeFileSync(
    path.join(OUTPUT_DIR, "track1-recovery-export.json"),
    JSON.stringify(recovery, null, 2),
  );
}

// ── Part 1B scoring helpers ───────────────────────────────────────────────

function part1bScorePath(model: ModelId, fixtureId: string): string {
  return path.join(OUTPUT_DIR, `score1b--${model}--${fixtureId}.json`);
}

function resolveProducerProviderFamily(output: ModelOutput, model: ModelId): string | null {
  // For RESONANCE: use the persisted producerProviderFamily from the receipt when present.
  // If absent (outputs collected before provenance stamping was added), fall back to "openai"
  // because RESONANCE's primary synthesis provider is OpenAI (gpt-5 / gpt-4o).
  if (model === "resonance") {
    if (typeof output.producerProviderFamily === "string" && output.producerProviderFamily) {
      return output.producerProviderFamily;
    }
    return "openai";
  }
  // For competitor models: derive statically from model ID.
  const family = modelIdToProducerFamily(model);
  return family === "unknown" ? null : family;
}

async function scorePart1BForCell(
  fixture: CompetitiveFixture,
  model: ModelId,
  output: ModelOutput,
  calibrationPassed: boolean,
  judgeCallFn: JudgeCallFn,
): Promise<{ score: Part1BScore; scoreFile: string | null }> {
  const contract = fixture.task_contract;
  if (!contract) {
    const score: Part1BScore = {
      fixture_id: fixture.id,
      model,
      status: "ineligible_no_contract",
      reason: "fixture has no task_contract",
    };
    return { score, scoreFile: null };
  }

  // Use deliveredAnswer only when it is a non-empty string; RESONANCE outputs may
  // have deliveredAnswer:"" with the actual content in output.
  const scoredText = (typeof output.deliveredAnswer === "string" && output.deliveredAnswer.length > 0)
    ? output.deliveredAnswer
    : (output.output ?? "");
  const ohash = provSha256(scoredText);
  const chash = contractHash(contract);

  // Determine producer family for judge-panel selection.
  const producerFamily = resolveProducerProviderFamily(output, model);
  const outputWithFamily: ModelOutput = { ...output, producerProviderFamily: producerFamily };

  const score = await scorePart1BCell(
    outputWithFamily,
    fixture,
    contract,
    ohash,
    chash,
    calibrationPassed,
    judgeCallFn,
  );

  if (score.status === "scored" || score.status === "disputed_gate") {
    const sp = part1bScorePath(model, fixture.id);
    fs.writeFileSync(sp, JSON.stringify({ ...score, scored_at_iso: new Date().toISOString() }, null, 2));
    return { score, scoreFile: path.basename(sp) };
  }

  return { score, scoreFile: null };
}

async function main(): Promise<void> {
  // --validate-only: print fixture/model manifest without making any network or
  // provider calls. Useful for verifying fixture counts and expected cell counts
  // before a real scoring run. Does not require --inputs or --output.
  if (VALIDATE_ONLY) {
    const fixtureSubset = ONLY_FIXTURES
      ? COMPETITIVE_FIXTURES.filter((f) => ONLY_FIXTURES!.includes(f.id))
      : COMPETITIVE_FIXTURES;
    const fixtureIds = fixtureSubset.map((f) => f.id);
    const modelIds: string[] = ONLY_MODELS ?? [];
    const cellCountNote =
      modelIds.length === 0
        ? "unknown — no --model specified; model count discovered from --inputs at score time"
        : `${fixtureIds.length} × ${modelIds.length} = ${fixtureIds.length * modelIds.length}`;
    console.log(
      JSON.stringify(
        {
          mode: "validate_only",
          fixture_count: fixtureIds.length,
          fixture_ids: fixtureIds,
          model_ids: modelIds,
          expected_cell_count: cellCountNote,
          judge_a_model: JUDGE_A_MODEL,
          judge_b_model: JUDGE_B_MODEL,
          run_scope: RUN_SCOPE,
          rubric_hash: RUBRIC_HASH,
          content_rubric_hash: CONTENT_RUBRIC_HASH,
          inputs_dir: _rawInputsDir ?? "(not specified)",
          output_dir: _rawOutputDir ?? "(not specified)",
        },
        null,
        2,
      ),
    );
    return;
  }

  if (!_rawInputsDir || !_rawOutputDir) {
    console.error(
      "[ERROR] --inputs and --output are required. " +
        "Both must belong to the same benchmark run folder.",
    );
    process.exit(1);
  }
  INPUTS_DIR = _rawInputsDir;
  OUTPUT_DIR = _rawOutputDir;
  assertRunScopedDirectory(INPUTS_DIR, ["outputs", "controlled-outputs"]);
  assertRunScopedDirectory(OUTPUT_DIR, "scores");

  // H4 — official_full requires explicit --judge-a and --judge-b args
  // (loaded from calibration artifacts by the orchestrator).
  assertOfficialFullJudgeArgs(RUN_SCOPE, getArg("--judge-a"), getArg("--judge-b"));

  ensureDir(OUTPUT_DIR);

  const collectionManifest = loadCollectionManifest();
  const selectedFixtureIds = ONLY_FIXTURES ?? collectionManifest?.fixture_ids;
  const fixtures = selectedFixtureIds
    ? COMPETITIVE_FIXTURES.filter((f) => selectedFixtureIds.includes(f.id))
    : COMPETITIVE_FIXTURES;

  // Task #2448 — governed-run snapshot requirement: if the manifest has a
  // collection_run_id (indicating a governed cohort), it MUST also contain
  // fixture_snapshots. Scoring without snapshots from a governed run risks
  // evaluating against drifted fixture text since HEAD is the only source.
  // Fail closed to require re-collection with the new resonance-collect.ts.
  if (collectionManifest?.collection_run_id && !(collectionManifest.fixture_snapshots?.length)) {
    console.error(
      `[FIXTURE_SNAPSHOTS_MISSING] Governed collection run ` +
      `(collection_run_id=${collectionManifest.collection_run_id}) ` +
      `has no fixture_snapshots in the manifest. ` +
      `Re-collect with the current resonance-collect.ts to generate fixture snapshots — ` +
      `fixture snapshot locking is required for governed scoring runs.`,
    );
    process.exit(1);
  }

  // Task #2448 — fixture snapshot integrity check. When the collection manifest
  // contains fixture_snapshots, verify that the promptHash recorded at collection
  // time still matches sha256(currentFixture.prompt) from HEAD. Prompt drift
  // means the scorer would evaluate an output against a different prompt than
  // the model saw — producing scores that are not attributable to the model's
  // behaviour on the collected prompt. Fail closed rather than silently scoring
  // with drifted text.
  if (collectionManifest?.fixture_snapshots?.length) {
    const mismatches = verifyFixtureSnapshotsAgainstCurrentHead(
      collectionManifest.fixture_snapshots,
      fixtures,
    );
    if (mismatches.length > 0) {
      for (const m of mismatches) {
        console.error(
          `[FIXTURE_HASH_MISMATCH] ${m.fixtureId}: manifest snapshot promptHash=${m.snapshotPromptHash} ` +
          `but current HEAD promptHash=${m.currentPromptHash}. ` +
          `Fixture text has drifted since collection. Re-collect before scoring.`,
        );
      }
      process.exit(1);
    }
    console.log(`[FIXTURE-INTEGRITY] All ${collectionManifest.fixture_snapshots.length} fixture snapshots match current HEAD.`);
  }

  // Task #2448 — build a map from fixtureId → CompetitiveFixture using the
  // snapshot's prompt and evaluatorContext as the operative text source.
  // Because the hash gate above guarantees snapshot text === HEAD text (or
  // exits), the scoring behaviour is identical; but the data flow now derives
  // explicitly from the manifest snapshot rather than from the live HEAD
  // fixture registry. Legacy manifests that lack fixture_snapshots (no
  // collection_run_id) may fall back to HEAD fixtures.
  const snapshotFixtureMap = new Map<string, CompetitiveFixture>();
  if (collectionManifest?.fixture_snapshots?.length) {
    for (const snap of collectionManifest.fixture_snapshots) {
      const headFixture = fixtures.find((f) => f.id === snap.fixtureId);
      if (headFixture) {
        snapshotFixtureMap.set(snap.fixtureId, {
          ...headFixture,
          prompt: snap.prompt,
          evaluator_context: snap.evaluatorContext ?? undefined,
        });
      }
    }
  }

  // Task #2448 — governed-run snapshot coverage completeness: verify every
  // fixture being scored has a snapshot entry. A partial manifest could
  // silently fall back to HEAD text for uncovered fixtures, violating fixture
  // immutability. This check is in addition to the empty-snapshot guard above
  // because verifyFixtureSnapshotsAgainstCurrentHead only validates provided
  // rows — it cannot detect missing rows.
  if (collectionManifest?.collection_run_id && snapshotFixtureMap.size > 0) {
    const uncoveredFixtures = fixtures.filter((f) => !snapshotFixtureMap.has(f.id));
    if (uncoveredFixtures.length > 0) {
      console.error(
        `[FIXTURE_SNAPSHOTS_INCOMPLETE] Governed run (collection_run_id=${collectionManifest.collection_run_id}) ` +
        `has ${uncoveredFixtures.length} fixture(s) with no snapshot entry: ` +
        `${uncoveredFixtures.map((f) => f.id).join(", ")}. ` +
        `Re-collect with the current resonance-collect.ts to generate complete fixture snapshots.`,
      );
      process.exit(1);
    }
  }

  const models = ONLY_MODELS ?? collectionManifest?.model_ids ?? discoverInputModels(fixtures);
  if (models.length === 0) throw new Error(`No benchmark model outputs found in ${INPUTS_DIR}`);
  warnUnknownProviderFamilies(models);

  // ── Judge pre-flight probe ─────────────────────────────────────────────
  // Probe every judge family that will be used before any scoring begins.
  // If the Google waterfall (or any other family) is completely unavailable,
  // we abort here with a clear error instead of silently dropping cells and
  // producing a KEY ACCOUNTING DEFECT in the final report.
  //
  // Which families are needed:
  //   - "openai" and "google" are always needed (they appear in the panel for
  //     anthropic and openai producers respectively).
  //   - "anthropic" is always needed (it appears in panels for openai and google
  //     producers, and as fallback for RESONANCE).
  //   - All three are therefore needed whenever any fixture has a task_contract,
  //     since Part 1B selects panels based on per-cell producer families.
  const hasAnyPart1BFixtures = fixtures.some((f) => f.task_contract);
  const familiesToProbe: JudgeFamily[] = hasAnyPart1BFixtures
    ? ["openai", "anthropic", "google"]
    : [];

  if (familiesToProbe.length > 0) {
    console.log(`\n[PREFLIGHT] Probing judge families: ${familiesToProbe.join(", ")}...`);
    const probeResults = await runJudgePreflight(familiesToProbe);
    let preflightFailed = false;
    for (const result of probeResults) {
      if (result.available) {
        console.log(`[PREFLIGHT] ${result.family}: OK — adopted model: ${result.adoptedModel}`);
      } else {
        preflightFailed = true;
        const errorDetails = Object.entries(result.errors)
          .map(([k, v]) => `${k}: ${v}`)
          .join("; ");
        console.error(
          `[PREFLIGHT-FAIL] Judge family "${result.family}" is unavailable — all models failed.\n` +
          `  Tried: ${result.triedModels.length > 0 ? result.triedModels.join(", ") : "(none)"}\n` +
          `  Errors: ${errorDetails || "(none)"}\n` +
          `  Cells requiring the "${result.family}" judge will be unscored, causing a KEY ACCOUNTING DEFECT.\n` +
          `  Fix the "${result.family}" API key or quota before running a publishable score.`,
        );
      }
    }
    if (preflightFailed) {
      console.error(
        `\n[PREFLIGHT-ABORT] One or more judge families are unavailable. Aborting before scoring begins.\n` +
        `  Running with unavailable judges produces silent cell drops and a non-publishable report.\n` +
        `  Resolve the above errors and retry.`,
      );
      process.exit(1);
    }
    console.log(`[PREFLIGHT] All judge families reachable. Proceeding with scoring.\n`);
  }

  // Task #2440 — resolve cohort identity from the collection manifest and
  // verify no mixed-cohort files are present before any scoring begins.
  const sourceCollectionRunId: string | null = collectionManifest?.collection_run_id ?? null;
  if (sourceCollectionRunId) {
    console.log(`[COHORT] Source collection run ID: ${sourceCollectionRunId}`);
  } else {
    console.log(`[COHORT] No collection_run_id in manifest — cohort mixing detection will be limited.`);
  }
  // Scan all input output files to detect mixed collection run IDs.
  if (fs.existsSync(INPUTS_DIR)) {
    const seenRunIds = new Set<string>();
    for (const file of fs.readdirSync(INPUTS_DIR)) {
      if (!file.endsWith(".json")) continue;
      try {
        const data = JSON.parse(fs.readFileSync(path.join(INPUTS_DIR, file), "utf8")) as Record<string, unknown>;
        const prov = data.provenance as Record<string, unknown> | undefined;
        const runId = typeof prov?.collection_run_id === "string" ? prov.collection_run_id : null;
        if (runId) seenRunIds.add(runId);
      } catch { /* ignore unreadable or non-output files */ }
    }
    if (seenRunIds.size > 1) {
      // Task #2440 — hard reject mixed cohorts before scoring begins.
      // Scores from different collection runs are NOT comparable.
      console.error(
        `[COHORT-FAIL] Mixed collection run IDs detected in ${INPUTS_DIR}: ${Array.from(seenRunIds).join(", ")}\n` +
        `  Scores from mixed cohorts are NOT directly comparable.\n` +
        `  Re-collect all fixtures from a single collection run before scoring.`,
      );
      process.exit(1);
    } else if (seenRunIds.size === 1) {
      const foundId = Array.from(seenRunIds)[0];
      if (sourceCollectionRunId && foundId !== sourceCollectionRunId) {
        console.error(
          `[COHORT-FAIL] Input file run ID (${foundId}) does not match manifest run ID (${sourceCollectionRunId}).\n` +
          `  The manifest and the collected output files do not agree on cohort identity.\n` +
          `  Re-collect all fixtures or pass the correct manifest with --collection-manifest.`,
        );
        process.exit(1);
      } else {
        console.log(`[COHORT] All input files share collection run ID: ${foundId}`);
      }
    }
  }

  const startedAt = new Date();
  const manifest: Track1RunManifest = {
    schema_version: COMPETITIVE_SCHEMA_VERSION,
    run_id: `track1-${startedAt.toISOString().replace(/[-:.TZ]/g, "")}`,
    started_at_iso: startedAt.toISOString(),
    completed_at_iso: null,
    fixtures_version: FIXTURES_VERSION,
    fixture_ids: fixtures.map((fixture) => fixture.id),
    model_ids: models,
    requested_judge_model_a: JUDGE_A_MODEL,
    requested_judge_model_b: JUDGE_B_MODEL,
    rubric_version: RUBRIC_VERSION,
    rubric_hash: RUBRIC_HASH,
    content_rubric_version: CONTENT_QUALITY_RUBRIC_VERSION,
    content_rubric_hash: CONTENT_RUBRIC_HASH,
    scoring_protocol_version: SCORING_PROTOCOL_VERSION,
    cells: [],
    run_scope: RUN_SCOPE,
    // Task #2440 — cohort identity links this scoring run to its source data.
    source_collection_run_id: sourceCollectionRunId,
    score_run_id: SCORE_RUN_ID,
    part1b_cells: [],
    part1b_calibration_status: "NOT_RUN",
    part1b_rubric_version: PART1B_RUBRIC_VERSION,
    part1b_rubric_hash: PART1B_RUBRIC_HASH,
    part1b_calibration_version: PART1B_CALIBRATION_VERSION,
    part1b_calibration_hash: PART1B_CALIBRATION_HASH,
    part1b_scoring_protocol_version: PART1B_SCORING_PROTOCOL_VERSION,
    part1b_expected_cells: 0,
    part1b_completed_cells: 0,
    part1b_disputed_cells: 0,
    part1b_invalid_provenance_cells: 0,
    part1b_unscored_cells: 0,
  };
  writeRunManifest(manifest);

  // ── Part 1B calibration ────────────────────────────────────────────────
  // Run calibration once before the scoring loop. Use the default judge callFn.
  // Calibration must pass before any cells are scored (returns calibration_failed status).
  let calibrationPassed = false;
  let calibrationFile: string | null = null;

  console.log(`\n[PART1B] Running calibration (${PART1B_CALIBRATION_VERSION}) before scoring...`);
  try {
    // Build a unified judgeCallFn that routes to the appropriate provider.
    const calibJudgeFn: JudgeCallFn = async (spec, systemPrompt, userPrompt) => callJudge(spec, systemPrompt, userPrompt);
    const calResult: CalibrationResult = await runPart1BCalibration(calibJudgeFn, RUN_SCOPE);
    manifest.part1b_calibration_status = calResult.status;
    calibrationPassed = calResult.status === "PASSED";
    calibrationFile = path.join(OUTPUT_DIR, "part1b-calibration-result.json");
    fs.writeFileSync(calibrationFile, JSON.stringify(calResult, null, 2));
    manifest.part1b_calibration_file = path.basename(calibrationFile);
    console.log(`[PART1B] Calibration: ${calResult.status} (aggregate: ${(calResult.aggregate_pass_rate * 100).toFixed(0)}%)`);
    if (!calibrationPassed) {
      console.error(`[PART1B] Calibration FAILED — Part 1B cells will be marked calibration_failed.`);
      for (const f of calResult.failures.slice(0, 5)) console.error(`  - ${f}`);
    }
  } catch (err: unknown) {
    console.error(`[PART1B] Calibration threw — Part 1B cells will be marked calibration_failed:`, err instanceof Error ? err.message : String(err));
    manifest.part1b_calibration_status = "FAILED";
  }
  writeRunManifest(manifest);

  console.log(`\n═══ RESONANCE Competitive Benchmark — Layer 5: Comparative Analysis Scoring ═══`);
  console.log(`Judge A: ${JUDGE_A_MODEL}`);
  console.log(`Judge B: ${JUDGE_B_MODEL}`);
  console.log(`Inputs: ${INPUTS_DIR}`);
  console.log(`Output: ${OUTPUT_DIR}`);
  console.log(`Expected matrix: ${fixtures.length} fixtures × ${models.length} models = ${fixtures.length * models.length} cells`);
  if (SINCE_TS !== null) {
    console.log(`Since:  ${SINCE_RAW} (score files older than this will be re-scored)`);
  }
  console.log();

  let scored = 0;
  let skipped = 0;
  let restaled = 0;
  let missing = 0;
  let ineligible = 0;
  let errors = 0;

  for (const fixture of fixtures) {
    for (const model of models) {
      // Task #2448 — resolve operative fixture from the manifest snapshot map.
      // In governed mode the coverage check above guarantees a snapshot entry
      // for every scored fixture. Fail closed rather than silently using HEAD
      // fixture text if the coverage guard is somehow bypassed at runtime.
      const operativeFixtureFromSnapshot = snapshotFixtureMap.get(fixture.id);
      if (collectionManifest?.collection_run_id && snapshotFixtureMap.size > 0 && !operativeFixtureFromSnapshot) {
        throw new Error(
          `[FIXTURE_SNAPSHOTS_INCOMPLETE] No snapshot entry for governed-run fixture ${fixture.id}. ` +
          `The pre-scan coverage check should have caught this — re-collect before scoring.`,
        );
      }
      const operativeFixture: CompetitiveFixture = operativeFixtureFromSnapshot ?? fixture;

      const file = path.join(INPUTS_DIR, `${model}--${fixture.id}.json`);
      if (!fs.existsSync(file)) {
        console.error(`  [MISSING] ${model} × ${fixture.id} — no collected output artifact`);
        manifest.cells.push({ fixture_id: fixture.id, model, status: "missing_output", reason: "output file absent" });
        missing++;
        continue;
      }

      let modelOutput: ModelOutput;
      try {
        modelOutput = JSON.parse(fs.readFileSync(file, "utf8")) as ModelOutput;
      } catch (error) {
        const reason = `invalid output JSON: ${error instanceof Error ? error.message : String(error)}`;
        console.error(`  [MISSING] ${model} × ${fixture.id} — ${reason}`);
        manifest.cells.push({ fixture_id: fixture.id, model, status: "missing_output", reason });
        missing++;
        continue;
      }

      const execution = classifyOutputForScoring(modelOutput);
      if (!execution.scorable) {
        console.error(`  [INELIGIBLE] ${model} × ${fixture.id} — ${execution.classification}: ${execution.reason}`);
        manifest.cells.push({
          fixture_id: fixture.id, model, status: "ineligible_execution",
          reason: `${execution.classification}: ${execution.reason}`,
          output_hash: modelOutput.provenance?.output_hash,
        });
        ineligible++;
        continue;
      }

      // Bind the artifact's declared producer to the exact matrix cell/filename
      // being scored. Self-consistent provenance alone cannot detect a file
      // copied under another model's name. Use operativeFixture so provenance
      // validation checks against the snapshot-sourced prompt hash.
      const artifactValidation = validateCollectedArtifact(modelOutput, operativeFixture, model);
      if (!artifactValidation.valid) {
        console.error(`  [INELIGIBLE] ${model} × ${fixture.id} — ${artifactValidation.reason}`);
        manifest.cells.push({ fixture_id: fixture.id, model, status: "ineligible_execution", reason: artifactValidation.reason });
        ineligible++;
        continue;
      }

      // Task #2454 — FIX 2: reject artifacts where both deliveredAnswer and output are absent.
      // A null deliveredAnswer with empty output means no usable answer was produced — scoring
      // such an artifact would produce a sentinel score from an empty string.
      const _scoreableCheck = resolveScoreableAnswer(modelOutput);
      if (!_scoreableCheck.scorable) {
        console.error(`  [INELIGIBLE] ${model} × ${fixture.id} — ${_scoreableCheck.reason}: no scoreable answer present`);
        manifest.cells.push({
          fixture_id: fixture.id, model, status: "ineligible_execution",
          reason: _scoreableCheck.reason,
          output_hash: modelOutput.provenance?.output_hash,
        });
        ineligible++;
        continue;
      }

      const currentSessionId: number | null =
        modelOutput.resonance_diagnostics?.sessionId ?? null;

      const sp = scorePath(model, fixture.id);
      const expected = expectedScoreProvenance(operativeFixture, modelOutput);

      if (!OVERWRITE && fs.existsSync(sp)) {
        const staleReason = checkExistingScoreFile(sp, currentSessionId, SINCE_TS, expected);

        if (staleReason === null) {
          console.log(`  [REUSE] ${model} × ${fixture.id} — input, fixture, rubric, and judge panel provenance match`);
          manifest.cells.push({
            fixture_id: fixture.id, model, status: "reused",
            output_hash: expected.output_hash, score_file: path.basename(sp),
            // Task #2448 — record original output artifact path for recovery tooling.
            output_path: path.basename(file),
          });
          skipped++;
          continue;
        }
        console.log(`  [RESTALE] ${model} × ${fixture.id} — ${staleReason} — rescoring`);
        restaled++;
      }

      console.log(`  [SCORE] ${model} × ${fixture.id}...`);
      const score = bindScoreProvenance(await scoreOutput(operativeFixture, modelOutput, { sourceCollectionRunId }), expected);
      // Task #2440 — stamp cohort identity into the per-artifact provenance block
      // so every score file is self-describing about which collection run it came from.
      if (score.provenance) {
        score.provenance.score_run_id = SCORE_RUN_ID;
        score.provenance.source_collection_run_id = sourceCollectionRunId;
      }

      if (score.scoring_error) {
        // Both judges were unavailable — do NOT write a placeholder score file.
        // Leaving no file means the next run will retry this pair instead of
        // treating a provider outage as a real (sentinel) score.
        errors++;
        manifest.cells.push({ fixture_id: fixture.id, model, status: "scoring_error", reason: score.scoring_error, output_hash: expected.output_hash });
        console.error(`    [UNSCORED] ${model} × ${fixture.id} — ${score.scoring_error} (no score written)`);
        await sleep(500);
        continue;
      }

      const { consensus } = score;
      console.log(`    [8D-OBSERVED] total=${consensus.total} (U:${consensus.usefulness} T:${consensus.trustworthiness} Sp:${consensus.specificity} EI:${consensus.emotional_intelligence} A:${consensus.actionability} D:${consensus.decisiveness} N:${consensus.nuance} AE:${consensus.after_effect})`);

      // Separate blind content/usefulness instrument. Its result is persisted
      // beside, but never blended into, the legacy eight-dimension consensus.
      const contentQualityPanel = await scoreContentQuality(operativeFixture, modelOutput);
      score.content_quality_panel = contentQualityPanel;
      const panelOutcome = assessTrack1JudgePanels(
        score,
        contentQualityPanel,
        JUDGE_A_MODEL,
        JUDGE_B_MODEL,
      );
      if (panelOutcome.status === "scoring_error") {
        // Count the cell once even when both panels have multiple failures. This
        // counter controls the non-zero process exit below.
        errors++;
        console.error(`    [PANEL-DEGRADED] ${model} × ${fixture.id} — ${panelOutcome.reason}`);
      } else {
        scored++;
        console.log(`    [8D-OK] requested dual-provider panel confirmed`);
        console.log(`    [CONTENT-OK] total=${contentQualityPanel.consensus.total}`);
      }

      // Task #2380: record which field was used as the scored text for provenance.
      // resolveScoredAnswer atomically binds the text and its source label so they
      // are always consistent: null deliveredAnswer → output_legacy (the prior
      // `!== undefined` check mislabeled null as "deliveredAnswer" while `??` fell
      // back to the raw output field).
      const { text: officialScoredText, source: scoredAnswerSource } = resolveScoredAnswer(modelOutput);

      // Task #2380: diagnostic rawSynthesis scoring — score the pre-delivery-chain
      // synthesis if it is present and substantively different from the official
      // scored text. Emitted as rawSynthesis_diagnostic_scores (diagnostic: true).
      // NEVER used as the official score — only for delivery-chain divergence auditing.
      const rawSynthCandidateText =
        typeof modelOutput.rawSynthesis === "string" && modelOutput.rawSynthesis.trim().length > 50
          ? modelOutput.rawSynthesis
          : null;
      let rawSynthesisDiagnosticScores: Track1Score["rawSynthesis_diagnostic_scores"] = null;
      if (rawSynthCandidateText && rawSynthCandidateText !== officialScoredText) {
        console.log(`    [DIAG] scoring rawSynthesis for provenance (${rawSynthCandidateText.length} chars)...`);
        const rawSynthFakeOutput: ModelOutput = {
          ...modelOutput,
          output: rawSynthCandidateText,
          deliveredAnswer: undefined,
        };
        const rawSynthScore = await scoreOutput(operativeFixture, rawSynthFakeOutput);
        if (!rawSynthScore.scoring_error) {
          rawSynthesisDiagnosticScores = {
            scores_a: rawSynthScore.scores_a,
            scores_b: rawSynthScore.scores_b,
            consensus: rawSynthScore.consensus,
            diagnostic: true,
          };
          const dc = rawSynthScore.consensus;
          console.log(`    [DIAG-OK] rawSynthesis total=${dc.total} (delta from official: ${(dc.total - consensus.total).toFixed(2)})`);
        }
      }

      const scoreWithMeta: Track1Score & { sessionId: number | null } = {
        ...score,
        sessionId: currentSessionId,
        scored_answer_source: scoredAnswerSource,
        rawSynthesis_diagnostic_scores: rawSynthesisDiagnosticScores,
      };
      // Task #2448 — capture JSON string before writing so we can hash it
      // for the per-cell score_hash provenance field without a second file read.
      const scoreJson = JSON.stringify(scoreWithMeta, null, 2);
      fs.writeFileSync(sp, scoreJson);
      manifest.cells.push({
        fixture_id: fixture.id, model,
        status: panelOutcome.status,
        ...(panelOutcome.reason ? { reason: panelOutcome.reason } : {}),
        output_hash: expected.output_hash, score_file: path.basename(sp),
        // Task #2448 — per-cell provenance fields required by the cohort manifest spec
        session_id: currentSessionId,
        model_version: modelOutput.provenance?.model_version ?? null,
        selected_answer_hash: expected.output_hash,
        score_hash: sha256(scoreJson),
        report_inclusion: null,
        // Task #2448 — original output artifact path for recovery tooling.
        output_path: path.basename(file),
      });

      // ── Part 1B: score this cell if fixture has a task_contract ───────────
      if (operativeFixture.task_contract) {
        console.log(`    [PART1B] Scoring ${model} × ${fixture.id}...`);
        try {
          const judgeCallFn: JudgeCallFn = async (spec, systemPrompt, userPrompt) =>
            callJudge(spec, systemPrompt, userPrompt);
          const { score: p1bScore, scoreFile } = await scorePart1BForCell(
            operativeFixture, model, modelOutput, calibrationPassed, judgeCallFn,
          );
          const p1bCell: import("./types").Part1BCellRecord = {
            fixture_id: fixture.id,
            model,
            status: p1bScore.status,
            reason: p1bScore.reason,
            output_hash: p1bScore.provenance?.output_hash ?? expected.output_hash,
            contract_hash: p1bScore.provenance?.contract_hash,
            producer_provider_family: p1bScore.producer_provider_family,
            judge_a_family: p1bScore.judge_a_family,
            judge_b_family: p1bScore.judge_b_family,
            final_score: p1bScore.final_score,
            score_file: scoreFile ?? undefined,
          };
          manifest.part1b_cells = [...(manifest.part1b_cells ?? []), p1bCell];
          if (p1bScore.status === "scored") {
            manifest.part1b_completed_cells = (manifest.part1b_completed_cells ?? 0) + 1;
            console.log(`    [PART1B-OK] ${model} × ${fixture.id}: ${p1bScore.final_score?.toFixed(2)}`);
          } else if (p1bScore.status === "disputed_gate") {
            manifest.part1b_disputed_cells = (manifest.part1b_disputed_cells ?? 0) + 1;
            console.log(`    [PART1B-DISPUTED] ${model} × ${fixture.id}: ${p1bScore.reason}`);
          } else if (p1bScore.status === "invalid_provenance") {
            manifest.part1b_invalid_provenance_cells = (manifest.part1b_invalid_provenance_cells ?? 0) + 1;
            console.log(`    [PART1B-INVALID-PROV] ${model} × ${fixture.id}: ${p1bScore.reason}`);
          } else {
            manifest.part1b_unscored_cells = (manifest.part1b_unscored_cells ?? 0) + 1;
            console.log(`    [PART1B-${p1bScore.status.toUpperCase()}] ${model} × ${fixture.id}: ${p1bScore.reason}`);
          }
        } catch (err: unknown) {
          const errMsg = err instanceof Error ? err.message : String(err);
          manifest.part1b_unscored_cells = (manifest.part1b_unscored_cells ?? 0) + 1;
          manifest.part1b_cells = [...(manifest.part1b_cells ?? []), {
            fixture_id: fixture.id, model, status: "unscored", reason: `scorer threw: ${errMsg}`,
          }];
          console.error(`    [PART1B-ERROR] ${model} × ${fixture.id}: ${errMsg}`);
        }
        await sleep(200);
      }

      // Rate limit between judge calls
      await sleep(500);
    }
  }

  // Finalize Part 1B manifest counts
  const fixturesWithContracts = fixtures.filter((f) => f.task_contract);
  manifest.part1b_expected_cells = fixturesWithContracts.length * models.length;
  manifest.completed_at_iso = new Date().toISOString();

  // Task #2440/2448 — record report_validity so consumers can detect partial runs.
  // Task #2448 — run_state_tag makes the lifecycle state machine explicit so
  // partial runs cannot be silently treated as official full results.
  const totalExpected = fixtures.length * models.length;
  const isPartial = missing > 0 || errors > 0;
  const isDiagnostic = RUN_SCOPE === "diagnostic_smoke";
  // Task #2448 — supplemental: operator explicitly restricted fixture or model set.
  // A supplemental run scores a deliberate subset of the full benchmark matrix
  // and must not be interpreted as a complete official run.
  const isSupplemental = !!(ONLY_FIXTURES || ONLY_MODELS);
  const runStateTag: RunStateTag = isDiagnostic
    ? "diagnostic_only"
    : isSupplemental
      ? "supplemental"
      : isPartial
        ? "partial"
        : "full";
  manifest.report_validity = {
    is_partial: isPartial,
    missing_cell_count: missing + errors,
    partial_reason: missing > 0 && errors > 0
      ? `${missing} missing output(s) and ${errors} scoring error(s)`
      : missing > 0
        ? `${missing} missing output(s) out of ${totalExpected} expected`
        : errors > 0
          ? `${errors} scoring error(s) out of ${totalExpected} expected`
          : undefined,
    run_state_tag: runStateTag,
  };
  // Task #2454 — FIX 5: align manifest.run_scope with the computed run_state_tag
  // so the manifest accurately reflects actual run completeness, not just the
  // CLI-supplied initial intent that was recorded at manifest initialisation time.
  manifest.run_scope = runStateTag === "diagnostic_only"
    ? "diagnostic_smoke"
    : runStateTag === "supplemental"
      ? "supplemental"
      : runStateTag === "partial"
        ? "partial"
        : "official_full";

  // Task #2448 — write recovery export alongside the run manifest.
  // The recovery export contains fixture snapshots (for integrity verification)
  // and per-cell provenance hashes (for independent score verification without
  // replaying judge calls). Written regardless of run success/failure.
  writeRecoveryExport({
    schema_version: COMPETITIVE_SCHEMA_VERSION,
    source_collection_run_id: sourceCollectionRunId ?? null,
    score_run_id: manifest.score_run_id ?? null,
    generated_at_iso: new Date().toISOString(),
    run_state_tag: runStateTag,
    fixture_snapshots: collectionManifest?.fixture_snapshots ?? [],
    scored_cells: manifest.cells.map((cell) => ({
      fixture_id: cell.fixture_id,
      model: cell.model,
      output_hash: cell.output_hash,
      selected_answer_hash: cell.selected_answer_hash,
      score_hash: cell.score_hash,
      // judge_a/b_model not on Track1RunCell; derive from run manifest constants.
      judge_a_model: manifest.requested_judge_model_a,
      judge_b_model: manifest.requested_judge_model_b,
      report_inclusion: cell.report_inclusion ?? null,
      // Task #2448 — original paths: score file contains raw judge I/O.
      score_file_path: cell.score_file ? path.join(OUTPUT_DIR, cell.score_file) : null,
      output_file_path: cell.output_path ? path.join(INPUTS_DIR, cell.output_path) : null,
    })),
  });

  writeRunManifest(manifest);

  console.log(`\n═══ Scoring complete ═══`);
  console.log(`  Scored:                     ${scored}`);
  console.log(`  Reused (provenance match):  ${skipped}`);
  console.log(`  Restaled:                   ${restaled}`);
  console.log(`  Missing outputs:            ${missing}`);
  console.log(`  Ineligible executions:      ${ineligible}`);
  console.log(`  Errors:                     ${errors}`);
  console.log(`  Part 1B calibration:        ${manifest.part1b_calibration_status}`);
  console.log(`  Part 1B scored cells:       ${manifest.part1b_completed_cells} / ${manifest.part1b_expected_cells}`);
  console.log(`  Part 1B disputed:           ${manifest.part1b_disputed_cells}`);
  console.log(`  Part 1B invalid provenance: ${manifest.part1b_invalid_provenance_cells}`);
  console.log(`  Manifest:                   ${path.resolve(OUTPUT_DIR, "track1-run-manifest.json")}`);

  if (errors > 0 || missing > 0 || ineligible > 0) process.exit(1);
}

const _thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] === _thisFile || process.argv[1]?.replace(/\.(js)$/, ".ts") === _thisFile) {
  main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
}
