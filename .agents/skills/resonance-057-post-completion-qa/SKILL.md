---
name: resonance-057-post-completion-qa
description: Load when performing independent post-completion QA review of a completed task before merge. Produces an APPROVED / CONDITIONAL / BLOCKED verdict with a written QA report.
---

# RESONANCE Post-Completion QA

## Purpose

An implementing agent's own completion checklist (resonance-026) is self-reported: the same agent that wrote the code also verifies it. This skill governs a **second, independent QA pass** by a separate reviewer agent that has no stake in the outcome. The reviewer reads the actual diff, verifies every changed file against the task's stated requirements, runs the standard checks, and produces a binding verdict before the branch is eligible for merge.

This skill is the operational complement to resonance-027 (code review). resonance-027 answers "is this safe?"; resonance-057 answers "is this complete and correctly implemented per the task?"

---

## When To Invoke — MANDATORY, NOT DISCRETIONARY

This is a **required, blocking gate for every task**, not a step invoked only "when needed" or when confidence is rated LOW. No task may be considered mergeable without a completed pass of this skill producing an explicit verdict. A task that has not gone through this gate is NOT mergeable regardless of what the implementing agent's own completion report claims.

- Every task that has reached IMPLEMENTED state (implementing agent has called `mark_task_complete`) must go through this gate before merge — unconditionally.
- The reviewer running this skill must be independent of the implementing agent (a separate agent/session with no stake in the outcome) — the implementing agent grading its own work is not a valid QA pass.
- A missing QA pass is equivalent to a BLOCKED verdict for merge purposes: absence of QA is not treated as implicit approval.

## When Not To Invoke

- During active implementation (this is a post-implementation gate, not a planning tool).
- For broad codebase audits (use resonance-028 instead).
- For benchmark review (use resonance-020/022 instead).

## Pessimistic-Critic Posture — Required Before Any APPROVED Verdict

The reviewer must not start from a presumption of correctness. Before issuing APPROVED, the reviewer must actively try to prove the implementation is incomplete or wrong:

- For each "Done looks like" requirement, first ask "what evidence would show this is NOT actually satisfied?" and go look for it, rather than confirming the happy path only.
- Treat every claim in the implementing agent's completion report ("I read file X," "tests passed," "task complete") as unverified until the reviewer independently reproduces the evidence (line-cited quote from the file, or actual re-run command output and exit code). A claim without attached evidence is false for QA purposes, not assumed true.
- Actively search for: silently narrowed scope, requirements satisfied only for the fixture/example in the task but not the general case, error paths that swallow failures, and claims of "ran X" that are not accompanied by the actual output.
- Only after this adversarial search comes up empty may APPROVED be issued.

---

## Required Reading Before Action

Load these skills before beginning review — they supply the canonical checklists:

1. **resonance-027** (`.agents/skills/resonance-027-code-review/SKILL.md`) — security and correctness checklists. Do not duplicate them here; import them by reference.
2. **resonance-026** (`.agents/skills/resonance-026-definition-of-done/SKILL.md`) — definition of done checklist.
3. **resonance-048** (`.agents/skills/resonance-048-completion-reports/SKILL.md`) — completion report standards.
4. The task file at `.local/tasks/task-NNN.md` — the authoritative statement of requirements.

---

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | QA report at `.local/downloads/qa-report-task-NNN.md` |
| SAFE TO MODIFY | None in source — QA produces a verdict, not code changes |
| READ ONLY | All files changed in the diff; the task file; the implementing agent's completion report |
| REQUIRES HUMAN APPROVAL | Waiving a BLOCKED verdict; approving a change that failed a security checklist item |

---

## QA Procedure (execute in order, do not skip steps)

### Step 1 — Read the task

Read `.local/tasks/task-NNN.md` in full. Identify:
- Every stated requirement.
- The "Done looks like" section — these are the acceptance criteria.
- The "Out of scope" section — verify the implementation did not drift into out-of-scope work.
- The ownership table — all files the implementing agent was authorized to modify.

### Step 2 — Get the diff

```bash
git diff --name-only main...HEAD
```

Compare the file list against the task ownership table. Flag any file modified that is not in the ownership table — this is a scope violation.

Then read the actual diff for every changed file:

```bash
git diff main...HEAD -- <file>
```

### Step 3 — Read each changed file

Read every file in the diff in its post-change state. Do not rely on the diff alone — context around the change matters for correctness judgment.

### Step 4 — Verify against requirements

For each requirement in the task's "Done looks like" section:
- Confirm the implementation actually satisfies it.
- If a requirement is ambiguous, apply the most conservative interpretation.
- Note any requirement that is only partially satisfied as a CONDITIONAL finding.
- Note any requirement that is not satisfied at all as a BLOCKED finding.

### Step 5 — Run the security and correctness checklists

Load **resonance-027** (`.agents/skills/resonance-027-code-review/SKILL.md`) and execute its **Core Invariants** section in full — Security, Correctness, and Quality subsections — against the changed files. Do not copy the checklist here; use the live items from resonance-027 so both skills stay in sync as patterns are updated.

Record each item's result (PASS / FAIL / N/A) in the QA report. Any Security or Correctness failure is a BLOCKED finding. Any Quality failure is a CONDITIONAL finding unless it introduces direct risk, in which case it is BLOCKED.

### Step 6 — Run `npx tsc --noEmit`

```bash
npx tsc --noEmit 2>&1 | tail -20
```

A non-zero exit is a BLOCKED finding unless the implementing agent's completion report already documents why the error is pre-existing and unrelated to the change. The reviewer must independently re-run this command — the completion report's prose description of the result is never sufficient evidence on its own.

### Step 7 — Run tests

```bash
npx vitest run --config vitest.unit.config.ts 2>&1 | tail -20
```

Any test failure introduced by the diff is a BLOCKED finding. Prefer named checks from the `validation` skill where they exist for the affected area — its independently re-runnable, named CI-style checks (real exit codes, real logs) are the canonical evidence source for test/typecheck claims. The reviewer must attach the actual command output and exit code to the QA report, not a paraphrase.

### Step 8 — Verify the completion report

Confirm the implementing agent's completion report (from `.local/downloads/task-NNN-completion-report.md` or equivalent) contains all 14 required sections per resonance-048. Missing required sections are CONDITIONAL findings unless the report is absent entirely (BLOCKED).

### Step 9 — Produce the QA report

Write the full QA report to `.local/downloads/qa-report-task-NNN.md` (see format below) and state the verdict clearly.

---

## Verdict Rubric

### APPROVED

All of the following are true:
- Every "Done looks like" requirement is satisfied.
- All security checklist items pass.
- All correctness checklist items pass.
- `npx tsc --noEmit` exits 0.
- All tests pass.
- No unowned files modified.
- Completion report present with all 14 sections.

The branch is eligible for merge without changes.

### CONDITIONAL

One or more of the following are true, but no BLOCKED condition applies:
- One or more quality advisory items are unresolved (minor issues the implementing agent noted in deferred items).
- A requirement is partially satisfied with a clear, documented reason why full satisfaction is deferred.
- The completion report is missing one or two minor sections but the core verdict and evidence are present.
- A test does not cover the specific regression path but the fix is clearly correct.

The branch may be merged after the implementing agent acknowledges the conditional findings. No code change required unless the implementing agent or operator decides to address them.

### BLOCKED

Any one of the following is true:
- A "Done looks like" requirement is not implemented at all.
- Any security checklist item fails.
- Any correctness checklist item fails.
- `npx tsc --noEmit` exits non-zero due to changes in this diff.
- Any test introduced by or regressed by this diff fails.
- An unowned file was modified without documented justification.
- The completion report is absent.
- The implementation is the inverse of what the task required (wrong direction).
- An out-of-scope change was made that introduces risk.

The branch must not be merged. The implementing agent must address all BLOCKED findings and resubmit for QA.

---

## QA Report Format

Write to `.local/downloads/qa-report-task-NNN.md`:

```markdown
# QA Report — Task NNN

**Verdict:** APPROVED | CONDITIONAL | BLOCKED
**Reviewer:** [agent identifier or session]
**Date:** [YYYY-MM-DD]
**Task:** [task title from task file]

---

## Requirements Coverage

| Requirement (from "Done looks like") | Status | Notes |
|--------------------------------------|--------|-------|
| [requirement 1] | PASS / PARTIAL / FAIL | [evidence or gap] |
| ... | | |

---

## Diff Scope Check

Files modified (from `git diff --name-only main...HEAD`):

- [file 1] — IN OWNERSHIP TABLE / NOT IN OWNERSHIP TABLE
- ...

Scope violations: [none / list]

---

## resonance-027 Checklist Results

Execute every item in resonance-027's Core Invariants (Security, Correctness, Quality subsections).
List each item and its result. Do not abbreviate — record every item individually.

**Security items** (from resonance-027 — block on any failure):
[paste each item with PASS / FAIL / N/A]

**Correctness items** (from resonance-027 — block on any failure):
[paste each item with PASS / FAIL / N/A]

**Quality items** (from resonance-027 — advisory):
[paste each item with PASS / CONDITIONAL / N/A]

Overall result: PASS / FAIL — [list all failures]

---

## TypeScript Compilation

```
[paste output of npx tsc --noEmit]
```

Exit code: 0 / non-zero

---

## Test Results

```
[paste tail of vitest run output]
```

Result: PASS / FAIL

---

## Completion Report Review

Present: YES / NO
Sections present: [count] / 14
Missing sections: [list]

---

## BLOCKED Findings (must be resolved before merge)

1. [finding] — [file] — [evidence]
...

## CONDITIONAL Findings (acknowledge before merge)

1. [finding] — [file] — [evidence]
...

## Notes

[Any additional observations that don't affect the verdict]
```

---

## Downstream Consumers

- **Merge decisions** — APPROVED or CONDITIONAL clears the branch for merge; BLOCKED prevents merge until resubmission.
- **Implementing agent** — BLOCKED findings are a required fix list; CONDITIONAL findings require acknowledgment.
- **Operator** — QA report provides independent verification that task requirements were met.
- **Audit trail** — QA reports in `.local/downloads/` form the pre-merge review record.

---

## Common Wrong Fixes

❌ **Issuing APPROVED when a security checklist item was not checked**
Every security item must be explicitly verified, not assumed. "The diff doesn't look like it touches auth" is not a check. Run the patterns. State the result.

❌ **Issuing CONDITIONAL instead of BLOCKED for a missing "Done looks like" requirement**
CONDITIONAL is for partial implementation with a documented deferral reason. If a requirement from the task is simply absent from the implementation, that is BLOCKED — not a deferral.

❌ **Issuing APPROVED without running `npx tsc --noEmit`**
TypeScript compilation is non-optional. A verdict without a tsc result is invalid.

❌ **Accepting the implementing agent's self-reported checklist as verification**
resonance-026 is the implementing agent's own checklist. The QA reviewer must independently re-run the checks. "The completion report says tsc passes" is not verification — run it.

❌ **Treating CONDITIONAL as a soft BLOCKED**
CONDITIONAL means the branch may merge after acknowledgment. It is not a request to fix things. If the finding requires code change to be safe, it should be BLOCKED.

❌ **Writing the QA report to a tracked source directory**
QA reports belong in `.local/downloads/` (gitignored). Never commit them to `server/`, `client/`, `shared/`, or `.agents/skills/`.

---

## Forbidden Shortcuts

- Do not issue a verdict without reading the task file.
- Do not issue a verdict without reading every file in the diff.
- Do not issue APPROVED without running tsc and tests.
- Do not waive security checklist items.
- Do not commit the QA report to tracked source directories.

---

## Completion Checklist

- [ ] Task file read in full
- [ ] All "Done looks like" requirements evaluated
- [ ] Diff scope checked against ownership table
- [ ] All changed files read in post-change state
- [ ] Security checklist (resonance-027) completed
- [ ] Correctness checklist (resonance-027) completed
- [ ] `npx tsc --noEmit` run and result recorded
- [ ] Tests run and result recorded
- [ ] Completion report sections counted
- [ ] QA report written to `.local/downloads/qa-report-task-NNN.md`
- [ ] Verdict stated clearly: APPROVED / CONDITIONAL / BLOCKED
