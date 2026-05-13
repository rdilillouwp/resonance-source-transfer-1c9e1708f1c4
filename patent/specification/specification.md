> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# SPECIFICATION

**This file is a Markdown navigation wrapper, NOT the filing source.** The canonical, full-prose USPTO-section-ordered specification body that you convert to `SPECIFICATION_FOR_FILING.pdf` is `patent/specification/specification.txt` (~2,155 lines, Sections 1 through 9). This `specification.md` mirrors the same USPTO section order at a structural level so reviewers can navigate, but every section below explicitly cross-references the corresponding numbered section in `specification.txt` for the full prose. See `patent/filing/PATENT_CENTER_WALKTHROUGH.md` §1 for the filing assembly procedure.

---

## TITLE OF THE INVENTION

**System and Method for Governance, Integrity Certification, and Deterministic Cognition of Multi-Phase Artificial Intelligence Decision Sessions Using Pre-Execution Tier Classification, Inevitability Gating, Cryptographic Phase Chaining, Output Class Containment, and Tamper-Evident Decision Certificates**

## CROSS-REFERENCE TO RELATED APPLICATIONS

This application claims the benefit of priority under **35 U.S.C. § 119(e)** to U.S. Provisional Patent Application No. **63/804,085**, filed **May 12, 2025**, the entire disclosure of which is hereby incorporated by reference in its entirety.

## STATEMENT REGARDING FEDERALLY SPONSORED RESEARCH OR DEVELOPMENT

Not applicable. The invention was made without any federally sponsored research or development funding.

## REFERENCE TO SEQUENCE LISTING, TABLE, OR COMPUTER PROGRAM LISTING APPENDIX

Not applicable. No sequence listing, table appendix, or computer program listing appendix is submitted with this application.

## BACKGROUND OF THE INVENTION

### Field of the Invention

The present invention relates to artificial intelligence systems, and more particularly to systems and methods for governing the execution of multi-phase artificial intelligence decision analysis sessions, certifying the integrity of session outputs through cryptographic chaining, structurally preventing internal scaffolding artifacts from becoming externally observable through a non-bypassable deterministic enforcement layer, and producing tamper-evident decision certificates suitable for enterprise audit and regulatory review. The full prose for the Field of the Invention appears in `specification.txt` Section 1.

### Description of Related Art

The full prose for the Description of Related Art (i.e., Background of the Invention narrative covering chain-of-thought prompting, ReAct/agentic frameworks, retrieval-augmented generation, agent orchestration libraries, blockchain-inspired audit chaining, and the specific gaps each leaves open) appears in `specification.txt` Section 2. Material prior art is itemized in `patent/prior_art/cited_references.md` and disclosed to the USPTO via the Information Disclosure Statement at `patent/forms/IDS_SB08.md`.

## BRIEF SUMMARY OF THE INVENTION

The full prose for the Summary of the Invention, identifying the seven principal inventive components (Execution Governor; Inevitable Decision Mode Gate; ADES Non-Bypassable Output Enforcement Layer; Hash-Chain Step Integrity; Decision Certificate Generation; Deterministic Cognition Pipeline; Route Family Registry with multi-provider abstraction), appears in `specification.txt` Section 3. The ADES enforcement layer is a deterministic control gate, non-bypassable by any execution path, that decides per a fixed precedence ladder which candidate artifacts may become externally observable; it is not a best-effort, advisory, or post-hoc filter.

The ADES enforcement layer is composed in series with a truth integrity arbitration layer that operates as a non-bypassable stage between source selection and final serialization of the externally observable response. The truth integrity arbitration layer collects every viable candidate body produced by the upstream synthesis, baseline, and advisory-recovery sources; runs a deterministic claim-overlap engine that pairs candidates by core conclusion using a Jaccard similarity threshold combined with a subject-plus-verb fallback predicate; selects a dominant candidate from the largest agreeing claim cluster according to a fixed source-priority ladder; validates the dominant candidate's internal coherence against a locked threshold; and emits a locked metadata record naming the surviving claim cluster, the dominant source, the agreement type, and the consensus and coherence scores together with the externally observable posture and confidence. The truth integrity arbitration layer is executed as a mandatory, non-optional stage in the output pipeline, and no output may be externally observable without passing through said layer.

## BRIEF DESCRIPTION OF THE DRAWINGS

The application includes ten (10) sheets of formal drawings under 37 CFR 1.84:

- **FIG. 1** is a system architecture overview showing the relationship among the Execution Governor, IDM Gate, Route Family Registry, multi-provider Adapter Layer, Hash-Chain Step Integrity Layer, ADES Non-Bypassable Output Enforcement Layer, and Decision Certificate Generator within an AI decision session.
- **FIG. 2** is a phase diagram of the Locked Phase Chain (provisional architecture, Category A subject matter), depicting the multi-phase recursive processing engine, phase-family classification, Section 0 enforcement, validator/hardlock/retry/audit pattern, and dominant-constraint output selection.
- **FIG. 3** is a state-machine diagram of the per-phase validator/retry/hardlock pipeline, depicting the PHASE_START → EXECUTE_LLM_CALL → VALIDATOR_CHAIN (heading, forbidden-pattern, completeness) → PHASE_COMMIT or RETRY (rehydrate-then-repair, repair-only) or HARDLOCK transitions, with AUDIT_LOG_WRITE entries emitted on both commit and hardlock.
- **FIG. 4** is a flowchart of the Identity and Legal Risk Tier Classification process, depicting the tier-threshold classification logic for resemblance-to-referent and degree-of-transformation, and the routing implications for downstream phase selection.
- **FIG. 5** is a flowchart of the Execution Governor classification process, depicting independent computation of five dimension scores (word count, constraint count, entity count, ambiguity, domain risk), composition into a weighted score, and assignment of an execution tier and execution budget.
- **FIG. 6** is a decision tree of the Inevitable Decision Mode Gate, showing the four structural criteria (constraint dominance, non-recoverable downside, time constraint, absence of competing factor) and the route-override and behavioral-exemption activations.
- **FIG. 7** is a structural diagram of the Hash-Chain Step Integrity record, depicting the inputs combined into each per-phase hash (previous hash, phase identifier, input hash, output hash, protocol version, execution version, provider identifier, timestamp).
- **FIG. 8** is a flowchart of the Delivery Gate of the Non-Bypassable Output Enforcement Layer, depicting the artifact-class taxonomy gate (categorical block of non-deliverable classes) followed by the diagnostic-pattern scan over deliverable artifacts.
- **FIG. 9** is a structural diagram of the Multi-Provider Adapter Layer and per-provider Concurrency Throttle, depicting the provider-agnostic adapter (model_router, prompt_normalizer, schema_validator, retry/backoff, cost_meter), the concurrency throttle (token-bucket rate limiter, in-flight semaphore, priority queue keyed by tier priority and fairness sequence, and execution-budget check), the per-provider records for at least three providers, and the response normalizer that emits the provider identifier into the hash chain (consumed by FIG. 7 ref. 470). The Decision Certificate Generation pipeline is described in the Detailed Description without a dedicated figure.
- **FIG. 10** is a structural diagram of the per-phase Audit-Log Entry Schema, depicting all fields recorded per analytical phase (phase_id, phase_family, identity_tier, legal_risk_tier, timestamp, validators_executed[], retry_count, retry_strategy_used, phase_input_hash, phase_output_hash, phase_output_repr, hardlock_state, protocol_version, execution_version, provider_id, dominant_constraint_ref, prev_entry_hash) and their roles.

A full per-figure index is in `patent/drawings/drawings-index.md`. The figure source files are in `patent/drawings/fig_01.svg` through `patent/drawings/fig_10.svg` and are rendered to PDF by `patent/drawings/render-pdfs.mjs`.

## DETAILED DESCRIPTION OF THE INVENTION

The full prose of the Detailed Description, including all enabling embodiments, paragraph-numbered as required for amendment by paragraph number, appears in `specification.txt` Sections 4 and 5. Paragraph numbers `[0001]` through end-of-document are added during the assembly of `SPECIFICATION_FOR_FILING.pdf` per `patent/filing/PATENT_CENTER_WALKTHROUGH.md` §1.

The Detailed Description contains, without limitation:

1. The Execution Governor — independent dimension scoring, weighted composition, tier assignment, execution budget assignment, and configurable threshold/weight definitions.
2. The Inevitable Decision Mode Gate — four-criterion structural test, route override semantics, behavioral exemption set, and exemption invariants preserving validator and certificate integrity.
3. The Route Family Registry — route family definitions, immutable per-session assignment, allowed phase-category contracts, contamination severity definitions, and never-creative fallback behavior.
4. The Hash-Chain Step Integrity Layer — canonical key-sorted serialization of phase inputs and outputs, the per-phase hash inputs (previous hash, phase identifier, input hash, output hash, protocol version, execution version, provider identifier, timestamp), and the chain verification procedure.
5. The ADES Non-Bypassable Output Enforcement Layer — a deterministic control gate, non-bypassable by any execution path, comprising the artifact class taxonomy, the deliverable/non-deliverable designation, the categorical block of non-deliverable classes without text inspection, and the diagnostic-pattern scan over deliverable artifacts; structurally prevents internal scaffolding artifacts from becoming externally observable.
6. The Decision Certificate Generator — terminal-state validation, blocking-validator pass requirement, the five sequential SHA-256 binding stages, the canonical input set for each stage, and the certificate record format.
7. The Deterministic Cognition Pipeline — problem-model extraction, competing-hypothesis generation, adversarial test design, scoring, score-gap selection threshold, and escalation behavior on insufficient gap.
8. The Multi-Provider Adapter Layer — provider-agnostic call abstraction, provider identifier propagation into the integrity chain, and provider rotation under fault.
9. The Locked Phase Chain (Category A — provisional architecture) — multi-phase recursive engine, phase-family taxonomy, Section 0 structural-deviation enforcement, validator/hardlock/retry/audit pattern, identity tier classification, legal risk tier classification, and dominant-constraint output selection.



## CLAIMS

**Filing set: 23 claims, 6 independents**, with the three Category A independents (Claims 1 = method, 2 = system, 3 = computer-readable medium, all carrying the May 12, 2025 provisional priority date) placed first in the claim numbering, followed by Category A dependents (Claims 4–7), then the three Category B independents (Claims 8 = method, 9 = system, 10 = computer-readable medium, carrying the utility filing-date priority), followed by Category B dependents (Claims 11–23). The same text is preserved at `patent/specification/claims-trimmed.md`. The alternative full 50-claim set is at `patent/specification/claims-full-50.md`.

What follows is the verbatim text that will be inserted into `SPECIFICATION_FOR_FILING.pdf` at filing time.

---

### Claim 1 (Independent — Method — Category A, May 12, 2025 priority date)

A computer-implemented method for generating symbolically resonant analytical outputs from a user input text string, the method comprising:

receiving the user input text string at a computing system;

processing the user input text string through an ordered sequence of locked analytical phases, each said locked analytical phase being prohibited from executing before all of its required prior phases have completed, and each said locked analytical phase being assigned to one of a plurality of phase families based on the type of analytical processing performed by the phase, with phase eligibility being gated based on the assigned phase family;

for each said locked analytical phase, enforcing a structural-deviation rule that prohibits summarization, compression, paraphrasing, omission of required headings, and fallback to default model behavior, the structural-deviation rule being implemented as a runtime validation chain comprising at least a heading validator, a forbidden-pattern validator, and a completeness validator;

for each said locked analytical phase, enforcing a per-phase retry limit using a retry strategy from a set comprising at least rehydrate-then-repair and repair-only, escalating to a hardlock state when the retry limit is exceeded, and recording each retry attempt in an audit log;

classifying the user input text string into one of a plurality of identity tiers based on degree of resemblance to a known referent and into one of a plurality of legal risk tiers based on degree of transformation present in the user input text string;

identifying at least one dominant constraint from the user input text string based on the constraint's degree of non-recoverability, time sensitivity, and absence of a competing constraint of comparable severity; and

selecting a final output based on the identified dominant constraint, the assigned identity tier, the assigned legal risk tier, and the per-phase outputs of the locked phase sequence.

### Claim 2 (Independent — System — Category A, May 12, 2025 priority date)

A computer-implemented system for generating symbolically resonant analytical outputs from a user input text string, the system comprising:

a processor; and

a non-transitory computer-readable medium storing instructions that when executed by the processor implement a multi-phase recursive processing engine configured to:

(a) process the user input text string through an ordered sequence of locked analytical phases, each phase receiving the user input text string and outputs of prior phases, and each phase being prohibited from executing before all of its required prior phases have completed;

(b) assign each analytical phase to one of a plurality of phase families based on the type of analytical processing performed by the phase, and gate phase eligibility based on the assigned phase family;

(c) for each analytical phase, enforce a structural-deviation rule that prohibits summarization, compression, paraphrasing, omission of required headings, and fallback to default model behavior, the structural-deviation rule being implemented as a runtime validation chain comprising at least a heading validator, a forbidden-pattern validator, and a completeness validator;

(d) for each analytical phase, enforce a per-phase retry limit using a retry strategy from a set comprising at least rehydrate-then-repair and repair-only, escalate to a hardlock state when the retry limit is exceeded, and record each retry attempt in an audit log;

(e) classify each analytical input into one of a plurality of identity tiers based on the degree of resemblance to a known referent, and into one of a plurality of legal risk tiers based on the degree of transformation present in the input;

(f) identify at least one dominant constraint from the user input text string based on the constraint's degree of non-recoverability, time sensitivity, and absence of a competing constraint of comparable severity; and

(g) select a final output based on the identified dominant constraint, the assigned identity tier, the assigned legal risk tier, and the per-phase outputs of the locked phase sequence.

### Claim 3 (Independent — Computer-Readable Medium — Category A, May 12, 2025 priority date)

A non-transitory computer-readable medium storing instructions that, when executed by one or more processors of a computing system, cause the computing system to:

receive a user input text string;

execute an ordered sequence of locked analytical phases on the user input text string, each said locked analytical phase being prohibited from executing before all of its required prior phases have completed and each said locked analytical phase being assigned to one of a plurality of phase families based on the type of analytical processing performed by the phase, with phase eligibility being gated based on the assigned phase family;

enforce, for each said locked analytical phase, a structural-deviation rule that prohibits summarization, compression, paraphrasing, omission of required headings, and fallback to default model behavior, the structural-deviation rule being implemented as a runtime validation chain comprising at least a heading validator, a forbidden-pattern validator, and a completeness validator;

enforce, for each said locked analytical phase, a per-phase retry limit using a retry strategy from a set comprising at least rehydrate-then-repair and repair-only, escalate to a hardlock state when the retry limit is exceeded, and record each retry attempt in an audit log;

classify the user input text string into one of a plurality of identity tiers based on degree of resemblance to a known referent and into one of a plurality of legal risk tiers based on degree of transformation present in the user input text string;

identify at least one dominant constraint from the user input text string based on the constraint's degree of non-recoverability, time sensitivity, and absence of a competing constraint of comparable severity; and

select a final output based on the identified dominant constraint, the assigned identity tier, the assigned legal risk tier, and the per-phase outputs of the locked phase sequence.

### Claim 4 (dependent on Claim 2)

The system of Claim 2, wherein the multi-phase recursive processing engine is further configured to evaluate a degree of resonance between a current candidate output and the user input text string after one or more phases complete, to inject additional refinement phases when the degree of resonance falls below a threshold, and to terminate the phase sequence when the degree of resonance meets or exceeds the threshold.

### Claim 5 (dependent on Claim 2)

The system of Claim 2, wherein the plurality of phase families comprises at least a decision family for phases performing constraint analysis and outcome selection, a symbolic interpretation family for phases performing symbolic and emotional register analysis, a literal observation family for phases performing objective factual extraction, a media analysis family for phases performing content object analysis, and a packaging family for phases performing output formatting.

### Claim 6 (dependent on Claim 2)

The system of Claim 2, wherein the multi-phase recursive processing engine is further configured to extract symbolic registers and tonal characteristics from the user input text string using one or more symbolic interpretation phases and to incorporate the extracted symbolic registers and tonal characteristics into a phase context made available to subsequent phases, such that subsequent phases produce outputs consistent with the user's tonal and symbolic intent.

### Claim 7 (dependent on Claim 2)

The system of Claim 2, wherein the multi-phase recursive processing engine is further configured to record in the audit log, for each analytical phase executed, at least a phase identifier, a phase family designation, an identity tier designation, a legal risk tier designation, a timestamp, a list of validators executed and their respective pass/fail results, a count of retries performed, and a representation of the phase output, the audit log thereby constituting a per-phase execution provenance record.

### Claim 8 (Independent — Method — Category B, utility filing date priority)

A computer-implemented method for operating a multi-tier artificial intelligence governance system, the method comprising:

receiving a user input text string at a computing system;

independently computing five dimension scores for the user input text string, the five dimension scores comprising a word-count score, a constraint-count score, an entity-count score, an ambiguity score, and a domain-risk score;

computing a weighted composite score by applying a respective configurable weight to each of the five dimension scores and summing the weighted products;

assigning one of a plurality of execution tiers to the session based on the weighted composite score and assigning an execution budget specifying a maximum number of large language model calls based on the assigned tier;

evaluating four structural criteria comprising dominance of an identifiable constraint, presence of non-recoverable downside risk, existence of a time constraint or deadline, and absence of a competing factor of comparable severity, and when all four structural criteria are satisfied, replacing a first phase execution route with a second phase execution route having fewer phases not exceeding a configurable maximum and activating a set of behavioral exemptions for the session;

for each processing phase in an ordered sequence executed in the session, extending a cryptographic proof chain by computing a phase hash by applying a cryptographic hash function to a combination comprising at least a previous phase hash, a phase identifier, a hash of the phase's structured input data, a hash of the phase's structured output data, a protocol version identifier, and a timestamp;

applying a non-bypassable output enforcement layer to every candidate output artifact produced by the session before the candidate output artifact becomes externally observable, the non-bypassable output enforcement layer being non-bypassable by any execution path of the session and applying a fixed precedence comprising, as a first stage, a categorical artifact-class block that assigns each candidate output artifact to one of a plurality of artifact classes designated as either deliverable or non-deliverable and rejects any candidate output artifact whose artifact class is designated non-deliverable without analyzing the text content of the rejected artifact, and, as a second stage reached only after the candidate output artifact has been approved by the categorical artifact-class block, a diagnostic pattern scan that matches the text content of the candidate output artifact against a plurality of diagnostic text patterns and rejects any candidate output artifact whose text content matches any of the diagnostic text patterns; and

generating a tamper-evident decision certificate for the session by, after verifying that the session's terminal state equals a valid decision state and that each validator in a set of blocking validators has produced a passing result, computing a final certificate hash through a sequence of cryptographic hash function applications binding session identity, a hash of the user input text, constraint selection tournament data, validated decision output fields, synthesis output, per-validator results, and a timestamp chain.

### Claim 9 (Independent — System — Category B, utility filing date priority)

A computer-implemented system for governing and certifying artificial intelligence decision analysis sessions, the system comprising:

a processor; and

a non-transitory computer-readable medium storing instructions that when executed by the processor implement:

(a) **an execution governor** configured to receive a user input text string and to assign one of a plurality of execution tiers to a session by computing independently a first score based on a word count of the user input text string, a second score based on a count of constraint-indicating tokens in the user input text string, a third score based on a count of named entity indicators in the user input text string, a fourth score based on a count of ambiguity-indicating patterns in the user input text string, and a fifth score based on a domain risk classification of the user input text string, and computing a weighted composite score by applying configurable respective weights to each of the first through fifth scores and summing the weighted products, and to assign to the session, based on the assigned tier, an execution budget specifying a maximum number of large language model calls and a synthesis policy specifying a maximum number of synthesis attempts;

(b) **an inevitable decision mode gate** configured to evaluate, for the user input text string, four structural criteria comprising whether a dominant constraint is identifiable in the user input text string, whether violating the dominant constraint produces a non-recoverable downside, whether an active time constraint or deadline is present, and whether no competing factor exists that could outrank the dominant constraint, and when all four structural criteria are satisfied to replace a standard phase execution route having a first number of phases with a compressed phase execution route having a second number of phases not exceeding a configurable maximum and to activate a set of behavioral exemptions modifying behavior of one or more dependent processing subsystems for the session;

(c) **a hash chain module** configured to generate a genesis hash by applying a cryptographic hash function to a value derived from a session identifier, and for each processing phase in an ordered sequence of processing phases executed in the session, to compute a phase hash by applying the cryptographic hash function to a combination comprising at least a previous phase hash, a phase identifier, a hash of structured phase input data, a hash of structured phase output data, a protocol version identifier, an execution version identifier, and a timestamp, using the genesis hash as the previous phase hash for the first processing phase, and to store the ordered sequence of phase hashes as a verifiable proof chain for the session;

(d) **a non-bypassable output enforcement layer** configured as a deterministic control gate through which every candidate output artifact produced by the processing pipeline must pass before becoming externally observable, the non-bypassable output enforcement layer being non-bypassable by any execution path of the system and being configured to maintain a plurality of artifact class designations comprising at least one deliverable class designation and at least one non-deliverable class designation and to apply, to each said candidate output artifact, a fixed precedence comprising (i) a categorical artifact-class block that, as a first stage, blocks delivery of any candidate output artifact carrying a non-deliverable class designation without performing text pattern analysis on the blocked artifact, and (ii) a diagnostic pattern scan that, as a second stage reached only after the candidate output artifact has been approved by the categorical artifact-class block, scans the text content of the candidate output artifact against a set of internal diagnostic patterns and blocks delivery of any candidate output artifact whose text content matches any pattern in the set of internal diagnostic patterns; and

(e) **a decision certificate generator** configured to verify that the session's terminal state equals a predetermined valid decision state and that all validators in a set of blocking validators have produced passing results for the session, and to compute a certificate hash through a plurality of sequential cryptographic hash function applications, each application incorporating at least the output of the prior application and additional session data comprising session identity, user input hash, constraint selection tournament data, validated decision output fields, synthesis output, per-validator results, and a timestamp chain, and to store the certificate hash with a certificate record associated with the session.

### Claim 10 (Independent — Computer-Readable Medium — Category B, utility filing date priority)

A non-transitory computer-readable medium storing instructions that, when executed by one or more processors of a computing system, cause the computing system to perform operations comprising:

receiving a user input text string;

independently computing five dimension scores for the user input text string, the five dimension scores comprising a word-count score, a constraint-count score, an entity-count score, an ambiguity score, and a domain-risk score, applying a respective configurable weight to each dimension score, summing the weighted products to produce a weighted composite score, and assigning a session to one of a plurality of execution tiers based on the weighted composite score, and assigning to the session an execution budget specifying a maximum number of large language model calls based on the assigned tier;

evaluating four structural criteria comprising dominance of an identifiable constraint, presence of non-recoverable downside risk, presence of a time constraint or deadline, and absence of a competing factor of comparable severity, and when all four structural criteria are satisfied, replacing a standard phase execution route with a compressed phase execution route having fewer phases not exceeding a configurable maximum and activating a set of behavioral exemptions for the session;

for each processing phase in an ordered sequence executed in the session, computing a phase hash by applying a cryptographic hash function to a combination comprising at least a previous phase hash, a phase identifier, a hash of structured phase input data, a hash of structured phase output data, a protocol version identifier, an execution version identifier, a provider identifier identifying a large language model provider that processed the phase, and a timestamp, and storing the resulting ordered phase hashes as a verifiable proof chain;

applying a non-bypassable output enforcement layer to every candidate output artifact produced in the session before the candidate output artifact becomes externally observable, the non-bypassable output enforcement layer being non-bypassable by any execution path of the computing system and applying a fixed precedence comprising, as a first stage, a categorical artifact-class block that assigns each candidate output artifact to one of a plurality of artifact classes designated as either deliverable or non-deliverable and categorically blocks delivery of any candidate output artifact whose artifact class is non-deliverable without analyzing its text content, and, as a second stage reached only after the candidate output artifact has been approved by the categorical artifact-class block, a diagnostic pattern scan that scans the text content of the candidate output artifact against a set of internal diagnostic patterns and blocks delivery of any candidate output artifact whose text content matches any of the diagnostic patterns; and

after verifying that the session's terminal state equals a predetermined valid decision state and that each validator in a set of blocking validators has produced a passing result, computing a certificate hash through a plurality of sequential cryptographic hash function applications, each application incorporating at least the output of the prior application together with additional session data comprising session identity, a hash of the user input text, constraint selection tournament data, validated decision output fields, synthesis output, per-validator results, and a timestamp chain, and storing the certificate hash with a certificate record associated with the session.

### Claim 11 (dependent on Claim 9)

The system of Claim 9, wherein the execution governor is further configured to apply a first hard override that forces a highest of the plurality of execution tiers and a second hard override that forces a lowest of the plurality of execution tiers, each hard override superseding the weighted composite score computation, and wherein the execution governor is further configured to monitor a sufficiency score of the session during execution and to escalate the session to a higher tier when the sufficiency score falls below a configurable threshold for the assigned tier.

### Claim 12 (dependent on Claim 9)

The system of Claim 9, wherein the set of behavioral exemptions activated by the inevitable decision mode gate when the four structural criteria are satisfied comprises at least: bypassing a confidence cap rule, reducing a minimum required constraint candidate count, skipping a phase-zero goal validation step, downgrading a blocking validator recompute exhaustion from a hard session failure to a logged warning, and remapping a low-confidence terminal state code to a code distinguishing a system failure from analytical uncertainty.

### Claim 13 (dependent on Claim 9)

The system of Claim 9, wherein the inevitable decision mode gate is further configured to validate the compressed phase execution route before injecting it by verifying that the compressed phase execution route does not include any processing phase whose phase family is in a set of forbidden phase families and that the compressed phase execution route does not include more phases than the configurable maximum, and to abort the injection and preserve the standard phase execution route when either verification fails.

### Claim 14 (dependent on Claim 9)

The system of Claim 9, wherein the hash chain module is further configured to compute the hash of structured phase input data and the hash of structured phase output data by recursively sorting all object keys alphabetically at all nesting levels of each data structure, serializing the sorted data structure to a canonical string, and applying the cryptographic hash function to the canonical string, such that the canonical serialization is invariant to key ordering but sensitive to key identity and value changes.

### Claim 15 (dependent on Claim 9)

The system of Claim 9, wherein the combination from which the hash chain module computes each phase hash further includes an artificial intelligence provider identifier identifying the large language model provider that processed the corresponding processing phase, such that proof chains produced by different providers for otherwise identical inputs produce distinct phase hashes.

### Claim 16 (dependent on Claim 9)

The system of Claim 9, wherein the hash chain module is further configured to verify the proof chain by receiving a stored proof chain, a stored root hash, and step metadata for each processing phase, recomputing each phase hash from the step metadata, comparing each recomputed phase hash against the corresponding stored phase hash, and reporting a verification failure identifying a step index and a phase identifier of any mismatch.

### Claim 17 (dependent on Claim 9)

The system of Claim 9, wherein the non-bypassable output enforcement layer is further configured to evaluate a decision space data structure for structural contradictions including at least an overlap between an available actions set and a prohibited actions set, and a closed forced-choice condition in which all available actions are also prohibited, and when a repairable contradiction is detected, to generate a repaired decision space data structure by removing from the available actions set each action that also appears in the prohibited actions set.

### Claim 18 (dependent on Claim 9)

The system of Claim 9, wherein the non-bypassable output enforcement layer is further configured, when no candidate output artifact can be approved for delivery, to generate a withhold artifact carrying a deliverable class designation and containing a fixed plain-language statement, and to constrain an internal reason for generating the withhold artifact to values from a predefined enumerated set, preventing user-supplied data from appearing in the internal reason field.

### Claim 19 (dependent on Claim 9)

The system of Claim 9, wherein the decision certificate generator is further configured, before computing the certificate hash, to determine whether a certificate record already exists for the session identifier and, when a prior certificate record exists, to return the prior certificate record without recomputation, implementing an idempotency guarantee, and to return a categorical skip code from a predefined set of skip codes when any pre-condition for certificate generation is not satisfied.

### Claim 20 (dependent on Claim 9)

The system of Claim 9, further comprising a route family registry configured to assign each session to one of a plurality of route families before construction of a phase execution sequence for the session, the assignment being immutable for the session lifetime, and for each route family to store a definition comprising a set of allowed phase categories, a set of hard-excluded phase categories, a required output contract, a fallback policy, and a contamination severity rating, and to enforce that only processing phases belonging to the allowed phase categories of the session's assigned route family may execute.

### Claim 21 (dependent on Claim 20)

The system of Claim 20, wherein the plurality of route families comprises at least a first route family for symbolic and creative analysis, a second route family for decision and ethics analysis, and a fallback route family for personal advisory and reflective guidance, the fallback route family being assigned when no non-fallback route family achieves a confidence threshold and the fallback route family never being the first route family.

### Claim 22 (dependent on Claim 9)

The system of Claim 9, further comprising a deterministic cognition pipeline configured to extract a structured problem model from the user input text string by submitting the user input text string to a large language model and parsing a structured data object from the response, the structured problem model comprising entities, goals, constraints, known facts, unknowns, assumptions, causal links, decision axes, and failure modes, to generate at least two competing hypotheses from the structured problem model, to score each hypothesis on a plurality of scoring dimensions to produce a composite score, to subject each hypothesis to an adversarial test, and to select among the hypotheses by applying a score gap threshold to determine whether a single hypothesis or a meta-conclusion output mode is warranted.

### Claim 23 (dependent on Claim 8)

The method of Claim 8, further comprising authorizing each dynamic route adaptation during session execution by computing a projected phase count after the adaptation and rejecting the adaptation when the projected phase count exceeds the maximum number of large language model calls in the assigned execution budget, thereby preventing route adaptations from violating the governor-assigned budget.

---

---

## ABSTRACT OF THE DISCLOSURE

# Abstract

**Word count: 149 (USPTO maximum is 150).**

A multi-layered artificial intelligence governance and decision analysis system implements a weighted multi-dimensional execution governor classifying user inputs into tiers by length, constraint density, entity count, ambiguity, and domain risk with per-tier execution budgets and synthesis policies; a pre-execution inevitability gate that injects a compressed execution route and activates behavioral exemptions when four structural criteria are satisfied; a non-bypassable output enforcement layer applying a multi-class artifact taxonomy and diagnostic pattern scan; a versioned cryptographic hash chain linking each phase's structured inputs and outputs to all prior phase hashes for retrospective integrity verification; a deterministic cognition pipeline generating competing hypotheses, scoring on multiple dimensions and applying adversarial testing; a tamper-evident decision certificate binding session identity, input hash, constraint tournament data, validated fields, and synthesis output; and a locked route family registry governing per-session phase category eligibility and contamination severity.
