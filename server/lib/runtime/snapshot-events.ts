/**
 * Task #650: Snapshot event bus
 *
 * Lightweight process-level EventEmitter that fires when a terminalTruthSnapshot
 * is persisted. SSE streams and polling subscribers listen here so they can notify
 * clients the snapshot is ready without another poll round-trip.
 *
 * Usage:
 *   Emitter: snapshotEvents.emit("created", { sessionId, snapshot })
 *   Consumer: snapshotEvents.on("created", handler)
 */

import { EventEmitter } from "node:events";
import type { TerminalTruthSnapshot } from "./terminal-truth-snapshot";

export interface SnapshotCreatedEvent {
  sessionId: number;
  snapshot: TerminalTruthSnapshot;
  timestamp: number;
}

class SnapshotEventBus extends EventEmitter {
  /** Emit when a snapshot is newly persisted */
  emitCreated(sessionId: number, snapshot: TerminalTruthSnapshot): void {
    const event: SnapshotCreatedEvent = { sessionId, snapshot, timestamp: Date.now() };
    this.emit("created", event);
  }

  /** Subscribe to snapshot creation events */
  onCreated(handler: (event: SnapshotCreatedEvent) => void): void {
    this.on("created", handler);
  }

  /** One-time subscription — resolves when snapshot for the given session is created */
  waitForSnapshot(sessionId: number, timeoutMs: number = 30_000): Promise<SnapshotCreatedEvent | null> {
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.removeListener("created", handler);
        resolve(null);
      }, timeoutMs);

      const handler = (event: SnapshotCreatedEvent) => {
        if (event.sessionId === sessionId) {
          clearTimeout(timer);
          this.removeListener("created", handler);
          resolve(event);
        }
      };

      this.on("created", handler);
    });
  }
}

export const snapshotEvents = new SnapshotEventBus();
snapshotEvents.setMaxListeners(500);
