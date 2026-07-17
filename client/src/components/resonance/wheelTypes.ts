export type RunState = "idle" | "running" | "completed" | "completed_with_errors" | "hardlocked" | "hardlocked_reviewable" | "knowledge_gap" | "error" | "failed" | "reconnecting" | "recovery-failed" | "awaiting_clarification";
export type PhaseState = "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped" | "timed_out" | "degraded";

export interface PhaseTimelineEntry {
  phaseNumber: number;
  phaseId?: string;
  label?: string;
  /** Public-safe label from the server (e.g. "Checking evidence"). When present,
   *  takes precedence over the static PUBLIC_STAGE_LABELS map in non-admin views. */
  publicLabel?: string;
  state: PhaseState;
  retries?: number;
}

export interface ConeTier {
  color: string;
  glow: string;
  dim: string;
  progress: number;
  state: "pending" | "active" | "complete" | "retry" | "hardlock";
  phaseCount: number;
  index: number;
  total: number;
  categoryName: string;
  label: string;
}

export interface CircularProtocolEngineProps {
  phaseTimeline: PhaseTimelineEntry[];
  runState: RunState;
  completedCount: number;
  size?: number;
  onCenterClick?: () => void;
  synthesizing?: boolean;
  lockRotation?: boolean;
  elapsedSeconds?: number;
  etaSecs?: number | "calculating" | "imminent" | null;
  onTiersChange?: (tiers: ConeTier[]) => void;
  onRegisterFocusTier?: (fn: () => void) => void;
  isAdmin?: boolean;
}

export interface CategoryDef {
  name: string;
  phases: number[];
}

export interface CategoryCompletion {
  done: number;
  total: number;
  ratio: number;
  active: boolean;
  hasRetry: boolean;
  hasError: boolean;
}

export interface CategoryRingLayout {
  innerR: number;
  outerR: number;
  midR: number;
}

export interface CategoryColor {
  color: string;
  glow: string;
  dim: string;
}

export interface TransferParticle {
  fromIdx: number;
  toIdx: number;
  startTime: number;
}

export interface DataFlowParticle {
  baseAngle: number;
  speed: number;
  radius: number;
  size: number;
}
