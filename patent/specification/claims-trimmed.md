> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# RESONANCE Protocol — Trimmed Claim Set (23 Claims, 6 Independents)

**Filing strategy.** This claim set is drafted with statutory-class coverage (method + system + computer-readable medium) for both Category A (May 2025 provisional priority) and Category B (utility filing-date priority) subject matter. It modestly exceeds the USPTO base-fee envelope (3 excess total claims at ~$20/each micro entity, and 3 excess independent claims at ~$120/each micro entity) to ensure each priority date is protected against the specific statutory-class bars that examiners frequently apply (e.g., a §101 rejection of a system claim that the same recitation in method or CRM form may survive). Total expected added fees ≈ $420 micro — see `patent/filing/FEE_CALCULATION.md`. No multiple-dependent claims are used.

**Priority structure (Category A first, as Cat-A claims carry the earlier May 12, 2025 priority date and are accordingly placed at the top of the claim set).**

- **Independent Claim 1** (method), **Claim 2** (system), and **Claim 3** (computer-readable medium) cover the original provisional architecture (Category A — May 12, 2025 priority date under 35 USC 119(e)): multi-phase recursive processing engine, phase-family classification, Section 0 enforcement, validator/hardlock/retry/audit pattern, identity tier classification, legal risk tier classification, and dominant-constraint output selection as disclosed in provisional 63/804,085. Claims 4–7 are dependents on Claim 2.
- **Independent Claim 8** (method), **Claim 9** (system), and **Claim 10** (computer-readable medium) cover the post-provisional architecture (Category B subject matter — utility filing date priority): Execution Governor, Inevitable Decision Mode (IDM) Gate, ADES Containment, Hash-Chain Step Integrity, Decision Certificate Generation, and Route Family Registry. Claims 11–22 are dependents on Claim 9; Claim 23 is a dependent on Claim 8.
- All dependent claims inherit the priority date of their independent base claim.

**The full 50-claim broader set is preserved at `patent/specification/claims-full-50.md`** for attorney consideration. The attorney may elect to substitute the broader set and pay the higher excess-claim fees if doing so materially improves coverage in their judgment.

---

## CLAIMS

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

### Claim 24 (dependent on Claim 9) — Claim extraction and cross-source arbitration

The system of Claim 9, wherein the non-bypassable output enforcement layer is composed in series with a truth integrity arbitration layer interposed between source selection and final serialization of the externally observable response, the truth integrity arbitration layer being configured to collect every viable candidate output body produced by an upstream synthesis source, an upstream baseline source, and an upstream advisory-recovery source, to extract from each candidate output body a structured set of normalized factual claims by way of a deterministic tokenization, stopword filter, and core-conclusion offset comparison, and to pair candidates by core conclusion using a token-set Jaccard similarity threshold combined with a subject-plus-verb fallback predicate that is polarity-guarded against negation tokens, said cross-source arbitration being performed without invocation of any large language model.

### Claim 25 (dependent on Claim 24) — Consensus scoring and contradiction detection

The system of Claim 24, wherein the truth integrity arbitration layer is further configured to compute a consensus score equal to a size of a largest agreeing claim cluster divided by a count of viable candidates and to assign an agreement type from a fixed enumerated set comprising at least a strong agreement type, a partial agreement type, and a none agreement type, the strong agreement type being assigned only when the consensus score equals or exceeds a first locked threshold and the partial agreement type being assigned only when the consensus score equals or exceeds a second locked threshold less than the first locked threshold, and to detect cross-candidate contradictions by identifying matched-subject claim pairs whose verb polarity is opposed by addition or removal of a negation token from a fixed set of negation tokens, each detected contradiction being counted in a contradiction tally that is exposed in the layer's emitted metadata record.

### Claim 26 (dependent on Claim 24) — Evidence-to-confidence binding

The system of Claim 24, wherein the truth integrity arbitration layer is further configured to bind an externally observable confidence assignment to the presence of corroborating evidence across viable candidate output bodies such that a high confidence assignment is permitted only when the agreement type is the strong agreement type or the partial agreement type and the count of viable candidates is at least two, and wherein when only a single viable candidate exists the layer is configured to cap the externally observable posture at a useful-but-conditional posture and to force the externally observable confidence to a low confidence value, the binding being enforced as a non-bypassable rule of the layer such that the source-priority ladder alone cannot raise the confidence assignment.

### Claim 27 (dependent on Claim 24) — Repair-integrity check and fallback ladder

The system of Claim 24, wherein the truth integrity arbitration layer is further configured to perform a per-candidate repair-integrity check that compares a pre-repair body of the candidate to a post-repair body of the candidate using the same deterministic claim-overlap engine and to declare repair drift when a Jaccard overlap of normalized core-conclusion tokens between the pre-repair body and the post-repair body falls below a locked drift threshold or when a contradiction is introduced between the pre-repair body and the post-repair body by addition or removal of a negation token, and wherein when repair drift is declared on a selected candidate the layer is configured to fall through to a next candidate in a locked fallback order comprising the synthesis source followed by the baseline source followed by the advisory-recovery source, each candidate being evaluated at most once.

### Claim 28 (dependent on Claim 24) — Withhold-as-truth-protection envelope

The system of Claim 24, wherein the truth integrity arbitration layer is further configured to emit, when no viable candidate output body survives the cross-source arbitration, the consensus scoring, the evidence-to-confidence binding, or the repair-integrity check, a withhold response artifact whose body is the canonical no-usable-answer envelope text exported by a shared source-precedence module of the system and whose externally observable posture is fixed to a not-enough-signal posture and whose externally observable confidence is fixed to a none confidence value, the withhold response artifact being treated by the system as a deliverable artifact such that the system never emits a fabricated body in place of an unsupported claim.

### Claim 29 (dependent on Claim 24) — Non-bypassable execution of the arbitration layer

The system of Claim 24, wherein the truth integrity arbitration layer is invoked from exactly one call site in the public response builder, the call site being on a single execution path that every public response of the system must traverse before serialization, the layer being configured such that no environment flag, no per-session override, and no alternate code path may skip the layer, and the layer further being configured to emit a locked metadata record naming the surviving claim cluster, the chosen source, the agreement type, the consensus score, the coherence score, the contradiction count, a confidence-adjusted flag, a fallback-used flag, a withheld flag, and a repair-drift-rejected flag, the externally observable posture and confidence of every public response being derived from the surviving claim cluster and never from the source-priority ladder alone.

---

## Claim Count Summary

| Type | Count |
|---|---|
| Independent claims | 6 (Claims 1, 2, 3, 8, 9, 10) |
| Dependent claims | 23 (Claims 4–7 on Cat-A System; Claims 11–22 on Cat-B System; Claim 23 on Cat-B Method; Claims 24–29 on Cat-B System — truth integrity arbitration layer cluster) |
| **Total claims** | **29** |
| Multiple-dependent claims | 0 |
| Excess total claims (over 20) | 4 |
| Excess independent claims (over 3) | 3 |
| Estimated USPTO excess-claim fees, micro entity (VERIFY) | ≈ $80 (excess total) + ≈ $360 (excess indep) = **≈ $440** |

## Priority Date Mapping

| Claims | Priority date | Subject matter |
|---|---|---|
| 1–7 | May 12, 2025 (Category A — provisional 63/804,085 under 35 USC 119(e)) | Multi-phase recursive engine, locked phase chain, phase-family taxonomy, Section 0 / structural-deviation enforcement, validator-hardlock-retry-audit pattern, identity tier classification, legal risk tier classification, dominant-constraint output selection, resonance convergence, symbolic-tonal context propagation — covered in method (1), system (2), CRM (3) statutory classes |
| 8–23 | Utility filing date (Category B) | Execution Governor, IDM Gate, Hash-Chain Step Integrity, ADES Non-Bypassable Output Enforcement Layer (fixed precedence: categorical class block first, pattern scan second), Decision Certificate Generation, Route Family Registry, Deterministic Cognition Pipeline — covered in method (8), system (9), CRM (10) statutory classes |
