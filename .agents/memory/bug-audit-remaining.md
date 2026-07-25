---
name: Multi-sweep bug audit — remaining unfixed issues
description: 11-sweep audit fixed 55+ of 72 bugs. Task #2476 resolved the 6 deferred items (NON_IMPACTING or ACCEPTED_RISK). 9 confirmed false positives.
---

## Previously Deferred Issues — Now Closed by Task #2476

All 6 previously-deferred items were investigated and formally classified:

| ID | Description | Final Classification |
|----|-------------|---------------------|
| C3/H26 | NORMALIZATION_UNKNOWN retry loop | **NON_IMPACTING** — line 2330 is a function-level return, not a retry trigger |
| C4 | Credit double-spend (narrow race window) | **RESOLVED** — AR-001 in .agents/governance/accepted-risks.md; atomicReserveAccountRun() single-TX fix; 10 deterministic tests in tests/unit/credit-atomicity.test.ts |
| H9/H10 | Phase classification complexity | **NON_IMPACTING** — fail-closed default + validateAndThrowOnUnknownPhaseRoute startup guard |
| H15 | lockedRouteFamily not used in DG budget | **NON_IMPACTING** — all 6 sites confirmed fixed by tasks #2304/#1995/#2358 |
| H21 | Cache timing non-determinism | **NON_IMPACTING** — Node.js single-thread eliminates concurrent-miss scenario |
| M9 | purgeSession transaction length | **ACCEPTED_RISK** — AR-002 in .agents/governance/accepted-risks.md; already split into 4 TXs |

None remain in deferred state.

## Confirmed False Positives (9)

| ID | Notes |
|----|-------|
| C2 | Not exploitable given surrounding guards |
| H1 | Guard structure prevents the scenario |
| H5 | Theoretical only — no live path |
| H27 | Duplicate of H28 |
| H28 | Acceptable by design |
| M6 | Non-issue in current execution model |
| M7 | Non-issue in current execution model |

Do not re-audit these as active bugs.
