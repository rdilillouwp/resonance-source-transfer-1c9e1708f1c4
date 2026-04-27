# Invention Scope Analysis — Code-Derived Boundary Assessment

**Status.** Derived from the production codebase, the existing invention disclosure (`patent_publication_state/INVENTION_DISCLOSURE.md`), and the prior patent corpus under `patent/` (provisional 63/804,085 of May 12, 2025; parent utility specification at `patent/specification/specification.txt` of April 15, 2026; trimmed claim set at `patent/specification/claims-trimmed.md`; continuation/CIP package at `patent/continuation/`).

**Authoring rules followed.**
- Every concrete mechanism cited to a file path and, where useful, a line number.
- No legal characterization (no "patentable", no "novel" in the patent-law sense, no "non-obvious").
- No claim language drafted.
- No assertion about what the invention "should be" without being grounded in actual code.
- No promotion of UI surface chrome to "core invention" — UI is treated as an *output of* the enforcement layer, not the enforcement layer itself.
- No promotion of "AI system" to invention level — the LLM and its prompts are treated as a replaceable producer.

---

## 1. System Decomposition

The production codebase is organized into seven layers that run, conceptually, in the following order. Each layer below is labeled **CORE** (its absence breaks the system's user-visible guarantees) or **SUPPORTING** (its absence degrades quality or coverage but does not break the guarantees).

### 1.1 Input / prompt handling — SUPPORTING

| What it does | Key files / functions |
|---|---|
| Receives the user's text prompt at the public HTTP endpoint and threads it into a session row. | `server/routes.ts` (public session create handler) |
| Classifies the user's tonal register (TC1–TC8) and emits packaging-family hints + phase weight deltas. | `server/lib/runtime/tone-classifier/tone-classifier.ts` (function `classifyTone`); invoked from `server/lib/runtime/phase-controller.ts:5646–5698`. |
| Phase-zero goal validation that may refine or mutate the input goal before the main pipeline runs. | `server/lib/runtime/goal-validation-engine.ts` (function `runGoalValidation`), invoked from `phase-controller.ts:5700–5717`. |
| Pre-run hardening (Self-Learning Failure Library) that injects historical corrective rules into the session context. | `server/lib/runtime/failure-hardening-engine.ts` (function `getPreRunHardeningContext`), invoked from `phase-controller.ts:5726–5744`. |

This layer **prepares** the prompt; it does not produce or commit any user-visible output.

### 1.2 Reasoning / phase execution — SUPPORTING

| What it does | Key files / functions |
|---|---|
| Tier-based execution governance: assigns a session to LOW/MEDIUM/HIGH execution tier from a 5-dimension weighted composite (W1 word-count, W2 constraint-density, W3 entity-count, W4 ambiguity, W5 domain-risk) and bounds the LLM-call budget for the run. | `server/lib/runtime/execution-governor.ts`. |
| Inevitable Decision Mode (IDM) Gate: when four structural criteria (dominant constraint identifiable, non-recoverable downside, time constraint present, no comparable competing factor) are all satisfied, swaps the standard route for a compressed route and activates a fixed set of behavioral exemptions. | IDM evaluator inside the runtime; criteria documented at `patent/specification/specification.txt` §5.2. |
| Locked-phase orchestration: walks the phase sequence assigned by the route family registry, refusing to advance a phase whose required prior phases have not produced output. | `server/lib/runtime/phase-controller.ts` (function `advanceSessionInner`, line 5576); per-phase work performed by `server/lib/runtime/executors/phase-executor.ts` and family-specific executors (e.g., `phase-15b-executor.ts`). |
| Multi-provider abstraction: a thin façade that dispatches each phase's LLM call across one or more providers with failover and concurrency throttling. | Provider-abstraction module inside the runtime, used transparently by `phase-executor.ts`. |
| Cryptographic hash-chain step integrity: each phase, on completion, extends a per-session proof chain by binding a previous-phase hash, the phase identifier, hashes of structured input and structured output, the protocol/execution version, the provider identifier, and a timestamp. | Hash chain module inside the runtime; canonical serialization recursively sorts object keys before hashing. |

This layer **produces candidate output and a per-step provenance record**. It does not decide what the user sees.

### 1.3 Validation / gating — CORE (rules are core; specific rule contents are supporting)

| What it does | Key files / functions |
|---|---|
| Cross-phase contradiction referee: applies six named rules (R1 tier-assertion mismatch, R2 constraint inversion, R3 tonal-register drift, R4 phase-family contamination, R5 confidence-floor violation, R6 certificate-precondition violation) over the accumulated phase outputs and designates each violation as blocking or repairable. | `server/lib/runtime/cross-phase-contradiction-referee.ts`; `evaluateR4` line 605, `evaluateR6` line 769. |
| Inter-phase semantic verification (LLM-as-judge): checks for logical consistency between consecutive phase outputs. | `server/lib/runtime/semantic-verifier.ts` (function `runInterPhaseSemanticVerification`, line 67). |
| Evidence Credibility / Provenance Engine (ECPE): validates factuality and source-credibility of evidence claims surfaced by phases. | `server/lib/runtime/ecpe/pipeline-hook.ts`; `server/lib/runtime/evidence-grounding.ts`. |
| Corruption detector: checks the structural integrity of each phase's output and rejects outputs that hallucinated control tokens or schema-violating shapes. | `server/lib/runtime/corruption-detector.ts`, invoked at `phase-controller.ts:7682`. |
| Spine integrity gate: ensures the core reasoning "spine" (the load-bearing findings) is grounded in the user's input and prior outputs. | `phase-controller.ts:7849` (function `validateSpineIntegrity`). |
| Four-stage constraint-synthesis validator (the last gate before the resolver): checks dominant-constraint presence, constraint integrity (no multiple-uniques), constraint-field sufficiency, and semantic alignment between the synthesized conclusion and the selected constraint logic. Emits codes such as `MISSING_DOMINANT_CONSTRAINT`, `MULTIPLE_CONSTRAINTS`, `MISSING_CONSTRAINT_FIELDS`. | `server/lib/runtime/constraint-synthesis-validator.ts` (function `runFourStageConstraintValidator`); invoked from `phase-controller.ts:2531/2592`. |
| Artifact-contract validator: checks structure (six fixed sections, per-section caps), banned internal vocabulary, banned hedging language, and the direct-command-verb rule on the Decision/Action Guidance section; returns `forceAdvisory` and `forceWithhold` flags that feed back into the resolver. | `shared/artifact-contract.ts`: `BANNED_INTERNAL_VOCABULARY` at line 108, `DIRECT_COMMAND_PATTERNS` at line 147, `validateArtifact` at lines 205–381, `forceAdvisory` / `forceWithhold` flags at lines 362–379. |

The **rules engine framework** (have-validators, route them, surface their verdicts) is core. Any specific rule (e.g., R3 tonal drift) can be removed without breaking the gate's structural property.

### 1.4 Terminal outcome / publication state — CORE (this is the spine)

| What it does | Key files / functions |
|---|---|
| **The deterministic resolver.** Pure function: same inputs → same outcome. Walks a fixed precedence ladder (runtime error → hard safety → source-answer classification → empty/invalid → blocking-validator-withhold → blocking-validator-advisory → trust-degraded → clarification-with-draft → partial-grounding → certified). Every branch funnels through one constructor (`buildOutcome`). | `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts` (547 lines; ladder lines 1–527; `buildFailureEnvelopeOutcome` lines 533–547). |
| **The structural source-answer classifier.** Inspects the prompt + the model's draft and returns one of `substantive_answer`, `clarification_request`, `safety_refusal`, `runtime_error`, `empty_or_invalid`. Strips internal scaffolding markers *before* measuring length. Vague-decision prompts are structurally foreclosed from `certified`. | `shared/classify-source-answer.ts` (full file 1–252); `VAGUE_DECISION_PROMPTS` lines 69–75; `matchesVagueDecisionPrompt` lines 134–142; marker stripping at lines 192–194. |
| **The TerminalOutcome envelope.** Locked TypeScript shape carrying `publicationState` (4-state union), `publicationReasonCode` (closed enum `TERMINAL_OUTCOME_REASON_CODES`), `sourceAnswerType`, `finalAnswer`, `finalAnswerSource`, `validationResult` (always derived from `publicationState`), `advisoryCauses[]`, `withheldCauses[]`, `bannerCopy`. | `shared/terminal-outcome.ts` (426 lines). |
| **The single coercion site for legacy / inbound state strings.** Used by both the projector and the streaming status endpoint. Returns one of the 4 V2 states for known values, the legacy aliases `provisional` / `review_required` map to `advisory`, and any other input returns the `"unknown"` sentinel. The sentinel is then surfaced in the V2 payload's `publicationState: "unknown"` discriminator and is consumed downstream as a non-certified, non-deliverable state. | `mapColumnToCanonicalPublicationState` (`shared/terminal-outcome.ts:395–403`); call sites: `server/routes.ts:49`, `server/routes.ts:15728–15738`, `server/lib/runtime/terminal-outcome/view-projector.ts`. |

This layer **is the trust gate**. Removing it removes the entire user-facing guarantee.

### 1.5 Persistence — CORE

| What it does | Key files / functions |
|---|---|
| **The single-writer chokepoint.** The only function in the system authorized to call the atomic-write storage method. | `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` (220 lines); single call to `storage.persistTerminalTruthAtomic` at line 201. |
| **The atomic-write storage method.** Performs publication-state, reason-code, synthesized output, finalization-status columns, canonical `sessions.status`, and the AI-envelope mirror writes inside one `db.transaction`. Pre-transaction it asserts the incoming `publicationState` is in the V2 whitelist (`isTerminalOutcomePublicationState`) and that the incoming `publicationReasonCode` is compatible with that state (`assertTerminalOutcomeReasonCodeForWrite`). Inside the transaction it asserts the `(targetStatus, finalStatus, outputStatus)` tuple is canonical (`assertCanonicalCombination`) and that the AI-envelope mirror's `publicationState` field matches the column just written (mirror-drift guard, Step 5). The mirror payload also carries a `terminalStateLocked: true` boolean for downstream consumers, but the storage method itself does not separately reject second invocations on the basis of that flag — write-discipline comes from the four pre/in-transaction asserts plus the `assertCanonicalCombination` guard combined with the single-writer property and the route-level finalization gate. | `server/storage.ts:365` (interface), `server/storage.ts:2811` (implementation), V2 whitelist + reason-code guard at lines 2829–2849, canonical-combination guard at line 2894, mirror-drift guard at lines 2905–2924. |
| **CI guard script.** Greps the codebase to confirm the storage method has exactly one production caller. | `scripts/check-terminal-writer-uniqueness.ts` (regex at line 104). |
| **Schema column.** Canonical persistence column. | `shared/schema.ts:139` (`publicationState: text("publication_state")`). |
| **Companion narrow columns.** Set only when their state applies; partial-indexed. | `migrations/0030_coherence_v1.sql` (advisory_reason / withhold_reason columns + partial indexes). |

This layer **commits the trust decision**. Without it, the resolver's verdict is never durable.

### 1.6 Projection (/view, /status, UI) — CORE for invariant agreement; rendering is supporting

| What it does | Key files / functions |
|---|---|
| **Bimodal projector.** Returns `PublicSessionViewData` for the result page. Reads the persisted envelope when present (V2 path); reconstructs minimally from columns for legacy rows (legacy path). The two paths never blend fields on a single row. | `server/lib/runtime/terminal-outcome/view-projector.ts` (225 lines); legacy path `server/lib/runtime/terminal-outcome/legacy-fallback.ts` (112 lines). |
| **/view and /status share the same coercion.** Both endpoints call `mapColumnToCanonicalPublicationState` so the badge a polling client sees during streaming matches the badge the result page renders after completion. | `server/routes.ts:15728–15738` (the comment at line 15728 explicitly documents the invariant: *"The single source of truth is `mapColumnToCanonicalPublicationState`"*). |
| **Banner / expander / tone-class chrome.** Renders the four-state pill, a one-sentence caption, and (advisory only) the three-field "why this is advisory" expander. Wraps the body in a CSS class chosen by `classifyTone`. Reads only from the projector's output — never recomputes state. | `client/src/components/shared/publication-state-banner.tsx`; `client/src/components/shared/tone-adapter.tsx`; `client/src/lib/publication-state.ts` (266 lines, `derivePublicationStateView` + `ADVISORY_REASON_LINES`). |
| **Bimodal artifact view.** Legacy `PublicResponseCard` (575 lines) and V2 `ArtifactView` (252 lines) both sanitize each visible string at render time. | `client/src/components/PublicResponseCard.tsx`; `client/src/components/artifact/ArtifactView.tsx`. |

The **single-coercion-site invariant** (between `/view` and `/status`) is core. The **specific UI chrome** (badge color, expander wording) is supporting.

### 1.7 Output sanitization — CORE

| What it does | Key files / functions |
|---|---|
| **The shared marker-stripper / repair function.** Strips `<!-- BLOCK_NAME -->` and `<!-- /BLOCK_NAME -->` markers and repairs raw model-conversation tokens, Unicode replacement characters, and trailing-content repetition. | `shared/sanitize-public-output.ts` (279 lines; function `sanitizePublicOutput`; repair function `validateAndRepairPublicAnswer`). |
| **Boundary 1 — classifier.** Markers are stripped *before* length is measured, so a marker-only string classifies as `empty_or_invalid` instead of as a substantive answer. | `shared/classify-source-answer.ts:192–194`. |
| **Boundary 2 — render.** Both `PublicResponseCard.tsx` and `ArtifactView.tsx` invoke the sanitizer on every visible string field. | (cited above in §1.6). |
| **Boundary 3 — export.** `sanitizeArtifactDocument` walks the typed `ArtifactDocument` and runs every visible string (executive verdict, confidence reasons, core-answer fields, decision-guidance bullets, supporting-proof items, even metadata footer fields) through the same sanitizer before either text or PDF render emits bytes. | `server/lib/artifact-quality/sanitize-artifact.ts` (91 lines, called from `server/lib/artifact-quality/export-text.ts:14–24` and `server/lib/artifact-quality/export-pdf.ts:13–19`). |

The **same pure function at three independent boundaries** is the mechanism. Removing any single boundary leaves a path by which a leak in another part of the pipeline could surface markers to the user.

### 1.8 Export / artifact generation — SUPPORTING

| What it does | Key files / functions |
|---|---|
| Typed six-section document with fixed order (Executive Verdict → Confidence & Trust → Core Answer → Decision/Action Guidance → Supporting Proof → Export) and per-section caps. | `shared/artifact-contract.ts` (399 lines). |
| Plain-text and PDF renderers that consume the sanitized typed document. | `server/lib/artifact-quality/export-text.ts`; `server/lib/artifact-quality/export-pdf.ts`. |

The artifact format is supporting; the **artifact-contract validator** (which feeds back into the resolver as a blocking validator) is core and is listed under §1.3.

### 1.9 Terminal-row recovery — CORE for terminal-state exhaustivity

| What it does | Key files / functions |
|---|---|
| **Stuck-session recovery sweep.** Initial run 60s after process bind; thereafter hourly. Detects sessions in non-terminal state for more than five minutes with no recent activity and writes them out as `failed` *through the same chokepoint* using `buildFailureEnvelopeOutcome`. | `server/index.ts:390` (function `stuckSessionRecoverySweep`); scheduled at `server/index.ts:776`. |
| **Finalization-stall watchdog (Task #834).** Initial run after 60s; thereafter every two minutes. Targets the narrower window of sessions stuck in the `finalizing` state with no synthesized output, writes them out as `failed` with `finalization_stall_no_synth`. | `server/index.ts:489–620`. |
| **Startup integrity scan sweep.** Aggregates per-session integrity findings into a single operator-dashboard summary. | `server/index.ts:647`; scheduled at `server/index.ts:782`. |

Together these three sweeps are what allow the four-state taxonomy to be **exhaustive in practice** — no row is left in indeterminate "still finalizing" limbo. Crucially, all three sweeps write through `persistTerminalOutcome` → `storage.persistTerminalTruthAtomic`, preserving the single-writer property even under recovery.

### 1.10 Adjacent gating / authority modules — SUPPORTING

The chokepoint discipline is reinforced by a number of small modules that callers go through but that themselves do not write state:

- `server/lib/runtime/finalization-gate.ts` (`applyFinalizationGate`) — pre-write atomicity gate consulted by the recovery sweeps.
- `server/lib/runtime/hardlock-manager.ts` — phase-level hardlock state machine.
- `server/lib/runtime/terminal-authority.ts` — authority declaration that surfaces the chokepoint contract to other callers.
- `server/lib/runtime/finalization-rescue.ts` — runtime rescue path that ultimately funnels through the chokepoint.
- `server/lib/runtime/session-state-transitions.ts` — declares the legal session state graph the chokepoint enforces.
- `server/lib/runtime/four-layer-contract.ts` — names the layered enforcement contract the writer participates in.
- `server/lib/runtime/baseline-quarantine-bypass.ts` — quarantine-mode override that still funnels through the chokepoint.

These modules **do not bypass the writer**; they are policies and helpers around it. They are listed here so that no downstream reader assumes additional state-writing call sites exist.

---

## 2. Dependency Graph

### 2.1 Strict runtime dependencies (top to bottom: producer → consumer)

```
HTTP intake (server/routes.ts public session create)
     │
     ▼
Tone classifier ─► Goal validation ─► Pre-run hardening (SLFL)
     │                                          │
     ▼                                          ▼
Execution Governor ──► IDM Gate ──► Phase Controller (advanceSessionInner)
                                          │
                                          ▼
                                Phase Executors (per phase)
                                          │
                              ┌───────────┼───────────────────────┐
                              ▼           ▼                       ▼
                       Hash-chain    Cross-phase            Semantic verifier
                       step integrity   referee R1–R6       + ECPE + Spine
                                          │                  + Corruption
                                          ▼
                                Final Answer Synthesizer
                                          │
                                          ▼
                                4-Stage Constraint Validator
                                          │
                                          ▼
                                Artifact Contract Validator
                                          │
                                          ▼
              ┌───────────────────────────┴────────────────────────┐
              │                                                    │
              ▼                                                    ▼
    resolveTerminalOutcome (pure)                  Decision Certificate Generator
    [ladder of 10 rungs → buildOutcome]            (Cat-B; binds session identity,
              │                                     input hash, constraint tournament,
              │ TerminalOutcome envelope             validated fields, synthesis, validators,
              ▼                                     timestamp chain via SHA-256)
    persistTerminalOutcome
              │
              │ ONE atomic transaction
              ▼
    storage.persistTerminalTruthAtomic   ◄─── single writer
              │                                  (CI-enforced by check-terminal-writer-uniqueness.ts)
              ▼
    sessions row: publication_state + reason code + public answer + lock
              │
   ┌──────────┼─────────────┬──────────────────────┐
   ▼          ▼             ▼                      ▼
/view      /status     /artifact.txt        /artifact.pdf
projector  projector   sanitize+text        sanitize+PDF
   │
   ▼
PublicationStateBanner + ToneAdapter + ArtifactView/PublicResponseCard
(read-only, sanitize each visible string at render)
```

In parallel: three background workers (stuck-session sweep, finalization watchdog, startup integrity scan) write recovery rows *through the same chokepoint* using `buildFailureEnvelopeOutcome` so the four-state taxonomy stays exhaustive.

### 2.2 What must exist for the system to function

The **gate spine** — five components that together produce the user-visible guarantee:

1. The 4-state union and the closed reason-code enum (`shared/terminal-outcome.ts`).
2. The pure deterministic resolver (`resolve-terminal-outcome.ts`).
3. The single-writer chokepoint (`persist-terminal-outcome.ts`) and the atomic write-once-with-lock storage method (`storage.ts:2811`).
4. The single coercion site shared by `/view` and `/status` (`mapColumnToCanonicalPublicationState`).
5. The shared sanitizer at all three boundaries (`sanitizePublicOutput`).

The **exhaustivity loop** — three components that keep the taxonomy honest under failure:

6. The stuck-session sweep, finalization watchdog, and startup integrity scan (all writing through the chokepoint).

Removing any one of the eight breaks a user-visible guarantee.

### 2.3 What can be removed without breaking guarantees

- **The Execution Governor** can be removed (or replaced with a flat tier). The gate would still run; the run would just pay the budget cost.
- **The IDM Gate** can be removed. The gate would still run on the standard route.
- **The hash chain** can be removed. The gate would still produce 4-state outcomes; auditors lose phase-level tamper-evidence but not the publication decision.
- **The decision certificate generator** can be removed. The gate would still produce 4-state outcomes; downstream consumers lose the SHA-256 binding but not the trust verdict.
- **The route family registry** can be removed. The gate would still run on a flat route.
- **The cross-phase contradiction referee, semantic verifier, ECPE, corruption detector, and spine integrity gate** can each individually be removed. Each reduces the input quality the resolver sees but does not break the resolver.
- **The artifact contract validator** is borderline: removing it stops the resolver from receiving `forceAdvisory` / `forceWithhold` signals from the artifact build, which would let structurally malformed documents reach `certified`. So it is core in the *integration* sense even though it is replaceable as a *module*.
- **The tone classifier and ToneAdapter** can be removed without affecting state correctness; only presentational tone polish is lost.
- **Any single sanitizer boundary** (out of three) can be removed; a leak in one upstream code path would then be able to surface through that specific boundary, but the other two would still catch markers entering through their channels.
- **The legacy projector fallback** can be removed once no pre-envelope rows remain in the database.

---

## 3. Invariant Analysis (most important)

The system's user-visible guarantee is a *conjunction* of structural invariants. Each invariant is enforced at a specific code site; the consequences of removing each are stated explicitly.

### 3.1 Single-state invariant

Every completed run lands in exactly one of `certified`, `advisory`, `withheld`, `failed`. No fifth state, no null state, no overlapping states.

- **Enforced at:** the `PublicationState` union type in `shared/terminal-outcome.ts`; every branch of `resolveTerminalOutcome` funnels through `buildOutcome` (`resolve-terminal-outcome.ts`); the resolver-failure escape hatch `buildFailureEnvelopeOutcome` (lines 533–547) guarantees a `failed` outcome even if the resolver itself throws.
- **If removed:** the projector and UI lose their stable contract; advisory and withheld either collapse into one state or fragment into many; the same banner cannot be rendered on every branch.

### 3.2 Single-writer invariant

`storage.persistTerminalTruthAtomic` has exactly one production caller: `persistTerminalOutcome`.

- **Enforced at:** `persist-terminal-outcome.ts:201` (the call); `scripts/check-terminal-writer-uniqueness.ts:104` (regex CI check that the storage method's call count is exactly one in production code paths); the comment at `persist-terminal-outcome.ts:17` declares the architectural contract.
- **If removed:** any caller could write `publication_state` directly; a late-arriving validator could quietly upgrade an `advisory` row to `certified`; the gate becomes advisory-by-convention rather than enforced-in-code.

### 3.3 Write-discipline invariant (preconditions, atomicity, single writer)

Each call to `storage.persistTerminalTruthAtomic` is gated by four asserts (V2 publication-state whitelist; reason-code/state compatibility; canonical (status, finalStatus, outputStatus) tuple; AI-envelope-mirror parity with the column written in the same transaction). Combined with the single-writer invariant (§3.2) and the route-level finalization gate, this constitutes the system's write discipline. The `terminalStateLocked: true` field is written into the AI-envelope mirror as a *signal* to downstream readers but is not enforced as an independent reject-on-relock check inside the storage method.

- **Enforced at:** the four asserts inside `server/storage.ts:2811` (whitelist line 2829, reason-code at 2840, canonical-combination at 2894, mirror-drift at 2915); see also §3.21–3.24 below for the individual guards.
- **If removed:** any malformed or out-of-bucket payload could be persisted; the per-row write becomes a non-atomic, non-validated mutation; the projector can encounter rows whose state, reason code, sessions.status, and AI-envelope mirror disagree.

### 3.4 Atomic-multi-field invariant

`publication_state`, `publication_reason_code`, the public final answer, the advisory/withhold reason text, and the validator metadata are written together in one database transaction — never piecemeal.

- **Enforced at:** the single transaction inside `persistTerminalTruthAtomic`.
- **If removed:** a crash mid-write could leave a row whose state is `certified` but whose reason code is missing, or a row whose advisory_reason is set but whose state is still `running`. The projector's V2 path would be unable to distinguish "envelope present" from "envelope partial".

### 3.5 Conservative coercion invariant

`mapColumnToCanonicalPublicationState` returns one of the four V2 states for known values, maps the legacy aliases `provisional` and `review_required` to `advisory`, and returns the `"unknown"` sentinel for everything else. The sentinel is then surfaced through `PublicViewPayload.publicationState: TerminalOutcomePublicationState | "unknown"` and is consumed downstream as a non-certified, non-deliverable state — i.e., the type system prevents any UI surface from rendering an `"unknown"` row as a certified verdict because the certified branch only matches `publicationState === "certified"`.

- **Enforced at:** `mapColumnToCanonicalPublicationState` (`shared/terminal-outcome.ts:395–403`); the union return type widens with the sentinel; downstream renderers (`client/src/lib/publication-state.ts`) discriminate on the four V2 values and treat any other value as not-certified; regression tests in `tests/unit/public-answer-corruption-guard.test.ts:455–525`.
- **If removed:** a database value the projector does not recognize could be coerced into a certified verdict; with the sentinel the worst case is rendering as an unknown / non-deliverable state, never as certified.

### 3.6 Bimodal-projection invariant

The projector dispatches on a single discriminator: presence of a decoded `terminalOutcome` envelope. Without an envelope, it returns a legacy-projected payload (state column + minimal fields). With an envelope, it returns a V2 payload populated from the envelope, with two specific cross-checks: (a) if the envelope's `publicationState` disagrees with the column, the column wins (master-spec source-of-truth); (b) every visible string from the envelope is re-sanitized at the boundary as defense-in-depth. Within a single returned payload all body, banner, and causes fields are sourced from one branch — there is no row whose body comes from one source and whose state comes from the other.

- **Enforced at:** the dispatcher in `view-projector.ts` (single `if (!envelope) return projectFromLegacy(input);` switch); column-wins reconciliation a few lines below; `legacy-fallback.ts`; tested by `tests/unit/public-answer-corruption-guard.test.ts:501` ("/view legacy-projection branch === mapColumnToCanonicalPublicationState(column)").
- **If removed:** a row whose envelope is partial could end up with a V2 publication state derived from the envelope while body text is read from a different source — two truths on one row.

### 3.7 Cross-surface state-agreement invariant

`/view` and `/status` agree on the four-state badge for any given row, because they both call `mapColumnToCanonicalPublicationState` as their single coercion site.

- **Enforced at:** `server/routes.ts:49` (import), `server/routes.ts:15728–15738` (with the explicit comment *"The single source of truth is `mapColumnToCanonicalPublicationState`"*), and the same call inside `view-projector.ts`.
- **If removed:** a polling client could see a different badge during streaming than the result page renders after completion. This is the specific guarantee added by Task #1080 and the one that distinguishes the system from a one-surface design.

### 3.8 Ladder-precedence invariant

The resolver evaluates a fixed precedence ladder over heterogeneous failure signals; an earlier rung's match short-circuits all later rungs. The actual order in code (`resolve-terminal-outcome.ts`):

1. **Runtime error → `failed`** (lines ~250–270).
2. **Hard safety block → `withheld`** (`safety_refusal`, lines ~272–295).
3. **Structural source-answer classification** runs (line ~297) and produces one of `substantive_answer` / `clarification_request` / `safety_refusal` / `runtime_error` / `empty_or_invalid`.
4. **Empty / invalid draft → `withheld`** (`WITHHELD_EMPTY_OR_INVALID`, lines ~306–323).
5. **Clarification request → `advisory` or `withheld`** (lines 325–371; severity = `withheld` if input materially ambiguous AND no draft body, else `advisory`). NEVER `certified`.
6. **Substantive draft but no body survived sanitization → `withheld`** (defensive, lines ~378–399).
7. **Blocking validators → `withheld` if any withhold-severity, else `advisory`** (lines ~400–445).
8. **Trust-degraded → `advisory`** (`ADVISORY_TRUST_DEGRADED`, lines ~447–466).
8b. **Unresolved cross-phase contradiction → `withheld`** (`WITHHELD_CROSS_PHASE_CONTRADICTION`, lines 468–492; sits AHEAD of partial-grounding and certified per master-spec §4 — never demoted).
9. **Partial grounding → `advisory`** (`ADVISORY_PARTIAL_GROUNDING`, lines ~494–516).
10. **All conditions satisfied → `certified`** (default branch).

- **Enforced at:** the straight-line code of `resolveTerminalOutcome`; regression coverage in `tests/unit/terminal-outcome.test.ts`.
- **If removed:** the order in which signals are evaluated becomes ambiguous; e.g., a hard safety refusal could be down-classified as `advisory` because a soft validator passed; or a clarification request could route to `certified` because validators all happened to pass on a draft built from an ambiguous prompt.

### 3.9 Validation-result-derivation invariant

The `validationResult` field on a `TerminalOutcome` envelope is always derived from `publicationState`. They cannot disagree.

- **Enforced at:** `buildOutcome` (single constructor); regression test in `tests/unit/terminal-outcome.test.ts` describe block "validationResult is always derived from publicationState".
- **If removed:** an envelope could carry `publicationState: 'certified'` and `validationResult: 'failed'`, and the projector would have to choose.

### 3.10 Vague-prompt structural-foreclosure invariant

Prompts matching `VAGUE_DECISION_PROMPTS` (e.g., "Should we do it?") cannot reach `certified` regardless of how confident the draft is.

- **Enforced at:** `shared/classify-source-answer.ts:69–75` (`VAGUE_DECISION_PROMPTS`), lines 134–142 (`matchesVagueDecisionPrompt`); regression test "'Should we do it?' is never certified" in `tests/unit/terminal-outcome.test.ts:245`.
- **If removed:** the user could ask a structurally vague decision question, the model could oblige, and the system would certify the answer.

### 3.11 Marker-invisibility invariant (defense in depth)

Internal scaffolding markers `<!-- BLOCK_NAME -->` and `<!-- /BLOCK_NAME -->` cannot reach the user via render or export. The same pure function (`sanitizePublicOutput`) runs at three boundaries.

- **Enforced at:** `shared/sanitize-public-output.ts` (single function); call sites (`shared/classify-source-answer.ts:192–194`, `client/src/components/PublicResponseCard.tsx`, `client/src/components/artifact/ArtifactView.tsx`, `server/lib/artifact-quality/sanitize-artifact.ts`, also wired through `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts`, `view-projector.ts`, and `persist-terminal-outcome.ts`).
- **If removed:** a leak in any upstream phase that emits markers would surface to the user. The defense-in-depth design tolerates a leak in one boundary because the other two would still catch it.

### 3.12 Marker-only-empty invariant

A string containing only markers classifies as `empty_or_invalid` and never as a substantive answer, because the classifier strips markers *before* measuring length.

- **Enforced at:** `shared/classify-source-answer.ts:192–194`.
- **If removed:** a draft consisting entirely of internal scaffolding markers could be classified `substantive_answer` and routed toward certification before render-time sanitization stripped it to whitespace.

### 3.13 Artifact-contract integration invariant

A document that fails its own contract cannot certify. The artifact validator's `forceAdvisory` and `forceWithhold` flags are recognized by the resolver as blocking-validator signals.

- **Enforced at:** `shared/artifact-contract.ts` `validateArtifact` (lines 205–381) emits the two coercion flags; resolver consumes them via the blocking-validator branches in `resolve-terminal-outcome.ts`.
- **If removed:** a structurally malformed document (missing section, banned vocabulary, no direct-command verb) could pass the gate.

### 3.14 Closed-reason-code invariant

Every branch of the resolver writes a code drawn from `TERMINAL_OUTCOME_REASON_CODES`. The client's `ADVISORY_REASON_LINES` maps each known code to a fixed three-field content block; unknown codes fall back to a `GENERIC_ADVISORY` blurb.

- **Enforced at:** `shared/terminal-outcome.ts` (the enum); `client/src/lib/publication-state.ts:182–189` (`GENERIC_ADVISORY` fallback) and 209–217 (advisory-only render).
- **If removed:** the resolver could write an open-vocabulary string; the UI explanation pipeline becomes non-deterministic.

### 3.15 Advisory-only-expander invariant

The three-field "Why this is advisory" panel is rendered only when `publicationState === 'advisory'`. Withheld and failed surfaces show badge + caption only.

- **Enforced at:** `client/src/lib/publication-state.ts:209–217`.
- **If removed:** withheld or failed runs would render a "what would certify it" line that does not apply, confusing users.

### 3.16 Terminal-state exhaustivity invariant

No row stays in a non-terminal state beyond a configured threshold. Recovery sweeps write `failed` rows through the same chokepoint.

- **Enforced at:** `server/index.ts:390` (stuck-session sweep), `server/index.ts:489` (finalization watchdog), `server/index.ts:647` (startup integrity scan); each sweep calls `buildFailureEnvelopeOutcome` and routes through `persistTerminalOutcome`.
- **If removed:** crashes leave rows in `running`/`finalizing` indefinitely; the projector encounters a fifth, ambiguous "limbo" state; the four-state UI contract breaks.

### 3.17 Resolver-failure-fallback invariant

If the resolver itself throws, `buildFailureEnvelopeOutcome` produces a guaranteed-failed outcome so the row never lands null.

- **Enforced at:** `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts:533–547`.
- **If removed:** a bug in the resolver could leave a session row with no terminal state and no recovery path until the next sweep.

### 3.18 Hash-chain integrity invariant (Cat-B priority)

Each phase hash binds the previous-phase hash, the phase identifier, hashes of structured input and output, the protocol/execution version, the provider identifier, and a timestamp; canonical serialization recursively sorts object keys at all nesting levels.

- **Enforced at:** the hash chain module; per parent specification §5 and `claims-trimmed.md` Claim 14.
- **If removed:** retrospective integrity verification of the per-phase trail is lost; downstream consumers cannot confirm a stored proof chain matches step metadata.

### 3.19 Decision-certificate idempotency invariant (Cat-B priority)

If a certificate already exists for a session, the generator returns the prior record without recomputation. Pre-condition failures return a categorical skip code from a predefined set.

- **Enforced at:** the decision certificate generator; per `claims-trimmed.md` Claim 19.
- **If removed:** repeated generation calls produce duplicate or drifting certificates; the audit trail loses its tamper-evidence.

### 3.20 Route-family immutability invariant (Cat-B priority)

The route-family assignment for a session is immutable for the session's lifetime; only phases belonging to the assigned family's allowed categories may execute.

- **Enforced at:** the route family registry; per `claims-trimmed.md` Claim 20.
- **If removed:** a dynamic route adaptation mid-session could escape the contamination-severity envelope the family was assigned to honor.

### 3.21 V2 publication-state whitelist invariant (transactional precondition)

The atomic-write storage method rejects any incoming `publicationState` that is not one of the four V2 values before opening its database transaction.

- **Enforced at:** `server/storage.ts:2829` (`isTerminalOutcomePublicationState(payload.publicationState)` check; throws on miss with context `[storage:persistTerminalTruthAtomic(...)]`).
- **If removed:** an open-vocabulary state could be persisted directly, defeating §3.1 (single-state) and §3.5 (conservative coercion).

### 3.22 Reason-code/state compatibility invariant (transactional precondition)

The atomic-write storage method rejects any incoming `publicationReasonCode` whose bucket does not match the incoming `publicationState`. For example, a `WITHHELD_*` code under `publicationState === "advisory"` is rejected before the transaction opens.

- **Enforced at:** `server/storage.ts:2840` (`assertTerminalOutcomeReasonCodeForWrite(payload.publicationState, payload.publicationReasonCode)`); imported from `shared/terminal-outcome.ts`.
- **If removed:** the closed reason-code enum (§3.14) and the user-facing 3-line explanation pipeline lose their structural binding; the projector can encounter a row whose state and reason describe different worlds.

### 3.23 Canonical-combination tuple invariant (in-transaction)

Inside the same transaction, the storage method asserts that the `(targetStatus, finalStatus, outputStatus)` triple is a canonical legal tuple per the canonical session state-machine table; an illegal tuple rolls the transaction back.

- **Enforced at:** `server/storage.ts:2894` (`assertCanonicalCombination(ctx, payload.targetStatus, payload.finalStatus, payload.outputStatus)`); helper defined at `server/storage.ts:147`.
- **If removed:** illegal combinations of `sessions.status` × `finalStatus` × `outputStatus` could persist; downstream consumers of `sessions.status` (recovery sweeps, finalization gate, listing endpoints) would observe states that are not modeled.

### 3.24 Mirror-drift guard invariant (in-transaction)

Inside the same transaction, the storage method reads the row back AFTER the publication-state column write and rejects the AI-envelope mirror payload if its `publicationState` field disagrees with the column. Disagreement throws and rolls the transaction back.

- **Enforced at:** `server/storage.ts:2905–2924` (Step 5 of the transaction); separate detection in `server/storage.ts:5007–5072` (`updateSessionAdaptiveIntelligence` mirror-drift detection with audit-log + alert dispatch via `dispatchMirrorDriftAlert`).
- **If removed:** the AI-envelope mirror (the structured copy of the publication decision used by adaptive-intelligence consumers) and the canonical column could diverge inside the same row; the projector's V2 path would have to choose silently.

---

## 4. Enforcement vs Generation Separation

### 4.1 Generation layer (replaceable)

These components produce candidate text and per-phase findings. Any of them can be substituted with a different implementation — different model, different vendor, different prompt strategy — without altering what the system promises the user.

- The underlying LLM (`javascript_openai_ai_integrations==2.0.0` is the installed integration, but the multi-provider abstraction supports failover).
- The multi-provider abstraction layer itself.
- Per-phase prompts and response parsers.
- The synthesis prompt and the synthesis parser (`final-answer-synthesizer.ts`).
- Tone-classifier heuristics (`tone-classifier.ts`).
- The Self-Learning Failure Library (`failure-hardening-engine.ts`).
- The semantic verifier's LLM judge.
- ECPE's source-credibility prompts.
- Phase-15B (and any specialized B-series) executors.

### 4.2 Enforcement layer

These components do not produce text; they produce *commitments*. They are split into two strata so that any subsequent claim can clearly distinguish what is the irreducible spine from what is supporting structural context.

#### 4.2a Gate spine (the irreducible enforcement layer)

These eight components together produce the user-visible structural guarantee. Removing any one breaks a user-visible invariant.

- The four-state `PublicationState` union and the closed `TERMINAL_OUTCOME_REASON_CODES` enum (`shared/terminal-outcome.ts`).
- The pure deterministic resolver and its precedence ladder, plus the `buildOutcome` and `buildFailureEnvelopeOutcome` constructors (`resolve-terminal-outcome.ts`).
- The structural source-answer classifier (`classify-source-answer.ts`).
- The single-writer chokepoint (`persist-terminal-outcome.ts`) protected by the four pre/in-transaction guards (V2 whitelist, reason-code/state compatibility, canonical-combination, mirror-drift) inside `storage.persistTerminalTruthAtomic` (`server/storage.ts:2811`); CI-enforced uniqueness via `scripts/check-terminal-writer-uniqueness.ts`.
- The single coercion site `mapColumnToCanonicalPublicationState` shared by `/view` and `/status`.
- The bimodal projector with conservative legacy fallback (`view-projector.ts` + `legacy-fallback.ts`).
- The shared sanitizer at three independent boundaries (`sanitizePublicOutput`).
- The three recovery sweeps writing through the same chokepoint via `buildFailureEnvelopeOutcome` (`server/index.ts:390/489/647`).

#### 4.2b Supporting enforcement (rule content + Cat-B subject matter)

These components enforce structural rules whose *content* is policy-defined and whose *integration* with the gate is what matters. They are essential to correctness but each is independently substitutable with another rule of the same kind without changing the gate's structural promise.

- The cross-phase contradiction referee's *specific* R1–R6 rules (`cross-phase-contradiction-referee.ts`); the gate consumes their verdicts via the blocking-validator branches but does not depend on the specific rule contents.
- The semantic verifier's specific judge prompts (`semantic-verifier.ts`).
- The four-stage constraint-synthesis validator's specific stages (`constraint-synthesis-validator.ts`); the gate consumes its `forceAdvisory` / `forceWithhold` flags via the artifact-contract integration.
- The artifact contract's *specific* banned-vocabulary tables, per-section caps, and direct-command-verb enum (`shared/artifact-contract.ts`); the gate depends on the validator returning coercion flags, not on the specific banned words.
- The hash-chain step integrity module (Cat-B parent-spec subject; preserved on its own filing date and not part of the gate's structural commitment).
- The decision certificate generator's idempotency logic (Cat-B; same).
- The route family registry's immutability and contamination-severity policy (Cat-B; same).

### 4.3 What is unique versus standard art

- **Standard:** any LLM-based pipeline; any sanitizer that strips HTML comments; any database transaction; any background sweep; any precedence rule engine.
- **Distinctive in combination (the gate spine):** a *pure deterministic* resolver whose precedence ladder explicitly orders heterogeneous failure modes (runtime, safety, structural, validator, trust, grounding) into one totally-ordered relation; a *single* writer protected by four transactional asserts (V2 whitelist, reason-code/state, canonical-combination, mirror-drift) and enforced architecturally by a CI greppable proof; a *closed* reason-code enum binding resolver, persistence, projection, and UI explanation in one chain; a *single* coercion site shared by streaming and final surfaces; a *defense-in-depth* sanitizer mounted at three independent boundaries with the same pure function; recovery sweeps that route through the same chokepoint to keep the four-state taxonomy exhaustive in practice.

The §4.2a gate spine is where the system's structural identity lives. The §4.2b supporting layer is essential to quality but each rule is substitutable. The generation layer (§4.1) is interchangeable.

---

## 5. Candidate Invention Cores

Five framings, each derived from actual code rather than from intent. Each is evaluated on what it captures, what it excludes, what is structurally defensible about it, and where it is too narrow or too broad.

### 5.1 Framing A — Deterministic AI-Output Trust Gate with Single-Writer Atomic Publication-State Persistence

**Captures.** The resolver, the writer chokepoint, the four-state union, the atomic transaction, the row-level lock, the conservative coercion, the closed reason-code enum.

**Excludes.** The reasoning pipeline upstream (governor, IDM, phases, synthesis, validators), the hash chain, the decision certificate, the route family registry, sanitization, the artifact contract, recovery sweeps.

**Strengths.**
- Names a discrete, defensible mechanism that is observably present in code (`resolve-terminal-outcome.ts` + `persist-terminal-outcome.ts` + `storage.ts:2811`).
- Cleanly separates from prior art: no published system known here combines a pure deterministic 10-rung resolver with a single-writer atomic chokepoint with row-level lock with a closed reason-code enum.
- Maps directly onto a method/system/CRM claim trio.

**Weaknesses.**
- Too narrow. Leaves the cross-surface consistency, sanitization, and artifact-contract enforcement out of the framing — but those are themselves part of why the gate is enforceable end to end.
- Risks an examiner reading it as "the resolver is just a switch statement plus a database write."

### 5.2 Framing B — Multi-Surface Consistency Enforcement System for AI-Generated Decision Output

**Captures.** The bimodal projector, the single coercion site shared by `/view` and `/status`, the render-time sanitization, the export-time sanitization, the artifact contract.

**Excludes.** The resolver internals (treats the resolver as a black box producing some publication state), the reasoning pipeline, the hash chain, the certificate, the route registry, the recovery sweeps.

**Strengths.**
- Novel angle. There is little prior art on cross-surface state-agreement in AI products.
- Maps directly onto observable code (`mapColumnToCanonicalPublicationState`, the bimodal projector, the three sanitizer boundaries).

**Weaknesses.**
- Risks reading as presentational / abstract under §101 — "ensuring two pages show the same value" can sound non-technical even when the enforcement is technical.
- Excludes the strongest mechanisms (the resolver and the chokepoint).

### 5.3 Framing C — Structured Decision-State Publication System

**Captures.** The full publication spine: resolver → writer chokepoint → bimodal projector → reason-code → 3-line user explanation → 6-section artifact → 3-boundary sanitization → recovery sweeps. The mid-pipeline framing.

**Excludes.** The reasoning-stage components that produce the inputs (governor, IDM, hash chain, certificate, route registry).

**Strengths.**
- Cohesive end-to-end story. Matches the actual code spine.
- Each component is independently citable.
- The framing reads as a *system* (multiple subsystems with a clear interface) rather than as a single algorithm or single UI feature.
- Captures all 17 invariants in §3.1–3.17.

**Weaknesses.**
- Still narrower than the parent utility specification's framing (which covers the upstream pipeline too).
- Orphans the Cat-B subject matter (governor, IDM, hash chain, certificate, route registry) that has utility-filing-date priority and that the prior corpus has already invested in claiming.

### 5.4 Framing D — End-to-End AI Governance Pipeline with Tier-Based Execution, Phase Validation, Cryptographic Provenance, and Deterministic Publication

**Captures.** Everything: governor + IDM + locked phase chain + multi-provider abstraction + hash chain + cross-phase referee + semantic verifier + ECPE + corruption + spine + 4-stage constraint validator + synthesis + artifact contract + resolver + writer + projector + sanitization + certificate + route registry + recovery sweeps.

**Excludes.** Tone polish UI niceties; the LLM itself (model-agnostic).

**Strengths.**
- Matches the parent utility specification's scope.
- Preserves prior-corpus investment (Cat-A from May 2025 provisional + Cat-B from utility filing date).
- Broadest defensible framing.

**Weaknesses.**
- Each individual layer (governor, IDM, hash chain) is independently attackable on §103 obviousness. The strength is the combination, but breadth makes it harder to defend any single combination.
- §112(a) support burden is highest — the specification must enable each named subsystem.
- Risks "kitchen sink" framing where examiners separate out the easily-rejected pieces.

### 5.5 Framing E — Output Containment + Terminal-State Enforcement Layer Composable Over Any LLM Reasoning Pipeline

**Captures.** Resolver + writer chokepoint + bimodal projector + three-boundary sanitization + artifact contract + recovery sweeps. The reasoning pipeline is treated as an *interchangeable producer* — the framing explicitly says the upstream layer can be substituted.

**Relationship to Framing C.** Framing E and Framing C cover the **same code mechanisms** — both name the gate spine in §4.2a. The substantive difference is positional: C presents the spine as a *system* with named subsystems and is well suited for §112 enablement; E presents the same spine as an *enforcement layer composable over* an interchangeable producer and is well suited for §103 differentiation against single-LLM published systems. They are not competing inventions; they are alternative presentations of the same invention. A filing strategy can adopt one as the system claim's preamble framing without losing the other.

**Excludes.** All Cat-A subject matter (locked phase chain, phase families, identity tiers, legal risk tiers, Section 0, validator-hardlock-retry pattern); all Cat-B reasoning subject matter (governor, IDM, hash chain, certificate, route registry).

**Strengths.**
- Crisp model-agnostic preamble.
- Emphasizes what is observably distinguishing: the enforcement layer, not the generation layer.
- Maps onto the disclosure's "trust gate" framing in `patent_publication_state/INVENTION_DISCLOSURE.md`.

**Weaknesses.**
- Deliberately abstracts away the prior provisional's subject matter. Filing under this framing alone would mean *not claiming* the May 2025 priority on Cat-A.
- The prior corpus has already invested in those Cat-A claims and would be left orphaned; the practical effect is a narrower portfolio than the parent utility filing already provides.
- Because it overlaps in mechanism with C, presenting both as separate inventions in the same filing risks confusing the examiner; pick one preamble.

---

## 6. Boundary Test

For each framing, the question: *"If this part is removed, does the invention still exist?"* The answer marks whether each component is structurally essential to that framing.

### 6.1 Framing A — Trust Gate

| Component | Removed → invention still exists? | Notes |
|---|---|---|
| Pure deterministic resolver (`resolve-terminal-outcome.ts`) | NO | Without the ladder, the writer just persists arbitrary state. |
| Single-writer chokepoint | NO | Multiple writers means the gate is not enforceable in code. |
| Atomic write-once-with-lock storage method | NO | Without atomicity + lock, races can re-publish state. |
| Four-state union | NO | The whole point of the gate is to commit to one of four. |
| Closed reason-code enum | YES (degraded) | A loss; gate still produces a state, but explanations become non-deterministic. |
| Conservative coercion site | YES (degraded) | Unknown DB values could surface as `certified`. |

### 6.2 Framing B — Multi-Surface Consistency

| Component | Removed → invention still exists? |
|---|---|
| Single coercion site (`mapColumnToCanonicalPublicationState`) | NO — `/view` and `/status` would diverge. |
| Bimodal projector with non-blending dispatch | NO — V2 and legacy fields could mix. |
| Sanitizer at all three boundaries | YES (degraded) — defense in depth weakens; single leaks become possible. |
| Artifact contract validator | YES (degraded) — render still consistent across surfaces but content can be malformed. |

### 6.3 Framing C — Structured Decision-State Publication

| Component | Removed → invention still exists? |
|---|---|
| Resolver + writer + projector spine | NO. |
| Closed reason-code enum + 3-line user explanation | YES (degraded) — gate still works, explanations become generic. |
| Six-section artifact contract | YES (degraded) — gate still works, document structure becomes unconstrained. |
| Three-boundary sanitization | YES (degraded) — markers may leak via uncovered surfaces. |
| Recovery sweeps | YES (degraded) — but the four-state taxonomy stops being exhaustive in practice; rows can lurk in non-terminal limbo. |

### 6.4 Framing D — End-to-End Governance

| Component | Removed → invention still exists? |
|---|---|
| Resolver + writer + projector spine | NO. |
| Execution Governor | YES — runs on flat tier. |
| IDM Gate | YES — runs on standard route. |
| Hash chain | YES — loses per-phase tamper-evidence. |
| Decision certificate | YES — loses session-binding SHA-256 binding. |
| Route family registry | YES — runs on flat route. |
| Each individual phase / validator | YES individually, NO collectively. |

### 6.5 Framing E — Composable Enforcement Layer

| Component | Removed → invention still exists? |
|---|---|
| Resolver + writer + projector + 3-boundary sanitizer + artifact contract + recovery sweeps | NO — these collectively *are* the framing. |
| Any specific upstream producer (the LLM, the phase pipeline, the governor) | YES — explicitly modeled as interchangeable. |

### 6.6 Synthesis

Across all five framings, the components that *no framing can survive without* are:

1. The pure deterministic resolver.
2. The single-writer atomic chokepoint.
3. The four-state union.
4. The single coercion site (in any framing that mentions multiple user surfaces).

Everything else is variable across framings. This identifies the **irreducible core** independently of which framing is chosen.

---

## 7. Prior Provisional Alignment

### 7.1 What still exists in code from the May 12, 2025 provisional (Category A)

| Provisional concept | Current code site | Status |
|---|---|---|
| Multi-phase recursive processing | `phase-controller.ts` (`advanceSessionInner`) | Present, refined. |
| Phase-family classification (decision / symbolic / literal / media / packaging) | Phase taxonomy inside the runtime | Present. |
| Locked phase chain (no phase executes before its required priors complete) | `phase-controller.ts` dependency check | Present. |
| Validator / hardlock / retry / audit pattern | Refined into `cross-phase-contradiction-referee.ts` (R1–R6) + `constraint-synthesis-validator.ts` (4-stage) + `hardlock-manager.ts` | Present and substantially refined. |
| Identity-tier and legal-risk-tier classification | Cross-phase referee R1 (tier-assertion mismatch) operates over these tiers; tier classification logic itself is in the runtime | Present (cited in referee). |
| Symbolic / tonal context propagation | `tone-classifier.ts` + `<ToneAdapter>` (`client/src/components/shared/tone-adapter.tsx`) | Present, narrower (currently emits `analytic` and `supportive`; `reflective` branch unreachable per `client/src/lib/publication-state.ts:255–258`). |
| Section 0 / structural-deviation enforcement | Implemented as a combination of `goal-validation-engine.ts` (Phase 0) and corruption / banned-vocabulary checks in the validator stack | Present, distributed across modules. |
| Iterative resonance refinement | The closest current correlate is the cross-phase referee designating violations as "repairable" with a single re-attempt before escalating to blocking | Present in spirit, structurally different in mechanism. |

### 7.2 What still exists from the parent utility specification (Category B; April 2026 filing date)

| Parent-spec concept | Current code site | Status |
|---|---|---|
| Execution Governor (5-dim weighted classifier, tier budgets) | `execution-governor.ts` | Present. |
| IDM Gate (4 structural criteria, route compression, behavioral exemptions) | Runtime IDM evaluator | Present. |
| ADES containment (artifact taxonomy + diagnostic patterns) | Subsumed and *strengthened* by `shared/artifact-contract.ts` + `shared/sanitize-public-output.ts` + the 3-boundary sanitizer | Present, refined. |
| Hash-chain step integrity | Hash chain module inside the runtime | Present (per parent spec §5). |
| Decision certificate generation | Decision certificate generator | Present. |
| Route family registry | Route family module | Present. |
| Multi-provider abstraction | Provider abstraction module | Present. |
| Deterministic cognition pipeline (9-step hypothesis-driven) | `final-answer-synthesizer.ts` + `constraint-synthesis-validator.ts` | Present. |
| Behavioral resonance tracking (cross-session) | Per parent §5.10 lines 1287–1311; not directly observed in this analysis pass | Status not verified in this pass. |

### 7.3 What is materially new since the parent utility specification (CIP-class matter)

These mechanisms are present in code today but were not the subject of explicit claims in the parent utility set. They are the candidates for new continuation matter:

1. **The four-state publication taxonomy** as a typed enum (`certified` / `advisory` / `withheld` / `failed`) — the parent's ADES taxonomy was deliverable / non-deliverable; the four-state taxonomy is observably finer and load-bearing for the UI contract.
2. **The pure deterministic resolver with a fixed 10-rung precedence ladder** (`resolve-terminal-outcome.ts`) — the parent describes blocking validators but does not name a single deterministic resolver structure.
3. **The single-writer atomic chokepoint protected by four transactional asserts** (V2 publication-state whitelist, reason-code/state compatibility, canonical (status, finalStatus, outputStatus) tuple, AI-envelope mirror-drift) (`persist-terminal-outcome.ts` → `storage.persistTerminalTruthAtomic`) — the parent describes ADES blocking decisions but not the chokepoint discipline plus the four-assert write-validation pattern.
4. **The single coercion site shared by `/view` and `/status`** (`mapColumnToCanonicalPublicationState`) and the bimodal projector — the parent does not address multi-surface state agreement.
5. **The closed reason-code enum and the 3-line user-facing explanation pipeline** — the parent does not specify a closed reason vocabulary nor the explanation contract.
6. **Three-boundary sanitization with a single shared pure function** — the parent describes ADES diagnostic-pattern scanning but does not specify the three-boundary discipline.
7. **The six-section artifact contract with `forceAdvisory` / `forceWithhold` feedback into the resolver** — the parent describes artifact classes but not the per-section caps, banned-vocabulary tables, direct-command-verb rule, or the integration back into the resolver.
8. **The three recovery sweeps writing `failed` rows through the same chokepoint** — the parent does not discuss terminal-state exhaustivity or recovery-sweep policy.
9. **The CI-enforced single-writer guard** (`scripts/check-terminal-writer-uniqueness.ts`) — the parent does not address the architectural-discipline-as-code aspect.

### 7.4 What should NOT be claimed anymore

These were either in the original provisional or in earlier drafts but the code does not currently support them, or they would weaken the framing:

- **The "emotional cognition architecture" framing of the original provisional** as a framing for the *current* system. The current system is observably a *governance + enforcement* system. The May 2025 framing is preserved on its priority date for what it claimed; it should not be re-asserted as the framing of any new claim.
- **The codified TC1–TC8 tone-code vocabulary** from continuation refinement R1.b. Per `patent/continuation/draft_claims_additions.md` (Production Verification Note for Claims 28–30), there is no production correlate at the continuation drafting date.
- **The TC4 affective-marker density threshold** from R1.b (no production correlate).
- **The `reflective` tone branch** in current claims about tone adaptation. The branch is intentionally unreachable until `route_family` or `archetype_prediction` is added to the public `/view` payload (see `client/src/lib/publication-state.ts:255–258`). Tone *adaptation* can be claimed; the *full three-mode taxonomy* should not be.
- **Anything that implies the system "knows" whether an answer is true.** The system knows whether its own protocol completed cleanly, and shows that. Any framing that overclaims epistemic correctness invites both prior-art rejection and warranty risk.

### 7.5 What is stronger now

- **Output containment.** The parent's ADES diagnostic-pattern scanner is now backed by a single shared sanitizer at three independent boundaries plus a typed artifact contract. The combination is more enforceable than the parent's single-boundary scan.
- **Trust enforcement.** Implicit in the parent's blocking-validator language is now explicit in a pure deterministic resolver with a fixed precedence ladder.
- **Terminal-state exhaustivity.** Implicit in the parent's "decision certificate" idempotency is now explicit in the recovery sweeps.
- **Cross-surface honesty.** Not addressed in the parent at all; addressed in the current code by the single coercion site shared by `/view` and `/status`.

---

## 8. Recommended Invention Definition

### 8.1 One-sentence version

> An enforcement system that, after any AI reasoning pipeline produces a candidate answer, classifies that answer through a pure deterministic precedence-ordered resolver into exactly one of four publication states, persists the state and a closed-vocabulary reason code through a single-writer atomic database transaction whose entry is gated by four asserts (publication-state whitelist, reason-code/state compatibility, canonical session-status tuple, and AI-envelope mirror-drift), projects the persisted state and reason code consistently across every user-facing surface through a single shared coercion site, and strips internal scaffolding markers from every user-visible string at three independent boundaries, with background sweeps writing `failed` rows through the same chokepoint to keep the four-state taxonomy exhaustive in practice.

### 8.2 One-paragraph version

> The invention is a layer that sits between any AI reasoning pipeline and the user, whose job is to make a discrete, structurally enforceable commitment about whether each run's output may be released as a verified verdict (`certified`), must be released only as advisory guidance (`advisory`), must be withheld from the user (`withheld`), or must be marked as a failed run (`failed`). The commitment is produced by a pure, deterministic resolver that walks a fixed precedence ladder over heterogeneous failure signals — runtime errors, hard safety blocks, structural classification of the prompt itself, blocking and soft validators, trust-degradation, unresolved cross-phase contradictions, partial grounding — and returns the first match. The committed outcome is written through a single named function that is the only authorized caller of an atomic-write storage method; the storage method first asserts the incoming state is in the closed publication-state whitelist and that the incoming reason code matches that state's bucket, then opens a database transaction that writes the state, the reason code, the public final answer, the advisory or withhold reason text, the canonical session status, and an AI-envelope mirror together, asserting inside the transaction that the resulting `(status, finalStatus, outputStatus)` tuple is canonical and that the mirror's state field matches the column just written. Single-writer uniqueness is enforced both architecturally and by a CI script that fails the build if a second caller appears. The committed state and reason code then drive every downstream user-facing surface — the result page, the streaming status endpoint, the structured six-section artifact, and both the plain-text and PDF exports — through a single shared coercion site (so the same row never shows different states on different surfaces) and a single shared sanitizer that runs at the structural classifier, the on-screen render, and the export pipeline (so internal scaffolding markers cannot leak via any of the three). Three background recovery sweeps detect rows that have remained non-terminal beyond a configured threshold and write them out as `failed` through the same chokepoint, so the four-state taxonomy is exhaustive in practice and no row is left in indefinite limbo. The reasoning pipeline that produces candidate outputs (LLM calls, phase orchestration, hash-chain provenance, decision certificate generation, route-family routing, governor and IDM gating) is treated as an interchangeable producer; the invention is the enforcement layer that turns producer output into a structurally honest publication.

### 8.3 What the definition deliberately *does not* claim

- It does not claim the LLM, the phase pipeline, or any specific reasoning algorithm.
- It does not claim a specific UI design, a specific badge color, or a specific caption.
- It does not claim correctness of the answer — only structural honesty of how the answer is published.
- It does not claim the hash chain or the decision certificate (those remain on the parent utility filing date and in the parent claim set).
- It does not claim the governor or IDM gate (same).
- It does not promote any partially-realized feature (the unreachable `reflective` tone branch; the codified TC1–TC8 vocabulary) to invention level.

---

## 9. Claim Anchors

Ten observable, code-cited mechanisms that are the strongest candidates for becoming claim elements. These are *anchors*, not claims; no claim language is drafted here. Each anchor includes file/function evidence and a structural reason it is hard to replicate.

### Anchor 1 — Single-writer atomic chokepoint with four-assert transactional pre/in-write validation

- **Evidence.** `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts:201` (the sole production call); `server/storage.ts:365` (interface) and `server/storage.ts:2811` (implementation); pre-transaction asserts at `server/storage.ts:2829` (V2 publication-state whitelist) and `2840` (`assertTerminalOutcomeReasonCodeForWrite` reason-code/state compatibility); in-transaction asserts at `2894` (`assertCanonicalCombination` canonical session-status tuple) and `2905–2924` (Step 5 mirror-drift guard); `scripts/check-terminal-writer-uniqueness.ts:104` (CI guard regex enforcing the single-caller property).
- **Why hard to replicate.** Requires architectural commitment across the codebase plus four orthogonal write-validation rules executed in a specific order around one transaction. Any code path that bypasses the chokepoint defeats the gate; any of the four asserts removed admits a class of malformed publication. The CI script makes the single-caller property a build-time obligation, not a code-review preference. A competitor that implements three of the four asserts still admits the fourth class of malformed write.

### Anchor 2 — Pure deterministic resolver with a fixed 10-rung precedence ladder

- **Evidence.** `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts` (547 lines; ladder lines 1–527; resolver-failure escape hatch `buildFailureEnvelopeOutcome` lines 533–547).
- **Why hard to replicate.** A naive implementation might score signals into one composite verdict. A precedence ladder is structurally different: it is a totally-ordered relation over heterogeneous failure modes (runtime, safety, structural, validator-blocking, validator-soft, trust, grounding) such that an earlier rung's match short-circuits later ones. Reproducing the same user-visible behavior requires modeling all ten rungs in the same order with the same short-circuit semantics.

### Anchor 3 — Four-state publication taxonomy as a typed union, with conservative `"unknown"`-sentinel coercion

- **Evidence.** `shared/terminal-outcome.ts` (the four-state union); `mapColumnToCanonicalPublicationState` at lines 395–403 (known → 4 V2 states; legacy aliases `provisional` and `review_required` → `advisory`; everything else → `"unknown"` sentinel); the projector return type widens to `TerminalOutcomePublicationState | "unknown"` so downstream renderers must explicitly handle the sentinel; regression tests in `tests/unit/public-answer-corruption-guard.test.ts:455–525`.
- **Why hard to replicate.** A three-state taxonomy collapses two distinct operator-side conditions (held back vs crashed) into one; a five-state taxonomy reintroduces the limbo states the recovery sweeps eliminate. Four states are observably the smallest fixed point that supports both the user-facing question ("what should I trust") and the operator-facing question ("did this run terminate"). The `"unknown"`-sentinel coercion is the structural fail-safe: a competitor whose unknown-value handling defaults to one of the four states (rather than to a typed sentinel that downstream renderers must explicitly handle) loses the type-system protection against a forgotten downstream branch coercing the unknown value into a certified verdict.

### Anchor 4 — Single coercion site shared by streaming and final surfaces

- **Evidence.** `mapColumnToCanonicalPublicationState` (`shared/terminal-outcome.ts:395`); `server/routes.ts:49` (import); `server/routes.ts:15728–15738` (with the explicit comment *"The single source of truth is `mapColumnToCanonicalPublicationState`"*); `server/lib/runtime/terminal-outcome/view-projector.ts` (same call).
- **Why hard to replicate.** Cross-surface agreement is enforced because both `/view` and `/status` go through the same function. A competitor implementing two surfaces with two coercion paths cannot guarantee the badge agrees on every row. A new surface that adds its own coercion breaks the invariant; preventing that requires architectural discipline.

### Anchor 5 — Triple-boundary sanitization with a single shared pure function

- **Evidence.** `shared/sanitize-public-output.ts` (single function `sanitizePublicOutput` and repair function `validateAndRepairPublicAnswer`); call sites: `shared/classify-source-answer.ts:192–194` (classifier boundary), `client/src/components/PublicResponseCard.tsx` and `client/src/components/artifact/ArtifactView.tsx` (render boundary), `server/lib/artifact-quality/sanitize-artifact.ts` → `server/lib/artifact-quality/export-text.ts:14–24` and `server/lib/artifact-quality/export-pdf.ts:13–19` (export boundary).
- **Why hard to replicate.** Defense-in-depth is the property: a leak in any one boundary is caught by the other two. A competitor who sanitizes only at render leaves the export pipeline exposed; sanitizing only at the classifier leaves render and export exposed. The combination requires three coordinated invocations of the same pure function.

### Anchor 6 — Closed reason-code enum binding resolver, persistence, projection, and UI explanation

- **Evidence.** `TERMINAL_OUTCOME_REASON_CODES` (`shared/terminal-outcome.ts`); `ADVISORY_REASON_LINES` (`client/src/lib/publication-state.ts`); `GENERIC_ADVISORY` fallback at lines 182–189; advisory-only render at lines 209–217.
- **Why hard to replicate.** The enum is closed end-to-end: every resolver branch must write a code from the enum, the persistence layer stores it, the projector returns it, and the client maps it through a fixed table. A competitor with an open-vocabulary reason string has a non-deterministic explanation pipeline; one with a closed enum on only one side of the wire has a brittle integration.

### Anchor 7 — Six-section ArtifactDocument with contract validator that feeds back into the resolver

- **Evidence.** `shared/artifact-contract.ts` (399 lines; `validateArtifact` lines 205–381; banned-vocabulary tables; direct-command-verb rule at lines 147–149; per-rule policy at lines 364–373; `forceAdvisory` and `forceWithhold` flags at lines 364–373).
- **Why hard to replicate.** The validator is recognized by the resolver as a blocking validator, so a structurally malformed artifact cannot certify. A competitor with a separate "lint the artifact, then publish" pipeline has a different system: theirs can publish a malformed document with a passing publication state. Here, the artifact and the state cannot disagree.

### Anchor 8 — Bimodal projector with single-discriminator dispatch and column-wins disagreement reconciliation

- **Evidence.** `server/lib/runtime/terminal-outcome/view-projector.ts` (single dispatcher: `if (!envelope) return projectFromLegacy(input);`); the V2 branch a few lines below explicitly reconciles column-vs-envelope disagreement on `publicationState` by preferring the column (master-spec source-of-truth); `server/lib/runtime/terminal-outcome/legacy-fallback.ts` (legacy path is column-only); `tests/unit/public-answer-corruption-guard.test.ts:501` (regression: legacy projection equals coercion of column).
- **Why hard to replicate.** Two properties matter together: (a) the dispatcher is single-discriminator (envelope present or not), so there is no third "partial envelope" path that can produce a body-from-A / state-from-B row; (b) when the envelope and the column disagree on publication state, the column wins, which makes the resolver's atomic write the system-wide source of truth no matter which downstream consumer is reading. A competitor whose projector merges fields from both sources, or whose disagreement reconciliation prefers the envelope, has a different determinism guarantee.

### Anchor 9 — Terminal-state exhaustivity via recovery sweeps writing through the same chokepoint

- **Evidence.** `server/index.ts:390` (`stuckSessionRecoverySweep`); `server/index.ts:489` (finalization watchdog, Task #834); `server/index.ts:647` (`startupIntegrityScanSweep`); each sweep calls `buildFailureEnvelopeOutcome` then `persistTerminalOutcome`.
- **Why hard to replicate.** A competitor with recovery logic that writes a separate "stuck" or "abandoned" state breaks the four-state contract. Routing recovery rows through the same atomic chokepoint with the same `buildFailureEnvelopeOutcome` constructor is the architectural decision that keeps the taxonomy exhaustive in practice.

### Anchor 10 — Vague-prompt structural foreclosure: prompt patterns that cannot certify regardless of draft

- **Evidence.** `shared/classify-source-answer.ts:69–75` (`VAGUE_DECISION_PROMPTS`); lines 134–142 (`matchesVagueDecisionPrompt`); regression test `tests/unit/terminal-outcome.test.ts:245` ("'Should we do it?' is never certified").
- **Why hard to replicate.** Most pipelines treat the trust signal as living entirely in the model output. This anchor recognizes that the *structural shape* of the prompt also carries a trust signal: a question of the form "should we do X?" with no specifying detail is not certifiable regardless of how confident the draft is. A competitor whose certification logic depends only on draft confidence and validator pass cannot reproduce this without inspecting the prompt structurally.

---

## End of analysis

This document is the controlling framing. Any subsequent patent draft should be structured against §8 (recommended definition) and §9 (claim anchors), bounded by §3 (invariants the claims must protect) and §7.4 (what should not be claimed), and respect the §1.10 / §4 separation between enforcement (claimed) and generation (treated as interchangeable producer).

---

## Revision history

- **Initial draft.** All nine sections produced from a code-citation pass over `server/lib/runtime/terminal-outcome/`, `server/storage.ts`, `shared/terminal-outcome.ts`, `shared/classify-source-answer.ts`, `shared/sanitize-public-output.ts`, `shared/artifact-contract.ts`, `client/src/lib/publication-state.ts`, `scripts/check-terminal-writer-uniqueness.ts`, and `server/index.ts`.
- **Architect correction pass.** Four HIGH-severity factual mismatches surfaced by code review and corrected in place against the current code:
  - §1.5 / §3.3 / Anchor 1 / §8.1 / §8.2 — replaced unsupported "row-level lock" / "locks the row" language with the actually-enforced four-assert write-discipline (V2 publication-state whitelist, reason-code/state compatibility, canonical (status, finalStatus, outputStatus) tuple, AI-envelope mirror-drift) inside `storage.persistTerminalTruthAtomic`.
  - §1.4 / §3.5 / Anchor 3 — replaced "unknown → advisory" coercion claim with the actual `"unknown"` sentinel returned by `mapColumnToCanonicalPublicationState` and the typed `TerminalOutcomePublicationState | "unknown"` widening that downstream consumers must handle.
  - §3.8 — replaced the previously-listed ladder ordering with the actual ten-rung order in `resolveTerminalOutcome` (runtime → hard safety → classification → empty → clarification → defensive empty → blocking validators → trust-degraded → 8b unresolved cross-phase contradiction → partial grounding → certified), with line-number citations.
  - §3.21–§3.24 — added four invariants that were missing from the initial draft (V2 publication-state whitelist, reason-code/state compatibility, canonical-combination tuple, mirror-drift guard); these are the structural commitments inside the atomic-write storage method.
  - §3.6 / Anchor 8 — qualified the "non-blending" claim with the actual single-discriminator dispatch + column-wins disagreement reconciliation in `view-projector.ts`.
  - §4.2 — restructured into §4.2a (the eight-component gate spine: irreducible enforcement) and §4.2b (supporting enforcement: rule content + Cat-B parent-spec subject matter), so claim drafting can clearly distinguish what is structurally load-bearing from what is policy-content substitutable.
  - §5.5 (Framing E) — added an explicit "Relationship to Framing C" note observing that E and C cover the same code mechanisms (the §4.2a gate spine) and are alternative preamble framings of the same invention; a filing should select one preamble.
