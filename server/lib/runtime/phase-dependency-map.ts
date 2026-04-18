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
  /** Notes / source. */
  notes?: string;
}

/**
 * Hand-curated dependency map for the core decision phases (1–16).
 * Packaging phases (17+), psych phases, and synthesis are intentionally omitted
 * — they currently must run sequentially because they read/write the same
 * governing-field set under tier authority.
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
  "phase_6": {
    reads: ["decision.governing", "decision.stability", "decision.pressure", "cognitive.adversarial"],
    writes: ["decision.pressure", "decision.stability"],
  },
  // Phase 7 — Optional perspective expansion.
  "phase_7": {
    reads: ["decision.governing", "cognitive.hypotheses"],
    writes: ["decision.assumptions"],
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
  "phase_11": {
    reads: ["decision.governing", "decision.execution"],
    writes: ["decision.monitoring"],
  },
  // Phase 12 — Optional reversal sharpening.
  "phase_12": {
    reads: ["decision.governing", "decision.stability"],
    writes: ["decision.stability"],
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
 * Compute conflict-free parallel groups across an ordered phase route.
 * Preserves route order: a phase is added to the most recent open group iff
 * it does not conflict with any phase already in that group; otherwise a new
 * group is started. This is a greedy, order-preserving partition — guaranteed
 * to never reorder phases past a conflict.
 */
export function computeParallelGroups(phaseRoute: string[]): string[][] {
  const groups: string[][] = [];
  for (const phaseId of phaseRoute) {
    const last = groups[groups.length - 1];
    if (last && last.every(p => !phasesConflict(p, phaseId))) {
      last.push(phaseId);
    } else {
      groups.push([phaseId]);
    }
  }
  return groups;
}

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
