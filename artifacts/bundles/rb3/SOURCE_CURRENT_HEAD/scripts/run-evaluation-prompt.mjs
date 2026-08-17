#!/usr/bin/env node
/**
 * Run the Task #895 post-fix evaluation prompt through the live
 * /api/public/run path and dump the public-facing result.
 *
 * No PDF attachment — verbatim text prompt only.
 */
import fs from "node:fs/promises";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const INVITE = process.env.INVITE || "PATENT_FULL_VALIDATION";
const PROMPT_PATH = process.env.PROMPT_PATH || ".local/evaluation-prompt.txt";
const OUT_DIR = process.env.OUT_DIR || "attached_assets/evaluation-run-895-validation";

async function getCsrf() {
  const res = await fetch(`${BASE}/`, { method: "GET" });
  const setCookie = res.headers.get("set-cookie") || "";
  const m = /resonance_csrf=([0-9a-f]+)/i.exec(setCookie);
  if (!m) throw new Error(`No CSRF cookie. set-cookie: ${setCookie.slice(0, 300)}`);
  return m[1];
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });

  const userPrompt = (await fs.readFile(PROMPT_PATH, "utf8")).trim();
  console.log(`[eval-run] Prompt: ${userPrompt.length} chars`);

  const csrf = await getCsrf();
  console.log(`[eval-run] CSRF acquired`);

  console.log(`[eval-run] Redeeming invite ${INVITE}...`);
  const redeemRes = await fetch(`${BASE}/api/public/invite/redeem`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-csrf-token": csrf, cookie: `resonance_csrf=${csrf}` },
    body: JSON.stringify({ code: INVITE, termsAccepted: true }),
  });
  const redeemBody = await redeemRes.json();
  if (!redeemRes.ok) throw new Error(`Redeem failed: ${redeemRes.status} ${JSON.stringify(redeemBody)}`);
  const token = redeemBody.token;
  if (!token) throw new Error(`No token in redeem response: ${JSON.stringify(redeemBody)}`);
  console.log(`[eval-run] Token (${token.length} chars)`);
  const fullCookie = `resonance_csrf=${csrf}; resonance_session=${token}`;

  console.log(`[eval-run] POST /api/public/run (provider=openai, mode=analyze)...`);
  const startedAtMs = Date.now();
  const startedAt = new Date().toISOString();
  const runRes = await fetch(`${BASE}/api/public/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": csrf,
      "x-session-token": token,
      cookie: fullCookie,
    },
    body: JSON.stringify({ input: userPrompt, provider: "openai", executionMode: "analyze" }),
  });
  const runBody = await runRes.json();
  if (!runRes.ok) throw new Error(`Run failed: ${runRes.status} ${JSON.stringify(runBody)}`);
  const sessionId = runBody.sessionId;
  console.log(`[eval-run] Session ${sessionId} created.`);

  await fs.writeFile(path.join(OUT_DIR, "run-meta.json"), JSON.stringify({
    sessionId, startedAt, invite: INVITE,
    promptChars: userPrompt.length, provider: "openai", executionMode: "analyze",
    purpose: "Post-fix validation for Task #895 (confidence scale normalization). Generic decision-evaluation prompt.",
    runMeta: runBody,
  }, null, 2));
  await fs.writeFile(path.join(OUT_DIR, ".session-id"), String(sessionId));

  const TERMINAL = new Set(["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "failed", "completed_with_errors"]);
  const start = Date.now();
  const MAX_MS = 35 * 60 * 1000;
  let lastStatus = "", lastCert = "", view = null, viewStatus = 0;
  while (Date.now() - start < MAX_MS) {
    await new Promise(r => setTimeout(r, 8000));
    const vRes = await fetch(`${BASE}/api/public/session/${sessionId}/view`, {
      headers: { "x-session-token": token, cookie: fullCookie },
    });
    viewStatus = vRes.status;
    if (vRes.ok) {
      view = await vRes.json();
      const cert = view.reportState?.certificationStatus || view.certificationStatus || "?";
      if (view.status !== lastStatus || cert !== lastCert) {
        const elapsed = Math.round((Date.now() - start) / 1000);
        console.log(`[eval-run] [${elapsed}s] status=${view.status} cert=${cert} completed=${view.completedCount}/${view.routePhaseCount}`);
        lastStatus = view.status; lastCert = cert;
      }
      if (TERMINAL.has(view.status)) {
        if (view.status === "completed" && cert === "synthesis_complete_finalization_pending") continue;
        console.log(`[eval-run] Terminal after ${Math.round((Date.now() - start) / 1000)}s`);
        break;
      }
    } else {
      const sRes = await fetch(`${BASE}/api/public/session/${sessionId}/status`, {
        headers: { "x-session-token": token, cookie: fullCookie },
      });
      if (sRes.ok) {
        const sBody = await sRes.json();
        if (sBody.status && sBody.status !== lastStatus) {
          const elapsed = Math.round((Date.now() - start) / 1000);
          console.log(`[eval-run] [${elapsed}s] status=${sBody.status} (view ${vRes.status})`);
          lastStatus = sBody.status;
        }
        if (TERMINAL.has(sBody.status)) {
          console.log(`[eval-run] Terminal via /status after ${Math.round((Date.now() - start) / 1000)}s. /view returned ${vRes.status}`);
          break;
        }
      }
    }
  }
  const runtimeS = Math.round((Date.now() - startedAtMs) / 1000);
  if (view) await fs.writeFile(path.join(OUT_DIR, "session-view.json"), JSON.stringify(view, null, 2));
  await fs.writeFile(path.join(OUT_DIR, ".runtime-s"), String(runtimeS));
  console.log(`[eval-run] Done. session=${sessionId} runtime=${runtimeS}s finalView=${view ? view.status : "n/a"}`);
}

main().catch(e => { console.error(e); process.exit(1); });
