---
name: Readiness contract-suite coverage
description: Required test discipline when changing current-head readiness semantics.
---

When changing current-head readiness behavior, search and run the complete contract suite that readiness itself invokes, not only hand-picked readiness tests.

**Why:** Source-inspection contracts may assert a former readiness responsibility that a redesign intentionally removes. A focused test set can pass while the required readiness gate still fails, preventing the intended downstream canary sequence.

**How to apply:** Before completing any readiness-orchestration change, run `npm run test:contracts` (or its current canonical equivalent) after updating every stale source-level assertion. Do not run a benchmark merely to discover this class of failure.