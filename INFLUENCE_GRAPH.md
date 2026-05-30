# RESONANCE Runtime Influence Graph
  **Audit scope**: symbol-extractor.ts → tone-classifier/** → route-detection.ts → route-families.ts →
  constraint-selection-engine.ts → decision-convergence-engine.ts → authoritative-synthesis-state.ts →
  final-answer-synthesizer.ts → truth-integrity.ts → public-response-for-session.ts

  **Date**: 2026-05-30  
  **Classification legend**

  | Label | Meaning |
  |---|---|
  | **GOVERNING** | Primary gating authority: its value determines whether output is published, which content is used, or what posture/confidence the published body carries. Non-bypassable. |
  | **CONTRIBUTING** | Shapes the synthesis prompt or gates a specific sub-behavior, but is not the single authority over publication outcome. |
  | **COSMETIC** | Affects phrasing or tone register of the output but not substantive content, posture, or publication decision. |
  | **AUDIT-ONLY** | Captured and stored for observability/admin readback. Never read back into the synthesis pipeline during the same session. |
  | **DEAD** | Produced or intended as a signal but has no code path that reads it during synthesis or arbitration. |

  ---

  ## 1. symbol-extractor.ts

  ### Signal: `symbolicProfile` (DB write)
  - **Produced where**: `server/lib/runtime/symbol-extractor.ts` — `extractSymbolicProfile()`
  - **Stored where**: `audit_logs` table, `log_type = "symbolic_extraction"` — fire-and-forget (`void` call, no await)
  - **Consumed where**: Read back by `authoritative-synthesis-state.ts` when building the `symbolic` sub-object of ASS (only if `AUTHORITATIVE_SYNTHESIS_STATE_V1=true`)
  - **What it affects**: Populates `ass.symbolic.{symbols, emotionalFrame, archetype, symbolicBasis, toneCode, isGoverning, symbolicUncertainty}`. All downstream effects flow through ASS (see §6).

  > The DB write itself is **AUDIT-ONLY**. The signal only becomes influential once ASS reads it back — at which point it is subject to ASS classification (see §6.3 Symbolic block).

  ---

  ### Signal: `symbolicUncertainty` (boolean on ASS symbolic sub-object)
  - **Produced where**: symbol-extractor → ASS builder
  - **Stored where**: `ass.symbolic.symbolicUncertainty` (in-memory on SynthesisInput)
  - **Consumed where**: `final-answer-synthesizer.ts` → `buildSymbolicBlock()` (line 2460):
    `if (!ass?.symbolic?.isGoverning || ass.symbolic.symbolicUncertainty) return ""`
  - **What it affects**: Binary gate. When `true`, the entire symbolic prompt block is suppressed regardless of other symbolic fields.

  **Classification: GOVERNING** (over symbolic block injection; `true` = full suppression)

  ---

  ### Signal: `symbolic.isGoverning` (boolean on ASS)
  - **Produced where**: symbol-extractor → ASS builder (set `true` when route is `symbolic_creative_platform` or `personal_advisory_reflection` with real symbolic content)
  - **Consumed where**: `buildSymbolicBlock()` — same guard as `symbolicUncertainty` above
  - **What it affects**: Enables the symbolic prompt block when `true` AND `symbolicUncertainty=false`.

  **Classification: GOVERNING** (over symbolic block injection)

  ---

  ## 2. tone-classifier/** (TC1–TC8)

  ### Signal: `toneClassification` object
  - **Produced where**: `server/lib/runtime/tone-classifier/index.ts`
  - **Stored where**: `adaptiveIntelligence.toneClassification` (DB session record)
  - **Consumed where**:
    1. `authoritative-synthesis-state.ts`: reads `toneClassification.toneCode` → maps to `ass.symbolic.toneCode`
    2. `final-answer-synthesizer.ts` → `buildSymbolicBlock()` (line 2463): injects `"- Tone register: {toneCode}"` into symbolic prompt block (only when symbolic block is active)
  - **What it affects**: A one-line tone hint inside the symbolic advisory block. Tells the LLM what emotional register to use. Does not affect posture, confidence, phase set, or arbitration.

  **Classification: COSMETIC** (style phrase in prompt, no content/posture authority)

  ---

  ### Signal: Phase-weight deltas (TC2/TC6 packaging hints, ±0.15)
  - **Produced where**: tone-classifier TC2 and TC6 code paths
  - **Stored where**: `adaptiveIntelligence.toneClassification.phaseWeightDeltas`
  - **Consumed where**: Not observed to feed route-detection.ts, constraint selection, or synthesis prompt builders. No call site found in final-answer-synthesizer.ts or authoritative-synthesis-state.ts that reads `phaseWeightDeltas` to modify which phases run or what is injected.
  - **What it affects**: Nothing observable in the synthesis pipeline at this time.

  **Classification: DEAD** (produced but no consuming call site found in synthesis or publication path)

  ---

  ### Signal: TC5 ADES gate signal
  - **Produced where**: tone-classifier TC5 code path
  - **Stored where**: `adaptiveIntelligence.toneClassification.adesGate`
  - **Consumed where**: `server/lib/runtime/absolute-decision-enforcer.ts` — enforces ADES policy. Passes `AdesRecoverySignal` into `SynthesisInput.adesRecovery`. The synthesizer checks `adesRecovery` to determine whether advisory recovery is available.
  - **What it affects**: May suppress or enable the advisory recovery path. The recovery body (`advisoryRecovery`) is one of the two candidates collected by `truthIntegrityGate`.

  **Classification: CONTRIBUTING** (gates advisory recovery availability, which is a gate input — but not the primary synth body)

  ---

  ## 3. route-detection.ts

  ### Signal: `phaseIds[]` (ordered phase array)
  - **Produced where**: `detectPhaseRoute()` in `server/lib/runtime/route-detection.ts`
  - **Stored where**: `adaptiveIntelligence.phaseRoute` (DB session record)
  - **Consumed where**: Phase execution engine — the runtime executes exactly these phases in this order. No phase outside `phaseIds` runs. `evaluateRouteAdaptation()` can add/remove phases mid-execution based on spine output.
  - **What it affects**: Determines the totality of phase outputs that feed `SynthesisInput.phaseOutputs`. Since the synthesizer uses `phaseOutputs` as its evidence base, this is the upstream governor of synthesis content.

  **Classification: GOVERNING** (the phase set is the evidence base for all downstream synthesis)

  ---

  ### Signal: `routeProfile` ("full" | "creative" | "analysis" | "psych" | "express")
  - **Produced where**: `detectPhaseRoute()` — derived from `phaseIds` cardinality and psych flag
  - **Stored where**: `adaptiveIntelligence.routeProfile` (DB)
  - **Consumed where**:
    1. `SynthesisInput.routeProfile` → `selectAndBuildSynthesisPrompt()` fallback when `lockedRouteFamily` is absent
    2. `applySynthesisCandidateContract()` → `mapRouteProfileToRouteFamily()` for validator routing
    3. Express path (`profile === "express"`) → bypasses full phase set; 2-phase pipeline
  - **What it affects**: Synthesis prompt builder selection (which route-specific prompt is built); validator routing; express vs full pipeline.

  **Classification: GOVERNING** (controls synthesis prompt builder dispatch and validator routing)

  ---

  ### Signal: `complexityTier` ("express" | "standard" | "deep")
  - **Produced where**: `classifyComplexity()` + overrides in `detectPhaseRoute()`
  - **Stored where**: `adaptiveIntelligence.complexityTier`
  - **Consumed where**: `getSynthesisBudget()` / `GovernorTier` mapping in `execution-governor.ts`; express tier triggers 2-phase pipeline; `STANDARD_CLOSING` vs `CLOSING_SEQUENCE` selection in phase activation.
  - **What it affects**: Phase set composition (standard closing = {23,24} vs full closing = {19-24}); synthesis budget (token limits, retry allowances).

  **Classification: GOVERNING** (determines phase set closing sequence and synthesis token budget)

  ---

  ### Signal: `routeMutationLog`
  - **Produced where**: `detectPhaseRoute()` → `createInitialMutationLog()`; updated by `evaluateRouteAdaptation()`
  - **Stored where**: `adaptiveIntelligence.routeMutationLog` (DB)
  - **Consumed where**: Admin readback API only (`/api/admin/sessions/:id/adaptive-intelligence`)
  - **What it affects**: Nothing in synthesis or publication pipeline.

  **Classification: AUDIT-ONLY**

  ---

  ## 4. route-families.ts

  ### Signal: `lockedRouteFamily` (string — one of 8 registered families)
  - **Produced where**: `server/lib/runtime/route-families.ts` — pre-execution classifier; stored on `adaptiveIntelligence.lockedRouteFamily`
  - **Stored where**: `adaptiveIntelligence.lockedRouteFamily` (DB)
  - **Consumed where**:
    1. `final-answer-synthesizer.ts` → `selectAndBuildSynthesisPrompt()` (line 3071): if `lockedId` matches a registered family, dispatches to that family's builder INSTEAD of generic `buildSynthesisPrompt()`. Families: `personal_advisory_reflection`, `research_analysis_evidence`, `decision_ethics_tradeoff`, `symbolic_creative_platform`, `factual_retrieval_grounded`, `comparative_analysis_structured`.
    2. `runPersonalAdvisoryQualityGate()`: triggered only when `lockedRouteFamily === "personal_advisory_reflection"`
    3. Symbolic advisory recovery path (line 8652-8653): gated on `lockedRouteFamily === "symbolic_creative_platform" || "personal_advisory_reflection"`
    4. `applySynthesisCandidateContract()` → `mapRouteProfileToRouteFamily(input.lockedRouteFamily)` for validator selection (PREFERRED over routeProfile)
    5. `voiceProfile` computation in ASS builder via `mapRouteFamilyToVoice()`
  - **What it affects**: Which synthesis prompt is built (the most consequential fork in the synthesizer); which post-synthesis quality gate runs; whether symbolic recovery is available; which synthesis validator fires.

  **Classification: GOVERNING** (primary dispatch authority for synthesis prompt builder selection)

  ---

  ### Signal: `voiceProfile` (derived from lockedRouteFamily)
  - **Produced where**: `authoritative-synthesis-state.ts` → `inferVoiceProfile(buyerVertical, routeFamily, ...)`
  - **Stored where**: `ass.domain.voiceProfile` (in-memory on SynthesisInput)
  - **Consumed where**: `final-answer-synthesizer.ts` → `buildDomainVoiceInstructions(voiceProfile)` (line 2472) → appended to synthesis prompt in all builder paths (generic, route-specific, red-team, fallback)
  - **What it affects**: Domain-specific delivery instructions in the synthesis prompt. E.g., "legal" voice → formal citation style; "clinical" → medical precision framing. Affects phrasing but not posture or arbitration.

  **Classification: COSMETIC** (delivery style instruction; does not govern posture, confidence, or publication decision)

  ---

  ## 5. constraint-selection-engine.ts

  ### Signal: `dominantConstraint` (string)
  - **Produced where**: `runConstraintSelectionEngine()` — pairwise tournament via `gpt-4.1-mini`; winner selected by 5-criterion sequential evaluation (non_recoverability → time_sensitivity → dependency_impact → systemic_cascade → financial_impact)
  - **Stored where**: `decisionState.dominantConstraint` (DB via DecisionState); `decisionState.constraintSelection.dominant`
  - **Consumed where**:
    1. `authoritative-synthesis-state.ts` → `ass.governing.dominantConstraint` (with low-confidence annotation when `cannotCertifyReasons` includes `"generic_dominant_constraint"`)
    2. `final-answer-synthesizer.ts` → `buildGoverningStateBlock()` (line 2399): injected as `[DOMINANT CONSTRAINT]: ...` tagged block in synthesis prompt
    3. `final-answer-synthesizer.ts` → `buildDecisionStackPrompt()` (line 7806): `DOMINANT CONSTRAINT: ${state.dominantConstraint}`
    4. `runPreSynthesisEnforcementSequence()` → `validateDominantConstraintGrounding()`: hard-fail gate — if dominant constraint is not grounded in user input, synthesis is blocked
    5. `buildPreSynthesisDiscardContext()` → appends `[CONSTRAINT DISCARD ENFORCEMENT]` block to prompt, naming which constraints were eliminated and must not appear in output
  - **What it affects**: The primary semantic anchor of the synthesis prompt for decision-shaped sessions. Every reasoning, risk, and decision element in the synthesized output must be anchored to this constraint (enforced by discard context block).

  **Classification: GOVERNING** (primary content anchor for decision-route synthesis; enforced by both prompt injection and hard-fail pre-synthesis gate)

  ---

  ### Signal: `constraintSelection.discarded[]`
  - **Produced where**: `runConstraintSelectionEngine()` — losing tournament candidates
  - **Stored where**: `decisionState.constraintSelection.discarded[]`
  - **Consumed where**: `buildPreSynthesisDiscardContext()` → `[CONSTRAINT DISCARD ENFORCEMENT — PRE-SYNTHESIS]` prompt block listing every discarded constraint label and synonym that must NOT appear in output
  - **What it affects**: Instructs the LLM to actively suppress eliminated constraints from synthesized body.

  **Classification: GOVERNING** (active suppression enforcement in synthesis prompt)

  ---

  ### Signal: `confidenceAdjustment` (numeric cap from tournament)
  - **Produced where**: `runConstraintSelectionEngine()` — collapse risk, zero-candidate fallback, or underflow → `confidenceLabelToScore("Low")`
  - **Stored where**: `decisionState` (passed to ASS builder)
  - **Consumed where**: ASS builder → `synthesisAuthority.cannotCertifyReasons` population; downstream `TruthIntegrityResult.confidence` is blocked from exceeding this cap
  - **What it affects**: Caps the `ConfidenceTier` the gate can assign to the published body.

  **Classification: GOVERNING** (caps published confidence tier)

  ---

  ### Signal: `constraintSelection.selectionTrace` (audit object)
  - **Produced where**: `runConstraintSelectionEngine()` — full trace of tournament steps
  - **Stored where**: `decisionState.constraintSelection.selectionTrace` (DB)
  - **Consumed where**: Admin readback only; `runPreSynthesisEnforcementSequence()` reads `protectedSystemOverrideFired` flag to enforce a domain-level hard-fail check
  - **What it affects**: One hard-fail check (`protectedSystemOverrideFired` + dominant is still an override target → synthesis blocked). Otherwise audit-only.

  **Classification: CONTRIBUTING** (the `protectedSystemOverrideFired` sub-field is a hard-fail gate input; remainder is audit-only)

  ---

  ### Signal: `extractConstraintsFromPhaseOutputs()` intermediate extraction
  - **Produced where**: Phase outputs → regex + LLM extraction within `runConstraintSelectionEngine()`
  - **Stored where**: In-memory only during tournament
  - **Consumed where**: Feeds the tournament; not stored separately
  - **What it affects**: Inputs to the tournament only.

  **Classification: CONTRIBUTING** (necessary input to dominant-constraint selection; no independent downstream read)

  ---

  ## 6. authoritative-synthesis-state.ts

  ### Signal: `AuthoritativeSynthesisState` object (ASS)
  - **Produced where**: `buildAuthoritativeSynthesisState(decisionState, lockedRouteFamily)` in `server/lib/runtime/authoritative-synthesis-state.ts`
  - **Stored where**: `SynthesisInput.authoritativeSynthesisState` (in-memory; not persisted as a separate DB column)
  - **Feature flag**: `AUTHORITATIVE_SYNTHESIS_STATE_V1=true` — when off, ASS is null and all builders fall back to legacy phase-content paths
  - **Consumed where**: `synthesizeFinalAnswer()` line 8308-8316 — resolved once at dispatch entry; passed to all builders via `_dispatchInput`

  #### 6.1 `ass.governing` sub-object (finalDecision, dominantConstraint, primaryRisk, reversalThreshold, stabilityVerdict, recommendedAction, confidenceScore)
  - **Consumed where**: `buildGoverningStateBlock()` → injected as tagged blocks `[FINAL DECISION]`, `[DOMINANT CONSTRAINT]`, `[PRIMARY RISK]`, `[REVERSAL THRESHOLD]`, `[STABILITY]`, `[RECOMMENDED ACTION]` into synthesis prompt header
  - **What it affects**: The primary content of the synthesis prompt for decision sessions. The LLM is instructed to anchor all output to these blocks.

  **Classification: GOVERNING** (primary prompt content authority for decision-route sessions)

  ---

  #### 6.2 `ass.synthesisAuthority` sub-object (cannotCertify, cannotCertifyReasons, confidence)
  - **Consumed where**: `buildGoverningStateBlock()` (line 2400-2422): when `cannotCertifyReasons` includes `"generic_dominant_constraint"`, dominant constraint is annotated `[DOMINANT CONSTRAINT — LOW CONFIDENCE]`; `[GAPS]` block lists all reasons
  - **What it affects**: Degrades the confidence framing in the synthesis prompt; signals to LLM that gaps exist.

  **Classification: GOVERNING** (confidence degradation signal; affects posture annotation in prompt)

  ---

  #### 6.3 `ass.symbolic` sub-object (isGoverning, symbolicUncertainty, toneCode, archetype, emotionalFrame, symbols, symbolicBasis)
  - **Consumed where**: `buildSymbolicBlock()` (line 2459-2465): gated on `isGoverning=true && !symbolicUncertainty`; injects tone register, archetype, emotional frame, and symbol list as interpretive possibility block
  - **What it affects**: Adds an interpretive framing block for symbolic/advisory routes. Tone and archetype hints are style/framing — not content anchors.

  **Classification: CONTRIBUTING** (injected block shapes advisory output framing but is subordinate to governing block; suppressed entirely by `symbolicUncertainty=true`)

  ---

  #### 6.4 `ass.domain.voiceProfile`
  - **Consumed where**: `buildDomainVoiceInstructions()` in all builder paths
  - **What it affects**: Delivery style instructions (see §4 voiceProfile)

  **Classification: COSMETIC** (style/delivery framing, not content authority)

  ---

  #### 6.5 `ass.support.selectedPhaseExcerpts[]`
  - **Consumed where**: `buildGoverningStateBlock()` — phase excerpts appended as role-tagged evidence blocks after governing fields
  - **What it affects**: Provides the LLM with curated phase evidence anchored to the governing state. Replaces raw phase content blob with a compact, role-tagged format when ASS is active.

  **Classification: CONTRIBUTING** (evidence supply to synthesis prompt; filtered/curated but not the governing authority)

  ---

  ### Signal: `_assHasGoverningFields()` validation
  - **Produced where**: `synthesizeFinalAnswer()` entry
  - **Consumed where**: If ASS fails this check (all governing fields absent), `_preResolved` is set null and the legacy synthesis path is used
  - **What it affects**: Binary gate — determines whether the ASS path or legacy path runs.

  **Classification: GOVERNING** (over ASS path activation)

  ---

  ### Signal: Specificity gate (diagnostic + conditional retry)
  - **Produced where**: `_checkOutputSpecificity()` inside `synthesizeFinalAnswer()`
  - **Consumed where**: Triggers one synthesis retry when ASS is active and output lacks ≥2 non-trivial token overlaps with input; on repeated failure sets `lowSpecificity=true, substitutionSuspected=true` on result
  - **What it affects**: May replace synthesized output with retry output; tags result for observability.

  **Classification: CONTRIBUTING** (can replace synthesized output with retry; but tagged output still passes to arbitration gate unchanged)

  ---

  ## 7. decision-convergence-engine.ts

  ### Signal: `convergenceResult` (all fields)
  - **Produced where**: `server/lib/runtime/decision-convergence-engine.ts` — post-synthesis scoring
  - **Stored where**: `decisionState.convergenceResult` (DB); admin API readback
  - **Consumed where**: Admin API only (`/api/admin/sessions/:id/adaptive-intelligence`). No call site reads `convergenceResult` during synthesis or within `public-response-for-session.ts`.
  - **What it affects**: Nothing in the publication pipeline. Post-hoc audit artifact only.

  **Classification: AUDIT-ONLY** (post-synthesis; does not feed back into synthesis body or arbitration)

  ---

  ## 8. final-answer-synthesizer.ts (as consumer hub)

  This file is the primary consumer. It produces `SynthesisResult.synthesizedOutput`, which is then arbitrated by `truthIntegrityGate`. Key consumption summary:

  | Input signal | How consumed | Signal classification |
  |---|---|---|
  | `authoritativeSynthesisState` | `buildGoverningStateBlock()` + `buildSymbolicBlock()` + voice instructions | GOVERNING |
  | `lockedRouteFamily` | Builder dispatch fork; advisory quality gate; symbolic recovery gate; validator routing | GOVERNING |
  | `routeProfile` | Fallback builder dispatch; validator routing (when no locked family) | GOVERNING |
  | `cognitiveMode` | `getCognitiveModeDeliveryProfile()` → injected as mode-specific delivery block in all builders | CONTRIBUTING |
  | `phaseOutputs[]` | Evidence base for all synthesis builders | GOVERNING (upstream) |
  | `warmStartArtifacts[]` | Advisory context; synthesizer explicitly never substitutes for canonical phase output | CONTRIBUTING |
  | `hasSourceDocument` | Mandatory structural-block contract for financial/real-estate domains when `true` | CONTRIBUTING |
  | `adesRecovery` | Controls whether advisory recovery body is available for gate | CONTRIBUTING |
  | `outputStatus` / `sessionTerminalClass` | Hard withhold enforcement — when set, synthesis short-circuits to ADES envelope | GOVERNING |
  | `governorTier` | Token budget and retry allowances via `getSynthesisBudget()` | CONTRIBUTING |
  | `integrityScore` | Passed through to `SynthesisResult`; affects downstream confidence tier mapping | CONTRIBUTING |

  ---

  ## 9. truth-integrity.ts → `truthIntegrityGate()`

  ### Signal: `TruthIntegrityResult` (body, posture, confidence, metadata)
  - **Produced where**: `shared/truth-integrity.ts` — `truthIntegrityGate({ synth, advisoryRecovery })`
  - **Stored where**: `public-response-for-session.ts` reads result synchronously; `TruthIntegrityMetadata` written to `session.adaptiveIntelligence.truthIntegrityMetadata` for admin readback
  - **Consumed where**: `public-response-for-session.ts` — sole arbitration before any body is externally observable

  **Internal blocks and their classifications:**

  | Block | Mechanism | Classification |
  |---|---|---|
  | **Block A** — claim-overlap arbitration | Jaccard ≥ 0.60 OR subject+verb match across synth/recovery candidates; selects `dominantCandidate` | GOVERNING |
  | **Block B** — candidate selection rules | Single candidate → low confidence cap; ≥2 with no agreement → no dominant (WITHHOLD) | GOVERNING |
  | **Block C** — coherence validation | coherence < 0.40 → WITHHOLD floor; 0.40–0.75 → medium; ≥ 0.75 → high (capped by agreement type) | GOVERNING |
  | **Block D** — confidence-language rewrite | `enforceConfidenceAlignment()` rewrites high-confidence phrases to match assigned tier; post-rewrite banned-language re-check | GOVERNING (posture language enforcement) |
  | **Block E** — repair-drift fallback | Jaccard of core-conclusion tokens pre/post-repair ≥ 0.70 required; fail → try next candidate on synth→recovery ladder; exhausted → WITHHOLD | GOVERNING |
  | **Block F** — WITHHOLD envelope | `buildTruthIntegrityWithholdBody()` → canonical no-usable-answer envelope from `PUBLIC_WITHHELD_ANSWER_PARTS` | GOVERNING |
  | **Block G** — metadata | `TruthIntegrityMetadata` (10 locked fields + diagnostic fields) → admin readback | AUDIT-ONLY (metadata itself; verdict fields above are GOVERNING) |

  **`withholdReasonCode`** (6-value enum: `no_viable_candidate | repair_drift | coherence_floor | internal_contradiction | agreement_decision_withhold | banned_after_rewrite`)  
  **Classification: GOVERNING** (each value corresponds to an exact WITHHOLD branch; attributable in admin audit without re-run)

  **F-002 — Baseline Authority Lock**: baseline (`standardOutput`) is permanently removed as a gate candidate. Type `"baseline"` is not in `CandidateType`. Any reintroduction is a compile error.  
  **Classification: GOVERNING** (structural enforcement — baseline can never be the published body)

  ---

  ## 10. public-response-for-session.ts (terminal consumer)

  ### Signal flow at this layer:

  ```
  synthesizeFinalAnswer()
    └─ synthesizedOutput
        └─ truthIntegrityGate({ synth: synthesizedOutput, advisoryRecovery })
              └─ TruthIntegrityResult { body, posture, confidence, metadata }
                    └─ canonicalFinalAnswer override (v2-output-authority, when present)
                          └─ publicFinalAnswer → session.publicFinalAnswer
  ```

  | Signal | Source | Classification |
  |---|---|---|
  | `truthIntegrityGate` result | `shared/truth-integrity.ts` | GOVERNING (sole arbitration) |
  | `canonicalFinalAnswer` (v2-output-authority) | `server/lib/runtime/v2-output-authority.ts` | GOVERNING (overrides gate body when present) |
  | `standardOutput` (baseline) | session computation | DEAD at publication (F-002 lock; never collected by gate; comparison display only) |
  | `advisoryRecovery` | ADES + recovery synthesizer | CONTRIBUTING (gate candidate; only chosen when primary synth fails arbitration) |
  | `withheldCauses[]` | gate metadata | AUDIT-ONLY (admin readback; not in public body) |
  | `publicState` mapping | gate `posture` → `"certified" | "advisory" | "withheld"` | GOVERNING (controls UI state displayed to user) |

  ---

  ## Summary Table: All Signals by Classification

  ### GOVERNING

  | Signal | Origin | Governs |
  |---|---|---|
  | `phaseIds[]` from `detectPhaseRoute()` | route-detection.ts | Phase set = synthesis evidence base |
  | `routeProfile` | route-detection.ts | Synthesis builder dispatch (fallback) |
  | `complexityTier` | route-detection.ts | Phase closing set; synthesis token budget |
  | `lockedRouteFamily` | route-families.ts | Primary synthesis builder dispatch; validator routing |
  | `dominantConstraint` | constraint-selection-engine.ts | Primary content anchor + discard enforcement |
  | `constraintSelection.discarded[]` | constraint-selection-engine.ts | Active suppression of eliminated constraints in prompt |
  | `confidenceAdjustment` cap | constraint-selection-engine.ts | Caps published confidence tier |
  | `authoritativeSynthesisState.governing.*` | authoritative-synthesis-state.ts | All governing-field prompt blocks |
  | `authoritativeSynthesisState.synthesisAuthority` | authoritative-synthesis-state.ts | Confidence degradation annotation |
  | `_assHasGoverningFields()` gate | authoritative-synthesis-state.ts | ASS vs legacy path selection |
  | `symbolic.isGoverning` + `!symbolicUncertainty` | symbol-extractor → ASS | Symbolic block injection gate |
  | `outputStatus` / `sessionTerminalClass` | upstream hard-withhold gate | Short-circuits synthesis to ADES envelope |
  | `truthIntegrityGate` (Blocks A–F) | truth-integrity.ts | Sole non-bypassable publication arbitration |
  | `canonicalFinalAnswer` (v2-output-authority) | v2-output-authority.ts | Overrides gate body post-arbitration |
  | `publicState` mapping | public-response-for-session.ts | User-visible publication state |

  ### CONTRIBUTING

  | Signal | Origin | Contributes to |
  |---|---|---|
  | TC5 ADES gate signal | tone-classifier | Advisory recovery availability (gate candidate supply) |
  | `ass.symbolic.*` block | symbol-extractor → ASS | Interpretive framing in advisory/symbolic routes |
  | `ass.support.selectedPhaseExcerpts[]` | ASS builder | Curated phase evidence in prompt |
  | `cognitiveMode` | cognitive-mode.ts | Delivery-mode instructions in all builders |
  | `warmStartArtifacts[]` | warm-start pipeline | Advisory context (never substituted for phase output) |
  | `hasSourceDocument` | session metadata | Structural scaffold block in financial/real-estate domain |
  | `adesRecovery` signal | absolute-decision-enforcer | Advisory recovery body availability |
  | `governorTier` | execution-governor.ts | Token budget + retry allowances |
  | `integrityScore` | phase engine | Downstream confidence tier mapping |
  | `constraintSelection.selectionTrace.protectedSystemOverrideFired` | constraint-selection-engine.ts | One hard-fail pre-synthesis check |
  | Specificity gate retry | ASS path in synthesizer | May replace primary synthesis output with retry |
  | `extractConstraintsFromPhaseOutputs()` intermediates | constraint-selection-engine.ts | Tournament inputs; no independent downstream read |

  ### COSMETIC

  | Signal | Origin | Cosmetic effect |
  |---|---|---|
  | `toneCode` (TC tone register) | tone-classifier → ASS symbolic | "Tone register: X" phrase in symbolic prompt block |
  | `voiceProfile` / `ass.domain.voiceProfile` | route-families → ASS domain | `buildDomainVoiceInstructions()` delivery style block |

  ### AUDIT-ONLY

  | Signal | Origin | Stored in |
  |---|---|---|
  | `symbolicProfile` DB write | symbol-extractor.ts (fire-and-forget `void`) | `audit_logs` table |
  | `convergenceResult` (all fields) | decision-convergence-engine.ts | `decisionState.convergenceResult`; admin API |
  | `routeMutationLog` | route-detection.ts | `adaptiveIntelligence.routeMutationLog`; admin API |
  | `TruthIntegrityMetadata` Block G fields | truth-integrity.ts | `adaptiveIntelligence.truthIntegrityMetadata`; admin API |
  | `withheldCauses[]` | public-response-for-session.ts | Session outcome record; never in public body |
  | `constraintSelection.selectionTrace` (non-override fields) | constraint-selection-engine.ts | `decisionState`; admin API |

  ### DEAD

  | Signal | Origin | Why dead |
  |---|---|---|
  | `toneClassification.phaseWeightDeltas` (TC2/TC6, ±0.15) | tone-classifier | No consuming call site found in synthesizer, route-detection.ts, or ASS builder. Stored in `adaptiveIntelligence.toneClassification` but never read to alter phase inclusion or prompt content. |
  | `standardOutput` (baseline) at publication | session computation | F-002 Baseline Authority Lock permanently removes it from gate candidates. `CandidateType` no longer includes `"baseline"` — reintroduction is a compile error. Used only for comparison display. |

  ---

  ## Critical Path (shortest governing chain from input to publication)

  ```
  User input
    │
    ├─ detectPhaseRoute() ──────────────────────────── phaseIds[] [GOVERNING]
    │                                                      │
    │                                                      ▼
    │                                              Phase execution
    │                                                      │
    ├─ lockedRouteFamily classifier ─────────────── lockedRouteFamily [GOVERNING]
    │
    ├─ runConstraintSelectionEngine()
    │     └─ pairwise tournament ────────────────── dominantConstraint [GOVERNING]
    │                                                  + discarded[] [GOVERNING]
    │                                                  + confidenceAdjustment [GOVERNING]
    │
    ├─ buildAuthoritativeSynthesisState()
    │     (AUTHORITATIVE_SYNTHESIS_STATE_V1=true)
    │     └─ governing.*, synthesisAuthority ────── ASS [GOVERNING]
    │        symbolic.isGoverning+uncertainty
    │
    ▼
  synthesizeFinalAnswer(SynthesisInput)
    ├─ _assHasGoverningFields() gate ─────────────── ASS vs legacy path [GOVERNING]
    ├─ selectAndBuildSynthesisPrompt()
    │     ├─ lockedRouteFamily dispatch ──────────── prompt builder [GOVERNING]
    │     ├─ buildGoverningStateBlock() ──────────── [FINAL DECISION] etc. [GOVERNING]
    │     ├─ buildDomainVoiceInstructions() ──────── style [COSMETIC]
    │     ├─ buildSymbolicBlock() ────────────────── (gated) [CONTRIBUTING]
    │     └─ cognitiveMode block ─────────────────── [CONTRIBUTING]
    └─ synthesizedOutput
          │
          ▼
  truthIntegrityGate({ synth, advisoryRecovery })   [GOVERNING — non-bypassable]
    ├─ Block A: claim-overlap arbitration
    ├─ Block C: coherence validation (< 0.40 → WITHHOLD)
    ├─ Block D: confidence-language rewrite
    ├─ Block E: repair-drift fallback ladder
    └─ TruthIntegrityResult { body, posture, confidence }
          │
          ▼
  canonicalFinalAnswer override (v2-output-authority)  [GOVERNING if present]
          │
          ▼
  publicFinalAnswer → publicState (certified | advisory | withheld)
  ```
  