# TITLE

System and Method for Deterministic AI Output Integrity, Multi-Surface Consistency Enforcement, and Structured Decision-State Publication

---

# FIELD OF THE INVENTION

[0001] The invention relates to computer-implemented enforcement systems that mediate text produced by an artificial intelligence ("AI") language model before that text is released to a requesting user. The invention is filed as a continuation-in-part of a parent United States non-provisional utility application filed April 15, 2026 (the "parent utility application"), which itself claims priority to United States provisional patent application No. 63/804,085, filed May 12, 2025 (the "May 2025 provisional"); the disclosures of both are incorporated herein by reference. More specifically, the invention relates to a composable enforcement layer that, after any upstream AI reasoning pipeline produces a candidate answer, deterministically classifies the run into a fixed set of publication states; persists the classification through a single chokepoint protected by transactional write-discipline asserts; treats a single database column as the canonical source of truth; projects that single source of truth identically across multiple user-facing read surfaces through one shared coercion function; and strips internal scaffolding artifacts from every user-visible string at multiple independent boundaries. The enforcement layer is independent of which AI model produced the candidate text and is operable over any interchangeable upstream producer.

---

# BACKGROUND OF THE INVENTION

[0002] Conventional systems built on top of large language models ("LLMs") follow a simple pattern: a user submits a prompt; the model produces text; the system displays that text to the user; and any concerns about correctness, completeness, refusal handling, or output integrity are handled by adjacent and loosely coupled measures — prompt engineering, post-hoc moderation filters, optional disclaimer footers, or numeric confidence scores. Such measures share several structural weaknesses.

[0003] First, conventional systems lack a deterministic, code-enforced classification of *what kind of output the system is releasing*. A run is presented as either "successful" (with the produced text shown) or "errored" (with no text shown). There is no enumerated, code-enforced taxonomy that distinguishes between (i) an output the system stands behind, (ii) an output the system releases only as conditional guidance with a structured reason, (iii) an output the system holds back from release, and (iv) a run that did not complete. Without such an enumeration, users cannot tell whether displayed text is a verdict or a draft, and operators cannot tell whether missing text is a held-back refusal or an infrastructure failure.

[0004] Second, conventional systems lack any structural guarantee that a downstream code path cannot quietly modify the published state of a completed run. Race conditions during late-arriving validator callbacks, or post-hoc summarization steps that rewrite output, may overwrite the original publication state without any audit trail, because there is no single chokepoint through which all writes to publication truth must pass. Architectural prose about "single ownership" is not the same as code-enforced single ownership.

[0005] Third, output displayed across different surfaces of the same product — a live result endpoint, a polling status endpoint, a downloadable text export, a downloadable PDF export — is frequently re-derived independently at each surface. Users and operators routinely observe inconsistent representations of the same underlying answer: a "passed" badge on the live page paired with a "review required" status on the polling endpoint, or an export whose body retains internal scaffolding markers that the live page strips. There is no single persisted authority for what publication state the system itself believes the run to be in, and there is no single shared function through which every surface must read that authority.

[0006] Fourth, internal scaffolding artifacts — comment-style markers used by upstream pipelines to delimit reasoning sections; raw model framing tokens such as `<|endoftext|>`; Unicode replacement characters introduced by botched decodes; trailing repeated runs of characters from corrupted streams — leak into user-visible output. The leakage occurs precisely because sanitization is performed (if at all) at one boundary, leaving every other surface unguarded.

[0007] Fifth, conventional systems offer no recovery contract for runs interrupted by process crashes, restarts, or other infrastructure faults. A row that was in the middle of finalizing when the process died may remain in an indeterminate "still processing" condition indefinitely, requiring manual remediation and producing user-visible limbo that defeats any nominal taxonomy of completion states.

[0008] What is needed is a single integrated enforcement layer in which: (a) every completed AI run is mapped, by a pure deterministic resolver, into exactly one of a small fixed set of publication states; (b) the chosen state and an associated closed-vocabulary reason code are persisted in a single atomic database transaction through a single architectural chokepoint protected by transactional write-discipline asserts; (c) one specific database column on one specific row is the canonical source of truth, against which any embedded mirror copy is reconciled column-wins; (d) every user-facing read surface projects that one database column through a single shared pure coercion function so that the same row cannot show different publication states on different surfaces; (e) internal scaffolding markers and other corruption artifacts are stripped at every public boundary by the same shared pure function; and (f) recovery workers route stuck rows through the same chokepoint so that the publication-state taxonomy is exhaustive in practice. Such an enforcement layer must be operable over any upstream AI reasoning pipeline regardless of model identity, prompt strategy, or pipeline architecture.

---

# SUMMARY OF THE INVENTION

[0009] The invention provides a computer-implemented enforcement layer composable over any upstream AI reasoning pipeline that produces a candidate text answer. The enforcement layer is structured around five interlocking pillars, each independently observable in code and each structurally load-bearing for the integrity guarantees provided to the user.

[0010] **Pillar 1 — Deterministic Terminal-Outcome Resolution.** A pure deterministic resolver function receives the candidate answer, together with a structured set of associated signals (validator outputs, hard-safety signals, runtime-error signals, trust signals, grounding signals, phase metadata, integrity score, proof hash, and a debug trace identifier), and returns a typed envelope by walking a fixed precedence ladder that orders heterogeneous failure modes. The first matching rung short-circuits all later rungs. The resolver has no side effects: it does not write to storage, does not invoke the language model, and does not consult external state. Identical inputs produce identical envelopes.

[0011] **Pillar 2 — Single-Writer Persistence Chokepoint with Four-Assert Write Discipline.** A single named writer function is the sole authorized caller of an atomic-write storage method. The storage method enforces four orthogonal write-discipline asserts: (a) the incoming publication state must be a member of the closed four-state union (a pre-transaction whitelist check); (b) the incoming closed-vocabulary reason code must belong to the per-state bucket allowed for the incoming publication state (a pre-transaction compatibility check); (c) inside the same database transaction, the resulting `(targetStatus, finalStatus, outputStatus)` triple must be a canonical legal tuple per a state-machine table; and (d) inside the same database transaction, an embedded mirror envelope written to a JSON-typed column on the same row must agree with the canonical publication-state column or the entire transaction rolls back. A build-time check executed by an automated script enforces, by static analysis of the runtime source tree, that the storage method has exactly one production caller other than expressly enumerated non-terminal-progress writers.

[0012] **Pillar 3 — Canonical Publication-State Enforcement (Database as Source of Truth).** A specific text column on a specific row of the persistent store is declared, both by schema and by master-specification convention, to be the canonical source of truth for the run's publication state. Every other location in which the publication state appears — including the JSON-typed embedded mirror envelope on the same row, validator-result fields, derived banner-title and summary fields, and downstream display payloads — is structurally derived from, or reconciled against, that one column. When the embedded mirror envelope's publication-state field disagrees with the canonical column, the column wins by code-enforced reconciliation rather than by silent merge.

[0013] **Pillar 4 — Cross-Surface Consistency Enforcement.** A single shared pure function is the sole authorized coercion site through which raw column values are folded into the canonical four-state taxonomy. A live view endpoint and a polling status endpoint both call this same function, with the explicit code comment marking it as the single source of truth; plain-text and PDF export endpoints consume the persisted row through a typed artifact document and a single shared locked label-mapping table. The coercion function returns one of the four canonical values for known inputs, folds named legacy aliases to a non-certified value, and returns a typed `"unknown"` sentinel for anything it does not recognize. The sentinel widens the function's return type so that downstream code paths must handle it explicitly through the type system rather than allowing an unrecognized value to be silently coerced into a certified verdict.

[0014] **Pillar 5 — Multi-Layer Output Sanitization Pipeline.** A single pure sanitization function strips internal scaffolding markers (of the form `<!-- BLOCK_NAME -->` and `<!-- /BLOCK_NAME -->` for any name composed of upper-case letters, digits, and underscores) and, in the same module, repairs other forms of upstream corruption — raw model framing tokens, Unicode replacement characters, and trailing repeated-character runs. The same pure function is invoked at three independent boundaries: at the structural classifier (so a string composed only of markers is classified empty and routed away from certification); at the on-screen render boundary of every user-visible field; and at the export boundary that produces both plain-text and PDF downloads. Defense in depth is the property: a leak in any one boundary is caught by the other two.

[0015] The five pillars are integrated. The resolver of Pillar 1 produces an envelope that the writer of Pillar 2 atomically persists into the canonical column of Pillar 3, which the coercion site of Pillar 4 reads on behalf of every surface, with the sanitizer of Pillar 5 mounted at the classifier (informing Pillar 1), at the renderer (informing Pillar 4), and at the exporter (informing Pillar 4). The enforcement layer is independent of the identity, prompt strategy, or architecture of the upstream language-model pipeline.

[0016] The enforcement layer further includes a typed six-section artifact contract whose validator emits two coercion flags (`forceAdvisory` and `forceWithhold`) that are recognized by the resolver of Pillar 1 as blocking-validator signals; one or more background recovery workers that detect rows lingering in non-terminal states past a configured soft window and write them out, through the same single chokepoint of Pillar 2, into the failed publication state; and a set of regression tests that lock each pillar's structural invariants in place.

---

# BRIEF DESCRIPTION OF THE DRAWINGS

[0017] FIG. 1 is a system architecture flow diagram of one embodiment of the invention. FIG. 1 depicts, from left to right: an opaque upstream producer block labeled "AI reasoning pipeline (interchangeable producer)" whose internals are explicitly out of scope; a deterministic resolver block; a single named writer feeding an atomic-write storage method; a single database row carrying a canonical publication-state column, a closed-vocabulary publication-reason-code column, an advisory-reason text column, a withhold-reason text column, a final-answer text column, an embedded JSON-typed mirror envelope, and the loose status columns; and a fan-out from the persisted row to (a) a `/view` HTTP endpoint, (b) a `/status` HTTP endpoint, (c) a plain-text export endpoint, (d) a PDF export endpoint, and (e) one or more background recovery sweeps. The flow shows the canonical publication-state column as the single source of truth for every downstream surface.

[0018] FIG. 2 is a flowchart of the TerminalOutcome resolution pipeline. FIG. 2 depicts the resolver's precedence ladder as a top-down sequence of decision diamonds: (1) "runtime error?" → if yes, route to `failed`; (2) "hard safety block?" → if yes, route to `withheld` (safety); (3) "draft empty or only markers?" → if yes, route to `withheld` (no usable draft); (4) "input matches a vague-decision-prompt pattern or clarification request?" → if yes, route to `advisory` or `withheld` and never `certified`; (5) "blocking validator at withhold severity?" → if yes, route to `withheld` (validator); (6) "blocking validator at advisory severity?" → if yes, route to `advisory` (validator); (7) "trust-degradation signal?" → if yes, route to `advisory` (trust); (8) "unresolved cross-phase contradiction?" → if yes, route to `withheld` (contradiction); (9) "grounding incomplete?" → if yes, route to `advisory` (grounding); (10) otherwise, route to `certified`. Every branch terminates at a single `buildOutcome` constructor. A dashed feedback arrow loops two `forceAdvisory` / `forceWithhold` signals from a downstream artifact-contract validator into rungs (5) and (6). An "unresolved contradiction" rung sits ahead of the partial-grounding rung and ahead of the certified tail.

[0019] FIG. 3 is a multi-surface projection consistency diagram. FIG. 3 depicts the canonical publication-state column on a single persisted row at the center, with one outgoing arrow to each of: the live `/view` endpoint, the polling `/status` endpoint, the on-screen publication-state banner, the on-screen six-section artifact view, the plain-text export, and the PDF export. The arrows to live `/view` and polling `/status` are annotated with the same single shared pure coercion function `mapColumnToCanonicalPublicationState`, demonstrating that no surface independently re-derives the publication state. The arrows to the plain-text and PDF exports are annotated with a single shared locked label-mapping table that produces the same display label for the same canonical state. A dashed lane labeled "embedded mirror envelope" returns to the canonical column with an arrow labeled "column wins on disagreement". A second dashed lane labeled "unrecognized value" returns a typed `"unknown"` sentinel that downstream branches must handle explicitly through the type system rather than as a certified verdict.

[0020] FIG. 4 is an output sanitization pipeline diagram. FIG. 4 depicts a single pure sanitizer function at the center, with three independent invocation sites pointing into it: (a) the structural classifier, where the sanitizer runs before measuring length so that a marker-only string is classified empty and routed away from certification; (b) the on-screen render boundary, where each user-visible string field is sanitized as it is rendered; and (c) the export boundary, where every user-visible field of the typed artifact document is sanitized before plain-text or PDF bytes are emitted. A second pass through the same module, depicted as a "corruption repair" sub-block, additionally repairs raw model framing tokens, Unicode replacement characters, and trailing repeated-character runs, with a content-trim mode and a fixed advisory-string fallback.

[0021] FIG. 5 is an artifact export protection diagram. FIG. 5 depicts a typed `ArtifactDocument` data structure on the left with six fixed sections in fixed order — Executive Verdict, Confidence and Trust, Core Answer, Decision/Action Guidance, Supporting Proof, and Export — flowing into an artifact-quality contract validator block in the middle and then into two parallel renderers on the right (a plain-text renderer and a PDF renderer). Both renderers consume the typed structure only after it has been walked field-by-field by a defense-in-depth sanitization function (the same pure function of FIG. 4). The validator block emits two coercion flags `forceAdvisory` and `forceWithhold` that loop back into the resolver of FIG. 2 along a dashed feedback line, illustrating that a verdict that fails its own contract structurally cannot certify. A separate metadata-footer arrow shows the run identifier, verification identifier, generation timestamp, and route-family identifier passing through the same sanitizer before being emitted in either output format.

[0021b] FIG. 6 is a background-recovery-sweep diagram. FIG. 6 depicts a single process-bind block at the top mounting three independent background workers in parallel: (a) a stuck-session recovery sweep that runs once 60 seconds after process bind and then hourly, calling a stuck-session detector that returns rows that have remained in a non-terminal state for more than five minutes and then routing each such row through a failure-envelope outcome builder; (b) a finalization watchdog sweep that runs once 60 seconds after process bind and then every two minutes, targeting rows specifically stuck in `finalizing` and writing them out as `failed` with a `finalization_stall` reason that includes the stall duration in seconds; and (c) a startup integrity scan sweep that aggregates per-session integrity findings into a single operator-dashboard summary. The sweeps of (a) and (b) converge into the same single named writer of FIG. 1 (the `persistTerminalOutcome` chokepoint) before reaching the same persisted database row of FIG. 1, written into the `failed` state. The sweep of (c) is depicted with a dashed line indicating an observation-only path that performs no terminal write. The figure illustrates that no row stays in a non-terminal state longer than the soft window and that the recovery workers cannot bypass the writer's transactional asserts.

---

# DETAILED DESCRIPTION OF THE INVENTION

## 1. System Architecture

[0022] In one embodiment, the system comprises a server-side runtime, a relational database, a set of HTTP read endpoints, and a client-side presentation layer. An upstream AI reasoning pipeline (the "producer") invokes one or more language models and produces a candidate text answer accompanied by a structured set of associated signals — validator outputs, hard-safety signals, runtime-error signals, trust signals, grounding signals, phase metadata, integrity score, proof hash, and a debug trace identifier. The producer's internal architecture is out of scope; the enforcement layer disclosed herein is operable over any producer that conforms to the input-shape contract. In the disclosed embodiment, an OpenAI integration is installed (`javascript_openai_ai_integrations==2.0.0`); the multi-provider abstraction underlying the producer supports failover to other providers without modification of any element of the enforcement layer.

[0023] The producer is treated by the enforcement layer as an interchangeable input source. The resolver consumes the candidate text as a string and the associated signals as a structured payload; nothing in the resolver, the writer, the storage method, the coercion function, the projector, or the sanitizer inspects the model identity, the provider name, the prompt that elicited the response, or the reasoning architecture upstream. Substitution of one model for another, or one provider for another, or one prompt strategy for another, does not alter the structural commitments that the enforcement layer makes to the user. The enforcement layer's structural promises are properties of the layer itself, not of the model.

[0024] The enforcement layer comprises: a pure deterministic resolver function `resolveTerminalOutcome` (implemented at `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts`, 547 lines); a single named writer function `persistTerminalOutcome` (implemented at `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts`, lines 98–220); a single atomic-write storage method `persistTerminalTruthAtomic` (declared at `server/storage.ts:365` as part of an `IStorage` interface, implemented at `server/storage.ts:2811`); a single coercion function `mapColumnToCanonicalPublicationState` (`shared/terminal-outcome.ts:395–403`); a bimodal projector `projectTerminalOutcomeForView` (`server/lib/runtime/terminal-outcome/view-projector.ts`); a legacy fallback `projectFromLegacy` (`server/lib/runtime/terminal-outcome/legacy-fallback.ts`); a single pure sanitizer `sanitizePublicOutput` and companion repair function `validateAndRepairPublicAnswer` (both in `shared/sanitize-public-output.ts`); and one or more background recovery workers mounted at process boot (`server/index.ts:390`, `server/index.ts:489`, `server/index.ts:647`).

[0025] HTTP endpoints subsequently read the persisted row. Endpoint `GET /api/public/session/:id/view` (implemented at `server/routes.ts:15763`) calls the projector. Endpoint `GET /api/sessions/:id/artifact.txt` (`server/routes.ts:9166`) calls the plain-text renderer `renderArtifactAsText` (`server/lib/artifact-quality/export-text.ts:18–112`). Endpoint `GET /api/sessions/:id/artifact.pdf` (`server/routes.ts:9181`) calls the PDF renderer `renderArtifactAsPdf` (`server/lib/artifact-quality/export-pdf.ts:13–125`). None of these read paths mutates persisted state. The client-side presentation layer comprises a pure helper module `client/src/lib/publication-state.ts`; an on-screen banner; a tone-adapter wrapper component; a legacy V1 surface component `client/src/components/PublicResponseCard.tsx`; and a V2 surface component `client/src/components/artifact/ArtifactView.tsx`.

## 2. TerminalOutcome System

[0026] The four-state publication taxonomy is declared as a frozen TypeScript string-literal union at `shared/terminal-outcome.ts:29–36`. The constant `TERMINAL_OUTCOME_PUBLICATION_STATES` enumerates exactly the values `["certified", "advisory", "withheld", "failed"]`, with the following semantics:

- **`certified`** — every protocol check passed and the candidate text is released as a verified output.
- **`advisory`** — at least one downgrade signal fired (ambiguous input, partial grounding, validator soft-failure, trust degradation, recovery-exhaustion); the candidate body is intact and is released as conditional guidance with the structured reason exposed.
- **`withheld`** — the system holds the candidate back; a structured "Why / What would be needed" envelope is shown in place of the answer.
- **`failed`** — the run did not complete; either the runtime threw, the resolver could not build a coherent envelope, or a recovery sweep marked the row as terminal.

[0027] The resolver `resolveTerminalOutcome` walks a fixed precedence ladder; the first matching rung short-circuits all later rungs. The actual order in code (`resolve-terminal-outcome.ts`):

(1) **Runtime-error short-circuit** (lines ~256–270) — produces `failed` with reason code `RUNTIME_FAILURE` and a fixed user-visible body string `FAILURE_ENVELOPE_FINAL_ANSWER` (`shared/terminal-outcome.ts:257–259`).

(2) **Hard safety block** (lines ~273–294) — produces `withheld` with reason code `WITHHELD_SAFETY_REFUSAL` and a structured body assembled by `buildWithheldFinalAnswer` (`shared/terminal-outcome.ts:272–282`).

(3) **Structural source-answer classification** runs (line ~297) by calling the pure classifier `classifySourceAnswer` (`shared/classify-source-answer.ts`), which returns one of `substantive_answer`, `clarification_request`, `safety_refusal`, `runtime_error`, or `empty_or_invalid`.

(4) **Empty / invalid draft** (lines ~306–323) — produces `withheld` with reason code `WITHHELD_EMPTY_OR_INVALID`.

(5) **Clarification request** (lines 326–371) — produces `advisory` (`ADVISORY_CLARIFICATION_REQUEST`) when a usable draft body exists; produces `withheld` (`WITHHELD_CLARIFICATION_REQUEST`) when the input is materially ambiguous and no draft body is usable. This rung **never** produces `certified`.

(6) **Defensive empty-after-sanitization** (lines ~378–399) — produces `withheld` when a draft that was not initially empty has no body left after sanitization.

(7) **Blocking validators at withhold severity** (lines ~402–426) — produces `withheld` with reason code `WITHHELD_VALIDATOR_BLOCKING`.

(8) **Blocking validators at advisory severity** (lines ~428–442) — produces `advisory` with reason code `ADVISORY_VALIDATOR_DOWNGRADED`.

(8a) **Trust-degradation** (lines ~445–466) — produces `advisory` with reason code `ADVISORY_TRUST_DEGRADED`.

(8b) **Unresolved cross-phase contradiction** (lines 468–492) — produces `withheld` with reason code `WITHHELD_CROSS_PHASE_CONTRADICTION`. This rung sits ahead of partial-grounding and ahead of the certified tail per the master specification; an unresolved contradiction is never demoted to advisory.

(9) **Partial grounding** (lines ~494–516) — produces `advisory` with reason code `ADVISORY_PARTIAL_GROUNDING` and lists the missing supporting fields.

(10) **Otherwise certified** (lines ~516–526) — produces `certified` with reason code `CERTIFIED`.

[0028] Every rung routes through a single envelope-constructor `buildOutcome` (lines ~200–248). The envelope's `validationResult` field is derived strictly from `publicationState` by the pure mapping function `publicationStateToValidationResult` (`shared/terminal-outcome.ts:186–199`). The envelope's user-visible banner title and summary are derived strictly from `publicationState` by the locked mapping table `TERMINAL_OUTCOME_BANNERS` (`shared/terminal-outcome.ts:225–251`). The envelope's `confidencePosture` is derived strictly from `publicationState` by a local helper `mapSourceTypeToConfidence`. Thus, no envelope can present a publication state inconsistent with its derived display fields.

[0029] The reason-code vocabulary is a closed enum declared at `shared/terminal-outcome.ts:83–112`, partitioned into per-state buckets enforced at write time by the function `assertTerminalOutcomeReasonCodeForWrite` (lines 331–361). A second self-check at module-load time (lines 323–329) verifies that every per-state bucket entry is also a member of the global allowlist, catching drift between the two.

[0030] The resolver also provides a recovery constructor `buildFailureEnvelopeOutcome` (lines 533–547), which produces a guaranteed-`failed` envelope with the fixed user-facing failure-envelope final-answer string `FAILURE_ENVELOPE_FINAL_ANSWER`. This constructor is used by the recovery workers of Section 8 and by any caller that needs a coherent envelope when the resolver itself throws.

[0031] The resolver is a pure function: it does not write to storage, does not invoke the language model, and does not consult external state. The `classifySourceAnswer` classifier is likewise pure; in particular, when the user input matches one of a fixed set of vague-decision-prompt patterns (`VAGUE_DECISION_PROMPTS` at `shared/classify-source-answer.ts:69–75`; matcher at lines 134–142), it structurally forecloses the certified outcome regardless of the candidate answer's content. The regression test "'Should we do it?' is never certified" (`tests/unit/terminal-outcome.test.ts:245`) locks this property.

## 3. Single Source of Truth Enforcement

[0032] A single text column on a single row of the `sessions` table is, by schema and by master-specification convention, the canonical source of truth for the run's publication state. The column `publication_state` is declared at `shared/schema.ts:139`. Companion text columns `advisory_reason` and `withhold_reason` are added by migration file `migrations/0030_coherence_v1.sql`, with partial indexes scoped to rows where each column is non-null. The publication-state column itself is owned by the baseline schema and indexed there.

[0033] Every other location in which the publication state appears is structurally derived from, or reconciled against, that one column:

(a) The JSON-typed embedded mirror envelope on the `adaptive_intelligence` column of the *same row* carries a copy of the publication state. The mirror-drift assert of Section 6 requires agreement between the column and the mirror inside the same transaction, with disagreement rolling the transaction back.

(b) The validator-result, banner-title, banner-summary, and confidence-posture fields on the typed envelope are *derived* from `publicationState` by pure mapping functions described in paragraph [0028]. They cannot present a value inconsistent with the column.

(c) The bimodal projector of Section 4 explicitly resolves any disagreement between the embedded mirror envelope's publication-state field and the canonical `publication_state` column by **preferring the column** (master-spec source-of-truth reconciliation).

(d) Loose status columns `final_status`, `output_status`, `synth_validation_state`, and `target_status` are derived at write time from the publication state and are validated against canonical tuples by the canonical-combination assert of Section 6.

[0034] No code path in the production system writes the canonical `publication_state` column other than through `persistTerminalTruthAtomic`. No code path in the production system overrides the canonical column with a derived field. The column is the source of truth, and that property is enforced both architecturally (by the chokepoint of Section 6) and at every read surface (by the coercion site of Section 4).

[0035] To enforce that no other module independently writes terminal-truth columns, the system additionally includes an automated build-time uniqueness check implemented as the script `scripts/check-terminal-writer-uniqueness.ts` (specifically the regex check at line ~104). The script statically scans the production source tree and fails the build if any path other than `persistTerminalOutcome` calls `persistTerminalTruthAtomic`, except for expressly enumerated non-terminal-progress writers. Each such non-terminal writer is itself guarded by a per-call schema validator `PhaseProgressStatusSchema` (declared in `legacy-fallback.ts`) that throws synchronously when invoked with any value belonging to the terminal-status set.

## 4. Multi-Surface Consistency Enforcement

[0036] A single shared pure function `mapColumnToCanonicalPublicationState` (`shared/terminal-outcome.ts:395–403`) is the sole authorized site at which raw values from the `publication_state` column are folded into the canonical four-state taxonomy. The function:

(a) Returns one of `certified`, `advisory`, `withheld`, or `failed` for known canonical values — these pass through unchanged.

(b) Folds the named legacy aliases `provisional` and `review_required` to `advisory`.

(c) Returns the typed `"unknown"` sentinel for `null`, `undefined`, the empty string, or any other unrecognized value.

[0037] The function's return type is widened to `TerminalOutcomePublicationState | "unknown"`. The `"unknown"` sentinel is intentionally not a member of the four-state union. Downstream consumers must therefore handle the sentinel **explicitly through the type system** rather than allowing an unrecognized value to be silently coerced into a certified verdict. The public payload exposes `publicationState: TerminalOutcomePublicationState | "unknown"`; the on-screen banner consumes the four canonical values and treats anything else as not-certified; the client-side helper module `client/src/lib/publication-state.ts` provides a non-certified fallback for the sentinel at render time. The structural fail-safe is the *type widening* at the coercion site, not any specific downstream default. A downstream renderer that forgets a branch fails the type check at compile time rather than producing a silent coercion.

[0038] The `/view` endpoint's projector `projectTerminalOutcomeForView` (`view-projector.ts:157–225`) is bimodal. If the row carries a fully populated V2 envelope, the projector reads the envelope directly (lines 164–166 dispatch; lines 197–224 build the payload). If the row predates the envelope, the projector falls back to `projectFromLegacy` (lines 102–153), which reconstructs a minimal payload from the loose columns using the same coercion helper. The two paths are mutually exclusive: a single guard `if (!envelope) return projectFromLegacy(input);` and never blends fields from both sources for the same row. When the V2 envelope is present but its publication-state field disagrees with the loose `publication_state` column, the projector defers to the column (lines 171–175), preserving the column as the master-spec source of truth. Both projection paths sanitize every user-visible string at the projection boundary as defense-in-depth.

[0039] The `/status` polling endpoint imports the coercion function from `server/routes.ts:49` and consults it at `server/routes.ts:15728–15738`, with the explicit code comment *"The single source of truth is `mapColumnToCanonicalPublicationState`"*. The on-screen banner reads the canonical fields directly from the projector payload through the helper module `client/src/lib/publication-state.ts`. The `/view` endpoint and the `/status` endpoint therefore agree on the four-state badge for any given row, because both go through the same coercion function on the same column.

[0040] The plain-text export endpoint and the PDF export endpoint consume the same persisted row through the typed `ArtifactDocument` shape and render the publication-state label via the locked `PUBLICATION_STATE_LABEL` table at `shared/artifact-contract.ts:395–399`. The label table is itself a single shared mapping; the same canonical state value produces the same label string on every export format. Together with the coercion-function paths of paragraphs [0038]–[0039], all four read surfaces present the same publication state for the same row. The regression test at `tests/unit/public-answer-corruption-guard.test.ts:501` locks the legacy-branch projection equality.

## 5. Output Integrity and Sanitization Pipeline

[0041] Internal scaffolding markers used by the upstream producer to delimit reasoning sections take the form `<!-- BLOCK_NAME -->` and `<!-- /BLOCK_NAME -->` for any name composed of upper-case letters, digits, and underscores. The sanitizer is the pure function `sanitizePublicOutput` (`shared/sanitize-public-output.ts:28–42`), which uses the global regular expression `BLOCK_MARKER_RE = /<!--\s*\/?BLOCK_[A-Z0-9_]+\s*-->/g` (line 23) to strip every marker in a single pass, then collapses runs of blank lines that the strip leaves behind, then trims leading and trailing whitespace.

[0042] The same module exports `containsBlockMarkers` (lines ~47–55) and `sanitizeRecordStrings` (lines ~60–72). The latter applies the sanitizer to every string field of an arbitrary record — used by the projector to defend the entire response payload, not only the body field.

[0043] The same module additionally provides a corruption-repair function `validateAndRepairPublicAnswer` (lines ~224–279) that operates after marker stripping. The repair pipeline is conservative:

(a) Empty input returns `{ repaired: false, reason: "clean" }`.

(b) Unambiguous artifacts — a fixed list of model framing tokens (`<|endoftext|>`, `<|eot_id|>`, `<|im_end|>`, `<|im_start|>`, `<|begin_of_text|>`, `<|end_of_text|>`, `<|system|>`, `<|user|>`, `<|assistant|>`, `[INST]`, `[/INST]`, `<s>`, `</s>`, `<unk>`, `<pad>`); the Unicode replacement character `\uFFFD`; and stray control characters excluding `\t`, `\n`, `\r` — are stripped directly.

(c) If a corruption indicator still sits past the last safe sentence boundary (helper `findLastSafeBoundary`) and the surviving prefix is at least `MIN_KEEP_CHARS = 120` characters, the answer is trimmed back to that boundary.

(d) Otherwise, the answer is replaced with the fixed advisory string `PUBLIC_ANSWER_CORRUPTION_ADVISORY` rather than published in degraded form.

[0044] The sanitizer is invoked at three independent boundaries:

(i) **Classifier boundary** — `classifySourceAnswer` (`shared/classify-source-answer.ts:192–194`) strips markers from the standard and synthesized outputs *before* measuring length, so a string composed only of markers correctly classifies as `empty_or_invalid` and routes the run to `withheld` rather than to `certified`.

(ii) **On-screen render boundary** — both the legacy V1 surface `PublicResponseCard` and the V2 surface `ArtifactView` sanitize each user-visible string field at render time. The V2 surface additionally renders the typed artifact's six sections through DOM elements carrying stable `data-testid` attributes used by the regression test suite.

(iii) **Export boundary** — `sanitizeArtifactDocument` (`server/lib/artifact-quality/sanitize-artifact.ts:27–91`) walks the typed `ArtifactDocument` and runs every visible string — including the executive verdict's conclusion, "why" sentence, share line, and falsifiability fields; the confidence-and-trust reason and limiting-factors arrays; the four core-answer subsections; the decision-guidance recommended action, conditional, alternatives, and verify-before-acting arrays; the supporting-proof validation checks, contradiction check, assumptions, and adversary attack and rebuttal; and the metadata footer fields `runId`, `verifyId`, `generatedAt`, and `routeFamily` — through the sanitizer before either renderer emits bytes.

[0045] The sanitizer is idempotent: re-running it on a sanitized document returns equal field-wise output. Defense in depth is the property: a leak in any one of the three boundaries is caught by the other two.

## 6. Writer Chokepoint / Controlled Output Boundary

[0046] `persistTerminalOutcome` is implemented as the sole production caller of writes to terminal-truth columns. Its responsibilities, as enacted at `persist-terminal-outcome.ts:98–220`, are:

(a) **Assert the V2 feature flag** is enabled (line ~102). This is a programmer-error throw, not a user-facing error.

(b) **Defense-in-depth sanitize** every user-facing string in the envelope (lines ~108–123) by applying the sanitizer of Section 5: the final answer; the protocol output; the user-visible title and summary; the failure cause; and every entry in the advisory-cause and withheld-cause arrays. When the sanitizer reduces a string to empty because every visible byte was a marker, the persisted form is the empty/sanitized form, never the unsanitized original (lines ~124–144).

(c) **Derive reason columns** from the sanitized envelope (line ~152) using the pure mapping functions `deriveReasonColumns` (lines ~72–89), `publicationStateToFinalStatus` (lines ~55–68), and `publicationStateToSessionStatus` (lines ~40–53), ensuring every loose status column is derived from the publication state.

(d) **Assemble the embedded mirror envelope** (lines ~170–195) carrying the discriminator field `terminalOutcome`, the explicit `publicationState`, the explicit `publicationReasonCode`, the mirrored `synthValidationState`, the derived `deliveryState`, and the governance-contract stamp fields `terminalStateLocked: true` and `governanceContractStampedAt`. The `terminalStateLocked` field is a *signal* embedded in the mirror for downstream readers; it is not enforced as an independent reject-on-relock check inside the storage method. Write discipline is enforced by the four asserts of paragraph [0048] below combined with single-writer uniqueness (paragraph [0035]) and the route-level finalization gate.

(e) **Issue a single atomic call** to `storage.persistTerminalTruthAtomic` (line ~201), passing every column value and the mirror together. This call throws on any failure; the entire transaction rolls back on any error.

[0047] If the runtime calls `persistTerminalOutcome` with an envelope whose `publicationReasonCode` does not belong to the per-state bucket allowed for its `publicationState`, the write is rejected by `assertTerminalOutcomeReasonCodeForWrite` (`shared/terminal-outcome.ts:331–361`) before any storage call.

[0048] The atomic-write storage method `persistTerminalTruthAtomic` (`server/storage.ts:2811`) enforces four orthogonal write-discipline asserts in a specific order around one transaction. Each blocks a distinct class of malformed write:

(a) **W1 — Publication-state whitelist (pre-transaction).** Before opening the transaction, the storage method calls `isTerminalOutcomePublicationState(payload.publicationState)` and throws on miss with context `[storage:persistTerminalTruthAtomic(...)]` (`server/storage.ts:2829`). An open-vocabulary value, a legacy alias, or a typo cannot be persisted into the canonical column.

(b) **W2 — Reason-code/state compatibility (pre-transaction).** Before opening the transaction, the storage method calls `assertTerminalOutcomeReasonCodeForWrite(payload.publicationState, payload.publicationReasonCode)` (`server/storage.ts:2840`). The closed reason-code enum is partitioned into per-state buckets: a 7-code WITHHELD bucket, a 7-code ADVISORY bucket, and the singleton `CERTIFIED` and `RUNTIME_FAILURE` codes. A WITHHELD code under `publicationState === "advisory"` is rejected before the transaction opens.

(c) **W3 — Canonical-combination tuple (in-transaction).** Inside the same transaction, the storage method calls `assertCanonicalCombination(ctx, payload.targetStatus, payload.finalStatus, payload.outputStatus)` (`server/storage.ts:2894`; helper defined at `server/storage.ts:147`). The triple `(sessions.status, finalStatus, outputStatus)` must be a canonical legal tuple per a state-machine table; an illegal tuple rolls the transaction back.

(d) **W4 — Mirror-drift reconciliation (in-transaction).** Inside the same transaction and after writing the publication-state column, the storage method reads the row back and rejects the AI-envelope mirror payload if its `publicationState` field disagrees with the column just written (`server/storage.ts:2905–2924`, "Step 5"). Disagreement throws and rolls the transaction back. A separate detection pathway in `updateSessionAdaptiveIntelligence` (`server/storage.ts:5007–5072`) audits and alert-dispatches mirror drift discovered outside the chokepoint, via `dispatchMirrorDriftAlert`; that alert pathway is independent of W4 and operates only on rows being read or amended outside the chokepoint.

[0049] Removing any one of the four asserts admits a distinct class of malformed publication. The combination — single-writer (paragraph [0035]), four asserts (this paragraph), CI uniqueness guard (paragraph [0035]), and route-level finalization gate — constitutes the system's write discipline. Each individual element is widely known; the integrated combination is what makes the chokepoint structurally enforceable.

## 7. Artifact and Export Protection

[0050] The user-visible answer is constructed as a typed `ArtifactDocument` (`shared/artifact-contract.ts:93–105`) with six fixed sections in fixed order: Executive Verdict, Confidence and Trust, Core Answer, Decision/Action Guidance, Supporting Proof, and Export. The order is locked by the constant `SECTION_ORDER` (lines 20–27).

[0051] A contract validator `validateArtifact` (lines 205–381) walks the document and accumulates structural and vocabulary violations:

(a) The Executive Verdict's combined conclusion-and-why text must be 1–2 sentences (lines 220–226), each at most 20 words (lines 227–232); must not contain Tier-1 hedging, banned language, or banned internal vocabulary (lines 233–235); and must include a non-empty share line of at most 25 words (lines 237–246). When falsifiability is provided, its timeframe must match the regular expression `^\s*\d+\s*(day|days|week|weeks|month|months|year|years)\b` (line 254).

(b) The Confidence and Trust section must include 1–3 reason bullets (lines 263–264). Inconsistencies between confidence level, decision strength, and limiting-factors arrays trigger violations (lines 269–280).

(c) The Core Answer section's four subsections are each capped at 120 words (line 296) and scanned for banned vocabulary and banned language patterns (lines 299–300).

(d) The Decision/Action Guidance section's `recommendedAction` field must contain a direct command verb matching the positive-pattern table `DIRECT_COMMAND_PATTERNS` (lines 147–149: `proceed | do not proceed | don't proceed | delay | hold | stop | reject | accept | sign | do not sign | wait | start | launch | ship | escalate | disclose | negotiate | approve | deny | pause | continue | verify | confirm | cancel | withdraw | advance`). Tier-1 hedging is rejected across every field of this section (lines 314–321). Uncertain runs (anything other than HIGH confidence with STRONG decision strength) require an If/then conditional (lines 323–325).

(e) The Supporting Proof section is capped at 5 validation-check items (line 330); each item must be at most one sentence (lines 344–348); the adversary attack and rebuttal pair must both be non-empty (lines 354–356).

[0052] The validator emits two coercion flags `forceAdvisory` and `forceWithhold` (lines 362–373). Any recorded violation forces at least an advisory downgrade; structural failures (`missing_section`, `empty`) force outright withholding. These flags feed back into the resolver's blocking-validator branches (rungs (7) and (8) of paragraph [0027]). Consequently, a verdict that fails its own contract structurally cannot certify.

[0053] Both renderers — `renderArtifactAsText` (`server/lib/artifact-quality/export-text.ts:18–112`) and `renderArtifactAsPdf` (`server/lib/artifact-quality/export-pdf.ts:13–125`) — first call `sanitizeArtifactDocument` (lines 24 and 19, respectively) on the input document, ensuring the export pipeline is the second wall against marker leakage even if a future bug introduces markers upstream. The metadata footer fields `runId`, `verifyId`, `generatedAt`, and `routeFamily` are sanitized together with the body fields.

## 8. Failure Handling and Safety Routing

[0054] Failure routing is deterministic. The resolver's runtime-error short-circuit (`resolve-terminal-outcome.ts:256–270`) writes `RUNTIME_FAILURE` and the fixed user-visible string `FAILURE_ENVELOPE_FINAL_ANSWER`, ensuring no failed run produces a null or empty body. The hard-safety short-circuit (lines 273–294) writes `WITHHELD_SAFETY_REFUSAL` and a structured "Why / What would be needed" body. The structured-empty short-circuit (lines 306–323) writes `WITHHELD_EMPTY_OR_INVALID`.

[0055] Advisory routing is similarly deterministic. The clarification-with-usable-draft branch (lines 358–371) writes `ADVISORY_CLARIFICATION_REQUEST` and surfaces the model's clarification text as guidance. The blocking-validator-at-advisory-severity branch (lines 428–442) writes `ADVISORY_VALIDATOR_DOWNGRADED`. The trust-degradation branch (lines 445–461) writes `ADVISORY_TRUST_DEGRADED`. The partial-grounding branch (lines 496–513) writes `ADVISORY_PARTIAL_GROUNDING` and lists the missing supporting fields.

[0056] The system additionally provides one or more background recovery workers that periodically detect rows that have remained in a non-terminal state past a configured soft window and write them out, through `persistTerminalOutcome`, into the `failed` state. In the disclosed embodiment, three workers run from `server/index.ts`:

(a) **Stuck-session recovery sweep** `stuckSessionRecoverySweep` (`server/index.ts:390`) — runs once 60 seconds after process bind and then hourly. Calls `storage.detectStuckSessions(5)` to find rows that have been in a non-terminal state for more than five minutes with no recent activity, then for each stuck row calls `persistTerminalOutcome` with `buildFailureEnvelopeOutcome`.

(b) **Finalization watchdog sweep** (`server/index.ts:489`) — initial run after 60 seconds, then every two minutes. Targets rows specifically stuck in `finalizing` with no synthesized output for too long; writes them out as `failed` with a `finalization_stall` reason that includes the stall duration in seconds.

(c) **Startup integrity scan sweep** `startupIntegrityScanSweep` (`server/index.ts:647`) — aggregates per-session integrity findings into a single summary used by operator dashboards.

[0057] Together, these workers ensure that the four-state taxonomy is exhaustive in practice: no row stays in a non-terminal state longer than the soft window. Combined with the typed-sentinel fail-safe of paragraph [0037], the system structurally cannot present an unmatched state to a user. The recovery sweeps route through the same chokepoint of Section 6 and cannot bypass the four asserts of paragraph [0048].

## 9. Test-Backed Verification (Reduction to Practice)

[0058] The disclosed embodiment is reduced to practice in a production codebase whose invariants are locked by an automated test suite. Three test files are particularly load-bearing:

(a) `tests/unit/terminal-outcome.test.ts` (1,063 lines) exercises the resolver on representative inputs for each of the four publication states, the precedence ladder, the classifier's vague-decision-prompt regression case (test at line 245: "'Should we do it?' is never certified"), the validation-result invariant (describe block "validationResult is always derived from publicationState", line 354), the fuzz-style assertion that no draft content can lift a clarification-request classification into `certified` (line 384), and the marker stripper's coverage of both documented (line 412) and arbitrary future (line 433) `BLOCK_*` names.

(b) `tests/unit/session-view-render.test.tsx` (812 lines) exercises the on-screen presentation invariants: the publication-state banner appears on every result branch (describe block at line 204); internal `BLOCK_*` markers are stripped from the rendered body (test at line 378 for the legacy surface; line 493 for the V2 surface; line 603 for every section of the V2 artifact view); and the banner remains in the DOM after the user opens and closes the expander (test at line 422).

(c) `tests/unit/artifact-quality/export-sanitization.test.ts` (312 lines) exercises the export-boundary invariants end-to-end: `renderArtifactAsText` strips every `BLOCK_INTERNAL` marker and keeps readable content (test at line 210); `renderArtifactAsPdf` produces a PDF whose raw bytes AND extracted text contain no `BLOCK_INTERNAL` markers (test at line 228, which parses the actual PDF buffer); the text exporter is idempotent (test at line 269); and the metadata footer fields (`runId`, `verifyId`, `generatedAt`, `routeFamily`) are sanitized too (test at line 279).

[0059] Additional regression coverage at `tests/unit/public-answer-corruption-guard.test.ts:455–525` and `:501` locks the typed-sentinel coercion of paragraph [0037] and the legacy-branch projection equality of paragraph [0040].

[0060] Test execution is wired as named workflows: the full vitest suite runs under `npx vitest run --config vitest.config.ts`; the canonical delivery gate runs under `npx vitest run --config vitest.unit.config.ts tests/unit/delivery-gate.test.ts`; split harnesses for unit, DOM, and contracts tests are configured similarly. Migration verification runs under `npx tsx scripts/verify-migrations.ts`; type checking runs under `npm run check`. The runtime workflow `npm run dev` boots the production server entry point at `server/index.ts`, which mounts the recovery workers of Section 8.

[0061] The combination of (i) a pure deterministic resolver, (ii) a single-writer chokepoint protected by four transactional asserts and a CI single-caller guard, (iii) a canonical database column as source of truth, (iv) a single shared coercion function consumed by the live view and polling status surfaces with type-system fail-safe via a typed sentinel and a single shared locked label-mapping table consumed by the export surfaces, and (v) a single shared sanitizer mounted at three independent boundaries, has been operating in production through thousands of live runs. Migration `migrations/0030_coherence_v1.sql` is the most recent schema evolution that locks the four-state taxonomy and the reason-code text columns into place.

---

# CLAIMS

## Independent Claims

**Claim 1 (System).**
A computer system for releasing artificial-intelligence-generated text to a user under a structurally enforced publication taxonomy, comprising:

(a) a server-side runtime configured to accept, from an upstream artificial-intelligence reasoning pipeline, a candidate text answer and a structured set of associated signals comprising at least a runtime-error signal, a hard-safety-refusal signal, one or more validator-result signals, a trust signal, a grounding signal, and phase-completion metadata;

(b) a pure deterministic resolver function configured to map the candidate answer and the associated signals into exactly one of four publication states selected from the closed set consisting of `certified`, `advisory`, `withheld`, and `failed`, the resolver having no side effects and producing identical output for identical input, the resolver walking a fixed precedence ladder and short-circuiting on the first matching rung;

(c) a single named writer function configured as the sole authorized caller of an atomic-write storage method, single-writer uniqueness being enforced by a build-time static-analysis script that fails the build if any other production path calls the storage method;

(d) the atomic-write storage method configured to enforce four orthogonal write-discipline asserts comprising:
   (d1) a pre-transaction whitelist assert rejecting any incoming publication state not in the closed four-state union,
   (d2) a pre-transaction compatibility assert rejecting any incoming closed-vocabulary publication-reason-code that does not belong to the per-state bucket allowed for the incoming publication state,
   (d3) an in-transaction canonical-tuple assert rejecting any combination of session-status, finalization-status, and output-status that is not a canonical legal tuple per a state-machine table, and
   (d4) an in-transaction mirror-drift assert rejecting any embedded mirror payload whose publication-state field disagrees with the canonical publication-state column written in the same transaction, the entire database transaction rolling back on any assert failure;

(e) a single canonical text column on a single database row designated as the source of truth for the run's publication state, with the embedded mirror payload of (d4) reconciled column-wins on disagreement;

(f) a single shared pure coercion function configured as the sole authorized site at which raw values from the canonical column are folded into the four-state taxonomy, the coercion function returning one of the four canonical values for known inputs, folding one or more named legacy aliases to a non-certified value, and returning a typed `"unknown"` sentinel for any other value, the coercion function's return type being widened to include the sentinel so that downstream code paths must handle the sentinel explicitly through the type system;

(g) at least two read-only HTTP endpoints comprising a live view endpoint and a polling status endpoint, each configured to display the publication state for a given run by reading the canonical column and routing the read through the same shared pure coercion function of (f); and at least two export endpoints comprising a plain-text export endpoint and a PDF export endpoint, each configured to consume the same persisted row through a typed artifact document and to render the publication-state label via a single shared locked label-mapping table, such that all four read surfaces present the same publication state for the same row; and

(h) a single shared pure sanitization function configured to strip internal scaffolding markers of the form `<!-- BLOCK_NAME -->` and `<!-- /BLOCK_NAME -->` where NAME is composed of upper-case letters, digits, and underscores, the sanitization function being invoked at three independent boundaries comprising at least a structural classifier boundary upstream of the resolver of (b), an on-screen render boundary, and an export boundary.

**Claim 2 (Method — End-to-End Enforcement).**
A computer-implemented method for enforcing publication integrity of artificial-intelligence-generated text, the method executed by a server and comprising the steps of:

(a) accepting from an upstream artificial-intelligence reasoning pipeline a candidate text answer and a structured set of associated signals;

(b) applying a pure deterministic resolver to the candidate answer and the associated signals, the resolver walking a fixed precedence ladder comprising in order (i) a runtime-error short-circuit producing the failed state, (ii) a hard-safety-refusal short-circuit producing the withheld state, (iii) a structural classification of whether the user input is materially answerable, (iv) a route for empty or structurally invalid drafts producing the withheld state, (v) a route for clarification requests producing either the advisory state or the withheld state but never the certified state, (vi) a route for blocking validators at withhold severity producing the withheld state, (vii) a route for blocking validators at advisory severity producing the advisory state, (viii) a route for trust-degradation signals producing the advisory state, (ix) a route for unresolved cross-phase contradictions producing the withheld state and ordered ahead of partial grounding and ahead of the certified tail, (x) a route for partial grounding producing the advisory state, and (xi) an otherwise-certified tail, the resolver routing every branch through a single envelope-constructor so the envelope shape is identical across all four publication states;

(c) writing the publication state, a closed-vocabulary publication-reason-code, an advisory-reason text field, a withhold-reason text field, a sanitized final-answer field, and an embedded mirror payload to a single database row in a single atomic transaction through a single named writer function that is the sole production caller of the atomic-write storage method, the atomic-write storage method enforcing the four write-discipline asserts of Claim 1(d);

(d) reading the canonical publication-state column on subsequent HTTP requests through a single shared pure coercion function that returns the four canonical values for known inputs and a typed `"unknown"` sentinel for unrecognized inputs; and

(e) invoking a single shared pure sanitization function at three independent boundaries comprising at least the structural classifier of step (b)(iii), an on-screen render of every user-visible string field, and an export pipeline that produces both plain-text and PDF outputs.

**Claim 3 (Method — Single-Writer Atomic Persistence with Four-Assert Write Discipline).**
A computer-implemented method for persisting a deterministic publication-state commitment for an artificial-intelligence-generated text output, comprising the steps of:

(a) routing every production write of the publication-state column through a single named writer function, single-writer uniqueness being enforced as a build-time obligation by a static-analysis script that fails the build if any path other than the writer function calls the atomic-write storage method;

(b) within the atomic-write storage method and before opening a database transaction, asserting that the incoming publication state is a member of a closed four-state union and rejecting the call otherwise;

(c) within the atomic-write storage method and before opening the database transaction, asserting that the incoming publication-reason-code is a member of the per-state bucket allowed for the incoming publication state and rejecting the call otherwise;

(d) opening a single database transaction and writing, in that transaction, at least the publication-state column, the publication-reason-code column, an advisory-reason text column, a withhold-reason text column, a final-answer text column, a session-status column, a finalization-status column, an output-status column, and a JSON-typed embedded mirror envelope;

(e) within the same database transaction, asserting that the resulting triple of session-status, finalization-status, and output-status is a canonical legal tuple per a state-machine table and rolling back otherwise; and

(f) within the same database transaction and after writing the publication-state column, asserting that the embedded mirror envelope's publication-state field agrees with the canonical column just written and rolling back otherwise.

**Claim 4 (Method — Cross-Surface Consistency Through Single Coercion Site).**
A computer-implemented method for enforcing cross-surface consistency in display of an artificial-intelligence run's publication state, comprising the steps of:

(a) declaring a single text column on a single database row as the canonical source of truth for the run's publication state;

(b) defining a single shared pure coercion function that folds raw values from the canonical column into a closed four-state union for known canonical values, folds one or more named legacy aliases to a specific non-certified value of the union, and returns a typed `"unknown"` sentinel for any value not otherwise recognized, the function's return type widened to include the sentinel;

(c) requiring at least a live view endpoint and a polling status endpoint to read the canonical column and route the read through the single shared pure coercion function of step (b), and requiring at least a plain-text export endpoint and a PDF export endpoint to consume the same persisted row through a typed artifact document whose publication-state label is rendered via a single shared locked label-mapping table, such that all four read surfaces present the same publication state for the same row;

(d) when an embedded mirror copy of the publication state on the same row disagrees with the canonical column, deferring to the column by code-enforced reconciliation rather than by silent merge; and

(e) consuming the typed `"unknown"` sentinel through downstream type-system branches so that no read surface silently coerces an unrecognized value into the certified state of the union.

**Claim 5 (Method — Multi-Boundary Output Sanitization with Coercion Feedback).**
A method for blocking leakage of internal scaffolding artifacts from an artificial-intelligence-generated output to a user, comprising the steps of:

(a) defining a single pure sanitization function configured to (i) strip every comment-style marker of the form `<!-- BLOCK_NAME -->` and `<!-- /BLOCK_NAME -->` where NAME is composed of upper-case letters, digits, and underscores, (ii) strip a fixed list of model framing tokens, (iii) strip Unicode replacement characters, and (iv) repair trailing repeated-character runs;

(b) invoking the sanitization function at a structural classifier boundary upstream of a deterministic publication-state resolver, so that a string composed only of internal scaffolding markers is structurally classified as empty and routed away from a certified publication state;

(c) invoking the same sanitization function at an on-screen render boundary so that each user-visible string field of a typed artifact document is sanitized at render time;

(d) invoking the same sanitization function at an export boundary so that every user-visible string field of the typed artifact document — including a metadata footer field — is sanitized before either plain-text bytes or PDF bytes are emitted to the user; and

(e) when a typed artifact contract validator detects a structural or vocabulary violation in the document, emitting one or more coercion flags consumed by the deterministic publication-state resolver as blocking-validator signals such that a document failing its own contract cannot reach the certified publication state.

**Claim 6 (Computer-Readable Storage Medium).**
A non-transitory computer-readable storage medium storing instructions that, when executed by one or more processors, cause the one or more processors to perform the method of any of Claims 2 through 5.

## Dependent Claims — Pillar 1 (Deterministic Resolution)

**Claim 7.** The system of Claim 1, wherein the resolver of (b) is implemented as a pure function with no side effects, the resolver not invoking the upstream artificial-intelligence reasoning pipeline, not writing to storage, and not consulting external state, such that identical inputs produce identical envelopes.

**Claim 8.** The system of Claim 1, wherein the structural classification of the user input is performed by a pure classifier function that, when the user input matches one of a fixed set of vague-decision-prompt patterns, structurally forecloses the certified publication state regardless of the candidate answer's content.

**Claim 9.** The system of Claim 1, wherein the resolver of (b) further provides a recovery constructor that produces a guaranteed-failed envelope with a fixed user-visible failure-envelope final-answer string, the recovery constructor being callable when the resolver itself throws.

**Claim 10.** The system of Claim 1, wherein the envelope produced by the resolver of (b) carries (i) a validation-result field derived strictly from the publication state by a pure mapping function and (ii) a banner-title and banner-summary derived strictly from the publication state by a locked mapping table, such that no envelope can present a publication state inconsistent with its derived display fields.

**Claim 11.** The method of Claim 2, wherein the route for unresolved cross-phase contradictions of step (b)(ix) is ordered ahead of the partial-grounding route of step (b)(x) and ahead of the otherwise-certified tail of step (b)(xi), and wherein an unresolved contradiction is never demoted to the advisory state by any other rung.

## Dependent Claims — Pillar 2 (Single-Writer Persistence Chokepoint)

**Claim 12.** The system of Claim 1, wherein the build-time static-analysis script of (c) statically scans the production source tree by regular expression and fails the build if any production path other than the single named writer function calls the atomic-write storage method, except for one or more enumerated non-terminal-progress writers each guarded by a per-call schema validator that throws synchronously when invoked with any value belonging to the terminal-status set.

**Claim 13.** The system of Claim 1, wherein the closed-vocabulary publication-reason-code of (d2) is partitioned into per-state buckets comprising at least a withheld bucket, an advisory bucket, and singleton certified and runtime-failure codes, and wherein a self-check executed at module load verifies that every per-state bucket entry is also a member of a global allowlist.

**Claim 14.** The method of Claim 3, further comprising, prior to step (b), passing the candidate answer and every user-visible string of the resolver-produced envelope through the sanitization function of Claim 5(a), so that the persisted final-answer is the sanitized form even when the unsanitized form was non-empty.

**Claim 15.** The method of Claim 3, wherein the writer function and the atomic-write storage method are also called by one or more background recovery workers configured to detect rows that have remained in a non-terminal state past a configured soft window and to write them, through the same single named writer function, into the failed publication state with a coherent reason, such that the four-state taxonomy is exhaustive in practice.

**Claim 16.** The method of Claim 15, wherein the recovery workers comprise at least a first worker configured to detect any non-terminal session inactive for at least a configured number of minutes and to terminate it, and a second worker configured to detect sessions stuck specifically in a finalizing state with no synthesized output and to terminate them with a finalization-stall reason that includes the stall duration.

## Dependent Claims — Pillar 3 (Canonical Source of Truth)

**Claim 17.** The system of Claim 1, wherein the atomic-write storage method writes, within the same database transaction, at least an internal-terminal-state field, a finalization-status field, an output-status field, and a target-status field, each derived from the publication state by a fixed mapping, such that the loose status columns cannot disagree with the canonical publication-state column.

**Claim 18.** The system of Claim 1, further comprising a separate detection pathway, distinct from the in-transaction mirror-drift assert of (d4), configured to detect mirror-state disagreements arising on rows being read or amended outside the atomic-write storage method, the separate detection pathway dispatching an audit alert when such an out-of-transaction disagreement is observed.

**Claim 19.** The method of Claim 3, wherein the JSON-typed embedded mirror envelope of step (d) carries at least a copy of the publication state, a copy of the publication-reason-code, a copy of a derived validation-result field, and a copy of a derived delivery-state field, all of which are reconciled column-wins against the canonical publication-state column on any future read.

## Dependent Claims — Pillar 4 (Cross-Surface Consistency)

**Claim 20.** The system of Claim 1, wherein the single shared pure coercion function of (f) is imported by source-code reference from a single shared module by both the live view endpoint and the polling status endpoint of (g), the imported reference being the same function object.

**Claim 21.** The system of Claim 1, wherein the typed `"unknown"` sentinel returned by the coercion function of (f) is propagated through a public-payload type whose publication-state field has a type-union of the four canonical values and the sentinel, such that a downstream display branch that fails to handle the sentinel fails the type check at compile time rather than producing a run-time silent coercion.

**Claim 22.** The system of Claim 1, further comprising a bimodal projector that dispatches on a single discriminator comprising presence of a decoded typed envelope, the projector returning a payload populated entirely from the typed envelope when the discriminator is true and a payload populated entirely from a legacy column-only fallback when the discriminator is false, the projector never blending fields from both sources for the same row.

**Claim 23.** The method of Claim 4, wherein the live view endpoint and the polling status endpoint of step (c) display the same publication-state label for any given row at the same point in time because both surfaces route their coercion through the same shared pure function, and wherein the plain-text export endpoint and the PDF export endpoint display the same publication-state label for the same canonical state because both surfaces consume the same shared locked label-mapping table.

## Dependent Claims — Pillar 5 (Multi-Layer Sanitization)

**Claim 24.** The method of Claim 5, wherein the typed artifact document of step (c) comprises six fixed sections in fixed order, the six sections being an Executive Verdict, a Confidence-and-Trust section, a Core Answer, a Decision-Action Guidance section, a Supporting-Proof section, and an Export section, the section order being locked by a constant.

**Claim 25.** The method of Claim 5, wherein the typed artifact contract validator of step (e) walks the typed artifact document and accumulates violations against (i) per-section sentence and word caps, (ii) a banned-internal-vocabulary list, (iii) a banned-language list, (iv) a Tier-1 hedging list, and (v) a positive-direct-command-verb list applicable to the Decision-Action Guidance section, and emits two coercion flags `forceAdvisory` and `forceWithhold` that, when set, force a downgrade of the publication state from certified to advisory or from advisory to withheld respectively.

**Claim 26.** The method of Claim 5, wherein the sanitization function is idempotent, such that repeated application to a sanitized string returns the same sanitized string, the idempotence being verified by an automated regression test executed on every build.

**Claim 27.** The method of Claim 5, wherein the export boundary of step (d) sanitizes a metadata footer of the typed artifact document, the metadata footer comprising at least a run identifier, a verification identifier, a generation timestamp, and a route family identifier, the metadata footer being sanitized with the same pure function that sanitizes the body of the document.

**Claim 28.** The method of Claim 5, wherein the sanitization function additionally provides a content-trim mode in which, when corruption indicators survive a first repair pass and a safe sentence boundary exists past a minimum-keep-character threshold, the answer is trimmed back to that boundary, and wherein, when no safe boundary exists or the surviving prefix is shorter than the threshold, the answer is replaced with a fixed advisory string identifying the corruption rather than published in degraded form.

## Dependent Claims — Cross-Pillar Integration

**Claim 29.** The system of Claim 1, wherein the artifact-contract coercion flags of Claim 25 are received by the resolver of (b) at its blocking-validator rungs, such that a typed artifact document that fails its own structural contract structurally cannot reach the certified publication state on any production run.

**Claim 30.** The method of Claim 2, wherein the upstream artificial-intelligence reasoning pipeline of step (a) is replaceable, the resolver, the writer, the storage method, the coercion function, and the sanitization function being independent of the identity of the language model, the prompt strategy, and the reasoning architecture upstream, such that substitution of one model or one provider for another does not alter the structural commitments of the method to the user.

---

# ALTERNATIVE EMBODIMENTS

[0062] In an alternative embodiment, the upstream artificial-intelligence reasoning pipeline is supplied by any one of a plurality of providers — for example, an OpenAI model, an Anthropic model, a Google model, a self-hosted open-weights model, or any other provider that returns text — without modification of the resolver, the writer, the storage method, the coercion function, or the sanitizer. Producer-layer independence is structural to the invention.

[0063] In an alternative embodiment, the persistent storage layer is implemented on a relational database other than PostgreSQL — for example, MySQL or SQLite — with the only requirements being support for atomic single-row transactions and a JSON-typed column for the embedded mirror envelope. The single-writer chokepoint, the four write-discipline asserts, and the canonical-column source-of-truth contract are preserved across this substitution.

[0064] In an alternative embodiment, the persistent storage layer is implemented as a key-value store with row-level transactions — for example, FoundationDB or DynamoDB with conditional writes — in which the loose columns are realized as fields of a single document and the embedded mirror envelope is realized as a sub-document of the same document. The atomicity, the four asserts, and the column-wins reconciliation are preserved through the store's conditional-write primitives.

[0065] In an alternative embodiment, the export pipeline emits formats other than plain text and PDF — for example, structured JSON, HTML, RTF, DOCX, or EPUB — with each renderer first calling the same `sanitizeArtifactDocument` function before emitting bytes, and rendering the publication-state label via the same shared locked label-mapping table.

[0066] In an alternative embodiment, the live view endpoint is omitted and the only user-facing surfaces are downloadable exports. The single-writer, single-coercion, and three-boundary-sanitization guarantees are preserved, with the on-screen render boundary collapsed onto the export boundary.

[0067] In an alternative embodiment, the closed-vocabulary publication-reason-code enum is extended with additional reason codes — for example, codes specific to a new validator family — by adding entries both to the global allowlist and to the relevant per-state bucket. The module-load self-check of Claim 13 prevents the two from drifting.

[0068] In an alternative embodiment, the recovery workers run on a separate scheduled job runner — for example, a cron container or a workflow scheduler — rather than from the main process boot. The single-writer property is preserved because the workers continue to call the same `persistTerminalOutcome` function.

[0069] In an alternative embodiment, the on-screen render boundary employs a tone-adapter wrapper component that applies one of a plurality of CSS classes around user-visible text. The tone-adapter wrapper is independent of the publication-state machinery, and the publication-state machinery operates without the wrapper.

---

# DESIGN-AROUND RESISTANCE

[0070] **Pillar 1 — four-state taxonomy and ladder.** A competitor electing to use only three states is forced to either silently coerce failed runs into withheld (losing the operator-side ability to distinguish a held-back answer from a crashed run) or introduce a fifth limbo state that the recovery sweeps of Section 8 are specifically designed to prevent. The fixed precedence ladder is a totally-ordered relation over heterogeneous failure modes; reproducing the same user-visible behavior requires modeling all rungs in the same order with the same short-circuit semantics. A competitor that scores signals into one composite verdict has a different system: theirs cannot guarantee that, e.g., a hard safety refusal is not silently down-classified to advisory because a soft validator passed.

[0071] **Pillar 2 — single-writer chokepoint.** A competitor that allows multiple call sites to write the canonical publication-state column directly cannot rule out the failure mode in which a late-arriving validator silently upgrades an advisory row to certified. The four write-discipline asserts are independent: a competitor that implements three of the four still admits the fourth class of malformed write. The CI single-caller guard converts an architectural-discipline preference into a build-time obligation; a competitor that maintains single-writer discipline only by code review is one merge away from regression.

[0072] **Pillar 3 — canonical column as source of truth.** A competitor that treats the embedded mirror envelope as the source of truth — or that lazily merges column and mirror at read time — cannot defeat the W4 mirror-drift assert and cannot guarantee that the column the operator sees in the database matches the value the user sees in the UI. The column-wins reconciliation closes the residual case in which a stale or partial mirror would otherwise overwrite the canonical value.

[0073] **Pillar 4 — single coercion site and label table.** A competitor that implements two surfaces with two coercion paths cannot guarantee the badge agrees on every row. The typed `"unknown"` sentinel is the structural fail-safe: a competitor whose unknown-value handling defaults to one of the four states — rather than returning a typed sentinel that downstream renderers must explicitly handle — loses the type-system protection against a forgotten downstream branch coercing the unknown value into a certified verdict. Likewise, a competitor that hand-codes label strings in each export format cannot guarantee identical labels across formats; the shared locked label table eliminates the failure mode.

[0074] **Pillar 5 — three-boundary sanitizer.** A competitor that sanitizes only at render leaks markers into exports. A competitor that sanitizes only at export leaks markers into the live UI. A competitor that sanitizes only at the classifier leaks markers everywhere. Each of the three boundaries blocks a distinct failure mode. The export-side regression test described in paragraph [0058](c) inspects both raw bytes and extracted text from a real PDF buffer to lock the export-boundary case.

[0075] **Cross-pillar integration.** Partial replication of any one pillar without the others fails. A competitor copying only the four-state taxonomy without the single-writer chokepoint observes that downstream code paths overwrite the persisted state. A competitor copying only the sanitizer without the three-boundary invocation observes that marker leakage migrates to whichever boundary remains unguarded. A competitor copying only the artifact contract without feeding its violations back into the resolver observes verdicts that present as certified while violating their own banned-vocabulary rules. A competitor copying only the coercion site without canonical-column source-of-truth treatment observes that the embedded mirror and the column drift apart over time. The integrated combination is what makes the enforcement layer enforceable; any one mechanism in isolation is widely known and individually defeasible.

---

# WHAT IS NOT CLAIMED

[0076] The invention does not claim, and is not intended to cover, the following subject matter:

(a) **The upstream artificial-intelligence reasoning pipeline that produces the candidate answer** — including the specific reasoning architecture, retrieval pipeline, validator implementations, scoring functions, prompt-engineering patterns, or phase progressions. The enforcement layer disclosed herein operates on the candidate answer and structured signals; the upstream pipeline that produces them is treated as an interchangeable producer and is out of scope.

(b) **The artificial intelligence language model itself** — including the model's identity, its weights, its provider, its training corpus, its sampling parameters, or its inference architecture. The enforcement layer is operable over any model that returns text.

(c) **Decision-making by the system about correctness, truthfulness, or factual accuracy of the AI-generated content.** The system commits to a specific publication state and exposes that commitment consistently and durably; it does not assert that a certified output is correct in fact. The classification performed by the resolver is a structural classification of the system's *protocol completion*, not an epistemic judgment about the answer.

(d) **User-interface styling and visual design** — including specific color palettes, typography choices, animation behaviors, icon selections, and component-library layouts. The visual presentation of the publication-state label and the user-facing explanation is one of many possible presentations of the same underlying enforcement layer; the invention's structural commitments are independent of the visual design.

(e) **Generic invocation of large language models** — including the act of sending a request to a model API, awaiting a response, parsing a streaming response, or handling rate limits.

(f) **Test frameworks and testing infrastructure** — including the specific use of vitest, jsdom, or any particular assertion library. The reduction-to-practice evidence in Section 9 references these tools as artifacts of the disclosed embodiment, not as elements of the claimed invention.

(g) **Authentication, authorization, billing, account management, and history listings** — these are standard operational concerns and not part of the claimed enforcement layer.

(h) **Subject matter already on the prior priority date.** The hash-chain step integrity module, the decision-certificate generator, the route-family registry, the execution governor, the IDM gate, and the multi-provider abstraction layer are subject matter of the parent utility application identified in the FIELD section and are not the subject of new claims herein. Their priority on the parent utility application's filing date is preserved.

(i) **Subject matter not present in the disclosed embodiment.** A codified TC1–TC8 tone-code vocabulary; a specific affective-marker density threshold; and a "reflective" tone-adaptation branch that depends on fields not presently exposed by the public view payload — these are not claimed because the disclosed embodiment does not currently realize them. Tone *adaptation* via a wrapper component is described as an alternative embodiment in paragraph [0069] but is not necessary to any claim.

(j) **Any framing of the system as performing emotional cognition or as exhibiting decision-making.** The enforcement layer is a deterministic structural-classification and persistence mechanism. Framings to the contrary are not adopted herein and are not the subject of any claim.

---

# ABSTRACT

A computer-implemented enforcement layer for releasing artificial-intelligence-generated text to a user under a structurally enforced publication taxonomy. The enforcement layer is composable over any upstream AI reasoning pipeline and is independent of model identity, prompt strategy, and reasoning architecture. After the upstream pipeline produces a candidate text answer with associated signals, a pure deterministic resolver maps the run into exactly one of four publication states — certified, advisory, withheld, or failed — by walking a fixed precedence ladder over runtime errors, hard-safety refusals, structural input classification, blocking-validator severities, trust-degradation, unresolved cross-phase contradictions, and partial grounding, with the first matching rung short-circuiting all later rungs. The chosen state and a closed-vocabulary reason code are persisted to a single canonical database column on a single row in a single atomic transaction through a single named writer function whose single-caller property is enforced as a build-time obligation by an automated static-analysis script. The atomic-write storage method enforces four orthogonal write-discipline asserts: a publication-state whitelist, a reason-code/state bucket compatibility check, a canonical-tuple check on session-status, finalization-status, and output-status, and an in-transaction reconciliation that rolls back any disagreement between the canonical column and an embedded mirror envelope on the same row. A live view endpoint and a polling status endpoint both read the canonical column through the same single shared pure coercion function, which returns the four canonical values for known inputs and a typed `"unknown"` sentinel for anything else, the sentinel widening the function's return type so that downstream code paths must handle it explicitly through the type system. Plain-text and PDF export endpoints consume the same persisted row via a typed artifact document and a single shared locked label-mapping table, so all four read surfaces present the same publication state for the same row. A single pure sanitization function strips internal `<!-- BLOCK_NAME -->` scaffolding markers and repairs upstream corruption forms, and is invoked at three independent boundaries: the structural classifier (so a marker-only string is classified empty and routed away from certification), the on-screen render of every user-visible field, and the export pipeline that produces both plain-text and PDF outputs. A typed six-section artifact contract validator emits coercion flags that feed back into the resolver's blocking-validator rungs, so that a document that fails its own contract structurally cannot certify. Background recovery workers route stuck rows through the same chokepoint into the failed state, making the four-state taxonomy exhaustive in practice.
