# RESONANCE System Context Export

> Purpose: implementation-level reference for an engineer joining the RESONANCE
> codebase. Every section uses identifiers as they appear in the code. Anything
> that cannot be confirmed directly from the source is tagged `UNKNOWN`.
>
> This document describes the system as it exists in production at the time of
> task #897. It does not propose changes.

---

## 1. System Overview

### 1.1 High-level architecture

RESONANCE is a multi-phase analytical runtime that converts a user prompt into
a structured, verified decision artifact.

Top-level layout:

- `client/` — React/Vite frontend (`wouter`, `@tanstack/react-query`, shadcn).
- `server/` — Express server, route handlers, runtime engine.
- `shared/` — Drizzle schema, canonical types, contracts shared across
  client/server.
- `protocol/generated/protocol.phases.json` — generated phase manifest used by
  the runtime.
- `migrations/` — Drizzle migrations.

Core runtime modules (all under `server/lib/runtime/`):

| Component                | File                                                     | Role                                                          |
| ------------------------ | -------------------------------------------------------- | ------------------------------------------------------------- |
| Orchestrator             | `phase-controller.ts`                                    | `advanceSession`, `finalizeSession`, lifecycle.               |
| Phase executor           | `executors/phase-executor.ts`                            | Prompt assembly, provider call, hashing.                      |
| System-phase executors   | `executors/phase-9b-executor.ts`, `phase-15b-executor.ts`| Evidence-credibility (9b) and behavioral synthesis (15b).     |
| Routing authority        | `decision-route-authority.ts`, `route-families.ts`, `execution-governor.ts` | Classify request, choose phase plan.       |
| Cross-phase referee      | `cross-phase-contradiction-referee.ts`                   | Rules R1–R6.                                                  |
| Synthesizer              | `final-answer-synthesizer.ts`                            | Generates the public answer.                                  |
| Resolver                 | `final-answer-resolver.ts`                               | Sole authority on what text is returned.                      |
| Delivery / finalization  | `delivery-gate.ts`, `finalization-gate.ts`               | Structural / state gates before persistence.                  |
| Publication              | `publication-state.ts`                                   | Maps internal verdicts → `certified` / `advisory` / `withheld`. |
| Certificate              | `decision-certificate-generator.ts`, `certificate-required-fields.ts`, `decision-validity-certifier.ts` | Decision certificate writer + DVC.       |
| Proof chain              | `proof/step-hash.ts`, `proof/decision-proof.ts`          | Per-phase hash chain.                                         |
| ADES                     | `absolute-decision-enforcer.ts`, `ades-containment.ts`   | Closed-decision-space enforcement.                            |
| Hardlock                 | `hardlock-manager.ts`, `hard-withhold-utils.ts`          | Terminal failure handling.                                    |
| Persistence              | `server/storage.ts`, `server/db.ts`, `shared/schema.ts`  | Drizzle-backed storage interface.                             |

### 1.2 End-to-end run lifecycle

1. **Ingress.** `POST /api/sessions` (`server/routes.ts` ≈ L4836–L4918).
   - Validates auth (cookie / admin token).
   - `applyDecisionRouteAuthority(...)` (`decision-route-authority.ts`) inspects
     the prompt and selects a `routeFamily` (see §8) and a phase plan.
   - Persists a row in `sessions` with `status = 'in_progress'`.
   - Schedules background execution via `runSequentialLoop` (`server/routes.ts`).
2. **Phase loop.** `runSequentialLoop` calls
   `advanceSession(sessionId)` (`phase-controller.ts`) for each phase index.
   Each call dispatches to `executePhase` (`executors/phase-executor.ts`):
   - Builds system + user prompts (`specialized-prompts.ts`,
     `shielded-prompts.ts`).
   - Injects SLFL hardening (`failure-hardening-engine.ts`).
   - Calls a provider (`providers/{openai,anthropic,gemini}.ts`).
   - Writes a `phase_executions` row, computes `stepHash`
     (`proof/step-hash.ts`), updates `currentPhaseIndex` on `sessions`.
3. **System sub-phases.** `phase_9b` (evidence credibility) and `phase_15b`
   (behavioral synthesis) are injected by the controller after the analytical
   phases that supply their inputs.
4. **Cross-phase referee.** `runCrossPhaseReferee(...)`
   (`cross-phase-contradiction-referee.ts`) executes rules R6→R1→R2→R5→R3→R4
   on the assembled phase outputs. It returns hold/repair/advisory directives.
5. **Synthesis.** `finalizeSession` (`phase-controller.ts`) calls
   `synthesizeFinalAnswer` (`final-answer-synthesizer.ts`). The resulting
   draft passes through intent guard, scan layer, hard override, language
   sharpening, and canonical-shell validation.
6. **Resolution.** `resolveFinalAnswer` (`final-answer-resolver.ts`) selects
   the actual text returned to the user (canonical shell ➝ validated decision
   serializer ➝ provisional baseline ➝ withhold message).
7. **Delivery gate.** `runDeliveryGate(...)` (`delivery-gate.ts`) enforces
   structural rules (no diagnostic leaks, required headers present, etc.).
8. **Finalization gate + publication.** `applyFinalizationGate(...)`
   (`finalization-gate.ts`) validates the `(status, finalStatus, outputStatus)`
   tuple via `isCanonicalCombination` (`shared/session-state-machine.ts`).
   `decidePublicationState(...)` (`publication-state.ts`) writes
   `publicationState` and `publicationReasonCode`.
9. **Certificate.** `generateDecisionCertificate(...)`
   (`decision-certificate-generator.ts`) writes a `decision_certificates` row
   with hash chain + validated fields.
10. **Atomic commit.** `gatedAtomicFinalize(...)` (`server/routes.ts`)
    transactionally sets the terminal columns on `sessions`, persists the
    `terminalTruthSnapshot`, and creates the output bundle.
11. **Notification.** Optional `sendRunCompletionEmail(...)` if the user
    supplied a notification address.

---

## 2. Phase & Pipeline Definition

Authoritative source: `protocol/generated/protocol.phases.json` plus
`server/lib/runtime/phase-classification.ts` and
`server/lib/runtime/phase-dependency-map.ts`.

Three classification buckets in `phase-classification.ts`:

- `REQUIRED_ENFORCEMENT_PHASE` — answer-critical. Missing or failing this phase
  blocks certification.
- `OPTIONAL_ENHANCEMENT_PHASE` — advisory. Skipping degrades to provisional.
- `VALIDATION_ONLY_PHASE` — does not produce user-visible content.

### 2.1 Phase table

| ID         | Name (code identifier)        | Class           | Purpose                                                       | Inputs              | Outputs (key fields)                                  |
| ---------- | ----------------------------- | --------------- | ------------------------------------------------------------- | ------------------- | ----------------------------------------------------- |
| `phase_1`  | Raw Input Cataloguing         | Answer-critical | Literal/textual inventory; no symbolic interpretation.        | user prompt         | `surface_layer`, `detail_inventory`                   |
| `phase_2`  | Signal Decomposition          | Answer-critical | Symbolic decomposition (irony, metaphor, register).           | P1                  | `irony_analysis`, `metaphor_content`                  |
| `phase_3`  | Sentiment Vector Mapping      | Answer-critical | Tone codes, sentiment arc, calibration frequencies.           | P2                  | `primary_tone_code`, `emotional_arc`                  |
| `phase_4`  | Compliance Risk Tiering       | Answer-critical | Legal tier + risk score; protected-class checks.              | P3                  | `legal_tier`, `risk_score`                            |
| `phase_5`  | Recursive Validation          | Validation-only | Structural coherence; emits repass directives.                | P1–P4               | `integrity_scores`, `repass_directives`               |
| `phase_6`  | Priority Hierarchy            | Answer-critical | Identity tier + voice/tone alignment.                         | P5                  | `identity_tier`, `alignment_map`                      |
| `phase_7`  | Output Construction           | Advisory        | Descriptions, titles, language variants.                      | P6                  | `primary_description`, `copy_variants`                |
| `phase_8`  | Platform Risk Mitigation      | Advisory        | Tag blocks with stealth substitutions.                        | P7                  | `uwp_tags`, `substitution_log`                        |
| `phase_9`  | Tag Reporting                 | Answer-critical | Traffic simulation / discovery forecast.                      | P8                  | `traffic_simulation`, `reach_estimates`               |
| `phase_9b` | Evidence Credibility (system) | Answer-critical | Evidentiary strength + memory safety. Injected by controller. | All prior evidence  | `credibility_scores`, `memory_status`                 |
| `phase_10` | Affiliate Generation          | Answer-critical | Promotion prompts, recursive feedback.                        | P9                  | `affiliate_prompts`, `feedback_loop`                  |
| `phase_11` | Bundle Construction           | Answer-critical | Output bundle assembly + delivery weights.                    | P10                 | `output_bundle`, `delivery_structure`                 |
| `phase_12` | Marketing Voice               | Advisory        | Audience alignment, tone variants.                            | P11                 | `marketing_voice`, `resonance_preds`                  |
| `phase_13` | Placeholder Handling          | Answer-critical | Symbolic substitutions for edge cases.                        | P12                 | `placeholder_map`, `use_case_embeddings`              |
| `phase_14` | SEO Construction              | Answer-critical | Metadata, cultural keyword layering.                          | P13                 | `seo_keywords`, `meta_description`                    |
| `phase_15` | Suppression Projection        | Answer-critical | Platform-wide suppression risk.                               | P14                 | `suppression_risk`, `override_protocols`              |
| `phase_15b`| Behavioral Synthesis (system) | Answer-critical | Synthesizes behavior signals + research citations.            | Behavioral signals  | `resonance_rating`, `research_citations`              |
| `phase_16` | Use-Case Variant Generation   | Answer-critical | Niche/edge variants.                                          | P15                 | `edge_case_variants`, `niche_apps`                    |
| `phase_17`–`phase_24` | Packaging / synthesis prep | Mixed     | Convergence, finalization prep, decision packaging.           | Upstream            | spine fragments consumed by synthesizer               |
| `phase_25`, `phase_26`, `phase_29` | (advisory) | Advisory       | Optional enhancement phases.                                  | Upstream            | Provisional enrichment fields                         |
| `phase_27`, `phase_28`, `phase_30`–`phase_36` | Required enforcement | Answer-critical | Final structural enforcement. | Upstream | Required certificate inputs |

Notes:

- The full per-phase I/O schema for phases 17–36 is `UNKNOWN at field
  granularity` from this scan — they are defined inline in
  `protocol/generated/protocol.phases.json` and consumed by the synthesizer
  rather than by named TypeScript exports.
- **Tier-asserting phases.** Only the IDs in `TIER_ASSERTING_PHASE_IDS` are
  authorized to assert the authoritative tier:
  `phase_1`, `phase_2`, `phase_3`, `phase_5`, `phase_6`, `phase_9`,
  `phase_9b`, `phase_23`, `phase_24`, `synthesis`, `final_synthesis`. Others
  are ignored by R1.

### 2.2 Dependency / parallelism

`phase-dependency-map.ts` declares per-phase reads/writes. The pipeline is
largely serial because most phases write `decision.governing` (creating a hard
chain). The pre-loop cognitive pipeline is the only place where work runs in
parallel: `consequenceSimulation`, `evidenceGrounding`, and similar helpers
are launched together by the controller before phase 1.

---

## 3. Output Contract / Canonical Schema

### 3.1 `PublicResponse` (returned to public clients)

Defined in `shared/canonical-types.ts`.

| Field                       | Type       | Range / Notes                                                          |
| --------------------------- | ---------- | ---------------------------------------------------------------------- |
| `answer`                    | `string`   | Final synthesized recommendation.                                      |
| `confidencePosture`         | `string`   | `not_enough_signal` \| `useful_but_conditional` \| `strongly_supported`. |
| `confidenceReason`          | `string`   | Sanitized justification.                                               |
| `whyImLeaningThisWay`       | `string[]` | Supporting factors.                                                    |
| `whatWeakensThisAnswer`     | `string[]` | Counter-signals / tensions.                                            |
| `whatYouMayBeGettingWrong`  | `string[]` | Assumption challenges.                                                 |
| `whatWouldChangeThisAnswer` | `string[]` | Reversal conditions.                                                   |
| `whatINeedFromYouNext`      | `string[]` | Follow-up requests.                                                    |

### 3.2 Canonical synthesis shell

The synthesizer enforces a five-block canonical shell parsed by
`parseCanonicalShell` in `final-answer-resolver.ts`:

- `BLOCK_EXECUTIVE_BRIEF` — 2–3 plain-English sentences.
- `BLOCK_CORE_READ` — must contain `BOTTOM LINE`, `WHAT MATTERS MOST`,
  `WHERE UNSTABLE`, `WHEN CHANGES`.
- `BLOCK_FULL_ANALYSIS` — deep reasoning; must not duplicate `CORE_READ`.
- `BLOCK_CONFIDENCE` — plain-language statement of trust + fragility.
- `BLOCK_DEEP_VIEW` — supporting evidence (tags must exist; body may be
  empty).

All five blocks are guaranteed by the canonical-shell validator. Optional
content: a Scenario A/B Split (only when
`adesRecovery.scenarioSplitRequired`), a "Provisional — Not Certified"
preamble (only when delivered via the provisional fallback path).

### 3.3 Decision certificate fields

`server/lib/runtime/certificate-required-fields.ts` defines
`CertificateRequiredFieldsMap`:

| Field               | Type     | Source on `DecisionState`                                                  | Notes                          |
| ------------------- | -------- | -------------------------------------------------------------------------- | ------------------------------ |
| `decision`          | `string` | `state.finalDecision`                                                      |                                |
| `primary_risk`      | `string` | `state.primaryRisk`                                                        |                                |
| `why`               | `string` | `state.dominantConstraint` \|\| `state.why`                                | Aliased.                       |
| `reversal_condition`| `string` | `state.stability.reversalThreshold` \|\| `state.pressure.breakpoint`       | Aliased.                       |
| `next_action`       | `string` | `state.execution.doThisNow` \|\| `state.execution.criticalActions[0]`      | Aliased.                       |
| `confidence`        | `number` | `state.stability.confidenceScore`                                          | Range `[0.0, 1.0]`.            |

### 3.4 Integrity score

`shared/governance-contract.ts` → `IntegrityScoreResult`:

- `score: number` ∈ `[0, 100]` (composite).
- `rawScore: number` ∈ `[0.0, 1.0]`.
- `formulaVersion: string` = `"1.0.0"`.
- Inputs and weights:
  - `phaseCompletionRatio` (weight `0.4`)
  - `contradictionResolutionScore` (weight `0.3`)
  - `evidenceSupportScore` (weight `0.3`)

### 3.5 Public-facing aliases

`shared/public-mappings.ts` translates internal IDs to user-facing labels:

- `ROUTE_PROFILE_LABELS`: e.g. `full → "Comprehensive Analysis"`,
  `decision_override → "Decision Override"`.
- `PHASE_PUBLIC_NAMES`: e.g. `phase_1 → "Input Cataloguing"` (standard) or
  `"Constraint Identification"` (decision routes); `phase_23 → "Signal
  Extraction" / "Decision Synthesis"`.
- `mapConfidenceScore`: `Low ≤ 40`, `Medium ∈ (40, 70]`, `High > 70`.

### 3.6 Hardlock justification

`shared/governance-contract.ts` → `HardlockJustification`:

- `internalState: "HARDLOCK"`.
- `category`: `ethics_contract_failure` | `structural_validators_failed` |
  `missing_required_phases` | `cross_phase_contradiction_blocking` | (others
  defined inline — `UNKNOWN` whether the union is exhaustively typed).
- `subsystem`: e.g. `finalization-gate`, `ades-containment`.
- `reasonCode`: structural code (e.g. `DELIVERY_GATE_REJECTED_ALL`).
- `userMessage`: sourced from `PUBLICATION_TRUST_COPY.withheld.line`.

---

## 4. Publication System

### 4.1 States

Defined in `shared/publication-contract.ts` / `shared/governance-contract.ts`
and persisted on `sessions.publicationState`.

| State       | Internal key | Badge copy            | Meaning                                      |
| ----------- | ------------ | --------------------- | -------------------------------------------- |
| Certified   | `certified`  | "Verified analysis"   | Cleared every check.                         |
| Advisory    | `advisory`   | "Released as guidance"| Reasoning intact; minor cross-checks failed. |
| Withheld    | `withheld`   | "Held back"           | Did not clear the bar; output suppressed.    |

Internal terminal-state mapping (`InternalTerminalState → PublicationState`):

- `VALID_DECISION → certified`
- `DEGRADED_DECISION → advisory`
- `FAILED → withheld`
- `HARDLOCK → withheld`

### 4.2 Transition rules — `decidePublicationState`

`server/lib/runtime/publication-state.ts`. Rules evaluated in order; the first
match wins.

1. **Withheld — infrastructure failure.** `input.infrastructureFailed === true`.
   Reason `WITHHELD_INFRASTRUCTURE`.
2. **Withheld — missing core output.** `synthesizedOutput` length `< 200` or
   null. Reason `WITHHELD_MISSING_CORE_OUTPUT`.
3. **Withheld — enforcement.** `input.adesBlocked === true`. Reason
   `WITHHELD_DECISION_ENFORCEMENT`.
4. **Withheld — contradiction / structural.** Any referee blocking rule that
   is not `R6_CERTIFICATE_PRECONDITION_VIOLATION`, or
   `input.structuralFailure === true`. Reason
   `WITHHELD_CROSS_PHASE_CONTRADICTION`.
5. **Advisory — field gap.** Only `R6_CERTIFICATE_PRECONDITION_VIOLATION`
   present, AND `decision`, `why`, `next_action` are present. Reason
   `ADVISORY_R6_FIELD_PROJECTION_GAP`. If R6 fires but core fields are missing
   it falls through to rule 2 (`WITHHELD_MISSING_CORE_OUTPUT`).
6. **Certified.** No blocking rules, no ADES block, no structural failure.
   Reason `CERTIFIED`.

### 4.3 Delivery gate — `runDeliveryGate`

`server/lib/runtime/delivery-gate.ts`. Blocks delivery (forces withhold) when:

- `crossPhaseRefereeHold.action ∈ {withhold, escalate}`.
- Session `status === 'hardlocked'`.
- For decision sessions: `publicDecisionOutput` missing (no fallback to
  `synthesizedOutput`).
- Required headers (`Decision`, `Why`, `Risk`, `Next Steps`) not detected in
  output.
- Diagnostic leak detected: output contains internal tokens such as
  `ades_ok`, `ades_blocking_withhold_required`, `[ades]`, or ADES sentinel
  strings.
- On `decision_ethics_tradeoff` routes: refusal language detected (e.g.
  "cannot be resolved") with no uncertainty markers (e.g. "however", "likely")
  inside the `CORE_READ` block.

### 4.4 Finalization gate — `applyFinalizationGate`

`server/lib/runtime/finalization-gate.ts`:

- `terminalStateLocked` flag — once set, terminal columns are immutable.
- Calls `validateRunStateConsistency` against
  `shared/session-state-machine.ts` `isCanonicalCombination`. Any illegal
  `(status, finalStatus, outputStatus)` tuple forces a `HARDLOCK` with reason
  `GOVERNANCE_CONTRACT_VIOLATION`.
- Computes `integrityScore`. A score `< 70` flags the certificate as
  `NEEDS REVIEW` rather than `CERTIFIED`.
- Decision Validity Certifier (`decision-validity-certifier.ts`) gates:
  1. **Decision Clarity** — no hedging ("it depends" etc.).
  2. **Constraint Validity** — dominant constraint is specific.
  3. **Reversal Condition** — observable / falsifiable.
  4. **Actionability** — concrete action verbs.
  Failure → `not_certified`.

### 4.5 Persistence boundary

`gatedAtomicFinalize(...)` (`server/routes.ts`) is the only path that
transitions a session to `completed` / `failed` / `hardlocked` after the
gates run. Inside one transaction it: writes terminal columns on `sessions`,
persists `terminalTruthSnapshot`, writes the output bundle, and emits the
publication-state row.

---

## 5. Validation & Gating Logic

### 5.1 Cross-Phase Contradiction Referee — R1–R6

`server/lib/runtime/cross-phase-contradiction-referee.ts`. Deterministic
evaluation order: **R6 → R1 → R2 → R5 → R3 → R4**. The first non-clean rule
defines the action.

| ID  | Rule code                            | Action            | Trigger                                                                                                                         |
| --- | ------------------------------------ | ----------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| R1  | `TIER_ASSERTION_MISMATCH`            | Withhold          | An authorized phase (in `TIER_ASSERTING_PHASE_IDS`) declares a tier different from the authoritative session tier.              |
| R2  | `CONSTRAINT_INVERSION`               | Withhold          | Projection path: recommendation violates `dominantConstraint`. Ranking path: constraint ordering flipped between phases.        |
| R3  | `TONAL_REGISTER_DRIFT`               | Repairable        | Tone register of final output differs from input tone. One-time repair rerun on the final packaging phase.                      |
| R4  | `PHASE_FAMILY_CONTAMINATION`         | Repairable        | Structural: a phase from an unassigned family was executed. Semantic: foreign-family markers in output above threshold (default `2`). |
| R5  | `CONFIDENCE_FLOOR_VIOLATION`         | Withhold or Advisory | Final confidence or any per-phase confidence below floor (default `0.5`). Advisory if Inevitable Decision Mode active; otherwise Withhold. |
| R6  | `CERTIFICATE_PRECONDITION_VIOLATION` | Withhold          | Any structural validator (e.g. `requiredFieldsHard`) fails, or required certificate fields missing/malformed.                   |

### 5.2 Delivery Gate

See §4.3. State machine: passes ⇒ `delivery_state = delivered`; fails ⇒
`delivery_state = failed_structural`.

### 5.3 Quality Gate (Q1–Q10)

`server/lib/runtime/quality-gate.ts`. Evaluates semantic depth. Failure
triggers Surgical Repair; if repair does not clear the failures the gate
returns `passed: false` (advisory in the background; can block certain
certification paths).

- Q1 Constraint Integrity
- Q2 Option Reality (rejects "gather more data" escapes)
- Q3 Dominant Constraint Test
- Q4 Tradeoff Enforcement (explicit sacrifice required)
- Q5 Multi-Layer Coverage (Structural / Emotional / Legal / Market)
- Q6 Safety Language Filter (no "it depends" evasions)
- Q7 Pressure Integrity
- Q8 Reversal Precision
- Q9 Risk Alignment
- Q10 Expansion Verifier (explicit causal chain)

### 5.4 ADES — Absolute Decision Enforcer

`absolute-decision-enforcer.ts`, `ades-containment.ts`, `ades-constants.ts`.

- Maintains a `containmentState` for closed forced-choice decision spaces.
- `ades_blocking_withhold_required` triggers when every option in a closed
  decision space is also marked prohibited → publication forced to
  `withheld` with reason `WITHHELD_DECISION_ENFORCEMENT`.
- Artifact gating: only `user_final_answer` and `withhold_message` artifact
  classes may be delivered; intermediate / diagnostic classes are blocked.

### 5.5 Specialized alignment gates

- **Decision Alignment Gate** — `decision-alignment-gate.ts`. Keyword coverage
  of decision claims vs. underlying phase evidence: `< 0.5` ⇒ Failed,
  `< 0.8` ⇒ Degraded.
- **Evidence Alignment Gate** — `evidence-alignment-gate.ts`. Triggers
  `invalid_alignment` if Decision/Why/Risk/Action lack supporting evidence in
  phase outputs. Includes an automated repair / re-validation cycle.
- **Ethics Quality Gate** — `ethics-quality-gate.ts`. On
  `decision_ethics_tradeoff` routes, enforces a strict 6-section structured
  order. Fails on order violations, absolute recommendations
  (false-finality), or missing top-layer headings.

### 5.6 Hardlock manager

`hardlock-manager.ts` + `hard-withhold-utils.ts`.

- Triggers: terminal symbolic-validator failure, forbidden patterns, legal
  safety blocks.
- Effect: sets `status = 'hardlocked'`, aborts execution, runs token-credit
  restoration. The publication path then forces `publicationState =
  'withheld'`.

### 5.7 Other gates referenced in code

- `sufficiency-gate.ts` — early sufficiency check on the prompt.
- `memory-gate.ts` — gates phases that depend on cross-run memory.
- `capability-gate.ts` (`server/lib/validation/capability-gate.ts`) — gates
  capability-restricted execution paths.
- `goal-validation-engine.ts` — validates run goals; can block synthesis
  short-circuits.
- Their exact pass/fail thresholds are `UNKNOWN at value level` from this
  scan — the values live inline in each file rather than in a shared
  constants module.

---

## 6. Synthesizer Behavior

`server/lib/runtime/final-answer-synthesizer.ts` (generation) +
`final-answer-resolver.ts` (resolution authority).

### 6.1 Generation flow (Governor-budgeted, recursive fallback)

1. `attemptPrimarySynthesis` — full phase context.
2. Retry with the same configuration on quality/length failure.
3. `attemptReducedSynthesis` — shorter context.
4. `attemptFallbackSynthesis` — recover directly from intermediate analytical
   outputs.
5. `attemptFailsafeSynthesis` — assemble from the original input + standard
   baseline.

### 6.2 Post-processing (in order)

- `applyFinalIntentGuard` — detects missing critical intents (`decision`,
  `self_critique`, etc.) and fires repair.
- `generateScanLayer` — scans for contradictions and "domain drift" (e.g.
  startup terminology in a compliance prompt).
- `applyHardOverrideLayer` — forces the 7-section decision format when
  output is decisional but unstructured.
- High-stakes guards: `antiWeakness`, `confidenceCalibration`, `insightFloor`.
- `parseCanonicalShell` validation (5-block shell).
- `applyFinalLanguageSharpening` (`final-language-sharpening.ts`) —
  deterministic tone/brevity rewrite.
- `BANNED_CHATBOT_PHRASES_RUNTIME` regex pass — strips boilerplate
  ("Based on your input", "In conclusion", …).

### 6.3 Resolution — `resolveFinalAnswer`

Strict priority order:

1. Canonical synthesized output (must pass `parseCanonicalShell`).
2. Validated `publicDecisionOutput` (from `decision-serializers.ts`).
3. Provisional baseline fallback — only if standard baseline `>= 1000`
   chars; delivered with a "Provisional — Not Certified" preamble.
4. Withhold message (plain-language withhold copy).

### 6.4 Guaranteed vs. optional fields

| Field / block             | Status       | Notes                                                              |
| ------------------------- | ------------ | ------------------------------------------------------------------ |
| `BLOCK_EXECUTIVE_BRIEF`   | Guaranteed   | 2–3 sentences.                                                     |
| `BLOCK_CORE_READ`         | Guaranteed   | Contains `BOTTOM LINE`, `WHAT MATTERS MOST`, `WHERE UNSTABLE`, `WHEN CHANGES`. |
| `BLOCK_FULL_ANALYSIS`     | Guaranteed   | Must not repeat `CORE_READ`.                                       |
| `BLOCK_CONFIDENCE`        | Guaranteed   | Trust + fragility statement.                                       |
| `BLOCK_DEEP_VIEW`         | Guaranteed   | Tags required; body may be empty.                                  |
| `BOTTOM LINE`             | Guaranteed   | 2–4 sentences, inside `CORE_READ`.                                 |
| `WHAT MATTERS MOST`       | Guaranteed   | 3–5 bulleted factors, inside `CORE_READ`.                          |
| Scenario A/B Split        | Optional     | Only when `adesRecovery.scenarioSplitRequired` is set.             |
| Provisional preamble      | Optional     | Only when delivered via fallback (`outputStatus = delivered_provisional`). |

### 6.5 Known inconsistencies (synthesizer)

- **Hard-withhold precedence.** `FAILED_PHASE_GATE` (completion `< 70 %`) and
  `FAILED_INTEGRITY_GATE` (score `< 50`) bypass provisional fallback even
  when a usable answer exists.
- **Ethics route restriction.** `decision_ethics_tradeoff` routes are
  prohibited from using the provisional fallback and must reject explicit
  refusal text in favor of embedded uncertainty.
- **Banned-phrase stripping.** Deterministic regex pass can leave minor
  structural oddities when the model relied on the stripped phrases for
  transitions.
- **Volatility flag.** When attempts vary significantly in length the
  resolver sets `unstableOutput = true`, but the flag does not by itself
  block delivery if the final attempt passes the canonical-shell check.
- **Outcome-vs-publication inconsistency.** `decision-validity-certifier`
  can return `not_certified` while `publication-state` still resolves to
  `certified`, because DVC failure is not in `decidePublicationState`'s rule
  list. This is documented here, not fixed.

---

## 7. Failure Handling

### 7.1 Per-stage failure semantics

| Stage                         | Failure handler                                                                     | Effect                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Phase execution (LLM call)    | `retry-manager.ts` + provider-level retry                                           | Retries up to N times (`UNKNOWN` exact N — defined inline). Exhaustion ⇒ phase marked failed in `phase_executions`. |
| Required phase failure        | `phase-controller.ts` checks classification                                         | If the phase is `REQUIRED_ENFORCEMENT_PHASE`, downstream synthesis runs but R6 fires. |
| Optional phase failure        | Same                                                                                | Marked failed; degrades to `advisory` on completion.                                  |
| Cross-phase referee withhold  | `runDeliveryGate`                                                                   | Forces withhold path; structured `HardlockJustification` produced.                    |
| Synthesis failure             | Fallback ladder in §6.1                                                             | Failsafe synthesis or withhold message.                                               |
| Delivery-gate failure         | Marks `delivery_state = failed_structural`                                          | Publication ⇒ withheld.                                                               |
| Finalization-gate violation   | `applyFinalizationGate` forces hardlock                                             | `status = 'hardlocked'`, `publicationState = 'withheld'`, reason `GOVERNANCE_CONTRACT_VIOLATION`. |
| Hardlock                      | `hardlock-manager.ts`                                                               | Aborts execution, restores credits/tokens, freezes terminal columns.                  |
| Infrastructure failure        | Wrapping try/catch around `runSequentialLoop`                                       | Sets `status = 'failed'`, publication ⇒ withheld with `WITHHELD_INFRASTRUCTURE`.      |

### 7.2 Partial-answer preservation

- `terminalTruthSnapshot` (jsonb on `sessions`) captures the final state
  regardless of outcome — successful, advisory, withheld, or hardlocked —
  so that `session_replay` can reconstruct what the engine had at terminal
  time.
- `standardOutput` (raw baseline AI output) is persisted immutably even when
  the final synthesized output is withheld.
- The provisional fallback preserves a usable answer (with preamble) when
  the synthesis ladder degrades but the structural gates allow delivery.

### 7.3 Hardlock vs. withhold

- **Hardlock** is a state of the *session* — the run cannot finalize cleanly.
  It always projects to a `withheld` publication state.
- **Withhold** is a publication outcome — the session may have completed
  cleanly while still suppressing output for delivery-gate or referee
  reasons.

---

## 8. Route Families / Execution Modes

### 8.1 Route families (`server/lib/runtime/route-families.ts`)

Selected by `applyDecisionRouteAuthority` (`decision-route-authority.ts`).

| Family ID                           | Purpose                                | Fallback policy       | Contamination severity |
| ----------------------------------- | -------------------------------------- | --------------------- | ---------------------- |
| `symbolic_creative_platform`        | Music, art, aesthetic analysis.        | `open`                | Low                    |
| `decision_ethics_tradeoff`          | Ethical dilemmas, moral tradeoffs.     | `embed_uncertainty`   | Critical               |
| `diagnostic_software_architecture`  | Debugging, system design.              | `conditional`         | Medium                 |
| `research_analysis_evidence`        | Fact-checking, knowledge synthesis.    | `conditional`         | Low                    |
| `personal_advisory_reflection`      | Career / personal advice.              | `conditional`         | Medium                 |

Each family declares `allowedPhaseCategories` and
`hardExcludedPhaseCategories`; `execution-governor.ts` enforces them via
`checkRouteContamination`.

### 8.2 Execution modes

- **Public mode.**
  - Cookie-authenticated user.
  - Goes through `system-boundary.ts`, `domain-wedge.ts`, multi-question and
    out-of-domain rejection.
  - `enforcePublicResponse` strips `ADMIN_ONLY_FIELDS`
    (`selectionTrace`, `privateOutput`, `rawPhaseOutput`, …).
  - Output limited to `PublicDecisionDTO`: `decision`, `primaryRisk`, `why`,
    `reversalCondition`, `nextAction`, `confidence`.
- **Internal / advisory mode.**
  - Used for standard certified runs where intermediate analysis is needed
    by the synthesizer. Still subject to `execution-governor.ts`. May undergo
    Route Adaptation (dynamic add/remove of phases) unless Inevitable Mode
    is active.
  - Produces a full `OutputBundle` (`shared/canonical-types.ts`) that is
    serialized differently for public vs. admin consumers.
- **Admin mode.**
  - Gated by `requireAdminToken` / `requireAdminAccount`
    (`server/auth-routes.ts`, `server/lib/admin-access-control/`).
  - Returns `AdminDecisionTrace` (`auditLog`, `repairLog`, `phaseOutputs`).
  - Can override hardlocks.
- **Inevitable Decision Mode.**
  - Activated by `adaptiveIntelligence` when a dominant constraint
    structurally determines the outcome.
  - Bypasses goal validation, ECPE intake, and route adaptation.
  - Downgrades certain blocking validator failures to warnings.
  - Hard-blocks unrelated analytical phase families.

### 8.3 Session POST endpoints

| Endpoint                          | Mode   | Auth          | Gating                                                    | Output difference                                  |
| --------------------------------- | ------ | ------------- | --------------------------------------------------------- | -------------------------------------------------- |
| `POST /api/sessions`              | Public/internal | Session cookie | DRA + system-boundary + rate limits                | Public-stripped or admin trace based on caller.    |
| `POST /api/public/run`            | Public | Session cookie | `system-boundary.ts`, `domain-wedge.ts`, credit gate      | `PublicDecisionDTO` only.                          |
| `POST /v1/parses` (`server/v1-routes.ts`) | API | API key | HMAC hash check, rate limiting, credit check               | JSON `{ result, proof }`.                          |
| `POST /api/sessions/:id/execute`  | Admin  | Admin role     | `requireAdminToken` / `requireAdminAccount`                | Full `AdminDecisionTrace`, including `privateOutput`. |

### 8.4 Leak prevention

`validators.ts` (server/lib/runtime/validators/index.ts) contains
`validateNoAdminLeak` — a regex scan of the final stringified JSON for
forbidden patterns (e.g. `"selectionTrace":`) before the response leaves
the server.

---

## 9. Data & Persistence

Drizzle schema lives in `shared/schema.ts`. Storage interface in
`server/storage.ts`.

### 9.1 `sessions` (primary run table)

| Column                     | Type      | Notes                                                                                    |
| -------------------------- | --------- | ---------------------------------------------------------------------------------------- |
| `id`                       | serial PK |                                                                                          |
| `verificationId`           | text      | Used by `/v/:verificationId` public verification page.                                   |
| `protocolId`               | FK        |                                                                                          |
| `protocolVersion`          | text      |                                                                                          |
| `status`                   | text      | `in_progress` \| `completed` \| `failed` \| `hardlocked` \| `knowledge_gap`.             |
| `finalStatus`              | text      | `certified` \| `degraded` \| `hardlocked` \| `failed`.                                   |
| `outputStatus`             | text      | `delivered` \| `delivered_provisional` (`UNKNOWN` whether the literal is exactly this string) \| `withheld` \| `hardlocked` \| `failed`. |
| `currentPhaseIndex`        | integer   |                                                                                          |
| `publicationState`         | text      | `certified` \| `advisory` \| `withheld`.                                                 |
| `publicationReasonCode`    | text      | e.g. `CERTIFIED`, `ADVISORY_R6_FIELD_PROJECTION_GAP`, `WITHHELD_*`.                      |
| `isPublic`                 | boolean   | Controls visibility on `/v/:verificationId`.                                             |
| `publicShowPrompt`         | boolean   | Whether the user prompt is public.                                                       |
| `standardOutput`           | text      | Raw baseline AI output. Immutable.                                                       |
| `synthesizedOutput`        | text      | Final processed RESONANCE output.                                                        |
| `terminalTruthSnapshot`    | jsonb     | Immutable snapshot of terminal state.                                                    |
| `baselineSourceType`       | text      | `raw` \| `formatted` \| `summary` \| `fallback` \| `recovered_partial` \| `unavailable`. |
| `adaptiveIntelligence`     | jsonb     | Quality-gate data, cognitive-modeling artifacts, audit blobs.                            |

### 9.2 `phase_executions`

| Column            | Type    |
| ----------------- | ------- |
| `id`              | PK      |
| `sessionId`       | FK      |
| `phaseId`         | text    |
| `status`          | text    |
| `retries`         | integer |
| `providerUsed`    | text    |
| `stepHash`        | text    |
| `phaseInputHash`  | text    |
| `phaseOutputHash` | text    |
| `coherenceScore`  | real    |

### 9.3 `decision_certificates`

| Column                          | Type |
| ------------------------------- | ---- |
| `id`                            | PK   |
| `sessionId`                     | FK   |
| `certificateHash`               | text |
| `inputHash`                     | text |
| `constraintSelectionSnapshot`   | json |
| `validatedFields`               | json |
| `v2Output`                      | text |
| `publicNarration`               | json |

### 9.4 `session_replay`

| Column                  | Type           |
| ----------------------- | -------------- |
| `sessionId`             | PK / FK        |
| `input`                 | text           |
| `routeType`             | text           |
| `phaseOutputs`          | jsonb          |
| `finalState`            | jsonb          |
| `terminalTruthSnapshot` | jsonb          |

### 9.5 Storage interface methods

`server/storage.ts` exposes (subset relevant to publication / runs):

- `createSession`, `updateSessionStatus`,
- `createPhaseExecution`, `updatePhaseExecution`,
- `atomicFinalizeSession` (terminal transition in a transaction),
- `setSessionIsPublic`, `setSessionPublicShowPrompt`,
- `getSessionByVerificationId`,
- `persistTerminalTruthSnapshot`, `atomicCorrectTerminalTruthSnapshot`,
- `createOutputBundle`.

### 9.6 Canonical state machine

`shared/session-state-machine.ts` defines:

- `SESSION_STATUS = in_progress | completed | failed | hardlocked | knowledge_gap`
- `FINAL_STATUS = certified | degraded | hardlocked | failed`
- `OUTPUT_STATUS = delivered | withheld | hardlocked | failed`
- `isCanonicalCombination(status, finalStatus, outputStatus)` — every
  terminal write is checked against this, otherwise the finalization gate
  forces `HARDLOCK`.

Named transition helpers in
`server/lib/runtime/session-state-transitions.ts`:

- `markSessionCompleted` — clean delivered path.
- `degradeSession` — usable but uncertified.
- `withholdSession` — ADES enforcement / referee withhold.
- `hardlockSession` — integrity violation.
- `failSession` — infrastructure error.

---

## 10. Known Issues / Limitations

These are observed during this scan and intentionally NOT fixed under task
#897.

1. **DVC ↔ publication drift.** `decision-validity-certifier` can return
   `not_certified` (clarity / actionability failure) while
   `decidePublicationState` still resolves to `certified`. DVC failure is
   not enumerated as a publication blocker in
   `publication-state.ts`.
2. **Confidence label vs. confidence posture.** `mapConfidenceScore` exposes
   `Low / Medium / High` (numeric) while `PublicResponse.confidencePosture`
   exposes `not_enough_signal / useful_but_conditional / strongly_supported`
   (categorical). There is no enforced mapping between the two surfaces.
3. **R5 floor source.** `CONFIDENCE_FLOOR_VIOLATION` reads a per-phase floor
   from inline defaults (default `0.5`) rather than from a single shared
   constant. Changing the floor requires editing both the referee and any
   per-phase override.
4. **Quality-gate outcome ambiguity.** Q1–Q10 failure can leave `passed:
   false` while still proceeding to delivery (advisory background mode).
   The published surface does not always reflect that the quality gate did
   not pass.
5. **Banned-phrase stripping artifacts.** Deterministic regex removal in
   `BANNED_CHATBOT_PHRASES_RUNTIME` can produce orphaned punctuation when
   the model used a banned phrase as a transition.
6. **`outputStatus` literals.** `delivered_provisional` is referenced by the
   resolver but its presence in the `OUTPUT_STATUS` union is `UNKNOWN` —
   the union appears to enumerate four values
   (`delivered | withheld | hardlocked | failed`). Either the literal is
   stored as `delivered` with a flag, or the type is incomplete; this scan
   could not disambiguate.
7. **Per-phase IO contracts for phases 17–36.** No single source of truth in
   TypeScript; defined inline in `protocol/generated/protocol.phases.json`
   and consumed by the synthesizer. Engineers needing those fields must
   read the JSON directly.
8. **Hardlock category union.** `HardlockJustification.category` is
   referenced with several string literals across the codebase but is not
   exhaustively typed in `shared/governance-contract.ts` — so the set of
   valid categories is `UNKNOWN` at union level.
9. **Retry counts.** Per-phase retry policy (`retry-manager.ts`) uses
   inline constants per provider; `UNKNOWN` whether a single max-retries
   constant is shared across providers.
10. **Cross-run pattern engine inputs.** `cross-run-pattern-engine.ts`
    reads from `adaptiveIntelligence` jsonb shape; the schema of that blob
    is not formally typed (`UNKNOWN at field level`).

---

## 11. Current Tasks / Pending Work

This list is reconciled against the live task index supplied by the
project at the time of this export. Tasks listed in the project's "other
existing tasks" register are explicitly enumerated as `Cancelled`; the
only currently active task in the project is #897 (this document).

| Ref   | Title                                                       | State     | What it changes                                                                 |
| ----- | ----------------------------------------------------------- | --------- | ------------------------------------------------------------------------------- |
| #897  | RESONANCE system context export document                    | Active    | Adds this implementation-level reference document. Documentation only.          |
| —     | Expand RESONANCE plaque box by 10px to prevent overlap       | Cancelled | UI fix to the plaque box layout; no longer pursued.                             |
| —     | Redesign RESONANCE matrix                                    | Cancelled | Matrix UI redesign; no longer pursued.                                          |
| —     | Founder Mode                                                 | Cancelled | Redundant with admin role.                                                      |
| —     | Redesign comparison                                          | Cancelled | Superseded by a newer task.                                                     |
| —     | Sacred Cog                                                   | Cancelled | Completed earlier as task #23.                                                  |
| —     | Data Lockdown                                                | Cancelled | Completed in a prior session.                                                   |
| —     | Security Fixes                                               | Cancelled | Completed in a prior session.                                                   |
| —     | Execution Integrity                                          | Cancelled | Completed in a prior session.                                                   |
| —     | Fix stale runtime estimates                                  | Cancelled | Covered by task #30.                                                            |
| —     | Rebuild production bundle                                    | Cancelled | Completed as task #39.                                                          |
| —     | Admin Executive Summary                                      | Cancelled | Completed as task #40.                                                          |
| —     | Phase Engine                                                 | Cancelled | Cancelled by user.                                                              |
| —     | Remove Log Sessions                                          | Cancelled | Cancelled by user.                                                              |
| —     | Engine animation flicker                                     | Cancelled | Merged into task #124.                                                          |
| —     | External constraint scoring                                  | Cancelled | Merged into task #124.                                                          |
| —     | Phase 15b architecture                                       | Cancelled | Merged into task #124.                                                          |
| —     | Cycling placeholder prompts                                  | Cancelled | Merged into task #124.                                                          |
| —     | Sanitize protocol output                                     | Cancelled | Completed in the session with task #121.                                        |
| —     | Clickable dashboard                                          | Cancelled | Merged into task #124.                                                          |
| —     | Side-by-side comparison                                      | Cancelled | Merged into task #124.                                                          |

`UNKNOWN`: The on-disk `.local/tasks/*.md` directory contains many task
markdown files that pre-date the current project task register
(some referenced as "completed in prior session" above). Whether any of
them represent live work outside the register cannot be confirmed from
the project state available to this scan; section 11 reflects only the
register that the project currently treats as authoritative.

---

## Appendix A — File index

Pipeline / orchestration:

- `server/lib/runtime/phase-controller.ts`
- `server/lib/runtime/executors/phase-executor.ts`
- `server/lib/runtime/executors/phase-9b-executor.ts`
- `server/lib/runtime/executors/phase-15b-executor.ts`
- `server/lib/runtime/phase-classification.ts`
- `server/lib/runtime/phase-dependency-map.ts`
- `protocol/generated/protocol.phases.json`

Routing / families / governor:

- `server/lib/runtime/decision-route-authority.ts`
- `server/lib/runtime/route-families.ts`
- `server/lib/runtime/execution-governor.ts`
- `server/lib/runtime/route-audit-logger.ts`

Synthesis / resolution:

- `server/lib/runtime/final-answer-synthesizer.ts`
- `server/lib/runtime/final-answer-resolver.ts`
- `server/lib/runtime/synthesis-correction-layer.ts`
- `server/lib/runtime/synthesis-correction-cache.ts`
- `server/lib/runtime/finalization-rescue.ts`
- `server/lib/runtime/final-language-sharpening.ts`
- `server/lib/runtime/output-bundle-assembler.ts`
- `server/lib/runtime/output/public-response-assembler.ts`

Validation / gating / referee:

- `server/lib/runtime/cross-phase-contradiction-referee.ts`
- `server/lib/runtime/quality-gate.ts`
- `server/lib/runtime/decision-alignment-gate.ts`
- `server/lib/runtime/evidence-alignment-gate.ts`
- `server/lib/runtime/ethics-quality-gate.ts`
- `server/lib/runtime/sufficiency-gate.ts`
- `server/lib/runtime/finalization-gate.ts`
- `server/lib/runtime/delivery-gate.ts`
- `server/lib/runtime/memory-gate.ts`
- `server/lib/validation/capability-gate.ts`
- `server/lib/runtime/hardlock-manager.ts`
- `server/lib/runtime/hard-withhold-utils.ts`
- `server/lib/runtime/absolute-decision-enforcer.ts`
- `server/lib/runtime/ades-containment.ts`
- `server/lib/runtime/ades-constants.ts`
- `server/lib/runtime/validators/index.ts`

Publication / certificate:

- `server/lib/runtime/publication-state.ts`
- `server/lib/runtime/decision-certificate-generator.ts`
- `server/lib/runtime/decision-validity-certifier.ts`
- `server/lib/runtime/certificate-required-fields.ts`
- `server/lib/runtime/decision-serializers.ts`
- `shared/publication-contract.ts`
- `shared/governance-contract.ts`
- `shared/hardlock-public-contract.ts`
- `shared/public-mappings.ts`
- `shared/canonical-types.ts`

Persistence:

- `shared/schema.ts`
- `shared/session-state-machine.ts`
- `server/storage.ts`
- `server/db.ts`
- `server/lib/runtime/session-state-transitions.ts`
- `server/lib/runtime/session-tracker.ts`
- `server/lib/runtime/session-replay-engine.ts`
- `server/lib/runtime/decision-state.ts`
- `server/lib/runtime/report-state.ts`
- `migrations/`

Routes:

- `server/routes.ts`
- `server/v1-routes.ts`
- `server/auth-routes.ts`
- `server/routers/`
- `server/lib/admin-access-control/`
