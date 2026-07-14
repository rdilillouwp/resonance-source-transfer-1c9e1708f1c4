---
name: Structural-proof-audit exception drift after baseline regen
description: After regenerating route-profile-read-sites.json with --write, ALL manually maintained exception line numbers in route-profile-reviewed-exceptions.json become stale and must be remapped by context string, not assumed shift amount.
---

# Structural-proof-audit exception drift after --write regen

## The rule

Any time `npx tsx scripts/audits/route-profile-precedence-scan.ts --write` is run, ALL synthesizer-related exceptions in `route-profile-reviewed-exceptions.json` must be audited for staleness. Do not assume a uniform line shift — different sites shift by different amounts depending on where insertions occurred.

**Why:** Code insertions in different positions within the same file cause non-uniform shifts. The --write script regenerates the baseline from live code. The exceptions file is manually maintained and uses absolute line numbers that become stale after any insertion.

## How to apply

1. After running --write, run the route-profile-precedence test immediately.
2. For every stale exception: find the NEW position by matching the `context` string (the exact code snippet) against `grep -n <pattern> <file>`.
3. Use Python to batch-update all stale entries at once — not individual edits — to avoid introducing new inconsistencies.
4. For synthesizer entries with `display-report-or-non-enforcement` category: these drift frequently; update line numbers only, preserve the note.
5. For `precedence-pattern-not-regex-recognized` entries: these may multiply (one old site becoming two new sites); add separate exception for each.

## Multi-zone shift when there are multiple insertions in the same file

When a task makes TWO insertions into the same file at different positions (e.g., a new function at line 231 and a gate block expansion at line 1131), there are TWO distinct shift zones:
- Lines after only the first insertion: +N₁ shift
- Lines after both insertions: +N₁ + N₂ shift

The Python remap script must be conditional (not a uniform offset):
```python
def shift(line):
    if line > SECOND_INSERT_OLD_LINE:
        return line + N1 + N2
    elif line > FIRST_INSERT_OLD_LINE:
        return line + N1
    else:
        return line
```

The "run --write and review" output from the route-profile-precedence test is the definitive ground truth — cross-check 2-3 specific OLD→NEW pairs to verify your shift arithmetic before bulk-remapping the answer-discard-sites.json.

## answer-discard-sites.json drift

The answer-discard-sites.json also references synthesizer line numbers. After code insertions:
- `synthesizedOutput: ""` patterns move; grep the entire file to find current positions.
- "canonical-contract-routed" entries fail the nearby-authorizeAnswerDiscard check when discard and authority sites drift apart.
- Fix: update the `lines` array in each entry to reflect new positions; remove entries for patterns that no longer exist as `synthesizedOutput: ""`.
- The "not-applicable" entries for the hard-withhold guard drift too — update line numbers in those as well.
