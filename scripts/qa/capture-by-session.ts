/**
 * Polls a specific session id (already submitted) until terminal, then captures
 * DB column + /view mirror. Used to resume inflight prompts whose first
 * polling pass got cut off by bash timeout.
 *
 * Usage: QA_PROMPT_ID=AMY-A1 QA_SESSION_ID=10996 QA_REUSE_INVITE_CODE=... \
 *        npx tsx scripts/qa/capture-by-session.ts
 */
import fs from "node:fs";
import path from "node:path";
import { db } from "../../server/db";
import { sessions } from "@shared/schema";
import { eq } from "drizzle-orm";

const BASE_URL = process.env.QA_BASE_URL ?? "http://localhost:5000";
const OUT_DIR = ".local/qa/final-live/captures";
const PROMPT_ID = process.env.QA_PROMPT_ID!;
const SESSION_ID = Number(process.env.QA_SESSION_ID!);
const INVITE_CODE = process.env.QA_REUSE_INVITE_CODE!;

class Jar { c = new Map<string,string>(); ingest(s:any){if(!s)return;const a=Array.isArray(s)?s:[s];for(const r of a){const f=r.split(";")[0];const e=f.indexOf("=");if(e>0)this.c.set(f.slice(0,e).trim(),f.slice(e+1).trim());}} h(){return [...this.c.entries()].map(([k,v])=>`${k}=${v}`).join("; ");} }
async function R(j:Jar,m:string,u:string,b?:any){const h:any={"content-type":"application/json","origin":BASE_URL,"referer":BASE_URL+"/"};const c=j.h();if(c)h["cookie"]=c;const t=j.c.get("resonance_csrf");if(t)h["x-csrf-token"]=t;const r=await fetch(BASE_URL+u,{method:m,headers:h,body:b?JSON.stringify(b):undefined});j.ingest((r.headers as any).getSetCookie?.()??null);const x=await r.text();let json:any=null;try{json=JSON.parse(x);}catch{json=x;}return{s:r.status,json};}

const TERMINAL = new Set(["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "completed_with_errors", "cancelled", "failed"]);

async function main() {
  // We need an admin jar to view the session even though we don't own it
  // (parallel run rotated session_tokens). Easier: use admin auth.
  const jar = new Jar();
  await R(jar, "GET", "/api/health");
  const login = await R(jar, "POST", "/api/auth/login", { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
  if (login.s !== 200) throw new Error(`admin login failed: ${login.s} ${JSON.stringify(login.json)}`);
  console.log(`[CAPTURE] admin authed, polling session ${SESSION_ID} for ${PROMPT_ID}`);

  const deadline = Date.now() + 90_000;
  let pollFinal: any = null;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 4000));
    const s = await R(jar, "GET", `/api/public/sessions/${SESSION_ID}/auto-run-status`);
    pollFinal = s.json;
    process.stdout.write(`  status=${s.json?.status} phase=${s.json?.currentPhaseIndex}/${s.json?.totalPhases} delivery=${s.json?.deliveryState}\n`);
    if (TERMINAL.has(s.json?.status) || s.json?.deliveryState === "complete" || s.json?.deliveryState === "complete_with_warnings") {
      await new Promise(r => setTimeout(r, 2500));
      break;
    }
  }
  const view = await R(jar, "GET", `/api/public/session/${SESSION_ID}/view?forcePublic=true`);
  const v = view.json ?? {};
  fs.writeFileSync(path.join(OUT_DIR, `${PROMPT_ID}.view.json`), JSON.stringify(v, null, 2));

  const [row] = await db.select().from(sessions).where(eq(sessions.id, SESSION_ID));
  const ai = (row?.adaptiveIntelligence ?? {}) as Record<string, any>;
  const existing = JSON.parse(fs.readFileSync(path.join(OUT_DIR, `${PROMPT_ID}.json`), "utf8"));
  const capture = {
    ...existing,
    finalStatus: pollFinal?.status ?? row?.status ?? null,
    publicationState_db: row?.publicationState ?? null,
    publicationReason_db: row?.publicationReasonCode ?? null,
    publicationStateMirror_ai: ai.publicationState ?? null,
    publicationReasonMirror_ai: ai.publicationReasonCode ?? null,
    publicationState_view: (v as any)?.publicationState ?? null,
    publicationReason_view: (v as any)?.publicationReasonCode ?? null,
    certificationTier_view: (v as any)?.certificationTier ?? null,
    validationResult_view: (v as any)?.proof?.validationResult ?? null,
    routeProfile_view: (v as any)?.routeProfile ?? null,
    routeDepthLabel_view: (v as any)?.routeDepthLabel ?? null,
    standardOutputLen: typeof (v as any)?.standardOutput === "string" ? (v as any).standardOutput.length : 0,
    protocolOutputLen: typeof (v as any)?.protocolOutput === "string" ? (v as any).protocolOutput.length : 0,
    standardOutput: typeof (v as any)?.standardOutput === "string" ? (v as any).standardOutput : null,
    protocolOutput: typeof (v as any)?.protocolOutput === "string" ? (v as any).protocolOutput.slice(0, 6000) : null,
    terminalAssessment: ai.terminalAssessment ?? ai.terminalClass ?? null,
    finalPublicAnswerSource: ai.finalPublicAnswerSource ?? ai.finalAnswerSource ?? null,
    deliveryState: ai.deliveryState ?? null,
    isHardWithheld: ai.isHardWithheld ?? null,
    routePhaseCount: row?.phaseRoute?.length ?? null,
    synthesizedOutputLen: typeof row?.synthesizedOutput === "string" ? row.synthesizedOutput.length : (row?.synthesizedOutput ? JSON.stringify(row.synthesizedOutput).length : 0),
    synthesizedOutputSample: typeof row?.synthesizedOutput === "string" ? row.synthesizedOutput.slice(0, 2000) : null,
    drift_db_vs_view_pubstate: (row?.publicationState ?? null) !== ((v as any)?.publicationState ?? null),
    drift_certificationTier_vs_pubstate: ((v as any)?.certificationTier ?? null) !== (row?.publicationState ?? null),
    completedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(OUT_DIR, `${PROMPT_ID}.json`), JSON.stringify(capture, null, 2));
  console.log(`[CAPTURE] ${PROMPT_ID} done — db=${capture.publicationState_db} cert=${capture.certificationTier_view} runtime=${capture.runtimeMs}ms`);
  process.exit(0);
}

main().catch(e => { console.error("FATAL:", e); process.exit(1); });
