import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";

export interface ReadinessRunLeaseState {
  version: 1;
  token: string;
  ownerPid: number;
  head: string;
  startedAt: string;
  updatedAt: string;
  evidenceDir?: string | null;
  baseUrl?: string | null;
  managedServerPid?: number | null;
  canaryInFlight?: boolean;
  interrupted?: boolean;
}

export interface AcquiredReadinessLease {
  path: string;
  state: ReadinessRunLeaseState;
  recoveredState: ReadinessRunLeaseState | null;
}

export function defaultReadinessLeasePath(root = process.cwd()): string {
  return path.resolve(root, ".local", "readiness", "current-head-readiness.lock.json");
}

function isProcessAlive(pid: number | null | undefined): boolean {
  if (!Number.isInteger(pid) || Number(pid) <= 0) return false;
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === "EPERM";
  }
}

function readState(file: string): ReadinessRunLeaseState | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as ReadinessRunLeaseState;
    return parsed?.version === 1 && typeof parsed.token === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function writeExclusive(file: string, state: ReadinessRunLeaseState): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, "wx", 0o600);
  try {
    fs.writeFileSync(fd, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  } finally {
    fs.closeSync(fd);
  }
}

function writeAtomic(file: string, state: ReadinessRunLeaseState): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${randomUUID()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function acquireReadinessRunLease(args: {
  root?: string;
  head: string;
  evidenceDir?: string | null;
  baseUrl?: string | null;
}): AcquiredReadinessLease {
  const file = defaultReadinessLeasePath(args.root);
  let recoveredState: ReadinessRunLeaseState | null = null;

  if (fs.existsSync(file)) {
    const existing = readState(file);
    if (existing && isProcessAlive(existing.ownerPid)) {
      throw new Error(
        `[READINESS_LEASE_HELD] ownerPid=${existing.ownerPid} head=${existing.head} ` +
        `startedAt=${existing.startedAt} evidenceDir=${existing.evidenceDir ?? "unknown"}`,
      );
    }
    recoveredState = existing;
    const stalePath = `${file}.stale-${Date.now()}`;
    try { fs.renameSync(file, stalePath); } catch { try { fs.unlinkSync(file); } catch { /* already gone */ } }
  }

  const now = new Date().toISOString();
  const state: ReadinessRunLeaseState = {
    version: 1,
    token: randomUUID(),
    ownerPid: process.pid,
    head: args.head,
    startedAt: now,
    updatedAt: now,
    evidenceDir: args.evidenceDir ?? null,
    baseUrl: args.baseUrl ?? null,
    managedServerPid: null,
    canaryInFlight: false,
    interrupted: false,
  };
  writeExclusive(file, state);
  return { path: file, state, recoveredState };
}

export function updateReadinessRunLease(
  lease: AcquiredReadinessLease,
  patch: Partial<Omit<ReadinessRunLeaseState, "version" | "token" | "ownerPid" | "head" | "startedAt">>,
): void {
  const current = readState(lease.path);
  if (!current || current.token !== lease.state.token || current.ownerPid !== process.pid) {
    throw new Error("[READINESS_LEASE_LOST] current process no longer owns the readiness lease");
  }
  lease.state = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  writeAtomic(lease.path, lease.state);
}

export function releaseReadinessRunLease(lease: AcquiredReadinessLease): void {
  const current = readState(lease.path);
  if (!current || current.token !== lease.state.token || current.ownerPid !== process.pid) return;
  try { fs.unlinkSync(lease.path); } catch { /* best effort */ }
}

export function recoveredManagedServerPid(
  lease: AcquiredReadinessLease,
  expectedHead: string,
  expectedBaseUrl: string,
): number | null {
  const prior = lease.recoveredState;
  if (!prior || prior.head !== expectedHead || prior.baseUrl !== expectedBaseUrl) return null;
  return isProcessAlive(prior.managedServerPid) ? Number(prior.managedServerPid) : null;
}

export function readinessLeaseProcessAlive(pid: number | null | undefined): boolean {
  return isProcessAlive(pid);
}
