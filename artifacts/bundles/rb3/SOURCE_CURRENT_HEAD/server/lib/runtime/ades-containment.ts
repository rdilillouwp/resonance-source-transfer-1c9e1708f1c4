// ═══════════════════════════════════════════════════════════════════════════
// ADES CONTAINMENT — Task #607
//
// Task #2163 — Architectural split note (implementation deferred):
//   This module currently mixes two distinct responsibilities:
//   (A) ADES EXECUTION — state-machine transitions, contradiction scan,
//       decision-space repair, artifact-class gating, and withhold-path
//       enforcement. These run during active synthesis and must complete
//       before publication decisions are made.
//   (B) ADES WIPE — post-publication ADES state cleanup, resetting
//       per-session containment state after the output has been committed.
//       Currently coupled into the same module and triggered at finalization.
//   When the split is implemented, responsibility (A) moves to ades-execution.ts
//   and responsibility (B) moves to ades-wipe.ts. The ADES_VERSION constants
//   and shared types remain in ades-constants.ts. Dependency direction:
//   ades-execution.ts → ades-constants.ts; ades-wipe.ts → ades-constants.ts.
//   Neither execution nor wipe may import from the other.
//
// Defines explicit ADES internal containment states, contradiction scan,
// decision-space repair, artifact-class gating, withhold path, and output
// overwrite guard.
//
// ADES states (runtime-only — NEVER user-facing):
//   ades_ok
//   ades_warning_recoverable
//   ades_contradiction_repairable
//   ades_contradiction_unresolved
//   ades_blocking_withhold_required
//
// Artifact classes (every candidate output must carry one):
//   user_final_answer         — deliverable
//   internal_enforcement_diagnostic — NON-deliverable
//   audit_note                — NON-deliverable
//   quality_gate_note         — NON-deliverable
//   phase_intermediate        — NON-deliverable
//   withhold_message          — deliverable (withhold path only)
//
// Delivery gate: only user_final_answer or withhold_message may be committed.
// All other classes are non-deliverable by class before any text-pattern checks.
// ═══════════════════════════════════════════════════════════════════════════

import type { ArtifactClass, ArtifactSource, RouteFamilyId } from "./route-families";
import { DELIVERABLE_ARTIFACT_CLASSES, isDeliverableForRouteFamily } from "./route-families";
import { INTERNAL_TERMINAL_STATE_LEAK_PATTERNS } from "@shared/governance-contract";
import {
  truthIntegrityGate,
  type CandidateType,
  type TruthIntegrityMetadata,
} from "@shared/truth-integrity";
import type { SubstantiveSafeBodyOptions } from "@shared/source-precedence";
export type { ArtifactSource };

export type AdesContainmentState =
  | "ades_ok"
  | "ades_warning_recoverable"
  | "ades_contradiction_repairable"
  | "ades_contradiction_unresolved"
  | "ades_blocking_withhold_required";

export const ADES_INTERNAL_STATE_STRINGS: string[] = [
  "ades_ok",
  "ades_warning_recoverable",
  "ades_contradiction_repairable",
  "ades_contradiction_unresolved",
  "ades_blocking_withhold_required",
];

export const ADES_DIAGNOSTIC_LEAK_PATTERNS: RegExp[] = [
  /ades_ok/gi,
  /ades_warning_recoverable/gi,
  /ades_contradiction_repairable/gi,
  /ades_contradiction_unresolved/gi,
  /ades_blocking_withhold_required/gi,
  /\[ades\]/gi,
  /ades\s+state/gi,
  /enforcement\s+state/gi,
  /decision\s+space\s+contradiction/gi,
  /contradiction\s+scan/gi,
  /decision_space_repair_attempted/gi,
  /route_contamination_detected/gi,
  /internal_enforcement_diagnostic/gi,
  // Task #887: extend with InternalTerminalState identifiers from the
  // canonical governance contract. Adding a new internal terminal state
  // automatically extends this leak scanner — single source of truth.
  ...INTERNAL_TERMINAL_STATE_LEAK_PATTERNS,
];

export interface TaggedArtifact {
  content: string;
  artifactClass: ArtifactClass;
  source: ArtifactSource;
  createdAt: number;
}

export function tagArtifact(content: string, artifactClass: ArtifactClass, source: ArtifactSource): TaggedArtifact {
  return {
    content,
    artifactClass,
    source,
    createdAt: Date.now(),
  };
}

export function isDeliverableArtifact(artifact: TaggedArtifact): boolean {
  return DELIVERABLE_ARTIFACT_CLASSES.has(artifact.artifactClass);
}

export interface DeliveryGateArtifactResult {
  approved: boolean;
  selectedArtifact: TaggedArtifact | null;
  rejectedArtifacts: Array<{ artifact: TaggedArtifact; reason: string }>;
  overwritePrevented: boolean;
  overwritePreventedCount: number;
  auditLog: string[];
}

// Task #887: route-family-aware delivery gate. A thin wrapper around
// runArtifactDeliveryGate that admits the conditionally-deliverable
// `user_partial_answer` class when the active family's fallbackPolicy
// permits. Existing callers may keep using runArtifactDeliveryGate; new
// callers that need partial-answer support pass the routeFamily here.
export function runRouteFamilyAwareDeliveryGate(
  candidates: TaggedArtifact[],
  routeFamily: RouteFamilyId,
): DeliveryGateArtifactResult {
  const rejectedArtifacts: Array<{ artifact: TaggedArtifact; reason: string }> = [];
  const approvedArtifacts: TaggedArtifact[] = [];
  const auditLog: string[] = [];

  for (const artifact of candidates) {
    if (!isDeliverableForRouteFamily(artifact.artifactClass, routeFamily)) {
      rejectedArtifacts.push({
        artifact,
        reason: `Artifact class '${artifact.artifactClass}' not deliverable under route family '${routeFamily}' fallback policy`,
      });
      auditLog.push(
        `BLOCKED [${artifact.artifactClass}] from source '${artifact.source}' — route-family policy rejects class`,
      );
      continue;
    }
    const leakCheck = checkAdesDiagnosticLeak(artifact.content);
    if (leakCheck.hasLeak) {
      rejectedArtifacts.push({
        artifact,
        reason: `Artifact contains ADES diagnostic text leak: ${leakCheck.leakedPatterns.join(", ")}`,
      });
      auditLog.push(
        `BLOCKED [${artifact.artifactClass}] from source '${artifact.source}' — ADES diagnostic leak detected`,
      );
      continue;
    }
    approvedArtifacts.push(artifact);
    auditLog.push(`APPROVED [${artifact.artifactClass}] from source '${artifact.source}' (route=${routeFamily})`);
  }

  const overwritePrevented = rejectedArtifacts.length > 0;
  const selectedArtifact = approvedArtifacts.length > 0 ? approvedArtifacts[0] : null;
  if (overwritePrevented && approvedArtifacts.length === 0) {
    auditLog.push(
      "final_output_overwrite_prevented: all candidates rejected — no deliverable artifact available for route family",
    );
  }

  return {
    approved: approvedArtifacts.length > 0,
    selectedArtifact,
    rejectedArtifacts,
    overwritePrevented,
    overwritePreventedCount: rejectedArtifacts.length,
    auditLog,
  };
}

export function runArtifactDeliveryGate(candidates: TaggedArtifact[]): DeliveryGateArtifactResult {
  const rejectedArtifacts: Array<{ artifact: TaggedArtifact; reason: string }> = [];
  const approvedArtifacts: TaggedArtifact[] = [];
  const auditLog: string[] = [];

  for (const artifact of candidates) {
    if (!isDeliverableArtifact(artifact)) {
      rejectedArtifacts.push({
        artifact,
        reason: `Artifact class '${artifact.artifactClass}' is non-deliverable by class — blocked before text-pattern checks`,
      });
      auditLog.push(`BLOCKED [${artifact.artifactClass}] from source '${artifact.source}' — non-deliverable class`);
    } else {
      const leakCheck = checkAdesDiagnosticLeak(artifact.content);
      if (leakCheck.hasLeak) {
        rejectedArtifacts.push({
          artifact,
          reason: `Artifact contains ADES diagnostic text leak: ${leakCheck.leakedPatterns.join(", ")}`,
        });
        auditLog.push(`BLOCKED [${artifact.artifactClass}] from source '${artifact.source}' — ADES diagnostic leak detected`);
      } else {
        approvedArtifacts.push(artifact);
        auditLog.push(`APPROVED [${artifact.artifactClass}] from source '${artifact.source}'`);
      }
    }
  }

  const overwritePrevented = rejectedArtifacts.length > 0;
  const selectedArtifact = approvedArtifacts.length > 0 ? approvedArtifacts[0] : null;

  if (overwritePrevented && approvedArtifacts.length === 0) {
    auditLog.push("final_output_overwrite_prevented: all candidates rejected — no deliverable artifact available");
  }

  return {
    approved: approvedArtifacts.length > 0,
    selectedArtifact,
    rejectedArtifacts,
    overwritePrevented,
    overwritePreventedCount: rejectedArtifacts.length,
    auditLog,
  };
}

export interface AdesDiagnosticLeakResult {
  hasLeak: boolean;
  leakedPatterns: string[];
}

export function checkAdesDiagnosticLeak(text: string): AdesDiagnosticLeakResult {
  const leakedPatterns: string[] = [];

  for (const pattern of ADES_DIAGNOSTIC_LEAK_PATTERNS) {
    // Create a fresh instance to avoid shared lastIndex state across concurrent calls
    const testRegex = new RegExp(pattern.source, pattern.flags.replace("g", ""));
    if (testRegex.test(text)) {
      leakedPatterns.push(pattern.source);
    }
  }

  return {
    hasLeak: leakedPatterns.length > 0,
    leakedPatterns,
  };
}

export interface DecisionSpaceContradiction {
  type:
    | "overlap_available_prohibited"
    | "empty_available_set"
    | "malformed_object"
    | "mutually_exclusive_committed"
    | "closed_choice_all_prohibited";
  description: string;
  severity: "blocking" | "repairable";
}

export interface ContradictionScanResult {
  hasContradiction: boolean;
  contradictions: DecisionSpaceContradiction[];
  containmentState: AdesContainmentState;
}

export function scanDecisionSpaceContradictions(decisionSpace: {
  availableOptions?: string[];
  explicitlyProhibitedMoves?: string[];
  implicitlyProhibitedMoves?: string[];
  normalizedAvailableActions?: string[];
  normalizedExplicitlyProhibitedActions?: string[];
  normalizedImplicitlyProhibitedActions?: string[];
  decisionScopeType?: string;
} | null | undefined): ContradictionScanResult {
  if (!decisionSpace || typeof decisionSpace !== "object") {
    return {
      hasContradiction: true,
      contradictions: [{ type: "malformed_object", description: "Decision space is null or malformed", severity: "repairable" }],
      containmentState: "ades_contradiction_repairable",
    };
  }

  const contradictions: DecisionSpaceContradiction[] = [];
  const available = decisionSpace.normalizedAvailableActions || [];
  const prohibited = [
    ...(decisionSpace.normalizedExplicitlyProhibitedActions || []),
    ...(decisionSpace.normalizedImplicitlyProhibitedActions || []),
  ];

  if (available.length === 0) {
    contradictions.push({
      type: "empty_available_set",
      description: "Available actions set is empty — no valid options to enforce",
      severity: "repairable",
    });
  }

  const overlap = available.filter(a => prohibited.includes(a));
  if (overlap.length > 0) {
    contradictions.push({
      type: "overlap_available_prohibited",
      description: `Actions appear in both available and prohibited sets: ${overlap.join(", ")}`,
      severity: "repairable",
    });
  }

  if (
    decisionSpace.decisionScopeType === "closed_forced_choice" &&
    available.length > 0 &&
    available.every(a => prohibited.includes(a))
  ) {
    contradictions.push({
      type: "closed_choice_all_prohibited",
      description: "Closed forced-choice but all available actions are also prohibited — contradiction is blocking",
      severity: "blocking",
    });
  }

  const hasBlockingContradiction = contradictions.some(c => c.severity === "blocking");
  const hasRepairableContradiction = contradictions.some(c => c.severity === "repairable");

  // Task #2157 (P8 / Step 8) — Permanent structured telemetry for blocking contradictions.
  // Converted from diagnostic-first to a permanent structured audit event so that
  // production logs can confirm whether closed_choice_all_prohibited fires on PAR sessions
  // before a behavioral severity-downgrade patch is applied. The behavioral patch is
  // explicitly deferred pending production observation (see completion report).
  if (hasBlockingContradiction) {
    console.warn(JSON.stringify({
      event: "ades_blocking_contradiction_fired",
      decisionScopeType: decisionSpace.decisionScopeType,
      contradictionTypes: contradictions.map(c => c.type),
    }));
  }

  let containmentState: AdesContainmentState;
  if (!contradictions.length) {
    containmentState = "ades_ok";
  } else if (hasBlockingContradiction) {
    containmentState = "ades_contradiction_unresolved";
  } else if (hasRepairableContradiction) {
    containmentState = "ades_contradiction_repairable";
  } else {
    containmentState = "ades_warning_recoverable";
  }

  return {
    hasContradiction: contradictions.length > 0,
    contradictions,
    containmentState,
  };
}

export interface DecisionSpaceRepairResult {
  repaired: boolean;
  repairedDecisionSpace: {
    availableOptions: string[];
    explicitlyProhibitedMoves: string[];
    implicitlyProhibitedMoves: string[];
    normalizedAvailableActions: string[];
    normalizedExplicitlyProhibitedActions: string[];
    normalizedImplicitlyProhibitedActions: string[];
    decisionScopeType: string;
  } | null;
  repairLog: string[];
  containmentState: AdesContainmentState;
}

export function repairDecisionSpace(
  originalSpace: {
    availableOptions?: string[];
    explicitlyProhibitedMoves?: string[];
    implicitlyProhibitedMoves?: string[];
    normalizedAvailableActions?: string[];
    normalizedExplicitlyProhibitedActions?: string[];
    normalizedImplicitlyProhibitedActions?: string[];
    decisionScopeType?: string;
    scopeDescription?: string;
  } | null | undefined,
  _promptText: string,
): DecisionSpaceRepairResult {
  const repairLog: string[] = [];

  if (!originalSpace) {
    repairLog.push("decision_space_repair_attempted: originalSpace is null — cannot repair");
    return {
      repaired: false,
      repairedDecisionSpace: null,
      repairLog,
      containmentState: "ades_contradiction_unresolved",
    };
  }

  const available = [...(originalSpace.normalizedAvailableActions || [])];
  const explicitProhibited = [...(originalSpace.normalizedExplicitlyProhibitedActions || [])];
  const implicitProhibited = [...(originalSpace.normalizedImplicitlyProhibitedActions || [])];

  const dedupedAvailable = [...new Set(available)];
  const overlap = dedupedAvailable.filter(a => explicitProhibited.includes(a));

  const repairedAvailable = dedupedAvailable.filter(a => !explicitProhibited.includes(a));

  if (overlap.length > 0) {
    repairLog.push(`decision_space_repair_attempted: removed ${overlap.length} overlapping actions from available set`);
    repairLog.push(`Removed overlapping actions: ${overlap.join(", ")}`);
  }

  const repairedImplicitProhibited = implicitProhibited.filter(a => !repairedAvailable.includes(a));

  if (repairedAvailable.length === 0) {
    repairLog.push("decision_space_repair_attempted: repair failed — no available actions remain after deduplication");
    return {
      repaired: false,
      repairedDecisionSpace: null,
      repairLog,
      containmentState: "ades_contradiction_unresolved",
    };
  }

  const repairedSpace = {
    availableOptions: originalSpace.availableOptions || repairedAvailable.map(a => String(a)),
    explicitlyProhibitedMoves: originalSpace.explicitlyProhibitedMoves || explicitProhibited.map(a => String(a)),
    implicitlyProhibitedMoves: originalSpace.implicitlyProhibitedMoves || implicitProhibited.map(a => String(a)),
    normalizedAvailableActions: repairedAvailable,
    normalizedExplicitlyProhibitedActions: explicitProhibited,
    normalizedImplicitlyProhibitedActions: repairedImplicitProhibited,
    decisionScopeType: originalSpace.decisionScopeType || "open_choice",
  };

  repairLog.push(`decision_space_repair_attempted: success — ${repairedAvailable.length} available actions after repair`);

  return {
    repaired: true,
    repairedDecisionSpace: repairedSpace,
    repairLog,
    containmentState: "ades_ok",
  };
}

export interface FallbackNonAdesEligibilityResult {
  eligible: boolean;
  reasons: string[];
}

export function checkFallbackNonAdesEligibility(params: {
  userQuestion: string;
  requiresCoherentDecisionEnvelope: boolean;
  hasProhibitedMoves: boolean;
  hasMutuallyExclusiveCommittedDecisions: boolean;
  canFrameConditionally: boolean;
  missingClarityCanBeUncertainty: boolean;
}): FallbackNonAdesEligibilityResult {
  const reasons: string[] = [];

  if (params.requiresCoherentDecisionEnvelope) {
    reasons.push("Question requires coherent enforced decision envelope — fallback non-ADES not permitted");
  }
  if (params.hasProhibitedMoves) {
    reasons.push("Prohibited or mutually exclusive committed decisions must be enforced — fallback not safe");
  }
  if (params.hasMutuallyExclusiveCommittedDecisions) {
    reasons.push("Mutually exclusive committed decisions present — fallback not safe");
  }
  if (!params.canFrameConditionally) {
    reasons.push("Answer cannot be framed conditionally — fallback not safe");
  }
  if (!params.missingClarityCanBeUncertainty) {
    reasons.push("Missing decision-space clarity cannot be safely represented as uncertainty — fallback not safe");
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}

export const PLAIN_LANGUAGE_WITHHOLD_MESSAGE = `This question involves considerations that cannot be fully resolved with the available information. Providing a confident answer here would require certainty that is not currently achievable. To give you something useful, I would need clearer information about the specific constraints and context. Please clarify the key constraints or decision boundaries and try again.`;

// WITHHOLD_REASON values constrained to fixed enum — no free-text user data may appear in logs.
// This prevents any user input content from leaking through the withhold internal reason path.
export const WITHHOLD_REASON_ENUM = [
  "delivery_gate_rejection",
  "ades_blocking_state",
  "contamination_detected",
  "certification_forbidden",
  "output_class_gate",
  "ethics_contract_failure",
  "quality_gate_failure",
  "missing_required_phases",
  // Task #1218: the truth-integrity gate (canonical body-selection
  // authority in `shared/truth-integrity.ts`) refused to publish any
  // candidate. Surfaced from the finalization-gate's healing pass when
  // it consolidated through the unified gate via
  // `selectPublishableBodyViaTruthIntegrityGate` and the gate returned
  // `metadata.withheld === true`.
  "truth_integrity_gate_withhold",
] as const;
export type WithholdReason = typeof WITHHOLD_REASON_ENUM[number];

// buildWithholdArtifact: always emits strictly plain-language content.
// The internalReason is constrained to a fixed enum — no free-text or user data may be passed.
// This prevents sensitive user input from appearing in logs through the withhold path.
export function buildWithholdArtifact(internalReason?: WithholdReason): TaggedArtifact {
  if (internalReason) {
    // Log fixed enum value only — never appended to user-facing content, no user data
    console.log(`[ADES-WITHHOLD] Withhold reason (internal): ${internalReason}`);
  }
  return tagArtifact(PLAIN_LANGUAGE_WITHHOLD_MESSAGE, "withhold_message", "ades_withhold_path");
}

// ═══════════════════════════════════════════════════════════════════════════
// Task #1218 — Unified body-selection wrapper
//
// `selectPublishableBodyViaTruthIntegrityGate` is the single entrypoint
// the finalization-gate's healing pass uses to pick the published body
// from its candidate pair (`publicDecisionOutput`, `synthesizedOutput`).
//
// Body selection AT THIS BOUNDARY is delegated to `truthIntegrityGate`
// (`shared/truth-integrity.ts`) — the canonical, deterministic
// arbitration layer (Tasks #1149 / #1153 / #1168 / #1215). This closed
// the dual-authority hole flagged in Task #1218 for THIS specific pair of
// candidates: prior to this consolidation the finalization-gate ran its own
// `runArtifactDeliveryGate` + `selectFinalAnswerBySourceHierarchy`
// ladder that picked "first approved wins" between candidates,
// independently of the truth-integrity gate's claim-overlap
// arbitration.
//
// Task #2304 correction: `truthIntegrityGate` is NOT the sole authority for
// the candidate bodies it receives here — both inputs may already have been
// discarded/nulled/replaced upstream before reaching this wrapper (e.g.
// `finalization-gate.ts`'s CANNED-NULL nulling of `synthesizedOutput`, its
// audit-log rescue filters, and `final-answer-synthesizer.ts`'s repair-loop
// discards). Those upstream sites now route their discard decisions through
// `authorizeAnswerDiscard` (`shared/truth-integrity.ts`) — the same typed
// `WithholdReasonCode` contract this gate's own withhold path uses — so "who
// is allowed to discard a candidate answer body" is answerable from one
// contract across all of them, even though this wrapper is not literally the
// only code that ever discards a body before publication.
//
// Class deliverability + ADES diagnostic-leak detection remain
// orthogonal safety filters that run AFTER the gate has chosen a body.
// They are defense-in-depth: a non-deliverable artifact class or a
// stray ADES diagnostic phrase must never publish even when the gate
// approved. When that defense fires, the wrapper returns the canonical
// withhold artifact so the caller still has a deliverable artifact to
// commit.
//
// Slot mapping (mirrors `resolve-terminal-outcome.ts` so the
// finalization-gate and the resolver feed the gate the same shapes):
//   - `synthesizedOutput`     → gate `synth` slot
//   - `publicDecisionOutput`  → gate `advisoryRecovery` slot
//
// Source-label mapping for the chosen artifact:
//   - gate.chosenSource === "synth"    → `fallbackSource`
//   - gate.chosenSource === "recovery" → `primarySource`
//   - gate.chosenSource === "none"     → withhold (canonical envelope)
// ═══════════════════════════════════════════════════════════════════════════

export interface PublishableBodySelectionInput {
  /** Validated public decision output (highest-priority candidate). May be null/empty. */
  publicDecisionOutput: string | null;
  /** Canonical synthesizer body (fallback candidate). May be null/empty. */
  synthesizedOutput: string | null;
  /** Artifact class for the gate-chosen body. The wrapper does NOT
   *  re-classify; the caller's class signal (e.g. `user_partial_answer`
   *  for degraded-delivery routes) is preserved on the returned artifact. */
  candidateClass: ArtifactClass;
  /** Source label used when the gate picks the `recovery` slot
   *  (publicDecisionOutput) — typically `"validated_public_decision_output"`. */
  primarySource: ArtifactSource;
  /** Source label used when the gate picks the `synth` slot
   *  (synthesizedOutput) — typically `"canonical_synthesized_output"`. */
  fallbackSource: ArtifactSource;
  /** Optional route family. Forwarded to the post-gate class+leak
   *  filter so `user_partial_answer` is admitted only under the family
   *  policies that allow it. */
  routeFamily?: RouteFamilyId | null;
  /** Validator options forwarded into `truthIntegrityGate`. The
   *  finalization-gate caller passes the same banned-language /
   *  naked-estimate predicates as the resolver so the two call sites
   *  produce byte-identical bodies for byte-identical inputs (the
   *  property pinned by the Task #1218 contract test). */
  validatorOptions?: SubstantiveSafeBodyOptions;
}

export interface PublishableBodySelectionResult {
  /** The artifact to commit as the canonical deliverable. Never null:
   *  the wrapper either returns the gate-chosen body, the canonical
   *  withhold artifact, or — when class/leak filtering rejects the
   *  gate body — the canonical withhold artifact. */
  selectedArtifact: TaggedArtifact;
  /** True ⇔ the wrapper returned the canonical withhold envelope
   *  (either because the gate withheld OR because the post-gate
   *  class/leak filter rejected the gate body). */
  withheld: boolean;
  /** Short, fixed-vocabulary reason when `withheld === true`. `null`
   *  on the success path. */
  rejectionReason: string | null;
  /** Verbatim metadata returned by `truthIntegrityGate`. Preserved so
   *  callers can mirror the canonical observability surface
   *  (`[TRUTH-INTEGRITY]` line, `truthIntegrityMetadata` column). */
  gateMetadata: TruthIntegrityMetadata;
  /** The body the gate produced, before any wrapper-level wrapping.
   *  Equal to `selectedArtifact.content` on the success path; equal
   *  to `truthIntegrityGate(input).body` (i.e. the canonical withhold
   *  envelope) when the gate withheld. The post-gate class/leak
   *  filter NEVER rewrites the body — it can only reject it and
   *  substitute the canonical withhold envelope. */
  gateBody: string;
  /** Per-step audit trail (gate verdict, class/leak verdict). */
  auditLog: string[];
}

function mapGateChosenSourceToArtifactSource(
  chosen: CandidateType,
  primarySource: ArtifactSource,
  fallbackSource: ArtifactSource,
): ArtifactSource {
  // Mirror of the finalization-gate's slot/label mapping. See block
  // header above for the slot mapping rationale.
  switch (chosen) {
    case "synth":
      return fallbackSource;
    case "recovery":
      return primarySource;
    case "none":
      return "ades_withhold_path";
  }
}

export function selectPublishableBodyViaTruthIntegrityGate(
  input: PublishableBodySelectionInput,
): PublishableBodySelectionResult {
  const auditLog: string[] = [];

  // Stage 1 — canonical body selection. The gate is the SOLE
  // authority for which candidate body wins. This is the consolidation
  // point that closes Task #1218's dual-authority gap.
  const gate = truthIntegrityGate({
    synth: input.synthesizedOutput,
    advisoryRecovery: input.publicDecisionOutput,
    validatorOptions: input.validatorOptions,
  });
  auditLog.push(
    `truth_integrity_gate: chosenSource=${gate.metadata.chosenSource} ` +
    `withheld=${gate.metadata.withheld} bodyLen=${gate.body.length} ` +
    `coherenceScore=${gate.metadata.coherenceScore.toFixed(2)} ` +
    `repairDriftRejected=${gate.metadata.repairDriftRejected}`,
  );

  // Path A — gate withheld. The gate's `body` is ALREADY the canonical
  // truth-integrity withhold envelope (built by
  // `buildTruthIntegrityWithholdBody` → `buildWithheldFinalAnswer`).
  // We MUST publish that body verbatim so the persisted publication
  // body is byte-identical to what `truthIntegrityGate` produced — the
  // very property the Task #1218 contract test pins. Calling the
  // legacy `buildWithholdArtifact(...)` here would substitute the ADES
  // `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` envelope (a different shape) and
  // silently break parity at the publication boundary.
  if (gate.metadata.withheld) {
    const withheldArtifact = tagArtifact(
      gate.body,
      "withhold_message",
      "ades_withhold_path",
    );
    auditLog.push(
      `truth_integrity_gate_withhold: publishing gate's canonical withhold body (len=${gate.body.length})`,
    );
    return {
      selectedArtifact: withheldArtifact,
      withheld: true,
      rejectionReason: gate.metadata.repairDriftRejected
        ? "truth_integrity_repair_drift"
        : "truth_integrity_gate_withhold",
      gateMetadata: gate.metadata,
      gateBody: gate.body,
      auditLog,
    };
  }

  // Path B — gate produced a body. Tag with the caller-supplied class
  // and gate-derived source label, then run the orthogonal class/leak
  // filter as defense-in-depth.
  const sourceLabel = mapGateChosenSourceToArtifactSource(
    gate.metadata.chosenSource,
    input.primarySource,
    input.fallbackSource,
  );
  const tagged = tagArtifact(gate.body, input.candidateClass, sourceLabel);

  const classLeakResult = input.routeFamily
    ? runRouteFamilyAwareDeliveryGate([tagged], input.routeFamily)
    : runArtifactDeliveryGate([tagged]);
  for (const line of classLeakResult.auditLog) auditLog.push(line);

  if (!classLeakResult.approved || !classLeakResult.selectedArtifact) {
    const rejection =
      classLeakResult.rejectedArtifacts[0]?.reason ?? "class_or_leak_rejection";
    const withheldArtifact = buildWithholdArtifact("delivery_gate_rejection");
    auditLog.push(
      `class_or_leak_rejection: gate body rejected by post-gate filter — substituting canonical withhold artifact (reason=${rejection})`,
    );
    return {
      selectedArtifact: withheldArtifact,
      withheld: true,
      rejectionReason: rejection,
      gateMetadata: gate.metadata,
      gateBody: gate.body,
      auditLog,
    };
  }

  return {
    selectedArtifact: classLeakResult.selectedArtifact,
    withheld: false,
    rejectionReason: null,
    gateMetadata: gate.metadata,
    gateBody: gate.body,
    auditLog,
  };
}

// Task #1218: `selectFinalAnswerBySourceHierarchy` (the legacy
// validated → fallback → withheld ladder) has been removed. It was a
// parallel publication path that could disagree with the truth-
// integrity gate's claim-overlap arbitration. Body selection now goes
// through `selectPublishableBodyViaTruthIntegrityGate` (above) which
// delegates to `truthIntegrityGate`. The wrapper is the single entry
// point the finalization-gate's healing pass uses.
