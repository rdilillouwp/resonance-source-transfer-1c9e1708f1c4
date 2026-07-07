---
name: resonance-036-documentation-sync
description: Load when ensuring that code changes are reflected in documentation, or when documentation is out of sync with implementation.
---

# RESONANCE Documentation Sync

## Purpose
Governs documentation synchronization: ensuring code changes update relevant documentation and that documentation reflects current reality.

## When To Invoke
- After a major architectural change
- When documentation describes old behavior
- When adding a new subsystem or major feature

## When Not To Invoke
- For minor bug fixes with no architectural documentation impact

## Required Reading Before Action
- `resonance-engineering-os/07_GOVERNANCE_MANUAL.md` — Documentation Sync Requirements

## Relevant Files To Inspect
- `resonance-engineering-os/` — master documents
- `.agents/skills/resonance-*/SKILL.md` — skill files
- `.agents/specs/architecture-reference.md`
- `.agents/governance/01-engineering-standards.md`

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | Relevant skill file(s), master documents being updated |
| SAFE TO MODIFY | Skill file content, master document content |
| READ ONLY | `replit.md` (only update with explicit user instruction) |
| REQUIRES HUMAN APPROVAL | Any change to `replit.md`; any change that alters what "certified" means in documentation |

## Core Invariants
1. Documentation artifacts go in `.local/downloads/` or `.local/reports/` — not in tracked source
2. Skill files in `.agents/skills/` are tracked (committed) — they are governance, not deliverables
3. Master documents in `resonance-engineering-os/` are tracked — they are reference corpus
4. After any change to a subsystem, update the relevant skill file

## Documentation Sync Table
| Code Change | Required Doc Update |
|-------------|---------------------|
| New terminal state | `resonance-005`, manifest, client skill |
| New route family | `resonance-004`, manifest |
| New migration | `resonance-013`, deployment manual |
| New feature flag | `resonance-014` |
| New API endpoint | `resonance-015`, api-spec.ts |
| New provider model | `resonance-011` |
| Changed certification conditions | `resonance-007`, manifest |
| Changed publication state | `resonance-006`, manifest |

## Downstream Consumers
- **Future agents** — stale documentation misdirects future work
- **Code review** — reviewers check code against documentation
- **Operators** — deployment manual guides production operations
- **Skills Library Index** — must stay in sync with actual skill count and content

## Required Search Procedure
```bash
# List all master documents
ls resonance-engineering-os/

# Find stale content (search for known-changed terms)
grep -rn "oldTermName\|removedFeature" resonance-engineering-os/ | head -10

# Confirm skill files still exist and have correct structure
ls .agents/skills/ | grep resonance | wc -l
```

## Implementation Rules
- Use the Sync Table above to identify what must be updated for each code change
- Documentation updates are part of the task, not optional post-task cleanup
- If documentation cannot be updated in the current task (unowned file), defer explicitly

## Verification Hierarchy
```
Level 1 — SYNC TABLE CHECK: Confirm all required doc updates for each code change
Level 2 — SKILL FILE CHECK: Confirm relevant skills updated
Level 3 — MASTER DOC CHECK: Confirm master documents reflect new behavior
Level 4 — INDEX CHECK: Confirm Skills Library Index is up to date
Level 5 — N/A
Level 6 — N/A
Level 7 — SELF-DOCUMENTING: This skill is the documentation sync process
Level 8 — COMPLETION REPORT: List all documentation files updated
```

## Common Wrong Fixes

❌ **Updating code without updating the relevant skill file**
A skill file that describes old behavior will misdirect every future agent that loads it. The skill file update is part of the task, not cleanup.

❌ **Committing audit reports to `server/` or `client/`**
Audit reports are deliverables, not governance. They belong in gitignored local paths. Committing them to source creates permanent disclosure records in the repository history.

❌ **Not updating the Sync Table when a new subsystem type is added**
If a new type of change doesn't appear in the Sync Table, future agents won't know to update the documentation when that change occurs. Add new sync requirements as the codebase evolves.

❌ **Treating documentation update as optional post-task cleanup**
Documentation is part of the Definition of Done. A task that changed synthesis behavior but did not update the synthesis skill file is incomplete.

## Forbidden Shortcuts
- Do not skip documentation updates when the Sync Table requires them

## Completion Checklist
- [ ] All changed subsystems have updated skill files
- [ ] Master documents reflect new behavior
- [ ] No deliverable docs committed to tracked source dirs
- [ ] Skills Library Index updated if skills changed

## Completion Report Requirements
List documentation files updated alongside code changes.
