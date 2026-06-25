# RESONANCE Task Completion Report Template

Use this template for every task. A task is not complete until this report is produced.

---

# Task Completion Report — Task [NUMBER]: [TITLE]

## Verdict

COMPLETE / PARTIAL / FAILED

*(PARTIAL requires documenting exactly what was completed and what was deferred. FAILED requires documenting why.)*

---

## Confidence Assessment

```
Architecture confidence:  High / Medium / Low
  Evidence: [what was read and verified — specific files and sections]

Behavior confidence:  High / Medium / Low
  Evidence: [tests run, golden cases, manual inspection — specific commands and results]

Performance confidence:  High / Medium / Low
  Evidence: [load analysis, cache behavior, timer analysis — or "N/A — no performance-sensitive changes"]

Security confidence:  High / Medium / Low
  Evidence: [security checklist items verified — or "N/A — no security-sensitive changes"]

Unknowns remaining:
  - [any unresolved questions about correctness]
  - [any paths not covered by tests]
  - [any assumptions that could be wrong]
  - None. (if all resolved)
```

Confidence scale:
- **High**: verified by test, `tsc`, and code review; no plausible failure mode remaining
- **Medium**: verified by code inspection; no known failure mode but test coverage incomplete
- **Low**: analysis only; no test verification; plausible failure mode exists

> A task with Low confidence on any dimension is at most PARTIAL. Never claim COMPLETE with Low confidence.

---

## Task

- **Task number:**
- **Branch:**
- **Commit(s):**
- **Merge position:**

---

## Summary

Brief statement (2–4 sentences) of what changed, why, and what invariant is now enforced.

---

## Root Causes Fixed

*(One section per bug. Skip for non-bug tasks.)*

### Bug [ID]

- **Root cause:**
- **Previous (broken) behavior:**
- **Violated invariant:**
- **New behavior:**
- **Invariant now enforced:**

---

## Files Changed

Output of:
```bash
git diff --name-only main...HEAD
```

For each file:
| File | Reason Changed | In Ownership Table? |
|------|---------------|---------------------|
| | | Yes / No |

---

## Interface Contract Review

Answer each question. For every "Yes," document before/after behavior:

| Question | Answer |
|----------|--------|
| Did any exported function change behavior? | Yes / No |
| Did any return value change? | Yes / No |
| Did any error path change? | Yes / No |
| Did any logging behavior change? | Yes / No |
| Did any persistence behavior change? | Yes / No |
| Did any public JSON shape change? | Yes / No |
| Did any benchmark output format change? | Yes / No |
| Did any timing/retry/concurrency behavior change? | Yes / No |

For every Yes:
```
Interface: <function/type/endpoint>
Before: <old behavior>
After: <new behavior>
Reason: <why>
Downstream impact: <what was updated>
```

---

## Verification Hierarchy

Record results at each level:

```
Level 1 — COMPILATION
  Command: npx tsc --noEmit
  Exit code: [0 / nonzero]
  Result: PASS / FAIL

Level 2 — OWNED UNIT TESTS
  Command: npx vitest run --config vitest.unit.config.ts
  Exit code: [0 / nonzero]
  Result: PASS / FAIL
  Tests affected: [N tests run, N passed]

Level 3 — INTEGRATION TESTS (if applicable)
  Command: npx vitest run --config vitest.integration.config.ts
  Exit code: [0 / nonzero / N/A]
  Result: PASS / FAIL / N/A

Level 4 — REGRESSION TESTS
  New test: [test file and test name]
  Simulates: [what old failure mode it reproduces]
  Result: PASS / FAIL

Level 5 — GOLDEN CASES
  Command: npx vitest run --config vitest.golden-cases.config.ts
  Result: PASS / FAIL / N/A
  Cases affected: [list any that failed, with reason]

Level 6 — BENCHMARKS AFFECTED
  Benchmark impact: YES / NO / N/A
  If YES: [what changed and why historical scores are non-comparable]
  Status: NOT RUN (no user authorization) / AUTHORIZED AND RUN

Level 7 — DOCUMENTATION
  Skills updated: [list skill files]
  Architecture docs updated: [list master docs]
  Result: COMPLETE / N/A

Level 8 — COMPLETION REPORT
  This document.
```

---

## Golden Cases Status

| Case | Status | Notes |
|------|--------|-------|
| GC-1 | pass / fail / skipped / pending | |
| GC-2 | pass / fail / skipped / pending | |
| GC-3 | pass / fail / skipped / pending | |
| GC-4 | pass / fail / skipped / pending | |
| GC-5 | pass / fail / skipped / pending | |
| GC-6 | pass / fail / skipped / pending | |

---

## Branch Contamination Check

```bash
git diff --name-only main...HEAD
```

Modified files outside ownership table:
- None

*(Or list violations and explain each.)*

---

## Assumptions Made

- No undocumented assumptions introduced.

*(Or list each assumption with its risk and whether it is covered by a test.)*

---

## Future Task Discoveries

*(Record newly found defects. Do not fix them in this task.)*

### Discovery 1
- **Severity:** Critical / High / Medium / Low
- **Files:**
- **Description:**
- **Why current task cannot fix it:**
- **Recommended owner:**

*(If none: "None.")*

---

## Deferred Items

*(List anything intentionally deferred and why.)*

- None.

*(Or list with explicit deferral reason.)*

---

## Rollback Command

Code rollback:
```bash
git revert <commit>
```

Data rollback (if migration was applied):
```bash
npx tsx scripts/backfill/<reverse-script>.ts --reverse --dry-run
# After operator review:
npx tsx scripts/backfill/<reverse-script>.ts --reverse
```

---

## Benchmark Comparability Impact

State one:
- No benchmark comparability impact.
- Historical benchmark scores invalidated because: *[reason — e.g., synthesis pipeline changed, judge model changed, output format changed]*.

---

## Final Verification Statement

I verified:
- [ ] Entire task read before coding
- [ ] Dependency analysis completed
- [ ] Root cause removed (not symptom-patched)
- [ ] All update sites searched and found via grep
- [ ] All consumers identified before implementation
- [ ] Regression coverage added
- [ ] No unowned files modified
- [ ] No compiler/test suppressions added
- [ ] Level 1–4 of verification hierarchy completed
- [ ] Confidence assessment is accurate and evidence-backed
- [ ] `git diff --name-only main...HEAD` reviewed
- [ ] Completion report is accurate and complete

---

## Notes

*(Any additional context that future agents should know about this task's implementation.)*
