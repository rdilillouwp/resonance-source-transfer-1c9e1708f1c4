#!/usr/bin/env node
/**
 * Create ONE session via the public API and exit immediately. Outputs the
 * session ID to stdout and writes .session-id + run-meta.json to OUT_DIR.
 * Polling and export are done out-of-band (DB-driven) by the orchestrator
 * shell, which survives workflow restarts where node child processes do not.
 *
 * Env: BASE_URL, INVITE, PROMPT_PATH, OUT_DIR.
 */
import fs from "node:fs/promises";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const INVITE = process.env.INVITE || "PATENT_FULL_VALIDATION";
const PROMPT_PATH = process.env.PROMPT_PATH;
const OUT_DIR = process.env.OUT_DIR;
if (!PROMPT_PATH || !OUT_DIR) { console.error("PROMPT_PATH and OUT_DIR required"); process.exit(2); }

const userPrompt = (await fs.readFile(PROMPT_PATH, "utf8")).trim();
await fs.mkdir(OUT_DIR, { recursive: true });

const csrfRes = await fetch(`${BASE}/api/health`);
const setCookieHeader = csrfRes.headers.get("set-cookie") || "";
const csrfMatch = setCookieHeader.match(/resonance_csrf=([^;]+)/);
if (!csrfMatch) { console.error("no csrf"); process.exit(3); }
const csrf = csrfMatch[1];

const inviteRes = await fetch(`${BASE}/api/public/invite/redeem`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-csrf-token": csrf, cookie: `resonance_csrf=${csrf}` },
  body: JSON.stringify({ code: INVITE, termsAccepted: true }),
});
if (!inviteRes.ok) { console.error(`invite ${inviteRes.status} ${await inviteRes.text()}`); process.exit(4); }
const { token } = await inviteRes.json();
const fullCookie = `resonance_csrf=${csrf}; resonance_session=${token}`;
if (!token) { console.error("no token"); process.exit(5); }

const runBody = { input: userPrompt, provider: "openai", executionMode: "analyze" };
const runRes = await fetch(`${BASE}/api/public/run`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-csrf-token": csrf,
    "x-session-token": token,
    cookie: fullCookie,
  },
  body: JSON.stringify(runBody),
});
if (!runRes.ok) { console.error(`run ${runRes.status} ${await runRes.text()}`); process.exit(6); }
const runOut = await runRes.json();
const sessionId = runOut.sessionId || runOut.id;
if (!sessionId) { console.error("no sessionId", JSON.stringify(runOut)); process.exit(7); }

await fs.writeFile(path.join(OUT_DIR, ".session-id"), String(sessionId));
await fs.writeFile(path.join(OUT_DIR, ".session-token"), token);
await fs.writeFile(path.join(OUT_DIR, "run-meta.json"), JSON.stringify({
  sessionId, startedAt: new Date().toISOString(), invite: INVITE,
  promptChars: userPrompt.length, provider: "openai", executionMode: "analyze",
  runMeta: runBody,
}, null, 2));
console.log(String(sessionId));
