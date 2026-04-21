/**
 * Task #905 — Structured server-to-client progress stream.
 *
 * Process-level event bus + per-session ring buffer. Reflects real backend
 * state only — no fake percentages, no simulated progress, no "almost done".
 * Terminal labels (delivery_ready / withheld / failed / certified /
 * provisional) come exclusively from the real terminal logic.
 *
 * The stream is *additive*: it never overrides the canonical final report
 * object, never weakens the session lock, and never reorders phases. The
 * frontend consumes events to update the activity feed, current-state
 * banner, and (clearly labelled) draft synthesis preview.
 */

import { EventEmitter } from "node:events";
import type {
  ProgressEvent,
  ProgressEventType,
  StreamingTimings,
} from "@shared/streaming-events";
import { TERMINAL_PROGRESS_EVENT_TYPES } from "@shared/streaming-events";

const RING_BUFFER_SIZE = 200;
const SESSION_TTL_MS = 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

interface SessionState {
  events: ProgressEvent[];
  startedAt: number;
  lastAccess: number;
  timings: StreamingTimings;
  terminalReached: boolean;
  /** Tracks per-phase entry timestamp to compute phase_completed timingMs. */
  phaseEntryAt: Map<string, number>;
}

class ProgressStreamBus extends EventEmitter {
  private readonly _sessions = new Map<number, SessionState>();

  constructor() {
    super();
    this.setMaxListeners(500);
    setInterval(() => this._cleanup(), CLEANUP_INTERVAL_MS).unref?.();
  }

  private _cleanup(): void {
    const now = Date.now();
    for (const [sid, state] of this._sessions) {
      if (now - state.lastAccess > SESSION_TTL_MS) {
        this._sessions.delete(sid);
      }
    }
  }

  private _getOrCreate(sessionId: number): SessionState {
    let state = this._sessions.get(sessionId);
    if (!state) {
      state = {
        events: [],
        startedAt: Date.now(),
        lastAccess: Date.now(),
        timings: {
          sessionId,
          firstEventMs: null,
          firstPhaseCompleteMs: null,
          firstPartialVisibleMs: null,
          synthesisPrepDurationMs: 0,
          finalSynthesisDurationMs: null,
          postLastPhaseToTerminalMs: null,
          totalDurationMs: null,
        },
        terminalReached: false,
        phaseEntryAt: new Map(),
      };
      this._sessions.set(sessionId, state);
    }
    state.lastAccess = Date.now();
    return state;
  }

  /**
   * Emit a structured event. Returns the materialised event so callers can
   * also persist it via the audit log if desired.
   *
   * Idempotency: terminal events latch — once a terminal event of any type
   * is emitted for a session, subsequent terminal-event emissions for that
   * session are still recorded (so retry/replacement is visible), but
   * `terminalReached` is sticky.
   */
  emit_(
    sessionId: number,
    eventType: ProgressEventType,
    payload: Omit<ProgressEvent, "sessionId" | "eventType" | "timestamp" | "monotonicMs"> = {},
  ): ProgressEvent {
    const state = this._getOrCreate(sessionId);
    const now = Date.now();
    const monotonicMs = now - state.startedAt;
    const event: ProgressEvent = {
      sessionId,
      eventType,
      timestamp: new Date(now).toISOString(),
      monotonicMs,
      ...payload,
    };

    // Ring buffer
    state.events.push(event);
    if (state.events.length > RING_BUFFER_SIZE) {
      state.events.splice(0, state.events.length - RING_BUFFER_SIZE);
    }

    // Timing milestones — perceived speed
    if (state.timings.firstEventMs == null) {
      state.timings.firstEventMs = monotonicMs;
    }
    if (eventType === "phase_completed" && state.timings.firstPhaseCompleteMs == null) {
      state.timings.firstPhaseCompleteMs = monotonicMs;
    }
    if (
      (eventType === "synthesis_prep_completed" || eventType === "synthesis_prep_started") &&
      state.timings.firstPartialVisibleMs == null
    ) {
      state.timings.firstPartialVisibleMs = monotonicMs;
    }

    // Terminal latch + true-speed timing
    if (TERMINAL_PROGRESS_EVENT_TYPES.has(eventType)) {
      if (!state.terminalReached) {
        state.terminalReached = true;
        state.timings.totalDurationMs = monotonicMs;
        // post-last-phase → terminal: first phase_completed → terminal delta is
        // captured against the most recent phase_completed event in the buffer.
        const lastPhaseCompleted = [...state.events]
          .reverse()
          .find(e => e.eventType === "phase_completed");
        if (lastPhaseCompleted) {
          state.timings.postLastPhaseToTerminalMs = monotonicMs - lastPhaseCompleted.monotonicMs;
        }
      }
    }

    // Phase-scoped timing tracking
    if (eventType === "phase_entered" && payload.phaseId) {
      state.phaseEntryAt.set(payload.phaseId, now);
    }
    if (eventType === "phase_completed" && payload.phaseId) {
      const entered = state.phaseEntryAt.get(payload.phaseId);
      if (entered != null && event.timingMs == null) {
        event.timingMs = now - entered;
      }
    }

    this.emit("event", event);
    this.emit(`event:${sessionId}`, event);
    return event;
  }

  /** Mark synthesis prep accumulated wall-clock duration. */
  recordSynthesisPrepDuration(sessionId: number, deltaMs: number): void {
    const state = this._getOrCreate(sessionId);
    state.timings.synthesisPrepDurationMs += Math.max(0, deltaMs);
  }

  /** Record the final synthesis call duration (true-speed). */
  recordFinalSynthesisDuration(sessionId: number, durationMs: number): void {
    const state = this._getOrCreate(sessionId);
    state.timings.finalSynthesisDurationMs = Math.max(0, durationMs);
  }

  /** Snapshot the event buffer (defensive copy). */
  getEvents(sessionId: number, sinceMs?: number): ProgressEvent[] {
    const state = this._sessions.get(sessionId);
    if (!state) return [];
    state.lastAccess = Date.now();
    if (typeof sinceMs === "number") {
      return state.events.filter(e => e.monotonicMs > sinceMs).map(e => ({ ...e }));
    }
    return state.events.map(e => ({ ...e }));
  }

  getTimings(sessionId: number): StreamingTimings | null {
    const state = this._sessions.get(sessionId);
    if (!state) return null;
    state.lastAccess = Date.now();
    return { ...state.timings };
  }

  isTerminal(sessionId: number): boolean {
    const state = this._sessions.get(sessionId);
    return !!state?.terminalReached;
  }

  /** Clear a session's stream (called after a quiet period post-finalization). */
  clear(sessionId: number): void {
    this._sessions.delete(sessionId);
  }

  /** Test-only: reset entire bus. */
  __resetForTests(): void {
    this._sessions.clear();
    this.removeAllListeners();
  }
}

export const progressStream = new ProgressStreamBus();

/**
 * Map known audit-log action strings → ProgressEventType. Returns null for
 * any action that doesn't correspond to a public-facing progress event so
 * the firehose of internal audit actions never leaks to clients.
 */
export function mapAuditActionToProgressEvent(action: string): ProgressEventType | null {
  switch (action) {
    case "session_started":
      return "session_started";
    case "route_selected":
    case "route_finalized":
      return "route_selected";
    case "phase_started":
      return "phase_entered";
    case "phase_passed":
      return "phase_completed";
    // Intentionally NOT mapping "phase_failed" → "failed". A failed phase is
    // typically retriable; emitting a terminal event here would falsely
    // latch the per-session terminal state. The terminal "failed" event is
    // emitted only by finalisation paths that have determined the run as
    // a whole has failed (see emitTerminalEvent in this module).
    case "phase_retry":
    case "retry_triggered":
    case "retry_scheduled":
      return "retry_in_progress";
    case "validation_started":
      return "validation_in_progress";
    case "synthesis_triggered":
      return "synthesis_started";
    // NOTE: `final_synthesis_completed` is intentionally NOT mapped to the
    // terminal `delivery_ready` event. Synthesis completion is a stage
    // boundary, not a delivery boundary — between synthesis and delivery
    // the answer can still be withheld by the resolver, gated by
    // finalisation, or rejected by the integrity gate. The authoritative
    // terminal `delivery_ready` / `withheld` / `failed` events are emitted
    // only by the true delivery / finalisation paths (see phase-controller
    // delivery boundary and finalization-gate exit). Mapping synthesis
    // completion to a terminal event here would risk premature latching.
    case "session_withheld":
    case "ades_blocking_withhold":
      return "withheld";
    case "session_certified":
      return "certified";
    case "session_provisional":
      return "provisional";
    default:
      return null;
  }
}
