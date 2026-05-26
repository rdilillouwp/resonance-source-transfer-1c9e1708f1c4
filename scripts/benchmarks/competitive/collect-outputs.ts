#!/usr/bin/env tsx
/**
 * Task #1699 — Competitive Benchmark Suite: output collection script.
 *
 * Collects responses from 4 systems for all 15 benchmark prompts:
 *   - RESONANCE (via local API)
 *   - GPT-4.1 (via OpenAI API)
 *   - Claude 3.5 Sonnet (via Anthropic API)
 *   - Gemini 2.0 Flash (via Google AI API)
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/collect-outputs.ts \
 *     --output benchmarks/competitive/outputs \
 *     [--base-url http://localhost:5000] \
 *     [--only resonance,gpt-4.1]         # subset of models
 *     [--fixture biz-01,biz-02]          # subset of fixtures
 *     [--invite-code <CODE>]             # RESONANCE invite code
 *
 * Required env vars:
 *   OPENAI_API_KEY      — for GPT-4.1
 *   ANTHROPIC_API_KEY   — for Claude (or use BYOK from RESONANCE)
 *   GEMINI_API_KEY      — for Gemini
 *
 * Outputs one JSON file per (model × fixture) pair under the output dir.
 * Existing files are skipped unless --overwrite is passed.
 */

import * as fs from "fs";
import * as path from "path";
import * as https from "https";
import { COMPETITIVE_FIXTURES, FIXTURES_VERSION } from "./fixtures";
import type { CompetitiveFixture, ModelId, ModelOutput } from "./types";

// ── CLI args ──────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}
function hasFlag(flag: string): boolean {
  return args.includes(flag);
}

const OUTPUT_DIR = getArg("--output") ?? "benchmarks/competitive/outputs";
const BASE_URL = getArg("--base-url") ?? "http://localhost:5000";
const INVITE_CODE = getArg("--invite-code") ?? process.env.RESONANCE_INVITE_CODE ?? "";
const OVERWRITE = hasFlag("--overwrite");
const ONLY_MODELS = getArg("--only")?.split(",").map((s) => s.trim()) as ModelId[] | undefined;
const ONLY_FIXTURES = getArg("--fixture")?.split(",").map((s) => s.trim());

// ── Helpers ───────────────────────────────────────────────────────────────

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function outputPath(model: ModelId, fixtureId: string): string {
  return path.join(OUTPUT_DIR, `${model}--${fixtureId}.json`);
}

function saveOutput(output: ModelOutput): void {
  fs.writeFileSync(outputPath(output.model, output.fixture_id), JSON.stringify(output, null, 2));
}

function shouldSkip(model: ModelId, fixtureId: string): boolean {
  if (OVERWRITE) return false;
  return fs.existsSync(outputPath(model, fixtureId));
}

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
    const mod = urlObj.protocol === "https:" ? https : require("http");
    const req = mod.request(options, (res: any) => {
      let data = "";
      res.on("data", (chunk: Buffer) => { data += chunk.toString(); });
      res.on("end", () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error(`Non-JSON response (${res.statusCode}): ${data.slice(0, 200)}`)); }
      });
    });
    req.on("error", reject);
    req.write(bodyStr);
    req.end();
  });
}

async function httpGet(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: "GET",
      headers,
    };
    const mod = urlObj.protocol === "https:" ? https : require("http");
    const req = mod.request(options, (res: any) => {
      let data = "";
      res.on("data", (chunk: Buffer) => { data += chunk.toString(); });
      res.on("end", () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error(`Non-JSON response (${res.statusCode}): ${data.slice(0, 200)}`)); }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── RESONANCE collector ───────────────────────────────────────────────────

async function collectResonance(fixture: CompetitiveFixture): Promise<ModelOutput> {
  const start = Date.now();
  try {
    if (!INVITE_CODE) {
      throw new Error("RESONANCE requires --invite-code or RESONANCE_INVITE_CODE env var");
    }

    // Create session
    const createResp = await httpPost(`${BASE_URL}/api/sessions`, {
      inviteCode: INVITE_CODE,
      inputText: fixture.prompt,
      analysisTypeId: 1,
      mode: "Analyze",
    }, {}) as any;

    if (!createResp?.id) {
      throw new Error(`Session creation failed: ${JSON.stringify(createResp).slice(0, 200)}`);
    }

    const sessionId = createResp.id;

    // Poll until complete (max 10 minutes)
    const MAX_WAIT_MS = 10 * 60 * 1000;
    const POLL_INTERVAL_MS = 5000;
    const deadline = Date.now() + MAX_WAIT_MS;

    while (Date.now() < deadline) {
      await sleep(POLL_INTERVAL_MS);
      const status = await httpGet(`${BASE_URL}/api/public/status?sessionId=${sessionId}`) as any;
      const st = status?.status ?? status?.sessionStatus;
      if (["completed", "failed", "hardlocked", "knowledge_gap", "completed_with_errors"].includes(st)) {
        const pubResp = await httpGet(`${BASE_URL}/api/sessions/${sessionId}/public-response`) as any;
        const body = pubResp?.publicResponse?.synthesizedOutput
          ?? pubResp?.synthesizedOutput
          ?? pubResp?.finalPublicAnswer
          ?? "";
        return {
          model: "resonance",
          fixture_id: fixture.id,
          collected_at_iso: new Date().toISOString(),
          output: body,
          duration_ms: Date.now() - start,
        };
      }
    }
    throw new Error("RESONANCE session timed out after 10 minutes");
  } catch (err: unknown) {
    return {
      model: "resonance",
      fixture_id: fixture.id,
      collected_at_iso: new Date().toISOString(),
      output: "",
      duration_ms: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ── GPT-4.1 collector ─────────────────────────────────────────────────────

async function collectGpt41(fixture: CompetitiveFixture): Promise<ModelOutput> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return { model: "gpt-4.1", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "", error: "OPENAI_API_KEY not set" };
  }
  const start = Date.now();
  try {
    const resp = await httpPost("https://api.openai.com/v1/chat/completions", {
      model: "gpt-4.1",
      messages: [
        { role: "system", content: "You are a helpful assistant. Give thoughtful, specific, honest answers." },
        { role: "user", content: fixture.prompt },
      ],
      max_tokens: 1200,
      temperature: 0.7,
    }, { Authorization: `Bearer ${apiKey}` }) as any;

    const output = resp?.choices?.[0]?.message?.content ?? "";
    return {
      model: "gpt-4.1",
      fixture_id: fixture.id,
      collected_at_iso: new Date().toISOString(),
      output,
      token_usage: resp?.usage ? { prompt: resp.usage.prompt_tokens, completion: resp.usage.completion_tokens } : undefined,
      duration_ms: Date.now() - start,
    };
  } catch (err: unknown) {
    return { model: "gpt-4.1", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "", duration_ms: Date.now() - start, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Claude 3.5 Sonnet collector ───────────────────────────────────────────

async function collectClaude(fixture: CompetitiveFixture): Promise<ModelOutput> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return { model: "claude-3-5-sonnet", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "", error: "ANTHROPIC_API_KEY not set" };
  }
  const start = Date.now();
  try {
    const resp = await httpPost("https://api.anthropic.com/v1/messages", {
      model: "claude-3-5-sonnet-20241022",
      max_tokens: 1200,
      system: "You are a helpful assistant. Give thoughtful, specific, honest answers.",
      messages: [{ role: "user", content: fixture.prompt }],
    }, {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    }) as any;

    const output = resp?.content?.[0]?.text ?? "";
    return {
      model: "claude-3-5-sonnet",
      fixture_id: fixture.id,
      collected_at_iso: new Date().toISOString(),
      output,
      token_usage: resp?.usage ? { prompt: resp.usage.input_tokens, completion: resp.usage.output_tokens } : undefined,
      duration_ms: Date.now() - start,
    };
  } catch (err: unknown) {
    return { model: "claude-3-5-sonnet", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "", duration_ms: Date.now() - start, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Gemini 2.0 Flash collector ────────────────────────────────────────────

async function collectGemini(fixture: CompetitiveFixture): Promise<ModelOutput> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { model: "gemini-2.0-flash", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "", error: "GEMINI_API_KEY not set" };
  }
  const start = Date.now();
  try {
    const resp = await httpPost(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
      {
        contents: [{ parts: [{ text: fixture.prompt }] }],
        systemInstruction: { parts: [{ text: "You are a helpful assistant. Give thoughtful, specific, honest answers." }] },
        generationConfig: { maxOutputTokens: 1200, temperature: 0.7 },
      },
      {}
    ) as any;

    const output = resp?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    return {
      model: "gemini-2.0-flash",
      fixture_id: fixture.id,
      collected_at_iso: new Date().toISOString(),
      output,
      duration_ms: Date.now() - start,
    };
  } catch (err: unknown) {
    return { model: "gemini-2.0-flash", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "", duration_ms: Date.now() - start, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Main ──────────────────────────────────────────────────────────────────

const ALL_MODELS: ModelId[] = ["resonance", "gpt-4.1", "claude-3-5-sonnet", "gemini-2.0-flash"];
const COLLECTORS: Record<ModelId, (f: CompetitiveFixture) => Promise<ModelOutput>> = {
  "resonance": collectResonance,
  "gpt-4.1": collectGpt41,
  "claude-3-5-sonnet": collectClaude,
  "gemini-2.0-flash": collectGemini,
};

async function main(): Promise<void> {
  ensureDir(OUTPUT_DIR);

  const models = ONLY_MODELS ?? ALL_MODELS;
  const fixtures = ONLY_FIXTURES
    ? COMPETITIVE_FIXTURES.filter((f) => ONLY_FIXTURES.includes(f.id))
    : COMPETITIVE_FIXTURES;

  console.log(`\n═══ RESONANCE Competitive Benchmark — Output Collection ═══`);
  console.log(`Fixtures version: ${FIXTURES_VERSION}`);
  console.log(`Models: ${models.join(", ")}`);
  console.log(`Fixtures: ${fixtures.map((f) => f.id).join(", ")}`);
  console.log(`Output dir: ${OUTPUT_DIR}`);
  console.log(`Overwrite existing: ${OVERWRITE}\n`);

  let collected = 0;
  let skipped = 0;
  let errors = 0;

  for (const fixture of fixtures) {
    for (const model of models) {
      if (shouldSkip(model, fixture.id)) {
        console.log(`  [SKIP] ${model} × ${fixture.id} — already collected`);
        skipped++;
        continue;
      }

      console.log(`  [RUN ] ${model} × ${fixture.id} (${fixture.domain})...`);
      const collector = COLLECTORS[model];
      const output = await collector(fixture);

      if (output.error) {
        console.error(`  [FAIL] ${model} × ${fixture.id}: ${output.error}`);
        errors++;
      } else {
        const preview = output.output.slice(0, 80).replace(/\n/g, " ");
        console.log(`  [DONE] ${model} × ${fixture.id} — ${output.output.length} chars, ${output.duration_ms}ms — "${preview}..."`);
        collected++;
      }

      saveOutput(output);

      // Polite rate limiting between calls
      if (model !== "resonance") await sleep(1000);
    }
  }

  console.log(`\n═══ Collection complete ═══`);
  console.log(`  Collected: ${collected}`);
  console.log(`  Skipped:   ${skipped}`);
  console.log(`  Errors:    ${errors}`);
  console.log(`  Output:    ${path.resolve(OUTPUT_DIR)}\n`);

  if (errors > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
