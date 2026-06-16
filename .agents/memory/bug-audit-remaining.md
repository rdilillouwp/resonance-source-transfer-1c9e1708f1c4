---
name: Multi-sweep bug audit — remaining unfixed issues
description: 11-sweep audit fixed 55+ of 72 bugs. 8 remain unfixed by design or scope. 9 confirmed false positives.
---

## Unfixed Issues (8) — Do Not Attempt Without User Authorization

| ID | Description | Reason Not Fixed |
|----|-------------|-----------------|
| C3/H26 | NORMALIZATION_UNKNOWN retry loop | Risky — could introduce infinite retry under provider failure |
| C4 | Credit double-spend (narrow race window) | Narrow race; full fix requires grantReward transaction refactor |
| H9/H10 | Phase classification complexity | Architectural — requires rethinking phase taxonomy |
| H15 | lockedRouteFamily not used in DG budget calculation | Medium blast radius; DG budget logic is complex |
| H21 | Cache timing non-determinism | Inherent to in-process caching with concurrent requests |
| M9 | purgeSession transaction length (too long) | Requires pagination refactor of purge logic |

**Why kept unfixed:** Each of these was evaluated and explicitly NOT fixed due to risk, scope, or architectural complexity. Do not fix them as a side-effect of another task — they require dedicated scoping and user authorization.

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
