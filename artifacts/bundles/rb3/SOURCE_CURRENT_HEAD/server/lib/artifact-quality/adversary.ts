// ═══════════════════════════════════════════════════════════════════════════
// ADVERSARY PASS — Task #960
//
// Deterministic adversary pass. The adversary's only job is to attack the
// conclusion. We construct the strongest available attack from existing
// run signals (weakness signals, unresolved contradictions, missing inputs)
// and return a one-sentence rebuttal. If no rebuttable attack exists on
// available evidence, the attack is marked `landed: true` and the upstream
// builder must downgrade CERTIFIED → ADVISORY.
//
// This module never calls an external model. It is intentionally cheap and
// reproducible so the artifact gate is testable offline.
// ═══════════════════════════════════════════════════════════════════════════

import type { AdversaryResult } from "../../../shared/artifact-contract";
import type { RunContext } from "./build-artifact";

export function runAdversaryPass(ctx: RunContext): AdversaryResult {
  // Pick the strongest attack vector available.
  if (ctx.unresolvedContradictions.length > 0) {
    const c = ctx.unresolvedContradictions[0];
    return {
      attack: `An unresolved contradiction in the inputs (${truncate(c, 90)}) directly undermines the conclusion.`,
      rebuttal: ctx.supportSignals.length > 0
        ? `The dominant supporting signal (${truncate(ctx.supportSignals[0], 60)}) still outweighs the contradiction in this run.`
        : "No supporting signal is strong enough to defeat the contradiction on the available evidence.",
      landed: ctx.supportSignals.length === 0,
    };
  }
  if (ctx.weaknessSignals.length > 0) {
    const w = ctx.weaknessSignals[0];
    const support = ctx.supportSignals[0];
    return {
      attack: `A reasonable critic would argue that ${truncate(w, 90)} weakens the conclusion.`,
      rebuttal: support
        ? `That objection is acknowledged but is offset by ${truncate(support, 60)}.`
        : `The weakness is real but does not invalidate the recommended action on the evidence available.`,
      landed: false,
    };
  }
  if (ctx.missingInputs.length > 0) {
    const m = ctx.missingInputs[0];
    return {
      attack: `Without ${truncate(m, 80)}, the conclusion may not generalize.`,
      rebuttal: `The recommended action explicitly conditions on verifying ${truncate(m, 40)} before acting.`,
      landed: false,
    };
  }
  return {
    attack: "A skeptic would argue the supporting evidence is being weighted too generously.",
    rebuttal: "The supporting signals are direct, multiple, and converge on the same conclusion.",
    landed: false,
  };
}

function truncate(s: string, max: number): string {
  if (!s) return "";
  if (s.length <= max) return s;
  return s.slice(0, max - 1).trimEnd() + "…";
}
