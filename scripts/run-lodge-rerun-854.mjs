#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const INVITE = process.env.INVITE || "LODGE_RERUN_854";
const PDF_PATH = process.env.PDF_PATH || "attached_assets/Fucking_Al_1776707865125.pdf";
const PROMPT_PATH = process.env.PROMPT_PATH || ".local/lodge-prompt.txt";
const OUT_DIR = process.env.OUT_DIR || "attached_assets/lodge-rerun-854-validation";

async function extractPdfText(pdfPath) {
  const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(await fs.readFile(pdfPath));
  const pdf = await pdfjsLib.getDocument({ data, useSystemFonts: true }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    pages.push(content.items.map(it => ("str" in it ? it.str : "")).join(" "));
  }
  return pages.join("\n\n").trim();
}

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
  console.log(`[lodge-rerun] User prompt: ${userPrompt.length} chars`);

  console.log(`[lodge-rerun] Extracting PDF text from ${PDF_PATH}...`);
  const pdfText = await extractPdfText(PDF_PATH);
  console.log(`[lodge-rerun] PDF text: ${pdfText.length} chars`);

  const composedInput = `${userPrompt}\n\n--- ATTACHED PITCH DECK (LODGE AT WEST OAKS) ---\n\n${pdfText}`;
  console.log(`[lodge-rerun] Composed input: ${composedInput.length} chars`);

  const csrf = await getCsrf();
  console.log(`[lodge-rerun] CSRF token acquired`);

  console.log(`[lodge-rerun] Redeeming invite ${INVITE}...`);
  const redeemRes = await fetch(`${BASE}/api/public/invite/redeem`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-csrf-token": csrf, cookie: `resonance_csrf=${csrf}` },
    body: JSON.stringify({ code: INVITE, termsAccepted: true }),
  });
  const redeemBody = await redeemRes.json();
  if (!redeemRes.ok) throw new Error(`Redeem failed: ${redeemRes.status} ${JSON.stringify(redeemBody)}`);
  const token = redeemBody.token;
  if (!token) throw new Error(`No token in redeem response: ${JSON.stringify(redeemBody)}`);
  console.log(`[lodge-rerun] Token acquired (${token.length} chars)`);
  const fullCookie = `resonance_csrf=${csrf}; resonance_session=${token}`;

  console.log(`[lodge-rerun] POST /api/public/run (provider=openai)...`);
  const startedAt = new Date().toISOString();
  const startedAtMs = Date.now();
  const runRes = await fetch(`${BASE}/api/public/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": csrf,
      "x-session-token": token,
      cookie: fullCookie,
    },
    body: JSON.stringify({ input: composedInput, provider: "openai", executionMode: "analyze" }),
  });
  const runBody = await runRes.json();
  if (!runRes.ok) throw new Error(`Run failed: ${runRes.status} ${JSON.stringify(runBody)}`);
  const sessionId = runBody.sessionId;
  console.log(`[lodge-rerun] Session ${sessionId} created.`);

  await fs.writeFile(
    path.join(OUT_DIR, "run-meta.json"),
    JSON.stringify({
      sessionId,
      startedAt,
      runMeta: runBody,
      invite: INVITE,
      promptChars: userPrompt.length,
      pdfTextChars: pdfText.length,
      composedInputChars: composedInput.length,
      provider: "openai",
      executionMode: "analyze",
      promptSourceNote: "Reconstructed deal-review prompt; original session 9998 prompt was not preserved in this isolated environment. Substantively identical request: walk-or-do-the-deal recommendation against the same Lodge at West Oaks PDF.",
    }, null, 2),
  );

  // Poll
  console.log(`[lodge-rerun] Polling /api/public/session/${sessionId}/view...`);
  const TERMINAL = new Set(["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "failed", "completed_with_errors"]);
  const start = Date.now();
  const MAX_MS = 30 * 60 * 1000;
  let lastStatus = "";
  let lastCert = "";
  let view = null;
  let viewStatus = 0;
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
        console.log(`[lodge-rerun] [${elapsed}s] status=${view.status} cert=${cert} completed=${view.completedCount}/${view.routePhaseCount}`);
        lastStatus = view.status;
        lastCert = cert;
      }
      if (TERMINAL.has(view.status)) {
        if (view.status === "completed" && cert === "synthesis_complete_finalization_pending") continue;
        console.log(`[lodge-rerun] Terminal state reached after ${Math.round((Date.now() - start) / 1000)}s`);
        break;
      }
    } else {
      // /view 403s for some terminal classes — fall back to status polling
      const sRes = await fetch(`${BASE}/api/public/session/${sessionId}/status`, {
        headers: { "x-session-token": token, cookie: fullCookie },
      });
      if (sRes.ok) {
        const sBody = await sRes.json();
        if (sBody.status && sBody.status !== lastStatus) {
          const elapsed = Math.round((Date.now() - start) / 1000);
          console.log(`[lodge-rerun] [${elapsed}s] status=${sBody.status} (view ${vRes.status})`);
          lastStatus = sBody.status;
        }
        if (TERMINAL.has(sBody.status)) {
          console.log(`[lodge-rerun] Terminal via status endpoint after ${Math.round((Date.now() - start) / 1000)}s. /view returned ${vRes.status}`);
          break;
        }
      }
    }
  }
  const finalizedAt = new Date().toISOString();
  const runtimeS = Math.round((Date.now() - startedAtMs) / 1000);

  if (view) {
    await fs.writeFile(path.join(OUT_DIR, "session-view.json"), JSON.stringify(view, null, 2));
  } else {
    await fs.writeFile(path.join(OUT_DIR, "session-view-status.json"), JSON.stringify({ note: `/view returned ${viewStatus}; reconstructing from DB in dump step.` }, null, 2));
  }

  console.log(`[lodge-rerun] Done polling. sessionId=${sessionId} runtime=${runtimeS}s finalView=${view ? view.status : "n/a"}`);
  // Write a minimal session id pointer for the dump script
  await fs.writeFile(path.join(OUT_DIR, ".session-id"), String(sessionId));
  await fs.writeFile(path.join(OUT_DIR, ".finalized-at"), finalizedAt);
  await fs.writeFile(path.join(OUT_DIR, ".runtime-s"), String(runtimeS));
}

main().catch(e => { console.error(e); process.exit(1); });
