---
name: Organization credit balance access pattern
description: Organization type from listOrganizations() doesn't expose creditBalance — use getOrganizationSubscriptionStatus for live ledger balance
---

## Rule
`Organization` (returned by `listOrganizations()` or `getOrganization()`) does NOT include a `creditBalance` field.

To get an org's live credit balance from the ledger, call:
```ts
const orgStatus = await storage.getOrganizationSubscriptionStatus(orgId);
const balance = orgStatus?.creditsBalance ?? 0;
```

This internally calls `getApiCreditsBalance(orgId)` which sums the `credits_ledger` table.

**Why:** `credit_balance` is on the `organizations` schema column but not exposed on the ORM type returned by the storage methods — the Drizzle select doesn't join it. The `getOrganizationSubscriptionStatus` method is the canonical way to get both org metadata + live credit balance.

**How to apply:** Any route that needs to check credits before granting access or before charging overage must use `getOrganizationSubscriptionStatus`, not `myOrg.creditBalance`.
