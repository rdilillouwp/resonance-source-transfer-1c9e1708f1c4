> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **Draft claims for attorney review only. All claims require attorney review, reformulation, and final approval before filing.**

# CLAIMS

## INDEPENDENT CLAIM 1

1. A computer-implemented method for governing artificial intelligence output generation, the method comprising:
receiving, by a server-side execution governance system, a user input;
classifying, by an execution governor of the governance system, the user input into a complexity tier;
selecting, based on the complexity tier, a sequential execution route comprising a plurality of processing phases ordered according to a phase dependency map;
for each processing phase in the sequential execution route, executing the processing phase to produce a phase output and evaluating the phase output against a phase-specific validation gate, wherein a subsequent processing phase in the sequential execution route does not begin until a preceding processing phase has produced a phase output that satisfies the preceding processing phase's validation gate;
upon failure of a required processing phase to satisfy its validation gate within a defined retry threshold, triggering, by a hardlock terminal authority of the governance system, a terminal halt that prevents further artificial intelligence output generation for a session associated with the user input;
classifying, based on evidence signals derived from the plurality of processing phases, an output confidence of the governance system into one of a plurality of confidence bands, wherein each confidence band corresponds to a distinct set of output publication permissions; and
filtering a synthesized output through a pre-publication gate that prevents internally-designated invalid content from appearing in any publicly delivered output.

## INDEPENDENT CLAIM 2

2. The method of claim 1, wherein triggering the terminal halt comprises:
assigning an enumerated canonical code to the terminal halt, the enumerated canonical code identifying a specific failure reason;
setting a terminal-state-locked flag in a session record associated with the user input, the terminal-state-locked flag preventing any further modifications to the session record including modifications attempted through any authorization path; and
writing an immutable audit log entry recording the enumerated canonical code, a timestamp, and a session identifier.

## INDEPENDENT CLAIM 3

3. The method of claim 2, further comprising:
maintaining an administrative override permission matrix mapping each enumerated canonical code to a corresponding override authorization level; and
permitting an administrative override of the terminal halt only upon verification that an administrator holds the override authorization level corresponding to the assigned enumerated canonical code.

## INDEPENDENT CLAIM 4

4. The method of claim 1, further comprising:
injecting, at session initiation and without per-call reactivation, a non-disclosure instruction layer into every artificial intelligence model call associated with the session, the non-disclosure instruction layer defining a set of permitted disclosures comprising evidence that internal processing occurred and a set of prohibited disclosures comprising explanation of how the internal processing occurred;
enforcing a mandatory abstraction rule wherein the artificial intelligence is required to substitute outcome-describing language whenever the artificial intelligence is about to produce mechanism-describing language; and
enforcing a non-reconstruction standard wherein no output produced by the artificial intelligence contains sufficient detail to enable reconstruction of the governance system's internal processing architecture by a reader of the output.

## INDEPENDENT CLAIM 5

5. The method of claim 4, further comprising:
inspecting, by a prompt inspector, each user input before submission to an artificial intelligence model to detect a protocol-extraction attempt comprising at least one of a self-referential query about the governance system, an instruction to reveal internal processing steps, or a recursive restart command; and
upon detection of a protocol-extraction attempt, routing the artificial intelligence model call to a meta-handling path that produces a response using only the set of permitted disclosures, without producing any content from the set of prohibited disclosures.

## INDEPENDENT CLAIM 6

6. A computer-implemented system for cryptographic verification of artificial intelligence output provenance, the system comprising one or more processors and one or more non-transitory computer-readable media storing instructions that, when executed by the one or more processors, cause the one or more processors to perform operations comprising:
for each processing phase in a multi-phase artificial intelligence processing pipeline, computing a step hash by applying a cryptographic hash function to a combination of a phase output of the processing phase and a step hash of an immediately preceding processing phase, thereby forming a tamper-evident hash chain in which each step hash is dependent on all preceding step hashes;
upon completion of all processing phases, generating a decision proof object comprising an input hash computed as a cryptographic hash of a normalized user input, a reasoning fingerprint computed as a cryptographic hash of normalized reasoning text produced during the processing phases, a constraint map recording all constraint identifiers and their resolved values, an ordered execution path listing all processing phase identifiers in execution order, model parameters used during execution, a decision state snapshot, and a proof version identifier;
computing an execution hash as a cryptographic hash of all fields of the decision proof object arranged in a canonical sorted-key order that is invariant to key insertion order;
computing a proof signature as an HMAC of the execution hash using a server-held secret key; and
providing a verification function configured to recompute the execution hash from the fields of the decision proof object, validate the proof signature using the server-held secret key, and report any field-level discrepancy as a structured mismatch record.

## INDEPENDENT CLAIM 7

7. The system of claim 6, wherein the decision proof object further comprises a replay object embedding the input hash within the ordered execution path, and wherein the verification function is further configured to confirm that the input hash embedded in the replay object matches the input hash at the top level of the decision proof object, thereby detecting input substitution attacks.

## INDEPENDENT CLAIM 8

8. The system of claim 6, wherein the proof version identifier identifies one of a plurality of versioned proof schema definitions, each versioned proof schema definition specifying a distinct set of fields to be included in the execution hash computation, and wherein the verification function applies the execution hash computation algorithm corresponding to the proof version identifier present in a proof being verified.

## INDEPENDENT CLAIM 9

9. A computer-implemented method for forward-looking epistemic accountability in artificial intelligence output, the method comprising:
extracting, from a synthesized artificial intelligence output, one or more conditional predictions, each conditional prediction comprising a stated condition, a predicted impact associated with the stated condition, and a time-bounded evaluation window;
validating each extracted conditional prediction for falsifiability by requiring that the stated condition be empirically observable and non-vague, that the predicted impact be specific rather than generic, and that the time-bounded evaluation window be parseable to a definite future date;
for each conditional prediction that satisfies the falsifiability validation, storing a falsifiability record comprising the stated condition, the predicted impact, an evaluation-due timestamp derived from the time-bounded evaluation window, and a content hash of the conditional prediction computed to prevent duplicate enrollment;
after the evaluation-due timestamp of a stored falsifiability record has passed, resolving the falsifiability record to one of a HELD resolution, a FALSIFIED resolution, or an INCONCLUSIVE resolution, wherein the INCONCLUSIVE resolution is applied when no confirming or refuting signal is available from internal sources, and wherein the method does not fabricate a HELD or FALSIFIED resolution in the absence of a confirming or refuting signal; and
providing resolved resolutions to a calibration system configured to adjust parameters of the artificial intelligence output governance system to improve future output quality.

## INDEPENDENT CLAIM 10

10. The method of claim 9, wherein the step of extracting, validating, and storing the falsifiability record is performed in a non-blocking manner such that a failure of the extracting, validating, or storing step does not prevent publication of the synthesized artificial intelligence output from which the conditional prediction was extracted.

## INDEPENDENT CLAIM CLAIM 11

11. A computer-implemented method for governing artificial intelligence output confidence classification, the method comprising:
computing, from a plurality of evidence signals associated with a processing session, a multi-band confidence classification of an artificial intelligence output, the plurality of evidence signals comprising at least a grounding coverage ratio representing a share of decision-relevant claims having verified grounding, a strong grounding ratio representing a share of claims having verified or user-stated grounding, a count of verification failures, a count of critical unverified claims, a contradiction severity classification, a count of missing critical inputs, a conclusion stability classification, and an external evidence availability flag;
assigning the multi-band confidence classification to one of a strong band, a qualified band, or a low band, wherein the strong band requires a strong grounding ratio above a first threshold, no blocking contradictions, a stable conclusion classification, no critical unverified claims, and no missing external evidence;
determining output publication permissions based on the assigned band, wherein the strong band permits certified publication, the qualified band permits advisory publication with explicit uncertainty caveats, and the low band withholds publication;
detecting whether the low band assignment is caused by structural evidence insufficiency rather than a safety or content-policy concern;
detecting whether the user input has a decision shape comprising at least one of a binary choice, a comparative analysis, a prioritization request, an experiment design request, a timing decision, or a remediation planning request; and
upon detecting structural evidence insufficiency and a decision shape and the absence of any safety or content-policy concern, reclassifying the output from the low band to the qualified band and permitting advisory publication.

## INDEPENDENT CLAIM 12

12. A computer-implemented system for cross-session artificial intelligence execution failure hardening, the system comprising one or more processors and one or more non-transitory computer-readable media storing instructions that, when executed by the one or more processors, cause the one or more processors to perform operations comprising:
maintaining a failure signature database comprising, for each recorded session failure, a behavioral signature computed as a cryptographic hash of a combination of a phase route identifier, a retry count, a validator result set, and a constraint symbol set associated with the failed session;
at the start of each new processing session, computing a pre-run behavioral signature using the same cryptographic hash computation as the failure signature database, and comparing the pre-run behavioral signature against stored behavioral signatures in the failure signature database to determine a similarity score;
when a stored behavioral signature has a similarity score above a recurrence threshold relative to the pre-run behavioral signature, classifying the session as a recurrence at one of a plurality of severity levels based on the similarity score;
at a highest severity level of the plurality of severity levels, injecting one or more corrective rules derived from a resolution associated with the stored behavioral signature into the phase configuration of the new processing session before phase execution begins; and
enforcing, by a drift guard, a prohibition against injected corrective rules that modify a core enforcement protocol, weaken a validation gate, reduce a retry threshold, bypass a hardlock criterion, or introduce scope broadening.

## INDEPENDENT CLAIM 13

13. A computer-implemented method for multi-phase artificial intelligence output enforcement, the method comprising:
receiving a synthesized artificial intelligence output for pre-publication validation;
enforcing, in a strictly ordered sequence, a first enforcement layer comprising structural validation checks on the synthesized output, a second enforcement layer comprising removal of protocol-internal language from the synthesized output followed by a semantic hardening audit, a third enforcement layer comprising detection of output collapse indicators and detection of semantic placeholder stubs in the synthesized output, and a fourth enforcement layer comprising resolution of a publication state to exactly one of a certified state, an advisory state, or a withheld state by a single canonical publication decision module;
wherein no enforcement layer in the strictly ordered sequence may be skipped, reordered, or bypassed;
wherein failure of any enforcement layer triggers a recovery procedure before proceeding to the next enforcement layer rather than bypassing the failing enforcement layer; and
wherein the fourth enforcement layer maintains a canonical set of forbidden refusal strings, and wherein detection of any forbidden refusal string in the synthesized output before the fourth enforcement layer causes rejection of the synthesized output and routing to a synthesis recovery procedure.

## INDEPENDENT CLAIM 14

14. The method of claim 13, wherein the synthesis recovery procedure comprises a cascade of recovery levels, each recovery level attempting a progressively less constrained synthesis of the synthesized output, and wherein the cascade terminates at a recovery level that produces a non-empty output satisfying the third enforcement layer and the fourth enforcement layer, or terminates in a withheld state if no recovery level produces a satisfying output.

## INDEPENDENT CLAIM 15

15. A computer-implemented method for deterministic pre-phase artificial intelligence cognition, the method comprising:
before executing any processing phase of a multi-phase artificial intelligence pipeline, executing a mandatory cognitive pipeline comprising, in a fixed sequential order:
a first step comprising constructing a problem model comprising a set of entities, a set of goals, a set of constraints, a set of known facts, a set of unknowns, a set of assumptions each classified by type and fragility, a set of causal links each comprising a source entity, a target entity, a strength rating, and a reversibility indicator, and a model hash computed as a cryptographic hash of the problem model;
a second step comprising generating a ranked set of hypotheses each comprising a hypothesis identifier, a summary, supporting evidence, associated assumptions, potential disconfirming evidence, a risk rating, and a composite score;
a third step comprising, for each hypothesis in the ranked set, applying an adversarial challenge comprising evaluation of four Boolean flags indicating contradiction, unsupported assumption, inferior explanatory power, and scenario failure, and computing a per-hypothesis verdict of pass, partial, or fail;
a fourth step comprising constructing an uncertainty map comprising a set of supported claims, a set of active assumptions, a set of critical unknowns, a set of fragile points, and a session-level confidence level;
a fifth step comprising computing, for each hypothesis, a consequence simulation comprising a primary outcome, a set of secondary effects, a worst-case outcome, a reversibility classification, a time horizon classification, and a failure severity classification;
a sixth step comprising computing a knowledge confidence score representing a ratio of facts verified by the problem model to inferences made during processing;
a seventh step comprising evaluating, against five predetermined criteria, whether a decision associated with the user input is structurally determined before full phase execution, and upon all five criteria being satisfied, overriding the phase execution route with a minimal execution route; and
an eighth step comprising computing a cognitive commit token as an HMAC of all outputs of the first through seventh steps and appending the cognitive commit token to a proof chain associated with the session.

## INDEPENDENT CLAIM 16

16. A computer-implemented system for channel-specific artificial intelligence output generation, the system comprising one or more processors and one or more non-transitory computer-readable media storing instructions that, when executed by the one or more processors, cause the one or more processors to perform operations comprising:
receiving a single user input;
assigning the single user input to an immutable route family from a set of route families, wherein the route family assignment cannot be changed after assignment by any processing phase output;
producing, from the single user input, a plurality of output variants differentiated by channel, wherein each channel variant is governed by a distinct content permission profile specifying content that is permitted and content that is prohibited for that channel;
validating each channel variant independently against the content permission profile corresponding to that channel's output variant; and
preventing delivery of any channel variant that has not independently passed validation against its corresponding content permission profile.

## INDEPENDENT CLAIM 17

17. The system of claim 16, wherein the content permission profile of a first channel permits use of a subject identifier in the output of the first channel and wherein the content permission profile of a second channel prohibits use of the same subject identifier in the output of the second channel, and wherein the validation of the first channel variant and the validation of the second channel variant are performed independently such that a passing result for the first channel variant does not affect the validation result for the second channel variant.

## INDEPENDENT CLAIM 18

18. A non-transitory computer-readable medium storing instructions that, when executed by one or more processors, cause the one or more processors to perform a method for session state management in an artificial intelligence governance system, the method comprising:
maintaining a three-layer session status for each session, the three-layer session status comprising a session-layer status selected from a set of session-layer status values, a finalization-layer status selected from a set of finalization-layer status values, and an output-layer status selected from a set of output-layer status values;
enforcing, at a database persistence layer rather than at an application logic layer, a canonical set of legal combinations of the session-layer status, the finalization-layer status, and the output-layer status, wherein any write operation that would produce a three-layer session status combination not present in the canonical set is rejected by the database persistence layer;
upon a session reaching a terminal session-layer status, setting a terminal-state-locked indicator in the session record that prevents any further write operations to the session record through any code path; and
publishing the three-layer session status through a public-facing session evidence endpoint that exposes the finalization-layer status and the output-layer status without exposing internal phase data, internal validation results, or internal constraint identifiers.

## DEPENDENT CLAIMS — ADDITIONAL NARROWING

19. The method of claim 1, wherein the execution governor classifies the user input into the complexity tier based on a composite score comprising a token density measure, a domain specificity measure, an ambiguity index, and a decision-shape detection result.

20. The method of claim 1, wherein the plurality of confidence bands comprises a strong band, a qualified band, and a low band, and wherein the pre-publication gate maintains a canonical set of forbidden refusal strings, detection of any string of which in the synthesized output causes rejection of the synthesized output and routing to a synthesis recovery cascade.

21. The method of claim 1, wherein the phase dependency map specifies, for each pair of processing phases, a commutativity classification indicating whether the pair of processing phases is order-dependent or order-independent, and wherein the execution governor does not reorder a pair of processing phases classified as order-dependent.

22. The method of claim 4, wherein the non-disclosure instruction layer further defines a non-deliverable artifact class taxonomy comprising at least an internal enforcement diagnostic class, an audit note class, a quality gate note class, and a phase intermediate class, and wherein any output classified in a non-deliverable artifact class is blocked from delivery without scanning for content policy violations.

23. The computer-implemented system of claim 6, wherein the step hash is computed using deep-sorted JSON serialization in which all object keys are recursively sorted before hashing, such that the step hash is invariant to key insertion order variations across execution environments.

24. The method of claim 9, wherein the falsifiability record further comprises a grace window timestamp for records having a time-bounded evaluation window that is not parseable to a definite future date, wherein the falsifiability record is resolved to the INCONCLUSIVE resolution upon expiration of the grace window if no definite evaluation-due timestamp has been established.

25. The method of claim 13, wherein the third enforcement layer detects semantic placeholder stubs by applying a set of regular expression patterns matching apology phrases, inability statements, and placeholder indicators, and wherein the third enforcement layer applies an insight-preserved pattern whitelist to prevent removal of genuine analytical content that superficially resembles a prohibited pattern.

## CLAIM TO PRIORITY

The claims of this application that read on subject matter disclosed in U.S. Provisional Application No. 63/804,085, filed May 12, 2025, entitled "Urban Wolf Protocol: RESONANCE," are entitled to claim the benefit of the filing date of that provisional application pursuant to 35 U.S.C. § 119(e). Claims 1, 4, 11, 13, 16, 19, 20, and 21 are presented as entitled to such priority. All remaining claims are presented as covering subject matter first disclosed in the present application.

---

## CLAIM DEPENDENCY TREE (Attorney Reference)

```
1 (independent — May 12, 2025)
├── 2 (dependent on 1 — May 12, 2025 / CIP for enumerated codes)
│   └── 3 (dependent on 2 — CIP)
├── 4 (dependent on 1 — May 12, 2025 / CIP for specific NDL)
│   └── 5 (dependent on 4 — CIP)
├── 19 (dependent on 1 — CIP)
├── 20 (dependent on 1 — CIP)
└── 21 (dependent on 1 — CIP)

6 (independent — CIP)
├── 7 (dependent on 6 — CIP)
├── 8 (dependent on 6 — CIP)
└── 23 (dependent on 6 — CIP)

9 (independent — CIP)
├── 10 (dependent on 9 — CIP)
└── 24 (dependent on 9 — CIP)

11 (independent — May 12, 2025 / CIP for specific signals)

12 (independent — CIP)

13 (independent — May 12, 2025 / CIP for specific layers)
├── 14 (dependent on 13 — CIP)
└── 25 (dependent on 13 — CIP)

15 (independent — CIP)

16 (independent — May 12, 2025)
└── 17 (dependent on 16 — May 12, 2025)

18 (independent — CIP)

22 (dependent on 4 — CIP)
```
