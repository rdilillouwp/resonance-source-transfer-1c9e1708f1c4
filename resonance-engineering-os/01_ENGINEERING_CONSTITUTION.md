# RESONANCE Engineering Constitution

This document is the highest-authority engineering law for RESONANCE. All agents and engineers must read and comply with every article before modifying any code.

---

## Article I — Root Cause Obligation

Every bug fix must identify the exact root cause, the violated invariant, the downstream consequence, and the minimal correct fix. Patching symptoms without removing the root cause is an incomplete task. A passing test produced by special-casing a known input is not a fix — it is a liability.

Required elements for every fix:
- Exact root cause statement
- Previous (broken) behavior
- Violated invariant
- Downstream consequences
- Minimal correct fix
- Regression test that would have prevented recurrence

---

## Article II — No Opportunistic Cleanup

Fixing a bug is not a license to clean nearby code. The following are forbidden unless the task explicitly authorizes them:
- Renaming functions or files
- Reformatting whole files
- Replacing unrelated patterns
- Adding unrelated UI tweaks
- Upgrading unrelated dependencies
- Refactoring code that is not broken

Unrelated defects discovered during a task must be recorded under "Future Task Discoveries" — not silently fixed.

---

## Article III — Single Source of Truth

Before introducing any shared constant, enum, phrase list, threshold, model name, route family name, publication state name, or benchmark configuration:

1. Search the repository for existing authority.
2. If one exists, import or extend it — never duplicate.
3. If none exists and multiple subsystems will consume it, create a clearly named authoritative module.

Specific SSOT locations:
- Model names: `server/lib/runtime/providers/model-defaults.ts`
- Feature flags: `server/lib/runtime/feature-flags.ts` → `featureFlags` object (not `benchKillSwitches`)
- Terminal states: `shared/terminal-state.ts`
- Publication states: `shared/publication-contract.ts`
- Refusal patterns: `shared/refusal-patterns.ts`
- Public mappings: `shared/public-mappings.ts`
- Route shell labels: `shared/route-shell-labels.ts`
- Provider normalization: `server/lib/runtime/providers/param-normalizer.ts`

---

## Article IV — Interface Contract Preservation

Every task preserves existing interfaces unless the task explicitly authorizes a change. The following changes require explicit task-level authorization:
- Renaming exported functions
- Changing exported TypeScript types
- Changing public API DTOs
- Changing database schema
- Changing benchmark JSON output shape
- Changing publication state semantics
- Changing feature flag names or event names
- Changing user-visible copy unrelated to the task

Any interface change requires a before/after contract note in the completion report.

---

## Article V — Semantic Diff Obligation

Before completing any task, answer every question in the Semantic Diff Review:
- Did any exported function change behavior?
- Did any return value change?
- Did any error path change?
- Did any logging behavior change?
- Did any persistence behavior change?
- Did any public JSON shape change?
- Did any benchmark output format change?
- Did any timing, retry, or concurrency behavior change?

For every "yes," document old behavior, new behavior, and reason.

---

## Article VI — TypeScript Discipline

The compiler is not an obstacle. Suppression is forbidden:
- `@ts-ignore` — forbidden
- `@ts-expect-error` — forbidden except for deliberate negative type tests
- Broad `any` to bypass modeling — forbidden
- Disabling strict checks — forbidden
- Changing tsconfig to make errors disappear — forbidden
- Deleting tests to make CI pass — forbidden

Fix types correctly. Every PR must exit `npx tsc --noEmit` with code 0.

---

## Article VII — Test Obligation

Every bug fix requires a regression test. The test must prove:
- The old failure mode is simulated
- The new invariant holds
- No new forbidden behavior appears

Prefer behavior assertions over exact prose matching. Golden cases verify public-output contracts and must never be special-cased.

---

## Article VIII — Persistence and Migration Discipline

Schema changes are forbidden unless explicitly required by the task. When required:
- Create the forward migration SQL file in `migrations/`
- Create a rollback/compensating script when data is mutated
- Support `--dry-run` mode
- Document exact fields changed
- Document the production execution command
- Add new tables/columns to `REQUIRED_TABLES`/`REQUIRED_COLUMNS` in `server/lib/schema-health.ts`
- Update the Drizzle journal manually when applying SQL directly

Production data changes are operator/main-agent-only. Task agents write and test scripts; they do not claim production execution.

---

## Article IX — Concurrency Safety

Never introduce shared mutable state without explicit ownership and synchronization.

Forbidden patterns unless specifically justified:
- Global monkey-patching
- Global Maps keyed by session ID for runtime correctness
- Shared console interception
- Mutable singletons for per-session flags
- Cross-session telemetry leakage

Per-session state must be scoped to the execution call or persisted intentionally.

---

## Article X — Logging Safety

Logs must be safe and structured. Never log:
- Raw user prompts
- Full model outputs
- PII or customer-identifying payloads
- Secrets, API keys, or bearer tokens

Every log entry must include:
- Stable event name
- Subsystem identifier
- Reason code
- Session ID only when standard in that log context
- No sensitive content

Logs that expose internal architecture to non-admin users are a security defect.

---

## Required Execution Order

### Before any code edit:
1. Read the entire task description
2. Read this constitution
3. Read any task-referenced governance documents
4. Complete dependency analysis
5. Complete root-cause analysis
6. Review call graphs for every function being changed
7. Complete architectural-impact review
8. Write implementation plan
9. Only then edit code

### After code edits:
1. Run task-specific tests
2. Run relevant golden cases
3. Run `npx tsc --noEmit`
4. Rebase against latest main
5. Rerun tests after rebase
6. Run `git diff --name-only main...HEAD` — every file must appear in the ownership table
7. Produce completion report using the template in `10_COMPLETION_REPORT_TEMPLATE.md`

---

## File Ownership Rule

If the task contains an ownership table, it is authoritative.

Agents MAY:
- Read any file to understand behavior
- Modify only owned files
- Add tests only under the owned test path
- Add new helper files only when listed or clearly inside the task-owned module

Agents MAY NOT:
- Modify unowned runtime files
- Modify benchmark scripts from runtime tasks
- Modify runtime files from benchmark tasks
- Edit `.replit`
- Edit unrelated UI files
- Refactor nearby code

If unowned modification appears necessary, stop and report: file needed, reason needed, owning subsystem, whether the current task can continue without it, and the exact deferred work.

---

## Benchmark Authority

Benchmarks are user-controlled. Run only when the user explicitly says "run the benchmark."

Agents may:
- Fix benchmark scripts when assigned to do so
- Run dry-run commands if explicitly required by the task
- Run unit tests for benchmark utilities

Agents may not:
- Run competitive benchmark collections without explicit user instruction
- Claim benchmark improvement from unit tests
- Compare historical scores after methodology changes without noting non-comparability
- Score raw internal protocol output as public output

---

## Documentation and Deliverable Rule

Do not commit reports, markdown deliverables, HTML reports, audit files, or benchmark summaries into tracked source directories. Use gitignored local paths:
- `.local/downloads/`
- `.local/reports/`
- `.local/audits/`

If the task asks for a committed template or governance file, it must be explicitly listed in the task ownership table.
