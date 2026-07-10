---
name: resonance-048-completion-reports
description: Load when writing a task completion report — what to include, how to structure it, and what constitutes a valid report.
---

# RESONANCE Completion Reports

## Purpose
Governs the production of completion reports: required sections, how to document deferred items, and what makes a report valid.

## When To Invoke
- Before claiming any task is complete
- When asked to produce a completion report

## When Not To Invoke
- Mid-task (report is a post-task deliverable)

## Required Reading Before Action
- `resonance-engineering-os/10_COMPLETION_REPORT_TEMPLATE.md` — the template
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md` — Confidence Assessment section

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | Completion report files (written to `.local/downloads/`) |
| SAFE TO MODIFY | `.local/downloads/task-NNN-completion-report.md` |
| READ ONLY | Template (`resonance-engineering-os/10_COMPLETION_REPORT_TEMPLATE.md`) |
| REQUIRES HUMAN APPROVAL | None — report writing is always authorized |

## Core Invariants
1. A task is NOT complete until the completion report is produced
2. Reports go in `.local/downloads/` or `.local/reports/` — NOT in `resonance-engineering-os/` or source dirs
3. Each report must have a verdict: COMPLETE, PARTIAL, or FAILED
4. PARTIAL requires documenting exactly what was completed and what was not
5. Future Task Discoveries must list newly found bugs NOT fixed in this task
6. Branch contamination check must show every file in the ownership table
7. Every claim of "I read file X," "I ran check Y," "tests passed," or "task complete" must be paired with attached evidence — a line-cited quote from the file, or the actual raw command output and exit code. A claim without attached evidence is treated as unverified/false, not trusted, by any downstream reviewer.
8. The report alone does not make a task mergeable. Mandatory, blocking, independent QA via resonance-057 (Post-Completion QA) must also produce an APPROVED or CONDITIONAL verdict before merge — this is not discretionary.
9. Test/typecheck claims must cite the `validation` skill's independently re-runnable, named CI-style checks (real exit codes, real logs) as their evidence source. A prose claim of "it passed" without attached output is not acceptable.

## Required Sections (from template)
1. **Verdict** — COMPLETE / PARTIAL / FAILED
2. **Confidence Assessment** — Architecture / Behavior / Performance / Security + Unknowns + Evidence base
3. **Task summary** — one paragraph
4. **Root causes fixed** — list with evidence
5. **Files changed** — table with ownership match
6. **Interface contract review** — 8 questions answered
7. **Tests run** — with exit codes
8. **Golden cases status** — passed / pending with reason
9. **Branch contamination check** — `git diff --name-only main...HEAD` output
10. **Assumptions** — what was assumed as true
11. **Future task discoveries** — new bugs found but not fixed (severity + file + reason)
12. **Deferred items** — what couldn't be completed and why
13. **Rollback command** — exact command to undo deployment
14. **Benchmark comparability impact** — whether scores remain comparable

## Downstream Consumers
- **Task approval** — completion report is reviewed for verdict and confidence
- **Future agents** — Future Task Discoveries section feeds the work queue
- **Operators** — Rollback Command is the emergency recovery action
- **Audit trail** — completion reports form the historical record of work done

## Confidence Assessment Guide (from Protocol)
```
HIGH:   Verified by test + tsc + code review; no plausible failure mode remaining
MEDIUM: Verified by code inspection; no known failure mode but test coverage incomplete
LOW:    Analysis only; no test verification; plausible failure mode exists

Low confidence on any dimension → PARTIAL verdict (not COMPLETE)
```

## Required Search Procedure
```bash
# Get branch contamination check
git diff --name-only main...HEAD

# Get test results
npx vitest run --config vitest.unit.config.ts 2>&1 | tail -5

# Get tsc result
npx tsc --noEmit 2>&1 | tail -5
```

## Implementation Rules
- Write the report to `.local/downloads/task-NNN-completion-report.md`
- Never commit completion reports to tracked source directories
- If PARTIAL: be precise — "Completed items 1–7, deferred item 8 because X"
- Future Task Discoveries: severity, file, reason current task cannot fix

## Verification Hierarchy
```
Level 1 — TEMPLATE ADHERENCE: All 14 sections present
Level 2 — ACCURACY: Every claim backed by evidence (test output, grep, tsc output)
Level 3 — CONFIDENCE: Each dimension rated High/Medium/Low with justification
Level 4 — VERDICT CONSISTENCY: COMPLETE requires all items done + High confidence
Level 5 — FUTURE TASK QUALITY: Each discovery has severity, file, and reason
Level 6 — BRANCH CHECK: git diff output shows only owned files
Level 7 — ROLLBACK: Command is specific and executable
Level 8 — PLACEMENT: Report is in .local/downloads/ (not source)
```

## Common Wrong Fixes

❌ **Claiming COMPLETE without running `npx tsc --noEmit`**
Compilation is Level 1 of the verification hierarchy. A completion report that claims COMPLETE without tsc exit 0 is an invalid report. Run it and document the result.

❌ **Missing the Interface Contract Review (8 questions)**
This section is not optional. The 8 questions are: Does this change a public API? Change a shared type? Introduce a new external dependency? Change a database schema? Change a configuration? Change an environment variable? Change a deployment requirement? Change a security boundary? They catch downstream impact that code inspection misses.

❌ **Omitting Future Task Discoveries when new bugs were found**
Bugs found during a task and not fixed must be documented. If they are omitted, they are lost. The completion report is the only guaranteed reader between tasks.

❌ **Writing the report to `resonance-engineering-os/`**
That is a tracked governance directory. Completion reports are deliverables, not governance. They belong in `.local/downloads/` (gitignored).

❌ **Claiming High confidence based on "the code looks right"**
High confidence requires: test evidence, tsc exit 0, and code review. Code inspection alone is Medium confidence. Never claim High without the test evidence.

## Forbidden Shortcuts
- Do not claim COMPLETE without all 14 sections
- Do not write report to source directories

## Completion Checklist
This skill IS about writing the completion report. Use the 14-section template as the checklist.

## Completion Report Requirements
This skill has no self-referential report requirement.
