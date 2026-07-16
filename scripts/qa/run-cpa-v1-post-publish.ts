#!/usr/bin/env tsx
/**
 * CPA-V1 post-publish validation harness.
 *
 * Prepared for use after a production publish; this script is not run by the
 * cutover task itself. Default mode performs read-only reachability checks.
 * Set RUN_CANARY=1 to submit one admin-lane canary session and verify the
 * public/admin read surfaces expose a coherent CPA terminal outcome.
 *
 * Usage:
 *   LIVE_BASE_URL=https://urbanwolfprotocol.com \
 *   QA_OUT_DIR=.local/qa/cpa-v1-post-publish-$(date -u +%Y%m%dT%H%M%SZ) \
 *     tsx scripts/qa/run-cpa-v1-post-publish.ts
 *
 * Optional canary:
 *   RUN_CANARY=1 ADMIN_EMAIL=... ADMIN_PASSWORD=... \
 *   CANARY_PROMPT="I have $120000 saved. Should I quit my job to freelance for one year?" \
 *     tsx scripts/qa/run-cpa-v1-post-publish.ts
 */
import { promises as fs } from "node:fs";
import * as fsSync from "node:fs";
import * as path from "node:path";

const BASE = (process.env.LIVE_BASE_URL ?? process.env.QA_BASE_URL ?? "https://urbanwolfprotocol.com").replace(/\/$/, "");
const OUT_DIR = process.env.QA_OUT_DIR ?? ".local/qa/cpa-v1-post-publish";
const RUN_CANARY = process.env.RUN_CANARY === "1";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const CANARY_PROMPT =
  process.env.CANARY_PROMPT ??
  "I have $120000 saved and want to quit my job to freelance for one year. My monthly fixed costs are $5500 and I can return to full-time work if needed. Should I do it?";
const POLL_INTERVAL_MS = Number(process.env.QA_POLL_INTERVAL_MS ?? 5000);
const HARD_TIMEOUT_MS = Number(process.env.QA_HARD_TIMEOUT_MS ?? 15 * 60 * 1000);

fsSync.mkdirSync(OUT_DIR, { recursive: true });

interface HttpResult<T = unknown> {
  status: number;
  json: T | string | null;
  text: string;
  headers: Record<string, string>;
}

interface CheckResult {
  name: string;
  pass: boolean;
  details: Record<string, unknown>;
}

class CookieJar {
  private readonly cookies = new Map<string, string>();

  ingest(setCookies: string[]): void {
    for (const sc of setCookies) {
      const [pair] = sc.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!name) continue;
      if (value === "" || /;\s*Max-Age=0\b/i.test(sc)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  get(name: string): string | undefined {
    return this.cookies.get(name);
  }

  toHeader(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

function readSetCookieList(headers: Headers): string[] {
  const maybeGetSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof maybeGetSetCookie === "function") {
    return maybeGetSetCookie.call(headers);
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function http<T = unknown>(
  jar: CookieJar,
  method: string,
  url: string,
  body?: unknown,
  timeoutMs = 30_000,
): Promise<HttpResult<T>> {
  const headers: Record<string, string> = {
    "user-agent": "QA-CPA-V1-PostPublish/1.0",
    "origin": BASE,
    "referer": `${BASE}/`,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers.cookie = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  const bypass = process.env.VALIDATION_BYPASS_TOKEN;
  if (bypass) headers["x-validation-bypass"] = bypass;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${url}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    jar.ingest(readSetCookieList(res.headers));
    const text = await res.text();
    let json: T | string | null = text;
    try {
      json = JSON.parse(text) as T;
    } catch {
      json = text;
    }
    const headerObj: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      headerObj[key] = value;
    });
    return { status: res.status, json, text, headers: headerObj };
  } finally {
    clearTimeout(timer);
  }
}

async function seedCsrf(jar: CookieJar): Promise<void> {
  await http(jar, "GET", "/api/health");
  if (!jar.get("resonance_csrf")) await http(jar, "GET", "/");
}

async function loginAdmin(): Promise<CookieJar> {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error("RUN_CANARY=1 requires ADMIN_EMAIL and ADMIN_PASSWORD");
  }
  const jar = new CookieJar();
  await seedCsrf(jar);
  const login = await http(jar, "POST", "/api/auth/login", {
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
  });
  if (login.status !== 200) {
    throw new Error(`admin login failed: ${login.status} ${login.text.slice(0, 500)}`);
  }
  return jar;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isTerminalStatus(body: unknown): boolean {
  if (!isObject(body)) return false;
  const status = String(body.status ?? "").toLowerCase();
  const deliveryState = String(body.deliveryState ?? "").toLowerCase();
  return (
    ["completed", "completed_with_errors", "failed", "knowledge_gap", "hardlocked", "hardlocked_reviewable"].includes(status) ||
    ["delivered", "delivered_certified", "delivered_advisory", "withheld", "failed"].includes(deliveryState) ||
    body.isDelivered === true ||
    typeof body.serverCompletedAt === "string"
  );
}

function extractSessionId(payload: unknown): number | null {
  if (!isObject(payload)) return null;
  const raw = payload.sessionId ?? payload.session_id ?? payload.id;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function extractPublicationState(payload: unknown): string | null {
  if (!isObject(payload)) return null;
  const direct = payload.publicationState ?? payload.publication_state;
  return typeof direct === "string" && direct.length > 0 ? direct : null;
}

function extractFinalAnswer(payload: unknown): string | null {
  if (!isObject(payload)) return null;
  const publicResponse = payload.publicResponse;
  if (isObject(publicResponse) && typeof publicResponse.answer === "string") {
    return publicResponse.answer;
  }
  if (typeof payload.finalAnswer === "string") return payload.finalAnswer;
  if (typeof payload.finalPublicAnswer === "string") return payload.finalPublicAnswer;
  return null;
}

function pushCheck(checks: CheckResult[], name: string, pass: boolean, details: Record<string, unknown>): void {
  checks.push({ name, pass, details });
  console.log(`${pass ? "PASS" : "FAIL"} ${name} ${JSON.stringify(details)}`);
}

async function runReachabilityChecks(checks: CheckResult[]): Promise<void> {
  const jar = new CookieJar();
  const root = await http(jar, "GET", "/");
  pushCheck(checks, "root_reachable", root.status >= 200 && root.status < 500, { status: root.status });

  const health = await http(jar, "GET", "/api/health");
  pushCheck(checks, "health_route_reachable", health.status >= 200 && health.status < 500, { status: health.status });
}

async function runCanary(checks: CheckResult[]): Promise<Record<string, unknown>> {
  const jar = await loginAdmin();
  const submit = await http(jar, "POST", "/api/public/run", { input: CANARY_PROMPT, provider: "openai" }, 45_000);
  const sessionId = extractSessionId(submit.json);
  pushCheck(checks, "canary_submitted", submit.status >= 200 && submit.status < 300 && sessionId !== null, {
    status: submit.status,
    sessionId,
  });
  if (sessionId === null) throw new Error(`canary submission returned no sessionId: ${submit.text.slice(0, 500)}`);

  const deadline = Date.now() + HARD_TIMEOUT_MS;
  let lastStatus: unknown = null;
  while (Date.now() < deadline) {
    const status = await http(jar, "GET", `/api/public/sessions/${sessionId}/auto-run-status`, undefined, 30_000);
    lastStatus = status.json;
    await fs.writeFile(
      path.join(OUT_DIR, `canary-${sessionId}-last-status.json`),
      JSON.stringify({ status: status.status, json: status.json }, null, 2),
    );
    if (isTerminalStatus(status.json)) break;
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  pushCheck(checks, "canary_reached_terminal", isTerminalStatus(lastStatus), { sessionId });

  const view = await http(jar, "GET", `/api/public/session/${sessionId}/view`, undefined, 45_000);
  const adminAdaptive = await http(jar, "GET", `/api/admin/sessions/${sessionId}/adaptive-intelligence`, undefined, 45_000);
  const adminContent = await http(jar, "GET", `/api/admin/sessions/${sessionId}/content`, undefined, 45_000);

  const publicationState = extractPublicationState(view.json);
  const answer = extractFinalAnswer(view.json);
  pushCheck(checks, "public_view_has_publication_state", publicationState !== null, {
    sessionId,
    status: view.status,
    publicationState,
  });
  pushCheck(checks, "public_view_no_empty_published_body", publicationState === "withheld" || publicationState === "failed" || (answer?.trim().length ?? 0) >= 50, {
    sessionId,
    publicationState,
    answerLength: answer?.length ?? 0,
  });

  if (isObject(adminAdaptive.json)) {
    const ai = adminAdaptive.json.adaptiveIntelligence ?? adminAdaptive.json;
    const aiObj = isObject(ai) ? ai : {};
    pushCheck(checks, "admin_ai_has_cpa_lock_or_decision", typeof aiObj.canonicalPublicationDecisionId === "string" || aiObj.terminalLockAuthority === "canonical_arbiter", {
      sessionId,
      hasDecisionId: typeof aiObj.canonicalPublicationDecisionId === "string",
      terminalLockAuthority: aiObj.terminalLockAuthority ?? null,
    });
  } else {
    pushCheck(checks, "admin_ai_has_cpa_lock_or_decision", false, { sessionId, status: adminAdaptive.status });
  }

  return {
    sessionId,
    submit: { status: submit.status, json: submit.json },
    lastStatus,
    publicView: { status: view.status, json: view.json },
    adminAdaptive: { status: adminAdaptive.status, json: adminAdaptive.json },
    adminContent: { status: adminContent.status, json: adminContent.json },
  };
}

async function main(): Promise<void> {
  const checks: CheckResult[] = [];
  await runReachabilityChecks(checks);

  let canary: Record<string, unknown> | null = null;
  if (RUN_CANARY) {
    canary = await runCanary(checks);
  } else {
    pushCheck(checks, "canary_skipped", true, { reason: "set RUN_CANARY=1 after publish to submit one live validation session" });
  }

  const report = {
    script: "scripts/qa/run-cpa-v1-post-publish.ts",
    base: BASE,
    runCanary: RUN_CANARY,
    completedAt: new Date().toISOString(),
    pass: checks.every((c) => c.pass),
    checks,
    canary,
  };
  await fs.writeFile(path.join(OUT_DIR, "cpa-v1-post-publish-report.json"), JSON.stringify(report, null, 2));
  if (!report.pass) process.exit(1);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(1);
});
