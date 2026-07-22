---
name: Phase-controller uniform line-drift repair procedure
description: How to repair structural-proof-audit baselines after a top-of-file insertion in phase-controller.ts shifts all tracked entries.
---

## The pattern

When code is inserted near the very top of `server/lib/runtime/phase-controller.ts` (e.g., a module-level Map or exported test helpers), all line numbers below the insertion point shift uniformly. Both `answer-discard-sites.json` and `route-profile-reviewed-exceptions.json` use absolute line numbers for every phase-controller entry, so a single top-of-file insertion breaks all of them at once.

## Repair procedure

1. **Regenerate route-profile-read-sites.json** via:
   ```
   npx tsx scripts/audits/route-profile-precedence-scan.ts --write
   ```

2. **Apply uniform shift to all PC entries in answer-discard-sites.json** via Python:
   ```python
   import json
   with open('tests/unit/audits/answer-discard-sites.json') as f:
       data = json.load(f)
   for entry in data:
       if 'phase-controller' in entry.get('file', ''):
           entry['lines'] = [l + N for l in entry['lines']]
   with open('tests/unit/audits/answer-discard-sites.json', 'w') as f:
       json.dump(data, f, indent=2, ensure_ascii=False)
       f.write('\n')
   ```
   where N = number of lines inserted.

3. **Apply uniform shift to PC entries in route-profile-reviewed-exceptions.json** via Python:
   ```python
   import json
   with open('tests/unit/audits/route-profile-reviewed-exceptions.json') as f:
       data = json.load(f)
   for entry in data:
       if 'phase-controller' in entry.get('file', ''):
           entry['line'] = entry['line'] + N
   with open('tests/unit/audits/route-profile-reviewed-exceptions.json', 'w') as f:
       json.dump(data, f, indent=2, ensure_ascii=False)
       f.write('\n')
   ```

4. **Run structural-proof-audits** and inspect residual failures — some may be genuinely new sites added by the same task (not purely drifted), or secondary sites within dead-code functions now newly detected. Add those to the appropriate entries.

**Why:** The JSON does not store file content hashes — only line numbers. A single top-of-file insertion makes every entry in the file stale simultaneously. The Python uniform-shift approach is the canonical repair.

**How to apply:** After any Task that modifies the top portion of phase-controller.ts (imports, module-level declarations, exported helpers) and the structural-proof-audits workflow subsequently fails.
