/**
 * Task #765 — Phase dependency map and parallel-grouping helper.
 * Task #1416 — Expanded parallel groups: psych sub-tree annotation for 3-member groups.
 *
 * Documents what each runtime phase reads from / writes to DecisionState and
 * the cognitive products produced before phase_1 (problemModel, hypotheses,
 * adversarial, uncertaintyMap, evidenceGrounding, consequenceSimulation,
 * knowledgeConfidence). Provides a deterministic helper to compute groups
 * of phaseIds that can be executed concurrently without violating any
 * declared read-after-write dependency.
 *
 * NOTE: The dependency map is intentionally conservative. When a phase is
 * not listed, callers must treat it as fully dependent on every prior phase
 * (i.e. it falls into a singleton group). Parallelization is opt-in via the
 * RUNTIME_PARALLEL_PHASES env flag and is never used for REQUIRED phases
 * with overlapping governing-field writes.
 *
 * Reads/writes vocabulary:
 *   - "decision.governing"  → finalDecision | primaryRisk | dominantConstraint
 *                             | stability.reversalThreshold | execution.commitmentVerdict
 *                             | monitoring.requiredAction
 *   - "decision.constraints" → activeConstraints, resolvedConstraints,
 *                              constraintSelection
 *   - "decision.assumptions"  → assumptionStatus.assumptions
 *   - "decision.stability"    → stability.* (non-governing)
 *   - "decision.pressure"     → pressure.*
 *   - "decision.execution"    → execution.* (non-governing)
 *   - "decision.monitoring"   → monitoring.* (non-governing)
 *   - "cognitive.problemModel" / "cognitive.hypotheses" / "cognitive.adversarial"
 *   - "cognitive.uncertaintyMap" / "cognitive.knowledgeConfidence"
 *   - "cognitive.evidenceGrounding" / "cognitive.consequenceSimulation"
 *   - "user.input"            → free-form user prompt (always available)
 *
 * Psych sub-tree vocabulary (Task #1416):
 *   Each psych phase writes to a completely isolated sub-tree node.  Phases
 *   that share no read-after-write or write-write dependency on these nodes
 *   are eligible for commutativeWith annotation.
 *   - "psych.intake"       → psych_1 literal observations (track_catalogue)
 *   - "psych.symbolic"     → psych_2 symbolic parsing layer
 *   - "psych.emotional"    → psych_3 emotional tone codes + shape
 *   - "psych.trauma"       → psych_4 trauma signal reconstruction
 *   - "psych.identity"     → psych_5 identity tiers + identity map
 *   - "psych.resonance"    → psych_6 archetypes + resistance map + symbolic core
 *   - "psych.readiness"    → psych_7 readiness factors + resistance vectors + trauma loop
 *   - "psych.sequence"     → psych_8 trauma sequence + stabilization strategy
 *   - "psych.relationship" → psych_9 ideal partner structure + attachment indicators
 *   - "psych.healing"      → psych_10 final portrait + healing pathways
 */

export type DependencyNode =
  | "user.input"
  | "decision.governing"
  | "decision.constraints"
  | "decision.assumptions"
  | "decision.stability"
  | "decision.pressure"
  | "decision.execution"
  | "decision.monitoring"
  | "cognitive.problemModel"
  | "cognitive.hypotheses"
  | "cognitive.adversarial"
  | "cognitive.uncertaintyMap"
  | "cognitive.knowledgeConfidence"
  | "cognitive.evidenceGrounding"
  | "cognitive.consequenceSimulation"
  // Psych sub-tree nodes (Task #1416) — each psych phase writes to its own
  // fully isolated node, enabling conflict-free parallel dispatch.
  | "psych.intake"
  | "psych.symbolic"
  | "psych.emotional"
  | "psych.trauma"
  | "psych.identity"
  | "psych.resonance"
  | "psych.readiness"
  | "psych.sequence"
  | "psych.relationship"
  | "psych.healing";

export interface PhaseDependency {
  /** What this phase reads. If a prior phase writes to one of these, we cannot run them in parallel. */
  reads: DependencyNode[];
  /** What this phase writes. If two phases would write to the same node, they cannot run in parallel. */
  writes: DependencyNode[];
  /**
   * When true, this phase's LLM output is guaranteed not to trigger route
   * adaptation (via governorAdaptRoute) that removes OTHER phases which could
   * appear in the same parallel group.  This is a NECESSARY pre-condition for
   * a phase to be co-located in a multi-phase parallel group.
   *
   * `computeParallelGroups` enforces: BOTH phases must have
   * `adaptationSafe: true` before they can share a group under the general
   * clearance path.  This preserves serial-equivalence of route-adaptation
   * outcomes — running phases A and B concurrently produces the same live
   * route as running them sequentially in either order, because neither
   * phase's output removes the other from the route.
   *
   * DEFAULT: undefined (treated as false) — phases are singletons by default.
   * Only annotate after static analysis confirms the route-adaptation logic
   * ignores this phase's output when deciding whether to skip other phases
   * that could appear in the same parallel group.
   */
  adaptationSafe?: boolean;
  /**
   * Explicit commutative-write annotation (Task #1408).
   *
   * Lists the phase IDs that this phase has been statically verified safe to
   * execute concurrently with.  Two phases A and B form an eligible parallel
   * pair when ALL three of the following hold:
   *   1. A.commutativeWith includes B  (A declares B safe)
   *   2. B.commutativeWith includes A  (B declares A safe)
   *   3. phasesConflict(A, B) === false  (no read-after-write or write-write overlap)
   *
   * This provides an EXPLICIT, auditable record of the commutative-write
   * relationship and acts as an independent grouping path in
   * `computeParallelGroups`, separate from the general `adaptationSafe`
   * clearance flag.  A phase need not have `adaptationSafe: true` to use
   * this mechanism, but in practice both should be set together after the
   * same static audit.
   *
   * Methodology: derived by:
   *   (a) Confirming non-overlapping write sets via PHASE_DEPENDENCY_MAP.
   *   (b) Auditing evaluateRouteAdaptation() in route-detection.ts to confirm
   *       neither phase has a removal rule targeting the other.
   *   (c) Verifying the pair appears consecutively in at least one live route.
   *
   * DEFAULT: undefined — no explicit commutative pairs declared.
   */
  commutativeWith?: string[];
  /** Notes / source. */
  notes?: string;
}

/**
 * A small, serializable proof captured immediately before optional overlap.
 * It deliberately contains identifiers and state only: prompts, model output,
 * and provider responses never belong in scheduler telemetry.
 */
export interface DependencyReadyTicket {
  phaseId: string;
  capturedGeneration: number;
  ready: boolean;
  reason: "ready" | "unknown_phase" | "mutable_cognitive_read" | "group_conflict" | "unmet_prerequisite" | "missing_artifact" | "generation_mismatch" | "nonterminal_artifact";
  reads: readonly DependencyNode[];
}

/**
 * Content-free durable form of a scheduler readiness decision.  This is kept
 * here (rather than in the controller) so its sanitisation and revalidation
 * rules are shared by every optional-overlap caller.
 */
export interface PersistedDependencyReadyTicket {
  ticketId: string;
  generation: number;
  attempt: number;
  phaseId: string;
  groupPhaseIds: readonly string[];
  reads: readonly DependencyNode[];
  prerequisites: readonly string[];
  artifacts: Readonly<Record<string, DependencyArtifactReceipt>>;
  ready: boolean;
  decision: "allow_overlap" | "serial";
  rejectionReason: DependencyReadyTicket["reason"] | "persistence_failed" | "revalidation_failed";
}

/** Reject fields outside the deliberately small, content-free receipt shape. */
export function createPersistedDependencyReadyTickets(args: {
  ticketPrefix: string;
  generation: number;
  attempt: number;
  tickets: readonly DependencyReadyTicket[];
  groupPhaseIds: readonly string[];
  prerequisitePhaseIds?: ReadonlyMap<string, readonly string[]>;
  artifactReceipts: Partial<Record<DependencyNode, DependencyArtifactReceipt>>;
}): PersistedDependencyReadyTicket[] {
  return args.tickets.map((ticket) => {
    const artifacts: Record<string, DependencyArtifactReceipt> = {};
    for (const read of ticket.reads) {
      if (read === "user.input") continue;
      const receipt = args.artifactReceipts[read];
      if (receipt) artifacts[read] = {
        generation: receipt.generation,
        status: receipt.status,
        immutable: receipt.immutable,
      };
    }
    return {
      ticketId: `${args.ticketPrefix}:${ticket.phaseId}`,
      generation: args.generation,
      attempt: args.attempt,
      phaseId: ticket.phaseId,
      groupPhaseIds: [...args.groupPhaseIds],
      reads: [...ticket.reads],
      prerequisites: [...(args.prerequisitePhaseIds?.get(ticket.phaseId) ?? [])],
      artifacts,
      ready: ticket.ready,
      decision: ticket.ready ? "allow_overlap" : "serial",
      rejectionReason: ticket.ready ? "ready" : ticket.reason,
    };
  });
}

/**
 * Verify the complete, content-free launch proof after guards have run.  A
 * partial comparison is unsafe: changing group membership, a read, a
 * prerequisite, or even one artifact's generation could turn a previously
 * valid optional overlap into an unproven one.
 */
export function matchesPersistedDependencyReadyTicket(
  candidate: unknown,
  expected: PersistedDependencyReadyTicket,
): boolean {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return false;
  const actual = candidate as Record<string, unknown>;
  const exactStringArray = (value: unknown, wanted: readonly string[]) =>
    Array.isArray(value) && value.length === wanted.length &&
    value.every((entry, index) => entry === wanted[index]);
  if (
    actual.ticketId !== expected.ticketId ||
    actual.generation !== expected.generation ||
    actual.attempt !== expected.attempt ||
    actual.phaseId !== expected.phaseId ||
    actual.ready !== expected.ready ||
    actual.decision !== expected.decision ||
    actual.rejectionReason !== expected.rejectionReason ||
    !exactStringArray(actual.groupPhaseIds, expected.groupPhaseIds) ||
    !exactStringArray(actual.reads, expected.reads) ||
    !exactStringArray(actual.prerequisites, expected.prerequisites) ||
    !actual.artifacts || typeof actual.artifacts !== "object" || Array.isArray(actual.artifacts)
  ) return false;
  const artifacts = actual.artifacts as Record<string, unknown>;
  const expectedKeys = Object.keys(expected.artifacts).sort();
  if (!exactStringArray(Object.keys(artifacts).sort(), expectedKeys)) return false;
  return expectedKeys.every((key) => {
    const receipt = artifacts[key];
    const wanted = expected.artifacts[key];
    return !!receipt && typeof receipt === "object" && !Array.isArray(receipt) &&
      (receipt as Record<string, unknown>).generation === wanted.generation &&
      (receipt as Record<string, unknown>).status === wanted.status &&
      (receipt as Record<string, unknown>).immutable === wanted.immutable;
  });
}

export type DependencyArtifactState = "immutable" | "mutable" | "unfinished" | "unknown";
export type DependencyArtifactTerminalStatus = "committed" | "failed" | "timed_out" | "bypassed" | "ambiguous" | "missing";

/**
 * Durable, generation-fenced input proof.  This is intentionally a metadata
 * receipt, never the artifact value: scheduler telemetry must not carry prompts
 * or model output.  `committed` is the only state which can authorize overlap.
 */
export interface DependencyArtifactReceipt {
  generation: number;
  status: DependencyArtifactTerminalStatus;
  immutable: boolean;
}

/**
 * Creates conservative readiness tickets for an already-audited group.  The
 * scheduler has already serially crossed the decision-state boundary; this
 * function additionally refuses overlap whenever a cognitive input is not an
 * immutable, committed artifact.  Unknown phases never receive a ticket.
 */
export function createDependencyReadyTickets(args: {
  phaseIds: readonly string[];
  capturedGeneration: number;
  cognitiveArtifactStates: Partial<Record<DependencyNode, DependencyArtifactState>>;
  prerequisitePhaseIds?: ReadonlyMap<string, readonly string[]>;
  /** Preferred authoritative proof.  The old state map remains for old callers. */
  artifactReceipts?: Partial<Record<DependencyNode, DependencyArtifactReceipt>>;
  /** Terminal receipts for prerequisites outside this candidate group. */
  prerequisiteReceipts?: ReadonlyMap<string, DependencyArtifactReceipt>;
}): DependencyReadyTicket[] {
  const group = new Set(args.phaseIds);
  return args.phaseIds.map((phaseId) => {
    const dependency = PHASE_DEPENDENCY_MAP[phaseId];
    if (!dependency) {
      return { phaseId, capturedGeneration: args.capturedGeneration, ready: false, reason: "unknown_phase", reads: [] };
    }
    const prerequisites = args.prerequisitePhaseIds?.get(phaseId) ?? [];
    if (prerequisites.some((id) => group.has(id))) {
      return { phaseId, capturedGeneration: args.capturedGeneration, ready: false, reason: "unmet_prerequisite", reads: dependency.reads };
    }
    // A declared prerequisite is not satisfied merely because it is absent from
    // this group.  It needs a terminal immutable receipt from *this* execution
    // generation; stale success, timeout/failure, and ambiguity all fail closed.
    for (const prerequisite of prerequisites) {
      const receipt = args.prerequisiteReceipts?.get(prerequisite);
      if (!receipt || receipt.status !== "committed" || !receipt.immutable) {
        return { phaseId, capturedGeneration: args.capturedGeneration, ready: false, reason: "unmet_prerequisite", reads: dependency.reads };
      }
      if (receipt.generation !== args.capturedGeneration) {
        return { phaseId, capturedGeneration: args.capturedGeneration, ready: false, reason: "generation_mismatch", reads: dependency.reads };
      }
    }
    if (args.phaseIds.some((other) => other !== phaseId && phasesConflict(phaseId, other))) {
      return { phaseId, capturedGeneration: args.capturedGeneration, ready: false, reason: "group_conflict", reads: dependency.reads };
    }
    for (const read of dependency.reads) {
      // user.input is the sealed run input, not a generated artifact.
      if (read === "user.input") continue;
      const receipt = args.artifactReceipts?.[read];
      if (receipt) {
        if (receipt.generation !== args.capturedGeneration) {
          return { phaseId, capturedGeneration: args.capturedGeneration, ready: false, reason: "generation_mismatch", reads: dependency.reads };
        }
        if (receipt.status !== "committed" || !receipt.immutable) {
          return {
            phaseId, capturedGeneration: args.capturedGeneration, ready: false,
            reason: receipt.status === "missing" ? "missing_artifact" : "nonterminal_artifact", reads: dependency.reads,
          };
        }
        continue;
      }
      // Compatibility path is deliberately limited to cognitive reads.  It
      // cannot prove a generation and is therefore never used when receipts
      // were supplied by the real dispatcher.
      if (read.startsWith("cognitive.") && args.cognitiveArtifactStates[read] !== "immutable") {
        return { phaseId, capturedGeneration: args.capturedGeneration, ready: false, reason: "mutable_cognitive_read", reads: dependency.reads };
      }
      if (args.artifactReceipts) {
        return { phaseId, capturedGeneration: args.capturedGeneration, ready: false, reason: "missing_artifact", reads: dependency.reads };
      }
    }
    return {
      phaseId,
      capturedGeneration: args.capturedGeneration,
      ready: true,
      reason: "ready",
      reads: dependency.reads,
    };
  });
}

/**
 * Hand-curated dependency map for the core decision phases (1–16) plus
 * explicit singleton declarations for packaging phases (17–24), psych phases,
 * and ethics phases.
 *
 * Packaging phases (17–24), psych phases, and ethics phases are declared as
 * explicit conservative singletons rather than relying on the unknown-phase
 * fallback in getPhaseDependency(). This makes the map exhaustive over all
 * active route phases and removes dependency on the conservative fallback for
 * production routes.
 *
 * Methodology: derived by static analysis of executors/phase-executor.ts +
 * decision-state.ts mergeStateDelta. Verified against the phase-controller
 * advanceSessionInner state-write sites.
 */
export const PHASE_DEPENDENCY_MAP: Record<string, PhaseDependency> = {
  // Cognitive Modeling — runs upstream of phase_1 in advanceSessionInner.
  // Listed here for completeness of the dependency graph; not executed via
  // the phase loop.
  "_cognitive.problemModel": {
    reads: ["user.input"],
    writes: ["cognitive.problemModel"],
  },
  "_cognitive.hypotheses": {
    reads: ["user.input", "cognitive.problemModel"],
    writes: ["cognitive.hypotheses"],
  },
  "_cognitive.adversarial": {
    reads: ["user.input", "cognitive.problemModel", "cognitive.hypotheses"],
    writes: ["cognitive.adversarial", "cognitive.hypotheses"], // may rewrite selectedLeading
  },
  "_cognitive.uncertaintyMap": {
    reads: ["cognitive.problemModel", "cognitive.hypotheses", "cognitive.adversarial"],
    writes: ["cognitive.uncertaintyMap"],
  },
  "_cognitive.knowledgeConfidence": {
    reads: ["cognitive.problemModel", "cognitive.hypotheses", "cognitive.adversarial", "cognitive.uncertaintyMap"],
    writes: ["cognitive.knowledgeConfidence"],
  },
  "_cognitive.evidenceGrounding": {
    reads: ["user.input", "cognitive.problemModel", "cognitive.hypotheses", "cognitive.adversarial", "cognitive.uncertaintyMap"],
    writes: ["cognitive.evidenceGrounding"],
  },
  "_cognitive.consequenceSimulation": {
    reads: ["user.input", "cognitive.problemModel", "cognitive.hypotheses"],
    writes: ["cognitive.consequenceSimulation"],
    notes: "Independent of uncertaintyMap, knowledgeConfidence, evidenceGrounding — can run in parallel with them.",
  },

  // Phase 1 — Cognitive Modeling Trace (initial state read; writes baseline state).
  "phase_1": {
    reads: ["user.input", "cognitive.problemModel"],
    writes: ["decision.governing", "decision.constraints", "decision.assumptions"],
  },
  // Phase 2 — Constraint Surfacing.
  "phase_2": {
    reads: ["user.input", "decision.assumptions"],
    writes: ["decision.constraints"],
  },
  // Phase 3 — Assumption Inventory.
  "phase_3": {
    reads: ["user.input", "decision.assumptions"],
    writes: ["decision.assumptions"],
  },
  // Phase 4 — Constraint Selection (writes dominant constraint = governing).
  "phase_4": {
    reads: ["decision.constraints", "decision.assumptions"],
    writes: ["decision.governing", "decision.constraints"],
  },
  // Phase 5 — Stability / Pressure analysis.
  "phase_5": {
    reads: ["decision.governing", "decision.constraints", "decision.assumptions"],
    writes: ["decision.stability", "decision.pressure"],
  },
  // Phase 6 — Adversarial / pressure test.
  // adaptationSafe: phase_6's output does not trigger removal of any other
  // phase from the live route (evaluateRouteAdaptation has no removal rule
  // keyed on completedPhaseId === "phase_6"). The only universal triggers
  // (contradiction-signal → adds phase_9b; symbolic → adds phase_15b) are
  // additions, not removals, so they cannot invalidate a co-located partner.
  // commutativeWith {phase_7}: confirmed by static audit (Task #1408) —
  //   (a) phase_6 writes {pressure, stability}; phase_7 reads {governing,
  //       hypotheses} — zero overlap, no conflict in either direction.
  //   (b) evaluateRouteAdaptation has no removal rule triggered by
  //       completedPhaseId === "phase_6" that targets phase_7.
  //   (c) The pair appears consecutively in CREATIVE_ROUTE and full-protocol
  //       routes, making them the first live parallel group dispatched.
  "phase_6": {
    reads: ["decision.governing", "decision.stability", "decision.pressure", "cognitive.adversarial"],
    writes: ["decision.pressure", "decision.stability"],
    adaptationSafe: true,
    commutativeWith: ["phase_7"],
  },
  // Phase 7 — Optional perspective expansion.
  // adaptationSafe: phase_7's output does not trigger removal of any other
  // phase from the live route. phase_7 writes {assumptions}; phase_6 reads
  // {governing, stability, pressure, adversarial} — no overlap — confirming
  // the {phase_6, phase_7} pair is conflict-free and adaptation-safe in both
  // directions. These two phases appear consecutively in CREATIVE_ROUTE and
  // full-protocol routes, making them the first live parallel group the
  // engine will actually dispatch.
  // commutativeWith {phase_6}: mirrors the phase_6 annotation — bidirectional
  //   declaration required by the commutativeWith contract (Task #1408).
  "phase_7": {
    reads: ["decision.governing", "cognitive.hypotheses"],
    writes: ["decision.assumptions"],
    adaptationSafe: true,
    commutativeWith: ["phase_6"],
  },
  // Phase 8 — Optional adjacency.
  "phase_8": {
    reads: ["decision.governing", "decision.constraints"],
    writes: ["decision.assumptions"],
  },
  // Phase 9 — Decision lock.
  "phase_9": {
    reads: ["decision.governing", "decision.stability", "decision.pressure", "decision.constraints"],
    writes: ["decision.governing"],
  },
  // Phase 10 — Execution objective.
  "phase_10": {
    reads: ["decision.governing"],
    writes: ["decision.execution"],
  },
  // Phase 11 — Monitoring plan.
  // adaptationSafe: evaluateRouteAdaptation has no removal rule triggered by
  // completedPhaseId === "phase_11" that targets phase_12 (or any other phase
  // that can appear consecutively after it). The only universal triggers are
  // additions (phase_9b, phase_15b), not removals.
  // commutativeWith {phase_12}: confirmed by static audit (Task #1408) —
  //   (a) phase_11 writes {monitoring}; phase_12 reads {governing, stability}
  //       and writes {stability} — zero overlap in either direction.
  //   (b) evaluateRouteAdaptation has no removal rule triggered by
  //       completedPhaseId === "phase_11" that targets phase_12.
  //   (c) The pair appears consecutively in the full 16-phase route
  //       (...phase_10 → phase_11 → phase_12 → phase_13...).
  "phase_11": {
    reads: ["decision.governing", "decision.execution"],
    writes: ["decision.monitoring"],
    adaptationSafe: true,
    commutativeWith: ["phase_12"],
  },
  // Phase 12 — Optional reversal sharpening.
  // adaptationSafe: evaluateRouteAdaptation has no removal rule triggered by
  // completedPhaseId === "phase_12" that targets phase_11. The only universal
  // triggers are additions (phase_9b, phase_15b). Note: phase_3 CAN add
  // phase_12 dynamically, but that is an addition to the route, not a removal
  // of phase_11 — so it cannot invalidate a co-located parallel partner.
  // commutativeWith {phase_11}: mirrors the phase_11 annotation — bidirectional
  //   declaration required by the commutativeWith contract (Task #1408).
  "phase_12": {
    reads: ["decision.governing", "decision.stability"],
    writes: ["decision.stability"],
    adaptationSafe: true,
    commutativeWith: ["phase_11"],
  },
  // Phase 13 — Final risk.
  "phase_13": {
    reads: ["decision.governing", "decision.pressure"],
    writes: ["decision.governing"],
  },
  // Phase 14 — Final why.
  "phase_14": {
    reads: ["decision.governing", "decision.constraints", "decision.assumptions"],
    writes: ["decision.governing"],
  },
  // Phase 15 — Final action.
  "phase_15": {
    reads: ["decision.governing", "decision.execution"],
    writes: ["decision.execution", "decision.governing"],
  },
  // Phase 16 — Final monitoring.
  "phase_16": {
    reads: ["decision.governing", "decision.monitoring"],
    writes: ["decision.monitoring", "decision.governing"],
  },
  // Phase 9b — Alternative decision lock (same governing write as phase_9).
  "phase_9b": {
    reads: ["decision.governing", "decision.stability", "decision.pressure", "decision.constraints"],
    writes: ["decision.governing"],
    notes: "Conservative singleton — same governing-field writes as phase_9.",
  },
  // Phase 15b — Alternative final action (same governing+execution writes as phase_15).
  "phase_15b": {
    reads: ["decision.governing", "decision.execution"],
    writes: ["decision.execution", "decision.governing"],
    notes: "Conservative singleton — same governing-field writes as phase_15.",
  },

  // ── Static audit results for un-annotated decision phases (Task #1416) ────
  //
  // Phase_8 — Ineligible for commutativeWith:
  //   (a) Phase_8 writes {assumptions}; phase_7 also writes {assumptions} →
  //       write-write conflict with the adjacent phase_7. Cannot join
  //       {phase_6, phase_7} group or any group containing phase_7.
  //   (b) evaluateRouteAdaptation has a removal rule keyed on
  //       completedPhaseId === "phase_8" that removes phase_15 → not
  //       fully adaptationSafe (removal of a sibling is possible).
  //   Verdict: conservative singleton; no commutativeWith annotation added.
  //
  // Phase_9 — Ineligible for commutativeWith:
  //   (a) Phase_9 writes {governing}; phase_8 reads {governing, constraints}
  //       → read-after-write conflict (phase_9 write invalidates phase_8
  //       read in the opposite ordering). Cannot be co-located with phase_8.
  //   (b) Phase_9 writes {governing} which is read by virtually every
  //       downstream phase — no adjacent peer writes to a disjoint sub-tree.
  //   Verdict: conservative singleton; no commutativeWith annotation added.
  //
  // Packaging phases (17–24) — Ineligible for commutativeWith:
  //   All packaging phases read {governing, constraints, assumptions} and
  //   write {governing} → write-write conflict pairwise on {governing}.
  //   No pair is conflict-free. No commutativeWith annotations are possible
  //   without a dedicated static audit of the packaging executor internals.
  //   Verdict: all remain explicit conservative singletons.

  // ── Packaging phases (17–24) ─────────────────────────────────────────────
  // Task #1403 CR fix: explicitly declared as conservative singletons so the
  // map is exhaustive over all active PACKAGING_PHASE_IDS and callers do not
  // fall through to the unknown-phase fallback. These phases synthesize all
  // prior DecisionState fields; they read the full governing set and cannot be
  // parallelised with anything without a dedicated static audit.
  "phase_17": {
    reads: ["decision.governing", "decision.constraints", "decision.assumptions"],
    writes: ["decision.governing"],
    notes: "Packaging singleton — reads full governing set; no adaptationSafe annotation.",
  },
  "phase_18": {
    reads: ["decision.governing", "decision.constraints", "decision.assumptions"],
    writes: ["decision.governing"],
    notes: "Packaging singleton — reads full governing set; no adaptationSafe annotation.",
  },
  "phase_19": {
    reads: ["decision.governing", "decision.constraints", "decision.assumptions"],
    writes: ["decision.governing"],
    notes: "Packaging singleton — reads full governing set; no adaptationSafe annotation.",
  },
  "phase_20": {
    reads: ["decision.governing", "decision.constraints", "decision.assumptions"],
    writes: ["decision.governing"],
    notes: "Packaging singleton — reads full governing set; no adaptationSafe annotation.",
  },
  "phase_21": {
    reads: ["decision.governing", "decision.constraints", "decision.assumptions"],
    writes: ["decision.governing"],
    notes: "Packaging singleton — reads full governing set; no adaptationSafe annotation.",
  },
  "phase_22": {
    reads: ["decision.governing", "decision.constraints", "decision.assumptions"],
    writes: ["decision.governing"],
    notes: "Packaging singleton — reads full governing set; no adaptationSafe annotation.",
  },
  "phase_23": {
    reads: ["decision.governing", "decision.constraints", "decision.assumptions"],
    writes: ["decision.governing"],
    notes: "Packaging singleton — reads full governing set; no adaptationSafe annotation.",
  },
  "phase_24": {
    reads: ["decision.governing", "decision.constraints", "decision.assumptions"],
    writes: ["decision.governing"],
    notes: "Packaging singleton — reads full governing set; no adaptationSafe annotation.",
  },

  // ── Psych phases (psych_1–psych_10) ─────────────────────────────────────
  // Task #1416: Static audit of the music_psych route family.
  //
  // Each psych phase writes to a completely isolated sub-tree node
  // (psych.intake, psych.symbolic, …, psych.healing) that no other psych
  // phase reads until the later synthesis phases.  The psych sub-tree is
  // fully disjoint from the decision.* and cognitive.* sub-trees used by
  // the decision phases, so psych phases can never conflict with decision
  // phases on data grounds.
  //
  // Adaptation safety: evaluateRouteAdaptation (route-detection.ts) has a
  // single psych-keyed trigger: completedPhaseId.startsWith("psych_4") can
  // ADD phase_6 to the decision route. It cannot REMOVE any psych phase from
  // the psych route. All other psych-phase completion IDs (psych_1 through
  // psych_10) have no removal rules targeting any other phase in the psych
  // route.  Therefore ALL psych phases have adaptationSafe: true.
  //
  // ── 3-member parallel group {psych_5, psych_6, psych_7} ────────────────
  // Methodology (Task #1416):
  //   (a) Non-overlapping write sets:
  //       psych_5 writes {psych.identity}
  //       psych_6 writes {psych.resonance}
  //       psych_7 writes {psych.readiness}
  //       No pair shares a write target — no write-write conflict.
  //   (b) Non-overlapping read sets (vs. the other pair's writes):
  //       psych_5 reads {psych.intake, psych.symbolic, psych.emotional, psych.trauma}
  //       psych_6 reads {psych.intake, psych.symbolic, psych.emotional, psych.trauma}
  //       psych_7 reads {psych.intake, psych.trauma, psych.emotional}
  //       None of these intersects with {psych.identity, psych.resonance,
  //       psych.readiness} — no read-after-write conflict in any direction.
  //   (c) Route position: psych_5 → psych_6 → psych_7 appear consecutively
  //       in PSYCH_ROUTE after the upstream psych_4 barrier. computeParallelGroups
  //       will accumulate all three into one group before encountering psych_8
  //       (which reads psych.identity, creating a RAW barrier).
  //   (d) evaluateRouteAdaptation has no removal rule for completedPhaseId ===
  //       "psych_5", "psych_6", or "psych_7" — no phase can be dropped from
  //       the live route as a consequence of any of these completing.
  // Expected dispatch layout for PSYCH_ROUTE:
  //   [psych_1][psych_2][psych_3][psych_4]{psych_5,psych_6,psych_7}[psych_8,psych_9][psych_10]
  //   (7 dispatch groups from 10 phases → 30% total-route step reduction)
  //
  // ── 2-member parallel pair {psych_8, psych_9} ───────────────────────────
  // Methodology (Task #1416):
  //   (a) psych_8 writes {psych.sequence}; psych_9 reads {psych.identity, psych.emotional}
  //       → no RAW conflict.
  //   (b) psych_9 writes {psych.relationship}; psych_8 reads {psych.trauma, psych.emotional, psych.identity}
  //       → no RAW conflict.
  //   (c) No write-write overlap: psych.sequence ≠ psych.relationship.
  //   (d) No removal rule for psych_8 or psych_9 in evaluateRouteAdaptation.
  //   PATH A (general adaptationSafe clearance) applies — no explicit
  //   commutativeWith required; both phases will be grouped automatically.
  //
  "psych_1": {
    reads: ["user.input"],
    writes: ["psych.intake"],
    adaptationSafe: true,
    notes: "Literal Observation Lock — seeds psych sub-tree from user input. No downstream removal rules.",
  },
  "psych_2": {
    reads: ["user.input", "psych.intake"],
    writes: ["psych.symbolic"],
    adaptationSafe: true,
    notes: "Symbolic Parsing — reads psych.intake (psych_1); writes isolated psych.symbolic. Singleton (RAW dependency on psych_1).",
  },
  "psych_3": {
    reads: ["user.input", "psych.intake", "psych.symbolic"],
    writes: ["psych.emotional"],
    adaptationSafe: true,
    notes: "Emotional Tone Mapping — reads psych.symbolic (psych_2); writes isolated psych.emotional. Singleton (RAW dependency on psych_2).",
  },
  "psych_4": {
    reads: ["user.input", "psych.intake", "psych.symbolic", "psych.emotional"],
    writes: ["psych.trauma"],
    adaptationSafe: true,
    notes: "Trauma Signal Reconstruction — reads psych.emotional (psych_3); writes isolated psych.trauma. Singleton (RAW dependency on psych_3). Note: psych_4 completion can ADD phase_6 (decision domain) but cannot REMOVE any psych phase from the route.",
  },
  // ── 3-member parallel group: psych_5, psych_6, psych_7 ──────────────────
  "psych_5": {
    reads: ["psych.intake", "psych.symbolic", "psych.emotional", "psych.trauma"],
    writes: ["psych.identity"],
    adaptationSafe: true,
    commutativeWith: ["psych_6", "psych_7"],
    notes: "Identity Tiering — reads psych_1–4 outputs only; writes isolated psych.identity. No RAW or WW conflict with psych_6 (writes psych.resonance) or psych_7 (writes psych.readiness). evaluateRouteAdaptation has no removal rule for completedPhaseId === 'psych_5'.",
  },
  "psych_6": {
    reads: ["psych.intake", "psych.symbolic", "psych.emotional", "psych.trauma"],
    writes: ["psych.resonance"],
    adaptationSafe: true,
    commutativeWith: ["psych_5", "psych_7"],
    notes: "Psychographic Resonance Map — reads psych_1–4 outputs only; writes isolated psych.resonance. No RAW or WW conflict with psych_5 (writes psych.identity) or psych_7 (writes psych.readiness). evaluateRouteAdaptation has no removal rule for completedPhaseId === 'psych_6'.",
  },
  "psych_7": {
    reads: ["psych.intake", "psych.trauma", "psych.emotional"],
    writes: ["psych.readiness"],
    adaptationSafe: true,
    commutativeWith: ["psych_5", "psych_6"],
    notes: "Therapeutic Readiness Assessment — reads psych.intake, psych.trauma, psych.emotional; writes isolated psych.readiness. No RAW or WW conflict with psych_5 (writes psych.identity) or psych_6 (writes psych.resonance). evaluateRouteAdaptation has no removal rule for completedPhaseId === 'psych_7'.",
  },
  // ── 2-member parallel pair: psych_8, psych_9 (PATH A — adaptationSafe) ──
  "psych_8": {
    reads: ["psych.trauma", "psych.emotional", "psych.identity"],
    writes: ["psych.sequence"],
    adaptationSafe: true,
    notes: "Trauma Sequence Unpacking — reads psych.identity (psych_5); must run after {psych_5,psych_6,psych_7} group (RAW barrier). Pairs with psych_9 via PATH A (adaptationSafe): psych_8 writes psych.sequence; psych_9 reads {psych.identity, psych.emotional} — no overlap. No removal rule in evaluateRouteAdaptation.",
  },
  "psych_9": {
    reads: ["psych.identity", "psych.emotional"],
    writes: ["psych.relationship"],
    adaptationSafe: true,
    notes: "Relationship Compatibility Map — reads psych.identity (psych_5); pairs with psych_8 via PATH A (adaptationSafe). psych_9 writes psych.relationship; psych_8 reads {psych.trauma, psych.emotional, psych.identity} — no overlap. No removal rule in evaluateRouteAdaptation.",
  },
  "psych_10": {
    reads: ["psych.identity", "psych.resonance", "psych.readiness", "psych.sequence", "psych.relationship"],
    writes: ["psych.healing"],
    adaptationSafe: true,
    notes: "Ritual Repair and Healing Gateway — synthesis phase reading ALL prior psych sub-tree outputs. Cannot be co-located with psych_9 (psych_9 writes psych.relationship which psych_10 reads). Conservative singleton.",
  },
};

/**
 * Returns the dependency record for a phase. Unknown phases return a fully
 * conservative record that conflicts with everything (singleton group).
 */
export function getPhaseDependency(phaseId: string): PhaseDependency {
  return (
    PHASE_DEPENDENCY_MAP[phaseId] ?? {
      reads: ["decision.governing", "decision.constraints", "decision.assumptions"],
      writes: ["decision.governing"],
      notes: "Unknown phase — conservative singleton",
    }
  );
}

/**
 * Two phases conflict if either reads what the other writes, or both write
 * to the same node.
 */
export function phasesConflict(a: string, b: string): boolean {
  const da = getPhaseDependency(a);
  const db = getPhaseDependency(b);
  for (const w of da.writes) {
    if (db.reads.includes(w) || db.writes.includes(w)) return true;
  }
  for (const w of db.writes) {
    if (da.reads.includes(w) || da.writes.includes(w)) return true;
  }
  return false;
}

/**
 * Returns true when phases A and B are eligible to share a parallel group
 * under the commutativeWith path (Task #1408).
 *
 * Both phases must explicitly list each other in their `commutativeWith`
 * arrays (bidirectional declaration), and must not conflict on read-after-
 * write or write-write grounds.
 */
export function areCommutativeWith(a: string, b: string): boolean {
  const da = getPhaseDependency(a);
  const db = getPhaseDependency(b);
  return (
    (da.commutativeWith?.includes(b) ?? false) &&
    (db.commutativeWith?.includes(a) ?? false) &&
    !phasesConflict(a, b)
  );
}

/**
 * Compute conflict-free parallel groups across an ordered phase route.
 * Preserves route order: a phase is added to the most recent open group iff
 * it satisfies BOTH of the following conditions for every existing member:
 *   1. No read-after-write or write-write conflict (phasesConflict === false).
 *   2. At least one of two clearance paths holds for the pair:
 *        PATH A — General adaptationSafe clearance: both phases have
 *                 adaptationSafe: true, guaranteeing neither phase's output
 *                 can remove the other from the live route via
 *                 governorAdaptRoute, preserving serial-equivalence of route
 *                 adaptation.
 *        PATH B — Explicit commutativeWith declaration (Task #1408): both
 *                 phases list each other in their commutativeWith arrays
 *                 (areCommutativeWith returns true), providing a targeted,
 *                 auditable record of the safe concurrent pair instead of
 *                 the general adaptationSafe flag.
 * Otherwise a new singleton group is started.
 *
 * Annotated groups that unlock real concurrency:
 *   {phase_6, phase_7}       — pressure/stability ↔ assumptions (creative routes, Task #1408)
 *   {phase_11, phase_12}     — monitoring ↔ stability sharpening (full routes, Task #1408)
 *   {psych_5, psych_6, psych_7} — identity ↔ resonance ↔ readiness (psych route, Task #1416)
 *                              First 3-MEMBER parallel group — saves 2 sequential steps in the
 *                              psych route instead of 1, pushing psych-route reduction to ~30%.
 *   {psych_8, psych_9}       — trauma sequence ↔ relationship map (psych route, Task #1416)
 *                              PATH A pair (both adaptationSafe: true, no commutativeWith needed).
 */
export function computeParallelGroups(
  phaseRoute: string[],
  prerequisitePhaseIds: ReadonlyMap<string, readonly string[]> = new Map(),
): string[][] {
  const prerequisiteClosure = (phaseId: string): Set<string> => {
    const closure = new Set<string>();
    const pending = [...(prerequisitePhaseIds.get(phaseId) ?? [])];
    while (pending.length > 0) {
      const prerequisite = pending.pop()!;
      if (closure.has(prerequisite)) continue;
      closure.add(prerequisite);
      pending.push(...(prerequisitePhaseIds.get(prerequisite) ?? []));
    }
    return closure;
  };
  const prerequisiteClosures = new Map(
    phaseRoute.map(phaseId => [phaseId, prerequisiteClosure(phaseId)] as const),
  );
  const groups: string[][] = [];
  for (const phaseId of phaseRoute) {
    const dep = getPhaseDependency(phaseId);
    const last = groups[groups.length - 1];
    if (
      last &&
      last.every(p => {
        if (
          prerequisiteClosures.get(phaseId)?.has(p) ||
          prerequisiteClosures.get(p)?.has(phaseId)
        ) return false;
        const pDep = getPhaseDependency(p);
        if (phasesConflict(p, phaseId)) return false;
        // PATH A: general adaptationSafe clearance
        if (dep.adaptationSafe === true && pDep.adaptationSafe === true) return true;
        // PATH B: explicit commutativeWith bidirectional declaration
        if (areCommutativeWith(p, phaseId)) return true;
        return false;
      })
    ) {
      last.push(phaseId);
    } else {
      groups.push([phaseId]);
    }
  }
  return groups;
}

/**
 * Rebuild the not-yet-dispatched scheduler frontier after an additive route
 * revision. Terminally disposed phases are removed by identity, then the
 * remaining exact route order is regrouped using the current prerequisite map.
 * This prevents the old `groups.push([newPhase])` behavior from placing newly
 * material analysis after already-queued closing/synthesis phases.
 */
export function rebuildPendingPhaseGroups(args: {
  phaseRoute: readonly string[];
  disposedPhaseIds: ReadonlySet<string>;
  prerequisitePhaseIds?: ReadonlyMap<string, readonly string[]>;
}): string[][] {
  const seen = new Set<string>();
  const pending: string[] = [];
  for (const phaseId of args.phaseRoute) {
    if (!phaseId || seen.has(phaseId)) {
      throw new Error(`[PHASE_SCHEDULER_REVISION_INVALID] duplicate or empty phase ID: ${phaseId || "<empty>"}`);
    }
    seen.add(phaseId);
    if (!args.disposedPhaseIds.has(phaseId)) pending.push(phaseId);
  }
  return computeParallelGroups(pending, args.prerequisitePhaseIds ?? new Map());
}

/**
 * True immediately before the pending scheduler crosses into closing work.
 * Queue exhaustion is deliberately not considered a pre-synthesis boundary:
 * by then the final delivery phase has already run and additive discovery is
 * too late to preserve immutable completed work.
 */
export function isPreSynthesisSchedulerBoundary(args: {
  groups: readonly (readonly string[])[];
  activeGroupIndex: number;
  disposedPhaseIds: ReadonlySet<string>;
  closingPhaseIds: ReadonlySet<string>;
}): boolean {
  const pendingPhaseIds = args.groups
    .slice(args.activeGroupIndex + 1)
    .flat()
    .filter((phaseId) => !args.disposedPhaseIds.has(phaseId));
  return pendingPhaseIds.length > 0 &&
    pendingPhaseIds.every((phaseId) => args.closingPhaseIds.has(phaseId));
}

/**
 * Startup-time guard for commutativeWith annotations (Task #1418).
 *
 * Iterates every entry in PHASE_DEPENDENCY_MAP that carries a `commutativeWith`
 * array and asserts three invariants for every declared peer:
 *
 *   1. EXISTENCE   — the peer phase ID exists in PHASE_DEPENDENCY_MAP.
 *   2. BIDIRECTIONALITY — the peer's commutativeWith list also names this phase.
 *   3. NO CONFLICT — phasesConflict(phaseId, peer) === false.
 *
 * Any violation throws a descriptive Error immediately.  The function is called
 * at import-time (module bottom) so a misconfigured annotation aborts the
 * server before it can dispatch a corrupted parallel group.
 *
 * Safe to call in test suites: pass a custom map via the optional `map`
 * parameter to test intentionally broken annotations without mutating the
 * production PHASE_DEPENDENCY_MAP.
 */
export function validateCommutativeAnnotations(
  map: Record<string, PhaseDependency> = PHASE_DEPENDENCY_MAP,
): void {
  for (const [phaseId, dep] of Object.entries(map)) {
    if (!dep.commutativeWith || dep.commutativeWith.length === 0) continue;

    for (const peer of dep.commutativeWith) {
      // Invariant 1 — peer must exist in the map.
      if (!(peer in map)) {
        throw new Error(
          `[commutativeWith] ${phaseId} references unknown phase "${peer}". ` +
            `Add "${peer}" to PHASE_DEPENDENCY_MAP or remove the annotation.`,
        );
      }

      // Invariant 2 — declaration must be bidirectional.
      const peerDep = map[peer];
      if (!peerDep.commutativeWith?.includes(phaseId)) {
        throw new Error(
          `[commutativeWith] Asymmetric annotation: ${phaseId} declares "${peer}" commutative ` +
            `but "${peer}" does not list "${phaseId}" in its commutativeWith array. ` +
            `Both sides must declare the pair.`,
        );
      }

      // Invariant 3 — no read-after-write or write-write conflict.
      // Recompute directly from the supplied map (not getPhaseDependency which
      // falls back to the production PHASE_DEPENDENCY_MAP for unknown phases).
      const da = map[phaseId];
      const db = map[peer];
      let conflict = false;
      for (const w of da.writes) {
        if (db.reads.includes(w) || db.writes.includes(w)) { conflict = true; break; }
      }
      if (!conflict) {
        for (const w of db.writes) {
          if (da.reads.includes(w) || da.writes.includes(w)) { conflict = true; break; }
        }
      }
      if (conflict) {
        throw new Error(
          `[commutativeWith] Data conflict detected: ${phaseId} and "${peer}" share ` +
            `overlapping read/write nodes but are declared commutativeWith each other. ` +
            `Remove the annotation or fix the dependency map entries.`,
        );
      }

      // Invariant 4 — every multi-member group returned by
      // computeParallelGroups must be dispatched with its shared route-start
      // bound as _internalGroupStartIndex. The no-conflict assertion above is
      // what makes excluding co-executing siblings from the prerequisite scan
      // safe; dispatchers must preserve that contract.
    }
  }
}

// ── Startup-time validation ─────────────────────────────────────────────────
// Called immediately at module load so any misconfigured annotation aborts
// the process before routes or the phase controller are registered.
validateCommutativeAnnotations();

// ── LLM call counter (for latency profiling) ───────────────────────────────
// A simple per-session counter that the providers layer increments on every
// model invocation. Profile reports read this through `snapshotLlmCalls`.
const llmCallCounters = new Map<number, number>();

export function bumpLlmCall(sessionId: number | null | undefined): void {
  if (typeof sessionId !== "number") return;
  llmCallCounters.set(sessionId, (llmCallCounters.get(sessionId) ?? 0) + 1);
}

export function snapshotLlmCalls(sessionId: number): number {
  return llmCallCounters.get(sessionId) ?? 0;
}

export function resetLlmCalls(sessionId: number): void {
  llmCallCounters.delete(sessionId);
}
