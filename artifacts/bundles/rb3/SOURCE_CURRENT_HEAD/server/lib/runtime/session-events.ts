/**
 * Task #1186 (T002): Session event publisher
 *
 * Lightweight in-process EventEmitter that publishes a coarse "session
 * changed" signal whenever the session row's status or current phase index
 * is updated. SSE subscribers (one long-lived connection per active client)
 * pick up these events and refresh their TanStack Query cache instead of
 * polling every 3 seconds.
 *
 * Publish discipline (forbidden by the optimization spec):
 *   - NO heartbeat events
 *   - NO per-step audit-log events
 *   - NO time-tick events
 *   - NO token-stream events
 * Only structural state transitions: status flip OR phase index change OR
 * terminal completion/failure. The client always reconciles by re-reading
 * the session via the existing GET endpoint — the event payload is only a
 * cache-bust signal, not the source of truth.
 *
 * Reliability: this is a best-effort push. If no subscribers are connected,
 * events are dropped (the client always falls back to polling for catch-up
 * on reconnect / first load). Publishing must NEVER block the storage write
 * path — the publisher just emits synchronously on a Node EventEmitter.
 */

import { EventEmitter } from "node:events";

export interface SessionChangeEvent {
  sessionId: number;
  status: string;
  currentPhaseIndex: number;
  /** "status" | "phase" | "terminal" — coarse classification for client logging only */
  kind: "status" | "phase" | "terminal";
  timestamp: number;
}

class SessionEventBus extends EventEmitter {
  /** Cap listener count so SSE leaks become visible in logs. */
  constructor() {
    super();
    this.setMaxListeners(256);
  }

  publish(event: SessionChangeEvent): void {
    this.emit("change", event);
    this.emit(`change:${event.sessionId}`, event);
  }

  subscribe(sessionId: number, handler: (event: SessionChangeEvent) => void): () => void {
    const channel = `change:${sessionId}`;
    this.on(channel, handler);
    return () => this.off(channel, handler);
  }
}

export const sessionEvents = new SessionEventBus();

const TERMINAL_STATUSES = new Set([
  "completed",
  "completed_with_errors",
  "failed",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
]);

/**
 * Publish a status/phase change. Safe to call from any storage write path —
 * non-blocking, never throws.
 */
export function publishSessionChange(
  sessionId: number,
  status: string,
  currentPhaseIndex: number,
): void {
  try {
    const kind: SessionChangeEvent["kind"] = TERMINAL_STATUSES.has(status)
      ? "terminal"
      : "status";
    sessionEvents.publish({
      sessionId,
      status,
      currentPhaseIndex,
      kind,
      timestamp: Date.now(),
    });
  } catch (err) {
    // Publishing is best-effort. Never let observability break the write path.
    console.error(`[SESSION-EVENTS] publish failed for session ${sessionId}:`, err);
  }
}
