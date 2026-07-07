---
name: Governance docs moved to .agents/ — now committed
description: All RESONANCE governance, specs, runbooks, and task templates were moved from .local/ (gitignored) to .agents/ (committed). Downstream sweep rule added.
---

# Governance docs moved to .agents/ — now committed

**The problem:** All governance reference documents lived under `.local/` which is unconditionally blocked by Replit's system gitignore. Zero bytes of governance content were committed to the repo. Agents that loaded skills pointing to `.local/governance/` etc. silently got nothing when the file wasn't present.

**What was moved:**

| Old path (gitignored) | New path (committed) |
|---|---|
| `.local/governance/01-engineering-standards.md` | `.agents/governance/01-engineering-standards.md` |
| `.local/specs/architecture-reference.md` | `.agents/specs/architecture-reference.md` |
| `.local/specs/product-public-output-spec.md` | `.agents/specs/product-public-output-spec.md` |
| `.local/specs/ui-product-preferences.md` | `.agents/specs/ui-product-preferences.md` |
| `.local/benchmarks/benchmark-governance.md` | `.agents/benchmarks/benchmark-governance.md` |
| `.local/benchmarks/public-output-golden-cases.md` | `.agents/benchmarks/public-output-golden-cases.md` |
| `.local/runbooks/deployment-and-backfill-runbook.md` | `.agents/runbooks/deployment-and-backfill-runbook.md` |
| `.local/tasks/engineering-task-template.md` | `.agents/tasks/engineering-task-template.md` |
| `.local/tasks/task-completion-report-template.md` | `.agents/tasks/task-completion-report-template.md` |

**Skill files updated** (path references corrected):
- resonance-016-public-copy
- resonance-017-public-terminology
- resonance-025-governance-updates
- resonance-032-deployment-validation
- resonance-033-release-process
- resonance-036-documentation-sync

**Downstream sweep rule added:**
- `replit.md` — new DOWNSTREAM SWEEP RULE section; WHERE TO FIND DETAILS updated
- `.agents/tasks/engineering-task-template.md` — DOWNSTREAM SWEEP: YES/NO field in ownership table
- `.agents/governance/01-engineering-standards.md` — Standard 15 added

**Why:** "Fix downstream issues" in prose was never a grant — agents followed the stricter ownership table rule. The new `DOWNSTREAM SWEEP: YES` field in the ownership table is the explicit grant. When absent, default restriction applies.

**How to apply:** When writing a task that requires fixing call sites across the codebase, add `DOWNSTREAM SWEEP: YES` to the ownership table. Agents will then update all direct callers/consumers of the changed interface without needing each file listed explicitly.
