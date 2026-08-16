/**
 * Durable execution-generation fence.
 *
 * `sessions.route_execution_generation` is the cross-process execution lease.
 * Route restarts and canonical terminal commits advance the generation. Any
 * worker still holding an older captured generation is stale and must stop
 * without attempting recovery/finalization again.
 */
export class SessionExecutionFenceLostError extends Error {
  readonly code = "STALE_EXECUTION_GENERATION";

  constructor(
    public readonly sessionId: number,
    public readonly capturedGeneration: number,
    public readonly source: string,
  ) {
    super(
      `[STALE_EXECUTION_GENERATION] session=${sessionId} capturedGeneration=${capturedGeneration} source=${source}`,
    );
    this.name = "SessionExecutionFenceLostError";
  }
}

export function isSessionExecutionFenceLostError(
  error: unknown,
): error is SessionExecutionFenceLostError {
  if (error instanceof SessionExecutionFenceLostError) return true;
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; code?: unknown; message?: unknown };
  return (
    candidate.name === "SessionExecutionFenceLostError" ||
    candidate.code === "STALE_EXECUTION_GENERATION" ||
    (typeof candidate.message === "string" &&
      candidate.message.includes("[STALE_EXECUTION_GENERATION]"))
  );
}

export function throwIfAbortRequested(signal: AbortSignal | undefined, source: string): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  const error = new Error(`Execution aborted at ${source}`);
  error.name = "AbortError";
  (error as Error & { cause?: unknown }).cause = signal.reason;
  throw error;
}
