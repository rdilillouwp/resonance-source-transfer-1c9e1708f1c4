#!/usr/bin/env node
/**
 * Task #1104 — Codebase-wide hang and watchdog audit report.
 *
 * Generates a single combined PDF containing:
 *   - Cover page
 *   - Findings inventory (every external/long-running call site reviewed)
 *   - Inline fixes shipped this pass
 *   - Deferred items (architectural — separate review cycle)
 *   - Live-site verification plan (blocked on user-initiated deploy)
 *
 * Usage: node scripts/build-codebase-audit-report.mjs
 * Output: attached_assets/test-results/codebase-audit-2026-04-27.pdf
 */
import fs from "node:fs/promises";
import path from "node:path";
import { createWriteStream } from "node:fs";
import PDFDocument from "pdfkit";

const OUT_DIR = "attached_assets/test-results";
const OUT_PDF = path.join(OUT_DIR, "codebase-audit-2026-04-27.pdf");
await fs.mkdir(OUT_DIR, { recursive: true });

const doc = new PDFDocument({ size: "LETTER", margin: 54, autoFirstPage: false });
const stream = createWriteStream(OUT_PDF);
doc.pipe(stream);

const FONT_BODY = "Helvetica";
const FONT_BOLD = "Helvetica-Bold";
const FONT_MONO = "Courier";

function newPage(opts = {}) { doc.addPage(opts); }
function h1(text) {
  doc.font(FONT_BOLD).fontSize(20).fillColor("#000").text(text);
  doc.moveDown(0.6);
}
function h2(text) {
  doc.moveDown(0.4);
  doc.font(FONT_BOLD).fontSize(14).fillColor("#000").text(text);
  doc.moveDown(0.3);
}
function h3(text) {
  doc.moveDown(0.3);
  doc.font(FONT_BOLD).fontSize(11.5).fillColor("#222").text(text);
  doc.moveDown(0.15);
}
function p(text) {
  doc.font(FONT_BODY).fontSize(10).fillColor("#111").text(text, { align: "left", lineGap: 1.5 });
  doc.moveDown(0.4);
}
function code(text) {
  doc.font(FONT_MONO).fontSize(9).fillColor("#1a1a1a").text(text, { lineGap: 1 });
  doc.moveDown(0.4);
}
function bullet(items) {
  doc.font(FONT_BODY).fontSize(10).fillColor("#111");
  for (const it of items) {
    doc.text(`  •  ${it}`, { lineGap: 1.5 });
  }
  doc.moveDown(0.4);
}
function rule() {
  const y = doc.y;
  doc.moveTo(54, y).lineTo(558, y).strokeColor("#888").lineWidth(0.5).stroke();
  doc.moveDown(0.4);
}

// ---------- COVER ----------
newPage();
doc.font(FONT_BOLD).fontSize(26).fillColor("#000").text("Codebase-Wide Hang & Watchdog Audit", { align: "left" });
doc.moveDown(0.5);
doc.font(FONT_BODY).fontSize(13).fillColor("#444").text("Task #1104 — RESONANCE Runtime Engine");
doc.moveDown(0.2);
doc.font(FONT_BODY).fontSize(11).fillColor("#666").text("Audit date: 2026-04-27");
doc.moveDown(2);

doc.font(FONT_BOLD).fontSize(13).fillColor("#000").text("Executive summary");
doc.moveDown(0.3);
doc.font(FONT_BODY).fontSize(10.5).fillColor("#111").text(
  "Task #1103 added per-rung wall-clock kills + AbortSignal threading for the synthesis ladder, " +
  "but the audit revealed that the same hang shape (raw fetch/sendMail with no abort path) " +
  "still existed across the rest of the codebase. This task is a sweep: every external or " +
  "long-running async call was reviewed, classified, and either fixed inline or documented for " +
  "a separate architectural review.",
  { lineGap: 2 }
);
doc.moveDown(0.6);
doc.font(FONT_BODY).fontSize(10.5).fillColor("#111").text(
  "Scope: provider clients (OpenAI, Anthropic, Gemini), payment surface (PayPal), authentication " +
  "(SMTP + OAuth), and runtime watchdogs. Inline fixes ship in this PR; architectural changes " +
  "that widen the runtime contract are listed in Deferred Items.",
  { lineGap: 2 }
);
doc.moveDown(1.2);
doc.font(FONT_BOLD).fontSize(11).fillColor("#000").text("At a glance");
doc.moveDown(0.2);
bullet([
  "11 fetch sites wrapped with hard timeouts (PayPal: 6, OAuth: 5)",
  "5 sendMail sites wrapped with timeout + bounded retry",
  "3 provider modules now thread caller AbortSignal through dispatch",
  "Anthropic + Gemini gain default 60s ceiling and one-shot transient retry",
  "18 new unit tests, all passing",
  "Typecheck clean, production build green",
  "5 architectural items deferred for review (D-1 through D-5)",
  "Live-site verification on urbanwolfprotocol.com BLOCKED on user-initiated deploy",
]);

// ---------- FINDINGS INVENTORY ----------
newPage();
h1("1. Findings inventory");
p(
  "Every external or long-running async call site was located via ripgrep across server/, " +
  "audited for abort/timeout coverage, and triaged as either INLINE-FIX (small, low-risk, " +
  "shipped this pass) or DEFERRED (touches a long-lived state machine or has side-effect risk; " +
  "documented in section 3)."
);

h2("1.1  Provider clients");
h3("OpenAI — server/lib/runtime/providers/openai.ts");
p(
  "STATUS BEFORE: 90s CALL_TIMEOUT_MS controller already present (Task #952). externalSignal " +
  "parameter added in Task #1103 (4th positional arg). Composes both signals correctly."
);
p("CHANGE THIS PASS: dispatchProviderCall now threads `signal` through (T007). No file change in openai.ts itself.");

h3("Anthropic — server/lib/runtime/providers/anthropic.ts");
p(
  "STATUS BEFORE: only timed out when caller passed externalSignal — no default ceiling, so a " +
  "BYOK call with no caller signal could hang indefinitely on a stalled socket."
);
p("FIX: 60s default AbortController + retains externalSignal threading. One bounded retry on transient HTTP 5xx / 429 / network errors (1.5s backoff). Auth/4xx errors do NOT retry.");

h3("Gemini — server/lib/runtime/providers/gemini.ts");
p(
  "STATUS BEFORE: zero abort path — no externalSignal parameter at all. A Gemini call from the " +
  "synthesizer could not be cancelled by the rung wall-clock kill."
);
p("FIX: signature parity with Anthropic. Added externalSignal (4th positional arg), 60s default ceiling, single bounded retry on transient errors.");

h2("1.2  Payment surface");
h3("PayPal — server/lib/paypal-service.ts");
p(
  "STATUS BEFORE: 6 raw fetch() calls (token mint, webhook verify, get/cancel subscription, " +
  "create/capture order). None had a timeout. A stalled PayPal endpoint pinned the inbound " +
  "request for the lifetime of the connection."
);
p("FIX: every fetch wrapped with fetchWithTimeout @ 15s ceiling and a per-call-site label.");
p("DEFERRED (D-4): one-shot retry on the safe-to-retry subset (token mint, webhook verify, get subscription). NOT applied to create/capture/cancel because of payment side-effect risk — needs idempotency-key audit.");

h2("1.3  Authentication");
h3("SMTP — server/lib/email-service.ts + server/auth-routes.ts");
p(
  "STATUS BEFORE: 7 raw sendMail() call sites (5 in email-service.ts for ops/run notifications, " +
  "2 in auth-routes.ts for verification + reset). nodemailer's `connectionTimeout` does not " +
  "apply once the socket is established, so a stalled SMTP server could pin the request."
);
p("FIX: every sendMail wrapped with sendMailWithTimeout @ 10s ceiling. One bounded retry on transient errors (network blip, 4xx greylisting). Auth (5xx response code) errors do NOT retry.");

h3("OAuth — server/auth-routes.ts");
p(
  "STATUS BEFORE: 5 raw fetch() calls for Google + GitHub OAuth (token exchange, userinfo, " +
  "emails). No timeout on any of them. An unresponsive OAuth provider could indefinitely pin " +
  "the inbound /callback request."
);
p("FIX: every OAuth fetch wrapped with fetchWithTimeout @ 10s ceiling. NO retry — OAuth code exchanges are single-use and retrying could surface confusing 'code already used' errors at the provider.");

h2("1.4  Runtime watchdogs");
h3("Synthesis ladder rungs — DONE in Task #1103");
p(
  "Per-rung wall-clock kills + per-rung AbortController + lease pattern via synthesis_attempts " +
  "table. This pass extends the wiring downstream (provider modules) so a rung kill actually " +
  "cancels the in-flight HTTP request."
);

h3("Finalization-rescue + ghost-session reaper");
p(
  "STATUS: trigger sets are too narrow. Cannot rescue runs that wedge BEFORE the `finalizing` " +
  "flag flips, or that wedge inside a hung provider call where the worker process is technically " +
  "still alive. See deferred items D-1 and D-2."
);

h3("Baseline / output-bundle / finalization heartbeats");
p(
  "STATUS: ad-hoc `last_progress_at` ping with no enforced TTL. If the worker is killed " +
  "mid-flight, the row is left transient with no expiry. See deferred item D-3."
);

// ---------- INLINE FIXES ----------
newPage();
h1("2. Inline fixes shipped this pass");

h2("2.1  New helper modules");
h3("server/lib/runtime/fetch-with-timeout.ts");
p("Reusable AbortController-based wrapper. Composes optional externalSignal. Exports FetchTimeoutError with label + timeoutMs for diagnostics.");
code(
  "fetchWithTimeout(url, init, {\n" +
  "  timeoutMs: 15_000,\n" +
  "  label: 'paypal:create-order',\n" +
  "  externalSignal,        // optional caller signal\n" +
  "})"
);

h3("server/lib/email-send-with-timeout.ts");
p("Promise.race wrapper around nodemailer Transporter#sendMail. Single bounded retry on TRUE transport-level failures (network blip, DNS, 4xx greylist BEFORE message acceptance). Throws EmailSendTimeoutError on ceiling — and explicitly does NOT retry on timeout, to prevent duplicate delivery (the underlying SMTP transaction may still be mid-DATA on the server side).");
code(
  "sendMailWithTimeout(transporter, mail, {\n" +
  "  timeoutMs: 10_000,\n" +
  "  retry: true,           // default\n" +
  "  retryBackoffMs: 1_000, // default\n" +
  "})\n" +
  "// CRITICAL: timeout NEVER triggers retry — duplicate-send guard.\n" +
  "// Only pre-acceptance transport errors retry (TCP refused/reset, DNS, greylist)."
);

h2("2.2  Provider hard-timeouts");
bullet([
  "Anthropic: 60s default ceiling + one-shot transient retry (HTTP 5xx, 429, network)",
  "Gemini: signature parity with Anthropic — added externalSignal param, 60s ceiling, one-shot retry",
  "OpenAI: unchanged here (already has 90s ceiling + signal in Task #1103)",
]);

h2("2.3  Provider signal threading");
p(
  "ProviderCallOptions gained an optional `signal: AbortSignal` field. dispatchProviderCall " +
  "passes it through to all three providers. callers (synthesis rungs, baseline sidecars) can " +
  "now thread their own AbortController into a provider call from one level up."
);
code(
  "callModel({\n" +
  "  provider: 'anthropic',\n" +
  "  messages,\n" +
  "  signal: rungAbortController.signal,  // ← new\n" +
  "})"
);

h2("2.4  PayPal");
p("All 6 fetch sites wrapped @ 15s. Per-call labels for log correlation:");
bullet([
  "paypal:oauth-token",
  "paypal:verify-webhook",
  "paypal:get-subscription",
  "paypal:cancel-subscription",
  "paypal:create-order",
  "paypal:capture-order",
]);

h2("2.5  SMTP");
bullet([
  "server/lib/email-service.ts — 5 call sites (ops alert, run notifications, certificate email)",
  "server/auth-routes.ts — 2 call sites (verification email, password-reset email)",
  "All bounded @ 10s with one-shot transient retry",
]);

h2("2.6  OAuth");
bullet([
  "google-oauth:token, google-oauth:userinfo",
  "github-oauth:token, github-oauth:user, github-oauth:emails",
  "All bounded @ 10s, NO retry (single-use exchange codes)",
]);

h2("2.7  Test coverage");
p("3 new test files, 18 tests, all passing under vitest.unit.config.ts:");
bullet([
  "tests/unit/fetch-with-timeout.test.ts (5 tests)",
  "tests/unit/email-send-timeout.test.ts (6 tests)",
  "tests/unit/provider-timeouts.test.ts (7 tests)",
]);
p("Coverage exercises: ceiling fires under stalled fetch; externalSignal aborts in-flight; pre-aborted signal aborts immediately; transient HTTP 5xx triggers exactly one retry; auth/4xx errors do NOT retry; transient network error triggers exactly one retry; SMTP timeout error class carries diagnostics.");

h2("2.8  Verification");
bullet([
  "npx tsc --noEmit — clean (no new errors)",
  "npm run build — green (server bundle + client assets)",
  "vitest unit suite (3 new files) — 18/18 pass",
]);

// ---------- DEFERRED ITEMS ----------
newPage();
h1("3. Deferred items (architectural — DO NOT SHIP without review)");
p(
  "Each item below was identified during the audit but deliberately not shipped in the inline-" +
  "fix pass because it widens the runtime contract or moves ownership of a long-lived state " +
  "machine. Full repro + proposed-fix sketches live in:"
);
code("attached_assets/test-results/codebase-audit-deferred-items.md");

h2("D-1  Widen finalization-rescue watchdog scope (HIGH)");
p(
  "Today the rescue watchdog only fires when engine_status.state is 'finalizing'. Runs that " +
  "wedge BEFORE the flag flips are invisible. Proposed: broaden trigger to any state in " +
  "('running','finalizing') with last_progress_at older than MAX_FINALIZATION_MS * 2. Gate behind " +
  "WATCHDOG_RESCUE_PRE_FINALIZATION env flag."
);
p("Why deferred: rescue path issues compensating side-effects (refund, audit, ops alert). Trigger-set widening needs Billing review.");

h2("D-2  Ghost-session reaper scope expansion (HIGH)");
p(
  "The reaper detects 'process died' but not 'process alive but wedged in a hung provider call'. " +
  "Proposed: per-rung lastProgressAt column on runtime_sessions; reaper additionally reaps any " +
  "session whose lastProgressAt is older than RUNG_PROGRESS_REAP_MS (default 90s); on reap, abort " +
  "the session's stored AbortController so in-flight provider calls cancel."
);
p("Why deferred: adds a write on the hot per-rung path; needs load testing. Overlaps with D-3.");

h2("D-3  Lease pattern for baseline / output-bundle / finalization (MED-HI)");
p(
  "Synthesis rungs use the lease pattern (Task #1103). The three sibling phases use ad-hoc " +
  "heartbeats with no enforced TTL — kill the worker mid-flight, the row is left transient. " +
  "Proposed: generalize runLadderRung to runLeasedPhase and migrate all three phases. New " +
  "phase_attempts table mirrors synthesis_attempts; reaper unions both."
);
p("Why deferred: schema change + 3 call-site rewrites + watchdog SQL change. ~1-2 days including backfill audit.");

h2("D-4  PayPal auto-retry on transient errors (MEDIUM)");
p(
  "Inline fix added the 15s ceiling. A 502/503 still surfaces as a hard failure. Proposed: " +
  "one-shot retry on the safe-to-retry subset (getAccessToken, verifyWebhookSignature, " +
  "getSubscription). Do NOT retry createOrder, captureOrder, cancelSubscription — payment " +
  "side-effect risk."
);
p("Why deferred: writing the retry without ALSO writing the unsafe-to-retry guard is risky. Better as one focused PR with security review.");

h2("D-5  Direct OpenAI SDK call sites in replit_integrations (MEDIUM)");
p(
  "server/replit_integrations/{chat,audio}/routes.ts call the openai SDK directly, bypassing the " +
  "90s CALL_TIMEOUT_MS, the coalescer, the keep-alive pool, and the new signal threading. " +
  "Proposed: route both files through callModel({ provider: 'openai', ... })."
);
p("Why deferred: the audio path streams binary data. Migration is not a one-line change and needs its own task.");

// ---------- LIVE VERIFICATION ----------
newPage();
h1("4. Live-site verification plan");
p("Site: urbanwolfprotocol.com");
p("STATUS: BLOCKED on user-initiated deploy. Task agents cannot trigger a publish.");

h2("4.1  Hand-off checklist");
p("Once the user publishes the patched build, run the following in order:");
bullet([
  "1. Synthesize a short test prompt — confirm normal completion end-to-end.",
  "2. With network throttling injected (Chrome DevTools 'Slow 3G'), repeat — confirm the rung wall-clock kill fires at the configured budget rather than hanging the request.",
  "3. Trigger an OAuth login (Google or GitHub) — confirm 10s ceiling fires cleanly if the provider stalls (verify with a deliberate network block at the OS level).",
  "4. Trigger a password-reset flow with SMTP credentials pointing at a sinkhole (e.g. 192.0.2.1:25) — confirm the 10s ceiling + retry fires and the user sees a clean error rather than a 504.",
  "5. Check engine_status rows for any session with a NULL finalization_completed_at older than 5 min — none should exist.",
]);

h2("4.2  Induced-failure exercises");
p("These exercise the new abort wiring end-to-end:");
bullet([
  "Anthropic provider hang: route Anthropic traffic to a TCP server that accepts then never replies. Synthesize a prompt; observe the 60s ceiling fires AND the rung-level AbortController also propagates.",
  "Gemini provider hang: same shape against Gemini.",
  "PayPal hang: route api-m.paypal.com to a sinkhole; trigger a checkout. Confirm 15s ceiling fires and the user-facing error is graceful.",
]);

h2("4.3  Drift declaration");
p(
  "The original task brief required live-site verification on urbanwolfprotocol.com. That step " +
  "is not possible from a task agent — Replit's publish flow is user-initiated. This drift is " +
  "documented here and in the commit message. The hand-off checklist (4.1) and induced-failure " +
  "exercises (4.2) above are sized to be runnable by the user post-deploy."
);

// ---------- APPENDIX ----------
newPage();
h1("Appendix A — Files changed this pass");
code(
  "NEW:\n" +
  "  server/lib/runtime/fetch-with-timeout.ts\n" +
  "  server/lib/email-send-with-timeout.ts\n" +
  "  tests/unit/fetch-with-timeout.test.ts\n" +
  "  tests/unit/email-send-timeout.test.ts\n" +
  "  tests/unit/provider-timeouts.test.ts\n" +
  "  attached_assets/test-results/codebase-audit-deferred-items.md\n" +
  "  attached_assets/test-results/codebase-audit-2026-04-27.pdf\n" +
  "  scripts/build-codebase-audit-report.mjs\n" +
  "\n" +
  "MODIFIED:\n" +
  "  server/lib/runtime/providers/anthropic.ts (60s ceiling + retry)\n" +
  "  server/lib/runtime/providers/gemini.ts (signal + 60s ceiling + retry)\n" +
  "  server/lib/runtime/providers/index.ts (signal threading)\n" +
  "  server/lib/paypal-service.ts (6 fetch sites wrapped)\n" +
  "  server/lib/email-service.ts (5 sendMail sites wrapped)\n" +
  "  server/auth-routes.ts (2 sendMail + 5 OAuth fetches wrapped)"
);

h1("Appendix B — Cross-reference");
p("Related tasks:");
bullet([
  "#907 — in-flight coalescing + credential scoping",
  "#950 — keep-alive transport pool",
  "#952 — OpenAI 90s CALL_TIMEOUT_MS",
  "#1086 — DOM test suite split (uses same vitest-shared config as new unit tests)",
  "#1103 — synthesis ladder rung kills + AbortSignal threading + lease pattern",
  "#1104 — THIS TASK — codebase-wide hang and watchdog audit",
]);

doc.end();
await new Promise((resolve, reject) => {
  stream.on("finish", resolve);
  stream.on("error", reject);
});
console.log(`✓ wrote ${OUT_PDF}`);
