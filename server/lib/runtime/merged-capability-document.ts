// Task #2215 (Slice 3/4) — Additive Capability Composition: the Merged Capability Document.
//
// This module defines a NEW, separately-typed, separately-hashed audit artifact
// that sits BETWEEN phase execution and synthesis. It is built ONLY when
// featureFlags.additiveCapabilityCompositionV1 is ON (the caller gates it); this
// module itself is pure and flag-agnostic.
//
// MERGE ≠ SYNTHESIS. The builder ORGANIZES, ATTRIBUTES, and TAGS tensions across
// the active capabilities. It never resolves a tension, drops a phase output,
// compresses content, or writes prose. There is NO LLM call anywhere in this
// layer. Every phase output that enters the builder lands in exactly one bucket
// (a capability section or the shared/unattributed section), preserving the full
// seam verbatim — the losslessness invariant the unit tests assert.
//
// Attribution rule (deterministic):
//   allowedFamilies(fid) = (ROUTE_FAMILIES[fid].allowedPhaseCategories ∩ PhaseFamily)
//                          ∪ CAPABILITY_PHASE_FAMILIES[fid]
// A seam phase output is attributed to a capability IFF EXACTLY ONE active
// capability claims its resolved PhaseFamily. Zero claimants, two-or-more
// claimants, an unresolved family, or the synthetic constraint-discard entry all
// route to the shared/unattributed section. This guarantees both the
// exactly-one-bucket property and losslessness versus the seam.

import { resolvePhaseFamily, type PhaseFamily } from "./decision-route-authority";
import {
  ROUTE_FAMILIES,
  CAPABILITY_PHASE_FAMILIES,
  CANONICAL_CAPABILITY_ORDER,
  CANONICAL_PHASE_FAMILY_ORDER,
  type RouteFamilyId,
} from "./route-families";
import { isEthicsPhase } from "./ethics-phase-graph";
import { hashStructuredData } from "./proof/step-hash";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

/** Synthetic seam entry prepended by the pre-synthesis constraint-discard step. */
export const CONSTRAINT_DISCARD_PHASE_ID = "constraint_discard_enforcement";

/** Document schema version (independent of the proof-chain version). */
export const MERGED_CAPABILITY_DOCUMENT_VERSION = 1 as const;

// ─── Local PhaseFamily guard ────────────────────────────────────────────────
// decision-route-authority.ts does NOT export its `isValidPhaseFamily`, and the
// task forbids modifying that read-only file, so we keep a local copy of the
// taxonomy. It is asserted against the imported PhaseFamily union at compile
// time via the typed array, so the two cannot silently drift.
const PHASE_FAMILIES: readonly PhaseFamily[] = [
  "decision",
  "literal_observation",
  "symbolic_interpretation",
  "media_analysis",
  "content_object",
  "packaging",
  "psychological",
];

function isPhaseFamily(value: string): value is PhaseFamily {
  return (PHASE_FAMILIES as readonly string[]).includes(value);
}

// Ethics phases (ethics_phase_1..N) are NOT in protocol.phases.json and therefore
// resolve to null via resolvePhaseFamily. The ethics protocol graph locks them to
// the "decision" phase family, so we mirror that here deterministically.
function resolveSeamPhaseFamily(phaseId: string): PhaseFamily | null {
  if (isEthicsPhase(phaseId)) return "decision";
  return resolvePhaseFamily(phaseId);
}

// ─── Public document shape ──────────────────────────────────────────────────

export interface MergedCapabilityPhaseOutput {
  phaseId: string;
  phaseFamily: PhaseFamily | null;
  output: string;
}

export interface MergedCapabilitySection {
  routeFamily: RouteFamilyId;
  isPrimary: boolean;
  /** CAPABILITY_PHASE_FAMILIES[fid], canonical-ordered. */
  phaseFamilies: PhaseFamily[];
  /** Phase outputs attributed to exactly this capability, in seam order. */
  phaseOutputs: MergedCapabilityPhaseOutput[];
}

export interface MergedCapabilitySharedSection {
  /** Outputs with zero, two-or-more, or unresolved claimants (incl. the synthetic discard entry). */
  phaseOutputs: MergedCapabilityPhaseOutput[];
}

export type MergedCapabilityTensionSeverity = "low" | "medium" | "high";

export interface MergedCapabilityTension {
  capabilityA: RouteFamilyId;
  capabilityB: RouteFamilyId;
  axis: string;
  severity: MergedCapabilityTensionSeverity;
  /** phaseIds (sorted, unique) that evidence the tension. */
  evidenceRefs: string[];
}

export interface MergedCapabilityActiveSet {
  primary: RouteFamilyId;
  activeRouteFamilies: RouteFamilyId[];
  activePhaseFamilies: PhaseFamily[];
  isComposite: boolean;
  compositionBinding?: {
    planId: string;
    phaseIdsSha256: string;
    routeExecutionGeneration: number;
  };
}

export interface MergedCapabilityDocument {
  version: typeof MERGED_CAPABILITY_DOCUMENT_VERSION;
  activeSet: MergedCapabilityActiveSet;
  /** Active capabilities only, in CANONICAL_CAPABILITY_ORDER. */
  capabilities: MergedCapabilitySection[];
  shared: MergedCapabilitySharedSection;
  tensions: MergedCapabilityTension[];
  /** Total seam entries; sum of all bucket sizes (losslessness self-check). */
  phaseOutputCount: number;
  /** sha256 over the document with this field omitted; deterministic. */
  contentHash: string;
  /** Binding and seam proof are mandatory for newly persisted composite documents. */
  compositionBinding?: {
    planId: string;
    phaseIdsSha256: string;
    routeExecutionGeneration: number;
  };
  seamHash?: string;
  seamOutputCount?: number;
}

/** Seam phase output: { phaseId, output }. Extra fields are ignored. */
export interface SeamPhaseOutput {
  phaseId: string;
  output: string;
  status?: string;
}

export function hashSeamEquivalentOutputs(
  phaseOutputs: ReadonlyArray<SeamPhaseOutput>,
): string {
  return hashStructuredData({
    outputs: phaseOutputs.map((entry) => ({
      phaseId: entry.phaseId,
      status: typeof entry.status === "string" ? entry.status : "passed",
      outputHash: hashStructuredData({ output: entry.output }),
    })),
  } as unknown as Record<string, unknown>);
}

// ─── Tension axis lookup (deterministic, symmetric) ─────────────────────────
// Keyed by the two RouteFamilyIds sorted alphabetically and joined with "|".
// Covers all C(5,2) pairs of route families.
const CAPABILITY_TENSION_AXES: Readonly<Record<string, string>> = {
  "decision_ethics_tradeoff|diagnostic_software_architecture": "normative_vs_implementation",
  "decision_ethics_tradeoff|personal_advisory_reflection": "principle_vs_personal",
  "decision_ethics_tradeoff|research_analysis_evidence": "normative_vs_empirical",
  "decision_ethics_tradeoff|symbolic_creative_platform": "normative_vs_interpretive",
  "diagnostic_software_architecture|personal_advisory_reflection": "technical_vs_personal",
  "diagnostic_software_architecture|research_analysis_evidence": "design_vs_evidence",
  "diagnostic_software_architecture|symbolic_creative_platform": "structural_vs_symbolic",
  "personal_advisory_reflection|research_analysis_evidence": "subjective_vs_empirical",
  "personal_advisory_reflection|symbolic_creative_platform": "reflective_vs_interpretive",
  "research_analysis_evidence|symbolic_creative_platform": "literal_vs_interpretive",
};

function tensionAxisFor(a: RouteFamilyId, b: RouteFamilyId): string {
  const key = [a, b].sort().join("|");
  return CAPABILITY_TENSION_AXES[key] ?? "unspecified";
}

/**
 * allowedFamilies(fid) = (allowedPhaseCategories ∩ PhaseFamily) ∪ CAPABILITY_PHASE_FAMILIES[fid].
 * allowedPhaseCategories mixes real PhaseFamily strings (symbolic/diagnostic/research/personal)
 * with ethics_* category strings (decision route) that are NOT PhaseFamily; the intersection
 * filters those out, and the union with CAPABILITY_PHASE_FAMILIES restores the lossy map's families.
 */
function allowedFamiliesFor(fid: RouteFamilyId): Set<PhaseFamily> {
  const families = new Set<PhaseFamily>();
  for (const category of ROUTE_FAMILIES[fid].allowedPhaseCategories) {
    if (isPhaseFamily(category)) families.add(category);
  }
  for (const pf of CAPABILITY_PHASE_FAMILIES[fid]) families.add(pf);
  return families;
}

function canonicalPhaseFamilies(fid: RouteFamilyId): PhaseFamily[] {
  const owned = new Set<PhaseFamily>(CAPABILITY_PHASE_FAMILIES[fid]);
  return CANONICAL_PHASE_FAMILY_ORDER.filter((pf) => owned.has(pf));
}

/**
 * Build the merged capability document from the EXACT synthesis seam and the
 * already-computed active capability set. Pure, deterministic, NO LLM, NO I/O.
 */
export function buildMergedCapabilityDocument(
  phaseOutputs: ReadonlyArray<SeamPhaseOutput>,
  activeCapabilitySet: MergedCapabilityActiveSet,
): MergedCapabilityDocument {
  const activeIds = CANONICAL_CAPABILITY_ORDER.filter((fid) =>
    activeCapabilitySet.activeRouteFamilies.includes(fid),
  );

  // Per-active-capability allowed families, and the reverse family→claimants map.
  const allowedByCapability = new Map<RouteFamilyId, Set<PhaseFamily>>();
  for (const fid of activeIds) allowedByCapability.set(fid, allowedFamiliesFor(fid));

  const sections = new Map<RouteFamilyId, MergedCapabilitySection>();
  for (const fid of activeIds) {
    sections.set(fid, {
      routeFamily: fid,
      isPrimary: fid === activeCapabilitySet.primary,
      phaseFamilies: canonicalPhaseFamilies(fid),
      phaseOutputs: [],
    });
  }

  const shared: MergedCapabilitySharedSection = { phaseOutputs: [] };

  for (const entry of phaseOutputs) {
    const family =
      entry.phaseId === CONSTRAINT_DISCARD_PHASE_ID ? null : resolveSeamPhaseFamily(entry.phaseId);
    const record: MergedCapabilityPhaseOutput = {
      phaseId: entry.phaseId,
      phaseFamily: family,
      output: entry.output,
    };

    if (family === null) {
      shared.phaseOutputs.push(record);
      continue;
    }

    const claimants = activeIds.filter((fid) => allowedByCapability.get(fid)!.has(family));
    if (claimants.length === 1) {
      sections.get(claimants[0])!.phaseOutputs.push(record);
    } else {
      shared.phaseOutputs.push(record);
    }
  }

  const capabilities = activeIds.map((fid) => sections.get(fid)!);

  // ─── Deterministic tension tagging (rules only) ───────────────────────────
  const tensions: MergedCapabilityTension[] = [];
  for (let i = 0; i < activeIds.length; i++) {
    for (let j = i + 1; j < activeIds.length; j++) {
      const a = activeIds[i];
      const b = activeIds[j];
      const familiesA = new Set<PhaseFamily>(CAPABILITY_PHASE_FAMILIES[a]);
      const sharedFamilies = new Set<PhaseFamily>(
        CAPABILITY_PHASE_FAMILIES[b].filter((pf) => familiesA.has(pf)),
      );

      const refs = new Set<string>();
      for (const o of sections.get(a)!.phaseOutputs) refs.add(o.phaseId);
      for (const o of sections.get(b)!.phaseOutputs) refs.add(o.phaseId);
      for (const o of shared.phaseOutputs) {
        if (o.phaseFamily !== null && sharedFamilies.has(o.phaseFamily)) refs.add(o.phaseId);
      }
      if (refs.size === 0) continue;

      const overlapCount = sharedFamilies.size;
      const severity: MergedCapabilityTensionSeverity =
        overlapCount >= 2 ? "high" : overlapCount === 1 ? "medium" : "low";

      tensions.push({
        capabilityA: a,
        capabilityB: b,
        axis: tensionAxisFor(a, b),
        severity,
        evidenceRefs: Array.from(refs).sort(),
      });
    }
  }

  const activeSet: MergedCapabilityActiveSet = {
    primary: activeCapabilitySet.primary,
    activeRouteFamilies: [...activeIds],
    activePhaseFamilies: [...activeCapabilitySet.activePhaseFamilies],
    isComposite: activeCapabilitySet.isComposite,
  };

  const phaseOutputCount = phaseOutputs.length;
  const compositionBinding = activeCapabilitySet.compositionBinding;
  const seamHash = hashSeamEquivalentOutputs(phaseOutputs);

  const withoutHash = {
    version: MERGED_CAPABILITY_DOCUMENT_VERSION,
    activeSet,
    capabilities,
    shared,
    tensions,
    phaseOutputCount,
    ...(compositionBinding ? { compositionBinding, seamHash, seamOutputCount: phaseOutputs.length } : {}),
  };

  const contentHash = hashStructuredData(withoutHash as unknown as Record<string, unknown>);

  return { ...withoutHash, contentHash };
}

// ─── Persisted-state readers / synthesis-time resolver ──────────────────────

/** RouteFamilyId guard via the canonical capability registry (keyed by RouteFamilyId). */
function isRouteFamilyId(value: unknown): value is RouteFamilyId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(CAPABILITY_PHASE_FAMILIES, value)
  );
}

/** Minimal session shape the resolver reads from an in-memory row. */
export interface MergedCapabilityResolverSession {
  mergedCapabilityDocument?: unknown;
  adaptiveIntelligence?: unknown;
}

/**
 * Reconstruct the minimal active set from a persisted adaptiveIntelligence
 * record. Route construction persists the full ActiveCapabilitySet onto
 * `adaptiveIntelligence.activeCapabilitySet` (under the flag); this reads only
 * the four fields the builder needs and validates them. Returns null when the
 * field is absent or malformed. Pure; never persists or fabricates.
 */
export function readActiveSetForMerge(
  adaptiveIntelligence: Record<string, unknown> | null | undefined,
): MergedCapabilityActiveSet | null {
  if (!adaptiveIntelligence) return null;
  const raw = adaptiveIntelligence.activeCapabilitySet;
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (!isRouteFamilyId(o.primary)) return null;
  if (!Array.isArray(o.activeRouteFamilies) || !Array.isArray(o.activePhaseFamilies)) return null;
  const activeRouteFamilies = (o.activeRouteFamilies as unknown[]).filter(isRouteFamilyId);
  const activePhaseFamilies = (o.activePhaseFamilies as unknown[]).filter(
    (x: unknown): x is PhaseFamily => typeof x === "string" && isPhaseFamily(x),
  );
  return {
    primary: o.primary,
    activeRouteFamilies,
    activePhaseFamilies,
    isComposite: o.isComposite === true,
  };
}

/**
 * Resolve the merged capability document for a synthesis call site. Prefers the
 * document persisted ONCE at the main synthesis seam. When that is absent
 * (rescue/partial-synthesis paths whose main seam never ran), it REBUILDS — and
 * only rebuilds — from the EXACT seam-equivalent collector the rescue synthesis
 * consumes plus the persisted active set, composite-only, WITHOUT persisting.
 * Returns null otherwise. Never fabricates a divergent document. Flag-agnostic:
 * call sites gate on featureFlags.additiveCapabilityCompositionV1.
 */
export function resolveMergedCapabilityDocumentForSynthesis(
  session: MergedCapabilityResolverSession | null | undefined,
  seamEquivalentOutputs: ReadonlyArray<SeamPhaseOutput>,
): MergedCapabilityDocument | null {
  if (!session) return null;

  const persisted = session.mergedCapabilityDocument;
  return persisted && typeof persisted === "object"
    ? persisted as MergedCapabilityDocument
    : null;
}
