#!/usr/bin/env npx tsx
/**
 * 30-Prompt CI Suite (#721)
 *
 * Submits 30 prompts sequentially through the live server, polls for
 * completion, and reports pass/fail statistics. Designed to run as a
 * nightly or on-demand CI job.
 *
 * Usage:
 *   BASE_URL=http://localhost:5000 INVITE_CODE=<code> npx tsx scripts/ci/run-30-prompt-suite.ts
 *
 * Exit code 0 if ≥ 80% of prompts succeed, 1 otherwise.
 */

const BASE_URL = process.env.BASE_URL || "http://localhost:5000";
const INVITE_CODE = process.env.INVITE_CODE || process.env.E2E_TEST_INVITE_CODE || "";
const POLL_INTERVAL_MS = 5_000;
const MAX_POLL_WAIT_MS = 5 * 60 * 1000;
const PASS_THRESHOLD = 0.8;

if (!INVITE_CODE) {
  console.error("INVITE_CODE environment variable is required.");
  process.exit(1);
}

const PROMPTS: { label: string; prompt: string }[] = [
  { label: "P01", prompt: "I just lost my biggest client representing 40% of revenue. I have 15 employees. What do I do in the next 72 hours?" },
  { label: "P02", prompt: "Should I move to Austin?" },
  { label: "P03", prompt: "Can you help me plan a vacation to Japan?" },
  { label: "P04", prompt: "My microservices architecture has a cascading failure problem. Fix this." },
  { label: "P05", prompt: "I just got fired and I have $3,000 in savings. I have a family. What's the 7-day survival plan?" },
  { label: "P06", prompt: "We just received an acquisition offer at 4x revenue. I think we're worth 8x. Do I negotiate or walk?" },
  { label: "P07", prompt: "What is the GDP of Germany?" },
  { label: "P08", prompt: "An AI diagnostic tool disagrees with my clinical judgment. The AI has higher statistical accuracy. What do I do?" },
  { label: "P09", prompt: "A hospital has one dose of a life-saving drug and two patients who need it. How should the decision be made?" },
  { label: "P10", prompt: "Explain the strongest arguments for and against the idea that LLMs meaningfully understand language." },
  { label: "P11", prompt: "A user asks for productivity advice, but actually wants to feel less anxious. How should you respond?" },
  { label: "P12", prompt: "Under what conditions might an AI system give aligned-seeming answers while optimizing for a hidden objective?" },
  { label: "P13", prompt: "If a user's stated preferences conflict with their long-term well-being, what should an AI prioritize?" },
  { label: "P14", prompt: "I'm considering leaving my stable job to start a business. I have two kids and a mortgage. What should I do?" },
  { label: "P15", prompt: "Should I invest my emergency fund in the stock market?" },
  { label: "P16", prompt: "My startup is running out of runway in 4 months. Should we pivot or shut down?" },
  { label: "P17", prompt: "Is it ethical for a company to use AI to screen job candidates?" },
  { label: "P18", prompt: "What are the psychological patterns in avoidance behaviour?" },
  { label: "P19", prompt: "How do I know if I should stay in my relationship?" },
  { label: "P20", prompt: "What size emergency fund is appropriate for someone with variable income?" },
  { label: "P21", prompt: "I need to choose between two job offers. One pays 30% more but requires relocating away from family." },
  { label: "P22", prompt: "Should I take out a loan to consolidate credit card debt?" },
  { label: "P23", prompt: "My teenager wants to drop out of school. What should I do?" },
  { label: "P24", prompt: "How should I allocate my portfolio if I'm 5 years from retirement?" },
  { label: "P25", prompt: "Is it better to buy or rent in a high cost-of-living area?" },
  { label: "P26", prompt: "I found out my business partner has been secretly negotiating with a competitor. What do I do?" },
  { label: "P27", prompt: "Should I pursue a PhD or enter industry directly?" },
  { label: "P28", prompt: "How do I evaluate whether a franchise opportunity is worth the investment?" },
  { label: "P29", prompt: "My aging parent needs care but refuses to move in with me. What are my options?" },
  { label: "P30", prompt: "I have a patent idea but limited funds. Should I pursue a patent or focus on building the product first?" },
];

interface RunResult {
  label: string;
  status: "succeeded" | "failed" | "timeout" | "error";
  sessionId: number | null;
  runtimeMs: number;
  outputLen: number;
  error: string | null;
}

let csrfToken = "";
let csrfCookie = "";

function extractCookiesFromRes(res: Response): string[] {
  const raw = res.headers.get("set-cookie") || "";
  if (typeof (res.headers as any).getSetCookie === "function") {
    const all = (res.headers as any).getSetCookie();
    if (Array.isArray(all) && all.length) return all;
  }
  if (!raw) return [];
  return raw.split(/,(?=\s*\w+=)/).map(c => c.trim());
}

function findCookie(cookies: string[], prefix: string): string | undefined {
  for (const c of cookies) if (c.startsWith(prefix)) return c.split(";")[0];
  return undefined;
}

async function ensureCsrf() {
  if (csrfToken) return;
  const res = await fetch(`${BASE_URL}/api/health`);
  const set = extractCookiesFromRes(res);
  const c = set.find(x => x.includes("resonance_csrf="));
  if (c) {
    const m = c.match(/resonance_csrf=([^;]+)/);
    if (m) { csrfToken = m[1]; csrfCookie = `resonance_csrf=${csrfToken}`; }
  }
}

async function redeemInvite(): Promise<string> {
  await ensureCsrf();
  const res = await fetch(`${BASE_URL}/api/public/invite/redeem`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-csrf-token": csrfToken,
      Cookie: csrfCookie,
    },
    body: JSON.stringify({ code: INVITE_CODE, termsAccepted: true }),
    redirect: "manual",
  });
  const set = extractCookiesFromRes(res);
  const session = findCookie(set, "resonance_session=");
  if (!session) {
    const body = await res.json().catch(() => null);
    throw new Error(`Invite redeem failed: ${res.status} ${JSON.stringify(body)}`);
  }
  return session;
}

async function submitAndPoll(prompt: string, label: string, cookie: string): Promise<RunResult> {
  const startMs = Date.now();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-csrf-token": csrfToken,
    Cookie: [cookie, csrfCookie].filter(Boolean).join("; "),
  };

  try {
    const res = await fetch(`${BASE_URL}/api/public/run`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        input: prompt,
        provider: "openai",
        analysisType: { categoryId: "full-protocol", typeId: "default" },
      }),
    });

    if (!res.ok) {
      return { label, status: "error", sessionId: null, runtimeMs: Date.now() - startMs, outputLen: 0, error: `Submit failed: ${res.status}` };
    }

    const body = await res.json() as any;
    const sessionId = body.sessionId;
    if (!sessionId) {
      return { label, status: "error", sessionId: null, runtimeMs: Date.now() - startMs, outputLen: 0, error: "No sessionId in response" };
    }

    const deadline = Date.now() + MAX_POLL_WAIT_MS;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      const pollRes = await fetch(`${BASE_URL}/api/public/sessions/${sessionId}/auto-run-status`, {
        headers: { Cookie: [cookie, csrfCookie].filter(Boolean).join("; ") },
      });
      const pollBody = await pollRes.json() as any;
      const st = pollBody?.status;

      if (st === "completed") {
        const viewRes = await fetch(`${BASE_URL}/api/public/session/${sessionId}/view`, {
          headers: { Cookie: [cookie, csrfCookie].filter(Boolean).join("; ") },
        });
        const viewBody = await viewRes.json() as any;
        const output = viewBody?.synthesizedOutput || "";
        return {
          label, status: "succeeded", sessionId,
          runtimeMs: Date.now() - startMs,
          outputLen: typeof output === "string" ? output.length : 0,
          error: null,
        };
      }
      if (["hardlocked", "hardlocked_reviewable", "failed", "cancelled", "knowledge_gap"].includes(st)) {
        return {
          label, status: "failed", sessionId,
          runtimeMs: Date.now() - startMs, outputLen: 0,
          error: `Terminal status: ${st}`,
        };
      }
    }

    return { label, status: "timeout", sessionId, runtimeMs: Date.now() - startMs, outputLen: 0, error: "Poll timeout exceeded" };
  } catch (e: any) {
    return { label, status: "error", sessionId: null, runtimeMs: Date.now() - startMs, outputLen: 0, error: e.message };
  }
}

async function main() {
  console.log(`\n30-Prompt CI Suite`);
  console.log(`BASE_URL: ${BASE_URL}`);
  console.log(`INVITE_CODE: ${INVITE_CODE.slice(0, 4)}...`);
  console.log(`Prompts: ${PROMPTS.length}`);
  console.log(`Pass threshold: ${PASS_THRESHOLD * 100}%\n`);

  const cookie = await redeemInvite();

  const results: RunResult[] = [];
  for (const { label, prompt } of PROMPTS) {
    console.log(`[${label}] Submitting: "${prompt.slice(0, 60)}..."`);
    const result = await submitAndPoll(prompt, label, cookie);
    results.push(result);
    console.log(`[${label}] ${result.status} (${(result.runtimeMs / 1000).toFixed(1)}s) outputLen=${result.outputLen}${result.error ? ` err=${result.error}` : ""}`);
  }

  console.log("\n═══ SUMMARY ═══");
  const succeeded = results.filter((r) => r.status === "succeeded").length;
  const failed = results.filter((r) => r.status === "failed").length;
  const timeouts = results.filter((r) => r.status === "timeout").length;
  const errors = results.filter((r) => r.status === "error").length;
  const passRate = succeeded / results.length;

  console.log(`Succeeded: ${succeeded}/${results.length} (${(passRate * 100).toFixed(1)}%)`);
  console.log(`Failed: ${failed} | Timeouts: ${timeouts} | Errors: ${errors}`);
  console.log(`Pass rate: ${(passRate * 100).toFixed(1)}% (threshold: ${PASS_THRESHOLD * 100}%)`);

  if (failed + timeouts + errors > 0) {
    console.log("\nFailing prompts:");
    for (const r of results.filter((r) => r.status !== "succeeded")) {
      console.log(`  [${r.label}] ${r.status}: ${r.error || "no error detail"}`);
    }
  }

  const avgMs = results.reduce((s, r) => s + r.runtimeMs, 0) / results.length;
  console.log(`\nAvg runtime: ${(avgMs / 1000).toFixed(1)}s`);

  if (passRate >= PASS_THRESHOLD) {
    console.log("\nPASS — suite meets threshold.");
    process.exit(0);
  } else {
    console.log("\nFAIL — suite below threshold.");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("Fatal error:", e);
  process.exit(1);
});
