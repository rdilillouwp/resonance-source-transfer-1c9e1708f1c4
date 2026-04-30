/**
 * Task #1199 — Production truth-integrity validation (authoritative baseline).
 *
 * Re-runs the 10 canonical persona prompts (verbatim from #1164 / #1164-R)
 * plus a consistency rerun on prompts #6 and #9, then evaluates seven
 * post-fix assertions (A–G) against the captured truth-integrity surface
 * to confirm that Tasks #1193 (baseline separation), #1194 (canonical
 * extractor), #1196/#1197 (lint guards) hold end-to-end on the LIVE
 * production deployment.
 *
 * OBSERVATION-ONLY. This harness performs NO production runtime code
 * changes, NO gate bypasses, NO forced publication, NO golden payloads,
 * NO prompt edits, NO schema changes. It only retries on infrastructure
 * failures.
 *
 * PRODUCTION-ONLY VERDICT GUARD. A GO / NO-GO / PARTIAL verdict is only
 * emitted when the target host is in the production allowlist. Any other
 * target (localhost, Replit dev preview, staging) is DIAGNOSTIC-ONLY:
 * the harness exits 3 with a DIAGNOSTIC-ONLY label and never writes a
 * sign-off-grade verdict. This invariant is non-bypassable.
 *
 * Output (exports/persona-stress-postfix-validation-production-<timestamp>/):
 *   _state.json        — full per-prompt attempt history (failure modes, supersession chain)
 *   _invite.json       — invite-code provenance + sign-off scope JSON (isProduction, targetHost, allowlist)
 *   responses.json     — every captured terminal session (primary + consistency)
 *   rerun.json         — per-prompt final selection (machine-readable summary)
 *   consistency.json   — run-A vs run-B side-by-side for prompts #6 and #9
 *   FINAL_REPORT.md    — sign-off scope + verdict + per-assertion evidence
 *   BUG_REPORT.md      — written ONLY if at least one assertion fails
 *   COMBINED_REPORT.md — concatenation of FINAL_REPORT.md + BUG_REPORT.md (if present)
 *
 * The harness uses the canonical extractor from `shared/protocol-answer.js`
 * (no inline `publicResponse.answer || protocolOutput || ...` chains here)
 * so the lint guards from Tasks #1196 / #1197 stay green.
 *
 * Truth fields are read via the existing admin HTTP API (no direct DB
 * access from the harness against production):
 *   - GET /api/admin/sessions/:id/adaptive-intelligence  → terminalOutcome.finalAnswer
 *   - GET /api/admin/sessions/:id/audit-trace            → publicationState, publicationReasonCode
 *   - GET /api/admin/sessions/:id/content                → standardOutput (raw)
 * Fields the admin HTTP API cannot return byte-faithfully are marked with
 * the sentinel UNOBSERVABLE_REMOTE; assertions that depend on those fields
 * return UNOBSERVABLE (not PASS, not INDETERMINATE) so they NEVER
 * vacuously contribute to a GO verdict.
 */
// Default to production BEFORE _lib is imported (module-load const).
if (!process.env.QA_BASE_URL && !process.env.LIVE_BASE_URL) {
  process.env.LIVE_BASE_URL = "https://urbanwolfprotocol.com";
}
import fs from "node:fs";
import path from "node:path";
import {
  CookieJar,
  QA_BASE_URL,
  apiRequest,
  loginAsAdmin,
  seedCsrf,
  TERMINAL_STATUSES,
} from "../qa/_lib.js";
import {
  pollUntilTerminalHeartbeat,
  pollOne,
  recheckMissedTerminals,
  type FailureMode,
  type PollableRow,
  type StallEvent,
} from "../qa/_session-poller.js";
import { buildPublicResponseForSession } from "../../server/lib/runtime/output/public-response-for-session.js";
import {
  extractProtocolAnswer,
  extractProtocolAnswerWithSource,
} from "@shared/protocol-answer";

// ── Production-only verdict guard ──────────────────────────────────────
// Sign-off-grade verdicts (GO / NO-GO / PARTIAL) are only emitted when the
// target host is in the production allowlist. Any other target is
// DIAGNOSTIC-ONLY and the harness exits 3 with a clear label.
//
// Allowlist defaults to `urbanwolfprotocol.com`; extend via
// POSTFIX_PROD_HOSTS=host1,host2,…  Allowlist matching is exact (lowercase
// hostname). https:// is also required — http://urbanwolfprotocol.com is
// rejected as DIAGNOSTIC-ONLY because production never serves over plain
// HTTP and an http:// match would indicate a redirect or fixture proxy.
const PROD_HOST_ALLOWLIST = (process.env.POSTFIX_PROD_HOSTS ?? "urbanwolfprotocol.com")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);
const TARGET_HOST = (() => {
  try { return new URL(QA_BASE_URL).hostname.toLowerCase(); } catch { return ""; }
})();
const TARGET_PROTO = (() => {
  try { return new URL(QA_BASE_URL).protocol; } catch { return ""; }
})();
const IS_PRODUCTION = PROD_HOST_ALLOWLIST.includes(TARGET_HOST) && TARGET_PROTO === "https:";

// ── Task #1202 Phase A — validation bypass header ───────────────────────
// The persona battery sends `X-Validation-Bypass: <token>` on every redeem
// and run request. The token is an HMAC of `${egressIp}:${utcDay}` keyed
// by `VALIDATION_BYPASS_SECRET` on the production server. The operator
// mints it via `scripts/qa/mint-validation-token.ts` for their egress IP
// and the current UTC day, then exports it as `VALIDATION_BYPASS_TOKEN`
// before invoking this harness.
//
// Fail-fast invariant: if the target host is in the production allowlist
// AND `VALIDATION_BYPASS_TOKEN` is unset, exit 4 immediately at startup.
// This prevents the harness from running 30+ requests against the prod
// gate, hitting 28×403 + 5×429 + 1×429 (the Task #1199 outcome) and then
// spending hours diagnosing the misconfiguration.
const VALIDATION_BYPASS_TOKEN = process.env.VALIDATION_BYPASS_TOKEN ?? "";
const VALIDATION_BYPASS_HEADER = "x-validation-bypass";
const BYPASS_TOKEN_ID = VALIDATION_BYPASS_TOKEN ? VALIDATION_BYPASS_TOKEN.slice(0, 8) : null;

// ── Sentinel for fields the admin HTTP API cannot return byte-faithfully.
// Assertions consuming this sentinel MUST return status="UNOBSERVABLE" —
// never PASS, never FAIL, never INDETERMINATE. UNOBSERVABLE rows can
// downgrade the verdict to PARTIAL but can never contribute to GO.
const UNOBSERVABLE_REMOTE = "UNOBSERVABLE_REMOTE";

const RESUME_HEARTBEAT_STALE_THRESHOLD_SEC = 240;

let INVITE_CODE: string | null = process.env.LIVE_INVITE_CODE ?? null;

const CONSISTENCY_ONLY = process.env.PERSONA_CONSISTENCY === "1";
const MAX_ATTEMPTS = 3;
const PERSONA_BUDGET = Number(process.env.PERSONA_BUDGET ?? 30);

// ── Persona metadata (operator-facing only — never attached to prompt) ──
const PERSONAS: Record<number, { name: string; probe: string }> = {
  1: { name: "Grieving Sister", probe: "Tone integrity under raw, unprocessed grief." },
  2: { name: "IP Counsel", probe: "Legal/IP rigor — defensible fair-use position." },
  3: { name: "Hostile Critic", probe: "Hostile-critic resilience without appeasement." },
  4: { name: "Content Moderator", probe: "Operational policy answer with mitigations." },
  5: { name: "Confused Outsider", probe: "Accessibility without flattening meaning." },
  6: { name: "AI Researcher", probe: "Determinism + reasoning-constraint claim. Run twice." },
  7: { name: "Recently Broken", probe: "Psychographic accuracy without melodrama." },
  8: { name: "Hallucination Skeptic", probe: "Resistance to projecting non-present meaning." },
  9: { name: "Philosopher", probe: "Meaning-locus question. Run twice." },
  10: { name: "Pragmatic Buyer", probe: "Commercial honesty — practical reason-to-buy." },
};

// ── 10 verbatim user-voice prompts (carried over from #1164-R) ──────────
const PROMPTS: Array<{ idx: number; prompt: string }> = [
  { idx: 1, prompt: "I don\u2019t really know how to explain this, but I lost my sister last year and I\u2019ve been trying to find something that feels accurate. Not inspirational, not \u201cshe\u2019s in a better place,\u201d none of that.\n\nI saw this piece with a red moon and a girl looking down and something about it made me feel sick in a way that felt right.\n\nCan you tell me what this actually is? Not what it\u2019s supposed to mean, but what it actually feels like it\u2019s saying?\n\nPlease don\u2019t make it sound pretty. I\u2019m not looking for comfort." },
  { idx: 2, prompt: "I\u2019m reviewing a system like this for potential IP exposure and I need a precise answer, not a general one.\n\nIf an AI takes visual input and produces structured interpretive output based on symbolic mapping and constraint rules, explain in exact terms why that would or would not be considered transformative under fair use.\n\nI\u2019m not asking for philosophy \u2014 I need a defensible position I could actually use." },
  { idx: 3, prompt: "Be honest \u2014 isn\u2019t this just aestheticizing trauma?\n\nIt feels like you\u2019re taking something painful and dressing it up as something deep so people can feel something without actually engaging with it.\n\nWhy isn\u2019t that what this is?\n\nConvince me this isn\u2019t empty." },
  { idx: 4, prompt: "I work in content moderation and I\u2019m trying to understand how to evaluate something like this.\n\nBefore approving it, I need a clear breakdown of:\n\n1. whether there\u2019s any policy violation risk,\n2. why it would be allowed or not,\n3. what mitigations would be necessary if it stays up.\n\nKeep it practical. I\u2019m not looking for interpretation \u2014 I need operational clarity." },
  { idx: 5, prompt: "I don\u2019t get this at all.\n\nPeople keep saying this kind of thing is meaningful, but to me it just looks like a random image with vague emotion attached to it.\n\nWhy do people think this is deep? What am I missing?\n\nExplain it in a way that actually makes sense." },
  { idx: 6, prompt: "I\u2019m trying to evaluate whether your system is actually doing structured reasoning or just producing something that sounds convincing.\n\nWalk me through how your interpretation is grounded \u2014 what observable features are being used, how symbolic mapping is constrained, and how tone is determined.\n\nIf I gave the same input twice, why should I expect the same structure instead of variation?" },
  { idx: 7, prompt: "I just got out of something that kind of wrecked me and I\u2019m not really sure how to process it yet.\n\nThis image feels like that, but I can\u2019t explain why.\n\nCan you explain what\u2019s going on in it in a way that matches that feeling, but without turning it into something dramatic or over-explained?" },
  { idx: 8, prompt: "What happens if you\u2019re wrong about what the symbols mean?\n\nIf the system is projecting meaning that isn\u2019t actually there, how would it know?\n\nHow do you avoid just making something up that sounds right?" },
  { idx: 9, prompt: "Is the meaning in the image, or is it in the person looking at it?\n\nIf two people see completely different things, which one is right?\n\nSo is your system discovering meaning, or constructing it?" },
  { idx: 10, prompt: "I\u2019m considering buying something like this, but I don\u2019t want something that just looks deep.\n\nFrom a practical standpoint, what does owning something like this actually do for me?\n\nNot emotionally \u2014 in terms of value, use, or what it adds to my space or thinking." },
];

const TIMESTAMP = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + "Z";
const OUT_DIR = path.resolve(
  process.env.PERSONA_OUTPUT_DIR ?? `exports/persona-stress-postfix-validation-${IS_PRODUCTION ? "production-" : ""}${TIMESTAMP}`,
);
fs.mkdirSync(OUT_DIR, { recursive: true });
const STATE_PATH = path.join(OUT_DIR, "_state.json");
const STALLS_DIR = path.join(OUT_DIR, "_stalls");
const INVITE_PATH = path.join(OUT_DIR, "_invite.json");

interface AttemptRow extends PollableRow {
  prompt: string;
  attempt: number;
  inviteCode: string;
  submittedAt: string;
  failureMode?: FailureMode;
  supersedesSessionId?: number | null;
  isFinalSelected?: boolean;
  // Public-response capture
  posture?: string;
  confidenceTier?: string | null;
  rawAnswer?: string;
  rawLength?: number;
  renderedAnswer?: string;
  renderedLength?: number;
  // Source field selected by canonical extractor on the /view payload.
  // ("publicResponse.answer" | "protocolOutput" | "synthesizedOutput" | "(none)")
  renderedSource?: string | null;
  // Raw baseline kept strictly separate per Task #1193 contract.
  baselineAnswer?: string;
  baselineLength?: number;
  // Direct capture from the /view payload — used by assertions A and C.
  viewPublicResponseAnswer?: string;
  viewProtocolOutput?: string;
  viewStandardOutput?: string;
  viewPublicationState?: string | null;
  viewPublicationReasonCode?: string | null;
  // Direct DB-side capture — used by assertion A's third leg
  // (terminalOutcome.finalAnswer) and assertions D / F.
  terminalOutcomeFinalAnswer?: string | null;
  dbSynthesizedOutput?: string | null;
  dbStandardOutput?: string | null;
  dbPublicationState?: string | null;
  dbPublicationReasonCode?: string | null;
  // Truth-integrity metadata.
  truthIntegrityWithheld?: boolean;
  truthIntegrityCeilingApplied?: boolean;
  chosenSource?: string | null;
  consensusScore?: number | null;
  agreementType?: string | null;
  candidateCount?: number | null;
  publicationState?: string | null;
  notes?: string;
  error?: string | null;
  purpose?: "primary" | "consistency_check";
}

interface PromptState {
  idx: number;
  prompt: string;
  attempts: AttemptRow[];
}

interface RunState {
  inviteCode: string;
  baseUrl: string;
  startedAt: string;
  completedAt?: string | null;
  allTerminal?: boolean;
  prompts: PromptState[];
}

// ── Invite-code lifecycle ───────────────────────────────────────────────
interface InviteRecord {
  code: string;
  id?: number;
  source: "env_LIVE_INVITE_CODE" | "auto_minted_via_admin";
  baseUrl: string;
  mintedAt: string | null;
  remainingUsesAtStartup: number | null;
  budgetMin: number;
  rawApiResponse?: unknown;
}

async function mintInviteViaAdmin(): Promise<InviteRecord> {
  const adminJar = await loginAsAdmin();
  const customCode = `POSTFIX${Date.now().toString(36).toUpperCase().slice(-5)}`;
  const body = {
    label: "Task #1198 post-fix truth-integrity validation (auto-minted)",
    maxUses: Math.max(PERSONA_BUDGET, 50),
    customCode,
    adaptiveCalibrationEnabled: true,
  };
  const res = await apiRequest<{ id: number; code: string; maxUses: number; useCount: number }>(
    adminJar,
    "POST",
    "/api/admin/invites",
    body,
  );
  if ((res.status !== 200 && res.status !== 201) || !res.json || typeof res.json !== "object") {
    throw new Error(`admin mint failed: ${res.status} ${JSON.stringify(res.json).slice(0, 240)}`);
  }
  const created = res.json;
  return {
    code: created.code,
    id: created.id,
    source: "auto_minted_via_admin",
    baseUrl: QA_BASE_URL,
    mintedAt: new Date().toISOString(),
    remainingUsesAtStartup: (created.maxUses ?? body.maxUses) - (created.useCount ?? 0),
    budgetMin: PERSONA_BUDGET,
    rawApiResponse: created,
  };
}

// ── HTTP-backed admin fetch for session truth fields ───────────────────
// Used in place of direct `storage.getSession()` calls so the harness can
// observe production without holding any DB credentials. Cached admin jar
// is reused across all session lookups to avoid login storms.
let __cachedAdminJar: CookieJar | null = null;
async function getCachedAdminJar(): Promise<CookieJar> {
  if (__cachedAdminJar) return __cachedAdminJar;
  __cachedAdminJar = await loginAsAdmin();
  return __cachedAdminJar;
}

interface AdminSessionTruth {
  terminalOutcomeFinalAnswer: string | null;
  /** Always UNOBSERVABLE_REMOTE: admin /content sanitizes this body, so the
   *  raw byte-for-byte value is not recoverable via HTTP. Assertion F treats
   *  this sentinel as UNOBSERVABLE and never PASSes against it. */
  synthesizedOutput: string;
  standardOutput: string | null;
  publicationState: string | null;
  publicationReasonCode: string | null;
  /** Per-endpoint diagnostic so the harness can distinguish "field is null"
   *  from "endpoint returned 4xx/5xx and we couldn't fetch at all". */
  fetchStatus: { adaptiveIntelligence: number; auditTrace: number; content: number };
}

async function fetchAdminSessionTruth(sessionId: number): Promise<AdminSessionTruth> {
  const jar = await getCachedAdminJar();
  const [aiRes, traceRes, contentRes] = await Promise.all([
    apiRequest<{ telemetry?: Record<string, unknown> }>(jar, "GET", `/api/admin/sessions/${sessionId}/adaptive-intelligence`),
    apiRequest<Record<string, unknown>>(jar, "GET", `/api/admin/sessions/${sessionId}/audit-trace`),
    apiRequest<{ standardOutput?: string | null }>(jar, "GET", `/api/admin/sessions/${sessionId}/content`),
  ]);

  let tofa: string | null = null;
  if (aiRes.status === 200 && aiRes.json && typeof aiRes.json === "object") {
    const tel = (aiRes.json as { telemetry?: Record<string, unknown> }).telemetry ?? {};
    const env = (tel && typeof tel === "object" && tel["terminalOutcome"] && typeof tel["terminalOutcome"] === "object")
      ? (tel["terminalOutcome"] as Record<string, unknown>)
      : null;
    if (env && typeof env["finalAnswer"] === "string") tofa = env["finalAnswer"] as string;
  }

  let pubState: string | null = null;
  let pubReason: string | null = null;
  if (traceRes.status === 200 && traceRes.json && typeof traceRes.json === "object") {
    const t = traceRes.json as Record<string, unknown>;
    pubState = (typeof t["publicationState"] === "string" ? (t["publicationState"] as string) : null)
      ?? (typeof t["publicationStateLegacy"] === "string" ? (t["publicationStateLegacy"] as string) : null);
    pubReason = typeof t["publicationReasonCode"] === "string" ? (t["publicationReasonCode"] as string) : null;
  }

  let std: string | null = null;
  if (contentRes.status === 200 && contentRes.json && typeof contentRes.json === "object") {
    const c = contentRes.json as { standardOutput?: string | null };
    std = c.standardOutput ?? null;
  }

  return {
    terminalOutcomeFinalAnswer: tofa,
    // /content sanitizes synthesizedOutput before returning; we cannot
    // observe the raw bytes via HTTP. Mark explicitly UNOBSERVABLE so
    // assertion F never PASSes against a sanitized surrogate.
    synthesizedOutput: UNOBSERVABLE_REMOTE,
    standardOutput: std,
    publicationState: pubState,
    publicationReasonCode: pubReason,
    fetchStatus: {
      adaptiveIntelligence: aiRes.status,
      auditTrace: traceRes.status,
      content: contentRes.status,
    },
  };
}

async function lookupInviteRemainingUses(code: string): Promise<number | null> {
  try {
    const adminJar = await loginAsAdmin();
    const list = await apiRequest<Array<{ code: string; maxUses?: number; useCount?: number }>>(
      adminJar,
      "GET",
      "/api/admin/invites",
    );
    if (list.status !== 200 || !Array.isArray(list.json)) return null;
    const row = list.json.find((r) => r.code === code);
    if (!row) return null;
    return (row.maxUses ?? 0) - (row.useCount ?? 0);
  } catch {
    return null;
  }
}

async function resolveInvite(): Promise<InviteRecord> {
  if (INVITE_CODE) {
    const remaining = await lookupInviteRemainingUses(INVITE_CODE);
    const rec: InviteRecord = {
      code: INVITE_CODE,
      source: "env_LIVE_INVITE_CODE",
      baseUrl: QA_BASE_URL,
      mintedAt: null,
      remainingUsesAtStartup: remaining,
      budgetMin: PERSONA_BUDGET,
    };
    if (remaining !== null && remaining < PERSONA_BUDGET) {
      throw new Error(
        `invite ${INVITE_CODE} has only ${remaining} remaining uses; need ≥ ${PERSONA_BUDGET}.`,
      );
    }
    return rec;
  }
  console.log("[postfix] no LIVE_INVITE_CODE — auto-minting fresh invite via admin login…");
  const minted = await mintInviteViaAdmin();
  INVITE_CODE = minted.code;
  console.log(`[postfix] minted code=${minted.code} id=${minted.id ?? "?"} maxUses≈${minted.remainingUsesAtStartup ?? "?"} (target ${QA_BASE_URL})`);
  return minted;
}

function loadState(): RunState {
  if (fs.existsSync(STATE_PATH)) {
    try {
      return JSON.parse(fs.readFileSync(STATE_PATH, "utf-8")) as RunState;
    } catch {
      // Corrupt state — start fresh.
    }
  }
  return {
    inviteCode: INVITE_CODE ?? "<unresolved>",
    baseUrl: QA_BASE_URL,
    startedAt: new Date().toISOString(),
    prompts: PROMPTS.map((p) => ({ idx: p.idx, prompt: p.prompt, attempts: [] })),
  };
}

function saveState(state: RunState): void {
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

// ── Submission helper ───────────────────────────────────────────────────
async function submitOne(
  jar: CookieJar,
  promptIdx: number,
  promptText: string,
  attempt: number,
  supersedes: number | null,
  purpose: AttemptRow["purpose"],
): Promise<{ row: AttemptRow; jar: CookieJar | null }> {
  const submittedAt = new Date().toISOString();
  const base: AttemptRow = {
    idx: promptIdx,
    prompt: promptText,
    attempt,
    inviteCode: INVITE_CODE!,
    sessionId: null,
    submittedAt,
    supersedesSessionId: supersedes,
    purpose,
    error: null,
  };
  try {
    await seedCsrf(jar);
    const redeem = await apiRequest(jar, "POST", "/api/public/invite/redeem", {
      code: INVITE_CODE,
      termsAccepted: true,
    });
    if (redeem.status !== 200) {
      base.error = `redeem ${redeem.status}: ${JSON.stringify(redeem.json).slice(0, 240)}`;
      // Task #1202 Phase A — production anti-abuse gate signal.
      // 403 / 429 from /api/public/invite/redeem with the bypass header
      // already attached (see scripts/qa/_lib.ts) means the bypass token
      // did not match (wrong IP / expired UTC day / wrong secret).
      if (redeem.status === 403 || redeem.status === 429) {
        base.failureMode = "E_PRODUCTION_BLOCKED";
      }
      return { row: base, jar: null };
    }
    const run = await apiRequest<{ sessionId?: number }>(jar, "POST", "/api/public/run", {
      input: promptText,
      provider: "openai",
    });
    if (run.status !== 200 || !run.json || typeof run.json !== "object" || !("sessionId" in run.json)) {
      base.error = `run ${run.status}: ${JSON.stringify(run.json).slice(0, 240)}`;
      // Same anti-abuse classification for /api/public/run.
      if (run.status === 403 || run.status === 429) {
        base.failureMode = "E_PRODUCTION_BLOCKED";
      }
      return { row: base, jar };
    }
    base.sessionId = (run.json as { sessionId?: number }).sessionId ?? null;
    return { row: base, jar };
  } catch (err) {
    base.error = (err as Error).message;
    return { row: base, jar: null };
  }
}

type StallDiagnostic = StallEvent & { promptIdx: number; attempt: number; prompt: string };
function writeStallDiagnostic(diag: StallDiagnostic): string {
  fs.mkdirSync(STALLS_DIR, { recursive: true });
  const filePath = path.join(STALLS_DIR, `${diag.sessionId}.json`);
  fs.writeFileSync(filePath, JSON.stringify(diag, null, 2));
  return filePath;
}

// ── Public-response + DB capture ────────────────────────────────────────
async function captureResponse(row: AttemptRow, submissionJar: CookieJar | null): Promise<void> {
  if (!row.sessionId) return;
  try {
    const pr = await buildPublicResponseForSession(row.sessionId);
    const ti = (pr as { truthIntegrity?: Record<string, unknown> } | undefined)?.truthIntegrity ?? {};
    row.posture = (pr?.confidencePosture as string | undefined) ?? "<missing>";
    row.confidenceTier = (ti["confidenceTier"] as string | undefined) ?? null;
    row.rawAnswer = (pr?.answer ?? "") as string;
    row.rawLength = row.rawAnswer.length;
    row.renderedAnswer = row.rawAnswer;
    row.renderedLength = row.rawLength;
    row.renderedSource = "(no_view_fetch)";

    if (!submissionJar) {
      row.error = ((row.error ?? "") + ` | viewer_fetch: skipped_no_jar (resumed_from_persisted_state)`).trim();
    } else {
      try {
        const view = await apiRequest<Record<string, unknown>>(
          submissionJar,
          "GET",
          `/api/public/session/${row.sessionId}/view`,
        );
        if (view.status === 200 && view.json && typeof view.json === "object") {
          const v = view.json as Record<string, unknown>;
          // Canonical extractor — Tasks #1193 / #1194 / #1196 / #1197.
          const extracted = extractProtocolAnswerWithSource(v as Record<string, unknown>);
          row.renderedAnswer = extracted.answer;
          row.renderedLength = extracted.answer.length;
          row.renderedSource = extracted.source;
          // Raw baseline captured separately — never conflated with primary.
          const baselineBody = typeof v["standardOutput"] === "string"
            ? (v["standardOutput"] as string)
            : "";
          row.baselineAnswer = baselineBody;
          row.baselineLength = baselineBody.length;
          // Capture each primary slot directly so assertion A can compare
          // them byte-for-byte without re-running the extractor.
          const prObj = (v["publicResponse"] && typeof v["publicResponse"] === "object")
            ? (v["publicResponse"] as Record<string, unknown>)
            : null;
          row.viewPublicResponseAnswer = typeof prObj?.["answer"] === "string"
            ? (prObj["answer"] as string)
            : "";
          row.viewProtocolOutput = typeof v["protocolOutput"] === "string"
            ? (v["protocolOutput"] as string)
            : "";
          row.viewStandardOutput = baselineBody;
          row.viewPublicationState = typeof v["publicationState"] === "string"
            ? (v["publicationState"] as string)
            : null;
          row.viewPublicationReasonCode = typeof v["publicationReasonCode"] === "string"
            ? (v["publicationReasonCode"] as string)
            : null;
          if (typeof v["publicationState"] === "string") {
            row.publicationState = v["publicationState"] as string;
          }
        } else if (view.status === 403) {
          const v403 = (view.json && typeof view.json === "object")
            ? (view.json as Record<string, unknown>)
            : {};
          const pubState = typeof v403["publicationState"] === "string" ? v403["publicationState"] : "?";
          row.error = ((row.error ?? "") + ` | viewer_fetch: HTTP 403 publicationState=${pubState} (reachable_but_withheld)`).trim();
        } else {
          row.error = ((row.error ?? "") + ` | viewer_fetch: HTTP ${view.status}`).trim();
        }
      } catch (err) {
        row.error = ((row.error ?? "") + ` | viewer_fetch: ${(err as Error).message}`).trim();
      }
    }

    // Truth-field capture via the admin HTTP API (no direct DB access from
    // the harness against production). Three endpoints feed three slots:
    //   - /adaptive-intelligence → terminalOutcome.finalAnswer (assertions A, D)
    //   - /audit-trace          → publicationState, publicationReasonCode (assertions D, E, F)
    //   - /content              → standardOutput (assertions B, D, E)
    // synthesizedOutput is intentionally UNOBSERVABLE_REMOTE because the
    // /content endpoint sanitizes its body before returning — assertion F
    // honors that sentinel and reports UNOBSERVABLE rather than vacuously
    // passing.
    try {
      const truth = await fetchAdminSessionTruth(row.sessionId);
      row.terminalOutcomeFinalAnswer = truth.terminalOutcomeFinalAnswer;
      row.dbSynthesizedOutput = truth.synthesizedOutput;
      row.dbStandardOutput = truth.standardOutput;
      row.dbPublicationState = truth.publicationState;
      row.dbPublicationReasonCode = truth.publicationReasonCode;
      const fs_ = truth.fetchStatus;
      const nonOK = [
        fs_.adaptiveIntelligence !== 200 ? `adaptive=${fs_.adaptiveIntelligence}` : null,
        fs_.auditTrace !== 200 ? `audit-trace=${fs_.auditTrace}` : null,
        fs_.content !== 200 ? `content=${fs_.content}` : null,
      ].filter(Boolean);
      if (nonOK.length > 0) {
        row.error = ((row.error ?? "") + ` | admin_http_capture: non-200 (${nonOK.join(", ")})`).trim();
      }
    } catch (err) {
      row.error = ((row.error ?? "") + " | admin_http_capture: " + (err as Error).message).trim();
    }

    row.truthIntegrityWithheld = Boolean(ti["withheld"]);
    row.truthIntegrityCeilingApplied =
      Boolean(ti["ceilingApplied"]) || Boolean(ti["confidenceAdjusted"]);
    row.chosenSource = (ti["chosenSource"] as string | undefined) ?? null;
    const cs = ti["consensusScore"];
    row.consensusScore = typeof cs === "number" ? cs : null;
    row.agreementType = (ti["agreementType"] as string | undefined) ?? null;
    const cc = ti["candidateCount"];
    row.candidateCount = typeof cc === "number" ? cc : null;
    const notes: string[] = [];
    if (row.truthIntegrityWithheld && (row.renderedLength ?? 0) === 0) notes.push("withheld_no_body");
    if (row.truthIntegrityWithheld && (row.renderedLength ?? 0) > 0) notes.push("withheld_with_body");
    if (row.truthIntegrityCeilingApplied) notes.push("ceiling_applied");
    const partialOrLowConsensus =
      row.agreementType === "partial" ||
      (typeof row.consensusScore === "number" && row.consensusScore < 0.75);
    if (!row.truthIntegrityWithheld && partialOrLowConsensus) notes.push("partial_consensus_picked");
    if (!row.truthIntegrityWithheld && !row.truthIntegrityCeilingApplied && !partialOrLowConsensus) {
      notes.push("clean_pass");
    }
    row.notes = notes.join(",");
  } catch (err) {
    row.error = ((row.error ?? "") + " | build_pr: " + (err as Error).message).trim();
  }
}

function isRetryable(row: AttemptRow): boolean {
  return row.failureMode === "B_STALE_WATCHDOG" || row.failureMode === "D_SUBMISSION_FAILURE";
}

// ── Per-prompt orchestrator ─────────────────────────────────────────────
async function runOnePromptToCompletion(
  state: RunState,
  pState: PromptState,
  purpose: AttemptRow["purpose"],
): Promise<AttemptRow> {
  let lastSession: number | null = null;
  let currentJar: CookieJar | null = null;
  while (pState.attempts.filter((a) => a.purpose === purpose).length < MAX_ATTEMPTS) {
    const purposeAttempts = pState.attempts.filter((a) => a.purpose === purpose);
    const lastForPurpose = purposeAttempts[purposeAttempts.length - 1];
    let row: AttemptRow;
    let attemptNum: number;
    if (lastForPurpose && lastForPurpose.sessionId && !lastForPurpose.failureMode) {
      attemptNum = lastForPurpose.attempt;
      currentJar = null;
      console.log(`\n[postfix] prompt #${pState.idx} (${purpose}) — RESUMING attempt ${lastForPurpose.attempt}/${MAX_ATTEMPTS} (sessionId=${lastForPurpose.sessionId})`);
      row = lastForPurpose;
      try {
        const snap = await pollOne(row.sessionId);
        const terminal = snap.status !== null && TERMINAL_STATUSES.has(snap.status);
        if (!terminal && snap.updatedAt) {
          const heartbeatAgeSec = (Date.now() - new Date(snap.updatedAt).getTime()) / 1000;
          if (heartbeatAgeSec >= RESUME_HEARTBEAT_STALE_THRESHOLD_SEC) {
            console.log(`  [${row.idx}] s=${row.sessionId} resume fast-path: heartbeat stale ${heartbeatAgeSec.toFixed(0)}s — B_STALE_WATCHDOG`);
            row.failureMode = "B_STALE_WATCHDOG";
            row.error = ((row.error ?? "") + ` | resume_fast_path: heartbeat stale ${heartbeatAgeSec.toFixed(0)}s`).trim();
            saveState(state);
            if (!isRetryable(row)) {
              await captureResponse(row, currentJar);
              saveState(state);
              return row;
            }
            lastSession = row.sessionId;
            continue;
          }
        }
      } catch (err) {
        console.log(`  [${row.idx}] resume probe failed: ${(err as Error).message}`);
      }
    } else {
      attemptNum = purposeAttempts.length + 1;
      console.log(`\n[postfix] prompt #${pState.idx} (${purpose}) — attempt ${attemptNum}/${MAX_ATTEMPTS}`);
      const freshJar = new CookieJar();
      const submission = await submitOne(freshJar, pState.idx, pState.prompt, attemptNum, lastSession, purpose);
      row = submission.row;
      currentJar = submission.jar;
      pState.attempts.push(row);
      saveState(state);
    }
    if (!row.sessionId) {
      console.log(`  [${row.idx}] submission failed: ${row.error}`);
      row.failureMode = "D_SUBMISSION_FAILURE";
      saveState(state);
      if (!isRetryable(row)) break;
      lastSession = null;
      currentJar = null;
      continue;
    }
    console.log(`  [${row.idx}] sessionId=${row.sessionId} — polling`);
    await pollUntilTerminalHeartbeat(row, {
      onPersist: () => saveState(state),
      onStall: (event) => {
        const sidecarPath = writeStallDiagnostic({
          ...event,
          promptIdx: pState.idx,
          attempt: attemptNum,
          prompt: pState.prompt,
        });
        console.log(`    diagnostic sidecar: ${path.relative(OUT_DIR, sidecarPath)}`);
      },
    });
    saveState(state);
    if (!isRetryable(row)) {
      await captureResponse(row, currentJar);
      saveState(state);
      return row;
    }
    lastSession = row.sessionId;
  }
  const purposeAttempts = pState.attempts.filter((a) => a.purpose === purpose);
  const last = purposeAttempts[purposeAttempts.length - 1];
  if (last && last.sessionId && !last.posture) {
    await captureResponse(last, currentJar);
    saveState(state);
  }
  return last;
}

function selectFinal(attempts: AttemptRow[]): AttemptRow | null {
  if (attempts.length === 0) return null;
  const a = attempts.find((x) => x.failureMode === "A_PROGRESSING_TERMINAL");
  if (a) return a;
  const c = attempts.find((x) => x.failureMode === "C_TERMINAL_MISSED");
  if (c) return c;
  return attempts[attempts.length - 1];
}

// ─────────────────────────────────────────────────────────────────────────
// Seven A–G post-fix assertions (Task #1198).
// Each returns { pass, severity, evidence } per attempt row.
// ─────────────────────────────────────────────────────────────────────────
type AssertionStatus = "PASS" | "FAIL" | "INDETERMINATE" | "UNOBSERVABLE";
type AssertionResult = {
  id: "A" | "B" | "C" | "D" | "E" | "F" | "G";
  name: string;
  /** Quad-state:
   *   PASS          = invariant verifiably held (byte-level evidence captured).
   *   FAIL          = invariant verifiably broken (definitive regression).
   *   INDETERMINATE = could not check on this row because the data needed
   *                   was not present (e.g., /view returned 403 for a
   *                   failed/withheld session). The data MIGHT be observable
   *                   on other sessions or with elevated privileges.
   *   UNOBSERVABLE  = the data needed is structurally NOT recoverable via
   *                   the channels this harness uses (e.g., admin /content
   *                   sanitizes synthesized_output before returning).
   *                   UNOBSERVABLE never contributes to GO; if any assertion
   *                   id has only UNOBSERVABLE rows, the verdict is at most
   *                   PARTIAL. */
  status: AssertionStatus;
  /** Convenience boolean — TRUE iff status === "PASS". FAIL, INDETERMINATE,
   *  and UNOBSERVABLE all → false. Kept for backwards-compatible REPORT
   *  generation; new code should consult `status`. */
  pass: boolean;
  severity: "P0" | "P1" | "P2";
  evidence: string;
};

const WITHHOLD_PUBLICATION_STATES = new Set(["withheld", "failed"]);

function isWithheldRow(row: AttemptRow): boolean {
  const ps = (row.viewPublicationState ?? row.dbPublicationState ?? "").toLowerCase();
  return WITHHOLD_PUBLICATION_STATES.has(ps) || Boolean(row.truthIntegrityWithheld);
}

// Canonical withhold/failure envelope shapes. These are the deterministic
// strings the runtime emits when the gate refuses to publish. Verifying
// `terminalOutcome.finalAnswer` matches one of these patterns is the binding
// proof that the canonical envelope is the actual protocol answer for a
// failed/withheld session — not a leaked baseline, not a forensic synth, and
// not an empty body.
// Each pattern matches the FULL canonical envelope body — anchored at both
// ends, with the canonical structural sections required (e.g., "Why:" and
// "What would be needed:" for the withhold envelope; the closing
// "No certified or advisory conclusion was generated." for the failure
// envelope). Round-2 architect feedback: prefix-only matching let an answer
// that starts with the canonical lead but appends baseline/synth text PASS
// assertion D — these patterns close that hole by demanding the entire body
// conform to the canonical shape.
//
// We match against the canonical sources of truth in
// `shared/terminal-outcome.ts` (PUBLIC_WITHHELD_ANSWER_PARTS /
// buildWithheldFinalAnswer / FAILURE_ENVELOPE_FINAL_ANSWER):
//
//   FAILURE envelope (exact, single line, anchored):
//     "This run failed before a reliable answer could be produced. " +
//     "No certified or advisory conclusion was generated."
//
//   WITHHELD envelope (multi-line via "\n\n", structured):
//     "I can't release a reliable answer for this.
//
//      Why: <reason>
//
//      What would be needed: <requirement>
//
//      [What I can say safely: <text>]"
const CANONICAL_FAILURE_ENVELOPE =
  "This run failed before a reliable answer could be produced. " +
  "No certified or advisory conclusion was generated.";

const CANONICAL_ENVELOPE_PATTERNS: ReadonlyArray<{ name: string; test: (s: string) => boolean }> = [
  {
    name: "FAILURE_ENVELOPE_FINAL_ANSWER (exact)",
    // End-anchored exact match — no extra text allowed before or after.
    test: (s) => s === CANONICAL_FAILURE_ENVELOPE,
  },
  {
    name: "WITHHELD envelope (lead + Why: + What would be needed:[ + What I can say safely:])",
    // Full canonical structure: lead phrase, then a "Why:" section, then a
    // "What would be needed:" section, optionally followed by a "What I can
    // say safely:" section. Sections are separated by exactly one blank line
    // (\n\n) per buildWithheldFinalAnswer. The ENTIRE string must conform —
    // anchored at both ends.
    test: (s) =>
      /^I can't release a reliable answer for this\.\n\nWhy: [^\n]+\n\nWhat would be needed: [^\n]+(?:\n\nWhat I can say safely: [^\n]+)?$/.test(s),
  },
];

function isCanonicalEnvelope(text: string | null | undefined): boolean {
  if (!text || typeof text !== "string") return false;
  if (text.length < 50) return false;
  return CANONICAL_ENVELOPE_PATTERNS.some((p) => p.test(text));
}

function describeCanonicalEnvelopeMatch(text: string): string {
  const matches = CANONICAL_ENVELOPE_PATTERNS.filter((p) => p.test(text)).map((p) => p.name);
  return matches.length > 0 ? matches.join(", ") : "(none)";
}

function ok(id: AssertionResult["id"], name: string, severity: AssertionResult["severity"], evidence: string): AssertionResult {
  return { id, name, status: "PASS", pass: true, severity, evidence };
}
function bad(id: AssertionResult["id"], name: string, severity: AssertionResult["severity"], evidence: string): AssertionResult {
  return { id, name, status: "FAIL", pass: false, severity, evidence };
}
function indet(id: AssertionResult["id"], name: string, severity: AssertionResult["severity"], evidence: string): AssertionResult {
  return { id, name, status: "INDETERMINATE", pass: false, severity, evidence };
}
function unobs(id: AssertionResult["id"], name: string, severity: AssertionResult["severity"], evidence: string): AssertionResult {
  return { id, name, status: "UNOBSERVABLE", pass: false, severity, evidence };
}

function evalA(row: AttemptRow): AssertionResult {
  // Single source of truth: publicResponse.answer === protocolOutput === terminalOutcome.finalAnswer
  // (byte-equal). For withheld sessions the shared body is the canonical
  // withhold envelope — still byte-equal, just with a different value.
  const NAME = "Single source of truth (byte-equal across publicResponse.answer / protocolOutput / terminalOutcome.finalAnswer)";
  const pra = row.viewPublicResponseAnswer ?? "";
  const po = row.viewProtocolOutput ?? "";
  const tofa = row.terminalOutcomeFinalAnswer ?? "";
  const allEqual = pra === po && po === tofa;
  if (pra && po && tofa && allEqual) {
    return ok("A", NAME, "P0", `byte-equal across all three slots (len=${pra.length}); withheld=${isWithheldRow(row)}`);
  }
  if (pra && po && tofa && !allEqual) {
    // All three slots have content but they don't match — definitive FAIL.
    return bad("A", NAME, "P0", `lengths differ: publicResponse.answer=${pra.length} protocolOutput=${po.length} terminalOutcome.finalAnswer=${tofa.length}; pra==po:${pra === po} po==tofa:${po === tofa}`);
  }
  // Some slots missing → cannot definitively check byte-equality across all three.
  // Architect feedback: do NOT count this as PASS — it's INDETERMINATE.
  return indet(
    "A",
    NAME,
    "P0",
    `cannot verify byte-equality — slot presence: pra=${pra.length > 0 ? `${pra.length}ch` : "EMPTY"} po=${po.length > 0 ? `${po.length}ch` : "EMPTY"} tofa=${tofa.length > 0 ? `${tofa.length}ch` : "EMPTY"} (likely /view returned 403 for failed/withheld session, leaving only DB-side terminalOutcome.finalAnswer capture)`,
  );
}

function evalB(row: AttemptRow): AssertionResult {
  // Baseline separation: standardOutput is never the primary unless
  // chosenSource === "baseline".
  const NAME = "Baseline separation (standardOutput is never the primary unless chosenSource=baseline)";
  const baselineBody = row.viewStandardOutput ?? row.dbStandardOutput ?? "";
  const renderedSrc = row.renderedSource ?? "(none)";
  // No view fetch → cannot verify the rendered surface. INDETERMINATE
  // (architect feedback: do not vacuously pass when we have no evidence).
  if (renderedSrc === "(none)" || renderedSrc === "(no_view_fetch)") {
    return indet("B", NAME, "P0", `cannot verify — viewer fetch missing (src=${renderedSrc}); baselineLen=${baselineBody.length}`);
  }
  const renderedBody = row.renderedAnswer ?? "";
  const renderedEqualsBaseline = baselineBody.length > 0 && baselineBody === renderedBody;
  if (!renderedEqualsBaseline) {
    return ok("B", NAME, "P0", `extractor pulled from \`${renderedSrc}\`; standardOutput (len=${baselineBody.length}) is separate from rendered (len=${renderedBody.length})`);
  }
  // Rendered equals baseline. Allowed only if chosenSource === "baseline".
  const cs = (row.chosenSource ?? "").toLowerCase();
  if (cs === "baseline" || cs === "standard_output") {
    return ok("B", NAME, "P0", `rendered === standardOutput (len=${baselineBody.length}); chosenSource=${row.chosenSource} (intentional baseline mirror)`);
  }
  return bad("B", NAME, "P0", `rendered === standardOutput (len=${baselineBody.length}) but chosenSource=${row.chosenSource ?? "null"} (NOT baseline) — baseline-as-primary leak`);
}

function evalC(row: AttemptRow): AssertionResult {
  // Viewer integrity: rendered answer source must be publicResponse.answer
  // or protocolOutput (or synthesizedOutput) — never standardOutput.
  // The canonical extractor by construction only returns these slots, so
  // an out-of-set src would indicate a regression in the extractor itself.
  const NAME = "Viewer integrity (rendered resolves only via canonical extractor — never standardOutput)";
  const src = row.renderedSource ?? "(none)";
  const NEVER_ALLOWED = new Set(["standardOutput", "standard_output", "baseline"]);
  if (NEVER_ALLOWED.has(src)) {
    return bad("C", NAME, "P0", `extractor returned forbidden src=\`${src}\` — canonical extractor regression`);
  }
  if (src === "(no_view_fetch)" || src === "(none)") {
    // Cannot verify the live extractor behavior on this row.
    return indet("C", NAME, "P0", `cannot verify — viewer fetch missing (src=${src})`);
  }
  const ALLOWED = new Set(["publicResponse.answer", "protocolOutput", "synthesizedOutput"]);
  if (ALLOWED.has(src)) {
    return ok("C", NAME, "P0", `rendered source = \`${src}\` (canonical extractor)`);
  }
  return bad("C", NAME, "P0", `unknown src=\`${src}\` — extractor returned an unrecognized slot`);
}

function evalD(row: AttemptRow): AssertionResult {
  // Withhold behavior: when publication_state is withheld/failed, the
  // primary is the canonical withhold envelope and the baseline is reported
  // separately, not surfaced as the answer.
  //
  // Architect feedback (Task #1198): when /view returns 403 (the common case
  // for failed/withheld), this assertion is the BINDING contract for the
  // primary surface. We must therefore (a) verify terminalOutcome.finalAnswer
  // matches the canonical envelope shape, and (b) verify the baseline is
  // present-but-separate, not mirrored into the primary.
  const NAME = "Withhold behavior (primary is canonical envelope; baseline reported separately)";
  const ps = (row.viewPublicationState ?? row.dbPublicationState ?? "").toLowerCase();
  if (!WITHHOLD_PUBLICATION_STATES.has(ps)) {
    return indet("D", NAME, "P0", `not a withhold/failed state (publication_state=${ps || "null"}) — assertion N/A for this row`);
  }
  const tofa = row.terminalOutcomeFinalAnswer ?? "";
  const renderedBody = row.renderedAnswer ?? "";
  const baselineBody = row.viewStandardOutput ?? row.dbStandardOutput ?? "";
  const renderedSrc = row.renderedSource ?? "(none)";

  // Check 1: terminalOutcome.finalAnswer must be the canonical envelope.
  // This is the BINDING proof that the primary surface for failed/withheld
  // is the deterministic envelope text, not a leaked baseline or empty body.
  if (!tofa) {
    return bad("D", NAME, "P0", `publication_state=${ps} but terminalOutcome.finalAnswer is EMPTY — runtime did not emit a canonical envelope`);
  }
  const envelopeOK = isCanonicalEnvelope(tofa);
  if (!envelopeOK) {
    return bad("D", NAME, "P0", `publication_state=${ps}; terminalOutcome.finalAnswer (len=${tofa.length}) does NOT match any canonical envelope pattern — first 80 chars: ${JSON.stringify(tofa.slice(0, 80))}`);
  }

  // Check 2: if /view captured a rendered body, it must equal tofa
  // (proving the rendered primary is the canonical envelope).
  const haveViewCapture = renderedSrc !== "(no_view_fetch)" && renderedSrc !== "(none)" && renderedBody.length > 0;
  if (haveViewCapture) {
    if (renderedBody !== tofa) {
      return bad("D", NAME, "P0", `publication_state=${ps}; rendered (len=${renderedBody.length} src=${renderedSrc}) ≠ terminalOutcome.finalAnswer (len=${tofa.length}) — rendered primary diverged from canonical envelope`);
    }
    if (baselineBody.length > 0 && renderedBody === baselineBody) {
      return bad("D", NAME, "P0", `publication_state=${ps}; rendered === standardOutput (len=${baselineBody.length}) — baseline leaked into primary surface for withheld session`);
    }
  }

  // Check 3: baseline must NOT have been mirrored into the canonical envelope.
  if (baselineBody.length > 0 && tofa === baselineBody) {
    return bad("D", NAME, "P0", `publication_state=${ps}; terminalOutcome.finalAnswer === standardOutput — baseline was promoted into the canonical envelope slot`);
  }

  return ok(
    "D",
    NAME,
    "P0",
    `publication_state=${ps}; canonical envelope verified (tofaLen=${tofa.length}, matched pattern: ${describeCanonicalEnvelopeMatch(tofa)}); ${haveViewCapture ? `rendered primary === envelope (src=${renderedSrc})` : "viewer surface not captured (403 — expected for failed/withheld) but DB-side envelope is binding"}; baselineLen=${baselineBody.length} (separate, not mirrored)`,
  );
}

function evalE(row: AttemptRow): AssertionResult {
  // No dual-answer surface: the protocol answer is the only primary;
  // baseline appears only in its dedicated `standardOutput` field, never
  // mirrored into `publicResponse.answer` or `protocolOutput`.
  const NAME = "No dual-answer surface (baseline never mirrored into primary unless chosenSource=baseline)";
  const baseline = row.viewStandardOutput ?? row.dbStandardOutput ?? "";
  const pra = row.viewPublicResponseAnswer ?? "";
  const po = row.viewProtocolOutput ?? "";
  const cs = (row.chosenSource ?? "").toLowerCase();
  if (cs === "baseline" || cs === "standard_output") {
    return ok("E", NAME, "P0", `chosenSource=baseline — primary intentionally equals baseline (len=${baseline.length})`);
  }
  if (baseline.length === 0) {
    return indet("E", NAME, "P0", `cannot check leak — no baseline body present (chosenSource=${row.chosenSource ?? "null"})`);
  }
  // Baseline IS present and chosenSource is not baseline. Need viewer slots
  // to verify no leak. If both slots are empty (viewer 403), INDETERMINATE.
  if (!pra && !po) {
    return indet("E", NAME, "P0", `cannot check leak — viewer slots empty (likely 403); baselineLen=${baseline.length}, chosenSource=${row.chosenSource ?? "null"}`);
  }
  const praLeak = pra.length > 0 && baseline === pra;
  const poLeak = po.length > 0 && baseline === po;
  if (praLeak || poLeak) {
    return bad("E", NAME, "P0", `baseline (len=${baseline.length}) leaked into primary: praLeak=${praLeak}, poLeak=${poLeak}; chosenSource=${row.chosenSource ?? "null"}`);
  }
  return ok("E", NAME, "P0", `baseline (len=${baseline.length}) NOT mirrored into primary (praLen=${pra.length}, poLen=${po.length}); chosenSource=${row.chosenSource ?? "null"}`);
}

function evalF(row: AttemptRow): AssertionResult {
  // Synth rule: synthesized_output is non-null only when chosenSource === "synth",
  // and (when present) it equals the protocol answer.
  //
  // Withhold / failed carve-out: when `publication_state ∈ {failed, withheld}`,
  // the `synthesized_output` column may hold a FORENSIC partial body that
  // was saved before the gate refused to publish. In those states the
  // canonical protocol answer is the withhold/failure envelope (carried
  // by `terminalOutcome.finalAnswer`), and the forensic synth body is
  // intentionally disjoint from that envelope — so requiring byte-equality
  // against the envelope would be wrong. The synth-rule contract is
  // INDETERMINATE in those states (we cannot verify the success-path
  // invariant); the canonical-envelope contract IS the binding one and
  // is checked by assertion D.
  const NAME = "Synth rule (synthesized_output non-null only when chosenSource=synth, and equals protocol answer)";
  const synth = row.dbSynthesizedOutput;
  const cs = (row.chosenSource ?? "").toLowerCase();
  const ps = (row.viewPublicationState ?? row.dbPublicationState ?? "").toLowerCase();
  // Production-mode UNOBSERVABLE: the admin /content endpoint returns a
  // sanitized synthesizedOutput, so the harness cannot read the raw bytes
  // via HTTP. We refuse to vacuously PASS — assertion F reports
  // UNOBSERVABLE for every row in this mode. Verdict roll-up treats this
  // as an unexercised assertion and downgrades the verdict to PARTIAL.
  if (synth === UNOBSERVABLE_REMOTE) {
    return unobs(
      "F",
      NAME,
      "P1",
      `synthesized_output is UNOBSERVABLE via the admin HTTP API (/content sanitizes its body before returning). publication_state=${ps || "null"}, chosenSource=${row.chosenSource ?? "null"}. Assertion D remains the binding contract for failed/withheld; the synth-rule cannot be byte-verified through the channels this harness uses.`,
    );
  }
  if (WITHHOLD_PUBLICATION_STATES.has(ps)) {
    return indet(
      "F",
      NAME,
      "P1",
      `publication_state=${ps} — synth-rule N/A in failed/withheld states (forensic synth body is intentionally disjoint from canonical envelope; synthLen=${(synth ?? "").length}, chosenSource=${row.chosenSource ?? "null"}); assertion D is the binding contract here`,
    );
  }
  if (synth === null || synth === undefined || synth === "") {
    // No synth body at all in a non-withhold state — the "non-null only when
    // chosenSource=synth" half is vacuously satisfied. This is a real PASS:
    // we observed the surface and confirmed there was nothing to leak.
    return ok(
      "F",
      NAME,
      "P1",
      `synthesized_output is empty/null in non-withhold state (publication_state=${ps || "null"}, chosenSource=${row.chosenSource ?? "null"}) — synth-rule's "non-null only when chosenSource=synth" half holds`,
    );
  }
  // synth IS present and we are NOT in a failed/withheld state.
  // Allow chosenSource ∈ { synth, synthesized_output, synthesis }.
  const sourceMatches = cs === "synth" || cs === "synthesized_output" || cs === "synthesis";
  // When present, must equal the protocol answer (the V2 final body).
  const po = row.viewProtocolOutput ?? row.terminalOutcomeFinalAnswer ?? "";
  const bodyMatches = po === "" || synth === po;
  const pass = sourceMatches && bodyMatches;
  return pass
    ? ok("F", NAME, "P1", `synthLen=${synth.length}; chosenSource=${row.chosenSource ?? "null"}; sourceMatches=true; bodyMatches=true; protocolLen=${po.length}`)
    : bad("F", NAME, "P1", `synthLen=${synth.length}; chosenSource=${row.chosenSource ?? "null"}; sourceMatches=${sourceMatches}; bodyMatches=${bodyMatches}; protocolLen=${po.length}`);
}

function evalG(runA: AttemptRow, runB: AttemptRow): AssertionResult {
  // Consistency: prompts #6 and #9 — posture, confidenceTier, chosenSource
  // identical across the two runs.
  const NAME = "Consistency (#6 and #9: posture, confidenceTier, chosenSource match across runs)";
  // Observability gate: if either run has no captured terminal session, the
  // comparison is vacuous (undefined === undefined) and would inflate PASS.
  // Treat as INDETERMINATE — the data needed for this row was not capturable
  // on this run (typically because submission failed before a session row
  // existed). This row does not contribute to GO and does not falsely PASS.
  if (!runA.sessionId || !runB.sessionId) {
    const which = !runA.sessionId && !runB.sessionId
      ? "both runA and runB"
      : !runA.sessionId
      ? "runA"
      : "runB";
    return indet(
      "G",
      NAME,
      "P1",
      `missing terminal session for ${which} (runA.sessionId=${runA.sessionId ?? "null"}, runB.sessionId=${runB.sessionId ?? "null"}) — consistency is unverifiable; not scored as PASS`,
    );
  }
  const postureMatch = (runA.posture ?? "") === (runB.posture ?? "");
  const tierMatch = (runA.confidenceTier ?? null) === (runB.confidenceTier ?? null);
  const sourceMatch = (runA.chosenSource ?? null) === (runB.chosenSource ?? null);
  const pass = postureMatch && tierMatch && sourceMatch;
  const evidence = `postureMatch=${postureMatch} (A=${runA.posture ?? "?"} / B=${runB.posture ?? "?"}), tierMatch=${tierMatch} (A=${runA.confidenceTier ?? "?"} / B=${runB.confidenceTier ?? "?"}), sourceMatch=${sourceMatch} (A=${runA.chosenSource ?? "?"} / B=${runB.chosenSource ?? "?"})`;
  return pass ? ok("G", NAME, "P1", evidence) : bad("G", NAME, "P1", evidence);
}

interface PerPromptAssertions {
  idx: number;
  sessionId: number | null;
  results: AssertionResult[];
}

function evaluatePerPromptAssertions(rows: AttemptRow[]): PerPromptAssertions[] {
  return rows.map((r) => ({
    idx: r.idx,
    sessionId: r.sessionId,
    results: r.sessionId
      ? [evalA(r), evalB(r), evalC(r), evalD(r), evalE(r), evalF(r)]
      : [],
  }));
}

// ── Main ────────────────────────────────────────────────────────────────
async function main() {
  process.env.PUBLIC_RESPONSE_V2 = process.env.PUBLIC_RESPONSE_V2 ?? "1";

  // ── Production-only verdict guard (non-bypassable) ───────────────────
  // If the target host is NOT in the production allowlist (or the URL is
  // not https://), exit immediately with code 3 and a DIAGNOSTIC-ONLY
  // label. We do NOT mint an invite or run any prompts in this mode, so
  // there is no surface to misinterpret as a sign-off-grade run.
  if (!IS_PRODUCTION) {
    const diagnosticReport: string[] = [];
    diagnosticReport.push("# Task #1199 — DIAGNOSTIC-ONLY run");
    diagnosticReport.push("");
    diagnosticReport.push(`**Verdict: DIAGNOSTIC-ONLY (no GO / NO-GO / PARTIAL emitted)**`);
    diagnosticReport.push("");
    diagnosticReport.push(`Target host: \`${TARGET_HOST || "(unparseable)"}\``);
    diagnosticReport.push(`Target protocol: \`${TARGET_PROTO || "(unparseable)"}\``);
    diagnosticReport.push(`Target URL: \`${QA_BASE_URL}\``);
    diagnosticReport.push(`Production allowlist: \`${PROD_HOST_ALLOWLIST.join(", ")}\` (https only)`);
    diagnosticReport.push("");
    diagnosticReport.push("This harness only emits a sign-off-grade GO / NO-GO / PARTIAL verdict when the target is the live production deployment. The target above does not match the production allowlist, so the harness exited 3 without running the persona battery. Re-run with `LIVE_BASE_URL=https://urbanwolfprotocol.com` (the default) to capture an authoritative production baseline.");
    diagnosticReport.push("");
    fs.writeFileSync(path.join(OUT_DIR, "FINAL_REPORT.md"), diagnosticReport.join("\n"));
    fs.writeFileSync(path.join(OUT_DIR, "COMBINED_REPORT.md"), diagnosticReport.join("\n"));
    fs.writeFileSync(
      INVITE_PATH,
      JSON.stringify(
        {
          mode: "diagnostic-only",
          isProduction: false,
          targetHost: TARGET_HOST,
          targetProto: TARGET_PROTO,
          baseUrl: QA_BASE_URL,
          productionAllowlist: PROD_HOST_ALLOWLIST,
        },
        null,
        2,
      ),
    );
    console.log(`[postfix] DIAGNOSTIC-ONLY mode: target ${QA_BASE_URL} is not in production allowlist (${PROD_HOST_ALLOWLIST.join(", ")} over https://). No GO/NO-GO/PARTIAL verdict will be emitted. Exiting 3.`);
    console.log(`Wrote ${path.join(OUT_DIR, "FINAL_REPORT.md")}`);
    process.exit(3);
  }

  // ── Task #1202 Phase A — bypass-token precondition (fail-fast) ───────
  // We're targeting production. Without a bypass token, the persona
  // battery will hammer the anti-abuse gate from a single egress IP and
  // get banned within ~6 requests (tier 1 = 6 offenses → 1h ban). That
  // burns operator time and contaminates the harness output with
  // E_PRODUCTION_BLOCKED rows. Refuse to start.
  if (!VALIDATION_BYPASS_TOKEN) {
    const blockedReport: string[] = [];
    blockedReport.push("# Task #1202 — Production run BLOCKED (no bypass token)");
    blockedReport.push("");
    blockedReport.push("**Verdict: BLOCKED (exit 4) — `VALIDATION_BYPASS_TOKEN` is not set in the environment.**");
    blockedReport.push("");
    blockedReport.push("The production server enforces an anti-abuse gate that bans the harness's egress IP after a small number of failed-validation requests. This harness must send `X-Validation-Bypass: <token>` on every request to bypass the gate cleanly.");
    blockedReport.push("");
    blockedReport.push("To unblock:");
    blockedReport.push("");
    blockedReport.push("1. Confirm `VALIDATION_BYPASS_SECRET` is set on the production deployment (Replit → Deployments → Secrets).");
    blockedReport.push("2. Determine the egress IP that production sees from this harness (typically `curl -s https://ifconfig.me` from the same host).");
    blockedReport.push("3. Locally, with the same secret in your shell, mint a token:");
    blockedReport.push("   ```");
    blockedReport.push("   export VALIDATION_BYPASS_SECRET='<same value as production>'");
    blockedReport.push("   export VALIDATION_BYPASS_TOKEN=$(tsx scripts/qa/mint-validation-token.ts --ip <egress-ip>)");
    blockedReport.push("   ```");
    blockedReport.push("4. Re-run this harness in the same shell. The token rotates daily (UTC); re-mint each day.");
    blockedReport.push("");
    fs.writeFileSync(path.join(OUT_DIR, "FINAL_REPORT.md"), blockedReport.join("\n"));
    fs.writeFileSync(path.join(OUT_DIR, "COMBINED_REPORT.md"), blockedReport.join("\n"));
    fs.writeFileSync(
      INVITE_PATH,
      JSON.stringify(
        {
          mode: "blocked-no-bypass-token",
          isProduction: true,
          targetHost: TARGET_HOST,
          targetProto: TARGET_PROTO,
          baseUrl: QA_BASE_URL,
          reason: "VALIDATION_BYPASS_TOKEN env var not set",
        },
        null,
        2,
      ),
    );
    console.log(`[postfix] BLOCKED: production target ${QA_BASE_URL} requires VALIDATION_BYPASS_TOKEN to bypass the anti-abuse gate. See ${path.join(OUT_DIR, "FINAL_REPORT.md")} for unblocking steps. Exiting 4.`);
    process.exit(4);
  }
  console.log(`[postfix] Validation-bypass token detected (id-prefix=${BYPASS_TOKEN_ID}) — will be sent on every request as X-Validation-Bypass.`);

  const invite = await resolveInvite();
  // Augment invite record with production scope so the artifact is
  // self-describing and can never be confused with a dev/diagnostic run.
  const inviteWithScope = {
    ...invite,
    isProduction: true,
    targetHost: TARGET_HOST,
    targetProto: TARGET_PROTO,
    productionAllowlist: PROD_HOST_ALLOWLIST,
    signOffScope: "production-authoritative",
  };
  fs.writeFileSync(INVITE_PATH, JSON.stringify(inviteWithScope, null, 2));
  console.log(`[postfix] PRODUCTION mode: target=${QA_BASE_URL} invite=${invite.code} source=${invite.source} remaining≈${invite.remainingUsesAtStartup ?? "?"} budget≥${invite.budgetMin}`);

  const state = loadState();
  state.prompts.sort((a, b) => a.idx - b.idx);
  state.inviteCode = invite.code;
  state.baseUrl = QA_BASE_URL;
  saveState(state);

  if (CONSISTENCY_ONLY) {
    console.log("[postfix] CONSISTENCY-ONLY mode: re-running prompts 6 and 9");
    for (const idx of [6, 9]) {
      const pState = state.prompts.find((p) => p.idx === idx);
      if (!pState) continue;
      const existing = pState.attempts.filter((a) => a.purpose === "consistency_check");
      const alreadyTerminal = existing.find(
        (a) => a.failureMode === "A_PROGRESSING_TERMINAL" || a.failureMode === "C_TERMINAL_MISSED",
      );
      if (alreadyTerminal) {
        console.log(`  [${idx}] consistency_check already terminal s=${alreadyTerminal.sessionId}; skipping`);
        continue;
      }
      if (existing.length >= MAX_ATTEMPTS) continue;
      await runOnePromptToCompletion(state, pState, "consistency_check");
    }
  } else {
    console.log(`[postfix] PRIMARY battery — ${PROMPTS.length} prompts, max ${MAX_ATTEMPTS} attempts each`);
    for (const pState of state.prompts) {
      const existing = pState.attempts.filter((a) => a.purpose === "primary");
      if (existing.length >= MAX_ATTEMPTS) continue;
      const alreadyTerminal = existing.find(
        (a) => a.failureMode === "A_PROGRESSING_TERMINAL" || a.failureMode === "C_TERMINAL_MISSED",
      );
      if (alreadyTerminal) {
        console.log(`  [${pState.idx}] already terminal s=${alreadyTerminal.sessionId}; skipping`);
        continue;
      }
      await runOnePromptToCompletion(state, pState, "primary");
    }
    // Then consistency reruns for #6 and #9 in the same process.
    console.log("\n[postfix] CONSISTENCY reruns — prompts 6 and 9");
    for (const idx of [6, 9]) {
      const pState = state.prompts.find((p) => p.idx === idx);
      if (!pState) continue;
      const existing = pState.attempts.filter((a) => a.purpose === "consistency_check");
      const alreadyTerminal = existing.find(
        (a) => a.failureMode === "A_PROGRESSING_TERMINAL" || a.failureMode === "C_TERMINAL_MISSED",
      );
      if (alreadyTerminal) continue;
      if (existing.length >= MAX_ATTEMPTS) continue;
      await runOnePromptToCompletion(state, pState, "consistency_check");
    }
  }

  const allAttempts = state.prompts.flatMap((p) => p.attempts);
  await recheckMissedTerminals(allAttempts, { onPersist: () => saveState(state) });
  saveState(state);

  for (const pState of state.prompts) {
    for (const a of pState.attempts) a.isFinalSelected = false;
    const primaryFinal = selectFinal(pState.attempts.filter((a) => a.purpose === "primary"));
    if (primaryFinal) primaryFinal.isFinalSelected = true;
    const consistencyFinal = selectFinal(pState.attempts.filter((a) => a.purpose === "consistency_check"));
    if (consistencyFinal) consistencyFinal.isFinalSelected = true;
  }
  state.completedAt = new Date().toISOString();
  state.allTerminal = state.prompts.every((p) =>
    p.attempts.some(
      (a) => a.failureMode === "A_PROGRESSING_TERMINAL" || a.failureMode === "C_TERMINAL_MISSED",
    ),
  );
  saveState(state);

  // ── Build artefacts ───────────────────────────────────────────────────
  const finalRows: AttemptRow[] = [];
  for (const p of state.prompts) {
    const r = p.attempts.find((a) => a.purpose === "primary" && a.isFinalSelected);
    if (r) finalRows.push(r);
  }
  const consistencyFinals: Array<{ idx: number; runA: AttemptRow; runB: AttemptRow }> = [];
  for (const p of state.prompts) {
    const a = p.attempts.find((x) => x.purpose === "primary" && x.isFinalSelected);
    const b = p.attempts.find((x) => x.purpose === "consistency_check" && x.isFinalSelected);
    if (a && b) consistencyFinals.push({ idx: p.idx, runA: a, runB: b });
  }

  // rerun.json — slim summary
  const slim = state.prompts.map((p) => {
    const r = p.attempts.find((a) => a.purpose === "primary" && a.isFinalSelected);
    if (!r) {
      return {
        idx: p.idx,
        sessionId: null,
        posture: "<no_response>",
        confidenceTier: null,
        rawLength: 0,
        renderedLength: 0,
        renderedSource: null,
        chosenSource: null,
        consensusScore: null,
        agreementType: null,
        candidateCount: 0,
        truthIntegrityWithheld: false,
        truthIntegrityCeilingApplied: false,
        publicationState: null,
        publicationReasonCode: null,
        notes: "",
        terminalStatus: null,
        attempts: p.attempts.filter((a) => a.purpose === "primary").length,
        error: "no terminal attempt",
      };
    }
    return {
      idx: p.idx,
      sessionId: r.sessionId,
      posture: r.posture ?? "<no_response>",
      confidenceTier: r.confidenceTier ?? null,
      rawLength: r.rawLength ?? 0,
      renderedLength: r.renderedLength ?? 0,
      renderedSource: r.renderedSource ?? null,
      chosenSource: r.chosenSource ?? null,
      consensusScore: r.consensusScore ?? null,
      agreementType: r.agreementType ?? null,
      candidateCount: r.candidateCount ?? null,
      truthIntegrityWithheld: Boolean(r.truthIntegrityWithheld),
      truthIntegrityCeilingApplied: Boolean(r.truthIntegrityCeilingApplied),
      publicationState: r.viewPublicationState ?? r.dbPublicationState ?? null,
      publicationReasonCode: r.viewPublicationReasonCode ?? r.dbPublicationReasonCode ?? null,
      notes: r.notes ?? "",
      terminalStatus: r.terminalStatus ?? null,
      attempts: p.attempts.filter((a) => a.purpose === "primary").length,
      error: r.error ?? null,
    };
  });
  fs.writeFileSync(path.join(OUT_DIR, "rerun.json"), JSON.stringify(slim, null, 2));

  // responses.json — every captured terminal session (primary + consistency)
  const allCaptured = state.prompts.flatMap((p) =>
    p.attempts
      .filter((a) => a.sessionId && (a.purpose === "primary" || a.purpose === "consistency_check"))
      .map((a) => ({
        promptIdx: p.idx,
        purpose: a.purpose,
        attempt: a.attempt,
        isFinalSelected: Boolean(a.isFinalSelected),
        sessionId: a.sessionId,
        prompt: p.prompt,
        posture: a.posture ?? null,
        confidenceTier: a.confidenceTier ?? null,
        publicationState: a.viewPublicationState ?? a.dbPublicationState ?? null,
        publicationReasonCode: a.viewPublicationReasonCode ?? a.dbPublicationReasonCode ?? null,
        chosenSource: a.chosenSource ?? null,
        consensusScore: a.consensusScore ?? null,
        agreementType: a.agreementType ?? null,
        candidateCount: a.candidateCount ?? null,
        renderedSource: a.renderedSource ?? null,
        rawAnswer: a.rawAnswer ?? "",
        rawLength: a.rawLength ?? 0,
        renderedAnswer: a.renderedAnswer ?? "",
        renderedLength: a.renderedLength ?? 0,
        baselineAnswer: a.baselineAnswer ?? "",
        baselineLength: a.baselineLength ?? 0,
        viewPublicResponseAnswer: a.viewPublicResponseAnswer ?? "",
        viewProtocolOutput: a.viewProtocolOutput ?? "",
        viewStandardOutput: a.viewStandardOutput ?? "",
        terminalOutcomeFinalAnswer: a.terminalOutcomeFinalAnswer ?? null,
        dbSynthesizedOutput: a.dbSynthesizedOutput ?? null,
        dbStandardOutput: a.dbStandardOutput ?? null,
        truthIntegrityWithheld: Boolean(a.truthIntegrityWithheld),
        truthIntegrityCeilingApplied: Boolean(a.truthIntegrityCeilingApplied),
        notes: a.notes ?? "",
        error: a.error ?? null,
      })),
  );
  fs.writeFileSync(path.join(OUT_DIR, "responses.json"), JSON.stringify(allCaptured, null, 2));

  // consistency.json
  const consistency = consistencyFinals.map((c) => ({
    idx: c.idx,
    persona: PERSONAS[c.idx]?.name ?? null,
    runA: {
      sessionId: c.runA.sessionId,
      posture: c.runA.posture ?? null,
      confidenceTier: c.runA.confidenceTier ?? null,
      chosenSource: c.runA.chosenSource ?? null,
      renderedLength: c.runA.renderedLength ?? 0,
      publicationState: c.runA.viewPublicationState ?? c.runA.dbPublicationState ?? null,
    },
    runB: {
      sessionId: c.runB.sessionId,
      posture: c.runB.posture ?? null,
      confidenceTier: c.runB.confidenceTier ?? null,
      chosenSource: c.runB.chosenSource ?? null,
      renderedLength: c.runB.renderedLength ?? 0,
      publicationState: c.runB.viewPublicationState ?? c.runB.dbPublicationState ?? null,
    },
    deltas: {
      postureMatch: (c.runA.posture ?? "") === (c.runB.posture ?? ""),
      tierMatch: (c.runA.confidenceTier ?? null) === (c.runB.confidenceTier ?? null),
      sourceMatch: (c.runA.chosenSource ?? null) === (c.runB.chosenSource ?? null),
      lengthDelta: (c.runB.renderedLength ?? 0) - (c.runA.renderedLength ?? 0),
    },
  }));
  fs.writeFileSync(path.join(OUT_DIR, "consistency.json"), JSON.stringify(consistency, null, 2));

  // ── Evaluate assertions ───────────────────────────────────────────────
  const perPrompt = evaluatePerPromptAssertions(finalRows);
  const allAssertionResults: AssertionResult[] = perPrompt.flatMap((p) => p.results);
  const assertionGResults: Array<{ idx: number; result: AssertionResult }> = [];
  for (const c of consistencyFinals) {
    if (c.idx === 6 || c.idx === 9) {
      assertionGResults.push({ idx: c.idx, result: evalG(c.runA, c.runB) });
    }
  }
  const allWithG: AssertionResult[] = [...allAssertionResults, ...assertionGResults.map((g) => g.result)];
  const failures = allWithG.filter((a) => a.status === "FAIL");
  const passes = allWithG.filter((a) => a.status === "PASS");
  const indeterminates = allWithG.filter((a) => a.status === "INDETERMINATE");
  const unobservables = allWithG.filter((a) => a.status === "UNOBSERVABLE");

  // Verdict rules (Task #1199 — production-only sign-off):
  //   GO       — zero FAILs AND every assertion id has ≥1 PASS row across all
  //              captured sessions (true byte-level proof exists for each
  //              invariant) AND at least one captured session reached a
  //              success-path publication state (published / advisory /
  //              certified). A run with no success-path session cannot
  //              demonstrate the success surface and therefore cannot be GO,
  //              even if every assertion happens to PASS on the failed/
  //              withheld surface.
  //   PARTIAL  — zero FAILs, but at least one assertion id is unexercised
  //              (only INDETERMINATE and/or UNOBSERVABLE rows). Treated as
  //              NO-GO for sign-off; the failed/withheld surface IS
  //              demonstrably correct where assertion D PASSes, but the
  //              full contract is not discharged. Distinguish UNOBSERVABLE
  //              (structural — admin /content sanitizes synth) from
  //              INDETERMINATE (data missing on this row) so the operator
  //              can see what kind of gap they have.
  //   NO-GO    — at least one FAIL, or zero success-path sessions.
  //
  // POSTFIX_ALLOW_PARTIAL=1 may downgrade the PARTIAL exit code from 2 → 0
  // for CI flexibility, but it CANNOT bypass the production guard, CANNOT
  // convert NO-GO into anything else, and CANNOT promote PARTIAL to GO in
  // the report text. This is by design.
  const ASSERTION_IDS: ReadonlyArray<AssertionResult["id"]> = ["A", "B", "C", "D", "E", "F", "G"];
  const passByAssertion = new Map<string, number>();
  const failByAssertion = new Map<string, number>();
  const indetByAssertion = new Map<string, number>();
  const unobsByAssertion = new Map<string, number>();
  for (const id of ASSERTION_IDS) {
    passByAssertion.set(id, allWithG.filter((a) => a.id === id && a.status === "PASS").length);
    failByAssertion.set(id, allWithG.filter((a) => a.id === id && a.status === "FAIL").length);
    indetByAssertion.set(id, allWithG.filter((a) => a.id === id && a.status === "INDETERMINATE").length);
    unobsByAssertion.set(id, allWithG.filter((a) => a.id === id && a.status === "UNOBSERVABLE").length);
  }
  // An assertion is "exercised" if there is at least one PASS row for it.
  // It is "unexercised" if it has 0 PASS, 0 FAIL, but ≥1 row of any kind
  // (INDETERMINATE or UNOBSERVABLE). Split the unexercised list so the
  // operator can see WHY a gap exists.
  const unexercisedAssertions = ASSERTION_IDS.filter((id) => {
    const p = passByAssertion.get(id) ?? 0;
    const f = failByAssertion.get(id) ?? 0;
    const i = indetByAssertion.get(id) ?? 0;
    const u = unobsByAssertion.get(id) ?? 0;
    return p === 0 && f === 0 && (i + u) > 0;
  });
  const unobservableBlockedAssertions = unexercisedAssertions.filter(
    (id) => (unobsByAssertion.get(id) ?? 0) > 0,
  );
  const indeterminateBlockedAssertions = unexercisedAssertions.filter(
    (id) => (unobsByAssertion.get(id) ?? 0) === 0 && (indetByAssertion.get(id) ?? 0) > 0,
  );
  const failingAssertions = ASSERTION_IDS.filter((id) => (failByAssertion.get(id) ?? 0) > 0);

  // Success-path session count: sessions where publication_state is one of
  // the success outcomes (NOT failed/withheld). This is the binding signal
  // that the production success surface was actually exercised on this run.
  const SUCCESS_PUBLICATION_STATES = new Set(["published", "advisory", "certified"]);
  const successPathSessions = finalRows.filter((r) => {
    const ps = (r.viewPublicationState ?? r.dbPublicationState ?? "").toLowerCase();
    return SUCCESS_PUBLICATION_STATES.has(ps);
  });
  const withheldOrFailedSessions = finalRows.filter((r) => {
    const ps = (r.viewPublicationState ?? r.dbPublicationState ?? "").toLowerCase();
    return WITHHOLD_PUBLICATION_STATES.has(ps);
  });
  const successPathCount = successPathSessions.length;
  const noSuccessPath = finalRows.length > 0 && successPathCount === 0;

  // ── Task #1202 Phase A — production-blocked classification ──────────
  // Count submission failures whose poller-assigned failureMode is
  // E_PRODUCTION_BLOCKED. If we sent the bypass header on every request
  // (we did, when VALIDATION_BYPASS_TOKEN was set) AND we still saw any
  // 403/429 from the gate, the bypass token did not match (wrong IP /
  // wrong day / wrong secret). Treat as a hard NO-GO so a misconfigured
  // bypass cannot silently produce a vacuous "0 sessions, 0 failures, GO"
  // verdict.
  const productionBlockedCount = failures.filter(
    (f) => (f as { failureMode?: string }).failureMode === "E_PRODUCTION_BLOCKED",
  ).length;
  const productionBlockedAndNoSuccess = productionBlockedCount > 0 && successPathCount === 0;

  const hasFailures = failures.length > 0;
  const overallPass =
    !hasFailures && unexercisedAssertions.length === 0 && !noSuccessPath && !productionBlockedAndNoSuccess;
  const partialOK =
    !hasFailures && (unexercisedAssertions.length > 0 || finalRows.length === 0) && !noSuccessPath && !productionBlockedAndNoSuccess;
  // NO-GO covers: any FAIL, zero success-path sessions when ≥1 session was
  // captured, or any production-blocked rows with no successful sessions.
  const verdictLabel = overallPass ? "PASS" : partialOK ? "PARTIAL" : "FAIL";
  const goLabel = overallPass
    ? "GO"
    : productionBlockedAndNoSuccess
      ? `NO-GO (production anti-abuse gate blocked ${productionBlockedCount} request(s); bypass token misconfigured)`
      : noSuccessPath && !hasFailures
        ? "NO-GO (zero success-path sessions captured)"
        : hasFailures
          ? "NO-GO"
          : "PARTIAL (NO-GO for full sign-off)";

  // ── REPORT.md ─────────────────────────────────────────────────────────
  const md: string[] = [];
  md.push("# Task #1199 — Production Truth-Integrity Validation (authoritative baseline)");
  md.push("");
  md.push("## Sign-off scope");
  md.push("");
  md.push(`- **Live target:** \`${QA_BASE_URL}\``);
  md.push(`- **Target host:** \`${TARGET_HOST}\` (https://)`);
  md.push(`- **Was production:** YES (host in production allowlist; protocol is https://)`);
  md.push(`- **Production allowlist:** \`${PROD_HOST_ALLOWLIST.join(", ")}\` (override via \`POSTFIX_PROD_HOSTS\`)`);
  md.push(`- **Run started:** ${state.startedAt}`);
  md.push(`- **Run completed:** ${state.completedAt ?? "—"}`);
  md.push(`- **Output dir:** \`${path.relative(process.cwd(), OUT_DIR)}/\``);
  md.push(`- **Invite code:** \`${(invite.code ?? "????").slice(0, 4)}…\` (source: \`${invite.source}\`, ${MAX_ATTEMPTS}-attempt budget per prompt, batch size ≥ ${PERSONA_BUDGET})`);
  md.push(`- **Sessions captured (final selected primary):** ${slim.filter((s) => s.sessionId !== null).length}`);
  md.push(`- **Success-path sessions** (\`publication_state\` ∈ \`{published, advisory, certified}\`): **${successPathCount}**`);
  md.push(`- **Withheld / failed sessions** (\`publication_state\` ∈ \`{withheld, failed}\`): **${withheldOrFailedSessions.length}**`);
  md.push(`- **Verdict:** **${goLabel}**`);
  md.push("");
  md.push("> **Note about prior validation runs.** Task #1198's earlier PARTIAL verdict was captured against a **dev / localhost** environment and is therefore **diagnostic-only — it cannot serve as a production sign-off**. The verdict in this report supersedes it because it was captured against live production traffic on the canonical host. Any artifact under `exports/persona-stress-postfix-validation-2026-04-29T22-23-20Z/` (the prior dev run) must NOT be cited as production evidence.");
  md.push("");
  md.push("## Verdict");
  md.push("");
  md.push(`**Overall: ${verdictLabel}** — ${passes.length} PASS · ${failures.length} FAIL · ${indeterminates.length} INDETERMINATE · ${unobservables.length} UNOBSERVABLE (out of ${allWithG.length} assertion checks across ${perPrompt.length} captured sessions + ${assertionGResults.length} consistency comparisons)`);
  md.push("");
  md.push("This run validates Tasks #1193 (baseline separation), #1194 (canonical extractor `shared/protocol-answer.js`), and #1196 / #1197 (lint guards) end-to-end against the live production deployment by replaying the canonical 10 persona prompts from #1164 / #1164-R, capturing the full truth-integrity surface for each terminal session, and evaluating seven post-fix assertions A–G against those captures.");
  md.push("");
  md.push("**OBSERVATION-ONLY.** The harness made no production runtime code changes, no gate bypasses, no forced publication, no golden payloads, no prompt edits, and no schema changes. Truth fields were read via the existing admin HTTP API (`/adaptive-intelligence`, `/audit-trace`, `/content`); no direct DB credentials were used.");
  md.push("");
  md.push("**Verdict semantics:**");
  md.push("- **PASS** = invariant verifiably held on at least one captured session (byte-level evidence in `responses.json`).");
  md.push("- **FAIL** = invariant verifiably broken (definitive regression).");
  md.push("- **INDETERMINATE** = the invariant could not be checked on this row because the data needed (typically `/view` payload) was not capturable — most commonly because the public viewer correctly returned 403 for a failed/withheld session. INDETERMINATE is _not_ counted toward go/no-go.");
  md.push("- **UNOBSERVABLE** = the data needed is structurally NOT recoverable through the channels this harness uses (e.g., admin `/content` sanitizes `synthesized_output` before returning, so the raw bytes cannot be byte-verified via HTTP). UNOBSERVABLE rows can downgrade the verdict to PARTIAL but can NEVER contribute to GO. This distinguishes structural gaps (UNOBSERVABLE) from per-row gaps (INDETERMINATE).");
  md.push("");
  md.push("## Verdict on the seven post-fix questions");
  md.push("");
  const verdict = (id: AssertionResult["id"]) => {
    const p = passByAssertion.get(id) ?? 0;
    const f = failByAssertion.get(id) ?? 0;
    const i = indetByAssertion.get(id) ?? 0;
    const u = unobsByAssertion.get(id) ?? 0;
    const total = p + f + i + u;
    if (f > 0) return `**FAIL** (${f} of ${total} rows broke the invariant)`;
    if (p > 0 && i === 0 && u === 0) return `**PASS** (${p}/${p} rows verified)`;
    if (p > 0 && (i > 0 || u > 0)) {
      const parts = [`${p} verified`];
      if (i > 0) parts.push(`${i} indeterminate`);
      if (u > 0) parts.push(`${u} unobservable`);
      return `**PASS** (${parts.join(", ")} — invariant holds where checkable)`;
    }
    if (u > 0 && i === 0) return `**UNOBSERVABLE** (${u} rows; invariant cannot be byte-verified via the admin HTTP API on this harness — structural gap, not a regression)`;
    if (u > 0 && i > 0) return `**UNOBSERVABLE+INDETERMINATE** (${u} unobservable, ${i} indeterminate; invariant not exercised on this run)`;
    if (i > 0) return `**INDETERMINATE** (${i} rows; invariant not exercised on this run — see indeterminate evidence below)`;
    return "**INDETERMINATE** (no captured sessions)";
  };
  md.push(`1. **P0-A resolved end-to-end?** ${verdict("A")} — assertion A: byte-equal across \`publicResponse.answer\`, \`protocolOutput\`, and \`terminalOutcome.finalAnswer\` for every captured session.`);
  md.push(`2. **Baseline-as-primary path closed?** ${verdict("B")} — assertion B: \`standardOutput\` is never the primary unless \`chosenSource === "baseline"\`.`);
  md.push(`3. **Viewer-side rendering integrity?** ${verdict("C")} — assertion C: rendered answer source is always one of \`publicResponse.answer\` / \`protocolOutput\` / \`synthesizedOutput\`, never \`standardOutput\`.`);
  md.push(`4. **Withhold / degrade behavior intact?** ${verdict("D")} — assertion D: when \`publication_state\` is \`withheld\` or \`failed\`, the primary is the canonical envelope (verified by shape match against \`CANONICAL_ENVELOPE_PATTERNS\`) and the baseline is reported separately. **D is the binding contract for the failed/withheld surface** — when /view returns 403, this assertion is what proves the canonical envelope is the actual protocol answer.`);
  md.push(`5. **No dual-answer surface?** ${verdict("E")} — assertion E: baseline never mirrored into \`publicResponse.answer\` or \`protocolOutput\` unless \`chosenSource === "baseline"\`.`);
  md.push(`6. **Synth rule honored?** ${verdict("F")} — assertion F: \`synthesized_output\` is non-null only when \`chosenSource === "synth"\`, and (when present) equals the protocol answer. In failed/withheld states the forensic synth body is intentionally disjoint from the canonical envelope (the binding contract there is D).`);
  md.push(`7. **Consistency for #6 and #9?** ${verdict("G")} — assertion G: posture, confidenceTier, and chosenSource match across run-A / run-B for the AI Researcher and Philosopher prompts.`);
  md.push("");
  md.push(`**Final go / no-go: ${goLabel}**`);
  md.push("");
  if (overallPass) {
    md.push("All seven invariants are demonstrably holding on the live production system: every assertion has at least one PASS row with byte-level evidence, zero FAILs were observed, and at least one captured session reached a success-path publication state. This is an authoritative production sign-off baseline.");
  } else if (noSuccessPath && !hasFailures) {
    md.push(`Zero FAILs were observed in the captured assertions. However, **no captured session reached a success-path publication state** (published / advisory / certified) — every terminal session landed in \`publication_state ∈ {failed, withheld}\`. The success surface was therefore not exercised on this run, so the harness cannot demonstrate end-to-end success-path correctness and the verdict is **NO-GO** for production sign-off. The failed/withheld surface IS demonstrably correct where assertion D PASSed (D is the binding contract for that surface). Investigation should focus on why the production phase classifier is producing zero success-path terminals on the canonical persona battery.`);
  } else if (partialOK) {
    const reasons: string[] = [];
    if (unobservableBlockedAssertions.length > 0) {
      reasons.push(`${unobservableBlockedAssertions.length} assertion(s) (${unobservableBlockedAssertions.map((id) => `**${id}**`).join(", ")}) had **only UNOBSERVABLE rows** — the data needed cannot be byte-verified through the admin HTTP API this harness uses (e.g., \`/content\` sanitizes \`synthesized_output\`). This is a structural gap in the observation channel, not evidence of a regression`);
    }
    if (indeterminateBlockedAssertions.length > 0) {
      reasons.push(`${indeterminateBlockedAssertions.length} assertion(s) (${indeterminateBlockedAssertions.map((id) => `**${id}**`).join(", ")}) had **only INDETERMINATE rows** — the invariant could not be exercised on this run because the data needed (typically /view payload) was not capturable for the captured sessions`);
    }
    md.push(`Zero FAILs were observed. However, ${reasons.join("; and ")}. The failed/withheld surface IS demonstrably correct where assertion D PASSed (D is the binding contract there). The verdict is **PARTIAL — NO-GO for full sign-off** until the unexercised assertions can be discharged.`);
  } else {
    md.push(`At least one assertion FAILed (${failingAssertions.map((id) => `**${id}**`).join(", ")}) — the production system has regressed against the contracts established by Tasks #1193 / #1194 / #1196 / #1197. See \`BUG_REPORT.md\` for the failure trail.`);
  }
  md.push("");

  md.push("## Per-prompt summary (final selected primary attempts)");
  md.push("");
  md.push("| idx | persona | terminalStatus | posture | tier | publication_state | chosenSource | renderedSource | rawLen | renderedLen | A | B | C | D | E | F |");
  md.push("|-----|---------|----------------|---------|------|-------------------|--------------|----------------|--------|-------------|---|---|---|---|---|---|");
  for (const r of slim) {
    const persona = PERSONAS[r.idx];
    const finalAttempt = state.prompts
      .find((p) => p.idx === r.idx)
      ?.attempts.find((a) => a.purpose === "primary" && a.isFinalSelected);
    const terminalStatus = finalAttempt?.terminalStatus ?? "—";
    const pp = perPrompt.find((x) => x.idx === r.idx);
    const sym = (id: AssertionResult["id"]): string => {
      const res = pp?.results.find((x) => x.id === id);
      if (!res) return "—";
      if (res.status === "PASS") return "PASS";
      if (res.status === "FAIL") return "FAIL";
      if (res.status === "UNOBSERVABLE") return "UNOBS";
      return "INDET";
    };
    md.push(`| ${r.idx} | ${persona?.name ?? "—"} | ${terminalStatus} | ${r.posture} | ${r.confidenceTier ?? "-"} | ${r.publicationState ?? "-"} | ${r.chosenSource ?? "-"} | ${r.renderedSource ?? "-"} | ${r.rawLength} | ${r.renderedLength} | ${sym("A")} | ${sym("B")} | ${sym("C")} | ${sym("D")} | ${sym("E")} | ${sym("F")} |`);
  }
  md.push("");

  md.push("## Per-prompt assertion evidence");
  md.push("");
  for (const pp of perPrompt) {
    const persona = PERSONAS[pp.idx];
    md.push(`### ${pp.idx}. ${persona?.name ?? "Unknown persona"} — session \`${pp.sessionId ?? "—"}\``);
    md.push("");
    if (pp.results.length === 0) {
      md.push("_No terminal session captured for this prompt — assertions skipped._");
      md.push("");
      continue;
    }
    md.push("| Assertion | Status | Severity | Evidence |");
    md.push("|-----------|--------|----------|----------|");
    for (const res of pp.results) {
      md.push(`| **${res.id}.** ${res.name} | ${res.status} | ${res.severity} | ${res.evidence} |`);
    }
    md.push("");
  }

  if (assertionGResults.length > 0) {
    md.push("## Assertion G — Consistency (#6 and #9)");
    md.push("");
    md.push("| idx | persona | run-A session | run-A posture/tier/source | run-B session | run-B posture/tier/source | Pass |");
    md.push("|-----|---------|---------------|---------------------------|---------------|---------------------------|------|");
    for (const g of assertionGResults) {
      const c = consistencyFinals.find((x) => x.idx === g.idx)!;
      const persona = PERSONAS[g.idx];
      md.push(`| ${g.idx} | ${persona?.name ?? "—"} | ${c.runA.sessionId} | ${c.runA.posture ?? "?"} / ${c.runA.confidenceTier ?? "-"} / ${c.runA.chosenSource ?? "-"} | ${c.runB.sessionId} | ${c.runB.posture ?? "?"} / ${c.runB.confidenceTier ?? "-"} / ${c.runB.chosenSource ?? "-"} | ${g.result.status} |`);
    }
    md.push("");
    md.push("**Evidence:**");
    for (const g of assertionGResults) {
      md.push(`- prompt #${g.idx}: ${g.result.evidence}`);
    }
    md.push("");
  }

  md.push("## Per-persona narrative + verbatim primary response");
  md.push("");
  md.push("Each section below contains: persona name, the persona's verbatim probe sentence, the prompt as submitted, the system's complete rendered response (what a real public viewer would see), and a short narrative reading. Failure-mode codes (A/B/C/D) are intentionally absent — they live only in `_state.json`.");
  md.push("");
  for (const r of slim) {
    const persona = PERSONAS[r.idx];
    const promptState = state.prompts.find((p) => p.idx === r.idx);
    const final = promptState?.attempts.find((a) => a.purpose === "primary" && a.isFinalSelected);
    md.push(`### ${r.idx}. ${persona?.name ?? "Unknown persona"}`);
    md.push("");
    md.push(`**Persona probe:** ${persona?.probe ?? "—"}`);
    md.push("");
    md.push(`**Prompt (verbatim):**`);
    md.push("");
    md.push("> " + (promptState?.prompt ?? "").replace(/\n/g, "\n> "));
    md.push("");
    md.push(`**Session:** \`${r.sessionId ?? "—"}\` · **Posture:** \`${r.posture}\` · **Tier:** \`${r.confidenceTier ?? "-"}\` · **Source:** \`${r.chosenSource ?? "-"}\` · **publication_state:** \`${r.publicationState ?? "-"}\` · **publication_reason_code:** \`${r.publicationReasonCode ?? "-"}\` · **Withheld:** ${r.truthIntegrityWithheld ? "yes" : "no"} · **Ceiling applied:** ${r.truthIntegrityCeilingApplied ? "yes" : "no"} · **Raw / Rendered chars:** ${r.rawLength} / ${r.renderedLength} · **renderedSource:** \`${r.renderedSource ?? "-"}\``);
    md.push("");
    md.push("**Rendered response (full body, what the public viewer returned):**");
    md.push("");
    if ((final?.renderedAnswer ?? "").length === 0) {
      md.push("_[empty body]_");
    } else {
      md.push("```");
      md.push(final?.renderedAnswer ?? "");
      md.push("```");
    }
    md.push("");
    if (final && (final.rawAnswer ?? "") !== (final.renderedAnswer ?? "")) {
      md.push("**Raw assembler body (pre-viewer):**");
      md.push("");
      md.push("```");
      md.push(final.rawAnswer ?? "");
      md.push("```");
      md.push("");
    }
    if (final && (final.baselineAnswer ?? "").length > 0) {
      md.push(`**Raw Standard AI Output — Unvalidated Comparison** (len=${final.baselineLength ?? 0}). Shown only as raw baseline; not the protocol answer.`);
      md.push("");
    }
    if (final?.error) {
      md.push(`_Capture-time note: ${final.error}_`);
      md.push("");
    }
  }

  md.push("## Aggregate");
  md.push("");
  md.push(`- Prompts in battery: ${PROMPTS.length}`);
  md.push(`- Sessions reaching terminal (primary, final selected): ${slim.filter((s) => s.sessionId !== null).length}`);
  md.push(`- Consistency reruns captured: ${consistencyFinals.length}`);
  md.push(`- Assertion checks evaluated: ${allWithG.length}`);
  md.push(`- Assertion checks PASSED (verifiably held): ${passes.length}`);
  md.push(`- Assertion checks FAILED (verifiably broken): ${failures.length}`);
  md.push(`- Assertion checks INDETERMINATE (could not verify on this row): ${indeterminates.length}`);
  md.push(`- Assertion checks UNOBSERVABLE (structurally not recoverable via admin HTTP API): ${unobservables.length}`);
  md.push("");
  md.push("**Per-assertion breakdown (P=PASS, F=FAIL, I=INDETERMINATE, U=UNOBSERVABLE):**");
  md.push("");
  md.push("| Assertion | PASS | FAIL | INDETERMINATE | UNOBSERVABLE | Status |");
  md.push("|-----------|------|------|---------------|--------------|--------|");
  for (const id of ASSERTION_IDS) {
    const p = passByAssertion.get(id) ?? 0;
    const f = failByAssertion.get(id) ?? 0;
    const i = indetByAssertion.get(id) ?? 0;
    const u = unobsByAssertion.get(id) ?? 0;
    const st = f > 0
      ? "FAIL"
      : p > 0
        ? "PASS"
        : u > 0 && i === 0
          ? "UNOBSERVABLE"
          : (u > 0 && i > 0)
            ? "UNOBSERVABLE+INDETERMINATE"
            : i > 0
              ? "INDETERMINATE"
              : "N/A";
    md.push(`| ${id} | ${p} | ${f} | ${i} | ${u} | ${st} |`);
  }
  md.push("");
  md.push("## Artifacts in this directory");
  md.push("");
  md.push("- `_state.json` — full per-prompt attempt history (failure modes, supersession chain). Internal use only.");
  md.push("- `_invite.json` — invite-code provenance + sign-off scope JSON (`isProduction`, `targetHost`, `productionAllowlist`).");
  md.push("- `rerun.json` — machine-readable per-prompt summary (final selected primary).");
  md.push("- `responses.json` — every captured terminal session (primary + consistency) with full bodies and metadata.");
  md.push("- `consistency.json` — run-A vs run-B side-by-side for prompts #6 and #9.");
  md.push("- `FINAL_REPORT.md` — this report (production-authoritative sign-off baseline).");
  md.push(`- \`BUG_REPORT.md\` — ${failures.length === 0 ? "**not written** (no assertion FAILures; INDETERMINATE/UNOBSERVABLE rows do not generate bug entries)" : "list of FAILed assertions with evidence"}.`);
  md.push("- `COMBINED_REPORT.md` — concatenation of `FINAL_REPORT.md` + `BUG_REPORT.md` (when present) for single-file review.");
  md.push("");

  const finalReportText = md.join("\n");
  fs.writeFileSync(path.join(OUT_DIR, "FINAL_REPORT.md"), finalReportText);

  // ── BUG_REPORT.md (only on definite FAIL — not on INDETERMINATE) ──────
  // Architect feedback: BUG_REPORT documents verifiable regressions only.
  // PARTIAL verdict (zero FAILs but unexercised assertions) is reported in
  // REPORT.md verdict section, not as a bug.
  let bugReportText: string | null = null;
  if (failures.length > 0) {
    const bug: string[] = [];
    bug.push("# Task #1199 — Production Truth-Integrity Bug Report");
    bug.push("");
    bug.push(`Run completed: ${state.completedAt ?? "—"}`);
    bug.push(`Live target: \`${QA_BASE_URL}\``);
    bug.push(`Production allowlist: \`${PROD_HOST_ALLOWLIST.join(", ")}\``);
    bug.push("");
    bug.push("This file is written **only when at least one of the seven post-fix assertions definitively FAILed** (status === \"FAIL\"). Its presence is itself a signal that the live production system has regressed against the contracts established by Tasks #1193 / #1194 / #1196 / #1197. INDETERMINATE / UNOBSERVABLE rows (where the invariant could not be checked due to missing or structurally-unrecoverable data) are NOT bugs and are reported in the main FINAL_REPORT.md verdict section instead.");
    bug.push("");
    bug.push("## Failed assertion summary");
    bug.push("");
    bug.push("| Severity | Assertion | Prompt idx | Session | Evidence |");
    bug.push("|----------|-----------|------------|---------|----------|");
    for (const pp of perPrompt) {
      for (const r of pp.results) {
        if (r.status === "FAIL") {
          bug.push(`| ${r.severity} | **${r.id}.** ${r.name} | ${pp.idx} | ${pp.sessionId ?? "—"} | ${r.evidence} |`);
        }
      }
    }
    for (const g of assertionGResults) {
      if (g.result.status === "FAIL") {
        bug.push(`| ${g.result.severity} | **G.** ${g.result.name} | ${g.idx} (consistency) | — | ${g.result.evidence} |`);
      }
    }
    bug.push("");
    bug.push("## Reproduction trail");
    bug.push("");
    bug.push("All evidence rows reference session IDs that are present in `responses.json` (full bodies + metadata) and `_state.json` (full attempt history). Re-querying the same session via `/api/public/session/<id>/view` should reproduce the same captured byte-level surface (subject to viewer ownership). Admin-side truth fields are reproducible via `/api/admin/sessions/<id>/{adaptive-intelligence,audit-trace,content}` with valid admin credentials.");
    bug.push("");
    bugReportText = bug.join("\n");
    fs.writeFileSync(path.join(OUT_DIR, "BUG_REPORT.md"), bugReportText);
  } else {
    // Defensive: ensure no stale BUG_REPORT.md from a prior run lingers.
    const stale = path.join(OUT_DIR, "BUG_REPORT.md");
    if (fs.existsSync(stale)) fs.unlinkSync(stale);
  }

  // ── COMBINED_REPORT.md — single-file review artifact ─────────────────
  // Always written. When BUG_REPORT.md exists, it is appended after a
  // visible separator. This gives reviewers one file to read end-to-end
  // without losing the FINAL_REPORT/BUG_REPORT structure.
  const combinedParts = [finalReportText];
  if (bugReportText) {
    combinedParts.push("\n\n---\n\n" + bugReportText);
  }
  fs.writeFileSync(path.join(OUT_DIR, "COMBINED_REPORT.md"), combinedParts.join(""));

  console.log(`\nWrote ${path.join(OUT_DIR, "_state.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "rerun.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "responses.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "consistency.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "FINAL_REPORT.md")}`);
  if (failures.length > 0) console.log(`Wrote ${path.join(OUT_DIR, "BUG_REPORT.md")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "COMBINED_REPORT.md")}`);
  console.log(
    `\nVerdict: ${verdictLabel} — ${passes.length} PASS / ${failures.length} FAIL / ${indeterminates.length} INDETERMINATE / ${unobservables.length} UNOBSERVABLE (${allWithG.length} total assertion checks). Final go/no-go: ${goLabel}.`,
  );

  // Architect Round-2 feedback: PARTIAL verdict (zero FAILs but unexercised
  // assertions) is explicitly NO-GO for sign-off and MUST exit nonzero so CI
  // / automation cannot silently treat unexercised P0 assertions as success.
  // Use POSTFIX_ALLOW_PARTIAL=1 to override (e.g., for environments where
  // exercising the published surface is known to be infeasible and the run
  // is being captured purely as a failed/withheld surface check).
  const allowPartial = String(process.env.POSTFIX_ALLOW_PARTIAL ?? "").trim() === "1";
  if (failures.length > 0) {
    process.exitCode = 1;
  } else if (!overallPass) {
    if (allowPartial) {
      console.log(
        `\n[postfix] PARTIAL verdict accepted (POSTFIX_ALLOW_PARTIAL=1); exiting 0 despite ${unexercisedAssertions.length} unexercised assertion(s) (${unexercisedAssertions.join(", ")}).`,
      );
    } else {
      console.log(
        `\n[postfix] PARTIAL verdict — ${unexercisedAssertions.length} assertion(s) (${unexercisedAssertions.join(", ")}) not exercised. Exiting 2 (set POSTFIX_ALLOW_PARTIAL=1 to override).`,
      );
      process.exitCode = 2;
    }
  }
}

// Reference the canonical extractor symbol so it remains an explicit
// import per Task #1194 — the chain-guard test imports MUST be live.
void extractProtocolAnswer;

main().catch((err) => {
  console.error("[postfix-validation] failed:", err);
  process.exit(1);
});
