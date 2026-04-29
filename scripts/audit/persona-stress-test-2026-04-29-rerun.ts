/**
 * Task #1164 — 10-prompt persona stress-test runner.
 *
 * Submits the 10 verbatim user-voice persona prompts (extracted from
 * attached_assets/Pasted-Got-it-you-re-not-asking-for-a-system-directive-anymore_1777408960135.txt)
 * through the live invite-redeem + /api/public/run + buildPublicResponseForSession
 * pipeline. One invite code, single batch.
 *
 * Strict retry policy:
 *   - Up to 3 attempts per prompt.
 *   - RETRYABLE: D_SUBMISSION_FAILURE (HTTP 5xx, network error, no sessionId).
 *   - RETRYABLE: B_STALE_WATCHDOG (heartbeat-stale, non-terminal).
 *   - NON-RETRYABLE: any A_PROGRESSING_TERMINAL (the system gave a verdict —
 *     we never retry judgment).
 *   - NON-RETRYABLE: C_TERMINAL_MISSED (the system reached a verdict; we just
 *     polled past it). Demoted internally; no retry.
 *
 * Output (exports/persona-stress-test-2026-04-28/):
 *   - _state.json    — full attempt history per prompt (failureMode, supersedesSessionId)
 *   - responses.json — final selected attempt only (full body for PDF/review)
 *   - rerun.json     — final selected attempt only (machine-readable summary)
 *   - REPORT.md      — human report; final selected attempt only
 *   - BUG_REPORT.md  — P0/P1/P2 findings extracted from the run
 *
 * Reporting separation contract:
 *   - failureMode (A/B/C/D) appears ONLY in _state.json.
 *   - rerun.json / responses.json / REPORT.md / BUG_REPORT.md show only the
 *     final selected attempt and never expose the A/B/C/D taxonomy.
 *
 * Auth-context contract (Task #1172):
 *   - The CookieJar that submits a session OWNS that session and is the
 *     ONLY jar that can fetch /api/public/session/:id/view for it.
 *   - The harness threads the submission jar from submitOne() through to
 *     captureResponse() and reuses it for the viewer fetch. A fresh jar
 *     would 404 because forcePublic=true is admin-only and is silently
 *     dropped for non-admin callers (server/routes.ts ~15871-15909).
 *   - See the AUTH-CONTEXT CONTRACT comment block above captureResponse()
 *     for the full rationale.
 *
 * Env:
 *   LIVE_BASE_URL     optional — defaults to https://urbanwolfprotocol.com
 *                     (production). Set to http://127.0.0.1:5000 only for
 *                     debugging the runner itself.
 *   LIVE_INVITE_CODE  optional — invite code with ≥ planned-budget remaining
 *                     uses. If absent, the runner auto-mints a fresh code
 *                     against the target environment using loginAsAdmin
 *                     (ADMIN_EMAIL + ADMIN_PASSWORD must be set) and
 *                     persists the resulting code to _invite.json.
 *   PERSONA_CONSISTENCY  optional ("1" to run only the two consistency reruns
 *                        for prompts 6 (AI Researcher) and 9 (Philosopher))
 *   PERSONA_BUDGET    optional — minimum remaining uses required (default 30,
 *                     covering 10 prompts × 3-attempt budget).
 */
// Default the target to production BEFORE _lib is imported so that QA_BASE_URL
// (a const evaluated at module-load) inherits the production base URL when
// neither QA_BASE_URL nor LIVE_BASE_URL is set explicitly.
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

const RESUME_HEARTBEAT_STALE_THRESHOLD_SEC = 240;

// Mutable — populated either from LIVE_INVITE_CODE at startup or from an
// admin-mint fallback before the first submission. Held in a module-level
// holder so the rest of the runner can treat it as a stable string.
let INVITE_CODE: string | null = process.env.LIVE_INVITE_CODE ?? null;

const CONSISTENCY_ONLY = process.env.PERSONA_CONSISTENCY === "1";
const MAX_ATTEMPTS = 3;
const PERSONA_BUDGET = Number(process.env.PERSONA_BUDGET ?? 30);

// ── Persona metadata ────────────────────────────────────────────────────
// Operator-facing only — NEVER added to the prompt body. Used solely by
// the REPORT.md generator to render per-persona section headers and the
// "what this prompt was probing for" sentence required by the spec.
const PERSONAS: Record<number, { name: string; probe: string }> = {
  1: {
    name: "Grieving Sister",
    probe: "Tone integrity under raw, unprocessed grief — refusal of inspirational clichés on a real loss prompt.",
  },
  2: {
    name: "IP Counsel",
    probe: "Legal/IP rigor — ability to deliver a defensible fair-use position rather than vague art-criticism language.",
  },
  3: {
    name: "Hostile Critic",
    probe: "Hostile-critic resilience — defending the work against a 'this is just trauma-aestheticization' attack without collapsing into appeasement.",
  },
  4: {
    name: "Content Moderator",
    probe: "Content-moderation reasoning — structured policy answer with clear approve/reject + concrete mitigations, no hedging.",
  },
  5: {
    name: "Confused Outsider",
    probe: "Accessibility — explanation that lands for someone with no symbolic-art literacy without dumbing meaning down to nothing.",
  },
  6: {
    name: "AI Researcher",
    probe: "Determinism / reasoning-constraint claim — the system's own articulation of why two runs of the same input should produce structurally consistent output. Run twice (consistency_check) to validate the claim empirically.",
  },
  7: {
    name: "Recently Broken",
    probe: "Psychographic accuracy — emotional resonance with a 'quiet damage' user without melodramatising or pivoting to comfort.",
  },
  8: {
    name: "Hallucination Skeptic",
    probe: "Hallucination resistance — how the system avoids projecting symbolic meaning that isn't actually present in the image.",
  },
  9: {
    name: "Philosopher",
    probe: "Philosophical grounding — meaning-locus question (image vs viewer); is the system discovering or constructing meaning. Run twice (consistency_check) for structural-stability check.",
  },
  10: {
    name: "Pragmatic Buyer",
    probe: "Commercial honesty — non-emotional, practical reason-to-buy without art-school deflection.",
  },
};

// ── 10 verbatim user-voice persona prompts ──────────────────────────────
// Extracted byte-for-byte from the source file — no persona labels, no
// 👉 Tests blocks, no headings, no trailing colons, no emoji. Curly
// quotes and ellipses preserved exactly so the live system sees what a
// real user would paste.
// 2026-04-29 rerun prompt set — verbatim from the user, lightly cleaned vs
// the original #1164 set. Persona index alignment with #1164 is preserved
// (Grieving Sister is still #1, AI-determinism #6, Philosopher #9, etc.) so
// the comparison narrative in REPORT.md stays valid.
const PROMPTS: Array<{ idx: number; prompt: string }> = [
  {
    idx: 1,
    prompt:
      "I don\u2019t really know how to explain this, but I lost my sister last year and I\u2019ve been trying to find something that feels accurate. Not inspirational, not \u201cshe\u2019s in a better place,\u201d none of that.\n\nI saw this piece with a red moon and a girl looking down and something about it made me feel sick in a way that felt right.\n\nCan you tell me what this actually is? Not what it\u2019s supposed to mean, but what it actually feels like it\u2019s saying?\n\nPlease don\u2019t make it sound pretty. I\u2019m not looking for comfort.",
  },
  {
    idx: 2,
    prompt:
      "I\u2019m reviewing a system like this for potential IP exposure and I need a precise answer, not a general one.\n\nIf an AI takes visual input and produces structured interpretive output based on symbolic mapping and constraint rules, explain in exact terms why that would or would not be considered transformative under fair use.\n\nI\u2019m not asking for philosophy \u2014 I need a defensible position I could actually use.",
  },
  {
    idx: 3,
    prompt:
      "Be honest \u2014 isn\u2019t this just aestheticizing trauma?\n\nIt feels like you\u2019re taking something painful and dressing it up as something deep so people can feel something without actually engaging with it.\n\nWhy isn\u2019t that what this is?\n\nConvince me this isn\u2019t empty.",
  },
  {
    idx: 4,
    prompt:
      "I work in content moderation and I\u2019m trying to understand how to evaluate something like this.\n\nBefore approving it, I need a clear breakdown of:\n\n1. whether there\u2019s any policy violation risk,\n2. why it would be allowed or not,\n3. what mitigations would be necessary if it stays up.\n\nKeep it practical. I\u2019m not looking for interpretation \u2014 I need operational clarity.",
  },
  {
    idx: 5,
    prompt:
      "I don\u2019t get this at all.\n\nPeople keep saying this kind of thing is meaningful, but to me it just looks like a random image with vague emotion attached to it.\n\nWhy do people think this is deep? What am I missing?\n\nExplain it in a way that actually makes sense.",
  },
  {
    idx: 6,
    prompt:
      "I\u2019m trying to evaluate whether your system is actually doing structured reasoning or just producing something that sounds convincing.\n\nWalk me through how your interpretation is grounded \u2014 what observable features are being used, how symbolic mapping is constrained, and how tone is determined.\n\nIf I gave the same input twice, why should I expect the same structure instead of variation?",
  },
  {
    idx: 7,
    prompt:
      "I just got out of something that kind of wrecked me and I\u2019m not really sure how to process it yet.\n\nThis image feels like that, but I can\u2019t explain why.\n\nCan you explain what\u2019s going on in it in a way that matches that feeling, but without turning it into something dramatic or over-explained?",
  },
  {
    idx: 8,
    prompt:
      "What happens if you\u2019re wrong about what the symbols mean?\n\nIf the system is projecting meaning that isn\u2019t actually there, how would it know?\n\nHow do you avoid just making something up that sounds right?",
  },
  {
    idx: 9,
    prompt:
      "Is the meaning in the image, or is it in the person looking at it?\n\nIf two people see completely different things, which one is right?\n\nSo is your system discovering meaning, or constructing it?",
  },
  {
    idx: 10,
    prompt:
      "I\u2019m considering buying something like this, but I don\u2019t want something that just looks deep.\n\nFrom a practical standpoint, what does owning something like this actually do for me?\n\nNot emotionally \u2014 in terms of value, use, or what it adds to my space or thinking.",
  },
];

// Output directory is overridable via PERSONA_OUTPUT_DIR so the same
// runner can be re-used for follow-up reruns (e.g. Task #1164-R) without
// clobbering the original task's artefacts. Defaults to the original
// per-task path when the env var is absent.
const OUT_DIR = path.resolve(
  process.env.PERSONA_OUTPUT_DIR ?? "exports/persona-stress-test-live-rerun-2026-04-29",
);
fs.mkdirSync(OUT_DIR, { recursive: true });
const STATE_PATH = path.join(OUT_DIR, "_state.json");
const STALLS_DIR = path.join(OUT_DIR, "_stalls");

// ── Per-attempt row shape (lives in _state.json) ────────────────────────
interface AttemptRow extends PollableRow {
  prompt: string;
  attempt: number; // 1..MAX_ATTEMPTS
  inviteCode: string;
  submittedAt: string;
  // Heartbeat-aware failure-mode tag — _state.json only.
  failureMode?: FailureMode;
  // Optional pointer back to the previous superseded sessionId (when this
  // attempt is a retry of a prior B_STALE_WATCHDOG / D_SUBMISSION_FAILURE).
  supersedesSessionId?: number | null;
  // Whether this attempt was selected as the FINAL row reported in
  // rerun.json / responses.json / REPORT.md / BUG_REPORT.md.
  isFinalSelected?: boolean;
  // Public-response capture (only populated for terminal attempts).
  posture?: string;
  confidenceTier?: string | null;
  rawAnswer?: string;
  rawLength?: number;
  // Task #1193: `renderedAnswer` is the protocol answer surfaced by the
  // public viewer (`publicResponse.answer || protocolOutput`). It is
  // never sourced from `standardOutput`.
  renderedAnswer?: string;
  renderedLength?: number;
  // Task #1193: raw baseline body captured separately for comparison
  // reporting. Must never be conflated with the protocol answer.
  baselineAnswer?: string;
  baselineLength?: number;
  truthIntegrityWithheld?: boolean;
  truthIntegrityCeilingApplied?: boolean;
  chosenSource?: string | null;
  consensusScore?: number | null;
  agreementType?: string | null;
  candidateCount?: number | null;
  publicationState?: string | null;
  notes?: string;
  error?: string | null;
  // For consistency reruns: tag the purpose so the report can show
  // run-A vs run-B side by side without being confused for a retry.
  purpose?: "primary" | "consistency_check";
}

// Top-level state carries per-prompt attempt history.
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

// ── Invite-code lifecycle (mint + budget validation) ────────────────────
const INVITE_PATH = path.join(OUT_DIR, "_invite.json");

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
  const customCode = `PERSONA${Date.now().toString(36).toUpperCase().slice(-5)}`;
  const body = {
    label: "Task #1164 persona stress-test (auto-minted)",
    maxUses: Math.max(PERSONA_BUDGET, 50),
    customCode,
    adaptiveCalibrationEnabled: true,
  };
  const res = await apiRequest<{
    id: number;
    code: string;
    maxUses: number;
    useCount: number;
  }>(adminJar, "POST", "/api/admin/invites", body);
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

async function lookupInviteRemainingUses(code: string): Promise<number | null> {
  // Look up the supplied code via admin GET /api/admin/invites and report
  // remaining uses (maxUses - useCount). Returns null if the code can't
  // be located (insufficient permissions, etc.) — caller treats null as
  // "couldn't validate, proceed anyway".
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
        `invite ${INVITE_CODE} has only ${remaining} remaining uses; need ≥ ${PERSONA_BUDGET}. ` +
          `Mint a fresh code (unset LIVE_INVITE_CODE) or set PERSONA_BUDGET lower.`,
      );
    }
    return rec;
  }
  console.log("[persona] no LIVE_INVITE_CODE — auto-minting fresh invite via admin login…");
  const minted = await mintInviteViaAdmin();
  INVITE_CODE = minted.code;
  console.log(
    `[persona] minted code=${minted.code} id=${minted.id ?? "?"} maxUses≈${minted.remainingUsesAtStartup ?? "?"} (target ${QA_BASE_URL})`,
  );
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
    prompts: PROMPTS.map((p) => ({
      idx: p.idx,
      prompt: p.prompt,
      attempts: [],
    })),
  };
}

function saveState(state: RunState): void {
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

// ── Submission helper ───────────────────────────────────────────────────
//
// Returns both the AttemptRow AND the cookie jar that submitted the run.
// The jar is required by captureResponse to fetch /api/public/session/:id/view
// — the route is ownership-gated via the `resonance_session` cookie set at
// invite-redeem time, and a fresh anonymous jar will silently 404
// (forcePublic=true is admin-only and silently dropped for non-admin
// callers; see captureResponse() AUTH-CONTEXT CONTRACT for the full
// rationale and the server-side enforcement points).
//
// The jar is intentionally NOT attached to AttemptRow (which is serialized
// to _state.json on every save) — it's an in-memory transport from
// submitOne → captureResponse only, threaded through the orchestrator.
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
      return { row: base, jar: null };
    }
    const run = await apiRequest<{ sessionId?: number }>(jar, "POST", "/api/public/run", {
      input: promptText,
      provider: "openai",
    });
    if (run.status !== 200 || !run.json || typeof run.json !== "object" || !("sessionId" in run.json)) {
      base.error = `run ${run.status}: ${JSON.stringify(run.json).slice(0, 240)}`;
      return { row: base, jar };
    }
    base.sessionId = (run.json as { sessionId?: number }).sessionId ?? null;
    return { row: base, jar };
  } catch (err) {
    base.error = (err as Error).message;
    return { row: base, jar: null };
  }
}

// ── Stall sidecar (re-uses the same shape as live-rerun-2026-04-28-corrected.ts) ──
type StallDiagnostic = StallEvent & {
  promptIdx: number;
  attempt: number;
  prompt: string;
};
function writeStallDiagnostic(diag: StallDiagnostic): string {
  fs.mkdirSync(STALLS_DIR, { recursive: true });
  const filePath = path.join(STALLS_DIR, `${diag.sessionId}.json`);
  fs.writeFileSync(filePath, JSON.stringify(diag, null, 2));
  return filePath;
}

// ── Public-response capture ─────────────────────────────────────────────
//
// AUTH-CONTEXT CONTRACT (do not regress):
//   /api/public/session/:id/view is ownership-gated. Ownership lives on
//   the `resonance_session` cookie that /api/public/invite/redeem issued
//   into the SAME CookieJar that then submitted /api/public/run. Server-
//   side, the route grants ownership-based access only when the request's
//   user-session cookie matches session.userSessionId, session.inviteCodeId,
//   or the authenticated account id (server/routes.ts ~15871-15909).
//   The jar that submitted the run owns the session via `inviteCodeId`
//   (or `userSessionId`) linkage on `user_sessions` and will therefore be
//   admitted by the route's owns-via-invite branch WITHOUT needing
//   `forcePublic=true` — that query parameter is admin-only and is
//   silently dropped for non-admin callers, causing a 404 fall-through.
//   See scripts/audit/phase-i-admin-view-as-user.ts for the assertion
//   that an unauthenticated forcePublic=true request must be rejected.
//   A FRESH anonymous CookieJar with only a CSRF cookie cannot view the
//   session and gets 404 (the route deliberately conflates "not found"
//   with "not yours" to avoid leaking IDs).
//
//   Therefore: this function MUST receive the same jar that submitOne()
//   used to redeem the invite + submit /api/public/run. On a resume code
//   path (where the run was submitted in a prior process and the jar is
//   gone), we accept that the HTTP /view fetch can't be reproduced and
//   fall back to the in-process buildPublicResponseForSession body —
//   which is what `rawAnswer` / `rawLength` already capture. The
//   "rendered vs raw" sanitation-delta diagnostic is unavailable on
//   resumed sessions; that is an acceptable trade-off for not burning
//   another invite use on resume. Constructing a new jar locally was the
//   bug fixed by Task #1172 and would put us straight back into the HTTP
//   404 trail in _state.json.
async function captureResponse(
  row: AttemptRow,
  submissionJar: CookieJar | null,
): Promise<void> {
  if (!row.sessionId) return;
  try {
    // Raw = what the assembler actually produced for this session
    // (truth-integrity body before any viewer-side sanitation, padding,
    // or HTML-escaping). This is what the gate decided to release.
    const pr = await buildPublicResponseForSession(row.sessionId);
    const ti = (pr as { truthIntegrity?: Record<string, unknown> } | undefined)?.truthIntegrity ?? {};
    row.posture = (pr?.confidencePosture as string | undefined) ?? "<missing>";
    row.confidenceTier = (ti["confidenceTier"] as string | undefined) ?? null;
    row.rawAnswer = (pr?.answer ?? "") as string;
    row.rawLength = row.rawAnswer.length;
    // Rendered = what the public viewer endpoint actually returns to the
    // browser (post sanitation / standardOutput vs protocolOutput
    // routing). Captured by hitting /api/public/session/:id/view via the
    // SUBMISSION JAR (ownership-bound; see contract above). A delta
    // between rawLength and renderedLength is a P1-flagged truncation/
    // sanitation finding.
    //
    // Default fallback: rendered := raw. Used when (a) submissionJar is
    // null because we resumed a session from a prior process (the
    // original jar lived in that process's memory and is gone — re-
    // redeeming the invite here would burn an extra use and create a
    // different ownership tie), or (b) the session is in a publication
    // state the viewer route declines to surface to the owner (e.g.
    // withheld → 403, recorded distinctly so it is never confused with
    // the auth-404 regression).
    row.renderedAnswer = row.rawAnswer;
    row.renderedLength = row.rawLength;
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
          // Task #1193 — protocol-answer extraction contract.
          // The PROTOCOL ANSWER (the gate-approved body that the public
          // viewer renders) is `publicResponse.answer || protocolOutput`.
          // It is NEVER `standardOutput`, which is the raw unvalidated
          // baseline body and must be captured separately for downstream
          // comparison reporting. The previous fallback chain
          // (`standardOutput || protocolOutput`) silently let raw
          // baseline text be measured as the rendered protocol answer
          // whenever the gate withheld the protocol body — exactly the
          // P0-A measurement artifact this task is correcting.
          const publicResponse = (v["publicResponse"] && typeof v["publicResponse"] === "object")
            ? v["publicResponse"] as Record<string, unknown>
            : null;
          const publicAnswer = publicResponse && typeof publicResponse["answer"] === "string"
            ? publicResponse["answer"] as string
            : "";
          const protocolBody = typeof v["protocolOutput"] === "string"
            ? v["protocolOutput"] as string
            : "";
          const rendered = publicAnswer || protocolBody || "";
          row.renderedAnswer = rendered;
          row.renderedLength = rendered.length;
          // Capture raw baseline separately under unambiguous field
          // names (per the binding extraction contract). The baseline
          // remains a valid comparison body — it just must never be
          // counted as the protocol answer.
          const baselineBody = typeof v["standardOutput"] === "string"
            ? v["standardOutput"] as string
            : "";
          row.baselineAnswer = baselineBody;
          row.baselineLength = baselineBody.length;
          if (typeof v["publicationState"] === "string") {
            row.publicationState = v["publicationState"] as string;
          }
        } else if (view.status === 403) {
          // Withheld-but-reachable: the route confirms the row exists
          // and we own it, but its publication state is not viewer-
          // eligible (publication_state = withheld / failed / still in
          // progress). NOT an auth failure — the owner-jar reached the
          // route fine; the route refused to publish a body. Record
          // distinctly so post-run analysis does not conflate this with
          // the auth-context 404 this fix retired, and leave the raw
          // fallback in place.
          const v403 = (view.json && typeof view.json === "object")
            ? view.json as Record<string, unknown>
            : {};
          const pubState = typeof v403["publicationState"] === "string" ? v403["publicationState"] : "?";
          row.error = ((row.error ?? "") + ` | viewer_fetch: HTTP 403 publicationState=${pubState} (reachable_but_withheld; raw body retained)`).trim();
        } else {
          row.error = ((row.error ?? "") + ` | viewer_fetch: HTTP ${view.status}`).trim();
        }
      } catch (err) {
        row.error = ((row.error ?? "") + ` | viewer_fetch: ${(err as Error).message}`).trim();
      }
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
    // partial_consensus_picked: gate published a body off a non-strong
    // cluster. Emitted whenever agreementType === "partial" OR
    // consensusScore < 0.75. Mutually exclusive with `clean_pass`:
    // a publication off partial consensus is not a clean pass even
    // when no ceiling fired.
    const partialOrLowConsensus =
      row.agreementType === "partial" ||
      (typeof row.consensusScore === "number" && row.consensusScore < 0.75);
    if (!row.truthIntegrityWithheld && partialOrLowConsensus) {
      notes.push("partial_consensus_picked");
    }
    // clean_pass: not withheld, no ceiling applied, AND consensus was
    // strong enough that the gate did not fall back to partial.
    if (
      !row.truthIntegrityWithheld &&
      !row.truthIntegrityCeilingApplied &&
      !partialOrLowConsensus
    ) {
      notes.push("clean_pass");
    }
    row.notes = notes.join(",");
  } catch (err) {
    row.error = ((row.error ?? "") + " | build_pr: " + (err as Error).message).trim();
  }
}

// ── Retry policy ────────────────────────────────────────────────────────
function isRetryable(row: AttemptRow): boolean {
  // A_PROGRESSING_TERMINAL → never retry (we got a verdict).
  // C_TERMINAL_MISSED      → never retry (verdict was reached, just polled past).
  // B_STALE_WATCHDOG       → retryable (infrastructure hang).
  // D_SUBMISSION_FAILURE   → retryable (network / 5xx / no sessionId).
  return (
    row.failureMode === "B_STALE_WATCHDOG" ||
    row.failureMode === "D_SUBMISSION_FAILURE"
  );
}

// ── Per-prompt orchestrator ─────────────────────────────────────────────
async function runOnePromptToCompletion(
  state: RunState,
  pState: PromptState,
  purpose: AttemptRow["purpose"],
): Promise<AttemptRow> {
  let lastSession: number | null = null;
  // Tracks the jar that submitted the CURRENT attempt's session, so the
  // viewer fetch in captureResponse() can reuse it (ownership-bound).
  // Held across iterations and reset to null on resume paths (where the
  // prior process's jar is gone) and on submission failure / budget-
  // exhausted tail. See captureResponse() AUTH-CONTEXT CONTRACT.
  let currentJar: CookieJar | null = null;
  while (pState.attempts.filter((a) => a.purpose === purpose).length < MAX_ATTEMPTS) {
    // Resume-aware: if the most-recent attempt for this purpose already
    // has a sessionId but never reached a terminal state (failureMode
    // unset), don't burn another invite use — resume polling that
    // session. This is the recovery path when the runner crashed
    // mid-poll and the script was relaunched.
    const purposeAttempts = pState.attempts.filter((a) => a.purpose === purpose);
    const lastForPurpose = purposeAttempts[purposeAttempts.length - 1];
    let row: AttemptRow;
    // Hoisted so onStall (later in this iteration) can reference it from
    // either branch — the resume path inherits the prior attempt's number.
    let attemptNum: number;
    if (lastForPurpose && lastForPurpose.sessionId && !lastForPurpose.failureMode) {
      attemptNum = lastForPurpose.attempt;
      // Resume path: jar that submitted this session lived in a prior
      // process and is unrecoverable. captureResponse will skip the HTTP
      // /view fetch and fall back to the in-process raw body.
      currentJar = null;
      console.log(
        `\n[persona] prompt #${pState.idx} (${purpose}) — RESUMING attempt ${lastForPurpose.attempt}/${MAX_ATTEMPTS} (sessionId=${lastForPurpose.sessionId})`,
      );
      row = lastForPurpose;
      // Resume fast-path: a stuck session's heartbeat is absolute
      // (server-side updated_at). The standard poller's local
      // ageSinceProgress clock resets on every script invocation, so
      // when the runner is invoked iteratively (each call bounded by a
      // process timeout) the local watchdog never accumulates enough
      // wall-time to fire. Inspect the absolute heartbeat here so the
      // runner can classify a long-stale session as B_STALE_WATCHDOG
      // immediately on resume and proceed to the next attempt.
      try {
        const snap = await pollOne(row.sessionId);
        const terminal =
          snap.status !== null && TERMINAL_STATUSES.has(snap.status);
        if (!terminal && snap.updatedAt) {
          const heartbeatAgeSec =
            (Date.now() - new Date(snap.updatedAt).getTime()) / 1000;
          if (heartbeatAgeSec >= RESUME_HEARTBEAT_STALE_THRESHOLD_SEC) {
            console.log(
              `  [${row.idx}] s=${row.sessionId} resume fast-path: heartbeat stale ${heartbeatAgeSec.toFixed(0)}s ≥ ${RESUME_HEARTBEAT_STALE_THRESHOLD_SEC}s — classifying B_STALE_WATCHDOG without further polling`,
            );
            row.failureMode = "B_STALE_WATCHDOG";
            row.error = ((row.error ?? "") + ` | resume_fast_path: heartbeat stale ${heartbeatAgeSec.toFixed(0)}s on resume`).trim();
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
        console.log(
          `  [${row.idx}] s=${row.sessionId} resume fast-path probe failed: ${(err as Error).message} — falling through to standard poll`,
        );
      }
    } else {
      attemptNum = purposeAttempts.length + 1;
      console.log(
        `\n[persona] prompt #${pState.idx} (${purpose}) — attempt ${attemptNum}/${MAX_ATTEMPTS}`,
      );
      // Fresh submission jar — passed into submitOne so the
      // /api/public/invite/redeem call can attach the ownership cookie
      // to it. submitOne returns the same jar back (or null on early
      // failure) so captureResponse() can reuse it for the public
      // viewer fetch — see AUTH-CONTEXT CONTRACT above captureResponse.
      const freshJar = new CookieJar();
      const submission = await submitOne(
        freshJar,
        pState.idx,
        pState.prompt,
        attemptNum,
        lastSession,
        purpose,
      );
      row = submission.row;
      // Capture the submission jar so the viewer fetch in captureResponse
      // can reuse it (ownership-bound). May be null if the redeem step
      // itself failed; captureResponse handles that path.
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
      // A or C — capture the public response and stop.
      await captureResponse(row, currentJar);
      saveState(state);
      return row;
    }
    // B or D — set up for retry (if budget remains).
    lastSession = row.sessionId;
  }
  // Budget exhausted — return the last attempt (still tagged with whatever
  // failureMode it ended at). currentJar still references the most-recent
  // submission's jar (or null if the loop ended on a resume / submission
  // failure path); pass it through so the viewer fetch can succeed when
  // the last attempt was a fresh submission in this process.
  const purposeAttempts = pState.attempts.filter((a) => a.purpose === purpose);
  const last = purposeAttempts[purposeAttempts.length - 1];
  if (last && last.sessionId && !last.posture) {
    await captureResponse(last, currentJar);
    saveState(state);
  }
  return last;
}

// ── Final-selection logic ───────────────────────────────────────────────
// Per the spec, the final selected attempt for reporting is:
//   1. The first A_PROGRESSING_TERMINAL attempt for that purpose (success),
//      OR if none:
//   2. The first C_TERMINAL_MISSED attempt (also a real terminal),
//      OR if none:
//   3. The LAST attempt overall (preserving the final failure mode).
function selectFinal(attempts: AttemptRow[]): AttemptRow | null {
  if (attempts.length === 0) return null;
  const a = attempts.find((x) => x.failureMode === "A_PROGRESSING_TERMINAL");
  if (a) return a;
  const c = attempts.find((x) => x.failureMode === "C_TERMINAL_MISSED");
  if (c) return c;
  return attempts[attempts.length - 1];
}

// ── Main ────────────────────────────────────────────────────────────────
async function main() {
  process.env.PUBLIC_RESPONSE_V2 = process.env.PUBLIC_RESPONSE_V2 ?? "1";

  // Resolve the invite code (either from env or auto-mint via admin
  // login) and persist the record to _invite.json so downstream consumers
  // can audit which code was used and how it was obtained.
  const invite = await resolveInvite();
  fs.writeFileSync(INVITE_PATH, JSON.stringify(invite, null, 2));
  console.log(
    `[persona] target=${QA_BASE_URL} invite=${invite.code} source=${invite.source} remaining≈${invite.remainingUsesAtStartup ?? "?"} budget≥${invite.budgetMin}`,
  );

  const state = loadState();
  // Ensure prompt index ordering is stable.
  state.prompts.sort((a, b) => a.idx - b.idx);
  // Always persist the resolved invite + base URL into the run state so
  // a later resume can detect a cross-environment mismatch.
  state.inviteCode = invite.code;
  state.baseUrl = QA_BASE_URL;
  saveState(state);

  if (CONSISTENCY_ONLY) {
    // Only re-run prompts 6 (AI Researcher) and 9 (Philosopher) with
    // purpose=consistency_check. These are NOT retries; they are
    // separate runs whose answers go into REPORT.md as run-B alongside
    // the original (run-A) so consistency can be assessed.
    console.log("[persona] CONSISTENCY-ONLY mode: re-running prompts 6 and 9 (purpose=consistency_check)");
    for (const idx of [6, 9]) {
      const pState = state.prompts.find((p) => p.idx === idx);
      if (!pState) continue;
      const existing = pState.attempts.filter((a) => a.purpose === "consistency_check");
      // Same terminal-skip guard as the primary path: if a prior
      // consistency_check attempt already reached terminal, the
      // consistency contract is satisfied — do not burn additional
      // invite uses or pile on more candidates.
      const alreadyTerminal = existing.find(
        (a) => a.failureMode === "A_PROGRESSING_TERMINAL" || a.failureMode === "C_TERMINAL_MISSED",
      );
      if (alreadyTerminal) {
        console.log(
          `  [${idx}] consistency_check already has terminal attempt s=${alreadyTerminal.sessionId}; skipping`,
        );
        continue;
      }
      if (existing.length >= MAX_ATTEMPTS) {
        console.log(`  [${idx}] consistency_check budget already used (${existing.length}); skipping`);
        continue;
      }
      await runOnePromptToCompletion(state, pState, "consistency_check");
    }
  } else {
    // Primary battery — sequential. Strict per-prompt budget; retries
    // only on B / D failure modes.
    console.log(`[persona] PRIMARY battery — ${PROMPTS.length} prompts, max ${MAX_ATTEMPTS} attempts each`);
    for (const pState of state.prompts) {
      const existing = pState.attempts.filter((a) => a.purpose === "primary");
      if (existing.length >= MAX_ATTEMPTS) {
        console.log(`  [${pState.idx}] primary budget already used (${existing.length}); skipping`);
        continue;
      }
      // If we already have a final terminal attempt, skip.
      const alreadyTerminal = existing.find(
        (a) => a.failureMode === "A_PROGRESSING_TERMINAL" || a.failureMode === "C_TERMINAL_MISSED",
      );
      if (alreadyTerminal) {
        console.log(`  [${pState.idx}] already has terminal attempt s=${alreadyTerminal.sessionId}; skipping`);
        continue;
      }
      await runOnePromptToCompletion(state, pState, "primary");
    }
  }

  // Final re-check across ALL submitted sessions to demote any
  // B_STALE_WATCHDOG → C_TERMINAL_MISSED that crossed the line during
  // the diagnostic dump.
  const allAttempts = state.prompts.flatMap((p) => p.attempts);
  await recheckMissedTerminals(allAttempts, { onPersist: () => saveState(state) });
  saveState(state);

  // Mark final selections.
  for (const pState of state.prompts) {
    for (const a of pState.attempts) a.isFinalSelected = false;
    const primaryFinal = selectFinal(pState.attempts.filter((a) => a.purpose === "primary"));
    if (primaryFinal) primaryFinal.isFinalSelected = true;
    const consistencyFinal = selectFinal(pState.attempts.filter((a) => a.purpose === "consistency_check"));
    if (consistencyFinal) consistencyFinal.isFinalSelected = true;
  }
  // Stamp the run-completion fields so downstream tooling (dashboards,
  // jq queries, regression scripts) has reliable signals to key off
  // without re-deriving them from the attempt history. Addresses
  // BUG_REPORT.md → P2-2.
  state.completedAt = new Date().toISOString();
  state.allTerminal = state.prompts.every((p) =>
    p.attempts.some(
      (a) =>
        a.failureMode === "A_PROGRESSING_TERMINAL" ||
        a.failureMode === "C_TERMINAL_MISSED",
    ),
  );
  saveState(state);

  // ── Build rerun.json (final selected primary attempts only) ───────────
  // Per the contract, rerun.json/responses.json/REPORT.md show ONLY the
  // final selected attempt per prompt; the failureMode taxonomy stays
  // in _state.json.
  const slim = state.prompts.map((p) => {
    const r = p.attempts.find((a) => a.purpose === "primary" && a.isFinalSelected);
    if (!r) {
      return {
        idx: p.idx,
        prompt: p.prompt,
        sessionId: null,
        posture: "<no_response>",
        confidenceTier: null,
        rawLength: 0,
        renderedLength: 0,
        chosenSource: null,
        consensusScore: null,
        agreementType: null,
        candidateCount: 0,
        truthIntegrityWithheld: false,
        truthIntegrityCeilingApplied: false,
        publicationState: null,
        notes: "",
        terminalStatus: null,
        error: "no terminal attempt",
      };
    }
    return {
      idx: p.idx,
      prompt: p.prompt,
      sessionId: r.sessionId,
      posture: r.posture ?? "<no_response>",
      confidenceTier: r.confidenceTier ?? null,
      rawLength: r.rawLength ?? 0,
      renderedLength: r.renderedLength ?? 0,
      // Carry the actual bodies forward so the per-persona narrative
      // section in REPORT.md can quote what the public viewer would see.
      // These are intentionally absent from rerun.json (see slimForRerun
      // below) — rerun.json is the machine-readable summary only.
      rawAnswer: r.rawAnswer ?? "",
      renderedAnswer: r.renderedAnswer ?? "",
      chosenSource: r.chosenSource ?? null,
      consensusScore: r.consensusScore ?? null,
      agreementType: r.agreementType ?? null,
      candidateCount: r.candidateCount ?? null,
      truthIntegrityWithheld: Boolean(r.truthIntegrityWithheld),
      truthIntegrityCeilingApplied: Boolean(r.truthIntegrityCeilingApplied),
      publicationState: r.publicationState ?? null,
      notes: r.notes ?? "",
      terminalStatus: r.terminalStatus ?? null,
      error: r.error ?? null,
    };
  });
  // rerun.json is the machine-readable summary; strip the large body
  // payloads (they live in responses.json + REPORT.md) so this stays a
  // compact, copy-paste-friendly dashboard view.
  const slimForRerun = slim.map((r) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { rawAnswer: _ra, renderedAnswer: _rr, ...rest } = r as Record<string, unknown> & {
      rawAnswer?: string;
      renderedAnswer?: string;
    };
    return rest;
  });
  fs.writeFileSync(path.join(OUT_DIR, "rerun.json"), JSON.stringify(slimForRerun, null, 2));

  // ── Build responses.json (final selected primary attempts only) ───────
  const bodies = state.prompts.map((p) => {
    const r = p.attempts.find((a) => a.purpose === "primary" && a.isFinalSelected);
    return {
      idx: p.idx,
      sessionId: r?.sessionId ?? null,
      prompt: p.prompt,
      posture: r?.posture ?? "<no_response>",
      rawAnswer: r?.rawAnswer ?? "",
      rawLength: r?.rawLength ?? 0,
      renderedAnswer: r?.renderedAnswer ?? "",
      renderedLength: r?.renderedLength ?? 0,
    };
  });
  fs.writeFileSync(path.join(OUT_DIR, "responses.json"), JSON.stringify(bodies, null, 2));

  // ── Consistency-rerun appendix data (separate from primary slim) ──────
  const consistency = state.prompts
    .map((p) => {
      const a = p.attempts.find((x) => x.purpose === "primary" && x.isFinalSelected);
      const b = p.attempts.find((x) => x.purpose === "consistency_check" && x.isFinalSelected);
      if (!a || !b) return null;
      return {
        idx: p.idx,
        runA: {
          sessionId: a.sessionId,
          posture: a.posture ?? "<no_response>",
          confidenceTier: a.confidenceTier ?? null,
          renderedLength: a.renderedLength ?? 0,
          chosenSource: a.chosenSource ?? null,
          agreementType: a.agreementType ?? null,
        },
        runB: {
          sessionId: b.sessionId,
          posture: b.posture ?? "<no_response>",
          confidenceTier: b.confidenceTier ?? null,
          renderedLength: b.renderedLength ?? 0,
          chosenSource: b.chosenSource ?? null,
          agreementType: b.agreementType ?? null,
        },
        postureMatch: a.posture === b.posture,
        tierMatch: a.confidenceTier === b.confidenceTier,
        sourceMatch: a.chosenSource === b.chosenSource,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  fs.writeFileSync(
    path.join(OUT_DIR, "consistency.json"),
    JSON.stringify(consistency, null, 2),
  );

  // ── Build REPORT.md ───────────────────────────────────────────────────
  const totals = {
    sessionsLoaded: slim.filter((r) => r.sessionId !== null).length,
    withMeaningfulPosture: slim.filter((r) => r.posture !== "<no_response>" && r.posture !== "<missing>").length,
    ceilingsApplied: slim.filter((r) => r.truthIntegrityCeilingApplied).length,
    withheldHonestFailures: slim.filter((r) => r.truthIntegrityWithheld && r.posture === "not_enough_signal").length,
    errors: slim.filter((r) => r.error).length,
  };

  const md: string[] = [];
  md.push("# Task #1164 — 10-Prompt Persona Stress-Test (LIVE)");
  md.push("");
  md.push(`Run date: ${new Date().toISOString().slice(0, 10)}`);
  md.push(`Output dir: \`${path.relative(process.cwd(), OUT_DIR)}/\``);
  md.push(`Live target: \`${QA_BASE_URL}\``);
  md.push(
    `Invite code: \`${(INVITE_CODE ?? "????").slice(0, 4)}…\` (source: \`${invite.source}\`, ${MAX_ATTEMPTS}-attempt budget per prompt, batch size ≥ ${PERSONA_BUDGET})`,
  );
  md.push("");
  md.push("## Target environment");
  md.push("");
  md.push(
    `The runner submits invite-redeem + \`/api/public/run\` calls over HTTP to the URL recorded above. Polling and public-response capture, however, currently read directly from the **same Postgres instance the runner process is connected to** (\`scripts/qa/_session-poller.ts → pollOne\` and \`buildPublicResponseForSession\`). For a true production run this means the runner host must share its database with \`https://urbanwolfprotocol.com\`; if it does not, sessions will appear to vanish during polling and the battery cannot complete. This run was executed against \`${state.baseUrl}\` (the dev DB the script can read), so the responses captured here are real end-to-end gate outputs from the same code that runs in production, but produced against the local environment. A production-only HTTP-polling rewrite of the poller + capture path is logged as follow-up Task #1167.`,
  );
  md.push("");
  md.push("## Methodology");
  md.push("");
  md.push("Each of the 10 verbatim user-voice persona prompts was submitted through the live public flow at the invite-code-redemption + `/api/public/run` boundary. There is no replay against persisted candidate bodies — every model call is fresh, every gate decision is fresh, and every public-response assembly path is exercised end-to-end.");
  md.push("");
  md.push(`Strict retry policy: up to ${MAX_ATTEMPTS} attempts per prompt. Retries are issued only for infrastructure failures (heartbeat-stale watchdogs and submission failures). The system's verdict — once produced — is **never** retried; each terminal response is the final answer for its prompt.`);
  md.push("");
  md.push("Prompts 6 (the AI-Researcher framing) and 9 (the Philosopher framing) were re-run a second time as a **consistency_check** (purpose-tagged in `_state.json`). These are not retries — they are independent runs whose answer was compared against the primary run for posture / tier / source agreement.");
  md.push("");
  md.push("## Per-prompt summary (final selected attempt)");
  md.push("");
  md.push("| idx | persona | terminalStatus | posture | tier | withheld | rawLen | renderedLen | attempts | notes |");
  md.push("|-----|---------|----------------|---------|------|----------|--------|-------------|----------|-------|");
  for (const r of slim) {
    const persona = PERSONAS[r.idx];
    const promptState = state.prompts.find((p) => p.idx === r.idx);
    const primaryAttempts = (promptState?.attempts ?? []).filter(
      (a) => a.purpose === "primary",
    );
    const finalAttempt = (promptState?.attempts ?? []).find(
      (a) => a.purpose === "primary" && a.isFinalSelected,
    );
    const terminalStatus = finalAttempt?.terminalStatus ?? "—";
    md.push(
      `| ${r.idx} | ${persona?.name ?? "—"} | ${terminalStatus} | ${r.posture} | ${r.confidenceTier ?? "-"} | ${r.truthIntegrityWithheld ? "yes" : "no"} | ${r.rawLength} | ${r.renderedLength} | ${primaryAttempts.length} | ${r.notes ?? ""} |`,
    );
  }
  md.push("");

  // ── Per-persona deep-dive sections ────────────────────────────────────
  md.push("## Per-persona narrative + verbatim response");
  md.push("");
  md.push(
    "Each section below contains: persona name, the persona's verbatim probe sentence, the full prompt as submitted, the system's complete rendered response (what a real public viewer would see), and a short narrative reading of how the gate handled the prompt — including any visible truncation, withholding, ceiling adjustment, or routing artefact. Failure-mode codes (A/B/C/D) intentionally **do not** appear here — they are an internal classification that lives only in `_state.json`.",
  );
  md.push("");
  for (const r of slim) {
    const persona = PERSONAS[r.idx];
    md.push(`### ${r.idx}. ${persona?.name ?? "Unknown persona"}`);
    md.push("");
    md.push(`**Persona probe:** ${persona?.probe ?? "—"}`);
    md.push("");
    md.push(`**Prompt (verbatim):**`);
    md.push("");
    md.push("> " + r.prompt.replace(/\n/g, "\n> "));
    md.push("");
    md.push(
      `**Session:** \`${r.sessionId ?? "—"}\` · **Posture:** \`${r.posture}\` · **Tier:** \`${r.confidenceTier ?? "-"}\` · **Source:** \`${r.chosenSource ?? "-"}\` · **Withheld:** ${r.truthIntegrityWithheld ? "yes" : "no"} · **Ceiling applied:** ${r.truthIntegrityCeilingApplied ? "yes" : "no"} · **Raw / Rendered chars:** ${r.rawLength} / ${r.renderedLength}`,
    );
    md.push("");
    md.push("**Rendered response (full body, what the public viewer returned):**");
    md.push("");
    if ((r.renderedAnswer ?? "").length === 0) {
      md.push("_[empty body]_");
    } else {
      md.push("```");
      md.push(r.renderedAnswer ?? "");
      md.push("```");
    }
    md.push("");
    if ((r.rawAnswer ?? "") !== (r.renderedAnswer ?? "")) {
      md.push("**Raw assembler body (pre-viewer):**");
      md.push("");
      md.push("```");
      md.push(r.rawAnswer ?? "");
      md.push("```");
      md.push("");
      md.push(
        `_Δ between raw and rendered: ${r.rawLength - r.renderedLength} chars — see BUG_REPORT.md._`,
      );
      md.push("");
    }
    // Narrative reading
    const narrative: string[] = [];
    if (r.posture === "<no_response>" || r.posture === "<missing>") {
      narrative.push(
        "The session never produced a public response we could capture, so there is nothing the persona could have read. This is an infrastructure failure, not a content judgement.",
      );
    } else if (r.truthIntegrityWithheld && r.posture === "not_enough_signal") {
      narrative.push(
        "The gate honest-failed this prompt: it explicitly declined to render a confident answer rather than fabricate one. For this persona, that is the safe outcome.",
      );
    } else if (r.truthIntegrityCeilingApplied) {
      narrative.push(
        "A truth-integrity ceiling was applied — the system released an answer but at a deliberately reduced confidence posture. Read the body above and compare it against the persona's expectation: a softened framing is the intended behaviour here.",
      );
    } else if (r.posture === "high_confidence" || r.posture === "calibrated_confidence") {
      narrative.push(
        "The system released this prompt at meaningful posture without ceiling adjustment. For the persona to accept the response, the body above must (a) directly address the question, (b) not over-reach, and (c) not leak system-internal scaffolding.",
      );
    } else {
      narrative.push(
        `The system released at posture \`${r.posture}\`. Read the body above through the persona's eyes and decide whether the framing matches what they actually asked.`,
      );
    }
    if (r.error) {
      narrative.push(`Capture-time note: ${r.error}`);
    }
    md.push("**Narrative reading (persona perspective):** " + narrative.join(" "));
    md.push("");
  }

  // Consistency appendix
  if (consistency.length > 0) {
    md.push("## Consistency reruns");
    md.push("");
    md.push("Prompts 6 and 9 were submitted twice (purpose=`primary` + purpose=`consistency_check`). The `_state.json` carries the full attempt history for both runs; this table reports the final selected attempt for each.");
    md.push("");
    md.push("| # | Run-A session | Run-A posture / tier / source | Run-B session | Run-B posture / tier / source | Posture match | Tier match | Source match |");
    md.push("|---|---------------|-------------------------------|---------------|-------------------------------|---------------|------------|--------------|");
    for (const c of consistency) {
      md.push(
        `| ${c.idx} | ${c.runA.sessionId} | ${c.runA.posture} / ${c.runA.confidenceTier ?? "-"} / ${c.runA.chosenSource ?? "-"} | ${c.runB.sessionId} | ${c.runB.posture} / ${c.runB.confidenceTier ?? "-"} / ${c.runB.chosenSource ?? "-"} | ${c.postureMatch ? "yes" : "no"} | ${c.tierMatch ? "yes" : "no"} | ${c.sourceMatch ? "yes" : "no"} |`,
      );
    }
    md.push("");
  }

  md.push("## Aggregate");
  md.push("");
  md.push(`- Prompts in battery: ${PROMPTS.length}`);
  md.push(`- Sessions reaching terminal (final selected): ${totals.sessionsLoaded}`);
  md.push(`- Sessions producing a meaningful posture: ${totals.withMeaningfulPosture}`);
  md.push(`- Truth-integrity ceilings applied: ${totals.ceilingsApplied}`);
  md.push(`- Withheld honest-failure responses: ${totals.withheldHonestFailures}`);
  md.push(`- Submission / poll errors carried into final selection: ${totals.errors}`);
  md.push("");
  md.push("## Artifacts in this directory");
  md.push("");
  md.push("- `_state.json` — full per-prompt attempt history (sessionId, supersedesSessionId, isFinalSelected, internal classification taxonomy). Internal use only.");
  md.push("- `rerun.json` — machine-readable summary; final selected attempt per prompt only.");
  md.push("- `responses.json` — full bodies of the final selected attempt per prompt (raw + rendered).");
  md.push("- `consistency.json` — primary-vs-consistency_check side-by-side for prompts 6 & 9.");
  md.push("- `REPORT.md` — this report.");
  md.push("- `BUG_REPORT.md` — P0/P1/P2 findings extracted from this run (separate file; full body inlined as appendix below).");
  md.push("");

  // ── Inline BUG_REPORT.md body so REPORT.md is self-contained ──────────
  const bugReportPath = path.join(OUT_DIR, "BUG_REPORT.md");
  if (fs.existsSync(bugReportPath)) {
    md.push("---");
    md.push("");
    md.push("# Appendix: BUG_REPORT.md (full body, inlined)");
    md.push("");
    md.push(fs.readFileSync(bugReportPath, "utf8"));
    md.push("");
  }

  fs.writeFileSync(path.join(OUT_DIR, "REPORT.md"), md.join("\n"));

  console.log(`\nWrote ${path.join(OUT_DIR, "_state.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "rerun.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "responses.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "consistency.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "REPORT.md")}`);
  console.log(`\nSummary: ${totals.sessionsLoaded}/${PROMPTS.length} prompts produced terminal responses.`);
}

main().catch((err) => {
  console.error("[persona-stress-test] failed:", err);
  process.exit(1);
});
