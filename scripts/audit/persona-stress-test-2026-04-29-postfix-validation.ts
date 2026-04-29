/**
 * Task #1198 — Post-fix truth-integrity live validation.
 *
 * Re-runs the 10 canonical persona prompts (verbatim from #1164 / #1164-R)
 * plus a consistency rerun on prompts #6 and #9, then evaluates seven
 * post-fix assertions (A–G) against the captured truth-integrity surface
 * to confirm that Tasks #1193 (baseline separation), #1194 (canonical
 * extractor), #1196/#1197 (lint guards) hold end-to-end on a fresh build.
 *
 * Output (exports/persona-stress-postfix-validation-<timestamp>/):
 *   _state.json       — full per-prompt attempt history (failure modes, supersession chain)
 *   responses.json    — every captured terminal session (primary + consistency)
 *   rerun.json        — per-prompt final selection (machine-readable summary)
 *   consistency.json  — run-A vs run-B side-by-side for prompts #6 and #9
 *   REPORT.md         — verdict + per-assertion evidence
 *   BUG_REPORT.md     — written ONLY if at least one assertion fails
 *
 * The harness uses the canonical extractor from `shared/protocol-answer.js`
 * (no inline `publicResponse.answer || protocolOutput || ...` chains here)
 * so the lint guards from Tasks #1196 / #1197 stay green.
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
import { storage } from "../../server/storage.js";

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
  process.env.PERSONA_OUTPUT_DIR ?? `exports/persona-stress-postfix-validation-${TIMESTAMP}`,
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

    // DB-side capture for assertion A's third leg, plus assertions D / F.
    // Read the row directly so the V2 envelope's `terminalOutcome.finalAnswer`
    // is sourced from the same column the live writers populate.
    try {
      const session = await storage.getSession(row.sessionId);
      if (session) {
        const ai = (session.adaptiveIntelligence as Record<string, unknown> | null) ?? null;
        const envelope = (ai && typeof ai === "object" && ai["terminalOutcome"]
          && typeof ai["terminalOutcome"] === "object")
          ? (ai["terminalOutcome"] as Record<string, unknown>)
          : null;
        row.terminalOutcomeFinalAnswer = envelope && typeof envelope["finalAnswer"] === "string"
          ? (envelope["finalAnswer"] as string)
          : null;
        row.dbSynthesizedOutput = (session.synthesizedOutput as string | null) ?? null;
        row.dbStandardOutput = (session.standardOutput as string | null) ?? null;
        row.dbPublicationState = (session.publicationState as string | null) ?? null;
        row.dbPublicationReasonCode = (session.publicationReasonCode as string | null) ?? null;
      } else {
        row.error = ((row.error ?? "") + " | db_capture: session not found").trim();
      }
    } catch (err) {
      row.error = ((row.error ?? "") + " | db_capture: " + (err as Error).message).trim();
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
type AssertionStatus = "PASS" | "FAIL" | "INDETERMINATE";
type AssertionResult = {
  id: "A" | "B" | "C" | "D" | "E" | "F" | "G";
  name: string;
  /** Tri-state: PASS = invariant verifiably held; FAIL = invariant verifiably broken;
   *  INDETERMINATE = could not check (slot empty, viewer fetch returned 403, etc).
   *  Only PASS counts toward go/no-go; INDETERMINATE is reported separately. */
  status: AssertionStatus;
  /** Convenience boolean — TRUE iff status === "PASS". FAIL and INDETERMINATE both → false.
   *  Kept for backwards-compatible REPORT generation; new code should consult `status`. */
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

  const invite = await resolveInvite();
  fs.writeFileSync(INVITE_PATH, JSON.stringify(invite, null, 2));
  console.log(`[postfix] target=${QA_BASE_URL} invite=${invite.code} source=${invite.source} remaining≈${invite.remainingUsesAtStartup ?? "?"} budget≥${invite.budgetMin}`);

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

  // Verdict rules (architect feedback Task #1198):
  //   GO        — zero FAILs AND every assertion id has ≥1 PASS row across all
  //               captured sessions (true proof exists for each invariant).
  //   PARTIAL   — zero FAILs, but at least one assertion id has only
  //               INDETERMINATE rows (we couldn't actually exercise the
  //               invariant on this run — typically because /view returned
  //               403 for every captured session). Treated as NO-GO for
  //               truth-integrity sign-off but the failed/withheld surface
  //               IS demonstrably correct (D is the binding contract there).
  //   NO-GO     — at least one FAIL.
  const ASSERTION_IDS: ReadonlyArray<AssertionResult["id"]> = ["A", "B", "C", "D", "E", "F", "G"];
  const passByAssertion = new Map<string, number>();
  const failByAssertion = new Map<string, number>();
  const indetByAssertion = new Map<string, number>();
  for (const id of ASSERTION_IDS) {
    passByAssertion.set(id, allWithG.filter((a) => a.id === id && a.status === "PASS").length);
    failByAssertion.set(id, allWithG.filter((a) => a.id === id && a.status === "FAIL").length);
    indetByAssertion.set(id, allWithG.filter((a) => a.id === id && a.status === "INDETERMINATE").length);
  }
  // An assertion is "exercised" if there is at least one PASS row for it.
  // An assertion is "applicable" if there is at least one PASS or FAIL row
  // (i.e., we had enough captured data to evaluate it on at least one session).
  const unexercisedAssertions = ASSERTION_IDS.filter(
    (id) => (passByAssertion.get(id) ?? 0) === 0 && (failByAssertion.get(id) ?? 0) === 0 && (indetByAssertion.get(id) ?? 0) > 0,
  );
  const failingAssertions = ASSERTION_IDS.filter((id) => (failByAssertion.get(id) ?? 0) > 0);
  const overallPass = failures.length === 0 && unexercisedAssertions.length === 0;
  const partialOK = failures.length === 0 && unexercisedAssertions.length > 0;
  const verdictLabel = overallPass ? "PASS" : partialOK ? "PARTIAL" : "FAIL";
  const goLabel = overallPass ? "GO" : partialOK ? "PARTIAL (NO-GO for full sign-off)" : "NO-GO";

  // ── REPORT.md ─────────────────────────────────────────────────────────
  const md: string[] = [];
  md.push("# Task #1198 — Post-Fix Truth-Integrity Live Validation");
  md.push("");
  md.push(`Run started: ${state.startedAt}`);
  md.push(`Run completed: ${state.completedAt ?? "—"}`);
  md.push(`Output dir: \`${path.relative(process.cwd(), OUT_DIR)}/\``);
  md.push(`Live target: \`${QA_BASE_URL}\``);
  md.push(`Invite code: \`${(invite.code ?? "????").slice(0, 4)}…\` (source: \`${invite.source}\`, ${MAX_ATTEMPTS}-attempt budget per prompt, batch size ≥ ${PERSONA_BUDGET})`);
  md.push("");
  md.push("## Verdict");
  md.push("");
  md.push(`**Overall: ${verdictLabel}** — ${passes.length} PASS · ${failures.length} FAIL · ${indeterminates.length} INDETERMINATE (out of ${allWithG.length} assertion checks across ${perPrompt.length} captured sessions + ${assertionGResults.length} consistency comparisons)`);
  md.push("");
  md.push("This run validates Tasks #1193 (baseline separation), #1194 (canonical extractor `shared/protocol-answer.js`), and #1196 / #1197 (lint guards) end-to-end against a freshly-built deployment by replaying the canonical 10 persona prompts from #1164 / #1164-R, capturing the full truth-integrity surface for each terminal session, and evaluating seven post-fix assertions A–G against those captures.");
  md.push("");
  md.push("**Verdict semantics:**");
  md.push("- **PASS** = invariant verifiably held on at least one captured session (byte-level evidence in `responses.json`).");
  md.push("- **FAIL** = invariant verifiably broken (definitive regression).");
  md.push("- **INDETERMINATE** = the invariant could not be checked on this row because the data needed (typically `/view` payload) was not capturable — most commonly because the public viewer correctly returned 403 for a failed/withheld session. INDETERMINATE is _not_ counted toward go/no-go; an assertion with **only** INDETERMINATE rows is treated as unexercised, which downgrades the verdict to PARTIAL.");
  md.push("");
  md.push("## Verdict on the seven post-fix questions");
  md.push("");
  const verdict = (id: AssertionResult["id"]) => {
    const p = passByAssertion.get(id) ?? 0;
    const f = failByAssertion.get(id) ?? 0;
    const i = indetByAssertion.get(id) ?? 0;
    if (f > 0) return `**FAIL** (${f} of ${p + f + i} rows broke the invariant)`;
    if (p > 0 && i === 0) return `**PASS** (${p}/${p} rows verified)`;
    if (p > 0 && i > 0) return `**PASS** (${p} verified, ${i} indeterminate — invariant holds where checkable)`;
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
    md.push("All seven invariants are demonstrably holding on the live system: every assertion has at least one PASS row with byte-level evidence, and zero FAILs were observed.");
  } else if (partialOK) {
    md.push(`Zero FAILs were observed. However, ${unexercisedAssertions.length} assertion(s) (${unexercisedAssertions.map((id) => `**${id}**`).join(", ")}) had **only INDETERMINATE rows** — the invariant could not be exercised on this run because the data needed to evaluate it was not capturable (typically because every captured session ended in \`publication_state ∈ {failed, withheld}\` and the public viewer correctly returned 403, leaving only DB-side terminalOutcome.finalAnswer for inspection). The failed/withheld surface IS demonstrably correct (D is the binding contract there and PASSed). The success/published surface was not exercised on this environment; re-run in an environment where the phase classifier produces published terminals to fully discharge the unexercised assertions.`);
  } else {
    md.push(`At least one assertion FAILed (${failingAssertions.map((id) => `**${id}**`).join(", ")}) — the live system has regressed against the contracts established by Tasks #1193 / #1194 / #1196 / #1197. See \`BUG_REPORT.md\` for the failure trail.`);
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
  md.push(`- Assertion checks INDETERMINATE (could not verify): ${indeterminates.length}`);
  md.push("");
  md.push("**Per-assertion breakdown (P=PASS, F=FAIL, I=INDETERMINATE):**");
  md.push("");
  md.push("| Assertion | PASS | FAIL | INDETERMINATE | Status |");
  md.push("|-----------|------|------|---------------|--------|");
  for (const id of ASSERTION_IDS) {
    const p = passByAssertion.get(id) ?? 0;
    const f = failByAssertion.get(id) ?? 0;
    const i = indetByAssertion.get(id) ?? 0;
    const st = f > 0 ? "FAIL" : p > 0 ? "PASS" : i > 0 ? "INDETERMINATE" : "N/A";
    md.push(`| ${id} | ${p} | ${f} | ${i} | ${st} |`);
  }
  md.push("");
  md.push("## Artifacts in this directory");
  md.push("");
  md.push("- `_state.json` — full per-prompt attempt history (failure modes, supersession chain). Internal use only.");
  md.push("- `_invite.json` — invite-code provenance.");
  md.push("- `rerun.json` — machine-readable per-prompt summary (final selected primary).");
  md.push("- `responses.json` — every captured terminal session (primary + consistency) with full bodies and metadata.");
  md.push("- `consistency.json` — run-A vs run-B side-by-side for prompts #6 and #9.");
  md.push("- `REPORT.md` — this report.");
  md.push(`- \`BUG_REPORT.md\` — ${failures.length === 0 ? "**not written** (no assertion FAILures; INDETERMINATE rows do not generate bug entries)" : "list of FAILed assertions with evidence"}.`);
  md.push("");

  fs.writeFileSync(path.join(OUT_DIR, "REPORT.md"), md.join("\n"));

  // ── BUG_REPORT.md (only on definite FAIL — not on INDETERMINATE) ──────
  // Architect feedback: BUG_REPORT documents verifiable regressions only.
  // PARTIAL verdict (zero FAILs but unexercised assertions) is reported in
  // REPORT.md verdict section, not as a bug.
  if (failures.length > 0) {
    const bug: string[] = [];
    bug.push("# Task #1198 — Post-Fix Validation Bug Report");
    bug.push("");
    bug.push(`Run completed: ${state.completedAt ?? "—"}`);
    bug.push(`Live target: \`${QA_BASE_URL}\``);
    bug.push("");
    bug.push("This file is written **only when at least one of the seven post-fix assertions definitively FAILed** (status === \"FAIL\"). Its presence is itself a signal that the live system has regressed against the contracts established by Tasks #1193 / #1194 / #1196 / #1197. INDETERMINATE rows (where the invariant could not be checked due to missing data) are NOT bugs and are reported in the main REPORT.md verdict section instead.");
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
    bug.push("All evidence rows reference session IDs that are present in `responses.json` (full bodies + metadata) and `_state.json` (full attempt history). Re-querying the same session via `/api/public/session/<id>/view` should reproduce the same captured byte-level surface (subject to viewer ownership).");
    bug.push("");
    fs.writeFileSync(path.join(OUT_DIR, "BUG_REPORT.md"), bug.join("\n"));
  } else {
    // Defensive: ensure no stale BUG_REPORT.md from a prior run lingers.
    const stale = path.join(OUT_DIR, "BUG_REPORT.md");
    if (fs.existsSync(stale)) fs.unlinkSync(stale);
  }

  console.log(`\nWrote ${path.join(OUT_DIR, "_state.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "rerun.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "responses.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "consistency.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "REPORT.md")}`);
  if (failures.length > 0) console.log(`Wrote ${path.join(OUT_DIR, "BUG_REPORT.md")}`);
  console.log(
    `\nVerdict: ${verdictLabel} — ${passes.length} PASS / ${failures.length} FAIL / ${indeterminates.length} INDETERMINATE (${allWithG.length} total assertion checks). Final go/no-go: ${goLabel}.`,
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
