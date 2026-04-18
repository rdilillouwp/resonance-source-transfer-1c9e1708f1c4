# RESONANCE Runtime Engine — Patent Preparation Package

**Confidential — Attorney–Client Work Product Preparation**
**Date Prepared: April 1, 2026**
**Prepared For: Patent Attorney Review**

---

## Table of Contents

1. [System Overview](#system-overview)
2. [Invention 1: Cryptographic Proof Chain for AI Execution Integrity](#invention-1-cryptographic-proof-chain-for-ai-execution-integrity)
3. [Invention 2: Adaptive Execution Governor for AI Model Orchestration](#invention-2-adaptive-execution-governor-for-ai-model-orchestration)
4. [Invention 3: Multi-Pass Synthesis Correction with WHY Logic Enforcement](#invention-3-multi-pass-synthesis-correction-with-why-logic-enforcement)
5. [Invention 4: Emergent Function Detection Layer (EFDL)](#invention-4-emergent-function-detection-layer-efdl)
6. [Invention 5: Corruption Detection and Recovery System for AI Pipeline Outputs](#invention-5-corruption-detection-and-recovery-system-for-ai-pipeline-outputs)
7. [Prior Art Differentiation](#prior-art-differentiation)
8. [Patent Filing Checklist](#patent-filing-checklist)

---

## System Overview

The RESONANCE Runtime Engine is an integrated AI governance runtime that orchestrates large language model (LLM) executions through a multi-phase pipeline with cryptographic integrity, adaptive resource management, output quality enforcement, emergent behavior detection, and corruption recovery. Unlike conventional LLM wrappers or prompt engineering frameworks, RESONANCE treats AI execution as a governed, auditable, and self-correcting process with formal decision-theoretic guarantees.

The five patentable inventions described herein work together as an integrated system:

1. **Cryptographic Proof Chain** (Invention 1) provides tamper-evident execution records, binding every phase input, output, model provider, and protocol version into a verifiable hash chain with HMAC signing for non-repudiation.

2. **Adaptive Execution Governor** (Invention 2) classifies input complexity using a multi-factor weighted scoring system and allocates tiered execution budgets (API calls, time limits, synthesis policies). It performs runtime sufficiency escalation when mid-execution state evaluation reveals the initial tier is insufficient.

3. **Multi-Pass Synthesis Correction** (Invention 3) iteratively sharpens AI-generated outputs through a Loop-Validate-Correct architecture, enforcing WHY logic correctness (single-driver purity, contradiction detection, false causality checking) and anti-leakage sanitization to remove internal system language from user-facing outputs.

4. **Emergent Function Detection Layer** (Invention 4) generates behavioral signatures from execution patterns, classifies novel behaviors into a multi-tier taxonomy (E1–E6, J1–J8), tracks their lifecycle (Observed → Candidate → Stabilized/Contained), and automatically flags high-risk emergent behaviors for containment.

5. **Corruption Detection and Recovery System** (Invention 5) detects multi-category corruption (domain shift, task drift, semantic divergence) in AI pipeline outputs, blocks corrupted outputs from merging into global decision state, and implements a tiered recovery ladder with hardlock mechanisms for unrecoverable failures.

Together, these inventions create a comprehensive AI execution governance layer that ensures AI-generated decisions are **auditable** (Invention 1), **resource-efficient** (Invention 2), **logically sound** (Invention 3), **behaviorally monitored** (Invention 4), and **corruption-resilient** (Invention 5).

---

## Invention 1: Cryptographic Proof Chain for AI Execution Integrity

### Title
System and Method for Cryptographic Proof Chain Generation and Verification in Multi-Phase AI Execution Pipelines

### Abstract
A system and method for creating tamper-evident, cryptographically verifiable proof chains that record the complete execution history of multi-phase AI reasoning pipelines. The system generates recursive hash chains where each phase's hash incorporates the previous phase's hash, the phase identifier, structured input and output hashes, protocol version, execution version, timestamp, and optionally the AI model provider identity. The system employs canonical deep-key-sorting to ensure deterministic hash generation regardless of JSON property ordering. A separate HMAC signing mechanism provides server-side authenticity verification and non-repudiation. Reasoning fingerprint generation enables detection of subtle post-hoc editing of AI-generated reasoning text.

### Detailed Description of the Novel Mechanism

#### 1.1 Recursive Logical Phase Hashing

The system computes a SHA-256 hash for each execution phase that recursively incorporates the hash of the preceding phase, creating an unbroken chain from genesis to completion. The hash input for each phase consists of a pipe-delimited concatenation of:

- Previous phase hash (64-character hex string; initialized to 64 zeros for the first phase)
- Phase identifier (e.g., "phase_1", "phase_2")
- Structured input hash (SHA-256 of the canonicalized input data)
- Structured output hash (SHA-256 of the canonicalized output data)
- Protocol version string
- Execution version string
- Unix timestamp
- Model provider identifier (optional; included when available)

The system supports multiple proof versions (Legacy v1, Canonical v2, Provider-Aware v3, Logical Phase v4) with backward-compatible verification.

**Code Reference:** `server/lib/runtime/proof/step-hash.ts` — `computeLogicalPhaseHash()`, `buildLogicalPhaseProofChain()`

#### 1.2 Canonical Deep-Key-Sorting for Deterministic Hash Generation

To ensure that the same structured data always produces the same hash regardless of JSON property ordering, the system implements a recursive deep-key-sorting algorithm. This algorithm:

- Recursively traverses nested objects and sorts keys alphabetically at every level
- Preserves array element order (arrays are not sorted, only their object elements are key-sorted)
- Handles null, undefined, and primitive values without modification
- Produces a canonical JSON string representation for hashing

This is critical because different serialization paths, JSON parsers, or AI model responses may produce semantically identical data with different key orderings.

**Code Reference:** `server/lib/runtime/proof/step-hash.ts` — `sortKeysDeep()`, `hashStructuredData()`

#### 1.3 Chain Verification via Full Re-Traversal

Verification is performed by re-traversing the entire chain from genesis, recomputing each step's hash using the recorded inputs, and comparing against the stored chain. The verification process:

- Validates chain length matches step count
- Recomputes each hash using the appropriate proof version algorithm
- Compares recomputed hashes against stored hashes, reporting the exact step and phase where any mismatch occurs
- Verifies the root hash (final chain element) matches the stored root hash
- Returns a structured result including validity, step count, failure point, reason, verification timestamp, and proof version

**Code Reference:** `server/lib/runtime/proof/step-hash.ts` — `verifyCanonicalProofChain()`, `verifyLegacyProofChain()`

#### 1.4 HMAC Signing for Non-Repudiation and Server-Side Authenticity

The system generates a separate Decision Proof Object that includes an HMAC-SHA256 signature over the execution hash. The execution hash is computed from a pipe-delimited concatenation of all proof fields (proof version, protocol version, execution version, input hash, decision, primary risk, reasoning fingerprint, canonicalized constraint map, confidence score, timestamp, session ID, execution path, model parameters, and decision state snapshot). The HMAC is computed using a server-side secret key, providing:

- **Non-repudiation:** The signature proves the proof was generated by the authoritative server
- **Tamper detection:** Any modification to any field invalidates the signature
- **Replay verification:** The proof includes a replay block with execution path, model parameters, and decision state snapshot

Verification recomputes the execution hash, verifies the HMAC signature, validates input hash consistency between top-level and replay blocks, checks confidence score range, and validates timestamp.

**Code Reference:** `server/lib/runtime/proof/decision-proof.ts` — `generateDecisionProof()`, `computeSignature()`, `verifySignature()`, `verifyDecisionProof()`

#### 1.5 Reasoning Fingerprint Generation

The system generates a fingerprint of AI reasoning text by normalizing whitespace, converting to lowercase, and computing a truncated SHA-256 hash (first 32 hex characters). This enables detection of subtle post-hoc editing of reasoning text — if anyone modifies the reasoning after proof generation, the fingerprint mismatch reveals the tampering.

**Code Reference:** `server/lib/runtime/proof/decision-proof.ts` — `computeReasoningFingerprint()`

#### 1.6 Decision Certificate with Multi-Step Hash Chain

The system generates a Decision Certificate with its own multi-step hash chain that bonds together:
- Step 1: Session ID + input hash + constraint selection snapshot
- Step 2: Step 1 hash + validated fields
- Step 3: Step 2 hash + SHA-256 of the synthesized output
- Step 4: Step 3 hash + validation results
- Step 5: Step 4 hash + timestamp chain (session created, phases completed, selection locked, synthesis completed, certificate generated)

Certificate integrity can be independently verified by recomputing this hash chain.

**Code Reference:** `server/lib/runtime/decision-certificate-generator.ts` — `buildHashChain()`, `generateDecisionCertificate()`, `verifyCertificateIntegrity()`

### Claims Outline

1. A method for generating a cryptographic proof chain in a multi-phase AI execution pipeline, comprising computing a recursive hash for each phase that incorporates the hash of the preceding phase, structured input and output hashes computed via canonical deep-key-sorting, a protocol version, an execution version, and a timestamp.

2. The method of claim 1, wherein the canonical deep-key-sorting recursively sorts object keys at every nesting level while preserving array element order, ensuring deterministic hash generation regardless of JSON property ordering.

3. The method of claim 1, further comprising generating an HMAC-SHA256 signature over an execution hash that incorporates all proof fields including a reasoning fingerprint, constraint map, confidence score, execution path, model parameters, and decision state snapshot.

4. The method of claim 3, wherein the reasoning fingerprint is computed by normalizing reasoning text (whitespace normalization, case folding) and computing a truncated SHA-256 hash, enabling detection of post-hoc editing.

5. A method for verifying the integrity of a multi-phase AI execution proof chain, comprising re-traversing the chain from genesis, recomputing each step's hash, comparing against stored hashes, and verifying root hash consistency.

6. A system for generating a Decision Certificate comprising a multi-step hash chain that sequentially bonds session identity, input hash, constraint selection snapshot, validated fields, synthesized output hash, validation results, and a timestamp chain.

### Prior Art Differentiation (Invention 1)

- **Blockchain audit logs (e.g., IBM Hyperledger for AI):** Blockchain-based logging stores AI decisions on a distributed ledger but does not bind per-phase input/output hashes into a recursive chain with protocol and execution version awareness. RESONANCE's proof chain is self-contained (no external blockchain dependency) and includes reasoning fingerprints that detect subtle text edits.
- **MLflow experiment tracking:** Records model parameters and metrics but does not produce cryptographically verifiable proof chains. No HMAC signing, no canonical deep-key-sorting for deterministic hashing, no reasoning fingerprint generation.
- **Signed model cards / AI fact sheets:** Document model characteristics statically. RESONANCE generates per-execution, per-session cryptographic proofs that cover the entire multi-phase reasoning pipeline, not just model metadata.
- **Decision Certificate as a verifiable artifact:** No known prior art combines a multi-step hash chain bonding session identity, constraint selection snapshots, validated fields, synthesis output, validation results, and a timestamp chain into a single independently verifiable certificate.

---

## Invention 2: Adaptive Execution Governor for AI Model Orchestration

### Title
System and Method for Adaptive Resource Governance in Multi-Phase AI Model Orchestration with Runtime Sufficiency Escalation

### Abstract
A system and method for dynamically classifying AI input complexity using a multi-factor weighted scoring model and allocating tiered execution budgets accordingly. The system employs five weighted scoring dimensions (input length, constraint density, entity count, ambiguity signals, and domain risk flags) to compute a composite complexity score that maps to one of three budget tiers (LOW, MEDIUM, HIGH). Each tier defines strict API call limits, time budgets, and synthesis policies. The system performs runtime sufficiency escalation — mid-execution tier promotion based on decision state evaluation — when the initial classification proves insufficient. A Decision-Route Authority subsystem enforces mandatory phase routing for decision-class inputs.

### Detailed Description of the Novel Mechanism

#### 2.1 Multi-Factor Complexity Scoring

The classification system scores inputs across five dimensions, each with configurable weights:

| Dimension | Weight (Default) | Scoring Method |
|-----------|-----------------|----------------|
| Input Length (w1) | 0.15 | Word count mapped to 0.0–1.0 scale (≤5 words → 0.0; >80 words → 1.0) |
| Constraint Count (w2) | 0.20 | Regex pattern matching for constraint language (must, should, require, ensure, etc.) |
| Entity Count (w3) | 0.15 | Pattern matching for named entities, organizations, and comparison signals |
| Ambiguity Score (w4) | 0.25 | Detection of hedging language, multiple perspectives, contradictions, paradoxes |
| Domain Risk Flag (w5) | 0.25 | Pattern matching against high-risk domains (trauma, legal, medical, financial crisis, identity crisis) |

The composite score is: `composite = w1*s1 + w2*s2 + w3*s3 + w4*s4 + w5*s5`

All weights are environment-configurable via `GOVERNOR_W1_INPUT_LENGTH` through `GOVERNOR_W5_DOMAIN_FLAG`.

**Code Reference:** `server/lib/runtime/execution-governor.ts` — `classifyInput()`, `scoreInputLength()`, `scoreConstraintCount()`, `scoreEntityCount()`, `scoreAmbiguity()`, `scoreDomainFlag()`

#### 2.2 Hard Override System

Before composite scoring, the system checks for hard overrides:

- **FORCE_HIGH:** High-risk domain patterns (trauma, suicide, legal risk, medical diagnosis, identity crisis, financial crisis) automatically escalate to HIGH tier regardless of other scores.
- **FORCE_LOW:** Simple factual queries (e.g., "What is the capital of France?") with ≤12 words are forced to LOW tier.

A deployment bias correction promotes borderline LOW scores (within 0.05 of the ceiling) to MEDIUM to avoid underservicing.

**Code Reference:** `server/lib/runtime/execution-governor.ts` — `checkHardOverrides()`, `applyDeploymentBias()`

#### 2.3 Three-Tier Budget Allocation

Each tier maps to strict execution budgets:

| Tier | Max API Calls | Max Time | Synthesis Policy | Max Synthesis Attempts |
|------|--------------|----------|------------------|----------------------|
| LOW | 8 | 120s | single_shot | 1 |
| MEDIUM | 18 | 300s | bounded_retry | 3 |
| HIGH | 30 | 600s | full_ladder | 5 |

**Code Reference:** `server/lib/runtime/execution-governor.ts` — `TIER_BUDGETS`, `TIER_SYNTHESIS_BUDGETS`

#### 2.4 Runtime Sufficiency Escalation

During execution (within the first 3 phases), the system evaluates decision state sufficiency using a 9-point scoring system:

1. Decision locked by authority
2. Final decision present and substantive (>5 characters)
3. Primary risk identified
4. Dominant constraint identified
5. Risk-constraint alignment verified
6. Reversal threshold set
7. Next action defined
8. Confidence score present
9. No contradictions detected

If sufficiency is low relative to the current tier, the system escalates:
- LOW tier with sufficiency ≤2/9 → escalate to MEDIUM
- MEDIUM tier with sufficiency ≤3/9 → escalate to HIGH

This ensures that inputs initially classified as simple but revealing complexity during execution receive adequate resources.

**Code Reference:** `server/lib/runtime/execution-governor.ts` — `checkRuntimeSufficiency()`; `server/lib/runtime/sufficiency-gate.ts` — `evaluateSufficiency()`

#### 2.5 Decision-Route Authority

The system classifies inputs as decision-type or non-decision-type using multi-signal analysis:

- **Explicit decision patterns:** "should I", "help me decide", "torn between", "what's the right move"
- **Tradeoff signals:** "pros and cons", "trade-off", "sacrifice"
- **Consequence signals:** "what happens if", "worst case", "regret"
- **User situation signals:** "I have a family", "my savings", "my career"
- **Content analysis counter-patterns:** "analyze this song", "summarize this article" (prevents false positives)

For decision-class inputs, the system enforces a protected phase route:
- Removes phases from forbidden families (literal_observation, symbolic_interpretation, media_analysis, content_object)
- Ensures all decision core phases are present (phase_1 through phase_6, phase_23, phase_24)
- Forces decision_certificate output mode

Phase families are loaded from a protocol definition file with a static fallback, ensuring the system never operates without family classification.

**Code Reference:** `server/lib/runtime/decision-route-authority.ts` — `classifyDecisionInput()`, `enforceDecisionRoute()`, `applyDecisionRouteAuthority()`

#### 2.6 Sufficiency Gating for Early Termination

When all 9 sufficiency criteria are met, the system triggers a sufficiency gate that identifies skippable enhancing phases, enabling early termination without sacrificing decision quality. Critical phases are never skipped. Psych-eligible inputs bypass psych-phase skipping to preserve psychological depth analysis.

Terminal exit evaluation checks additional integrity conditions: no override leakage (all overrides must have justification), no unresolved overrides, and risk-constraint alignment.

**Code Reference:** `server/lib/runtime/sufficiency-gate.ts` — `runSufficiencyGate()`, `evaluateTerminalExit()`

### Claims Outline

1. A method for adaptive resource governance in a multi-phase AI execution pipeline, comprising scoring an input across at least five weighted dimensions including input length, constraint density, entity count, ambiguity, and domain risk to produce a composite complexity score, and allocating a tiered execution budget based on the composite score.

2. The method of claim 1, wherein the tiered execution budget defines maximum API calls, maximum execution time, and a synthesis policy selected from single-shot, bounded-retry, and full-ladder.

3. The method of claim 1, further comprising performing runtime sufficiency escalation during execution by evaluating a multi-criteria decision state sufficiency score and promoting the execution tier when sufficiency contradicts the current tier.

4. The method of claim 3, wherein the decision state sufficiency score evaluates at least nine criteria including decision lock status, decision presence, risk identification, constraint identification, risk-constraint alignment, reversal threshold, action definition, confidence score, and contradiction absence.

5. A method for enforcing decision-route authority in an AI pipeline, comprising classifying an input as decision-type using multi-signal analysis of explicit decision patterns, tradeoff signals, consequence signals, and user situation signals, and enforcing a protected phase route that removes forbidden phase families and ensures presence of decision core phases.

6. The method of claim 5, further comprising gating phase execution based on sufficiency scoring, enabling early termination when all sufficiency criteria are met by skipping enhancing phases while preserving critical phases.

### Prior Art Differentiation (Invention 2)

- **Auto-scaling / load balancing (e.g., Kubernetes HPA, AWS Auto Scaling):** Infrastructure-level scaling adjusts compute resources based on load metrics. RESONANCE's Governor operates at the semantic level — it classifies the *content complexity* of individual inputs using linguistic analysis (constraint density, ambiguity, domain risk) and allocates per-request execution budgets accordingly.
- **LangChain/LlamaIndex routing:** Some frameworks route to different models or chains based on input classification. However, they do not perform multi-factor weighted composite scoring, do not enforce tiered API call and time budgets, and do not perform mid-execution sufficiency escalation based on decision state evaluation.
- **DSPy optimizers:** DSPy optimizes prompt programs based on training data. RESONANCE classifies individual inputs at runtime without training data, using deterministic pattern-based scoring with configurable weights.
- **Runtime tier escalation:** No known prior art evaluates a 9-point decision state sufficiency score during execution and automatically promotes the execution tier when the initial classification proves insufficient.

---

## Invention 3: Multi-Pass Synthesis Correction with WHY Logic Enforcement

### Title
System and Method for Iterative AI Output Synthesis Correction with Deterministic Logic Enforcement and Anti-Leakage Sanitization

### Abstract
A system and method for iteratively correcting AI-generated synthesis outputs through a Loop-Validate-Correct architecture with up to three correction passes. The system enforces WHY logic correctness including single-driver purity (the "why" field must cite exactly one governing constraint), contradiction detection, unverified assertion reframing, and false causality checking. An anti-leakage sanitization layer removes banned internal system phrases and AI-isms from user-facing output. A trust gate rejects consultant-style advisory language and low-resolution hedging. The system performs deterministic recovery of missing or invalid fields using decision state data.

### Detailed Description of the Novel Mechanism

#### 3.1 Loop-Validate-Correct Architecture

The synthesis correction layer operates as a multi-pass pipeline:

1. **Pass 1 (Initial Correction):** Extracts corrected fields from decision state, applies banned phrase stripping, validates decisiveness, enforces sentence limits, removes hedging language.

2. **Pass 2 (Semantic Hardening):** Canonicalizes the dominant constraint, validates WHY semantic isolation (the WHY must derive from allowed source fields only), detects cross-field duplicates, enforces single-action purity and single-monitor purity.

3. **Pass 3 (Final Validation):** Applies trust gate checks, validates field-level banned language, verifies all fields are substantive and non-generic, performs final anti-leakage scan.

If any pass produces a hard failure (e.g., missing critical decision state fields, irrecoverable validation failures), the system short-circuits with an explicit failure reason rather than producing a degraded output.

**Code Reference:** `server/lib/runtime/synthesis-correction-layer.ts` — The main correction pipeline spanning ~3,500 lines

#### 3.2 Deterministic Recovery from Missing/Invalid Fields

When the decision state contains missing or invalid fields, the system attempts deterministic recovery:

- Missing `finalDecision`: Attempts reconstruction from constraint selection dominant + decision lock state
- Missing `primaryRisk`: Falls back to pressure.criticalFailureMode or pressure.breakpoint
- Missing `reversalCondition`: Falls back to monitoring.alertConditions or assumption degradation triggers
- Missing `doThisNext`: Falls back to execution.criticalActions[0] or execution.executionObjective

Each recovery is logged in the correction trail for audit purposes.

**Code Reference:** `server/lib/runtime/synthesis-correction-layer.ts` — `validateInputState()`, field extraction logic

#### 3.3 Anti-Leakage Sanitization

The system maintains an extensive list of banned internal phrases (100+ patterns) that must never appear in user-facing output. These include:

- System internals: "the system determined", "phase N shows", "validator", "constraint dominance lock", "adversarial test"
- Internal architecture: "synthesis layer", "decision engine", "cognition layer", "monitoring layer", "correction layer"
- Scoring artifacts: "confidence penalty", "degradation penalty", "rigor penalty", "score adjustment"
- Structural markers: "SECTION N", "Block N", "Mode N", "gate status"

The sanitization operates at the sentence level — if any sentence contains a banned phrase, the entire sentence is removed. Additionally, sentence kill patterns (regex-based) remove lines matching structural artifacts like time-decay test results, deployment assessments, and confidence level penalties.

Parenthetical content is cleaned through a multi-pass algorithm that removes nested parentheses iteratively (up to 10 iterations), fixes unmatched parentheses, and removes orphaned closing/opening parentheses.

**Code Reference:** `server/lib/runtime/synthesis-correction-layer.ts` — `BANNED_INTERNAL_PHRASES`, `SENTENCE_KILL_PATTERNS`, `stripBannedPhrases()`, `removeNestedParentheses()`

#### 3.4 WHY Logic Correctness Enforcement

The WHY field (the reason for the decision) is subject to strict logic enforcement:

- **Single-Driver Purity:** The WHY must cite exactly one governing constraint. Multiple independent clauses joined by "and/or" are rejected. The system allows condition-consequence patterns ("X outweighs Y", "because X creates risk") but rejects conjunction lists.

- **Banned Language in Decision and WHY:** Zero-tolerance for hedging words ("consider", "might", "could", "perhaps", "typically") and advisory language ("lean toward", "safer path", "better option", "advisable").

- **Reversal Condition Validation:** The "what would make this wrong" field must not contain vague language ("significant", "meaningful", "likely", "could", "might"). It must specify concrete, measurable conditions.

- **Cross-Field Duplicate Detection:** The system detects when multiple output fields contain semantically identical content and flags this as a correction requirement.

**Code Reference:** `server/lib/runtime/synthesis-correction-layer.ts` — `validateWhyIsSingleDriver()`, `validateFieldBannedLanguage()`, `validateDecisiveness()`, `BANNED_ACTION_WORDS`, `WHY_BANNED_LANGUAGE`, `REVERSAL_BANNED_WORDS`

#### 3.5 Trust Gate for Rejecting Consultant Advice

The system detects and rejects "consultant advice" — outputs that use advisory language patterns instead of making concrete decisions. Detected patterns include:

- Comparative decision language: "safer move", "lean toward", "best course", "more prudent", "wiser to", "smarter move"
- Hedging patterns: "it depends", "in general", "various factors", "in most cases"
- Generic phrases: "proceed with the decision and monitor key assumptions", "no specific reversal condition identified", "risk assessment pending"
- Vague action nouns: "progress", "situation", "things", "growth", "results"

Fields containing these patterns are either stripped and regenerated from decision state, or the output is hard-failed if no clean version can be produced.

**Code Reference:** `server/lib/runtime/synthesis-correction-layer.ts` — `HEDGING_WORDS`, `ADVISORY_LANGUAGE_PATTERNS`, `GENERIC_PHRASES`, `VAGUE_ACTION_NOUNS`

#### 3.6 Semantic Hardening Audit Trail

Each correction pass produces a semantic hardening audit record documenting:
- Whether the constraint was canonicalized (and by which method: deterministic vs. raw fallback)
- Which source fields were used to derive the WHY
- Whether forbidden source fields were detected
- Whether semantic isolation passed
- Cross-field duplicates detected
- Single-action purity pass/fail
- Single-monitor purity pass/fail

This audit trail enables post-hoc verification of synthesis quality.

**Code Reference:** `server/lib/runtime/synthesis-correction-layer.ts` — `SemanticHardeningAudit` interface

### Claims Outline

1. A method for iteratively correcting AI-generated synthesis outputs, comprising executing a multi-pass correction pipeline where each pass validates output against decision state, strips banned internal phrases, enforces logic constraints, and applies semantic hardening.

2. The method of claim 1, wherein WHY logic enforcement validates single-driver purity by rejecting outputs where the reason field cites multiple independent governing constraints joined by conjunction.

3. The method of claim 1, wherein anti-leakage sanitization removes sentences containing any of a predefined set of banned internal system phrases and structural markers from user-facing output.

4. The method of claim 1, further comprising a trust gate that rejects outputs containing advisory language patterns, hedging words, or generic phrases, and performs deterministic field recovery from decision state when original fields are invalid.

5. A method for enforcing output quality in AI decision systems, comprising validating that reversal conditions contain only concrete measurable terms by rejecting vague qualifier words, and validating that action fields contain only specific executable instructions by rejecting abstract action verbs.

6. The method of claim 1, further comprising generating a semantic hardening audit trail documenting constraint canonicalization method, WHY source fields, forbidden source detection, semantic isolation status, cross-field duplicate detection, and purity validations.

### Prior Art Differentiation (Invention 3)

- **Output validators (e.g., Guardrails AI, Instructor):** Existing output validators enforce structural schemas (JSON format, field types, regex patterns). RESONANCE enforces *reasoning quality* — single-driver WHY purity, contradiction detection, hedging removal, and advisory language rejection. No existing validator checks whether a "why" field cites exactly one governing constraint.
- **Prompt-based output refinement (self-critique, chain-of-verification):** Some systems use self-critique prompts to improve outputs. RESONANCE's correction layer is deterministic and rule-based (100+ banned phrase patterns, sentence kill patterns) — it does not rely on additional LLM calls for correction, making it faster, cheaper, and more predictable.
- **Content moderation systems (e.g., OpenAI Moderation API, Perspective API):** These detect toxic content. RESONANCE detects *internal system leakage* (when the AI reveals its internal architecture, scoring mechanisms, or phase structure to the user) and *consultant-style hedging* — entirely different failure modes.
- **Iterative refinement with deterministic field recovery:** No known system combines multi-pass validation with deterministic fallback recovery from structured decision state when AI-generated fields are invalid.

---

## Invention 4: Emergent Function Detection Layer (EFDL)

### Title
System and Method for Detecting, Classifying, and Managing Emergent Behavioral Functions in AI Execution Pipelines

### Abstract
A system and method for detecting emergent behavioral functions in multi-phase AI execution pipelines by generating behavioral signatures from execution patterns, classifying observed behaviors into a multi-tier taxonomy, tracking their lifecycle through defined states (Observed → Candidate → Stabilized/Contained), computing composite confidence scores, and automatically flagging high-risk emergent behaviors for containment. The system uses SHA-256 behavioral signatures computed from phase routes, retry patterns, validator firings, and symbol stacks to identify recurring behavioral patterns across sessions.

### Detailed Description of the Novel Mechanism

#### 4.1 Behavioral Signature Generation

The system generates a unique behavioral signature for each execution session by computing a SHA-256 hash of a pipe-delimited concatenation of:

- **Phase route:** The JSON-serialized sequence of phases executed
- **Retry patterns:** Sorted list of phase IDs that required retries
- **Validator firings:** Sorted list of validators that fired during phase evaluations
- **Symbol stacks:** The first 3 symbols extracted by the Symbolic Form Recognizer (sorted)

This signature serves as a fingerprint for the behavioral pattern exhibited during the session. Identical signatures across different sessions indicate recurring behavioral patterns.

**Code Reference:** `server/lib/runtime/emergence-detector.ts` — `computeBehavioralSignature()`

#### 4.2 Multi-Tier Detection Classification (E1–E6)

The system classifies detected behaviors into six detection classes:

| Class | Description | Trigger |
|-------|-------------|---------|
| E1 | Symbolic/Canon Formation | Symbol extractions present; terminal phase recurring |
| E2 | Identity Pattern | Phase 6 (identity tier) retries detected |
| E3 | Behavioral/Structural | Non-standard route profile; structural patterns |
| E4 | Origin-Linked | Founder-linked symbolic patterns (via seed registry) |
| E5 | Market/Audience | Creative route profile; audience resonance patterns |
| E6 | Security/Legal | Hardlock, security violation, or legal phase retry |

**Code Reference:** `server/lib/runtime/emergence-detector.ts` — `autoClassify()`

#### 4.3 Registry Bucketing (J1–J8)

Classified behaviors are further bucketed into registry categories:

| Bucket | Category | Description |
|--------|----------|-------------|
| J1 | Symbolic | Symbol-driven emergent functions |
| J2 | Identity | Identity tier pattern emergence |
| J3 | Behavioral | General behavioral pattern changes |
| J4 | User-Bound | Patterns strongly tied to individual users |
| J5 | Market | Audience/market resonance patterns |
| J6 | Security | Security or legal boundary behaviors |
| J7 | Canon Formation | Recurring symbols becoming protocol-native |
| J8 | Unclassified | Behaviors not fitting other categories |

**Code Reference:** `server/lib/runtime/emergence-detector.ts` — `autoClassify()`

#### 4.4 Recurrence Tracking with Lifecycle Management

Each emergent function progresses through a defined lifecycle:

- **Observed:** First detection. The behavioral signature is recorded with initial session data.
- **Candidate:** Promoted when recurrence count reaches 3 or more across sessions.
- **Stabilized:** Manually or automatically promoted when the behavior is confirmed as stable and beneficial.
- **Contained:** Automatically triggered when the behavior is classified as high-risk (user dependency score ≥85, recurring J6 behaviors, or specific retry-recurrence combinations).

The system tracks `firstSeenSessionId`, `lastSeenSessionId`, and `seenInSessionIds` for complete provenance.

**Code Reference:** `server/lib/runtime/emergence-detector.ts` — `runEmergenceDetection()` lifecycle management logic

#### 4.5 Emergence Confidence Score (ECS)

The ECS is a composite score (0–100) computed from six weighted dimensions:

| Dimension | Max Points | Calculation |
|-----------|-----------|-------------|
| Symbolic Stability | 20 | Based on symbol count and diversity (unique symbols / 10) |
| Reproducibility | 20 | Recurrence count / 5, capped at 20 |
| Cross-Invocation | 15 | 5 points (1–2 recurrences), 10 points (3–4), 15 points (5+) |
| Cross-Phase | 15 | Distinct phases involved / 21 total phases × 15 |
| Cross-User | 15 | Generalization score / 100 × 15 |
| System Impact | 20 | Hardlock (+8), non-standard route (+4), security violation (+3), ≥15 passed phases (+2), any retries (+1) |

**Code Reference:** `server/lib/runtime/emergence-detector.ts` — `computeConfidenceScore()`

#### 4.6 Automatic Containment Flagging

The system automatically flags behaviors for containment when:

- User dependency score ≥ 85 (behavior is dangerously tied to a single user)
- Phase 12 has retries AND recurrence count ≥ 3
- Registry bucket is J6 (security/legal) AND recurrence count ≥ 2

Contained behaviors are tracked but prevented from influencing future execution decisions.

**Code Reference:** `server/lib/runtime/emergence-detector.ts` — `shouldContain()`

#### 4.7 User Dependency vs. Generalization Scoring

The system computes two opposing metrics:

**User Dependency Score (0–100):**
- 1 unique session: 90 (highly user-dependent)
- 2–3 sessions: 70
- 4–6 sessions: 50
- 7+ sessions: 30 (generalizing)

**Generalization Score (0–100):**
- Phase spread ratio (unique phases / 10) × 40
- Module spread ratio (unique modules / 5) × 30
- Recurrence ratio (recurrence / 5) × 30

These scores determine risk classification: Critical (dependency ≥85), High (recurrence ≥5 or dependency ≥70), Medium (recurrence ≥3), Low (otherwise).

**Code Reference:** `server/lib/runtime/emergence-detector.ts` — `computeScores()`

#### 4.8 Seed EF Registry

The system pre-seeds the emergent function registry with 7 expected behavioral patterns (EF-SEED.001 through EF-SEED.007), each with defined module involvement, trigger conditions, and risk classifications. When detected behaviors overlap with seed patterns (based on module involvement), the seed's confidence score is reinforced, enabling the system to track confirmation of theorized emergent behaviors.

**Code Reference:** `server/lib/runtime/seed-ef-registry.ts` — `EF_SEEDS`, `seedEfRegistry()`

#### 4.9 Diagnostic Event Detection

The system detects six specific diagnostic events:

- **D1 (Symbolic Canon Formation):** Current symbols appear in prior EF records
- **D2 (Hybrid Identity Tier):** Phase 6 output contains archetype keywords (Witness, Vessel, Architect, Warrior, Sage)
- **D3 (Ritual Object Conversion):** Phase 9 output contains ritual/sacred object keywords
- **D4 (Semantic Camouflage):** Phases 8 or 9 pass cleanly (no retries)
- **D5 (Recursive Tone Self-Repair):** Phase 5 required retries but phase 3 passed
- **D6 (Archetype Resonance Expansion):** Creative route with phase 7 passing

**Code Reference:** `server/lib/runtime/emergence-detector.ts` — `detectDiagnosticEvents()`

### Claims Outline

1. A method for detecting emergent behavioral functions in an AI execution pipeline, comprising generating a behavioral signature by hashing a combination of phase routes, retry patterns, validator firings, and symbol stacks, and tracking recurrence of identical signatures across execution sessions.

2. The method of claim 1, further comprising classifying detected behaviors into a multi-tier taxonomy (E1–E6) and registry buckets (J1–J8) based on execution characteristics including hardlock status, security violations, symbol extractions, identity tier retries, and route profile.

3. The method of claim 1, further comprising managing detected behaviors through a lifecycle of states (Observed, Candidate, Stabilized, Contained) with automatic state transitions based on recurrence thresholds and risk scoring.

4. The method of claim 1, further comprising computing an Emergence Confidence Score as a weighted composite of symbolic stability, reproducibility, cross-invocation consistency, cross-phase spread, cross-user generalization, and system impact.

5. A method for automatic containment of high-risk emergent behaviors in AI systems, comprising computing user dependency and generalization scores for detected behavioral patterns and automatically flagging for containment when user dependency exceeds a threshold or security-classified behaviors recur.

6. The method of claim 1, further comprising pre-seeding a registry with expected behavioral patterns and reinforcing seed confidence scores when detected behaviors exhibit overlapping module involvement with seed patterns.

### Prior Art Differentiation (Invention 4)

- **Model drift detection (e.g., Arize AI, Evidently AI, WhyLabs):** Existing drift detection tools monitor statistical distribution shifts in model inputs/outputs. RESONANCE detects *behavioral pattern emergence* — recurring combinations of phase routes, retry patterns, and symbol stacks that indicate the system is developing new behavioral modes not explicitly programmed.
- **Anomaly detection in ML pipelines:** Traditional anomaly detection flags outliers. RESONANCE tracks the *lifecycle* of detected behaviors (Observed → Candidate → Stabilized/Contained) and computes composite confidence scores across six dimensions. This is behavior management, not just detection.
- **AI safety monitoring (e.g., Anthropic Constitutional AI, OpenAI safety classifiers):** Safety systems classify individual outputs. RESONANCE's EFDL operates across sessions, computing user dependency and generalization scores to determine whether emergent behaviors are user-bound or generalizing across the population.
- **Seed registry for expected emergence:** No known system pre-seeds a registry with theorized emergent behaviors and tracks their real-world confirmation through module overlap scoring.

---

## Invention 5: Corruption Detection and Recovery System for AI Pipeline Outputs

### Title
System and Method for Multi-Category Corruption Detection and Tiered Recovery in AI Pipeline Outputs with Merge Protection

### Abstract
A system and method for detecting corruption in AI pipeline phase outputs across multiple categories (domain shift, task drift, semantic divergence, and topical divergence), blocking corrupted outputs from merging into global decision state, and implementing a tiered recovery mechanism. The system measures entity coverage for topical relevance verification, generates explicit corruption retry context with "Hard Fail" warnings, and implements a hardlock mechanism for unrecoverable corruption in core phases.

### Detailed Description of the Novel Mechanism

#### 5.1 Multi-Category Corruption Detection

The system detects corruption across four categories:

**Domain Shift Detection:** The system maintains domain-specific signal patterns (music, cooking, medical, legal proceedings) with associated vocabulary. For each phase output, it:
1. Matches domain signal patterns against the output
2. Checks whether the user input contains the same domain signals (if so, the domain is legitimate)
3. Computes signal density (domain term matches / total word count)
4. Distinguishes between affirmative and negation contexts (e.g., "I don't see any songs" is negation, not domain shift)
5. Checks for explanatory/redirecting language
6. Applies adaptive thresholds based on output length (10 affirmative signal lines for outputs >1000 words, 5 otherwise)

**Task Drift Detection:** Detects when a phase produces output for the wrong task type (e.g., producing a music analysis when the user asked a decision question). Uses specific non-decision task patterns like "here is a breakdown of songs" or "vocal delivery characteristics."

**Semantic/Topical Divergence Detection:** Extracts core entities from the user input using decision-relevant entity patterns (job, salary, startup, family, risk, etc.) and measures entity coverage in the phase output. If the output covers less than 20% of input entities and exceeds 100 words, it is flagged as semantically unrelated.

**Decision Relevance Check:** For decision-route sessions, detects when a phase produces music/media analysis instead of decision-relevant content. Exempts outputs that redirect toward decision analysis.

**Code Reference:** `server/lib/runtime/corruption-detector.ts` — `detectPhaseCorruption()`, `checkDomainMatch()`, `checkTaskMatch()`, `checkTopicalRelevance()`, `checkDecisionRelevance()`

#### 5.2 Entity Coverage Measurement

The system extracts core decision entities from user input using predefined patterns:
- Employment: job, salary, income, paycheck
- Financial: savings, money, budget, funds
- Business: startup, company, venture, entrepreneur
- Personal: kids, children, family, dependents
- Decision: risk, opportunity, choice, quit, stay, join

Entity coverage = (entities found in output) / (entities found in input). Coverage below 20% in substantive outputs (>100 words) triggers topical divergence corruption.

**Code Reference:** `server/lib/runtime/corruption-detector.ts` — `extractCoreEntities()`, `checkTopicalRelevance()`

#### 5.3 Corruption Retry Context with Hard Fail Warnings

When corruption is detected, the system generates an explicit retry context that:
1. Declares the previous output as "INVALID AND UNUSABLE"
2. Instructs the model to not reference, preserve, or improve any content from the previous attempt
3. Specifies the failure type (domain, task, semantic, controller, state)
4. Lists forbidden domains (if domain shift was detected)
5. Includes each specific corruption reason
6. Provides the user's original input (truncated to 300 characters)
7. States the requirement to regenerate from task constraints only

This context is prepended to the retry prompt, ensuring the model understands the severity and nature of the corruption.

**Code Reference:** `server/lib/runtime/corruption-detector.ts` — `buildCorruptionRetryContext()`

#### 5.4 Merge Protection

The system implements strict merge protection — corrupted phase outputs are blocked from merging into the global decision state. The `validateNoCorruptedMerge()` function checks whether any corrupted phase IDs appear in the list of merged phases and reports violations. This prevents corrupted data from poisoning downstream synthesis and decision-making.

**Code Reference:** `server/lib/runtime/corruption-detector.ts` — `validateNoCorruptedMerge()`

#### 5.5 Hardlock Mechanism for Unrecoverable Corruption

When corruption persists after the maximum number of recovery attempts (default: 2), the system marks the corruption as unrecoverable. The `RunIntegrity` record tracks:
- Whether corruption was detected
- Which phases are corrupted
- Specific corruption reasons with categories
- Whether recovery was attempted
- Whether recovery succeeded
- Whether corruption is unrecoverable
- Terminal failure reason

Unrecoverable corruption triggers session hardlock, preventing any further execution. The `validateTerminalTruth()` function ensures consistency — a session cannot be marked "completed" if unrecoverable corruption exists, and a completed session must have a valid public decision output.

**Code Reference:** `server/lib/runtime/corruption-detector.ts` — `RunIntegrity` interface, `createRunIntegrity()`, `validateCorruptionRecoveryState()`, `validateTerminalTruth()`

#### 5.6 Five-Step Recovery Ladder with Tier-Dependent Retry Budgets

The recovery system implements a tiered retry mechanism integrated with the Execution Governor's synthesis budgets:

| Governor Tier | Synthesis Policy | Max Attempts | Recovery Approach |
|---------------|-----------------|--------------|-------------------|
| LOW | single_shot | 1 | No retry; corruption triggers immediate uncertainty fallback |
| MEDIUM | bounded_retry | 3 | Up to 2 corruption retries with explicit retry context |
| HIGH | full_ladder | 5 | Full 5-step recovery ladder with escalating intervention |

The recovery ladder escalates through increasingly aggressive interventions:
1. Standard retry with corruption context
2. Retry with enhanced forbidden domain warnings
3. Retry with full input re-anchoring
4. Retry with stripped model parameters
5. Hard fail with terminal corruption status

Each retry attempt generates a new corruption retry context based on the specific failure mode, ensuring the model receives progressively stronger guidance about what went wrong.

**Code Reference:** `server/lib/runtime/corruption-detector.ts` — `MAX_CORRUPTION_RECOVERY_ATTEMPTS`; `server/lib/runtime/execution-governor.ts` — `TIER_SYNTHESIS_BUDGETS`; `server/lib/runtime/phase-controller.ts` — synthesis recovery ladder implementation

### Claims Outline

1. A method for detecting corruption in AI pipeline phase outputs, comprising checking each phase output against multiple corruption categories including domain shift, task drift, and semantic divergence, wherein domain shift detection measures domain-specific signal density while distinguishing affirmative from negation contexts.

2. The method of claim 1, wherein semantic divergence detection extracts core entities from user input and measures entity coverage in the phase output, flagging outputs with less than a threshold coverage ratio as topically divergent.

3. The method of claim 1, further comprising generating a corruption retry context that declares the previous output invalid, specifies the failure type and forbidden domains, includes each specific corruption reason, and instructs the model to regenerate from task constraints only.

4. A method for preventing corruption propagation in AI decision pipelines, comprising maintaining a list of corrupted phase identifiers and blocking any corrupted phase from merging into a global decision state.

5. The method of claim 1, further comprising implementing a hardlock mechanism that marks corruption as unrecoverable after exhausting a maximum number of recovery attempts and prevents further session execution.

6. A method for tiered corruption recovery in AI pipelines, comprising allocating tier-dependent retry budgets based on input complexity classification and escalating through progressively aggressive recovery interventions from standard retry to hard fail.

### Prior Art Differentiation (Invention 5)

- **Output format validation (e.g., JSON schema validators, Pydantic):** Existing validators check structural conformance. RESONANCE detects *semantic corruption* — when an AI produces syntactically valid output about the wrong domain, wrong task type, or with insufficient topical coverage of the user's actual input.
- **Retry mechanisms in API clients (e.g., exponential backoff, circuit breakers):** Standard retry patterns handle transient failures (timeouts, rate limits). RESONANCE's corruption retry context tells the model *what went wrong semantically* — which domain was incorrectly used, which entities were missing, and what the output should have addressed instead.
- **Merge protection / state isolation:** No known AI pipeline system maintains a list of corrupted phases and enforces a hard block preventing corrupted outputs from merging into global decision state. This is analogous to database transaction isolation but applied to AI reasoning state.
- **Hardlock mechanism:** No known system implements an unrecoverable corruption hardlock that permanently prevents further session execution when corruption persists after exhausting recovery attempts, combined with terminal truth validation ensuring completed sessions cannot have unrecoverable corruption.

---

## Prior Art Differentiation

The RESONANCE Runtime Engine differs fundamentally from existing approaches in the following ways:

### vs. Existing AI Monitoring Tools (e.g., Weights & Biases, MLflow, Arize AI)

Existing AI monitoring tools focus on **observability** — logging metrics, tracking model performance, and alerting on drift. RESONANCE goes beyond monitoring to implement **active governance**:

- **Cryptographic integrity** (Invention 1) creates tamper-evident, legally verifiable proof chains — not just logs but cryptographic records with HMAC non-repudiation. No existing monitoring tool generates verifiable proof chains with recursive phase hashing and reasoning fingerprints.
- **Emergent function detection** (Invention 4) doesn't just detect anomalies — it classifies, tracks lifecycle, computes user dependency, and automatically contains high-risk behaviors. Existing drift detection tools detect statistical distribution shifts but not emergent behavioral patterns with lifecycle management.

### vs. Prompt Engineering Frameworks (e.g., LangChain, LlamaIndex, DSPy)

Prompt engineering frameworks provide **composition** tools — chaining prompts, managing context windows, and connecting to data sources. RESONANCE provides **governance** tools:

- **Adaptive execution budgeting** (Invention 2) doesn't exist in any prompt engineering framework. LangChain chains execute all steps regardless of input complexity. RESONANCE dynamically allocates resources based on a 5-factor complexity analysis with runtime escalation.
- **WHY logic enforcement** (Invention 3) enforces constraints on AI *reasoning quality* — single-driver purity, contradiction detection, hedging removal. No prompt framework validates the logical structure of reasoning itself.
- **Corruption detection** (Invention 5) operates at the semantic level, detecting domain shifts and task drift that are invisible to token-level or format-level validation. No existing framework detects that an AI produced a music analysis when asked a career decision question.

### vs. LLM Wrappers and Guardrails (e.g., Guardrails AI, NeMo Guardrails, Rebuff)

LLM guardrails focus on **input/output filtering** — blocking toxic content, preventing prompt injection, enforcing output format. RESONANCE governs the **entire execution pipeline**:

- Guardrails validate individual inputs or outputs. RESONANCE validates the **chain of reasoning** across multiple phases, ensuring logical consistency across the entire execution.
- Guardrails don't generate cryptographic proofs, don't perform runtime tier escalation, don't detect emergent behavioral patterns, and don't enforce WHY logic purity.
- The Decision Certificate system (part of Invention 1) provides a **verifiable artifact** of the complete decision process — nothing comparable exists in the guardrails space.

### vs. AI Agent Frameworks (e.g., AutoGPT, CrewAI, AutoGen)

Agent frameworks focus on **autonomous task execution** — planning, tool use, and multi-agent coordination. RESONANCE focuses on **decision quality governance**:

- Agent frameworks optimize for task completion. RESONANCE optimizes for decision correctness, providing formal mechanisms to verify that the AI's reasoning is logically sound, not hedging, and cites a single governing constraint.
- No agent framework implements emergent function detection, corruption recovery with merge protection, or sufficiency-based early termination.

### Key Novel Combinations Not Found in Prior Art

1. **Recursive phase hashing + HMAC signing + reasoning fingerprinting** as an integrated integrity system
2. **Multi-factor complexity scoring + runtime sufficiency escalation + decision-route authority** as an integrated governance system
3. **WHY logic enforcement + anti-leakage sanitization + trust gate** as an integrated output quality system
4. **Behavioral signature generation + lifecycle management + automatic containment** as an integrated emergence monitoring system
5. **Multi-category corruption detection + merge protection + hardlock** as an integrated corruption management system

---

## Patent Filing Checklist

### 1. Patent Type Decision

| Factor | Provisional Patent | Utility Patent |
|--------|-------------------|----------------|
| **Protection** | 12-month priority date; not examined | Full patent protection; examined by USPTO |
| **Cost** | $2,000–$5,000 per invention | $10,000–$15,000+ per invention |
| **Timeline** | Filed in days/weeks | 18–36 months to issuance |
| **Recommended For** | Immediate protection before disclosure | Long-term IP asset creation |

**Recommendation:** File provisional patents for all 5 inventions immediately to establish priority dates. This provides 12 months to file utility patents while allowing public disclosure, investor discussions, and acquisition conversations.

**Estimated Cost for Provisional Filing:** $10,000–$25,000 total (5 inventions)
**Estimated Cost for Utility Filing:** $50,000–$75,000+ total (5 inventions)

### 2. Timeline Expectations

| Milestone | Timeline |
|-----------|----------|
| Provisional patent filing | 2–4 weeks from attorney engagement |
| Utility patent filing (from provisional) | Within 12 months of provisional filing |
| First USPTO office action | 12–18 months after utility filing |
| Patent issuance (estimated) | 24–36 months after utility filing |
| International filing (PCT) deadline | 12 months from earliest priority date |

### 3. Recommended Next Steps

- [ ] **Engage a patent attorney** specializing in software/AI patents. Look for attorneys with experience in:
  - Software method patents (Alice/Mayo eligibility analysis)
  - AI/ML system patents
  - Cryptographic method patents
  - USPTO Class 706 (Data Processing: Artificial Intelligence) and Class 726 (Information Security)

- [ ] **Conduct a prior art search** — The attorney should perform a formal prior art search against USPTO, WIPO, EPO, and relevant academic literature. Focus areas:
  - Cryptographic proof chains for AI execution (Invention 1)
  - Adaptive resource allocation for AI pipelines (Invention 2)
  - AI output quality enforcement systems (Invention 3)
  - Emergent behavior detection in AI systems (Invention 4)
  - AI output corruption detection and recovery (Invention 5)

- [ ] **Alice/Mayo eligibility analysis** — Software patents face Section 101 eligibility challenges. The attorney should perform an Alice analysis for each invention. Inventions 1, 4, and 5 have strong technical character (cryptographic operations, behavioral signature computation, corruption detection algorithms). Inventions 2 and 3 should be framed around the technical improvements they provide to AI system resource efficiency and output reliability.

- [ ] **File provisional patents** for all 5 inventions before any public disclosure, open-source release, or acquisition discussion.

- [ ] **Consider continuation-in-part (CIP)** applications as the system evolves.

### 4. Documentation the Attorney Will Need

For each invention, provide:

- [ ] This patent preparation document
- [ ] Full source code for referenced files
- [ ] System architecture diagrams showing how the 5 inventions interact
- [ ] Example execution traces showing each invention in action
- [ ] Any prior publications, blog posts, or public disclosures about the system
- [ ] Inventor identification (full legal names, citizenship, and employer for each inventor)
- [ ] Assignment agreements (if invention ownership belongs to a company)
- [ ] Date of first conception for each invention
- [ ] Date of first reduction to practice (when the code was first working)
- [ ] Any third-party code or libraries incorporated (open-source license review)
- [ ] List of any public demonstrations, beta users, or sales (for prior art / on-sale bar analysis)

### 5. Critical Timing Considerations

- **Pre-AIA (America Invents Act):** The US uses a first-to-file system. File as soon as possible.
- **Grace Period:** The US allows a 12-month grace period for inventor's own disclosures, but this grace period does NOT exist in most other countries. If international protection is desired, file before any public disclosure.
- **On-Sale Bar:** If the system has been commercially offered or sold more than 12 months before filing, patent rights may be lost.
- **Open Source Risk:** If any part of the system is published as open source, this constitutes public disclosure and starts the 12-month US grace period clock.

---

*This document was prepared as a foundation for patent attorney review. It does not constitute legal advice. All claims outlines are preliminary and should be refined by a qualified patent attorney based on prior art search results and patentability analysis.*
