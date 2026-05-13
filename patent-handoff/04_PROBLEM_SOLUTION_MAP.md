> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Problem–Solution Map — RESONANCE Runtime Engine

*For each major feature: prior problem, conventional system limitations, implemented solution, resulting technical effect, runtime impact, and implementation evidence.*

---

## P01: Non-Deterministic AI Output Routing

**Prior Technical Problem:**
AI language model APIs accept a prompt and return a text string. There is no standard infrastructure for classifying the complexity, domain, or structural requirements of that prompt before deciding how many inference calls to make, in what order, or which validator logic to apply. All calls receive identical treatment regardless of input characteristics.

**Limitations of Conventional Systems:**
- LangChain chains are statically defined; routing is not adaptive to input content
- Prompt chaining tools do not enforce minimum processing depth for sensitive domains
- No formal concept of "required phase" vs. "optional enhancement phase"
- No credit-aware routing that reserves or restores capacity based on execution outcome

**Implemented Solution:**
The Execution Governor (`execution-governor.ts`) classifies inputs using a weighted 5-dimension scoring function and assigns a `ComplexityTier` and `GovernorTier`. Protected categories (trauma, legal, medical, identity) receive a mandatory floor tier. Phases are classified as REQUIRED_ENFORCEMENT_PHASE or OPTIONAL_ENHANCEMENT_PHASE. Phase skip decisions are governed by the sole routing authority.

**Resulting Technical Effect:**
- Inputs with high ambiguity scores or domain risk flags receive deeper processing regardless of length
- Short but high-stakes inputs (e.g., "should I leave my abusive relationship") route to deep analysis
- Simple factual lookups route to express tier with 2 phases instead of 24
- Skipped required phases produce degraded certification rather than silently missing output

**Runtime Impact:**
Reduces average compute cost for low-complexity inputs by ~90% while ensuring minimum quality guarantees for high-risk inputs.

**Implementation Evidence:** `server/lib/runtime/execution-governor.ts: classifyInput()`, `server/lib/route-governance.ts: ROUTE_PHASE_MAPPINGS`, `server/lib/runtime/phase-classification.ts: getPhaseClassification()`

---

## P02: No Structured Constraint Reasoning in AI Decision Systems

**Prior Technical Problem:**
When AI systems are asked to make decisions (e.g., career choices, financial decisions, relationship evaluations), they produce output that either hedges without selection or asserts without any evidence of structured constraint evaluation. There is no mechanism for identifying the single most dominant constraint driving a decision, nor any formal audit trail of how that constraint was selected over competing alternatives.

**Limitations of Conventional Systems:**
- AI models produce free-text "pros and cons" without structured prioritization
- No formal constraint hierarchy (survival constraints are not ranked above preference constraints)
- No deduplication of synonymous constraints
- No stability validation across multiple selection runs
- No audit trail of the selection process

**Implemented Solution:**
The Constraint Selection Engine (`constraint-selection-engine.ts`) extracts constraints from AI output, normalizes them via semantic clusters, expands proxy terms to consequence chains, and runs a pairwise elimination tournament with a ranked criterion hierarchy. The dominant constraint is locked into `DecisionState` with a full elimination audit trail.

**Resulting Technical Effect:**
- Every decision session produces exactly one dominant constraint with a traceable selection reason
- The constraint selection trace is persisted in the database and included in the cryptographic certificate
- Semantic clusters prevent the same constraint from appearing multiple times under different labels
- Protected system override ensures child welfare, legal liability, and safety concerns cannot be outranked by preference constraints

**Runtime Impact:**
Constraint selection adds ~1 AI call per decision session; the resulting `ConstraintSelectionTrace` enables certificate generation that would otherwise be impossible.

**Implementation Evidence:** `server/lib/runtime/constraint-selection-engine.ts: CONSTRAINT_CATEGORY_RANK`, `SEMANTIC_CLUSTERS`, `PAIRWISE_CRITERIA_ORDER`

---

## P03: No Recovery Mechanism for AI Session Failures

**Prior Technical Problem:**
When an AI execution session encounters a disqualifying condition (safety violation, structural failure, validator breach), existing systems either silently return an error, return a generic failure message, or retry indefinitely. There is no formal mechanism for:
- Classifying the failure type
- Restoring consumed resources
- Creating an immutable audit record of the failure
- Providing a structured admin override path

**Limitations of Conventional Systems:**
- API-level errors (HTTP 4xx/5xx) have no semantic governance layer
- Consumed credits are not restored on AI system failures
- No formal distinction between "temporarily failed" and "terminally locked"
- No cryptographically identified admin override

**Implemented Solution:**
Hardlock Manager (`hardlock-manager.ts`) implements a formal terminal lockout with credit restoration and override capability. `triggerHardlock()` atomically writes the terminal state, restores the session token and invite code credit, and logs the hardlock with `breachType` classification. `overrideHardlock()` generates a SHA-256 override hash and logs with `AUDIT_CRITICAL` severity.

**Resulting Technical Effect:**
- Users whose sessions hardlock do not lose their analysis credit
- Admins have a documented, auditable path to review and override hardlocked sessions
- The hardlock reason is surfaced to users in sanitized form (no internal labels)
- Every hardlock event is permanently recorded in the audit log

**Runtime Impact:**
Hardlock events are rare (<1% of sessions in typical operation); the restoration logic adds negligible overhead.

**Implementation Evidence:** `server/lib/runtime/hardlock-manager.ts: triggerHardlock()`, `restoreTokenUsage()`, `overrideHardlock()`

---

## P04: No Verifiable AI Execution Proof

**Prior Technical Problem:**
There is no standard mechanism for a user, auditor, or regulator to verify that an AI-generated conclusion was actually produced by the claimed execution path, model, and inputs. AI systems can claim any processing depth without evidence.

**Limitations of Conventional Systems:**
- API response logs are internal to the AI provider and not verifiable by third parties
- Prompt hashes are not standardly recorded
- Model version and temperature are not persisted in reproducible form
- No cross-session hash chain enables third-party verification

**Implemented Solution:**
The Canonical Proof Chain (`server/lib/runtime/proof/`) computes a deterministic SHA-256 step hash for each phase, and the Decision Certificate Generator (`decision-certificate-generator.ts`) assembles a 5-step hash chain covering: session identity + input + constraint selection → validated fields → output body → validation results → timestamps. The chain is verifiable by recomputing the hash from known inputs.

**Resulting Technical Effect:**
- Every certified session produces a public hash that can be verified by any third party
- The "Reproduce Execution" button allows exact baseline replay using recorded `BaselineConfig`
- Certificate integrity is checked on every certificate display
- Tampered sessions produce a different hash than the certificate records

**Runtime Impact:**
Certificate generation is async (post-delivery); adds <100ms to post-processing. Verification is a pure computation.

**Implementation Evidence:** `server/lib/runtime/proof/step-hash.ts: computeCanonicalStepHash()`, `server/lib/runtime/decision-certificate-generator.ts: buildHashChain()`, `verifyCertificateIntegrity()`

---

## P05: No Formal Cognitive Completeness Requirement for AI Output Certification

**Prior Technical Problem:**
AI systems certify their outputs based solely on whether a response was returned, not on whether the reasoning process included required cognitive steps (grounding, uncertainty modeling, consequence simulation, adversarial self-testing). An AI can return a confident assertion without any of these epistemic checks.

**Limitations of Conventional Systems:**
- No standard definition of "cognitive completeness" for AI output
- Confidence scores are self-reported by the AI model, not externally validated
- No requirement for adversarial challenge before certification
- No consequence simulation as a prerequisite for decision output

**Implemented Solution:**
The Four-Layer Contract (`four-layer-contract.ts`) defines four named cognitive layers as certification prerequisites. Layer 3 (consequence simulation) and Layer 4 (adversarial challenge) are produced by `consequence-simulation.ts` and `adversarial-challenge.ts` respectively. Missing layers at terminal certification gate produce degraded certification rather than full certification. Route-family profiles define which layers are required for each input type.

**Resulting Technical Effect:**
- Decision sessions cannot achieve `certified` status without passing adversarial challenge
- Consequence simulation is a required step for deep-route sessions before output is committed
- Missing cognitive layers produce `degraded` certificate rather than silently reducing quality
- Layer presence is recorded in the certificate's `validationResults` for auditor review

**Runtime Impact:**
Adds approximately 2 AI calls per deep-route session (consequence simulation + adversarial). These are included in the overall phase budget.

**Implementation Evidence:** `server/lib/runtime/four-layer-contract.ts: evaluateTerminalCertificationContract()`, `server/lib/runtime/adversarial-challenge.ts`, `server/lib/runtime/consequence-simulation.ts`

---

## P06: Cross-Phase AI Output Contradictions Are Undetected

**Prior Technical Problem:**
In multi-phase AI execution, each phase produces output independently. There is no mechanism to detect when a later phase contradicts a conclusion from an earlier phase — e.g., Phase 6 asserting "high confidence" while Phase 16 reports "low confidence floor violation," or Phase 4 identifying constraint A as dominant while Phase 14 inverts the decision in light of constraint B.

**Limitations of Conventional Systems:**
- LLM chains do not retroactively validate phase-to-phase consistency
- No formal rule enumeration for cross-phase contradiction types
- No mechanism to repair a specific phase output without rerunning the full session
- No certificate suppression on detected contradiction

**Implemented Solution:**
The Cross-Phase Contradiction Referee (`cross-phase-contradiction-referee.ts`) evaluates six named rules in fixed priority order. Repairable violations trigger targeted single-phase re-execution. Blocking violations gate delivery and suppress certificate generation.

**Resulting Technical Effect:**
- Tier assertion mismatches, constraint inversions, and confidence floor violations are caught before delivery
- Phase re-execution repair path reduces false-positive blocking
- Certificate suppression on unresolved contradiction prevents fraudulent certification
- Disposition lifecycle provides complete audit trail of contradiction handling

**Runtime Impact:**
Referee runs in ~100ms for most sessions (rule evaluation is logic-based). Phase re-execution for repairable violations adds ~1 AI call.

**Implementation Evidence:** `server/lib/runtime/cross-phase-contradiction-referee.ts`, `server/lib/runtime/decision-certificate-generator.ts: refereeOutcome check`

---

## P07: AI Internal Diagnostic State Leaking Into User Output

**Prior Technical Problem:**
In complex AI execution pipelines, internal error states, diagnostic labels, enforcement state strings, and system architecture terminology routinely appear in user-facing output — either through prompt bleed, context window contamination, or model parroting of system-layer strings. This is both a quality failure and a security/IP exposure risk.

**Limitations of Conventional Systems:**
- No systematic scan for internal state strings in AI output
- Content moderation systems filter for harmful content, not internal diagnostic labels
- No artifact class system preventing diagnostic-class outputs from reaching delivery

**Implemented Solution:**
ADES Containment (`ades-containment.ts`) maintains a pattern library of internal diagnostic strings (`ADES_DIAGNOSTIC_LEAK_PATTERNS`) including governance contract terminal state identifiers. Every candidate output passes through `checkAdesDiagnosticLeak()` before the delivery gate. Artifact class typing prevents any non-deliverable artifact from reaching the user regardless of content.

**Resulting Technical Effect:**
- Internal enforcement state strings (ades_ok, ades_blocking_withhold_required, etc.) cannot appear in user output
- Internal terminal state labels (VALID_DECISION, DEGRADED_DECISION, etc.) are screened by pattern matching
- Architectural terminology is protected via the non-disclosure layer
- Failed leak checks produce a safe withhold artifact rather than an error message

**Runtime Impact:**
Diagnostic leak scan runs in <1ms (regex-based). Artifact class check is O(1).

**Implementation Evidence:** `server/lib/runtime/ades-containment.ts: ADES_DIAGNOSTIC_LEAK_PATTERNS`, `checkAdesDiagnosticLeak()`, `runArtifactDeliveryGate()`

---

## P08: AI Execution Cannot Be Reproduced from External Key Suppliers

**Prior Technical Problem:**
Enterprise and regulated users often cannot route sensitive content through the AI governance platform's own API keys due to data residency, confidentiality, or compliance requirements. But providing a "bring your own key" option risks losing the governance layer entirely.

**Limitations of Conventional Systems:**
- BYOK patterns typically bypass all structured processing in exchange for key control
- No mechanism for recording a reproducible config from a BYOK execution for later replay
- No isolation boundary between BYOK keys and the core protocol runtime

**Implemented Solution:**
The BYOK Sidecar (`byok-sidecar.ts`) executes an isolated baseline call using user-supplied API keys, stores only in browser `sessionStorage`, never passes the key to server-side storage, and records a `BaselineConfig` with all parameters needed for exact replay. The sidecar path is completely separate from the protocol runtime.

**Resulting Technical Effect:**
- Users can supply their own Anthropic/Gemini/OpenAI keys for the baseline comparison call
- The BYOK key never touches persistent server storage
- The recorded `BaselineConfig` enables the "Reproduce Execution" flow
- The isolation boundary means a BYOK error cannot affect the governed protocol output

**Implementation Evidence:** `server/lib/runtime/byok-sidecar.ts: runByokBaseline()`, BASELINE RULES comment, `BaselineConfig` type, `buildBaselineConfig()`
