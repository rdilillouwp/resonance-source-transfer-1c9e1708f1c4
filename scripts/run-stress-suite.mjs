#!/usr/bin/env node
/**
 * Sequential 7-prompt stress-suite runner.
 *
 * Runs prompts 1..7 strictly one at a time against the live server.
 * Per prompt: launch run-evaluation-prompt.mjs as a child process and
 * wait for it to exit before starting the next. Skips any prompt that
 * already has a .session-id captured (idempotent re-runs).
 *
 * Env:
 *   START_AT=N        start at prompt N (default 1)
 *   ONLY=N,M          only run these prompt indices
 *   BASE_URL          forwarded
 *   INVITE            forwarded (default PATENT_FULL_VALIDATION)
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const ROOT = "attached_assets/stress-suite-real";
const PROMPT_DIR = ".local/stress-prompts";
const PROMPTS = [1, 2, 3, 4, 5, 6, 7];

function pickPrompts() {
  if (process.env.ONLY) {
    return process.env.ONLY.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => Number.isFinite(n));
  }
  const start = parseInt(process.env.START_AT || "1", 10);
  return PROMPTS.filter((n) => n >= start);
}

async function alreadyRan(idx) {
  try {
    const sid = await fs.readFile(path.join(ROOT, `p${idx}`, ".session-id"), "utf8");
    return Boolean(sid.trim());
  } catch {
    return false;
  }
}

async function runOne(idx) {
  const outDir = path.join(ROOT, `p${idx}`);
  await fs.mkdir(outDir, { recursive: true });
  const promptPath = path.join(PROMPT_DIR, `p${idx}.txt`);
  const env = {
    ...process.env,
    BASE_URL: process.env.BASE_URL || "http://localhost:5000",
    INVITE: process.env.INVITE || "PATENT_FULL_VALIDATION",
    PROMPT_PATH: promptPath,
    OUT_DIR: outDir,
    DELIVERY_TIERS_V1: "1",
  };
  const startedAt = new Date().toISOString();
  console.log(`\n========== PROMPT ${idx} START ${startedAt} ==========`);
  console.log(`prompt: ${promptPath}`);
  console.log(`out:    ${outDir}`);
  const logFh = await fs.open(path.join(outDir, "run.log"), "w");
  const child = spawn("node", ["scripts/run-evaluation-prompt.mjs"], { env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (d) => { process.stdout.write(`[p${idx}] ${d}`); logFh.write(d); });
  child.stderr.on("data", (d) => { process.stderr.write(`[p${idx}] ${d}`); logFh.write(d); });
  const code = await new Promise((res) => child.on("exit", res));
  await logFh.close();
  console.log(`========== PROMPT ${idx} EXIT code=${code} ==========`);
  return code;
}

async function main() {
  const todo = pickPrompts();
  console.log(`[suite] queue:`, todo.join(", "));
  const results = [];
  for (const idx of todo) {
    if (await alreadyRan(idx)) {
      console.log(`[suite] p${idx} already has .session-id — SKIP (delete it to re-run)`);
      results.push({ idx, status: "skip" });
      continue;
    }
    const code = await runOne(idx);
    results.push({ idx, status: code === 0 ? "ok" : `exit_${code}` });
  }
  console.log(`\n[suite] DONE`);
  for (const r of results) console.log(`  p${r.idx}: ${r.status}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
