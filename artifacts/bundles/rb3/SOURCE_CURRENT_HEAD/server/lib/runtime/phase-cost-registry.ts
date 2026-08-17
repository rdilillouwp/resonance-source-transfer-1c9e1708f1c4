/**
 * Task #2396 — Phase Cost Registry.
 *
 * Authoritative registry of execution cost for every production phase ID.
 *
 * This file is intentionally self-contained: it does NOT import from
 * execution-governor.ts or phase-classification.ts.  session-execution-plan.ts
 * (which must avoid circular imports with both of those files) imports from here.
 *
 * Criticality semantics:
 *   mandatory_pre_synthesis — the phase must complete before synthesis can run;
 *     its expected model call count is included in the minimum budget floor.
 *   optional_enrichment — the phase enriches output but can be shed when budget
 *     is constrained; its calls are counted in projected (not minimum) budget.
 *
 * Cost semantics (all values are per-phase):
 *   minimumFreshModelCalls  — 0 on a cache hit; 1 on a fresh uncached execution.
 *   expectedFreshModelCalls — 1 (single provider call per phase in steady state).
 *   maximumFreshModelCalls  — 3 (retry ceiling: 1 original + 2 retries).
 *   minimumTimeMs           — 0 (cache hit).
 *   expectedTimeMs          — 8_000 (8 seconds, p50 provider latency).
 *   maximumTimeMs           — 60_000 (60 seconds, worst-case retried call).
 *
 * These values are conservative and deliberately uniform across all LLM phases.
 * They are used only for planning-time feasibility checks, not for enforcement
 * at runtime (the DG loop tracks actual elapsed calls/time independently).
 */

import type { PhaseExecutionCost, PhaseCriticality } from "./types";

// ── Internal builder helpers ─────────────────────────────────────────────────

function _llmPhase(
  phaseId: string,
  criticality: PhaseCriticality,
): PhaseExecutionCost {
  return {
    phaseId,
    criticality,
    minimumFreshModelCalls: 0,
    expectedFreshModelCalls: 1,
    maximumFreshModelCalls: 3,
    minimumTimeMs: 0,
    expectedTimeMs: 8_000,
    maximumTimeMs: 60_000,
    providerCallRequired: true,
    mayUseCache: true,
  };
}

// ── Registry ─────────────────────────────────────────────────────────────────

/**
 * Maps every known production phase ID to its execution cost record.
 *
 * The criticality column mirrors the PHASE_CLASSIFICATION_REGISTRY in
 * phase-classification.ts:
 *   REQUIRED_ENFORCEMENT_PHASE → mandatory_pre_synthesis
 *   OPTIONAL_ENHANCEMENT_PHASE → optional_enrichment
 *
 * IMPORTANT: if a new phase is added to the production routing, it MUST be
 * registered here.  `getPhaseExecutionCost` treats unknown phases as
 * mandatory_pre_synthesis (fail-closed for budget safety).
 */
const PHASE_COST_REGISTRY: Readonly<Record<string, PhaseExecutionCost>> = Object.freeze({
  // ── Core standard phases ──────────────────────────────────────────────────
  "phase_1":  _llmPhase("phase_1",  "mandatory_pre_synthesis"),
  "phase_2":  _llmPhase("phase_2",  "mandatory_pre_synthesis"),
  "phase_3":  _llmPhase("phase_3",  "mandatory_pre_synthesis"),
  "phase_4":  _llmPhase("phase_4",  "mandatory_pre_synthesis"),
  "phase_5":  _llmPhase("phase_5",  "mandatory_pre_synthesis"),
  "phase_6":  _llmPhase("phase_6",  "mandatory_pre_synthesis"),
  "phase_7":  _llmPhase("phase_7",  "optional_enrichment"),
  "phase_8":  _llmPhase("phase_8",  "optional_enrichment"),
  "phase_9":  _llmPhase("phase_9",  "mandatory_pre_synthesis"),
  "phase_10": _llmPhase("phase_10", "mandatory_pre_synthesis"),
  "phase_11": _llmPhase("phase_11", "mandatory_pre_synthesis"),
  "phase_12": _llmPhase("phase_12", "optional_enrichment"),
  "phase_13": _llmPhase("phase_13", "mandatory_pre_synthesis"),
  "phase_14": _llmPhase("phase_14", "mandatory_pre_synthesis"),
  "phase_15": _llmPhase("phase_15", "mandatory_pre_synthesis"),
  "phase_16": _llmPhase("phase_16", "mandatory_pre_synthesis"),
  "phase_17": _llmPhase("phase_17", "mandatory_pre_synthesis"),
  "phase_18": _llmPhase("phase_18", "mandatory_pre_synthesis"),
  "phase_19": _llmPhase("phase_19", "mandatory_pre_synthesis"),
  "phase_20": _llmPhase("phase_20", "mandatory_pre_synthesis"),
  "phase_21": _llmPhase("phase_21", "mandatory_pre_synthesis"),
  "phase_22": _llmPhase("phase_22", "mandatory_pre_synthesis"),
  "phase_23": _llmPhase("phase_23", "mandatory_pre_synthesis"),
  "phase_24": _llmPhase("phase_24", "mandatory_pre_synthesis"),
  "phase_25": _llmPhase("phase_25", "optional_enrichment"),
  "phase_26": _llmPhase("phase_26", "optional_enrichment"),
  "phase_27": _llmPhase("phase_27", "mandatory_pre_synthesis"),
  "phase_28": _llmPhase("phase_28", "mandatory_pre_synthesis"),
  "phase_29": _llmPhase("phase_29", "optional_enrichment"),
  "phase_30": _llmPhase("phase_30", "mandatory_pre_synthesis"),
  "phase_31": _llmPhase("phase_31", "optional_enrichment"),
  "phase_32": _llmPhase("phase_32", "mandatory_pre_synthesis"),
  "phase_33": _llmPhase("phase_33", "mandatory_pre_synthesis"),
  "phase_34": _llmPhase("phase_34", "optional_enrichment"),
  "phase_35": _llmPhase("phase_35", "mandatory_pre_synthesis"),
  "phase_36": _llmPhase("phase_36", "mandatory_pre_synthesis"),

  // ── Sub-phases ────────────────────────────────────────────────────────────
  "phase_9b":  _llmPhase("phase_9b",  "mandatory_pre_synthesis"),
  "phase_15b": _llmPhase("phase_15b", "mandatory_pre_synthesis"),

  // ── Ethics pipeline phases (decision_ethics_tradeoff route) ───────────────
  "ethics_phase_1":  _llmPhase("ethics_phase_1",  "mandatory_pre_synthesis"),
  "ethics_phase_2":  _llmPhase("ethics_phase_2",  "mandatory_pre_synthesis"),
  "ethics_phase_3":  _llmPhase("ethics_phase_3",  "mandatory_pre_synthesis"),
  "ethics_phase_4":  _llmPhase("ethics_phase_4",  "optional_enrichment"),
  "ethics_phase_5":  _llmPhase("ethics_phase_5",  "mandatory_pre_synthesis"),
  "ethics_phase_6":  _llmPhase("ethics_phase_6",  "mandatory_pre_synthesis"),
  "ethics_phase_7":  _llmPhase("ethics_phase_7",  "mandatory_pre_synthesis"),
  "ethics_phase_8":  _llmPhase("ethics_phase_8",  "optional_enrichment"),
  "ethics_phase_9":  _llmPhase("ethics_phase_9",  "mandatory_pre_synthesis"),
  "ethics_phase_10": _llmPhase("ethics_phase_10", "optional_enrichment"),

  // ── Psychology pipeline phases (psych-eligible routes) ────────────────────
  // All psych phases are OPTIONAL_ENHANCEMENT_PHASE in phase-classification.ts.
  "psych_1":  _llmPhase("psych_1",  "optional_enrichment"),
  "psych_2":  _llmPhase("psych_2",  "optional_enrichment"),
  "psych_3":  _llmPhase("psych_3",  "optional_enrichment"),
  "psych_4":  _llmPhase("psych_4",  "optional_enrichment"),
  "psych_5":  _llmPhase("psych_5",  "optional_enrichment"),
  "psych_6":  _llmPhase("psych_6",  "optional_enrichment"),
  "psych_7":  _llmPhase("psych_7",  "optional_enrichment"),
  "psych_8":  _llmPhase("psych_8",  "optional_enrichment"),
  "psych_9":  _llmPhase("psych_9",  "optional_enrichment"),
  "psych_10": _llmPhase("psych_10", "optional_enrichment"),

  // ── Special execution phases ───────────────────────────────────────────────
  "synthesis":       _llmPhase("synthesis",       "mandatory_pre_synthesis"),
  "final_synthesis": _llmPhase("final_synthesis", "mandatory_pre_synthesis"),
  "packaging":       _llmPhase("packaging",       "mandatory_pre_synthesis"),
});

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Returns a coverage summary of the registry for observability and testing.
 * Use this to assert 100% phase coverage in tests or health-check endpoints.
 */
export function getRegistryCoverage(): {
  totalRegisteredPhases: number;
  criticalityBreakdown: Record<PhaseExecutionCost["criticality"], number>;
  knownPhaseIds: readonly string[];
} {
  const ids = Object.keys(PHASE_COST_REGISTRY) as string[];
  const breakdown: Record<PhaseExecutionCost["criticality"], number> = {
    mandatory_pre_synthesis: 0,
    optional_enrichment: 0,
  };
  for (const id of ids) {
    const entry = PHASE_COST_REGISTRY[id];
    if (entry) breakdown[entry.criticality]++;
  }
  return {
    totalRegisteredPhases: ids.length,
    criticalityBreakdown: breakdown,
    knownPhaseIds: Object.freeze([...ids]),
  };
}

/**
 * Returns the execution cost record for the given phase ID.
 *
 * Unknown phases are returned as mandatory_pre_synthesis (fail-closed): the
 * budget must accommodate them even though their actual cost is unknown.
 * A console.error is emitted so operators can identify and register new phases.
 */
export function getPhaseExecutionCost(phaseId: string): PhaseExecutionCost {
  const entry = PHASE_COST_REGISTRY[phaseId];
  if (!entry) {
    console.error(
      `[PHASE-COST-REGISTRY] Unknown phase "${phaseId}" — not registered. ` +
      `Treating as mandatory_pre_synthesis with expected=1 call for budget safety.`,
    );
    return _llmPhase(phaseId, "mandatory_pre_synthesis");
  }
  return entry;
}

/**
 * Returns a copy of the full registry (for snapshot testing / observability).
 * Callers must not mutate the returned object.
 */
export function getPhaseCostRegistry(): Readonly<Record<string, PhaseExecutionCost>> {
  return PHASE_COST_REGISTRY;
}

/**
 * Returns true when the phase is classified as mandatory_pre_synthesis in the
 * registry.  Equivalent to `getPhaseExecutionCost(id).criticality ===
 * "mandatory_pre_synthesis"` but avoids the unknown-phase console.error for
 * known-optional lookups.
 */
export function isPhaseMandatoryPreSynthesis(phaseId: string): boolean {
  const entry = PHASE_COST_REGISTRY[phaseId];
  if (!entry) return true; // fail-closed: unknown = mandatory
  return entry.criticality === "mandatory_pre_synthesis";
}

/**
 * Returns true when the phase ID has a registered cost record.
 * Used by computeRouteCostEstimate to identify unresolved phase IDs without
 * triggering the unknown-phase console.error from getPhaseExecutionCost.
 */
export function isKnownPhase(phaseId: string): boolean {
  return PHASE_COST_REGISTRY[phaseId] !== undefined;
}
