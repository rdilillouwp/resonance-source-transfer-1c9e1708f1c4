---
name: resonance-028-audit-procedure
description: Load when conducting a codebase audit, security scan, or systematic bug sweep.
---

# RESONANCE Audit Procedure

## Purpose
Governs systematic audit work: scope definition, methodology, finding documentation, and deliverable placement.

## When To Invoke
- Conducting a security audit
- Running a systematic bug sweep
- Producing an audit report

## When Not To Invoke
- For single-bug fixes (see resonance-027)
- For benchmark audits (see resonance-020)

## Required Reading Before Action
- `.local/audits/independent-audit-template.md` — audit report template
- `threat_model.md` — threat categories and scan anchors
- `.agents/memory/exhaustive-audit-fixes.md` — known fixed patterns
- `.agents/memory/runtime-bug-review-critical.md` — critical known issues

## Relevant Files To Inspect
- `threat_model.md` — scan anchors and primary entry points
- `server/index.ts`, `server/routes.ts`, `server/auth-routes.ts`, `server/routers/verify.ts`, `server/v1-routes.ts` — primary production entry points

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | Audit report files (in `.local/audits/`) |
| SAFE TO MODIFY | None in source during audit — audit produces findings, not fixes |
| READ ONLY | All production entry points and runtime files |
| REQUIRES HUMAN APPROVAL | Any inline fix during an audit (audit must be explicitly authorized to fix); any fix to critical security findings |

## Core Invariants
1. Audit deliverables go in `.local/audits/` or `.local/downloads/` — NOT in tracked source directories
2. Previously fixed patterns must not be re-introduced — check `exhaustive-audit-fixes.md` and `runtime-bug-review-critical.md` before claiming a finding is new
3. Known remaining issues (from `bug-audit-remaining.md`): C3/H26, C4, H9/H10, H21, M9 — these are documented as intentionally deferred
4. Confirmed false positives (from `bug-audit-remaining.md`): C2, H1, H5, H27/H28, M6, M7 — do not re-report these
5. Scan anchors: focus on auth/session handling, public share/verify, upload processing, admin export, payment/webhook, log serialization

## Downstream Consumers
- **Security fixes** — audit findings feed the security fix backlog
- **Bug prioritization** — severity ratings determine fix order
- **Risk assessments** — operators use audit findings for deployment decisions
- **Operator awareness** — audit report is the primary security posture document
- **Future audits** — each audit builds on the prior state to identify new issues

## Required Search Procedure
```bash
# Scan for SQL injection patterns
grep -rn "sql\.raw" server/ | head -20

# Scan for fail-open patterns
grep -rn "catch.*true\|catch.*pass\|catch.*repairable" server/lib/ | head -20

# Scan for unbounded caches
grep -rn "new Map\(\)" server/lib/runtime/ | head -20

# Scan for float currency comparison
grep -rn "parseFloat.*===\|== parseFloat" server/ | head -10

# Scan for unescaped HTML interpolation
grep -rn "innerHTML\|\.html(" server/lib/ | head -10
```

## Implementation Rules
- Use `.local/audits/` for findings reports
- Report each finding with: severity, file, line, description, POC, fix recommendation
- Do not fix findings inline during an audit unless the task authorizes it
- After audit, produce summary in `.local/downloads/` for user download

## Verification Hierarchy
```
Level 1 — SCOPE DEFINITION: Confirm audit scope matches task assignment
Level 2 — PRIOR ART CHECK: Review exhaustive-audit-fixes.md and false positives
Level 3 — SCAN EXECUTION: Run grep patterns for known vulnerability classes
Level 4 — FINDING VERIFICATION: Confirm each finding is exploitable (not theoretical)
Level 5 — SEVERITY RATING: Rate each finding Critical/High/Medium/Low
Level 6 — DELIVERABLE PLACEMENT: Report in .local/audits/ (not source)
Level 7 — SUMMARY: High-level summary in .local/downloads/
Level 8 — COMPLETION REPORT: Document count by severity, scope, deliverable location
```

## Required Documentation Updates
- Update `bug-audit-remaining.md` memory if new unfixed issues are found

## Common Wrong Fixes

❌ **Re-reporting confirmed false positives (C2, H1, H5, H27/H28, M6, M7)**
These have been reviewed and confirmed as false positives. Re-reporting them adds noise and wastes remediation cycles. Check `bug-audit-remaining.md` before filing any finding.

❌ **Re-reporting already-fixed issues from `exhaustive-audit-fixes.md`**
20+ critical/high/medium bugs have already been fixed. Reporting them again implies the fix may not be working — which requires verification, not re-filing.

❌ **Committing audit reports to `server/`, `client/`, or `shared/`**
Audit reports contain vulnerability details. They belong in gitignored local paths only.

❌ **Fixing findings inline during an audit not authorized to fix**
An audit produces findings. Fixes are separate tasks. Inline fixes during audit change the scope and may introduce new bugs.

❌ **Claiming "no new critical findings" without actually checking all scan anchors**
An assertion of no new findings must be backed by running the scan patterns against all production entry points listed in `threat_model.md`.

## Forbidden Shortcuts
- Do not commit audit reports to `server/`, `client/`, or `shared/`
- Do not claim a finding is new without checking existing memory files

## Completion Checklist
- [ ] Audit deliverable in `.local/audits/` or `.local/downloads/`
- [ ] Previously fixed patterns excluded from new findings
- [ ] Confirmed false positives excluded
- [ ] Findings rated by severity

## Completion Report Requirements
Document finding count by severity, scope of scan, and deliverable location.
