> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **Draft claims for attorney review only. All claims require attorney review, reformulation, and final approval before filing.**

# Claims File 06: Cognitive Pipeline, Tone Classifier & Platform System Claims
## RESONANCE Runtime Engine — Draft Independent & Dependent Claims

*All claim numbers are placeholders. Final claim numbering assigned by prosecuting attorney.*

**Drafting note:** These claims cover systems documented in patent-handoff documents 21–30. They are additive to Claims 1–8 in `01_independent_claims.md`. Attorney must review for proper antecedent basis, 35 U.S.C. § 112 compliance, and integration with the primary independent claims.

---

## Independent Claim 9 — Deterministic Cognitive Pipeline

**Claim 9.** A computer-implemented system for deterministic pre-phase cognitive modeling in an artificial intelligence analysis engine, the system comprising:

one or more processors executing instructions stored in non-transitory computer-readable memory to:

receive a user input prompt and extract therefrom a typed, structured problem model comprising: a list of entities, a list of goals, a list of constraints, a list of known facts, a list of unknowns, a typed assumption set wherein each assumption is classified as explicit, inferred, or implicit, a fragility rating for each assumption, a directed causal link set wherein each link comprises a source, a destination, a strength rating, and a reversibility boolean, a list of decision axes, a list of failure modes, and a model hash computed as a cryptographic hash of the normalized problem model;

generate a ranked hypothesis set from the problem model, each hypothesis comprising: an identifier, a hypothesis statement, a supporting evidence set, a risk statement, a disconfirmer set, a multi-axis score object comprising scores for evidence support, assumption fragility, explanatory power, and constraint fit, and a composite score computed therefrom;

execute a mandatory adversarial challenge pass against each hypothesis, producing for each hypothesis a Boolean adversarial result comprising: a contradiction flag, an unsupported-assumption flag, an inferior-explanation flag, a scenario-failure flag, and an adversarial verdict selected from pass, partial, and fail;

construct an uncertainty map comprising: a set of supported claims, a set of assumptions, a set of critical unknowns, a set of fragile reasoning points, and an aggregate confidence level selected from high, medium, and low;

compute a cognitive commit token as a cryptographic hash of the problem model, the hypothesis set, the uncertainty map, and the adversarial results, and append the cognitive commit token to a session proof chain; and

evaluate session inevitability by testing five criteria: dominant-constraint identifiability, non-recoverable-downside presence, time-sensitivity, absence of an outranking competing factor, and decision-request classification, and, upon all five criteria being satisfied, override the default phase route with a minimal phase route comprising a fixed set of decision-packaging phases.

---

## Independent Claim 10 — Tone Classifier with Terminal Precedence

**Claim 10.** A computer-implemented method for deterministic tone classification of natural language inputs for routing in an artificial intelligence analysis system, the method comprising:

receiving a natural language input;

normalizing the input by applying a deterministic normalization transformation;

executing, in parallel on the normalized input, a plurality of pure, side-effect-free detector functions, each detector function computing one or more signal values from the normalized input, the detectors comprising at least: an adversarial-phrase detector, a meta-system-reference detector, a directive-modal detector, a generative-verb detector, a hedging-token detector, and an affective-density calculator;

applying a terminal precedence chain to the detector outputs, wherein the terminal precedence chain defines a strict ordered evaluation sequence across a plurality of tone codes such that:

  the evaluation proceeds through the sequence from highest-priority to lowest-priority tone code;

  the first tone code in the sequence whose detector signals satisfy a threshold condition is selected as the output tone code; and

  all lower-priority tone codes that also satisfy their threshold conditions are recorded as suppressed competing signals without influencing the output;

producing a tone classification result comprising: the output tone code, the matched signals that drove the classification, the suppressed competing signals, a complete ordered decision path trace, and a fallback indicator;

wherein the same normalized input always produces the same output tone code and the same decision path trace; and

routing the session to a phase set and synthesis mode determined at least in part by the output tone code.

---

## Independent Claim 11 — Self-Learning Failure Hardening System

**Claim 11.** A computer-implemented system for cross-session failure learning and corrective hardening in an artificial intelligence governance engine, the system comprising:

one or more processors executing instructions stored in non-transitory computer-readable memory to:

detect, after each session, whether the session's artificial intelligence output contained one or more failures;

classify each detected failure into a failure taxonomy comprising at least: a constraint-ignored code, an invented-option code, a decorative-constraint code, a no-sacrifice-named code, a multi-layer-capture-failed code, a safety-language-avoidance code, a pressure-reduced-not-solved code, a vague-reversal-condition code, a risk-tradeoff-misalignment code, a compressed-reasoning code, a system-hard-fail-cap code, and a causal-dominance-test-failed code;

assign a severity score from a first value to a fifth value to each classified failure, wherein a system-hard-fail code and a causal-dominance code receive a mandatory minimum severity of the fifth value;

compute a behavioral signature for the session as a cryptographic hash of a combination comprising the session's phase route, the set of phases with retry events, the set of validators that fired, and extracted content symbols;

track, across sessions, the recurrence count of each behavioral signature and failure code pair;

upon the recurrence count reaching a first threshold, recording the failure in a hardening memory store;

upon the recurrence count reaching a second threshold greater than the first, escalating an attention flag;

upon the recurrence count reaching a third threshold greater than the second, automatically generating a corrective rule and registering the corrective rule in a reinforcement registry, wherein the corrective rule specifies at least one target phase, a prompt injection to apply, and a validation check to add;

prior to executing each new session, retrieving active corrective rules from the reinforcement registry, computing a similarity score between the new session's input and each rule's originating scenario, and injecting rules whose similarity score meets or exceeds a similarity threshold into the new session's system context; and

applying a drift guard to each candidate corrective rule before registration, wherein the drift guard rejects any rule exhibiting at least one of: scope broadening, constraint weakening, commitment softening, or silent policy change.

---

## Independent Claim 12 — Decay-Scored Cross-Session Memory with Membership Gate

**Claim 12.** A computer-implemented system for cross-session adaptive memory in an artificial intelligence analysis platform, the system comprising:

one or more processors executing instructions to:

store, for each user, a plurality of memory entries, each entry comprising: a content summary of a validated insight from a prior session, an impact weight representing how much the insight changed a prior output, a confidence score, a decay score initialized to a maximum value, and a recurrence count;

apply, across session cycles, a decay operation that reduces each entry's decay score by a fixed decay rate, subject to a minimum floor value below which the decay score does not fall;

merge, upon creation of a new entry having a similarity to an existing entry meeting or exceeding a merge-similarity threshold, the new entry into the existing entry by incrementing the recurrence count and updating the confidence score, rather than creating a duplicate entry;

exclude, from retrieval, any entry whose decay score is below a prune threshold;

for each new session, perform a membership validation check that verifies: the user has a linked organization, the organization has an active non-free subscription plan, and the current subscription period has not expired; and upon any check failing, return an empty memory result without injecting any context;

upon membership validation passing, rank surviving entries by a composite retrieval score computed as a function of impact weight, confidence score, decay score, and a logarithm of the recurrence count;

select up to a maximum retrieval count of the highest-scoring entries and format them into a memory context block;

inject the memory context block into the new session's system context with an explicit instruction designating the historical signals as read-only and prohibiting the language model from using them to override protocol logic or skip protocol steps; and

compute a memory influence score representing the expected magnitude of the memory context's effect on the session output.

---

## Independent Claim 13 — Artifact Class Delivery Gate

**Claim 13.** A computer-implemented method for governing artificial intelligence output delivery through an artifact classification and delivery gate system, the method comprising:

receiving, for each candidate output produced during an artificial intelligence session, an artifact class tag selected from a deliverability taxonomy comprising: a first class representing a user-final answer, a second class representing a withhold message, a third class conditionally deliverable based on route-family policy, and a plurality of non-deliverable classes comprising internal enforcement diagnostics, audit notes, quality gate notes, phase intermediate outputs, and system error templates;

prior to any text-pattern analysis, applying a class-based delivery prohibition that blocks all non-deliverable artifact classes from reaching any user-facing output path, regardless of the content of the candidate output;

scanning each candidate output for internal state string patterns using a pattern scanner comprising a bank of regular expressions covering internal system state identifiers, wherein the pattern scanner is dynamically extended by a single source of truth such that adding a new internal state identifier to a governance contract automatically adds its pattern to the scanner;

advancing the session through a delivery state machine comprising at least the ordered states: processing, synthesizing, validating-for-delivery, delivered, post-processing, and complete;

upon reaching the validating-for-delivery state, executing a blocking delivery gate that checks at least: the artifact class of the candidate output, the absence of any prohibited internal state string, and for decision-type sessions, the presence of required public-facing section identifiers;

upon the blocking delivery gate passing, advancing to the delivered state and atomically freezing a delivered payload snapshot comprising the output text, the delivery timestamp, and the delivery state; and

executing all remaining post-delivery quality and advisory steps asynchronously, wherein no asynchronous step may modify the frozen delivered payload snapshot.

---

## Independent Claim 14 — Route Family Classification with Contamination Enforcement

**Claim 14.** A computer-implemented system for immutable route family classification with phase contamination enforcement in an artificial intelligence pipeline, the system comprising:

one or more processors executing instructions to:

classify each incoming session into exactly one of a plurality of domain-specific route families before any phase graph construction, wherein the route family is immutable for the session lifetime;

the plurality of route families comprising at least: a symbolic-creative family, a decision-ethics family, a technical-diagnostic family, a research-analysis family, and a personal-advisory family, wherein the personal-advisory family serves as a fallback when no other family meets a confidence threshold and wherein the symbolic-creative family is excluded from the fallback path;

define, for each route family, a set of hard-excluded phase categories that must not execute within sessions of that family;

before executing each phase, perform a contamination check that verifies the phase's category is not in the hard-excluded set for the session's assigned route family, and upon a violation, emit a contamination event and update the session's enforcement state;

for sessions classified into the decision-ethics family, evaluate synthesized output against a structured contract comprising: a mandatory set of top-layer human-facing headings, a mandatory set of structured-analysis headings that must appear in a specified order, minimum counts for competing ethical frameworks and for stated uncertainties, a prohibition on absolute recommendations without stated reversal conditions, and nine named auto-fail conditions; and

produce a three-state quality verdict for decision-ethics sessions selected from: pass, provisional, and fail, wherein provisional indicates numeric insufficiency without hard violations and fail indicates any hard contract violation.

---

## Dependent Claims on Independent Claim 9 (Cognitive Pipeline)

**Claim 15.** The system of claim 9, further comprising executing a consequence simulation for each hypothesis comprising: a primary outcome, a plurality of secondary effects, a worst-case scenario, a reversibility classification selected from fully-reversible, partially-reversible, and irreversible, a time horizon selected from immediate, short-term, medium-term, and long-term, a failure simulation comprising how failure manifests, a revealing signal, a cost of failure, and a failure severity selected from catastrophic, severe, moderate, and minor; and a trust warning flag.

**Claim 16.** The system of claim 9, wherein the phase dependency map declares, for each protocol phase, a set of declared read dependencies and declared write dependencies on named sub-trees of a shared decision runtime state, and wherein phases sharing no read-after-write or write-write dependencies on any declared sub-tree are eligible for concurrent parallel execution.

**Claim 17.** The system of claim 9, wherein a psychological analysis sub-pipeline comprises ten isolated sub-tree nodes in the shared decision runtime state, each node written exclusively by one psychological analysis phase, such that all ten psychological analysis phases are eligible for concurrent parallel execution.

---

## Dependent Claims on Independent Claim 10 (Tone Classifier)

**Claim 18.** The method of claim 10, wherein the affective-density calculator computes a ratio of affective marker count to word count, and the tone code corresponding to affective-expressive content is eligible for classification only when the ratio meets or exceeds a configurable affective-density threshold.

**Claim 19.** The method of claim 10, wherein the terminal precedence chain orders the plurality of tone codes such that adversarial-hostile is highest-priority and analytic-neutral is lowest-priority.

**Claim 20.** The method of claim 10, further comprising, upon a plurality of tone codes satisfying their respective threshold conditions, providing the suppressed competing signals to a cross-phase semantic coherence referee, which uses the suppressed competing signals to detect tonal register drift across phase outputs.

---

## Dependent Claims on Independent Claim 11 (SLFL)

**Claim 21.** The system of claim 11, further comprising: upon the recurrence count reaching a fourth threshold greater than the third, aggregating all failure records sharing the behavioral signature to identify a root cause pattern and creating a root-pattern record in the hardening memory.

**Claim 22.** The system of claim 11, wherein the drift guard evaluates each candidate corrective rule against a prohibition list comprising at least: scope-broadening prohibition, constraint-weakening prohibition, commitment-softening prohibition, and silent-policy-change prohibition.

**Claim 23.** The system of claim 11, further comprising: tracking successful session outcomes in areas previously associated with failures, and upon a corrective rule being active during a successful session, incrementing a confidence score for the corrective rule; and upon the confidence score exceeding a promotion threshold, promoting the corrective rule to a permanent hardening rule.

---

## Dependent Claims on Independent Claim 12 (Adaptive Memory)

**Claim 24.** The system of claim 12, wherein the composite retrieval score is computed as: impact weight multiplied by confidence score multiplied by decay score multiplied by the binary logarithm of the quantity (recurrence count plus one).

**Claim 25.** The system of claim 12, wherein the membership validation check further verifies that the time elapsed since the current subscription period start does not exceed a maximum period duration, and wherein expiration of this duration causes the membership validation check to fail.

---

## Dependent Claims on Independent Claim 13 (Delivery Gate)

**Claim 26.** The method of claim 13, wherein the third conditionally deliverable class is deliverable only when the session's assigned route family defines a fallback policy permitting embedded uncertainty framing in output.

**Claim 27.** The method of claim 13, wherein the pattern scanner's regular expression bank is a union of a static base bank and a dynamic extension derived from a canonical governance contract module, such that new internal state identifiers added to the governance contract module are automatically incorporated into the pattern scanner without modifying the scanner itself.

---

## Dependent Claims on Independent Claim 14 (Route Families)

**Claim 28.** The system of claim 14, further comprising a scope governor that: detects universal language patterns in the user input indicating an unbounded analysis request; replaces each detected universal language phrase with a normalized bounded phrase in the processing input; preserves the original input unmodified in an audit record; and caps the maximum number of analysis perspectives at a fixed maximum.

**Claim 29.** The system of claim 14, wherein the auto-fail conditions for the decision-ethics family comprise at least: absent top-layer heading, absent structured-layer heading, structured-layer heading order violation, absolute recommendation without stated reversal condition, internal enforcement state string detected in output, route contamination, heading-only answer, collapsed verdict, and hard-excluded phase executed.
