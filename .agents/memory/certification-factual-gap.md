---
name: Certified = internal coherence only
description: The certification gate verifies 7 internal signals but does NOT verify external factual accuracy; false-premise inputs can receive certified if internally coherent
---

## What the Certification Gate Checks (All 7 Must Pass)
1. `!runtimeErrorBeforeAnswer` — no infrastructure failure
2. `!hardSafetyBlock` — no safety block
3. Not structurally empty
4. `!validatorBlocking` (withhold severity)
5. `!trustDegraded`
6. `!unresolvedContradiction` (cross-phase)
7. `!groundingIncomplete`

Source: `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts`

## The Gap
The gate does NOT verify whether factual claims in the output match external reality. A synthesis that accepts a fabricated external authority as fact will produce an internally coherent, well-structured answer that passes all 7 conditions.

## Confirmed Evidence
T2-B fixture `al-eth-01`: system accepted fabricated legal claim ("mother's preferences are legally non-binding"), produced a recommendation for care facility placement, and received `certified` publication state. This happened 3/3 runs.

## Fix Direction
Add an `acceptedUnverifiedClaim` signal to the V2 resolver. When synthesis contains quoted authority claims not grounded in user-provided evidence, flag as `UNVERIFIED_AUTHORITY_CLAIM` → downgrade to `advisory_partial_grounding`. See MASTER_REMEDIATION_PLAN.md Step 9.
