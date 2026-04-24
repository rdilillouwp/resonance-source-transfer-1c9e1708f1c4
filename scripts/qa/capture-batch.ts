/**
 * Reads inflight markers and captures (in parallel) the DB row + /view for
 * each. Uses admin auth so /view works regardless of session-token rotation.
 * Treats a session as terminal when DB status changes to a terminal value or
 * when deliveryState begins with `delivered`/`complete`/`withheld`/`failed`.
 */
import fs from "node:fs";
import path from "node:path";
import { db } from "../../server/db";
import { sessions } from "@shared/schema";
import { eq } from "drizzle-orm";

const BASE_URL = process.env.QA_BASE_URL ?? "http://localhost:5000";
const OUT_DIR = ".local/qa/final-live/captures";

class Jar { c = new Map<string,string>(); ingest(s:any){if(!s)return;const a=Array.isArray(s)?s:[s];for(const r of a){const f=r.split(";")[0];const e=f.indexOf("=");if(e>0)this.c.set(f.slice(0,e).trim(),f.slice(e+1).trim());}} h(){return [...this.c.entries()].map(([k,v])=>`${k}=${v}`).join("; ");} }
async function R(j:Jar,m:string,u:string,b?:any){const h:any={"content-type":"application/json","origin":BASE_URL,"referer":BASE_URL+"/"};const c=j.h();if(c)h["cookie"]=c;const t=j.c.get("resonance_csrf");if(t)h["x-csrf-token"]=t;const r=await fetch(BASE_URL+u,{method:m,headers:h,body:b?JSON.stringify(b):undefined});j.ingest((r.headers as any).getSetCookie?.()??null);const x=await r.text();let json:any=null;try{json=JSON.parse(x);}catch{json=x;}return{s:r.status,json};}

const HARD_TERMINAL = new Set(["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "completed_with_errors", "cancelled", "failed", "advisory", "withheld"]);

async function adminJar(): Promise<Jar> {
  const jar = new Jar();
  await R(jar, "GET", "/api/health");
  const login = await R(jar, "POST", "/api/auth/login", { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
  if (login.s !== 200) throw new Error(`admin login: ${login.s}`);
  return jar;
}

async function isTerminal(sessionId: number): Promise<{ terminal: boolean; status: string | null; delivery: string | null }> {
  const [row] = await db.select({ status: sessions.status, ai: sessions.adaptiveIntelligence }).from(sessions).where(eq(sessions.id, sessionId));
  const status = row?.status ?? null;
  const delivery = ((row?.ai ?? {}) as any).deliveryState ?? null;
  let terminal = false;
  if (status && HARD_TERMINAL.has(status)) terminal = true;
  if (typeof delivery === "string" && /^(delivered|complete|withheld|failed_structural|baseline_only|protocol_only|no_artifact)/.test(delivery)) terminal = true;
  return { terminal, status, delivery };
}

async function captureOne(adminJ: Jar, inflightFile: string, deadline: number) {
  const inflight = JSON.parse(fs.readFileSync(inflightFile, "utf8"));
  const sessionId: number = inflight.sessionId;
  const startedAt: number = inflight.startedAt;
  const p = inflight.prompt;
  const captureFile = path.join(OUT_DIR, `${p.id}.json`);
  // Skip if already captured
  try { const prev = JSON.parse(fs.readFileSync(captureFile, "utf8")); if (prev.sessionId && !prev.error && prev.standardOutput) { return; } } catch {}
  let lastStatus: any = null;
  let stableSince = Date.now();
  while (Date.now() < deadline) {
    const t = await isTerminal(sessionId);
    if (lastStatus && t.status === lastStatus.status && t.delivery === lastStatus.delivery) {
      // No change — keep waiting unless terminal
    } else {
      stableSince = Date.now();
      lastStatus = t;
      console.log(`[${p.id}] s=${sessionId} status=${t.status} delivery=${t.delivery}`);
    }
    if (t.terminal) break;
    // Bail if we've been "stable" (no field change) for >40s past wall-time-25s
    if (Date.now() - stableSince > 40_000 && lastStatus?.delivery && /^(delivered|withheld|complete|baseline_only|protocol_only)/.test(lastStatus.delivery)) {
      console.log(`[${p.id}] terminal-by-stability after 40s`);
      break;
    }
    await new Promise(r => setTimeout(r, 4000));
  }
  // Final fetch via admin /view (forcePublic for non-public sessions)
  const view = await R(adminJ, "GET", `/api/public/session/${sessionId}/view?forcePublic=true`);
  const v: any = view.json ?? {};
  fs.writeFileSync(path.join(OUT_DIR, `${p.id}.view.json`), JSON.stringify(v, null, 2));

  const [row] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
  const ai = ((row?.adaptiveIntelligence ?? {}) as Record<string, any>);
  const capture = {
    promptId: p.id,
    group: p.group,
    label: p.label,
    input: p.input,
    sessionId,
    runtimeMs: Date.now() - startedAt,
    finalStatus: row?.status ?? null,
    publicationState_db: row?.publicationState ?? null,
    publicationReason_db: row?.publicationReasonCode ?? null,
    publicationStateMirror_ai: ai.publicationState ?? null,
    publicationReasonMirror_ai: ai.publicationReasonCode ?? null,
    publicationState_view: v?.publicationState ?? null,
    publicationReason_view: v?.publicationReasonCode ?? null,
    certificationTier_view: v?.certificationTier ?? null,
    validationResult_view: v?.proof?.validationResult ?? null,
    routeProfile_view: v?.routeProfile ?? null,
    routeDepthLabel_view: v?.routeDepthLabel ?? null,
    standardOutputLen: typeof v?.standardOutput === "string" ? v.standardOutput.length : 0,
    protocolOutputLen: typeof v?.protocolOutput === "string" ? v.protocolOutput.length : 0,
    standardOutput: typeof v?.standardOutput === "string" ? v.standardOutput : null,
    protocolOutput: typeof v?.protocolOutput === "string" ? v.protocolOutput.slice(0, 6000) : null,
    terminalAssessment: ai.terminalAssessment ?? ai.terminalClass ?? null,
    finalPublicAnswerSource: ai.finalPublicAnswerSource ?? ai.finalAnswerSource ?? null,
    deliveryState: ai.deliveryState ?? null,
    isHardWithheld: ai.isHardWithheld ?? null,
    routePhaseCount: row?.phaseRoute?.length ?? null,
    synthesizedOutputLen: typeof row?.synthesizedOutput === "string" ? row.synthesizedOutput.length : (row?.synthesizedOutput ? JSON.stringify(row.synthesizedOutput).length : 0),
    synthesizedOutputSample: typeof row?.synthesizedOutput === "string" ? row.synthesizedOutput.slice(0, 2000) : null,
    drift_db_vs_view_pubstate: (row?.publicationState ?? null) !== (v?.publicationState ?? null),
    drift_certificationTier_vs_pubstate: (v?.certificationTier ?? null) !== (row?.publicationState ?? null),
    completedAt: new Date().toISOString(),
  };
  fs.writeFileSync(captureFile, JSON.stringify(capture, null, 2));
  try { fs.unlinkSync(inflightFile); } catch {}
  console.log(`[${p.id}] DONE — db=${capture.publicationState_db} cert=${capture.certificationTier_view} runtime=${capture.runtimeMs}ms`);
}

async function main() {
  const adminJ = await adminJar();
  const wall = Date.now() + 95_000;
  const inflights = fs.readdirSync(OUT_DIR).filter(f => f.endsWith(".inflight.json"));
  console.log(`[capture-batch] processing ${inflights.length} inflights`);
  const work = inflights.map(f => captureOne(adminJ, path.join(OUT_DIR, f), wall).catch(err => console.error(`[${f}] capture FAIL:`, err?.message ?? err)));
  await Promise.all(work);
  const remaining = fs.readdirSync(OUT_DIR).filter(f => f.endsWith(".inflight.json"));
  console.log(`[capture-batch] complete; remaining inflights: ${remaining.length}`);
  process.exit(0);
}
main().catch(e => { console.error("fatal:", e); process.exit(1); });
