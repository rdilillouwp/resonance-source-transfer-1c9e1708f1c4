/**
 * PID lock helpers for the official benchmark orchestrator.
 *
 * Extracted into a side-effect-free module so these functions can be
 * unit-tested without importing run-official-control-benchmark.ts, which
 * has module-level process.exit() calls (requireArg validation).
 */

import * as fs from "fs";
import * as path from "path";

/**
 * Returns true when the process identified by `pid` is alive, false when it is
 * dead (ESRCH). Throws for any other signal error (unexpected OS condition).
 *
 * Signal-0 semantics:
 *   - No error thrown  → process exists and is reachable → alive (true)
 *   - EPERM            → process exists but we lack permission → alive (true)
 *   - ESRCH            → process does not exist → dead (false)
 *   - Other error      → unexpected; re-throw so callers don't silently proceed
 */
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true; // no error → process is alive
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return false; // process does not exist → dead
    if (code === "EPERM") return true;  // process exists, no permission → alive
    throw err; // unexpected OS error — let the caller decide
  }
}

/**
 * Writes a PID lock file under <runDir>/.benchmark.pid.
 * Aborts if another live process already holds the lock for this directory.
 * Silently replaces stale locks from dead processes or malformed lock files.
 * Returns the lock file path.
 */
export function acquireRunLock(runDir: string): string {
  const pidPath = path.join(runDir, ".benchmark.pid");
  if (fs.existsSync(pidPath)) {
    const raw = fs.readFileSync(pidPath, "utf8").trim();
    const storedPid = parseInt(raw, 10);

    if (isNaN(storedPid) || storedPid <= 0 || String(storedPid) !== raw) {
      // Malformed or non-integer PID — treat as a stale/invalid lock and remove.
      // String(storedPid) !== raw catches fractional strings like "99999.5"
      // which parseInt parses as 99999 but are not valid integer PID strings.
      console.warn(
        `[ORCHESTRATOR LOCK] Removing stale PID lock (malformed PID="${raw}") — acquiring for PID ${process.pid}`,
      );
      try { fs.unlinkSync(pidPath); } catch { /* best effort */ }
    } else if (storedPid !== process.pid) {
      if (isProcessAlive(storedPid)) {
        console.error(
          `\n[ABORT] Duplicate orchestrator detected — PID ${storedPid} is already ` +
          `running for this run directory. Aborting to prevent manifest corruption.\n`,
        );
        process.exit(1);
      } else {
        // ESRCH: stored PID is dead — stale lock, safe to remove and acquire.
        console.warn(
          `[ORCHESTRATOR LOCK] Removing stale PID lock ${storedPid} — process is no longer alive; acquiring for PID ${process.pid}`,
        );
        try { fs.unlinkSync(pidPath); } catch { /* best effort */ }
      }
    }
    // storedPid === process.pid: own lock (e.g. restart of same process) — overwrite normally.
  }
  fs.writeFileSync(pidPath, String(process.pid));
  return pidPath;
}

export function releaseRunLock(pidPath: string | null): void {
  if (pidPath) {
    try { fs.unlinkSync(pidPath); } catch { /* best effort */ }
  }
}
