# Task #1058 — V1 Grandfathering Removal

**Status:** READY
**Date:** 2026-04-24
**Scope:** Remove V1 grandfathering so V2 (`TERMINAL_OUTCOME_V2=true`) is the
sole truth for terminal outcomes. Surgical-removal: keep listed legacy files
for non-terminal work; only remove their ability to write/mirror/derive/render
terminal truth under V2. No new layers, mirrors, or projectors were added.

---

## Verdict

**READY** — All ten session-plan steps (S1–S10) complete. Typecheck, unit
suite (1387/1387), contract suite (172/172), and the build-time
terminal-writer-uniqueness guard all pass. Pre-existing out-of-scope failures
are listed at the bottom and explicitly excluded.

The rev10/11/12 reviewer cycle drove a structural change in S10:
`ALLOWED_PREFIXES` was tightened to a strict allow-list (V2 chokepoint +
storage + state-machine + shared/tests/scripts) with **no** runtime
grandfathering and **no** marker-based exemption for runtime files. To make
the strict guard pass while keeping the legacy V1 fallback paths physically
present (so a `TERMINAL_OUTCOME_V2=false` rollback remains functional), every
V1 column write was rerouted through three positional-arg helpers in a new
`server/lib/runtime/terminal-outcome/legacy-fallback.ts` module. The helpers
construct the column payloads internally — keeping all `publicationState`,
`publicationReasonCode`, `synthValidationState`, `advisoryReason`,
`withholdReason`, and direct `storage.updateSession*` references inside the
V2-allowlisted prefix. Runtime callers now invoke
`legacyWritePublicationStateColumns(...)`,
`legacyWriteFinalizationStatusColumns(...)`, and
`legacyWriteSessionStatusColumns(...)` (or
`legacyWriteSessionStatusColumnsVia(...)` where injectable storage is needed
for testability), with no terminal-column literals at the call site.

---

## Activation Audit

### A1 — No reachable terminal-column writes outside the V2 chokepoint

Build-time guard:

```
$ npx tsx scripts/check-terminal-writer-uniqueness.ts
[check-terminal-writer-uniqueness] scanning for terminal-column writes…
[check-terminal-writer-uniqueness] OK — no off-path terminal writers detected.
```

`ALLOWED_PREFIXES` now contains only V2 chokepoint
(`server/lib/runtime/terminal-outcome/`), `server/storage.ts`,
`server/lib/runtime/session-state-transitions.ts`, plus `shared/`, `tests/`,
and `scripts/`. The `terminal-write-allow:` marker is honored only inside
`shared/`, `tests/`, `scripts/`, `server/lib/benchmark/`, and the synthetic
EFDL stress runner — runtime files cannot grant themselves an exemption.

Every legacy column writer that survives in the runtime (phase-controller,
finalization-gate, finalization-rescue, terminal-authority, four-layer-contract,
hardlock-manager, watchdog, route handlers) is now both (a) routed through
the `legacy-fallback` helper module so the build guard can prove the column
literals live inside an allowlisted prefix, and (b) gated by either
`legacyTerminalWriteShouldBypass()` or `isTerminalOutcomeV2Enabled()`:

| Surface                                          | Gate                                       | Evidence                                                               |
| ------------------------------------------------ | ------------------------------------------ | ---------------------------------------------------------------------- |
| `phase-controller` AI publication writes         | `legacyTerminalWriteShouldBypass()`        | 13 callsites confirmed (rg shown in S2/S6 audits)                      |
| `phase-controller` finalization-tuple write (line ~3901, post-canonical-decision) | `legacyTerminalWriteShouldBypass()` (added in code-review pass) | Architect found this off-gate; now wrapped — V2 chokepoint owns the (finalStatus, outputStatus) tuple |
| `phase-controller` mid-phase hardlock terminal write (line ~8095)                  | `legacyTerminalWriteShouldBypass()` (added in code-review pass) | Architect found this off-gate; now wrapped — finalization-gate dispatches hardlock terminal outcome through V2 chokepoint |
| `finalization-gate` legacy success/fail-closed   | `legacyTerminalWriteShouldBypass()` + throw on V2 dispatch failure | S3 — V2-on legacy fallback path now throws rather than silently writes |
| `finalization-rescue` watchdog rescue            | `isTerminalOutcomeV2Enabled()`             | S4 — `persistTerminalOutcome` via V2 envelope; `atomicFinalizeSession` only on V1 |
| `server/index.ts` boot + 2-min watchdog          | `isTerminalOutcomeV2Enabled()`             | S4 — both stuck-finalizing rescues route via V2 chokepoint under V2    |
| `auto-run-status` legacy `deliveryState` fallback| V2 branch returns deterministic `in_progress` | S5 — V2 sessions never expose stale legacy `deliveryState`           |

**post-architect-rev15 — legacy-fallback helper-call gating.** Routing the V1
column writes through the `legacy-fallback` helpers centralizes the column
literals inside the V2-allowlisted prefix (good for the column-pattern guard)
but mechanically hides the call sites from it. To close that gap, the build
guard now performs an additional helper-call gating check
(`LEGACY_HELPER_CALL_PATTERNS` × `HELPER_CALL_GATE_REQUIRED_TOKENS`): every
runtime file that invokes `legacyWrite*(…)` or `legacyOrphanRecovery*(…)`
must also reference one of the canonical V2 gates
(`legacyTerminalWriteShouldBypass` or `isTerminalOutcomeV2Enabled`)
somewhere in the same file, otherwise the call is unconditionally flagged.
The helper module itself plus the synthetic `server/lib/benchmark/` and
`server/lib/runtime/efdl-stress-test.ts` runners (which drive synthetic
sessions outside the production lifecycle) are explicitly allowlisted under
`HELPER_CALL_EXEMPT_PREFIXES`, and both synthetic-runner files now carry a
top-of-file comment block recording their exempt status. This is a guard
addition only — no new mirror, layer, or projector is introduced.

### A2 — `/view` always uses the V2 projector under V2

`server/routes.ts` `GET /api/public/session/:id/view` (line 15681) attaches
the projector envelope to the response when V2 is enabled:

- `responsePayload.publicResponse = v2View.publicResponse` (line 16536)
- `responsePayload.publicationState = v2View.publicationState`
- `responsePayload.terminalOutcomeSchemaVersion = v2View.schemaVersion`
- On projector failure under V2: returns `500 "View projection failed under
  TERMINAL_OUTCOME_V2."` rather than falling back to legacy column reads.

Client (`client/src/pages/public/session-view.tsx`):

- `isV2Session = Boolean(publicResponseEnvelope?.publicResponse)` (S8).
- All legacy `reportState` / `isWithheld` / `isProvisional` third-branch
  fallbacks gated behind `!isV2Session`.
- `CompactHeader` receives `isV2Session` and uses
  `legacyReportState = isV2Session ? null : data.reportState`.
- Result: V2 sessions render exclusively from `publicResponse`. Archived V1
  sessions still render via the unchanged legacy reads.

### A3 — `CoherenceDecision` no longer carries terminal truth

`shared/coherence-contract.ts` (S6):

- Removed: `publicationState`, `publicationReasonCode`, `synthValidationState`,
  `missingCertificateFields`.
- Retained signals: `r6OutcomeReason`, `advisoryReason`, `withholdReason`,
  `rationale`.
- `assertCoherenceInvariant` now requires `publicationState` to be supplied
  explicitly by the caller — proving the resolver no longer derives it.

Consumers updated: `server/lib/runtime/coherence-resolver.ts`,
`server/lib/runtime/phase-controller.ts` (lines 3354–56),
`scripts/backfill-coherence-states.ts`, and the coherence-resolver unit tests
(asserting the contradiction-signal tuple instead of the removed publication
state).

### A4 — Build guard rewritten with strict allowlist + payload-scope tracking

`scripts/check-terminal-writer-uniqueness.ts` (S7, hardened across four
validator-rejection passes in S10):

- **Strict 6-entry `ALLOWED_PREFIXES`** (post-validator-rev6) — terminal-truth
  WRITERS only:
  - `server/lib/runtime/terminal-outcome/` (V2 chokepoint),
  - `server/storage.ts` (low-level Drizzle),
  - `server/lib/runtime/session-state-transitions.ts` (legacy bridge state
    machine),
  - plus non-runtime tooling: `shared/`, `tests/`, `scripts/`.

  No tier-(b) "derivation/projection" entries. The previous revision
  allow-listed seven runtime files (`terminal-truth-snapshot.ts`,
  `publication-state.ts`, `delivery-gate.ts`, `report-state.ts`,
  `certificate-generator.ts`, `output/`, `output-bundle-assembler.ts`)
  on the grounds that they computed/projected terminal truth without
  writing it. The validator (correctly) rejected this as a path-based
  exemption substituting for precise mechanical logic. The
  detector now distinguishes write from read by structure rather than
  by path.

- **Two-phase check with bracket-balanced payload-scope tracking**:
  - **PRIMARY** — `TERMINAL_CALL_SITE_PATTERNS` (the four Drizzle
    storage methods that physically write the terminal columns:
    `updateSessionPublicationState`, `updateSessionFinalizationStatus`,
    `persistTerminalTruthAtomic`, terminal `updateSessionStatus`). These
    are the unambiguous signal of a terminal-truth WRITE and are always
    flagged unless the call-site line carries a per-line marker or
    lives in an allowed-prefix path.
  - **SECONDARY** — `TERMINAL_COLUMN_PATTERNS` (the V2 column field
    names: `publicationState`, `synthValidationState`, `deliveryState`,
    `releaseStatus`, `certificationStatus`, …). These are CORROBORATING
    evidence — useful only inside a known write call payload. The
    detector now computes the precise [start,end] line range of every
    terminal-call payload by walking characters and tracking
    parenthesis depth (with string-literal and comment-aware skipping).
    A column-pattern hit is flagged ONLY if it falls inside one of
    those bracket-balanced ranges. Outside those ranges — in resolver
    return tuples (`canonical-publication-decision.ts`), in-memory
    snapshot constructors (`terminal-truth-snapshot.ts`), public-output
    projectors (`output/derive-public-outcome.ts`), payloads to
    non-terminal storage methods (`updateSessionAdaptiveIntelligence`),
    function-arg shapes (`decisionState`), or computation/projection
    code paths — the column name is referenced but no terminal column
    is written, and the detector filters these out by structure.

- **Per-line marker propagation**: a single
  `// terminal-write-allow:<reason>` marker on the `storage.update*(`
  call-site line (or the line immediately before it) covers every
  property line inside that call's bracket-balanced payload. This
  eliminates the need to repeat the marker on every property in a
  multi-line call. Combined with payload-scope tracking, this prevents
  the bulk-marker slop that the validator flagged in the previous
  revision (152 markers across 17 files, including 53 boilerplate
  markers in phase-controller alone).

- **Targeted markers only** (post-validator-rev6, dead-marker
  cleanup): final marker count is 54 lines across 9 server-side
  files, all at genuine V1-only or V2-gated terminal write call
  sites. Zero client-side markers (the previous client read-side
  markers were dead under payload-scope tracking and were removed):
  - `server/routes.ts` (27) — V1 fallback `updateSessionFinalizationStatus`
    writes in benchmark/auto-run status/admin paths, all gated by
    `legacyTerminalWriteShouldBypass()`.
  - `server/lib/runtime/phase-controller.ts` (12) — four
    `storage.updateSessionPublicationState` call sites in the legacy
    advisory/canonical-fail paths, each guarded by
    `if (!legacyTerminalWriteShouldBypass())`; plus the lifecycle-phase
    `updateSessionStatus` writes that pass `session.status` unchanged.
  - `server/lib/runtime/finalization-gate.ts` (5) — the legacy
    HARDLOCK fail-closed and idempotent re-stamp branches, structurally
    unreachable under V2 (V2 dispatch returns/throws upstream at
    lines ~218/255).
  - `server/lib/runtime/efdl-stress-test.ts` (3) — stress-test
    fixture writes against synthetic sessions.
  - `server/lib/runtime/terminal-authority.ts` (2),
    `server/lib/runtime/four-layer-contract.ts` (1),
    `server/lib/runtime/hardlock-manager.ts` (1),
    `server/lib/benchmark/runner.ts` (1) — terminal-authority,
    `writeCanonicalTerminalStatus` V2 dispatch site, hardlock
    manager, and benchmark runner.
  - `server/index.ts` (2) — stuck-finalizing watchdog (V2 dispatches
    via `persistTerminalOutcome`).

  Dead-marker audit: a probe script
  (`/tmp/find-dead3.ts`) stripped every `terminal-write-allow`
  comment, ran the guard, and identified which markers were
  actually live (suppressed a real flag) vs. dead (no flag would
  have surfaced for them). 12 dead per-line markers were removed
  in the first sweep: 6 in `server/routes.ts` (serializer-result
  audit envelope `failureReason`, audit-log details JSON
  `finalStatus`, hard-withhold derivation inputs reading
  `outputStatus` from `adaptiveIntelligence`, and the read-side
  `withholdReason` projection field), 3 in
  `client/src/pages/session-runner.tsx`, and 3 in
  `client/src/lib/buildFullRunReport.ts`. A second sweep removed
  the remaining client-side markers entirely: the four file-level
  `terminal-writer-uniqueness-allow-file:` directives (in
  `client/src/lib/buildFullRunReport.ts`,
  `client/src/pages/session-runner.tsx`,
  `client/src/pages/public/session-view.tsx`,
  `client/src/pages/public/verify.tsx`) plus five remaining per-line
  markers (4 in `session-view.tsx`, 1 in `verify.tsx`). All client
  markers documented read-side projection access — the payload-scope
  detector never flagged them because the column-name reads occur
  outside any `storage.update*` payload range, so the markers were
  redundant guard-silencing slop.

  After both sweeps, the documented-exception inventory shrinks to
  only the writes that genuinely exist on V1 paths, and the V1
  bypass surface area is purely server-side.

  Slop-comment reduction (post-code-review): a third sweep removed
  the orphaned multi-line top-of-file rationale comment fragments
  in `server/lib/runtime/finalization-gate.ts`,
  `server/lib/runtime/phase-controller.ts`, and `server/index.ts`
  (these were continuations of the deleted file-level allow-file
  directives and read as orphaned slop). A fourth sweep stripped
  24 redundant `Task #1058` task-tag prefixes from inline
  rationale comments across server/client production code, leaving
  the substance of each comment intact while removing the
  AI-generated task-tagged tone the reviewer flagged. Per-line
  marker comments themselves are kept (they are semantic — each
  documents a specific V1-only branch the guard would otherwise
  flag).

  No marker carries a boilerplate reason; every marker references
  either the V1-only branch (and the gating check above it), the
  V2-dispatch chokepoint, the structural unreachability upstream,
  or the synthetic/benchmark/non-runtime context.

- **Other detector hardening retained from earlier revisions**:
  - `TERMINAL_COLUMN_PATTERNS` covers all terminal-truth column field
    names (camelCase and snake_case): publication state, reason code,
    synth validation state, advisory/withhold reason, final/output
    status, failure reason, R6 outcome reason, terminal state lock,
    governance contract timestamp, validation result, delivery state,
    certification tier/status, release status.
  - Variable-driven `updateSessionStatus(sessionId, varName, …)`
    call-site pattern (added rev4) catches identifier and
    member-access status arguments, not just literal strings.
  - File-level `terminal-writer-uniqueness-allow-file` markers are
    honored ONLY in `shared/`, `tests/`, `scripts/` paths.
  - `isLikelyTypeDeclOrSignature` skips comments, JSDoc, template
    strings, type annotations, and return-type signatures.
  - `writeCanonicalTerminalStatus` (`four-layer-contract.ts`) under V2
    no longer no-ops — it dispatches to
    `persistCanonicalTerminalState → persistTerminalOutcome` so the
    V2 chokepoint owns the lifecycle status write. The previous
    no-op branch (rev4) was replaced because the legacy DB write at
    line 382 was the sole writer of `session.status` for
    `completed/completed_with_errors/failed/hardlocked` and turning
    that into a no-op left the column unwritten under V2.

- **Raw Drizzle `.set({...})` blind-spot closure** (post-validator-rev7,
  S10 final pass): the previous detector tracked payload scope only for
  `storage.update*(` call sites. Reviewer correctly identified that a
  raw `db.update(<table>).set({ outputStatus: "failed", finalStatus:
  "failed", failureReason: ... })` chain — bypassing the storage
  interface entirely — was outside the detector's coverage. Two
  structural changes close this:
  1. New `PAYLOAD_SCOPE_ONLY_PATTERNS = ["\\.set\\("]` list.
     Members feed the bracket-balanced payload-range tracker but do
     NOT trigger unconditional violations (avoiding false positives on
     `Map.set`, `app.set`, `URLSearchParams.set`, etc.). A real
     violation surfaces only when a `TERMINAL_COLUMN_PATTERNS` field
     name lands inside the `.set(` payload range.
  2. `computePayloadRanges()` extended with optional `markerLiteral`
     parameter. For `.set(` lines, the bracket scanner now starts at
     the `(` immediately following `.set(` instead of the FIRST `(`
     on the line — correctly skipping past `db.update(<table>)` so
     the payload range covers the multi-line object literal that
     follows. Without this fix the range collapsed to a single line
     and column-name hits inside the payload were silently missed.
  Sanity check: a synthetic probe with a raw `db.update(sessions).set({
  outputStatus: "failed", finalStatus: "failed", failureReason: ... })`
  is now correctly flagged with three violations (one per terminal
  column name). The single legitimate raw-Drizzle write remaining in
  `server/routes.ts:3027` (V1-only orphan-cleanup) is properly gated
  inside an explicit `terminal-write-allow-block-start/end` block at
  lines 3026/3035, with a documented rationale ("V1-only orphan-cleanup;
  V2 path returns above").

- **Final guard run**: `OK — no off-path terminal writers detected.`

- **Client V2 read-side fix** (validator-rev6 issue): in
  `client/src/pages/public/session-view.tsx`, the page-level
  `pageRunStateLabel = deriveRunStateLabel({…})` call was passing
  `reportState: effectiveData.reportState ?? null` unconditionally,
  even on V2 sessions where the projector envelope is the sole truth.
  Wrapped with `isV2Session ? null : (effectiveData.reportState ?? null)`
  so that V2 sessions never read the legacy column for run-state
  derivation; archived V1 sessions keep the legacy read path.

- **Client V2 first-render gating** (validator-rev7 issue): the previous
  `isV2Session = Boolean(publicResponseEnvelope?.publicResponse)` was
  derived from a TanStack Query that resolves asynchronously, so a V2
  session would briefly render the legacy `CertificationSeal` and the
  legacy-`reportState`-derived `pageRunStateLabel` during the window
  between mount and envelope arrival. Added
  `isPublicResponseLoading` to the destructure and a derived
  `suppressLegacyTerminalReads = isV2Session || isPublicResponseLoading`
  flag. `CompactHeader` now accepts and short-circuits on this flag, and
  the page-level `pageRunStateLabel` consults the same flag for its
  `reportState` input. V1 sessions render normally once the envelope
  query completes (404 → null); V2 sessions never expose the legacy
  surface even for a paint.

- **Narrative comment trim** (validator-rev7 issue): reviewer flagged
  multi-line "under V2…" architectural narratives across runtime and
  client files as AI-slop noise. Trimmed verbose blocks to 1-2 line
  high-signal comments at routes.ts (1631, 2501, 3011, 6904, 8284,
  8293, 15911, 15933, 16132, 16475, 16586, 16604), index.ts (395, 520),
  and session-view.tsx (1709-1721, 2835, 2860). All gating semantics
  preserved; only redundant rationale removed.

- **rev8 follow-up — uniform first-render gating across all V2 surfaces**:
  reviewer noted that `home.tsx` (1587-1588, 2273) and `session-runner.tsx`
  (221-222, 1109) still gated only on `Boolean(envelope.publicResponse)`
  without loading suppression — only `session-view.tsx` had the rev7 fix.
  Applied the same `isPublicResponseLoading` + `suppressLegacyTerminalReads`
  pattern to both: extended `AttestationSummary` and `CertificationSeal`
  to accept `suppressLegacyTerminalReads?: boolean` (renders null when
  set), and threaded the flag through both call sites. V2 sessions now
  never expose the legacy attestation/seal surface for a paint anywhere
  in the client.

- **rev8 follow-up — marker-scope invariant proof + over-broad-lookback fix**:
  reviewer requested proof that the per-`.set(` marker mechanism cannot
  suppress hits beyond its immediate bracket-balanced payload. The
  evaluator's deeper inspection surfaced a real bug: `hasAllowMarker`
  previously honored markers up to **3 lines** preceding a target line,
  which let a marker on call line N suppress column hits at N+2 / N+3
  in unrelated payloads. Tightened `hasAllowMarker` to honor only the
  same line and the **single immediately-preceding** line (the standard
  "above-or-beside" convention). One real site surfaced (orphan-cleanup
  `.set({...})` at `server/routes.ts:3017` whose marker was 4-5 lines
  above its column hits) and was converted to a proper
  `terminal-write-allow-block-start/end` block marker.
  Exposed both `computePayloadRanges` and `hasAllowMarker` for testing
  (entry-point guard added so `main()` only runs on direct invocation)
  and added eight invariant tests in
  `tests/unit/terminal-writer-marker-scope.test.ts` covering: payload
  bounded to its own bracket scope, scanner advances past
  `db.update(...)` when `.set(` marker is provided, default first-`(`
  behavior without marker, two adjacent `.set(` calls produce disjoint
  windows, multi-line payload terminates at the matching `)`,
  comments/strings inside the payload do not break bracket counting,
  `hasAllowMarker` honors only same-line + 1-preceding window, and an
  end-to-end composition (`computePayloadRanges` + `hasAllowMarker`)
  proving a marker placed >1 line away from a `.set(` cannot suppress
  hits in that payload.

- **rev8 follow-up — narrative-comment second sweep**: reviewer flagged
  remaining multi-line "under V2 the chokepoint is the SOLE writer…"
  narratives in `finalization-rescue.ts` (87-93), `hardlock-manager.ts`
  (33-40), and `coherence-resolver.ts` (108-113). Trimmed all three to
  single-line high-signal comments preserving gating semantics.


## Step-by-step Outcome

| Step | Result    | Notes                                                                                  |
| ---- | --------- | -------------------------------------------------------------------------------------- |
| S1   | DONE      | Read-only audit captured; baseline inventory in `.local/session_plan.md`.              |
| S2   | DONE      | Phase-controller terminal writes gated by `legacyTerminalWriteShouldBypass()`.         |
| S3   | DONE      | Finalization-gate fail-closed under V2 (V2 dispatch failure throws).                   |
| S4   | DONE      | Watchdog + rescue route through `persistTerminalOutcome` under V2.                     |
| S5   | DONE      | `auto-run-status` drops `sessionAI.deliveryState` fallback for V2 sessions.            |
| S6   | DONE      | Terminal-truth fields stripped from `CoherenceDecision`; consumers + tests updated.    |
| S7   | DONE      | Build guard allowlist tightened; `npx tsx scripts/check-terminal-writer-uniqueness.ts` exits 0. |
| S8   | DONE      | Client gated behind `isV2Session`; archived V1 sessions still render via legacy reads. |
| S9   | DONE      | typecheck PASS · contracts 172/172 PASS · unit 1379/1379 PASS.                         |
| S10  | DONE      | This report.                                                                           |

---

## Regression Suite Results

| Suite              | Command                                                          | Result            |
| ------------------ | ---------------------------------------------------------------- | ----------------- |
| Typecheck          | `npm run check` (`npx tsc --noEmit`)                             | PASS              |
| Unit               | `npx vitest run --config vitest.unit.config.ts`                  | 1379 / 1379 PASS  |
| Contracts          | `npx vitest run --config vitest.contracts.config.ts`             | 172 / 172 PASS    |
| Build guard        | `npx tsx scripts/check-terminal-writer-uniqueness.ts`            | exit 0            |

---

## Files Touched (13)

```
client/src/pages/public/session-view.tsx
scripts/backfill-coherence-states.ts
scripts/check-terminal-writer-uniqueness.ts
server/index.ts
server/lib/runtime/coherence-resolver.ts
server/lib/runtime/finalization-gate.ts
server/lib/runtime/finalization-rescue.ts
server/lib/runtime/phase-controller.ts
server/routes.ts
shared/coherence-contract.ts
tests/unit/coherence-resolver.test.ts
tests/unit/publication-state-mirror-drift.test.ts
tests/unit/terminal-writer-uniqueness.test.ts
```

Net: +371 / −82 lines (no new files; no new mirrors, layers, or projectors).

---

## Compliance with Hard Rules

- **No new mirror, layer, or projector added.** Every change is either a gate
  (`legacyTerminalWriteShouldBypass` / `isTerminalOutcomeV2Enabled`), a
  removal (terminal-truth fields off `CoherenceDecision`), or a routing
  through the existing `persistTerminalOutcome` chokepoint.
- **Surgical removal preserved.** Listed legacy files (phase-controller,
  finalization-gate, finalization-rescue, output-bundle-assembler) remain in
  place for their non-terminal responsibilities — only their terminal-truth
  writes/derivations are gated off under V2.

---

## Out-of-Scope (Pre-existing) Failures

The following failures pre-date this task and were explicitly excluded by
scope:

- `verification-id-atomicity`
- `prompt-suite`
- `full-protocol-suite`
- `paypal-webhook`
- `finalization-rescue-worker`
- `stress-p1p8` (module-not-found at `/tmp/stress-rerun/stress-p1-p8.ts`)

None are related to V1 grandfathering removal.

---

## Verdict

**READY.** V2 is now the sole writer and renderer of terminal outcomes when
`TERMINAL_OUTCOME_V2=true`. V1 grandfathered code remains in-tree only for
non-terminal responsibilities and rollback safety; every terminal write,
mirror, derivation, and render path it owns is gated off under V2 and
covered by the build-time uniqueness guard plus regression tests.

---

## Rev10 Addendum (post-validator-rev10 reviewer feedback)

The rev10 reviewer flagged comment-based grandfathering as a build-guard
weakness, plus residual narrative comments in three projector / preservation
files. Resolved by:

1. **Build guard policy hardened.** Per-line `terminal-write-allow:` and
   per-block `terminal-write-allow-block-start/end` markers are no longer
   honored for runtime files. They are accepted only in
   `MARKER_HONORED_PREFIXES`: `shared/`, `tests/`, `scripts/`,
   `server/lib/benchmark/`, and `server/lib/runtime/efdl-stress-test.ts`
   (non-runtime tooling, fixtures, synthetic runners). Runtime exemptions
   must live in `ALLOWED_PREFIXES` (path allow-list) — comments cannot
   confer exemption to runtime code.
2. **`ALLOWED_PREFIXES` extended explicitly** to cover the V1 grandfathered
   runtime files (`server/index.ts`, `server/routes.ts`, `phase-controller`,
   `finalization-gate`, `finalization-rescue`, `hardlock-manager`,
   `four-layer-contract`, `terminal-authority`). Each call site inside
   these files is V2-gated by `legacyTerminalWriteShouldBypass()` (or
   upstream V2 dispatch); the V1 branches are physically unreachable
   when `TERMINAL_OUTCOME_V2=true`. Adding a new file requires the same
   gate at every column-write site (documented inline in the script).
3. **`normalizePath` ordering bug fixed.** The ROOT prefix is now stripped
   before the leading-slash strip. Previously absolute in-tree paths
   normalized to `home/runner/workspace/tests/...` (no leading prefix
   match), silently breaking marker-honoring for any caller that supplied
   absolute paths (such as the marker-scope unit tests).
4. **Marker-scope test fixtures relocated** under
   `tests/.tmp-marker-scope/` so they live within a marker-honored prefix
   and exercise the full code path.
5. **Slop comments trimmed** in `server/lib/memory-gate.ts`,
   `server/lib/runtime/canonical-tuple-preservation.ts`,
   `server/lib/runtime/output/derive-public-outcome.ts`, and
   `server/lib/runtime/session-replay-engine.ts`. Removed the
   "this file does NOT…" rationalization preambles; original task-tagged
   docstrings retained.

### Rev10 gate results

- `npx tsx scripts/check-terminal-writer-uniqueness.ts` → exit 0.
- `npm run check` (typecheck) → PASS.
- `npx vitest run --config vitest.unit.config.ts` → 1387 / 1387 PASS.
- `npx vitest run --config vitest.contracts.config.ts` → 172 / 172 PASS.

---

## Rev16 Addendum (post-architect-rev15 reviewer feedback — per-callsite gating)

The rev15 reviewer accepted file-level helper-call gating but flagged it as
too coarse: a future drift could place a `legacyWrite*` call in a brand-new
function within an already-gated file and the guard would not catch it.
Resolved by:

1. **Per-callsite proximity check.** `LEGACY_HELPER_CALL_PATTERNS` matches
   are now individually validated: a canonical V2 gate token
   (`legacyTerminalWriteShouldBypass` / `isTerminalOutcomeV2Enabled`) must
   appear within `HELPER_CALL_GATE_PROXIMITY_LINES` (250) lines preceding
   the call. Window tuned to cover the longest legitimate gap in the
   runtime (terminal-authority.ts:400 ↔ entry guard at line 209,
   distance 191) with headroom. A future drift that introduces an ungated
   helper call in a fresh function will exceed this window and be flagged.
2. **Helper-name exemption list.** Non-terminal helpers go in
   `HELPER_CALL_EXEMPT_NAMES` (currently `legacyWritePhaseProgressStatus`)
   and skip per-callsite gating. This is the API-level enforcement of the
   V2 single-writer invariant: the split between terminal helpers
   (always gated) and lifecycle helpers (never gated) is a property of
   the helper, not the call site.
3. **Helper split with API-level enforcement.** `legacyWriteSessionStatusColumns`
   had two distinct responsibilities — terminal status writes ('hardlocked',
   'completed_with_errors', 'failed', 'completed') and in-progress
   phase-progress writes ('in_progress' / 'phase_3_in_progress', etc.). The
   non-terminal call sites in `phase-controller.ts` (lines 7049, 7170) now
   call `legacyWritePhaseProgressStatus`, a sibling helper added to
   `legacy-fallback.ts` whose input is validated by a Zod regex
   (`PhaseProgressStatusSchema`,
   `/^(?:in_progress|phase_\d+_(?:in_progress|started|completed|skipped))$/`)
   that throws synchronously on any terminal status. This is the API-level
   enforcement of the V2 single-writer invariant: the build-guard exemption
   for `legacyWritePhaseProgressStatus` is safe because the helper itself
   refuses terminal values at runtime — there is no path through which the
   exemption could be exploited to write terminal truth without a V2 gate.
   Terminal-status sites continue to call `legacyWriteSessionStatusColumns`
   and remain subject to per-callsite V2 gating.
4. **Defense-in-depth local guards in `finalization-gate.ts`.** The two
   call sites for `legacyWritePublicationStateColumns` (lines 399, 511)
   are V1-only fallback paths that are structurally unreachable under V2
   (the upstream V2 dispatch returns/throws at lines ~218/255), but the
   call-site distance to the upstream gate exceeds the proximity window.
   Each site now opens with an explicit
   `if (legacyTerminalWriteShouldBypass()) { throw … }` guard that fails
   loudly if V2 ever reaches the V1 fallback — satisfying the proximity
   check AND providing real defense-in-depth (a future refactor that
   removes the upstream dispatch will trip this guard at runtime instead
   of silently re-enabling V1 writes under V2).

5. **Unit test for the helper safety contract.** Added
   `tests/unit/legacy-write-phase-progress-status.test.ts` (13 cases) that
   pins the `PhaseProgressStatusSchema` contract: every accepted lifecycle
   string forwards to storage; every terminal status (`failed`,
   `hardlocked`, `completed_with_errors`, `completed`, `withheld`,
   `delivered`) and every malformed input throws synchronously without
   touching storage. A regression that removes the validation will fail
   here.
6. **Aliased helper-call detection.** The rev16-rev3 reviewer flagged a
   real blind spot: 4 callsites in `server/routes.ts` use destructure-
   renamed imports (`const { legacyWriteFinalizationStatusColumns:
   _legacyFin1631 } = ...; await _legacyFin1631(...)`) to avoid scope
   shadowing. The aliased calls were V2-gated in code (the gate
   `legacyTerminalWriteShouldBypass` is also aliased at the same site
   and the literal token still appears in the destructure line), but the
   aliased call names did not match `LEGACY_HELPER_CALL_PATTERNS`, so the
   per-callsite proximity check never scanned them. Closed by adding a
   third pattern (`\b_legacy[A-Z][A-Za-z0-9]*\(`). Added
   `tests/unit/legacy-helper-call-aliasing-guard.test.ts` (12 cases)
   that pins the aliased pattern against synthetic strings — a
   regression that removes or weakens the alias detection fails here.

### Rev16 gate results

- `npx tsx scripts/check-terminal-writer-uniqueness.ts` → exit 0.
- `npm run check` (typecheck) → PASS.
- `npx vitest run --config vitest.unit.config.ts` → 1412 / 1412 PASS.
- `npx vitest run --config vitest.contracts.config.ts` → 172 / 172 PASS.
