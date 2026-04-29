#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const SESSION_ID = Number(process.env.SESSION_ID || "9998");
const INVITE = process.env.INVITE || "LODGE_REAL_RUN_847";
const OUT_DIR = process.env.OUT_DIR || "attached_assets/lodge-west-oaks-review";

async function getCsrf() {
  const res = await fetch(`${BASE}/`);
  const sc = res.headers.getSetCookie().join(";");
  return /resonance_csrf=([0-9a-f]+)/i.exec(sc)[1];
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const csrf = await getCsrf();
  const r = await fetch(`${BASE}/api/public/invite/redeem`, {
    method: "POST",
    headers: { "content-type":"application/json","x-csrf-token":csrf,cookie:`resonance_csrf=${csrf}` },
    body: JSON.stringify({ code: INVITE, termsAccepted: true })
  });
  const body = await r.json();
  const token = body.token;
  const fullCookie = `resonance_csrf=${csrf}; resonance_session=${token}`;

  console.log(`[save] Fetching view for session ${SESSION_ID}...`);
  const vRes = await fetch(`${BASE}/api/public/session/${SESSION_ID}/view`, {
    headers: { "x-session-token": token, cookie: fullCookie }
  });
  console.log(`[save] view status: ${vRes.status}`);
  const vText = await vRes.text();
  if (!vRes.ok) {
    console.log(`[save] view body: ${vText.slice(0,500)}`);
    process.exit(1);
  }
  const view = JSON.parse(vText);
  await fs.writeFile(path.join(OUT_DIR, `session-view.json`), JSON.stringify(view, null, 2));
  console.log(`[save] saved session-view.json (status=${view.status} cert=${view.reportState?.certificationStatus})`);

  // synthesized report (will only work if status in completed/hardlocked/etc.)
  const sr = await fetch(`${BASE}/api/public/session/${SESSION_ID}/synthesized-report`, {
    headers: { "x-session-token": token, cookie: fullCookie }
  });
  console.log(`[save] synth-report status: ${sr.status}`);
  if (sr.ok) {
    const sj = await sr.json();
    await fs.writeFile(path.join(OUT_DIR, "synthesized-report.json"), JSON.stringify(sj, null, 2));
  } else {
    const errText = await sr.text();
    console.log(`[save] synth-report err: ${errText.slice(0,300)}`);
  }

  // Task #1193 — protocol-answer extraction contract.
  // The "lodge resonance output" artifact is the gate-approved protocol
  // answer the public viewer surfaces, which is
  // `publicResponse.answer || protocolOutput || synthesizedOutput`.
  // `standardOutput` is the raw unvalidated baseline body and is written
  // separately (lodge-baseline-comparison.txt) — never treated as the
  // approved answer in this artifact.
  const protocolAnswer =
    (view.publicResponse && typeof view.publicResponse.answer === "string" && view.publicResponse.answer) ||
    view.protocolOutput ||
    view.synthesizedOutput ||
    "";
  await fs.writeFile(path.join(OUT_DIR, "lodge-west-oaks-resonance-output.txt"), protocolAnswer);
  console.log(`[save] wrote protocol-answer txt (${protocolAnswer.length} chars)`);
  console.log(`[save] tail (last 400 chars):\n---\n${protocolAnswer.slice(-400)}\n---`);

  const baselineBody = view.standardOutput || "";
  await fs.writeFile(
    path.join(OUT_DIR, "lodge-baseline-comparison.txt"),
    baselineBody
      ? `RAW STANDARD AI OUTPUT — UNVALIDATED COMPARISON\nThis is the raw baseline response shown only for comparison. It has not passed the RESONANCE validation, truth-integrity, or publication controls. Do not treat it as the approved answer.\n\n---\n\n${baselineBody}`
      : "(no baseline body)",
  );
  console.log(`[save] wrote baseline-comparison txt (${baselineBody.length} chars)`);

  const summary = {
    sessionId: SESSION_ID,
    status: view.status,
    finalDecision: view.proof?.validationResult || null,
    confidenceScore: view.confidenceScore ?? view.integrityScore ?? null,
    stabilityVerdict: view.stabilityVerdict ?? null,
    routeProfile: view.routeProfile,
    phasesCompleted: view.completedCount,
    routePhaseCount: view.routePhaseCount,
    // Task #1193 — protocol answer length is sourced from
    // publicResponse.answer / protocolOutput, never standardOutput.
    protocolAnswerLength: protocolAnswer.length,
    synthesizedOutputLength: (view.synthesizedOutput || "").length,
    baselineLength: baselineBody.length,
    protocolOutputLength: (view.protocolOutput || "").length,
    provider: view.provider || "openai",
    completedAt: new Date().toISOString(),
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
  console.log(`[save] DONE. cert=${summary.certificationStatus} releaseStatus=${summary.releaseStatus}`);
}

main().catch(e => { console.error(e); process.exit(1); });
