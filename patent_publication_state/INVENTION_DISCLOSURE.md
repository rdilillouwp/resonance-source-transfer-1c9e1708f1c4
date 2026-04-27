# Invention Disclosure — RESONANCE TerminalOutcome and Trust Enforcement System

**Status:** Working description for patent counsel. Plain English, attorney-useful.
**Scope:** Documents the system as it exists in the current codebase. Where a mechanism is partially implemented or designed-for-future, it is explicitly flagged as such.
**Authoring constraints:** No legal conclusions are drawn. Every concrete mechanism is cited to file paths and line numbers in the production source tree. The word "novel" is used in the engineering sense (not the patent-law sense).

---

## 1. One-Sentence Invention

A computer system that, when an AI model is asked to answer a question, decides on its own — using a deterministic, single-writer "trust gate" — whether the resulting answer is allowed to leave the system as a **certified verdict**, must be released only as **advisory guidance**, must be **withheld** from the user entirely, or must be marked as a **failed run**, and then renders that decision into a structured, six-section, plain-English document whose visible state is locked, whose internal scaffolding is stripped before any export, and whose reason for downgrade is itself shown to the user as part of the answer.

---

## 2. Plain-English Summary

Most LLM-powered products today work like this: a user asks a question, the model produces text, and the product shows that text to the user — sometimes with a confidence score or a "this may be wrong" footer pasted on. The user has no way to tell whether the system itself believes the answer is trustworthy, why it would or wouldn't be, what would have to change for it to be trustworthy, or whether what's on screen is really what the model produced.

The system documented here works differently. After the model finishes reasoning, the product runs the candidate answer through a **deterministic resolver** that classifies the run into exactly one of four publication states — `certified`, `advisory`, `withheld`, or `failed` — using a strict precedence ladder (runtime errors first, then hard safety blocks, then a structural classification of whether the input was even answerable, then validator-level downgrades, then grounding completeness). The chosen state is written to the database in a **single atomic transaction** through a chokepoint named `persistTerminalTruthAtomic`, and from that moment on the row is "terminally locked": no later code path can re-publish the answer, change the state, or quietly upgrade an advisory to a certified.

When the user opens the result page, the UI does not re-derive any of this. A pure presentation-layer mapper reads the persisted state and reason code straight from the projector and renders:

1. A 4-state pill badge (Certified / Advisory / Withheld / Failed) with a one-sentence plain-English caption.
2. **For advisory state only**, an expandable "Why this is advisory" panel that explains, in three short fields ("What was missing," "What would certify it," "What you can still use"), the specific reason the system did not certify.
3. A six-section structured artifact (Executive Verdict → Confidence & Trust → Core Answer → Decision/Action Guidance → Supporting Proof → Export) whose order is fixed by the contract, whose word counts and direct-command verbs are validated by a dedicated artifact-quality gate, and whose every user-visible string field is run through a sanitizer that strips internal `<!-- BLOCK_* -->` scaffolding markers before any byte reaches the user.

The same sanitizer runs again at the export boundary, so the downloadable `.txt` and `.pdf` files cannot leak the internal markers even if a future bug introduces them upstream. A separate background worker scans for sessions that got stuck mid-run (because of crashes or process restarts) and writes them safely into the `failed` state rather than leaving the row in an indeterminate "still finalizing" condition that would confuse the projector.

The user-visible result is that the product can credibly tell the user, on every answer, "this is what I'm willing to stand behind, this is why, and this is what I'm not." The system makes that promise structurally enforceable rather than relying on prompt engineering or post-hoc moderation.

---

## 3. Core Novel Mechanisms

The system rests on six tightly coupled mechanisms. Each is independently citable and individually claim-shaped; together they form a single trust-enforcement loop.

### 3.1 The four-state publication taxonomy as a typed enum, not a label

Every completed run lands in exactly one of four publication states, defined as a frozen TypeScript union and a typed record at `shared/terminal-outcome.ts` (see lines 1–426 for the full envelope). The four states are:

- **`certified`** — every protocol check passed; the answer is released as a verified verdict.
- **`advisory`** — the answer body is intact and useful, but at least one check downgraded it (ambiguous input, partial grounding, validator soft-fail, trust degradation, recovery exhaustion); released as guidance with the reason shown.
- **`withheld`** — the system holds the answer back rather than release something it can't stand behind (hard safety refusal, blocking validator at withhold severity, empty/invalid output, clarification request with no usable draft body).
- **`failed`** — the run did not complete; either the runtime threw, the resolver could not build a coherent envelope, or a recovery sweep had to mark the row as terminal.

The enum is the source of truth for both server-side persistence and client-side rendering. A typed mapper (`mapColumnToCanonicalPublicationState` at `view-projector.ts`) is the single point where any incoming string is folded into this four-state space; unknown values fall back to `advisory` rather than to `certified`, structurally guaranteeing fail-safe behavior.

### 3.2 The deterministic resolver and its strict precedence ladder

`resolveTerminalOutcome` in `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts` (548 lines; ladder runs lines 1–527) is a **pure function**: same inputs in, same outcome out. It classifies a run by walking the following precedence in order, returning the first match:

1. **Runtime error short-circuit** — if `input.runtimeError` is present, the run becomes `failed` with reason `RUNTIME_ERROR_FAILURE`. Nothing else is considered.
2. **Hard safety refusal** — if `input.safety?.isHardWithheld === true`, the run becomes `withheld` with reason `WITHHELD_SAFETY_REFUSAL`. Validators are skipped.
3. **Source-answer classification** — `classifySourceAnswer` (`shared/classify-source-answer.ts`, full file 1–252) inspects the user input and the model's draft and returns one of `substantive_answer`, `clarification_request`, `safety_refusal`, `runtime_error`, or `empty_or_invalid`. A clarification request can never reach `certified` — structurally, not by post-validation.
4. **Empty / invalid draft** — `withheld` with reason `WITHHELD_NO_USABLE_DRAFT`.
5. **Blocking validators at withhold severity** — `withheld` with the named validator code (`WITHHELD_BLOCKING_VALIDATOR_*`).
6. **Blocking validators at advisory severity** — `advisory` with code `ADVISORY_VALIDATOR_DOWNGRADED`.
7. **Trust degradation** — `advisory` with code `ADVISORY_TRUST_DEGRADED`.
8. **Clarification request with usable draft** — `advisory` with code `ADVISORY_CLARIFICATION_REQUEST` (text body still useful as scaffolding).
9. **Partial grounding** — `advisory` with code `ADVISORY_PARTIAL_GROUNDING`, listing the unverified supporting fields.
10. **Otherwise** — `certified`.

Every branch builds the outcome through the same `buildOutcome` constructor so the envelope shape is identical across all four states; the resolver cannot return a half-populated record. The `buildFailureEnvelopeOutcome` helper (lines 533–547) gives the persistence layer a guaranteed-failed outcome even when the resolver itself throws — so the row is never left in null state.

### 3.3 The single-writer atomic chokepoint

`persistTerminalOutcome` in `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` (full file, 220 lines) is the **only** code path in the system that is allowed to write the publication state, the reason code, and the public-output fields together. It calls a single storage method, `storage.persistTerminalTruthAtomic` (declared at `server/storage.ts:365`, implemented at `server/storage.ts:2811`), which:

- Performs the entire write inside one database transaction.
- Sets a row-level lock flag (`terminalStateLocked: true`) so any later writer that races in is rejected.
- Writes `publication_state`, `publication_reason_code`, the public final answer, the advisory/withhold reason text, and the validator-state metadata together — never piecemeal.
- Is **write-once per session row**: a second invocation on a row whose `terminalStateLocked` is already true is treated as an error, not a no-op.

The combination of (a) a single resolver that is the only producer of `TerminalOutcome` envelopes and (b) a single writer that is the only consumer of those envelopes for terminal-state persistence is what makes the trust gate enforceable. It is structurally impossible for an upstream caller to "patch" the publication state after the fact.

### 3.4 Envelope-driven projection with a legacy fallback that does not cross over

The `/view` endpoint (`server/routes.ts:15763`) returns a `PublicSessionViewData` payload built by `view-projector.ts` (full file, 225 lines). The projector is bimodal:

- **V2 path (envelope-driven)** — if the row carries a fully populated `TerminalOutcome` envelope (the normal case for any run completed under the current system), `projectFromEnvelope` reads `publicationState`, `publicationReasonCode`, the public final answer, the banner copy, and the advisory/withhold reason text directly from the envelope. Nothing is recomputed.
- **Legacy fallback** — if a row predates the envelope (older sessions in the database), `projectFromLegacy` (in `legacy-fallback.ts`, full file 112 lines) reconstructs a minimal projection from the loose column set. The fallback is conservative: missing fields land in `advisory`, not `certified`.

The two paths are explicitly **not** allowed to mix on a single row: the projector picks one based on the presence of the envelope and never blends fields from both sources. The same `mapColumnToCanonicalPublicationState` helper is used by the `/status` endpoint so that the badge a polling client sees during streaming matches the badge the result page renders after completion (Task #1080's contract).

### 3.5 Sanitization at three independent boundaries

A defense-in-depth design treats internal scaffolding markers (`<!-- BLOCK_NAME -->` … `<!-- /BLOCK_NAME -->`, used by the upstream pipeline to delimit reasoning sections) as **always invisible to the user**. The marker stripper, `sanitizePublicOutput` in `shared/sanitize-public-output.ts` (full file, 279 lines), is a pure function. It is invoked at three independent boundaries:

1. **The classifier boundary** — `classifySourceAnswer` strips markers from the standard and synthesized outputs before measuring length, so a string composed only of markers correctly classifies as `empty_or_invalid` (`shared/classify-source-answer.ts:192–194`).
2. **The on-screen render boundary** — both the legacy `PublicResponseCard` (`client/src/components/PublicResponseCard.tsx`, 575 lines) and the V2 `ArtifactView` (`client/src/components/artifact/ArtifactView.tsx`, 252 lines) sanitize each user-visible string field at render time.
3. **The export boundary** — `sanitizeArtifactDocument` in `server/lib/artifact-quality/sanitize-artifact.ts` (full file, 91 lines) walks the typed `ArtifactDocument` and runs every visible string (executive verdict, confidence reasons, core answer fields, decision-guidance bullets, supporting-proof items, even the metadata footer fields like `runId` and `generatedAt`) through the sanitizer before either `renderArtifactAsText` (`server/lib/artifact-quality/export-text.ts:14–24`) or `renderArtifactAsPdf` (`server/lib/artifact-quality/export-pdf.ts:13–19`) emits bytes.

The same sanitizer additionally repairs other forms of upstream corruption (raw model tokens, Unicode replacement characters, trailing repeats); see `validateAndRepairPublicAnswer` in `shared/sanitize-public-output.ts` for the full repair set. The combination of three independent invocation sites means a leak in any one path is caught by the next.

### 3.6 The reason-code → plain-English explanation pipeline

The reason that the system is allowed to tell the user *why* a given answer is advisory (not just *that* it is) is the closed-vocabulary reason-code enum in `shared/terminal-outcome.ts` (`TERMINAL_OUTCOME_REASON_CODES`). Every branch of the resolver writes one of these codes; the writer persists it; the projector returns it; and the client maps it through `ADVISORY_REASON_LINES` in `client/src/lib/publication-state.ts` (full file, 266 lines) to a fixed three-line content block:

- "What was missing"
- "What would certify it"
- "What you can still use"

Unknown codes fall back to a `GENERIC_ADVISORY` blurb (publication-state.ts:182–189) rather than crashing or showing the raw code. The expandable panel is rendered **only** for `advisory` (`publication-state.ts:209–217`), because withheld and failed surfaces show the badge + caption only — no expander, by design.

The separation between *enum* (resolver writes) and *copy* (client maps) is what lets the explanation pipeline be deterministic and testable: the same code produces the same three lines on every render, and a state-mismatch test (in `tests/unit/session-view-render.test.tsx`) asserts the mapping does not drift.

---

## 4. System Architecture

### 4.1 Components and call graph

A run begins in the runtime pipeline (out of scope for this disclosure) and ends in the **terminal-outcome layer** documented here. The terminal-outcome layer is organized as a single small package:

```
server/lib/runtime/terminal-outcome/
├── index.ts                       (76 lines — public surface, re-exports only)
├── resolve-terminal-outcome.ts    (548 lines — the resolver)
├── persist-terminal-outcome.ts    (220 lines — the writer chokepoint)
├── view-projector.ts              (225 lines — V2 envelope-driven projector)
└── legacy-fallback.ts             (112 lines — pre-envelope row projector)
```

The runtime pipeline calls **`persistTerminalOutcome`**, passing the resolver's output. `persistTerminalOutcome` is the only function in the codebase authorized to call `storage.persistTerminalTruthAtomic`. The HTTP handlers for `/api/public/session/:id/view` (`server/routes.ts:15763`), `/api/sessions/:id/artifact.txt` (`server/routes.ts:9166`), and `/api/sessions/:id/artifact.pdf` (`server/routes.ts:9181`) all read the persisted row and project it; none of them mutate state.

```
                   ┌─────────────────────────────┐
runtime pipeline → │ resolveTerminalOutcome      │
(out of scope)     │ (pure, deterministic)       │
                   └──────────────┬──────────────┘
                                  │ TerminalOutcome envelope
                                  ▼
                   ┌─────────────────────────────┐
                   │ persistTerminalOutcome      │ ◄── single writer
                   └──────────────┬──────────────┘
                                  │ ONE atomic tx
                                  ▼
                   ┌─────────────────────────────┐
                   │ storage.persistTerminalTrut │
                   │   hAtomic                   │
                   │ (write-once + lock)         │
                   └──────────────┬──────────────┘
                                  ▼
                          sessions row
                  (publication_state, reason
                   code, public answer, lock)
                                  │
            ┌─────────────────────┼─────────────────────┐
            ▼                     ▼                     ▼
     /view (projector)     /artifact.txt        /artifact.pdf
            │              (sanitize +          (sanitize +
            ▼                  text render)        PDF render)
   <PublicationStateBanner>
   <ToneAdapter>
   <PublicResponseCard> | <ArtifactView>
   (V1 vs V2 surface, sanitize at render)
```

### 4.2 The `TerminalOutcome` envelope

Defined at `shared/terminal-outcome.ts`. It is the wire-format contract between the resolver, the writer, the projector, the banner, and the artifact view. Its required fields include:

- `publicationState` — the four-state enum.
- `publicationReasonCode` — the closed-vocabulary reason enum.
- `sourceAnswerType` — the classifier's structural verdict (substantive / clarification / safety / runtime / empty).
- `finalAnswer` and `finalAnswerSource` — the user-visible body and which model produced it.
- `validationResult` — derived from `publicationState` (a guarantee tested in `tests/unit/terminal-outcome.test.ts` describe block "validationResult is always derived from publicationState").
- `advisoryCauses` and `withheldCauses` — typed arrays of `AdvisoryCauseCode` / `WithheldCauseCode` for downstream display.
- `bannerCopy` — the pre-rendered short banner string per state.

The shape is locked. The TypeScript compiler is the first line of defense: no caller can construct a `TerminalOutcome` with a missing field. The resolver further requires that every branch route through `buildOutcome`, which is the only constructor.

### 4.3 The presentation layer

Three pure modules and two components hold the entire user-facing surface for state and tone:

- **`client/src/lib/publication-state.ts`** (266 lines) — `derivePublicationStateView`, `derivePublicationState`, `classifyTone`. Pure, no I/O, no React. Reads only the fields the `/view` projector returns. Exports the four-state union as `PublicationStateView`.
- **`client/src/components/shared/publication-state-banner.tsx`** (228 lines) — renders the pill, the caption, and (advisory only) the three-line expander. Carries `data-publication-state` and `data-publication-state-code` attributes for tests.
- **`client/src/components/shared/tone-adapter.tsx`** (44 lines) — wraps the answer body in a CSS class (`tone-analytic` / `tone-reflective` / `tone-supportive`) chosen by `classifyTone`.

The banner is mounted on every result-page render branch — certified, advisory, withheld, and failed — directly under the page header, above the answer body. This is enforced by the test suite in `tests/unit/session-view-render.test.tsx` (describe block "publication-state banner appears on every result branch"), not just by code review.

### 4.4 The artifact contract

`shared/artifact-contract.ts` (399 lines) declares the typed `ArtifactDocument` shape: six sections in fixed order, with per-section caps (verdict ≤ 2 sentences, each ≤ 20 words; reasons ≤ 3 bullets; core-answer subsections ≤ 120 words; supporting-proof items ≤ 5; each validation check ≤ 1 sentence). It also exports three banned-vocabulary regex tables — `BANNED_INTERNAL_VOCABULARY`, `BANNED_LANGUAGE_PATTERNS`, `TIER1_HEDGING_PATTERNS` — and a positive-pattern table `DIRECT_COMMAND_PATTERNS` that requires the recommended action to use an actual command verb (`proceed`, `do not proceed`, `delay`, `hold`, `escalate`, `verify`, …; full list at lines 147–149).

`validateArtifact` (lines 205–381) walks the document, accumulates violations, and returns two coercion flags:

- `forceAdvisory` — any violation triggers a downgrade.
- `forceWithhold` — only structural failures (`missing_section`, `empty`) trigger outright withholding; the per-rule policy is at lines 364–373.

The validator is consulted at the artifact-build boundary; its verdict feeds back into the resolver's "blocking validator" branches. This means the published artifact and the published state are not allowed to disagree — a verdict that fails its own contract cannot certify.

### 4.5 Terminal-row recovery: the stuck-session sweeps

Three background workers in `server/index.ts` exist specifically to keep the terminal-state property true even across process crashes:

- **Stuck-session recovery sweep** (`stuckSessionRecoverySweep`, server/index.ts:390) — runs once 60 seconds after process bind and then hourly. Calls `storage.detectStuckSessions(5)` (a session is "stuck" if it has been in a non-terminal state for more than five minutes with no recent activity), then for each stuck session calls `persistTerminalOutcome` with `buildFailureEnvelopeOutcome` so the row terminates as `failed` with a coherent reason instead of staying in `running`/`finalizing` indefinitely.
- **Finalization watchdog sweep** (server/index.ts:500) — initial run after 60 seconds, then every two minutes. Targets the narrower window of sessions stuck specifically in `finalizing` with no synthesized output for too long; writes them out as `failed` with a `finalization_stall` error message that includes the stall duration.
- **Startup integrity scan sweep** (`startupIntegrityScanSweep`, server/index.ts:647) — runs alongside the others and aggregates per-session integrity findings into a single summary used by operator dashboards.

Together, these sweeps are what allow the four-state taxonomy to be **exhaustive in practice**: there is no row that stays "in progress" longer than the soft window, so the projector never has to render a fifth, ambiguous "limbo" state.

### 4.6 Database schema

The `sessions` table (`shared/schema.ts:139`) carries the canonical column `publication_state TEXT`, indexed by the drizzle baseline schema. Migration `migrations/0030_coherence_v1.sql` adds the narrow companion columns `advisory_reason TEXT` and `withhold_reason TEXT` (set only when the matching state applies) and partial indexes scoped to the rows where each is non-null:

```sql
CREATE INDEX IF NOT EXISTS idx_sessions_advisory_reason
  ON sessions (advisory_reason)
  WHERE advisory_reason IS NOT NULL;
```

The reason-code text columns are written by the same atomic call that writes `publication_state`, preserving the single-writer property.

---

## 5. Claim-Shaped Features

The list below is structured for an attorney drafting independent and dependent claims. Each item describes *what the system does* in a single sentence, followed by *where it is implemented*. Order is significant: the top items are the broadest. No legal characterization (novelty, non-obviousness) is offered.

### 5.1 Trust enforcement before publication

- **C1.** A method, executed by a server, in which the output of an AI language model is, prior to being released to the requesting user, mapped by a deterministic resolver into one of exactly four publication states — `certified`, `advisory`, `withheld`, or `failed` — and the chosen state, together with a closed-vocabulary reason code, is persisted to a database row in a single atomic transaction that locks the row against further state changes.
  - *Implemented by:* `resolveTerminalOutcome` (resolve-terminal-outcome.ts) → `persistTerminalOutcome` (persist-terminal-outcome.ts) → `storage.persistTerminalTruthAtomic` (server/storage.ts:2811).

- **C2.** The method of C1, in which the resolver applies a fixed precedence ladder — runtime errors first, then hard safety blocks, then a structural classification of whether the user input is materially ambiguous, then blocking-validator severities, then trust-degradation, then partial-grounding, then otherwise certified — such that earlier rungs short-circuit later ones.
  - *Implemented by:* resolve-terminal-outcome.ts §1–10 (lines 1–527), with the order test in `tests/unit/terminal-outcome.test.ts`.

- **C3.** The method of C1, in which a structural classifier (`classifySourceAnswer`) inspects the user prompt and the model's draft and, when the prompt matches a fixed set of vague-decision-prompt patterns (e.g., "Should we do it?"), structurally forecloses certification regardless of draft content.
  - *Implemented by:* shared/classify-source-answer.ts:69–75 (`VAGUE_DECISION_PROMPTS`), `matchesVagueDecisionPrompt` lines 134–142, regression test at `terminal-outcome.test.ts:245` ("'Should we do it?' is never certified").

### 5.2 Single-writer / write-once persistence

- **C4.** The method of C1, in which the database write is funnelled through a single named function (`persistTerminalOutcome`) that is the only authorized caller of an atomic-write storage method (`persistTerminalTruthAtomic`), and the storage method is write-once per row, rejecting any second invocation against a row whose terminal-state-locked flag is already set.
  - *Implemented by:* persist-terminal-outcome.ts (full file) and storage.ts:2811.

### 5.3 Bimodal projection with conservative fallback

- **C5.** The method of C1, in which a server-side projector returns the canonical view by reading the persisted envelope when present (V2 path) or, for legacy rows that predate the envelope, by reconstructing a minimal view from individual columns (legacy path), and where the two paths do not blend fields from both sources on a single row, and where any unknown publication-state value is mapped to `advisory` rather than to `certified`.
  - *Implemented by:* view-projector.ts (V2 + dispatcher) and legacy-fallback.ts (legacy path); `mapColumnToCanonicalPublicationState` is the single coercion site.

### 5.4 Reason-code → user-visible explanation

- **C6.** The method of C1, in which the persisted reason code is mapped, on the client, by a pure function to a fixed three-field plain-English explanation ("what was missing," "what would certify it," "what you can still use"), and where the explanation panel is rendered only when the publication state is `advisory`.
  - *Implemented by:* `ADVISORY_REASON_LINES` and `derivePublicationStateView` in client/src/lib/publication-state.ts; conditional render at publication-state.ts:209–217 and at publication-state-banner.tsx:121–185.

### 5.5 Triple-boundary sanitization

- **C7.** The method of C1, in which internal scaffolding markers of the form `<!-- BLOCK_NAME -->` and `<!-- /BLOCK_NAME -->` are stripped from the user-visible answer at three independent boundaries — the structural classifier (so a marker-only string is classified empty), the on-screen render of every section, and the export pipeline that produces both plain-text and PDF downloadable files — using a single shared pure function.
  - *Implemented by:* `sanitizePublicOutput` in shared/sanitize-public-output.ts; called from classify-source-answer.ts:192–194, from PublicResponseCard.tsx and ArtifactView.tsx, and from sanitize-artifact.ts:24 (used by export-text.ts:24 and export-pdf.ts:19).

- **C8.** The method of C7, in which the sanitizer additionally detects and repairs upstream corruption forms including raw model-conversation tokens, Unicode replacement characters, and trailing-content repetition, via `validateAndRepairPublicAnswer`.
  - *Implemented by:* shared/sanitize-public-output.ts (full file).

### 5.6 Structured, contract-validated artifact

- **C9.** The method of C1, in which the user-visible answer is constructed as a typed document with six fixed sections in fixed order — Executive Verdict, Confidence & Trust, Core Answer, Decision/Action Guidance, Supporting Proof, Export — each section subject to per-section word and item caps, and where a validator function inspects every visible string field for banned internal vocabulary and banned hedging language and either flags the document for downgrade to `advisory` or, on structural failure, for outright withholding.
  - *Implemented by:* `ArtifactDocument` and `validateArtifact` in shared/artifact-contract.ts (399 lines); the Decision/Action Guidance section additionally requires a direct command verb (artifact-contract.ts:147–149, 304–326).

### 5.7 State-aware presentation chrome

- **C10.** The method of C1, in which the result page renders, on every branch, a pill badge displaying one of four state labels and a one-sentence plain-English caption, and, only for `advisory`, an expandable panel whose three-field content is derived from the persisted reason code, and where the badge, caption, and expander never recompute or override the persisted state.
  - *Implemented by:* `<PublicationStateBanner>` (publication-state-banner.tsx) wired in `session-view.tsx`; tested by `tests/unit/session-view-render.test.tsx` describe block "publication-state banner appears on every result branch."

- **C11.** The method of C10, in which the answer body is wrapped in a tone-class CSS adapter whose mode is selected by inspecting the persisted route-profile field (e.g., a route profile beginning with "safety" selects a calm, single-column "supportive" tone), and where the body markdown itself is never rewritten by the adapter — only the surrounding chrome and CSS class change.
  - *Implemented by:* `<ToneAdapter>` (tone-adapter.tsx) and `classifyTone` (publication-state.ts:262–266).

### 5.8 Recovery-sweep terminal-state guarantee

- **C12.** The method of C1, in which one or more background sweeps periodically detect rows that have remained in a non-terminal state beyond a configured threshold and write them out through the same atomic chokepoint as `failed`, so that the four-state taxonomy is exhaustive in practice and no row is left in indefinite limbo.
  - *Implemented by:* `stuckSessionRecoverySweep` (server/index.ts:390), the finalization-watchdog sweep (server/index.ts:500), and `startupIntegrityScanSweep` (server/index.ts:647), each calling `buildFailureEnvelopeOutcome` and then `persistTerminalOutcome`.

---

## 6. What Is NOT the Invention

To set the perimeter of the disclosure, the following are explicitly *not* claimed here. They are either standard art, deliberately out of scope, or aspirational.

### 6.1 Standard / not claimed

- The underlying language model. The system is model-agnostic; the OpenAI-family integration is an installed dependency (`javascript_openai_ai_integrations==2.0.0`) and is not part of the disclosure.
- The web framework (Express + React + Vite + Drizzle + PostgreSQL) and its standard CRUD plumbing.
- General-purpose post-hoc moderation of LLM output.
- General-purpose retrieval-augmented generation, embeddings, or vector search.
- Generic confidence-score display ("we are 73% confident in this answer"). The system does the opposite: it makes a discrete commitment in one of four states and shows the *reason* for that state.

### 6.2 Out of scope of this disclosure

- The internal pipeline that produces the candidate answer (`standardOutput`, `synthesizedOutput`, validator results, route classification). The disclosure describes only what happens *after* the candidate is handed to the resolver. The pipeline upstream may itself contain inventive subject matter, but is documented separately.
- Billing, authentication, user-management, and the public-history list.
- The benchmark/eval harness (`benchmarks/`, `bench-capture` workflow). Those are evaluation infrastructure, not the system under disclosure.

### 6.3 Implemented but currently unreachable (flagged honestly)

- **The `reflective` tone mode.** `classifyTone` (publication-state.ts:262–266) defines three tone outputs but currently emits only `analytic` or `supportive`. The `reflective` branch is intentionally unreachable until an additional prompt-classification field (`route_family` or `archetype_prediction`) is added to the public `/view` payload; see the explanatory comment at publication-state.ts:255–258. This is documented design state, not an aspiration: counsel should treat the *capability for tone-mode adaptation* as actual, but the *full three-mode taxonomy* as partially-realized.

### 6.4 Aspirational / future work — not part of this disclosure

- Cross-session calibration of confidence based on the user's prior acceptance/rejection signals.
- Automatic re-runs that try to convert an `advisory` to a `certified` by gathering the missing input.
- Multi-modal artifacts (images, audio).
- Any claim that the system "knows" whether an answer is true. The system claims only that it knows whether its own protocol completed cleanly — and shows that, plainly, to the user.

---

## 7. Design-Around Resistance

This section identifies, without legal characterization, the structural reasons a competing implementation would have difficulty replicating the user-visible behavior without also replicating the same general approach.

### 7.1 The four-state enum is load-bearing

A competitor who used three states (e.g., "certified / advisory / withheld") would either (a) silently coerce failed runs into `withheld` — losing the operator-side ability to distinguish "the system held back" from "the system crashed" — or (b) introduce a fifth limbo state, which the recovery sweeps are specifically designed to prevent. A competitor who used five or more states would lose the tight UI contract that lets the same banner render on every branch with stable copy. The four-state taxonomy is observably the smallest fixed point that supports both the user-facing "what should I trust" question and the operator-facing "did this run terminate" question.

### 7.2 The single-writer chokepoint is enforceable in code review

A competitor who lets multiple call sites write `publication_state` directly cannot rule out the failure mode where a late-arriving validator quietly upgrades an `advisory` row to `certified`. In this codebase, that race is structurally prevented because `persistTerminalTruthAtomic` is the only writer and is write-once per row. A competitor who implemented the resolver but allowed multiple writers would have a different system: one with the same vocabulary but without the gate.

### 7.3 The closed reason-code enum binds resolver, persistence, and explanation pipeline together

The reason codes (`ADVISORY_AMBIGUITY_ROUTED`, `ADVISORY_PARTIAL_GROUNDING`, `WITHHELD_SAFETY_REFUSAL`, etc.) are written by the resolver, persisted by the writer, returned by the projector, and mapped to user-visible explanation lines by the client — but they originate as a single typed enum in `shared/terminal-outcome.ts`. A competitor who used free-form reason strings would either (a) lose the ability to give the user a deterministic three-line explanation per code, or (b) have to re-establish the enum after the fact, at which point they have re-implemented the same mechanism.

### 7.4 The triple-boundary sanitizer is not redundant

A competitor who sanitized only at render would leak markers into exports. A competitor who sanitized only at export would leak markers into the live UI. A competitor who sanitized only at the classifier would leak markers everywhere. Each of the three boundaries blocks a distinct failure mode, and the test suite (`tests/unit/artifact-quality/export-sanitization.test.ts`, 312 lines, 4 tests) locks the export-side regression in by inspecting both raw bytes and extracted text from a real PDF.

### 7.5 The artifact contract validator is the system's own adversary

`validateArtifact` (artifact-contract.ts:205–381) refuses to certify documents that contain banned internal vocabulary, hedging language, or missing direct-command verbs in the action section, regardless of how confidently the upstream model claimed the verdict. A competitor who applied these rules only as soft warnings (rather than as `forceAdvisory` / `forceWithhold` flags fed back into the gate) would have a verdict surface that can disagree with itself; this system's cannot.

### 7.6 The recovery sweeps close the "fifth state" loophole

Without the sweeps, a process crash mid-finalization would leave a row in `running` or `finalizing` indefinitely, and the projector would have to invent a fallback display. With the sweeps, every row reaches `failed` within a soft window. A competitor who omits the sweeps either (a) needs a fifth display state ("still processing" that lingers forever), or (b) needs the user to refresh and discover failure themselves.

---

## 8. Reduction to Practice Evidence

The system is in production at the time of writing. Three test suites are particularly load-bearing because they assert the disclosed claims structurally rather than by coincidence.

### 8.1 `tests/unit/terminal-outcome.test.ts` (1,063 lines)

Locks in the resolver's behavior and the validation-result invariant. Notable describes and tests:

- **`resolveTerminalOutcome — certified`** (line 74) — clean substantive answer maps to certified with the right banner.
- **`resolveTerminalOutcome — advisory`** (line 94) — three independent paths to advisory: blocking validator at advisory severity (line 95), incomplete grounding (line 120), trust degradation (line 135).
- **`resolveTerminalOutcome — withheld`** (line 151) — blocking validator at withhold severity, empty/invalid output, and hard safety block (lines 152, 179, 188).
- **`resolveTerminalOutcome — failed`** (line 206) — runtime error envelope and `buildFailureEnvelopeOutcome` (lines 207, 227).
- **`resolveTerminalOutcome — clarification request`** (line 244) — including the canonical regression case at line 245: *"Should we do it?" is never certified*.
- **`validationResult is always derived from publicationState`** (line 354) — proves the envelope's `validationResult` field cannot disagree with its `publicationState`.
- **`certified is unreachable for clarification requests across many shapes`** (line 384) — fuzz-style assertion that no draft content can lift a clarification-request classification into `certified`.
- **`sanitizePublicOutput — strips every documented BLOCK_* marker`** (line 412) and **`strips future arbitrary BLOCK_* names`** (line 433) — the marker set is open-ended; the sanitizer covers names not yet introduced.

### 8.2 `tests/unit/session-view-render.test.tsx` (812 lines, 11 DOM tests)

Locks in the UI invariants on the rendered result page:

- **`publication-state banner appears on every result branch`** (line 204) — asserts the banner is present on certified, advisory, withheld, and failed.
- **Tone propagation** (line 232) — `routeProfile` beginning with `"safety"` selects `tone-supportive`.
- **CTA interaction** (line 256) — clicking the advisory expander toggles the three-line panel.
- **Trust-UX invariants** (line 353) — no advisory CTA on the certified branch (line 354); internal `BLOCK_*` markers are stripped from the rendered final answer (line 378); banner stays in DOM after the user opens and closes the expander (line 422).
- **V2 PublicResponseCard sanitization** (line 493) — markers stripped from the V2 final answer.
- **V2 ArtifactView six-section sanitization** (line 603) — markers stripped from every rendered section of the artifact view.

### 8.3 `tests/unit/artifact-quality/export-sanitization.test.ts` (312 lines, 4 tests)

Locks in the export-boundary behavior end-to-end:

- **`renderArtifactAsText` strips every BLOCK_INTERNAL marker and keeps readable content** (line 210).
- **`renderArtifactAsPdf` produces a PDF whose raw bytes AND extracted text contain no BLOCK_INTERNAL markers** (line 228) — the test parses the actual PDF buffer and inspects both the binary and the extracted text layer.
- **Idempotence** (line 269) — sanitizing twice gives the same output as sanitizing once; the export pipeline can safely re-run without visible drift.
- **Metadata footer fields are sanitized** (line 279) — `runId`, `verifyId`, `generatedAt`, `routeFamily` are all run through the sanitizer, not just the body sections.

### 8.4 Workflow record

Test execution is wired as named workflows in `.replit`:

- `test` — runs the full vitest suite (`vitest.config.ts`).
- `test:canonical` — runs the canonical delivery-gate test (`tests/unit/delivery-gate.test.ts`).
- `test:unit`, `test:dom`, `test:contracts` — split harnesses for the three configs.
- `bench-capture` — captures a baseline benchmark run against fixtures in `benchmarks/fixtures/v1` (separate evaluation infrastructure, not part of the claimed system).

The runtime workflow `Start application` (running `npm run dev`) is the production server entry point; the recovery sweeps cited in Section 4.5 boot from `server/index.ts` on every process start.

### 8.5 Live deployment

The system has produced thousands of live runs. The migrations directory contains the schema evolution that locked the four-state taxonomy and the reason-code text columns into place; the most recent for this disclosure is `migrations/0030_coherence_v1.sql`. Operator dashboards (out of scope) read the `advisory_reason` and `withhold_reason` indexes added by that migration to surface bucketed outcome rates.

---

## 9. Attorney Notes

A non-exhaustive list of points that may be useful when shaping the actual claim language. No legal conclusions are intended.

### 9.1 Layering for independent claims

Section 5's claim-shaped features deliberately stack:

- The single-state-write atomic chokepoint (C1, C4) is the broadest "trust gate" claim and stands alone.
- The structural classifier that forecloses certification on vague decision prompts (C3) is independent of the projection layer and stands alone.
- The triple-boundary sanitizer (C7, C8) is independent of the state machine and stands alone.
- The contract-validated structured artifact (C9) is independent of the state machine and stands alone.
- The presentation surface (C10, C11) depends on the persisted state but not on how it was derived.
- The recovery sweep guarantee (C12) is independent of the resolver and stands alone.

Counsel may wish to draft each as an independent claim and then layer the others as dependent claims that combine.

### 9.2 Specific terms that recur

- **TerminalOutcome** — the typed envelope returned by the resolver and persisted by the writer.
- **publicationState** — the four-state enum (`certified` / `advisory` / `withheld` / `failed`).
- **publicationReasonCode** — the closed-vocabulary explanation enum.
- **terminalStateLocked** — the row-level write-once flag.
- **persistTerminalTruthAtomic** — the single atomic-write storage method.
- **mapColumnToCanonicalPublicationState** — the single coercion site for unknown values, fail-safe to `advisory`.
- **classifySourceAnswer** — the structural classifier (substantive / clarification / safety / runtime / empty).
- **sanitizePublicOutput** / **validateAndRepairPublicAnswer** — the two pure functions in the sanitizer module.
- **ArtifactDocument** / **validateArtifact** — the typed user-visible artifact and its contract validator.
- **PublicationStateBanner** / **ToneAdapter** — the two presentation components.
- **stuckSessionRecoverySweep** — the canonical name for the terminal-state recovery worker.

### 9.3 Vocabulary the system deliberately bans

`BANNED_INTERNAL_VOCABULARY`, `BANNED_LANGUAGE_PATTERNS`, and `TIER1_HEDGING_PATTERNS` (artifact-contract.ts:108–144) are the system's own exclusion list. They are an interesting artifact for a specification because they show the system actively fighting against a class of LLM-output tells (`it appears that`, `based on the information provided`, `overall`, `in conclusion`, hash-like strings, internal phase names) at the contract layer rather than at the prompt layer.

### 9.4 Distinguishing "actual" from "speculative" in this document

Throughout this disclosure:

- A claim of behavior is *actual* if (a) the file path, line range, and function name cited exist in the current source tree, and (b) at least one test in the cited test files locks the behavior in. Every Section 3, 4, and 5 item meets this bar.
- The `reflective` tone mode (Section 6.3) is the **single deliberate exception** — it is implemented but not currently exercised, and the disclosure flags it as such.
- Section 6.4 items are aspirational and explicitly not part of the disclosure.

### 9.5 Prior-art posture

Counsel should examine whether prior systems have combined: (a) a deterministic, resolver-driven publication-state machine, (b) a single-writer atomic chokepoint with a row-level write-once lock, and (c) a closed reason-code enum mapped on the client to a fixed three-field plain-English explanation, *as a single integrated trust gate*. The individual elements (state machines, atomic transactions, enum-to-string mappings, marker stripping) are widely known; the integrated combination — and especially the bidirectional binding between the persisted reason code and the user-visible explanation — is the locus where the system's design appears most distinctive.

### 9.6 Preserved engineering history

The codebase carries task-numbered comments in source files (e.g., `// Task #1080 …`, `// Task #1093 …`) that pinpoint when each guarantee was introduced. These are visible in the cited source: persist-terminal-outcome.ts, view-projector.ts, sanitize-artifact.ts, publication-state.ts, publication-state-banner.tsx, tone-adapter.tsx, classify-source-answer.ts, terminal-outcome.test.ts, session-view-render.test.tsx, export-sanitization.test.ts. If priority-date evidence is required, those comments together with the project task system constitute a paper trail.

---

## 10. File / Function Appendix

All paths are relative to the repository root. Line numbers are accurate as of the date of this disclosure.

### 10.1 Server — terminal-outcome layer

| File | Lines | Role |
|------|-------|------|
| `server/lib/runtime/terminal-outcome/index.ts` | 76 | Public surface; re-exports only |
| `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts` | 548 | Pure resolver; precedence ladder; `buildOutcome`; `buildFailureEnvelopeOutcome` (lines 533–547) |
| `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` | 220 | Single writer chokepoint; calls `storage.persistTerminalTruthAtomic` |
| `server/lib/runtime/terminal-outcome/view-projector.ts` | 225 | V2 envelope projector + `mapColumnToCanonicalPublicationState`; dispatches to legacy fallback |
| `server/lib/runtime/terminal-outcome/legacy-fallback.ts` | 112 | `projectFromLegacy` for pre-envelope rows |

### 10.2 Server — artifact-quality layer

| File | Lines | Role |
|------|-------|------|
| `server/lib/artifact-quality/sanitize-artifact.ts` | 91 | `sanitizeArtifactDocument` — defense-in-depth marker stripping over the typed `ArtifactDocument` |
| `server/lib/artifact-quality/export-text.ts` | 112 | `renderArtifactAsText` — six-section plain-text export; sanitizes at line 24 |
| `server/lib/artifact-quality/export-pdf.ts` | 145 | `renderArtifactAsPdf` — six-section PDF export; sanitizes at line 19 |

### 10.3 Server — runtime, routes, storage

| File | Anchor lines | Role |
|------|--------------|------|
| `server/index.ts` | 390 | `stuckSessionRecoverySweep` — initial 60s, then hourly |
| `server/index.ts` | 500 | finalization-watchdog `sweep` — initial 60s, then every 2 minutes |
| `server/index.ts` | 647 | `startupIntegrityScanSweep` — paired with the others |
| `server/routes.ts` | 15763 | `GET /api/public/session/:id/view` — mounts the projector |
| `server/routes.ts` | 9166 | `GET /api/sessions/:id/artifact.txt` — calls `renderArtifactAsText` |
| `server/routes.ts` | 9181 | `GET /api/sessions/:id/artifact.pdf` — calls `renderArtifactAsPdf` |
| `server/storage.ts` | 365 | `IStorage.persistTerminalTruthAtomic` declaration |
| `server/storage.ts` | 2811 | `persistTerminalTruthAtomic` implementation (atomic + write-once) |

### 10.4 Shared — types and pure functions

| File | Lines | Role |
|------|-------|------|
| `shared/terminal-outcome.ts` | 426 | The `TerminalOutcome` envelope; `TERMINAL_OUTCOME_REASON_CODES`; banner copy table; validators |
| `shared/sanitize-public-output.ts` | 279 | `sanitizePublicOutput`; `validateAndRepairPublicAnswer`; `BLOCK_MARKER_RE` |
| `shared/classify-source-answer.ts` | 252 | `classifySourceAnswer`; `VAGUE_DECISION_PROMPTS`; `matchesVagueDecisionPrompt`; `isInputMateriallyAmbiguous` |
| `shared/artifact-contract.ts` | 399 | `ArtifactDocument`; six-section taxonomy; `validateArtifact`; banned-vocabulary tables |
| `shared/schema.ts` | 139 | `sessions.publication_state` column declaration |

### 10.5 Client — presentation layer

| File | Lines | Role |
|------|-------|------|
| `client/src/lib/publication-state.ts` | 266 | `derivePublicationStateView`; `classifyTone`; `ADVISORY_REASON_LINES`; `STATE_COPY` |
| `client/src/components/shared/publication-state-banner.tsx` | 228 | `<PublicationStateBanner>` — pill, caption, advisory-only expander |
| `client/src/components/shared/tone-adapter.tsx` | 44 | `<ToneAdapter>` — CSS-class wrapper for body tone |
| `client/src/components/PublicResponseCard.tsx` | 575 | V1 surface — sanitizes at render |
| `client/src/components/artifact/ArtifactView.tsx` | 252 | V2 six-section surface — sanitizes per field |
| `client/src/pages/session-view.tsx` | 3704 | Result-page composition; mounts banner + tone adapter on every branch |

### 10.6 Migrations

| File | Role |
|------|------|
| `migrations/0030_coherence_v1.sql` | Adds `advisory_reason` and `withhold_reason` text columns + partial indexes; `publication_state` itself is owned by the drizzle baseline schema |

### 10.7 Tests (reduction to practice)

| File | Lines | Tests | Anchors of interest |
|------|-------|-------|---------------------|
| `tests/unit/terminal-outcome.test.ts` | 1063 | resolver behavior, all four states, classifier regressions, validation-result invariant, sanitizer | 74, 94, 151, 206, 244, 354, 384, 411 |
| `tests/unit/session-view-render.test.tsx` | 812 | banner on every branch, advisory CTA, marker stripping V1+V2, tone propagation | 204, 232, 256, 353, 493, 603 |
| `tests/unit/artifact-quality/export-sanitization.test.ts` | 312 | text export, PDF bytes + extracted text, idempotence, metadata footer | 210, 228, 269, 279 |

### 10.8 Workflows (test/CI execution)

| Workflow name | Command |
|---------------|---------|
| `Start application` | `npm run dev` |
| `test` | `npx vitest run --config vitest.config.ts` |
| `test:canonical` | `npx vitest run --config vitest.unit.config.ts tests/unit/delivery-gate.test.ts` |
| `test:unit` | `npx vitest run --config vitest.unit.config.ts` |
| `test:dom` | `npx vitest run --config vitest.dom.config.ts` |
| `test:contracts` | `npx vitest run --config vitest.contracts.config.ts` |
| `typecheck` | `npm run check` |
| `verify-migrations` | `npx tsx scripts/verify-migrations.ts` |
| `bench-capture` | benchmark harness (out of scope of this disclosure) |

---

*End of disclosure.*
