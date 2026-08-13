/**
 * Durable pre-phase execution heartbeat.
 *
 * This closes the liveness gap between a session entering the canonical
 * execution engine and the first phase/group dispatch.  The heartbeat is
 * persisted through the caller-provided audit writer so another process (the
 * ghost watchdog) can distinguish legitimate pre-phase work from an abandoned
 * execution.
 */

export const EXECUTION_HEARTBEAT_INTERVAL_MS = 30_000;

export interface ExecutionHeartbeatAuditEntry {
  sessionId: number;
  action: "execution_heartbeat";
  details: {
    stage: "pre_phase";
    source: string;
    sessionId: number;
    timestamp: number;
    sequence: number;
  };
}

export type ExecutionHeartbeatWriter = (
  entry: ExecutionHeartbeatAuditEntry,
) => Promise<unknown>;

export interface ExecutionHeartbeatHandle {
  stop(): void;
  isStopped(): boolean;
}

export interface StartExecutionHeartbeatOptions {
  intervalMs?: number;
  source?: string;
  now?: () => number;
}

export async function startExecutionHeartbeat(
  sessionId: number,
  writeAuditLog: ExecutionHeartbeatWriter,
  options: StartExecutionHeartbeatOptions = {},
): Promise<ExecutionHeartbeatHandle> {
  const intervalMs = options.intervalMs ?? EXECUTION_HEARTBEAT_INTERVAL_MS;
  const source = options.source ?? "runSessionToCompletion";
  const now = options.now ?? Date.now;

  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new Error(`execution heartbeat interval must be > 0; received ${String(intervalMs)}`);
  }

  let stopped = false;
  let sequence = 0;
  let refreshInFlight = false;

  const emit = async (initial: boolean): Promise<void> => {
    if (stopped) return;
    const nextSequence = sequence + 1;
    const entry: ExecutionHeartbeatAuditEntry = {
      sessionId,
      action: "execution_heartbeat",
      details: {
        stage: "pre_phase",
        source,
        sessionId,
        timestamp: now(),
        sequence: nextSequence,
      },
    };

    try {
      await writeAuditLog(entry);
      sequence = nextSequence;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (initial) {
        throw new Error(
          `[EXECUTION-HEARTBEAT] Initial durable heartbeat failed for session ${sessionId}: ${message}`,
        );
      }
      console.warn(
        `[EXECUTION-HEARTBEAT] Refresh failed for session ${sessionId}: ${message}`,
      );
    }
  };

  // The first heartbeat is a liveness lease acquisition.  Do not enter long
  // pre-phase work until it is durably visible to the watchdog.
  await emit(true);

  const timer = setInterval(() => {
    if (stopped || refreshInFlight) return;
    refreshInFlight = true;
    void emit(false).finally(() => {
      refreshInFlight = false;
    });
  }, intervalMs);
  (timer as ReturnType<typeof setInterval> & { unref?: () => void }).unref?.();

  return {
    stop(): void {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
    },
    isStopped(): boolean {
      return stopped;
    },
  };
}
