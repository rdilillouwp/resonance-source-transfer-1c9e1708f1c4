---
name: answer-discard-sites.json Python batch line shift procedure
description: How to fix answer-discard-sites.json baseline drift when lines are inserted early in phase-controller.ts or other scanned files.
---

# answer-discard-sites.json Python batch shift

## When to use
When code is inserted before many existing entries in `answer-discard-sites.json`,
the `±40` authorizeAnswerDiscard window check will fail for all shifted entries.
The update-contexts script only refreshes context strings — it does NOT update
line numbers. Use this Python procedure for bulk line shifts.

## Procedure

```python
import json

with open('tests/unit/audits/answer-discard-sites.json') as f:
    data = json.load(f)

FILE = 'server/lib/runtime/phase-controller.ts'
SHIFT_THRESHOLD = 188  # line where insertion began (0-based: after this line)
SHIFT = 26             # number of lines inserted

changed = 0
for entry in data:
    if entry.get('file') == FILE:
        entry['lines'] = [
            ln + SHIFT if ln > SHIFT_THRESHOLD else ln
            for ln in entry.get('lines', [])
        ]
        changed += sum(1 for ln in entry['lines'] if ln > SHIFT_THRESHOLD)

with open('tests/unit/audits/answer-discard-sites.json', 'w') as f:
    json.dump(data, f, indent=2)
```

After the shift, run:
```
npx tsx scripts/audits/answer-discard-sites-update-contexts.ts
```

**Why:** The test checks `authorizeAnswerDiscard` in `[lineNo-40, lineNo+5]`.
An insertion of N lines shifts recorded line numbers outside this window.
The context-based fallback re-finds the null line but the check uses the JSON
line number for the proximity window — so the JSON must be updated first.

## For route-profile-precedence
Run the `--write` regeneration script:
```
npx tsx scripts/audits/route-profile-precedence-scan.ts --write
```
Then verify `route-profile-reviewed-exceptions.json` still has correct entries
for any shifted exception lines (especially phase-classification.ts entries,
which shift when code is inserted near the top of that file).
