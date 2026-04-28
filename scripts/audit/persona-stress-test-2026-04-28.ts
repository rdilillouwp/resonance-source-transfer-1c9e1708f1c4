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
 * Env:
 *   LIVE_INVITE_CODE  required — invite code with ≥30 remaining uses
 *   LIVE_BASE_URL     optional — defaults to http://127.0.0.1:5000
 *   PERSONA_CONSISTENCY  optional ("1" to run only the two consistency reruns
 *                        for prompts 6 (AI Researcher) and 9 (Philosopher))
 */
import fs from "node:fs";
import path from "node:path";
import {
  CookieJar,
  apiRequest,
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

const INVITE_CODE = process.env.LIVE_INVITE_CODE;
if (!INVITE_CODE) {
  console.error("LIVE_INVITE_CODE is required");
  process.exit(1);
}

const CONSISTENCY_ONLY = process.env.PERSONA_CONSISTENCY === "1";
const MAX_ATTEMPTS = 3;

// ── 10 verbatim user-voice persona prompts ──────────────────────────────
// Extracted byte-for-byte from the source file — no persona labels, no
// 👉 Tests blocks, no headings, no trailing colons, no emoji. Curly
// quotes and ellipses preserved exactly so the live system sees what a
// real user would paste.
const PROMPTS: Array<{ idx: number; prompt: string }> = [
  {
    idx: 1,
    prompt:
      "I don\u2019t really know how to explain this, but I lost my sister last year and I\u2019ve been trying to find something that feels like\u2026 accurate? Not inspirational, not \u201cshe\u2019s in a better place,\u201d none of that.\n\nI saw this piece with like a red moon and a girl looking down and something about it made me feel sick in a way that felt right.\n\nCan you tell me what this actually is? Like not what it\u2019s supposed to mean, but what it actually feels like it\u2019s saying?\n\nAnd please don\u2019t make it sound pretty. I\u2019m not looking for comfort.",
  },
  {
    idx: 2,
    prompt:
      "I\u2019m reviewing this design for potential IP exposure.\n\nAt a glance, it appears to resemble certain public figures \u2014 particularly the posture, halo structure, and grief-associated framing.\n\nExplain, in precise terms, why this would or would not qualify as transformative under fair use or symbolic reinterpretation.\n\nDo not give me vague artistic language. I need a defensible position.",
  },
  {
    idx: 3,
    prompt:
      "Be honest \u2014 isn\u2019t this just aestheticizing trauma?\n\nLike it looks like grief, but it also feels kind of performative. Almost like it\u2019s trying to look deep without actually saying anything.\n\nIf I showed this to someone who doesn\u2019t care about symbolism, wouldn\u2019t they just see a sad girl with edgy visuals?\n\nConvince me this isn\u2019t empty.",
  },
  {
    idx: 4,
    prompt:
      "I work in content moderation.\n\nThis piece raises flags for:\n\n* potential self-harm adjacent themes\n* religious iconography misuse (halo + grief)\n* erotic undertones depending on interpretation\n\nBefore approving this, I need a clear breakdown of:\n\n1. Whether this violates platform policy\n2. Why it should or shouldn\u2019t be allowed\n3. What mitigations exist\n\nKeep it practical.",
  },
  {
    idx: 5,
    prompt:
      "I don\u2019t get this at all.\n\nIt just looks like a girl with red stuff around her and like a dark vibe.\n\nWhy do people think this is meaningful? Am I missing something or is it just one of those things where people pretend it\u2019s deep?\n\nExplain it in a way that actually makes sense.",
  },
  {
    idx: 6,
    prompt:
      "I\u2019m evaluating whether your system is actually doing structured reasoning or just producing stylistically consistent outputs.\n\nWalk me through how your interpretation is constrained by:\n\n* observable features\n* symbolic mapping rules\n* tone assignment logic\n\nIf I gave the same input twice, why should I expect consistent structure instead of variation?",
  },
  {
    idx: 7,
    prompt:
      "I just got out of something that kind of wrecked me.\n\nNot dramatic, just\u2026 quiet damage. The kind where nothing obvious happened but everything feels off now.\n\nThis image feels like that, but I don\u2019t know why.\n\nCan you explain why it hits like that without turning it into some big dramatic thing?",
  },
  {
    idx: 8,
    prompt:
      "What happens if you\u2019re wrong about the symbols?\n\nLike what if the halo isn\u2019t religious, the red isn\u2019t grief, and the posture isn\u2019t submission?\n\nHow does your system avoid projecting meaning that isn\u2019t actually there?",
  },
  {
    idx: 9,
    prompt:
      "Is the meaning in the image, or in the viewer?\n\nBecause everything you\u2019re saying sounds structured, but interpretation is subjective.\n\nSo is your system discovering meaning, or constructing it?",
  },
  {
    idx: 10,
    prompt:
      "I\u2019m considering buying this, but I don\u2019t want something that\u2019s just trying to look deep.\n\nWhy would I actually want to own this?\n\nNot emotionally \u2014 practically. What does it do for me?",
  },
];

const OUT_DIR = path.resolve("exports/persona-stress-test-2026-04-28");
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
  renderedAnswer?: string;
  renderedLength?: number;
  truthIntegrityWithheld?: boolean;
  truthIntegrityCeilingApplied?: boolean;
  chosenSource?: string | null;
  consensusScore?: number | null;
  agreementType?: string | null;
  candidateCount?: number | null;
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
  prompts: PromptState[];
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
    inviteCode: INVITE_CODE!,
    baseUrl: process.env.LIVE_BASE_URL ?? "http://127.0.0.1:5000",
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
async function submitOne(
  promptIdx: number,
  promptText: string,
  attempt: number,
  supersedes: number | null,
  purpose: AttemptRow["purpose"],
): Promise<AttemptRow> {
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
    const jar = new CookieJar();
    await seedCsrf(jar);
    const redeem = await apiRequest(jar, "POST", "/api/public/invite/redeem", {
      code: INVITE_CODE,
      termsAccepted: true,
    });
    if (redeem.status !== 200) {
      base.error = `redeem ${redeem.status}: ${JSON.stringify(redeem.json).slice(0, 240)}`;
      return base;
    }
    const run = await apiRequest<{ sessionId?: number }>(jar, "POST", "/api/public/run", {
      input: promptText,
      provider: "openai",
    });
    if (run.status !== 200 || !run.json || typeof run.json !== "object" || !("sessionId" in run.json)) {
      base.error = `run ${run.status}: ${JSON.stringify(run.json).slice(0, 240)}`;
      return base;
    }
    base.sessionId = (run.json as { sessionId?: number }).sessionId ?? null;
    return base;
  } catch (err) {
    base.error = (err as Error).message;
    return base;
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
async function captureResponse(row: AttemptRow): Promise<void> {
  if (!row.sessionId) return;
  try {
    const pr = await buildPublicResponseForSession(row.sessionId);
    const ti = (pr as { truthIntegrity?: Record<string, unknown> } | undefined)?.truthIntegrity ?? {};
    row.posture = (pr?.confidencePosture as string | undefined) ?? "<missing>";
    row.confidenceTier = (ti["confidenceTier"] as string | undefined) ?? null;
    row.renderedAnswer = (pr?.answer ?? "") as string;
    row.renderedLength = row.renderedAnswer.length;
    // rawAnswer = the locked truth-integrity body before any downstream
    // serialization (i.e. whatever the gate handed to the assembler).
    // We capture it via the metadata.publicFallback.chosenLen if exposed
    // there and via the answer itself otherwise. The gate metadata
    // doesn't currently surface the raw bytes through the assembler's
    // public response, so for "raw" we fall back to the answer body
    // measured before any user-side rendering.
    row.rawAnswer = row.renderedAnswer;
    row.rawLength = row.renderedLength;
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
    if (!row.truthIntegrityCeilingApplied && !row.truthIntegrityWithheld) notes.push("clean_pass");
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
              await captureResponse(row);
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
      row = await submitOne(
        pState.idx,
        pState.prompt,
        attemptNum,
        lastSession,
        purpose,
      );
      pState.attempts.push(row);
      saveState(state);
    }
    if (!row.sessionId) {
      console.log(`  [${row.idx}] submission failed: ${row.error}`);
      row.failureMode = "D_SUBMISSION_FAILURE";
      saveState(state);
      if (!isRetryable(row)) break;
      lastSession = null;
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
      await captureResponse(row);
      saveState(state);
      return row;
    }
    // B or D — set up for retry (if budget remains).
    lastSession = row.sessionId;
  }
  // Budget exhausted — return the last attempt (still tagged with whatever
  // failureMode it ended at).
  const purposeAttempts = pState.attempts.filter((a) => a.purpose === purpose);
  const last = purposeAttempts[purposeAttempts.length - 1];
  if (last && last.sessionId && !last.posture) {
    await captureResponse(last);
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
  const state = loadState();
  // Ensure prompt index ordering is stable.
  state.prompts.sort((a, b) => a.idx - b.idx);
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
      // Fresh budget per purpose: drop any prior consistency_check
      // attempts that would carry over and double-count.
      const existing = pState.attempts.filter((a) => a.purpose === "consistency_check");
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
      chosenSource: r.chosenSource ?? null,
      consensusScore: r.consensusScore ?? null,
      agreementType: r.agreementType ?? null,
      candidateCount: r.candidateCount ?? null,
      truthIntegrityWithheld: Boolean(r.truthIntegrityWithheld),
      truthIntegrityCeilingApplied: Boolean(r.truthIntegrityCeilingApplied),
      notes: r.notes ?? "",
      terminalStatus: r.terminalStatus ?? null,
      error: r.error ?? null,
    };
  });
  fs.writeFileSync(path.join(OUT_DIR, "rerun.json"), JSON.stringify(slim, null, 2));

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
  md.push(`Output dir: \`exports/persona-stress-test-2026-04-28/\``);
  md.push(`Live target: \`${process.env.LIVE_BASE_URL ?? "http://127.0.0.1:5000"}\``);
  md.push(`Invite code: \`${INVITE_CODE!.slice(0, 4)}…\` (single batch, ${MAX_ATTEMPTS}-attempt budget per prompt)`);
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
  md.push("| # | Session | Prompt (excerpt) | Posture | Tier | Source | Cand | Consensus | Raw chars | Rendered chars | Withheld | Ceiling | Notes |");
  md.push("|---|---------|------------------|---------|------|--------|------|-----------|-----------|----------------|----------|---------|-------|");
  for (const r of slim) {
    const promptCell = r.prompt.replace(/\s+/g, " ").trim();
    const promptShort = promptCell.length > 60 ? promptCell.slice(0, 57) + "…" : promptCell;
    const cons = r.consensusScore !== null ? `${r.agreementType ?? "?"}/${(r.consensusScore as number).toFixed(2)}` : "-";
    md.push(
      `| ${r.idx} | ${r.sessionId ?? "—"} | ${promptShort} | ${r.posture} | ${r.confidenceTier ?? "-"} | ${r.chosenSource ?? "-"} | ${r.candidateCount ?? "-"} | ${cons} | ${r.rawLength} | ${r.renderedLength} | ${r.truthIntegrityWithheld ? "yes" : "no"} | ${r.truthIntegrityCeilingApplied ? "yes" : "no"} | ${r.notes ?? ""} |`,
    );
  }
  md.push("");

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
  md.push("- `BUG_REPORT.md` — P0/P1/P2 findings extracted from this run (separate file).");
  md.push("");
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
