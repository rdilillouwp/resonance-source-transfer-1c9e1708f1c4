# RESONANCE Master Agent Boot Sequence

The exact ordered sequence every AI agent must follow before touching any code.

---

## Rule

**No code edits before completing the full boot sequence.** Violation of this sequence invalidates task completion regardless of code quality.

---

## Phase 1 — Task Comprehension (before opening any file)

1. **Read the entire task description** — do not skim, do not stop at line 30
2. **Read `replit.md`** — the operating constitution
3. **Identify all task-referenced governance documents** — read them before proceeding
4. **Identify the ownership table** — note every owned file; nothing outside it may be modified

Do not proceed to Phase 2 until all four steps are complete.

---

## Phase 2 — System Orientation

Load these documents in order:

1. `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md` — the 10 articles of engineering law
2. `resonance-engineering-os/02_CANONICAL_SYSTEM_MANIFEST.md` — what RESONANCE is and its invariants
3. `resonance-engineering-os/03_ARCHITECTURE_HANDBOOK.md` — full architecture, data flow, trust boundaries
4. `resonance-engineering-os/04_CODEBASE_INDEX.md` — verified directory tree and key file purposes
5. **Load relevant skills** from `.agents/skills/resonance-*/SKILL.md` for every subsystem the task touches
6. `.local/governance/01-engineering-standards.md` — 14 engineering standards

---

## Phase 3 — Codebase Survey

Before any analysis, confirm actual file existence:

```bash
# Verify owned files exist
ls <owned-file-path>

# Survey relevant subsystem
ls server/lib/runtime/<subsystem>/

# Confirm shared types
ls shared/ | grep <relevant-type>
```

Mark any file path that cannot be confirmed with `NEEDS CODEBASE CONFIRMATION`.

---

## Phase 4 — Pre-Edit Analysis

Complete all of the following before writing a single line of code:

### 4a — Dependency Analysis
- What does this code depend on?
- What depends on this code?
- What shared types, constants, or contracts are involved?
- What other subsystems consume the output of this code?

### 4b — Root-Cause Analysis (for bug fixes)
- Exact root cause statement
- Why the previous logic allowed this bug
- Violated invariant
- Downstream consequences

### 4c — Call Graph Analysis
For every function being changed:
- Who calls it?
- What does it call?
- What are all code paths through it?
- What happens on the error path?

### 4d — Architectural Impact Review
- Does this change cross a protected boundary?
- Does this change affect any interface contract?
- Does this change require a schema migration?
- Does this change affect benchmark output format?
- Does this change affect public JSON shape?
- Does this change affect terminal state or publication state semantics?

### 4e — Implementation Plan
Write the implementation plan before touching any file. Include:
- Files to be modified (must match ownership table)
- Order of edits and why
- Test approach
- Rollback strategy

---

## Phase 5 — Implementation

Execute the implementation plan. For every edit:
- Verify the file path exists before editing
- Do not edit unowned files
- Do not perform opportunistic cleanup
- Do not add compiler suppressions

If an edit reveals a dependency on an unowned file: stop, document the dependency, defer that part.

---

## Phase 6 — Post-Edit Verification

After all edits:

1. **Run task-specific tests**
   ```bash
   npx vitest run --config vitest.unit.config.ts
   ```

2. **Run relevant golden cases**
   ```bash
   npx vitest run --config vitest.golden-cases.config.ts
   ```

3. **Type-check**
   ```bash
   npx tsc --noEmit
   ```

4. **Rebase against latest main**
   - After rebase, rerun tests

5. **Branch contamination check**
   ```bash
   git diff --name-only main...HEAD
   ```
   Every file listed must appear in the task ownership table.

---

## Phase 7 — Completion Report

Produce a completion report using `resonance-engineering-os/10_COMPLETION_REPORT_TEMPLATE.md`. The report must include:
- Verdict (COMPLETE / PARTIAL / FAILED)
- Root causes fixed
- Files changed with ownership table match
- Interface contract review
- Tests run with exit codes
- Golden cases status
- Branch contamination check result
- Assumptions made
- Future task discoveries
- Deferred items
- Rollback command
- Benchmark comparability impact

---

## Skills To Load By Subsystem

| If the task touches... | Load skill... |
|------------------------|---------------|
| Terminal states | `resonance-005-terminal-outcomes` |
| Publication state / finalization | `resonance-006-publication-engine`, `resonance-007-certification-engine` |
| Synthesis pipeline | `resonance-010-synthesis-pipeline` |
| Phase engine | `resonance-003-phase-engine` |
| Provider calls / model names | `resonance-011-provider-normalization` |
| Database / migrations | `resonance-013-database-migrations`, `resonance-042-schema-health` |
| Feature flags | `resonance-014-feature-flags` |
| Benchmarking | `resonance-020-benchmarking` |
| Security | `resonance-031-security-and-privacy` |
| Route classification | `resonance-004-decision-engine` |
| Adversarial / PAR | `resonance-010-synthesis-pipeline` |
| Completion report | `resonance-048-completion-reports` |

---

## Hard Stops

Stop immediately and report to the user when:
- An unowned file must be modified to complete the task
- A schema change is required but not in the task scope
- TypeScript errors cannot be resolved without breaking another subsystem
- A benchmark would need to be run to verify correctness (user must authorize)
- A production data change is required (operator must authorize)
