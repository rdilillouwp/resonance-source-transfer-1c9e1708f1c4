---
name: CEA canary partial execution gap
description: CEA guard fires correctly but EXPO-MANAGER can converge with fewer phases than the collective plan registered — root cause and confirmed behavior.
---

# CEA Canary Partial Execution Gap

## The Rule
When running CEA-enabled sessions, expect `partial_phase_failure` when gpt-5 cascade delays exhaust the EXPO-MANAGER's execution group budget before all static-route phases are scheduled. The CEA guard correctly blocks synthesis in this case — this is correct behavior, not a bug.

## Why
The EXPO-MANAGER tracks dynamically-scheduled execution *groups*, while the COLLECTIVE-PLAN registers all phases from the static route at plan-seal time (via `buildAndSealExecutionPlan`). When the EXPO-MANAGER exhausts all currently-scheduled groups, its convergence gate fires and exits the phase loop — even if the collective plan has registered more phases that were never enqueued as groups.

CEA guard in `phase-controller.ts` around line 12820 correctly detects the mismatch (`_collectivePlanRuntime && _preSynthesisCollectiveSnapshot.status !== "complete"`) and routes to `applyFinalizationGate({ allowModelRecovery: false })` which produces advisory delivery via the durable delivery candidate path.

## How to Apply
- Do not treat `partial_phase_failure` cp.status as a CEA invariant failure — the guard functioned correctly.
- The actual CEA invariant is: "synthesis was blocked and fallback delivered." Check `synthesisSkippedReason === 'collective_plan_incomplete_before_synthesis'` + `deliveryState === 'delivered_advisory'` + answer ≥ 150 chars.
- Future fix opportunity: EXPO-MANAGER convergence gate should cross-reference the COLLECTIVE-PLAN's registered phase list before declaring convergence on sessions with an active plan.

## Session 42632 Evidence
- 36 planned phases, 7 completed (phase_1–6, phase_9)
- `[COLLECTIVE-PLAN] Session 42632: refusing full synthesis with 27 planned phase(s) incomplete`
- `deliveryState: delivered_advisory`, `answer_len: 8121 chars`
- `canonical_publication_decision_persisted` + `durable_delivery_candidate_persisted` audit events confirmed
