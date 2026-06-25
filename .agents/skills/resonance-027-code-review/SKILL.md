---
name: resonance-027-code-review
description: Load when performing code review, evaluating whether a proposed change is safe, or calling the architect subagent for deep analysis.
---

# RESONANCE Code Review

## Purpose
Governs code review process: what to look for, how to invoke the architect, and what constitutes a safe change vs. a risky change.

## When To Invoke
- Before merging any significant change
- When evaluating a proposed architectural change
- When unsure whether a change is safe
- After building a major feature

## When Not To Invoke
- For trivial copy/config changes
- For single-line obvious fixes

## Required Reading Before Action
- `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md` — all 10 articles
- `.local/skills/code_review/SKILL.md` — how to call the architect

## Relevant Files To Inspect
- The changed files identified by `git diff --name-only main...HEAD`

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | None — code review produces assessments, not code changes |
| SAFE TO MODIFY | None during review |
| READ ONLY | All changed files under review |
| REQUIRES HUMAN APPROVAL | Waiving any security review item; approving a change that touches patent-critical architecture |

## Core Invariants (Review Checklist)

### Security (block on any failure)
- [ ] No SQL injection via `sql.raw()` with string interpolation
- [ ] No fail-open safety gates (error → restrictive outcome)
- [ ] No unbounded in-memory Maps (cache without max size)
- [ ] No float comparison for currency (use integer math)
- [ ] XSS escaping on any HTML-generating code
- [ ] No IDOR — ownership check on every session-returning endpoint
- [ ] No admin data in non-admin responses
- [ ] No CSRF gap on state-mutating endpoints

### Correctness (block on any failure)
- [ ] No LLM calls from background/sweeper/retry/migration paths
- [ ] No bare model strings (all from `model-defaults.ts`)
- [ ] No `userInput` field (correct is `originalUserInput`)
- [ ] Rescue paths call `validateAndGateOutput`
- [ ] New route families added to `resolveRouteFamily()` in sharpening
- [ ] Feature flags in `featureFlags` object (not `benchKillSwitches`)
- [ ] ECPE catch block patches `ecpePipelineError` and emits audit log
- [ ] New terminal states have all 20+ update sites

### Quality (advisory — note but don't block for minor issues)
- [ ] Root cause removed (not symptom patched)
- [ ] No opportunistic cleanup
- [ ] No unowned files modified
- [ ] Regression test present for bug fixes
- [ ] `npx tsc --noEmit` exits 0

## Downstream Consumers
- **Merge decisions** — review determines whether a change is safe to merge
- **Security posture** — failing security items create known vulnerabilities
- **Technical debt** — quality items feed the debt backlog
- **Patent integrity** — review is the last check before patent-critical changes land

## Required Search Procedure
```bash
# Get changed files
git diff --name-only main...HEAD

# Check for bare model strings
grep -rn '"gpt-4o"\|"gpt-5"\|"claude-3"\|"gemini-' server/lib/ | grep -v model-defaults | head -10

# Check for fail-open patterns
grep -rn "catch.*true\|catch.*certified\|catch.*pass" server/lib/runtime/finalization-gate.ts | head -10

# Check for IDOR risks on new endpoints
grep -rn "req.params.sessionId\|req.params.id" server/routes.ts | grep -v ownership | head -10
```

## Implementation Rules
- For major features: always use architect subagent (`.local/skills/code_review/SKILL.md`)
- For bug fixes: review the semantic diff (8 questions) before approving
- Block on security issues (XSS, IDOR, fail-open) — never waive these

## Verification Hierarchy
```
Level 1 — SECURITY REVIEW: All 8 security items checked
Level 2 — CORRECTNESS REVIEW: All 8 correctness items checked
Level 3 — QUALITY REVIEW: All 5 quality items checked
Level 4 — ARCHITECT REVIEW: Called for major architectural changes
Level 5 — COMPILATION: npx tsc --noEmit → exit 0
Level 6 — REGRESSION TEST: Present for bug fixes
Level 7 — DOCUMENTATION: Completion report documents any items waived
Level 8 — APPROVAL: All security and correctness items pass
```

## Common Wrong Fixes

❌ **Approving a change with a fail-open safety gate**
Fail-open is the highest-risk pattern in this codebase. An error in a safety gate that produces an optimistic outcome (certified, pass) instead of a restrictive one creates a security and quality gap. Never waive this.

❌ **Approving a synthesis change that adds a new route family without updating `resolveRouteFamily()`**
The change will compile and test fine. But in production, sessions using the new route family get "general" sharpening with all quality enforcement disabled.

❌ **Approving a terminal state change that misses client-side Record maps**
TypeScript catches switch exhaustiveness but not Record entries if the type is `as any`. A missing Record entry causes a runtime error when the UI tries to render the new state.

❌ **Waiving XSS escaping for "internal" validators**
Validator names come from LLM output. Any LLM output that reaches HTML interpolation without escaping is an XSS vector, regardless of whether the HTML is "internal."

## Forbidden Shortcuts
- Do not waive security review items
- Do not approve without `tsc --noEmit` exit 0

## Completion Checklist
- [ ] All security checklist items verified
- [ ] All correctness checklist items verified
- [ ] Quality items noted
- [ ] Architect consulted for major changes

## Completion Report Requirements
Note any items waived and their justification. Security waivers require human confirmation.
