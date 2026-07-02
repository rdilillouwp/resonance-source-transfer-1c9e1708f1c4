---
name: lockedRouteFamily must override routeProfile in ALL enforcement points
description: session.routeProfile is stamped pre-governor and can be stale; lockedRouteFamily (from adaptiveIntelligence) is the governor-locked authoritative route; every route-family-specific enforcement check must prefer lockedRouteFamily.
---

## Rule

Wherever code branches on a route-family value to apply route-specific enforcement (ethics contract, refusal check, quality gates, resolver flags), it must read `adaptiveIntelligence.lockedRouteFamily` as primary and fall back to `session.routeProfile` only when `lockedRouteFamily` is null.

**Why:** `session.routeProfile` is stamped early in the request lifecycle (before the governor runs) and can carry a legacy value like `"decision_ethics_tradeoff"` even after the governor reclassifies the session to `"personal_advisory_reflection"`. Using the stale `routeProfile` causes ethics-specific contracts (6-section structure, MIN_ETHICS_OUTPUT_LENGTH, `containsEthicsRefusal`) to fire on output that was generated for a completely different route family, blocking delivery.

**How to apply:** For every `if (routeProfile === "decision_ethics_tradeoff")` or `if (session.routeProfile === "decision_ethics_tradeoff")` branch, rewrite as:

```typescript
const _effectiveFamily = (ai.lockedRouteFamily as string | null) ?? session.routeProfile;
const isEthicsRoute = _effectiveFamily === "decision_ethics_tradeoff";
```

Or for the delivery-gate call site (which receives a flat `routeProfile` param):

```typescript
routeProfile:
  (typeof deliveryAI.lockedRouteFamily === "string" && deliveryAI.lockedRouteFamily.length > 0
    ? (deliveryAI.lockedRouteFamily as string)
    : null) ||
  (deliveryAI.routeProfile as string | null) ||
  (deliverySession?.routeProfile as string | null) ||
  null,
```

## Sites fixed (eth-02 hardlock fix)

| File | Location | Fix |
|------|----------|-----|
| `final-answer-resolver.ts` | `isEthicsRoute` (~L1575) | `routeProfile === "decision_ethics_tradeoff" && lockedRouteFamily !== "personal_advisory_reflection"` |
| `final-answer-resolver.ts` | `tryNonDecisionPersonalAdvisoryRecovery` (~L1218) | Accepts `lockedRouteFamily === "personal_advisory_reflection"` as trigger |
| `phase-controller.ts` | `predictVerifiedPhaseRescue` | Passes `lockedRouteFamily`; ethics block exempts PAR |
| `phase-controller.ts` | gate-fail `isMissingOutputOnPersonalAdvisory` | Prevents `structurallyIncoherent=true` for null synthesis on PAR session |
| `phase-controller.ts` | `runDeliveryGate` call (~L5062) | `routeProfile: lockedRouteFamily \|\| routeProfile \|\| ...` |
| `finalization-gate.ts` | `isEthicsRoute` (~L3091) | `(_finGateLockedFamily ?? sessionRouteProfile) === "decision_ethics_tradeoff"` |

## Live trace confirmation (MUTATION_TRACE run — rel-01/02/03/car-02)

Directly observed in 7/7 session traces (31141–31147):
- `ADES_runAdesEnforcement`: reads `routeProfile=decision` → `isDecisionForAdes=true` on ALL PAR sessions; runs `HIGH_STAKES_CONSTRAINED_DECISION` mode on PAR content; passes with zero text changes
- `runDeliveryGate`: receives `isDecisionSession=true` (from legacy `routeProfile=decision`) + `isHardlocked=true` (from REQUIRED-phase enforcement gate failure) → blocks ALL 4 fixtures
- Synthesizer guards (`applyHardOverrideLayer`, `applyDecisionQualityGuards`): correctly blocked by PAR route guard reading `lockedRouteFamily` — these are NOT the mutation source
- `rel-01` → withheld; `rel-02/03/car-02` → advisory (rescue path differential)

**ADES fix site:** `isDecisionForAdes` classification in `phase-controller.ts` must use `lockedRouteFamily` not `routeProfile`  
**Delivery gate fix site:** `isDecisionSession` in `runDeliveryGate` must resolve via `lockedRouteFamily ?? routeProfile`

## Gate-fail V2 architecture note

In V2 mode (`AUTHORITATIVE_SYNTHESIS_STATE_V1=true`), the gate-fail block returns at line 5634 WITHOUT calling `persistTerminalOutcome`. The gate-fail resolver's advisory output is NOT persisted in V2 mode. The actual delivery path requires synthesis to SUCCEED so the delivery gate PASSES, and `persistTerminalOutcome` runs on the gate-passed path. Fixes to the gate-fail resolver are defense-in-depth only; the primary unblock must happen upstream (delivery gate + finalization gate).

## Hard-override and decision-stack guard (EI scoring fix)

`applyHardOverrideLayer` and `applyIntegratedDecisionStack` in `final-answer-synthesizer.ts`
were not guarded for route family. They fired on any `isDecisionalShape(questionShape)` input,
which includes personal advisory prompts ("Should I forgive my friend?"). This contaminated
personal advisory output with `WHERE MY REASONING BREAKS:`, `WHAT THIS SYSTEM DID DIFFERENTLY:`,
`USER'S ORIGINAL QUESTION:` (verbatim), and empty `NEXT 3 ACTIONS:` sections.

**Fix pattern** (at the call site, ~line 7715):
```typescript
const _isPersonalAdvisoryRoute =
  lockedRouteFamily === "personal_advisory_reflection" ||
  (lockedRouteFamily == null && routeProfile === "personal_advisory_reflection");
if (!_isPersonalAdvisoryRoute && isDecisionalShape(questionShape)) {
  // hard override + decision stack
}
```

**Symptom:** EI judge scores of 2-3 from Claude Haiku on rel-* and car-* fixtures.
**Root cause:** Decision-format template leaked into personal advisory output.

## Still NOT universal (confirmed 2026-07-02 audit)

Beyond the DG budget cap (`execution-governor.ts:1537`) and the sites listed above, these read `routeProfile` directly with no `lockedRouteFamily` precedence check — same failure shape, never fixed: `delivery-gate.ts:467,506` (OR-fallback to stale `routeProfile`, not precedence), `deep-shield.ts:1052`, `constraint-selection-engine.ts:1094,1167` (PAR constraint logic), `emergence-detector.ts:123,128,180,269` (no lockedRouteFamily check at all), `executors/phase-executor.ts:305,309`. Treat "lockedRouteFamily is authoritative everywhere" as unverified until these are fixed — do not assume this rule is fully applied just because some sites are correct.
