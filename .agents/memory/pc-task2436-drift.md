---
name: Phase-controller uniform line-drift repair procedure
description: How to repair structural-proof-audit baselines after a top-of-file insertion in phase-controller.ts shifts all tracked entries.
---

## Pattern A: single insertion point (uniform shift)

When code is inserted at a single location in `server/lib/runtime/phase-controller.ts`, all line numbers below the insertion point shift uniformly by N. Both `answer-discard-sites.json` and `route-profile-reviewed-exceptions.json` use absolute line numbers, so the insertion breaks all entries after the cutoff simultaneously.

Repair: apply one Python loop with `l + N` for all PC entries with `line >= cutoff`.

## Pattern B: multiple insertion points (region-based shift)

When a task makes 2 or more insertions at different locations in phase-controller.ts (e.g., modifying two call sites plus adding a sort block), the drift is non-uniform. Each region between insertion points accumulates a different cumulative shift. **Do NOT apply a uniform shift** — it will over-shift early entries and under-shift later ones.

Repair procedure for multi-insertion tasks:

1. Identify each insertion's original line and size:
   - Insertion 1 at line L1, adds D1 lines → all lines ≥ L1+1 shift +D1
   - Insertion 2 at line L2 (original), adds D2 lines → all lines ≥ L2+1 shift +D1+D2
   - Insertion 3 at line L3 (original), adds D3 lines → all lines ≥ L3+1 shift +D1+D2+D3

2. Write a region-based shift function:
   ```python
   def shift_pc(line):
       if line < L1 + 1: return line
       if line <= L2:     return line + D1
       if line <= L3:     return line + D1 + D2
       return line + D1 + D2 + D3
   ```

3. Apply via Python to both JSON files:
   ```python
   import json
   with open('tests/unit/audits/answer-discard-sites.json') as f:
       data = json.load(f)
   for entry in data:
       if 'phase-controller' in entry.get('file', ''):
           entry['lines'] = [shift_pc(l) for l in entry['lines']]
   with open('tests/unit/audits/answer-discard-sites.json', 'w') as f:
       json.dump(data, f, indent=2)

   with open('tests/unit/audits/route-profile-reviewed-exceptions.json') as f:
       data = json.load(f)
   for entry in data:
       if 'phase-controller' in entry.get('file', ''):
           entry['line'] = shift_pc(entry['line'])
   with open('tests/unit/audits/route-profile-reviewed-exceptions.json', 'w') as f:
       json.dump(data, f, indent=2)
   ```

4. Regenerate route-profile-read-sites.json (always, regardless of pattern):
   ```
   npx tsx scripts/audits/route-profile-precedence-scan.ts --write
   ```

5. Run structural-proof-audits — inspect residual failures (genuinely new sites, not drift).

**Why:** The JSON stores only absolute line numbers. With a single insertion, a uniform shift is correct. With multiple insertions at different file locations, regions between them accumulate different cumulative offsets — uniform shift produces wrong results for entries in intermediate regions.

**How to apply:** After any Task that modifies phase-controller.ts at more than one location and structural-proof-audits fail. Validate the shift magnitudes against the "OLD site → NEW site" diff printed by the failing test before coding the repair script.
