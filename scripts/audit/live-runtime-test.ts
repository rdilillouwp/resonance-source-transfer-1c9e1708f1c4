import * as http from "http";
import * as https from "https";
import * as fs from "fs";
import type { ConfidencePosture } from "../../shared/canonical-types";

const BASE_URL = process.env.REPL_SLUG ? `https://${process.env.REPLIT_DOMAINS?.split(",")[0]}` : "http://localhost:5000";
const ADMIN_EMAIL = process.env.AUDIT_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.AUDIT_ADMIN_PASSWORD;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error("AUDIT_ADMIN_EMAIL and AUDIT_ADMIN_PASSWORD environment variables are required");
  process.exit(1);
}

interface LiveTestResult {
  promptId: number;
  prompt: string;
  sessionId: number | null;
  route: string | null;
  routeRationale: string[];
  depthCalibration: any;
  phaseCount: number;
  phases: PhaseDetail[];
  synthesisMode: string | null;
  synthesisAttemptCount: number | null;
  synthesisFailureReason: string | null;
  finalOutput: string;
  finalOutputLength: number;
  qualityPass: boolean | null;
  totalDurationMs: number;
  error: string | null;
}

interface PhaseDetail {
  phaseId: string;
  outputLength: number;
  relevanceFlag: string;
  contaminationFlag: string;
  contaminationReasons: string[];
  extractedConclusion: string;
}

async function makeRequest(
  method: string,
  path: string,
  body?: any,
  cookies?: string,
  csrfToken?: string,
): Promise<{ statusCode: number; body: any; headers: any; rawBody: string }> {
  const url = new URL(path, BASE_URL);
  const isHttps = url.protocol === "https:";

  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Accept": "application/json",
    };
    if (cookies) headers["Cookie"] = cookies;
    if (csrfToken) headers["x-csrf-token"] = csrfToken;

    const options = {
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname + url.search,
      method,
      headers,
      timeout: 180_000,
    };

    const mod = isHttps ? https : http;
    let settled = false;
    const settle = (fn: () => void) => { if (!settled) { settled = true; fn(); } };
    // Hard wall-clock deadline. The socket-idle `timeout` option only fires
    // when the connection is idle; servers that trickle headers or hold the
    // response open can keep the socket "active" forever. This guarantees
    // the promise resolves or rejects within `timeout` ms no matter what.
    const deadline = setTimeout(() => {
      try { req.destroy(); } catch {}
      settle(() => reject(new Error(`Request deadline exceeded after ${options.timeout}ms`)));
    }, options.timeout);
    const req = mod.request(options, (res) => {
      let rawBody = "";
      res.on("data", (chunk: any) => rawBody += chunk);
      res.on("end", () => {
        clearTimeout(deadline);
        let parsed: any;
        try {
          parsed = JSON.parse(rawBody);
        } catch {
          parsed = rawBody;
        }
        settle(() => resolve({ statusCode: res.statusCode || 0, body: parsed, headers: res.headers, rawBody }));
      });
    });
    req.on("error", (err) => { clearTimeout(deadline); settle(() => reject(err)); });
    req.on("timeout", () => {
      clearTimeout(deadline);
      try { req.destroy(); } catch {}
      settle(() => reject(new Error("Request socket timeout")));
    });
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function pollForPublicResponse(
  sessionId: number | string,
  auth: { cookies: string; csrfToken: string },
  deadlineMs: number,
): Promise<{ ok: boolean; publicResponse: any; lastStatus: number; reason: string | null }> {
  const start = Date.now();
  let attempts = 0;
  let lastStatus = 0;
  let consecutiveTransientErrors = 0;
  while (Date.now() - start < deadlineMs) {
    attempts++;
    let resp: Awaited<ReturnType<typeof makeRequest>>;
    try {
      resp = await makeRequest(
        "GET",
        `/api/sessions/${sessionId}/public-response`,
        undefined,
        auth.cookies,
        auth.csrfToken,
      );
    } catch (err: any) {
      // Transient network/timeout errors during a long synthesis run shouldn't
      // abort the whole prompt — the dev server is frequently briefly unreachable
      // when other workflows compete for resources. Backoff and retry until the
      // deadline is exhausted, but bail out if we see too many in a row.
      consecutiveTransientErrors++;
      if (consecutiveTransientErrors >= 5) {
        return {
          ok: false,
          publicResponse: null,
          lastStatus,
          reason: `polling aborted after ${consecutiveTransientErrors} consecutive transient errors (last: ${err?.message || err})`,
        };
      }
      await new Promise((r) => setTimeout(r, Math.min(2000 + consecutiveTransientErrors * 1000, 8000)));
      continue;
    }
    consecutiveTransientErrors = 0;
    lastStatus = resp.statusCode;
    if (resp.statusCode === 200 && resp.body?.publicResponse) {
      const pr = resp.body.publicResponse as { answer?: string; confidencePosture?: ConfidencePosture };
      // The builder can return a shell publicResponse *before* the run
      // finishes synthesizing, so the wrapper alone isn't a terminal signal.
      // Require either a non-empty answer or a no-claim posture (the canonical
      // "we declined to publish an answer" state per shared/canonical-types.ts).
      const hasAnswer = typeof pr.answer === "string" && pr.answer.trim().length > 0;
      const isNoClaim = pr.confidencePosture === "not_enough_signal";
      if (hasAnswer || isNoClaim) {
        return { ok: true, publicResponse: pr, lastStatus, reason: null };
      }
      // Otherwise treat 200 as "still in flight" and keep polling.
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }
    // 503 = builder reports unavailable yet (run still in flight). Keep polling.
    // Anything else (404 owns-check, 500, etc) is terminal.
    if (resp.statusCode !== 503) {
      return {
        ok: false,
        publicResponse: null,
        lastStatus,
        reason: `polling stopped: HTTP ${resp.statusCode} ${typeof resp.body === "string" ? resp.body.slice(0, 120) : JSON.stringify(resp.body).slice(0, 120)}`,
      };
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return {
    ok: false,
    publicResponse: null,
    lastStatus,
    reason: `polling deadline exceeded after ${deadlineMs}ms (${attempts} attempts, last HTTP ${lastStatus})`,
  };
}

async function getAuthSession(): Promise<{ cookies: string; csrfToken: string }> {
  const csrfResp = await makeRequest("GET", "/api/auth/me");
  const setCookies = csrfResp.headers["set-cookie"] as string[] | undefined;
  let cookies = "";
  let csrfToken = "";

  if (setCookies) {
    for (const c of setCookies) {
      const match = c.match(/^([^=]+)=([^;]+)/);
      if (match) {
        if (match[1] === "resonance_csrf") csrfToken = match[2];
        cookies += (cookies ? "; " : "") + `${match[1]}=${match[2]}`;
      }
    }
  }

  const loginResp = await makeRequest("POST", "/api/auth/login", {
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
  }, cookies, csrfToken);

  if (loginResp.statusCode !== 200) {
    throw new Error(`Login failed: ${loginResp.statusCode} - ${JSON.stringify(loginResp.body)}`);
  }

  const loginCookies = loginResp.headers["set-cookie"] as string[] | undefined;
  if (loginCookies) {
    for (const c of loginCookies) {
      const match = c.match(/^([^=]+)=([^;]+)/);
      if (match) {
        if (match[1] === "resonance_csrf") csrfToken = match[2];
        cookies += (cookies ? "; " : "") + `${match[1]}=${match[2]}`;
      }
    }
  }

  return { cookies, csrfToken };
}

function assessPhaseContamination(output: string, prompt: string): { flag: string; reasons: string[] } {
  const reasons: string[] = [];
  const isMusicQuestion = /music|song|artist|album|melody|lyric|band|playlist|genre/i.test(prompt);

  if (!isMusicQuestion && /\b(song|artist|album|lyric|melody|instrumentation|beat structure|compositional|discography|vocal modality|sonic architecture|verse-chorus)\b/i.test(output)) {
    reasons.push("music/song scaffold leakage");
  }

  if (/\b(phase\s*\d+|master\s*index|quarantined|thread\s*(closure|completion)|the\s+protocol|analysis\s+process|modality\s+check|enforcement\s+(reference|section)|suppression\s+(log|section)|correction\s+log|session\s+closure)\b/i.test(output)) {
    reasons.push("meta/process language");
  }

  const genericPhrases = [
    /it is important to note/i, /there are many factors/i, /in today'?s world/i,
    /there is no one-size-fits-all/i, /every situation is different/i,
    /many experts (agree|believe|suggest)/i, /the key takeaway/i,
  ];
  if (genericPhrases.filter(p => p.test(output)).length >= 2) {
    reasons.push("generic filler");
  }

  if (/Direct Answer|Key Insights|Actionable Guidance|Tradeoffs and Risks|Edge Considerations/i.test(output)) {
    reasons.push("template residue");
  }

  if (/DELIVERABLES|PACKAGE:\s*Final|Analytical Journey|Thread Closure|Non[\s-]*Applicable\s*Modalities/i.test(output)) {
    reasons.push("raw phase content passthrough");
  }

  if (reasons.length === 0) return { flag: "clean", reasons: [] };
  if (reasons.length === 1 && reasons[0] === "generic filler") return { flag: "partially relevant", reasons };
  return { flag: "contaminated", reasons };
}

function extractConclusion(output: string): string {
  const conclusionMatch = output.match(/(?:strongest conclusion|primary finding|critical finding|dominant)[:\s]+(.+?)(?:\n|$)/i);
  if (conclusionMatch) return conclusionMatch[1].trim().slice(0, 150);

  const sentences = output.split(/[.!?]+/).filter(s => s.trim().length > 15);
  if (sentences.length > 0) return sentences[sentences.length - 1].trim().slice(0, 150);
  return output.slice(0, 150);
}

const TEST_PROMPTS = [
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

async function runSingleLiveTest(
  prompt: string,
  promptId: number,
  auth: { cookies: string; csrfToken: string },
): Promise<LiveTestResult> {
  const start = Date.now();

  try {
    const runResp = await makeRequest("POST", "/api/public/run", {
      input: prompt,
    }, auth.cookies, auth.csrfToken);

    if (runResp.statusCode !== 200) {
      return {
        promptId, prompt, sessionId: null, route: null, routeRationale: [],
        depthCalibration: null, phaseCount: 0, phases: [],
        synthesisMode: null, synthesisAttemptCount: null, synthesisFailureReason: null,
        finalOutput: "", finalOutputLength: 0, qualityPass: null,
        totalDurationMs: Date.now() - start,
        error: `HTTP ${runResp.statusCode}: ${JSON.stringify(runResp.body).slice(0, 200)}`,
      };
    }

    const sessionId = runResp.body.sessionId || runResp.body.session?.id;
    if (!sessionId) {
      return {
        promptId, prompt, sessionId: null, route: null, routeRationale: [],
        depthCalibration: null, phaseCount: 0, phases: [],
        synthesisMode: null, synthesisAttemptCount: null, synthesisFailureReason: null,
        finalOutput: runResp.body.output || runResp.body.result || "",
        finalOutputLength: (runResp.body.output || runResp.body.result || "").length,
        qualityPass: null, totalDurationMs: Date.now() - start,
        error: "No sessionId in response",
      };
    }

    // Poll the canonical public-response endpoint until the run reaches a
    // terminal state (the builder returns 503 while the run is in flight,
    // 200 once a publishable response is available). The plain
    // `/api/sessions/:id` URL the script previously hit doesn't exist as a
    // route, which is why every fast prompt produced Len: 0 — we were
    // reading a 404 body.
    const POLL_DEADLINE_MS = 180_000;
    const poll = await pollForPublicResponse(sessionId, auth, POLL_DEADLINE_MS);

    const logsResp = await makeRequest("GET", `/api/logs?sessionId=${sessionId}`, undefined, auth.cookies, auth.csrfToken);
    const logs = Array.isArray(logsResp.body) ? logsResp.body : [];

    const routeLog = logs.find((l: any) => l.action === "route_decision" || l.action === "phase_route_selected");
    const synthLog = logs.find((l: any) => l.action === "final_synthesis_completed");
    const phaseLogs = logs.filter((l: any) => l.action === "phase_passed" || l.action === "phase_completed");

    const session: any = poll.publicResponse || {};

    const phases: PhaseDetail[] = phaseLogs.map((pl: any) => {
      const output = pl.metadata?.output || pl.metadata?.phaseOutput || "";
      const contamination = assessPhaseContamination(output, prompt);
      return {
        phaseId: pl.metadata?.phaseId || "unknown",
        outputLength: output.length,
        relevanceFlag: contamination.flag === "clean" ? "relevant" : contamination.flag,
        contaminationFlag: contamination.flag,
        contaminationReasons: contamination.reasons,
        extractedConclusion: extractConclusion(output),
      };
    });

    const finalOutput: string =
      (poll.publicResponse?.answer as string | undefined)
      || runResp.body.output
      || "";

    return {
      promptId,
      prompt,
      sessionId,
      route: routeLog?.metadata?.profile || null,
      routeRationale: routeLog?.metadata?.rationale || [],
      depthCalibration: routeLog?.metadata?.depthCalibration || null,
      phaseCount: phases.length,
      phases,
      synthesisMode: synthLog?.metadata?.synthesisModeUsed || null,
      synthesisAttemptCount: synthLog?.metadata?.synthesisAttemptCount || null,
      synthesisFailureReason: synthLog?.metadata?.synthesisFailureReason || poll.reason,
      finalOutput,
      finalOutputLength: finalOutput.length,
      qualityPass: synthLog?.metadata?.qualityPass ?? null,
      totalDurationMs: Date.now() - start,
      error: poll.ok ? null : poll.reason,
    };
  } catch (err: any) {
    return {
      promptId, prompt, sessionId: null, route: null, routeRationale: [],
      depthCalibration: null, phaseCount: 0, phases: [],
      synthesisMode: null, synthesisAttemptCount: null, synthesisFailureReason: null,
      finalOutput: "", finalOutputLength: 0, qualityPass: null,
      totalDurationMs: Date.now() - start,
      error: err?.message || "unknown",
    };
  }
}

function generateLiveReport(results: LiveTestResult[]): string {
  const lines: string[] = [];
  lines.push("# Live Runtime Test — Instrumented Diagnostic Report");
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push(`Prompts tested: ${results.length}`);
  lines.push("");

  lines.push("## Run Matrix");
  lines.push("");
  lines.push("| # | Prompt | Route | Phases | Synth Mode | Quality | Len | Duration |");
  lines.push("|---|--------|-------|--------|------------|---------|-----|----------|");
  for (const r of results) {
    lines.push(`| ${r.promptId} | ${r.prompt.slice(0, 35)}... | ${r.route || "?"} | ${r.phaseCount} | ${r.synthesisMode || "?"} | ${r.qualityPass ?? "?"} | ${r.finalOutputLength} | ${(r.totalDurationMs / 1000).toFixed(1)}s |`);
  }
  lines.push("");

  lines.push("## Detailed Results");
  lines.push("");
  for (const r of results) {
    lines.push(`### Prompt ${r.promptId}: "${r.prompt}"`);
    lines.push("");
    lines.push("**Routing:**");
    lines.push(`- Route: ${r.route || "unknown"}`);
    lines.push(`- Rationale: ${(r.routeRationale || []).join("; ") || "N/A"}`);
    if (r.depthCalibration) {
      lines.push(`- Depth calibration: override=${r.depthCalibration.overrideToFullProtocol}, fires=${JSON.stringify(r.depthCalibration.firedReasons || [])}`);
    }
    lines.push("");

    if (r.phases.length > 0) {
      lines.push("**Phases:**");
      for (const p of r.phases) {
        lines.push(`- ${p.phaseId}: len=${p.outputLength}, relevance=${p.relevanceFlag}, contamination=${p.contaminationFlag}`);
        if (p.contaminationReasons.length > 0) lines.push(`  Reasons: ${p.contaminationReasons.join(", ")}`);
        lines.push(`  Conclusion: ${p.extractedConclusion}`);
      }
      lines.push("");
    }

    lines.push("**Synthesis:**");
    lines.push(`- Mode: ${r.synthesisMode || "N/A"}`);
    lines.push(`- Attempts: ${r.synthesisAttemptCount || "N/A"}`);
    lines.push(`- Quality: ${r.qualityPass ?? "N/A"}`);
    if (r.synthesisFailureReason) lines.push(`- Failure reason: ${r.synthesisFailureReason}`);
    lines.push("");

    lines.push("**Final Output:**");
    lines.push("```");
    lines.push(r.finalOutput || "(empty)");
    lines.push("```");
    lines.push(`Length: ${r.finalOutputLength} | Duration: ${(r.totalDurationMs / 1000).toFixed(1)}s`);
    if (r.error) lines.push(`**ERROR:** ${r.error}`);
    lines.push("");
  }

  lines.push("## Phase Contamination Summary");
  lines.push("");
  const contaminated = results.flatMap(r => r.phases.filter(p => p.contaminationFlag !== "clean").map(p => ({ promptId: r.promptId, prompt: r.prompt, ...p })));
  if (contaminated.length === 0) {
    lines.push("No phase contamination detected in any live run.");
  } else {
    lines.push(`${contaminated.length} contaminated phase outputs detected:`);
    for (const c of contaminated) {
      lines.push(`- Prompt ${c.promptId} / ${c.phaseId}: ${c.contaminationReasons.join(", ")}`);
    }
  }
  lines.push("");

  return lines.join("\n");
}

async function runAllLiveTests(): Promise<void> {
  // Optional --start/--end (1-based, inclusive) so a partial / interrupted
  // run can be resumed without re-issuing prompts that already succeeded.
  const argStart = parseInt(
    (process.argv.find((a) => a.startsWith("--start=")) || "").replace("--start=", ""),
    10,
  );
  const argEnd = parseInt(
    (process.argv.find((a) => a.startsWith("--end=")) || "").replace("--end=", ""),
    10,
  );
  const startId = Number.isFinite(argStart) && argStart > 0 ? argStart : 1;
  const endId = Number.isFinite(argEnd) && argEnd > 0 ? argEnd : TEST_PROMPTS.length;
  const selected = TEST_PROMPTS.filter((p) => p.id >= startId && p.id <= endId);

  console.log("=== LIVE RUNTIME INSTRUMENTED TEST ===");
  console.log(`Started: ${new Date().toISOString()}`);
  console.log(`Base URL: ${BASE_URL}`);
  console.log(`Prompts: ${selected.length} (range ${startId}..${endId} of ${TEST_PROMPTS.length})`);
  console.log("");

  console.log("Authenticating...");
  const auth = await getAuthSession();
  console.log("Authenticated.\n");

  const results: LiveTestResult[] = [];

  for (const tp of selected) {
    console.log(`[${tp.id}/${TEST_PROMPTS.length}] Running: "${tp.prompt}"`);
    const result = await runSingleLiveTest(tp.prompt, tp.id, auth);
    results.push(result);
    console.log(`  Route: ${result.route}, Phases: ${result.phaseCount}, Mode: ${result.synthesisMode}, Quality: ${result.qualityPass}, Len: ${result.finalOutputLength}, Time: ${(result.totalDurationMs / 1000).toFixed(1)}s`);
    if (result.error) console.log(`  ERROR: ${result.error}`);
    console.log(`  Output: "${result.finalOutput.slice(0, 150)}..."`);
    console.log("");
  }

  const report = generateLiveReport(results);
  const reportDir = process.env.LIVE_REPORT_DIR || "exports/live-run-2026-04-27";
  fs.mkdirSync(reportDir, { recursive: true });
  const reportPath = `${reportDir}/live-runtime-test-report.md`;
  fs.writeFileSync(reportPath, report);
  fs.writeFileSync(`${reportDir}/live-runtime-test-results.json`, JSON.stringify(results, null, 2));
  console.log(`\n=== LIVE REPORT WRITTEN TO: ${reportPath} ===`);
}

runAllLiveTests().catch(err => {
  console.error("LIVE TEST FATAL ERROR:", err);
  process.exit(1);
});
