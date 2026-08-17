let activeSessionCount = 0;
let isDraining = false;
let drainResolve: (() => void) | null = null;

// Task #1403 CR fix: per-session refcount Map (was Set) so that
// isSessionActive() returns true until ALL concurrent same-session callers
// have finished, preventing false negatives during parallel group execution
// where multiple advanceSession calls for the same session overlap in time.
const activeSessionIds = new Map<number, number>(); // sessionId → refcount

export function incrementActiveSessions(sessionId?: number): void {
  activeSessionCount++;
  if (sessionId !== undefined) {
    activeSessionIds.set(sessionId, (activeSessionIds.get(sessionId) ?? 0) + 1);
  }
}

export function decrementActiveSessions(sessionId?: number): void {
  activeSessionCount--;
  if (sessionId !== undefined) {
    const current = activeSessionIds.get(sessionId) ?? 0;
    if (current <= 1) {
      activeSessionIds.delete(sessionId);
    } else {
      activeSessionIds.set(sessionId, current - 1);
    }
  }
  if (isDraining && activeSessionCount <= 0 && drainResolve) {
    drainResolve();
  }
}

export function isSessionActive(sessionId: number): boolean {
  return (activeSessionIds.get(sessionId) ?? 0) > 0;
}

export function getActiveSessionIds(): ReadonlySet<number> {
  return new Set(activeSessionIds.keys());
}

export function getActiveSessionCount(): number {
  return activeSessionCount;
}

export function isDrainingMode(): boolean {
  return isDraining;
}

export function setDrainingMode(): void {
  isDraining = true;
}

export async function waitForActiveSessions(timeoutMs: number = 120000): Promise<boolean> {
  isDraining = true;

  if (activeSessionCount <= 0) {
    return true;
  }

  console.log(`[SHUTDOWN] Waiting for ${activeSessionCount} active session(s) to complete (timeout: ${timeoutMs / 1000}s)...`);

  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      console.log(`[SHUTDOWN] Drain timeout reached with ${activeSessionCount} session(s) still active. Proceeding with shutdown.`);
      drainResolve = null;
      resolve(false);
    }, timeoutMs);
    timer.unref();

    drainResolve = () => {
      clearTimeout(timer);
      console.log(`[SHUTDOWN] All active sessions completed. Proceeding with shutdown.`);
      drainResolve = null;
      resolve(true);
    };
  });
}
