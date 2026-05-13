> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# DRAWINGS

This document provides numbered-component descriptions for each figure of the patent application. Each component reference number is cited in the body of the PATENT_SPECIFICATION document and in the relevant CLAIMS dependent claims. Build instructions for recreating each figure in draw.io and Figma are provided in the accompanying FIGURES_INSTRUCTIONS document.

---

## FIG. 1 — System Architecture

FIG. 1 depicts the layered architecture of the deterministic output governance system for machine-generated or programmatically generated output, showing the three structurally separated layers (generation, deterministic enforcement, projection), the principal data flow between them, and the authoritative release-state record at the center.

| Ref. | Component | Description |
|------|-----------|-------------|
| 100 | **Generation Layer** | Any upstream component that produces machine-generated or programmatically generated output (including without limitation any artificial-intelligence component), emitting a candidate output datum and structured signals. Treated as an interchangeable upstream input; the system imposes no requirement on its identity. |
| 102 | LLM provider (disclosed embodiment) | One concrete instance of 100 (e.g., `javascript_openai_ai_integrations==2.0.0`). |
| 104 | Multi-phase reasoning pipeline (disclosed embodiment) | The parent specification's RESONANCE protocol; one concrete instance of 100. |
| 110 | **Generation-layer output** | The pair `(candidate output datum, structured signals)` passed from 100 to 120. The structured signals comprise at least a runtime-error signal, a hard-safety signal, validator results with severity, a trust score, a grounding score, and cross-phase contradiction findings. |
| 120 | **Deterministic Enforcement Layer** | The structurally separated layer that validates each candidate before publication and writes the validated-release record to the authoritative release-state record. |
| 130 | **Pure deterministic resolver** | Pure function `resolveTerminalOutcome` (FIG. 2). Applies the fixed precedence-ordered classification over 110 and returns a typed validated-release record. |
| 140 | **Single envelope constructor** | The single function (`buildOutcome`) through which every branch of 130 routes; produces the typed validated-release record. |
| 150 | **Single authorized persistence pathway** | The non-bypassable code pathway by which the authoritative release-state record may be created or updated to any release-state classification, embodied in the disclosed implementation as the single named writer function (`persistTerminalOutcome`). Every mutation of the authoritative release-state record — primary, recovery, administrative, and alternative-embodiment — routes through 150. |
| 152 | Four orthogonal asserts | The (a) release-state whitelist assert, (b) reason-code/state compatibility assert, (c) canonical execution-state tuple assert, and (d) embedded-mirror-drift assert that gate 150. |
| 154 | Build-time uniqueness check | Static-analysis check that fails the build if any second production caller of 150 appears. |
| 160 | **Authoritative Release-State Record** | The single per-session record on the transactional substrate that holds the system-wide commitment about what may be released. Contains the authoritative release-state field, the closed-vocabulary release-reason field, the embedded mirror-payload field, and derived loose fields. |
| 162 | Transactional substrate | The substrate hosting 160 (relational database in the disclosed embodiment; storage-agnostic in claim language). |
| 170 | **Projection Layer** | The structurally separated layer comprising every surface that emits text or bytes derived from 160. |
| 172 | **Single shared coercion site** | Pure helper (`mapColumnToCanonicalPublicationState`) through which every surface in 170 is required by construction to read 160. Folds unknown values to the typed sentinel 174. |
| 174 | Typed unknown-value sentinel | The `"unknown"` value, structurally not a member of the closed enumeration. |
| 180 | Live-view surface | One projection-layer surface (`GET /api/public/session/:id/view`). |
| 182 | Polling-status surface | One projection-layer surface (status polling endpoint). |
| 184 | Structured-artifact surface | One projection-layer surface (typed artifact view). |
| 186 | Plain-text export surface | One projection-layer surface (sanitized text export). |
| 188 | Binary-document export surface | One projection-layer surface (sanitized binary export). |
| 190 | **Single shared output-integrity function** | The pure function (`sanitizePublicOutput` plus `validateAndRepairPublicAnswer`) invoked at three independent boundaries (FIG. 4). |
| 195 | Background recovery workers | The plurality of workers (FIG. 1 inset; detailed flow in §8 of the specification) that route through 150 to enforce exhaustivity of the closed classification. |

**Flow.** 100 → 110 → 130 → 140 → (validated-release record) → 150 → 160 → 172 → {180, 182, 184, 186, 188}. 190 attaches at 130 (classifier boundary), at {180, 182, 184} (on-surface render boundary), and at {186, 188} (export boundary). 154 prevents any path from bypassing 150. 195 also writes through 150.

---

## FIG. 2 — Terminal Outcome Pipeline

FIG. 2 depicts the fixed precedence-ordered classification ladder walked by the pure deterministic resolver 130 of FIG. 1. Each rung returns a first-matching branch; an earlier rung's match short-circuits all later rungs.

| Ref. | Component | Description |
|------|-----------|-------------|
| 200 | **Resolver entry** | Receives the candidate output datum and structured signals from 110. |
| 210 | Rung 1: Runtime-failure short-circuit | If runtime-error signal set, return validated-release record with non-completion classification (`failed` / `RUNTIME_FAILURE`). |
| 215 | Rung 2: Hard-safety short-circuit | If hard-safety signal set, return withheld-release classification (`withheld` / `WITHHELD_SAFETY_REFUSAL`). |
| 220 | Rung 3: Structural input-and-candidate classification | Invoke pure structural classifier `classifySourceAnswer` (component 222). Outputs one of `substantive_answer`, `clarification_request`, `safety_refusal`, `runtime_error`, `empty_or_invalid`. |
| 222 | Structural classifier | `classifySourceAnswer`. Strips internal scaffolding markers via 190 *before* measuring length; matches user-input vague-decision-prompt patterns against the locked `VAGUE_DECISION_PROMPTS` list. |
| 225 | Rung 4: Empty/invalid candidate | If 222 returned `empty_or_invalid`, return withheld-release classification (`WITHHELD_EMPTY_OR_INVALID`). |
| 230 | Rung 5: Clarification request | If 222 returned `clarification_request`, structurally foreclose `certified`; return withheld or conditional-release with reason `WITHHELD_CLARIFICATION_REQUEST` or `ADVISORY_CLARIFICATION_REQUEST`. |
| 235 | Rung 6: Defensive empty-after-sanitization | Re-check candidate length after 190 has run a second time; route to withheld if empty. |
| 240 | Rung 7: Blocking validators at withhold severity | Return withheld-release (`WITHHELD_VALIDATOR_BLOCKING`). |
| 245 | Rung 8: Blocking validators at downgrade severity | Return conditional-release (`ADVISORY_VALIDATOR_DOWNGRADED`). |
| 250 | Rung 9: Trust degradation | Return conditional-release (`ADVISORY_TRUST_DEGRADED`). |
| 255 | Rung 10: Unresolved cross-phase contradiction | Return withheld-release (`WITHHELD_CROSS_PHASE_CONTRADICTION`). |
| 260 | Rung 11: Partial grounding | Return conditional-release (`ADVISORY_PARTIAL_GROUNDING`). |
| 265 | Rung 12: Otherwise affirmed-release tail | Return affirmed-release classification (`certified` / `CERTIFIED`). |
| 270 | **Single envelope constructor** | Component 140 of FIG. 1; every branch routes through this constructor. Derives the user-visible-title, user-visible-summary, validation-result, and confidence-posture fields strictly from the release-state field via locked mapping tables. |
| 280 | Validator-failure escape hatch | `buildFailureEnvelopeOutcome`. Invoked when 200–265 itself throws. Produces a guaranteed non-completion validated-release record with a fixed user-visible failure-envelope final-output string. |
| 290 | **Resolver exit** | Typed validated-release record handed to 150 of FIG. 1. |

**Flow.** 200 → 210 → 215 → 220 (which calls 222) → 225 → 230 → 235 → 240 → 245 → 250 → 255 → 260 → 265 → 270 → 290. Each rung is a short-circuit return; 280 is invoked as an exception path from any rung that throws.

---

## FIG. 3 — Cross-Surface Consistency Enforcement

FIG. 3 depicts the projection-layer cross-surface consistency enforcement, with the authoritative release-state record at the center and every surface reading through the single shared coercion site.

| Ref. | Component | Description |
|------|-----------|-------------|
| 300 | **Authoritative release-state record** | Component 160 of FIG. 1. Hosted on the transactional substrate; single system-wide commitment. |
| 310 | Authoritative release-state field | The canonical text column (in the disclosed embodiment, `publication_state`) that holds the release-state classification. |
| 312 | Closed-vocabulary release-reason field | The canonical column (in the disclosed embodiment, `publication_reason_code`) that holds the closed-vocabulary reason classification. |
| 314 | Embedded mirror-payload field | The typed payload field (in the disclosed embodiment, the `adaptive_intelligence` JSON column) that holds the embedded mirror of the validated-release record. |
| 320 | **Single shared coercion site** | Component 172 of FIG. 1; pure helper `mapColumnToCanonicalPublicationState`. The sole point at which raw substrate values from 310 are mapped to the closed enumeration. |
| 322 | Closed enumeration of release-state classifications | The frozen union `{certified, advisory, withheld, failed}`. |
| 324 | Typed unknown-value sentinel | Component 174 of FIG. 1; the `"unknown"` value structurally not in 322. |
| 326 | Legacy alias mapping | Inside 320: `provisional` → `advisory`, `review_required` → `advisory`. |
| 330 | **Bimodal projector** | `projectTerminalOutcomeForView`. Single-discriminator dispatch on presence of the embedded mirror in 300; never blends fields from both modes. |
| 332 | First mode: typed-record path | When 314 carries a fully populated mirror, projector reads the mirror. |
| 334 | Second mode: legacy-loose-fields path | When 314 is absent, projector falls back to `projectFromLegacy` and reconstructs minimal payload from 310/312. |
| 336 | Column-wins reconciliation | When 314 carries a mirror whose release-state field disagrees with 310, the projector defers to 310 (lines 171–175). |
| 340 | Live-view surface | Component 180 of FIG. 1. Reads through 320. |
| 342 | Polling-status surface | Component 182 of FIG. 1. Reads through 320. |
| 344 | Structured-artifact surface | Component 184 of FIG. 1. Reads through 320 via the locked `PUBLICATION_STATE_LABEL` table. |
| 346 | Plain-text export surface | Component 186 of FIG. 1. Reads through 320 via the typed `ArtifactDocument` shape. |
| 348 | Binary-document export surface | Component 188 of FIG. 1. Reads through 320 via the typed `ArtifactDocument` shape. |
| 350 | On-surface banner helper | `derivePublicationStateView`. Pure helper that, given the projector payload, returns the four-state display branch and falls back to the safer state for any value not in 322. |
| 360 | Defense-in-depth boundary sanitization | At every surface (340–348), every user-visible string field is additionally run through 190 of FIG. 1 at the projection boundary. |

**Flow.** {340, 342, 344, 346, 348} all read 300 only via 320. 320 returns either a member of 322 or 324. Any surface that pattern-matches on 322 must explicitly handle 324 or fail to compile under the strict-type project configuration.

**Note (substrate-agnosticism of 300).** The authoritative release-state record 300 may be physically realized as (a) a single transactional row of a relational table (the disclosed embodiment), (b) a logically authoritative record assembled inside the single authorized persistence pathway, or (c) a deterministic state derived from an append-only event log. In each case, every surface in {340, 342, 344, 346, 348} reads the same authoritative state through 320, and no surface independently re-derives release-state classification from candidate output or intermediate signals.

---

## FIG. 4 — Sanitization Pipeline (Multi-Boundary Output Integrity)

FIG. 4 depicts the multi-boundary output integrity enforcement: a single shared output-integrity function is invoked at three independent boundaries on every release path.

| Ref. | Component | Description |
|------|-----------|-------------|
| 400 | **Single shared output-integrity function** | Component 190 of FIG. 1. Module `shared/sanitize-public-output.ts`. Pure, idempotent. |
| 410 | Block-marker stripper | Pure function `sanitizePublicOutput`. Uses the global regex `BLOCK_MARKER_RE = /<!--\s*\/?BLOCK_[A-Z0-9_]+\s*-->/g` to strip every internal scaffolding marker in a single pass. |
| 412 | Whitespace collapse + trim | After 410: collapses runs of blank lines, then trims leading and trailing whitespace. |
| 414 | Record-walking helper | `sanitizeRecordStrings`. Applies 400 to every string field of an arbitrary record. |
| 420 | Corruption-repair function | `validateAndRepairPublicAnswer`. Conservative pipeline applied after 410. |
| 422 | Framing-token stripper | Strips a fixed list of model framing tokens (`<|endoftext|>`, `<|eot_id|>`, `<|im_end|>`, `<|im_start|>`, `<|begin_of_text|>`, `<|end_of_text|>`, `<|system|>`, `<|user|>`, `<|assistant|>`, `[INST]`, `[/INST]`, `<s>`, `</s>`, `<unk>`, `<pad>`). |
| 424 | Replacement-character stripper | Strips the Unicode `\uFFFD` replacement character introduced by botched decodes. |
| 426 | Control-character stripper | Strips stray control characters excluding `\t`, `\n`, `\r`. |
| 428 | Safe-boundary trim | If a corruption indicator survives past the last safe sentence boundary and the surviving prefix is at least `MIN_KEEP_CHARS = 120` characters, the answer is trimmed back to that boundary. |
| 430 | Fixed corruption advisory | `PUBLIC_ANSWER_CORRUPTION_ADVISORY`. The fixed advisory string substituted when no safe trim is possible. |
| 440 | **Boundary 1: Classifier boundary** | Inside the structural classifier 222 of FIG. 2. 410 runs *before* the classifier measures length, so a candidate composed only of markers structurally classifies as empty. |
| 450 | **Boundary 2: On-surface render boundary** | Inside every projection-layer render component (the legacy V1 surface card and the V2 artifact view). Sanitizes each user-visible string field at render time on every release-state branch. |
| 460 | **Boundary 3: Export boundary** | Inside `sanitizeArtifactDocument` for the export pipeline (FIG. 5). |
| 470 | Defense-in-depth invocation at the single authorized persistence pathway | At 150 of FIG. 1 (the single authorized persistence pathway), 400 is additionally re-run over every user-visible string in the validated-release record before persistence. |
| 480 | Idempotence property | Re-running 400 on a sanitized field returns equal field-wise output. |

**Flow.** Generation-layer candidate enters 440; surface render attempts to emit at 450; export pipeline attempts to emit bytes at 460. At each of {440, 450, 460}, the same 400 is invoked. A leak in any one boundary is structurally caught by the other two.

---

## FIG. 5 — Artifact and Export Protection

FIG. 5 depicts the typed six-section artifact contract and the sanitized export pipelines, plus the contract-validator feedback loop into the resolver of FIG. 2.

| Ref. | Component | Description |
|------|-----------|-------------|
| 500 | **Typed artifact document** | The `ArtifactDocument` shape (`shared/artifact-contract.ts`, lines 93–105). Carries six fixed sections in fixed order locked by `SECTION_ORDER`. |
| 510 | Section 1: Executive Verdict | Conclusion, "why" sentence, share line, falsifiability fields. |
| 512 | Section 2: Confidence and Trust | Reason and limiting-factors arrays. |
| 514 | Section 3: Core Answer | Four core-answer subsections. |
| 516 | Section 4: Decision-Action Guidance | Recommended action, conditional, alternatives, verify-before-acting arrays. Subject to the positive `DIRECT_COMMAND_PATTERNS` table (`shared/artifact-contract.ts:147–149`). |
| 518 | Section 5: Supporting Proof | Validation checks, contradiction check, assumptions, adversary attack and rebuttal. |
| 520 | Section 6: Export | Metadata footer fields `runId`, `verifyId`, `generatedAt`, `routeFamily`. |
| 530 | **Contract validator** | `validateArtifact` (`shared/artifact-contract.ts:205–381`). Walks 500 and accumulates structural and vocabulary violations against per-section sentence and word caps, the `BANNED_INTERNAL_VOCABULARY` table, banned-language tables, Tier-1 hedging tables, and the positive `DIRECT_COMMAND_PATTERNS` table. |
| 532 | Coercion flag: forceAdvisory | Emitted by 530 when violations cross a downgrade threshold; consumed by Rung 8 of the resolver (FIG. 2). |
| 534 | Coercion flag: forceWithhold | Emitted by 530 when violations cross a withhold threshold; consumed by Rung 7 of the resolver (FIG. 2). |
| 540 | **Resolver feedback loop** | 532 and 534 feed back into the deterministic pre-publication validator 130 of FIG. 1 as blocking-validator signals. A document that fails its own contract structurally cannot certify. |
| 550 | **Export sanitizer** | `sanitizeArtifactDocument` (`server/lib/artifact-quality/sanitize-artifact.ts`, lines 27–91). Walks every visible string field of 500 (510–520) and runs each through 400 of FIG. 4 — Boundary 3 (component 460). |
| 560 | Plain-text renderer | `renderArtifactAsText` (`server/lib/artifact-quality/export-text.ts`, lines 14–24). Calls 550 before emitting any bytes. |
| 562 | Binary-document renderer | `renderArtifactAsPdf` (`server/lib/artifact-quality/export-pdf.ts`, lines 13–19). Calls 550 before emitting any bytes. |
| 570 | Plain-text export bytes | Output of 560 (component 186 of FIG. 1). |
| 572 | Binary-document export bytes | Output of 562 (component 188 of FIG. 1). |
| 580 | Locked publication-state label table | `PUBLICATION_STATE_LABEL` (`shared/artifact-contract.ts:395–399`). Used by 560 and 562 to render the same release-state classification label across both export formats. |

**Flow.** Validated-release record + 500 → 530 → {532, 534} → 540 (back to FIG. 2). Independently, 500 → 550 (which invokes 400) → {560, 562} → {570, 572}. No export path is permitted to bypass 550.
