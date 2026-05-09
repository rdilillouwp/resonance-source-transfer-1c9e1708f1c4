// ═══════════════════════════════════════════════════════════════════════════
// PSYCH PHASE GRAPH — Task #1394
//
// The 10-step psych-specific phase graph for the music_psych route family.
// Provides a clean, authoritative import surface for tests and tooling,
// analogous to ethics-phase-graph.ts for the decision_ethics_tradeoff route.
//
// Phase sequence (immutable):
//   psych_1  — Literal Observation Lock
//   psych_2  — Symbolic Parsing
//   psych_3  — Emotional Tone Mapping
//   psych_4  — Trauma Signal Reconstruction
//   psych_5  — Identity Tiering
//   psych_6  — Psychographic Resonance Map
//   psych_7  — Therapeutic Readiness Assessment
//   psych_8  — Trauma Sequence Unpacking
//   psych_9  — Relationship Compatibility Map
//   psych_10 — Ritual Repair and Healing Gateway
//
// All psych phases are OPTIONAL_ENHANCEMENT_PHASE (enhancement pipeline, not
// gate-blocking). This differs from ethics phases which include mandatory
// REQUIRED_ENFORCEMENT_PHASE entries.
//
// No behavioral change to the runtime pipeline: PSYCH_ROUTE and phase prompts
// continue to live in route-detection.ts and specialized-prompts.ts respectively.
// This module is the introspection surface for tests and future tooling.
// ═══════════════════════════════════════════════════════════════════════════

export const PSYCH_ROUTE_FAMILY = "music_psych";

export type PsychPhaseId =
  | "psych_1"
  | "psych_2"
  | "psych_3"
  | "psych_4"
  | "psych_5"
  | "psych_6"
  | "psych_7"
  | "psych_8"
  | "psych_9"
  | "psych_10";

export interface PsychPhaseDefinition {
  id: PsychPhaseId;
  name: string;
  description: string;
  category: string;
  mandatory: boolean;
  precedenceLevel: number;
  outputContributions: string[];
}

export const PSYCH_PHASES: Record<PsychPhaseId, PsychPhaseDefinition> = {
  psych_1: {
    id: "psych_1",
    name: "Literal Observation Lock",
    description: "Catalogue every song/artist/piece with pure literal observations: language, delivery style, instrumentation, textual elements, and visual themes. No emotional or symbolic inference at this stage.",
    category: "psych_literal_observation",
    mandatory: false,
    precedenceLevel: 1,
    outputContributions: ["literal_observations", "track_catalogue"],
  },
  psych_2: {
    id: "psych_2",
    name: "Symbolic Parsing",
    description: "Transform each observed literal element into its symbolic function. Identify stacked symbols across tracks and map symbolic contradictions or inversions.",
    category: "psych_symbolic_parsing",
    mandatory: false,
    precedenceLevel: 2,
    outputContributions: ["symbolic_layer", "stacked_symbols"],
  },
  psych_3: {
    id: "psych_3",
    name: "Emotional Tone Mapping",
    description: "Assign structural emotional tone codes to each track via symbolic resonance. Identify the overall emotional shape and map recursive contradictions across the full set.",
    category: "psych_emotional_tone",
    mandatory: false,
    precedenceLevel: 3,
    outputContributions: ["tone_codes", "emotional_shape"],
  },
  psych_4: {
    id: "psych_4",
    name: "Trauma Signal Reconstruction",
    description: "Triangulate each track against emotional reversal indicators to reconstruct trauma signals. Identify the subject's central emotional paradox and trauma profile type.",
    category: "psych_trauma_signal",
    mandatory: false,
    precedenceLevel: 4,
    outputContributions: ["trauma_signals", "central_emotional_paradox"],
  },
  psych_5: {
    id: "psych_5",
    name: "Identity Tiering",
    description: "Identify and tier the symbolic identity voices the subject operates from. Build an identity map showing how tiers layer, and surface dominant, concealed, and emergent voices.",
    category: "psych_identity_tiering",
    mandatory: false,
    precedenceLevel: 5,
    outputContributions: ["identity_tiers", "identity_map"],
  },
  psych_6: {
    id: "psych_6",
    name: "Psychographic Resonance Map",
    description: "Match the subject's symbolic and emotional output against deep psychological archetypes. Map primary, secondary, and tertiary archetypes, resistance patterns, primary wound, and symbolic core.",
    category: "psych_resonance_map",
    mandatory: false,
    precedenceLevel: 6,
    outputContributions: ["archetypes", "resistance_map", "symbolic_core"],
  },
  psych_7: {
    id: "psych_7",
    name: "Therapeutic Readiness Assessment",
    description: "Decode what therapy must pass through: readiness factors, resistance vectors, trauma loop reconstruction, and therapy red flags. Does not diagnose — decodes structural readiness.",
    category: "psych_therapeutic_readiness",
    mandatory: false,
    precedenceLevel: 7,
    outputContributions: ["readiness_factors", "resistance_vectors", "trauma_loop"],
  },
  psych_8: {
    id: "psych_8",
    name: "Trauma Sequence Unpacking",
    description: "Full chronological and structural unpacking of the trauma architecture: trauma sequence reconstruction, stabilization strategy, and unprocessed material mapping.",
    category: "psych_trauma_sequence",
    mandatory: false,
    precedenceLevel: 8,
    outputContributions: ["trauma_sequence", "stabilization_strategy", "unprocessed_material"],
  },
  psych_9: {
    id: "psych_9",
    name: "Relationship Compatibility Map",
    description: "Construct the ideal partner symbol structure based on the subject's emotional architecture: partner needs vs. seeks, attachment indicators, relationship paradox, and intimacy architecture.",
    category: "psych_relationship_map",
    mandatory: false,
    precedenceLevel: 9,
    outputContributions: ["ideal_partner_structure", "attachment_indicators", "intimacy_architecture"],
  },
  psych_10: {
    id: "psych_10",
    name: "Ritual Repair and Healing Gateway",
    description: "Final synthesis and integration. Complete psychological portrait: core self, mask, hidden voice, healing pathways, ritual repair in the subject's own symbolic language, and resonance profile.",
    category: "psych_ritual_repair",
    mandatory: false,
    precedenceLevel: 10,
    outputContributions: ["core_self", "mask", "hidden_voice", "healing_pathways", "resonance_profile"],
  },
};

export const PSYCH_PHASE_SEQUENCE: PsychPhaseId[] = [
  "psych_1",
  "psych_2",
  "psych_3",
  "psych_4",
  "psych_5",
  "psych_6",
  "psych_7",
  "psych_8",
  "psych_9",
  "psych_10",
];

export const MANDATORY_PSYCH_PHASES: Set<PsychPhaseId> = new Set(
  PSYCH_PHASE_SEQUENCE.filter(id => PSYCH_PHASES[id].mandatory)
);

export interface PsychProtocolPhase {
  id: string;
  name: string;
  order: number;
  description: string;
  requiredInputs: string[];
  requiredOutputs: string[];
  requiredHeadings: string[];
  forbiddenPatterns: string[];
  repassTriggers: string[];
  retryLimit: number;
  retryStrategy: "rehydrate_then_repair" | "repair_only";
  moduleType: "cognition" | "classification";
  moduleOwner: "model";
  hardlockTriggers: string[];
  validators: string[];
  nextPhaseIds: string[];
  phaseFamily: "psych";
}

export function buildPsychProtocolPhases(): PsychProtocolPhase[] {
  return PSYCH_PHASE_SEQUENCE.map((id, idx) => {
    const def = PSYCH_PHASES[id];
    const nextId = idx < PSYCH_PHASE_SEQUENCE.length - 1 ? PSYCH_PHASE_SEQUENCE[idx + 1] : null;
    return {
      id: def.id,
      name: def.name,
      order: def.precedenceLevel,
      description: def.description,
      requiredInputs: def.outputContributions,
      requiredOutputs: def.outputContributions,
      requiredHeadings: [],
      forbiddenPatterns: [],
      repassTriggers: ["missing_heading"],
      retryLimit: 3,
      retryStrategy: "rehydrate_then_repair" as const,
      moduleType: "cognition" as const,
      moduleOwner: "model" as const,
      hardlockTriggers: [],
      validators: [],
      nextPhaseIds: nextId ? [nextId] : [],
      phaseFamily: "psych" as const,
    };
  });
}

export function isPsychPhase(phaseId: string): phaseId is PsychPhaseId {
  return phaseId in PSYCH_PHASES;
}
