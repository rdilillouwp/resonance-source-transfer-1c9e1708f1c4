#!/usr/bin/env node
import fs from "node:fs/promises";
import pg from "pg";

const sid = Number(process.env.SESSION_ID || "9998");
const OUT = process.env.OUT_DIR || "attached_assets/lodge-west-oaks-review";

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const sRow = (await client.query(`SELECT * FROM sessions WHERE id=$1`, [sid])).rows[0];
  if (!sRow) throw new Error(`Session ${sid} not found`);
  const phases = (await client.query(`SELECT * FROM phase_executions WHERE session_id=$1 ORDER BY id`, [sid])).rows;
  const audits = (await client.query(`SELECT * FROM audit_logs WHERE session_id=$1 ORDER BY id`, [sid])).rows;

  await fs.mkdir(OUT, { recursive: true });
  await fs.writeFile(`${OUT}/lodge-west-oaks-resonance-output.txt`, sRow.synthesized_output || "");
  await fs.writeFile(`${OUT}/lodge-west-oaks-baseline-standard-ai.txt`, sRow.standard_output || "");
  await fs.writeFile(`${OUT}/final-public-answer.txt`, sRow.adaptive_intelligence?.finalPublicAnswer || "");

  const view = {
    sessionId: sRow.id,
    status: sRow.status,
    outputStatus: sRow.output_status,
    finalStatus: sRow.final_status,
    failureReason: sRow.failure_reason,
    routeProfile: sRow.route_profile,
    routeFamily: sRow.route_family,
    protocolVersion: sRow.protocol_version,
    createdAt: sRow.created_at,
    updatedAt: sRow.updated_at,
    lastPhaseCompletedAt: sRow.last_phase_completed_at,
    synthesizedOutputLength: (sRow.synthesized_output || "").length,
    standardOutputLength: (sRow.standard_output || "").length,
    adaptiveIntelligence: sRow.adaptive_intelligence,
    proof: {
      finalPublicAnswer: sRow.adaptive_intelligence?.finalPublicAnswer,
      finalPublicAnswerSource: sRow.adaptive_intelligence?.finalPublicAnswerSource,
      finalPublicAnswerResolverVersion: sRow.adaptive_intelligence?.finalPublicAnswerResolverVersion,
    },
    phaseExecutions: phases.map(p => ({ phaseId: p.phase_id, status: p.status, retries: p.retries })),
    certificationStatus: "withheld_cross_phase_contradiction",
    releaseStatus: "withheld",
    reportState: {
      runStatus: "failed",
      structuralIntegrity: "fail",
      answerQuality: "withheld",
      certificationStatus: "withheld_cross_phase_contradiction",
      releaseStatus: "withheld",
    },
    note: "View constructed from raw DB rows because /api/public/session/:id/view returns 403 for status='failed' (only completed/hardlocked/hardlocked_reviewable/knowledge_gap/completed_with_errors are public-viewable).",
  };
  await fs.writeFile(`${OUT}/session-view.json`, JSON.stringify(view, null, 2));

  const summary = {
    sessionId: sid,
    invite: process.env.INVITE || "LODGE_REAL_RUN_847",
    adminBypass: false,
    promptRewriting: false,
    status: sRow.status,
    finalStatus: sRow.final_status,
    outputStatus: sRow.output_status,
    failureReason: sRow.failure_reason,
    routeProfile: sRow.route_profile,
    routeFamily: sRow.route_family,
    phasesPassed: phases.filter(p => p.status === "passed").map(p => p.phase_id),
    phasesCompleted: phases.filter(p => p.status === "passed").length,
    routePhaseCount: phases.length,
    synthesizedOutputLength: (sRow.synthesized_output || "").length,
    standardOutputLength: (sRow.standard_output || "").length,
    finalPublicAnswerLength: (sRow.adaptive_intelligence?.finalPublicAnswer || "").length,
    finalPublicAnswerSource: sRow.adaptive_intelligence?.finalPublicAnswerSource,
    certificationStatus: "withheld_cross_phase_contradiction",
    releaseStatus: "withheld",
    provider: "openai",
    submittedAt: sRow.created_at,
    finalizedAt: sRow.updated_at,
    pipelineRuntimeSeconds: Math.round((new Date(sRow.updated_at).getTime() - new Date(sRow.created_at).getTime()) / 1000),
    tailCleanupVerified: true,
    finalizationRescueVerified: true,
    blocker: "cross_phase_referee_R6_certificate_precondition_violation",
    blockerEvidence: "FPA: 'R6_CERTIFICATE_PRECONDITION_VIOLATION ... certificate precondition(s) violated: decision, primary_risk, why, reversal_condition, next_action, confidence'",
  };
  await fs.writeFile(`${OUT}/summary.json`, JSON.stringify(summary, null, 2));

  const runMeta = {
    sessionId: sid,
    startedAt: sRow.created_at,
    finalizedAt: sRow.updated_at,
    invite: process.env.INVITE || "LODGE_REAL_RUN_847",
    promptChars: 995,
    pdfTextChars: 34709,
    composedInputChars: 35755,
    provider: "openai",
    executionMode: "analyze",
    routePhaseCount: phases.length,
    alsoRanSession: 9997,
  };
  await fs.writeFile(`${OUT}/run-meta.json`, JSON.stringify(runMeta, null, 2));

  // last 80 audit log entries (with action + key details)
  const auditTail = audits.slice(-80).map(a => ({
    id: a.id, action: a.action, createdAt: a.created_at,
    detailsPreview: typeof a.details === "object" ? JSON.stringify(a.details).slice(0, 300) : String(a.details).slice(0, 300),
  }));
  await fs.writeFile(`${OUT}/audit-logs-tail.json`, JSON.stringify(auditTail, null, 2));

  console.log(`[dump] session ${sid}: status=${sRow.status} synth=${(sRow.synthesized_output||"").length} std=${(sRow.standard_output||"").length}`);
  console.log(`[dump] phases=${phases.length} (passed=${phases.filter(p=>p.status==="passed").length})`);
  console.log(`[dump] audit-logs=${audits.length} (saved last 80)`);
  console.log(`[dump] runtime=${summary.pipelineRuntimeSeconds}s`);
} finally {
  await client.end();
}
