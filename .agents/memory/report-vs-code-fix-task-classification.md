---
name: Report-generation tasks vs code-fix tasks in verification ledgers
description: How to classify historical tasks whose deliverable is a markdown audit/report when auditing whether their "claims" are live in production code.
---

Some historical tasks (waste audits, hostile full-spectrum audits, persona-simulation reports) have a sole deliverable that is a markdown document (e.g. `full-spectrum-hostile-audit-report.md`, `.local/downloads/resonance-waste-audit-final.md`). Their "Done looks like" and "Out of scope" sections often explicitly say things like "no code changes" or "changing any application code" is out of scope.

**Rule:** classify these as `N/A-NO-BACKEND-CLAIM` in a runtime-fix verification ledger, even when the report's prose references specific source files (e.g. `execution-governor.ts:87-94`) as examples of defects it documented. Referencing a file in a report is not the same as claiming that file was fixed by that task — that claim belongs to whichever task actually edited the file.

**Why:** conflating "this audit report mentions file X" with "this task claims file X now behaves correctly" causes double-counting/double-verification across a ledger, and wastes effort re-tracing code that's actually owned by a different task's claim.

**How to apply:** before spending an explorer subagent's budget tracing code for a task, read its "Done looks like" / "Out of scope" sections first. If the sole listed deliverable is a doc file and code changes are explicitly out of scope, skip code tracing and classify N/A-NO-BACKEND-CLAIM directly — confirm only that the deliverable file exists.
