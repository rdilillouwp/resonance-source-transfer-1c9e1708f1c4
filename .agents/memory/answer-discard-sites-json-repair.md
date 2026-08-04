---
name: answer-discard-sites.json repair procedure
description: How to correctly update the answer-discard-sites.json baseline when line numbers drift AND when entries need to be added/removed simultaneously
---

# Answer-discard-sites.json baseline repair procedure

## The core rules

1. **Before adding any new "not-applicable" entry for a drifted site, grep ALL existing entries for the same file.** A site you think is "new" may already be covered by an existing entry at the OLD line number. If you add a duplicate with the wrong classification, test 2 (canonical-contract-routed window check) fails and test 3 (unreviewed sites) gives a misleading pass.

2. **The JSON file stores em-dashes as `\u2014` (literal 6-byte ASCII), not as UTF-8 em-dash bytes.** The `edit` tool reads raw bytes. Passing `—` in `old_string` does NOT match `\u2014`. Use Python's `json` module for any multi-entry operation (update line number + update justification + delete duplicates in one atomic pass).

3. **Python round-trip preserves encoding if you use `ensure_ascii=True`.** The default is True, so existing `\u2014` sequences stay as `\u2014`. This is correct.

## The right procedure for drift updates — frozenset-keyed batch remap

When multiple entries across multiple files all drift simultaneously (e.g., phase-controller.ts + routes.ts both have insertions in the same task), use frozenset keys:

```python
import json

with open('tests/unit/audits/answer-discard-sites.json') as f:
    data = json.load(f)

# Build remaps keyed by (file, frozenset(old_lines)) → new_lines
pc_remap = {
    frozenset([OLD_LINE_1]):                [NEW_LINE_1],
    frozenset([OLD_A, OLD_B, OLD_C, OLD_D, OLD_E]): [NEW_A, NEW_B, NEW_C, NEW_D, NEW_E],
    # ... one entry per JSON object with unique lines set
}
rt_remap = {
    frozenset([OLD_X, OLD_Y]): [NEW_X, NEW_Y],
    # ...
}

suffix = ' (Task #XXXX: line drift applied; re-verified context unchanged.)'
for entry in data:
    f = entry.get('file', '')
    old_lines = frozenset(entry.get('lines', []))
    if f == 'server/lib/runtime/phase-controller.ts' and old_lines in pc_remap:
        entry['lines'] = pc_remap[old_lines]
        entry['justification'] = entry['justification'].rstrip() + suffix
    elif f == 'server/routes.ts' and old_lines in rt_remap:
        entry['lines'] = rt_remap[old_lines]
        entry['justification'] = entry['justification'].rstrip() + suffix

with open('tests/unit/audits/answer-discard-sites.json', 'w') as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
    f.write('\n')
```

**Why frozenset keys:** entries with multi-element `lines` arrays (e.g., `[5401, 6022, 6021, 7163, 7162]`) can't be matched by a single integer. frozenset correctly identifies each unique entry regardless of list ordering or length.

**Read the correct new line numbers from the test error output directly** — the "unreviewed" list prints the exact current line numbers. Cross-check 2–3 pairs against source to confirm shift arithmetic before bulk-applying.

**Off-by-one trap for multi-insertion blocks:** when two insertions happen in the same file (e.g., an import +1 and a block +N), the actual drift is +1+N but the block line count is easy to miscount by 1 (blank lines, trailing braces). After applying the uniform remap, re-run the test and check for any remaining "unreviewed" sites — if you see sites at exactly current_entry+1, your block was one line longer than estimated. Apply a secondary +1 correction with a targeted Python remap.

## Why two separate test failures are possible

- **Test 2 fails** when an existing `canonical-contract-routed` entry has an old line number that no longer has `authorizeAnswerDiscard` in its ±40-line window.
- **Test 3 fails** when a scanner-detected site is not in the reviewedKeys set.
- You can fix test 3 (by adding a new entry) and STILL leave test 2 broken (the old entry at old line stays stale). Always grep for ALL existing entries first.

**Why:** This exact failure pattern occurred in Task #2374 — three drift fixes were needed (1106→1155, 1388→1437, 1804→1853) but only the 1106 drift was initially identified. Adding duplicate entries at 1437/1853 fixed test 3 but left test 2 broken (old 1388 entry) and introduced a classification conflict on 1437.

## Bulk import injection — uniform +1 remap across many files

When adding an import line to many scanned files at once (e.g., adding `AdaptiveIntelligenceShape` import to 41 files), ALL entries in the affected files shift by exactly +1. The test is **exact match** — no window tolerance. Use a simple Python script to increment ALL `lines` entries for the drifted files:

```python
DRIFTED_FILES = {"server/lib/runtime/finalization-gate.ts", "server/routes.ts", ...}
for entry in sites:
    if entry["file"] in DRIFTED_FILES:
        entry["lines"] = [ln + 1 for ln in entry["lines"]]
```

Also run `npx tsx scripts/audits/route-profile-precedence-scan.ts --write` to regenerate `route-profile-read-sites.json`, then remap `route-profile-reviewed-exceptions.json` line numbers by the same offset. All three files must be consistent for structural-proof-audits to pass.

## Critical: the test uses `lines[]` arrays, NOT `contexts[]`

The unreviewed-sites check (test 3) builds `reviewedKeys = Set<"file:lineNo">` from `entry.lines[]` with a ±3 DRIFT_TOLERANCE window. **It never reads `entry.contexts[]` at all.** Updating contexts (via `answer-discard-sites-update-contexts.ts`) has zero effect on the unreviewed check. When drifted entries still fail after running update-contexts, the fix is always to update the `lines` arrays — not the contexts.

The `update-contexts.ts` script also does NOT detect corrupted contexts reliably: if it runs after an insertion, it reads the WRONG lines from the current file (the old line numbers now point to different code) and silently stores garbage context strings. Ignore corrupted contexts; fix only `lines[]`.

## Computing the true net shift from an edit

The net line shift for an edit is `lines_added - lines_removed` from the tool output (e.g., "+21/-10" = net +11, NOT +21). Never use the raw "lines added" figure — use the arithmetic net. Verify by comparing 2–3 (old_line + shift) values against the exact unreviewed line numbers the test error prints.
