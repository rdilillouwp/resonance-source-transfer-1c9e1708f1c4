---
name: Route-profile baseline must re-regen after every code edit that shifts lines
description: Any line insertion anywhere in a file that contains routeProfile reads shifts all downstream line numbers and breaks the baseline; re-run --write after each edit.
---

## Rule
Re-run `npx tsx scripts/audits/route-profile-precedence-scan.ts --write` after **every code edit** to any file that contains `routeProfile` references (or any file above such reads in the same file). Even a single +1 line insertion (e.g., a comment added to routes.ts or canonical-publication-decision.ts) invalidates all downstream line numbers in the baseline.

**Why:** The audit test compares file+line+context tuples exactly. Line numbers shift immediately. Each unreviewed re-gen will fail CI.

## How to apply
- After any edit to routes.ts, phase-controller.ts, finalization-gate.ts, canonical-publication-decision.ts, or any file with routeProfile reads: regen the baseline
- Use `npx vitest run tests/unit/audits/route-profile-precedence.test.ts` to verify before restarting readiness
- Commit the re-gen as a separate commit so it's clearly labeled as "drift-correct after X"
- answer-discard-sites.json has a similar sensitivity — re-run context-refresh script after large edits to persist-terminal-outcome.ts or finalization-gate.ts
