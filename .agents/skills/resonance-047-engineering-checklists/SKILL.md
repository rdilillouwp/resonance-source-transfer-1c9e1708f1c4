---
name: resonance-047-engineering-checklists
description: Load when you need a quick-reference summary of all task-level checklists in the RESONANCE Engineering OS.
---

# RESONANCE Engineering Checklists — Master Reference

## Purpose
Quick-reference collection of all engineering checklists. Use when you need to confirm which checklists apply to your task and where to find them.

## When To Invoke
- Before starting a task and you want to see which checklists apply
- When verifying a task is complete

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | None — this is a reference skill |
| SAFE TO MODIFY | This skill file when adding new checklist entries |
| READ ONLY | All referenced skill files |
| REQUIRES HUMAN APPROVAL | Any change to what "done" means (constitution-level) |

## Pre-Task Checklist (Every Task)
From `resonance-engineering-os/05_MASTER_AGENT_BOOT_SEQUENCE.md`:
1. Read entire task
2. Read constitution (`replit.md`, `01_ENGINEERING_CONSTITUTION.md`)
3. Read task-referenced governance docs
4. Identify ownership table
5. Load relevant skills (see Boot Sequence for skill-to-subsystem mapping)
6. Complete dependency, root-cause, call-graph, and impact analysis
7. Write implementation plan

## Reasoning Protocol (Every Task)
From `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`:
1. Understand the invariant
2. Identify every consumer
3. Search all update sites
4. Determine ownership
5. Determine behavioral change
6. Implement minimal fix
7. Verify (hierarchy below)
8. Report

## Post-Task Verification Hierarchy (Every Task)
From `resonance-engineering-os/10_COMPLETION_REPORT_TEMPLATE.md`:
```
Level 1: Compilation → npx tsc --noEmit
Level 2: Owned unit tests
Level 3: Integration tests (if applicable)
Level 4: Regression tests
Level 5: Golden cases (if applicable)
Level 6: Benchmarks affected (note — do NOT run without authorization)
Level 7: Documentation updated
Level 8: Completion report with confidence assessment
```

## Subsystem-Specific Checklists

| Subsystem | Skill | Key Check |
|-----------|-------|-----------|
| Terminal states | resonance-005 | 20+ update sites; six memory-only fields persisted |
| New route family | resonance-004 | `resolveRouteFamily()` updated in sharpening |
| New migration | resonance-013 | schema-health.ts updated; Drizzle journal updated |
| New feature flag | resonance-014 | correct object (`featureFlags`, not `benchKillSwitches`) |
| Certificate HTML | resonance-007 | `escapeHtml` on all user-derived fields |
| Security change | resonance-031 | fail-closed; no IDOR; XSS escaped; `=== true` checks |
| Deployment | resonance-032 | publication invariant check passes |
| Benchmark | resonance-020 | user authorized; OUTPUT_DIR updated; ALL_MODELS updated |
| New cache | resonance-030 | size cap AND TTL/eviction policy |
| New gate | resonance-041 | fail-closed; `=== true` not `!== false` |
| New audit event | resonance-045 | stable name; no PII; `<subsystem>_<action>` format |

## Confidence Assessment (Every Completion Report)
From `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`:
- **High**: verified by test, `tsc`, and code review; no plausible failure mode remaining
- **Medium**: verified by code inspection; no known failure mode but test coverage incomplete
- **Low**: analysis only; no test verification; plausible failure mode exists

Low confidence on any dimension → PARTIAL verdict (not COMPLETE).

## Completion Report
Template: `resonance-engineering-os/10_COMPLETION_REPORT_TEMPLATE.md`

Must include:
- Verdict (COMPLETE/PARTIAL/FAILED)
- Confidence assessment (Architecture / Behavior / Performance / Security + Unknowns + Evidence)
- Root causes
- Files changed (ownership match)
- Interface contract review (8 questions)
- Verification hierarchy results (all 8 levels)
- Golden cases status
- Branch contamination check
- Assumptions
- Future task discoveries
- Deferred items
- Rollback command
- Benchmark comparability impact

## Definition of Done
Full checklist: `resonance-026-definition-of-done/SKILL.md`
