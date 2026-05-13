> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Novel Feature Inventory — RESONANCE Runtime Engine

*For each feature: VERIFIED IMPLEMENTATION = confirmed in source code. INFERRED DESIGN INTENT = architectural pattern evident from module structure and comments but not fully traced to a single authoritative function.*

---

## Feature 01: Multi-Phase Adaptive Execution Engine with Content-Aware Routing

**Status:** VERIFIED IMPLEMENTATION

**Description:** A server-side execution engine that routes AI inference calls through a dynamically selected sequence of processing phases based on the semantic and structural characteristics of the user input, with the Governor as the sole routing authority and phase-skip decisions governed by a deterministic rule set.

**Implementation Summary:**
- `execution-governor.ts`: `classifyInput()` weights five dimensions (w1–w5) to produce a `GovernorTier`
- `route-governance.ts`: `ROUTE_PHASE_MAPPINGS` defines phase sequences per tier; `getProtectedCategoryFloor()` enforces minimum depth for sensitive inputs
- `phase-classification.ts`: `getPhaseClassification()` marks each phase as `REQUIRED_ENFORCEMENT_PHASE` or `OPTIONAL_ENHANCEMENT_PHASE`; `shouldSkipPhase()` uses Governor decisions
- `execution-governor.ts: governorShouldSkipPhase()`: determines skip eligibility per phase
- `phase-controller.ts`: parallel phase group dispatch with per-session `DecisionState` mutex

**Technical Novelty Basis:** Existing AI orchestration frameworks (LangChain, LlamaIndex) support chaining AI calls but do not implement a formal routing authority with explicit classification weights, protected category floors, required vs. optional phase distinction, or content-aware adaptive phase skipping with degraded certification semantics for skipped required phases.

**Supporting Files:** `server/lib/runtime/execution-governor.ts`, `server/lib/runtime/phase-controller.ts`, `server/lib/route-governance.ts`, `server/lib/runtime/phase-classification.ts`

**Potential Claim Category:** System claim (computer-implemented system), Method claim (method for routing AI inference calls), CRM claim

---

## Feature 02: Deterministic Dominant Constraint Selection via Pairwise Elimination Tournament

**Status:** VERIFIED IMPLEMENTATION

**Description:** A method for extracting, normalizing, clustering, and selecting a single dominant constraint from AI-generated content using a structured pairwise elimination tournament with a ranked criterion hierarchy, cross-validation for stability, and semantic deduplication.

**Implementation Summary:**
- `constraint-selection-engine.ts`: `CONSTRAINT_CATEGORY_RANK` (survival=6, dependency=5, time=4, irreversibility=3, structural=2, opportunity=1)
- Extraction via LLM call with structured output parsing
- `SEMANTIC_CLUSTERS`: 6 cluster groups with synonym normalization
- `PROXY_EXPANSION_MAP`: 8 proxy terms expanded to consequence chains
- `NON_CONSTRAINT_KEYWORDS`: regex-based filter removing preferences, aspirations, and meta-commentary
- `PROTECTED_SYSTEM_OVERRIDE_TARGETS`: override rules that block certain system targets from winning
- Pairwise comparison using `PAIRWISE_CRITERIA_ORDER`: non_recoverability → time_sensitivity → dependency_impact → systemic_cascade → financial_impact
- Stability cross-validation: `MAX_PSYCH_SELECTION_RUNS = 2` re-runs to verify winner identity
- `decision-state.ts`: `ConstraintSelection` and `ConstraintSelectionTrace` types record the full elimination audit trail

**Technical Novelty Basis:** No prior art found for a structured, ranked, pairwise-elimination constraint selection system operating on AI-extracted candidates with semantic clustering, proxy expansion, and stability cross-validation in an AI governance context.

**Supporting Files:** `server/lib/runtime/constraint-selection-engine.ts`, `server/lib/runtime/decision-state.ts`

**Potential Claim Category:** Method claim, CRM claim, dependent claim for tournament-based selection

---

## Feature 03: Hardlock Orchestration with Atomic Credit Restoration and Immutable Audit Chain

**Status:** VERIFIED IMPLEMENTATION

**Description:** A terminal lockout mechanism for AI execution sessions that atomically transitions the session to a non-deliverable terminal state, restores consumed usage credits (invite code and session token), and records a cryptographically identified, write-once audit record.

**Implementation Summary:**
- `hardlock-manager.ts: triggerHardlock()`: accepts sessionId, phaseId, reason, breachType, optional prompt, optional failing rules
- V2 path: routes through `persistTerminalOutcome()` single atomic writer
- `restoreTokenUsage()`: checks `hasRun` flag, calls `tryUnmarkSessionTokenUsed()`, calls `decrementInviteCodeUseCount()`, logs `token_restored` or `token_restore_skipped` event
- `overrideHardlock()`: admin override with SHA-256 override hash, reverts session to `in_progress`, logs with `severity: "AUDIT_CRITICAL"`
- `checkHardlockConditions()`: evaluates `ValidationResult.hardlocked` flag and maps `ruleId` to `breachType` (SYMBOLIC_CONTAMINATION, SECTION_0_VIOLATION, LEGAL_SAFETY_FAILURE, HARDLOCK_CONDITION_MET)
- Session state machine enforces transition `in_progress → hardlocked` as valid; reverse is only allowed via admin override

**Technical Novelty Basis:** No prior art found for an AI execution system that atomically restores consumed usage credits on a governance-triggered terminal lockout, with separate hardlock and override audit trails.

**Supporting Files:** `server/lib/runtime/hardlock-manager.ts`, `shared/session-state-machine.ts`

**Potential Claim Category:** System claim, Method claim (method for credit-restoring AI session lockout)

---

## Feature 04: Canonical Proof Chain — Deterministic SHA-256 Step Hashing

**Status:** VERIFIED IMPLEMENTATION

**Description:** A cryptographic execution proof system that computes a deterministic, logical-phase-aware SHA-256 hash chain across all phases of an AI execution session, enabling any third party to verify that the session was executed exactly as claimed by recomputing the hash from known inputs.

**Implementation Summary:**
- `server/lib/runtime/proof/step-hash.ts`: `computeCanonicalStepHash()`, `hashText()`, `CURRENT_PROOF_VERSION`
- `server/lib/runtime/phase-controller.ts`: `getPreviousStepHash()` imported for chain continuity
- `decision-certificate-generator.ts`: 5-step hash chain (sessionId+inputHash+constraints → validatedFields → output → validationResults → timestamps → optional narration)
- `verifyCertificateIntegrity()`: recomputes and compares hash — used for third-party verification and "Reproduce Execution" button
- Hash inputs are logical (phase-aware), not implementation-dependent, enabling cross-version verification

**Technical Novelty Basis:** While blockchain and hash chains are known, their application to AI session execution proof — with logical-phase-aware hashing and a user-facing "reproduce execution" verification flow — is novel in the AI governance context.

**Supporting Files:** `server/lib/runtime/proof/`, `server/lib/runtime/decision-certificate-generator.ts`

**Potential Claim Category:** System claim, Method claim (method for verifiable AI execution proof), CRM claim

---

## Feature 05: Four-Layer Cognitive Enforcement Contract with Route-Family-Aware Degraded Certification

**Status:** VERIFIED IMPLEMENTATION

**Description:** A structured gate enforcing four named cognitive processing layers (grounding, knowledge confidence, consequence simulation, adversarial challenge) as required prerequisites for full certification, with route-family-aware profiles that defer certain layers at phase entry while requiring them at terminal certification, and a degraded-certification fallback for missing optional layers.

**Implementation Summary:**
- `four-layer-contract.ts`: `FourLayerId` (layer_1 through layer_4), `PhaseEntryContractResult`, `TerminalCertificationContractResult`
- `phaseEntryProfileFor()`: returns `LayerExpectation` per layer per route family and governor tier
- `bypass` tier: all layers advisory (no cognitive enrichment)
- Standard tier: Layer 1 required_now, Layer 2 required_now, Layers 3-4 deferred
- `evaluatePhaseEntryContract()` and `evaluateTerminalCertificationContract()` are the two enforcement entry points
- Four producing modules: `evidence-grounding.ts` (L1), `knowledge-confidence.ts` (L2), `consequence-simulation.ts` (L3), `adversarial-challenge.ts` (L4)
- Missing required layers produce `cognitiveBlockers`; missing advisory layers produce `phase-degradation-tracker` records

**Technical Novelty Basis:** No prior art for a formal, route-family-aware four-layer cognitive contract enforced as a gateway to AI output certification, with temporal deferral semantics (certain layers required at terminal but not at phase entry).

**Supporting Files:** `server/lib/runtime/four-layer-contract.ts`, `server/lib/runtime/evidence-grounding.ts`, `server/lib/runtime/knowledge-confidence.ts`, `server/lib/runtime/consequence-simulation.ts`, `server/lib/runtime/adversarial-challenge.ts`

**Potential Claim Category:** System claim, Method claim (method for layered AI output certification), dependent claim for degraded certification

---

## Feature 06: Cross-Phase Contradiction Referee with Disposition Lifecycle

**Status:** VERIFIED IMPLEMENTATION

**Description:** A post-analysis subsystem that evaluates frozen multi-phase AI output against six named contradiction rules in fixed priority order, assigns a formal disposition to each fired rule (detected/repaired/escalated/blocked/superseded/ignored), attempts targeted phase re-execution for repairable violations, and withholds delivery for unresolved blocking violations.

**Implementation Summary:**
- `cross-phase-contradiction-referee.ts`: Six rules (R1–R6) with defined severity (blocking/repairable/advisory)
- Rule priority: R6 → R1 → R2 → R5 → R3 → R4
- `CrossPhaseRuleDisposition` enum: detected, repaired, escalated, blocked, superseded, ignored_by_exception
- One blocking violation marked `dispositive`; concurrent blockers → `superseded`
- Repairable violations: targeted phase re-execution via in-process `executePhase()` call; if re-fires → escalates to blocking
- Output: `crossPhaseRefereeOutcome` written to `adaptiveIntelligence` field
- Certificate generator checks `crossPhaseRefereeOutcome.actionKind` — withhold/escalate skips certificate generation with `CROSS_PHASE_CONTRADICTION_WITHHOLD` skip code

**Technical Novelty Basis:** No prior art for an AI post-analysis contradiction referee with named rule enumeration, formal disposition lifecycle, in-process targeted repair with escalation semantics, and certificate suppression on unresolved contradiction.

**Supporting Files:** `server/lib/runtime/cross-phase-contradiction-referee.ts`, `server/lib/runtime/decision-certificate-generator.ts`

**Potential Claim Category:** Method claim, System claim, dependent claim for repair-and-escalate logic

---

## Feature 07: BYOK Baseline Isolation — Reproducible Raw AI Comparison Sidecar

**Status:** VERIFIED IMPLEMENTATION

**Description:** An isolated execution path that accepts user-supplied API keys for third-party AI providers and executes a minimal, no-system-prompt, no-phase-structure AI call (the "standard AI baseline") in isolation from the governance pipeline, producing a reproducible comparison baseline with a recorded configuration hash for replay verification.

**Implementation Summary:**
- `byok-sidecar.ts: runByokBaseline()`: accepts provider (anthropic/gemini/openai), apiKey, userInput, optional replayConfig
- No system prompt (strict control group — comment in source: "BASELINE RULES (non-negotiable — do NOT revert)")
- Uses `PROVIDER_DEFAULT_MODELS` unless `replayConfig.model` is specified
- `BaselineConfig`: records model, promptHash (sha256), systemPromptHash (sha256("")), temperature, maxTokens for deterministic replay
- `buildBaselineConfig()`: creates the reproducibility record at execution time
- API keys stored in browser `sessionStorage` only — never persisted server-side
- Error sanitization: provider errors mapped to safe public strings (no raw HTTP status in user-facing output)

**Technical Novelty Basis:** No prior art for an AI governance system that executes an isolated, user-key-driven baseline call with a recorded reproducibility config enabling exact replay, specifically designed as a control group for comparison against a multi-phase governed protocol.

**Supporting Files:** `server/lib/runtime/byok-sidecar.ts`, `server/lib/runtime/baseline-config.ts`

**Potential Claim Category:** System claim, Method claim (BYOK isolation method), CRM claim

---

## Feature 08: ADES Artifact Class Delivery Gate with Diagnostic Leak Prevention

**Status:** VERIFIED IMPLEMENTATION

**Description:** An artifact classification and delivery gating system that tags every candidate output with a typed artifact class, admits only deliverable classes to user-facing delivery, and scans all candidate content for diagnostic state strings that must never appear in user output.

**Implementation Summary:**
- `ades-containment.ts`: Five `AdesContainmentState` strings (ades_ok through ades_blocking_withhold_required) — intentionally not user-visible
- `TaggedArtifact`: content + artifactClass + source + createdAt
- Deliverable classes: `user_final_answer`, `withhold_message`; Non-deliverable: `internal_enforcement_diagnostic`, `audit_note`, `quality_gate_note`, `phase_intermediate`
- `runArtifactDeliveryGate()`: rejects non-deliverable by class before any text-pattern check
- `checkAdesDiagnosticLeak()`: scans against `ADES_DIAGNOSTIC_LEAK_PATTERNS` (15+ regex patterns including `INTERNAL_TERMINAL_STATE_LEAK_PATTERNS` from governance contract)
- `runRouteFamilyAwareDeliveryGate()`: route-family-aware variant admitting `user_partial_answer` for certain fallback policies
- `buildWithholdArtifact()`: only accepts `WithholdReason` enum values — no free-text user data in internal reason

**Technical Novelty Basis:** No prior art for an AI delivery system that types every output candidate with an artifact class, uses class-level gating as the primary delivery filter, and applies pattern-based diagnostic leak detection as a secondary defense layer.

**Supporting Files:** `server/lib/runtime/ades-containment.ts`, `server/lib/runtime/route-families.ts`

**Potential Claim Category:** System claim, Method claim, CRM claim

---

## Feature 09: Terminal Authority — Single Internal-to-Public State Translation Chokepoint

**Status:** VERIFIED IMPLEMENTATION

**Description:** A single, authoritative post-synthesis module that translates four internal terminal states into three user-facing publication states, governing all user-visible session fields in a single pass with no other module permitted to rewrite the publication state.

**Implementation Summary:**
- `terminal-authority.ts: runTerminalAuthority()`: single entry point
- Input evaluation: finalStatus, outputStatus, publicationState, integrityScore (<70 = failure), terminalAssessment.certification_passed
- Output: `TerminalVerdict` = certified | advisory | withheld | failed
- Writes: publicationState, finalStatus/outputStatus, synthesizedOutput body, terminalAssessment delivery_tier/certification_passed, adaptiveIntelligence.confidenceLevel/confidenceJustification
- `shared/governance-contract.ts`: translation table is the canonical reference; no other module produces user-facing publication state
- V2 terminal outcome path: `persistTerminalOutcome()` as atomic single writer — prevents dual-write race

**Technical Novelty Basis:** No prior art for an AI system that enforces a single chokepoint between internal execution state and user-facing publication state, with formal mapping and governance contract preventing any other module from overwriting the translation.

**Supporting Files:** `server/lib/runtime/terminal-authority.ts`, `shared/governance-contract.ts`, `shared/coherence-contract.ts`

**Potential Claim Category:** System claim, infrastructure/governance claim, dependent claim

---

## Feature 10: Adaptive Memory Engine with Decay Scoring and Membership Gating

**Status:** VERIFIED IMPLEMENTATION

**Description:** A cross-session memory system that persists outcome-weighted memory entries with exponential decay scoring, membership-gated access, and weighted retrieval, providing historical context to subsequent AI inference calls for the same user.

**Implementation Summary:**
- `adaptive-memory-engine.ts: retrieveMemoryForSession()`: membership check → load entries → filter by decay threshold → rank by `impactWeight × confidenceScore × decayScore × log2(recurrenceCount + 1)`
- `DECAY_RATE = 0.05`, `MIN_DECAY_SCORE = 0.1`, `MERGE_SIMILARITY_THRESHOLD = 0.8`, `PRUNE_THRESHOLD = 0.15`
- `MAX_MEMORY_ENTRIES = 10`, `MAX_RETRIEVAL_COUNT = 8`
- Memory entries include: content, impactWeight, confidenceScore, decayScore, recurrenceCount
- Membership check (`checkMembershipStatus()`): validates active subscription plan against organizations table
- Context block: formatted as read-only "HISTORICAL SIGNALS" with explicit note to not override protocol steps

**Technical Novelty Basis:** Cross-session memory with decay scoring is known in general ML contexts, but its specific application as a membership-gated, governance-aware context enrichment layer for AI decision sessions — with explicit protocol-override protection and formula-weighted retrieval — is novel in this context.

**Supporting Files:** `server/lib/runtime/adaptive-memory-engine.ts`, `server/lib/memory-gate.ts`

**Potential Claim Category:** System claim (dependent), Method claim

---

## Feature 11: Emergent Function Detection Layer (EFDL)

**Status:** VERIFIED IMPLEMENTATION

**Description:** A post-session monitoring system that computes behavioral signatures across session execution paths, clusters novel behaviors into detection classes and registry buckets, tracks recurrence, and triggers containment flags for high-dependency or high-risk emergent patterns.

**Implementation Summary:**
- `emergence-detector.ts: computeBehavioralSignature()`: SHA-256 hash of phaseRoute + retried phases + validators fired + phase-2 symbols
- `detectConditions()`: five condition codes (C1–C5) for multi-module, multi-phase, structural pattern, recurrence, symbolic/legal effect
- `autoClassify()`: maps conditions to detection class (E1–E6) and registry bucket (J1–J8)
- `computeScores()`: userDependencyScore (inverse of session uniqueness) and generalizationScore (phase spread + module spread + recurrence)
- `shouldContain()`: flags for containment when userDependencyScore ≥ 85, phase_12 recurring ≥ 3, or J6 bucket recurrence ≥ 2
- `detectDiagnosticEvents()`: 6 named diagnostic patterns (M51–M59)
- Persists `EmergentFunction` records with parent node graph mapping
- `seed-ef-registry.ts`: pre-seeded known patterns for bootstrapping detection

**Technical Novelty Basis:** Behavioral signature hashing applied to AI session execution paths for novel behavior detection and containment classification has no direct prior art in the AI governance domain.

**Supporting Files:** `server/lib/runtime/emergence-detector.ts`, `server/lib/runtime/seed-ef-registry.ts`

**Potential Claim Category:** System claim, Method claim (behavioral anomaly detection for AI sessions)

---

## Feature 12: Decision Recovery with Advisory Fallback — Anti-Hardlock Pattern

**Status:** VERIFIED IMPLEMENTATION

**Description:** A structured recovery mechanism that, when a decision-shaped session cannot be completed with a valid decision, applies mandatory advisory recovery to prevent terminal lockout, produces a structured low-confidence advisory output, and logs the recovery with a formal decision recovery audit trail.

**Implementation Summary:**
- `decision-recovery.ts: recoverDecisionUnderUncertainty()`: invoked when decision session cannot produce VALID_DECISION
- `shared/decision-recovery-contract.ts: detectDecisionShape()`: classifies inputs as decision-shaped
- `coerceToStrictWithholdCode()`: maps arbitrary withhold conditions to canonical codes
- `DecisionRecoveryValidationError`: thrown when recovery attempt itself fails (unrecoverable path)
- `buildDecisionRecoveryLog()`: structured audit record of recovery attempt
- Recovery path produces advisory output labeled with `advisory_recovery` source — never appears as `certified`
- Prevents hardlock for "safe decision-shaped prompts" (per code comment: "mandatory advisory recovery for safe decision-shaped prompts, preventing hardlocks as INSUFFICIENT except for specific canonical codes")

**Technical Novelty Basis:** No prior art for an AI system with a formal advisory recovery contract that specifically prevents terminal lockout for decision-shaped inputs while maintaining audit integrity.

**Supporting Files:** `server/lib/runtime/decision-recovery.ts`, `shared/decision-recovery-contract.ts`

**Potential Claim Category:** Method claim, dependent system claim

---

## Feature 13: Non-Disclosure Runtime Layer and Shielded Prompt Containment

**Status:** VERIFIED IMPLEMENTATION

**Description:** A runtime layer that prevents proprietary protocol labels, internal phase names, methodology descriptions, and system architecture terminology from appearing in any user-facing output, enforced via pattern scanning and sanitization.

**Implementation Summary:**
- `server/lib/runtime/non-disclosure-layer.ts`: protocol leak prevention
- `server/lib/runtime/shielded-prompts.ts: sanitizeShieldedText()`: invoked from deep-shield.ts
- `shared/governance-contract.ts: INTERNAL_TERMINAL_STATE_LEAK_PATTERNS`: regex patterns for internal state label detection
- `ades-containment.ts: ADES_DIAGNOSTIC_LEAK_PATTERNS`: includes governance contract leak patterns automatically
- Public phase labels: "Step N" format used in public certification documents rather than internal phase identifiers
- Admin-only: full phase breakdown; public users: generic step labels only

**Technical Novelty Basis:** Runtime protocol leak prevention as a distinct, enforced governance layer in an AI system is novel. Most AI systems expose their prompt structure in debug outputs or error messages.

**Supporting Files:** `server/lib/runtime/non-disclosure-layer.ts`, `server/lib/runtime/shielded-prompts.ts`, `shared/governance-contract.ts`

**Potential Claim Category:** System claim, Method claim, CRM claim

---

## Feature 14: Synthesis Normalization with Canonical Field Mapping

**Status:** VERIFIED IMPLEMENTATION

**Description:** A pre-validation normalization layer that maps label drift in AI synthesis outputs to a canonical six-field schema, enabling structural completeness checks that replace brittle string matching against exact headers.

**Implementation Summary:**
- `synthesis-normalization.ts`: `CANONICAL_SYNTHESIS_FIELDS` (6 fields), `FIELD_LABEL_MAP` (known alternatives per field)
- Confidence normalization: 0–100 integer → 0.0–1.0 float
- `isSubstantivelyValid()`: delivery-guarantee predicate
- Object freezing: `Object.freeze()` on validated synthesis to prevent downstream mutation
- Feature-flagged: `featureFlags.synthesisNormalizationV1`
- Trace logging: every normalization path and withhold path emits structured trace

**Supporting Files:** `server/lib/runtime/synthesis-normalization.ts`

**Potential Claim Category:** Method claim, dependent claim

---

## Feature 15: Canonical Tuple Preservation — Publication State Authority Lock

**Status:** VERIFIED IMPLEMENTATION

**Description:** A pure helper function that derives the canonical (finalStatus, outputStatus, status) tuple for session finalization, ensuring that any previously decided publication state cannot be overwritten by a rescue or recovery path.

**Implementation Summary:**
- `canonical-tuple-preservation.ts: derivePreservedCanonicalTuple()`: pure function with three priority rules
  1. If `publicationState` is set → derive tuple from it (canonical authority)
  2. If prior (finalStatus, outputStatus) already set → preserve them
  3. Otherwise → default to (certified, delivered) for clean runs
- Prevents "certified upgrade" race: rescue path cannot overwrite a `degraded` session with `certified`
- `statusForFinalStatus()`: maps finalStatus to canonical session.status per state machine matrix

**Supporting Files:** `server/lib/runtime/canonical-tuple-preservation.ts`

**Potential Claim Category:** Method claim (dependent), system governance claim

---

## Feature 16: Spine Integrity Enforcement — Entity Grounding Validation

**Status:** INFERRED DESIGN INTENT (module exists, full flow partially traced)

**Description:** A post-phase validation system that extracts a structural "spine" of key entities from phase output and validates that subsequent phase outputs remain grounded in those entities, preventing cross-phase entity substitution or hallucination drift.

**Implementation Summary:**
- `spine-generator.ts: extractSpineFromOutput()`, `validateSpineIntegrity()`, `formatSpineForContext()`
- `RuntimeSpine` type, `PhaseGroundingMode`
- Referenced in `phase-controller.ts` imports
- `enforcement-event-builders.ts: buildSpineEnforcementFailPayload()`, `buildSpineEnforcementSoftDemotePayload()` — audit log shapes for spine failures

**INFERRED: Full grounding enforcement path and when it triggers hardlock vs. soft demote requires further inventor clarification.**

**Supporting Files:** `server/lib/runtime/spine-generator.ts`, `server/lib/runtime/enforcement-event-builders.ts`

**Potential Claim Category:** Method claim, dependent claim

---

## Feature 17: Deterministic Cognition Pipeline — 9-Step Mandatory State Machine

**Status:** VERIFIED IMPLEMENTATION (module confirmed; step details partially inferred)

**Description:** A mandatory 9-step cognitive processing pipeline that runs at phase entry for eligible sessions, producing a `CognitivePipelineResult` and a commit token, with failure classified as either infrastructure (graceful degradation) or validation (hardlock trigger).

**Implementation Summary:**
- `deterministic-cognition.ts: runDeterministicCognitionPipeline()`, `validateCognitionStateIntegrity()`
- `phase-controller.ts: classifyDeterministicCognitionFailure()`: "Pipeline error:" prefix → infrastructure failure (allow phase to proceed); no prefix → validation failure (hardlock)
- `cognitive-commit-token.ts: createCognitiveCommitToken()`: token created on successful pipeline completion
- `cognitive-pipeline-config.ts: isCognitivePipelineEnabledForPhase()`: phase-level enable gate
- `cognitive-router.ts: routeCognitiveIntensity()`: maps GovernorTier → CognitiveTier (bypass/standard/deep)

**Supporting Files:** `server/lib/runtime/deterministic-cognition.ts`, `server/lib/runtime/cognitive-router.ts`, `server/lib/runtime/cognitive-pipeline-config.ts`

**Potential Claim Category:** Method claim, system claim (dependent)

---

## Feature 18: Phase Reuse Cache — Hash-Based Deterministic Phase Result Caching

**Status:** VERIFIED IMPLEMENTATION

**Description:** An in-memory, hash-keyed cache for phase execution results that enables deterministic replay of previously computed phase outputs within a session, with content-addressable keys and cascade invalidation.

**Implementation Summary:**
- `phase-reuse-cache.ts: computePhaseCacheKey()`, `hashCacheKey()`, `tryLoadFromCache()`, `recordPhaseResult()`, `invalidateCascade()`, `markReused()`, `clearSessionCache()`, `getSessionReuseStats()`
- `PhaseCacheKey` type: phase-specific fields for content-addressable lookup
- Separate legacy benchmark-mode weak Map (retained for kill-switch parity with test suite)
- TTL: 30 minutes, max 200 entries (legacy cache); formal key cache: session-scoped

**Supporting Files:** `server/lib/runtime/phase-reuse-cache.ts`

**Potential Claim Category:** Method claim (dependent), system claim

---

*[ATTORNEY FLAG: Additional potentially novel features not fully inventoried above include: Decision-to-Evidence Alignment Gate (`evidence-alignment-gate.ts`), Inter-Phase Semantic Coherence Checker (`semantic-coherence-checker.ts`), Sufficiency Gate (`sufficiency-gate.ts`), Ethics Phase Graph (`ethics-phase-graph.ts`), Psych Phase Graph (`psych-phase-graph.ts`), Scope Governor (`scope-governor.ts`), Session Delivery Tier (`session-delivery-tier.ts`), ECPE Pipeline (`ecpe/`), and the Observation Schema Adapter (`observation-schema-adapter.ts`). Each should be evaluated for separate claim treatment.]*
