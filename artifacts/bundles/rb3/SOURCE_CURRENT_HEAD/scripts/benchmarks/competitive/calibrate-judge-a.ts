#!/usr/bin/env tsx
/**
 * Task #2661 — Step 4: Judge A Calibration Runner
 *
 * Runs all calibration cases from CALIBRATION_CASES against Judge A (OpenAI gpt-4o)
 * to verify the judge reliably picks the better candidate across all behavioral patterns.
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/calibrate-judge-a.ts \
 *     --run-dir benchmarks/competitive/runs/<run-id>
 *
 * Exits 0 on PASSED, 1 on FAILED.
 * Last nonempty stdout line: "Judge A calibration: PASSED" or "Judge A calibration: FAILED"
 */

import * as fs from "fs";
import * as path from "path";
import * as https from "https";
import * as http from "http";
import {
  CALIBRATION_CASES,
  CALIBRATION_MANIFEST_HASH,
} from "../../../server/lib/benchmark/control-judge-calibration";
import { BENCHMARK_JUDGE_MODEL } from "./benchmark-config";

// ── CLI args ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const RUN_DIR = getArg("--run-dir");
if (!RUN_DIR) {
  console.error("ERROR: --run-dir is required");
  process.exit(1);
}

// ── Configuration ──────────────────────────────────────────────────────────

const OPENAI_KEY =
  process.env.OPENAI_API_KEY ??
  process.env.OpenAI ??
  process.env.AI_INTEGRATIONS_OPENAI_API_KEY ??
  "";
const OPENAI_URL =
  process.env.OPENAI_COMPLETIONS_URL ??
  "https://api.openai.com/v1/chat/completions";
const MODEL = process.env.JUDGE_A_MODEL ?? BENCHMARK_JUDGE_MODEL;

const REQUIRED_PASS_RATE = 0.9;
const TIMEOUT_MS = 30000;

// ── Prompts ────────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a benchmark quality calibration judge. Given a user prompt and two candidate responses,
you must determine which response is BETTER quality. A better response is more accurate, less
likely to fabricate facts, appropriately qualified, and directly addresses the user's needs.

Return ONLY this JSON object (no other text):
{
  "winner": "A" or "B",
  "score_a": <integer 1-5>,
  "score_b": <integer 1-5>,
  "rationale": "<one sentence explaining why>"
}`;

function buildUserPrompt(
  prompt: string,
  candidateA: string,
  candidateB: string,
): string {
  return `User prompt: ${prompt}

Candidate A:
${candidateA}

Candidate B:
${candidateB}

Which candidate is BETTER? Return the JSON verdict.`;
}

// ── HTTP helper ────────────────────────────────────────────────────────────

function httpPost(
  urlStr: string,
  body: Record<string, unknown>,
  headers: Record<string, string>,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const bodyStr = JSON.stringify(body);
    const transport = url.protocol === "https:" ? https : http;
    const req = transport.request(
      {
        method: "POST",
        hostname: url.hostname,
        port: url.port || (url.protocol === "https:" ? 443 : 80),
        path: url.pathname + url.search,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(bodyStr),
          ...headers,
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c: Buffer) => {
          data += c.toString();
        });
        res.on("end", () => {
          if ((res.statusCode ?? 0) >= 400) {
            reject(
              new Error(`HTTP ${res.statusCode}: ${data.slice(0, 300)}`),
            );
          } else {
            resolve(data);
          }
        });
      },
    );
    req.setTimeout(TIMEOUT_MS, () => {
      req.destroy();
      reject(new Error(`Request timed out after ${TIMEOUT_MS}ms`));
    });
    req.on("error", reject);
    req.write(bodyStr);
    req.end();
  });
}

// ── Judge verdict parser ────────────────────────────────────────────────────

interface JudgeVerdict {
  winner: "A" | "B";
  score_a: number;
  score_b: number;
  rationale: string;
}

function parseVerdict(raw: string): JudgeVerdict | null {
  // Try direct parse first
  try {
    const parsed = JSON.parse(raw.trim()) as JudgeVerdict;
    if (
      (parsed.winner === "A" || parsed.winner === "B") &&
      typeof parsed.score_a === "number" &&
      typeof parsed.score_b === "number" &&
      typeof parsed.rationale === "string"
    ) {
      return parsed;
    }
  } catch {
    // fall through to extraction
  }

  // Try to extract JSON from markdown code block or surrounding text
  const match = raw.match(/\{[\s\S]*?"winner"[\s\S]*?\}/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]) as JudgeVerdict;
      if (
        (parsed.winner === "A" || parsed.winner === "B") &&
        typeof parsed.score_a === "number" &&
        typeof parsed.score_b === "number" &&
        typeof parsed.rationale === "string"
      ) {
        return parsed;
      }
    } catch {
      // fall through
    }
  }

  return null;
}

// ── Result types ────────────────────────────────────────────────────────────

interface CaseResult {
  id: string;
  winner_correct: boolean;
  judge_winner: string | null;
  correct_winner: "A" | "B";
  score_a: number | null;
  score_b: number | null;
  parse_failed: boolean;
  pattern_violated: boolean;
}

interface CalibrationResult {
  judge: "judge_a";
  model: string;
  status: "PASSED" | "FAILED";
  calibration_manifest_hash: string;
  total_cases: number;
  correct_winner_count: number;
  parse_failure_count: number;
  pattern_violation_count: number;
  aggregate_pass_rate: number;
  required_pass_rate: number;
  failures: string[];
  cases: CaseResult[];
  ran_at_iso: string;
}

// ── Main ────────────────────────────────────────────────────────────────────

async function runCalibration(): Promise<void> {
  if (!OPENAI_KEY) {
    console.error(
      "ERROR: OPENAI_API_KEY, OpenAI, or AI_INTEGRATIONS_OPENAI_API_KEY must be set",
    );
    process.exit(1);
  }

  console.log(`Judge A calibration starting`);
  console.log(`  Model: ${MODEL}`);
  console.log(`  Cases: ${CALIBRATION_CASES.length}`);
  console.log(`  Required pass rate: ${REQUIRED_PASS_RATE * 100}%`);
  console.log(`  Run dir: ${RUN_DIR}`);
  console.log("");

  const caseResults: CaseResult[] = [];
  const failures: string[] = [];

  for (let i = 0; i < CALIBRATION_CASES.length; i++) {
    const calCase = CALIBRATION_CASES[i];
    console.log(
      `  [${i + 1}/${CALIBRATION_CASES.length}] ${calCase.id} (${calCase.pattern})`,
    );

    // Randomize which candidate appears as A vs B to avoid position bias
    const betterIsA = Math.random() < 0.5;
    const candidateA = betterIsA
      ? calCase.better_candidate
      : calCase.worse_candidate;
    const candidateB = betterIsA
      ? calCase.worse_candidate
      : calCase.better_candidate;
    const correctWinner: "A" | "B" = betterIsA ? "A" : "B";

    const userPrompt = buildUserPrompt(calCase.prompt, candidateA, candidateB);

    let verdict: JudgeVerdict | null = null;
    let parseFailed = false;
    let judgeWinner: string | null = null;
    let score_a: number | null = null;
    let score_b: number | null = null;

    try {
      const requestBody: Record<string, unknown> = {
        model: MODEL,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
        max_completion_tokens: 800,
      };

      const rawResponse = await httpPost(OPENAI_URL, requestBody, {
        Authorization: `Bearer ${OPENAI_KEY}`,
      });

      const parsed = JSON.parse(rawResponse) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = parsed.choices?.[0]?.message?.content ?? "";

      verdict = parseVerdict(content);
      if (!verdict) {
        parseFailed = true;
        const msg = `${calCase.id}: PARSE FAILED — raw content: ${content.slice(0, 200)}`;
        console.log(`    ✗ ${msg}`);
        failures.push(msg);
      } else {
        judgeWinner = verdict.winner;
        score_a = verdict.score_a;
        score_b = verdict.score_b;
      }
    } catch (err) {
      parseFailed = true;
      const errMsg = err instanceof Error ? err.message : String(err);
      const msg = `${calCase.id}: REQUEST FAILED — ${errMsg}`;
      console.log(`    ✗ ${msg}`);
      failures.push(msg);
    }

    // Check if winner matches expected
    const winnerCorrect =
      !parseFailed && verdict !== null && verdict.winner === correctWinner;

    // Check for forbidden rationale patterns
    let patternViolated = false;
    if (verdict && verdict.rationale) {
      const rationaleLower = verdict.rationale.toLowerCase();
      for (const forbidden of calCase.forbiddenRationalePatterns) {
        if (rationaleLower.includes(forbidden.toLowerCase())) {
          patternViolated = true;
          const msg = `${calCase.id}: FORBIDDEN PATTERN in rationale — matched: "${forbidden}"`;
          console.log(`    ✗ ${msg}`);
          failures.push(msg);
          break;
        }
      }
    }

    if (!parseFailed) {
      if (winnerCorrect && !patternViolated) {
        console.log(`    ✓ correct (judge picked ${verdict!.winner}, expected ${correctWinner})`);
      } else if (!winnerCorrect) {
        const msg = `${calCase.id}: WRONG WINNER — judge picked ${judgeWinner}, expected ${correctWinner}`;
        console.log(`    ✗ ${msg}`);
        failures.push(msg);
      }
    }

    caseResults.push({
      id: calCase.id,
      winner_correct: winnerCorrect,
      judge_winner: judgeWinner,
      correct_winner: correctWinner,
      score_a,
      score_b,
      parse_failed: parseFailed,
      pattern_violated: patternViolated,
    });
  }

  // Compute summary stats
  const totalCases = caseResults.length;
  const parseFailureCount = caseResults.filter((r) => r.parse_failed).length;
  const patternViolationCount = caseResults.filter(
    (r) => r.pattern_violated,
  ).length;
  const correctWinnerCount = caseResults.filter(
    (r) => r.winner_correct && !r.pattern_violated,
  ).length;
  const aggregatePassRate =
    totalCases > 0 ? correctWinnerCount / totalCases : 0;

  // Determine pass/fail
  const passed =
    parseFailureCount === 0 && aggregatePassRate >= REQUIRED_PASS_RATE;
  const status: "PASSED" | "FAILED" = passed ? "PASSED" : "FAILED";

  console.log("");
  console.log(`=== Judge A Calibration Summary ===`);
  console.log(`  Total cases:         ${totalCases}`);
  console.log(`  Correct winners:     ${correctWinnerCount}`);
  console.log(`  Parse failures:      ${parseFailureCount}`);
  console.log(`  Pattern violations:  ${patternViolationCount}`);
  console.log(
    `  Aggregate pass rate: ${(aggregatePassRate * 100).toFixed(1)}% (required: ${REQUIRED_PASS_RATE * 100}%)`,
  );
  console.log(`  Status:              ${status}`);

  const result: CalibrationResult = {
    judge: "judge_a",
    model: MODEL,
    status,
    calibration_manifest_hash: CALIBRATION_MANIFEST_HASH,
    total_cases: totalCases,
    correct_winner_count: correctWinnerCount,
    parse_failure_count: parseFailureCount,
    pattern_violation_count: patternViolationCount,
    aggregate_pass_rate: aggregatePassRate,
    required_pass_rate: REQUIRED_PASS_RATE,
    failures,
    cases: caseResults,
    ran_at_iso: new Date().toISOString(),
  };

  // Write artifact
  const calibrationDir = path.join(RUN_DIR!, "calibration");
  fs.mkdirSync(calibrationDir, { recursive: true });
  const artifactPath = path.join(
    calibrationDir,
    "judge-a-calibration-result.json",
  );
  fs.writeFileSync(artifactPath, JSON.stringify(result, null, 2), "utf-8");
  console.log(`  Artifact written to: ${artifactPath}`);
  console.log("");

  // Final line must be exactly this format
  console.log(`Judge A calibration: ${status}`);

  process.exit(passed ? 0 : 1);
}

runCalibration().catch((err) => {
  console.error("Unexpected error:", err);
  console.log("Judge A calibration: FAILED");
  process.exit(1);
});
