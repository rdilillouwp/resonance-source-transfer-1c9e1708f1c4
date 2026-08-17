import { mkdir, readFile, rename, writeFile } from "fs/promises";
import path from "path";

export interface DurableCanaryObserverState {
  version: 1;
  head: string;
  sessionId: number;
  createdAt: string;
  updatedAt: string;
  lastObservedLivenessAt?: string | null;
  sourceFingerprint?: string | null;
  promptSha256?: string | null;
  baseUrl?: string | null;
  runId?: string | null;
  requestId?: string | null;
  lastFailure?: string | null;
  terminal?: boolean;
}

export function defaultObserverStatePath(): string {
  return path.resolve(process.cwd(), ".local", "readiness", "current-head-canary-state.json");
}

export async function readObserverState(file = defaultObserverStatePath()): Promise<DurableCanaryObserverState | null> {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as DurableCanaryObserverState;
    return parsed?.version === 1 && Number.isInteger(parsed.sessionId) ? parsed : null;
  } catch {
    return null;
  }
}

export async function writeObserverState(state: DurableCanaryObserverState, file = defaultObserverStatePath()): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const next = `${file}.tmp-${process.pid}`;
  await writeFile(next, `${JSON.stringify({ ...state, updatedAt: new Date().toISOString() }, null, 2)}\n`, "utf8");
  await rename(next, file);
}

export function observerShouldKeepWaiting(args: {
  terminal: boolean;
  newestDurableLivenessAt: string | null;
  now?: number;
  inactivityThresholdMs: number;
}): boolean {
  if (args.terminal) return false;
  if (!args.newestDurableLivenessAt) return true;
  const ts = Date.parse(args.newestDurableLivenessAt);
  if (!Number.isFinite(ts)) return true;
  return (args.now ?? Date.now()) - ts <= args.inactivityThresholdMs;
}
