/**
 * Task #765 — Phase dependency map and parallel-grouping helper.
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
  | "cognitive.consequenceSimulation";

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
 * Annotated pairs that unlock real concurrency (as of Task #1408):
 *   {phase_6, phase_7}  — pressure/stability ↔ assumptions (creative routes)
 *   {phase_11, phase_12} — monitoring ↔ stability sharpening (full routes)
 */
export function computeParallelGroups(phaseRoute: string[]): string[][] {
  const groups: string[][] = [];
  for (const phaseId of phaseRoute) {
    const dep = getPhaseDependency(phaseId);
    const last = groups[groups.length - 1];
    if (
      last &&
      last.every(p => {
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
