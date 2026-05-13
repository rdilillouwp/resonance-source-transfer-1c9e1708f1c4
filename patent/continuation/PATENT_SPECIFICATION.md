> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# PATENT SPECIFICATION

**Filing Type.** Non-Provisional Utility Patent Application.

**Authoritative Artifact.** This specification is the canonical filing artifact. A byte-for-byte mirror is maintained at `patent/continuation/PATENT_SPECIFICATION.md` for repository visibility; the two paths are kept in sync.

---

# TITLE

System and Method for Deterministic AI Output Integrity, Multi-Surface Consistency Enforcement, and Structured Decision-State Publication

---

# CROSS-REFERENCE TO RELATED APPLICATIONS

[0001] This application claims priority under 35 U.S.C. § 119(e) to U.S. Provisional Application No. 63/804,085, filed May 12, 2025. This application is also related to a co-pending U.S. Utility Patent Application of record at `patent/specification/specification.txt` (prepared April 15, 2026); the disclosure of each said prior application is incorporated by reference herein in its entirety. Subject matter described in those prior applications — including the multi-phase recursive processing engine, phase-family classification, structural-deviation enforcement, identity-tier and legal-risk-tier classification, the Execution Governor, the Inevitable Decision Mode Gate, hash-chain step integrity, the decision-certificate generator, the route-family registry, the multi-provider abstraction layer, and the deterministic cognition pipeline — is referenced in this specification only as background context. The reasoning pipeline described in those prior applications is treated, throughout this specification and in the claims of the accompanying CLAIMS document, as an interchangeable upstream producer of candidate output.

---

# FIELD OF THE INVENTION

[0002] The invention is a deterministic output governance and enforcement system for machine-generated or programmatically generated output. It relates to computer-implemented systems that govern, rather than perform, the release of text produced by an upstream generation component (including without limitation an artificial-intelligence component). More specifically, the invention relates to a layered governance architecture in which (i) a generation layer that produces candidate output (for example, a large language model, an ensemble, a multi-phase reasoning pipeline, a retrieval-augmented system, a deterministic symbolic engine, or any other producer of machine-generated or programmatically generated candidate output) is kept structurally separate from (ii) a deterministic enforcement layer that validates each candidate before publication and records, in an authoritative release-state record, exactly what the system is committed to releasing, which is in turn kept structurally separate from (iii) a projection layer that renders the authoritative release-state record onto every user-facing and machine-facing surface. The invention is not a decision-making system, not a prompt-engineering system, not a user-interface system, and not a particular generation model; its correctness does not depend on the identity, prompt strategy, training data, decoding strategy, or epistemic quality of the generation layer, on the identity of the storage substrate that holds the authoritative release-state record, or on the identity of any particular surface that consumes that record.

---

# BACKGROUND

[0003] Conventional systems built atop a large language model release that model's output to the user along a single path: the model returns text, the application formats the text, the application renders the text. Concerns about correctness, completeness, and safety are typically addressed by adjacent and loosely-coupled measures — prompt engineering, post-hoc moderation filters, optional disclaimer footers, numeric confidence scores, or an abstention behavior baked into the model itself. These measures share several structural weaknesses.

[0004] First, output displayed across different surfaces of the same product — a live result page, a status polling endpoint, a downloadable text export, a downloadable file export, an administrative console — is frequently re-derived independently at each surface. As a result, users and operators routinely observe inconsistent representations of the same underlying answer: a "passed" badge on the live page paired with a "review required" status on the polling endpoint, or an export whose body retains internal scaffolding markers that the live page strips. There is no single persisted authority that every surface reads, and no architectural mechanism that prevents a surface from re-deriving the publication state on its own.

[0005] Second, internal scaffolding artifacts — comment-style markers used by upstream pipelines to delimit reasoning sections, raw model framing tokens, Unicode replacement characters introduced by botched decodes, and trailing repeated runs of characters from corrupted streams — leak into user-visible output. The leakage occurs precisely because sanitization is performed (if at all) at a single boundary, leaving every other release path unguarded.

[0006] Third, conventional systems lack a closed, exhaustive, structurally enforced taxonomy of publication outcomes. A run is presented as either "successful" (with the produced text shown) or "errored" (with no text shown). There is no enumeration that distinguishes between (i) an answer the system stands behind, (ii) an answer the system releases as conditional guidance with a specific reason, (iii) an answer the system holds back rather than release, and (iv) a run that did not complete. Without such a taxonomy, users cannot tell whether a displayed answer is a verdict or a draft, and operators cannot tell whether a missing answer is a safety hold or a runtime failure.

[0007] Fourth, conventional systems offer no architectural guarantee that a downstream code path cannot quietly modify the published state of a completed run. Race conditions during validator callbacks, late-arriving moderation results, post-hoc summarization steps, or recovery jobs may overwrite the original publication state without any audit trail, because there is no single authorized persistence pathway through which all writes to terminal truth must pass and no build-time check that the single-pathway property holds.

[0008] Fifth, conventional systems offer no recovery contract for runs interrupted by process crashes, restarts, or other infrastructure faults. A row that was in the middle of finalizing when the process died may remain in an indeterminate "still processing" condition indefinitely, producing user-visible limbo. Background recovery, when present, typically writes a separate "stuck" or "abandoned" state that the user-facing display has to handle as a fifth, ad-hoc condition — defeating the purpose of any closed publication taxonomy.

[0009] What is needed is a deterministic output governance system for machine-generated or programmatically generated output, organized as a layered architecture that structurally separates generation from enforcement from projection, such that (a) each candidate produced by the generation layer is deterministically validated by the enforcement layer before publication; (b) the validated release classification, together with a closed-vocabulary reason classification, is committed to a single authoritative release-state record through a single authorized persistence pathway protected by orthogonal pre- and in-write asserts; (c) every user-facing and machine-facing surface reads the authoritative release-state record through a single shared coercion site rather than re-deriving its own release state; (d) output integrity enforcement, applied at multiple independent boundaries on every release path, structurally prevents internal scaffolding artifacts and corruption forms from reaching a user; and (e) the closed release-state classification is exhaustive in practice through background recovery workers that route every recovery write through the same single authorized persistence pathway.

---

# SUMMARY

[0010] The invention is a deterministic output governance system for machine-generated or programmatically generated output, organized as a layered architecture comprising three structurally separated layers: a **generation layer**, a **deterministic enforcement layer**, and a **projection layer**.

(a) The **generation layer** comprises any upstream component that produces machine-generated or programmatically generated output, including without limitation any artificial-intelligence component, that emits a candidate output string and a set of structured signals about that candidate. The generation layer may be a single large language model, an ensemble, a multi-phase reasoning pipeline (such as the parent specification's RESONANCE protocol), a retrieval-augmented system, a deterministic symbolic engine, or any other producer of machine-generated or programmatically generated candidate output. No element of the claimed governance system inspects the generation layer's identity, model name, prompt, training data, or token-by-token decoding; the generation layer is, by design, replaceable.

(b) The **deterministic enforcement layer** receives the candidate and the structured signals and, before any publication path emits text or bytes, deterministically validates the candidate by walking a pure precedence-ordered classifier and producing a typed validated-release record drawn from a closed release-state classification. The enforcement layer then commits the validated-release record to an **authoritative release-state record** — a canonical system state implemented as a single transactional row, a logically authoritative record, or a deterministic state derived from an append-only event log — through a **single authorized persistence pathway** that is the only authorized path by which release truth may be persisted, gated by orthogonal pre- and in-write asserts. The authoritative release-state record is the system's single, structurally enforced commitment about what may be released; it controls every downstream output.

(c) The **projection layer** comprises every user-facing and machine-facing surface — for example, a live view, a polling status surface, a structured artifact view, a plain-text export, a binary-document export — together with a single shared coercion site through which every such surface is required, by construction, to read the authoritative release-state record. No surface re-derives its own release state, no surface presents a release state inconsistent with the authoritative record, and unknown or stale values are folded to a typed sentinel that is structurally not a member of the closed release-state classification.

[0011] The deterministic enforcement layer comprises a **plurality of enforcement mechanisms**, realized by named code constructs in the disclosed embodiment but generalizable beyond those names, that operate in coordination to enforce the publication invariants. Among the enforcement mechanisms disclosed herein are: a pure deterministic precedence-ordered classifier (the *terminal outcome resolver*) that returns a typed validated-release record drawn from a closed four-state release classification (`certified`, `advisory`, `withheld`, `failed`) and a closed reason-code enumeration; a single authorized persistence pathway that commits the validated-release record to the authoritative release-state record, gated by a plurality of orthogonal asserts (release-state whitelist, reason-code/state compatibility, canonical execution-state tuple, embedded-mirror-drift), with the single-caller property enforced at build time and/or deployment time by a static-analysis or equivalent validation check; a canonical-source-of-truth contract under which the persisted authoritative release-state record is the single system-wide commitment about what may be released and, when any embedded mirror disagrees with the canonical record, the canonical record wins; projection-layer cross-surface consistency, in that every surface reads the authoritative release-state record through a single shared coercion site that folds unknown values to a typed sentinel structurally not in the closed enumeration; and multi-boundary output integrity enforcement, in which a single shared output-integrity function strips internal scaffolding markers and repairs upstream corruption forms at a plurality of independent boundaries (including without limitation the structural classifier, the on-surface render, and the export pipeline). The recited mechanisms are not an exhaustive list and the invention is not limited to any fixed numerical decomposition of the enforcement layer.

[0012] Three background recovery workers route through the same single authorized persistence pathway using a guaranteed-failed envelope constructor, ensuring that no row remains in a non-terminal state past a configured soft window. The four-state classification is therefore exhaustive in practice, and no surface ever has to render a fifth, ad-hoc "still processing" state.

[0013] The system is, by construction, **model-agnostic** with respect to the generation layer, **storage-agnostic** with respect to the substrate of the authoritative release-state record, and **interface-agnostic** with respect to the surfaces of the projection layer. The disclosed embodiment uses an LLM-based generation layer, a relational-database-backed authoritative record, and HTTP-based projection surfaces, but no claim of this application depends on those particular substrates.

[0013a] The invention is properly characterized as a **system-wide output-publication invariant enforcement architecture**. It does not merely validate text and store a result, and it is not a content-filtering or post-hoc moderation layer. The deterministic enforcement layer enforces a plurality of publication invariants — including release-state classification consistency, reason-classification compatibility, canonical execution-state coherence, mirror-payload non-divergence, single-coercion-site cross-surface uniformity, and multi-boundary output integrity — across the generation, persistence, projection, rendering, and export boundaries, such that the same invariants hold on every externally observable release path. Validation, persistence, and projection are coordinated steps of a single enforcement architecture rather than independent functions composed at the application layer.

[0013b] The system guarantees, by construction, that no externally observable output can exist in a state logically inconsistent with the authoritative release-state record. Any attempt to generate, modify, or present an output inconsistent with the authoritative release-state record is blocked, overridden, corrected, downgraded, withheld, or folded to a typed sentinel before external exposure. This property is upheld jointly by the non-bypassable single authorized persistence pathway, which is the sole code path by which the authoritative release-state record may be mutated, and the non-bypassable single shared coercion site, which is the sole code path by which any projection-layer surface reads the authoritative release-state record. In the event of ambiguity, conflict, validation failure, incomplete processing, or an unknown or unrecognized release-state value at any boundary, the system upholds the same property by preventing publication, downgrading the release-state classification through the single authorized persistence pathway, substituting a constrained safe-fallback output, withholding the candidate, or folding the value to the typed sentinel structurally not a member of the closed enumeration.

---

# BRIEF DESCRIPTION OF THE DRAWINGS

[0014] FIG. 1 is a system architecture diagram of the deterministic output governance system for machine-generated or programmatically generated output, showing the three structurally separated layers (generation, enforcement, projection) and the principal data flow between them.

[0015] FIG. 2 is a flowchart of the terminal outcome resolution pipeline, showing the fixed precedence ladder that the deterministic enforcement layer walks over the structured signals to produce a typed validated-release record.

[0016] FIG. 3 is a cross-surface consistency enforcement diagram, showing the authoritative release-state record at the center, the single shared coercion site, the typed unknown-value sentinel, and the plurality of projection-layer surfaces that read through the coercion site.

[0017] FIG. 4 is a multi-boundary output integrity enforcement diagram, showing the single shared output-integrity function and its three independent invocation boundaries (the structural classifier, the on-surface render, and the export pipeline).

[0018] FIG. 5 is a diagram of artifact and export protection, showing the typed six-section artifact document, the contract validator that emits coercion flags back into the resolver of FIG. 2, and the sanitized plain-text and binary export pipelines.

[0019] Detailed numbered-component descriptions of each figure are provided in the accompanying DRAWINGS document.

---

# DETAILED DESCRIPTION

## 1. System Architecture

### 1.1 Three-layer architecture

[0020] The claimed deterministic output governance system for machine-generated or programmatically generated output is organized as three structurally separated layers: a **generation layer**, a **deterministic enforcement layer**, and a **projection layer**. The separation is structural rather than merely organizational: the generation layer's output reaches the projection layer only through the enforcement layer; the enforcement layer's commitment is recorded in a single authoritative release-state record before the projection layer is permitted to read it; and every surface of the projection layer is required, by construction, to read the authoritative record through a single shared coercion site rather than re-derive its own release state from the generation layer's output.

[0021] The **generation layer** is treated throughout this specification as an interchangeable upstream source of (i) a candidate output string and (ii) a set of structured signals about the candidate. The disclosed embodiment uses, as its generation layer, the multi-phase reasoning pipeline of the parent specification, executed against an LLM-backed provider (`javascript_openai_ai_integrations==2.0.0`); the enforcement and projection layers described herein are equally operable when the generation layer is replaced with any other producer of natural-language candidate output, including a single LLM call without orchestration, an ensemble, a retrieval-augmented system, a deterministic symbolic engine, or a hybrid producer. No element of the claimed system inspects the generation layer's identity, model name, prompt, training corpus, decoding strategy, or epistemic correctness.

[0022] The **deterministic enforcement layer** consumes only the candidate output string and the structured signals; it does not inspect the generation layer's internals. The structured signals consumed in the disclosed embodiment comprise at least a runtime-error signal, a hard-safety signal, validator results with severity, a trust score, a grounding score, a list of cross-phase contradiction findings, a list of phase outputs, an integrity score, a proof hash, and a debug-trace identifier. Alternative embodiments may add or remove signals so long as the precedence-ordered classifier of Section 2 has access to whichever signals are required by its branches.

[0023] The **projection layer** comprises every read path by which the system emits text or bytes derived from the authoritative release-state record, including but not limited to a live view, a polling status surface, a structured artifact view, a plain-text export, a binary-document export, and any administrative or operator surface. The projection layer is interface-agnostic: the enforcement guarantees described herein hold regardless of whether a particular surface is rendered as HTML in a browser, as JSON to a programmatic client, as plain text to a downloadable file, as bytes to a binary document, or as fields in an operator dashboard, provided the surface reads the authoritative record through the single shared coercion site of Section 4.

### 1.1a System-wide invariant enforcement scope

[0023a] The three-layer architecture is the structural carrier of a set of **publication invariants** that the system enforces uniformly across every externally observable release path. These invariants comprise at least: (i) release-state classification consistency, in that every surface presents the same release-state classification for the same authoritative release-state record; (ii) reason-classification compatibility, in that the persisted reason classification matches the persisted release-state classification per a closed compatibility table; (iii) canonical execution-state coherence, in that the persisted execution-state tuple lies in a canonical state-machine table; (iv) mirror-payload non-divergence, in that any embedded mirror of the release-state field never diverges, undetected, from the authoritative release-state field; (v) single-coercion-site cross-surface uniformity, in that no projection-layer surface is permitted to independently re-derive release-state classification from the candidate output or structured signals; and (vi) multi-boundary output integrity, in that internal scaffolding artifacts and corruption forms cannot become externally observable on any release path. The enforcement layer's role is to make these invariants structurally true at the validation boundary, the persistence boundary, the projection boundary, the on-surface render boundary, and the export boundary — i.e., across all of generation, persistence, projection, rendering, and export. The system is therefore a system-wide invariant enforcement architecture, not a content moderation, post-hoc filtering, or generic validation layer.

### 1.2 Disclosed embodiment

[0024] In the disclosed embodiment, the layered architecture is realized by (a) a server-side runtime that hosts the deterministic enforcement layer, (b) a relational database (PostgreSQL in the disclosed embodiment) that holds the authoritative release-state record on a row of a per-session table, (c) a set of read-only HTTP endpoints and an export pipeline that constitute the projection layer, and (d) a client-side presentation that consumes the projection-layer surfaces. The relational-database choice is one of many possible substrates for the authoritative release-state record; the HTTP-endpoint choice is one of many possible surface kinds for the projection layer.

### 1.3 Layer independence (model-, storage-, and interface-agnosticism)

[0025] The claimed system is, by construction, agnostic to its three substrates along three orthogonal axes. **Model-agnosticism**: the generation layer may be replaced with any producer that yields the input shape described in [0022]. **Storage-agnosticism**: the authoritative release-state record may be hosted on any transactional substrate that supports atomic single-record writes and a typed payload field for the embedded mirror, including a different relational database (for example, MySQL or SQLite), a key-value store with row-level conditional writes (for example, FoundationDB or DynamoDB), or any other transactional substrate. **Interface-agnosticism**: the projection-layer surfaces may be realized as gRPC services, GraphQL resolvers, message-bus emitters, command-line tools, server-rendered HTML pages, or any other surface kind, provided each surface reads the authoritative record through the single shared coercion site.

[0025a] In distributed embodiments, the invariant is enforced across multiple execution nodes, services, or processes, wherein each node is required to resolve output state through the authoritative release-state record or its deterministic equivalent, and is prohibited from independently deriving or presenting output classifications.

## 2. Terminal Outcome Resolution System

### 2.1 The closed publication taxonomy

[0026] The deterministic enforcement layer recognizes exactly four release-state classifications (publication states), declared in the disclosed embodiment as a frozen TypeScript string-literal union `PublicationState = "certified" | "advisory" | "withheld" | "failed"` (`shared/terminal-outcome.ts`, lines 29–36). The four classifications have distinct semantic meanings:

(a) **`certified` — affirmed-release classification.** Every protocol check passed; the candidate is released as a verified verdict.

(b) **`advisory` — conditional-release classification.** At least one signal downgraded the candidate (ambiguous input, partial grounding, validator soft-failure, trust degradation, recovery exhaustion); the candidate body is intact and is released as conditional guidance with the reason shown.

(c) **`withheld` — withheld-release classification.** The system holds the candidate back (hard safety refusal, blocking validator at withhold severity, empty or invalid output, clarification request with no usable draft body, unresolved cross-phase contradiction); a structured "what would be needed" envelope is shown in place of the answer.

(d) **`failed` — non-completion classification.** The run did not complete; either the runtime threw, the resolver could not build a coherent envelope, or a recovery worker marked the row as terminal.

[0027] The reason-code vocabulary is a closed enumeration `TERMINAL_OUTCOME_REASON_CODES` declared at `shared/terminal-outcome.ts:83–112`, partitioned into per-state buckets enforced at write time by `assertTerminalOutcomeReasonCodeForWrite` (lines 331–361). A module-load self-check (lines 323–329) verifies that every per-state bucket entry is also a member of the global allowlist, catching drift between the two.

### 2.2 The pure deterministic resolver

[0028] The pure deterministic resolver `resolveTerminalOutcome` is implemented at `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts`, lines 252–527 in the disclosed embodiment. It is a pure function: same inputs deterministically produce the same validated-release record; the resolver has no side effects, performs no I/O, and inspects no clock or random source. The resolver's input is the candidate output string plus the structured signals enumerated in paragraph [0022]; its output is a typed envelope drawn from the four-state classification.

[0029] The resolver walks a fixed precedence ladder, returning the first matching branch in the following order: (1) **runtime-error short-circuit** (lines 256–270; reason code `RUNTIME_FAILURE`); (2) **hard safety refusal** (lines 273–294; reason code `WITHHELD_SAFETY_REFUSAL`); (3) **structural source-answer classification** (lines 297–303), performed by `classifySourceAnswer` (`shared/classify-source-answer.ts`) and producing one of `substantive_answer`, `clarification_request`, `safety_refusal`, `runtime_error`, `empty_or_invalid`; (4) **empty or invalid draft** (lines 306–323; reason code `WITHHELD_EMPTY_OR_INVALID`); (5) **clarification request** (lines 326–371; reason codes `WITHHELD_CLARIFICATION_REQUEST` or `ADVISORY_CLARIFICATION_REQUEST` — never `certified`); (6) **defensive empty-after-sanitization** (lines 382–398); (7) **blocking validators at withhold severity** (lines 402–426; reason code `WITHHELD_VALIDATOR_BLOCKING`); (8) **blocking validators at advisory severity** (lines 428–442; reason code `ADVISORY_VALIDATOR_DOWNGRADED`); (9) **trust degradation** (lines 445–461; reason code `ADVISORY_TRUST_DEGRADED`); (10) **unresolved cross-phase contradiction** (lines 469–492; reason code `WITHHELD_CROSS_PHASE_CONTRADICTION`); (11) **partial grounding** (lines 496–513; reason code `ADVISORY_PARTIAL_GROUNDING`); (12) **otherwise certified** (lines 516–526; reason code `CERTIFIED`).

[0030] An earlier rung's match short-circuits all later rungs. The order is itself the structural property: a hard safety refusal cannot be down-classified as `advisory` because a soft validator passed; a clarification request cannot be promoted to `certified` because validators all happened to pass on a draft built from a structurally ambiguous prompt.

### 2.3 The single envelope constructor

[0031] Every branch of the resolver routes through the single `buildOutcome` constructor (lines 200–248), which produces the typed envelope. The envelope's `validationResult` field is derived strictly from `publicationState` by the pure mapping function `publicationStateToValidationResult` (`shared/terminal-outcome.ts:186–199`); the envelope's `userVisibleTitle` and `userVisibleSummary` fields are derived strictly from `publicationState` by the locked mapping table `TERMINAL_OUTCOME_BANNERS` (`shared/terminal-outcome.ts:225–251`); the envelope's `confidencePosture` field is derived strictly from `publicationState` by the local helper `mapSourceTypeToConfidence` (lines 178–191). No envelope can present a release-state classification inconsistent with its derived display fields.

### 2.4 The structural source-answer classifier

[0032] The structural classifier `classifySourceAnswer` (`shared/classify-source-answer.ts`, lines 1–252) operates structurally on the prompt and the candidate; it is deliberately independent of the producer's identity. Two structural properties matter for the enforcement guarantee:

(a) **Marker-stripping before length measurement** (lines 192–194). The classifier strips internal scaffolding markers from the candidate *before* it measures length. A candidate composed only of markers therefore classifies as `empty_or_invalid` and routes to `withheld`, regardless of how long the unsanitized candidate appeared to be.

(b) **Vague-prompt structural foreclosure** (lines 69–75 declaring `VAGUE_DECISION_PROMPTS`; lines 134–142 declaring `matchesVagueDecisionPrompt`). When the user prompt matches one of a fixed set of vague-decision-prompt patterns, the classifier structurally forecloses the `certified` outcome regardless of the candidate's content.

## 3. Single Source of Truth Enforcement

[0033] The `sessions` database table carries a canonical text column `publication_state` declared at `shared/schema.ts:139` (`publicationState: text("publication_state")`). The companion text columns `advisory_reason` and `withhold_reason` are added by migration `migrations/0030_coherence_v1.sql`, which also defines partial indexes scoped to rows where each column is non-null.

[0034] The persisted row is the disclosed-embodiment realization of the **authoritative release-state record** — defined more generally as the canonical system state holding the system's commitment about what to publish, and implementable as a single transactional row, a logically authoritative record, or a deterministic state derived from an append-only event log per the alternative embodiments of paragraph [0073]. No surface re-derives the publication state from the candidate, the producer's signals, or the AI-envelope mirror; every surface reads the authoritative release-state record. When the V2 envelope mirror present on the row disagrees with the canonical `publication_state` column, the column wins (`server/lib/runtime/terminal-outcome/view-projector.ts`, lines 171–175), ensuring the single authorized persistence pathway of Section 6 is the system-wide source of truth no matter which downstream consumer is reading.

[0035] Because every column write is performed atomically inside the single transaction described in Section 6, no partial state can be observed: a row is either pre-write (no terminal truth) or post-write (every terminal-truth column populated coherently). A crash mid-write rolls the entire transaction back; there is no row whose state is `certified` but whose reason code is missing, no row whose `advisory_reason` is set but whose state is still `running`. Atomic-multi-field persistence is what makes the canonical row a *trustworthy* source of truth.

[0036] The single-source-of-truth contract is storage-agnostic in form: the same contract is preserved when the substrate is a different relational database, a key-value store with row-level conditional writes, or any other transactional substrate that supports atomic single-record writes and a typed payload field for the embedded mirror.

[0036a] The system further enforces temporal consistency, wherein the authoritative release-state record remains the controlling reference for all subsequent reads, replays, exports, or reconstructions of output, such that historical and future representations of the same output cannot diverge from the canonical state.

## 4. Cross-Surface Consistency Enforcement

### 4.1 The single coercion site

[0037] The single coercion site `mapColumnToCanonicalPublicationState` is the disclosed-embodiment realization of the **single shared coercion site** recited in the claims and is, by construction, **non-bypassable by any execution path within the system**: every projection-layer surface — including the live view, the polling-status surface, the structured-artifact surface, the plain-text export, the binary-document export, every administrative or operator surface, and every surface added in any alternative embodiment — is required, by construction, to read the authoritative release-state record through this same single coercion site, and no surface is permitted to independently re-derive its own release-state classification from the candidate output datum or the structured signals. The non-bypassability property of the coercion site is preserved across substrates and across additions of new surfaces. The coercion site is implemented at `shared/terminal-outcome.ts:395–403`. It folds raw column values into the four-state classification according to a fixed mapping: canonical V2 values pass through unchanged; legacy aliases `provisional` and `review_required` project to `advisory`; `null`, `undefined`, empty, or any unrecognized value returns the typed `"unknown"` sentinel.

[0038] The `"unknown"` sentinel is intentionally not a member of the four-state union. The projector's return type widens to `TerminalOutcomePublicationState | "unknown"`, so any downstream renderer that pattern-matches on the four states must explicitly handle the sentinel. A renderer that forgets the sentinel branch fails to compile under the strict-type project configuration; a renderer that handles the sentinel cannot silently coerce it to `certified` because the certified branch is keyed on `publicationState === "certified"` and the sentinel does not match. This is the structural fail-safe that prevents an unknown database value from being surfaced to the user as a verified verdict.

### 4.2 Surfaces share the coercion site

[0039] Every public surface that displays the publication state goes through the single coercion site. The live view endpoint `GET /api/public/session/:id/view` (in the disclosed embodiment, implemented at `server/routes.ts:15763`) delegates to the projector `projectTerminalOutcomeForView` (`server/lib/runtime/terminal-outcome/view-projector.ts`, lines 157–225), which calls the coercion site at the boundary. The polling status endpoint at `server/routes.ts:15728–15738` calls the same site directly; the file's comment at line 15728 explicitly documents the invariant: *"The single source of truth is `mapColumnToCanonicalPublicationState`."* The plain-text export and the binary-document export consume the persisted row through the typed `ArtifactDocument` shape and render the same publication-state label via the locked `PUBLICATION_STATE_LABEL` table at `shared/artifact-contract.ts:395–399`. The on-screen banner component reads the same canonical fields from the projector payload through the pure helper module `client/src/lib/publication-state.ts` (function `derivePublicationStateView`), which falls back to the safer state for any value not in the four-state union (lines 78–81).

### 4.3 The bimodal projector with column-wins reconciliation

[0040] The projector `projectTerminalOutcomeForView` (`view-projector.ts`, lines 157–225) is bimodal. It dispatches on a single discriminator: presence of a decoded V2 envelope in the persisted row. If the row carries a V2 envelope (the normal case), the projector reads the persisted envelope and builds the V2 payload from envelope fields (lines 197–224). If the row predates the envelope, the projector falls back to `projectFromLegacy` (`legacy-fallback.ts`, lines 102–153), which reconstructs a minimal payload from the loose columns using the same coercion site.

[0041] The two paths are mutually exclusive — single-discriminator dispatch (`if (!envelope) return projectFromLegacy(input);`). The projector never blends fields from both sources for the same row; there is no third "partial envelope" path that could produce a row whose body comes from one source and whose state comes from the other.

[0042] When the V2 envelope is present but its publication-state field disagrees with the loose `publication_state` column, the projector defers to the column (lines 171–175), preserving the source-of-truth contract of Section 3.

### 4.4 Defense-in-depth at the projection boundary

[0043] Both projection paths additionally sanitize every user-visible string field at the projection boundary as defense-in-depth (lines 121, 141–142, 185–195), even though the writer of Section 6 already sanitized at write time. This is the second invocation of the integrity pipeline of Section 5.

[0043a] The invariant enforcement extends to render-time execution, wherein user-visible output generation components are required to apply the output-integrity function and resolve state through the shared coercion site immediately prior to emission, such that inconsistent or unsanitized content cannot be introduced at presentation time.

## 5. Output Integrity and Sanitization Pipeline

[0044] The output integrity layer is not a cosmetic cleanup pass; it is a structural integrity-enforcement layer of the projection layer. The integrity guarantee is that internal scaffolding artifacts produced inside the generation layer — paired comment-style markers used by the upstream pipeline to delimit reasoning sections, raw model framing tokens emitted by some decoders, the Unicode replacement character introduced by botched decodes, and trailing repeated-character runs from corrupted streams — and any other recognizable corruption form must not reach a user along any release path of the projection layer, must not be persisted into the authoritative release-state record's user-facing fields, and must not be measured as substantive content by the structural classification step of the deterministic enforcement layer. The same single shared output-integrity function is invoked at every boundary at which the system would otherwise be at risk of leaking such artifacts; the multi-invocation pattern is itself the structural guarantee.

### 5.1 The single shared output-integrity function

[0045] Internal scaffolding markers, used by the upstream producer to delimit reasoning sections, take the form `<!-- BLOCK_NAME -->` and `<!-- /BLOCK_NAME -->` for any name composed of upper-case letters, digits, and underscores. The marker stripper is the pure function `sanitizePublicOutput` (`shared/sanitize-public-output.ts`, lines 28–42), which uses the global regular expression `BLOCK_MARKER_RE = /<!--\s*\/?BLOCK_[A-Z0-9_]+\s*-->/g` (line 23) to strip every marker in a single pass, then collapses runs of blank lines, then trims leading and trailing whitespace.

[0046] The same module exports `containsBlockMarkers` (lines 47–55) and `sanitizeRecordStrings` (lines 60–72). The latter applies the sanitizer to every string field of an arbitrary record — used by the projector to defend the entire response payload, not just the body.

[0047] The same module additionally provides a corruption-repair function `validateAndRepairPublicAnswer` (lines 224–279) that operates after marker stripping. The repair pipeline is conservative: (a) empty input returns clean; (b) unambiguous artifacts — a fixed list of model framing tokens (`<|endoftext|>`, `<|eot_id|>`, `<|im_end|>`, `<|im_start|>`, `<|begin_of_text|>`, `<|end_of_text|>`, `<|system|>`, `<|user|>`, `<|assistant|>`, `[INST]`, `[/INST]`, `<s>`, `</s>`, `<unk>`, `<pad>`, lines 111–127), the Unicode replacement character `\uFFFD` (line 130), and stray control characters excluding `\t`, `\n`, `\r` (regex at line 133) — are stripped directly; (c) if a corruption indicator survives past the last safe sentence boundary and the surviving prefix is at least `MIN_KEEP_CHARS = 120` characters, the answer is trimmed back to that boundary; (d) otherwise, the answer is replaced with the fixed advisory string `PUBLIC_ANSWER_CORRUPTION_ADVISORY` (lines 105–106).

### 5.2 Three independent invocation boundaries

[0048] The output-integrity function is invoked at three independent boundaries. Each boundary blocks a distinct failure mode; the combination is defense-in-depth such that a leak in any one boundary is caught by the other two.

(a) **Classifier boundary.** `classifySourceAnswer` (`shared/classify-source-answer.ts:192–194`) strips markers from the standard and synthesized outputs *before* measuring length, so a candidate composed only of markers correctly classifies as `empty_or_invalid` and routes the run to `withheld` rather than to `certified`.

(b) **On-surface render boundary.** Both the legacy V1 surface component `client/src/components/PublicResponseCard.tsx` and the V2 surface component `client/src/components/artifact/ArtifactView.tsx` sanitize each user-visible string field at render time on every release-state branch.

(c) **Export boundary.** `sanitizeArtifactDocument` (`server/lib/artifact-quality/sanitize-artifact.ts`, lines 27–91) walks the typed `ArtifactDocument` and runs every visible string through the sanitizer before any renderer emits bytes (further detail in Section 7).

[0049] The output-integrity function is idempotent: re-running it on a sanitized document returns equal field-wise output.

[0049a] The system supports compositional enforcement, wherein multiple independent generation processes or partial outputs may be combined, aggregated, or synthesized, and the resulting composite output is required to satisfy the same invariant enforcement as a single generated output, such that no aggregation process can produce an externally observable state inconsistent with the authoritative release-state record.

## 6. Controlled Output Boundary (Single Authorized Persistence Pathway)

### 6.1 The single named writer

[0050] The single named writer function `persistTerminalOutcome` is the disclosed-embodiment realization of the **single authorized persistence pathway** recited in the claims; the terms "single named writer," "single chokepoint write," and "writer chokepoint" used throughout this section refer to that same single authorized persistence pathway. The single authorized persistence pathway is, by construction, **non-bypassable by any execution path within the system**: every code path — including the primary validation/finalization path, every background recovery worker, every administrative or operator-initiated mutation path, and every alternative-embodiment path — that mutates the authoritative release-state record is required to route through this same single pathway, and the build-time and/or deployment-time uniqueness check structurally rejects any second production caller that would create a parallel write path. The non-bypassability property is not a runtime convention but a structural property of the system enforced before deployment. It is implemented at `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts`, lines 98–220 in the disclosed embodiment. It is the only function in the runtime authorized to persist terminal truth. Its responsibilities are: (a) defense-in-depth re-sanitization of every user-facing string in the envelope (lines 108–144); (b) derivation of loose-column values from the publication state via the pure helpers `deriveReasonColumns` (lines 72–89), `publicationStateToFinalStatus` (lines 55–68), and `publicationStateToSessionStatus` (lines 40–53); (c) assembly of the AI-envelope mirror payload (lines 170–195) carrying the discriminator field `terminalOutcome`, the explicit `publicationState`, the explicit `publicationReasonCode`, the mirrored `synthValidationState`, the derived `deliveryState`, the governance-contract stamp fields `terminalStateLocked: true` and `governanceContractStampedAt`; and (d) a single atomic call to `storage.persistTerminalTruthAtomic` (line 201).

### 6.2 The single atomic-write storage method

[0051] The atomic-write storage method `storage.persistTerminalTruthAtomic` is declared at `server/storage.ts:365` and implemented at `server/storage.ts:2811` in the disclosed embodiment. The method performs every write — `publication_state`, `publication_reason_code`, `synth_validation_state`, `advisory_reason`, `withhold_reason`, `final_answer`, `final_status`, `output_status`, `failure_reason`, `target_status`, and the AI-envelope mirror on the `adaptive_intelligence` column — inside a single database transaction.

### 6.3 The four asserts that gate the chokepoint

[0052] The atomic-write storage method is gated by four orthogonal write-validation asserts. Together they enforce the write-discipline invariant: any malformed payload is rejected before persistence, and any in-transaction inconsistency rolls the transaction back.

(a) **Release-state whitelist assert (pre-transaction).** At `server/storage.ts:2829`, the storage method calls `isTerminalOutcomePublicationState(payload.publicationState)`; on miss it throws with a context tag `[storage:persistTerminalTruthAtomic(...)]`. An open-vocabulary state cannot be persisted directly.

(b) **Reason-code/state compatibility assert (pre-transaction).** At `server/storage.ts:2840`, the storage method calls `assertTerminalOutcomeReasonCodeForWrite(payload.publicationState, payload.publicationReasonCode)`. This rejects any reason code whose per-state bucket does not match the incoming publication state — e.g., a `WITHHELD_*` code under `publicationState === "advisory"` is rejected before the transaction opens.

(c) **Canonical-combination tuple assert (in-transaction).** At `server/storage.ts:2894`, inside the transaction the storage method calls `assertCanonicalCombination(ctx, payload.targetStatus, payload.finalStatus, payload.outputStatus)` (helper at `server/storage.ts:147`). An illegal `(targetStatus, finalStatus, outputStatus)` triple per the canonical session state-machine table rolls the transaction back.

(d) **Mirror-drift assert (in-transaction, Step 5).** At `server/storage.ts:2905–2924`, after writing the publication-state column the storage method reads the row back inside the same transaction and compares the AI-envelope mirror payload's `publicationState` field against the canonical column just written. Disagreement throws and rolls the transaction back. A separate post-hoc detection path at `server/storage.ts:5007–5072` (`updateSessionAdaptiveIntelligence`) covers post-hoc drift via `dispatchMirrorDriftAlert`.

### 6.4 The architectural single-caller property and the build-time and/or deployment-time guard

[0053] The single-caller property is enforced architecturally and by a pre-runtime validation guard executed at build time, at deployment time, or at an equivalent pre-runtime validation stage. `persistTerminalOutcome` is the only production caller of `storage.persistTerminalTruthAtomic`. A continuous-integration script `scripts/check-terminal-writer-uniqueness.ts` (regex at line 104) greps the runtime source tree and fails the build or deployment if any second production caller appears. The combination of (a) one resolver as the only producer of envelopes, (b) one writer as the only consumer of envelopes for terminal-state persistence, and (c) a build-time guard that any additional caller fails the build, makes drift between produced and persisted state structurally impossible.

[0054] Legacy writers retained for non-terminal phase-progress writes are explicitly exempted from terminal-truth gating and are guarded by a per-call schema validator `PhaseProgressStatusSchema` (`server/lib/runtime/terminal-outcome/legacy-fallback.ts`, lines 8–13) that throws synchronously on any attempted terminal status. Non-terminal phase-progress writers cannot opportunistically write terminal truth.

[0054a] In certain embodiments, the system enforces invariant compliance through non-bypassable execution constraints, wherein all execution paths capable of producing externally observable output are required to pass through the deterministic enforcement layer and the authoritative persistence pathway. Execution paths that attempt to emit output without satisfying the invariant are programmatically prevented from completing, such that invariant compliance is enforced as a system property rather than as a procedural convention.

## 7. Artifact and Export Protection

### 7.1 The typed six-section artifact contract

[0055] Output integrity is reinforced by a typed six-section artifact contract that integrates back into the resolver of Section 2. The `ArtifactDocument` (`shared/artifact-contract.ts`, lines 93–105) carries six fixed sections in fixed order locked by the constant `SECTION_ORDER` (lines 20–27): Executive Verdict, Confidence and Trust, Core Answer, Decision-Action Guidance, Supporting Proof, and Export.

[0056] The contract validator `validateArtifact` (lines 205–381) walks the document and accumulates structural and vocabulary violations against per-section sentence and word caps, the `BANNED_INTERNAL_VOCABULARY` table (line 108), the banned-language tables, the Tier-1 hedging tables, and the positive `DIRECT_COMMAND_PATTERNS` table (lines 147–149) applicable to the Decision-Action Guidance section. The validator emits two coercion flags `forceAdvisory` and `forceWithhold` (lines 362–379) that feed back into the resolver's blocking-validator branches. A document that fails its own contract structurally cannot certify.

### 7.2 Sanitized export pipelines

[0057] The export pipeline applies the output-integrity function of Section 5 to every visible string field of the typed artifact document before any renderer emits bytes. `sanitizeArtifactDocument` (`server/lib/artifact-quality/sanitize-artifact.ts`, lines 27–91) walks the typed `ArtifactDocument` and runs every visible string — including the executive verdict's conclusion, "why" sentence, share line, and falsifiability fields; the confidence-and-trust reason and limiting-factors arrays; the four core-answer subsections; the decision-guidance recommended action, conditional, alternatives, and verify-before-acting arrays; the supporting-proof validation checks, contradiction check, assumptions, and adversary attack and rebuttal; and the metadata footer fields `runId`, `verifyId`, `generatedAt`, and `routeFamily` — through the integrity function.

[0058] The plain-text renderer `renderArtifactAsText` (`server/lib/artifact-quality/export-text.ts`, lines 14–24) and the binary-document renderer `renderArtifactAsPdf` (`server/lib/artifact-quality/export-pdf.ts`, lines 13–19) both call `sanitizeArtifactDocument` before emitting any bytes. No export format is permitted to bypass the integrity function; alternative embodiments adding HTML, RTF, DOCX, EPUB, or JSON exports preserve the property by routing through the same sanitizer.

## 8. Failure Handling and Safety Routing

### 8.1 Resolver safety branches

[0059] The resolver of Section 2 routes safety-critical signals through dedicated early branches before any soft-validator branch is evaluated. The hard-safety-refusal short-circuit (lines 273–294) routes to `withheld`; the empty-or-invalid branch (lines 306–323) routes to `withheld`; the clarification-request branch (lines 326–371) structurally forecloses `certified`. These branches cannot be down-weighted by later passing validators because the precedence ladder short-circuits.

### 8.2 The resolver-failure escape hatch

[0060] The resolver provides a recovery constructor `buildFailureEnvelopeOutcome` (`resolve-terminal-outcome.ts`, lines 533–547), which produces a guaranteed-`failed` envelope with a fixed user-facing failure-envelope final-answer string (`FAILURE_ENVELOPE_FINAL_ANSWER`, `shared/terminal-outcome.ts:257–259`). This constructor is invoked when the resolver itself throws, ensuring no run is left without a structurally well-formed envelope.

### 8.3 Background recovery workers

[0061] One or more background recovery workers periodically detect rows that have remained in a non-terminal state past a configured soft window and write them out, through the writer of Section 6 and `buildFailureEnvelopeOutcome`, into the `failed` classification. In the disclosed embodiment, three workers run from `server/index.ts`:

(a) **Stuck-session recovery sweep** `stuckSessionRecoverySweep` (`server/index.ts:390`) — initial run 60 seconds after process bind, then hourly. Calls `storage.detectStuckSessions(5)` to find rows in a non-terminal state for more than five minutes with no recent activity, then for each calls `persistTerminalOutcome` with `buildFailureEnvelopeOutcome`.

(b) **Finalization-stall watchdog sweep** (`server/index.ts:489–620`) — initial run after 60 seconds, then every two minutes. Targets rows specifically stuck in `finalizing` with no synthesized output for too long, writing them out as `failed` with reason code `finalization_stall_no_synth` that includes the stall duration in seconds.

(c) **Startup integrity scan sweep** `startupIntegrityScanSweep` (`server/index.ts:647`) — aggregates per-session integrity findings into a single summary used by operator dashboards.

[0062] All three sweeps route through the same single writer of Section 6, preserving the single-caller property even under recovery. The four-state classification is therefore exhaustive in practice: there is no row that stays "in progress" longer than the soft window, so the projection layer never has to render a fifth, ad-hoc "still processing" state. Combined with the `"unknown"` sentinel of Section 4, the system structurally cannot present an unmatched state to a user.

## 9. Test-Backed Verification

[0063] The disclosed embodiment is reduced to practice in a production codebase whose enforcement-layer invariants are locked by an automated test suite. Three test files are particularly load-bearing:

(a) `tests/unit/terminal-outcome.test.ts` (1,063 lines), exercising the resolver per state, the precedence ladder, the vague-prompt foreclosure regression at line 245, the validation-result-derivation invariant at line 354, and the marker-stripper coverage at lines 412 and 433.

(b) `tests/unit/session-view-render.test.tsx` (812 lines), exercising the publication-state banner per branch, the advisory CTA toggling, and the on-surface sanitization at multiple test sites.

(c) `tests/unit/artifact-quality/export-sanitization.test.ts` (312 lines), exercising both raw bytes and extracted text from a real binary export buffer.

[0064] A separate regression set `tests/unit/public-answer-corruption-guard.test.ts` (lines 455–525, with the `/view` legacy-projection invariant test at line 501) locks the source-of-truth and single-coercion-site contracts of Sections 3 and 4. The single-caller property of Section 6 is locked at build time by `scripts/check-terminal-writer-uniqueness.ts`.

[0065] These automated tests, together with the build-time uniqueness check, evidence reduction to practice and continuously enforce that the structural invariants of Sections 2–8 remain intact across changes.

---

# WHAT IS NOT CLAIMED

[0066] The invention does not claim, and is not intended to cover, the following subject matter, which is either standard art in the field, on a separate priority date in a related application, deliberately out of scope, or unrelated to the claimed governance system:

(a) **The generation layer itself**, including any specific machine-generation or programmatic-generation component (including without limitation any artificial-intelligence component) and any specific reasoning architecture, retrieval pipeline, validator implementation, scoring function, or phase progression. The claimed system operates on a candidate output string plus structured signals; the generation layer that produces them is treated as interchangeable.

(b) **Subject matter on file under the related applications**, including any Category A subject matter from U.S. Provisional Application No. 63/804,085 (multi-phase recursive processing engine, phase-family classification, structural-deviation enforcement, identity-tier and legal-risk-tier classification, dominant-constraint output selection, validator/hardlock/retry/audit pattern, iterative resonance refinement) or any Category B subject matter from the related parent utility specification (Execution Governor, Inevitable Decision Mode Gate, hash-chain step integrity, decision-certificate generator, route-family registry, multi-provider abstraction layer, deterministic cognition pipeline). Those subject matters remain on their respective priority dates.

(c) **Any assertion of correctness or truthfulness of the AI-generated content itself.** The claimed system asserts structural honesty about *how* the candidate is validated, recorded, projected, and protected from leaking internal artifacts; it does not assert epistemic correctness about *what* the candidate says.

(d) **Decision-making functionality.** The claimed system does not decide what the answer should be, what the user should do, or what the producer should produce. It enforces structural discipline on what may be released; the producer remains the source of decisions.

(e) **User-interface styling and visual design** — including specific color palettes, typography, animation, icon selections, and component-library layouts.

(f) **Prompt wording and prompt-engineering patterns** — including any specific natural-language phrasings used to elicit a candidate from the generation layer.

(g) **Generic invocation of large language models** — including the act of sending a request to a model API, awaiting a response, parsing a streaming response, or handling rate limits.

(h) **Authentication, authorization, billing, account management, and history listings.** These are standard operational concerns and lie outside the claimed governance system.

(i) **Test frameworks and testing infrastructure** referenced in Section 9 (vitest, jsdom, etc.) as artifacts of the disclosed embodiment, not as elements of the claimed system.

(j) **Performance optimizations** — specific caching strategies, index selection beyond the partial indexes named in the disclosed embodiment, query batching, or background-job scheduler choices.

---

# ALTERNATIVE EMBODIMENTS

[0067] In an alternative embodiment, the generation layer is supplied by any one of a plurality of providers — a single large language model, a multi-vendor failover stack, a deterministic symbolic engine, an ensemble producer, a retrieval-augmented producer — without modification of the resolver, the writer, the coercion site, the projector, or the integrity function.

[0068] In an alternative embodiment, the persistent storage layer is a different relational database (MySQL, SQLite), a key-value store with row-level conditional writes (FoundationDB, DynamoDB), or any other transactional substrate that supports atomic single-record writes and a typed payload field for the embedded mirror; the four asserts and the row-level transactional discipline are preserved.

[0069] In an alternative embodiment, the export pipeline emits formats other than plain text and a binary document — for example, structured JSON, HTML, RTF, DOCX, or EPUB — with each renderer first calling the same single output-integrity function on every user-visible string field of the typed artifact document before emitting bytes.

[0070] In an alternative embodiment, the system operates in a partial deployment in which the live view surface is omitted and the only user-facing release paths are exports. The single-writer, canonical-record, and triple-boundary integrity guarantees are preserved.

[0071] In an alternative embodiment, the build-time uniqueness check is implemented as a different static-analysis tool (a TypeScript compiler plugin, an ESLint rule, or a language-server-driven repository linter) instead of a regex grep, with the same observable property: the build fails if any second production caller of the single authorized persistence pathway appears.

[0072] In an alternative embodiment, the background recovery workers run on a separate scheduled job runner (a cron container, a workflow scheduler) rather than from the main process boot. The single-writer property is preserved because the workers continue to invoke the same single named writer function with the guaranteed-failed envelope constructor.

[0073] In an alternative embodiment, the authoritative release-state record is not implemented as a single transactional row of a relational table but as a **logically authoritative state** that is deterministically reduced from an **append-only event log**. Every state-transition event is committed through the same single authorized persistence pathway, gated by the same orthogonal write-validation invariants of Section 6.3, and the logically authoritative release-state is computed as the deterministic reduction of the event log's tail through a pure reducer function. Every projection-layer surface reads the logically authoritative state through the same single shared coercion site of Section 4.1, and no surface is permitted to independently re-derive its own release-state classification from the candidate output or the structured signals. The single-pathway, four-invariant, single-coercion-site, and multi-boundary integrity guarantees are preserved under this embodiment; the substrate may be an event store, a journaled log, a write-ahead-log-backed store, or any other append-only commit log that supports atomic event appends. This embodiment generalizes the storage-agnostic property of paragraph [0025]: the authoritative release-state record may be (a) a single transactional row, (b) a logically authoritative record assembled inside the persistence pathway, or (c) a deterministic state derived from an append-only event log, provided in every case that all projection surfaces read the same authoritative state and do not independently reclassify.
