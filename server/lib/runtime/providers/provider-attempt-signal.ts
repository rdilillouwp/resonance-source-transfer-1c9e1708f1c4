export interface ProviderProgressWatchdogConfig {
  firstEventTimeoutMs: number;
  streamIdleTimeoutMs: number;
}

export interface ProviderAttemptSignal {
  signal: AbortSignal | undefined;
  timedOut: () => boolean;
  timeoutMs: () => number;
  onProgress?: (delta: string) => void;
  dispose: () => void;
}

function normalizeTimeout(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : 0;
}

/**
 * Composes a caller-owned cancellation signal with a per-candidate hard limit
 * and optional visible-output progress watchdog. Internal timeouts abort only
 * this candidate, allowing the canonical model/provider waterfall to advance.
 */
export function createProviderAttemptSignal(
  parent: AbortSignal | undefined,
  hardTimeoutMs: number | undefined,
  progressWatchdog?: ProviderProgressWatchdogConfig,
): ProviderAttemptSignal {
  const normalizedHardTimeout = normalizeTimeout(hardTimeoutMs);
  const firstEventTimeoutMs = normalizeTimeout(progressWatchdog?.firstEventTimeoutMs);
  const streamIdleTimeoutMs = normalizeTimeout(progressWatchdog?.streamIdleTimeoutMs);
  const monitorsProgress = firstEventTimeoutMs > 0 && streamIdleTimeoutMs > 0;

  if (normalizedHardTimeout === 0 && !monitorsProgress) {
    return {
      signal: parent,
      timedOut: () => false,
      timeoutMs: () => 0,
      dispose: () => {},
    };
  }

  const controller = new AbortController();
  let didTimeout = false;
  let timedOutAfterMs = 0;
  let hardTimer: ReturnType<typeof setTimeout> | null = null;
  let firstEventTimer: ReturnType<typeof setTimeout> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  const clearProgressTimers = (): void => {
    if (firstEventTimer) clearTimeout(firstEventTimer);
    if (idleTimer) clearTimeout(idleTimer);
    firstEventTimer = null;
    idleTimer = null;
  };

  const abortForTimeout = (timeoutMs: number, reason: string): void => {
    didTimeout = true;
    timedOutAfterMs = timeoutMs;
    clearProgressTimers();
    if (!controller.signal.aborted) {
      controller.abort(new Error(reason));
    }
  };

  const forwardParentAbort = (): void => {
    if (!controller.signal.aborted) {
      controller.abort(parent?.reason ?? new Error("Runtime model cascade cancelled by caller"));
    }
  };

  if (parent?.aborted) {
    forwardParentAbort();
  } else {
    parent?.addEventListener("abort", forwardParentAbort, { once: true });
    if (normalizedHardTimeout > 0) {
      hardTimer = setTimeout(() => {
        abortForTimeout(
          normalizedHardTimeout,
          `Runtime model attempt timed out after ${normalizedHardTimeout}ms`,
        );
      }, normalizedHardTimeout);
      hardTimer.unref?.();
    }
    if (monitorsProgress) {
      firstEventTimer = setTimeout(() => {
        abortForTimeout(
          firstEventTimeoutMs,
          `Runtime model attempt timed out waiting for first visible provider event after ${firstEventTimeoutMs}ms`,
        );
      }, firstEventTimeoutMs);
      firstEventTimer.unref?.();
    }
  }

  return {
    signal: controller.signal,
    timedOut: () => didTimeout,
    timeoutMs: () => timedOutAfterMs,
    onProgress: monitorsProgress
      ? (delta: string): void => {
          if (delta.length === 0 || controller.signal.aborted) return;
          if (firstEventTimer) clearTimeout(firstEventTimer);
          firstEventTimer = null;
          if (idleTimer) clearTimeout(idleTimer);
          idleTimer = setTimeout(() => {
            abortForTimeout(
              streamIdleTimeoutMs,
              `Runtime model attempt stream became idle for ${streamIdleTimeoutMs}ms`,
            );
          }, streamIdleTimeoutMs);
          idleTimer.unref?.();
        }
      : undefined,
    dispose: () => {
      if (hardTimer) clearTimeout(hardTimer);
      clearProgressTimers();
      parent?.removeEventListener("abort", forwardParentAbort);
    },
  };
}