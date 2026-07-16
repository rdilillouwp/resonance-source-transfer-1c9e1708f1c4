# RESONANCE Engineering Standards

These standards apply to every implementation task unless the task explicitly overrides them.

---

## 1. Root-Cause Standard

Do not patch symptoms.

For every bug, identify:
- exact root cause;
- previous behavior;
- violated invariant;
- downstream consequence;
- minimal correct fix;
- regression test that would have caught it earlier.

A task that only makes the current test pass without removing the root cause is incomplete.

---

## 2. No Opportunistic Cleanup

Do not use a bug fix as an excuse to clean unrelated code.

Forbidden unless explicitly in scope:
- renaming functions;
- moving files;
- reformatting whole files;
- replacing unrelated patterns;
- UI tweaks;
- dependency upgrades;
- broad lint cleanups;
- speculative refactors;
- modifying nearby code because it looks ugly.

If unrelated defects are discovered, record them under Future Task Discoveries.

---

## 3. Shared Constants and Single Source of Truth

No duplicated shared values.

Before introducing any shared constant, enum, phrase list, threshold, model name, publication policy, validation rule, or benchmark configuration:

1. Search the repository for existing authority.
2. If one exists, import or extend it.
3. If none exists and more than one subsystem will consume it, create a clearly named authoritative module.
4. Do not scatter magic numbers or strings.

Examples requiring central authority:
- publication substance floors;
- judge model names;
- advisory boilerplate vocabulary;
- publication state names;
- output field priority;
- route family mappings;
- benchmark model lists;
- retry counts.

---

## 4. Interface Contract Rule

Each task must preserve existing interfaces unless the task explicitly authorizes a change.

A task may:
- add private helpers;
- add internal diagnostics;
- add regression tests;
- add shared constants inside owned modules.

A task may not, unless explicitly scoped:
- rename exported functions;
- change exported TypeScript types;
- change public DTOs;
- change database schema;
- change benchmark JSON output shape;
- change public API responses;
- change publication state semantics;
- change feature flag names;
- change event names;
- change user-visible copy unrelated to the task.

Any interface change requires an explicit before/after contract note.

---

## 5. Semantic Diff Review

Before completion, answer:

- Did any exported function change behavior?
- Did any return value change?
- Did any error path change?
- Did any logging behavior change?
- Did any persistence behavior change?
- Did any public JSON change?
- Did any benchmark output format change?
- Did any timing, retry, or concurrency behavior change?

If yes, document old behavior, new behavior, and reason.

---

## 6. TypeScript Rule

Do not suppress the compiler.

Forbidden:
- `@ts-ignore`;
- `@ts-expect-error` unless the task explicitly concerns type-level negative tests;
- broad `any` to bypass modeling;
- disabling strict checks;
- changing tsconfig to make errors disappear;
- deleting tests to pass CI.

Fix types correctly.

---

## 7. Test Rule

Every bug fix requires a regression test.

Test must prove:
- the old failure mode is simulated;
- the new invariant holds;
- no new forbidden behavior appears.

Prefer behavior assertions over exact prose matching.

Golden cases verify public-output contracts and must not be special-cased.

---

## 8. Persistence and Migration Rule

Schema changes are forbidden unless explicitly required.

If a schema or data migration is required:
- create forward migration or script;
- create rollback/compensating script when data is mutated;
- support `--dry-run`;
- document exact fields changed;
- document production command;
- do not claim production execution from an isolated task agent.

Production data changes are operator/main-agent-only unless the user explicitly grants access and requests execution.

---

## 9. Concurrency Rule

Never introduce shared mutable state without explicit ownership and synchronization.

Forbidden patterns unless specifically justified:
- global monkey-patching;
- global Maps keyed by session ID for runtime correctness;
- shared console interception;
- mutable singletons for per-session flags;
- cross-session telemetry leakage.

Per-session state must be scoped to the execution call or persisted intentionally.

---

## 10. Logging and Audit Rule

Logs must be safe.

Never log:
- raw prompts;
- full outputs;
- PII;
- secrets;
- API keys;
- customer-identifying payloads.

Logs should include:
- stable event name;
- subsystem;
- reason code;
- session ID only if already standard in that log context;
- versioned payload if persisted;
- no sensitive content.

---

## 11. Feature Flag Rule

Do not add feature flags unless needed for safe deployment.

If a flag is added:
- name it explicitly;
- document default state;
- document removal condition;
- add follow-up removal note;
- do not use a flag to avoid finishing the fix.

---

## 12. Branch Hygiene

Before completion:

```bash
git diff --name-only main...HEAD
```

Every modified file must appear in the task ownership table.

If not, either:
- revert the unowned change;
- or document a blocking ownership violation and do not claim completion.

---

## 13. Assumption Register

Every completion report must include:

```md
## Assumptions Made

- No undocumented assumptions introduced.
```

Or list each assumption explicitly with risk.

---

## 14. Future Task Discoveries

If new defects are found, record them as:

```md
## Future Task Discoveries

### Discovery 1
Severity:
Files:
Why current task cannot fix it:
Recommended owner:
```

Do not silently work around newly discovered architectural issues.

---

## 16. Pre-Plan Code Read Standard

Every step in a task plan must be a specific diff prescription, not an intent statement.

**Invalid (intent only):**
> Fix the gate in `finalization-gate.ts`.

**Valid (diff prescription):**
> In `finalization-gate.ts` line 312, remove `return true` and replace with `if (!lockAcquired) return false`.

Before writing any plan step, the planner must:
1. Read the specific function and lines being changed.
2. Quote the current code at that location.
3. State the exact replacement, in diff format where practical.
4. Record file path and line range.

An implementer who receives an intent-only plan — one that names a file and describes an outcome without quoting the current code — must refuse to proceed and demand a code-read pass from the planner. Proceeding on an intent-only plan is itself a standards violation.

A plan step is valid only when it contains: file path, line range, current code (quoted), replacement (quoted or diff).

---

## 15. Downstream Sweep Rule

When a task's ownership table includes `DOWNSTREAM SWEEP: YES`, the agent may modify any file that directly imports from or calls into an owned file — without explicit listing — provided:

- the change is mechanically required by the fix (updating a call site, propagating a type change, fixing a broken import after a rename);
- the agent does not fix unrelated bugs found in those files;
- the agent does not refactor, rename, or reformat anything in those files beyond what the sweep requires;
- all swept files are listed in the completion report under Files Changed.

When `DOWNSTREAM SWEEP: YES` is absent, the default restriction applies: only explicitly listed files may be modified. "Fix downstream issues" in prose is not sufficient — the ownership table entry is the grant.
