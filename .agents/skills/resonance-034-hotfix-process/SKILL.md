---
name: resonance-034-hotfix-process
description: Load when implementing a hotfix for a production issue requiring immediate resolution.
---

# RESONANCE Hotfix Process

## Purpose
Governs the hotfix process: how to triage, fix, and deploy urgent production issues while maintaining safety guarantees.

## When To Invoke
- A critical production bug requires immediate fix
- A security vulnerability is confirmed in production
- Publication invariant violation detected in production

## When Not To Invoke
- For non-urgent fixes (use normal task process)

## Required Reading Before Action
- `replit.md` — constitution still applies even in hotfix
- `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md` — root cause analysis applies in hotfix

## Relevant Files To Inspect
- The file(s) identified as root cause during triage

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | The specific file(s) containing the root cause |
| SAFE TO MODIFY | Minimal change only — hotfix is not a refactor opportunity |
| READ ONLY | All other files |
| REQUIRES HUMAN APPROVAL | Any hotfix that touches patent-critical architecture; any security hotfix with user data impact |

## Core Invariants
1. Even hotfixes must: (a) identify root cause, (b) write regression test, (c) run `tsc --noEmit`, (d) produce completion report
2. Hotfixes must not skip the ownership rule — only owned files may be modified
3. Security hotfixes (XSS, IDOR, SSRF) are P0 — never deferred, must be fixed immediately
4. Post-hotfix: run publication invariant check to confirm no state was corrupted
5. Minimal change only — hotfix is not an opportunity for additional improvements

## Hotfix Sequence
```
1. TRIAGE: Confirm bug, identify severity (P0/P1/P2), identify root cause
2. FIX: Minimal change only — no opportunistic cleanup
3. TEST: Regression test + npx tsc --noEmit
4. DEPLOY: Standard deployment sequence (abbreviated for P0)
5. VALIDATE: Post-deploy publication invariant check + smoke test
```

## Downstream Consumers
- **Production users** — hotfix directly impacts their experience
- **Publication state integrity** — hotfix must not corrupt publication state
- **Regression detection** — hotfix regression test must be in the permanent test suite
- **Audit trail** — hotfix is documented in completion report

## Required Search Procedure
```bash
# Identify root cause — read the relevant file
grep -rn "errorPattern" server/lib/runtime/ | head -10

# Confirm no collateral impact
npx tsc --noEmit 2>&1 | head -20

# Run publication invariant check after fix
npx tsx scripts/post-deploy-null-terminal-audit.ts
```

## Implementation Rules
- Minimal change only — absolute minimum to fix the root cause
- Root cause removed, not symptom patched
- Regression test must be written even under urgency
- `npx tsc --noEmit` must pass even under urgency

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0 (required even in P0)
Level 2 — REGRESSION TEST: New test simulates failure mode → passes
Level 3 — UNIT TESTS: npx vitest run --config vitest.unit.config.ts → all pass
Level 4 — INTEGRATION TESTS: If applicable → pass
Level 5 — N/A (benchmarks never run as hotfix verification)
Level 6 — N/A
Level 7 — POST-DEPLOY: Publication invariant check → PASS
Level 8 — COMPLETION REPORT: Root cause, fix, regression test, post-deploy result
```

## Required Documentation Updates
- If hotfix changes an invariant, update the relevant skill file
- Post-hotfix completion report is required

## Common Wrong Fixes

❌ **Patching the symptom instead of the root cause**
Changing a test assertion so it passes, adding a null check without understanding why null occurs, or adding a try-catch to silence an error — these are symptom patches. The root cause invariant is still violated.

❌ **Skipping the regression test in urgency**
The urgency of a hotfix is exactly why a regression test is mandatory. Without it, the hotfix can be regressed silently by any subsequent change.

❌ **Taking the opportunity to "improve nearby code" while in the file**
A hotfix is not a refactoring session. Every change outside the minimal fix introduces risk. Record improvements in Future Task Discoveries.

❌ **Not running post-deploy invariant check**
A hotfix to finalization, synthesis, or publication state logic may corrupt existing sessions. The invariant check confirms this did not happen.

❌ **Claiming P0 exempts from `npx tsc --noEmit`**
TypeScript errors in a P0 hotfix produce a broken deployment. `tsc --noEmit` takes 10 seconds. It is never skippable.

## Forbidden Shortcuts
- Do not skip regression test
- Do not skip `npx tsc --noEmit`
- Do not patch symptom without removing root cause

## Completion Checklist
- [ ] Root cause identified and removed
- [ ] Regression test written
- [ ] `npx tsc --noEmit` exits 0
- [ ] Deployment validated
- [ ] Publication invariant check passes after deploy

## Completion Report Requirements
Document root cause, fix, regression test, and post-deploy validation result.
