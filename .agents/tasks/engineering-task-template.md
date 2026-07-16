# RESONANCE Engineering Task Template

Use this template for every implementation task.

---

# RESONANCE — Task [NUMBER]: [TITLE]

## Branch

`fix/resonance-task[NUMBER]-[slug]`

## Merge Position

State exact merge position.

Use only hard dependencies. Do not use "preferred" or "strongly recommended."

## Hard Dependencies

- Task X — reason
- Task Y — reason

## Universal Implementation Directive

Read the entire task before opening any file.

Complete before coding:
- dependency analysis;
- root-cause analysis;
- call-graph analysis;
- architectural-impact review;
- implementation plan.

No opportunistic cleanup.

Respect file ownership.

If an unowned file is required, stop, document, defer.

## Interface Contracts

This task MAY:
- add private helpers;
- add internal diagnostics;
- add regression tests;
- add shared constants within owned modules.

This task MAY NOT unless explicitly stated:
- rename exported functions;
- change exported types;
- change public DTOs;
- change persistence schema;
- change benchmark JSON shape;
- change public API responses;
- change publication_state semantics;
- change event names;
- change feature flag names.

## File Ownership Table

| File | Reason |
|------|--------|
| | |

**DOWNSTREAM SWEEP: NO** ← Change to YES to authorize fixing all direct callers/consumers of changed interfaces.

When DOWNSTREAM SWEEP is YES:
- Agent may modify any file that directly imports from or calls into an owned file.
- The change must be mechanically required (broken import, type mismatch, updated call site).
- Agent must NOT fix unrelated bugs or refactor in swept files.
- All swept files must appear in the completion report under Files Changed.

When DOWNSTREAM SWEEP is NO (default):
- Only explicitly listed files may be modified.
- "Fix downstream" in prose is not a grant — the ownership table entry is.

## What & Why

Describe each bug:

- ID:
- Root cause:
- Why previous logic allowed it:
- Downstream consequence:
- Required invariant:

## Done Looks Like

Use concrete behavioral outcomes.

- [ ]
- [ ]
- [ ]

## Out of Scope

List explicit exclusions.

## Pre-Plan Code Read

**This section is mandatory. A plan without it is incomplete. The implementer must stop and demand it before proceeding.**

For every step below, the planner must have read the exact lines being changed and fill this table:

| File | Lines | Current Code (quoted) | Replacement (quoted) |
|------|-------|-----------------------|----------------------|
| | | | |

A step that names a file and intent ("fix the gate in X") without quoting the current code at that location is invalid.

## Steps

1.
2.
3.

## Regression Tests

Required tests:

- old failure simulated;
- new behavior asserted;
- forbidden behavior absent.

## Golden Cases

List owned golden cases and whether they are unskipped in this task.

## Merge Safety Check

Before completion:

```bash
git diff --name-only main...HEAD
```

Every modified file must appear in ownership table or downstream sweep.

Rebase before merge and rerun tests after rebase.

## Rollback Markers

Code rollback:

```bash
git revert <commit>
```

Data rollback if applicable:

```bash
# command
```

## Completion Report Required

Use `.agents/tasks/task-completion-report-template.md`.
