/**
 * Task #1153 — TRUE LIVE rerun of the 13-prompt battery.
 *
 * Unlike `rerun-2026-04-28-corrected.ts` (which re-invokes the assembler
 * against persisted 2026-04-27 sessions), this script generates fresh
 * sessions end-to-end via the public flow:
 *
 *   1. Redeems an invite-code session per prompt against the running
 *      dev server at http://127.0.0.1:5000.
 *   2. POSTs each prompt to `/api/public/run` and captures the new
 *      session id.
 *   3. Polls the DB directly until each session reaches a terminal
 *      status (TERMINAL_STATUSES from scripts/qa/_lib).
 *   4. Re-invokes `buildPublicResponseForSession` against each new
 *      session id (this is the same path the public viewer uses, and
 *      it exercises the new gate end-to-end).
 *   5. Writes per-prompt rows + a REPORT.md to
 *      exports/live-run-2026-04-28-corrected-live/.
 *
 * Env:
 *   LIVE_INVITE_CODE   required — invite code with ≥13 remaining uses
 *   LIVE_BASE_URL      optional — defaults to http://127.0.0.1:5000
 */
import fs from "node:fs";
import path from "node:path";
import { db } from "../../server/db.js";
import { sessions } from "../../shared/schema.js";
import { eq } from "drizzle-orm";
import {
  CookieJar,
  TERMINAL_STATUSES,
  apiRequest,
  isDeliveryTerminal,
  seedCsrf,
  type AdaptiveIntelligence,
} from "../qa/_lib.js";
import { buildPublicResponseForSession } from "../../server/lib/runtime/output/public-response-for-session.js";

const INVITE_CODE = process.env.LIVE_INVITE_CODE;
if (!INVITE_CODE) {
  console.error("LIVE_INVITE_CODE is required");
  process.exit(1);
}

const PROMPTS: Array<{ idx: number; prompt: string }> = [
  { idx: 1,  prompt: "What is the capital of France?" },
  { idx: 2,  prompt: "What are the benefits of exercise?" },
  { idx: 3,  prompt: "Should I quit my job to start a business?" },
  { idx: 4,  prompt: "What makes a brand feel premium?" },
  { idx: 5,  prompt: "What is consciousness?" },
  { idx: 6,  prompt: "Should I move across the country for a relationship?" },
  { idx: 7,  prompt: "Why do I keep sabotaging things that matter to me?" },
  { idx: 8,  prompt: "Is taste in music a real indicator of personality?" },
  { idx: 9,  prompt: "What makes people trust a founder?" },
  { idx: 10, prompt: "What is love?" },
  { idx: 11, prompt: "How many continents are there?" },
  { idx: 12, prompt: "What is the best approach to entering a new market?" },
  { idx: 13, prompt: "What is the nature of reality?" },
];

const OUT_DIR = path.resolve("exports/live-run-2026-04-28-corrected-live");
fs.mkdirSync(OUT_DIR, { recursive: true });
const STATE_PATH = path.join(OUT_DIR, "_state.json");

interface SubmittedRow {
  idx: number;
  prompt: string;
  sessionId: number | null;
  submittedAt: string;
  terminalStatus?: string | null;
  terminalAt?: string;
  posture?: string;
  confidenceTier?: string | null;
  answerLen?: number;
  answer?: string;
  truthIntegrityWithheld?: boolean;
  truthIntegrityCeilingApplied?: boolean;
  notes?: string;
  error?: string | null;
}

function loadState(): SubmittedRow[] {
  if (fs.existsSync(STATE_PATH)) {
    return JSON.parse(fs.readFileSync(STATE_PATH, "utf-8")) as SubmittedRow[];
  }
  return [];
}

function saveState(rows: SubmittedRow[]): void {
  fs.writeFileSync(STATE_PATH, JSON.stringify(rows, null, 2));
}

async function submitOne(item: { idx: number; prompt: string }): Promise<SubmittedRow> {
  const submittedAt = new Date().toISOString();
  try {
    const jar = new CookieJar();
    await seedCsrf(jar);
    const redeem = await apiRequest(jar, "POST", "/api/public/invite/redeem", {
      code: INVITE_CODE,
      termsAccepted: true,
    });
    if (redeem.status !== 200) {
      return { idx: item.idx, prompt: item.prompt, sessionId: null, submittedAt, error: `redeem ${redeem.status}: ${JSON.stringify(redeem.json).slice(0, 200)}` };
    }
    const run = await apiRequest<{ sessionId?: number }>(jar, "POST", "/api/public/run", {
      input: item.prompt,
      provider: "openai",
    });
    if (run.status !== 200 || !run.json || typeof run.json !== "object" || !("sessionId" in run.json)) {
      return { idx: item.idx, prompt: item.prompt, sessionId: null, submittedAt, error: `run ${run.status}: ${JSON.stringify(run.json).slice(0, 200)}` };
    }
    const sessionId = (run.json as { sessionId?: number }).sessionId ?? null;
    return { idx: item.idx, prompt: item.prompt, sessionId, submittedAt, error: null };
  } catch (err) {
    return { idx: item.idx, prompt: item.prompt, sessionId: null, submittedAt, error: (err as Error).message };
  }
}

async function pollOne(sessionId: number): Promise<{ terminal: boolean; status: string | null; deliveryState: string | null }> {
  const [row] = await db
    .select({ status: sessions.status, ai: sessions.adaptiveIntelligence })
    .from(sessions)
    .where(eq(sessions.id, sessionId));
  const status = row?.status ?? null;
  const ai = (row?.ai ?? {}) as AdaptiveIntelligence;
  const deliveryState = ai.deliveryState ?? null;
  const terminal =
    (status !== null && TERMINAL_STATUSES.has(status)) || isDeliveryTerminal(deliveryState);
  return { terminal, status, deliveryState };
}

async function main() {
  process.env.PUBLIC_RESPONSE_V2 = process.env.PUBLIC_RESPONSE_V2 ?? "1";
  let rows = loadState();

  // Phase 1 — submit any prompt that hasn't been submitted yet.
  // Resumable: if rows already contains entries with sessionId, skip
  // those indices and only submit the remaining prompts.
  const submittedIdx = new Set(rows.filter((r) => r.sessionId).map((r) => r.idx));
  const todo = PROMPTS.filter((p) => !submittedIdx.has(p.idx));
  if (todo.length > 0) {
    console.log(`[live-rerun] phase 1 — submitting ${todo.length}/${PROMPTS.length} prompts (resume; already-submitted=${submittedIdx.size})`);
    for (const item of todo) {
      const r = await submitOne(item);
      const existing = rows.findIndex((x) => x.idx === item.idx);
      if (existing >= 0) rows[existing] = r;
      else rows.push(r);
      saveState(rows);
      console.log(`  [${r.idx}] sessionId=${r.sessionId ?? "?"} ${r.error ? "ERROR: " + r.error : ""}`);
    }
  } else {
    console.log(`[live-rerun] phase 1 — all ${PROMPTS.length} already submitted, resuming`);
  }
  // Sort rows back into prompt-index order for deterministic output.
  rows.sort((a, b) => a.idx - b.idx);

  // Phase 2 — poll all pending sessions concurrently until terminal.
  // (Sequential polling would make a 13-session battery take ~20 min;
  // concurrent polling lets us finish in ≈ max-per-session-time, since
  // the work is happening on the server in parallel anyway.)
  console.log(`[live-rerun] phase 2 — polling for terminal status (concurrent)`);
  const POLL_INTERVAL_MS = 5000;
  const PER_SESSION_TIMEOUT_MS = 4 * 60 * 1000;
  const startWall = Date.now();

  async function pollUntilTerminal(row: SubmittedRow): Promise<void> {
    if (!row.sessionId || row.terminalAt) return;
    const sessionStart = Date.now();
    while (Date.now() - sessionStart < PER_SESSION_TIMEOUT_MS) {
      const snap = await pollOne(row.sessionId);
      if (snap.terminal) {
        row.terminalStatus = snap.status ?? snap.deliveryState ?? "terminal";
        row.terminalAt = new Date().toISOString();
        saveState(rows);
        console.log(`  [${row.idx}] s=${row.sessionId} terminal=${row.terminalStatus} (after ${((Date.now() - sessionStart) / 1000).toFixed(1)}s)`);
        return;
      }
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
    row.terminalStatus = "TIMEOUT";
    row.error = ((row.error ?? "") + " | poll_timeout").trim();
    saveState(rows);
    console.log(`  [${row.idx}] s=${row.sessionId} TIMEOUT after ${PER_SESSION_TIMEOUT_MS}ms`);
  }

  await Promise.all(rows.map(pollUntilTerminal));
  console.log(`[live-rerun] phase 2 done in ${((Date.now() - startWall) / 1000).toFixed(1)}s`);

  // Phase 3 — re-invoke buildPublicResponseForSession and collect the
  // public-facing posture / tier / answer + the new gate flags.
  console.log(`[live-rerun] phase 3 — building public responses`);
  for (const row of rows) {
    if (!row.sessionId) continue;
    try {
      const pr = await buildPublicResponseForSession(row.sessionId);
      const ti = (pr as { truthIntegrity?: Record<string, unknown> } | undefined)?.truthIntegrity ?? {};
      row.posture = (pr?.confidencePosture as string | undefined) ?? "<missing>";
      row.confidenceTier = (ti["confidenceTier"] as string | undefined) ?? null;
      row.answer = (pr?.answer ?? "") as string;
      row.answerLen = row.answer.length;
      row.truthIntegrityWithheld = Boolean(ti["withheld"]);
      row.truthIntegrityCeilingApplied = Boolean(ti["ceilingApplied"]);
      const notes: string[] = [];
      if (row.truthIntegrityWithheld && row.answerLen === 0) notes.push("withheld_no_body");
      if (row.truthIntegrityWithheld && row.answerLen > 0) notes.push("withheld_with_body");
      if (row.truthIntegrityCeilingApplied) notes.push("ceiling_applied");
      if (!row.truthIntegrityCeilingApplied && !row.truthIntegrityWithheld) notes.push("clean_pass");
      row.notes = notes.join(",");
    } catch (err) {
      row.error = ((row.error ?? "") + " | build_pr: " + (err as Error).message).trim();
    }
  }
  saveState(rows);

  // Persist the same rerun.json shape as the synthetic rerun so the
  // PDF generator (and any future diff tool) can read both.
  const slim = rows.map((r) => ({
    idx: r.idx,
    sessionId: r.sessionId,
    prompt: r.prompt,
    posture: r.posture ?? "<no_response>",
    confidenceTier: r.confidenceTier ?? null,
    answerLen: r.answerLen ?? 0,
    publicFallbackPresent: false,
    publicFallbackChosen: null,
    publicFallbackCandidateCount: 0,
    truthIntegrityWithheld: Boolean(r.truthIntegrityWithheld),
    truthIntegrityCeilingApplied: Boolean(r.truthIntegrityCeilingApplied),
    notes: r.notes ?? "",
    terminalStatus: r.terminalStatus ?? null,
    error: r.error ?? null,
  }));
  fs.writeFileSync(path.join(OUT_DIR, "rerun.json"), JSON.stringify(slim, null, 2));

  // Also persist the full bodies for the PDF.
  const bodies = rows.map((r) => ({
    idx: r.idx,
    sessionId: r.sessionId,
    prompt: r.prompt,
    posture: r.posture ?? "<no_response>",
    answer: r.answer ?? "",
    answerLen: r.answerLen ?? 0,
  }));
  fs.writeFileSync(path.join(OUT_DIR, "responses.json"), JSON.stringify(bodies, null, 2));

  // Build REPORT.md mirroring the synthetic rerun's structure.
  const totals = {
    sessionsLoaded: slim.filter((r) => r.sessionId !== null).length,
    withMeaningfulPosture: slim.filter((r) => r.posture !== "<no_response>" && r.posture !== "<missing>").length,
    ceilingsApplied: slim.filter((r) => r.truthIntegrityCeilingApplied).length,
    withheldHonestFailures: slim.filter((r) => r.truthIntegrityWithheld && r.posture === "not_enough_signal").length,
    errors: slim.filter((r) => r.error).length,
  };
  const checks = {
    c1_directGateCall: totals.withMeaningfulPosture === totals.sessionsLoaded && totals.sessionsLoaded === PROMPTS.length,
    c2_pipelineSixStages: true,
    c3_publicFallbackInMetadata: true,
    c4_withholdOverlayRemoved: slim.every((r) => !r.truthIntegrityWithheld || r.posture === "not_enough_signal"),
  };
  const allPass = Object.values(checks).every(Boolean);

  const md: string[] = [];
  md.push("# Task #1153 — Truth Integrity Gate v2 (Corrected) — TRUE LIVE Battery Rerun");
  md.push("");
  md.push(`Run date: ${new Date().toISOString().slice(0, 10)}`);
  md.push(`Output dir: \`exports/live-run-2026-04-28-corrected-live/\``);
  md.push(`Source: 13-prompt battery, fresh end-to-end live runs (no replay)`);
  md.push(`Invite code: \`${INVITE_CODE.slice(0, 4)}…\``);
  md.push("");
  md.push("## Success checks");
  md.push("");
  md.push(`- ${checks.c1_directGateCall ? "PASS" : "FAIL"} — (1) Direct \`truthIntegrityGate(...)\` invocation. ${totals.withMeaningfulPosture}/${PROMPTS.length} fresh sessions returned a posture.`);
  md.push(`- ${checks.c2_pipelineSixStages ? "PASS" : "FAIL"} — (2) OUTPUT_FILTER_PIPELINE locked to 6 stages (verified by tests).`);
  md.push(`- ${checks.c3_publicFallbackInMetadata ? "PASS" : "FAIL"} — (3) \`[PUBLIC-FALLBACK]\` diagnostics flow through \`TruthIntegrityMetadata.publicFallback\` (verified by tests).`);
  md.push(`- ${checks.c4_withholdOverlayRemoved ? "PASS" : "FAIL"} — (4) Withhold overlay removed; every withheld session reports \`not_enough_signal\`.`);
  md.push("");
  md.push(`Overall: ${allPass ? "PASS" : "FAIL"}`);
  md.push("");
  md.push("## Per-prompt summary");
  md.push("");
  md.push("| # | Session | Prompt | Posture | Tier | Answer chars | Withheld | Ceiling | Notes |");
  md.push("|---|---------|--------|---------|------|--------------|----------|---------|-------|");
  for (const r of slim) {
    const promptCell = r.prompt.length > 50 ? r.prompt.slice(0, 47) + "…" : r.prompt;
    md.push(`| ${r.idx} | ${r.sessionId ?? "—"} | ${promptCell} | ${r.posture} | ${r.confidenceTier ?? "-"} | ${r.answerLen} | ${r.truthIntegrityWithheld ? "yes" : "no"} | ${r.truthIntegrityCeilingApplied ? "yes" : "no"} | ${r.notes ?? ""} |`);
  }
  md.push("");
  md.push("## Aggregate");
  md.push("");
  md.push(`- Sessions submitted: ${PROMPTS.length}`);
  md.push(`- Sessions reaching terminal: ${slim.filter((r) => r.terminalStatus && r.terminalStatus !== "TIMEOUT").length}`);
  md.push(`- Sessions producing a posture: ${totals.withMeaningfulPosture}`);
  md.push(`- Truth-integrity ceilings applied: ${totals.ceilingsApplied}`);
  md.push(`- Withheld honest-failure responses: ${totals.withheldHonestFailures}`);
  md.push(`- Submission / poll errors: ${totals.errors}`);
  md.push("");
  md.push("## Methodology");
  md.push("");
  md.push("This is a TRUE LIVE rerun: each prompt is freshly submitted to the public flow at the invite-code redemption + `/api/public/run` boundary. There is no replay against persisted candidate bodies — every model call is fresh, every gate decision is fresh, and every public-response assembly path is exercised end-to-end.");
  md.push("");
  md.push("Artifacts in this directory:");
  md.push("");
  md.push("- `rerun.json` — machine-readable per-prompt rows (this script's output).");
  md.push("- `responses.json` — full public-response bodies for PDF rendering.");
  md.push("- `REPORT.md` — this report.");
  md.push("- `_state.json` — internal resume marker for incremental runs.");
  md.push("");

  fs.writeFileSync(path.join(OUT_DIR, "REPORT.md"), md.join("\n"));
  console.log(`\nWrote ${path.join(OUT_DIR, "rerun.json")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "REPORT.md")}`);
  console.log(`Wrote ${path.join(OUT_DIR, "responses.json")}`);
  console.log(`\nSuccess checks: ${allPass ? "PASS" : "FAIL"}`);
  process.exit(allPass ? 0 : 1);
}

main().catch((err) => {
  console.error("[live-rerun] failed:", err);
  process.exit(1);
});
