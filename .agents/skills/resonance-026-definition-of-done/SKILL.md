---
name: resonance-026-definition-of-done
description: Load to review whether a task is complete — the full checklist of what "done" means for any RESONANCE engineering task.
---

# RESONANCE Definition of Done

## Purpose
The authoritative checklist for task completion. A task is not done until every item on this checklist passes.

## When To Invoke
- Before claiming task complete
- When unsure whether all requirements have been met
- Before writing the completion report

## When Not To Invoke
- During implementation (use this at the end)

## Required Reading Before Action
- `replit.md` — TASK COMPLETION CHECKLIST
- `resonance-engineering-os/10_COMPLETION_REPORT_TEMPLATE.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md` — confidence assessment guide

## Relevant Files To Inspect
- N/A — this is a process skill

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | None — this is a process/review skill |
| SAFE TO MODIFY | None |
| READ ONLY | Task completion template, this checklist |
| REQUIRES HUMAN APPROVAL | Any change to what "done" means — this is constitution-level |

## Core Invariants (Definition of Done)

### Pre-Implementation (all must be completed before coding)
- [ ] Entire task read before coding (no skimming, no stopping early)
- [ ] Constitution read (`replit.md`, `01_ENGINEERING_CONSTITUTION.md`)
- [ ] Task-referenced governance documents read
- [ ] Dependency analysis completed
- [ ] Root-cause analysis completed (for bug fixes)
- [ ] Call graph reviewed for every function changed
- [ ] Architectural impact review completed
- [ ] File ownership table identified and respected

### Implementation
- [ ] Only owned files modified
- [ ] No opportunistic cleanup
- [ ] No unrelated refactors
- [ ] No compiler suppressions (`@ts-ignore`, `@ts-expect-error`, broad `any`)
- [ ] No special-casing of fixture inputs or known test strings
- [ ] No fabricated results or verification status

### Post-Implementation (Verification Hierarchy)
- [ ] Level 1: `npx tsc --noEmit` exits 0
- [ ] Level 2: Owned unit tests all pass
- [ ] Level 3: Integration tests pass (if applicable)
- [ ] Level 4: Regression test simulates old failure mode and passes
- [ ] Level 5: Relevant golden cases pass or explicitly noted as pending with reason
- [ ] Level 6: Benchmark comparability impact assessed (do NOT run without authorization)
- [ ] Level 7: Documentation updated
- [ ] Level 8: Completion report written

### Completion Report (all required)
- [ ] Verdict stated (COMPLETE / PARTIAL / FAILED)
- [ ] Confidence assessment with High/Medium/Low and evidence
- [ ] Root causes fixed documented
- [ ] Files changed listed with ownership match
- [ ] Interface contract review completed (8 questions answered)
- [ ] Tests run with exit codes documented
- [ ] Golden cases status
- [ ] Branch contamination check result
- [ ] Assumptions documented
- [ ] Future task discoveries documented
- [ ] Deferred items documented
- [ ] Rollback command provided
- [ ] Benchmark comparability impact stated

## Downstream Consumers
- **Task approval** — completion report is reviewed against this checklist
- **Future agents** — completion report provides context for follow-on tasks
- **Operator awareness** — deferred items and discoveries feed the backlog

## Implementation Rules
- If ANY item on the pre-implementation checklist is incomplete, stop and complete it before coding
- If ANY post-implementation item fails, fix it before claiming completion
- PARTIAL is an acceptable verdict — but it requires documenting exactly what was not completed and why
- Low confidence on ANY dimension means the task is at most PARTIAL
- Every claim of the form "I read file X," "I ran check Y," "tests passed," or "task complete" must carry attached evidence: a line-cited quote from the file being claimed as read, or the actual raw command output and exit code for a check being claimed as run. A claim made without attached evidence is treated as unverified — not assumed true — by anyone reviewing this checklist, including the QA reviewer in resonance-057.
- No task may be marked COMPLETE, or considered mergeable, without a freshly-executed, independent verification pass performed via resonance-057 (Post-Completion QA). This is a mandatory, blocking gate, not an optional or discretionary step — see resonance-057 for the required procedure.
- The `validation` skill's independently re-runnable, named CI-style checks (real exit codes, real logs) are the canonical source of truth for test/typecheck evidence. A prose description of "it passed" is never sufficient on its own — attach the real output.

## Verification Hierarchy
```
This skill IS the verification hierarchy checklist.
Verify every level in order. Do not skip.
```

## Common Wrong Fixes

❌ **Claiming COMPLETE when `npx tsc --noEmit` has not been run**
Compilation is Level 1 of the verification hierarchy. It is not optional. TypeScript errors in "non-critical" files still indicate an incomplete task.

❌ **Claiming COMPLETE without a regression test for the bug fix**
A bug fix without a regression test is incomplete. Future changes may re-introduce the bug with no detection mechanism.

❌ **Claiming High confidence without test evidence**
High confidence requires verification by test, tsc, and code review. "I read the code and it looks right" is Medium confidence, not High.

❌ **Not rebasing before final test run**
Tests that pass pre-rebase may fail post-rebase due to conflicts with merged changes. The final test run must be post-rebase.

❌ **Omitting the confidence assessment from the completion report**
The confidence assessment is mandatory. It tells the next engineer which parts of this work are trustworthy and which need additional verification.

## Forbidden Shortcuts
- Do not skip the pre-implementation analysis phase
- Do not claim completion without a completion report with confidence assessment

## Completion Checklist
This skill IS the checklist. Use it.

## Completion Report Requirements
Use `resonance-engineering-os/10_COMPLETION_REPORT_TEMPLATE.md` exactly, including the Confidence Assessment section.
