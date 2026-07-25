---
name: Dynamic import to avoid audit baseline drift in finalization-gate.ts
description: When finalization-gate.ts needs a new module, use an inline dynamic import() instead of a top-level static import to avoid shifting all tracked line numbers in the structural-proof-audit baselines.
---

## Rule

When adding a new dependency to `server/lib/runtime/finalization-gate.ts`, use a dynamic `await import("./module")` call inline at the point of use rather than adding a top-level `import` statement.

**Why:** `finalization-gate.ts` has two checked-in baseline files that track exact line numbers for scanner verification:
- `tests/unit/audits/answer-discard-sites.json` — tracks `finalPublicAnswer: null` (and related field) discard sites
- `tests/unit/audits/route-profile-reviewed-exceptions.json` — tracks reviewed `routeProfile` read sites

These baselines have ~20 finalization-gate.ts entries across lines 500–4250. Any top-level import added shifts every one of them by +1, requiring a manual Python remap on both files. `answer-discard-sites.json` has no `--write` script; both files must be hand-updated.

**How to apply:** Inline the import at the call site:
```ts
// Good: no line-shift, no baseline update needed
const _sps = (await import("./output-sanitizer")).stripPublicBodyScaffold;
```
```ts
// Or destructure with alias (same pattern already used for validateAndGateOutput):
const { validateAndGateOutput: _fn } = await import("./final-output-quality-gate");
```

If a top-level import is truly unavoidable (e.g., a type import), regenerate `route-profile-read-sites.json` with `npx tsx scripts/audits/route-profile-precedence-scan.ts --write`, then Python-remap both exception files by +N lines for all finalization-gate.ts entries.
