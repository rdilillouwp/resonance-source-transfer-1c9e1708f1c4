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

export class ExecutionHeartbeatLeaseLostError extends Error {
  constructor(public readonly sessionId: number, public readonly source: string) {
    super(`[EXECUTION_HEARTBEAT_LEASE_LOST] session=${sessionId} source=${source}`);
    this.name = "ExecutionHeartbeatLeaseLostError";
  }
}

function writeWasRejected(result: unknown): boolean {
  return !!result && typeof result === "object" &&
    "written" in result && (result as { written?: unknown }).written === false;
}

export interface ExecutionHeartbeatHandle {
  stop(): void;
  isStopped(): boolean;
}

export interface StartExecutionHeartbeatOptions {
  intervalMs?: number;
  source?: string;
  now?: () => number;
  /** Called when the durable generation fence rejects a heartbeat. */
  onLeaseLost?: (error: ExecutionHeartbeatLeaseLostError) => void | Promise<void>;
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
  let timer: ReturnType<typeof setInterval> | null = null;

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    if (timer !== null) clearInterval(timer);
  };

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
      const result = await writeAuditLog(entry);
      if (writeWasRejected(result)) {
        const leaseLost = new ExecutionHeartbeatLeaseLostError(sessionId, source);
        stop();
        await options.onLeaseLost?.(leaseLost);
        throw leaseLost;
      }
      sequence = nextSequence;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof ExecutionHeartbeatLeaseLostError) {
        stop();
        throw error;
      }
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

  timer = setInterval(() => {
    if (stopped || refreshInFlight) return;
    refreshInFlight = true;
    void emit(false).catch((error) => {
      if (!(error instanceof ExecutionHeartbeatLeaseLostError)) {
        console.warn(
          `[EXECUTION-HEARTBEAT] Refresh loop failed for session ${sessionId}:`,
          error instanceof Error ? error.message : String(error),
        );
      }
    }).finally(() => {
      refreshInFlight = false;
    });
  }, intervalMs);
  (timer as ReturnType<typeof setInterval> & { unref?: () => void }).unref?.();

  return {
    stop,
    isStopped(): boolean {
      return stopped;
    },
  };
}
