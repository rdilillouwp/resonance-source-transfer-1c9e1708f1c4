---
name: resonance-044-debugging-procedure
description: Load when systematically debugging a runtime failure, production issue, or test failure.
---

# RESONANCE Debugging Procedure

## Purpose
Governs systematic debugging: how to isolate failures, read logs, use the ECPE pipeline error flag, and avoid grinding without progress.

## When To Invoke
- Investigating a runtime failure
- Debugging a test failure
- Investigating a post-deploy issue

## When Not To Invoke
- For proactive code review (see resonance-027)

## Required Reading Before Action
- `resonance-engineering-os/03_ARCHITECTURE_HANDBOOK.md` — data flow
- `.agents/memory/ecpe-exception-surfacing.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md` — Steps 1–3 (understand invariant, identify consumers, search update sites)

## Relevant Tools
```bash
# Check schema health on startup
# (Read server startup logs)

# Publication invariant check
npx tsx scripts/post-deploy-null-terminal-audit.ts

# Type check
npx tsc --noEmit

# Run specific test
npx vitest run --config vitest.unit.config.ts --reporter verbose <test-file>

# Search logs
grep -rn "ERROR\|Exception\|failed" /tmp/logs/ 2>/dev/null | head -50
```

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | The file containing the root cause (identified after debugging) |
| SAFE TO MODIFY | Nothing until root cause confirmed |
| READ ONLY | All files during debugging phase |
| REQUIRES HUMAN APPROVAL | Any change to production DB state as part of debugging |

## Core Invariants
1. Do NOT modify code without first identifying root cause
2. "Trying things and seeing" without a hypothesis is wasteful — check memory first
3. ECPE errors are in `ecpePipelineError` flag in adaptiveIntelligence — check before assuming synthesis failed
4. `finalizing` sessions that never complete → migration 0076 may not be applied (cross-process finalization race)
5. Schema health failure on startup → new table/column not added to `REQUIRED_TABLES`/`REQUIRED_COLUMNS`

## Debugging Sequence
```
1. READ ERROR: Read the error message completely — not just the first line
2. LAST SUCCESS: Identify the last successful state (what was different?)
3. DELTA: Identify what changed between last success and current failure
4. HYPOTHESIS: Form a specific, falsifiable hypothesis
5. VERIFY: Verify the hypothesis with a targeted search or test (not a code change)
6. FIX: Fix only the confirmed root cause
```

## Downstream Consumers
- **Bug fix quality** — debugging to root cause prevents symptom patches
- **Time to resolution** — systematic debugging prevents grinding without progress
- **Memory** — debugging findings inform future tasks via memory files

## Required Search Procedure
```bash
# Start with the error stack trace — find the throw site
grep -rn "errorMessage\|Error:" server/lib/runtime/ | head -10

# Check memory for known issues matching this pattern
cat .agents/memory/MEMORY.md | grep -i "keyword"

# Confirm hypothesis by checking the relevant invariant
grep -n "functionName\|flagName" server/lib/runtime/ | head -10
```

## Implementation Rules
- Never modify code to "see if it helps" — form hypothesis first
- Check `.agents/memory/MEMORY.md` before starting — the issue may be documented
- Trust current code over memory when they conflict — memory can be stale
- A confirmed root cause is one that explains the failure and can be verified by a test

## Verification Hierarchy
```
Level 1 — HYPOTHESIS VERIFICATION: Root cause confirmed by grep/test before any code change
Level 2 — COMPILATION: npx tsc --noEmit → exit 0 after fix
Level 3 — REGRESSION TEST: New test reproduces old failure → now passes
Level 4 — INTEGRATION TEST: Full session flow → no regression
Level 5 — N/A
Level 6 — N/A
Level 7 — MEMORY UPDATE: Record finding if it reveals a non-obvious constraint
Level 8 — COMPLETION REPORT: Debugging sequence, hypothesis, verification method, root cause
```

## Common Wrong Fixes

❌ **Modifying code without identifying root cause**
Changing code to "see if it helps" shifts symptoms without addressing root cause. The bug moves rather than disappears — and may become harder to find.

❌ **Assuming schema health failure means the migration wasn't applied**
Schema health failure can also mean `REQUIRED_TABLES` wasn't updated. Check the schema-health file and the actual DB state before assuming the migration is missing.

❌ **Assuming a session stuck in `finalizing` is a code bug**
Sessions stuck in `finalizing` after restart may be a cross-process race that migration 0076 prevents. Check whether 0076 is applied before writing any code.

❌ **"Trying things" without a falsifiable hypothesis**
Each "try" takes time and introduces risk. A hypothesis must be: specific, falsifiable, and verifiable without a code change (grep, test, log inspection). Only write code after the hypothesis is confirmed.

❌ **Not checking memory before debugging**
Many failures have been seen before and documented in memory. A 30-second memory scan can save an hour of debugging.

## Forbidden Shortcuts
- Do not modify code without a confirmed root cause hypothesis
- Do not skip memory check before debugging

## Completion Checklist
- [ ] Root cause confirmed before fix applied
- [ ] Fix targets root cause (not symptoms)
- [ ] Hypothesis was verified, not assumed
- [ ] Memory updated if new non-obvious constraint discovered

## Completion Report Requirements
Document the debugging sequence: hypothesis, verification method, confirmed root cause.
