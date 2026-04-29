#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const INVITE = process.env.INVITE || "LODGE_REAL_RUN_847";
const PDF_PATH = process.env.PDF_PATH || "attached_assets/Fucking_Al_1776707865125.pdf";
const PROMPT_PATH = process.env.PROMPT_PATH || ".local/lodge-prompt.txt";
const OUT_DIR = process.env.OUT_DIR || "attached_assets/lodge-west-oaks-review";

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
  if (!m) throw new Error(`No CSRF cookie. set-cookie: ${setCookie.slice(0,300)}`);
  return m[1];
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });

  const userPrompt = await fs.readFile(PROMPT_PATH, "utf8");
  console.log(`[lodge-run] User prompt: ${userPrompt.length} chars`);

  console.log(`[lodge-run] Extracting PDF text from ${PDF_PATH}...`);
  const pdfText = await extractPdfText(PDF_PATH);
  console.log(`[lodge-run] PDF text: ${pdfText.length} chars`);

  const composedInput = `${userPrompt.trim()}\n\n--- ATTACHED PITCH DECK (LODGE AT WEST OAKS) ---\n\n${pdfText}`;
  console.log(`[lodge-run] Composed input: ${composedInput.length} chars`);

  // Step 0: get CSRF token
  const csrf = await getCsrf();
  console.log(`[lodge-run] CSRF token acquired`);

  // Step 1: redeem invite
  console.log(`[lodge-run] Redeeming invite ${INVITE}...`);
  const redeemRes = await fetch(`${BASE}/api/public/invite/redeem`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-csrf-token": csrf, cookie: `resonance_csrf=${csrf}` },
    body: JSON.stringify({ code: INVITE, termsAccepted: true }),
  });
  const redeemBody = await redeemRes.json();
  if (!redeemRes.ok) {
    throw new Error(`Redeem failed: ${redeemRes.status} ${JSON.stringify(redeemBody)}`);
  }
  const token = redeemBody.token;
  if (!token) {
    throw new Error(`No token in redeem response: ${JSON.stringify(redeemBody)}`);
  }
  console.log(`[lodge-run] Token acquired (${token.length} chars)`);
  const fullCookie = `resonance_csrf=${csrf}; resonance_session=${token}`;

  // Step 2: submit run
  console.log(`[lodge-run] POST /api/public/run (provider=openai)...`);
  const startedAt = new Date().toISOString();
  const runRes = await fetch(`${BASE}/api/public/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": csrf,
      "x-session-token": token,
      cookie: fullCookie,
    },
    body: JSON.stringify({
      input: composedInput,
      provider: "openai",
      executionMode: "analyze",
    }),
  });
  const runBody = await runRes.json();
  if (!runRes.ok) {
    throw new Error(`Run failed: ${runRes.status} ${JSON.stringify(runBody)}`);
  }
  const sessionId = runBody.sessionId;
  console.log(`[lodge-run] Session ${sessionId} created. Run meta:`, JSON.stringify(runBody, null, 2));
  await fs.writeFile(
    path.join(OUT_DIR, "run-meta.json"),
    JSON.stringify({ sessionId, startedAt, runMeta: runBody, invite: INVITE, promptChars: userPrompt.length, pdfChars: pdfText.length, composedChars: composedInput.length }, null, 2),
  );

  // Step 3: poll session view
  console.log(`[lodge-run] Polling /api/public/session/${sessionId}/view...`);
  const TERMINAL = new Set(["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "failed"]);
  const start = Date.now();
  const MAX_MS = 30 * 60 * 1000;
  let lastStatus = "";
  let lastCert = "";
  let view = null;
  while (Date.now() - start < MAX_MS) {
    await new Promise(r => setTimeout(r, 8000));
    const vRes = await fetch(`${BASE}/api/public/session/${sessionId}/view`, {
      headers: { "x-session-token": token, cookie: fullCookie },
    });
    if (!vRes.ok) {
      console.warn(`[lodge-run] view ${vRes.status} — retrying`);
      continue;
    }
    view = await vRes.json();
    const cert = view.reportState?.certificationStatus || view.certificationStatus || "?";
    if (view.status !== lastStatus || cert !== lastCert) {
      const elapsed = Math.round((Date.now() - start) / 1000);
      console.log(`[lodge-run] [${elapsed}s] status=${view.status} cert=${cert} completed=${view.completedCount}/${view.routePhaseCount}`);
      lastStatus = view.status;
      lastCert = cert;
    }
    if (TERMINAL.has(view.status)) {
      const certDone = (view.reportState?.releaseStatus === "released")
        || ["certified", "synthesis_complete_finalization_complete", "completed"].includes(cert)
        || view.proof?.runId; // good enough — proof emitted
      if (view.status === "completed" && cert === "synthesis_complete_finalization_pending") {
        console.log(`[lodge-run] [${Math.round((Date.now()-start)/1000)}s] completed but finalization pending — keep polling`);
        continue;
      }
      console.log(`[lodge-run] Terminal state reached after ${Math.round((Date.now() - start) / 1000)}s`);
      break;
    }
  }
  if (!view || !TERMINAL.has(view.status)) {
    throw new Error(`Timed out after ${MAX_MS / 1000}s without terminal state. Last: ${lastStatus} / ${lastCert}`);
  }

  // Save view
  await fs.writeFile(path.join(OUT_DIR, "session-view.json"), JSON.stringify(view, null, 2));

  // Step 4: synthesized report (text export)
  console.log(`[lodge-run] Fetching native synthesized report...`);
  const synthRes = await fetch(`${BASE}/api/public/session/${sessionId}/synthesized-report`, {
    headers: { "x-session-token": token },
  });
  let synthBody = null;
  if (synthRes.ok) {
    synthBody = await synthRes.json();
    await fs.writeFile(path.join(OUT_DIR, "synthesized-report.json"), JSON.stringify(synthBody, null, 2));
  } else {
    console.warn(`[lodge-run] synthesized-report ${synthRes.status}`);
  }

  // Step 5: save the protocol output (canonical answer).
  // Task #1193 — protocol-answer extraction contract: the canonical
  // protocol answer must be sourced from the publicResponse envelope or
  // protocolOutput / synthesizedOutput. `standardOutput` is the raw
  // baseline body and must NEVER be promoted to the protocol-answer
  // slot in any audit/artifact dump (the previous fallback chain
  // silently substituted the unvalidated baseline whenever the
  // protocol slot was empty, which was the P0-A regression that this
  // task fixes downstream). The baseline is captured separately below
  // for explicit comparison.
  const finalText = view.publicResponse?.answer || view.protocolOutput || view.synthesizedOutput || "";
  await fs.writeFile(path.join(OUT_DIR, "lodge-west-oaks-resonance-output.txt"), finalText);
  console.log(`[lodge-run] Saved protocol answer txt (${finalText.length} chars)`);
  if (view.standardOutput) {
    const baselineHeader = "# RAW BASELINE (UNVALIDATED COMPARISON ONLY)\n# This baseline body has NOT passed RESONANCE validation, truth-integrity,\n# or publication controls. It must NEVER be treated as the approved answer.\n# Captured here purely so reviewers can compare against the protocol output.\n\n";
    await fs.writeFile(
      path.join(OUT_DIR, "lodge-west-oaks-baseline-comparison.txt"),
      baselineHeader + view.standardOutput,
    );
    console.log(`[lodge-run] Saved baseline comparison txt (${view.standardOutput.length} chars)`);
  }

  // Step 6: write summary.json
  const summary = {
    sessionId,
    finalDecision: view.proof?.validationResult || null,
    confidenceScore: view.confidenceScore ?? view.integrityScore ?? null,
    stabilityVerdict: view.stabilityVerdict ?? null,
    routeProfile: view.routeProfile,
    phasesCompleted: view.completedCount,
    routePhaseCount: view.routePhaseCount,
    synthesizedOutputLength: (view.synthesizedOutput || "").length,
    standardOutputLength: (view.standardOutput || "").length,
    publicResponseAnswerLength: (view.publicResponse?.answer || "").length,
    protocolAnswerLength: finalText.length,
    protocolAnswerSource: view.publicResponse?.answer ? "publicResponse.answer" : view.protocolOutput ? "protocolOutput" : view.synthesizedOutput ? "synthesizedOutput" : "(none)",
    provider: view.provider || "openai",
    submittedAt: startedAt,
    completedAt: new Date().toISOString(),
    status: view.status,
    certificationStatus: view.reportState?.certificationStatus || view.certificationStatus,
    releaseStatus: view.reportState?.releaseStatus,
    finalPublicAnswerSource: view.finalPublicAnswerSource,
    deliveryState: view.deliveryState,
    failureReason: view.failureReason,
    proof: view.proof,
    invite: INVITE,
    adminBypass: false,
    promptRewriting: false,
  };
  await fs.writeFile(path.join(OUT_DIR, "summary.json"), JSON.stringify(summary, null, 2));
  console.log(`[lodge-run] DONE. Final status=${view.status} cert=${summary.certificationStatus}`);
}

main().catch(e => { console.error(e); process.exit(1); });
