---
name: Psych-shadow-safe locked route family resolver
description: Invariant and fix for the psych shadow lock that contaminated synthesis, delivery gate, and CPA for non-PAR sessions in official benchmarks.
---

# Psych-Shadow Contamination Fix — Permanent Invariant

## The Rule

`lockedRouteFamily` from the AI blob MUST NEVER be consumed raw at route-sensitive enforcement points. Always call `resolvePsychShadowSafeLockedRouteFamily()` first.

**Four enforcement points — all fixed (Task #2730):**
1. `synthLockedRouteFamily` in phase-controller.ts (synthesis entry)
2. `_deliverySafeLockedFamily` at delivery gate call in phase-controller.ts
3. `lockedRouteFamilyFromAI` in canonical-publication-decision.ts (CPA)
4. `resolveCanonicalPublication` call in phase-controller.ts now passes `routeFamily: session.routeFamily`

## Why

The psych shadow relevance block (routes.ts) writes `lockedRouteFamily="personal_advisory_reflection"` + `psychLockedRouteShadowOnly=true` as an OBSERVATIONAL signal — it scored psych relevance but added ZERO psych phases to the execution plan. This shadow lock contaminated:
- Synthesis: PAR output template applied to decision_ethics sessions
- Sharpening: isHighStakesFamily=false, high-stakes enforcement disabled
- Delivery gate: isEthicsRoute=false, ethics-refusal check skipped
- CPA: isNonDecisionAdvisory=true, session mis-routed to advisory certification path

**Root cause of official benchmark failures F-05 through F-09** (run control-20260803T231236Z-94ea65ee).

## How the Resolver Works

`resolvePsychShadowSafeLockedRouteFamily(ai, dbRouteFamily, routeProfile)` in `server/lib/runtime/phase-classification.ts`:

1. **Fast path**: if `lockedRouteFamily` is not PAR, return it unchanged.
2. **Defense 1** (explicit, new sessions): `ai.psychLockedRouteShadowOnly === true` → return `dbRouteFamily ?? routeProfile ?? null`.
3. **Defense 2** (structural, older sessions): `dbRouteFamily` is non-null and non-PAR → same return path.
4. **Genuine PAR**: both defenses absent → return raw PAR lock.

## How to Apply

Any new call site that reads `ai.lockedRouteFamily` for route-sensitive logic must use this resolver instead of reading the field directly. The function signature:

```typescript
resolvePsychShadowSafeLockedRouteFamily(
  ai: { lockedRouteFamily?: unknown; psychLockedRouteShadowOnly?: unknown },
  dbRouteFamily: string | null | undefined,  // session.routeFamily DB column
  routeProfile: string | null | undefined,   // session.routeProfile fallback
): string | null
```

The `dbRouteFamily` parameter MUST be `session.routeFamily` (the DB column), not `ai.routeFamily` (which doesn't exist) or `routeProfile`.

**Why:** `session.routeFamily` is written by the DRA classifier and is authoritative for decision route sessions. Advisory/general sessions have `null` there — that's the correct structural signal that proves a non-null PAR lock might be genuine.

## Related Audit Baselines Updated

After this fix, the following baselines were regenerated:
- `tests/unit/audits/route-profile-read-sites.json` (--write, +72 net lines)
- `tests/unit/audits/answer-discard-sites.json` (Python remap, 59 entries shifted)
- `tests/unit/audits/route-profile-reviewed-exceptions.json` (+2 entries for phase-classification.ts:400 parameter reads, category=precedence-pattern-not-regex-recognized)

## ECRE Timeout Fix (also Task #2730)

After the ECRE 60-second timeout, a new terminal-state check was added:
- After `ECRE_TIMEOUT_MESSAGE` catch: read fresh session status
- If session is in any terminal set (knowledge_gap, withheld, failed, hardlocked, etc.) → emit `phase_9b_aborted_terminal_during_ecre` event, return FAILED signal
- Prevents illegal `knowledge_gap → in_progress` transition in the main phase loop

## Other Fixes in Same Batch

- F-12: `gemini-1.5-flash` → `gemini-2.0-flash-001` in judge-smoke + removed from registry priority waterfall
- F-13: Round-robin invite code assignment replaced with durable lease pool (`_acquireInviteCode`/`_releaseInviteCode`) in collect-control-pairs.ts
- F-14: Pilot gate Gate #2 message now sub-classifies withheld-zero-phases vs attribution-parser-broken
- D-01: Production session 2968 force-failed via admin API (freed BENCH-OC1)
