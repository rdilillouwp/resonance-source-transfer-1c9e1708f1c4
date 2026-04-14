/**
 * Task #650: Snapshot event bus
 *
 * Lightweight process-level EventEmitter that fires when a terminalTruthSnapshot
 * is persisted. SSE streams and polling subscribers listen here so they can notify
 * clients the snapshot is ready without another poll round-trip.
 *
 * Usage:
 *   Emitter: snapshotEvents.emitCreated(sessionId, snapshot)
 *   Consumer: snapshotEvents.waitForSnapshot(sessionId, timeoutMs)
 *
 * Push logging contract (Task #650/Task 20):
 *   When a snapshot is emitted and at least one active subscriber is waiting for it:
 *     [DELIVERY-SNAPSHOT-PUSHED] sessionId=... terminalClass=... benchmarkEligible=...
 *   When no active subscriber is connected:
 *     [DELIVERY-NO-ACTIVE-CLIENT] sessionId=...
 */

import { EventEmitter } from "node:events";
import type { TerminalTruthSnapshot } from "./terminal-truth-snapshot";

export interface SnapshotCreatedEvent {
  sessionId: number;
  snapshot: TerminalTruthSnapshot;
  timestamp: number;
}

class SnapshotEventBus extends EventEmitter {
  /** Track active waitForSnapshot subscribers per session */
  private readonly _activeListeners = new Map<number, number>();

  /** Emit when a snapshot is newly persisted.
   *  Logs [DELIVERY-SNAPSHOT-PUSHED] or [DELIVERY-NO-ACTIVE-CLIENT] per websocket push contract. */
  emitCreated(sessionId: number, snapshot: TerminalTruthSnapshot): void {
    const event: SnapshotCreatedEvent = { sessionId, snapshot, timestamp: Date.now() };
    const activeCount = this._activeListeners.get(sessionId) ?? 0;
    if (activeCount > 0) {
      // There is at least one active client waiting for this snapshot
      console.log(`[DELIVERY-SNAPSHOT-PUSHED] sessionId=${sessionId} terminalClass=${snapshot.terminalClass} benchmarkEligible=${snapshot.benchmarkEligible} activeSubscribers=${activeCount}`);
    } else {
      // No active client connected — retrieval endpoint serves as permanent fallback
      console.log(`[DELIVERY-NO-ACTIVE-CLIENT] sessionId=${sessionId} terminalClass=${snapshot.terminalClass} benchmarkEligible=${snapshot.benchmarkEligible}`);
    }
    this.emit("created", event);
  }

  /** Subscribe to snapshot creation events */
  onCreated(handler: (event: SnapshotCreatedEvent) => void): void {
    this.on("created", handler);
  }

  /** One-time subscription — resolves when snapshot for the given session is created.
   *  Tracks active listener count for [DELIVERY-SNAPSHOT-PUSHED]/[DELIVERY-NO-ACTIVE-CLIENT] logging. */
  waitForSnapshot(sessionId: number, timeoutMs: number = 30_000): Promise<SnapshotCreatedEvent | null> {
    // Register as active listener
    this._activeListeners.set(sessionId, (this._activeListeners.get(sessionId) ?? 0) + 1);

    return new Promise(resolve => {
      const cleanup = () => {
        // Decrement active listener count on cleanup
        const count = this._activeListeners.get(sessionId) ?? 0;
        if (count <= 1) {
          this._activeListeners.delete(sessionId);
        } else {
          this._activeListeners.set(sessionId, count - 1);
        }
        this.removeListener("created", handler);
      };

      const timer = setTimeout(() => {
        cleanup();
        resolve(null);
      }, timeoutMs);

      const handler = (event: SnapshotCreatedEvent) => {
        if (event.sessionId === sessionId) {
          clearTimeout(timer);
          cleanup();
          resolve(event);
        }
      };

      this.on("created", handler);
    });
  }

  /** Check if there are any active subscribers waiting for a given session's snapshot.
   *  Used for observability — does not affect emit behavior. */
  hasActiveSubscribers(sessionId: number): boolean {
    return (this._activeListeners.get(sessionId) ?? 0) > 0;
  }
}

export const snapshotEvents = new SnapshotEventBus();
snapshotEvents.setMaxListeners(500);
