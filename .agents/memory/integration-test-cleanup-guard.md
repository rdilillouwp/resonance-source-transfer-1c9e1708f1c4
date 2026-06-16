---
name: Integration test crash-recovery cleanup must exclude in_progress sessions
description: Crash-recovery cleanup in setup-integration.ts must filter out in_progress sessions; research-data-service must be mocked in full-protocol-suite.test.ts
---

## Rule 1 — Cleanup query must exclude in_progress sessions

The crash-recovery cleanup query in `tests/integration/setup-integration.ts` MUST include:

```sql
AND s.status != 'in_progress'
```

**Why:** Without this filter, the cleanup deletes sessions that are currently being processed by concurrent test runs. This causes FK violations in `audit_logs`, `phase_executions`, and related tables when those sessions try to write after the parent row has been deleted. The failures are non-deterministic and hard to reproduce.

## Rule 2 — Mock research-data-service in full-protocol-suite.test.ts

`tests/integration/full-protocol-suite.test.ts` MUST mock `research-data-service` to prevent real HTTP calls.

**Why:** The research-data-service makes live HTTP calls to external research APIs during protocol execution. In test environments, these calls either time out (flaky) or succeed with real data (causing FK violations when the session is cleaned up before the research-data write completes). Mock the service to return a deterministic empty result.

**How to apply:**
```typescript
jest.mock('../../../server/lib/research-data-service', () => ({
  fetchResearchData: jest.fn().mockResolvedValue([])
}));
```
