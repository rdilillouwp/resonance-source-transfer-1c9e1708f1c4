---
name: Audit baseline drift protocol
description: How to repair answer-discard-sites.json, route-profile-reviewed-exceptions.json, and route-profile-read-sites.json after line insertions in phase-controller.ts or final-answer-synthesizer.ts
---

# Audit Baseline Drift Protocol

## Rule
Every line insertion in `phase-controller.ts` or `final-answer-synthesizer.ts` shifts ALL downstream line numbers in three baseline files. The audit tests fail immediately (route-profile-precedence.test.ts, answer-discard-sites.test.ts).

**Why:** The structural-proof-audit scanners read the *current* file at the line numbers stored in the JSON baselines. When lines shift, the scanner either finds different code at the old position or finds "unreviewed" sites at the new positions.

## How to Apply

### Step 1 — Regenerate route-profile-read-sites.json
```bash
npx tsx scripts/audits/route-profile-precedence-scan.ts --write
```
(ts-node fails on ESM .ts — use npx tsx only)

### Step 2 — Determine the shift per zone

Run the audit test to get the scanner's own diff output:
```bash
npx vitest run tests/unit/audits/route-profile-precedence.test.ts
```

The output lists:
- "NEW sites not in baseline" — the NEW (current file) positions
- "Sites removed from live code but still in baseline" — the OLD (JSON) positions

Match corresponding entries (same file+column+name) to compute the exact shift per zone.

Example from a +33 + +61 two-insertion run:
- Old 2433 → New 2466: shift = +33 (line was between insertion points)
- Old 3446 → New 3540: shift = +94 (line was above both insertion points)

**Key:** When multiple insertions land at different locations in the same file, compute a shift per zone — not a single uniform shift. Use the scanner output to determine zone boundaries empirically; do not estimate from line counts.

### Step 3 — Refresh answer-discard-sites.json contexts (covers ±N import drift)

After Task #2540, both audit tests use context-based fallback matching in addition to
exact line numbers.  For small import-only drift (±1–5 lines) simply run:

```bash
npx tsx scripts/audits/answer-discard-sites-update-contexts.ts
```

This re-anchors the `contexts` array in every entry to the current source line text so
the test's context-based fallback stays accurate.  For large structural insertions (new
functions, blocks) that move sites by many lines, also update the `lines` arrays manually
with the Python script below.  The field is `lines` (array), NOT `lineNo`.

```python
import json

# Example zones for two insertions: BOUND_1 (smaller insertion) and BOUND_2 (larger)
BOUND_1 = 1363  # FIX-A insertion point in original file
BOUND_2 = 3000  # FIX-B insertion point in original file (approximate)
S1 = 33         # Lines inserted by FIX-A
S2 = 94         # Total shift for lines >= BOUND_2 (S1 + FIX-B lines)

def remap(n):
    if n >= BOUND_2: return n + S2
    if n >= BOUND_1: return n + S1
    return n

with open('tests/unit/audits/answer-discard-sites.json') as f:
    data = json.load(f)

for e in data:
    if 'phase-controller' in e.get('file', ''):
        old = e.get('lines', [])
        e['lines'] = [remap(l) for l in old]

with open('tests/unit/audits/answer-discard-sites.json', 'w') as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
```

### Step 4 — Update route-profile-reviewed-exceptions.json stale entries

Exceptions that reference old phase-controller.ts line numbers become "stale" entries. The test reports them as:
```
"The following reviewed exceptions no longer correspond to an unguarded site"
  server/lib/runtime/phase-controller.ts:9950:22
```

Update each stale entry's `line` field to its new position (old + shift). Add a brief note in the `note` field documenting the drift.

### Step 5 — Verify
```bash
npx vitest run tests/unit/audits/
```
All 6+ audit test files must pass.

## Common Mistakes

- Using `lineNo` as the JSON key — the correct field is `lines` (array)
- Assuming a single uniform shift when multiple insertions landed at different locations
- Forgetting that route-profile-reviewed-exceptions.json also needs updating (separate from answer-discard-sites.json)
- Using `ts-node` instead of `npx tsx` to run the --write scan script
