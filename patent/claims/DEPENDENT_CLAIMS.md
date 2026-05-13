> **Draft for attorney review only. Not valid as filed. Not legal advice. Draft claims for attorney review only. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **Draft claims for attorney review only. All claims require attorney review, reformulation, and final approval before filing.**

# DEPENDENT CLAIMS — Standalone Reference File

This file presents all dependent claims organized by their parent independent claim for quick attorney reference. For the complete integrated claim set in exact USPTO filing format, see `patent/claims/SYSTEM_CLAIMS.md`.

---

## Dependent on Claim 1 (Multi-Phase Governance Method)

**Claim 2.** The method of claim 1, wherein triggering the terminal halt comprises: assigning an enumerated canonical code to the terminal halt, the enumerated canonical code identifying a specific failure reason; setting a terminal-state-locked flag in a session record associated with the user input, the terminal-state-locked flag preventing any further modifications to the session record including modifications attempted through any authorization path; and writing an immutable audit log entry recording the enumerated canonical code, a timestamp, and a session identifier.

**Claim 3.** The method of claim 2, further comprising: maintaining an administrative override permission matrix mapping each enumerated canonical code to a corresponding override authorization level; and permitting an administrative override of the terminal halt only upon verification that an administrator holds the override authorization level corresponding to the assigned enumerated canonical code.

**Claim 4.** The method of claim 1, further comprising: injecting, at session initiation and without per-call reactivation, a non-disclosure instruction layer into every artificial intelligence model call associated with the session, the non-disclosure instruction layer defining a set of permitted disclosures comprising evidence that internal processing occurred and a set of prohibited disclosures comprising explanation of how the internal processing occurred; enforcing a mandatory abstraction rule wherein the artificial intelligence is required to substitute outcome-describing language whenever the artificial intelligence is about to produce mechanism-describing language; and enforcing a non-reconstruction standard wherein no output produced by the artificial intelligence contains sufficient detail to enable reconstruction of the governance system's internal processing architecture by a reader of the output.

**Claim 5.** The method of claim 4, further comprising: inspecting, by a prompt inspector, each user input before submission to an artificial intelligence model to detect a protocol-extraction attempt comprising at least one of a self-referential query about the governance system, an instruction to reveal internal processing steps, or a recursive restart command; and upon detection of a protocol-extraction attempt, routing the artificial intelligence model call to a meta-handling path that produces a response using only the set of permitted disclosures, without producing any content from the set of prohibited disclosures.

**Claim 19.** The method of claim 1, wherein the execution governor classifies the user input into the complexity tier based on a composite score comprising a token density measure, a domain specificity measure, an ambiguity index, and a decision-shape detection result.

**Claim 20.** The method of claim 1, wherein the plurality of confidence bands comprises a strong band, a qualified band, and a low band, and wherein the pre-publication gate maintains a canonical set of forbidden refusal strings, detection of any string of which in the synthesized output causes rejection of the synthesized output and routing to a synthesis recovery cascade.

**Claim 21.** The method of claim 1, wherein the phase dependency map specifies, for each pair of processing phases, a commutativity classification indicating whether the pair of processing phases is order-dependent or order-independent, and wherein the execution governor does not reorder a pair of processing phases classified as order-dependent.

**Claim 22.** The method of claim 4, wherein the non-disclosure instruction layer further defines a non-deliverable artifact class taxonomy comprising at least an internal enforcement diagnostic class, an audit note class, a quality gate note class, and a phase intermediate class, and wherein any output classified in a non-deliverable artifact class is blocked from delivery without scanning for content policy violations.

---

## Dependent on Claim 6 (Cryptographic Provenance System)

**Claim 7.** The system of claim 6, wherein the decision proof object further comprises a replay object embedding the input hash within the ordered execution path, and wherein the verification function is further configured to confirm that the input hash embedded in the replay object matches the input hash at the top level of the decision proof object, thereby detecting input substitution attacks.

**Claim 8.** The system of claim 6, wherein the proof version identifier identifies one of a plurality of versioned proof schema definitions, each versioned proof schema definition specifying a distinct set of fields to be included in the execution hash computation, and wherein the verification function applies the execution hash computation algorithm corresponding to the proof version identifier present in a proof being verified.

**Claim 23.** The computer-implemented system of claim 6, wherein the step hash is computed using deep-sorted JSON serialization in which all object keys are recursively sorted before hashing, such that the step hash is invariant to key insertion order variations across execution environments.

---

## Dependent on Claim 9 (Falsifiability Method)

**Claim 10.** The method of claim 9, wherein the step of extracting, validating, and storing the falsifiability record is performed in a non-blocking manner such that a failure of the extracting, validating, or storing step does not prevent publication of the synthesized artificial intelligence output from which the conditional prediction was extracted.

**Claim 24.** The method of claim 9, wherein the falsifiability record further comprises a grace window timestamp for records having a time-bounded evaluation window that is not parseable to a definite future date, wherein the falsifiability record is resolved to the third resolution upon expiration of the grace window if no definite evaluation-due timestamp has been established.

---

## Dependent on Claim 13 (Four-Layer Enforcement Method)

**Claim 14.** The method of claim 13, wherein the synthesis recovery procedure comprises a cascade of recovery levels, each recovery level attempting a progressively less constrained synthesis of the synthesized output, and wherein the cascade terminates at a recovery level that produces a non-empty output satisfying the third enforcement layer and the fourth enforcement layer, or terminates in a withheld state if no recovery level produces a satisfying output.

**Claim 25.** The method of claim 13, wherein the third enforcement layer detects semantic placeholder stubs by applying a set of regular expression patterns matching apology phrases, inability statements, and placeholder indicators, and wherein the third enforcement layer applies an insight-preserved pattern whitelist to prevent removal of genuine analytical content that superficially resembles a prohibited pattern.

---

## Dependent on Claim 16 (Channel-Specific Output System)

**Claim 17.** The system of claim 16, wherein the content permission profile of a first channel permits use of a subject identifier in the output of the first channel and wherein the content permission profile of a second channel prohibits use of the same subject identifier in the output of the second channel, and wherein the validation of the first channel variant and the validation of the second channel variant are performed independently such that a passing result for the first channel variant does not affect the validation result for the second channel variant.

---

## Dependency Tree Summary

```
Claim 1 → Claims 2, 3, 4, 5, 19, 20, 21
Claim 2 → Claim 3
Claim 4 → Claim 5, 22
Claim 6 → Claims 7, 8, 23
Claim 9 → Claims 10, 24
Claim 13 → Claims 14, 25
Claim 16 → Claim 17
Claim 18 → (no dependents in current set)
```

**Total: 18 independent claims + 7 dependent claims = 25 claims total.**

Excess claim fees apply for more than 3 independent claims (15 excess) and more than 20 total claims (5 excess). Attorney must calculate excess claim fees at current micro entity rates before filing.
