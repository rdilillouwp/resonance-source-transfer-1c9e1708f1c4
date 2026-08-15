---
name: Model cascade transient-failure global promotion
description: Waterfall slowdown root cause and fix — transient failures (timeouts) must be globally promoted so per-phase role-key isolation doesn't let a broken model stay "healthy"
---

## Rule
`transient` failures in `runtime-model-cascade.ts` must be treated as **global model failures** (same as `model_unavailable` and `rate_limited`). The `transient` TTL is 90s (matching the phase LLM timeout), not 30s.

**Why:** Each phase has a distinct role key in the model health tracker. Before the fix, a timeout on phase_1's `cognitive_problem_model_builder` role didn't affect phase_2's `consequence_simulation_hypothesis` role — both had separate per-role failure counts. A model that timed out on every single phase looked perfectly healthy at the start of each new phase. The cascade waterfall would try it, time out (90s wait), then fall through to the next model — every phase, every role.

**How to apply:**
- `isGlobalModelFailure()` in `runtime-model-cascade.ts` must include `kind === "transient"`
- `ttlFor("transient")` must return `readNonNegativeInt("MODEL_HEALTH_TRANSIENT_MS", 90_000)` (not 30s)
- With global promotion, the multiplier accumulates: 1st timeout → 90s quarantine, 2nd → 180s, 3rd → 270s, 4th → 360s
- Do not revert these to 30s or remove `transient` from `isGlobalModelFailure` — that re-introduces the waterfall slowdown

## Companion fix
`phase-executor.ts` now calls `storage.touchLastPhaseCompleted(ctx.sessionId)` on every `passed` phase result (fire-and-forget). This keeps the watchdog stall detector fed throughout execution, not just at synthesis/finalization.
