> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Draft Provisional Patent Specification — RESONANCE Runtime Engine

---

## TITLE

SYSTEMS AND METHODS FOR MULTI-PHASE ARTIFICIAL INTELLIGENCE OUTPUT GOVERNANCE, DETERMINISTIC CONSTRAINT SELECTION, CRYPTOGRAPHIC EXECUTION CERTIFICATION, AND STRUCTURED PUBLICATION STATE ENFORCEMENT

---

## FIELD OF THE INVENTION

The present invention relates to computer-implemented systems for governing the outputs of artificial intelligence language models, and more particularly to multi-phase execution pipelines with adaptive routing, deterministic constraint selection, hardlock orchestration, canonical proof chains, four-layer cognitive enforcement contracts, cross-phase contradiction detection, artifact class delivery gating, and cryptographic certification of AI-generated content.

---

## BACKGROUND

Artificial intelligence language models (LLMs) are increasingly used to generate content, recommendations, analyses, and decisions in high-stakes contexts including financial planning, career guidance, legal research, psychological analysis, and medical information. However, the infrastructure surrounding LLM usage has not kept pace with the governance requirements of these high-stakes applications.

Existing LLM usage patterns suffer from several technical deficiencies. First, there is no standard mechanism for routing an LLM query through a structured, multi-phase processing pipeline based on the semantic and structural characteristics of the input, with formal enforcement of required vs. optional processing steps. Second, there is no infrastructure for deterministic selection of a single dominant constraint from a set of competing candidates when an LLM is processing a decision-type input, nor any audit trail of the selection process. Third, there is no mechanism for generating a cryptographic proof of LLM execution that allows third parties to verify the execution path. Fourth, there is no formal terminal lockout mechanism for LLM sessions that includes credit restoration and immutable audit logging. Fifth, there is no delivery gating system that classifies every candidate output by artifact type and prevents non-deliverable artifact classes from reaching end users.

Existing LLM orchestration frameworks, such as LangChain and LlamaIndex, address sequential calling of LLM APIs but do not implement the governance, certification, constraint selection, or proof chain capabilities described herein.

---

## SUMMARY OF THE INVENTION

The present invention provides systems and methods for governing LLM output through a multi-phase execution pipeline with a single routing authority, deterministic constraint selection, cryptographic proof chains, hardlock orchestration with credit restoration, four-layer cognitive enforcement contracts, cross-phase contradiction detection, artifact class delivery gating, and publication state enforcement.

In a first aspect, the invention provides a computer-implemented system for multi-phase AI execution governance, comprising: an Execution Governor configured to classify user input and assign a complexity tier and ordered phase sequence; a Phase Controller configured to orchestrate sequential execution of AI inference calls according to the assigned phase sequence; a Decision State accumulator configured to build a shared runtime state object incrementally across executed phases; a Constraint Selection Engine configured to extract, normalize, and select a dominant constraint via a pairwise elimination tournament; a Four-Layer Contract enforcer configured to evaluate cognitive completeness at phase entry and at terminal certification; a Cross-Phase Contradiction Referee configured to evaluate six named contradiction rules against completed phase outputs; an ADES Containment module configured to classify candidate outputs by artifact class and screen for diagnostic state leakage; a Terminal Authority configured to translate internal execution state to a user-facing publication state; and a Certificate Generator configured to produce a cryptographic hash chain attesting to the session's execution.

In a second aspect, the invention provides a method for governing AI output comprising: receiving user input; classifying the input using weighted dimensional scoring to produce a complexity tier; generating an ordered phase sequence based on the complexity tier; executing each phase in the sequence via AI model calls; accumulating phase outputs into a progressive decision state; selecting a dominant constraint via a ranked pairwise elimination tournament; evaluating cognitive completeness against a four-layer contract; detecting cross-phase contradictions via named rules; classifying candidate outputs by artifact class and screening for diagnostic leakage; translating the internal execution verdict to a user-facing publication state; and generating a cryptographic proof chain attesting to the execution.

In a third aspect, the invention provides a non-transitory computer-readable medium storing instructions that, when executed by a processor, perform the method of the second aspect.

---

## BRIEF DESCRIPTION OF DRAWINGS

FIG. 1 is a block diagram of the overall RESONANCE runtime architecture showing the five functional zones and their interconnections.

FIG. 2 is a flowchart of the session lifecycle from user input through certification and delivery.

FIG. 3 is a flowchart of the Execution Governor's input classification and route assignment process.

FIG. 4 is a block diagram of the Constraint Selection Engine's pairwise elimination tournament.

FIG. 5 is a flowchart of the Hardlock Manager's terminal lockout and credit restoration process.

FIG. 6 is a block diagram of the Four-Layer Cognitive Enforcement Contract at phase entry and terminal certification.

FIG. 7 is a flowchart of the Cross-Phase Contradiction Referee's rule evaluation and disposition lifecycle.

FIG. 8 is a block diagram of the ADES Containment and Artifact Class Delivery Gate.

FIG. 9 is a block diagram of the Terminal Authority's internal-to-public state translation chokepoint.

FIG. 10 is a diagram of the Certificate Generator's five-step SHA-256 hash chain.

FIG. 11 is a diagram of the BYOK Baseline Sidecar isolation architecture.

FIG. 12 is a state diagram of the session state machine showing canonical terminal combinations.

---

## DETAILED DESCRIPTION OF PREFERRED EMBODIMENTS

### Embodiment 1: Multi-Phase Execution Engine with Adaptive Content-Aware Routing

The Execution Governor (implemented in `server/lib/runtime/execution-governor.ts`) is the sole routing authority for the system. It receives user input and produces a `ComplexityTier` value from the set {express, low-depth, standard, deep} and a `RouteProfile` from the set {full, creative, analysis, psych, express}.

The Governor computes a weighted score over five input dimensions: input length (weight 0.15), constraint count (weight 0.20), entity count (weight 0.15), ambiguity score (weight 0.25), and domain flag (weight 0.25). The resulting score maps to a `GovernorTier` from {LOW, MEDIUM, HIGH}. The weights are configurable via environment variables (`GOVERNOR_W1_INPUT_LENGTH` through `GOVERNOR_W5_DOMAIN_FLAG`).

For inputs matching protected category patterns (including trauma, identity conflict, legal analysis, medical analysis, financial analysis, psychological content, and introspective content), the system applies a minimum complexity floor that prevents routing to the express tier. Inputs matching explicit deep signals receive an immediate deep tier assignment regardless of weighted score.

Phases in the execution route are classified as `REQUIRED_ENFORCEMENT_PHASE` or `OPTIONAL_ENHANCEMENT_PHASE`. When a required phase is skipped or fails, the certification outcome is downgraded to `degraded` rather than producing an error or silently reducing output quality.

### Embodiment 2: Progressive Decision State with Authority-Tier Field Ownership

The `DecisionState` object (`server/lib/runtime/decision-state.ts`) is built incrementally across executed phases. Each phase contributes a state delta via `extractStateDeltaFromPhaseOutput()` and `mergeStateDelta()`. Field write authority is governed by tier:

- Tier 1 (phases 1-16): can write governing fields (`finalDecision`, `primaryRisk`, `dominantConstraint`, `stability.reversalThreshold`, `execution.commitmentVerdict`, `monitoring.requiredAction`)
- Tier 2 (phases 17-20): can write advisory enrichment fields
- Tier 3 (closing phases 21-24): can write delivery metadata fields

Higher-tier phases cannot overwrite governing fields set by Tier 1 phases. Override events are recorded in `overrideAuditTrail` with the previous value, new value, source phase, and triggering condition.

The `DecisionState` includes six primary sub-objects: `stability` (confidence score, stability verdict, reversal threshold), `pressure` (resilience score, critical failure mode, breakpoint), `execution` (critical actions, commitment verdict, next actions), `monitoring` (decision status, live signals, alert conditions), `authority` (decision locked, lock phase, override history), and `metadata` (route profile, phases executed, repairs applied).

### Embodiment 3: Dominant Constraint Selection via Pairwise Elimination Tournament

The Constraint Selection Engine (`server/lib/runtime/constraint-selection-engine.ts`) implements a multi-step process for identifying the single dominant constraint governing a decision-type session.

**Step 1: Extraction.** An LLM call extracts candidate constraints from the user input and prior phase outputs. The extraction is bounded to a maximum of 7 candidates (`MAX_EXTRACTION_CANDIDATES = 7`).

**Step 2: Non-constraint filtering.** Candidates matching `NON_CONSTRAINT_KEYWORDS` patterns (preferences, aspirations, emotional states, meta-commentary) are discarded.

**Step 3: Proxy expansion.** Common proxy labels (e.g., "financial stress", "career", "family") are expanded to explicit consequence chains using `PROXY_EXPANSION_MAP`. This prevents vague labels from competing against specific constraints.

**Step 4: Semantic clustering.** Candidates are normalized against six semantic clusters (income_loss, child_impact, mortgage_default, dependency_burden, career_stagnation, time_window_closure). Synonymous candidates within the same cluster are merged; only the cluster representative competes in the tournament.

**Step 5: Category classification.** Each candidate is assigned a `ConstraintCategory` from {survival, dependency, time, irreversibility, structural, opportunity} with corresponding rank values {6, 5, 4, 3, 2, 1}.

**Step 6: Pairwise elimination tournament.** Candidates are compared in pairs using the `PAIRWISE_CRITERIA_ORDER`: non_recoverability → time_sensitivity → dependency_impact → systemic_cascade → financial_impact. The first criterion on which candidates differ determines the winner. Category rank serves as the tiebreaker. The tournament produces a single `dominant` constraint.

**Step 7: Protected system override.** If the tournament winner falls within `PROTECTED_SYSTEM_OVERRIDE_TARGETS` (including "career growth", "identity fulfillment", "financial optimization", "upside opportunity", "preference satisfaction", "status", "prestige", "emotional relief"), and a non-protected constraint exists, the protected target is overridden and the next-highest non-protected constraint wins.

**Step 8: Cross-validation.** The tournament is re-run up to `MAX_PSYCH_SELECTION_RUNS = 2` times to verify selection stability. The selection trace is recorded in `ConstraintSelectionTrace` including: all candidates, elimination rounds, final dominant, selection reason, collapse risk flag, stability result, and global recompute count.

### Embodiment 4: Hardlock Orchestration with Atomic Credit Restoration

When a phase validator triggers a hardlock condition (indicated by `validatorResults.hardlocked === true`), the system invokes `triggerHardlock()` which:

1. Reads the current session record from storage
2. Under V2 terminal outcome mode: builds a failure envelope via `buildFailureEnvelopeOutcome()` and calls `persistTerminalOutcome()` as the single atomic writer
3. Under V1 mode: calls `legacyWriteSessionStatusColumns()` to set status to "hardlocked"
4. Invokes `restoreTokenUsage()`:
   a. Checks for existing `token_restored` audit log to prevent double restoration
   b. Retrieves the user session and checks `hasRun` flag
   c. Calls `tryUnmarkSessionTokenUsed()` to restore the session token
   d. If successful, calls `decrementInviteCodeUseCount()` to restore the invite credit
   e. Logs either `token_restored` or `token_restore_skipped` with full context
5. Calls `logHardlock()` to create an immutable audit record with the breach type, phase ID, reason, and optional prompt context

The breach type is classified from the triggering validator rule ID:
- `no_symbolic_validator` → `SYMBOLIC_CONTAMINATION`
- `forbidden_pattern_validator` → `SECTION_0_VIOLATION`
- `legal_safety_validator` → `LEGAL_SAFETY_FAILURE`
- Default → `HARDLOCK_CONDITION_MET`

Admin override via `overrideHardlock()` requires a justification string and override-by identifier. A SHA-256 hash is computed from `${sessionId}:${justification}:${overrideBy}:${Date.now()}` and recorded with `severity: "AUDIT_CRITICAL"`.

### Embodiment 5: Four-Layer Cognitive Enforcement Contract

The Four-Layer Contract (`server/lib/runtime/four-layer-contract.ts`) enforces four cognitive processing layers as prerequisites for certification.

At phase entry, the contract evaluates Layers 1 and 2 as immediately required (for MEDIUM/HIGH governor tiers); Layers 3 and 4 are deferred with expectation `"deferred"`. For `bypass` cognitive tier sessions, all layers are advisory. The route-family profile overrides these defaults for specific input types.

At terminal certification, all four layers are required for full `certified` status. Missing layers produce specific outcomes:
- Missing Layer 1 (grounding): certification blocked
- Missing Layer 2 (knowledge confidence): certification blocked
- Missing Layer 3 (consequence simulation): certification downgraded to `degraded`
- Missing Layer 4 (adversarial challenge): certification downgraded to `degraded`

The `TerminalCertificationContractResult` records the certification eligibility result and the list of missing required layers, which is incorporated into the certificate's `validationResults._meta.fallenBackLayers` field.

### Embodiment 6: Cross-Phase Contradiction Referee

The Referee evaluates six named rules in fixed priority order after all protocol phases complete. The evaluation context (`CrossPhaseEvaluationContext`) is frozen before evaluation begins, preventing any mutation during the evaluation process.

Rule R6 (CERTIFICATE_PRECONDITION_VIOLATION) evaluates structural prerequisites for certificate eligibility. If R6 fires, it is immediately marked as `dispositive`; no further rules are evaluated.

Rules R1 (TIER_ASSERTION_MISMATCH) and R2 (CONSTRAINT_INVERSION) detect logical inconsistencies between phase-level tier assertions and the session's actual execution tier, and between the dominant constraint selected and the decision output. These are blocking violations.

Rule R5 (CONFIDENCE_FLOOR_VIOLATION) detects when the session's confidence score falls below the minimum floor for the delivery tier. Under Inevitable Decision Mode (IDM), this rule is demoted to advisory.

Rules R3 (TONAL_REGISTER_DRIFT) and R4 (PHASE_FAMILY_CONTAMINATION) are repairable violations. When either fires, the system identifies the affected phase(s) and invokes `executePhase()` in-process with stricter prompting. If the re-executed phase still triggers the rule, it is escalated to blocking.

When one blocking violation exists, it is marked `dispositive`; concurrent blocking violations are marked `superseded`. The `crossPhaseRefereeOutcome` is written to `adaptiveIntelligence` and read by the certificate generator to suppress certificate generation on withhold outcomes.

### Embodiment 7: BYOK Baseline Sidecar

The BYOK Sidecar (`server/lib/runtime/byok-sidecar.ts`) accepts a provider identifier and API key supplied by the user (stored exclusively in browser `sessionStorage`). The sidecar executes a minimal AI inference call adhering to strict control group rules:
- No system prompt (system prompt hash recorded as `sha256("")`)
- Uses provider-default model unless a replay config specifies otherwise
- Maximum tokens: 8192
- No temperature override (uses provider default)

A `BaselineConfig` record is produced at execution time containing: provider, model, promptHash (SHA-256 of user input), systemPromptHash, temperature sentinel, and maxTokens. This config is persisted in the session record's `baselineRequest` field, enabling exact replay via the "Reproduce Execution" feature.

When a `replayConfig` is supplied, the sidecar uses the recorded model and maxTokens from that config rather than current defaults, ensuring that future default drift cannot silently change what "reproduce baseline" means.

### Embodiment 8: Canonical Proof Chain

The Canonical Proof Chain is computed per-phase via `computeCanonicalStepHash()` in `server/lib/runtime/proof/step-hash.ts`. The phase-level hash is logical (phase-ID-aware) rather than implementation-dependent, enabling cross-version verification.

The certificate-level hash chain is five steps:
1. `sha256(sessionId || inputHash || constraintSelectionSnapshot_json)`
2. `sha256(step1 || validatedFields_json)`
3. `sha256(step2 || sha256(v2Output))`
4. `sha256(step3 || validationResults_json)`
5. `sha256(step4 || timestampChain_json)`
6. If `publicNarration` is non-empty: `sha256(step5 || publicNarration_json)` (backward-compatible extension)

The resulting `certificateHash` is stored in the `decision_certificates` table and can be recomputed by any party with access to the session inputs and outputs. `verifyCertificateIntegrity()` performs this recomputation and returns a boolean indicating whether the stored hash matches the recomputed value.

### Embodiment 9: Terminal Authority and Publication State Translation

The Terminal Authority (`server/lib/runtime/terminal-authority.ts`) is the single chokepoint between internal execution state and user-facing publication state. It evaluates the following conditions before assigning a `TerminalVerdict`:

Critical failure conditions (block `certified` verdict):
- `finalStatus !== "certified"` and `finalStatus !== "delivered"`
- `outputStatus` present and not "delivered" or "certified"
- `publicationState` present and not "certified" or "delivered"
- `integrityScore < 70`
- `terminalAssessment.certification_passed === false`

The internal-to-public translation table (from `shared/governance-contract.ts`):
- Internal `VALID_DECISION` → public `certified`
- Internal `DEGRADED_DECISION` → public `advisory`
- Internal `FAILED` → public `withheld` (with recovery path to `advisory`)
- Internal `HARDLOCK` → public `withheld`

The Terminal Authority governs all user-facing fields: `publicationState`, `finalStatus`/`outputStatus`, `synthesizedOutput` (the body the user reads), `terminalAssessment.delivery_tier`/`certification_passed`, `adaptiveIntelligence.confidenceLevel`/`confidenceJustification`. No other module may overwrite these fields after the Terminal Authority runs.

---

## CLAIMS

*[See `09_ROUGH_CLAIM_CONCEPTS_FOR_ATTORNEY.md` for draft claim concepts. All claims are draft for attorney review only and are not final or valid as filed.]*

---

## ABSTRACT

A computer-implemented system and method for governing artificial intelligence language model output through a multi-phase execution pipeline comprising an Execution Governor that classifies inputs and assigns phase routes, a Phase Controller that orchestrates sequential AI inference calls, a Decision State accumulator that builds shared runtime state across phases, a Constraint Selection Engine that determines a dominant constraint via a pairwise elimination tournament, a Four-Layer Cognitive Contract that enforces grounding, confidence, consequence simulation, and adversarial challenge as certification prerequisites, a Cross-Phase Contradiction Referee that evaluates named contradiction rules with formal disposition lifecycle, an ADES Containment module that classifies and gates candidate outputs by artifact class, a Terminal Authority that translates internal execution state to a user-facing publication state, and a Certificate Generator that produces a cryptographic hash chain enabling third-party verification of the execution path. The system enforces hardlock terminal states with credit restoration, supports an isolated BYOK baseline execution sidecar, and maintains an immutable audit log for all execution events.
