> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **Draft claims for attorney review only. All claims require attorney review, reformulation, and final approval before filing.**

# Independent Claims — RESONANCE Runtime Engine

*All claim numbers are placeholders. Final claim numbering assigned by prosecuting attorney.*

---

## CLAIM 1 (System — Multi-Phase AI Governance)

A computer-implemented system for governing outputs of an artificial intelligence language model, comprising:

one or more processors; and

one or more non-transitory computer-readable media storing instructions that, when executed by the one or more processors, cause the system to perform operations comprising:

receiving user input at a server-side execution system;

classifying the user input by applying a weighted multi-dimensional scoring function over a plurality of input dimensions including at least an input length dimension, a constraint count dimension, an entity count dimension, an ambiguity score dimension, and a domain category dimension to produce a complexity tier from a plurality of defined complexity tiers;

determining an ordered phase sequence based on the complexity tier, wherein each phase in the ordered phase sequence is associated with a classification of either required-enforcement or optional-enhancement in a phase classification store;

executing a plurality of artificial intelligence model calls in sequential order according to the ordered phase sequence, each call producing a phase output;

accumulating a state delta extracted from each phase output into a shared session state object according to an authority-tier field ownership policy, wherein the authority-tier field ownership policy prevents fields written by phases in a first authority tier from being overwritten by phases in a second authority tier;

evaluating, after executing all phases in the ordered phase sequence, a plurality of candidate outputs against an artifact class delivery gate, the gate admitting only outputs classified as deliverable artifact classes and free of internal diagnostic state string patterns; and

translating an internal execution state of the session to a user-facing publication state through a single authorized translation module, wherein no other module in the system is permitted to produce or modify the user-facing publication state after the single authorized translation module executes.

---

## CLAIM 2 (Method — Adaptive Routing)

A computer-implemented method comprising:

receiving, at a server-side execution system, user input submitted by a client device;

applying, by the server-side execution system, a weighted multi-dimensional scoring function to the user input over a plurality of input dimensions, the scoring function producing a complexity tier selected from a plurality of complexity tiers;

determining, based on the complexity tier, an ordered sequence of processing phases, wherein each processing phase is classified as one of: a required-enforcement phase that produces a degraded certification outcome when absent or failed, or an optional-enhancement phase that does not affect certification outcome when absent;

evaluating the user input against a plurality of protected category signals, and when the user input matches at least one protected category signal, applying a minimum complexity floor that prevents assignment to a lowest complexity tier;

executing, for each processing phase in the ordered sequence, an artificial intelligence model call using a prompt constructed from phase-specific instructions and context from prior phase outputs;

extracting a structured state delta from each phase output and accumulating the state delta into a shared session state object, wherein fields written by a first group of processing phases cannot be overwritten by a second group of processing phases executed later in the sequence; and

determining a certification level for the session based at least in part on whether all required-enforcement phases completed without failure.

---

## CLAIM 3 (System — Constraint Selection)

A computer-implemented system for selecting a dominant constraint in an artificial intelligence decision analysis session, comprising:

one or more processors; and

one or more non-transitory computer-readable media storing instructions that, when executed, cause the system to:

submit an extraction prompt to an artificial intelligence language model to produce a plurality of candidate constraint strings from user input and prior artificial intelligence model outputs;

apply a non-constraint filter comprising a set of keyword patterns to remove from the plurality of candidates any string expressing a preference, aspiration, or emotional state rather than a binding external constraint;

apply a proxy expansion mapping to expand at least one remaining candidate from a proxy label to an explicit consequence chain;

normalize the remaining candidates against a semantic cluster mapping to produce cluster representatives, wherein two or more candidates mapping to the same semantic cluster are merged into a single cluster representative;

classify each cluster representative into a constraint category from a ranked constraint category hierarchy comprising at least: a first category ranked highest corresponding to survival-class constraints, and a last category ranked lowest corresponding to opportunity-class constraints;

execute a pairwise elimination tournament using a predefined priority criterion sequence to compare each pair of cluster representatives and produce a tournament winner; and

record a constraint selection trace comprising all candidates, the elimination rounds, the tournament winner, and the selection reason, wherein the constraint selection trace is incorporated into a cryptographic certificate for the session.

---

## CLAIM 4 (Method — Terminal Lockout with Credit Restoration)

A computer-implemented method for terminal lockout of an artificial intelligence execution session, the method comprising:

detecting a governance-triggering condition during execution of a processing phase, the governance-triggering condition indicating that the session has encountered a condition that prevents delivery of a valid output;

classifying the governance-triggering condition as one of a predefined set of breach types based on a triggering rule identifier associated with the condition;

atomically writing a terminal non-deliverable state to a session record in a database such that the session cannot accept further phase execution or state updates;

determining whether the session has consumed a usage token associated with a session credit;

when the usage token has been consumed, restoring the session credit by unmarking the session usage token and, when an invite code credit is associated with the session, decrementing an invite code usage count; and

recording an immutable audit log entry comprising the breach type classification, a triggering phase identifier, and a timestamp.

---

## CLAIM 5 (System — Cryptographic Proof Chain)

A computer-implemented system for producing verifiable execution proof of an artificial intelligence session, comprising:

one or more processors; and

one or more non-transitory computer-readable media storing instructions that, when executed, cause the system to:

compute a first hash value from a session identifier, a hash of a user input, and a serialized constraint selection record for the session;

compute a second hash value from the first hash value and a serialized object comprising validated output fields of the session;

compute a third hash value from the second hash value and a hash of a synthesized output body;

compute a fourth hash value from the third hash value and a serialized validation results object;

compute a fifth hash value from the fourth hash value and a serialized timestamp chain comprising a plurality of session execution timestamps;

store a certificate hash value in a certificate record associated with the session, wherein the certificate hash value is one of the fifth hash value or, when a narration artifact is present, a hash of the fifth hash value concatenated with a serialized narration object; and

respond to a verification request by recomputing the certificate hash value from the same inputs and comparing the recomputed hash value against the stored certificate hash value to produce a verification result.

---

## CLAIM 6 (System — Artifact Class Delivery Gate)

A computer-implemented system for gating delivery of artificial intelligence generated content, comprising:

one or more processors; and

one or more non-transitory computer-readable media storing instructions that, when executed, cause the system to:

assign each candidate output produced by an artificial intelligence synthesis module an artifact class selected from a defined set of artifact classes comprising at least a deliverable-final-answer class, a deliverable-withhold-message class, and a plurality of non-deliverable internal artifact classes;

evaluate each candidate output against a class membership gate that admits only candidate outputs belonging to the deliverable artifact classes;

for candidate outputs admitted by the class membership gate, evaluate each candidate output against a diagnostic leak pattern library comprising a set of patterns matching internal system state strings that are prohibited from appearing in user-facing output, wherein a candidate output matching any pattern in the diagnostic leak pattern library is rejected by the gate; and

when a candidate output fails either the class membership gate or the diagnostic leak pattern evaluation, generate a sanitized withhold output constructed from an enumerated set of reason codes, wherein the sanitized withhold output contains no internal system state labels.

---

## CLAIM 7 (Method — BYOK Baseline Isolation)

A computer-implemented method for reproducible artificial intelligence baseline execution, the method comprising:

receiving from a client device a third-party artificial intelligence provider application programming interface key, the key stored exclusively in client-side session storage of the client device and not transmitted to server-side persistent storage;

executing a first artificial intelligence inference call using the application programming interface key, wherein the first inference call uses no system prompt, uses a provider-default model, and does not apply any multi-phase processing or governance constraints;

constructing a baseline configuration record comprising: a provider identifier, a model identifier for the model used in the first inference call, a first hash of the user input, a second hash computed from an empty string representing the absence of a system prompt, and a maximum token count;

storing the baseline configuration record in association with a session record in a relational database; and

in response to a replay request, executing a second artificial intelligence inference call using the model identifier and maximum token count stored in the baseline configuration record to reproduce the first inference call.

---

## CLAIM 8 (Method — Four-Layer Cognitive Contract)

A computer-implemented method for enforcing cognitive completeness in an artificial intelligence output certification process, the method comprising:

defining four cognitive processing layers as prerequisites for artificial intelligence output certification, comprising: a grounding layer that evaluates whether session claims are grounded in verified or user-stated facts; a knowledge confidence layer that quantifies uncertainty in the session's claims; a consequence simulation layer that models projected consequences of the session's conclusions; and an adversarial challenge layer that generates and evaluates counter-arguments against the session's conclusions;

evaluating the grounding layer and the knowledge confidence layer at a first enforcement point corresponding to entry of each processing phase, wherein failure of either layer at the first enforcement point produces a cognitive blocker record but does not terminate the session;

evaluating all four layers at a second enforcement point corresponding to session completion;

awarding a first certification level when all four layers are present at the second enforcement point;

awarding a second certification level lower than the first when at least one of the consequence simulation layer or the adversarial challenge layer is absent at the second enforcement point; and

recording the specific absent layers in a certification record associated with the session.

---

*[ATTORNEY FLAG: Claims 1-8 represent independent claims only. Each requires dependent claims to be drafted. See `02_dependent_claims_block_A.md` through `05_dependent_claims_combined.md` for draft dependent claim concepts. Claims require full §101/102/103/112 analysis before filing. Consider whether single application or multiple divisional applications is the appropriate filing strategy for this claim set.]*
