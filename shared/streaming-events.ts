/**
 * Task #905 — Streaming + early synthesis warm-start.
 *
 * Shared types for the structured server-to-client progress stream and for
 * the schema-level draft/final synthesis state separation.
 *
 * These types are deliberately additive. They never replace or shadow the
 * canonical final report object; draft state is a *preview only* surface
 * that the UI must render with explicit non-final labelling.
 */

export type ProgressEventType =
  | "session_started"
  | "route_selected"
  | "phase_entered"
  | "phase_completed"
  | "retry_in_progress"
  | "validation_in_progress"
  | "synthesis_prep_started"
  | "synthesis_prep_completed"
  | "synthesis_started"
  | "final_validation_started"
  | "delivery_ready"
  | "withheld"
  | "failed"
  | "certified"
  | "provisional";

export interface ProgressEvent {
  sessionId: number;
  eventType: ProgressEventType;
  /** ISO-8601 timestamp string. */
  timestamp: string;
  /** Monotonic ms since session start (for ordering & timing). */
  monotonicMs: number;
  /** Optional phase identifier when the event is phase-scoped. */
  phaseId?: string;
  /** Public-safe phase name (already routed through public mappings). */
  phaseName?: string;
  /** Per-event status: completed | running | failed | retrying | … */
  status?: string;
  /** 1-based attempt number for retry-bearing events. */
  attempt?: number;
  /** Wall-clock ms the event itself represents (e.g. phase duration). */
  timingMs?: number;
  /** Optional opaque (already-sanitized) payload for UI labelling. */
  meta?: Record<string, unknown>;
}

/**
 * Per-session timing milestones. Both perceived-speed and true-speed are
 * captured separately so the benchmark suite can report each independently.
 */
export interface StreamingTimings {
  sessionId: number;
  /** Perceived speed — first event delivered to client. */
  firstEventMs: number | null;
  /** Perceived speed — first phase reported as completed. */
  firstPhaseCompleteMs: number | null;
  /** Perceived speed — first non-final partial preview rendered. */
  firstPartialVisibleMs: number | null;
  /** True speed — total time spent in synthesis prep (warm-start). */
  synthesisPrepDurationMs: number;
  /** True speed — wall-clock duration of final synthesis call. */
  finalSynthesisDurationMs: number | null;
  /** True speed — time from last phase completion → terminal state. */
  postLastPhaseToTerminalMs: number | null;
  /** True speed — total session wall-clock duration. */
  totalDurationMs: number | null;
}

/**
 * Hard schema-level distinction between a draft synthesis preview and the
 * canonical final synthesis. Draft state must NEVER be rendered by the same
 * UI path that renders the final answer unless the UI explicitly labels it
 * as preview-only.
 */
export interface DraftSynthesisState {
  status: "draft";
  preparedFromPhases: string[];
  /** Wall-clock when the draft preparation started. */
  startedAt: number;
  /** Wall-clock of last incremental update. */
  updatedAt: number;
  /** Free-form (already sanitized) sections produced by warm-start. */
  sections: Record<string, unknown>;
  /** True if the draft is currently being recomputed after a retry. */
  invalidated: boolean;
}

export interface FinalSynthesisState {
  status: "final";
  finalText: string;
  certificateFields: Record<string, unknown>;
  deliveryState: "certified" | "provisional" | "failed" | "withheld";
}

export type SynthesisState = DraftSynthesisState | FinalSynthesisState;

/** Type guard — strict so consumers cannot accidentally render draft as final. */
export function isFinalSynthesis(s: SynthesisState | null | undefined): s is FinalSynthesisState {
  return !!s && s.status === "final";
}

/** Type guard — explicit preview-only marker. */
export function isDraftSynthesis(s: SynthesisState | null | undefined): s is DraftSynthesisState {
  return !!s && s.status === "draft";
}

/** Event types that are considered terminal — the UI must not keep showing
 *  "generating final answer" once any of these arrive. */
export const TERMINAL_PROGRESS_EVENT_TYPES: ReadonlySet<ProgressEventType> = new Set([
  "delivery_ready",
  "withheld",
  "failed",
  "certified",
  "provisional",
]);

/** Plain-language UI labels for each event type. Non-final events are
 *  prefixed with their non-final nature so a partial render can never be
 *  mistaken for a certified final answer. */
export const PROGRESS_EVENT_LABELS: Record<ProgressEventType, string> = {
  session_started: "Session started",
  route_selected: "Route selected",
  phase_entered: "Phase started",
  phase_completed: "Phase completed",
  retry_in_progress: "Retrying phase",
  validation_in_progress: "Validating phase output",
  synthesis_prep_started: "Preparing draft synthesis (preview only)",
  synthesis_prep_completed: "Draft synthesis ready (preview only)",
  synthesis_started: "Final synthesis started",
  final_validation_started: "Final validation started",
  delivery_ready: "Final answer delivered",
  withheld: "Final answer withheld",
  failed: "Run failed",
  certified: "Final answer certified",
  provisional: "Final answer marked provisional",
};
