/**
 * Polls a specific session id (already submitted) until terminal, then captures
 * the DB row + /view payload. Used to resume single inflight prompts whose
 * first polling pass got cut off by bash timeout.
 *
 * Usage:
 *   QA_PROMPT_ID=AMY-A1 QA_SESSION_ID=10996 \
 *     ADMIN_EMAIL=… ADMIN_PASSWORD=… npx tsx scripts/qa/capture-by-session.ts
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
  type AutoRunStatusPayload,
  type SessionViewPayload,
} from "./_lib";

const PROMPT_ID = process.env.QA_PROMPT_ID;
const SESSION_ID = Number(process.env.QA_SESSION_ID);
if (!PROMPT_ID || !Number.isFinite(SESSION_ID) || SESSION_ID <= 0) {
  console.error("QA_PROMPT_ID and QA_SESSION_ID are required");
  process.exit(1);
}

async function main(): Promise<void> {
  const adminJar = await loginAsAdmin();
  console.log(`[CAPTURE] admin authed, polling session ${SESSION_ID} for ${PROMPT_ID}`);

  const deadline = Date.now() + Number(process.env.QA_PER_SESSION_TIMEOUT_MS ?? 240_000);
  let lastStatus: AutoRunStatusPayload | null = null;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const poll = await apiRequest<AutoRunStatusPayload>(
      adminJar,
      "GET",
      `/api/public/sessions/${SESSION_ID}/auto-run-status`,
    );
    const payload: AutoRunStatusPayload = (poll.json && typeof poll.json === "object")
      ? (poll.json as AutoRunStatusPayload)
      : {};
    lastStatus = payload;
    process.stdout.write(
      `  status=${payload.status} phase=${payload.currentPhaseIndex}/${payload.totalPhases} delivery=${payload.deliveryState}\n`,
    );
    if (
      (payload.status && TERMINAL_STATUSES.has(payload.status)) ||
      isDeliveryTerminal(payload.deliveryState ?? null)
    ) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      break;
    }
  }

  const view = await apiRequest<SessionViewPayload>(
    adminJar,
    "GET",
    `/api/public/session/${SESSION_ID}/view?forcePublic=true`,
  );
  const viewPayload: SessionViewPayload = (view.json && typeof view.json === "object")
    ? (view.json as SessionViewPayload)
    : {};
  fs.writeFileSync(
    path.join(QA_OUT_DIR, `${PROMPT_ID}.view.json`),
    JSON.stringify(viewPayload, null, 2),
  );

  const [row] = await db.select().from(sessions).where(eq(sessions.id, SESSION_ID));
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

  const captureFile = path.join(QA_OUT_DIR, `${PROMPT_ID}.json`);
  let existing: Record<string, unknown> = {};
  try {
    existing = JSON.parse(fs.readFileSync(captureFile, "utf8")) as Record<string, unknown>;
  } catch {
    existing = {};
  }

  const capture = {
    ...existing,
    finalStatus: lastStatus?.status ?? row?.status ?? null,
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
  console.log(
    `[CAPTURE] ${PROMPT_ID} done — db=${capture.publicationState_db} cert=${capture.certificationTier_view}`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
