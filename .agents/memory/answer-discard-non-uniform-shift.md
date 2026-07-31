---
name: answer-discard-sites.json non-uniform C-ABANDON shift
description: The C-ABANDON insertion shifted answer-discard-sites.json entries by non-uniform amounts (+55 vs +66 lines) requiring individual Python remap, not a single uniform offset
---

## Rule
After any large insertion into routes.ts, do NOT assume a single uniform line-number shift across all answer-discard entries. Different sections may shift by different amounts. Always verify the actual scanner output and remap each affected entry individually via Python.

## What happened
The C-ABANDON insertion (~66 lines) shifted entries differently:
- Entries near the insertion point: +55 lines (entries 111, 112, 113, 138)
- Entries farther below: +66 lines (entries 114, 116, 117, 143)

The `answer-discard-sites-update-contexts.ts` script refreshes context strings but does NOT update line numbers. Context-based fallback matching only works when the context string is specific enough. Entries with generic contexts like `['}']` always need Python line remap.

## How to apply
After a large routes.ts insertion:
1. Run the structural audit test to see which sites fail.
2. For each failing site, find the closest existing entry by reason/context.
3. Compute the actual shift: new_line - old_line.
4. Update the lines[] array via Python script.
5. Run `answer-discard-sites-update-contexts.ts` to refresh context strings.
6. Rerun the audit test to confirm.

The scanner window is ±40 lines from the recorded lineNo, so shifts >40 always need explicit remap.
