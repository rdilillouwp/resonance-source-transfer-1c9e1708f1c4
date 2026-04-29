#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { extractProtocolAnswerWithSource } from "../shared/protocol-answer.js";

const OUT_DIR = process.env.OUT_DIR || "attached_assets/lodge-rerun-854-validation";
const SESSION_ID = Number(process.env.SESSION_ID || (await fs.readFile(path.join(OUT_DIR, ".session-id"), "utf8")).trim());
const BASE = process.env.BASE_URL || "http://localhost:5000";
const TOKEN = process.env.TOKEN || ""; // optional for /view
const TERMINAL = new Set(["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "failed", "completed_with_errors"]);

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();

  // 1) Wait until session reaches terminal status in DB
  const start = Date.now();
  const MAX_MS = 30 * 60 * 1000;
  let row = null;
  let lastStatus = "";
  while (Date.now() - start < MAX_MS) {
    const r = await c.query(
      `SELECT id, status, current_phase_index, output_status, final_status, failure_reason,
              publication_state, publication_reason_code, r6_outcome_reason, synth_validation_state,
              last_phase_completed_at, updated_at
       FROM sessions WHERE id=$1`,
      [SESSION_ID],
    );
    row = r.rows[0];
    if (!row) throw new Error(`Session ${SESSION_ID} not found`);
    if (row.status !== lastStatus) {
      const s = Math.round((Date.now() - start) / 1000);
      console.log(`[${s}s] status=${row.status} cpi=${row.current_phase_index} pub=${row.publication_state || "-"} reason=${row.publication_reason_code || "-"}`);
      lastStatus = row.status;
    }
    if (TERMINAL.has(row.status)) break;
    await new Promise(r => setTimeout(r, 5000));
  }

  console.log("Final session row:", JSON.stringify(row, null, 2));

  // 2) Pull full session row
  const full = await c.query(`SELECT * FROM sessions WHERE id=$1`, [SESSION_ID]);
  const session = full.rows[0];

  // 3) Pull audit logs tail
  const audits = await c.query(
    `SELECT id, action, details, created_at FROM audit_logs WHERE session_id=$1 ORDER BY id DESC LIMIT 200`,
    [SESSION_ID],
  );
  const auditsAsc = audits.rows.slice().reverse();
  await fs.writeFile(path.join(OUT_DIR, "audit-logs-tail.json"), JSON.stringify(auditsAsc, null, 2));

  // 4) Try /view endpoint with token
  let view = null;
  let viewStatus = 0;
  let viewBody = "";
  if (TOKEN) {
    try {
      const csrfRes = await fetch(`${BASE}/`);
      const sc = csrfRes.headers.get("set-cookie") || "";
      const csrf = (/resonance_csrf=([0-9a-f]+)/i.exec(sc) || [])[1] || "";
      const vRes = await fetch(`${BASE}/api/public/session/${SESSION_ID}/view`, {
        headers: { "x-session-token": TOKEN, cookie: `resonance_csrf=${csrf}; resonance_session=${TOKEN}` },
      });
      viewStatus = vRes.status;
      viewBody = await vRes.text();
      try { view = JSON.parse(viewBody); } catch { view = { _raw_html_or_text: viewBody.slice(0, 500), _status: viewStatus }; }
    } catch (e) {
      view = { _error: String(e) };
    }
  } else {
    view = { _note: "TOKEN not provided; reconstructing view from DB row" };
  }
  await fs.writeFile(path.join(OUT_DIR, "session-view.json"), JSON.stringify({
    sessionId: SESSION_ID,
    viewEndpointStatus: viewStatus,
    viewEndpointBody: view,
    dbReconstruction: {
      status: session.status,
      output_status: session.output_status,
      final_status: session.final_status,
      failure_reason: session.failure_reason,
      publication_state: session.publication_state,
      publication_reason_code: session.publication_reason_code,
      r6_outcome_reason: session.r6_outcome_reason,
      synth_validation_state: session.synth_validation_state,
      current_phase_index: session.current_phase_index,
      phase_route: session.phase_route,
      created_at: session.created_at,
      updated_at: session.updated_at,
      last_phase_completed_at: session.last_phase_completed_at,
      execution_mode: session.execution_mode,
      provider: session.provider,
      analysis_type: session.analysis_type,
      synthesizedOutputLen: (session.synthesized_output || "").length,
      standardOutputLen: (session.standard_output || "").length,
      adaptive_intelligence_keys: session.adaptive_intelligence ? Object.keys(session.adaptive_intelligence) : [],
    },
  }, null, 2));

  // 5) Save final answer + synthesized output
  // Task #1193 — protocol-answer extraction contract.
  // Task #1194 — extraction routed through the shared canonical helper
  // (`shared/protocol-answer.js`). To handle the DB-fallback path that
  // is unique to this script (TOKEN may be absent, so /view returns
  // nothing and the gate-approved body must come from the DB column
  // `sessions.synthesized_output`), we feed the helper a synthesized
  // view-like object whose `synthesizedOutput` slot is populated from
  // the DB row. The helper's source order
  // (publicResponse.answer → protocolOutput → synthesizedOutput) maps
  // exactly to the legacy precedence this script needs while excluding
  // `standard_output` by construction. The source label is then
  // remapped to this script's caller-facing names so the artifact files
  // continue to read `view.publicResponse.answer` / `view.protocolOutput`
  // / `session.synthesized_output` rather than the helper's generic
  // /view-payload slot names.
  const viewLike =
    view && typeof view === "object"
      ? {
          publicResponse: view.publicResponse,
          protocolOutput: view.protocolOutput,
          synthesizedOutput: session.synthesized_output,
        }
      : { synthesizedOutput: session.synthesized_output };
  const extracted = extractProtocolAnswerWithSource(viewLike);
  const finalAnswer = extracted.answer || "(no protocol answer captured)";
  const finalAnswerSource =
    extracted.source === "publicResponse.answer"
      ? "view.publicResponse.answer"
      : extracted.source === "protocolOutput"
        ? "view.protocolOutput"
        : extracted.source === "synthesizedOutput"
          ? "session.synthesized_output"
          : "withhold_no_protocol_answer";
  await fs.writeFile(path.join(OUT_DIR, "final-public-answer.txt"), String(finalAnswer));
  await fs.writeFile(path.join(OUT_DIR, "final-public-answer.source.txt"), finalAnswerSource);
  await fs.writeFile(path.join(OUT_DIR, "synthesized-output.txt"), String(session.synthesized_output || ""));
  const baselineBody = String(session.standard_output || "");
  await fs.writeFile(
    path.join(OUT_DIR, "baseline-comparison.txt"),
    baselineBody
      ? `RAW STANDARD AI OUTPUT — UNVALIDATED COMPARISON\nThis is the raw baseline response shown only for comparison. It has not passed the RESONANCE validation, truth-integrity, or publication controls. Do not treat it as the approved answer.\n\n---\n\n${baselineBody}`
      : "(no baseline body)",
  );

  // 6) Build summary.json
  const ai = session.adaptive_intelligence || {};
  const decision = ai.decisionState || ai.decision || null;
  const certificate = ai.certificate || ai.cert || null;

  const summary = {
    sessionId: SESSION_ID,
    invite: process.env.INVITE || "LODGE_RERUN_854",
    finalDbStatus: session.status,
    output_status: session.output_status,
    final_status: session.final_status,
    failure_reason: session.failure_reason,
    publication_state: session.publication_state,
    publication_reason_code: session.publication_reason_code,
    r6_outcome_reason: session.r6_outcome_reason,
    synth_validation_state: session.synth_validation_state,
    runtimeS: Math.round(((session.last_phase_completed_at || session.updated_at) - session.created_at) / 1000),
    phasesCompleted: session.current_phase_index,
    phasesTotal: (session.phase_route || []).length,
    decisionState: decision ? { decision: decision.decision, why: decision.why, next_action: decision.next_action, confidence: decision.confidence } : null,
    certificate: certificate ? { issued: !!certificate.issued, status: certificate.status, hash: certificate.hash } : null,
    adaptiveIntelligenceKeys: Object.keys(ai),
    auditCount: auditsAsc.length,
    timestamps: { created: session.created_at, lastPhase: session.last_phase_completed_at, updated: session.updated_at },
  };
  await fs.writeFile(path.join(OUT_DIR, "summary.json"), JSON.stringify(summary, null, 2));

  await c.end();
  console.log("\n=== EVIDENCE PACKAGE WRITTEN TO", OUT_DIR, "===");
  console.log("publication_state:", session.publication_state);
  console.log("publication_reason_code:", session.publication_reason_code);
  console.log("r6_outcome_reason:", session.r6_outcome_reason);
  console.log("synth_validation_state:", session.synth_validation_state);
  console.log("status:", session.status, "output_status:", session.output_status, "final_status:", session.final_status);
}

main().catch(e => { console.error(e); process.exit(1); });
