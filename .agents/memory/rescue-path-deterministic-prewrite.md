---
name: Rescue path deterministic body pre-write
description: How withhold_structural terminal packaging rescue works — narrow phase set, pre-write before synthesis, quality guards
---

## Rule

When `computeSynthesisCoverage` returns `synthesisMode === "withhold_structural"` and there is an eligible artifact from `["phase_24"]` only (not the full PACKAGING_PHASE_IDS 17–24), write it as `emergencyOutput` via `storage.updateSessionSynthesizedOutput` BEFORE synthesis runs.

**Why:** If synthesis fails again (429s, timeout), finalization's rescue path reads `synthesizedOutput` and promotes to advisory. If synthesis succeeds, it overwrites with higher-quality integrated output. The pre-write is a safety net for the failure case, not an alternative to synthesis.

## How to apply

- Phase scope: `new Set(["phase_24"])` only. Do not widen to the full packaging tier without proof the additional phases are equivalent final-delivery assemblers.
- Strip using the same four-regex chain as the emergency contract enforcer (~line 4248–4252 in phase-controller.ts).
- Quality gates before writing: `stripped.length >= 750`, not starting with `{` or `[{`, no `[MODEL ERROR]`, no `synthesisFailureClass:`, no `BLOCK_EXECUTIVE_BRIEF`.
- Select longest passing candidate (`.sort((a, b) => b.stripped.length - a.stripped.length)[0]`).
- After writing: call `invalidatePhaseSnapshot(sessionId)`, audit-log `synthesis_artifact_gate_degraded` with reason `withhold_structural_terminal_packaging_rescue_candidate`, patch adaptiveIntelligence with `isHardWithheld: false` and resolver reasons.
- Do NOT call `writeCanonicalTerminalStatus(hard_withhold)`. Do NOT return early. Fall through to synthesis.
- If no passing candidate: existing hard-withhold runs unchanged.
