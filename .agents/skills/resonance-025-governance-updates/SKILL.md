---
name: resonance-025-governance-updates
description: Load when updating governance documents, engineering standards, or any reference document that agents load before working.
---

# RESONANCE Governance Updates

## Purpose
Governs how governance documents are updated: when they may be changed, what requires user confirmation, and how to keep them consistent.

## When To Invoke
- Updating `.agents/governance/01-engineering-standards.md`
- Updating `replit.md`
- Updating any master document in `resonance-engineering-os/`
- Updating skill files in `.agents/skills/`

## When Not To Invoke
- For code changes that don't affect governance
- For purely operational tasks

## Required Reading Before Action
- `replit.md` — operating constitution (the highest authority)
- `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md`

## Relevant Files To Inspect
- `replit.md` — operating constitution
- `.agents/governance/01-engineering-standards.md` — engineering standards
- `resonance-engineering-os/` — all master documents
- `.agents/skills/` — all skill files

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | Skill files (`resonance-NNN-*/SKILL.md`) when updating in a governance task; master documents in `resonance-engineering-os/` |
| SAFE TO MODIFY | Skill file content additions, master document addenda |
| READ ONLY | `replit.md` (only update with explicit user instruction) |
| REQUIRES HUMAN APPROVAL | Any change to `replit.md`; any change that removes a non-negotiable rule from the Engineering Constitution; any change to the skill file schema |

## Core Invariants
1. `replit.md` is the highest authority — any update to it requires understanding all downstream agents that read it
2. Governance documents must not be committed to tracked source directories for reports/audits — use `.local/downloads/`, `.local/reports/`, `.local/audits/`
3. Skill files in `.agents/skills/resonance-*/SKILL.md` are the auto-discoverable format — maintain this structure
4. When updating a governance document, verify the change does not conflict with any other governance document
5. Skills Library Index (`06_SKILLS_LIBRARY_INDEX.md`) must be updated when skills change

## Downstream Consumers
- **All future agents** — governance documents are loaded before every task; stale governance misdirects future work
- **All subsystem skills** — skills derive authority from governance; conflicting governance creates contradictions
- **Code review** — code review checks against governance
- **Definition of Done** — completion checklist references governance
- **Master Orchestrator** — loads governance docs to determine skill loading order

## Required Search Procedure
```bash
# List all master documents
ls resonance-engineering-os/

# List all skills
ls .agents/skills/ | grep resonance

# Confirm new content does not conflict with constitution
grep -n "NOT\|MUST NOT\|FORBIDDEN\|prohibited" resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md | head -20
```

## Implementation Rules
- Governance document changes require user confirmation when they change non-negotiable rules
- Keep governance documents consistent with each other — no conflicting rules
- Skill files must maintain the required section structure (File Ownership + Downstream Consumers + Common Wrong Fixes + Verification Hierarchy)

## Verification Hierarchy
```
Level 1 — CONFLICT CHECK: Confirm new content does not conflict with replit.md or Engineering Constitution
Level 2 — CONSISTENCY CHECK: Confirm no contradictions between governance documents
Level 3 — INDEX UPDATE: Confirm Skills Library Index reflects any new or changed skills
Level 4 — STRUCTURE CHECK: Confirm skill files maintain required section schema
Level 5 — N/A (governance docs are not compiled code)
Level 6 — N/A
Level 7 — DOCUMENTATION: Self-documenting
Level 8 — COMPLETION REPORT: Document governance change rationale
```

## Required Documentation Updates
- When updating governance, update the Skills Library Index (`06_SKILLS_LIBRARY_INDEX.md`) if skills change

## Common Wrong Fixes

❌ **Updating a skill file without updating the index**
The Skills Library Index is the discovery surface for all agents. A skill that exists but is not indexed may not be loaded by the Master Orchestrator.

❌ **Making governance changes that conflict with `replit.md`**
`replit.md` is the highest authority. Governance changes that create contradictions with it are silently wrong — agents will see both documents and not know which to follow.

❌ **Committing audit/report files to tracked source directories**
Reports, audits, and completion documents belong in gitignored local paths (`.local/downloads/`, `.local/reports/`, `.local/audits/`). Committing them to source creates noise in the repository and clutters the governance record.

❌ **Adding a new non-negotiable rule without user confirmation**
Non-negotiable rules constrain all future work. Adding them without confirmation creates rules that may conflict with future legitimate tasks.

❌ **Changing the skill file schema without updating all 50 skill files**
The schema must be consistent across all skills. Changing the schema without updating all files creates a partial adoption that confuses agents loading the affected skills.

## Forbidden Shortcuts
- Do not change `replit.md` without understanding downstream impact
- Do not make governance changes without user authorization for constitution-level changes

## Completion Checklist
- [ ] Governance change does not conflict with `replit.md`
- [ ] Skills Library Index updated if skills changed
- [ ] Audit/report files placed in gitignored directories
- [ ] No contradictions created between governance documents

## Completion Report Requirements
Document any governance document changes and their rationale.
