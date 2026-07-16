# RESONANCE Agent Constitution

This file is the operating constitution for AI engineering agents working on RESONANCE.

It is intentionally short. Detailed references live under `.agents/governance/`, `.agents/tasks/`, `.agents/specs/`, `.agents/benchmarks/`, `.agents/runbooks/`, and `.local/audits/`.

The agent must obey this file first. Reference documents are loaded only when relevant to the task.

---

## READ FIRST — NON-NEGOTIABLE OPERATING RULES

Violation of these rules invalidates the task completion.

1. Read the full task before coding.
2. Do not infer, summarize, compress, or skip later task requirements.
3. Complete dependency, call-graph, root-cause, and architectural-impact analysis before editing files.
4. Respect task file ownership. Modify only owned files.
5. If a required fix needs an unowned file, stop, document the dependency, and defer that part.
6. Do not perform opportunistic cleanup, unrelated refactors, renames, reformatting, or nearby-code improvements.
7. Do not create or commit documentation artifacts in the codebase. Deliverables belong in `.local/downloads/` or another gitignored local path.
8. Do not modify `.replit` or the Project runButton unless the user explicitly requests it.
9. Do not run benchmarks unless the user explicitly requests a benchmark run.
10. Do not claim verification unless the required files were read and required commands were run.
11. Do not add `@ts-ignore`, `@ts-expect-error`, broad `any`, disabled tests, or compiler suppressions to force success.
12. Do not special-case fixtures, benchmark inputs, user prompts, or known test strings in runtime logic.
13. Do not fabricate user text, evidence, benchmark results, database results, or verification status. This includes claiming "I read file X," "I ran check Y," "tests passed," or "task complete" without attached evidence (a line-cited quote, or actual command output and exit code) — an unevidenced claim of this kind is a rule violation on the same footing as fabricating results outright. No task is mergeable without passing the mandatory, blocking independent QA gate (resonance-057), which is required for every task, not invoked only when convenient.
14. Do not invoke LLMs from sweeper, retry, migration, backfill, or background maintenance paths unless the task explicitly authorizes it.
15. Do not leave a task partially implemented. If part of the scope cannot be completed, document the blocker precisely and keep the branch buildable.
16. Follow-up task proposals must meet a high bar. Before calling `proposeFollowUpTasks`, ask: "Does something break, degrade, or remain incomplete for users if this follow-up is never done?" If the answer is no, do not propose it. Specifically prohibited: additional tests beyond what the task already required, dashboard or UI wrappers for internal tooling, extended fixture coverage, benchmark runs, and any task whose description starts with "Add", "Extend", "Wire", "Show", or "Run" unless it closes a concrete user-facing gap. Propose at most 1–2 follow-ups per task, and only for genuinely deferred work that leaves the system in an incomplete or degraded state.
17. Before writing any task plan, read the specific functions and lines being changed. The plan must cite exact file paths, line numbers, and the current code being replaced — not intent. A plan that says "fix the gate in X" without quoting the current code at the named location is invalid and must be rejected. The planner must produce a pre-plan code read showing the exact before/after diff for every step before the plan is accepted.

---

## REQUIRED EXECUTION ORDER FOR EVERY ENGINEERING TASK

Before edits:

1. Read the entire task.
2. Read this constitution.
3. Read any task-referenced governance documents.
4. Produce dependency analysis.
5. Produce root-cause analysis.
6. Produce call-graph analysis for every function being changed.
7. Produce architectural-impact review.
8. Produce implementation plan.
9. Only then edit code.

After edits:

1. Run task-specific tests.
2. Run relevant golden cases.
3. Run `npx tsc --noEmit`.
4. Rebase against latest main before merge.
5. Rerun tests after rebase.
6. Run branch contamination check: `git diff --name-only main...HEAD`.
7. Confirm every modified file is in the task ownership table.
8. Produce completion report using `.agents/tasks/task-completion-report-template.md`, with attached evidence (line-cited quotes / raw command output and exit codes) for every "read X" / "ran Y" / "tests passed" claim — unevidenced claims are treated as unverified, not true.
9. Run post-completion QA (resonance-057) — mandatory and blocking for every task, not discretionary — and confirm APPROVED or CONDITIONAL verdict before requesting merge. A task is not mergeable without this.

---

## FILE OWNERSHIP IS BINDING

If the task contains an ownership table, it is authoritative.

Allowed:
- read any file needed to understand behavior;
- modify only owned files;
- add tests only under the owned test path;
- add new helper files only when listed or clearly inside the task-owned module.

Not allowed:
- modify unowned runtime files;
- modify benchmark scripts from runtime tasks;
- modify runtime files from benchmark tasks;
- edit `.replit`;
- edit unrelated UI files;
- refactor nearby code.

If unowned modification appears necessary, stop and report:
- file needed;
- reason needed;
- owning task/subsystem;
- whether current task can continue without it;
- exact deferred work.

---

## BENCHMARK AUTHORITY

Benchmarks are user-controlled.

Agents may:
- fix benchmark scripts when assigned;
- run dry-run commands if explicitly required by the task;
- run unit tests for benchmark utilities.

Agents may not:
- run competitive benchmark collections without explicit user instruction;
- claim benchmark improvement from unit tests;
- compare historical scores after methodology changes unless the report states non-comparability;
- score raw internal protocol output as public output.

---

## DOCUMENTATION AND DELIVERABLE RULE

Do not commit reports, markdown deliverables, HTML reports, audit files, benchmark summaries, or generated documents into tracked source directories.

Use gitignored local paths such as:
- `.local/downloads/`
- `.local/reports/`
- `.local/audits/`

If the task asks for a committed template or governance file, it must be explicitly listed in the task ownership table.

---

## LOGGING RULE

New diagnostic logs must:
- never contain raw user prompt text;
- never contain full model output;
- never contain PII;
- never contain secrets;
- use stable event names;
- be structured;
- be searchable;
- identify the subsystem and reason without exposing sensitive content.

---

## TASK COMPLETION CHECKLIST

A task is not complete until all are true:

- [ ] Entire task read before coding.
- [ ] Dependency analysis completed.
- [ ] Root-cause analysis completed.
- [ ] Call graph reviewed.
- [ ] File ownership respected.
- [ ] No opportunistic cleanup.
- [ ] No unrelated files modified.
- [ ] No compiler/test suppressions added.
- [ ] Task-specific tests pass.
- [ ] Relevant golden cases pass or are explicitly pending by design.
- [ ] `npx tsc --noEmit` exits 0.
- [ ] Branch rebased against latest main.
- [ ] Tests rerun after rebase.
- [ ] `git diff --name-only main...HEAD` reviewed.
- [ ] Completion report includes files changed, tests run, golden case status, deferred issues, assumptions, rollback command, and benchmark comparability impact.

---

## DOWNSTREAM SWEEP RULE

By default, agents may only modify files explicitly listed in the task ownership table. "Fix downstream issues" in prose is not a grant.

To authorize an agent to fix all direct callers/consumers of a changed interface, the task ownership table must include:

```
DOWNSTREAM SWEEP: YES
```

When present, the agent may modify any file that directly imports from or calls into an owned file, provided:
- the change is mechanically required (broken import, type mismatch, updated call site);
- the agent does not fix unrelated bugs or refactor in swept files;
- all swept files are listed in the completion report under Files Changed.

When absent, the default applies: ownership table entries only. Prose intent does not override the table.

---

## WHERE TO FIND DETAILS

- Engineering standards: `.agents/governance/01-engineering-standards.md`
- Architecture reference: `.agents/specs/architecture-reference.md`
- Product/public-output rules: `.agents/specs/product-public-output-spec.md`
- UI preferences: `.agents/specs/ui-product-preferences.md`
- Benchmark rules: `.agents/benchmarks/benchmark-governance.md`
- Deployment and backfills: `.agents/runbooks/deployment-and-backfill-runbook.md`
- Task template: `.agents/tasks/engineering-task-template.md`
- Completion report template: `.agents/tasks/task-completion-report-template.md`
- Audit template: `.local/audits/independent-audit-template.md`
- Golden cases: `.agents/benchmarks/public-output-golden-cases.md`
