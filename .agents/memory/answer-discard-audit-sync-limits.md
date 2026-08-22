---
name: answer-discard-sites.json audit-sync limits and manual remap protocol
description: The audit:sync script (update-contexts --fix-lines) updates context strings only, not lines[] values, when context strings have changed too much. Manual Python remap is required for large shifts.
---

## The Rule

`audit:sync` / `update-contexts --fix-lines` re-anchors entries whose stored `contexts[]` strings still match the current file content. When an insertion block changes the surrounding context (e.g. a large comment block is inserted adjacent to the discard site), the context matcher can't find the old string — it silently skips those entries, leaving stale `lines[]` values.

**Why:** The scanner runs `reviewedKeys.has("file:lineNo")` exact match, then a ±12 line window fallback. Stale entries shifted >12 lines by code insertions appear as "unreviewed" sites even though they WERE previously reviewed. The audit test then reports them as new violations.

## Manual Remap Protocol

1. Compute cumulative shifts from `git diff HEAD` hunk headers (`@@ -a,b +c,d @@`). Shifts are additive across hunks.
2. For each "unreviewed" site (new line number), compute `old_line = new_line - cumulative_shift`.
3. Find the JSON entry with `lines[]` containing a value close to `old_line`.
4. If found within ±25 lines: update that entry's `lines[]` to `new_line`.
5. If not found: classify the site (PDO null → not-applicable; authorizeAnswerDiscard present within ±40 → canonical-contract-routed) and add a new entry.

For "missing authorizeAnswerDiscard" entries: if the registered `lineNo` points at stale code (comment/function-def), find the nearest actual discard return line such that `authorizeAnswerDiscard` is within [lineNo-40, lineNo+5].

## Window Rules (from the test)
- `reviewedKeys` check: exact `file:lineNo` match
- Fallback: `Math.abs(registeredLine - scannerLine) <= 12` for any registered line in the same file
- authorizeAnswerDiscard window: [lineNo-40, lineNo+5] — asymmetric; the call must appear at most 40 lines ABOVE or 5 lines BELOW the registered null line
- If authorizeAnswerDiscard is BELOW the null write by >5 lines, update the registered line to a position where the call is within [lineNo-40, lineNo+5]

## After Remap

Run `npx tsx scripts/audits/audit-sync.ts` to refresh context strings for newly updated entries. Then re-run `npx vitest run tests/unit/audits/answer-discard-sites.test.ts` to confirm both tests pass.

## Important Operational Boundary

`--fix-lines` can rewrite entries whose stored contexts happen to match unrelated current source, especially when the workspace already contains stale or unresolvable context records. If it reports unresolvable contexts or changes entries outside the edited source zones, discard those incidental rewrites and remap only the entries proven by the scanner's current line output.

**Why:** An automatic re-anchor is not proof that the matched context is the intended discard site. Accepting unrelated rewrites can make previously passing phase-controller audit entries fail while obscuring the one real line-shift repair.

**How to apply:** Review the diff immediately after `audit:sync`; retain only edits tied to the current source insertion and verify with both structural audit tests before completion.
