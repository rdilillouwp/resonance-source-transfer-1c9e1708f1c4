> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **Draft claims for attorney review only. All claims require attorney review, reformulation, and final approval before filing.**

# Dependent Claims — Blocks C and D

---

## Dependent Claims on CLAIM 4 (Method — Terminal Lockout with Credit Restoration)

**CLAIM 4-D1:** The method of claim 4, wherein atomically writing the terminal non-deliverable state comprises writing a session status field, a final status field, and an output status field in a single database transaction that cannot be partially committed, wherein the single database transaction prevents a partial-state condition in which the session status reflects the terminal state but the final status or output status does not.

**CLAIM 4-D2:** The method of claim 4, wherein determining whether the session has consumed a usage token comprises querying an audit log for any prior credit restoration event for the session, and when a prior credit restoration event exists, skipping the credit restoration step to prevent double restoration.

**CLAIM 4-D3:** The method of claim 4, further comprising:
receiving, from an authorized administrator, a justification string and an override-by identifier;
computing a cryptographic hash from the session identifier, the justification string, the override-by identifier, and a current timestamp;
recording the cryptographic hash, justification string, override-by identifier, and timestamp in an audit log entry with a critical severity designation; and
transitioning the session from the terminal non-deliverable state to an active execution state at the phase index at which the terminal state was triggered.

**CLAIM 4-D4:** The method of claim 4, wherein the predefined set of breach types comprises at least: a symbolic contamination type corresponding to a symbolic validator rule, a section violation type corresponding to a forbidden pattern rule, a legal safety failure type corresponding to a legal safety validator rule, and a generic hardlock condition type for all other rules.

**CLAIM 4-D5:** The method of claim 4, wherein recording the immutable audit log entry further comprises including an optional hash of the prompt that triggered the governance-triggering condition when the prompt is available, and wherein the audit log entry cannot be modified or deleted after creation.

**CLAIM 4-D6:** The method of claim 4, wherein restoring the session credit further comprises, when the session is associated with an invite code identifier, decrementing a usage count associated with the invite code identifier to restore the invite code credit for reuse.

---

## Dependent Claims on CLAIM 5 (System — Cryptographic Proof Chain)

**CLAIM 5-D1:** The system of claim 5, wherein the validated output fields comprise at least: a final decision field, a primary risk field, a reasoning field, a reversal condition field, a next action field, and a confidence score field.

**CLAIM 5-D2:** The system of claim 5, wherein the serialized constraint selection record comprises a constraint selection trace recording all candidate constraints evaluated during the session, the elimination rounds of the pairwise elimination tournament, the dominant constraint selected, and the selection reason.

**CLAIM 5-D3:** The system of claim 5, wherein the instructions further cause the system to:
determine a trust class for the certificate as one of a first trust class indicating full certification or a second trust class indicating degraded certification based on whether at least one required cognitive processing layer was absent during the session; and
include the trust class in the certificate record.

**CLAIM 5-D4:** The system of claim 5, wherein the instructions further cause the system to:
render the certificate record as a self-contained document comprising all data required for third-party hash chain verification by a party without access to the system's database; and
present the self-contained document to a user as a downloadable artifact.

**CLAIM 5-D5:** The system of claim 5, wherein the instructions further cause the system to include, in the certificate record, a baseline configuration record for a baseline artificial intelligence inference call associated with the session, the baseline configuration record comprising a hash of the user input, a hash of an empty system prompt confirming no system prompt was used in the baseline call, a model identifier, and a maximum token count, enabling independent reproduction of the baseline call.

**CLAIM 5-D6:** The system of claim 5, wherein the verification request is received from a third party without access to the system's internal data, and wherein the self-contained document alone provides sufficient information for the third party to recompute the certificate hash value and verify the result.

**CLAIM 5-D7:** The system of claim 5, wherein the session execution timestamps in the serialized timestamp chain comprise at least: a session creation timestamp, a phases completed timestamp, a constraint selection locked timestamp, a synthesis completed timestamp, and a certificate generated timestamp.

**CLAIM 5-D8:** The system of claim 5, wherein the instructions further cause the system to evaluate certificate generation eligibility before computing the hash chain, and skip hash chain computation when at least one of the following conditions is met: the internal terminal state is not a valid-decision state, a post-analysis contradiction referee has issued a withhold action, decision validation results are absent, or structural validators have not passed.
