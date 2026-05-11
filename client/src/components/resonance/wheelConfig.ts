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

/**
 * Display labels for string-keyed phase IDs (ethics and psych routes).
 * Canonical names pulled from ethics-phase-graph.ts and psych-phase-graph.ts.
 */
export const PHASE_STRING_ID_LABELS: Record<string, string> = {
  ethics_phase_1: "Constraint Capture",
  ethics_phase_2: "Stakeholder and Harm Surface",
  ethics_phase_3: "Decision Criteria Extraction",
  ethics_phase_4: "Ethical Framework Comparison",
  ethics_phase_5: "Uncertainty Decomposition",
  ethics_phase_6: "Reversal Threshold Mapping",
  ethics_phase_7: "Recommendation Construction",
  ethics_phase_8: "Counterargument Challenge",
  ethics_phase_9: "Final Synthesis",
  ethics_phase_10: "Report Truth / Confidence Classification",
  psych_1: "Literal Observation Lock",
  psych_2: "Symbolic Parsing",
  psych_3: "Emotional Tone Mapping",
  psych_4: "Trauma Signal Reconstruction",
  psych_5: "Identity Tiering",
  psych_6: "Psychographic Resonance Map",
  psych_7: "Therapeutic Readiness Assessment",
  psych_8: "Trauma Sequence Unpacking",
  psych_9: "Relationship Compatibility Map",
  psych_10: "Ritual Repair and Healing Gateway",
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

/**
 * Answer-critical phase numbers — input interpretation, decomposition, core reasoning,
 * contradiction detection, and synthesis. Any phase NOT in this set defaults to
 * the certification path.
 */
export const ANSWER_CRITICAL_PHASES = new Set<number>([
  1,  // OBSERVE — input interpretation
  2,  // PARSE — decomposition
  5,  // VALIDATE — core reasoning
  6,  // ALIGN — core reasoning
  7,  // COMPOSE — core reasoning / synthesis
  10, // AUDIT — contradiction / cross-reference detection
  35, // SYNTHESIS — final synthesis
]);

/**
 * Task #674: Certification/governance phase numbers — the explicit complement of ANSWER_CRITICAL_PHASES
 * for the known numeric phase vocabulary. Unknown phase numbers also default to certification path
 * (via isAnswerCriticalPhase returning false) but are not listed here.
 */
export const CERTIFICATION_PHASES = new Set<number>([
  3, 4, 8, 9,
  11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
  21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
  31, 32, 33, 34, 36,
]);

/**
 * Answer-critical phase IDs (phaseId strings) — mirrors ANSWER_CRITICAL_PHASES for
 * sessions that use string phaseIds instead of numeric phase numbers.
 */
export const ANSWER_CRITICAL_PHASE_IDS = new Set<string>([
  "phase_1",
  "phase_2",
  "phase_5",
  "phase_6",
  "phase_7",
  "phase_10",
  "phase_35",
]);

/**
 * Task #674: Certification/governance phase IDs — the complement of ANSWER_CRITICAL_PHASE_IDS
 * for the known named phase vocabulary. Any phase ID not in ANSWER_CRITICAL_PHASE_IDS and not
 * listed here is also treated as a certification phase (default rule — unknown → certification).
 */
export const CERTIFICATION_PHASE_IDS = new Set<string>([
  "phase_3", "phase_4", "phase_8", "phase_9", "phase_9b",
  "phase_11", "phase_12", "phase_13", "phase_14", "phase_15", "phase_15b",
  "phase_16", "phase_17", "phase_18", "phase_19", "phase_20",
  "phase_21", "phase_22", "phase_23", "phase_24",
  "psych_1", "psych_2", "psych_3", "psych_4", "psych_5",
  "psych_6", "psych_7", "psych_8", "psych_9", "psych_10",
]);

/**
 * Classify a phase as answer-critical or certification/governance.
 * Returns true if the phase belongs to the answer-critical path.
 * Any phase not explicitly listed in ANSWER_CRITICAL_PHASES/ANSWER_CRITICAL_PHASE_IDS
 * is a certification/governance phase — never the reverse.
 */
export function isAnswerCriticalPhase(phaseNum: number, phaseId?: string): boolean {
  if (phaseId && ANSWER_CRITICAL_PHASE_IDS.has(phaseId)) return true;
  return ANSWER_CRITICAL_PHASES.has(phaseNum);
}

export const PHASE_STATUS_PHRASES: Record<number, string> = {
  1: "Reading input structure",
  2: "Decomposing signal components",
  3: "Mapping tone and sentiment",
  4: "Evaluating compliance risk",
  5: "Running validation scan",
  6: "Detecting structural patterns",
  7: "Constructing output artifacts",
  8: "Adapting platform format",
  9: "Projecting outcome trajectories",
  10: "Cross-referencing data claims",
  11: "Checking affiliate integrity",
  12: "Verifying bundle coherence",
  13: "Analysing marketing language",
  14: "Reserving injection capacity",
  15: "Auditing SEO signals",
  16: "Generating phrasing variants",
  17: "Enforcing boundary constraints",
  18: "Running final integration check",
  19: "Screening for integrity violations",
  20: "Validating distribution readiness",
  21: "Running final integration pass",
  22: "Scoring output quality",
  23: "Assembling unified output",
  24: "Binding cross-references",
  25: "Localising structural limits",
  26: "Preparing delivery payload",
  27: "Cataloguing input signals",
  28: "Decomposing structural components",
  29: "Mapping sentiment arcs",
  30: "Reconstructing causal chains",
  31: "Building priority hierarchies",
  32: "Computing alignment scores",
  33: "Assessing actionability",
  34: "Analysing causal sequences",
  35: "Rebuilding synthesis",
  36: "Building final structural profile",
};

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
