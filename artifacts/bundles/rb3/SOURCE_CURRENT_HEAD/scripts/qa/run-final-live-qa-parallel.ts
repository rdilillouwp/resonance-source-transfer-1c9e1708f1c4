/**
 * Task #1044 — Parallel runner.
 *
 * Submits all remaining prompts (those without a non-error capture file) in
 * parallel under fresh redeemed sessions, polls each to terminal in parallel,
 * and writes DB column + /view payload captures.
 *
 * Idempotent: re-running picks up prompts that haven't completed and resumes
 * any inflight markers (<id>.inflight.json) instead of resubmitting (which
 * would waste invite uses).
 *
 * NOTE: a known caveat (Bug #10 in FINAL_LIVE_EXPERIENCE_QA_REPORT.md) is that
 * concurrent /api/public/invite/redeem calls from the same client return the
 * same in-flight token until one is consumed by /run, so the *parallel*
 * submission phase here can sometimes collide. The supported flow for
 * reproducing the QA suite is:
 *
 *   1) `npx tsx scripts/qa/submit-batch.ts`     # sequential redeem→/run
 *   2) `npx tsx scripts/qa/capture-batch.ts`    # parallel admin-authed poll
 *
 * This script remains for ad-hoc resume scenarios where capture markers
 * already exist and only polling/capture is needed.
 *
 * Env:
 *   QA_REUSE_INVITE_CODE         required — invite code
 *   QA_PROMPT_FILTER             optional — comma-separated id list
 *   QA_GROUP                     optional — restrict to one group ("HVT"|"AMY"|"CORE")
 *   QA_BATCH_TIMEOUT_MS          optional — global wall ceiling (default 100s)
 */
import fs from "node:fs";
import path from "node:path";
import { db } from "../../server/db";
import { sessions } from "@shared/schema";
import { eq } from "drizzle-orm";
import {
  CookieJar,
  PROMPT_SUITE,
  QA_OUT_DIR,
  TERMINAL_STATUSES,
  apiRequest,
  isDeliveryTerminal,
  selectPrompts,
  seedCsrf,
  type AdaptiveIntelligence,
  type AutoRunStatusPayload,
  type Prompt,
  type PromptGroup,
  type SessionViewPayload,
} from "./_lib";

const INVITE_CODE = process.env.QA_REUSE_INVITE_CODE;
if (!INVITE_CODE) {
  console.error("QA_REUSE_INVITE_CODE is required");
  process.exit(1);
}
fs.mkdirSync(QA_OUT_DIR, { recursive: true });

interface SerializedJar {
  cookies: [string, string][];
}

function serializeJar(jar: CookieJar): SerializedJar {
  const cookies: [string, string][] = [];
  for (const name of ["resonance_csrf", "resonance_session", "connect.sid"]) {
    const value = jar.get(name);
    if (value !== undefined) cookies.push([name, value]);
  }
  return { cookies };
}

function deserializeJar(serialized: SerializedJar): CookieJar {
  const jar = new CookieJar();
  jar.ingest(serialized.cookies.map(([k, v]) => `${k}=${v}`));
  return jar;
}

interface InflightMarker {
  sessionId: number;
  startedAt: number;
  jar: SerializedJar;
}

interface RedeemResponse { sessionToken?: string }
interface RunResponse { sessionId?: number }

async function submitPrompt(prompt: Prompt): Promise<{ jar: CookieJar; sessionId: number; startedAt: number }> {
  const jar = new CookieJar();
  await seedCsrf(jar);
  const redeem = await apiRequest<RedeemResponse>(jar, "POST", "/api/public/invite/redeem", {
    code: INVITE_CODE,
    termsAccepted: true,
  });
  if (redeem.status !== 200) {
    throw new Error(`redeem failed ${prompt.id}: ${redeem.status} ${JSON.stringify(redeem.json)}`);
  }
  const startedAt = Date.now();
  const run = await apiRequest<RunResponse>(jar, "POST", "/api/public/run", {
    input: prompt.input,
    provider: "openai",
  });
  if (run.status !== 200 || !run.json || typeof run.json !== "object" || !("sessionId" in run.json)) {
    throw new Error(`run failed ${prompt.id}: ${run.status} ${JSON.stringify(run.json)}`);
  }
  const sessionId = (run.json as RunResponse).sessionId as number;
  const marker: InflightMarker = { sessionId, startedAt, jar: serializeJar(jar) };
  fs.writeFileSync(path.join(QA_OUT_DIR, `${prompt.id}.inflight.json`), JSON.stringify(marker, null, 2));
  return { jar, sessionId, startedAt };
}

async function pollUntilTerminal(
  jar: CookieJar,
  sessionId: number,
  label: string,
  deadlineMs: number,
): Promise<AutoRunStatusPayload | null> {
  let lastPayload: AutoRunStatusPayload | null = null;
  while (Date.now() < deadlineMs) {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    try {
      const poll = await apiRequest<AutoRunStatusPayload>(
        jar,
        "GET",
        `/api/public/sessions/${sessionId}/auto-run-status`,
      );
      lastPayload = (poll.json && typeof poll.json === "object")
        ? (poll.json as AutoRunStatusPayload)
        : null;
      const status = lastPayload?.status ?? null;
      if (
        (status && TERMINAL_STATUSES.has(status)) ||
        isDeliveryTerminal(lastPayload?.deliveryState ?? null)
      ) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        return lastPayload;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[${label} ${sessionId}] poll err: ${message}`);
    }
  }
  return lastPayload;
}

interface DbCapture {
  publicationState_col: string | null;
  publicationReasonCode_col: string | null;
  publicationStateMirrorAi: string | null;
  publicationReasonMirrorAi: string | null;
  terminalAssessment: string | null;
  finalPublicAnswerSource: string | null;
  deliveryState: string | null;
  isHardWithheld: boolean | null;
  routePhaseCount: number | null;
  synthesizedOutputLen: number;
  synthesizedOutputSample: string | null;
  status: string | null;
}

async function captureDbRow(sessionId: number): Promise<DbCapture | null> {
  const [row] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
  if (!row) return null;
  const ai = (row.adaptiveIntelligence ?? {}) as AdaptiveIntelligence;
  const phaseRoute = Array.isArray(row.phaseRoute) ? row.phaseRoute : [];
  const synthesized = row.synthesizedOutput ?? null;
  const synthesizedString =
    typeof synthesized === "string" ? synthesized : synthesized ? JSON.stringify(synthesized) : "";
  return {
    publicationState_col: row.publicationState ?? null,
    publicationReasonCode_col: row.publicationReasonCode ?? null,
    publicationStateMirrorAi: ai.publicationState ?? null,
    publicationReasonMirrorAi: ai.publicationReasonCode ?? null,
    terminalAssessment: ai.terminalAssessment ?? ai.terminalClass ?? null,
    finalPublicAnswerSource: ai.finalPublicAnswerSource ?? ai.finalAnswerSource ?? null,
    deliveryState: ai.deliveryState ?? null,
    isHardWithheld: ai.isHardWithheld ?? null,
    routePhaseCount: phaseRoute.length,
    synthesizedOutputLen: synthesizedString.length,
    synthesizedOutputSample: typeof synthesized === "string" ? synthesized.slice(0, 1500) : null,
    status: row.status ?? null,
  };
}

async function fetchView(jar: CookieJar, sessionId: number): Promise<SessionViewPayload> {
  const view = await apiRequest<SessionViewPayload>(jar, "GET", `/api/public/session/${sessionId}/view`);
  return (view.json && typeof view.json === "object") ? (view.json as SessionViewPayload) : {};
}

async function processOne(prompt: Prompt, deadlineMs: number): Promise<void> {
  const captureFile = path.join(QA_OUT_DIR, `${prompt.id}.json`);
  const inflightFile = path.join(QA_OUT_DIR, `${prompt.id}.inflight.json`);

  try {
    const previous = JSON.parse(fs.readFileSync(captureFile, "utf8")) as { sessionId?: number; error?: unknown };
    if (previous.sessionId && !previous.error) {
      console.log(`[${prompt.id}] already captured (session ${previous.sessionId}) — skipping`);
      return;
    }
  } catch {
    // no existing capture — continue
  }

  let submission: { jar: CookieJar; sessionId: number; startedAt: number };
  if (fs.existsSync(inflightFile)) {
    const inflight = JSON.parse(fs.readFileSync(inflightFile, "utf8")) as InflightMarker;
    submission = {
      jar: deserializeJar(inflight.jar),
      sessionId: inflight.sessionId,
      startedAt: inflight.startedAt,
    };
    console.log(`[${prompt.id}] resuming inflight session ${submission.sessionId}`);
  } else {
    console.log(`[${prompt.id}] submitting…`);
    submission = await submitPrompt(prompt);
    console.log(`[${prompt.id}] submitted as session ${submission.sessionId}`);
  }

  const pollFinal = await pollUntilTerminal(submission.jar, submission.sessionId, prompt.id, deadlineMs);
  const dbRow = await captureDbRow(submission.sessionId);
  const viewPayload = await fetchView(submission.jar, submission.sessionId);
  fs.writeFileSync(
    path.join(QA_OUT_DIR, `${prompt.id}.view.json`),
    JSON.stringify(viewPayload, null, 2),
  );

  const standardOutputString = typeof viewPayload.standardOutput === "string" ? viewPayload.standardOutput : null;
  const protocolOutputString = typeof viewPayload.protocolOutput === "string" ? viewPayload.protocolOutput : null;

  const capture = {
    promptId: prompt.id,
    group: prompt.group,
    label: prompt.label,
    input: prompt.input,
    sessionId: submission.sessionId,
    runtimeMs: Date.now() - submission.startedAt,
    finalStatus: pollFinal?.status ?? dbRow?.status ?? null,
    publicationState_db: dbRow?.publicationState_col ?? null,
    publicationReason_db: dbRow?.publicationReasonCode_col ?? null,
    publicationStateMirror_ai: dbRow?.publicationStateMirrorAi ?? null,
    publicationReasonMirror_ai: dbRow?.publicationReasonMirrorAi ?? null,
    publicationState_view: viewPayload.publicationState ?? null,
    publicationReason_view: viewPayload.publicationReasonCode ?? null,
    certificationTier_view: viewPayload.certificationTier ?? null,
    validationResult_view: viewPayload.proof?.validationResult ?? null,
    routeProfile_view: viewPayload.routeProfile ?? null,
    routeDepthLabel_view: viewPayload.routeDepthLabel ?? null,
    standardOutputLen: standardOutputString?.length ?? 0,
    protocolOutputLen: protocolOutputString?.length ?? 0,
    standardOutput: standardOutputString,
    protocolOutput: protocolOutputString ? protocolOutputString.slice(0, 6000) : null,
    terminalAssessment: dbRow?.terminalAssessment ?? null,
    finalPublicAnswerSource: dbRow?.finalPublicAnswerSource ?? null,
    deliveryState: dbRow?.deliveryState ?? null,
    isHardWithheld: dbRow?.isHardWithheld ?? null,
    routePhaseCount: dbRow?.routePhaseCount ?? null,
    synthesizedOutputLen: dbRow?.synthesizedOutputLen ?? 0,
    synthesizedOutputSample: dbRow?.synthesizedOutputSample ?? null,
    drift_db_vs_view_pubstate: (dbRow?.publicationState_col ?? null) !== (viewPayload.publicationState ?? null),
    drift_certificationTier_vs_pubstate: (viewPayload.certificationTier ?? null) !== (dbRow?.publicationState_col ?? null),
    completedAt: new Date().toISOString(),
  };
  fs.writeFileSync(captureFile, JSON.stringify(capture, null, 2));
  try {
    fs.unlinkSync(inflightFile);
  } catch {
    // marker already removed
  }
  console.log(
    `[${prompt.id}] DONE — db=${capture.publicationState_db} cert=${capture.certificationTier_view} runtime=${capture.runtimeMs}ms`,
  );
}

function isPromptGroup(value: string | undefined): value is PromptGroup {
  return value === "HVT" || value === "AMY" || value === "CORE";
}

async function main(): Promise<void> {
  const filter = process.env.QA_PROMPT_FILTER;
  const group = process.env.QA_GROUP;
  let prompts = selectPrompts(filter);
  if (group) {
    if (!isPromptGroup(group)) {
      throw new Error(`QA_GROUP must be HVT|AMY|CORE; got ${group}`);
    }
    prompts = prompts.filter((p) => p.group === group);
  }
  if (prompts.length === 0) {
    throw new Error(`no prompts selected; available: ${PROMPT_SUITE.map((p) => p.id).join(", ")}`);
  }
  const wallDeadline = Date.now() + Number(process.env.QA_BATCH_TIMEOUT_MS ?? 100_000);
  const work = prompts.map((prompt) =>
    processOne(prompt, wallDeadline).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[${prompt.id}] ERROR: ${message}`);
      fs.writeFileSync(
        path.join(QA_OUT_DIR, `${prompt.id}.json`),
        JSON.stringify(
          { promptId: prompt.id, error: message, at: new Date().toISOString() },
          null,
          2,
        ),
      );
    }),
  );
  await Promise.all(work);
  console.log(`\n[QA] Batch complete — processed ${prompts.length} prompts.`);
  process.exit(0);
}

main().catch((err) => {
  console.error("[QA] fatal:", err);
  process.exit(1);
});
