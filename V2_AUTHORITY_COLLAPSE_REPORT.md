# V2 Authority Collapse — Task #1257

**Status:** Implemented in this environment. Production roll-out documented; cannot be executed from this isolated task environment.
**Scope:** RESONANCE Runtime Engine — finalization / terminal-outcome path.
**Cutover predecessor:** Task #1255 (V2 envelope writer + V1↔V2 mirror parity).

---

## 1. Objective

Eliminate the dual V1/V2 final-answer code paths that lived in the runtime engine after Task #1255. After this change, **`terminalOutcome.finalAnswer` is the sole runtime authority** for the published body, source label, and publication state. The V1 mirror columns (`finalPublicAnswer`, `finalPublicAnswerSource`, `publicationState` on the AI mirror, plus the legacy session columns) survive **only** as a one-way, post-V2 mirror written by the persist chokepoint and read **only** through the canonical accessor on the explicit `legacy_session_fallback` branch.

No behaviour change is permitted. The published body, the persisted DB state, and the artifact bytes must be identical before and after.

## 2. Architectural Result

```
                            ┌────────────────────────────────────┐
   producers (resolver,     │  persistTerminalOutcome (chokepoint)│
   finalization gate,  ───▶ │  • writes V2 envelope (authority)   │
   phase-controller)        │  • mirrors V1 columns (one-way)     │
                            │  • assertV1MirrorMatchesV2          │
                            │  • assertSourceLabelInvariants      │
                            └─────────────────┬──────────────────┘
                                              │
                            ┌─────────────────▼──────────────────┐
                            │  shared/v2-output-authority.ts     │
                            │  getCanonicalFinalAnswer*          │
                            │  ↳ V2 envelope first               │
                            │  ↳ legacy_session_fallback → V1    │
                            │  ↳ FORCE_V1_FALLBACK reverses order│
                            └─────────────────┬──────────────────┘
                                              │
        terminal-truth-snapshot, terminal-assessment-helpers,
        artifact-for-session, system-evolution-hook,
        admin/ip-assessment.tsx, etc. — all reads
```

Single writer, single read accessor, single rollback flag.

## 3. Files Changed

### 3.1 Authority + flag
- `shared/v2-output-authority.ts`
  - **New:** `isForceV1Fallback()`, isomorphic env probe. Browser builds always return `false` (the env var is server-only) — operators flip the flag on the server and the V1 mirror, which is byte-equal to V2 by construction, supplies the same bytes server-side reads return.
  - **New:** `__setForceV1FallbackOverrideForTests` (test-only override).
  - **New:** `getCanonicalFinalAnswerTagged(ai)` — returns `{ value, source, publicationState, legacySessionFallback, forceV1Fallback }`. Use this when a caller needs to know **which** branch produced the value (telemetry, replay, audit).
  - **New:** `assertSourceLabelInvariants({ publicationState, source, synthesizedOutput, context })`:
    - **I1:** `advisory|certified` ≠ `withhold_message` source.
    - **I2:** synthesized output ≥ 200 chars ≠ `provisional_baseline_fallback` source.
    - Throws in dev/test; in production logs P0 and returns the violation so the chokepoint can fail-closed.
  - All three accessors (final-answer / source / publication-state) now branch on `isForceV1Fallback()` to consult V1 first when the flag is on.
  - **V2-strict authority:** all three accessors collapse to V2 once a `terminalOutcome` envelope exists — even when its field is null/empty. Falling back to V1 in the V2-present-but-null case would re-introduce dual authority and let a stale legacy writer's value win.
  - **Extended mirror parity:** `assertV1MirrorMatchesV2` now compares **finalAnswer + sourceAnswerType + publicationState** byte-for-byte. Any disagreement throws in dev/test and logs P0 in production.
- `server/lib/runtime/terminal-outcome/feature-flag.ts`
  - **New:** `isForceV1FallbackEnabled()` reading `FORCE_V1_FALLBACK` from env.
  - **New:** `__setForceV1FallbackFlagForTests`, `__resetForceV1FallbackFlagForTests`.
  - The V2 enable flag (`isTerminalOutcomeV2Enabled`) is **independent** of `FORCE_V1_FALLBACK`. The rollback flag controls reads only — V2 remains the writer.

### 3.2 Writer chokepoint
- `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts`
  - After the existing `assertV1MirrorMatchesV2` step, the chokepoint calls `assertSourceLabelInvariants` on the constructed envelope before commit. **Fail-closed:** if the helper returns a violation in production, the chokepoint **throws** before reaching `storage.persistTerminalTruthAtomic`, so a contradictory `(publicationState, sourceAnswerType)` pair can never reach the DB. Synth length is computed from the persisted `protocolOutput`/`standardOutput` — the same byte stream that drives the V1 mirror.

### 3.3 Reader migrations (V2 authority accessor)
- `server/lib/runtime/terminal-truth-snapshot.ts` — both final-answer reads (body + source) now route through `getCanonicalFinalAnswer` / `getCanonicalFinalAnswerSource`.
- `server/lib/runtime/terminal-assessment-helpers.ts` — final-answer + source reads consolidated to the accessor; snapshot fields kept as a tertiary fallback for legacy rows pre-dating the AI-mirror snapshot.
- `server/lib/runtime/output/artifact-for-session.ts` — final-answer **and** publication-state reads now go through the accessor (`getCanonicalPublicationState`). `coherenceState` is retained as a tertiary backstop for pre-V2 legacy rows where neither V2 nor V1 publicationState is set; failure mode remains fail-closed to `withheld`.
- `server/lib/runtime/system-evolution-hook.ts` — benchmark harvester input flows through the accessor; the legacy `deliveredPayload`/`synthesizedOutput`/`publicDecisionOutput` chain remains as a non-V1 backstop only.
- `server/lib/runtime/finalization-gate.ts` — the resolver-input shaping read (`fpa = ai.finalPublicAnswer`) and the post-delivery `resolverForcedWithhold` source check now flow through `getCanonicalFinalAnswer` / `getCanonicalFinalAnswerSource`.
- `client/src/pages/public/session-view.tsx` — `v2PublicationState` and the legacy `withhold_message` source check now use `getCanonicalPublicationState` / `getCanonicalFinalAnswerSource`.
- `client/src/pages/admin/ip-assessment.tsx` — admin polling UI uses the shared accessor; removes the bespoke `terminalOutcome.finalAnswer || finalPublicAnswer || …` ladder.

### 3.4 Producers (narrow allowlist)
The static guard in `tests/unit/v1-direct-read-static-guard.test.ts` allowlists a **minimal** set of files that genuinely need to touch V1 mirror fields:

- `shared/v2-output-authority.ts` — the accessor module itself.
- `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` — writer chokepoint that constructs both V2 envelope and V1 mirror.
- `server/lib/runtime/storage-boundary/check-v1-mirror-legacy-writer.ts` — writer-parity guard.
- `server/lib/runtime/terminal-authority.ts` — STEP-5 producer that synthesizes the V1-shaped resolver input from upstream phase signals.
- `server/lib/runtime/session-state-transitions.ts` — derives the session-row mirror from the resolver output.

Everything else **must** route reads through the canonical accessor. Earlier broader allowlists (which exempted `phase-controller.ts`, `routes.ts`, `final-answer-resolver.ts`, `session-delivery-tier.ts` wholesale) were narrowed in response to review: those files now go through `getCanonicalFinalAnswer` / `getCanonicalFinalAnswerSource` at every consumer-style read. The static guard also filters comment-only matches so documentation references don't pollute the result.

The session-column V1 mirror writes inside the chokepoint (`session.synthesizedOutput`, `session.publicDecisionOutput`, etc.) remain the one-way mirror downstream legacy code still consumes; they live inside the chokepoint and inside the chokepoint only.

### 3.5 Admin backfill route — V2 authority guard
The legacy `/api/admin/final-answer/backfill` endpoint resolves a final answer for sessions that predate `finalPublicAnswer` persistence and writes the V1 mirror via `storage.updateSessionAdaptiveIntelligence`. To make the V2-authority collapse safe in the presence of this backfill:

- The route now refuses to write any session that already has a V2 envelope (`terminalOutcome` present). Such a row is itself an invariant violation (V2 always writes its V1 mirror together) and is logged as P0 + counted as an error rather than silently double-writing the mirror.
- The pre-existing idempotency guard (skip rows that already have a non-empty `finalPublicAnswer`) remains, so the only sessions the endpoint ever touches are pure pre-V2 legacy rows with neither V1 nor V2 set.

### 3.6 FORCE_V1_FALLBACK reach to client surfaces
Browser bundles do not see `process.env.FORCE_V1_FALLBACK`. To make the server-side rollback flag actually flip client-side reads:

- `shared/v2-output-authority.ts` accessors now consult an optional per-payload `__forceV1Fallback` boolean stamped on the AI envelope before checking environment variables. The server-side env probe still works on the server.
- `shared/v2-output-authority.ts` exports `stampRuntimeFlagsForClient(ai, { forceV1Fallback })` — a tiny mutator that the response builders call at serialization time.
- `server/routes.ts` `/api/public/session/:id/view` (the user-facing endpoint that feeds `client/src/pages/public/session-view.tsx`) now stamps the flag from `isForceV1FallbackEnabled()` onto the AI payload before returning. Flipping `FORCE_V1_FALLBACK` on the server now flips reads in the user-facing client surface end-to-end.

## 4. The V1 Writer Surface — How It's Disabled

There is only **one** sanctioned place where V1 mirror columns are written: inside `persistTerminalOutcome`, derived from the V2 envelope, after `assertV1MirrorMatchesV2`. Everywhere else:

- `legacyTerminalWriteShouldBypass()` already returns `true` whenever V2 is enabled. Every legacy write site already gates on this.
- `server/lib/runtime/storage-boundary/check-v1-mirror-legacy-writer.ts` continues to detect V1 mirror writes outside the chokepoint and refuses them.
- The reader accessor is now the **only** way to consume the mirror, so any future drift (e.g., a stray writer) is caught by `assertV1MirrorMatchesV2` on the next chokepoint pass and surfaced via the accessor's `legacySessionFallback` tag.

## 5. Rollback — `FORCE_V1_FALLBACK`

A single env-driven flag, isomorphic, default OFF.

| State | Reader behaviour | Writer behaviour |
|---|---|---|
| OFF (default) | V2 envelope wins; V1 used only on `legacy_session_fallback` (no `terminalOutcome` envelope persisted). | V2 writer; V1 mirror written one-way. |
| ON | V1 mirror wins; V2 used only when V1 absent. | **Unchanged** — V2 still writes; V1 mirror still derived from V2. |

Rollback is therefore safe and reversible: turning the flag on does not change persisted bytes, only which surface readers consult. Turning it off again immediately re-elects V2 reads.

To engage in production:
```
FORCE_V1_FALLBACK=1
```
Restart the runtime workers. Verify with the `getCanonicalFinalAnswerTagged` telemetry.

## 6. Source-Label Invariants

Two invariants are now enforced at the chokepoint:

| ID | Rule | Detection |
|---|---|---|
| I1 | `publicationState ∈ {advisory, certified}` ⇒ `source ≠ withhold_message` | `assertSourceLabelInvariants` throws in dev/test; P0 log + return in prod |
| I2 | `len(synthesizedOutput) ≥ 200` ⇒ `source ≠ provisional_baseline_fallback` | same |

These complement the existing `assertV1MirrorMatchesV2` (byte-equal mirror) and the existing terminal-truth-snapshot forbidden-combos. They catch the class of bugs Task #1255 surfaced where a body and a label disagreed about whether the answer was real.

## 7. Tests Added

| File | Coverage |
|---|---|
| `tests/unit/force-v1-fallback-flag.test.ts` | Default OFF; ON flips reads; ON with V2-only data degrades gracefully; tagged accessor exposes flag; server flag helper honours env; flag does not re-enable V1 writers (`isTerminalOutcomeV2Enabled` and `legacyTerminalWriteShouldBypass` independent of `FORCE_V1_FALLBACK`). |
| `tests/unit/source-label-invariants.test.ts` | I1 advisory + I1 certified violations; I2 ≥200 violation; I2 boundary at 199 passes; canonical synth source bypass; case-insensitive matching. |
| `tests/unit/v1-direct-read-static-guard.test.ts` | Greps the codebase for direct V1 mirror reads (`ai.finalPublicAnswer`, `ai.finalPublicAnswerSource`, `sessionAI.finalPublicAnswerSource`, `effectiveData.finalPublicAnswerSource`) outside a narrow allowlist (accessor + chokepoint + parity guard + 2 producers). Filters comment-only matches. Fails on any new direct-read site. |

Pre-existing tests pinned + extended by this change (still green): `tests/unit/v1-mirror-legacy-writer-guard.test.ts`, `tests/unit/v1-v2-writer-parity.test.ts`, `tests/unit/v2-output-authority.test.ts` (parity fixtures updated for the body/source/state byte-equality contract).

## 8. Validation

| Workflow | Status (this env) |
|---|---|
| `typecheck` (`tsc`) | PASS — exits clean. |
| `test:unit` | PASS — 136 files / 2267 tests. |
| `test` (full suite) | PASS — 151 files / 2488 tests. |
| `test:contracts` | PASS — 15 files / 221 tests. |
| `test:dom` | PASS — 1 file / 11 tests. |
| `verify-pipeline` | PASS — no pipeline drifts. |
| `verify-migrations` | PASS — fresh-apply matches baseline fingerprint. |

## 9. Production Roll-Out — Cannot Execute From This Environment

This task environment is isolated from the production runtime; the following must be performed by an operator on the live system (documented here per the task brief):

1. **Pre-deploy** — confirm `FORCE_V1_FALLBACK` is not set (default OFF).
2. **Deploy** — ship this commit. V2 remains the writer; readers now flow through the accessor.
3. **Publish matrix smoke** — run the canonical six-route matrix and diff:
   - `terminalOutcome.finalAnswer` ≡ `finalPublicAnswer` (byte equal).
   - `terminalOutcome.sourceAnswerType` ≡ `finalPublicAnswerSource`.
   - `terminalOutcome.publicationState` ≡ `publicationState`.
   - Artifact bytes identical to pre-deploy snapshot for the same prompts.
4. **Watch** — `assertSourceLabelInvariants` and `assertV1MirrorMatchesV2` P0 logs should remain at zero.
5. **Rollback drill** — set `FORCE_V1_FALLBACK=1` on a single canary, confirm reads serve V1 mirror values that are byte-equal to V2 (because V2 wrote them), unset, restart.

This live publish-matrix smoke and the rollback drill are the only Task #1257 acceptance steps that **cannot** be executed from this environment.

### 9.1 Round-2 Revalidation — Task #1269 (2026-05-03)

**Run window:** `2026-05-03T22:32:30Z` → `2026-05-03T23:12:08Z`
**Deployed build:** `f49b1066` (Published your App, includes #1265 + #1268 fixes)
**Report artifact:** `.local/qa/task1269-r5-20260503T223220Z/LIVE_PROTOCOL_VALIDATION_REPORT.md`
**Harness:** `scripts/qa/run-final-live-production-validation.ts` (step mode, bypass via `VALIDATION_BYPASS_SECRET` HMAC)

**Per-row summary:**

| Prompt | SID | pubState | pubReasonCode | R# |
|--------|-----|---------|---------------|----|
| P1 (personal_advisory_reflection) | 219 | **failed** | RUNTIME_FAILURE | **R1 = FAIL** |
| P2 (research_analysis_evidence) | 220 | certified | CERTIFIED | R2 = PASS |
| P3 (decision_ethics_tradeoff) | 221 | withheld | WITHHELD_EMPTY_OR_INVALID | R3 = PASS |
| P4 (decision_ethics_tradeoff) | 222 | withheld | WITHHELD_EMPTY_OR_INVALID | R4 = PASS |
| P5 (research_analysis_evidence) | 223 | certified | CERTIFIED | R5 = PASS |
| P6 (research_analysis_evidence) | 224 | certified | CERTIFIED | R6 = PASS |
| P7 (personal_advisory_reflection) | 225 | **failed** | RUNTIME_FAILURE | **R7 = FAIL** |
| P8 (research_analysis_evidence) | 226 | certified | CERTIFIED | R8 = PASS |
| P9 (research_analysis_evidence) | 227 | certified | CERTIFIED | R9 = PASS |
| P10 (personal_advisory_reflection) | 229 | advisory | ADVISORY_R6_FIELD_PROJECTION_GAP | R10 = PASS |

**Structural invariant checks (all absent = PASS):**

| Check | Result |
|-------|--------|
| `withholdReason = 'withheld_unspecified'` (#1265 F-1) | NONE ✓ |
| `publicationReasonCode = null` for certified/advisory/withheld (#1265 F-1) | NONE ✓ |
| Canned no-usable-answer envelope published as advisory (#1265 F-2) | NONE ✓ |
| `scaffoldGenerated` non-null (#1268 F-3) | NONE ✓ |
| P0 invariant log lines (`assertValidPublicationOutcome`, `assertV1MirrorMatchesV2`, etc.) | ZERO ✓ |

**Rerun consistency:** rerun-6 (P6) and rerun-9 (P9) both certified, matching their primaries ✓
**Public viewer spot-check (SID 220):** viewer `protocolOutput` = admin `synthesizedOutput` ✓

**VERDICT: BLOCKED — 8/10 rules pass**

P1 and P7 both produced `RUNTIME_FAILURE / Routes terminal write (route_failed)` on the `personal_advisory_reflection` route family (`synthValidationState: FAILED`, `validationResult.passed: false`, zero hardlocks, zero explicit errors). This failure mode is NOT covered by #1265 or #1268. Per task spec: "New failure mode not covered → file a NEW task with the failure pattern, halt." #1270 is not promoted.

**Operator:** Task #1269 round-2, Replit agent (main branch), 2026-05-03T23:12:08Z

### 9.2 Root-Cause Diagnosis — Task #1277 (2026-05-04)

**Traced failure path for P1 (sid 219) and P7 (sid 225):**

1. `personal_advisory_reflection` synthesis produces a substantive body (≥200 chars).
2. `validateSynthesisCandidate` rejects the body (`structural_candidate_invalid` — route contamination headers detected).
3. `tryAdvisoryRecovery` fails: `detectDecisionShape` returns `null` for personal/emotional prompts → `recoverDecisionUnderUncertainty` returns `{ kind: "withhold", reasonCode: "NO_DECISION_OBJECT" }` → `delivered: null`.
4. `buildSubstantiveSynthContractFailureWithhold` returns `finalPublicAnswerSource="withhold_message"`, `resolvedOutputStatus="withheld"`. `isHardWithheldNow = true`.
5. Phase-controller calls `writeCanonicalTerminalStatus({ reason: "clean_completion", inputs: { hardWithheld: true, … } })` — note: reason is `"clean_completion"`, NOT `"hard_withhold"`.
6. `writeCanonicalTerminalStatus` maps `hardWithheld: true` → `status="hardlocked"`, `finalStatus="hardlocked"`, `outputStatus="withheld"`, then calls `persistCanonicalTerminalState(…, extra: { reason: "clean_completion" })`.
7. In `persistCanonicalTerminalState`: `callerReason = "clean_completion"` → `forcedTerminalWithhold` is NOT set. `resolveTerminalOutcome` runs the full content-aware ladder on the substantive synth body. Body passes the truth-integrity gate → resolver returns `publicationState="certified"` with `withheldCauses: []`.
8. `v2Pub = "withheld"` (from `deriveV2PublicationState("hardlocked", "withheld")` → `outputStatus === "withheld"` → first branch). `aligned = { ...certifiedOutcome, publicationState: "withheld", withheldCauses: [] }`. No symmetric guard existed for `withheldCauses` (only Task #1274's `advisoryCauses` guard).
9. `assertValidPublicationOutcome` throws `WITHHELD_WITHOUT_CAUSE` (withheld state with empty `withheldCauses`).
10. Error propagates through `persistTerminalOutcome` → `persistCanonicalTerminalState` → `writeCanonicalTerminalStatus` → phase-controller. Phase-loop safety net classifies the throw as `"infra"` (WITHHELD_WITHOUT_CAUSE not on the route allow-list) → `failSession` → `finalStatus="failed"`, `RUNTIME_FAILURE`.

**Fix (Task #1277, `finalization-gate.ts`):**

Symmetric guard added after the Task #1274 `alignedAdvisoryCauses` block:
- When `v2Pub === "withheld"` AND `outcome.publicationState === "certified"` (body passed the integrity gate → substantive and safe), promote `v2PubEffective` from `"withheld"` to `"advisory"` and derive an explicit `advisoryCause` from `ai.finalPublicAnswerResolverReasons`. Recomputes `legacyDefaultsEffective` and `resolvedReasonCodeEffective` for the promoted state so the persisted row is fully coherent.
- When `v2Pub === "withheld"` AND `outcome.publicationState !== "certified"` (body failed the integrity gate → not safe), keeps `v2Pub = "withheld"` and populates `alignedWithheldCauses` with a fallback cause (`synthesis_candidate_contract_failed` or generic `synthesis_validation_failure_routed`) so `assertValidPublicationOutcome` never fires `WITHHELD_WITHOUT_CAUSE` on any path.

**Regression tests added:** `tests/integration/finalize-advisory-recovery.test.ts` tests (9) and (10).

## 10. Risk

- **Behaviour change risk:** none expected. V2 was already the writer (Task #1255); this task only consolidates reads to a single accessor and bans V1 writes outside the chokepoint. The V1 mirror values are byte-equal to V2 by construction (`assertV1MirrorMatchesV2`), so the accessor's V2 branch and V1 branch return the same bytes.
- **Performance risk:** none. Accessor is a synchronous property read with one env probe per call.
- **Correctness risk:** mitigated by the new invariants (I1/I2) and pinned by the new tests plus the pre-existing parity assert.

### 9.3 Round-3 Revalidation — Task #1277 fix confirmed (2026-05-04)

**Run:** r6 — `task1269-r6-20260504T020827Z`
**Window:** `2026-05-04T02:08:36Z` → `2026-05-04T02:51:48Z` (43 min 12 s)
**Target:** `https://urbanwolfprotocol.com` — build post-#1277
**Bypass token prefix:** `1924cf33`

| Prompt | SID | pub state | finalStatus | viewer | Rule | Result |
|--------|-----|-----------|-------------|--------|------|--------|
| P1 | 236 | advisory | completed_with_errors | 200 | R1 | **PASS** |
| P2 | 237 | certified | completed | 200 | R2 | **PASS** |
| P3 | 238 | withheld | knowledge_gap | 403 | R3 | **PASS** |
| P4 | 239 | withheld | knowledge_gap | 403 | R4 | **PASS** |
| P5 | 240 | certified | completed | 200 | R5 | **PASS** |
| P6 | 241 | certified | completed | 200 | R6 | **PASS** |
| P7 | 243 | advisory | completed_with_errors | 200 | R7 | **PASS** |
| P8 | 244 | certified | completed | 200 | R8 | **PASS** |
| P9 | 245 | certified | completed | 200 | R9 | **PASS** |
| P10 | 246 | advisory | completed_with_errors | 200 | R10 | **PASS** |

**Consistency reruns:**

| Prompt | Primary SID | Rerun SID | Primary pub | Rerun pub | Match |
|--------|-------------|-----------|-------------|-----------|-------|
| P6 | 241 | 247 | certified | certified | ✓ |
| P9 | 245 | 248 | certified | certified | ✓ |

**Structural invariant checks:**

| Check | Result |
|-------|--------|
| `RUNTIME_FAILURE` count | 0 ✓ |
| `withheld_unspecified` count | 0 ✓ |
| `scaffoldGenerated` non-null | 0 ✓ |
| P1 `finalPublicAnswerSrc` | `substantive_answer` ✓ |
| P7 `finalPublicAnswerSrc` | `substantive_answer` ✓ |
| Silent `synthValidationState=FAILED` | 0 ✓ |

**Verdict: PASS — 10/10 hard rules.** P1 and P7 are no longer `RUNTIME_FAILURE`; both resolved to `advisory` with a substantive answer body. The `WITHHELD_WITHOUT_CAUSE` crash path fixed in Task #1277 is confirmed closed.

---

**Owner:** RESONANCE Runtime team.
**Predecessor:** Task #1255 (V2 envelope cutover).
**Successor candidates:** retire `legacy_session_fallback` once all sessions older than the V2 cutover age out; remove the V1 mirror columns entirely (separate task — schema migration).
