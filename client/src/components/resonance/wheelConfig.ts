import type { CategoryColor } from "./wheelTypes";

export const CX = 240;
export const CY = 240;
export const SIGIL_RADIUS = 72;

export const OUTER_RING_R = 282;
export const PHASE_RING_OUTER_R = 202;
export const PHASE_RING_INNER_R = 150;
export const INNER_CORE_R = 144;
export const INNER_IRIS_R = 100;

export const FRONT_FACING_PHASE_LABELS: Record<number, string> = {
  1: "Observe", 2: "Parse", 3: "Map Tone", 4: "Risk Check",
  5: "Validate", 6: "Align", 7: "Compose", 8: "Adapt",
  9: "Forecast", 10: "Audit", 11: "Present", 12: "Match",
  13: "Package", 14: "Embed", 15: "Audience", 16: "Variants",
  17: "Bundle", 18: "Final Check",
};

export const PHASE_INTERNAL_SUBTEXT: Record<number, string> = {
  1: "Phase I — Raw Signal Cataloguing",
  2: "Phase II — Signal Decomposition",
  3: "Phase III — Sentiment & Tone Mapping",
  4: "Phase IV — Compliance & Risk Evaluation",
  5: "Phase V — Multi-Layer Validation Scan",
  6: "Phase VI — Pattern Alignment & Hierarchy",
  7: "Phase VII — Artifact Construction",
  8: "Phase VIII — Platform Adaptation",
  9: "Phase IX — Outcome Trajectory Projection",
  10: "Phase X — Cross-Reference Verification",
  11: "Phase XI — Affiliate & Link Integrity",
  12: "Phase XII — Bundle Coherence Check",
  13: "Phase XIII — Marketing Language Analysis",
  14: "Phase XIV — Dynamic Injection Capacity",
  15: "Phase XV — Psychographic Target Modeling",
  16: "Phase XVI — Variant Generation",
  17: "Phase XVII — Bundle Assembly",
  18: "Phase XVIII — Final Integration Check",
};

export const DEFAULT_PHASE_LABELS: Record<number, string> = {
  1: "OBSERVE", 2: "PARSE", 3: "MAP TONE", 4: "RISK CHECK",
  5: "VALIDATE", 6: "ALIGN", 7: "COMPOSE", 8: "ADAPT",
  9: "FORECAST", 10: "AUDIT", 11: "PRESENT", 12: "MATCH",
  13: "PACKAGE", 14: "EMBED", 15: "AUDIENCE", 16: "VARIANTS",
  17: "BUNDLE", 18: "FINAL CHECK", 19: "INTEGRITY", 20: "DISTRIBUTE",
  21: "FINAL", 22: "QUALITY", 23: "ASSEMBLE", 24: "BIND",
  25: "BOUNDARY", 26: "DELIVER", 27: "CATALOGUE", 28: "DECOMPOSE",
  29: "SENTIMENT", 30: "CAUSAL", 31: "HIERARCHY", 32: "ALIGNMENT",
  33: "ACTIONABLE", 34: "SEQUENCE", 35: "SYNTHESIS", 36: "PROFILE",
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

export const PHASE_ID_CATEGORY_MAP: Record<string, string> = {
  phase_1: "READING", phase_2: "READING", phase_3: "READING", phase_4: "READING",
  phase_5: "ANALYSIS", phase_6: "ANALYSIS", phase_7: "ANALYSIS", phase_8: "ANALYSIS", phase_9: "ANALYSIS", phase_9b: "ANALYSIS", phase_10: "ANALYSIS",
  phase_11: "STRUCTURE", phase_12: "STRUCTURE", phase_13: "STRUCTURE", phase_14: "STRUCTURE", phase_15: "STRUCTURE", phase_15b: "STRUCTURE",
  phase_16: "REVIEW", phase_17: "REVIEW", phase_18: "REVIEW", phase_19: "REVIEW", phase_20: "REVIEW",
  phase_21: "QUALITY", phase_22: "QUALITY", phase_23: "QUALITY", phase_24: "QUALITY",
  psych_1: "PSYCH", psych_2: "PSYCH", psych_3: "PSYCH", psych_4: "PSYCH", psych_5: "PSYCH",
  psych_6: "PSYCH", psych_7: "PSYCH", psych_8: "PSYCH", psych_9: "PSYCH", psych_10: "PSYCH",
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
export const RING_THICKNESS = 35;
export const RING_GAP = 10;
export const MAX_RING_OUTER_R = 315;
export const MIN_RING_THICKNESS = 14;

export const CORE_DECORATION_RADII = [86, 100, 114, 128];
export const CORE_GRIDLINE_COUNT = 24;
export const FINE_TICK_COUNT = 63;

export const PHASE_DESCRIPTIONS: Record<number, string> = {
  1: "Catalogues raw surface elements without interpretation",
  2: "Decomposes input into discrete signal components",
  3: "Maps sentiment vectors and tonal consistency",
  4: "Evaluates compliance constraints and risk tiers",
  5: "Performs recursive multi-layer validation scan",
  6: "Detects recurring patterns and structural hierarchies",
  7: "Constructs output artifacts from prior analysis",
  8: "Validates platform-specific formatting requirements",
  9: "Projects outcome trajectories and risk vectors",
  10: "Cross-references claims against known data",
  11: "Evaluates affiliate and referral link integrity",
  12: "Checks content bundle coherence and packaging",
  13: "Analyses marketing language and persuasion tactics",
  14: "Reserves capacity for dynamic injection points",
  15: "Audits search-engine optimisation signals",
  16: "Identifies and flags suppressed or hidden content",
  17: "Enforces constraint boundaries and output protection",
  18: "Generates alternative phrasing variants for comparison",
  19: "Screens for integrity violations and flagged material",
  20: "Validates distribution channel readiness",
  21: "Runs final integration pass across all outputs",
  22: "Scores overall quality against internal benchmarks",
  23: "Assembles discrete components into unified output",
  24: "Binds cross-references and internal links",
  25: "Localises reasoning boundaries and structural limits",
  26: "Prepares the delivery payload for export",
  27: "Catalogues raw input signals for deep analysis",
  28: "Decomposes signals into structural components",
  29: "Maps sentiment vectors and arc trajectories",
  30: "Reconstructs causal chains from signal clusters",
  31: "Constructs priority hierarchies from evidence",
  32: "Computes pattern alignment scores across layers",
  33: "Assesses actionability and intervention readiness",
  34: "Analyses causal sequences and adaptive responses",
  35: "Synthesises all phase outputs into a coherent whole",
  36: "Builds the final structural profile of the content",
};
