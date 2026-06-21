---
name: PAR listicle opener gap (post-task-2040)
description: Task #2040 over-narrowed the listicle detector to only 10 specific header patterns; generic "Here are some..." openers slipped through
---

## The Bug

`FORBIDDEN_LISTICLE_HEADER_PATTERNS` in `personal-advisory-quality-gate.ts` only checked for 10 very specific list item headers (e.g. "Clarify Your Why", "Set SMART Goals"). Outputs like "Here are some thoughtful points to consider as you navigate this situation: 1. **Evaluate Her Intentions**... 2. **Assess the Impact**..." had `hasForbiddenPhrase = false` because the numbered list items didn't match any of the 10 patterns. The listicle check was skipped.

**Why:** Task #2040 narrowed the detector to avoid false positives on legitimate outputs. But it was too narrow — it only caught productivity-template headers.

## The Fix

Added `FORBIDDEN_OPENER_PATTERNS` to `personal-advisory-quality-gate.ts`: 6 regex patterns checked against the first 400 characters of output. When a numbered list is present AND any opener pattern matches, `hasForbiddenPhrase = true` → listicle detected → expansion pass fires.

Patterns catch:
- "Here are some/a few/several..." 
- "Some things/points/steps to consider..."
- "Here's what/how to/you can..."
- "A few things/points/steps to consider..."
- "Let me share/give you/walk you through some..."
- "Some thoughtful/helpful/important/key/practical points/steps..."

## How to apply

When the listicle detector seems to miss an output: check if the output has a generic opener before the numbered list. If yes, add the opener pattern to `FORBIDDEN_OPENER_PATTERNS`. Do NOT add to `FORBIDDEN_LISTICLE_HEADER_PATTERNS` — that's for patterns inside the list items themselves.
