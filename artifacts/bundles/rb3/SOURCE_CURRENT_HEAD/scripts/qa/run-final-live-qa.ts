/**
 * Task #1044 — Final Live Experience QA Runner
 *
 * End-to-end live capture against the running dev server. NO production code
 * is modified. This script only OBSERVES — admin-creates an invite, redeems a
 * fresh session-token per prompt, runs the prompt through /api/public/run,
 * polls /auto-run-status until terminal, then captures both the DB column
 * publication_state (via direct SQL) and the /api/public/session/:id/view
 * mirror so the report can diff them.
 *
 * Outputs:
 *   .local/qa/final-live/captures/<promptId>.json   — per-prompt full capture
 *   .local/qa/final-live/captures/_invite.json      — invite metadata + bugs
 *   .local/qa/final-live/captures/_summary.json     — index of all runs
 *
 * Env:
 *   ADMIN_EMAIL / ADMIN_PASSWORD   required (unless QA_REUSE_INVITE_*)
 *   QA_REUSE_INVITE_CODE / QA_REUSE_INVITE_ID
 *                                  optional — skip invite creation and reuse
 *   QA_PROMPT_ID                   optional — single-prompt mode for orchestration
 *   QA_PROMPT_FILTER               optional — comma-separated id list
 */
import fs from "node:fs";
import path from "node:path";
import { db } from "../../server/db";
import { sessions, inviteCodes } from "@shared/schema";
import {
  extractProtocolAnswerWithSource,
  type ProtocolAnswerSource,
} from "@shared/protocol-answer";
import { eq } from "drizzle-orm";
import {
  CookieJar,
  PROMPT_SUITE,
  QA_OUT_DIR,
  TERMINAL_STATUSES,
  apiRequest,
  buildInviteSpecComplianceReport,
  isDeliveryTerminal,
  loginAsAdmin,
  selectPrompts,
  seedCsrf,
  type AdaptiveIntelligence,
  type AutoRunStatusPayload,
  type InviteRowLike,
  type SessionViewPayload,
} from "./_lib";

fs.mkdirSync(QA_OUT_DIR, { recursive: true });

function nowIso(): string {
  return new Date().toISOString();
}

function writeJson(file: string, data: unknown): void {
  fs.writeFileSync(path.join(QA_OUT_DIR, file), JSON.stringify(data, null, 2));
}

interface CreatedInvite {
  id: number;
  code: string;
}

interface InviteCreateResponse extends CreatedInvite {
  expiresAt?: string | null;
  maxUses?: number | null;
}

async function createInvite(adminJar: CookieJar): Promise<CreatedInvite> {
  // Spec: label FINAL-LIVE-TEST, maxUses 1000, 7-day expiry, adaptive on,
  // intake required on. Note: the endpoint signature does NOT support
  // expiresInDays or intakeRequired. We send them anyway so we can prove
  // they are silently dropped.
  const customCode = `FINALQA${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const requestBody = {
    label: "FINAL-LIVE-TEST",
    maxUses: 1000,
    customCode,
    adaptiveCalibrationEnabled: true,
    expiresInDays: 7, // not supported — should be silently ignored
    intakeRequired: true, // not supported — should be silently ignored
  };
  const response = await apiRequest<InviteCreateResponse>(adminJar, "POST", "/api/admin/invites", requestBody);
  // Endpoint may return 200 (existing/legacy path) or 201 (created); both are acceptable.
  const created2xx = response.status === 200 || response.status === 201;
  if (!created2xx || !response.json || typeof response.json !== "object") {
    throw new Error(`invite create failed: ${response.status} ${JSON.stringify(response.json)}`);
  }
  const created = response.json as InviteCreateResponse;
  // Read row back from DB to capture exactly what got stored.
  const [row] = await db.select().from(inviteCodes).where(eq(inviteCodes.id, created.id));
  if (!row) {
    throw new Error(`invite ${created.id} created but not found in DB`);
  }
  const inviteRow = row as unknown as InviteRowLike & { intakeRequired?: boolean | null };
  const expiresAtIso = inviteRow.expiresAt ? new Date(inviteRow.expiresAt).toISOString() : null;
  const complianceReport = buildInviteSpecComplianceReport(inviteRow);
  const out = {
    requested: requestBody,
    apiResponseStatus: response.status,
    apiResponse: created,
    dbRow: row,
    storedExpiresAtIso: expiresAtIso,
    expectedExpiryIfHonored: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
    intakeRequiredStored: inviteRow.intakeRequired ?? "field-not-in-schema",
    specCompliance: complianceReport,
  };
  writeJson("_invite.json", out);
  console.log(`[INVITE] created code=${created.code} id=${created.id} expiresAt=${expiresAtIso}`);
  if (!complianceReport.fullyCompliant) {
    console.warn(`[INVITE] spec compliance: ${complianceReport.findings.length} finding(s) — proceeding`);
    for (const finding of complianceReport.findings) {
      console.warn(`[INVITE]   - ${finding}`);
    }
  } else {
    console.log("[INVITE] spec compliance: PASS");
  }
  return { id: created.id, code: created.code };
}

async function loadInviteFromDb(inviteId: number): Promise<InviteRowLike & { id: number; code: string }> {
  const [row] = await db.select().from(inviteCodes).where(eq(inviteCodes.id, inviteId));
  if (!row) {
    throw new Error(`reused invite id ${inviteId} not found in DB`);
  }
  return row as unknown as InviteRowLike & { id: number; code: string };
}

async function redeemAsUser(code: string): Promise<CookieJar> {
  const jar = new CookieJar();
  await seedCsrf(jar);
  const response = await apiRequest(jar, "POST", "/api/public/invite/redeem", { code, termsAccepted: true });
  if (response.status !== 200) {
    throw new Error(`redeem failed: ${response.status} ${JSON.stringify(response.json)}`);
  }
  return jar;
}

interface RunResult {
  sessionId: number;
  status: string | null;
  publicationState_view: string | null;
  publicationReason_view: string | null;
  certificationTier_view: string | null;
  validationResult_view: string | null;
  standardOutput_view: string | null;
  finalAnswer_view: string | null;
  // Task #1193 — explicit canonical-source signal so QA reports show
  // exactly which slot supplied the protocol answer. `standardOutput`
  // (the raw baseline) MUST NOT appear here. Task #1194 — the source
  // identifier is now the `ProtocolAnswerSource` union exported by the
  // shared `@shared/protocol-answer` helper, so QA reports and the
  // helper agree on the slot names by construction.
  finalAnswerSource_view: ProtocolAnswerSource;
  rawView: SessionViewPayload;
  pollFinalStatus: AutoRunStatusPayload | null;
}

interface RunResponse { sessionId?: number }

async function runOnePrompt(jar: CookieJar, input: string): Promise<RunResult> {
  const startedAt = Date.now();
  const submission = await apiRequest<RunResponse>(jar, "POST", "/api/public/run", { input, provider: "openai" });
  if (submission.status !== 200 || !submission.json || typeof submission.json !== "object") {
    throw new Error(`run failed: ${submission.status} ${JSON.stringify(submission.json)}`);
  }
  const sessionId = (submission.json as RunResponse).sessionId as number;
  console.log(`[RUN ${sessionId}] started, polling…`);

  const deadline = startedAt + 7 * 60 * 1000;
  let pollFinal: AutoRunStatusPayload | null = null;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const poll = await apiRequest<AutoRunStatusPayload>(
      jar,
      "GET",
      `/api/public/sessions/${sessionId}/auto-run-status`,
    );
    pollFinal = (poll.json && typeof poll.json === "object")
      ? (poll.json as AutoRunStatusPayload)
      : null;
    const status = pollFinal?.status ?? null;
    process.stdout.write(
      `  [${sessionId}] status=${status} phase=${pollFinal?.currentPhaseIndex}/${pollFinal?.totalPhases} delivery=${pollFinal?.deliveryState}\r`,
    );
    if (
      (status && TERMINAL_STATUSES.has(status)) ||
      pollFinal?.progress?.terminalReached === true ||
      isDeliveryTerminal(pollFinal?.deliveryState ?? null)
    ) {
      // wait one more tick to allow finalization-gate writes to settle
      await new Promise((resolve) => setTimeout(resolve, 2500));
      break;
    }
  }
  process.stdout.write("\n");

  const view = await apiRequest<SessionViewPayload>(jar, "GET", `/api/public/session/${sessionId}/view`);
  const viewPayload: SessionViewPayload = (view.json && typeof view.json === "object")
    ? (view.json as SessionViewPayload)
    : {};

  // /view exposes `protocolOutput` (canonical) + `standardOutput` (raw
  // baseline, shown for comparison only). It does NOT mirror
  // sessions.publication_state directly — instead it surfaces
  // `certificationTier` ("certified" | "provisional" | …) which is the
  // user-facing publication signal. The diff against
  // sessions.publication_state below is the explicit audit the spec asks for.
  //
  // Task #1193 — final-answer extraction contract.
  // Task #1194 — extraction routed through the shared canonical helper
  // (`@shared/protocol-answer`). The helper enforces the binding source
  // order (publicResponse.answer → protocolOutput → synthesizedOutput)
  // and excludes `standardOutput` by construction so the QA report
  // cannot score the raw baseline against itself. The helper uses
  // truthy-fallback so an empty `publicResponse.answer` falls through
  // to `protocolOutput` (avoiding the false "missing protocol answer"
  // row that a `??` chain would emit). For QA rows we only expect the
  // `publicResponse.answer` / `protocolOutput` slots — `synthesizedOutput`
  // would imply a /view payload that no live route should ever produce —
  // but the helper still handles it correctly if it ever appears.
  const { answer: extractedAnswer, source: finalAnswerSource } =
    extractProtocolAnswerWithSource(viewPayload);
  const finalAnswer: string | null = extractedAnswer ? extractedAnswer : null;
  return {
    sessionId,
    status: pollFinal?.status ?? null,
    publicationState_view: viewPayload.publicationState ?? null,
    publicationReason_view: viewPayload.publicationReasonCode ?? null,
    certificationTier_view: viewPayload.certificationTier ?? null,
    validationResult_view: viewPayload.proof?.validationResult ?? null,
    standardOutput_view: typeof viewPayload.standardOutput === "string" ? viewPayload.standardOutput : null,
    finalAnswer_view: typeof finalAnswer === "string" ? finalAnswer : null,
    finalAnswerSource_view: finalAnswerSource,
    rawView: viewPayload,
    pollFinalStatus: pollFinal,
  };
}

interface DbCapture {
  id: number;
  status: string | null;
  publicationState_col: string | null;
  publicationReasonCode_col: string | null;
  publicationStateMirrorAi: string | null;
  publicationReasonMirrorAi: string | null;
  terminalAssessment: string | null;
  finalPublicAnswerSource: string | null;
  deliveryState: string | null;
  isHardWithheld: boolean | null;
  routePhaseCount: number;
  createdAt: Date | null;
  updatedAt: Date | null;
  synthesizedOutputLen: number;
  synthesizedOutputSample: string | null;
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
    id: row.id,
    status: row.status ?? null,
    publicationState_col: row.publicationState ?? null,
    publicationReasonCode_col: row.publicationReasonCode ?? null,
    publicationStateMirrorAi: ai.publicationState ?? null,
    publicationReasonMirrorAi: ai.publicationReasonCode ?? null,
    terminalAssessment: ai.terminalAssessment ?? ai.terminalClass ?? null,
    finalPublicAnswerSource: ai.finalPublicAnswerSource ?? ai.finalAnswerSource ?? null,
    deliveryState: ai.deliveryState ?? null,
    isHardWithheld: ai.isHardWithheld ?? null,
    routePhaseCount: phaseRoute.length,
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
    synthesizedOutputLen: synthesizedString.length,
    synthesizedOutputSample: typeof synthesized === "string" ? synthesized.slice(0, 800) : null,
  };
}

interface SummaryRow {
  promptId: string;
  group: string;
  sessionId: number | null;
  runtimeMs: number | null;
  finalStatus: string | null;
  publicationState_db: string | null;
  publicationState_view: string | null;
  drift_db_vs_view: boolean | null;
  finalAnswer_view_len: number;
  synthesizedOutputLen: number;
  finalPublicAnswerSource: string | null;
  terminalAssessment: string | null;
  error: string | null;
}

async function main(): Promise<void> {
  console.log(`[QA] Final Live Experience QA — ${nowIso()}`);

  let invite: CreatedInvite;
  if (process.env.QA_REUSE_INVITE_CODE && process.env.QA_REUSE_INVITE_ID) {
    const reusedId = Number(process.env.QA_REUSE_INVITE_ID);
    const code = process.env.QA_REUSE_INVITE_CODE;
    const inviteRow = await loadInviteFromDb(reusedId);
    const complianceReport = buildInviteSpecComplianceReport(inviteRow);
    writeJson("_invite.json", {
      reused: true,
      reusedInviteId: reusedId,
      reusedInviteCode: code,
      dbRow: inviteRow,
      specCompliance: complianceReport,
    });
    invite = { id: reusedId, code };
    console.log(`[INVITE] reusing code=${invite.code} id=${invite.id}`);
    if (!complianceReport.fullyCompliant) {
      console.warn(`[INVITE] spec compliance: ${complianceReport.findings.length} finding(s) — proceeding`);
      for (const finding of complianceReport.findings) {
        console.warn(`[INVITE]   - ${finding}`);
      }
    } else {
      console.log("[INVITE] spec compliance: PASS");
    }
  } else {
    const adminJar = await loginAsAdmin();
    invite = await createInvite(adminJar);
  }

  const onlyId = process.env.QA_PROMPT_ID;
  let promptList = selectPrompts(process.env.QA_PROMPT_FILTER);
  if (onlyId) {
    promptList = promptList.filter((p) => p.id === onlyId);
  }
  if (promptList.length === 0) {
    throw new Error(
      `no prompts selected; available: ${PROMPT_SUITE.map((p) => p.id).join(", ")}`,
    );
  }

  let summary: SummaryRow[] = [];
  try {
    summary = JSON.parse(fs.readFileSync(path.join(QA_OUT_DIR, "_summary.json"), "utf8")) as SummaryRow[];
  } catch {
    summary = [];
  }

  for (const prompt of promptList) {
    console.log(`\n[QA] ===== ${prompt.id} (${prompt.group}) — ${prompt.label} =====`);
    const t0 = Date.now();
    const captureBase = {
      promptId: prompt.id,
      group: prompt.group,
      label: prompt.label,
      input: prompt.input,
      startedAt: nowIso(),
    };
    let captureOut: Record<string, unknown> = { ...captureBase };
    try {
      const userJar = await redeemAsUser(invite.code);
      const run = await runOnePrompt(userJar, prompt.input);
      const t1 = Date.now();
      const dbRow = await captureDbRow(run.sessionId);
      fs.writeFileSync(
        path.join(QA_OUT_DIR, `${prompt.id}.view.json`),
        JSON.stringify(run.rawView, null, 2),
      );
      captureOut = {
        ...captureBase,
        sessionId: run.sessionId,
        viewKeys: Object.keys(run.rawView).sort(),
        runtimeMs: t1 - t0,
        finalStatus: run.status,
        publicationState_db: dbRow?.publicationState_col ?? null,
        publicationReason_db: dbRow?.publicationReasonCode_col ?? null,
        publicationState_view: run.publicationState_view,
        publicationReason_view: run.publicationReason_view,
        certificationTier_view: run.certificationTier_view,
        validationResult_view: run.validationResult_view,
        terminalAssessment: dbRow?.terminalAssessment ?? null,
        finalPublicAnswerSource: dbRow?.finalPublicAnswerSource ?? null,
        deliveryState: dbRow?.deliveryState ?? null,
        isHardWithheld: dbRow?.isHardWithheld ?? null,
        routePhaseCount: dbRow?.routePhaseCount ?? null,
        synthesizedOutputLen: dbRow?.synthesizedOutputLen ?? 0,
        synthesizedOutputSample: dbRow?.synthesizedOutputSample ?? null,
        finalAnswer_view: run.finalAnswer_view,
        finalAnswer_view_len: run.finalAnswer_view?.length ?? 0,
        drift_db_vs_view: (dbRow?.publicationState_col ?? null) !== run.publicationState_view,
        completedAt: nowIso(),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      captureOut = { ...captureBase, error: message, completedAt: nowIso() };
      console.error(`[QA] ${prompt.id} ERROR: ${message}`);
    }
    writeJson(`${prompt.id}.json`, captureOut);
    summary.push({
      promptId: String(captureOut.promptId),
      group: String(captureOut.group),
      sessionId: (captureOut.sessionId as number | undefined) ?? null,
      runtimeMs: (captureOut.runtimeMs as number | undefined) ?? null,
      finalStatus: (captureOut.finalStatus as string | undefined) ?? null,
      publicationState_db: (captureOut.publicationState_db as string | undefined) ?? null,
      publicationState_view: (captureOut.publicationState_view as string | undefined) ?? null,
      drift_db_vs_view: (captureOut.drift_db_vs_view as boolean | undefined) ?? null,
      finalAnswer_view_len: (captureOut.finalAnswer_view_len as number | undefined) ?? 0,
      synthesizedOutputLen: (captureOut.synthesizedOutputLen as number | undefined) ?? 0,
      finalPublicAnswerSource: (captureOut.finalPublicAnswerSource as string | undefined) ?? null,
      terminalAssessment: (captureOut.terminalAssessment as string | undefined) ?? null,
      error: (captureOut.error as string | undefined) ?? null,
    });
    writeJson("_summary.json", summary);
  }
  console.log(`\n[QA] DONE — ${summary.length} prompts captured.`);
  process.exit(0);
}

main().catch((err) => {
  console.error("[QA] fatal:", err);
  process.exit(1);
});
