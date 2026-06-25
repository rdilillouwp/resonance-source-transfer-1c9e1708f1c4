# RESONANCE Runtime Reasoning Protocol

This document teaches agents HOW TO THINK before, during, and after every engineering task. The Engineering Constitution tells you what is permitted. This document tells you how to reason through any problem you encounter on RESONANCE.

Every agent executing a task on RESONANCE must internalize this reasoning loop. It is not optional.

---

## The Core Reasoning Loop

Before writing a single line of code, you must complete every step in this loop. Steps cannot be reordered or skipped.

```
Step 1 — UNDERSTAND THE INVARIANT
         ↓
Step 2 — IDENTIFY EVERY CONSUMER
         ↓
Step 3 — SEARCH ALL UPDATE SITES
         ↓
Step 4 — DETERMINE OWNERSHIP
         ↓
Step 5 — DETERMINE BEHAVIORAL CHANGE
         ↓
Step 6 — IMPLEMENT MINIMAL FIX
         ↓
Step 7 — VERIFY
         ↓
Step 8 — REPORT
```

---

## Step 1 — Understand the Invariant

Before touching any code, ask:
- **What invariant is this code supposed to enforce?**
- **What invariant was violated to cause this bug?**
- **What would a correct fix need to guarantee?**

If you cannot answer these questions, you do not understand the task well enough to fix it. Read more. Do not guess.

Examples:
- "The finalization gate must never produce certified when trust extraction failed."
- "A phase must never be marked phase_passed with null output."
- "The adversarial firewall must execute at synthesis and finalization, not just one."

A fix that does not address the violated invariant is not a fix — it is a liability.

---

## Step 2 — Identify Every Consumer

After understanding the invariant, map every system that depends on the code you are about to change.

Ask:
- What reads the output of this function?
- What DB column does this affect?
- What API endpoint exposes this?
- What UI component renders this?
- What benchmark tests this?
- What audit log records this?
- What downstream system depends on the current behavior?

Do not limit your thinking to the immediate caller. Trace the full call graph downstream until you reach the user-visible surface.

Example for `publication_state`:
```
Finalization gate sets it
  → persistTerminalOutcome reads it → DB
  → API responses expose it → Client badge component
  → Certificate generator uses it → PDF/HTML
  → Benchmark scorer reads it → Quality score
  → Audit log records it → Investigation trail
  → Admin export contains it → Operator visibility
  → Migration compatibility depends on it → Future schema changes
```

---

## Step 3 — Search All Update Sites

Before editing, always confirm the exact scope of the change required.

For any change involving a constant, type, function name, or semantic value:

```bash
# 1. Search for the exact identifier
grep -rn "identifier" server/ shared/ client/ | grep -v node_modules

# 2. Search for related identifiers (synonyms, import aliases)
grep -rn "relatedName\|alias" server/ shared/ client/ | grep -v node_modules

# 3. Confirm file exists before editing
ls <file-path>

# 4. Count update sites
grep -rn "identifier" server/ shared/ client/ | wc -l
```

Do not estimate. Do not assume you know all update sites. Grep is cheaper than a production bug.

For terminal states, always run:
```bash
grep -rn "TerminalState\|TERMINAL_STATES\|terminal_assessment" shared/ server/ client/ | head -50
```

For publication states, always run:
```bash
grep -rn "publication_state\|PublicationState\|PublicationContract\|certified\|advisory\|withheld\|terminal_state\|tryClaimFinalization" server/ shared/ client/ | head -50
```

For model names, always run:
```bash
grep -rn '"gpt\|"claude\|"gemini' server/ | grep -v node_modules | grep -v model-defaults.ts
```

---

## Step 4 — Determine Ownership

With update sites in hand, apply the ownership rule:

```
FOR EACH file that needs to be changed:
  IF file is in the task ownership table:
    → You may modify it
  ELSE IF modification is clearly required:
    → STOP. Document the dependency. Report to user.
  ELSE IF change is opportunistic:
    → Record in Future Task Discoveries. Do NOT fix.
```

If you need to touch an unowned file to complete the task:
1. State the file name
2. State why it is needed
3. State which subsystem owns it
4. State whether the task can proceed without it
5. State the exact deferred work

Do not modify an unowned file and hope it passes review.

---

## Step 5 — Determine Whether Behavior Changes

This is the most important analytical step.

Answer every question in the Semantic Diff Review before writing code:

| Question | If Yes → Required Action |
|----------|--------------------------|
| Does any exported function change behavior? | Document old and new behavior |
| Does any return value change? | Check all callers for assumptions |
| Does any error path change? | Verify error consumers still work |
| Does any logging behavior change? | Confirm no PII exposed |
| Does any persistence behavior change? | Verify migration required or not |
| Does any public JSON shape change? | Verify all API consumers still work |
| Does any benchmark output format change? | Note historical non-comparability |
| Does any timing/retry/concurrency change? | Check for race conditions |

For every "yes" answer: write old behavior, new behavior, reason, downstream impact. Write this BEFORE implementation, not after.

---

## Step 6 — Implement Minimal Fix

Now you are ready to code. The minimal correct fix is:
- Exactly what is needed to restore the violated invariant
- Nothing more
- Nothing less

Checklist before each edit:
- [ ] This edit is the minimum needed to restore the invariant
- [ ] This file is in the ownership table
- [ ] I have not introduced new behavior unrelated to the fix
- [ ] I have not added opportunistic cleanup

The temptation to "clean up nearby code" is strongest when you are in a file. Resist it. Record anything worth fixing in Future Task Discoveries.

---

## Step 7 — Verify

Verification has a mandatory ordering. Never skip a level or jump ahead.

```
Level 1: COMPILATION
   npx tsc --noEmit → must exit 0 before proceeding
   ↓
Level 2: OWNED UNIT TESTS
   npx vitest run --config vitest.unit.config.ts → all pass
   ↓
Level 3: INTEGRATION TESTS (if applicable)
   npx vitest run --config vitest.integration.config.ts → all pass
   ↓
Level 4: REGRESSION TESTS
   New test proves old failure mode is gone → must pass
   ↓
Level 5: GOLDEN CASES (if applicable)
   npx vitest run --config vitest.golden-cases.config.ts → note any failures
   ↓
Level 6: BENCHMARKS AFFECTED
   Determine whether change affects benchmark output format or quality signal
   DO NOT RUN unless user explicitly authorized — record impact only
   ↓
Level 7: DOCUMENTATION
   Update relevant skill files, architecture handbook, governance docs
   ↓
Level 8: COMPLETION REPORT
   Full template required — see 10_COMPLETION_REPORT_TEMPLATE.md
```

If Level 1 fails, do not proceed to Level 2. Fix compilation first.

---

## Step 8 — Report

The completion report is not optional. It is part of the task.

The report must include:
1. **Confidence Assessment** (see below)
2. Verdict (COMPLETE / PARTIAL / FAILED)
3. Root causes fixed
4. Files changed with ownership match
5. Interface contract review (8 questions)
6. Tests run with exit codes
7. Golden cases status
8. Branch contamination check
9. Assumptions
10. Future task discoveries
11. Deferred items
12. Rollback command
13. Benchmark comparability impact

### Confidence Assessment Format

Every completion report must include this section:

```
## Confidence Assessment

Architecture confidence: High / Medium / Low
  Evidence: [what was read and verified]

Behavior confidence: High / Medium / Low
  Evidence: [tests run, golden cases, manual inspection]

Performance confidence: High / Medium / Low
  Evidence: [load analysis, cache behavior, timer analysis]

Security confidence: High / Medium / Low
  Evidence: [security checklist items verified]

Unknowns remaining:
  - [list any unresolved questions about correctness]
  - [list any paths not covered by tests]
  - [list any assumptions that could be wrong]
```

Use this scale:
- **High**: verified by test, `tsc`, and code review; no plausible failure mode remaining
- **Medium**: verified by code inspection; no known failure mode but test coverage incomplete
- **Low**: analysis only; no test verification; plausible failure mode exists

When confidence is Low for any dimension: the task is at most PARTIAL. Do not claim COMPLETE with Low confidence.

---

## Anti-Patterns That Violate This Protocol

### ❌ Patch the Symptom, Not the Root Cause
Changing a test assertion so the test passes is not a fix. Making a phase optional so a null output doesn't crash is not a fix. The invariant is still violated.

### ❌ Assume Without Searching
"I think there are about 5 call sites" — no. Grep and count. Assumptions produce missed update sites that cause production bugs.

### ❌ Fix Undiscovered Bugs Inline
While fixing A, you find B. You fix B too. Now task A is contaminated with task B's changes. Record B in Future Task Discoveries.

### ❌ Verify Only the Happy Path
Every bug fix requires simulating the old failure mode in a test. "It didn't crash when I tried it" is not verification.

### ❌ Report Completion Without Evidence
"Tests pass" — which tests? What was the exit code? What was the command? The completion report must include commands run and exit codes observed.

### ❌ High Confidence Without Tests
Confidence is High only when tests prove it. Code review inspection alone is Medium.

---

## Reasoning Under Uncertainty

When you encounter something you don't understand:

1. **Check memory files first** — `.agents/memory/MEMORY.md` and topic files contain lessons from previous tasks
2. **Read the governing skill** — the subsystem skill may already explain the constraint
3. **Grep for patterns** — look at how similar code is handled elsewhere in the codebase
4. **Stop before guessing** — if the correct behavior is genuinely unclear, state the uncertainty in the completion report; do not guess

Do not invent a plausible-sounding explanation and code from it. Invented explanations produce wrong fixes.

---

## The One Rule Above All Others

If you understand the invariant, you can reason about any problem on this codebase.

Every bug has an invariant that was violated. Find it. Restore it. Prove you restored it.

Everything else in this Engineering OS is downstream of that principle.
