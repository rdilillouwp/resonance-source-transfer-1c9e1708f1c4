let activeSessionCount = 0;
let isDraining = false;
let drainResolve: (() => void) | null = null;

const activeSessionIds = new Set<number>();

export function incrementActiveSessions(sessionId?: number): void {
  activeSessionCount++;
  if (sessionId !== undefined) {
    activeSessionIds.add(sessionId);
  }
}

export function decrementActiveSessions(sessionId?: number): void {
  activeSessionCount--;
  if (sessionId !== undefined) {
    activeSessionIds.delete(sessionId);
  }
  if (isDraining && activeSessionCount <= 0 && drainResolve) {
    drainResolve();
  }
}

export function isSessionActive(sessionId: number): boolean {
  return activeSessionIds.has(sessionId);
}

export function getActiveSessionIds(): ReadonlySet<number> {
  return activeSessionIds;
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
