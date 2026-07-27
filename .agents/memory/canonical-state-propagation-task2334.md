---
name: Canonical runtime state propagation scope
description: Task-scale mismatch — what was actually wired vs deferred for the six-canonical-object propagation architecture
---

Full "canonical state propagation" for all 6 objects (ProblemModel, ClaimRegistry, route family,
ConfidenceAssessment, AdversarialInputAssessment, phase-relevance escalation) with birth certs +
validators + audits is too large for one normal-effort session. Only route-family propagation
(route-detection/execution-governor/low-depth-classifier/evidence-grounding) and a partial
ClaimRegistry read-path in ecpe/pipeline-hook.ts got real wiring; confidence/adversarial/
phase-relevance-trace work and cross-phase-contradiction-referee.ts were left untouched.

**Why:** all new params were made optional/additive so tsc stays green and no session behavior
changes without a locked family — but this means "propagation" is only real where callers were
also updated to pass the value, which was not done everywhere the signature now allows it.

**How to apply:** before claiming this task "done" in a future session, check whether
runEcpeInterception's actual callers pass a real ClaimRegistry (they didn't as of this note), and
whether cross-phase-contradiction-referee.ts / decision-state.ts / final-answer-synthesizer.ts
were ever touched — they weren't.

## externalSignal propagation — RESOLVED (Task #2516)

`externalSignal` (AbortSignal for session abort/client disconnect) is now fully threaded for the
`advanceSession` execution path. See `optional-param-wiring-is-not-propagation.md` for the
complete end-to-end chain and the remaining `runSessionToCompletionInner` gap.
