/**
 * Reads inflight markers (<id>.inflight.json) and captures, in parallel, the
 * DB row + /view payload for each. Uses admin auth so /view succeeds
 * regardless of which session-token cookie the original redeemer held.
 *
 * A session is treated as terminal when:
 *   - sessions.status enters TERMINAL_STATUSES, OR
 *   - adaptiveIntelligence.deliveryState matches a terminal prefix (delivered,
 *     complete, withheld, etc.) — see _lib.ts isDeliveryTerminal()
 *
 * Usage:
 *   QA_BATCH_TIMEOUT_MS=180000 npx tsx scripts/qa/capture-batch.ts
 *
 * Env:
 *   ADMIN_EMAIL / ADMIN_PASSWORD   required for the /view fetch
 *   QA_BATCH_TIMEOUT_MS            optional global wall ceiling (default 180s)
 *   QA_PER_SESSION_TIMEOUT_MS      optional per-session ceiling (default 240s)
 */
import fs from "node:fs";
import path from "node:path";
import { db } from "../../server/db";
import { sessions } from "@shared/schema";
import { eq } from "drizzle-orm";
import {
  CookieJar,
  QA_OUT_DIR,
  TERMINAL_STATUSES,
  apiRequest,
  isDeliveryTerminal,
  loginAsAdmin,
  type AdaptiveIntelligence,
  type Prompt,
  type SessionViewPayload,
} from "./_lib";

interface InflightMarker {
  sessionId: number;
  startedAt: number;
  prompt: Prompt;
}

interface PollSnapshot {
  terminal: boolean;
  status: string | null;
  deliveryState: string | null;
}

async function pollOnce(sessionId: number): Promise<PollSnapshot> {
  const [row] = await db
    .select({ status: sessions.status, ai: sessions.adaptiveIntelligence })
    .from(sessions)
    .where(eq(sessions.id, sessionId));
  const status = row?.status ?? null;
  const ai = (row?.ai ?? {}) as AdaptiveIntelligence;
  const deliveryState = ai.deliveryState ?? null;
  let terminal = false;
  if (status && TERMINAL_STATUSES.has(status)) terminal = true;
  if (isDeliveryTerminal(deliveryState)) terminal = true;
  return { terminal, status, deliveryState };
}

async function captureOne(
  adminJar: CookieJar,
  inflightFile: string,
  globalDeadline: number,
  perSessionTimeoutMs: number,
): Promise<void> {
  const inflight = JSON.parse(fs.readFileSync(inflightFile, "utf8")) as InflightMarker;
  const { sessionId, startedAt, prompt } = inflight;
  const captureFile = path.join(QA_OUT_DIR, `${prompt.id}.json`);

  if (fs.existsSync(captureFile)) {
    try {
      const previous = JSON.parse(fs.readFileSync(captureFile, "utf8")) as {
        sessionId?: number;
        error?: unknown;
        completedAt?: string | null;
        finalStatus?: string | null;
      };
      // See submit-batch.ts: terminal completeness is sessionId + completedAt
      // + finalStatus, NOT standardOutput presence (withheld/protocol_only
      // captures legitimately have no standardOutput).
      if (previous.sessionId && !previous.error && previous.completedAt && previous.finalStatus) {
        return;
      }
    } catch {
      // fall through and re-capture
    }
  }

  const sessionDeadline = Math.min(globalDeadline, Date.now() + perSessionTimeoutMs);
  let lastSnapshot: PollSnapshot | null = null;
  let stableSince = Date.now();
  while (Date.now() < sessionDeadline) {
    const snapshot = await pollOnce(sessionId);
    if (
      lastSnapshot &&
      snapshot.status === lastSnapshot.status &&
      snapshot.deliveryState === lastSnapshot.deliveryState
    ) {
      // no field change — keep waiting unless terminal
    } else {
      stableSince = Date.now();
      lastSnapshot = snapshot;
      console.log(
        `[${prompt.id}] s=${sessionId} status=${snapshot.status} delivery=${snapshot.deliveryState}`,
      );
    }
    if (snapshot.terminal) break;
    if (
      Date.now() - stableSince > 40_000 &&
      isDeliveryTerminal(lastSnapshot?.deliveryState ?? null)
    ) {
      console.log(`[${prompt.id}] terminal-by-stability after 40s`);
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }

  const view = await apiRequest<SessionViewPayload>(
    adminJar,
    "GET",
    `/api/public/session/${sessionId}/view?forcePublic=true`,
  );
  const viewPayload: SessionViewPayload = (view.json && typeof view.json === "object")
    ? (view.json as SessionViewPayload)
    : {};
  fs.writeFileSync(
    path.join(QA_OUT_DIR, `${prompt.id}.view.json`),
    JSON.stringify(viewPayload, null, 2),
  );

  const [row] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
  const ai = (row?.adaptiveIntelligence ?? {}) as AdaptiveIntelligence;
  const phaseRoute = Array.isArray(row?.phaseRoute) ? row.phaseRoute : [];
  const synthesizedOutput = row?.synthesizedOutput ?? null;
  const synthesizedString =
    typeof synthesizedOutput === "string"
      ? synthesizedOutput
      : synthesizedOutput
        ? JSON.stringify(synthesizedOutput)
        : "";

  const standardOutputString = typeof viewPayload.standardOutput === "string" ? viewPayload.standardOutput : null;
  const protocolOutputString = typeof viewPayload.protocolOutput === "string" ? viewPayload.protocolOutput : null;

  const capture = {
    promptId: prompt.id,
    group: prompt.group,
    label: prompt.label,
    input: prompt.input,
    sessionId,
    runtimeMs: Date.now() - startedAt,
    finalStatus: row?.status ?? null,
    publicationState_db: row?.publicationState ?? null,
    publicationReason_db: row?.publicationReasonCode ?? null,
    publicationStateMirror_ai: ai.publicationState ?? null,
    publicationReasonMirror_ai: ai.publicationReasonCode ?? null,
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
    terminalAssessment: ai.terminalAssessment ?? ai.terminalClass ?? null,
    finalPublicAnswerSource: ai.finalPublicAnswerSource ?? ai.finalAnswerSource ?? null,
    deliveryState: ai.deliveryState ?? null,
    isHardWithheld: ai.isHardWithheld ?? null,
    routePhaseCount: phaseRoute.length,
    synthesizedOutputLen: synthesizedString.length,
    synthesizedOutputSample: typeof synthesizedOutput === "string" ? synthesizedOutput.slice(0, 2000) : null,
    drift_db_vs_view_pubstate: (row?.publicationState ?? null) !== (viewPayload.publicationState ?? null),
    drift_certificationTier_vs_pubstate: (viewPayload.certificationTier ?? null) !== (row?.publicationState ?? null),
    completedAt: new Date().toISOString(),
  };
  fs.writeFileSync(captureFile, JSON.stringify(capture, null, 2));
  try {
    fs.unlinkSync(inflightFile);
  } catch {
    // marker already removed by another process — ignore
  }
  console.log(
    `[${prompt.id}] DONE — db=${capture.publicationState_db} cert=${capture.certificationTier_view} runtime=${capture.runtimeMs}ms`,
  );
}

async function main(): Promise<void> {
  const adminJar = await loginAsAdmin();
  const globalTimeoutMs = Number(process.env.QA_BATCH_TIMEOUT_MS ?? 180_000);
  const perSessionTimeoutMs = Number(process.env.QA_PER_SESSION_TIMEOUT_MS ?? 240_000);
  const globalDeadline = Date.now() + globalTimeoutMs;
  const inflights = fs.readdirSync(QA_OUT_DIR).filter((f) => f.endsWith(".inflight.json"));
  console.log(`[capture-batch] processing ${inflights.length} inflights`);
  const work = inflights.map((file) =>
    captureOne(adminJar, path.join(QA_OUT_DIR, file), globalDeadline, perSessionTimeoutMs).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[${file}] capture FAIL: ${message}`);
    }),
  );
  await Promise.all(work);
  const remaining = fs.readdirSync(QA_OUT_DIR).filter((f) => f.endsWith(".inflight.json"));
  console.log(`[capture-batch] complete; remaining inflights: ${remaining.length}`);
  process.exit(0);
}

main().catch((err) => {
  console.error("fatal:", err);
  process.exit(1);
});
