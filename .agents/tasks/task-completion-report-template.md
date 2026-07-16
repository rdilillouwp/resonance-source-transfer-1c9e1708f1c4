# RESONANCE Task Completion Report

## Verdict

COMPLETE / PARTIAL / FAILED

## Task

Task number:
Branch:
Commit(s):

## Summary

Brief statement of what changed.

## Root Causes Fixed

### Bug ID

Root cause:
Old behavior:
New behavior:
Invariant now enforced:

## Files Changed

Output of:

```bash
git diff --name-only main...HEAD
```

For each file:
- reason changed;
- ownership table match: yes/no.

## Interface Contract Review

Did any exported function change behavior?
Did any return value change?
Did any error path change?
Did any logging behavior change?
Did any persistence behavior change?
Did any public JSON change?
Did any benchmark output format change?
Did any timing/retry/concurrency behavior change?

For every yes, document before/after.

## Tests Run

Command:
Exit code:
Result summary:

Include:
- task-specific tests;
- relevant golden cases;
- `npx tsc --noEmit`.

## Golden Cases Status

- GC-1:
- GC-2:
- GC-3:
- GC-4:
- GC-5:
- GC-6:

State pass/fail/skipped/pending and why.

## Branch Contamination Check

Modified files outside ownership table:

- None

or list violations.

## Assumptions Made

- No undocumented assumptions introduced.

or list assumptions.

## Future Task Discoveries

### Discovery 1
Severity:
Files:
Why current task cannot fix it:
Recommended owner:

If none:

- None.

## Deferred Items

List anything intentionally deferred and why.

If none:

- None.

## Rollback Command

Code rollback:

```bash
git revert <commit>
```

Data rollback:

```bash
# if applicable
```

## Benchmark Comparability Impact

State one:

- No benchmark comparability impact.
- Historical benchmark scores invalidated because: [reason].

## Pre-Plan Code Read Evidence

For every step in the plan, cite: file, line range, quoted original code, quoted replacement. An unevidenced claim ("I read the file") is a rule violation on the same footing as fabricating results.

| File | Lines | Original Code (quoted) | Replacement (quoted) |
|------|-------|------------------------|----------------------|
| | | | |

If no plan steps modified code (documentation-only task), state explicitly: "No code changes — pre-plan code read not applicable."

## Final Verification Statement

I verified:
- task scope completed;
- root cause removed;
- regression coverage added;
- no unowned files modified;
- no suppressions added;
- tests passed after rebase;
- completion report is accurate;
- pre-plan code read evidence is attached for every modified code location.
