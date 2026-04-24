// ═══════════════════════════════════════════════════════════════════════════
// Task #1026 — Attribution context (diagnostic-only).
//
// AsyncLocalStorage seam that carries the current sessionId/phaseId for
// instrumentation hooks that don't otherwise see them (e.g. the
// concurrency throttle's lock-wait timing). Use is OPTIONAL: every
// recorder hook tolerates a missing context and silently degrades. The
// context is read in observation paths only — it must never influence
// runtime decisions.
// ═══════════════════════════════════════════════════════════════════════════

import { AsyncLocalStorage } from "async_hooks";

export interface AttributionFrame {
  sessionId: number;
  phaseId: string;
}

const storage = new AsyncLocalStorage<AttributionFrame>();

export function runInAttributionContext<T>(
  frame: AttributionFrame,
  fn: () => Promise<T> | T,
): Promise<T> | T {
  return storage.run(frame, fn);
}

export function getAttributionFrame(): AttributionFrame | undefined {
  return storage.getStore();
}
