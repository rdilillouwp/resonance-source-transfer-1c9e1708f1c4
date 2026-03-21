import type { CategoryColor } from "./wheelTypes";

export const CX = 240;
export const CY = 240;
export const SIGIL_RADIUS = 72;

export const OUTER_RING_R = 282;
export const PHASE_RING_OUTER_R = 202;
export const PHASE_RING_INNER_R = 150;
export const INNER_CORE_R = 144;
export const INNER_IRIS_R = 100;

export const DEFAULT_PHASE_LABELS: Record<number, string> = {
  1: "READ", 2: "STRUCTURE", 3: "VOICE", 4: "TONE",
  5: "DEEP SCAN", 6: "PATTERNS", 7: "PERSPECTIVE", 8: "PLATFORM",
  9: "FORECAST", 10: "VERIFY", 11: "AFFILIATE", 12: "BUNDLE",
  13: "MARKETING", 14: "PLACEHOLDER", 15: "SEO", 16: "SUPPRESS",
  17: "BEHAVIOR", 18: "VARIANTS", 19: "SENSITIVE", 20: "DISTRIBUTE",
  21: "FINAL", 22: "QUALITY", 23: "ASSEMBLE", 24: "BIND",
  25: "COLLAPSE", 26: "DELIVER", 27: "P-OBSERVE", 28: "P-SYMBOL",
  29: "P-EMOTION", 30: "P-TRAUMA", 31: "P-IDENTITY", 32: "P-RESON",
  33: "P-READY", 34: "P-UNPACK", 35: "P-SYNTH", 36: "P-PROFILE",
};

export const PHASE_CATEGORY_MAP: Record<number, string> = {
  1: "READING", 2: "READING", 3: "READING", 4: "READING",
  5: "ANALYSIS", 6: "ANALYSIS", 7: "ANALYSIS", 8: "ANALYSIS", 9: "ANALYSIS", 10: "ANALYSIS",
  11: "STRUCTURE", 12: "STRUCTURE", 13: "STRUCTURE", 14: "STRUCTURE", 15: "STRUCTURE",
  16: "REVIEW", 17: "REVIEW", 18: "REVIEW", 19: "REVIEW", 20: "REVIEW",
  21: "QUALITY", 22: "QUALITY", 23: "QUALITY", 24: "QUALITY", 25: "QUALITY", 26: "QUALITY",
  27: "PSYCH", 28: "PSYCH", 29: "PSYCH", 30: "PSYCH", 31: "PSYCH", 32: "PSYCH",
  33: "PSYCH", 34: "PSYCH", 35: "PSYCH", 36: "PSYCH",
};

export const CATEGORY_ORDER = ["READING", "ANALYSIS", "STRUCTURE", "REVIEW", "QUALITY", "PSYCH"];

export const CATEGORY_RING_COLORS: CategoryColor[] = [
  { color: "#00e5ff", glow: "rgba(0,229,255,0.5)", dim: "rgba(0,229,255,0.15)" },
  { color: "#36d7b7", glow: "rgba(54,215,183,0.5)", dim: "rgba(54,215,183,0.15)" },
  { color: "#f59e0b", glow: "rgba(245,158,11,0.5)", dim: "rgba(245,158,11,0.15)" },
  { color: "#4dd0e1", glow: "rgba(77,208,225,0.5)", dim: "rgba(77,208,225,0.15)" },
  { color: "#e11d48", glow: "rgba(225,29,72,0.5)", dim: "rgba(225,29,72,0.15)" },
  { color: "#a855f7", glow: "rgba(168,85,247,0.5)", dim: "rgba(168,85,247,0.15)" },
];

export const VALIDATION_RING_COLOR = { color: "#f59e0b", glow: "rgba(245,158,11,0.5)" };

export const RING_START_R = 212;
export const RING_THICKNESS = 28;
export const RING_GAP = 4;

export const CORE_DECORATION_RADII = [86, 100, 114, 128];
export const CORE_GRIDLINE_COUNT = 24;
export const FINE_TICK_COUNT = 63;
