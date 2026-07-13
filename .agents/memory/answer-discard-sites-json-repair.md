---
name: answer-discard-sites.json repair procedure
description: How to correctly update the answer-discard-sites.json baseline when line numbers drift AND when entries need to be added/removed simultaneously
---

# Answer-discard-sites.json baseline repair procedure

## The core rules

1. **Before adding any new "not-applicable" entry for a drifted site, grep ALL existing entries for the same file.** A site you think is "new" may already be covered by an existing entry at the OLD line number. If you add a duplicate with the wrong classification, test 2 (canonical-contract-routed window check) fails and test 3 (unreviewed sites) gives a misleading pass.

2. **The JSON file stores em-dashes as `\u2014` (literal 6-byte ASCII), not as UTF-8 em-dash bytes.** The `edit` tool reads raw bytes. Passing `—` in `old_string` does NOT match `\u2014`. Use Python's `json` module for any multi-entry operation (update line number + update justification + delete duplicates in one atomic pass).

3. **Python round-trip preserves encoding if you use `ensure_ascii=True`.** The default is True, so existing `\u2014` sequences stay as `\u2014`. This is correct.

## The right procedure for drift updates

```python
import json, copy

with open('tests/unit/audits/answer-discard-sites.json', 'r') as f:
    data = json.loads(f.read())

for entry in data:
    if entry.get('file') == TARGET_FILE:
        if OLD_LINE in entry.get('lines', []):
            entry = copy.deepcopy(entry)
            entry['lines'] = [NEW_LINE]
            entry['justification'] += ' (Task #XXXX: line drifted OLD->NEW; re-verified.)'
        # Remove spurious duplicate:
        if NEW_LINE in entry.get('lines', []) and 'wrong-classification' in entry.get('classification',''):
            continue  # skip = delete

with open('tests/unit/audits/answer-discard-sites.json', 'w') as f:
    json.dump(data, f, indent=2, ensure_ascii=True)
    f.write('\n')
```

## Why two separate test failures are possible

- **Test 2 fails** when an existing `canonical-contract-routed` entry has an old line number that no longer has `authorizeAnswerDiscard` in its ±40-line window.
- **Test 3 fails** when a scanner-detected site is not in the reviewedKeys set.
- You can fix test 3 (by adding a new entry) and STILL leave test 2 broken (the old entry at old line stays stale). Always grep for ALL existing entries first.

**Why:** This exact failure pattern occurred in Task #2374 — three drift fixes were needed (1106→1155, 1388→1437, 1804→1853) but only the 1106 drift was initially identified. Adding duplicate entries at 1437/1853 fixed test 3 but left test 2 broken (old 1388 entry) and introduced a classification conflict on 1437.
