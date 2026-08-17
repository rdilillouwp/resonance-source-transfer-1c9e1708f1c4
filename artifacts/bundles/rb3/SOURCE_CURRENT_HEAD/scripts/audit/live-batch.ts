import * as http from "http";
import * as fs from "fs";

const BASE_URL = "http://localhost:5000";
const ADMIN_EMAIL = process.env.AUDIT_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.AUDIT_ADMIN_PASSWORD;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error("AUDIT_ADMIN_EMAIL and AUDIT_ADMIN_PASSWORD environment variables are required");
  process.exit(1);
}
const BATCH_START = parseInt(process.argv[2] || "1");
const BATCH_END = parseInt(process.argv[3] || "5");

const ALL_PROMPTS = [
  { id: 1, prompt: "What is the capital of France?" },
  { id: 2, prompt: "What are the benefits of exercise?" },
  { id: 3, prompt: "Should I quit my job to start a business?" },
  { id: 4, prompt: "What makes a brand feel premium?" },
  { id: 5, prompt: "What is consciousness?" },
  { id: 6, prompt: "Should I move across the country for a relationship?" },
  { id: 7, prompt: "Why do I keep sabotaging things that matter to me?" },
  { id: 8, prompt: "Is taste in music a real indicator of personality?" },
  { id: 9, prompt: "What makes people trust a founder?" },
  { id: 10, prompt: "What is love?" },
  { id: 11, prompt: "How many continents are there?" },
  { id: 12, prompt: "What is the best approach to entering a new market?" },
  { id: 13, prompt: "What is the nature of reality?" },
];

function makeReq(method: string, path: string, body?: any, cookies?: string, csrf?: string): Promise<{ status: number; body: any; headers: any }> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE_URL);
    const headers: Record<string, string> = { "Content-Type": "application/json", "Accept": "application/json" };
    if (cookies) headers["Cookie"] = cookies;
    if (csrf) headers["x-csrf-token"] = csrf;

    const req = http.request({ hostname: url.hostname, port: parseInt(url.port), path: url.pathname + url.search, method, headers, timeout: 180000 }, (res) => {
      let raw = "";
      res.on("data", (c: any) => raw += c);
      res.on("end", () => {
        let parsed: any;
        try { parsed = JSON.parse(raw); } catch { parsed = raw; }
        resolve({ status: res.statusCode || 0, body: parsed, headers: res.headers });
      });
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function parseCookies(headers: any, existing: string): { cookies: string; csrf: string } {
  let cookies = existing;
  let csrf = "";
  const sc = headers["set-cookie"] as string[] | undefined;
  if (sc) {
    for (const c of sc) {
      const m = c.match(/^([^=]+)=([^;]+)/);
      if (m) {
        if (m[1] === "resonance_csrf") csrf = m[2];
        const parts = cookies.split("; ").filter(p => !p.startsWith(m[1] + "="));
        parts.push(`${m[1]}=${m[2]}`);
        cookies = parts.filter(Boolean).join("; ");
      }
    }
  }
  return { cookies, csrf };
}

async function auth(): Promise<{ cookies: string; csrf: string }> {
  const r1 = await makeReq("GET", "/api/auth/me");
  let { cookies, csrf } = parseCookies(r1.headers, "");
  const r2 = await makeReq("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, cookies, csrf);
  if (r2.status !== 200) throw new Error(`Login failed: ${r2.status}`);
  const p = parseCookies(r2.headers, cookies);
  return { cookies: p.cookies, csrf: p.csrf || csrf };
}

async function run() {
  console.log("=== LIVE RUNTIME TEST ===");
  console.log("Authenticating...");
  const { cookies, csrf } = await auth();
  console.log("OK\n");

  const prompts = ALL_PROMPTS.filter(p => p.id >= BATCH_START && p.id <= BATCH_END);
  const existingPath = ".local/live-results.json";
  let existing: any[] = [];
  try { existing = JSON.parse(fs.readFileSync(existingPath, "utf-8")); } catch {}

  for (const tp of prompts) {
    console.log(`[${tp.id}] "${tp.prompt}"`);
    const start = Date.now();

    try {
      const runResp = await makeReq("POST", "/api/public/run", { input: tp.prompt }, cookies, csrf);

      if (runResp.status !== 200) {
        const ms = Date.now() - start;
        console.log(`  ERROR: HTTP ${runResp.status} - ${JSON.stringify(runResp.body).slice(0, 200)}`);
        existing.push({ promptId: tp.id, prompt: tp.prompt, error: `HTTP ${runResp.status}`, ms });
        continue;
      }

      const sessionId = runResp.body.sessionId || runResp.body.session?.id;
      console.log(`  Session ${sessionId} created, polling for completion...`);

      let session: any = null;
      for (let poll = 0; poll < 60; poll++) {
        await new Promise(r => setTimeout(r, 3000));
        try {
          const sr = await makeReq("GET", `/api/sessions/${sessionId}`, undefined, cookies, csrf);
          session = sr.body;
          const status = session?.status || session?.completionStatus;
          if (status === "completed" || status === "failed" || session?.synthesizedOutput) {
            break;
          }
        } catch {}
      }

      const ms = Date.now() - start;

      let logs: any[] = [];
      if (sessionId) {
        try {
          const lr = await makeReq("GET", `/api/logs?sessionId=${sessionId}`, undefined, cookies, csrf);
          logs = Array.isArray(lr.body) ? lr.body : [];
        } catch {}
        if (!session) {
          try {
            const sr = await makeReq("GET", `/api/sessions/${sessionId}`, undefined, cookies, csrf);
            session = sr.body;
          } catch {}
        }
      }

      const routeLog = logs.find((l: any) => l.action === "route_decision" || l.action === "phase_route_selected");
      const synthLog = logs.find((l: any) => l.action === "final_synthesis_completed");
      const phaseLogs = logs.filter((l: any) => l.action === "phase_passed" || l.action === "phase_completed");
      const phaseStartLogs = logs.filter((l: any) => l.action === "phase_started");

      const finalOutput = session?.synthesizedOutput || output;
      const route = session?.routeDepthLabel || routeLog?.metadata?.profile || "unknown";
      const synthMode = synthLog?.metadata?.synthesisModeUsed || session?.synthesisModeUsed || "unknown";
      const synthQuality = synthLog?.metadata?.qualityPass ?? null;
      const synthAttempts = synthLog?.metadata?.synthesisAttemptCount || null;
      const synthFailReason = synthLog?.metadata?.synthesisFailureReason || null;

      const phaseDetails = phaseLogs.map((pl: any) => {
        const phaseId = pl.metadata?.phaseId || "?";
        const phaseOutput = pl.metadata?.output || pl.metadata?.phaseOutput || "";
        const isMusicQ = /music|song|artist|album/i.test(tp.prompt);
        const hasMusicLeak = !isMusicQ && /\b(song|artist|album|lyric|melody|instrumentation|beat structure|compositional|sonic architecture)\b/i.test(phaseOutput);
        const hasProtocol = /\b(phase\s*\d+|master\s*index|quarantined|thread\s*(closure|completion))\b/i.test(phaseOutput);
        return {
          phaseId,
          outputLen: phaseOutput.length,
          musicLeakage: hasMusicLeak,
          protocolLeak: hasProtocol,
          excerpt: phaseOutput.slice(0, 200),
        };
      });

      const entry = {
        promptId: tp.id, prompt: tp.prompt, sessionId, route,
        phaseCount: phaseLogs.length, phaseDetails,
        synthMode, synthQuality, synthAttempts, synthFailReason,
        finalOutput, finalOutputLen: finalOutput.length,
        ms, error: null,
        depthCalibration: routeLog?.metadata?.depthCalibration || null,
        routeRationale: routeLog?.metadata?.rationale || [],
      };
      existing.push(entry);

      console.log(`  Route: ${route}, Phases: ${phaseLogs.length}, Mode: ${synthMode}, Quality: ${synthQuality}, Len: ${finalOutput.length}, ${(ms/1000).toFixed(1)}s`);
      if (phaseDetails.some((p: any) => p.musicLeakage)) console.log(`  *** MUSIC LEAKAGE DETECTED ***`);
      if (phaseDetails.some((p: any) => p.protocolLeak)) console.log(`  *** PROTOCOL LANGUAGE LEAKAGE ***`);
      console.log(`  "${finalOutput.slice(0, 120)}..."`);
    } catch (err: any) {
      console.log(`  ERROR: ${err?.message}`);
      existing.push({ promptId: tp.id, prompt: tp.prompt, error: err?.message, ms: Date.now() - start });
    }
    console.log("");
  }

  fs.writeFileSync(existingPath, JSON.stringify(existing, null, 2));
  console.log(`Saved ${existing.length} results to ${existingPath}`);
}

run().catch(err => { console.error("FATAL:", err); process.exit(1); });
