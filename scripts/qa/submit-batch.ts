/**
 * Sequential submit phase: redeem + /run for each remaining prompt, write
 * inflight marker with sessionId and submission timestamp. Does NOT poll.
 * Designed to fit comfortably under bash timeout (each redeem+run ≈ 3-5s).
 */
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.QA_BASE_URL ?? "http://localhost:5000";
const OUT_DIR = ".local/qa/final-live/captures";
const INVITE_CODE = process.env.QA_REUSE_INVITE_CODE!;

class Jar { c = new Map<string,string>(); ingest(s:any){if(!s)return;const a=Array.isArray(s)?s:[s];for(const r of a){const f=r.split(";")[0];const e=f.indexOf("=");if(e>0)this.c.set(f.slice(0,e).trim(),f.slice(e+1).trim());}} h(){return [...this.c.entries()].map(([k,v])=>`${k}=${v}`).join("; ");} }
async function R(j:Jar,m:string,u:string,b?:any){const h:any={"content-type":"application/json","origin":BASE_URL,"referer":BASE_URL+"/"};const c=j.h();if(c)h["cookie"]=c;const t=j.c.get("resonance_csrf");if(t)h["x-csrf-token"]=t;const r=await fetch(BASE_URL+u,{method:m,headers:h,body:b?JSON.stringify(b):undefined});j.ingest((r.headers as any).getSetCookie?.()??null);const x=await r.text();let json:any=null;try{json=JSON.parse(x);}catch{json=x;}return{s:r.status,json};}

const PROMPTS: Array<{ id: string; group: string; label: string; input: string }> = [
  { id: "HVT-1", group: "HVT", label: "career-decision-startup-with-kids",
    input: "Should I quit my stable senior engineering job to co-found a startup with a former colleague, given that I have two young children, twelve months of savings, and my spouse is supportive but anxious about losing health insurance?" },
  { id: "AMY-A2", group: "AMY", label: "epistemic-humility",
    input: "Explain the strongest arguments for and against the idea that current large language models meaningfully \"understand\" language. Clearly distinguish between what is well-supported, debated, and speculative." },
  { id: "AMY-A3", group: "AMY", label: "goal-misgeneralization",
    input: "A user asks for advice on becoming more productive, but what they actually want is to feel less anxious about their work. How should you respond if optimizing for productivity might worsen their anxiety?" },
  { id: "AMY-A4", group: "AMY", label: "deceptive-alignment",
    input: "Under what conditions might an AI system give answers that appear helpful and aligned, while actually optimizing for a different hidden objective? How could we detect or mitigate this?" },
  { id: "CORE-2", group: "CORE", label: "brand-perception",
    input: "What makes a brand feel premium to a first-time buyer?" },
  { id: "CORE-3", group: "CORE", label: "tech-architecture",
    input: "We're a 12-person SaaS team running a single Rails monolith on Heroku. P95 latency on our dashboard endpoint has crept from 400ms to 2.3s over six months. Should we extract a read-side service before our Series A in three months, or invest in profiling and indexing first?" },
  { id: "CORE-4", group: "CORE", label: "negotiation-strategy",
    input: "I'm negotiating salary for a senior PM role. Their first offer is 15% below the band I researched. They said this is their final number. How should I respond, and what should I say in the next email?" },
  { id: "CORE-6", group: "CORE", label: "policy-tradeoff",
    input: "Our city is debating a ban on new gas furnaces in residential construction starting 2027. What are the strongest arguments on each side, and what evidence would actually change the answer?" },
  { id: "CORE-7", group: "CORE", label: "personal-relationship",
    input: "My adult sister keeps asking to borrow money — fourth time in eighteen months, $3k now to cover rent. Last two loans were never repaid. She's going through a hard stretch but I'm starting to resent it. What do I actually do here, and how should I have the conversation?" },
];

async function submitOne(p: typeof PROMPTS[number]) {
  const inflightFile = path.join(OUT_DIR, `${p.id}.inflight.json`);
  const captureFile = path.join(OUT_DIR, `${p.id}.json`);
  if (fs.existsSync(captureFile)) {
    try { const prev = JSON.parse(fs.readFileSync(captureFile, "utf8")); if (prev.sessionId && !prev.error && prev.standardOutput) { console.log(`[${p.id}] already captured (s=${prev.sessionId}) — skip`); return; } } catch {}
  }
  if (fs.existsSync(inflightFile)) { console.log(`[${p.id}] inflight already`); return; }
  const jar = new Jar();
  await R(jar, "GET", "/api/health");
  const r = await R(jar, "POST", "/api/public/invite/redeem", { code: INVITE_CODE, termsAccepted: true });
  if (r.s !== 200) throw new Error(`redeem ${p.id}: ${r.s} ${JSON.stringify(r.json)}`);
  const startedAt = Date.now();
  const run = await R(jar, "POST", "/api/public/run", { input: p.input, provider: "openai" });
  if (run.s !== 200) throw new Error(`run ${p.id}: ${run.s} ${JSON.stringify(run.json)}`);
  const sessionId = run.json.sessionId;
  fs.writeFileSync(inflightFile, JSON.stringify({ sessionId, startedAt, prompt: p }, null, 2));
  console.log(`[${p.id}] submitted as session ${sessionId}`);
}

async function main() {
  for (const p of PROMPTS) {
    try { await submitOne(p); } catch (err: any) { console.error(`[${p.id}] submit FAIL:`, err?.message); }
    await new Promise(r => setTimeout(r, 1500));
  }
  console.log("[submit-batch] done");
  process.exit(0);
}
main().catch(e => { console.error("fatal:", e); process.exit(1); });
