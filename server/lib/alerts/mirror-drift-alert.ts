// terminal-writer-uniqueness-allow-file: Task #1058 — alert builder; the
// `publication_state:` substring appears inside email/SMS body templates,
// not as a column write.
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

/**
 * Task #1037 — canonical list of audit-log `action` values that represent
 * an outstanding mirror-drift trip. Consumed by the admin status panel
 * (GET /api/system/status) so admins can triage without raw SQL.
 */
export const MIRROR_DRIFT_AUDIT_KINDS: readonly MirrorDriftKind[] = [
  "publication_state_mirror_drift_blocked",
  "publication_state_view_drift_observed",
] as const;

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
  /**
   * Task #1040 — optional override of the piggy-backed spike-alert deps.
   * When omitted, the spike check reuses {storage, sendOpsAlert} from this
   * dep bag and the default DB-backed counter; tests inject a counter to
   * avoid touching the database.
   */
  spike?: Partial<MirrorDriftSpikeAlertDeps> & { skip?: boolean };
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
    // Task #1040 — even when the first-hit alert is deduped, run the spike
    // check so persistent drift on the same session pages on-call again
    // once the recent-window count crosses the threshold.
    await runPiggyBackedSpikeCheck(input, deps);
    return { dispatched: false, reason: "deduped (already alerted in this process)", deduped: true };
  }

  if (isDisabled(deps)) {
    dedupSet.add(key);
    await safeAudit(deps.storage, input, {
      sent: false,
      reason: "alerts disabled by env (MIRROR_DRIFT_ALERTS_DISABLED)",
    });
    // Task #1040 — first-hit and spike alerts have independent kill-switches
    // (MIRROR_DRIFT_ALERTS_DISABLED vs MIRROR_DRIFT_SPIKE_ALERTS_DISABLED).
    // Even when first-hit pages are silenced, the spike alerter should still
    // page on a sustained spike, so run the piggy-back check before returning.
    await runPiggyBackedSpikeCheck(input, deps);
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

  // Task #1040 — also run the spike check so persistent re-trips after the
  // first-hit page also page on-call.
  await runPiggyBackedSpikeCheck(input, deps);

  return { dispatched: result.sent, reason: result.reason };
}

/**
 * Task #1040 — wrapper that piggy-backs a spike check onto every
 * dispatchMirrorDriftAlert call. Reuses {storage, sendOpsAlert} from the
 * caller's dep bag and accepts overrides via `deps.spike`. Always swallows
 * errors — spike-side failures must never mask the original drift handling.
 */
async function runPiggyBackedSpikeCheck(
  input: MirrorDriftAlertInput,
  deps: MirrorDriftAlertDeps,
): Promise<void> {
  if (deps.spike?.skip) return;
  try {
    await maybeDispatchMirrorDriftSpikeAlert(
      { sessionId: input.sessionId, latestKind: input.kind },
      {
        storage: deps.spike?.storage ?? deps.storage,
        sendOpsAlert: deps.spike?.sendOpsAlert ?? deps.sendOpsAlert,
        countRecentMirrorDriftsForSession:
          deps.spike?.countRecentMirrorDriftsForSession,
        dedupSet: deps.spike?.dedupSet,
        disabled: deps.spike?.disabled,
        threshold: deps.spike?.threshold,
        windowMs: deps.spike?.windowMs,
        now: deps.spike?.now,
      },
    );
  } catch (err) {
    console.warn(
      `[MIRROR-DRIFT-SPIKE] piggy-back check threw for session ${input.sessionId}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Task #1036 — Generalized "invariant guard tripped" alert sibling.
//
// Several sibling guards in the same family already write loud audit rows
// but stay grep-only — `coverage_overwrite_attempted` (Task #1022),
// `route_lock_violation_attempted` (Task #607 lockedRouteFamily mutation
// rejection), and the various `publication_state_mirror_aborted_no_column_write`
// rows in finalization-gate.ts. On-call should hear about those the first
// time they occur for the same reason: each one signals a real upstream
// regression that the guard caught.
//
// The semantics mirror dispatchMirrorDriftAlert exactly:
//   - Dedup per (sessionId, kind) within the process lifetime.
//   - Kill-switch env var `INVARIANT_GUARD_ALERTS_DISABLED=1`.
//   - Writes an `invariant_guard_alert_dispatched` audit row recording the
//     dispatch outcome (sent / suppressed / failed / no-recipient).
//   - Never throws; alert-side failures are warn-logged and absorbed.
//
// Callers supply the human-readable description, consequence, runbook path,
// and a small "diff" of label→value pairs that frame what the guard caught.
// The kind is an opaque string (the source audit code) — the helper does not
// hardcode any kind list, so any future invariant guard can opt in by name
// without touching this module.
// ---------------------------------------------------------------------------

export const INVARIANT_GUARD_ALERT_AUDIT_ACTION =
  "invariant_guard_alert_dispatched";

export const INVARIANT_GUARD_ALERTS_DISABLED_ENV =
  "INVARIANT_GUARD_ALERTS_DISABLED";

export interface InvariantGuardAlertInput {
  sessionId: number;
  /** Source audit code that tripped (e.g. "coverage_overwrite_attempted"). */
  kind: string;
  /** One-line label rendered in the email subject after the session id. */
  shortLabel: string;
  /** What the guard caught and why it's bad. */
  description: string;
  /** Downstream impact for on-call to understand urgency. */
  consequence: string;
  /** Runbook path printed in the email body. */
  runbookPath: string;
  /**
   * Small list of labelled values that frame the diff (e.g. "existing" vs
   * "rejected"). Rendered verbatim in both the text and HTML body.
   */
  diff: Array<{ label: string; value: string | null }>;
  /** Originating task id for breadcrumb in the audit row details. */
  taskId?: number;
  /** Optional extra context preserved on the audit row. */
  extra?: Record<string, unknown>;
}

export interface InvariantGuardAlertDeps {
  storage: Pick<IStorage, "createAuditLog">;
  sendOpsAlert: SendOpsAlertFn;
  dedupSet?: Set<string>;
  /** Override env-based kill switch for tests. */
  disabled?: boolean;
}

const processInvariantDedupSet = new Set<string>();

/** Test helper — clears the process-wide invariant-guard dedup memory. */
export function __resetInvariantGuardAlertDedupForTests(): void {
  processInvariantDedupSet.clear();
}

function isInvariantDisabled(deps: InvariantGuardAlertDeps): boolean {
  if (typeof deps.disabled === "boolean") return deps.disabled;
  const raw = process.env[INVARIANT_GUARD_ALERTS_DISABLED_ENV];
  return raw === "1" || raw === "true";
}

export async function dispatchInvariantGuardAlert(
  input: InvariantGuardAlertInput,
  deps: InvariantGuardAlertDeps,
): Promise<{ dispatched: boolean; reason?: string; deduped?: boolean }> {
  const key = `${input.sessionId}:${input.kind}`;
  const dedupSet = deps.dedupSet ?? processInvariantDedupSet;
  if (dedupSet.has(key)) {
    return {
      dispatched: false,
      reason: "deduped (already alerted in this process)",
      deduped: true,
    };
  }

  if (isInvariantDisabled(deps)) {
    dedupSet.add(key);
    await safeInvariantAudit(deps.storage, input, {
      sent: false,
      reason: `alerts disabled by env (${INVARIANT_GUARD_ALERTS_DISABLED_ENV})`,
    });
    return { dispatched: false, reason: "alerts disabled by env" };
  }

  const at = new Date().toISOString();
  const subject =
    `[RESONANCE] invariant guard tripped — session #${input.sessionId} (${input.shortLabel})`;

  const diffLinesText = input.diff
    .map((d) => `${d.label}: ${d.value ?? "<null>"}`)
    .join("\n");
  const diffLinesHtml = input.diff
    .map(
      (d) => `${escHtml(d.label)}: ${escHtml(String(d.value ?? "<null>"))}`,
    )
    .join("\n");

  const textBody = [
    "RESONANCE operator alert — invariant guard tripped",
    "",
    `Audit code:  ${input.kind}`,
    `Session ID:  ${input.sessionId}`,
    `Detected at: ${at}`,
    "",
    diffLinesText,
    "",
    "What this means:",
    input.description,
    "",
    "User impact:",
    input.consequence,
    "",
    `Runbook: ${input.runbookPath}`,
    "",
    "This alert will not re-fire for this session/kind until the process restarts.",
  ].join("\n");

  const htmlBody =
    `<pre style="font-family:monospace;">[RESONANCE] invariant guard tripped\n\n` +
    `Audit code:  ${escHtml(input.kind)}\n` +
    `Session ID:  ${input.sessionId}\n` +
    `Detected at: ${escHtml(at)}\n\n` +
    `${diffLinesHtml}\n\n` +
    `${escHtml(input.description)}\n\n` +
    `Runbook: ${escHtml(input.runbookPath)}</pre>`;

  let result: NotificationResult;
  try {
    result = await deps.sendOpsAlert({ subject, textBody, htmlBody });
  } catch (err) {
    result = {
      sent: false,
      reason: err instanceof Error ? err.message : String(err),
    };
    console.warn(
      `[INVARIANT-GUARD-ALERT] sendOpsAlert threw for session ${input.sessionId} (${input.kind}): ${result.reason}`,
    );
  }

  dedupSet.add(key);
  await safeInvariantAudit(deps.storage, input, result);

  if (result.sent) {
    console.error(
      `[INVARIANT-GUARD-ALERT] Operator alert dispatched for session ${input.sessionId} (${input.kind}) → ${result.email}`,
    );
  } else {
    console.warn(
      `[INVARIANT-GUARD-ALERT] Operator alert NOT dispatched for session ${input.sessionId} (${input.kind}): ${result.reason}`,
    );
  }

  return { dispatched: result.sent, reason: result.reason };
}

async function safeInvariantAudit(
  storage: Pick<IStorage, "createAuditLog">,
  input: InvariantGuardAlertInput,
  result: NotificationResult,
): Promise<void> {
  try {
    await storage.createAuditLog({
      sessionId: input.sessionId,
      action: INVARIANT_GUARD_ALERT_AUDIT_ACTION,
      details: {
        task: input.taskId ?? 1036,
        sourceAuditCode: input.kind,
        diff: input.diff,
        dispatched: result.sent,
        reason: result.sent ? null : result.reason ?? null,
        recipient: result.email ?? null,
        extra: input.extra ?? null,
        timestamp: Date.now(),
      },
    });
  } catch (err) {
    console.warn(
      `[INVARIANT-GUARD-ALERT] Failed to write dispatch audit row for session ${input.sessionId}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Task #1040 — Spike alerter.
//
// dispatchMirrorDriftAlert dedupes per (sessionId, kind) for the entire
// process lifetime, so a buggy session that trips the guard hundreds of
// times after the first hit becomes invisible in the on-call inbox once
// that first page goes out. Task #1037's admin status panel made the
// volume visible in the UI but did not page anyone.
//
// This sibling alerter watches recent mirror-drift audit-row volume per
// session and pages on-call when a single session crosses a threshold
// (default 25 trips in 1h). It piggy-backs on every dispatchMirrorDriftAlert
// call (including the deduped no-op path) so we don't have to introduce a
// new periodic worker.
//
// Semantics:
//   - Counts recent rows in MIRROR_DRIFT_AUDIT_KINDS for the given session
//     within the last MIRROR_DRIFT_SPIKE_WINDOW_MS.
//   - Dispatches when count > MIRROR_DRIFT_SPIKE_THRESHOLD.
//   - Dedupes per (sessionId, hourBucket) so we page at most once per
//     wall-clock hour per session even if the spike persists.
//   - Kill-switch env var `MIRROR_DRIFT_SPIKE_ALERTS_DISABLED=1`.
//   - Writes a `publication_state_mirror_drift_spike_dispatched` audit row
//     recording the dispatch outcome (sent / suppressed / failed).
//   - Never throws; failures warn-log and are absorbed.
// ---------------------------------------------------------------------------

export const MIRROR_DRIFT_SPIKE_ALERT_AUDIT_ACTION =
  "publication_state_mirror_drift_spike_dispatched";

export const MIRROR_DRIFT_SPIKE_ALERTS_DISABLED_ENV =
  "MIRROR_DRIFT_SPIKE_ALERTS_DISABLED";

export const MIRROR_DRIFT_SPIKE_THRESHOLD_ENV =
  "MIRROR_DRIFT_SPIKE_THRESHOLD";

export const MIRROR_DRIFT_SPIKE_WINDOW_MS_ENV =
  "MIRROR_DRIFT_SPIKE_WINDOW_MS";

export const DEFAULT_MIRROR_DRIFT_SPIKE_THRESHOLD = 25;
export const DEFAULT_MIRROR_DRIFT_SPIKE_WINDOW_MS = 60 * 60 * 1000;

export type CountRecentMirrorDriftsForSessionFn = (
  sessionId: number,
  windowMs: number,
) => Promise<number>;

export interface MirrorDriftSpikeAlertDeps {
  storage: Pick<IStorage, "createAuditLog">;
  sendOpsAlert: SendOpsAlertFn;
  /** Counts recent mirror-drift audit rows for the session within windowMs. */
  countRecentMirrorDriftsForSession?: CountRecentMirrorDriftsForSessionFn;
  /** Optional process-wide dedup set; defaults to the module-level set. */
  dedupSet?: Set<string>;
  /** Override env-based kill-switch for tests. */
  disabled?: boolean;
  /** Override threshold for tests (default reads env / DEFAULT). */
  threshold?: number;
  /** Override window for tests (default reads env / DEFAULT). */
  windowMs?: number;
  /** Override the wall-clock hour bucket for tests. */
  now?: () => number;
}

const processSpikeDedupSet = new Set<string>();

/** Test helper — clears the process-wide spike dedup memory. */
export function __resetMirrorDriftSpikeAlertDedupForTests(): void {
  processSpikeDedupSet.clear();
}

function isSpikeDisabled(deps: MirrorDriftSpikeAlertDeps): boolean {
  if (typeof deps.disabled === "boolean") return deps.disabled;
  const raw = process.env[MIRROR_DRIFT_SPIKE_ALERTS_DISABLED_ENV];
  return raw === "1" || raw === "true";
}

function spikeThreshold(deps: MirrorDriftSpikeAlertDeps): number {
  if (typeof deps.threshold === "number" && Number.isFinite(deps.threshold)) {
    return Math.max(1, Math.floor(deps.threshold));
  }
  const raw = process.env[MIRROR_DRIFT_SPIKE_THRESHOLD_ENV];
  if (raw) {
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return DEFAULT_MIRROR_DRIFT_SPIKE_THRESHOLD;
}

function spikeWindowMs(deps: MirrorDriftSpikeAlertDeps): number {
  if (typeof deps.windowMs === "number" && deps.windowMs > 0) {
    return Math.floor(deps.windowMs);
  }
  const raw = process.env[MIRROR_DRIFT_SPIKE_WINDOW_MS_ENV];
  if (raw) {
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return DEFAULT_MIRROR_DRIFT_SPIKE_WINDOW_MS;
}

/**
 * Default DB-backed counter. Lazy-imports drizzle/schema so unit tests that
 * inject their own counter never have to mock the DB layer.
 */
async function defaultCountRecentMirrorDriftsForSession(
  sessionId: number,
  windowMs: number,
): Promise<number> {
  const { db } = require("../../db");
  const { auditLogs } = require("@shared/schema");
  const { and, eq, gte, inArray, sql } = require("drizzle-orm");
  const since = new Date(Date.now() - windowMs);
  const rows = await db
    .select({ c: sql`count(*)::int` })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.sessionId, sessionId),
        inArray(auditLogs.action, MIRROR_DRIFT_AUDIT_KINDS as unknown as string[]),
        gte(auditLogs.createdAt, since),
      ),
    );
  const c = rows?.[0]?.c;
  const n = typeof c === "number" ? c : Number(c);
  return Number.isFinite(n) ? n : 0;
}

export interface MaybeDispatchMirrorDriftSpikeAlertResult {
  dispatched: boolean;
  /** True when the recent-window count exceeded the threshold. */
  spiked: boolean;
  /** True when the spike was suppressed by the per-(session, hour) dedup. */
  deduped?: boolean;
  recentCount: number;
  threshold: number;
  windowMs: number;
  reason?: string;
}

/**
 * Counts recent mirror-drift rows for the given session and dispatches a
 * spike alert if the threshold is crossed. Safe to call on every drift
 * observation — the per-(session, hour) dedup keeps wall-clock paging
 * bounded.
 */
export async function maybeDispatchMirrorDriftSpikeAlert(
  args: { sessionId: number; latestKind?: MirrorDriftKind },
  deps: MirrorDriftSpikeAlertDeps,
): Promise<MaybeDispatchMirrorDriftSpikeAlertResult> {
  const threshold = spikeThreshold(deps);
  const windowMs = spikeWindowMs(deps);
  const counter =
    deps.countRecentMirrorDriftsForSession ??
    defaultCountRecentMirrorDriftsForSession;

  let recentCount = 0;
  try {
    recentCount = await counter(args.sessionId, windowMs);
  } catch (err) {
    console.warn(
      `[MIRROR-DRIFT-SPIKE] count query failed for session ${args.sessionId}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return {
      dispatched: false,
      spiked: false,
      recentCount: 0,
      threshold,
      windowMs,
      reason: "count query failed",
    };
  }

  if (recentCount <= threshold) {
    return {
      dispatched: false,
      spiked: false,
      recentCount,
      threshold,
      windowMs,
    };
  }

  const now = deps.now ? deps.now() : Date.now();
  const hourBucket = Math.floor(now / (60 * 60 * 1000));
  const key = `${args.sessionId}:${hourBucket}`;
  const dedupSet = deps.dedupSet ?? processSpikeDedupSet;
  if (dedupSet.has(key)) {
    return {
      dispatched: false,
      spiked: true,
      deduped: true,
      recentCount,
      threshold,
      windowMs,
      reason: "deduped (already alerted in this hour bucket)",
    };
  }

  if (isSpikeDisabled(deps)) {
    dedupSet.add(key);
    await safeSpikeAudit(deps.storage, args.sessionId, {
      sent: false,
      reason: `alerts disabled by env (${MIRROR_DRIFT_SPIKE_ALERTS_DISABLED_ENV})`,
    }, { recentCount, threshold, windowMs, latestKind: args.latestKind });
    return {
      dispatched: false,
      spiked: true,
      recentCount,
      threshold,
      windowMs,
      reason: "alerts disabled by env",
    };
  }

  const at = new Date(now).toISOString();
  const windowMinutes = Math.round(windowMs / 60000);
  const subject =
    `[RESONANCE] publication-state mirror-drift SPIKE — session #${args.sessionId} (${recentCount} trips in ${windowMinutes}m)`;

  const textBody = [
    "RESONANCE operator alert — publication-state mirror-drift SPIKE",
    "",
    `Session ID:       ${args.sessionId}`,
    `Recent trips:     ${recentCount}`,
    `Threshold:        ${threshold}`,
    `Window:           ${windowMinutes} minutes`,
    `Detected at:      ${at}`,
    args.latestKind ? `Most recent kind: ${args.latestKind}` : "",
    "",
    "What this means:",
    "A single session has tripped the publication-state mirror-drift",
    "guard repeatedly within the recent window. The first-hit alert was",
    "already sent (see publication_state_mirror_drift_alert_dispatched).",
    "Persistent re-trips mean the upstream caller is still actively",
    "writing divergent state and the bug has not been mitigated.",
    "",
    "Action:",
    "Open the admin status panel (mirrorDriftAlerts block) for the full",
    "diff sample for this session, or query audit_logs directly:",
    "  SELECT id, action, created_at, details",
    "    FROM audit_logs",
    `   WHERE session_id = ${args.sessionId}`,
    "     AND action IN (",
    "       'publication_state_mirror_drift_blocked',",
    "       'publication_state_view_drift_observed'",
    "     )",
    "   ORDER BY id DESC",
    "   LIMIT 50;",
    "",
    "Runbook: docs/runbooks/publication-state-mirror-drift.md",
    "",
    "Spike alerts are deduped per (sessionId, wall-clock hour). If the",
    "spike persists across hours, a fresh page will fire each hour.",
  ]
    .filter((line) => line !== "")
    .join("\n");

  const htmlBody =
    `<pre style="font-family:monospace;">[RESONANCE] publication-state mirror-drift SPIKE\n\n` +
    `Session ID:       ${args.sessionId}\n` +
    `Recent trips:     ${recentCount}\n` +
    `Threshold:        ${threshold}\n` +
    `Window:           ${windowMinutes} minutes\n` +
    `Detected at:      ${escHtml(at)}\n` +
    (args.latestKind ? `Most recent kind: ${escHtml(args.latestKind)}\n` : "") +
    `\nA single session is repeatedly tripping the publication-state mirror\n` +
    `guard. Open the admin status panel or query audit_logs for the full\n` +
    `diff sample.\n\n` +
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
      `[MIRROR-DRIFT-SPIKE] sendOpsAlert threw for session ${args.sessionId}: ${result.reason}`,
    );
  }

  dedupSet.add(key);
  await safeSpikeAudit(deps.storage, args.sessionId, result, {
    recentCount,
    threshold,
    windowMs,
    latestKind: args.latestKind,
  });

  if (result.sent) {
    console.error(
      `[MIRROR-DRIFT-SPIKE] Spike alert dispatched for session ${args.sessionId} (${recentCount} trips) → ${result.email}`,
    );
  } else {
    console.warn(
      `[MIRROR-DRIFT-SPIKE] Spike alert NOT dispatched for session ${args.sessionId}: ${result.reason}`,
    );
  }

  return {
    dispatched: result.sent,
    spiked: true,
    recentCount,
    threshold,
    windowMs,
    reason: result.sent ? undefined : result.reason,
  };
}

async function safeSpikeAudit(
  storage: Pick<IStorage, "createAuditLog">,
  sessionId: number,
  result: NotificationResult,
  ctx: {
    recentCount: number;
    threshold: number;
    windowMs: number;
    latestKind?: MirrorDriftKind;
  },
): Promise<void> {
  try {
    await storage.createAuditLog({
      sessionId,
      action: MIRROR_DRIFT_SPIKE_ALERT_AUDIT_ACTION,
      details: {
        task: 1040,
        recentCount: ctx.recentCount,
        threshold: ctx.threshold,
        windowMs: ctx.windowMs,
        latestKind: ctx.latestKind ?? null,
        dispatched: result.sent,
        reason: result.sent ? null : result.reason ?? null,
        recipient: result.email ?? null,
        timestamp: Date.now(),
      },
    });
  } catch (err) {
    console.warn(
      `[MIRROR-DRIFT-SPIKE] Failed to write dispatch audit row for session ${sessionId}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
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
