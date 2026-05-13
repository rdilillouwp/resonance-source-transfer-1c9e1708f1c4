> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Figure List and Descriptions — RESONANCE Runtime Engine

*All figures described below correspond to Mermaid diagrams in `05_SYSTEM_AND_METHOD_FLOWS.md` and `02_TECHNICAL_ARCHITECTURE.md`. Patent-quality formal drawings require professional draftsperson preparation from these descriptions.*

---

## FIG. 1 — Overall System Architecture (Block Diagram)

**Technical Concept Illustrated:** The five functional zones of the RESONANCE runtime and their data flow relationships.

**Description:** A block diagram showing User Input entering the Execution Governor, which feeds the Phase Controller, which feeds the Phase Executor (calling AI Provider models). Phase Executor output flows to the Phase Validator and Decision State Accumulator. The Constraint Selection Engine draws from and feeds back to the Decision State. Completed state flows through the Four-Layer Contract Check, then the Cross-Phase Contradiction Referee, then the Final Answer Synthesizer, through ADES Containment and the Delivery Gate, through the Terminal Authority and Publication State Translator, through the Certificate Generator, and finally to the Output Bundle Assembler and User Response. The Hardlock Manager is shown as a branching path from the Phase Validator. The BYOK Sidecar runs in parallel to the main pipeline.

**Supporting Implementation:** `server/lib/runtime/` (all modules), `shared/governance-contract.ts`

**Related Files:** `server/lib/runtime/execution-governor.ts`, `server/lib/runtime/phase-controller.ts`, `server/lib/runtime/terminal-authority.ts`

---

## FIG. 2 — Full Session Lifecycle Flowchart

**Technical Concept Illustrated:** The complete sequential process from user input submission through session certification and delivery, including branching paths for hardlock, withhold, and degraded outcomes.

**Description:** A top-to-bottom flowchart beginning at "User submits input" and proceeding through: API validation → session record creation → Governor classification → protected category check → tier/profile assignment → phase list construction → Phase Controller loop → per-phase: context build → four-layer entry contract → phase execution → validation → hardlock branch → state merge → constraint selection (for decision phases) → Cross-Phase Referee → ADES containment → Delivery Gate → Terminal Authority → atomic finalization → async post-delivery work → user response. Hardlock path terminates at "Session: hardlocked" with credit restoration annotation. Withhold path terminates at "Delivery: withhold_message artifact."

**Supporting Implementation:** `server/lib/runtime/phase-controller.ts` (full lifecycle), `server/lib/runtime/delivery-gate.ts` (state machine)

---

## FIG. 3 — Execution Governor Classification and Route Assignment

**Technical Concept Illustrated:** The weighted multi-dimensional input classification process and protected category floor enforcement.

**Description:** A flowchart showing: User Input → five parallel scoring dimensions (length, constraints, entities, ambiguity, domain flag) → weighted sum computation → GovernorTier assignment (LOW/MEDIUM/HIGH) → protected category signal check → minimum floor application if matched → RouteProfile assignment → phase sequence selection from ROUTE_PHASE_MAPPINGS → output of ordered phase list with phase classification tags (REQUIRED_ENFORCEMENT / OPTIONAL_ENHANCEMENT).

**Supporting Implementation:** `server/lib/runtime/execution-governor.ts: classifyInput()`, `server/lib/route-governance.ts: ROUTE_PHASE_MAPPINGS`, `getProtectedCategoryFloor()`

---

## FIG. 4 — Constraint Selection Engine Pairwise Elimination Tournament

**Technical Concept Illustrated:** The eight-step constraint selection process culminating in a dominant constraint with full elimination audit trail.

**Description:** A block diagram showing: AI-extracted candidates → non-constraint filtering (NON_CONSTRAINT_KEYWORDS) → proxy expansion (PROXY_EXPANSION_MAP) → semantic clustering (6 clusters) → category classification (ConstraintCategory with rank) → pairwise tournament (PAIRWISE_CRITERIA_ORDER: non_recoverability → time_sensitivity → dependency_impact → systemic_cascade → financial_impact → category_rank tiebreak) → protected system override check → cross-validation (up to 2 runs) → locked dominant constraint → ConstraintSelectionTrace output (persisted to certificate).

**Supporting Implementation:** `server/lib/runtime/constraint-selection-engine.ts`

---

## FIG. 5 — Hardlock Manager: Terminal Lockout and Credit Restoration

**Technical Concept Illustrated:** The terminal lockout process including the V1/V2 write path bifurcation, credit restoration sequence, and admin override capability.

**Description:** A flowchart beginning at "Phase validator triggers hardlock" → breach type classification → V2/V1 path selection → atomic terminal state write → restoreTokenUsage: check existing restoration log → retrieve user session → tryUnmarkSessionTokenUsed → decrementInviteCodeUseCount → log token_restored or token_restore_skipped → logHardlock (audit record with breach type) → session frozen. Admin override path: overrideHardlock → compute SHA-256 override hash → log AUDIT_CRITICAL → session resumed at currentPhaseIndex.

**Supporting Implementation:** `server/lib/runtime/hardlock-manager.ts: triggerHardlock()`, `restoreTokenUsage()`, `overrideHardlock()`

---

## FIG. 6 — Four-Layer Cognitive Enforcement Contract

**Technical Concept Illustrated:** The two-stage (phase entry + terminal certification) cognitive contract with route-family-aware profiles and degraded certification fallback.

**Description:** A split diagram showing two evaluation points. Left panel: Phase Entry Contract — Layer 1 (required_now for MEDIUM/HIGH tier), Layer 2 (required_now), Layer 3 (deferred), Layer 4 (deferred). Bypass tier: all advisory. Blocking failures → cognitiveBlockers list. Right panel: Terminal Certification Contract — Layer 1 (required for certification), Layer 2 (required), Layer 3 (required for deep routes; advisory for standard), Layer 4 (required for deep routes). Missing required → degraded certificate. Missing optional → advisory flag only. Bottom: certificationEligible boolean + missingForCertification list → incorporated into certificate validationResults._meta.

**Supporting Implementation:** `server/lib/runtime/four-layer-contract.ts: phaseEntryProfileFor()`, `evaluateTerminalCertificationContract()`

---

## FIG. 7 — Cross-Phase Contradiction Referee: Rule Evaluation and Disposition Lifecycle

**Technical Concept Illustrated:** The six-rule evaluation sequence in fixed priority order with repair-and-escalate semantics for repairable violations.

**Description:** A flowchart: Frozen CrossPhaseEvaluationContext → R6 evaluation → if fires: dispositive blocking, all others superseded → R1 evaluation → if fires: blocking → R2 evaluation → if fires: blocking → R5 evaluation → IDM check → if fires+IDM: advisory; if fires+no IDM: blocking → R3 evaluation → if fires: re-execute affected phase → if re-fires: escalate to blocking; else: repaired → R4 evaluation → same repair-and-escalate logic → any blocking? → if yes: identify dispositive, mark superseded → action: withhold/escalate, suppress certificate → if no: proceed to Terminal Authority. Disposition states shown as node labels: detected, repaired, escalated, blocked, superseded, ignored_by_exception.

**Supporting Implementation:** `server/lib/runtime/cross-phase-contradiction-referee.ts`

---

## FIG. 8 — ADES Containment and Artifact Class Delivery Gate

**Technical Concept Illustrated:** The two-layer delivery gating system: artifact class membership check followed by diagnostic leak pattern scan.

**Description:** A block diagram: Candidate output(s) → tag each with ArtifactClass (user_final_answer / internal_enforcement_diagnostic / audit_note / quality_gate_note / phase_intermediate / withhold_message) → Delivery Gate Layer 1: class membership check — deliverable classes {user_final_answer, withhold_message} pass; all others rejected → Delivery Gate Layer 2: ADES_DIAGNOSTIC_LEAK_PATTERNS scan — 15+ regex patterns — any match → rejected → approved artifact proceeds → Route-family-aware variant: additionally admits user_partial_answer for permissive fallback policies. Rejected artifacts → buildWithholdArtifact (enum-constrained internalReason).

**Supporting Implementation:** `server/lib/runtime/ades-containment.ts: runArtifactDeliveryGate()`, `checkAdesDiagnosticLeak()`, `tagArtifact()`

---

## FIG. 9 — Terminal Authority: Internal-to-Public State Translation Chokepoint

**Technical Concept Illustrated:** The single authoritative module that maps four internal execution states to three user-facing publication states, governing all user-visible session fields.

**Description:** A block diagram showing: Terminal Authority as central rectangle receiving inputs from: session record (finalStatus, outputStatus, publicationState, integrityScore), adaptiveIntelligence (terminalAssessment), synthesis output. Critical failure evaluation (any failure → cannot be certified). Internal state input: {VALID_DECISION, DEGRADED_DECISION, FAILED, HARDLOCK}. Translation table → Public output: {certified, advisory, withheld}. Output arrows: governs publicationState, finalStatus/outputStatus, synthesizedOutput body, terminalAssessment delivery_tier/certification_passed, confidenceLevel/confidenceJustification. "No other module may write these fields after Terminal Authority runs" annotation.

**Supporting Implementation:** `server/lib/runtime/terminal-authority.ts`, `shared/governance-contract.ts`

---

## FIG. 10 — Certificate Generator: Five-Step SHA-256 Hash Chain

**Technical Concept Illustrated:** The cryptographic hash chain construction and third-party verification process.

**Description:** A vertical chain diagram: Input box (sessionId, inputHash, constraintSelectionSnapshot) → SHA-256 → step1. Step1 box (+ validatedFields_json) → SHA-256 → step2. Step2 box (+ sha256(v2Output)) → SHA-256 → step3. Step3 box (+ validationResults_json) → SHA-256 → step4. Step4 box (+ timestampChain_json) → SHA-256 → step5. Optional extension: step5 box (+ publicNarration_json) → SHA-256 → final certificateHash. Certificate stored → verifyCertificateIntegrity: recompute chain from same inputs → compare → boolean result. "Reproducible Execution" path shown: replayConfig → runByokBaseline with recorded params → compare hash.

**Supporting Implementation:** `server/lib/runtime/decision-certificate-generator.ts: buildHashChain()`, `verifyCertificateIntegrity()`

---

## FIG. 11 — BYOK Baseline Sidecar Isolation Architecture

**Technical Concept Illustrated:** The isolation boundary between user-supplied API keys, the baseline sidecar call, and the core protocol runtime.

**Description:** A split architecture diagram. Left side (Core Protocol Runtime): multi-phase execution pipeline → governed output → certificate. Right side (BYOK Sidecar): User API Key (stored in browser sessionStorage only, never server-side storage) → runByokBaseline: provider selection → no system prompt (sha256("") recorded) → PROVIDER_DEFAULT_MODELS → raw LLM call → rawText output. Center: BaselineConfig record (model, promptHash, systemPromptHash, temperature, maxTokens) → persisted to session.baselineRequest. Replay path: replayConfig → use recorded model/maxTokens → identical baseline call. Both outputs → presented side-by-side to user. Explicit isolation boundary annotation between sidecar and core runtime.

**Supporting Implementation:** `server/lib/runtime/byok-sidecar.ts: runByokBaseline()`, `buildBaselineConfig()`

---

## FIG. 12 — Session State Machine: Canonical Terminal Combinations

**Technical Concept Illustrated:** The formal session state machine with valid transitions and canonical terminal status/finalStatus/outputStatus combinations.

**Description:** A state diagram with nodes: pending (initial) → in_progress → finalizing → [terminal states: completed, completed_with_errors, hardlocked, failed, knowledge_gap]. For each terminal node, a table showing the canonical combination: completed: (status=completed, finalStatus=certified, outputStatus=delivered); completed_with_errors: (status=completed_with_errors, finalStatus=degraded, outputStatus=delivered); hardlocked: (status=hardlocked, finalStatus=hardlocked, outputStatus=hardlocked); knowledge_gap: (status=knowledge_gap, finalStatus=knowledge_gap, outputStatus=withheld). Annotation: "isCanonicalCombination() validates all writes at storage boundary. Forbidden combinations rejected."

**Supporting Implementation:** `shared/session-state-machine.ts: CANONICAL_TERMINAL_COMBINATIONS`, `isCanonicalCombination()`

---

## FIG. 13 — Adaptive Memory Engine: Decay-Weighted Retrieval

**Technical Concept Illustrated:** The cross-session memory retrieval process with decay scoring, membership gating, and weighted ranking.

**Description:** A flowchart: Session start → disableMemory? → yes: empty context. No → checkMembershipStatus: userSessionId → organizations → subscriptionPlanSlug → active plan? → No: empty context. Yes → getAdaptiveMemoryEntries → filter decayScore >= 0.15 → rank by formula: impactWeight × confidenceScore × decayScore × log2(recurrenceCount+1) → slice top 8 → format as HISTORICAL SIGNALS context block (read-only annotation) → compute memoryInfluenceScore → inject into phase_1 context.

**Supporting Implementation:** `server/lib/runtime/adaptive-memory-engine.ts: retrieveMemoryForSession()`

---

## FIG. 14 — Emergence Detection: Behavioral Signature Classification

**Technical Concept Illustrated:** The emergent function detection process from behavioral signature hashing through detection class assignment and containment evaluation.

**Description:** A flowchart: Post-session trigger → computeBehavioralSignature (SHA-256 of phaseRoute + retried phases + validators fired + phase-2 symbols) → detectConditions (C1–C5 codes) → any conditions? → No: no detection. Yes → lookup existing EF by hash → if exists: update recurrence, recompute scores → if new: autoClassify (detection class E1–E6, registry bucket J1–J8) → computeScores (userDependencyScore, generalizationScore) → computeConfidenceScore → shouldContain? → if yes: mark Contained → persist EmergentFunction → seed EF matching → log emergent_function_detected.

**Supporting Implementation:** `server/lib/runtime/emergence-detector.ts`
