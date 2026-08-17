#!/usr/bin/env node
/**
 * Poll the DB until a session reaches a terminal status, then launch the
 * stress-suite runner for the remaining prompts. Pure orchestrator —
 * no fixes, no retries.
 *
 * Env:
 *   WAIT_SESSION_ID=<id>    required
 *   ONLY=2,3,4,5,6,7        forwarded to run-stress-suite.mjs
 *   POLL_MS=15000           poll interval (default 15s)
 */
import { spawn } from "node:child_process";
import pg from "pg";

const { Client } = pg;
const TERMINAL = new Set([
  "completed", "completed_with_errors", "failed",
  "hardlocked", "hardlocked_reviewable", "knowledge_gap",
  "cancelled", "degraded",
]);

async function main() {
  const sid = parseInt(process.env.WAIT_SESSION_ID || "0", 10);
  if (!sid) throw new Error("WAIT_SESSION_ID required");
  const pollMs = parseInt(process.env.POLL_MS || "15000", 10);
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  console.log(`[wait] polling session ${sid} every ${pollMs}ms`);
  let last = "";
  while (true) {
    const { rows } = await client.query("SELECT status, final_status FROM sessions WHERE id=$1", [sid]);
    if (!rows.length) { console.error(`[wait] session ${sid} not found`); process.exit(1); }
    const st = rows[0].status;
    const fs_ = rows[0].final_status;
    if (st !== last) { console.log(`[wait] session ${sid} status=${st} final=${fs_}`); last = st; }
    if (TERMINAL.has(st) || (fs_ && TERMINAL.has(fs_))) break;
    await new Promise((r) => setTimeout(r, pollMs));
  }
  await client.end();
  console.log(`[wait] session ${sid} terminal — launching stress-suite runner`);
  const child = spawn("node", ["scripts/run-stress-suite.mjs"], { stdio: "inherit", env: process.env });
  child.on("exit", (code) => process.exit(code ?? 0));
}

main().catch((e) => { console.error(e); process.exit(1); });
