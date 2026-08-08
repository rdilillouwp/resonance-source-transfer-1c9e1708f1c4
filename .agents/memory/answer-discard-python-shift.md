---
name: answer-discard-sites.json Python batch line shift procedure
description: How to fix answer-discard-sites.json baseline drift when lines are inserted early in scanned files; includes DRIFT_TOLERANCE details for both test checks.
---

# answer-discard-sites.json Python batch shift

## When to use
When code is inserted before many existing entries in `answer-discard-sites.json`,
BOTH the `authorizeAnswerDiscard nearby` check AND the `no unreviewed` check can fail:

- **"authorizeAnswerDiscard nearby"**: checks that `authorizeAnswerDiscard` falls within `[lineNo-40, lineNo+5]` of the recorded line. An insertion shifts both the recorded line and the authorizeAnswerDiscard position by the same amount — so this check is sensitive only when the recorded line was already near the ±40/+5 edge.
- **"no unreviewed"**: uses `DRIFT_TOLERANCE=12`. If the nearest reviewed line in the JSON is >12 away from a scanned discard site, the site is flagged as unreviewed. An insertion of >12 lines shifts all downstream entries past this window.

**The context-based fallback in update-contexts.ts does NOT help when the insertion is >12 lines** — the update-contexts script re-anchors context strings but does NOT update line numbers, and the "no unreviewed" check uses the recorded line numbers for the ±12 drift check.

## Procedure

```python
import json

with open('tests/unit/audits/answer-discard-sites.json') as f:
    data = json.load(f)

# Apply per-file shifts. Multiple files can be shifted in one pass.
# Example: phase-controller.ts +16 for lines > 4866, CPA +58 for all lines, routes +33 for lines >= 3177
PC_FILE = "server/lib/runtime/phase-controller.ts"
CPA_FILE = "server/lib/runtime/terminal-outcome/canonical-publication-decision.ts"
ROUTES_FILE = "server/routes.ts"

PC_THRESHOLD = 4866
PC_SHIFT = 16

CPA_SHIFT = 58

ROUTES_THRESHOLD = 3177
ROUTES_SHIFT = 33

updated_count = 0
for entry in data:
    f = entry.get('file', '')
    lines = entry.get('lines', [])
    if not lines:
        continue
    new_lines = list(lines)
    changed = False
    if f == PC_FILE:
        new_lines = [l + PC_SHIFT if l > PC_THRESHOLD else l for l in lines]
        if new_lines != lines: changed = True
    elif f == CPA_FILE:
        new_lines = [l + CPA_SHIFT for l in lines]
        if new_lines != lines: changed = True
    elif f == ROUTES_FILE:
        new_lines = [l + ROUTES_SHIFT if l >= ROUTES_THRESHOLD else l for l in lines]
        if new_lines != lines: changed = True
    if changed:
        entry['lines'] = new_lines
        updated_count += 1

print(f"Updated {updated_count} entries")
with open('tests/unit/audits/answer-discard-sites.json', 'w') as f:
    json.dump(data, f, indent=2)
    f.write('\n')
```

After the shift, run:
```
npx tsx scripts/audits/answer-discard-sites-update-contexts.ts
```

**Why:** DRIFT_TOLERANCE=12 is tight enough that a >12-line insertion moves all downstream entries
out of the coverage window. The shift must be applied before running update-contexts (which only
fixes context strings, not line numbers).

## For route-profile-precedence
Run the `--write` regeneration script (no manual remap needed — it fully regenerates):
```
npx tsx scripts/audits/route-profile-precedence-scan.ts --write
```

## Key invariant
After ANY structural insertion of >12 net lines in phase-controller.ts, canonical-publication-decision.ts,
or routes.ts, apply the Python remap before running structural-proof-audits. Do NOT run update-contexts
before the Python remap — it will record contexts at stale positions.
