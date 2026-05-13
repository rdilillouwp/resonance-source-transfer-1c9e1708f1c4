> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Prior Art Research Questions — RESONANCE Runtime Engine

*This document identifies specific technical questions for a professional prior art search. Organized by claim block from `09_ROUGH_CLAIM_CONCEPTS_FOR_ATTORNEY.md`.*

---

## General Search Guidance

**Technology classification codes to search (tentative — attorney should confirm):**
- CPC G06F 40/56 (Natural language processing — analysis)
- CPC G06N 20/00 (Machine learning)
- CPC G06F 11/00 (Error detection, correction)
- CPC G06F 21/00 (Security arrangements)
- CPC H04L 9/32 (Cryptographic mechanisms — authentication)

**Keyword clusters for database searches:**
- "AI output governance" + "multi-phase pipeline"
- "LLM orchestration" + "certification" + "constraint selection"
- "AI session" + "hardlock" + "credit restoration"
- "language model" + "publication state" + "verification"
- "AI workflow" + "artifact classification" + "delivery gate"

**Companies to examine:** OpenAI (Assistants API), Anthropic, Google (Gemini API, Vertex AI pipelines), Microsoft (Semantic Kernel, Copilot governance), LangChain, LlamaIndex, Cohere, Hugging Face (PEFT/transformers pipeline), IBM Watson, AWS Bedrock, Salesforce Einstein AI

---

## Search Area 1: Multi-Phase AI Execution with Adaptive Routing

**Core question:** Has any prior system implemented a multi-phase AI execution pipeline where the number and identity of phases is determined by a weighted multi-dimensional input classifier, with explicit phase-level classification as "required" vs. "optional," and a degraded-certification outcome when required phases are skipped?

**Specific sub-questions:**

1.1 Does LangChain, LlamaIndex, or any equivalent framework implement a routing authority that classifies inputs by weighted dimensional scores to determine the phase sequence? (Note: LangChain supports conditional branching, but we believe it does not implement formal phase classification with degraded certification for skipped required phases.)

1.2 Does any patent or publication describe a protected-category floor that prevents certain input types from being routed to reduced-depth execution pipelines?

1.3 Does any prior art describe authority-tier field ownership in a shared AI session state, where fields written by early phases cannot be overwritten by later phases?

1.4 Has any system implemented parallel phase group execution with a per-session serialization lock governing concurrent state writes?

**Potentially relevant prior art to check:**
- OpenAI Assistants API (tool calling chains)
- Google Gemini API (multi-turn processing)
- IBM Watson Orchestrate
- US Patent 10,769,369 (IBM — AI workflow orchestration)
- Microsoft AutoGen (multi-agent conversation)
- US Patent 11,074,283 (Salesforce — AI pipeline)

---

## Search Area 2: Constraint Selection in AI Decision Systems

**Core question:** Has any prior system implemented a formal pairwise elimination tournament with a ranked criterion hierarchy (survival > dependency > time > irreversibility > structural > opportunity) for selecting a single dominant constraint from AI-extracted candidates, with semantic clustering, proxy expansion, and a persisted selection audit trail?

**Specific sub-questions:**

2.1 Does any prior art describe a system that extracts "constraints" from user input as a distinct data structure separate from preferences or aspirations, with formal filtering of non-constraints?

2.2 Does any multi-criteria decision making (MCDM) system apply specifically to AI-generated constraint candidates in the context of an AI governance layer (as opposed to the AI model itself performing the selection)?

2.3 Has any system described the specific priority order: survival > dependency > time > irreversibility > structural > opportunity for constraint ranking?

2.4 Does any prior art describe proxy expansion (mapping vague labels to consequence chains) as a preprocessing step for AI constraint candidates?

2.5 Does any prior art describe cross-validation of a constraint selection winner across multiple independent selection runs?

**Note:** Multi-criteria decision analysis (MCDM) and analytic hierarchy process (AHP) are well-known in operations research, but they operate on user-supplied weights, not on AI-extracted candidates with semantic clustering and a fixed governance-priority ordering. Search for convergence.

**Potentially relevant prior art:**
- AHP (Saaty) — well-known MCDM method
- TOPSIS — well-known ranking method
- US Patent 9,940,590 (IBM — decision support with multiple criteria)
- ELECTRE method (Roy, 1968) — pairwise outranking
- LangChain "tools" (cannot find structured constraint ranking)

---

## Search Area 3: Terminal Lockout with Credit Restoration in AI Systems

**Core question:** Has any AI execution system implemented a formal terminal lockout state that (1) atomically writes the terminal state, (2) restores consumed usage credits, (3) logs an immutable breach-type-classified audit record, and (4) provides an administrator override path with cryptographically identified audit trail?

**Specific sub-questions:**

3.1 Does any prior art describe credit/token restoration triggered by a governance-layer decision (as opposed to a billing system reversal)?

3.2 Does any prior art describe a breach-type taxonomy for AI session failures (symbolic contamination, section violation, legal safety failure, etc.)?

3.3 Does any prior art describe an administrator override of an AI session terminal state with a SHA-256-identified override hash?

3.4 Does any prior art describe immutable audit logs specifically for AI governance-layer events (as opposed to application-layer logs)?

**Note:** Payment processing chargebacks and subscription billing refunds are well-known but operate at the billing layer, not as an atomic part of a governance-layer execution decision. The novel aspect here is the governance layer triggering the credit restoration.

---

## Search Area 4: Cryptographic AI Execution Proof

**Core question:** Has any prior system produced a cryptographic hash chain from the specific combination of: session identity + input hash + constraint selection snapshot → validated fields → output body hash → validation results → timestamp chain → optional narration, where the chain is verifiable by any third party with access to the session inputs?

**Specific sub-questions:**

4.1 Does any prior art describe cryptographic certification of AI output that is verifiable by third parties without access to the AI provider's infrastructure?

4.2 Does any prior art describe a "logical-phase-aware" hash (as opposed to implementation-artifact hash) for AI execution sessions?

4.3 Does any prior art describe an AI "reproduce execution" feature that re-runs a baseline call using a recorded configuration with a promptHash for deterministic reproduction?

4.4 Does any prior art describe the combination of (a) AI output hash chain and (b) side-by-side comparison with a raw/unstructured baseline?

**Note:** Blockchain and hash chains are extensively prior-art. The novelty question is specifically about their application to AI session execution proof with the described inputs and verifiability properties.

**Potentially relevant prior art:**
- US Patent 10,303,887 (blockchain for AI model verification)
- Model Cards (Google) — documentation standard, not cryptographic proof
- AI audit logging (IBM OpenScale/Watson OpenScale)
- Hugging Face model card attestation

---

## Search Area 5: Four-Layer Cognitive Contract

**Core question:** Has any prior art described a formal, enumerated four-layer cognitive completeness requirement for AI output certification, with (1) temporal deferral semantics (layers required at terminal but not at phase entry), (2) route-family-aware layer profiles, and (3) degraded certification for missing required layers?

**Specific sub-questions:**

5.1 Does any prior art describe mandatory adversarial self-testing as a prerequisite for AI output certification (as opposed to external evaluation)?

5.2 Does any prior art describe consequence simulation as a required preprocessing step for AI decision output?

5.3 Does any prior art describe grounding coverage ratio (verified-fact claims / total critical claims) as a certification prerequisite?

5.4 Does any prior art describe a "degraded certification" tier for AI outputs where only some required cognitive steps were completed?

**Note:** "Constitutional AI" (Anthropic), "RLHF alignment" (OpenAI), and "Responsible AI" (Microsoft) address model alignment but not post-model cognitive contract enforcement as a governance layer.

---

## Search Area 6: Cross-Phase Contradiction Detection

**Core question:** Has any prior system implemented a post-analysis contradiction detection system with (1) named rules evaluated in fixed priority order, (2) a formal disposition lifecycle per rule, (3) in-process phase re-execution for repairable violations, (4) certificate suppression on blocking violations, and (5) one dispositive and multiple superseded blocking violations?

**Specific sub-questions:**

6.1 Does any prior art describe an AI output validation system with named contradiction rule types (tier mismatch, constraint inversion, tonal drift, family contamination, confidence floor, certificate precondition)?

6.2 Does any prior art describe re-execution of a specific AI phase as a repair mechanism for detected inconsistencies (as opposed to full session retry)?

6.3 Does any prior art describe the Inevitable Decision Mode as a mechanism for demoting certain validation rules from blocking to advisory?

---

## Search Area 7: Artifact Class Delivery Gate

**Core question:** Has any prior system classified AI output candidates by artifact class (user_final_answer, internal_enforcement_diagnostic, etc.) and applied class-membership gating as the primary delivery filter before content-pattern checks?

**Specific sub-questions:**

7.1 Does any prior art describe a typed artifact system for AI outputs where the artifact class determines delivery eligibility?

7.2 Does any prior art describe a pattern-based diagnostic leak scan specifically targeting internal system state strings in AI output?

7.3 Does any prior art describe a route-family-aware delivery gate that admits partial answers for certain input types while requiring full answers for others?

---

## Search Area 8: BYOK Baseline Isolation

**Core question:** Has any prior system executed a "bring your own key" AI call in a verified isolation path from the governance pipeline, recorded a reproducible baseline configuration (with promptHash and systemPromptHash), and used that configuration for a "reproduce execution" feature?

**Specific sub-questions:**

8.1 Does any prior art describe BYOK for AI execution with reproducibility guarantees via recorded configuration hashes?

8.2 Does any prior art describe storing BYOK API keys exclusively in browser sessionStorage (never server-side) as a design constraint with a documented rationale?

8.3 Does any prior art describe a side-by-side presentation of raw AI output vs. governed AI output using different API keys?

---

## Search Area 9: Emergent Behavior Detection

**Core question:** Has any prior system computed behavioral signatures of AI execution sessions as cryptographic hashes of execution path characteristics, classified novel signatures into detection classes and registry buckets, and applied containment flags for high-dependency behaviors?

**Specific sub-questions:**

9.1 Does any prior art describe behavioral fingerprinting of AI execution sessions (as opposed to AI model behavior)?

9.2 Does any prior art describe a "user dependency score" and "generalization score" for AI session behaviors?

9.3 Does any prior art describe pre-seeded known behavioral patterns for bootstrapping anomaly detection in an AI governance layer?

---

## Search Area 10: Publication State Translation Architecture

**Core question:** Has any prior system enforced a single chokepoint module for translating AI internal execution states to user-facing publication states, with a governance constraint preventing any other module from performing or modifying this translation?

**Specific sub-questions:**

10.1 Does any prior art describe a "translation chokepoint" architecture for AI output states?

10.2 Does any prior art describe four internal execution states mapping to exactly three user-facing states in an AI governance system?

10.3 Does any prior art describe a canonical tuple preservation mechanism that prevents rescue/recovery paths from upgrading a previously decided publication state?
