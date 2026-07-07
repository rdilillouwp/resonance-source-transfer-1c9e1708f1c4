---
name: resonance-016-public-copy
description: Load when modifying user-visible copy, labels, badge text, or any public-facing language about RESONANCE's capabilities.
---

# RESONANCE Public Copy

## Purpose
Governs all changes to user-visible copy, ensuring accuracy about what RESONANCE does and does not guarantee.

## When To Invoke
- Changing UI copy about certified/advisory/withheld
- Modifying badge labels or descriptions
- Updating copy about what RESONANCE does
- Changing time estimate labels or progress descriptions

## When Not To Invoke
- For backend logic changes with no copy impact
- For admin-only panel changes

## Required Reading Before Action
- `.agents/specs/product-public-output-spec.md`
- `.agents/specs/ui-product-preferences.md`
- `resonance-engineering-os/02_CANONICAL_SYSTEM_MANIFEST.md` — what certification means

## Relevant Files To Inspect
- `client/src/components/shared/session-result-components.tsx`
- `client/src/components/PublicResponseCard.tsx`
- `shared/public-mappings.ts`
- `shared/terminal-outcome.ts` — `TERMINAL_OUTCOME_BANNERS`
- `shared/terminal-state.ts` — `TERMINAL_STATE_BANNERS`

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `client/src/components/shared/session-result-components.tsx`, `shared/public-mappings.ts` |
| SAFE TO MODIFY | Label text, badge descriptions, progress messages |
| READ ONLY | `shared/terminal-state.ts` (structure only, banner text is safe to update) |
| REQUIRES HUMAN APPROVAL | Any change to the meaning of "certified" in public copy; any new badge that implies a new publication state; any change to InsightFeed methodology language |

## Core Invariants
1. Certified badge must NEVER say "answer is correct" — only "governance requirements cleared"
2. Advisory is NOT a failure — must not be labeled or styled as failure
3. Withheld means system could not publish — do not say "AI failed" or imply error
4. Phase names must never appear in public copy — use generic stage labels
5. Internal component names, pipeline architecture, validator names must not appear for non-admin users
6. "Deep Analysis" during runs, "Validated Analysis" when complete

## Downstream Consumers
- **User trust** — certification copy directly shapes user understanding of what RESONANCE guarantees
- **Legal exposure** — copy claiming factual accuracy creates liability
- **Patent claims** — certification semantics align with patent language; copy must match
- **Marketing** — product marketing depends on accurate capability claims
- **Search engines** — meta/og tags derived from copy
- **Client badge components** — all badge text comes from shared mappings

## Required Search Procedure
```bash
# Confirm no phase names in public copy
grep -rn "phase_[0-9]\|Phase [0-9]" client/src/pages/public/ | head -10
grep -rn "phase_[0-9]\|Phase [0-9]" client/src/components/PublicResponseCard.tsx | head -5

# Confirm certification language
grep -n "certified\|Certified\|cert" client/src/components/shared/session-result-components.tsx | head -20

# Confirm advisory styling
grep -n "advisory\|Advisory" client/src/components/shared/session-result-components.tsx | head -20
```

## Implementation Rules
- Never use "correct", "true", "accurate", "verified" as synonyms for certified
- Advisory must appear in same visual quality as certified — different, not lesser
- "Deep Analysis" during run, "Validated Analysis" when complete
- Phase names are never user-visible outside admin views

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Copy rendering unit tests → pass
Level 3 — INTEGRATION TESTS: N/A
Level 4 — REGRESSION TESTS: Test certified badge does not contain "correct" or "true"; test advisory badge appears (not suppressed)
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: N/A
Level 7 — DOCUMENTATION: Update public-terminology skill if new canonical terms added
Level 8 — COMPLETION REPORT: Document any copy changes and confirm certification language is accurate
```

## Common Wrong Fixes

❌ **"AI verified this answer is correct"**
Certification attests to governance compliance, not factual correctness. This copy is inaccurate and creates legal exposure.

❌ **Hiding advisory results with low visual prominence**
Advisory is a valid publication state. If users rarely see it, that is a routing quality issue — not a reason to hide it. Advisory output should be as visually complete as certified.

❌ **"Analysis failed" or "AI error" for withheld output**
`withheld` is a deliberate governance outcome — no publishable output was available. It is not an error.

❌ **Showing "Phase 3 of 24 complete" in user-facing progress**
Internal phase identifiers reveal architecture. Use "Analyzing", "Validating", "Finalizing" — not phase numbers or internal names.

❌ **"Our AI verifies every fact"**
RESONANCE certifies internal governance compliance, not external factual accuracy. This claim would be false.

## Forbidden Shortcuts
- Do not use "AI verified" or "AI confirmed" as copy for certified
- Do not hide advisory results as if they are errors

## Completion Checklist
- [ ] Certification language does not imply factual truth
- [ ] Advisory not styled as failure
- [ ] No phase names in public copy
- [ ] "Deep Analysis" / "Validated Analysis" labels correct

## Completion Report Requirements
Document any copy changes and confirm no certification language implies factual accuracy.
