#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const SESSION_ID = Number(process.env.SESSION_ID || "9998");
const INVITE = process.env.INVITE || "LODGE_REAL_RUN_847";
const OUT_DIR = process.env.OUT_DIR || "attached_assets/lodge-west-oaks-review";

async function getCsrf() {
  const res = await fetch(`${BASE}/`, { method: "GET" });
  const sc = res.headers.getSetCookie().join(";");
  const m = /resonance_csrf=([0-9a-f]+)/i.exec(sc);
  return m[1];
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const csrf = await getCsrf();
  // Redeem invite for a fresh token (since we may not have it)
  const r = await fetch(`${BASE}/api/public/invite/redeem`, {
    method: "POST",
    headers: { "content-type":"application/json","x-csrf-token":csrf,cookie:`resonance_csrf=${csrf}` },
    body: JSON.stringify({ code: INVITE, termsAccepted: true })
  });
  const body = await r.json();
  if (!r.ok) throw new Error(`Redeem failed: ${r.status} ${JSON.stringify(body)}`);
  const token = body.token;
  console.log(`[poll] Token acquired. Polling session ${SESSION_ID}...`);
  const fullCookie = `resonance_csrf=${csrf}; resonance_session=${token}`;

  const TERMINAL = new Set(["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "failed"]);
  const start = Date.now();
  const MAX_MS = 30 * 60 * 1000;
  let last = "";
  let view = null;
  while (Date.now() - start < MAX_MS) {
    await new Promise(r => setTimeout(r, 8000));
    const vRes = await fetch(`${BASE}/api/public/session/${SESSION_ID}/view`, {
      headers: { "x-session-token": token, cookie: fullCookie }
    });
    if (!vRes.ok) {
      console.warn(`[poll] view ${vRes.status}`);
      continue;
    }
    view = await vRes.json();
    const cert = view.reportState?.certificationStatus || view.certificationStatus || "?";
    const sig = `${view.status}|${cert}|${view.completedCount}/${view.routePhaseCount}`;
    if (sig !== last) {
      const t = Math.round((Date.now() - start) / 1000);
      console.log(`[poll] [${t}s] ${sig} delivery=${view.deliveryState} src=${view.finalPublicAnswerSource||"-"}`);
      last = sig;
    }
    if (TERMINAL.has(view.status)) {
      // wait for finalization to complete
      if (view.status === "completed" && cert === "synthesis_complete_finalization_pending") continue;
      break;
    }
  }
  if (!view || !TERMINAL.has(view.status)) throw new Error(`Timed out. Last: ${last}`);

  await fs.writeFile(path.join(OUT_DIR, "session-view.json"), JSON.stringify(view, null, 2));

  // synthesized report
  const sr = await fetch(`${BASE}/api/public/session/${SESSION_ID}/synthesized-report`, {
    headers: { "x-session-token": token, cookie: fullCookie }
  });
  if (sr.ok) {
    const j = await sr.json();
    await fs.writeFile(path.join(OUT_DIR, "synthesized-report.json"), JSON.stringify(j, null, 2));
  } else {
    console.warn(`[poll] synth-report ${sr.status}`);
  }

  // Task #1193 — protocol-answer extraction contract.
  // The protocol answer is the gate-approved RESONANCE output, captured
  // strictly from `publicResponse.answer || protocolOutput || synthesizedOutput`.
  // `standardOutput` is the raw baseline and must NEVER be promoted to
  // the protocol-answer slot in any audit/artifact dump — doing so
  // would silently score the baseline against itself and contaminate
  // downstream review numbers. The baseline is captured separately
  // below for explicit comparison.
  const protocolText = view.publicResponse?.answer || view.protocolOutput || view.synthesizedOutput || "";
  await fs.writeFile(path.join(OUT_DIR, "lodge-west-oaks-resonance-output.txt"), protocolText);
  if (view.standardOutput) {
    const baselineHeader = "# RAW BASELINE (UNVALIDATED COMPARISON ONLY)\n# This baseline body has NOT passed RESONANCE validation, truth-integrity,\n# or publication controls. It must NEVER be treated as the approved answer.\n# Captured here purely so reviewers can compare against the protocol output.\n\n";
    await fs.writeFile(
      path.join(OUT_DIR, "lodge-west-oaks-baseline-comparison.txt"),
      baselineHeader + view.standardOutput,
    );
  }

  const summary = {
    sessionId: SESSION_ID,
    finalDecision: view.proof?.validationResult || null,
    confidenceScore: view.confidenceScore ?? view.integrityScore ?? null,
    stabilityVerdict: view.stabilityVerdict ?? null,
    routeProfile: view.routeProfile,
    phasesCompleted: view.completedCount,
    routePhaseCount: view.routePhaseCount,
    synthesizedOutputLength: (view.synthesizedOutput || "").length,
    standardOutputLength: (view.standardOutput || "").length,
    protocolOutputLength: (view.protocolOutput || "").length,
    publicResponseAnswerLength: (view.publicResponse?.answer || "").length,
    protocolAnswerLength: protocolText.length,
    protocolAnswerSource: view.publicResponse?.answer ? "publicResponse.answer" : view.protocolOutput ? "protocolOutput" : view.synthesizedOutput ? "synthesizedOutput" : "(none)",
    provider: view.provider || "openai",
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
  console.log(`[poll] DONE. status=${view.status} cert=${summary.certificationStatus} protocolAnswer=${protocolText.length}c source=${summary.protocolAnswerSource} baseline=${(view.standardOutput || "").length}c`);
}

main().catch(e => { console.error(e); process.exit(1); });
