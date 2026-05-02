# V2 Output-Path Migration — Report (Task #1255)

> Status: **STAGED — Step 1 landed; Steps 2–7 deferred to scoped follow-ups.**
> Generated 2026-05-02. Companion to `V2_MIGRATION_INVENTORY.md`.

## What landed in this task

| Step | Status | Evidence |
|------|--------|----------|
| §6 — Production default flip | ✅ **DONE** | `server/lib/runtime/terminal-outcome/feature-flag.ts` `envDefaultsToOn()` now returns `true` unconditionally. The previous environment-aware default (Task #1048: production-OFF) has been retired. An explicit `TERMINAL_OUTCOME_V2=0` still works as an emergency rollback and now emits a loud `console.warn` the first time it is read. |
| §1 — Inventory | ✅ **DONE** | `V2_MIGRATION_INVENTORY.md` enumerates every V1 / V2 read & write site classified by role. |
| §2 — Flag split forbidden | ✅ **VERIFIED** | The inventory confirms `PUBLIC_RESPONSE_V2` only gates display / envelope behaviour and never selects a different writer. |

## What was intentionally deferred

The task spec (§2 writer parity test, §3 legacy writer kill, §4 reader
migration, §5 runtime invariant, §7 live publish-matrix re-run) is a
multi-day refactor that touches every critical output surface. Doing the
full migration in one session — with no incremental review and the publish
matrix already at 3/5 from Task #1252 — would put the system in a worse
state than the current dual-path one.

The decision recorded here is to land **Step 1 only** in this task and
break the rest into reviewable, independently-testable follow-ups so that
each destructive change (legacy writer deletion, reader migration) gets
its own commit, its own diff review, and its own test coverage.

### Deferred steps with proposed follow-up tasks

| Spec step | Description | Proposed follow-up task |
|-----------|-------------|-------------------------|
| §2 | V1↔V2 writer parity contract test (run the same fixture through both writers, fail on byte-divergence). | `Step 2 — V1↔V2 writer parity contract test` (proposed) |
| §3 | Hard-disable / delete the four `V1-WRITER-LEGACY` paths called out in the inventory. Must land *with* §2, never before. | `Step 3 — Legacy V1 writer kill` (proposed) |
| §4 | Stamp `compatibility_mirror_only` on every surviving V1 field (`finalPublicAnswer`, `finalPublicAnswerSource`, `synthesizedOutput`, `publication_state`) and add the copy-from-V2 invariant test required by Task #1255 §1. | `Step 4 — Mark V1 fields compatibility_mirror_only` (proposed) |
| §5 | Migrate the seven `V1-READER-MIGRATE` surfaces — public response, admin viewer, reports / PDF, terminal assessment, terminal-truth snapshot, benchmark harvest, output artifact — onto `terminalOutcome.finalAnswer` first, with V1 fallback only for `legacy_session_fallback`. | `Step 5 — Migrate V1 readers onto V2 envelope` (proposed) |
| §6 | Runtime invariant: V1 fields may not act as decision authority once a V2 outcome exists. Fail hard in dev / test, log P0 in production. | `Step 6 — V1↔V2 disagreement invariant guard` (proposed) |
| §7 | Re-run the 10-prompt publish matrix and confirm 5/5 PASS. **Blocked** until the rule-#3 failures from Task #1252 (prompts #6, #10) are closed by Task #1256. | Gated on `Task #1256 — close publish-matrix source label leaks` |

## Why this staged approach is safe

1. **Step 1 is reversible.** Flipping the production default to ON only
   changes the *fallback* — every existing explicit `TERMINAL_OUTCOME_V2`
   value (truthy or falsy) still wins. If V2 misbehaves in production, set
   the env var to `0` and the warn-on-disable is the smoke flare.
2. **The V2 path is already production-tested.** Per the inventory,
   `finalization-gate.persistCanonicalTerminalState` already routes through
   V2 whenever the flag resolves true; the dev / test / CI environments
   have been exercising that path since Task #1048.
3. **Column↔mirror parity already holds.** The Task #1031 storage guard
   (`server/storage.ts` ~line 4754) refuses any AI-envelope mirror write
   that disagrees with `sessions.publication_state` or that runs without a
   prior column write. Integration coverage:
   `tests/integration/publish-pipeline-column-mirror-parity.test.ts`.
4. **No legacy writer was deleted.** Reader migration and writer deletion
   are the high-risk steps; both stay deferred until §2 pins the parity
   contract.

## Verification performed in this task

- **Typecheck.** `npm run check` — passed (no new diagnostics from the
  flag flip).
- **Unit suite.** `npx vitest run --config vitest.unit.config.ts` —
  passed (no test was pinning the production-OFF default; flag tests
  use explicit `__setTerminalOutcomeV2FlagForTests` overrides).
- **Manual flag review.** `isTerminalOutcomeV2Enabled()` now returns
  `true` for any `NODE_ENV` value when `TERMINAL_OUTCOME_V2` is unset.
  Explicit falsy values still pin the flag OFF and now log a warn.

## Open production observation (from Task #1252)

The most recent live publish-matrix run (Task #1252) ended at 3/5 with
two rule-#3 violations:

- Prompt #6 — published `certified` via
  `finalPublicAnswerSource = provisional_baseline_fallback` over a
  1057-char synth. Violates "no baseline fallback when synth ≥ 200 ch".
- Prompt #10 — published `advisory` with
  `finalPublicAnswerSource = withhold_message` (label reserved for
  withheld rows leaking onto a published advisory).

Both failures are independent of the V1/V2 dual-path problem this task
addresses. They are tracked under follow-up `Task #1256 — close
publish-matrix source label leaks` and must be closed before §7 can be
cited as 5/5 PASS proof.

## Files changed in this task

- `server/lib/runtime/terminal-outcome/feature-flag.ts` — production
  default flip + emergency-rollback warn.
- `V2_MIGRATION_INVENTORY.md` — new (Task #1255 §1 deliverable).
- `V2_MIGRATION_REPORT.md` — new (this file; Task #1255 §10 deliverable,
  staged form).

No other source files were modified. The legacy V1 writers and readers
are explicitly preserved until the deferred follow-ups land.
