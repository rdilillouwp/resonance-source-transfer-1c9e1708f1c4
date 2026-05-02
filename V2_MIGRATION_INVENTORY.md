# V2 Output-Path Migration — Inventory (Task #1255)

> Generated 2026-05-02. Discovery deliverable required by Task #1255 §1.
> This inventory enumerates every runtime read/write of the legacy V1
> output fields and the V2 `TerminalOutcome` contract, classified by the
> role each occurrence plays in the migration. It is the source of truth
> for the staged work captured in `V2_MIGRATION_REPORT.md`.

## Classification key

| Code | Meaning |
|------|---------|
| `V2-AUTH` | V2 authority — writes or reads `terminalOutcome.*` as the source of truth. |
| `V1-MIRROR` | V1 compatibility mirror — populated FROM the V2 persist step, not independently computed. |
| `V1-WRITER-LEGACY` | Legacy V1 writer that must be removed or hard-disabled by Step 3. |
| `V1-READER-MIGRATE` | Reader that consumes a V1 field directly and must be migrated to read V2 first (Step 5). |
| `TEST-ONLY` | Test / fixture / harness — allowed to keep referencing V1 for migration coverage. |
| `SCRIPT-OK` | One-off audit / diagnostic script — frozen, not on the runtime hot path. |

## Flag inventory

### `TERMINAL_OUTCOME_V2` — terminal-outcome writer activation

The flag is the single dispatch gate between the legacy V1 writers and the
V2 `persistTerminalOutcome` chokepoint. As of Task #1255 it defaults ON in
every environment; an explicit falsy value remains as an emergency rollback.

| File | Lines | Role |
|------|-------|------|
| `server/lib/runtime/terminal-outcome/feature-flag.ts` | full file | V2-AUTH (single source of truth, Task #1255 default flip) |
| `server/lib/runtime/terminal-outcome/index.ts` | 8–9 | V2-AUTH (re-exports the flag and the bypass helper) |
| `server/lib/runtime/finalization-gate.ts` | 148–160 (V2 dispatch), 1704 | V2-AUTH at the chokepoint; legacy branch behind `if (isTerminalOutcomeV2Enabled())` |
| `server/lib/runtime/phase-controller.ts` | 270–323 (legacy resolver), 938, 1283 | V1-WRITER-LEGACY (legacy resolver) + V2-AUTH dispatch points |
| `server/lib/runtime/hardlock-manager.ts` | 6, 31, 34 | V2-AUTH (under flag, delegates to V2; legacy hardlock writer is legacy) |
| `server/lib/runtime/finalization-rescue.ts` | 24, 89 | V2-AUTH dispatch under flag |
| `server/lib/runtime/certificate-generator.ts` | 95–100 | V2-AUTH read of `validationResult` source |
| `server/lib/runtime/output-bundle-assembler.ts` | 4, 375 | V1-READER-MIGRATE (consults flag to decide whether to attach V2 envelope) |
| `server/index.ts` | 380, 402 | V2-AUTH (startup / persist routing) |
| `server/routes.ts` | 45 + 18 call sites (853, 1086, 1669, 2535, 3042, 7232, 8610, 16229, 16246, 16474, 16735, 16785, 17081, 17086, 17134, 17139, 17193, 17202, 17227, 17565) | Mixed — some V2-AUTH dispatch, some V1-READER-MIGRATE legacy fallback |
| `scripts/qa/seven-prompt-runner.ts` | 5 | SCRIPT-OK (frozen runner) |
| `scripts/check-terminal-writer-uniqueness.ts` | 10, 145, 607, 727 | TEST-ONLY (build-time uniqueness scanner) |

### `PUBLIC_RESPONSE_V2` — typed public response read envelope

Separate flag, gates whether the typed `PublicResponse` envelope is emitted
on the read path. Per Task #1255 §2 (no flag split), this flag must NOT
select a different writer; it may only enable / disable display formatting.
Today it satisfies that constraint — every `featureFlags.publicResponseV2`
guard is on assembly / rendering, never on writes.

| File | Lines | Role |
|------|-------|------|
| `server/lib/runtime/feature-flags.ts` | 43–55 | V2-AUTH (read flag) — defaults ON since Task #776 |
| `server/lib/runtime/output/public-response-assembler.ts` | 12, 361 | V2-AUTH (envelope assembly) |
| `server/lib/runtime/output/public-response-for-session.ts` | 12, 81 | V2-AUTH (per-session envelope) |
| `client/src/pages/public/session-view.tsx` | 2636, 2837–2840, 3078 | V2-AUTH (typed envelope consumer with legacy pane fallback) |
| `client/src/pages/public/share-verify.tsx` | 59 | V2-AUTH (share / verify pane) |
| `client/src/pages/public/verify.tsx` | 28, 113 | V2-AUTH (verify pane) |
| `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` | 1079 | SCRIPT-OK (audit harness — sets PUBLIC_RESPONSE_V2=1 explicitly) |
| `scripts/audit/persona-stress-test-2026-04-29-rerun.ts` | 792 | SCRIPT-OK |
| `scripts/audit/persona-stress-test-2026-04-28.ts` | 781 | SCRIPT-OK |
| `scripts/audit/live-rerun-2026-04-28-corrected.ts` | 182 | SCRIPT-OK |
| `scripts/audit/rerun-2026-04-28-corrected.ts` | 72 | SCRIPT-OK |
| `scripts/audit/rerun-2026-04-28-postfix.ts` | 90 | SCRIPT-OK |

## Field inventory

### `terminalOutcome.finalAnswer` — V2 canonical body

Production / runtime authority readers (V2 surface, no migration needed):

| File | Lines | Role |
|------|-------|------|
| `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` | 125, 167–196 (mirror block) | V2-AUTH — sole writer of the V2 envelope |
| `server/lib/runtime/terminal-outcome/view-projector.ts` | 43–168 | V2-AUTH — projector that downstream readers should call |
| `server/routes.ts` | 16476, 17181, 17567 | V2-AUTH — typed view projection paths |
| `scripts/qa/diagnose-prompt-layers.ts` | 2221–2449 | SCRIPT-OK |
| `scripts/qa/run-final-live-production-validation.ts` | 14, 308 | SCRIPT-OK |
| `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` | 38, 192–193, 281, 305–327, 544–553, 738, 814–930, 977–1023, 1344, 1554 | SCRIPT-OK |
| `scripts/qa/run-publish-matrix.ts` | 477–493 | SCRIPT-OK |

### `finalPublicAnswer` — V1 mirror (must become read-only mirror in Step 4)

Server runtime sites that read or write the V1 field (Step 5 reader migration scope):

| File | Lines | Role | Step-5 status |
|------|-------|------|---------------|
| `server/lib/runtime/final-answer-resolver.ts` | 200, 721, 795, 942, 999, 1067, 1110, 1489, 1558, 1593 | V1-WRITER-LEGACY (resolver returns the body that becomes `finalPublicAnswer`) | Becomes V1-MIRROR-only writer (Step 4) |
| `server/lib/runtime/phase-controller.ts` | 164, 270, 4443–5020 (40+ refs) | V1-WRITER-LEGACY + V1-READER-MIGRATE | Mixed — late-stage mirror writes already gated; resolver call site stays |
| `server/lib/runtime/finalization-gate.ts` | 186, 1315, 1704, 1804 | V1-WRITER-LEGACY (legacy branch only fires when `legacyTerminalWriteShouldBypass` is false) | Already mirror-only when flag ON |
| `server/lib/runtime/terminal-authority.ts` | 182, 197, 201, 362–374, 471–474 | V1-WRITER-LEGACY (rescue path edits `finalPublicAnswer` directly) | V1-MIRROR (Step 4) |
| `server/lib/runtime/session-state-transitions.ts` | 65 | V1-READER-MIGRATE | Read terminalOutcome.finalAnswer first (Step 5) |
| `server/lib/runtime/baseline-quarantine-bypass.ts` | (refs) | V1-READER-MIGRATE | Read V2 first |
| `server/lib/runtime/four-layer-contract.ts` | (refs) | V1-READER-MIGRATE | Read V2 first |
| `server/lib/runtime/output-bundle-assembler.ts` | 4, 375 | V1-READER-MIGRATE | Read V2 first |
| `server/lib/runtime/output/artifact-for-session.ts` | 81 | V1-READER-MIGRATE | Read V2 first |
| `server/lib/runtime/session-delivery-tier.ts` | 49 | V1-READER-MIGRATE (uses `synthesizedOutput || standardOutput` fallback) | Read terminalOutcome.finalAnswer first |
| `server/lib/runtime/terminal-assessment-helpers.ts` | 86–120 | V1-READER-MIGRATE | Read V2 first |
| `server/lib/runtime/terminal-truth-snapshot.ts` | 52, 350, 570, 761, 818–819 | V1-READER-MIGRATE | Read V2 first |
| `server/lib/runtime/system-evolution-hook.ts` | 41, 48 | V1-READER-MIGRATE (benchmark harvest) | Read V2 first |
| `server/lib/runtime/hardlock-manager.ts` | (refs) | V1-WRITER-LEGACY (already gated) | V1-MIRROR (Step 4) |
| `server/lib/runtime/finalization-rescue.ts` | (refs) | V1-WRITER-LEGACY | V1-MIRROR (Step 4) |
| `server/lib/runtime/certificate-generator.ts` | 95–100 | V1-READER-MIGRATE | Read V2 first |
| `server/storage.ts` | (multiple call sites for `updateSessionAdaptiveIntelligence`) | V1-MIRROR (writes the mirror; Task #1031 storage guard already enforces column↔mirror parity) | Stays as-is |
| `server/routes.ts` | 7167–7229, 15619–17603 (~25 read/write sites) | V1-READER-MIGRATE (public response, view, admin view, reports/PDF, completion path) | Step-5 hot zone |
| `server/index.ts` | 380, 402–404 | V2-AUTH dispatch | OK |
| `client/src/pages/admin/ip-assessment.tsx` | 472 | V1-READER-MIGRATE (admin viewer) | Read V2 first |
| `client/src/pages/public/session-view.tsx` | (refs) | V1-READER-MIGRATE (legacy fallback panes) | Already V2-first via `terminalOutcome` projection — V1 pane is `legacy_session_fallback` only |
| `shared/delivery-tier.ts` | 42, 218 | TEST-ONLY (interface field — accepts either V1 or V2 input) | Stays as parameter |

### `finalPublicAnswerSource` — V1 source label

| File | Lines | Role |
|------|-------|------|
| `shared/delivery-tier.ts` | 40, 225–315 | V1-MIRROR (interface field; consumed by both sides) |
| `shared/public-outcome.ts` | 114, 139 | V1-MIRROR |
| `server/routes.ts` | 7224–7229, 15477–16480, 15625–17603 (~15 sites) | V1-READER-MIGRATE — most are public-response / view / report consumers |
| `server/lib/runtime/final-answer-resolver.ts` | the resolver's product field | V1-WRITER-LEGACY → V1-MIRROR (Step 4) |
| `client/src/pages/admin/ip-assessment.tsx` | 472 area | V1-READER-MIGRATE |
| `scripts/qa/run-publish-matrix.ts` | 368–518, 590, 705–784, 872 | SCRIPT-OK (matrix harness derives this from V2 envelope; SCRIPT-OK) |
| All other `scripts/qa/*` | various | SCRIPT-OK |

### `publicationState` — column + mirror

The column is the single decision authority (Task #1031). The
adaptiveIntelligence mirror is enforced equal-or-null by the storage guard
(Task #1034 integration test). No migration needed; this contract already
holds. Captured here for completeness.

## Surface migration matrix (for Step 5)

| Surface | File | Current read | Target V2 read | Step-5 priority |
|---------|------|--------------|----------------|-----------------|
| Public response (HTTP) | `server/routes.ts:15629–15637, 15884–15904, 16465–16518, 17536–17603` | `aiData.finalPublicAnswer` (native) → legacy resolver fallback | `terminalOutcome.finalAnswer` first, V1 only on legacy sessions | **P0** |
| Public viewer (UI) | `client/src/pages/public/session-view.tsx` | already calls typed V2 endpoint when `PUBLIC_RESPONSE_V2` ON; falls back to V1 pane | Authoritative path is already V2; mark V1 pane explicitly `legacy_session_fallback` | **P1** (label-only) |
| Admin viewer | `client/src/pages/admin/ip-assessment.tsx:472` | `ai?.finalPublicAnswer` | `ai?.terminalOutcome?.finalAnswer ?? ai?.finalPublicAnswer` | **P0** |
| Reports / PDF | `server/routes.ts:16901–17024`, `scripts/qa/build-single-prompt-pdf.ts:102` | `protocolOutput` ← `finalPublicAnswer` | derive `protocolOutput` from `terminalOutcome.finalAnswer` | **P0** |
| Terminal assessment | `server/lib/runtime/terminal-assessment-helpers.ts:86–120` | `snap.finalPublicAnswer` chain | `snap.terminalOutcome?.finalAnswer ?? snap.finalPublicAnswer` | **P1** |
| Terminal-truth snapshot | `server/lib/runtime/terminal-truth-snapshot.ts:52, 818–819` | `ai.finalPublicAnswer` | V2 first | **P1** |
| Benchmark harvest | `server/lib/runtime/system-evolution-hook.ts:41, 48` | local `finalPublicAnswer` | V2 first | **P2** |
| Output artifact | `server/lib/runtime/output/artifact-for-session.ts:81` | `ai.finalPublicAnswer ?? session.synthesizedOutput` | V2 first | **P1** |

## Surfaces that ARE already V2-authoritative

- `server/routes.ts` typed view projector (lines 17081–17227) — branches on `isTerminalOutcomeV2Enabled()` and emits the V2 envelope as the canonical view payload. ✅
- `server/lib/runtime/finalization-gate.ts` `persistCanonicalTerminalState` chokepoint — under flag ON, every CERTIFIED / ADVISORY / WITHHELD / HARDLOCK terminal-state write goes through V2's `persistTerminalOutcome`. ✅
- `server/storage.ts` `updateSessionAdaptiveIntelligence` mirror guard — refuses any mirror write whose `publicationState` disagrees with the column or that runs without a prior column write. ✅ (Task #1031, integration coverage in `tests/integration/publish-pipeline-column-mirror-parity.test.ts`)
- Public viewer (`session-view.tsx`) — typed `PublicResponse` consumed when `PUBLIC_RESPONSE_V2` is ON (default since Task #776). ✅

## Steps remaining after this inventory (executed by follow-up tasks)

1. **Step 2 — V1↔V2 writer parity contract test.** New integration test that
   runs the same fixture through both writer paths and fails when
   `finalPublicAnswer` ≠ `terminalOutcome.finalAnswer`. Will require
   toggling `__setTerminalOutcomeV2FlagForTests(false)` for the V1 leg.

2. **Step 3 — legacy writer kill.** Promote each `V1-WRITER-LEGACY` row
   above to either deletion or `throw` when V2 authority exists. Touches:
   - `server/lib/runtime/phase-controller.ts:270–323` (legacy resolver)
   - `server/lib/runtime/finalization-gate.ts` legacy branches
   - `server/lib/runtime/terminal-authority.ts` rescue write
   - `server/lib/runtime/session-delivery-tier.ts:49` shim
   These changes must land WITH the parity contract test — never before.

3. **Step 4 — mark V1 columns `compatibility_mirror_only`.** Per Task #1255
   §1: every V1 field that survives must have a code-comment / type-brand
   marker AND a copy-from-V2 test. Implementation: add a typed brand
   `CompatibilityMirrorOnly<T>` in `shared/types/v2-migration.ts` and
   stamp the four surviving fields (`finalPublicAnswer`,
   `finalPublicAnswerSource`, `synthesizedOutput`, `publication_state`).

4. **Step 5 — reader migration** per the matrix above. Each P0 surface gets
   its own migration commit and matching unit/integration test.

5. **Step 6 — runtime invariant.** Add a check that fails-loud (test) /
   logs P0 (production) when a V1 field disagrees with V2 once a V2 outcome
   has been written.

6. **Step 7 — live publish-matrix re-run** at 5/5 PASS. Currently 3/5 with
   rule #3 failures on prompts #6 and #10 from the previous task; those
   must be closed (separate issue from the V1/V2 dual-path problem) before
   the matrix can be cited as proof.

7. **Step 8 — `V2_MIGRATION_REPORT.md` final fill-in** with the actual
   files-changed / proof artifacts once steps 2–7 land.
