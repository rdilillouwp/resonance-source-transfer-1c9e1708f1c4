// Task #1033 — Surface mirror-drift alerts so on-call sees them in real time.
//
// Two audit codes — `publication_state_mirror_drift_blocked` (storage rejected
// a mismatched AI-envelope mirror write) and `publication_state_view_drift_observed`
// (the public /view endpoint detected a stale envelope mirror) — both indicate
// an upstream programming bug that the Task #1031 publication-state guard
// caught at the boundary. Until this module they only landed in audit-logs
// and were invisible to on-call.
//
// This helper:
//   - Composes an operator alert email (subject + text + html) that always
//     includes the sessionId and the column-vs-mirror diff so the on-call
//     can jump straight to the offending row.
//   - Sends via the same `sendOpsAlert` pipeline used by the receipt-archive
//     scheduler and the stuck/ghost-session watchdogs. Recipient resolves
//     from `OPS_ALERT_EMAIL` (preferred) or `ADMIN_EMAIL` (fallback).
//   - Dedupes per (sessionId, kind) within the process so a chatty viewer
//     loop on a single drifted session can only page on-call once per
//     process lifetime. A persistent re-occurrence after a restart will
//     re-page, which is the desired behavior.
//   - Writes a `publication_state_mirror_drift_alert_dispatched` audit row
//     that records whether the dispatch succeeded so admins can correlate
//     the original drift row with the alert outcome.
//   - Honors `MIRROR_DRIFT_ALERTS_DISABLED=1` as a kill-switch (alerts
//     suppressed; audit row still records the suppression).
//   - Never throws — alert-side failures are logged at warn but never mask
//     the original drift handling.

import type { IStorage } from "../../storage";
import type { NotificationResult } from "../email-service";

export const MIRROR_DRIFT_ALERT_AUDIT_ACTION =
  "publication_state_mirror_drift_alert_dispatched";

export const MIRROR_DRIFT_ALERTS_DISABLED_ENV = "MIRROR_DRIFT_ALERTS_DISABLED";

export type MirrorDriftKind =
  | "publication_state_mirror_drift_blocked"
  | "publication_state_view_drift_observed";

export interface MirrorDriftAlertInput {
  sessionId: number;
  kind: MirrorDriftKind;
  columnPublicationState: string | null;
  mirrorPublicationState: string | null;
  /** Optional extra context preserved on the audit row (e.g. mode flag). */
  extra?: Record<string, unknown>;
}

export type SendOpsAlertFn = (opts: {
  subject: string;
  htmlBody: string;
  textBody: string;
  recipientEmail?: string | null;
}) => Promise<NotificationResult>;

export interface MirrorDriftAlertDeps {
  storage: Pick<IStorage, "createAuditLog">;
  sendOpsAlert: SendOpsAlertFn;
  /**
   * Optional process-wide dedup set. Defaults to the module-level set,
   * but tests inject a fresh one to avoid cross-test bleed.
   */
  dedupSet?: Set<string>;
  /** Override env-based kill switch for tests. */
  disabled?: boolean;
}

const processDedupSet = new Set<string>();

/** Test helper — clears the process-wide dedup memory. */
export function __resetMirrorDriftAlertDedupForTests(): void {
  processDedupSet.clear();
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isDisabled(deps: MirrorDriftAlertDeps): boolean {
  if (typeof deps.disabled === "boolean") return deps.disabled;
  const raw = process.env[MIRROR_DRIFT_ALERTS_DISABLED_ENV];
  return raw === "1" || raw === "true";
}

function dedupKey(input: MirrorDriftAlertInput): string {
  return `${input.sessionId}:${input.kind}`;
}

function describeKind(kind: MirrorDriftKind): {
  shortLabel: string;
  description: string;
  consequence: string;
} {
  if (kind === "publication_state_mirror_drift_blocked") {
    return {
      shortLabel: "mirror write rejected",
      description:
        "The storage layer rejected an AI-envelope publication-state mirror " +
        "write because it disagreed with the persisted sessions.publication_state " +
        "column. A caller bypassed the canonical column-write path.",
      consequence:
        "The session will not have a coherent envelope mirror until the upstream " +
        "caller is fixed. The column remains authoritative, but downstream " +
        "consumers reading the envelope mirror will be inconsistent until then.",
    };
  }
  return {
    shortLabel: "stale envelope observed at /view",
    description:
      "The public /api/public/session/:id/view endpoint observed an " +
      "adaptiveIntelligence.publicationState that disagreed with the persisted " +
      "sessions.publication_state column. The column is authoritative, but the " +
      "envelope mirror is stale or was bypassed.",
    consequence:
      "Public viewers received the correct publication state (the column wins), " +
      "but the divergence indicates a write path that did not gate the mirror " +
      "on a successful column write.",
  };
}

export async function dispatchMirrorDriftAlert(
  input: MirrorDriftAlertInput,
  deps: MirrorDriftAlertDeps,
): Promise<{ dispatched: boolean; reason?: string; deduped?: boolean }> {
  const key = dedupKey(input);
  const dedupSet = deps.dedupSet ?? processDedupSet;
  if (dedupSet.has(key)) {
    return { dispatched: false, reason: "deduped (already alerted in this process)", deduped: true };
  }

  if (isDisabled(deps)) {
    dedupSet.add(key);
    await safeAudit(deps.storage, input, {
      sent: false,
      reason: "alerts disabled by env (MIRROR_DRIFT_ALERTS_DISABLED)",
    });
    return { dispatched: false, reason: "alerts disabled by env" };
  }

  const meta = describeKind(input.kind);
  const at = new Date().toISOString();
  const subject =
    `[RESONANCE] publication-state drift detected — session #${input.sessionId} (${meta.shortLabel})`;

  const textBody = [
    "RESONANCE operator alert — publication-state mirror drift",
    "",
    `Audit code:  ${input.kind}`,
    `Session ID:  ${input.sessionId}`,
    `Detected at: ${at}`,
    "",
    `Column publication_state: ${input.columnPublicationState ?? "<null>"}`,
    `Mirror publication_state: ${input.mirrorPublicationState ?? "<null>"}`,
    "",
    "What this means:",
    meta.description,
    "",
    "User impact:",
    meta.consequence,
    "",
    "Runbook: docs/runbooks/publication-state-mirror-drift.md",
    "",
    "This alert will not re-fire for this session until the process restarts.",
  ].join("\n");

  const htmlBody =
    `<pre style="font-family:monospace;">[RESONANCE] publication-state mirror drift\n\n` +
    `Audit code:  ${escHtml(input.kind)}\n` +
    `Session ID:  ${input.sessionId}\n` +
    `Detected at: ${escHtml(at)}\n\n` +
    `Column publication_state: ${escHtml(String(input.columnPublicationState ?? "<null>"))}\n` +
    `Mirror publication_state: ${escHtml(String(input.mirrorPublicationState ?? "<null>"))}\n\n` +
    `${escHtml(meta.description)}\n\n` +
    `Runbook: docs/runbooks/publication-state-mirror-drift.md</pre>`;

  let result: NotificationResult;
  try {
    result = await deps.sendOpsAlert({ subject, textBody, htmlBody });
  } catch (err) {
    result = {
      sent: false,
      reason: err instanceof Error ? err.message : String(err),
    };
    console.warn(
      `[MIRROR-DRIFT-ALERT] sendOpsAlert threw for session ${input.sessionId} (${input.kind}): ${result.reason}`,
    );
  }

  // Mark deduped on attempt — even if the send was skipped (no SMTP / no
  // recipient), we don't want to retry on every subsequent drift in the
  // same process. The audit row records the reason for ops review.
  dedupSet.add(key);

  await safeAudit(deps.storage, input, result);

  if (result.sent) {
    console.error(
      `[MIRROR-DRIFT-ALERT] Operator alert dispatched for session ${input.sessionId} (${input.kind}) → ${result.email}`,
    );
  } else {
    console.warn(
      `[MIRROR-DRIFT-ALERT] Operator alert NOT dispatched for session ${input.sessionId} (${input.kind}): ${result.reason}`,
    );
  }

  return { dispatched: result.sent, reason: result.reason };
}

async function safeAudit(
  storage: Pick<IStorage, "createAuditLog">,
  input: MirrorDriftAlertInput,
  result: NotificationResult,
): Promise<void> {
  try {
    await storage.createAuditLog({
      sessionId: input.sessionId,
      action: MIRROR_DRIFT_ALERT_AUDIT_ACTION,
      details: {
        task: 1033,
        sourceAuditCode: input.kind,
        columnPublicationState: input.columnPublicationState,
        mirrorPublicationState: input.mirrorPublicationState,
        dispatched: result.sent,
        reason: result.sent ? null : result.reason ?? null,
        recipient: result.email ?? null,
        extra: input.extra ?? null,
        timestamp: Date.now(),
      },
    });
  } catch (err) {
    console.warn(
      `[MIRROR-DRIFT-ALERT] Failed to write dispatch audit row for session ${input.sessionId}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
