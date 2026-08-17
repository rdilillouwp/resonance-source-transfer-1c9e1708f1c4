/**
 * Fast parallel Gemini 3.5 Flash collector for competitive benchmark.
 * Runs all 15 fixtures concurrently with 500ms stagger to avoid burst rate limits.
 * Usage: npx tsx scripts/benchmarks/competitive/gemini-collect.ts [output-dir]
 */

import * as fs from "fs";
import * as https from "https";
import * as path from "path";
import { COMPETITIVE_FIXTURES } from "./fixtures";
import type { CompetitiveFixture, ModelOutput, ModelId } from "./types";

const MODEL_ID: ModelId = "gemini-3.5-flash";
const API_KEY = process.env.GEMINI_API_KEY ?? "";
const OUTPUT_DIR = process.argv[2] ?? "benchmarks/competitive/outputs";
const MAX_RETRIES = 2;
const STAGGER_MS = 500;

function geminiPost(prompt: string): Promise<{ output: string; durationMs: number }> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const body = JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 8192 },
    });
    const urlStr = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_ID}:generateContent?key=${API_KEY}`;
    const url = new URL(urlStr);
    const req = https.request(
      {
        hostname: url.hostname,
        path: url.pathname + url.search,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk: Buffer) => { data += chunk; });
        res.on("end", () => {
          if (res.statusCode === 429) {
            reject(new Error(`RATE_LIMITED (429)`));
            return;
          }
          if (res.statusCode !== 200) {
            reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0, 300)}`));
            return;
          }
          try {
            const parsed = JSON.parse(data);
            const output: string = parsed?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
            resolve({ output, durationMs: Date.now() - start });
          } catch (e) {
            reject(new Error(`Parse error: ${data.slice(0, 200)}`));
          }
        });
      }
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

async function collectOne(fixture: CompetitiveFixture, attempt = 0): Promise<void> {
  const outPath = path.join(OUTPUT_DIR, `${MODEL_ID}--${fixture.id}.json`);
  if (fs.existsSync(outPath)) {
    const existing = JSON.parse(fs.readFileSync(outPath, "utf8")) as Partial<ModelOutput>;
    const len = existing.output?.length ?? 0;
    if (len > 1500) {
      console.log(`[SKIP] ${fixture.id} — already collected (${len} chars)`);
      return;
    }
    if (len > 0) {
      console.log(`[RECOLLECT] ${fixture.id} — only ${len} chars (likely truncated), re-collecting with higher token budget`);
    }
  }
  console.log(`[START] ${fixture.id}`);
  try {
    const { output, durationMs } = await geminiPost(fixture.prompt);
    if (output.length < 200) {
      throw new Error(`Output too short (${output.length} chars) — likely truncated or blocked`);
    }
    const result: ModelOutput = {
      model: MODEL_ID,
      fixture_id: fixture.id,
      collected_at_iso: new Date().toISOString(),
      output,
      duration_ms: durationMs,
      model_version: MODEL_ID,
    };
    fs.writeFileSync(outPath, JSON.stringify(result, null, 2));
    console.log(`[DONE] ${fixture.id} — ${output.length} chars in ${Math.round(durationMs / 1000)}s`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (attempt < MAX_RETRIES && msg.includes("RATE_LIMITED")) {
      const delay = 10000 * (attempt + 1);
      console.warn(`[RETRY] ${fixture.id} — rate limited, waiting ${delay / 1000}s`);
      await new Promise((r) => setTimeout(r, delay));
      return collectOne(fixture, attempt + 1);
    }
    console.error(`[FAIL] ${fixture.id} — ${msg}`);
    const errorResult: ModelOutput = {
      model: MODEL_ID,
      fixture_id: fixture.id,
      collected_at_iso: new Date().toISOString(),
      output: "",
      duration_ms: 0,
      error: msg,
    } as ModelOutput & { error: string };
    fs.writeFileSync(outPath, JSON.stringify(errorResult, null, 2));
  }
}

if (!API_KEY) {
  console.error("GEMINI_API_KEY not set");
  process.exit(1);
}

if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

console.log(`Collecting ${COMPETITIVE_FIXTURES.length} fixtures with ${MODEL_ID} (parallel, ${STAGGER_MS}ms stagger)...`);

const tasks = COMPETITIVE_FIXTURES.map(
  (fixture, i) =>
    new Promise<void>((resolve) => setTimeout(resolve, i * STAGGER_MS)).then(() =>
      collectOne(fixture)
    )
);

await Promise.all(tasks);

const done = COMPETITIVE_FIXTURES.filter((f) => {
  const p = path.join(OUTPUT_DIR, `${MODEL_ID}--${f.id}.json`);
  if (!fs.existsSync(p)) return false;
  const d = JSON.parse(fs.readFileSync(p, "utf8")) as Partial<ModelOutput>;
  return (d.output?.length ?? 0) > 100;
}).length;

console.log(`\nGemini collection complete: ${done}/${COMPETITIVE_FIXTURES.length} succeeded.`);
