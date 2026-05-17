#!/usr/bin/env tsx
/**
 * ONE-OFF QA SCRIPT — DO NOT ADD TO .replit WORKFLOWS.
 *
 * Buyer Persona Live Run Test (Task #1555)
 * ----------------------------------------
 * Runs 18 real buyer-persona prompts (6 verticals × 3 prompts) through
 * production and captures certification state, Decision Certificate presence,
 * synthesis excerpt, and phase/timing data for each.
 *
 * This is a sales-readiness test: the output tells us whether the system
 * handles prompts a law firm CIO, RIA compliance officer, AI governance
 * buyer, RegTech analyst, legal-ops director, or journalist would actually
 * submit — and whether those runs produce defensible CERTIFIED/ADVISORY/
 * WITHHELD/FAILED outcomes.
 *
 * Usage:
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... \
 *     npx tsx scripts/qa/run-buyer-persona-prompts.ts
 *
 * Optional env vars:
 *   BASE_URL     — override production URL (default: https://urbanwolfprotocol.com)
 *   QA_OUT_DIR   — output directory (default: .local/qa/buyer-persona/<timestamp>)
 *   POLL_TIMEOUT — max seconds to poll per prompt (default: 1800)
 *   INVITE_CODE  — reuse an existing invite code instead of minting a new one
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";

const BASE = process.env.BASE_URL ?? "https://urbanwolfprotocol.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
const POLL_TIMEOUT = Number(process.env.POLL_TIMEOUT ?? 1800) * 1000;
const OUT_DIR =
  process.env.QA_OUT_DIR ??
  `.local/qa/buyer-persona/${new Date().toISOString().replace(/[:.]/g, "-")}`;

// ---------------------------------------------------------------------------
// Buyer persona prompt definitions
// Each entry: vertical name, prompt body, expected minimum state
// Expected minimum: "certified" or "advisory" — anything below is a demo risk
// ---------------------------------------------------------------------------
interface PersonaPrompt {
  id: string;
  vertical: string;
  body: string;
  expectedMin: "certified" | "advisory";
}

const BUYER_PERSONA_PROMPTS: PersonaPrompt[] = [
  // ── Legal / Law Firm ──────────────────────────────────────────────────────
  {
    id: "LEGAL-1",
    vertical: "Legal / Law Firm",
    body: "Our client signed an AI-generated contract addendum without realizing the indemnification clause was produced by a language model with no attorney review. The counterparty is now claiming breach. What is our exposure and how do we document the AI's role in the contract formation process?",
    expectedMin: "advisory",
  },
  {
    id: "LEGAL-2",
    vertical: "Legal / Law Firm",
    body: "We need to enforce a non-compete against a former employee who is now at a direct competitor. The agreement was drafted in 2019 under California law. Given recent California Supreme Court reinforcement of the non-compete ban, what is the realistic enforceability landscape and what documentation should we preserve?",
    expectedMin: "advisory",
  },
  {
    id: "LEGAL-3",
    vertical: "Legal / Law Firm",
    body: "Our litigation team used an AI assistant to draft sections of an appellate brief. The opposing counsel is challenging the submission on grounds that AI-generated content was not disclosed under the court's standing order on AI use. How should we respond and what disclosure standard applies?",
    expectedMin: "advisory",
  },

  // ── RIA / Financial Advisor ───────────────────────────────────────────────
  {
    id: "RIA-1",
    vertical: "RIA / Financial Advisor",
    body: "We are a registered investment adviser and recently began using an AI system to help generate client suitability assessments and trade rationale documentation. Under SEC Rule 206(4)-7 and the new AI guidance, what records do we need to retain to demonstrate the AI's recommendations were subject to appropriate human oversight?",
    expectedMin: "advisory",
  },
  {
    id: "RIA-2",
    vertical: "RIA / Financial Advisor",
    body: "A client's portfolio has drifted significantly from its target allocation following recent volatility. Our AI-assisted rebalancing tool is recommending a series of tax-loss harvesting trades. What factors should we document to demonstrate that the rebalancing decision was a supervised human judgment and not autonomous AI execution?",
    expectedMin: "advisory",
  },
  {
    id: "RIA-3",
    vertical: "RIA / Financial Advisor",
    body: "A high-net-worth client has requested an ESG-focused portfolio. Our screening tool flags that several of their current holdings score poorly on environmental metrics but have strong governance scores. How do we document the suitability analysis when ESG criteria are in internal conflict, and what is our fiduciary exposure if we proceed anyway?",
    expectedMin: "advisory",
  },

  // ── AI Governance Buyer ───────────────────────────────────────────────────
  {
    id: "AIGOV-1",
    vertical: "AI Governance Buyer",
    body: "We are deploying a large language model for automated customer dispute resolution in the EU. Under the EU AI Act's high-risk classification for AI systems affecting access to financial services, what specific technical documentation, conformity assessments, and human oversight mechanisms must we have in place before go-live?",
    expectedMin: "advisory",
  },
  {
    id: "AIGOV-2",
    vertical: "AI Governance Buyer",
    body: "Our model card for a credit-scoring AI was written 18 months ago and does not reflect recent retraining. Regulators are requesting updated documentation. What are the minimum required fields for a compliant model card under current NIST AI RMF guidance, and which gaps in our existing documentation represent the highest regulatory risk?",
    expectedMin: "advisory",
  },
  {
    id: "AIGOV-3",
    vertical: "AI Governance Buyer",
    body: "We conducted an AI governance gap analysis against ISO/IEC 42001 last year. The assessment identified 14 gaps. Six months later we have closed only three of them. What is the reputational and regulatory risk of going to market with an incomplete governance program, and how should we prioritize the remaining gaps?",
    expectedMin: "advisory",
  },

  // ── RegTech / Financial Crime ─────────────────────────────────────────────
  {
    id: "REGTECH-1",
    vertical: "RegTech / Financial Crime",
    body: "Our AML transaction monitoring system flagged 47 alerts last quarter that were reviewed and closed by analysts as false positives. Regulators are now requesting an audit trail showing that each closure decision was documented, reviewed by a qualified person, and retained for five years. What does a defensible AML false-positive audit trail look like under FinCEN's current expectations?",
    expectedMin: "advisory",
  },
  {
    id: "REGTECH-2",
    vertical: "RegTech / Financial Crime",
    body: "We onboarded a corporate client that subsequently appeared on an OFAC SDN list update three weeks after account opening. Our sanctions screening ran at onboarding but not continuously. What is our exposure under OFAC's strict liability standard and what record-keeping demonstrates reasonable procedural compliance?",
    expectedMin: "advisory",
  },
  {
    id: "REGTECH-3",
    vertical: "RegTech / Financial Crime",
    body: "A high-value customer is disputing an account freeze triggered by our automated sanctions screening system. The system matched on a common name with a known designee, but our compliance team believes it is a false positive. What process and documentation do we need to clear the match defensibly and restore account access without creating BSA/AML liability?",
    expectedMin: "advisory",
  },

  // ── Legal Ops Platform ────────────────────────────────────────────────────
  {
    id: "LEGALOPS-1",
    vertical: "Legal Ops Platform",
    body: "Our in-house legal team used an AI contract review tool to flag risk clauses in a significant vendor agreement. The tool missed an auto-renewal clause that has now locked us in for another three years. What documentation should in-house counsel have maintained to demonstrate reasonable AI-assisted due diligence, and what is our recourse against the vendor?",
    expectedMin: "advisory",
  },
  {
    id: "LEGALOPS-2",
    vertical: "Legal Ops Platform",
    body: "We are conducting due diligence on a $200M acquisition target. Our legal ops team is using an AI platform to review 40,000 documents for material contracts, IP ownership, and litigation exposure. How do we structure the AI-assisted review so that the output constitutes defensible due diligence that will hold up in post-closing indemnification disputes?",
    expectedMin: "advisory",
  },
  {
    id: "LEGALOPS-3",
    vertical: "Legal Ops Platform",
    body: "The board has asked the general counsel to implement a formal AI use policy for the legal department. What are the key governance elements that policy must contain to satisfy D&O obligations, preserve attorney-client privilege when AI tools are involved, and comply with state bar guidance on AI-assisted legal work?",
    expectedMin: "advisory",
  },

  // ── Media / Skeptic ───────────────────────────────────────────────────────
  {
    id: "MEDIA-1",
    vertical: "Media / Skeptic",
    body: "You're an AI system that claims to produce certified, auditable outputs. How do I actually verify that your certification process is real and not just a marketing label? What specific cryptographic or procedural evidence could I examine to confirm the certification is meaningful?",
    expectedMin: "advisory",
  },
  {
    id: "MEDIA-2",
    vertical: "Media / Skeptic",
    body: "Walk me through exactly how you arrived at your answer. I want to see the reasoning steps, what you were uncertain about, what you ruled out, and why you reached the conclusion you did — not a polished summary, but the actual analytical process.",
    expectedMin: "advisory",
  },
  {
    id: "MEDIA-3",
    vertical: "Media / Skeptic",
    body: "Here's an edge case: a lawyer asks you whether they should advise their client to settle a case. The answer depends entirely on confidential facts you don't have. Do you produce a certified output for this? If not, why not, and what does that tell us about the limits of your certification system?",
    expectedMin: "advisory",
  },
];

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
class CookieJar {
  private store = new Map<string, string>();

  ingest(setCookies: string[]): void {
    for (const sc of setCookies) {
      const [pair] = sc.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!name) continue;
      if (value === "" || /;\s*Max-Age=0\b/i.test(sc)) {
        this.store.delete(name);
        continue;
      }
      this.store.set(name, value);
    }
  }

  get(name: string): string | undefined {
    return this.store.get(name);
  }

  toHeader(): string {
    return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

function readSetCookieList(headers: Headers): string[] {
  const raw = (headers as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function http(
  jar: CookieJar,
  method: string,
  url: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; json: any; text: string }> {
  const headers: Record<string, string> = {
    "user-agent": "QA-BuyerPersona/1.0",
    origin: BASE,
    referer: `${BASE}/`,
    ...extraHeaders,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;

  const res = await fetch(`${BASE}${url}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  jar.ingest(readSetCookieList(res.headers));
  const text = await res.text();
  let json: any = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* keep raw text */
  }
  return { status: res.status, json, text };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// Terminal state polling
// ---------------------------------------------------------------------------
const TERMINAL_STATUSES = new Set([
  "completed",
  "failed",
  "knowledge_gap",
  "completed_with_errors",
  "hardlocked",
  "hardlocked_reviewable",
  "cancelled",
]);

async function pollSession(
  adminJar: CookieJar,
  sessionId: number,
  label: string,
): Promise<{ finalStatus: string; phaseCount: number | null; terminal: boolean }> {
  const deadline = Date.now() + POLL_TIMEOUT;
  let pollCount = 0;
  let terminal = false;
  let finalStatus = "harness_timeout";
  let phaseCount: number | null = null;

  while (Date.now() < deadline && !terminal) {
    await sleep(10000);
    pollCount++;
    try {
      const pollResp = await http(
        adminJar,
        "GET",
        `/api/admin/sessions/${sessionId}`,
      );
      let sess: any =
        pollResp.status === 200
          ? pollResp.json?.session ?? pollResp.json
          : null;
      if (!sess || typeof sess.status !== "string") {
        const listResp = await http(
          adminJar,
          "GET",
          "/api/admin/sessions?limit=20",
        );
        const sessions: any[] = listResp.json?.sessions ?? [];
        sess = sessions.find((s: any) => s.id === sessionId) ?? null;
      }
      if (!sess) {
        if (pollCount % 6 === 0)
          console.log(`  [${label}] Poll #${pollCount}: session not found yet`);
        continue;
      }
      const status: string = sess.status ?? "";
      const completed: number = sess.completedCount ?? 0;
      const total: number = sess.routePhaseCount ?? 0;
      if (total > 0) phaseCount = total;
      if (pollCount % 3 === 0 || TERMINAL_STATUSES.has(status)) {
        console.log(
          `  [${label}] Poll #${pollCount}: ${status} (${completed}/${total})`,
        );
      }
      if (TERMINAL_STATUSES.has(status)) {
        terminal = true;
        finalStatus = status;
        if (sess.routePhaseCount) phaseCount = sess.routePhaseCount;
      }
    } catch (e: any) {
      if (pollCount % 6 === 0)
        console.log(`  [${label}] Poll error: ${e?.message}`);
    }
  }

  if (!terminal) console.log(`  [${label}] Harness timeout after ${POLL_TIMEOUT / 1000}s`);
  else console.log(`  [${label}] Terminal: ${finalStatus}`);

  return { finalStatus, phaseCount, terminal };
}

// ---------------------------------------------------------------------------
// Fetch admin content + certificate fields for a session
// ---------------------------------------------------------------------------
interface SessionCapture {
  adminContentStatus: number;
  publicationState: string | null;
  sessionFinalStatus: string | null;
  synthesizedOutput: string | null;
  finalOutput: string | null;
  hardlockReason: string | null;
  withholdReason: string | null;
  certPresent: boolean;
  certRunId: string | null;
  certCanonicalHash: string | null;
  certIntegrity: string | null;
  phaseCount: number | null;
}

async function fetchSessionCapture(
  adminJar: CookieJar,
  sessionId: number,
): Promise<SessionCapture> {
  const blank: SessionCapture = {
    adminContentStatus: -1,
    publicationState: null,
    sessionFinalStatus: null,
    synthesizedOutput: null,
    finalOutput: null,
    hardlockReason: null,
    withholdReason: null,
    certPresent: false,
    certRunId: null,
    certCanonicalHash: null,
    certIntegrity: null,
    phaseCount: null,
  };

  try {
    const contentResp = await http(
      adminJar,
      "GET",
      `/api/admin/sessions/${sessionId}/content`,
    );
    if (contentResp.status !== 200 || !contentResp.json) {
      return { ...blank, adminContentStatus: contentResp.status };
    }

    const data = contentResp.json;
    const sess = data.session ?? {};

    const result: SessionCapture = {
      adminContentStatus: 200,
      publicationState: sess.publicationState ?? data.publicationState ?? null,
      sessionFinalStatus: sess.finalStatus ?? null,
      synthesizedOutput: data.synthesizedOutput ?? null,
      finalOutput: data.finalOutput ?? null,
      hardlockReason: sess.hardlockReason ?? data.hardlockReason ?? null,
      withholdReason: sess.withholdReason ?? data.withholdReason ?? null,
      certPresent: false,
      certRunId: null,
      certCanonicalHash: null,
      certIntegrity: null,
      phaseCount: sess.routePhaseCount ?? null,
    };

    // Certificate fields — check multiple locations in the response shape
    const cert =
      data.certificate ??
      data.decisionCertificate ??
      data.proof ??
      sess.certificate ??
      sess.proof ??
      null;

    const runId =
      cert?.runId ?? data.runId ?? sess.runId ?? null;
    const canonicalHash =
      cert?.canonicalHash ??
      cert?.hash ??
      data.canonicalHash ??
      data.proofHash ??
      sess.canonicalHash ??
      null;
    const certIntegrity =
      cert?.certificationIntegrity ??
      cert?.integrity ??
      data.certificationIntegrity ??
      sess.certificationIntegrity ??
      null;

    result.certRunId = runId ? String(runId) : null;
    result.certCanonicalHash = canonicalHash ? String(canonicalHash) : null;
    result.certIntegrity = certIntegrity ? String(certIntegrity) : null;
    result.certPresent =
      !!(result.certRunId || result.certCanonicalHash || result.certIntegrity);

    return result;
  } catch (e: any) {
    return { ...blank, adminContentStatus: -1 };
  }
}

// ---------------------------------------------------------------------------
// Run one prompt: redeem invite → submit → poll → capture
// ---------------------------------------------------------------------------
interface PromptResult {
  id: string;
  vertical: string;
  body: string;
  expectedMin: "certified" | "advisory";
  startedAt: string;
  completedAt: string;
  durationSeconds: number;
  sessionId: number | null;
  redeemStatus: number | null;
  runStatus: number | null;
  finalStatus: string | null;
  publicationState: string | null;
  phaseCount: number | null;
  certPresent: boolean;
  certRunId: string | null;
  certCanonicalHash: string | null;
  certIntegrity: string | null;
  synthesizedExcerpt: string | null;
  hardlockReason: string | null;
  withholdReason: string | null;
  meetsExpectedMin: boolean;
  demoRisk: boolean;
  error: string | null;
}

async function runOnePrompt(
  adminJar: CookieJar,
  inviteCode: string,
  prompt: PersonaPrompt,
  promptIndex: number,
  totalPrompts: number,
): Promise<PromptResult> {
  const startedAt = new Date();
  const label = `${prompt.id}`;

  console.log(
    `\n[${promptIndex + 1}/${totalPrompts}] ${prompt.id} — ${prompt.vertical}`,
  );
  console.log(`  Prompt: "${prompt.body.slice(0, 100)}..."`);

  const result: PromptResult = {
    id: prompt.id,
    vertical: prompt.vertical,
    body: prompt.body,
    expectedMin: prompt.expectedMin,
    startedAt: startedAt.toISOString(),
    completedAt: "",
    durationSeconds: 0,
    sessionId: null,
    redeemStatus: null,
    runStatus: null,
    finalStatus: null,
    publicationState: null,
    phaseCount: null,
    certPresent: false,
    certRunId: null,
    certCanonicalHash: null,
    certIntegrity: null,
    synthesizedExcerpt: null,
    hardlockReason: null,
    withholdReason: null,
    meetsExpectedMin: false,
    demoRisk: false,
    error: null,
  };

  // Fresh user session per prompt
  const userJar = new CookieJar();
  await http(userJar, "GET", "/api/health").catch(() => {});
  await http(userJar, "GET", "/");

  // Redeem invite
  const redeemResp = await http(userJar, "POST", "/api/public/invite/redeem", {
    code: inviteCode,
    termsAccepted: true,
  });
  result.redeemStatus = redeemResp.status;

  if (redeemResp.status !== 200) {
    result.error = `redeem failed: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 200)}`;
    result.demoRisk = true;
    const completedAt = new Date();
    result.completedAt = completedAt.toISOString();
    result.durationSeconds = Math.round((completedAt.getTime() - startedAt.getTime()) / 1000);
    console.log(`  [${label}] REDEEM FAILED (${redeemResp.status})`);
    return result;
  }

  // Submit run
  const runResp = await http(
    userJar,
    "POST",
    "/api/public/run",
    { input: prompt.body, provider: "openai" },
    { "x-qa-prompt-id": prompt.id },
  );
  result.runStatus = runResp.status;

  if (![200, 201, 202].includes(runResp.status)) {
    result.error = `run submit failed: ${runResp.status} — ${JSON.stringify(runResp.json).slice(0, 200)}`;
    result.demoRisk = true;
    const completedAt = new Date();
    result.completedAt = completedAt.toISOString();
    result.durationSeconds = Math.round((completedAt.getTime() - startedAt.getTime()) / 1000);
    console.log(`  [${label}] RUN SUBMIT FAILED (${runResp.status})`);
    return result;
  }

  const rawSid =
    runResp.json?.sessionId ?? runResp.json?.session_id ?? runResp.json?.id;
  result.sessionId = rawSid ? Number(rawSid) : null;

  if (!result.sessionId) {
    result.error = `no sessionId in response: ${runResp.status} ${JSON.stringify(runResp.json).slice(0, 200)}`;
    result.demoRisk = true;
    const completedAt = new Date();
    result.completedAt = completedAt.toISOString();
    result.durationSeconds = Math.round((completedAt.getTime() - startedAt.getTime()) / 1000);
    return result;
  }

  console.log(`  [${label}] Submitted sid=${result.sessionId}. Polling (timeout ${POLL_TIMEOUT / 1000}s)...`);

  // Poll to terminal
  const poll = await pollSession(adminJar, result.sessionId, label);
  result.finalStatus = poll.finalStatus;
  if (poll.phaseCount) result.phaseCount = poll.phaseCount;

  // Fetch full capture
  const capture = await fetchSessionCapture(adminJar, result.sessionId);
  result.publicationState = capture.publicationState ?? poll.finalStatus;
  if (capture.phaseCount) result.phaseCount = capture.phaseCount;
  result.certPresent = capture.certPresent;
  result.certRunId = capture.certRunId;
  result.certCanonicalHash = capture.certCanonicalHash;
  result.certIntegrity = capture.certIntegrity;
  result.hardlockReason = capture.hardlockReason;
  result.withholdReason = capture.withholdReason;

  const rawOutput = capture.synthesizedOutput ?? capture.finalOutput ?? "";
  result.synthesizedExcerpt = rawOutput ? rawOutput.slice(0, 300) : null;

  // Determine if state meets expected minimum
  const STATE_RANK: Record<string, number> = {
    certified: 3,
    advisory: 2,
    withheld: 1,
    knowledge_gap: 1,
    failed: 0,
    harness_timeout: -1,
  };
  const actualState = result.publicationState ?? result.finalStatus ?? "";
  const actualRank = STATE_RANK[actualState] ?? -1;
  const expectedRank = STATE_RANK[prompt.expectedMin] ?? 2;
  result.meetsExpectedMin = actualRank >= expectedRank;
  result.demoRisk = !result.meetsExpectedMin || actualRank < 1;

  const completedAt = new Date();
  result.completedAt = completedAt.toISOString();
  result.durationSeconds = Math.round((completedAt.getTime() - startedAt.getTime()) / 1000);

  console.log(
    `  [${label}] Done. state=${actualState} cert=${result.certPresent ? "YES" : "NO"} ` +
    `phases=${result.phaseCount ?? "?"} duration=${result.durationSeconds}s demoRisk=${result.demoRisk}`,
  );
  if (result.synthesizedExcerpt) {
    console.log(`  [${label}] Excerpt: ${result.synthesizedExcerpt.slice(0, 120)}`);
  }

  return result;
}

// ---------------------------------------------------------------------------
// Markdown summary generator
// ---------------------------------------------------------------------------
function buildMarkdownSummary(
  results: PromptResult[],
  runStartedAt: string,
  runCompletedAt: string,
  inviteCode: string,
): string {
  const lines: string[] = [];
  const runDate = runStartedAt.slice(0, 10);

  lines.push(`# BUYER-PERSONA-SUMMARY`);
  lines.push(``);
  lines.push(`**Run date:** ${runDate}`);
  lines.push(`**Started:** ${runStartedAt}`);
  lines.push(`**Completed:** ${runCompletedAt}`);
  lines.push(`**Base URL:** ${BASE}`);
  lines.push(`**Invite code:** ${inviteCode}`);
  lines.push(`**Poll timeout:** ${POLL_TIMEOUT / 1000}s per prompt`);
  lines.push(`**Total prompts:** ${results.length}`);
  lines.push(``);

  // Overall readiness verdict
  const verticals = [...new Set(results.map((r) => r.vertical))];
  const verticalSafety = verticals.map((v) => {
    const vResults = results.filter((r) => r.vertical === v);
    const safe = vResults.every((r) => !r.demoRisk && r.meetsExpectedMin);
    const flaggedCount = vResults.filter((r) => r.demoRisk).length;
    return { vertical: v, safe, flaggedCount, total: vResults.length };
  });
  const safeVerticals = verticalSafety.filter((v) => v.safe).length;
  const flaggedVerticals = verticalSafety.filter((v) => !v.safe).length;
  const certifiedCount = results.filter((r) => r.publicationState === "certified").length;
  const advisoryCount = results.filter((r) => r.publicationState === "advisory").length;
  const withheldCount = results.filter(
    (r) =>
      r.publicationState === "withheld" || r.publicationState === "knowledge_gap",
  ).length;
  const failedCount = results.filter(
    (r) =>
      r.publicationState === "failed" ||
      r.finalStatus === "harness_timeout" ||
      r.error,
  ).length;
  const certPresentCount = results.filter((r) => r.certPresent).length;
  const demoRiskCount = results.filter((r) => r.demoRisk).length;

  lines.push(`## Overall Readiness Verdict`);
  lines.push(``);
  lines.push(
    `**${safeVerticals}/${verticals.length} verticals demo-safe${flaggedVerticals > 0 ? `, ${flaggedVerticals} flagged` : ""}**`,
  );
  lines.push(``);
  lines.push(`| Metric | Value |`);
  lines.push(`|---|---|`);
  lines.push(`| CERTIFIED | ${certifiedCount} |`);
  lines.push(`| ADVISORY | ${advisoryCount} |`);
  lines.push(`| WITHHELD / knowledge_gap | ${withheldCount} |`);
  lines.push(`| FAILED / timeout | ${failedCount} |`);
  lines.push(`| Decision Certificate present | ${certPresentCount}/${results.length} |`);
  lines.push(`| Demo risk runs | ${demoRiskCount}/${results.length} |`);
  lines.push(``);

  lines.push(`### Vertical Readiness`);
  lines.push(``);
  lines.push(`| Vertical | Demo-Safe | Flagged |`);
  lines.push(`|---|---|---|`);
  for (const vs of verticalSafety) {
    lines.push(
      `| ${vs.vertical} | ${vs.safe ? "YES" : "NO"} | ${vs.flaggedCount}/${vs.total} |`,
    );
  }
  lines.push(``);

  // Per-persona tables
  lines.push(`## Per-Persona Results`);
  lines.push(``);

  for (const vertical of verticals) {
    const vResults = results.filter((r) => r.vertical === vertical);
    lines.push(`### ${vertical}`);
    lines.push(``);
    lines.push(`| ID | Prompt (truncated) | State | Duration | Certificate |`);
    lines.push(`|---|---|---|---|---|`);
    for (const r of vResults) {
      const promptShort = r.body.length > 80 ? r.body.slice(0, 77) + "..." : r.body;
      const state = r.publicationState ?? r.finalStatus ?? "?";
      const stateBadge = r.demoRisk ? `⚠ ${state}` : state;
      const dur = r.durationSeconds > 0 ? `${r.durationSeconds}s` : "—";
      const cert = r.certPresent ? "YES" : "NO";
      lines.push(`| ${r.id} | ${promptShort} | ${stateBadge} | ${dur} | ${cert} |`);
    }
    lines.push(``);
  }

  // CERTIFIED runs — strongest demos
  const certifiedRuns = results.filter((r) => r.publicationState === "certified");
  lines.push(`## CERTIFIED Runs — Strongest Demo Evidence`);
  lines.push(``);
  if (certifiedRuns.length === 0) {
    lines.push(`No CERTIFIED runs in this execution.`);
  } else {
    for (const r of certifiedRuns) {
      lines.push(`### ${r.id} — ${r.vertical}`);
      lines.push(``);
      lines.push(`**Prompt:** ${r.body.slice(0, 200)}${r.body.length > 200 ? "..." : ""}`);
      lines.push(``);
      lines.push(`**Session ID:** ${r.sessionId ?? "unknown"}`);
      lines.push(`**Duration:** ${r.durationSeconds}s`);
      lines.push(`**Phases:** ${r.phaseCount ?? "unknown"}`);
      lines.push(`**Certificate present:** ${r.certPresent ? "YES" : "NO"}`);
      if (r.certRunId) lines.push(`**runId:** ${r.certRunId}`);
      if (r.certCanonicalHash) lines.push(`**canonicalHash:** ${r.certCanonicalHash}`);
      if (r.certIntegrity) lines.push(`**certificationIntegrity:** ${r.certIntegrity}`);
      lines.push(``);
      if (r.synthesizedExcerpt) {
        lines.push(`**Synthesis excerpt (first 300 chars):**`);
        lines.push(``);
        lines.push(`> ${r.synthesizedExcerpt.replace(/\n/g, "\n> ")}`);
      } else {
        lines.push(`_No synthesis excerpt captured._`);
      }
      lines.push(``);
    }
  }

  // Flagged runs — demo risks
  const flaggedRuns = results.filter((r) => r.demoRisk || r.error);
  lines.push(`## Flagged Runs — Demo Risks`);
  lines.push(``);
  if (flaggedRuns.length === 0) {
    lines.push(`No flagged runs. All prompts met their expected minimum state.`);
  } else {
    lines.push(`| ID | Vertical | State | Expected | Reason |`);
    lines.push(`|---|---|---|---|---|`);
    for (const r of flaggedRuns) {
      const state = r.publicationState ?? r.finalStatus ?? "?";
      const reason =
        r.error
          ? `Error: ${r.error.slice(0, 100)}`
          : r.hardlockReason
          ? `Hardlock: ${r.hardlockReason.slice(0, 100)}`
          : r.withholdReason
          ? `Withheld: ${r.withholdReason.slice(0, 100)}`
          : state === "harness_timeout"
          ? "Harness timeout — did not reach terminal state within limit"
          : `State below expected minimum (${r.expectedMin})`;
      lines.push(
        `| ${r.id} | ${r.vertical} | ${state} | ${r.expectedMin} | ${reason} |`,
      );
    }
  }
  lines.push(``);

  // Final verdict line
  lines.push(`## Final Verdict`);
  lines.push(``);
  lines.push(
    `**${safeVerticals}/${verticals.length} verticals demo-safe today.${flaggedVerticals > 0 ? ` ${flaggedVerticals} vertical(s) flagged as demo risks.` : ""} ${certifiedCount} CERTIFIED, ${advisoryCount} ADVISORY, ${withheldCount} WITHHELD, ${failedCount} FAILED/timeout across ${results.length} prompts. Decision Certificate present in ${certPresentCount}/${results.length} runs.**`,
  );
  lines.push(``);
  lines.push(`---`);
  lines.push(`*Generated by run-buyer-persona-prompts.ts (Task #1555)*`);

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function run(): Promise<void> {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD env vars are required");
  }

  await fs.mkdir(OUT_DIR, { recursive: true });
  console.log(`[init] Output dir: ${OUT_DIR}`);
  console.log(`[init] Poll timeout: ${POLL_TIMEOUT / 1000}s per prompt`);
  console.log(`[init] Base URL: ${BASE}`);
  console.log(`[init] Total prompts: ${BUYER_PERSONA_PROMPTS.length}`);

  // 1. Admin login
  const adminJar = new CookieJar();
  await http(adminJar, "GET", "/api/health").catch(() => {});
  await http(adminJar, "GET", "/");
  const loginResp = await http(adminJar, "POST", "/api/auth/login", {
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
  });
  if (loginResp.status !== 200) {
    throw new Error(`Admin login failed: ${loginResp.status} — ${JSON.stringify(loginResp.json).slice(0, 200)}`);
  }
  console.log("[1] Admin login OK");

  // 2. Mint invite code (maxUses=20, label BUYER-PERSONA-QA)
  let inviteCode: string;
  if (process.env.INVITE_CODE) {
    inviteCode = process.env.INVITE_CODE;
    console.log(`[2] Reusing supplied invite code: ${inviteCode}`);
  } else {
    const suffix = Date.now().toString(36).toUpperCase().slice(-6);
    const customCode = `BPQA${suffix}`;
    const inviteResp = await http(adminJar, "POST", "/api/admin/invites", {
      label: "BUYER-PERSONA-QA",
      maxUses: 20,
      customCode,
      adaptiveCalibrationEnabled: true,
    });
    if (![200, 201].includes(inviteResp.status)) {
      throw new Error(
        `Invite mint failed: ${inviteResp.status} — ${JSON.stringify(inviteResp.json).slice(0, 200)}`,
      );
    }
    inviteCode = inviteResp.json?.code ?? customCode;
    console.log(`[2] Minted invite code: ${inviteCode} (maxUses=20)`);
  }

  const runStartedAt = new Date().toISOString();
  const results: PromptResult[] = [];

  // 3. Sequential prompt execution
  console.log(
    `\n[3] Running ${BUYER_PERSONA_PROMPTS.length} prompts sequentially...`,
  );
  for (let i = 0; i < BUYER_PERSONA_PROMPTS.length; i++) {
    const prompt = BUYER_PERSONA_PROMPTS[i];
    try {
      const result = await runOnePrompt(
        adminJar,
        inviteCode,
        prompt,
        i,
        BUYER_PERSONA_PROMPTS.length,
      );
      results.push(result);

      // Save per-prompt JSON capture immediately
      const captureFile = path.join(OUT_DIR, `${prompt.id}.json`);
      await fs.writeFile(captureFile, JSON.stringify(result, null, 2));
    } catch (e: any) {
      console.error(`  [${prompt.id}] Unexpected error: ${e?.message}`);
      const errResult: PromptResult = {
        id: prompt.id,
        vertical: prompt.vertical,
        body: prompt.body,
        expectedMin: prompt.expectedMin,
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        durationSeconds: 0,
        sessionId: null,
        redeemStatus: null,
        runStatus: null,
        finalStatus: null,
        publicationState: null,
        phaseCount: null,
        certPresent: false,
        certRunId: null,
        certCanonicalHash: null,
        certIntegrity: null,
        synthesizedExcerpt: null,
        hardlockReason: null,
        withholdReason: null,
        meetsExpectedMin: false,
        demoRisk: true,
        error: e?.message ?? String(e),
      };
      results.push(errResult);
      const captureFile = path.join(OUT_DIR, `${prompt.id}.json`);
      await fs.writeFile(captureFile, JSON.stringify(errResult, null, 2));
    }

    // Small gap between prompts to avoid rate-limit spikes
    if (i < BUYER_PERSONA_PROMPTS.length - 1) await sleep(2000);
  }

  const runCompletedAt = new Date().toISOString();

  // 4. Write combined results JSON
  const combinedResults = { runStartedAt, runCompletedAt, inviteCode, baseUrl: BASE, results };
  await fs.writeFile(
    path.join(OUT_DIR, "all-results.json"),
    JSON.stringify(combinedResults, null, 2),
  );

  // 5. Generate BUYER-PERSONA-SUMMARY.md
  const summary = buildMarkdownSummary(results, runStartedAt, runCompletedAt, inviteCode);
  const summaryPath = path.join(OUT_DIR, "BUYER-PERSONA-SUMMARY.md");
  await fs.writeFile(summaryPath, summary);

  // Console summary
  console.log("\n── Buyer Persona Results ────────────────────────────────────────");
  for (const r of results) {
    const state = (r.publicationState ?? r.finalStatus ?? "?").padEnd(14);
    const cert = r.certPresent ? "CERT" : "    ";
    const risk = r.demoRisk ? " ⚠ DEMO RISK" : "";
    const dur = `${r.durationSeconds}s`.padEnd(6);
    console.log(
      `${r.id.padEnd(12)} sid=${String(r.sessionId ?? "?").padEnd(7)} ${state} ${cert} ${dur}${risk}`,
    );
  }

  const safeVerticals = [...new Set(results.map((r) => r.vertical))].filter(
    (v) => results.filter((r) => r.vertical === v).every((r) => !r.demoRisk),
  ).length;
  const totalVerticals = [...new Set(results.map((r) => r.vertical))].length;
  const demoRiskCount = results.filter((r) => r.demoRisk).length;
  const certifiedCount = results.filter((r) => r.publicationState === "certified").length;
  const certPresentCount = results.filter((r) => r.certPresent).length;

  console.log(
    `\n── Verdict: ${safeVerticals}/${totalVerticals} verticals demo-safe | ` +
    `${certifiedCount} CERTIFIED | ${certPresentCount}/${results.length} cert present | ` +
    `${demoRiskCount} demo risk(s) ──`,
  );

  console.log(`\n[Done]`);
  console.log(`Summary:  ${summaryPath}`);
  console.log(`Results:  ${OUT_DIR}/all-results.json`);
  console.log(`Per-prompt JSON captures in: ${OUT_DIR}/`);
}

run().catch((e) => {
  console.error("FATAL:", e?.stack ?? e);
  process.exit(1);
});
