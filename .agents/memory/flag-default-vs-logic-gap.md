---
name: Flag-gated enforcement tasks: check the default, not just the logic
description: When a task asks to "verify/complete" an enforcement change behind a dedicated flag, the enforcement logic can already be correct while the flag's default value is the actual unmet requirement.
---

## The pattern

A task can specify: implement fail-closed enforcement X, ship it behind a
dedicated flag, default the flag OFF until a pre-launch backtest report is
produced and reviewed. It is easy to verify the enforcement logic (call-graph
it, confirm it fires, confirm no bypass) and conclude the task is done —
while never checking whether the flag's actual default in
`feature-flags.ts` matches what the task requires.

**Why:** in one observed case the enforcement logic
(`extractTrustInputsFromAI` treating `verification_status: "unverified"`
the same as `"failed"` for certification purposes) was already fully
implemented and wired through the single shared chokepoint. The only actual
gap was that the flag governing it defaulted to `true` in code, silently
shipping the stricter behavior in every environment without the required
backtest gate. This is a one-line diff but is the entire point of the task —
missing it means the task is not done even though 95% of the engineering
looks complete.

**How to apply:** when a task requires a flag to default OFF pending review,
explicitly grep the flag's resolution in `feature-flags.ts` (or wherever the
env-var fallback lives) and confirm the literal boolean default, not just
that the flag exists and gates the logic correctly. Do this even when the
call-graph analysis for the enforcement logic itself comes back clean —
"logic is correct" and "flag default matches the task's rollout
requirement" are two separate, independently-verifiable claims.
