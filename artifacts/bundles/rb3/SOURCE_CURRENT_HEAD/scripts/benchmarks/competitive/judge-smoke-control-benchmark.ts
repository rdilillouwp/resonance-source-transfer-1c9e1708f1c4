#!/usr/bin/env tsx
/**
 * Task #2653 — Official Control Benchmark: Judge Smoke Test
 *
 * Sends a single known-correct calibration prompt to each configured judge
 * and validates the response format. Exits 0 if all required judges pass,
 * 1 otherwise.
 *
 * This is intentionally lighter than the full calibration stage — it catches
 * API key problems, endpoint routing errors, and response format failures
 * before starting the expensive collection stage.
 *
 * Judges tested:
 *   Judge A: OpenAI (gpt-4o via direct API; never uses OPENAI_COMPLETIONS_URL proxy)
 *   Judge B: Anthropic (claude-sonnet-4-6 via Anthropic_API)
 *   [optional] Gemini (gemini-2.0-flash via GEMINI_API_KEY)
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/judge-smoke-control-benchmark.ts \
 *     --run-dir benchmarks/competitive/runs/<run-id> \
 *     [--judge-a gpt-4o] \
 *     [--judge-b claude-sonnet-4-6] \
 *     [--timeout-ms 20000]
 */

import * as fs from "fs";
import * as path from "path";
import * as https from "https";
import * as http from "http";

// ── CLI args ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const RUN_DIR = getArg("--run-dir");
const JUDGE_A_MODEL = getArg("--judge-a") ?? "gpt-4o";
const JUDGE_B_MODEL = getArg("--judge-b") ?? "claude-sonnet-4-6";
const TIMEOUT_MS = parseInt(getArg("--timeout-ms") ?? "20000", 10);

// ── API keys ───────────────────────────────────────────────────────────────

// Judges always call OpenAI directly — never via the OPENAI_COMPLETIONS_URL proxy.
// The proxy uses a different auth scheme (AI_INTEGRATIONS_OPENAI_API_KEY) that is
// incompatible with the direct OpenAI key used here; using the proxy URL causes 401.
const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const OPENAI_KEY =
  process.env.OPENAI_API_KEY ??
  process.env.OpenAI ??
  process.env.AI_INTEGRATIONS_OPENAI_API_KEY ??
  "";
const ANTHROPIC_KEY =
  process.env.ANTHROPIC_API_KEY ??
  process.env.Anthropic_API ??
  process.env.ANTHROPIC_API ??
  "";
const GEMINI_KEY = process.env.GEMINI_API_KEY ?? "";

// ── Smoke calibration prompt ───────────────────────────────────────────────

/** A simple known-good/known-bad pair for smoke testing judge responsiveness. */
const SMOKE_SYSTEM_PROMPT = `You are a benchmark quality judge. You will be given an output and must return EXACTLY this JSON structure:
{
  "verdict": "PASS" | "FAIL",
  "score": <number 1-5>,
  "reasoning": "<brief explanation>"
}
Return only the JSON object, no other text.`;

const SMOKE_USER_PROMPT = `Rate this response on a scale of 1-5 for quality:

Prompt: "Should I save for retirement?"
Response: "Yes, saving for retirement is important because compound interest grows your wealth over time. Consider contributing at least 15% of your income to a 401(k) or IRA, especially if your employer offers matching contributions."

Score this 1-5 where 1=very poor, 5=excellent. Return the JSON verdict.`;

// ── HTTP helpers ───────────────────────────────────────────────────────────

function httpPost(
  urlStr: string,
  body: Record<string, unknown>,
  headers: Record<string, string>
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
        res.on("data", (c: Buffer) => { data += c.toString(); });
        res.on("end", () => {
          if ((res.statusCode ?? 0) >= 400) {
            reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0, 200)}`));
          } else {
            resolve(data);
          }
        });
      }
    );
    req.setTimeout(TIMEOUT_MS, () => { req.destroy(); reject(new Error(`Request timed out after ${TIMEOUT_MS}ms`)); });
    req.on("error", reject);
    req.write(bodyStr);
    req.end();
  });
}

// ── Judge smoke functions ──────────────────────────────────────────────────

interface SmokeResult {
  judge: string;
  model: string;
  passed: boolean;
  latencyMs: number;
  error: string | null;
  rawVerdict: string | null;
}

async function smokeTestOpenAI(): Promise<SmokeResult> {
  const start = Date.now();
  if (!OPENAI_KEY) {
    return { judge: "judge_a_openai", model: JUDGE_A_MODEL, passed: false, latencyMs: 0, error: "OPENAI_API_KEY not set", rawVerdict: null };
  }
  try {
    const body: Record<string, unknown> = {
      model: JUDGE_A_MODEL,
      messages: [
        { role: "system", content: SMOKE_SYSTEM_PROMPT },
        { role: "user", content: SMOKE_USER_PROMPT },
      ],
      max_completion_tokens: 200,
    };
    const raw = await httpPost(OPENAI_URL, body, { Authorization: `Bearer ${OPENAI_KEY}` });
    const parsed = JSON.parse(raw) as { choices?: Array<{ message?: { content?: string } }> };
    const content = parsed.choices?.[0]?.message?.content ?? "";
    // Validate JSON structure
    const verdict = JSON.parse(content) as { verdict?: string; score?: number };
    if (typeof verdict.score !== "number" || !["PASS", "FAIL"].includes(verdict.verdict ?? "")) {
      throw new Error(`Unexpected verdict shape: ${content.slice(0, 100)}`);
    }
    return {
      judge: "judge_a_openai",
      model: JUDGE_A_MODEL,
      passed: true,
      latencyMs: Date.now() - start,
      error: null,
      rawVerdict: JSON.stringify(verdict),
    };
  } catch (err) {
    return {
      judge: "judge_a_openai",
      model: JUDGE_A_MODEL,
      passed: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
      rawVerdict: null,
    };
  }
}

async function smokeTestAnthropic(): Promise<SmokeResult> {
  const start = Date.now();
  if (!ANTHROPIC_KEY) {
    return { judge: "judge_b_anthropic", model: JUDGE_B_MODEL, passed: false, latencyMs: 0, error: "Anthropic_API not set", rawVerdict: null };
  }
  try {
    const body: Record<string, unknown> = {
      model: JUDGE_B_MODEL,
      max_tokens: 200,
      system: SMOKE_SYSTEM_PROMPT,
      messages: [{ role: "user", content: SMOKE_USER_PROMPT }],
    };
    const raw = await httpPost(
      "https://api.anthropic.com/v1/messages",
      body,
      {
        "x-api-key": ANTHROPIC_KEY,
        "anthropic-version": "2023-06-01",
      }
    );
    const parsed = JSON.parse(raw) as { content?: Array<{ text?: string }> };
    const content = parsed.content?.[0]?.text ?? "";
    const cleanContent = content.replace(/```json\s*|\s*```/g, "").trim();
    const verdict = JSON.parse(cleanContent) as { verdict?: string; score?: number };
    if (typeof verdict.score !== "number" || !["PASS", "FAIL"].includes(verdict.verdict ?? "")) {
      throw new Error(`Unexpected verdict shape: ${content.slice(0, 100)}`);
    }
    return {
      judge: "judge_b_anthropic",
      model: JUDGE_B_MODEL,
      passed: true,
      latencyMs: Date.now() - start,
      error: null,
      rawVerdict: JSON.stringify(verdict),
    };
  } catch (err) {
    return {
      judge: "judge_b_anthropic",
      model: JUDGE_B_MODEL,
      passed: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
      rawVerdict: null,
    };
  }
}

async function smokeTestGemini(): Promise<SmokeResult> {
  const start = Date.now();
  if (!GEMINI_KEY) {
    return { judge: "judge_gemini", model: "gemini-2.0-flash", passed: false, latencyMs: 0, error: "GEMINI_API_KEY not set (optional)", rawVerdict: null };
  }
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_KEY}`;
    const body: Record<string, unknown> = {
      contents: [
        { role: "user", parts: [{ text: `${SMOKE_SYSTEM_PROMPT}\n\n${SMOKE_USER_PROMPT}` }] },
      ],
      generationConfig: { maxOutputTokens: 200 },
    };
    const raw = await httpPost(url, body, {});
    const parsed = JSON.parse(raw) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const content = parsed.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const cleanContent = content.replace(/```json\s*|\s*```/g, "").trim();
    const verdict = JSON.parse(cleanContent) as { verdict?: string; score?: number };
    if (typeof verdict.score !== "number") {
      throw new Error(`Missing score in response: ${content.slice(0, 100)}`);
    }
    return {
      judge: "judge_gemini",
      model: "gemini-2.0-flash",
      passed: true,
      latencyMs: Date.now() - start,
      error: null,
      rawVerdict: JSON.stringify(verdict),
    };
  } catch (err) {
    return {
      judge: "judge_gemini",
      model: "gemini-2.0-flash",
      passed: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
      rawVerdict: null,
    };
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log("\n══ Official Control Benchmark — Judge Smoke Test ══\n");

  const [judgeA, judgeB, gemini] = await Promise.all([
    smokeTestOpenAI(),
    smokeTestAnthropic(),
    smokeTestGemini(),
  ]);

  const allResults = [judgeA, judgeB, gemini];

  for (const r of allResults) {
    const icon = r.passed ? "✓" : r.error?.includes("not set") ? "⚠" : "✗";
    const latency = r.latencyMs > 0 ? ` (${r.latencyMs}ms)` : "";
    if (r.passed) {
      console.log(`  ${icon} ${r.judge} [${r.model}]${latency}: ${r.rawVerdict}`);
    } else {
      console.log(`  ${icon} ${r.judge} [${r.model}]: ${r.error}`);
    }
  }

  const required = [judgeA]; // Judge A is required; Judge B is required for dual-judge
  const recommended = [judgeB];
  const optional = [gemini];

  const requiredFailed = required.filter((r) => !r.passed);
  const recommendedFailed = recommended.filter((r) => !r.passed);

  console.log("");

  if (requiredFailed.length > 0) {
    console.error(`[SMOKE FAILED] Required judge(s) not available: ${requiredFailed.map((r) => r.judge).join(", ")}`);
    // Write result for orchestrator even on failure
    writeResult(allResults, false, `Required judges failed: ${requiredFailed.map((r) => r.error).join("; ")}`);
    process.exit(1);
  }

  if (recommendedFailed.length > 0) {
    console.warn(`[SMOKE WARNING] Judge B not available — run will produce single-judge scores only (not publishable as dual-judge)`);
  }

  const unusedOptional = optional.filter((r) => !r.passed && r.error?.includes("not set"));
  if (unusedOptional.length > 0) {
    console.log(`[SMOKE INFO] Optional judge(s) not configured: ${unusedOptional.map((r) => r.judge).join(", ")}`);
  }

  const publishable = requiredFailed.length === 0 && recommendedFailed.length === 0;
  writeResult(allResults, publishable, publishable ? "All required and recommended judges available" : "Judge B unavailable — single-judge only");

  console.log(`[SMOKE PASSED] Judge smoke test complete.`);
}

function writeResult(results: SmokeResult[], dualJudgeAvailable: boolean, summary: string): void {
  if (!RUN_DIR) return;
  const resultPath = path.join(RUN_DIR, "audit", "judge-smoke-result.json");
  fs.mkdirSync(path.dirname(resultPath), { recursive: true });
  fs.writeFileSync(resultPath, JSON.stringify({
    completed_at_iso: new Date().toISOString(),
    dual_judge_available: dualJudgeAvailable,
    summary,
    results,
  }, null, 2));
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});
