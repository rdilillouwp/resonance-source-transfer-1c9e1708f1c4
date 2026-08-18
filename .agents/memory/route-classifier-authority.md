---
name: route classifiers select output-contract metadata, not phase membership
description: Deterministic and LLM route classifiers may label the initial output contract; sealed collective-plan revisions own the contingent phase route.
---

# Route Classifier Authority Boundary

## Rule

`classifyRouteFamily(prompt, analysisType)` provides an initial deterministic output-contract label. The LLM route classifier is advisory telemetry. Neither result is authority to include, exclude, lock, remove, reorder, or veto a phase.

For a collective session, exact phase membership comes from the verified `collectivePhasePlan`. A successful phase may reveal newly material cognition. That discovery must advance the plan additively through the evidence-bearing `runtime_materiality` contract, issue a new collective seal, reissue the execution plan, and rebuild only the undispatched scheduler frontier.

## Stable versus contingent state

- Stable task identity: original user request.
- Stable output policy: backward-compatible `lockedRouteFamily` field and execution-plan route policy.
- Contingent cognition: collective plan membership/order for future work.
- Immutable history: completed/terminally disposed phase identities and results.
- Permitted mutation: additive future phases with evidence, dependency-safe order, a new seal, and audit lineage.
- Forbidden mutation: classifier-driven exclusion, deletion, reordering, or in-place seal mutation.

## Diagnostic procedure

When an output uses the wrong shell or quality policy, inspect the deterministic classifier, advisory LLM telemetry, and output-contract precedence.

When a phase is missing, unexpectedly skipped, or scheduled after closing work, trace:

1. `collectivePhasePlan` and `collectivePlanSeal`
2. `evaluateRouteAdaptation` runtime materiality evidence
3. `extendCollectivePhasePlan`
4. `executionPlan` reissue/hash/eligibility
5. the rebuilt pending phase groups
6. finalization coverage against the latest revision

Do not "fix" a missing phase by adding booleans to the LLM classifier or by changing route-family keyword weights. That grants a classifier the phase authority this architecture deliberately denies it.

## Historical note

Older diagnostics showed that static classification often equaled the persisted `lockedRouteFamily`. That observation described output-contract persistence only. It never proved that a prompt-time classifier should freeze the contingent phase graph for the rest of the session.
