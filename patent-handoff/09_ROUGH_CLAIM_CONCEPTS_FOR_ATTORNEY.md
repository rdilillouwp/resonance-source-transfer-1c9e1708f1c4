> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Rough Claim Concepts — RESONANCE Runtime Engine

*Organized by invention concept. Each block lists a potential independent claim concept followed by potential dependent claim refinements. Attorney should evaluate, reformulate, and consolidate as appropriate.*

---

## CLAIM BLOCK A: Multi-Phase AI Execution Engine with Adaptive Routing

**Independent Claim Concept A1 (System):**
A computer-implemented system for governing outputs of an artificial intelligence language model, the system comprising:
- a routing authority module configured to receive user input, classify the user input by applying a weighted multi-dimensional scoring function over at least input length, constraint count, entity count, ambiguity score, and domain category signals, and to assign a complexity tier from a plurality of complexity tiers and an ordered phase sequence based on the assigned complexity tier;
- a phase orchestration module configured to execute a plurality of AI model calls in sequence according to the assigned ordered phase sequence, wherein each AI model call corresponds to a phase in the sequence and produces a phase output;
- a phase classification store associating each phase with a classification of either required-enforcement or optional-enhancement, wherein a required-enforcement phase that fails or is skipped produces a degraded certification outcome and an optional-enhancement phase that fails or is skipped does not affect the certification outcome;
- a state accumulation module configured to extract a structured state delta from each phase output and merge the state delta into a shared session state object according to an authority-tier field ownership policy; and
- a certification module configured to determine a certification level based at least in part on the phases executed, whether any required-enforcement phases were skipped, and the content of the accumulated session state.

**Dependent Claim Concepts:**
- A2: The system of A1, wherein the routing authority module applies a protected category minimum floor that prevents assignment to the lowest complexity tier when the user input matches any of a set of domain signals including identity conflict, trauma, legal analysis, financial analysis, or psychological content.
- A3: The system of A1, wherein the complexity tier is one of: express, low-depth, standard, or deep, and the ordered phase sequence for the deep tier comprises at least 12 phases.
- A4: The system of A1, wherein the authority-tier field ownership policy defines three tiers of field write authority such that fields written by phases executing in a first tier cannot be overwritten by phases executing in a second or third tier.
- A5: The system of A1, wherein the phase orchestration module executes a first set of phases in parallel within a phase group, and wherein a per-session serialization lock governs concurrent writes to the shared session state object from parallel phase completions.
- A6: The system of A1, further comprising a protected category floor enforcer configured to override the complexity tier assigned by the weighted scoring function when the user input matches at least one protected category signal.

**Independent Claim Concept A7 (Method):**
A computer-implemented method for governing AI language model output comprising:
- receiving user input at a server-side execution system;
- applying a weighted multi-dimensional classification to the user input to assign a complexity tier from a plurality of complexity tiers;
- determining an ordered sequence of processing phases based on the complexity tier, wherein each phase is classified as either required-enforcement or optional-enhancement;
- executing each processing phase in sequence by submitting a prompt to an AI language model and receiving a phase output;
- extracting a state delta from each phase output and accumulating the state delta into a shared session state with authority-tier field ownership enforcement;
- determining a certification level for the session based at least on whether all required-enforcement phases executed successfully; and
- delivering a certified output when all required-enforcement phases passed, or a degraded output when at least one required-enforcement phase failed or was skipped.

---

## CLAIM BLOCK B: Deterministic Dominant Constraint Selection

**Independent Claim Concept B1 (Method):**
A computer-implemented method for selecting a dominant constraint from an AI language model session comprising:
- extracting a plurality of constraint candidates from AI-generated content using a language model call;
- filtering the plurality of constraint candidates by removing candidates matching a set of non-constraint keyword patterns, wherein the non-constraint keyword patterns identify preferences, aspirations, or emotional states rather than binding external constraints;
- expanding at least one proxy label among the remaining candidates to an explicit consequence chain using a proxy expansion mapping;
- normalizing candidates against a semantic cluster mapping to merge synonymous constraints into cluster representatives;
- classifying each remaining candidate into a constraint category from a ranked set of constraint categories comprising at least: survival, dependency, time, irreversibility, structural, and opportunity, wherein the categories are ranked in descending order of constraint severity;
- executing a pairwise elimination tournament using a predefined criterion order to compare each pair of candidate constraints, wherein the first criterion on which the pair differs determines the winner; and
- recording the result of every elimination round in a constraint selection trace that is persisted and incorporated into a cryptographic certificate for the session.

**Dependent Claim Concepts:**
- B2: The method of B1, wherein the pairwise criterion order comprises at least: non-recoverability, time-sensitivity, dependency impact, systemic cascade, and financial impact.
- B3: The method of B1, further comprising applying a protected system override that replaces a tournament winner with the next-highest non-protected candidate when the tournament winner matches a set of preference-type override targets.
- B4: The method of B1, further comprising executing the tournament a plurality of times and verifying consistency of the dominant constraint selection across executions.
- B5: The method of B1, wherein the dominant constraint, once selected, is locked in the shared session state and cannot be overwritten by subsequent processing phases.
- B6: The method of B1, wherein the constraint selection trace comprises: all candidate constraints, the elimination rounds, the final dominant constraint, the selection reason, a collapse risk flag, and a stability result.

**Independent Claim Concept B7 (System):**
A system for deterministic constraint selection in AI decision sessions, the system comprising:
- an extraction module configured to extract constraint candidates from AI-generated text;
- a normalization module configured to filter non-constraints, expand proxy labels, and cluster synonymous candidates;
- a classification module configured to assign each candidate a category from a ranked constraint category hierarchy;
- a tournament engine configured to execute a pairwise elimination tournament using a predefined priority criterion sequence; and
- a trace recorder configured to record the full elimination history as a structured, machine-readable audit trail.

---

## CLAIM BLOCK C: Hardlock Orchestration with Credit Restoration

**Independent Claim Concept C1 (Method):**
A computer-implemented method for terminal lockout of an AI execution session comprising:
- detecting a governance-triggering condition during a phase execution step;
- classifying the triggering condition as one of a set of breach types;
- atomically transitioning the session to a terminal lockout state, wherein the session cannot accept further phase execution or state updates;
- attempting to restore one or more usage credits consumed by the session, comprising:
  - checking whether the session has been previously marked as having consumed a usage token;
  - if marked as consumed, unmarking the session usage token;
  - if an invite code credit was consumed, decrementing the invite code usage count;
- recording an immutable audit log entry comprising the breach type, the triggering phase identifier, the triggering reason, and a timestamp; and
- presenting a sanitized, user-facing reason description that contains no internal system state labels.

**Dependent Claim Concepts:**
- C2: The method of C1, further comprising an administrator override step comprising receiving a justification, computing a cryptographic hash from the session identifier, justification, override initiator identifier, and timestamp, recording the hash in an audit log with a critical severity designation, and transitioning the session back to an active execution state.
- C3: The method of C1, wherein the breach types comprise at least: symbolic contamination, section violation, legal safety failure, and generic hardlock condition.
- C4: The method of C1, wherein atomically transitioning the session comprises writing the terminal state, the final status, and the output status in a single database transaction that cannot be partially committed.

---

## CLAIM BLOCK D: Cryptographic Execution Proof Chain

**Independent Claim Concept D1 (System):**
A computer-implemented system for producing verifiable execution proof of an AI session comprising:
- a hash computation module configured to compute a cryptographic hash for each phase executed in the session, wherein each phase hash is computed from the phase identifier, the phase input, prior phase context, the AI provider identifier, and a timestamp;
- a chain assembly module configured to assemble a multi-step hash chain by sequentially computing: a first hash from session identity and input parameters, a second hash from the first hash and validated output fields, a third hash from the second hash and the output body, a fourth hash from the third hash and validation results, and a fifth hash from the fourth hash and execution timestamps;
- a certificate persistence module configured to store the resulting hash chain in association with the session record; and
- a verification module configured to receive the session inputs and recompute the hash chain to verify that the stored hash matches the recomputed value.

**Dependent Claim Concepts:**
- D2: The system of D1, further comprising a replay module configured to re-execute the baseline AI call using a recorded configuration comprising the AI model identifier, a hash of the user input, a hash of the system prompt, temperature setting, and maximum token count, thereby enabling identical reproduction of the baseline execution.
- D3: The system of D1, wherein the hash chain is extended by an additional step when a narration artifact is present, wherein the extended hash is computed from the fifth hash and the narration artifact content.
- D4: The system of D1, wherein the certificate is exportable as a self-contained document comprising all inputs required for hash chain verification by a party other than the system operator.
- D5: The system of D1, wherein the certificate includes a trust class designation of either certified or degraded, wherein the degraded designation indicates that at least one required cognitive processing layer was absent during the session.

---

## CLAIM BLOCK E: Four-Layer Cognitive Contract

**Independent Claim Concept E1 (Method):**
A computer-implemented method for enforcing cognitive completeness in an AI output certification process comprising:
- defining four cognitive processing layers as prerequisites for AI output certification, the layers comprising: a grounding layer, a knowledge confidence layer, a consequence simulation layer, and an adversarial challenge layer;
- evaluating each layer at a first enforcement point corresponding to the beginning of a processing phase, wherein the grounding layer and the knowledge confidence layer are required to be present and the consequence simulation layer and the adversarial challenge layer are deferred;
- evaluating each layer at a second enforcement point corresponding to session completion, wherein all four layers are required to be present for full certification;
- awarding a first certification level when all four layers are present at the second enforcement point;
- awarding a second certification level, lower than the first, when at least one required layer is absent at the second enforcement point; and
- recording the specific absent layers in the certification record.

**Dependent Claim Concepts:**
- E2: The method of E1, wherein the adversarial challenge layer comprises generating a strongest-possible counter-argument against the session's own conclusions, and wherein a determination that the counter-argument successfully lands causes the certification level to be set to the second certification level regardless of other layer results.
- E3: The method of E1, wherein the route-family-aware layer requirements differ by input type such that a factual lookup input type has lighter layer requirements than a decision-type input type.
- E4: The method of E1, wherein the grounding layer comprises classifying each claim in the session output as one of: verified fact, inferred, assumption, or speculative, and computing a grounding coverage ratio from the count of verified-fact critical claims versus total critical claims.

---

## CLAIM BLOCK F: Cross-Phase Contradiction Detection

**Independent Claim Concept F1 (Method):**
A computer-implemented method for detecting and resolving cross-phase contradictions in a multi-phase AI execution session comprising:
- after completing all processing phases, constructing a frozen evaluation context comprising the outputs of all executed phases;
- evaluating the frozen evaluation context against a plurality of named contradiction rules in a fixed priority order, each rule having an assigned severity level of either blocking or repairable;
- for each blocking rule that fires, assigning a disposition of blocked to the firing instance;
- for each repairable rule that fires, re-executing the affected processing phase with stricter constraints, and assigning a disposition of repaired if the re-execution does not re-trigger the rule, or escalated and then blocked if the re-execution re-triggers the rule;
- when multiple blocking violations exist, designating one as dispositive and marking others as superseded;
- blocking delivery and suppressing cryptographic certification when at least one blocking violation has a disposition of blocked; and
- recording the disposition of each rule evaluation in a structured, machine-readable audit trail.

**Dependent Claim Concepts:**
- F2: The method of F1, wherein the plurality of named rules comprises at least: a certificate precondition violation rule, a tier assertion mismatch rule, a constraint inversion rule, a confidence floor violation rule, a tonal register drift rule, and a phase family contamination rule.
- F3: The method of F1, wherein a confidence floor violation rule is demoted from blocking to advisory when an inevitable decision mode is active for the session.

---

## CLAIM BLOCK G: Artifact Class Delivery Gate

**Independent Claim Concept G1 (System):**
A computer-implemented system for gating delivery of AI-generated content comprising:
- an artifact classification module configured to assign each candidate output an artifact class from a set of defined artifact classes, wherein the set includes at least: a deliverable-final-answer class, a deliverable-withhold-message class, and a plurality of non-deliverable internal classes;
- a class membership gate configured to allow only outputs belonging to the deliverable artifact classes to proceed to user delivery;
- a diagnostic leak scan module configured to scan candidate outputs for patterns matching a set of internal diagnostic state strings, wherein detection of any matching pattern causes the output to be rejected by the gate; and
- a sanitized withhold generator configured to produce a deliverable withhold-message output when a candidate output fails the class membership gate or the diagnostic leak scan, wherein the withhold message is constructed from an enumerated set of reason codes and contains no internal system state labels.

**Dependent Claim Concepts:**
- G2: The system of G1, wherein the non-deliverable internal classes comprise at least: an internal enforcement diagnostic class, an audit note class, a quality gate note class, and a phase intermediate class.
- G3: The system of G1, wherein the route-family-aware gate additionally admits a partial-answer class for route families with permissive fallback policies.

---

## CLAIM BLOCK H: Publication State Translation Chokepoint

**Independent Claim Concept H1 (System):**
A computer-implemented system for translating AI execution state to a user-facing publication state comprising:
- an internal state store maintaining a session execution state selected from a first set of states comprising at least four states;
- a single translation module configured to evaluate the session execution state and produce a user-facing publication state selected from a second set of states comprising exactly three states, wherein the second set comprises: a certified state, an advisory state, and a withheld state;
- a governance constraint enforcing that only the single translation module may produce or modify the user-facing publication state after terminal evaluation; and
- a field governance module configured to govern all user-visible session fields in a single pass, comprising the publication state, a synthesis output body, a confidence level, and a certification result field.

**Dependent Claim Concepts:**
- H2: The system of H1, wherein the four internal states comprise: valid decision, degraded decision, failed, and hardlocked, and the translation maps valid decision to certified, degraded decision to advisory, and both failed and hardlocked to withheld.
- H3: The system of H1, further comprising a canonical tuple preservation module that prevents any recovery or rescue path from upgrading a previously decided publication state to a higher certification level.
- H4: The system of H1, wherein a structural integrity score threshold below a defined minimum prevents the certified state from being assigned regardless of other session fields.

---

## CLAIM BLOCK I: BYOK Baseline Isolation

**Independent Claim Concept I1 (Method):**
A computer-implemented method for producing a reproducible AI baseline comparison comprising:
- receiving from a user a third-party AI provider API key;
- storing the API key exclusively in a client-side session storage mechanism such that the key is never transmitted to or stored in server-side persistent storage;
- executing a single AI inference call using the user-supplied API key, wherein the inference call uses no system prompt, uses a provider-default AI model, and does not apply any multi-phase processing or governance constraints;
- recording a baseline configuration comprising: the AI model identifier used, a cryptographic hash of the user input, a cryptographic hash of an empty system prompt, a temperature sentinel indicating provider-default temperature, and a maximum token count;
- persisting the baseline configuration in association with the session record; and
- when a replay request is received, executing a new AI inference call using the recorded baseline configuration values to reproduce the original baseline execution.

**Dependent Claim Concepts:**
- I2: The method of I1, wherein a sandboxed execution path handles the user-supplied API key call such that an error in the user-supplied key call cannot affect the governed protocol execution path.
- I3: The method of I1, further comprising presenting the output of the baseline execution and the output of the governed protocol execution side-by-side to the user for direct comparison.

---

## CLAIM BLOCK J: Emergent Behavior Detection

**Independent Claim Concept J1 (System):**
A computer-implemented system for detecting novel behavioral patterns in AI execution sessions comprising:
- a behavioral signature module configured to compute a deterministic hash from the phase route executed, the set of phases that required retry, the validators fired during execution, and symbols extracted during a defined phase, wherein the deterministic hash identifies a behavioral signature for the session;
- a pattern registry configured to store previously observed behavioral signatures and their associated metadata;
- a classification module configured to classify a new behavioral signature into a detection class from a plurality of detection classes and a registry bucket from a plurality of registry buckets based on characteristics of the execution session;
- a recurrence tracker configured to increment a recurrence count for each behavioral signature observed in multiple sessions; and
- a containment evaluator configured to assign a containment flag to behavioral signatures that exceed a defined user-dependency threshold or recurrence threshold, indicating that the behavior is concentrated in a small number of user sessions and may represent a concerning execution pattern.

---

*[ATTORNEY FLAG: The following claim areas have been identified as potentially protectable but have not been drafted in detail: (1) Synthesis normalization with canonical field mapping; (2) Session state machine canonical tuple enforcement at storage boundary; (3) Non-disclosure runtime layer; (4) Adaptive memory with decay scoring and membership gating; (5) Deterministic cognition 9-step pipeline; (6) Inter-phase semantic coherence checking; (7) Phase reuse cache with content-addressable keys; (8) Spine integrity entity grounding validation. Each warrants evaluation for independent claim treatment.]*
