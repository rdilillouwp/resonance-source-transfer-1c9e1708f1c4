import type { ConeTier } from "./coneConfig";

export type RunState = "idle" | "running" | "completed" | "completed_with_errors" | "hardlocked" | "hardlocked_reviewable" | "knowledge_gap" | "error" | "failed";
export type PhaseState = "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped" | "timed_out";

export interface PhaseTimelineEntry {
  phaseNumber: number;
  phaseId?: string;
  label?: string;
  state: PhaseState;
  retries?: number;
}

export interface ConeTier {
  index: number;
  total: number;
  label: string;
  categoryName: string;
  color: string;
  glow: string;
  dim: string;
  progress: number;
  state: "pending" | "active" | "complete" | "retry" | "hardlock";
  phaseCount: number;
}

export interface CircularProtocolEngineProps {
  phaseTimeline: PhaseTimelineEntry[];
  runState: RunState;
  completedCount: number;
  size?: number;
  onCenterClick?: () => void;
  synthesizing?: boolean;
  elapsedSeconds?: number;
  etaSecs?: number | "calculating" | "imminent" | null;
  onTiersChange?: (tiers: ConeTier[]) => void;
  onRegisterFocusTier?: (fn: (i: number) => void) => void;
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
