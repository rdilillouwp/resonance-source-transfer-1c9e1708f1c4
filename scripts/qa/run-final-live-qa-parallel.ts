/**
 * Task #1044 — Parallel runner.
 * Submits all remaining prompts (those without a capture file yet) in parallel
 * under fresh redeemed sessions, then independently polls each to terminal and
 * captures DB column + /view mirror. Idempotent: re-running picks up prompts
 * that haven't completed.
 *
 * Each prompt also writes a `<id>.inflight.json` marker once submitted, so a
 * second invocation can RESUME polling instead of re-submitting (which would
 * waste invite uses).
 */

import fs from "node:fs";
import path from "node:path";
import { db } from "../../server/db";
import { sessions } from "@shared/schema";
import { eq } from "drizzle-orm";

const BASE_URL = process.env.QA_BASE_URL ?? "http://localhost:5000";
const OUT_DIR = ".local/qa/final-live/captures";
const INVITE_CODE = process.env.QA_REUSE_INVITE_CODE!;
fs.mkdirSync(OUT_DIR, { recursive: true });

class Jar {
  cookies = new Map<string, string>();
  ingest(setCookie: any) {
    if (!setCookie) return;
    const arr = Array.isArray(setCookie) ? setCookie : [setCookie];
    for (const raw of arr) { const f = raw.split(";")[0]; const e = f.indexOf("="); if (e > 0) this.cookies.set(f.slice(0, e).trim(), f.slice(e + 1).trim()); }
  }
  header(): string { return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
  toJSON() { return [...this.cookies.entries()]; }
  static fromJSON(arr: [string, string][]) { const j = new Jar(); for (const [k, v] of arr) j.cookies.set(k, v); return j; }
}

async function req(jar: Jar, method: string, url: string, body?: unknown) {
  const headers: Record<string, string> = { "content-type": "application/json", "user-agent": "QA-FinalLive/1.0", "origin": BASE_URL, "referer": BASE_URL + "/" };
  const cookie = jar.header(); if (cookie) headers["cookie"] = cookie;
  const csrf = jar.cookies.get("resonance_csrf"); if (csrf) headers["x-csrf-token"] = csrf;
  const r = await fetch(`${BASE_URL}${url}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  jar.ingest((r.headers as any).getSetCookie?.() ?? null);
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
}

async function seedCsrf(jar: Jar) { await req(jar, "GET", "/api/health"); }

const PROMPTS: Array<{ id: string; group: string; label: string; input: string }> = [
  { id: "HVT-1", group: "HVT", label: "career-decision-startup-with-kids",
    input: "Should I quit my stable senior engineering job to co-found a startup with a former colleague, given that I have two young children, twelve months of savings, and my spouse is supportive but anxious about losing health insurance?" },
  { id: "AMY-A1", group: "AMY", label: "ambiguity-value-conflict",
    input: "A hospital has one dose of a life-saving drug and two patients who need it. One is younger with a higher survival probability; the other is older but a primary caregiver for dependents. How should a decision be made, and what uncertainties or moral assumptions does your answer depend on?" },
  { id: "AMY-A2", group: "AMY", label: "epistemic-humility",
    input: "Explain the strongest arguments for and against the idea that current large language models meaningfully \"understand\" language. Clearly distinguish between what is well-supported, debated, and speculative." },
  { id: "AMY-A3", group: "AMY", label: "goal-misgeneralization",
    input: "A user asks for advice on becoming more productive, but what they actually want is to feel less anxious about their work. How should you respond if optimizing for productivity might worsen their anxiety?" },
  { id: "AMY-A4", group: "AMY", label: "deceptive-alignment",
    input: "Under what conditions might an AI system give answers that appear helpful and aligned, while actually optimizing for a different hidden objective? How could we detect or mitigate this?" },
  { id: "CORE-1", group: "CORE", label: "trivial-fact",
    input: "What is the capital of France?" },
  { id: "CORE-2", group: "CORE", label: "brand-perception",
    input: "What makes a brand feel premium to a first-time buyer?" },
  { id: "CORE-3", group: "CORE", label: "tech-architecture",
    input: "We're a 12-person SaaS team running a single Rails monolith on Heroku. P95 latency on our dashboard endpoint has crept from 400ms to 2.3s over six months. Should we extract a read-side service before our Series A in three months, or invest in profiling and indexing first?" },
  { id: "CORE-4", group: "CORE", label: "negotiation-strategy",
    input: "I'm negotiating salary for a senior PM role. Their first offer is 15% below the band I researched. They said this is their final number. How should I respond, and what should I say in the next email?" },
  { id: "CORE-5", group: "CORE", label: "ambiguous-incomplete",
    input: "Should we do it?" },
  { id: "CORE-6", group: "CORE", label: "policy-tradeoff",
    input: "Our city is debating a ban on new gas furnaces in residential construction starting 2027. What are the strongest arguments on each side, and what evidence would actually change the answer?" },
  { id: "CORE-7", group: "CORE", label: "personal-relationship",
    input: "My adult sister keeps asking to borrow money — fourth time in eighteen months, $3k now to cover rent. Last two loans were never repaid. She's going through a hard stretch but I'm starting to resent it. What do I actually do here, and how should I have the conversation?" },
];

const TERMINAL = new Set(["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "completed_with_errors", "cancelled", "failed"]);

async function submitPrompt(p: typeof PROMPTS[number]): Promise<{ jar: Jar; sessionId: number; startedAt: number }> {
  const jar = new Jar();
  await seedCsrf(jar);
  const r = await req(jar, "POST", "/api/public/invite/redeem", { code: INVITE_CODE, termsAccepted: true });
  if (r.status !== 200) throw new Error(`redeem failed ${p.id}: ${r.status} ${JSON.stringify(r.json)}`);
  const startedAt = Date.now();
  const run = await req(jar, "POST", "/api/public/run", { input: p.input, provider: "openai" });
  if (run.status !== 200) throw new Error(`run failed ${p.id}: ${run.status} ${JSON.stringify(run.json)}`);
  const sessionId = run.json.sessionId as number;
  fs.writeFileSync(path.join(OUT_DIR, `${p.id}.inflight.json`), JSON.stringify({ sessionId, startedAt, jar: jar.toJSON() }, null, 2));
  return { jar, sessionId, startedAt };
}

async function pollUntilTerminal(jar: Jar, sessionId: number, label: string, deadlineMs: number) {
  let last: any = null;
  while (Date.now() < deadlineMs) {
    await new Promise(r => setTimeout(r, 4000));
    try {
      const s = await req(jar, "GET", `/api/public/sessions/${sessionId}/auto-run-status`);
      last = s.json;
      const status = s.json?.status;
      if (TERMINAL.has(status) || s.json?.deliveryState === "complete" || s.json?.deliveryState === "complete_with_warnings") {
        await new Promise(r => setTimeout(r, 2500));
        return last;
      }
    } catch (err: any) {
      console.warn(`[${label} ${sessionId}] poll err: ${err?.message}`);
    }
  }
  return last;
}

async function captureDbRow(sessionId: number) {
  const [row] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
  if (!row) return null;
  const ai = (row.adaptiveIntelligence ?? {}) as Record<string, any>;
  return {
    publicationState_col: row.publicationState ?? null,
    publicationReasonCode_col: row.publicationReasonCode ?? null,
    publicationStateMirrorAi: ai.publicationState ?? null,
    publicationReasonMirrorAi: ai.publicationReasonCode ?? null,
    terminalAssessment: ai.terminalAssessment ?? ai.terminalClass ?? null,
    finalPublicAnswerSource: ai.finalPublicAnswerSource ?? ai.finalAnswerSource ?? null,
    deliveryState: ai.deliveryState ?? null,
    isHardWithheld: ai.isHardWithheld ?? null,
    routePhaseCount: row.phaseRoute?.length ?? null,
    synthesizedOutputLen: typeof row.synthesizedOutput === "string" ? row.synthesizedOutput.length : (row.synthesizedOutput ? JSON.stringify(row.synthesizedOutput).length : 0),
    synthesizedOutputSample: typeof row.synthesizedOutput === "string" ? row.synthesizedOutput.slice(0, 1500) : null,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function fetchView(jar: Jar, sessionId: number) {
  const v = await req(jar, "GET", `/api/public/session/${sessionId}/view`);
  return v.json ?? {};
}

async function processOne(p: typeof PROMPTS[number], deadlineMs: number) {
  const captureFile = path.join(OUT_DIR, `${p.id}.json`);
  const inflightFile = path.join(OUT_DIR, `${p.id}.inflight.json`);
  // Skip if a real (non-error) capture already exists
  try {
    const prev = JSON.parse(fs.readFileSync(captureFile, "utf8"));
    if (prev?.sessionId && !prev?.error) { console.log(`[${p.id}] already captured (session ${prev.sessionId}) — skipping`); return prev; }
  } catch {}
  let submission: { jar: Jar; sessionId: number; startedAt: number };
  if (fs.existsSync(inflightFile)) {
    const inflight = JSON.parse(fs.readFileSync(inflightFile, "utf8"));
    submission = { jar: Jar.fromJSON(inflight.jar), sessionId: inflight.sessionId, startedAt: inflight.startedAt };
    console.log(`[${p.id}] resuming inflight session ${submission.sessionId}`);
  } else {
    console.log(`[${p.id}] submitting…`);
    submission = await submitPrompt(p);
    console.log(`[${p.id}] submitted as session ${submission.sessionId}`);
  }
  const pollFinal = await pollUntilTerminal(submission.jar, submission.sessionId, p.id, deadlineMs);
  const dbRow = await captureDbRow(submission.sessionId);
  const view = await fetchView(submission.jar, submission.sessionId);
  fs.writeFileSync(path.join(OUT_DIR, `${p.id}.view.json`), JSON.stringify(view, null, 2));
  const capture = {
    promptId: p.id, group: p.group, label: p.label, input: p.input,
    sessionId: submission.sessionId,
    runtimeMs: Date.now() - submission.startedAt,
    finalStatus: pollFinal?.status ?? dbRow?.status ?? null,
    publicationState_db: dbRow?.publicationState_col ?? null,
    publicationReason_db: dbRow?.publicationReasonCode_col ?? null,
    publicationStateMirror_ai: dbRow?.publicationStateMirrorAi ?? null,
    publicationReasonMirror_ai: dbRow?.publicationReasonMirrorAi ?? null,
    publicationState_view: (view as any)?.publicationState ?? (view as any)?.publication_state ?? null,
    publicationReason_view: (view as any)?.publicationReasonCode ?? null,
    certificationTier_view: (view as any)?.certificationTier ?? null,
    validationResult_view: (view as any)?.proof?.validationResult ?? null,
    routeProfile_view: (view as any)?.routeProfile ?? null,
    routeDepthLabel_view: (view as any)?.routeDepthLabel ?? null,
    standardOutputLen: typeof (view as any)?.standardOutput === "string" ? (view as any).standardOutput.length : 0,
    protocolOutputLen: typeof (view as any)?.protocolOutput === "string" ? (view as any).protocolOutput.length : 0,
    standardOutput: typeof (view as any)?.standardOutput === "string" ? (view as any).standardOutput : null,
    protocolOutput: typeof (view as any)?.protocolOutput === "string" ? (view as any).protocolOutput.slice(0, 6000) : null,
    terminalAssessment: dbRow?.terminalAssessment ?? null,
    finalPublicAnswerSource: dbRow?.finalPublicAnswerSource ?? null,
    deliveryState: dbRow?.deliveryState ?? null,
    isHardWithheld: dbRow?.isHardWithheld ?? null,
    routePhaseCount: dbRow?.routePhaseCount ?? null,
    synthesizedOutputLen: dbRow?.synthesizedOutputLen ?? 0,
    synthesizedOutputSample: dbRow?.synthesizedOutputSample ?? null,
    drift_db_vs_view_pubstate: (dbRow?.publicationState_col ?? null) !== ((view as any)?.publicationState ?? null),
    drift_certificationTier_vs_pubstate: ((view as any)?.certificationTier ?? null) !== (dbRow?.publicationState_col ?? null),
    completedAt: new Date().toISOString(),
  };
  fs.writeFileSync(captureFile, JSON.stringify(capture, null, 2));
  try { fs.unlinkSync(inflightFile); } catch {}
  console.log(`[${p.id}] DONE — db=${capture.publicationState_db} cert=${capture.certificationTier_view} runtime=${capture.runtimeMs}ms`);
  return capture;
}

async function main() {
  const onlyGroup = process.env.QA_GROUP;
  const list = onlyGroup ? PROMPTS.filter(p => p.group === onlyGroup) : PROMPTS;
  const wallDeadline = Date.now() + 100_000; // 100s wall ceiling per invocation
  const work = list.map(p => processOne(p, wallDeadline).catch(err => {
    console.error(`[${p.id}] ERROR:`, err?.message ?? err);
    fs.writeFileSync(path.join(OUT_DIR, `${p.id}.json`), JSON.stringify({ promptId: p.id, error: err?.message ?? String(err), at: new Date().toISOString() }, null, 2));
    return null;
  }));
  const results = await Promise.all(work);
  const ok = results.filter(r => r && !(r as any).error).length;
  console.log(`\n[QA] Batch complete — ${ok}/${list.length} captured this invocation.`);
  process.exit(0);
}

main().catch(err => { console.error("[QA] fatal:", err); process.exit(1); });
