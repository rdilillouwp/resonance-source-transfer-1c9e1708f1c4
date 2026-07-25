---
name: Accepted Risks Register
description: Two formally accepted architectural risks in .agents/governance/accepted-risks.md — C4 credit double-spend and M9 purgeSession TX-2 lock span. NON_IMPACTING closures also recorded there with code citations.
---

# Accepted Risks Register

**Why:** Four deferred architectural risks were confirmed non-impacting (C3/H26, H9/H10, H15, H21). Two were accepted as risks (C4, M9). The governance file has line-cited code evidence for each closure.

## Non-Impacting Closures (code-cited)

| ID | Key Evidence |
|----|-------------|
| C3/H26 | `absolute-decision-enforcer.ts` line 2330 — function-level `return`, not a retry trigger |
| H9/H10 | `phase-classification.ts` lines 196-201 — fail-closed REQUIRED_ENFORCEMENT_PHASE default; lines 976-986 — startup throw for unknown phases |
| H15 | `execution-governor.ts` lines 1922-1952 — resolveCanonicalRouteAuthority; `phase-executor.ts` line 318 — resolveRouteProfilePrecedence |
| H21 | `phase-controller.ts` lines 830-837 — _sessionInFlightPhases Set blocks concurrent same-phase execution within session |

## Accepted Risk Items

**AR-001 (C4):** `server/storage.ts` line 3880 (`prepareNewRun`) checks balance inside a TX but deducts OUTSIDE via `deductAccountRun` (line 3815). Floor guard prevents negative balances. Fix path: SELECT FOR UPDATE inside prepareNewRun TX, deduct inside same TX.

**AR-002 (M9):** `purgeSession` already split into 4 TXs. TX-2 holds row locks only for target session rows. Fix path: FK cascade → collapse TX-2 to single DELETE FROM sessions.

## How to apply

- Any modification to `prepareNewRun` or credit deduction must be aware of the AR-001 race window. The proper fix requires SELECT FOR UPDATE.
- Any new child table in purgeSession must be added to TX-2 or given a cascade FK.
- Full governance record at `.agents/governance/accepted-risks.md`.
