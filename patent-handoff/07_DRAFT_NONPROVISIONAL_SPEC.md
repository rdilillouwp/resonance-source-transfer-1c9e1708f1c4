> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Draft Non-Provisional Patent Specification — RESONANCE Runtime Engine

---

## TITLE

SYSTEMS AND METHODS FOR AI OUTPUT GOVERNANCE THROUGH MULTI-PHASE EXECUTION, DETERMINISTIC CONSTRAINT SELECTION, CRYPTOGRAPHIC CERTIFICATION, AND PUBLICATION STATE ENFORCEMENT

---

## CROSS-REFERENCE TO RELATED APPLICATIONS

*[ATTORNEY FLAG: Insert cross-reference to provisional application(s) once filed. If a provisional has been filed, confirm priority date and serial number.]*

---

## TECHNICAL FIELD

The present disclosure relates to systems and methods for governing and certifying the outputs of artificial intelligence language model execution, including multi-phase execution orchestration, deterministic constraint selection, cryptographic execution proof chains, hardlock orchestration with credit restoration, four-layer cognitive contract enforcement, cross-phase contradiction detection, artifact class delivery gating, and publication state translation.

---

## BACKGROUND

### The AI Governance Problem

The deployment of large language models (LLMs) in high-stakes decision contexts (financial, legal, medical, psychological, strategic planning) creates a requirement for governance infrastructure that does not exist in the current market. The problem is not model quality — it is the complete absence of a structured enforcement layer between the model and the user.

Specifically, the following technical gaps exist:

**Gap 1 — Unstructured routing.** Existing LLM orchestration frameworks (LangChain, LlamaIndex, Semantic Kernel, OpenAI Assistants) support sequential chaining of LLM calls but do not implement a routing authority that classifies input complexity, assigns phase sequences adaptively, or enforces minimum processing depth for sensitive domains. The result is that all inputs receive structurally identical treatment regardless of their complexity, risk profile, or decision-type classification.

**Gap 2 — No constraint selection infrastructure.** When LLMs process decision-type queries, they have no structured mechanism for identifying the single most consequential constraint among competing candidates, ranking candidates by a formal priority hierarchy, or producing an auditable elimination trail that can be reviewed post-hoc. Outputs are free-text assertions without evidence of systematic constraint evaluation.

**Gap 3 — No verifiable execution proof.** There is no standard mechanism for a user, regulator, or auditor to verify that a claimed AI output was produced by a specific execution path. AI platforms can make arbitrary claims about their processing depth without any cryptographic evidence.

**Gap 4 — No formal terminal lockout.** Existing AI systems have no mechanism for formally declaring an execution session permanently undeliverable for governance reasons, restoring consumed usage credits, and recording an immutable, breach-typed audit event. Failure modes are undifferentiated HTTP errors.

**Gap 5 — No artifact class typing.** Candidate AI outputs are not typed by artifact class. Internal enforcement diagnostics, error states, and processing artifacts can appear in user-facing output because there is no pre-delivery classification gate.

**Gap 6 — No publication state translation chokepoint.** There is no standard architecture for translating an AI system's internal execution state into a curated set of user-facing publication states through a single, governed chokepoint that prevents internal terminology from reaching users.

### Prior Art Inadequacy

Existing approaches address subsets of these gaps in isolation:
- Retrieval-augmented generation addresses knowledge grounding but not constraint selection or certification
- Fine-tuning addresses model behavior but not post-model governance
- Constitutional AI addresses model output alignment but not multi-phase orchestration or proof chains
- Existing orchestration frameworks address call sequencing but not the governance, certification, or publication-state concerns described above

No prior art is known that combines adaptive multi-phase routing, pairwise constraint selection with ranked criteria, hardlock orchestration with credit restoration, four-layer cognitive contract enforcement, cross-phase contradiction detection, artifact class delivery gating, and cryptographic proof chain generation in an integrated AI output governance system.

---

## SUMMARY

In one embodiment, a computer-implemented system comprises: a routing authority module, a phase orchestration module, a state accumulation module, a constraint selection module, a cognitive contract enforcement module, a contradiction detection module, an artifact delivery gate module, a publication state translator module, and a cryptographic certification module. Each of these modules participates in a structured pipeline ensuring that LLM-generated content meets defined governance requirements before delivery to end users.

In another embodiment, a method comprises the steps of receiving user input, classifying the input by complexity tier and content characteristics, generating an adaptive phase sequence, executing AI model calls in the sequence, accumulating phase outputs into a shared decision state, selecting a dominant constraint via a pairwise elimination tournament, evaluating cognitive completeness against a multi-layer contract, detecting cross-phase contradictions, classifying candidate outputs by artifact class, translating internal execution state to a user-facing publication state, and generating a cryptographic proof chain attesting to the execution.

---

## DETAILED DESCRIPTION

### Section 1: System Architecture and Functional Zones

The invention comprises five functional zones arranged in a pipeline: (1) Input Classification and Routing; (2) Phase Execution Loop; (3) State Accumulation and Enforcement; (4) Post-Analysis Governance; and (5) Certification and Publication.

Each zone is implemented as a distinct software module with defined input/output contracts. Zones are composed through explicit function calls with typed parameters; no zone may reach into another zone's internal state. The zones share a common session record (persisted in a relational database) and a shared `DecisionState` object maintained in server process memory and periodically persisted.

The system operates as a post-model enforcement layer. It makes no modifications to the AI models themselves; instead, it structures the calls to those models, enforces constraints on their outputs, accumulates structured state across calls, and gates delivery based on formal governance criteria.

### Section 2: Routing Authority and Adaptive Phase Selection

**2.1 Input Classification**

The Execution Governor performs a weighted multi-dimensional classification of user input. Five dimensions are scored: input length, constraint count, entity count, ambiguity score, and domain flag. The weighted sum maps to one of three `GovernorTier` values: LOW, MEDIUM, or HIGH. Each tier corresponds to a different cognitive intensity profile and a different phase route depth.

**2.2 Protected Category Enforcement**

A set of protected category signals are defined as regular expressions matching content patterns in the domains of identity conflict, trauma, symbolic interpretation, emotional contradiction, belief contradiction, legal analysis, medical analysis, financial analysis, psychology, introspection, and multi-voice contradiction. Inputs matching any protected category signal receive a minimum complexity floor that prevents routing to the express tier.

**2.3 Phase Route Selection**

Based on the assigned complexity tier, the Governor selects an ordered phase sequence from a route mapping table. Express tier: 2 phases. Low-depth tier: 2 phases. Standard tier: 7–12 phases. Deep tier: up to 24 phases. The route includes a universal phase set (required for all routes in a given tier) plus content-signal-dependent phases selected based on the specific input characteristics.

**2.4 Phase Classification**

Each phase in the route is classified as either `REQUIRED_ENFORCEMENT_PHASE` or `OPTIONAL_ENHANCEMENT_PHASE`. Required phases that fail or are skipped produce a degraded certification outcome. Optional phases that fail or are skipped do not affect the certification outcome.

**2.5 Skip Governance**

Phase skip decisions are made exclusively by the Governor via `governorShouldSkipPhase()`. The Phase Controller consumes these decisions but does not make them. This separation ensures that no execution path can bypass a required phase without the Governor's explicit authorization.

### Section 3: Phase Execution and State Accumulation

**3.1 Phase Execution Context**

Before each phase executes, a `PhaseExecutionContext` is constructed containing: the current user input, all prior phase outputs in inter-phase-packer compressed format, the current `DecisionState`, the session route profile, domain-specific prompt framing, memory context (for paid-tier users), and governance-relevant metadata.

**3.2 Inter-Phase Handoff Compression**

Prior phase outputs are compressed for context window efficiency using a token-budget-aware packing system (`inter-phase-packer.ts`). The packer respects a maximum token budget and prioritizes recent phase outputs over older ones while preserving key structured fields from all phases.

**3.3 Decision State Accumulation**

Each phase produces a structured output that is parsed to extract a `StateDelta` — a partial update to the `DecisionState`. The delta is merged into the shared state via `mergeStateDelta()` with authority-tier enforcement. Fields owned by Tier 1 phases cannot be overwritten by Tier 2 or Tier 3 phase output. Override events are logged to the `overrideAuditTrail` in the `DecisionState`.

**3.4 Parallel Phase Group Dispatch**

Certain phases are configured to run in parallel within a phase group. A per-session mutex (`_withDecisionStateLock`) serializes writes to the `DecisionState` from parallel phase completions, preventing race conditions in the delta merge. The mutex is implemented as a promise chain that preserves FIFO ordering of concurrent writes.

**3.5 Spine Integrity Enforcement**

After key phases, the system extracts a structural "spine" of core entities from the phase output and validates that subsequent phase outputs remain grounded in those entities. Spine integrity failures produce either a soft demote (certification downgrade) or a hard enforcement event (hardlock) depending on severity.

### Section 4: Constraint Selection Engine

The constraint selection process is initiated after phases that produce constraint-relevant output. The process proceeds through eight steps as described in the Provisional Specification (Section 3.3), culminating in a locked `dominantConstraint` field in the `DecisionState` and a complete `ConstraintSelectionTrace` recording every elimination round.

The dominant constraint, once locked, cannot be overwritten by subsequent phases. Any attempt by a higher-tier phase to override the dominant constraint is recorded in the `overrideAuditTrail` with the phase ID, previous value, and override reason. The constraint selection trace is included in the cryptographic certificate, making the selection process auditable by any party with access to the certificate.

### Section 5: Four-Layer Cognitive Contract

The cognitive contract enforces four processing layers as prerequisites for AI output certification. The layers are:

- **Layer 1: Grounding and Reality Alignment** — Verifies that the AI output is grounded in the user's stated facts and documented evidence, not in fabricated or hallucinated premises. Implemented via the Evidence Grounding Gate.
- **Layer 2: Knowledge Confidence Model** — Quantifies the system's confidence in its claims, identifying the specific sources of uncertainty. Implemented via the Knowledge Confidence module.
- **Layer 3: Consequence and Forward Simulation** — Models the projected consequences of the decision or analysis being produced, including downstream effects on named entities. Implemented via the Consequence Simulation module.
- **Layer 4: Adversarial Hard Mode** — Generates and evaluates the strongest possible attack against the system's own conclusions. A `landed` attack forces the output to `advisory` status. Implemented via the Adversarial Challenge module.

At terminal certification, the presence or absence of each layer is evaluated against route-family-specific requirements. The result is a `certificationEligible` boolean and a list of `missingForCertification` layers. Missing required layers produce `degraded` rather than `certified` status, with the specific fallen-back layers recorded in the certificate's metadata.

### Section 6: Post-Analysis Governance

**6.1 Cross-Phase Contradiction Detection**

After all protocol phases complete, the Cross-Phase Contradiction Referee evaluates six named rules against a frozen evaluation context. Rules fire independently based on the evaluation context, not on each other's results. The disposition lifecycle (detected → repaired → escalated → blocked → superseded → ignored_by_exception) governs how each fired rule is handled and recorded.

The key innovation of the repair-and-escalate mechanism is that it performs targeted single-phase re-execution rather than requiring the full session to be rerun. This allows the system to attempt correction of repairable violations at low cost while still escalating to blocking when correction fails.

**6.2 ADES Containment and Artifact Class Delivery Gate**

Every candidate output is tagged with an `ArtifactClass` before entering the delivery gate. The delivery gate applies two checks in sequence: (1) class membership — only `user_final_answer` and `withhold_message` classes may proceed; and (2) diagnostic leak scan — any pattern from `ADES_DIAGNOSTIC_LEAK_PATTERNS` causes immediate rejection.

The route-family-aware delivery gate variant additionally admits the `user_partial_answer` class for route families with permissive fallback policies. This allows partial answers in cases where a complete answer is unavailable, rather than forcing a full withhold.

**6.3 Delivery Gate State Machine**

The delivery gate implements a formal state machine: `processing → synthesizing → validating_for_delivery → delivered → post_processing → complete | complete_with_warnings | failed_structural`. Blocking checks occur in the `validating_for_delivery` state. Post-delivery actions (certificate generation, quality gate, emergence detection) occur asynchronously in `post_processing`.

### Section 7: Certification and Publication

**7.1 Terminal Authority**

The Terminal Authority is invoked after the delivery gate passes. It evaluates all session fields and produces a `TerminalVerdict`. The verdict governs the translation of internal execution state to the three user-facing publication states: `certified`, `advisory`, and `withheld`. This translation is performed exactly once per session by the Terminal Authority; no other module may perform or modify this translation.

**7.2 Canonical Tuple Preservation**

The Canonical Tuple Preservation module (`canonical-tuple-preservation.ts`) ensures that any rescue or recovery path that re-invokes the session finalization function cannot overwrite a previously decided publication state. The `derivePreservedCanonicalTuple()` function applies three priority rules: (1) if `publicationState` is set, derive the tuple from it; (2) if prior `finalStatus`/`outputStatus` are set, preserve them; (3) otherwise, default to `certified`/`delivered`. This prevents the common error of a rescue path upgrading a degraded session to certified.

**7.3 Cryptographic Certification**

The Certificate Generator produces a five-step SHA-256 hash chain as described in the Provisional Specification. The hash is computed from the session's inputs, constraint selection, validated fields, output body, validation results, and timestamps. The resulting `certificateHash` is stored in the `decision_certificates` table and surfaced to users as a verifiable proof of execution.

The certificate is exportable as a self-contained HTML document containing all verification data, the full constraint selection trail, the validation results table, the reasoning narration, and the integrity verification result. The HTML certificate is designed to be independently verifiable — anyone with the certificate file and the original input can recompute the hash and verify integrity.

**7.4 BYOK Baseline and Comparison**

The system simultaneously maintains a "standard AI baseline" alongside the governed protocol output. The baseline is produced by the BYOK Sidecar using a raw, unstructured AI call with the user's own API key. The two outputs — baseline and governed — are presented side-by-side to the user, illustrating the difference between unstructured AI output and governed, certified output.

The `BaselineConfig` records all parameters needed for exact replay: provider, model, promptHash, systemPromptHash, temperature, and maxTokens. This config is included in the certificate, enabling auditors to verify that the stated baseline call is reproducible.

### Section 8: Alternative Embodiments

**8.1 Distributed Runtime**

The phase execution pipeline can be distributed across multiple server processes. In this embodiment, the `DecisionState` is persisted to a shared database after each phase rather than maintained in memory. Phase group parallelism is implemented via distributed task queues rather than in-process async dispatch. The authority-tier enforcement and conflict detection mechanisms remain identical.

**8.2 Single-Phase Express Mode**

For low-complexity inputs assigned to the express tier, the system executes a 2-phase route: an initial analysis phase and a synthesis phase. The Four-Layer Contract is applied at the advisory level only (all layers advisory). The Certificate Generator produces a certificate with `certificationEligible: false` for express-tier sessions to indicate reduced processing depth.

**8.3 Multi-Provider Routing**

The system supports routing different phases to different AI model providers. The provider selection is determined by the phase type, the governance tier, and the route profile. Provider failover is handled by the concurrency throttle module, which maintains health status for each configured provider.

**8.4 API-Mode Deployment**

The system can be deployed in API mode where the session governance pipeline is exposed as a REST API. In this embodiment, the BYOK keys are passed in request headers rather than stored in browser sessionStorage. The certificate is returned as a JSON object in the API response rather than as a downloadable HTML file.

---

## CLAIMS

*[See `09_ROUGH_CLAIM_CONCEPTS_FOR_ATTORNEY.md` for draft claim concepts. All claims are draft for attorney review only and are not final or valid as filed.]*

---

## ABSTRACT

Systems and methods for governing artificial intelligence language model output through a multi-phase execution pipeline. The system comprises a routing authority that classifies inputs and assigns adaptive phase sequences, a phase orchestration module that executes AI model calls in sequence, a state accumulation module that builds shared runtime state with authority-tier field ownership, a constraint selection engine that determines a dominant constraint via pairwise elimination tournament with ranked criteria, a cognitive contract enforcement module applying grounding, confidence, consequence simulation, and adversarial challenge layers, a post-analysis contradiction referee evaluating named rules with repair-and-escalate semantics, an artifact class delivery gate preventing non-deliverable outputs from reaching users, a publication state translator enforcing a single internal-to-public mapping, and a cryptographic certificate generator producing verifiable hash chain proof of execution. The system additionally provides hardlock orchestration with credit restoration, BYOK baseline isolation, and adaptive memory with decay scoring.
