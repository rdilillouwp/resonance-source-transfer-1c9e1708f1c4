> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **Draft claims for attorney review only. All claims require attorney review, reformulation, and final approval before filing.**

# Dependent Claims — Blocks A and B

---

## Dependent Claims on CLAIM 1 (System — Multi-Phase AI Governance)

**CLAIM 1-D1:** The system of claim 1, wherein the operations further comprise applying a protected category minimum floor that prevents assignment to a lowest complexity tier when the user input matches at least one protected category signal from a set of protected category signals comprising patterns matching at least one of: identity conflict, trauma, legal analysis, financial analysis, medical analysis, and psychological content.

**CLAIM 1-D2:** The system of claim 1, wherein the authority-tier field ownership policy defines three tiers of field write authority, and wherein the first authority tier comprises processing phases occupying first through sixteenth positions in the ordered phase sequence.

**CLAIM 1-D3:** The system of claim 1, wherein the operations further comprise, when two or more processing phases execute in parallel within a phase group, serializing writes to the shared session state object through a per-session serialization queue to prevent race conditions in the state delta accumulation.

**CLAIM 1-D4:** The system of claim 1, wherein the deliverable artifact classes consist of a deliverable-final-answer class and a deliverable-withhold-message class, and wherein the non-deliverable artifact classes comprise at least an internal enforcement diagnostic class and an audit note class.

**CLAIM 1-D5:** The system of claim 1, wherein the operations further comprise evaluating a plurality of named contradiction rules against a frozen snapshot of all phase outputs after executing all phases in the ordered phase sequence, and blocking delivery when at least one named contradiction rule produces a blocking disposition.

**CLAIM 1-D6:** The system of claim 1-D5, wherein the plurality of named contradiction rules comprises at least: a certificate precondition violation rule, a tier assertion mismatch rule, a constraint inversion rule, a confidence floor violation rule, a tonal register drift rule, and a phase family contamination rule, and wherein the rules are evaluated in a fixed priority order.

**CLAIM 1-D7:** The system of claim 1-D5, wherein, for a repairable named contradiction rule that fires, the operations further comprise re-executing the affected processing phase with stricter prompting parameters, and when the re-executed phase still triggers the rule, escalating the rule disposition from repairable to blocking.

**CLAIM 1-D8:** The system of claim 1, wherein the user-facing publication state is selected from exactly three states consisting of: a certified state, an advisory state, and a withheld state; and wherein the internal execution state is selected from at least four states including at least: a valid-decision state mapping to the certified state, a degraded-decision state mapping to the advisory state, and a hardlocked state mapping to the withheld state.

**CLAIM 1-D9:** The system of claim 1, wherein the operations further comprise generating a cryptographic hash chain for the session, the hash chain computed from a session identifier, a hash of the user input, a constraint selection record, validated output fields, a hash of a synthesized output body, validation results, and session execution timestamps, wherein the hash chain enables a third party to verify the session execution by recomputing the hash chain from the same inputs.

**CLAIM 1-D10:** The system of claim 1, wherein the operations further comprise, when a governance-triggering condition is detected during execution of a processing phase: atomically writing a terminal non-deliverable state to a session record; restoring one or more usage credits consumed by the session; and recording an immutable audit log entry comprising a breach type classification and a triggering phase identifier.

---

## Dependent Claims on CLAIM 2 (Method — Adaptive Routing)

**CLAIM 2-D1:** The method of claim 2, further comprising, when at least one required-enforcement phase fails or is absent, recording a phase degradation event and producing a degraded certification outcome for the session rather than a failed outcome, wherein the degraded certification outcome permits delivery of session output with a reduced certification level.

**CLAIM 2-D2:** The method of claim 2, wherein applying the weighted multi-dimensional scoring function comprises computing a weighted sum over the plurality of input dimensions, wherein the ambiguity score dimension and the domain category dimension together account for at least 40% of the total weight.

**CLAIM 2-D3:** The method of claim 2, further comprising evaluating a structural spine of core entities extracted from each phase output and validating that subsequent phase outputs remain grounded in the extracted entities, wherein failure of the spine validation produces at least one of: a certification downgrade or a governance-triggered lockout.

**CLAIM 2-D4:** The method of claim 2, further comprising compressing the prior phase outputs using a token-budget-aware compression algorithm before constructing the context for each subsequent phase, wherein the compression prioritizes more recent phase outputs over earlier phase outputs.

---

## Dependent Claims on CLAIM 3 (System — Constraint Selection)

**CLAIM 3-D1:** The system of claim 3, wherein the predefined priority criterion sequence comprises at least: non-recoverability, time-sensitivity, dependency impact, systemic cascade, and financial impact, applied in that order, and wherein the ranked constraint category hierarchy serves as the tiebreaker criterion when all other criteria are equal between two compared candidates.

**CLAIM 3-D2:** The system of claim 3, wherein the instructions further cause the system to apply a protected system override that replaces the tournament winner with a next-highest non-protected candidate when the tournament winner is classified as a preference-type constraint from a set of preference-type targets comprising at least: career growth, identity fulfillment, upside opportunity, and preference satisfaction.

**CLAIM 3-D3:** The system of claim 3, wherein the instructions further cause the system to execute the pairwise elimination tournament a plurality of times and verify consistency of the tournament winner across executions, and record a stability result in the constraint selection trace.

**CLAIM 3-D4:** The system of claim 3, wherein the constraint selection trace is incorporated into a cryptographic hash chain for the session, the hash chain computed at least in part from the serialized constraint selection trace, such that the selection process is verifiable by any party with access to the hash chain.

**CLAIM 3-D5:** The system of claim 3, wherein the tournament winner, once determined, is locked in the shared session state object as the dominant constraint and cannot be overwritten by subsequent processing phases, and wherein any attempted overwrite is recorded in an override audit trail.

**CLAIM 3-D6:** The system of claim 3, wherein the ranked constraint category hierarchy comprises exactly six categories ranked in the following order from highest to lowest: survival, dependency, time, irreversibility, structural, and opportunity.
