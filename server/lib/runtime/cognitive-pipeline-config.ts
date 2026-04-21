// ═══════════════════════════════════════════════════════════════════════════
// Per-phase cognitive-pipeline toggle (Task #902 — performance-only).
//
// The "cognitive pipeline" (problem model + hypothesis generation +
// adversarial challenge + consequence simulation + grounding) runs once per
// session, gated today by `cognitiveResultMissing && (currentPhaseIndex === 0
// || cognitiveRequired)`. This module exposes a per-phase override map so
// future tuning can disable the heavy pipeline for clearly-lightweight
// phases without touching the controller.
//
// **Defaults are TRUE for every phase** — i.e., this module is wiring only
// and changes no observable behavior today. The kill switch
// `BENCH_DISABLE_PER_PHASE_COGNITIVE` forces the pipeline ENABLED for every
// phase regardless of override, allowing the benchmark harness to A/B
// confirm that no opt-out has crept in.
//
// When a future task flips a phase to `false` here it must:
//   1. Prove via the canonical benchmark (`scripts/benchmarks/run-suite.ts`)
//      that the publication outcome / validator results / confidence band
//      remain unchanged for that phase across the fixture suite.
//   2. Justify the override in a comment alongside the entry.
// ═══════════════════════════════════════════════════════════════════════════

import { benchKillSwitches } from "./feature-flags";

const PHASE_COGNITIVE_OVERRIDES: Record<string, boolean> = {
  // Currently empty — every phase keeps the cognitive pipeline enabled by
  // default. Add entries here only with benchmark evidence (see header).
};

export function isCognitivePipelineEnabledForPhase(phaseId: string): boolean {
  // kill-switch: BENCH_DISABLE_PER_PHASE_COGNITIVE — see benchmarks/CONTRACT.md
  if (benchKillSwitches.perPhaseCognitiveDisabled) return true;
  const override = PHASE_COGNITIVE_OVERRIDES[phaseId];
  if (typeof override === "boolean") return override;
  return true;
}

export const __test_only = {
  PHASE_COGNITIVE_OVERRIDES,
};
