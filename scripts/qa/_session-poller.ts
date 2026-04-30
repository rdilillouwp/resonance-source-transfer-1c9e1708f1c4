/**
 * Heartbeat-aware session poller — extracted from
 * `scripts/audit/live-rerun-2026-04-28-corrected.ts` (Task #1153) so future
 * live-battery audit scripts (regression sweeps, A/B comparisons, soak
 * tests) can reuse the same stall-detection contract without copy-paste
 * drift.
 *
 * Contract recap (preserved byte-for-byte from the originating script):
 *
 *   A_PROGRESSING_TERMINAL — session reached a terminal status normally
 *   B_STALE_WATCHDOG       — backend stopped advancing (heartbeat-stale, non-terminal)
 *   C_TERMINAL_MISSED      — terminal reached but the runner missed it; detected on final re-check
 *   D_SUBMISSION_FAILURE   — submit failed before a sessionId was ever assigned
 *
 * A session is only declared STALE_WATCHDOG when:
 *   (a) status is non-terminal, AND
 *   (b) no tracked progress signal has changed for ≥ stallThresholdMs, AND
 *   (c) (now - updatedAt) ≥ stallThresholdMs
 * There is no fixed wall-clock cap — long-running deep-analysis prompts
 * can run as long as the backend keeps advancing.
 *
 * `pollOne` and `fetchDiagnosticSnapshot` query the `sessions` table
 * directly via the shared `db` handle; tests mock `../../server/db` to
 * exercise the polling logic without standing up a real database.
 */
import { eq } from "drizzle-orm";
import { db } from "../../server/db.js";
import { sessions } from "../../shared/schema.js";
import {
  TERMINAL_STATUSES,
  isDeliveryTerminal,
  type AdaptiveIntelligence,
} from "./_lib.js";

/**
 * Failure-mode taxonomy for the heartbeat-aware runner.
 * Persisted only to the runner's internal state file — must not appear
 * in any public-facing rerun.json, responses.json, REPORT.md, or REPORT.pdf.
 */
export type FailureMode =
  | "A_PROGRESSING_TERMINAL"
  | "B_STALE_WATCHDOG"
  | "C_TERMINAL_MISSED"
  | "D_SUBMISSION_FAILURE"
  // Task #1202 Phase A: any residual 403 / 429 from the production
  // anti-abuse gate (after the bypass header has been sent) means the
  // bypass token was wrong / expired / for a different IP. The verdict
  // roll-up treats `productionBlockedCount > 0 && noSuccessPath` as
  // unable-to-emit-GO so a misconfigured bypass cannot silently produce
  // a vacuous PASS.
  | "E_PRODUCTION_BLOCKED";

/**
 * Heartbeat-rich snapshot of a session row. Captures every scalar field
 * the runner uses to decide "is this session still progressing?".
 *
 * Snapshot comparison (see `snapshotChanged`) compares ONLY these scalar
 * fields. The full `adaptiveIntelligence` JSON, `runtimeLayers`,
 * `terminalTruthSnapshot`, `terminalAssessment`, and `artifactDocument`
 * blobs are never deep-compared — internal churn inside those is not by
 * itself a heartbeat signal.
 *
 * Note: `completedCount` is an alias for `currentPhaseIndex` (see
 * server/routes.ts:10653) — the codebase already exposes them as the
 * same value.
 */
export interface SessionSnapshot {
  status: string | null;
  finalStatus: string | null;
  outputStatus: string | null;
  currentPhaseIndex: number | null;
  /** Alias for currentPhaseIndex — kept for log readability. */
  completedCount: number | null;
  /** ISO string (or null) for stable equality compare. */
  lastPhaseCompletedAt: string | null;
  /** ISO string (or null) for stable equality compare. */
  updatedAt: string | null;
  /** adaptiveIntelligence.deliveryState — the single string field, NOT the parent object. */
  deliveryState: string | null;
}

export function isTerminalSnapshot(snap: SessionSnapshot): boolean {
  return (
    (snap.status !== null && TERMINAL_STATUSES.has(snap.status)) ||
    isDeliveryTerminal(snap.deliveryState)
  );
}

export function snapshotChanged(
  prev: SessionSnapshot | null,
  next: SessionSnapshot,
): boolean {
  if (prev === null) return true;
  return (
    prev.status !== next.status ||
    prev.finalStatus !== next.finalStatus ||
    prev.outputStatus !== next.outputStatus ||
    prev.currentPhaseIndex !== next.currentPhaseIndex ||
    prev.lastPhaseCompletedAt !== next.lastPhaseCompletedAt ||
    prev.updatedAt !== next.updatedAt ||
    prev.deliveryState !== next.deliveryState
  );
}

/** Tracked heartbeat field names — kept in one place for diagnostics. */
export const TRACKED_FIELDS = [
  "status",
  "finalStatus",
  "outputStatus",
  "currentPhaseIndex",
  "lastPhaseCompletedAt",
  "updatedAt",
  "deliveryState",
] as const;
export type TrackedField = (typeof TRACKED_FIELDS)[number];

/**
 * Diff two snapshots, returning the field names that changed.
 * When `prev` is null the snapshot is the first observation — return
 * the explicit sentinel so callers can distinguish "fresh" from
 * "seen-and-stable".
 */
export function changedFields(
  prev: SessionSnapshot | null,
  next: SessionSnapshot,
): TrackedField[] | ["<initial>"] {
  if (prev === null) return ["<initial>"];
  const out: TrackedField[] = [];
  for (const field of TRACKED_FIELDS) {
    if (prev[field] !== next[field]) out.push(field);
  }
  return out;
}

/**
 * Diff two snapshots, returning the field names that stayed identical.
 * Used by the stall-diagnostic to make "what stopped moving" explicit.
 */
export function unchangedFields(
  prev: SessionSnapshot | null,
  next: SessionSnapshot,
): TrackedField[] {
  if (prev === null) return [];
  const out: TrackedField[] = [];
  for (const field of TRACKED_FIELDS) {
    if (prev[field] === next[field]) out.push(field);
  }
  return out;
}

export async function pollOne(sessionId: number): Promise<SessionSnapshot> {
  const [row] = await db
    .select({
      status: sessions.status,
      finalStatus: sessions.finalStatus,
      outputStatus: sessions.outputStatus,
      currentPhaseIndex: sessions.currentPhaseIndex,
      lastPhaseCompletedAt: sessions.lastPhaseCompletedAt,
      updatedAt: sessions.updatedAt,
      ai: sessions.adaptiveIntelligence,
    })
    .from(sessions)
    .where(eq(sessions.id, sessionId));
  if (!row) {
    return {
      status: null,
      finalStatus: null,
      outputStatus: null,
      currentPhaseIndex: null,
      completedCount: null,
      lastPhaseCompletedAt: null,
      updatedAt: null,
      deliveryState: null,
    };
  }
  const ai = (row.ai ?? {}) as AdaptiveIntelligence;
  const phase = row.currentPhaseIndex ?? null;
  return {
    status: row.status ?? null,
    finalStatus: row.finalStatus ?? null,
    outputStatus: row.outputStatus ?? null,
    currentPhaseIndex: phase,
    completedCount: phase,
    lastPhaseCompletedAt: row.lastPhaseCompletedAt
      ? row.lastPhaseCompletedAt.toISOString()
      : null,
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
    deliveryState: ai.deliveryState ?? null,
  };
}

/**
 * Fetch a sanitized session row for the stall-diagnostic snapshot.
 * Excludes large jsonb blobs (`runtimeLayers`, `terminalTruthSnapshot`,
 * `terminalAssessment`, `artifactDocument`, `adaptiveIntelligence`) so
 * the dump stays readable. Returns `null` if the row vanished.
 */
export async function fetchDiagnosticSnapshot(
  sessionId: number,
): Promise<Record<string, unknown> | null> {
  const [row] = await db
    .select({
      id: sessions.id,
      status: sessions.status,
      finalStatus: sessions.finalStatus,
      outputStatus: sessions.outputStatus,
      failureReason: sessions.failureReason,
      currentPhaseIndex: sessions.currentPhaseIndex,
      phaseRoute: sessions.phaseRoute,
      routeProfile: sessions.routeProfile,
      lastPhaseCompletedAt: sessions.lastPhaseCompletedAt,
      updatedAt: sessions.updatedAt,
      createdAt: sessions.createdAt,
      publicationState: sessions.publicationState,
      publicationReasonCode: sessions.publicationReasonCode,
      snapshotStatus: sessions.snapshotStatus,
      baselineStatus: sessions.baselineStatus,
      baselineLastError: sessions.baselineLastError,
      baselineRetryCount: sessions.baselineRetryCount,
    })
    .from(sessions)
    .where(eq(sessions.id, sessionId));
  if (!row) return null;
  return {
    ...row,
    lastPhaseCompletedAt: row.lastPhaseCompletedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt?.toISOString() ?? null,
    createdAt: row.createdAt?.toISOString() ?? null,
  };
}

/**
 * Minimum row shape mutated by the heartbeat-aware poller. Audit scripts
 * can extend this with whatever fields they persist (prompt, posture,
 * answer, etc.) — the poller only touches the fields listed here.
 */
export interface PollableRow {
  idx: number;
  sessionId: number | null;
  terminalAt?: string;
  terminalStatus?: string | null;
  failureMode?: FailureMode;
  error?: string | null;
}

/**
 * Structured payload describing a single B_STALE_WATCHDOG declaration.
 * Mirrors the diagnostic stdout block the poller already prints so
 * consumers can persist it (e.g. as a sidecar JSON file under their
 * report directory) without having to reconstruct the data.
 *
 * Emitted to the optional `onStall` callback at the moment the poller
 * decides to declare a stall, after the diagnostic block has been
 * logged but before the trailing log lines — giving callers a clean
 * insertion point for "diagnostic sidecar: <path>" log lines while
 * keeping all serialization concerns out of the poller.
 */
export interface StallEvent {
  /** Why the watchdog fired. */
  trigger: "heartbeat_stale" | "vanished_row";
  sessionId: number;
  /** Row identifier supplied by the consumer (matches PollableRow.idx). */
  idx: number;
  /** Runner-side timestamps and thresholds. */
  runner: {
    sessionStartAt: string;
    /** Last time any tracked field changed. Null when nothing was ever observed. */
    lastProgressAt: string | null;
    declaredStallAt: string;
    secondsSinceLastProgress: number;
    secondsSinceSubmit: number;
    /** Backend-side heartbeat age (now - updatedAt). Null when updatedAt is unavailable. */
    heartbeatAgeSec: number | null;
    stallThresholdMs: number;
  };
  /** Heartbeat snapshot context — what the runner saw vs. what it last saw move. */
  snapshot: {
    current: SessionSnapshot;
    lastProgress: SessionSnapshot | null;
    /** Tracked fields that changed since lastProgress (or `["<initial>"]`). */
    changedFields: string[];
    /** Tracked fields unchanged since lastProgress. */
    unchangedFields: string[];
  };
  /** Sanitized session row (large jsonb blobs excluded). Null if the row vanished. */
  sessionRow: Record<string, unknown> | null;
}

export interface PollUntilTerminalOptions {
  /** Wall-clock interval between polls. Default: 5000ms. */
  pollIntervalMs?: number;
  /**
   * Local-progress AND server-heartbeat staleness threshold for the
   * STALE_WATCHDOG declaration. Default: 120_000ms (2 minutes).
   */
  stallThresholdMs?: number;
  /** Force a status line every Nth poll even if nothing changed. Default: 6. */
  heartbeatLogEvery?: number;
  /**
   * How long to wait for a vanished session row (status AND updatedAt
   * both null) before falling through to the B_STALE_WATCHDOG escape
   * hatch. Default: 5 minutes.
   */
  nullSnapshotEscapeMs?: number;
  /** Called after every row mutation so the caller can persist state to disk. */
  onPersist?: () => void;
  /** Log sink — defaults to `console.log`. */
  log?: (line: string) => void;
  /**
   * Optional hook invoked at the moment the poller declares a stall,
   * before the row is mutated. Receives the structured `StallEvent`
   * payload so the consumer can persist a sidecar file, emit metrics,
   * etc. The callback is invoked after the diagnostic stdout block but
   * before the trailing log lines so any logging it does (e.g. printing
   * the sidecar path) appears in the natural order.
   */
  onStall?: (event: StallEvent) => void | Promise<void>;
}

const DEFAULT_POLL_INTERVAL_MS = 5000;
const DEFAULT_STALL_THRESHOLD_MS = 120 * 1000;
const DEFAULT_HEARTBEAT_LOG_EVERY = 6;
const DEFAULT_NULL_SNAPSHOT_ESCAPE_MS = 5 * 60 * 1000;

function defaultLog(line: string): void {
  console.log(line);
}

/**
 * Poll a single session until it either reaches a terminal status, the
 * heartbeat goes stale (B_STALE_WATCHDOG), or its row vanishes from the
 * DB long enough to trip the null-snapshot escape hatch.
 *
 * Mutates `row` in place; the optional `onPersist` callback is invoked
 * after every mutation so the caller can crash-safely flush state to
 * disk between polls.
 *
 * Resume semantics:
 *   - `row.sessionId === null` → tagged D_SUBMISSION_FAILURE and returned.
 *   - `row.terminalAt` already set → preserved as A_PROGRESSING_TERMINAL.
 */
export async function pollUntilTerminalHeartbeat(
  row: PollableRow,
  options: PollUntilTerminalOptions = {},
): Promise<void> {
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const stallThresholdMs = options.stallThresholdMs ?? DEFAULT_STALL_THRESHOLD_MS;
  const heartbeatLogEvery =
    options.heartbeatLogEvery ?? DEFAULT_HEARTBEAT_LOG_EVERY;
  const nullSnapshotEscapeMs =
    options.nullSnapshotEscapeMs ?? DEFAULT_NULL_SNAPSHOT_ESCAPE_MS;
  const onPersist = options.onPersist ?? (() => {});
  const log = options.log ?? defaultLog;

  if (!row.sessionId) {
    // Nothing to poll — submission failed before a sessionId was assigned.
    row.failureMode = "D_SUBMISSION_FAILURE";
    onPersist();
    return;
  }
  if (row.terminalAt) {
    // Already known terminal from a previous run; preserve mode tag.
    row.failureMode ??= "A_PROGRESSING_TERMINAL";
    return;
  }

  const sessionStart = Date.now();
  let lastProgressSnapshot: SessionSnapshot | null = null;
  let lastProgressAt = Date.now();
  let pollsSinceLastLog = 0;
  let lastLoggedSignature = "";

  function logPoll(
    snap: SessionSnapshot,
    secondsSinceLastProgress: number,
    heartbeatAgeSec: number | null,
    terminal: boolean,
  ): void {
    const hb = heartbeatAgeSec === null ? "?" : `${heartbeatAgeSec.toFixed(0)}s`;
    log(
      `  [${row.idx}] s=${row.sessionId} status=${snap.status ?? "?"} phase=${snap.completedCount ?? "?"} ageSinceProgress=${secondsSinceLastProgress.toFixed(0)}s heartbeatAge=${hb} terminal=${terminal ? "yes" : "no"}`,
    );
  }

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const snap = await pollOne(row.sessionId);
    const now = Date.now();
    const terminal = isTerminalSnapshot(snap);
    const heartbeatAgeSec = snap.updatedAt
      ? (now - new Date(snap.updatedAt).getTime()) / 1000
      : null;

    // Vanished-session escape hatch (mapped into the A/B/C/D taxonomy
    // as B_STALE_WATCHDOG with an explicit diagnostic reason). If the
    // row is fully absent from the DB (status AND updatedAt both null)
    // we cannot prove server-stale via the standard
    // `(now - updatedAt) >= stallThresholdMs` check — `updatedAt`
    // itself is null. Treating this as a strict heartbeat failure (B)
    // keeps every non-terminal resolution within the defined four-mode
    // taxonomy; the diagnostic text below is the operator's signal
    // that the trigger was a vanished row rather than ordinary
    // backend silence.
    if (snap.status === null && snap.updatedAt === null) {
      const ageSec = (now - sessionStart) / 1000;
      if (ageSec * 1000 >= nullSnapshotEscapeMs) {
        // Emit the same structured diagnostic block shape as the
        // normal stale-watchdog path (with `<not found>` row) so
        // operators see consistent forensics regardless of trigger.
        const diag = await fetchDiagnosticSnapshot(row.sessionId);
        log("");
        log(`  [${row.idx}] s=${row.sessionId} SUSPECTED STALL (vanished row) — diagnostic snapshot:`);
        log(`    runner observation: secondsSinceSubmit=${ageSec.toFixed(0)}s heartbeatAge=<unprovable> — session row absent from DB for ≥ ${nullSnapshotEscapeMs / 1000}s`);
        log(`    last known progress marker: <none> — pollOne returned all-null snapshot every poll`);
        log(`    last-progress recorded at: <never observed>`);
        log(`    fields that CHANGED since last progress: <none — never observed any non-null value>`);
        log(`    fields UNCHANGED since last progress: <all — never observed any non-null value>`);
        log(`    heartbeat is stale: unprovable — updatedAt is null because the session row no longer exists`);
        if (diag) {
          log(`    full session row (large jsonb blobs excluded):`);
          log(JSON.stringify(diag, null, 2).split("\n").map((l) => `      ${l}`).join("\n"));
        } else {
          log(`    full session row: <not found>`);
        }
        // Hand off the structured stall payload before the trailing log
        // lines so the consumer's "diagnostic sidecar: …" line lands in
        // the natural reading order between the session-row dump and
        // the "classifying as B_STALE_WATCHDOG" footer.
        if (options.onStall) {
          await options.onStall({
            trigger: "vanished_row",
            sessionId: row.sessionId,
            idx: row.idx,
            runner: {
              sessionStartAt: new Date(sessionStart).toISOString(),
              lastProgressAt: null,
              declaredStallAt: new Date(now).toISOString(),
              secondsSinceLastProgress: ageSec,
              secondsSinceSubmit: ageSec,
              heartbeatAgeSec: null,
              stallThresholdMs: nullSnapshotEscapeMs,
            },
            snapshot: {
              current: snap,
              lastProgress: null,
              changedFields: [],
              unchangedFields: [...TRACKED_FIELDS],
            },
            sessionRow: diag,
          });
        }
        log("");
        log(`  [${row.idx}] s=${row.sessionId} classifying as B_STALE_WATCHDOG (heartbeat unprovable: updatedAt is null)`);
        row.terminalStatus = "STALL";
        row.failureMode = "B_STALE_WATCHDOG";
        row.error = ((row.error ?? "") + ` | stale_watchdog: session row vanished from DB after ${ageSec.toFixed(0)}s (heartbeat unprovable)`).trim();
        onPersist();
        return;
      }
    }

    if (snapshotChanged(lastProgressSnapshot, snap)) {
      lastProgressSnapshot = snap;
      lastProgressAt = now;
    }
    const secondsSinceLastProgress = (now - lastProgressAt) / 1000;

    // Compact logging: emit when the row signature changes, when terminal
    // is reached, or every Nth poll to confirm liveness.
    const sig = `${snap.status}|${snap.completedCount}|${terminal}`;
    if (sig !== lastLoggedSignature || pollsSinceLastLog >= heartbeatLogEvery || terminal) {
      logPoll(snap, secondsSinceLastProgress, heartbeatAgeSec, terminal);
      lastLoggedSignature = sig;
      pollsSinceLastLog = 0;
    } else {
      pollsSinceLastLog += 1;
    }

    if (terminal) {
      row.terminalStatus = snap.status ?? snap.deliveryState ?? "terminal";
      row.terminalAt = new Date(now).toISOString();
      row.failureMode = "A_PROGRESSING_TERMINAL";
      onPersist();
      log(
        `  [${row.idx}] s=${row.sessionId} terminal=${row.terminalStatus} (after ${((now - sessionStart) / 1000).toFixed(1)}s)`,
      );
      return;
    }

    // Stall detection: BOTH the local heartbeat (lastProgressAt) AND the
    // server's updatedAt must be older than the threshold. If updatedAt
    // is unavailable we cannot prove staleness — keep polling.
    const localStale = now - lastProgressAt >= stallThresholdMs;
    const serverStale =
      heartbeatAgeSec !== null && heartbeatAgeSec * 1000 >= stallThresholdMs;
    if (localStale && serverStale && !terminal) {
      // Diagnostic snapshot before declaring stall. Compare the current
      // snapshot against the snapshot at the time of last observed
      // progress so the operator can see exactly which fields stopped
      // moving — not just a static field-name list.
      const diag = await fetchDiagnosticSnapshot(row.sessionId);
      const changed = changedFields(lastProgressSnapshot, snap);
      const stable = unchangedFields(lastProgressSnapshot, snap);
      const lastProgressIso = new Date(lastProgressAt).toISOString();
      log("");
      log(`  [${row.idx}] s=${row.sessionId} SUSPECTED STALL — diagnostic snapshot:`);
      log(`    runner observation: secondsSinceLastProgress=${secondsSinceLastProgress.toFixed(0)}s heartbeatAge=${heartbeatAgeSec?.toFixed(0) ?? "?"}s — both ≥ ${stallThresholdMs / 1000}s`);
      log(`    last known progress marker: status=${snap.status} phase=${snap.completedCount} updatedAt=${snap.updatedAt} lastPhaseCompletedAt=${snap.lastPhaseCompletedAt} deliveryState=${snap.deliveryState}`);
      log(`    last-progress recorded at: ${lastProgressIso}`);
      log(`    fields that CHANGED since last progress: ${changed.length === 0 ? "<none>" : changed.join(", ")}`);
      log(`    fields UNCHANGED since last progress: ${stable.length === 0 ? "<none>" : stable.join(", ")}`);
      log(`    heartbeat is stale: yes — runner stopped seeing updates from the backend`);
      if (diag) {
        log(`    full session row (large jsonb blobs excluded):`);
        log(JSON.stringify(diag, null, 2).split("\n").map((l) => `      ${l}`).join("\n"));
      } else {
        log(`    full session row: <not found>`);
      }
      // Hand off the structured stall payload before the trailing blank
      // log line so the consumer's "diagnostic sidecar: …" line lands
      // immediately after the session-row dump and inside the same
      // visual block.
      if (options.onStall) {
        await options.onStall({
          trigger: "heartbeat_stale",
          sessionId: row.sessionId,
          idx: row.idx,
          runner: {
            sessionStartAt: new Date(sessionStart).toISOString(),
            lastProgressAt: lastProgressIso,
            declaredStallAt: new Date(now).toISOString(),
            secondsSinceLastProgress,
            secondsSinceSubmit: (now - sessionStart) / 1000,
            heartbeatAgeSec,
            stallThresholdMs,
          },
          snapshot: {
            current: snap,
            lastProgress: lastProgressSnapshot,
            changedFields: [...changed] as string[],
            unchangedFields: [...stable] as string[],
          },
          sessionRow: diag,
        });
      }
      log("");
      row.terminalStatus = "STALL";
      row.failureMode = "B_STALE_WATCHDOG";
      row.error = ((row.error ?? "") + ` | stale_watchdog: no progress for ${secondsSinceLastProgress.toFixed(0)}s, updatedAt age ${heartbeatAgeSec?.toFixed(0) ?? "?"}s`).trim();
      onPersist();
      return;
    }

    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }
}

/**
 * Final B→C re-check: any row marked `B_STALE_WATCHDOG` might have
 * actually reached terminal between the last heartbeat poll and the
 * diagnostic dump. Demote those to `C_TERMINAL_MISSED` so the runner
 * correctly attributes the resolution to "runner missed it" rather
 * than "backend stalled".
 *
 * Strips the `stale_watchdog: …` suffix added by
 * `pollUntilTerminalHeartbeat` so the row's `error` field reflects the
 * corrected classification.
 */
export async function recheckMissedTerminals(
  rows: PollableRow[],
  options: { onPersist?: () => void; log?: (line: string) => void } = {},
): Promise<void> {
  const onPersist = options.onPersist ?? (() => {});
  const log = options.log ?? defaultLog;
  for (const row of rows) {
    if (row.failureMode !== "B_STALE_WATCHDOG" || !row.sessionId) continue;
    const recheck = await pollOne(row.sessionId);
    if (isTerminalSnapshot(recheck)) {
      row.terminalStatus = recheck.status ?? recheck.deliveryState ?? "terminal";
      // Prefer the snapshot-derived terminal time over wall-clock so the
      // recorded terminalAt reflects when the backend actually finished
      // (which is what the runner missed). Fall back to wall-clock if
      // neither field is available.
      row.terminalAt =
        recheck.lastPhaseCompletedAt ?? recheck.updatedAt ?? new Date().toISOString();
      row.failureMode = "C_TERMINAL_MISSED";
      // Strip the stall_watchdog suffix added during the heartbeat poll.
      if (row.error) {
        row.error = row.error.replace(/\s*\|\s*stale_watchdog:[^|]*/g, "").trim();
        if (!row.error) row.error = null;
      }
      log(
        `  [${row.idx}] s=${row.sessionId} demoted to C_TERMINAL_MISSED — terminal=${row.terminalStatus} (runner missed it)`,
      );
      onPersist();
    }
  }
}
