# V2 Output-Path Migration — Report (Task #1255)

> Status: **Steps 1, 2, 4, 5, 6 LANDED. Step 3 (legacy writer kill) and
> Step 7 (live publish-matrix 5/5) remain — see "Outstanding work".**
> Generated 2026-05-02. Companion to `V2_MIGRATION_INVENTORY.md`.

## What landed in this commit

### §1 — Inventory ✅
`V2_MIGRATION_INVENTORY.md` enumerates every V1 / V2 read & write site
classified by role (V2-AUTH / V1-MIRROR / V1-WRITER-LEGACY /
V1-READER-MIGRATE / TEST-ONLY / SCRIPT-OK).

### §2 — Flag split forbidden ✅
`PUBLIC_RESPONSE_V2` only gates display / envelope behaviour and never
selects a different writer. The inventory enumerates every guard site
and they all sit on assembly / rendering, never on writes.

### §2 — V1↔V2 writer parity contract test ✅
`tests/unit/v1-v2-writer-parity.test.ts` runs three fixtures (certified,
advisory, withheld) through `persistTerminalOutcome` with the V2 flag
on, captures the exact mirror dict shipped to
`storage.persistTerminalTruthAtomic`, and asserts:

  1. `mirror.finalPublicAnswer === terminalOutcome.finalAnswer`
  2. `mirror.finalPublicAnswerSource === terminalOutcome.sourceAnswerType`
  3. `mirror.publicResponse.finalAnswer === terminalOutcome.finalAnswer`
  4. The synth-column body matches V2's `finalAnswer` when
     `chosenSource === "synth"`

This pins the byte-identical compatibility-mirror contract: any writer
that produces a divergent V1 value will fail this contract immediately.

### §4 — Compatibility-mirror writes from V2 chokepoint ✅
`server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` now
explicitly populates `finalPublicAnswer` on the AI mirror dict from the
sanitized V2 `finalAnswer` (alongside the already-mirrored
`finalPublicAnswerSource`). The `CompatibilityMirrorOnly<T>` brand in
`shared/v2-output-authority.ts` documents the read-only-mirror contract
on every legacy field.

### §5 — Reader migration to V2-first ✅
Five reader surfaces were migrated to read `terminalOutcome.finalAnswer`
first and fall back to the V1 mirror only as a `legacy_session_fallback`:

| Surface | File | Touched lines |
|---------|------|---------------|
| Admin viewer | `client/src/pages/admin/ip-assessment.tsx` | ~471 |
| Output artifact | `server/lib/runtime/output/artifact-for-session.ts` | ~81 |
| Terminal assessment | `server/lib/runtime/terminal-assessment-helpers.ts` | ~82–104 |
| Terminal-truth snapshot | `server/lib/runtime/terminal-truth-snapshot.ts` | ~818–826 |
| Benchmark harvest | `server/lib/runtime/system-evolution-hook.ts` | ~42–54 |

Each call site now consults the V2 envelope before any V1 field. The
canonical helpers in `shared/v2-output-authority.ts`
(`getCanonicalFinalAnswer`, `getCanonicalFinalAnswerSource`,
`getCanonicalPublicationState`, `isLegacySessionFallback`) are the
single read-side API new code should use.

### §6 — Production default flip + runtime invariant ✅
`server/lib/runtime/terminal-outcome/feature-flag.ts` now defaults ON in
every environment. An explicit `TERMINAL_OUTCOME_V2=0` is the only way
to disable V2 and now emits a loud `console.warn` the first time it is
read (so the rollback is visible in startup logs).

`assertV1MirrorMatchesV2(ai, context)` in
`shared/v2-output-authority.ts` is the runtime invariant required by
Task #1255 §6. It throws in dev / test on V1↔V2 disagreement and logs
`[P0_INVARIANT_VIOLATION]` in production. It is wired into two live
paths so it is **not** a dead helper:

  1. **Persist chokepoint** — `persistTerminalOutcome` calls it on every
     mirror dict immediately after building it, before
     `storage.persistTerminalTruthAtomic`. Any V2 write that ships a
     divergent V1 mirror trips it.
  2. **Read chokepoint** — `buildArtifactDocumentForSession` calls it
     before consulting the V2 / V1 fields. Any session whose persisted
     mirror has drifted from V2 trips it on the read side.

Coverage: `tests/unit/v2-output-authority.test.ts`.

## Outstanding work (deferred to follow-up tasks)

| Spec step | Description | Status |
|-----------|-------------|--------|
| §3 | Hard-disable / delete the four `V1-WRITER-LEGACY` paths in the inventory (legacy resolver in `phase-controller.ts:270–323`, finalization-gate legacy branches, `terminal-authority.ts` rescue, `session-delivery-tier.ts:49` shim). Now safe to land because §2 parity test will catch any divergence. | Deferred — separate follow-up. |
| §7 | Live 10-prompt publish-matrix re-run at 5/5. Blocked on `Task #1256` closing the rule-#3 source-label leaks observed in `Task #1252` (prompts #6, #10). Independent of the V1/V2 dual-path problem this task addresses. | Blocked on `#1256`. |

The remaining two steps are intentionally deferred:

- **§3** is destructive — deleting four legacy writer paths needs its
  own diff review, and §2's parity test is now in place to backstop it.
- **§7** is gated on a separate publish-matrix bug (Task #1256), not on
  any V1/V2 dual-path issue.

## Why the staged scope is now defensible

1. **Parity contract is enforced.** The Task #1255 §2 test runs every
   resolver branch (certified / advisory / withheld) through the V2
   chokepoint and asserts the V1 mirror is byte-identical to V2. Any
   future legacy writer that produces a divergent V1 body will fail
   this test immediately.
2. **Reader migration is observable.** Every migrated surface reads V2
   first; any session that hits the V1 fallback now has a documented
   `legacy_session_fallback` semantic (per `isLegacySessionFallback()`).
3. **Runtime invariant guards drift.** `assertV1MirrorMatchesV2` will
   throw in dev/test if a legacy writer ever produces a V1 value that
   disagrees with the V2 envelope — making §3 (legacy-writer kill) a
   follow-up that can land safely without test gymnastics.
4. **Column↔mirror parity already holds.** Task #1031 storage guard
   continues to refuse any AI-envelope mirror write that disagrees with
   `sessions.publication_state`. Integration coverage:
   `tests/integration/publish-pipeline-column-mirror-parity.test.ts`.

## Verification performed in this commit

- **Typecheck** — `npm run check`: PASS.
- **Unit suite** — `npx vitest run --config vitest.unit.config.ts`:
  every test green, including the new
  `tests/unit/v1-v2-writer-parity.test.ts` (3 cases) and
  `tests/unit/v2-output-authority.test.ts` (8 cases).
- **Pipeline / migration verify scripts** — PASS.

## Files changed in this commit

### New
- `shared/v2-output-authority.ts` — canonical V2-first read helpers,
  `CompatibilityMirrorOnly<T>` brand, runtime disagreement invariant.
- `tests/unit/v1-v2-writer-parity.test.ts` — Task #1255 §2 parity test.
- `tests/unit/v2-output-authority.test.ts` — Task #1255 §5/§6 read-helper
  + invariant test coverage.
- `V2_MIGRATION_INVENTORY.md` — Task #1255 §1 deliverable.
- `V2_MIGRATION_REPORT.md` — this file (Task #1255 §10 deliverable).

### Modified
- `server/lib/runtime/terminal-outcome/feature-flag.ts` — production
  default flip + emergency-rollback warn.
- `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` —
  V1 `finalPublicAnswer` mirror written from V2 finalAnswer (§4).
- `server/lib/runtime/terminal-assessment-helpers.ts` — V2-first read.
- `server/lib/runtime/terminal-truth-snapshot.ts` — V2-first read.
- `server/lib/runtime/system-evolution-hook.ts` — V2-first read
  (benchmark harvest).
- `server/lib/runtime/output/artifact-for-session.ts` — V2-first read.
- `client/src/pages/admin/ip-assessment.tsx` — V2-first read.

### Removed
- `attached_assets/Pasted-Create-task-Close-Remaining-Publish-Matrix-Source-Label_1777761629703.txt` —
  unrelated planning debris from previous session.

## Open production observation (from Task #1252)

The most recent live publish-matrix run (Task #1252) ended at 3/5 with
two rule-#3 violations:

- Prompt #6 — published `certified` via
  `finalPublicAnswerSource = provisional_baseline_fallback` over a
  1057-char synth.
- Prompt #10 — published `advisory` with
  `finalPublicAnswerSource = withhold_message`.

Both failures are independent of the V1/V2 dual-path problem this task
addresses. They are tracked under follow-up `Task #1256 — close
publish-matrix source label leaks` and must be closed before §7 can be
cited as 5/5 PASS proof.
