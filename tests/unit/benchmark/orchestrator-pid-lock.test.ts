/**
 * Task #2832 — Benchmark timeout root-cause classification and stale PID lock self-heal
 *
 * Unit tests for isProcessAlive() and acquireRunLock() in run-lock-helpers.ts.
 *
 * Three core cases required by the spec:
 *   1. Live PID  — process.kill(pid, 0) succeeds (no error): lock retained, abort thrown.
 *   2. Dead PID  — process.kill(pid, 0) throws ESRCH: stale lock removed, acquire proceeds.
 *   3. Malformed — non-integer or ≤0 PID in lock file: treated as dead, lock removed safely;
 *                  must never report a live duplicate.
 *
 * fs operations use real temp directories to avoid ESM spy limitations.
 * process.kill and process.exit are spied via vi.spyOn (process is not an ESM namespace).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import {
  isProcessAlive,
  acquireRunLock,
} from "../../../scripts/benchmarks/competitive/run-lock-helpers";

// ── helpers ───────────────────────────────────────────────────────────────────

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "pid-lock-test-"));
}

function rmTempDir(dir: string): void {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
}

function writeLockFile(dir: string, content: string): string {
  const p = path.join(dir, ".benchmark.pid");
  fs.writeFileSync(p, content);
  return p;
}

// ── isProcessAlive unit tests ─────────────────────────────────────────────────

describe("isProcessAlive", () => {
  let killSpy: ReturnType<typeof vi.spyOn>;

  afterEach(() => {
    killSpy?.mockRestore();
  });

  it("returns true when process.kill(pid, 0) succeeds (process is alive)", () => {
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => true as unknown as never);
    expect(isProcessAlive(12345)).toBe(true);
    expect(killSpy).toHaveBeenCalledWith(12345, 0);
  });

  it("returns true when process.kill throws EPERM (process alive but different owner)", () => {
    const epermErr = Object.assign(new Error("Operation not permitted"), { code: "EPERM" });
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => { throw epermErr; });
    expect(isProcessAlive(99999)).toBe(true);
    expect(killSpy).toHaveBeenCalledWith(99999, 0);
  });

  it("returns false when process.kill throws ESRCH (process does not exist)", () => {
    const esrchErr = Object.assign(new Error("No such process"), { code: "ESRCH" });
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => { throw esrchErr; });
    expect(isProcessAlive(99999)).toBe(false);
    expect(killSpy).toHaveBeenCalledWith(99999, 0);
  });

  it("re-throws unexpected errors from process.kill", () => {
    const unexpectedErr = Object.assign(new Error("Unknown signal error"), { code: "EINVAL" });
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => { throw unexpectedErr; });
    expect(() => isProcessAlive(12345)).toThrow("Unknown signal error");
  });

  it("returns true for the current process's own PID (always alive)", () => {
    // No mock — use real process.kill on our own PID.
    // kill(pid, 0) on our own PID either succeeds or throws EPERM; never ESRCH.
    expect(isProcessAlive(process.pid)).toBe(true);
  });
});

// ── acquireRunLock: live PID — lock retained, abort thrown ────────────────────

describe("acquireRunLock: live PID — lock retained, abort thrown", () => {
  let tmpDir: string;
  let killSpy: ReturnType<typeof vi.spyOn>;
  let exitSpy: ReturnType<typeof vi.spyOn>;

  const FOREIGN_PID = 88877; // not our PID

  beforeEach(() => {
    tmpDir = makeTempDir();
    // process.kill(FOREIGN_PID, 0) → no throw → process is alive
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => true as unknown as never);
    // process.exit → throw so the test doesn't actually exit
    exitSpy = vi.spyOn(process, "exit").mockImplementation(
      () => { throw new Error("process.exit called"); },
    );
  });

  afterEach(() => {
    killSpy.mockRestore();
    exitSpy.mockRestore();
    rmTempDir(tmpDir);
  });

  it("aborts when the stored PID belongs to a live process", () => {
    writeLockFile(tmpDir, String(FOREIGN_PID));
    expect(() => acquireRunLock(tmpDir)).toThrow("process.exit called");
    // process.exit(1) must have been called
    expect(exitSpy).toHaveBeenCalledWith(1);
    // The existing lock file must not have been removed
    expect(fs.existsSync(path.join(tmpDir, ".benchmark.pid"))).toBe(true);
    expect(fs.readFileSync(path.join(tmpDir, ".benchmark.pid"), "utf8").trim()).toBe(
      String(FOREIGN_PID),
    );
  });

  it("does not write a new PID when the live lock is retained", () => {
    writeLockFile(tmpDir, String(FOREIGN_PID));
    try { acquireRunLock(tmpDir); } catch { /* expected */ }
    // Lock file must still contain the foreign PID, not our own
    const content = fs.readFileSync(path.join(tmpDir, ".benchmark.pid"), "utf8").trim();
    expect(content).toBe(String(FOREIGN_PID));
  });
});

// ── acquireRunLock: dead PID (ESRCH) — stale lock removed, acquire proceeds ───

describe("acquireRunLock: dead PID (ESRCH) — stale lock removed, acquire proceeds", () => {
  let tmpDir: string;
  let killSpy: ReturnType<typeof vi.spyOn>;
  let exitSpy: ReturnType<typeof vi.spyOn>;

  const DEAD_PID = 313; // the exact PID from the incident report

  beforeEach(() => {
    tmpDir = makeTempDir();
    const esrchErr = Object.assign(new Error("No such process"), { code: "ESRCH" });
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => { throw esrchErr; });
    exitSpy = vi.spyOn(process, "exit").mockImplementation(
      () => { throw new Error("process.exit called"); },
    );
  });

  afterEach(() => {
    killSpy.mockRestore();
    exitSpy.mockRestore();
    rmTempDir(tmpDir);
  });

  it("removes the stale lock from PID 313 (dead process) without aborting", () => {
    writeLockFile(tmpDir, String(DEAD_PID));
    const result = acquireRunLock(tmpDir);
    // Must not abort
    expect(exitSpy).not.toHaveBeenCalled();
    // Must return the pid path
    expect(result).toBe(path.join(tmpDir, ".benchmark.pid"));
    // Lock file must now contain our own PID
    const content = fs.readFileSync(result, "utf8").trim();
    expect(content).toBe(String(process.pid));
  });

  it("writes own PID to the lock file after removing the dead-process stale lock", () => {
    writeLockFile(tmpDir, String(DEAD_PID));
    const result = acquireRunLock(tmpDir);
    const written = fs.readFileSync(result, "utf8").trim();
    expect(written).toBe(String(process.pid));
  });

  it("does not report a live duplicate for a dead PID", () => {
    writeLockFile(tmpDir, String(DEAD_PID));
    // Must not throw or call process.exit — the PID is dead
    expect(() => acquireRunLock(tmpDir)).not.toThrow();
    expect(exitSpy).not.toHaveBeenCalled();
  });
});

// ── acquireRunLock: malformed/non-integer PID — stale lock removed safely ─────

describe("acquireRunLock: malformed/non-integer PID — stale lock removed safely", () => {
  let tmpDir: string;
  let killSpy: ReturnType<typeof vi.spyOn>;
  let exitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    tmpDir = makeTempDir();
    // If isProcessAlive is mistakenly called for a malformed PID, make kill appear alive
    // to ensure that code path cannot accidentally pass the test.
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => true as unknown as never);
    exitSpy = vi.spyOn(process, "exit").mockImplementation(
      () => { throw new Error("process.exit called"); },
    );
  });

  afterEach(() => {
    killSpy.mockRestore();
    exitSpy.mockRestore();
    rmTempDir(tmpDir);
  });

  it("removes a lock file containing non-numeric text without aborting", () => {
    writeLockFile(tmpDir, "not-a-pid");
    expect(() => acquireRunLock(tmpDir)).not.toThrow();
    expect(exitSpy).not.toHaveBeenCalled();
    // Must not have called process.kill for a malformed PID
    expect(killSpy).not.toHaveBeenCalled();
    // Must write our own PID
    const content = fs.readFileSync(path.join(tmpDir, ".benchmark.pid"), "utf8").trim();
    expect(content).toBe(String(process.pid));
  });

  it("removes a lock file containing an empty string without aborting", () => {
    writeLockFile(tmpDir, "");
    expect(() => acquireRunLock(tmpDir)).not.toThrow();
    expect(exitSpy).not.toHaveBeenCalled();
    expect(killSpy).not.toHaveBeenCalled();
  });

  it("removes a lock file containing zero PID without aborting", () => {
    writeLockFile(tmpDir, "0");
    expect(() => acquireRunLock(tmpDir)).not.toThrow();
    expect(exitSpy).not.toHaveBeenCalled();
    expect(killSpy).not.toHaveBeenCalled();
  });

  it("removes a lock file containing a negative PID without aborting", () => {
    writeLockFile(tmpDir, "-1");
    expect(() => acquireRunLock(tmpDir)).not.toThrow();
    expect(exitSpy).not.toHaveBeenCalled();
    expect(killSpy).not.toHaveBeenCalled();
  });

  it("never reports a live duplicate for any malformed PID value", () => {
    for (const badPid of ["abc", "  ", "99999.5", "NaN"]) {
      // Each iteration uses a fresh lock file in the same tmpDir
      writeLockFile(tmpDir, badPid);
      expect(() => acquireRunLock(tmpDir)).not.toThrow();
      expect(exitSpy).not.toHaveBeenCalled();
      expect(killSpy).not.toHaveBeenCalled();
    }
  });
});

// ── acquireRunLock: no existing lock file — normal fresh acquisition ──────────

describe("acquireRunLock: no existing lock file", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTempDir();
  });

  afterEach(() => {
    rmTempDir(tmpDir);
  });

  it("acquires immediately when no lock file exists", () => {
    const pidPath = path.join(tmpDir, ".benchmark.pid");
    expect(fs.existsSync(pidPath)).toBe(false);
    const result = acquireRunLock(tmpDir);
    expect(result).toBe(pidPath);
    expect(fs.existsSync(pidPath)).toBe(true);
    expect(fs.readFileSync(pidPath, "utf8").trim()).toBe(String(process.pid));
  });
});

// ── acquireRunLock: own PID in lock — safe overwrite (no duplicate abort) ─────

describe("acquireRunLock: own PID in lock file", () => {
  let tmpDir: string;
  let exitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    tmpDir = makeTempDir();
    exitSpy = vi.spyOn(process, "exit").mockImplementation(
      () => { throw new Error("process.exit called"); },
    );
  });

  afterEach(() => {
    exitSpy.mockRestore();
    rmTempDir(tmpDir);
  });

  it("overwrites own PID lock without aborting (safe restart of same process)", () => {
    writeLockFile(tmpDir, String(process.pid));
    expect(() => acquireRunLock(tmpDir)).not.toThrow();
    expect(exitSpy).not.toHaveBeenCalled();
    const content = fs.readFileSync(path.join(tmpDir, ".benchmark.pid"), "utf8").trim();
    expect(content).toBe(String(process.pid));
  });
});
