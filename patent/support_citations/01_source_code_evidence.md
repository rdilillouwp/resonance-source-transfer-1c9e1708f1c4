> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Source Code Evidence and Specification Cross-References

*Maps each claim element to specific source code locations, module comments, and specification passages that provide written description and enablement support under 35 U.S.C. § 112.*

---

## Evidence Table by Claim

### CLAIM 1 / CLAIM 2 — Multi-Phase Routing (System + Method)

| Claim Element | Source File | Function/Constant | Specification Section |
|---|---|---|---|
| Weighted multi-dimensional scoring function | `server/lib/runtime/execution-governor.ts` | `classifyInput()` | Spec §II.A, FIG. 3 |
| Five input dimensions (length, constraints, entities, ambiguity, domain) | `server/lib/runtime/execution-governor.ts` | `GOVERNOR_W1_INPUT_LENGTH` through `GOVERNOR_W5_DOMAIN_FLAG` | Spec §II.A |
| ComplexityTier assignment | `server/lib/runtime/execution-governor.ts` | `GovernorTier` type, tier thresholds | Spec §II.A |
| Protected category signals | `server/lib/route-governance.ts` | `PROTECTED_CATEGORY_SIGNALS`, `getProtectedCategoryFloor()` | Spec §II.B |
| Minimum complexity floor | `server/lib/route-governance.ts` | `getProtectedCategoryFloor()` | Spec §II.B |
| Route mapping table | `server/lib/route-governance.ts` | `ROUTE_PHASE_MAPPINGS` | Spec §II.C |
| REQUIRED_ENFORCEMENT vs. OPTIONAL_ENHANCEMENT | `server/lib/runtime/phase-classification.ts` | `getPhaseClassification()`, `PhaseClassification` type | Spec §II.D |
| Degraded certification for skipped required phases | `server/lib/runtime/phase-classification.ts` | `shouldSkipPhase()`, `REQUIRED_ENFORCEMENT_PHASE` | Spec §II.D |
| Phase skip decisions by Governor only | `server/lib/runtime/execution-governor.ts` | `governorShouldSkipPhase()` | Spec §II.E |
| Authority-tier field ownership | `server/lib/runtime/decision-state.ts` | `mergeStateDelta()`, `TIER_1_GOVERNING_FIELDS` | Spec §III.A |
| Per-session serialization queue | `server/lib/runtime/phase-controller.ts` | `_withDecisionStateLock()`, FIFO mutex | Spec §III.C |
| Ordered phase sequence | `server/lib/runtime/phase-controller.ts` | `runSessionToCompletion()`, phase loop | Spec §III, FIG. 2 |

**Key module comments serving as written description:**
- `execution-governor.ts`: "Task #759: This module is the single Governor. No other module is permitted to make routing decisions."
- `phase-classification.ts`: "REQUIRED_ENFORCEMENT_PHASE: Skipping or failure of this phase produces a degraded certification outcome."

---

### CLAIM 3 — Constraint Selection Tournament

| Claim Element | Source File | Function/Constant | Specification Section |
|---|---|---|---|
| Extraction prompt | `server/lib/runtime/constraint-selection-engine.ts` | `extractCandidates()` | Spec §IV |
| MAX_EXTRACTION_CANDIDATES = 7 | `server/lib/runtime/constraint-selection-engine.ts` | `MAX_EXTRACTION_CANDIDATES` | Spec §IV.B |
| Non-constraint keyword filter | `server/lib/runtime/constraint-selection-engine.ts` | `NON_CONSTRAINT_KEYWORDS`, `filterNonConstraints()` | Spec §IV.C |
| Proxy expansion mapping | `server/lib/runtime/constraint-selection-engine.ts` | `PROXY_EXPANSION_MAP`, `expandProxyLabels()` | Spec §IV.D |
| Semantic clustering | `server/lib/runtime/constraint-selection-engine.ts` | `SEMANTIC_CLUSTERS`, `normalizeToClusterRepresentatives()` | Spec §IV.E |
| Ranked category hierarchy | `server/lib/runtime/constraint-selection-engine.ts` | `CONSTRAINT_CATEGORY_RANK` {survival:6, dependency:5, time:4, irreversibility:3, structural:2, opportunity:1} | Spec §IV.F |
| Pairwise tournament | `server/lib/runtime/constraint-selection-engine.ts` | `runPairwiseTournament()`, `PAIRWISE_CRITERIA_ORDER` | Spec §IV.G |
| Protected system override | `server/lib/runtime/constraint-selection-engine.ts` | `PROTECTED_SYSTEM_OVERRIDE_TARGETS`, `applyProtectedOverride()` | Spec §IV.H |
| Stability cross-validation | `server/lib/runtime/constraint-selection-engine.ts` | `MAX_PSYCH_SELECTION_RUNS = 2`, `crossValidateSelection()` | Spec §IV.I |
| ConstraintSelectionTrace | `server/lib/runtime/decision-state.ts` | `ConstraintSelectionTrace` type | Spec §IV.J |
| Dominant constraint locked | `server/lib/runtime/decision-state.ts` | `dominantConstraint` field, lock flag | Spec §IV.J |

---

### CLAIM 4 — Terminal Lockout with Credit Restoration

| Claim Element | Source File | Function/Constant | Specification Section |
|---|---|---|---|
| triggerHardlock() | `server/lib/runtime/hardlock-manager.ts` | `triggerHardlock()` | Spec §VI.A |
| Breach type classification table | `server/lib/runtime/hardlock-manager.ts` | breach type mapping switch statement | Spec §VI.A |
| Atomic terminal state write | `server/lib/runtime/hardlock-manager.ts` | `persistTerminalOutcome()` (V2), `legacyWriteSessionStatusColumns()` (V1) | Spec §VI.B |
| restoreTokenUsage() | `server/lib/runtime/hardlock-manager.ts` | `restoreTokenUsage()` | Spec §VI.C |
| Double-restoration prevention | `server/lib/runtime/hardlock-manager.ts` | Prior `token_restored` audit event check | Spec §VI.C.1 |
| tryUnmarkSessionTokenUsed() | `server/lib/runtime/hardlock-manager.ts` | `tryUnmarkSessionTokenUsed()` | Spec §VI.C.3 |
| decrementInviteCodeUseCount() | `server/lib/runtime/hardlock-manager.ts` | `decrementInviteCodeUseCount()` | Spec §VI.C.4 |
| Immutable audit record | `server/lib/runtime/hardlock-manager.ts` | `logHardlock()` | Spec §VI.D |
| Sanitized user-facing reason | `shared/hardlock-public-contract.ts` | breach type → sanitized description mapping | Spec §VI.E |
| Admin override with SHA-256 hash | `server/lib/runtime/hardlock-manager.ts` | `overrideHardlock()`, `sha256(sessionId:justification:overrideBy:Date.now())` | Spec §VI.F |
| AUDIT_CRITICAL severity | `server/lib/runtime/hardlock-manager.ts` | `severity: "AUDIT_CRITICAL"` | Spec §VI.F |

---

### CLAIM 5 — Cryptographic Proof Chain

| Claim Element | Source File | Function/Constant | Specification Section |
|---|---|---|---|
| Five-step hash chain | `server/lib/runtime/decision-certificate-generator.ts` | `buildHashChain()` | Spec §X.C |
| step1 = sha256(sessionId + inputHash + constraintSnapshot) | `server/lib/runtime/decision-certificate-generator.ts` | hash chain step 1 | Spec §X.C.1 |
| step2 = sha256(step1 + validatedFields) | `server/lib/runtime/decision-certificate-generator.ts` | hash chain step 2 | Spec §X.C.2 |
| step3 = sha256(step2 + sha256(output)) | `server/lib/runtime/decision-certificate-generator.ts` | hash chain step 3 | Spec §X.C.3 |
| step4 = sha256(step3 + validationResults) | `server/lib/runtime/decision-certificate-generator.ts` | hash chain step 4 | Spec §X.C.4 |
| step5 = sha256(step4 + timestamps) | `server/lib/runtime/decision-certificate-generator.ts` | hash chain step 5 | Spec §X.C.5 |
| Narration extension | `server/lib/runtime/decision-certificate-generator.ts` | optional step 6 with narration | Spec §X.C.6 |
| Certificate persistence | `server/lib/runtime/decision-certificate-generator.ts` | `persistCertificate()` | Spec §X.D |
| HTML certificate export | `server/lib/runtime/decision-certificate-generator.ts` | `renderHtmlCertificate()` | Spec §X.D |
| verifyCertificateIntegrity() | `server/lib/runtime/decision-certificate-generator.ts` | `verifyCertificateIntegrity()` | Spec §X.E |
| Phase-level hash | `server/lib/runtime/proof/step-hash.ts` | `computeCanonicalStepHash()`, `CURRENT_PROOF_VERSION` | Spec §X |
| Trust class (certified/degraded) | `server/lib/runtime/decision-certificate-generator.ts` | `trustClass` field, `hasRequiredPhaseDegradation()` | Spec §X.B |

---

### CLAIM 6 — Artifact Class Delivery Gate

| Claim Element | Source File | Function/Constant | Specification Section |
|---|---|---|---|
| ArtifactClass assignment | `server/lib/runtime/ades-containment.ts` | `tagArtifact()`, `ArtifactClass` type | Spec §VIII.A |
| Deliverable class membership gate | `server/lib/runtime/ades-containment.ts` | `runArtifactDeliveryGate()` | Spec §VIII.B |
| ADES_DIAGNOSTIC_LEAK_PATTERNS | `server/lib/runtime/ades-containment.ts` | `ADES_DIAGNOSTIC_LEAK_PATTERNS` | Spec §VIII.C |
| checkAdesDiagnosticLeak() | `server/lib/runtime/ades-containment.ts` | `checkAdesDiagnosticLeak()` | Spec §VIII.C |
| Governance contract leak patterns | `shared/governance-contract.ts` | `INTERNAL_TERMINAL_STATE_LEAK_PATTERNS` | Spec §VIII.C |
| Route-family-aware gate | `server/lib/runtime/ades-containment.ts` | `runRouteFamilyAwareDeliveryGate()` | Spec §VIII.B |
| buildWithholdArtifact() | `server/lib/runtime/ades-containment.ts` | `buildWithholdArtifact()`, `WithholdReason` enum | Spec §VIII.D |

---

### CLAIM 7 — BYOK Baseline Isolation

| Claim Element | Source File | Function/Constant | Specification Section |
|---|---|---|---|
| runByokBaseline() | `server/lib/runtime/byok-sidecar.ts` | `runByokBaseline()` | Spec §XI |
| No system prompt rule | `server/lib/runtime/byok-sidecar.ts` | "BASELINE RULES (non-negotiable — do NOT revert)" comment | Spec §XI.C |
| PROVIDER_DEFAULT_MODELS | `server/lib/runtime/byok-sidecar.ts` | `PROVIDER_DEFAULT_MODELS` | Spec §XI.C |
| buildBaselineConfig() | `server/lib/runtime/byok-sidecar.ts` | `buildBaselineConfig()` | Spec §XI.D |
| promptHash = sha256(userInput) | `server/lib/runtime/byok-sidecar.ts` | prompt hash computation | Spec §XI.D |
| systemPromptHash = sha256("") | `server/lib/runtime/byok-sidecar.ts` | empty string hash | Spec §XI.D |
| replayConfig support | `server/lib/runtime/byok-sidecar.ts` | `replayConfig` parameter, "Task #754 strict-replay extension" | Spec §XI.E |
| sessionStorage-only key policy | Client-side implementation | Frontend key storage constraint | Spec §XI.B |

---

### CLAIM 8 — Four-Layer Cognitive Contract

| Claim Element | Source File | Function/Constant | Specification Section |
|---|---|---|---|
| FourLayerId (layer_1 through layer_4) | `server/lib/runtime/four-layer-contract.ts` | `FourLayerId` type | Spec §V |
| phaseEntryProfileFor() | `server/lib/runtime/four-layer-contract.ts` | `phaseEntryProfileFor()` | Spec §V, FIG. 6 |
| evaluatePhaseEntryContract() | `server/lib/runtime/four-layer-contract.ts` | `evaluatePhaseEntryContract()` | Spec §V, FIG. 6 |
| evaluateTerminalCertificationContract() | `server/lib/runtime/four-layer-contract.ts` | `evaluateTerminalCertificationContract()` | Spec §V, FIG. 6 |
| LayerExpectation (required_now/deferred/advisory) | `server/lib/runtime/four-layer-contract.ts` | `LayerExpectation` type | Spec §V |
| Layer 1 — Evidence Grounding Gate | `server/lib/runtime/evidence-grounding.ts` | `runFullEvidenceGrounding()` | Spec §XVII |
| Layer 2 — Knowledge Confidence | `server/lib/runtime/knowledge-confidence.ts` | `computeKnowledgeConfidence()` | Spec §V |
| Layer 3 — Consequence Simulation | `server/lib/runtime/consequence-simulation.ts` | `runConsequenceSimulation()` | Spec §V |
| Layer 4 — Adversarial Challenge | `server/lib/runtime/adversarial-challenge.ts` | `runAdversarialChallenge()`, `landed` property | Spec §V |
| cognitiveBlockers list | `server/lib/runtime/four-layer-contract.ts` | `PhaseEntryContractResult.cognitiveBlockers` | Spec §V |
| missingForCertification list | `server/lib/runtime/four-layer-contract.ts` | `TerminalCertificationContractResult.missingForCertification` | Spec §V |

---

## Governance Contract as Written Description Source

`shared/governance-contract.ts` contains the following comment that is directly relevant to patent prosecution:

```
// This file is the single source of truth for the structural-governance layer.
// pro se non-provisional utility patent (priority to provisional 63/804,085)
// INTERNAL_TERMINAL_STATE_LEAK_PATTERNS — used by ADES containment
// Translation table: VALID_DECISION → certified, DEGRADED_DECISION → advisory
//                   FAILED → withheld, HARDLOCK → withheld
```

This module header serves as written description evidence for: the single-source-of-truth governance architecture (CLAIM 1, H), the four internal terminal states (CLAIM 1-D8), the three public publication states (CLAIM 1-D8), and the ADES diagnostic leak pattern source (CLAIM 6-D3).

---

## Coherence Contract as Written Description Source

`shared/coherence-contract.ts` header:

```
// This is the single source of truth for the system-wide decision-output schema.
// AdvisoryReason enum — all possible advisory reasons (closed enum)
// WithholdReason enum — all possible withhold reasons (closed enum)
```

Provides written description support for CLAIM 6-D4 (closed enumeration type for WithholdReason preventing free-text internal reasons).

---

## Additional Written Description Sources

| Concept | Source | Evidence Type |
|---|---|---|
| Canonical terminal combinations | `shared/session-state-machine.ts` | `CANONICAL_TERMINAL_COMBINATIONS`, `isCanonicalCombination()` |
| Session state machine transitions | `server/lib/runtime/session-state-transitions.ts` | Named transition functions, "Task #760" comment |
| Canonical tuple preservation | `server/lib/runtime/canonical-tuple-preservation.ts` | `derivePreservedCanonicalTuple()`, three priority rules |
| Behavioral signature hashing | `server/lib/runtime/emergence-detector.ts` | `computeBehavioralSignature()`, SHA-256 of 4 dimensions |
| Adaptive memory decay formula | `server/lib/runtime/adaptive-memory-engine.ts` | `retrieveMemoryForSession()`, formula constants |
| Phase reuse cache | `server/lib/runtime/phase-reuse-cache.ts` | `computePhaseCacheKey()`, `PhaseCacheKey` type |
| Synthesis normalization | `server/lib/runtime/synthesis-normalization.ts` | `CANONICAL_SYNTHESIS_FIELDS`, `FIELD_LABEL_MAP` |
| Spine integrity | `server/lib/runtime/spine-generator.ts` | `extractSpineFromOutput()`, `validateSpineIntegrity()` |
