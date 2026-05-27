import { logRoute } from "../logging/route-logger";

export interface WorkerHandle {
  name: string;
  intervalMs: number;
  stop: () => void;
  isRunning: () => boolean;
}

interface RegisterWorkerOptions {
  name: string;
  intervalMs: number;
  task: () => Promise<void> | void;
  runOnStart?: boolean;
  unref?: boolean;
  timeoutMs?: number;
}

const workers = new Map<string, WorkerHandle>();
let isShuttingDown = false;

/**
 * Register a recurring background worker with overlap-safe execution.
 *
 * Guarantees:
 *  - If the previous tick is still in flight when the next tick fires, the new
 *    tick is skipped (overlap protection).
 *  - Once shutdown is signalled, the task body is short-circuited; the timer
 *    is also cleared.
 *  - Errors thrown by `task` are caught and logged; they never crash the
 *    interval loop.
 *
 * Returns a `WorkerHandle` so the caller may stop the worker explicitly.
 */
export function registerWorker(opts: RegisterWorkerOptions): WorkerHandle {
  const { name, intervalMs, task, runOnStart = false, unref = true } = opts;

  if (workers.has(name)) {
    logRoute("warn", `Background worker already registered; replacing`, { worker: name });
    workers.get(name)?.stop();
  }

  let inFlight = false;
  let stopped = false;

  const tick = async () => {
    if (stopped || isShuttingDown) return;
    if (inFlight) {
      logRoute("debug", "Skipping tick — previous run still in flight", { worker: name });
      return;
    }
    inFlight = true;
    try {
      if (opts.timeoutMs) {
        await Promise.race([
          task(),
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error(`Worker "${name}" timed out after ${opts.timeoutMs}ms`)),
              opts.timeoutMs,
            ).unref(),
          ),
        ]);
      } else {
        await task();
      }
    } catch (err) {
      logRoute("error", "Worker task threw", {
        worker: name,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      inFlight = false;
    }
  };

  const handle = setInterval(tick, intervalMs);
  if (unref) handle.unref();

  if (runOnStart) {
    void tick();
  }

  const workerHandle: WorkerHandle = {
    name,
    intervalMs,
    stop: () => {
      stopped = true;
      clearInterval(handle);
      workers.delete(name);
    },
    isRunning: () => !stopped,
  };

  workers.set(name, workerHandle);
  logRoute("info", "Background worker registered", { worker: name, intervalMs });
  return workerHandle;
}

export function listWorkers(): WorkerHandle[] {
  return Array.from(workers.values());
}

/**
 * Mark the system as shutting down and stop all background workers.
 * Idempotent.
 */
export function stopAllWorkers(): void {
  if (isShuttingDown) return;
  isShuttingDown = true;
  for (const w of workers.values()) {
    try {
      w.stop();
    } catch (err) {
      logRoute("error", "Failed to stop worker", {
        worker: w.name,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  workers.clear();
}

export function isBackgroundShuttingDown(): boolean {
  return isShuttingDown;
}
