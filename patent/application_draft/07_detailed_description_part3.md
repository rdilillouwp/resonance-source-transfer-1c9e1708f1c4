> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Application Draft Section 7: Detailed Description — Part 3 (Contradiction Referee, ADES Gate, and Terminal Authority)

---

## DETAILED DESCRIPTION — PART 3

### VII. Cross-Phase Contradiction Referee

#### A. Evaluation Context Construction

Referring to FIG. 7, after all protocol phases 242 have executed, the Cross-Phase Contradiction Referee module 600 constructs a CrossPhaseEvaluationContext 602 at step 604. The CrossPhaseEvaluationContext 602 is a frozen snapshot 606 of all phase outputs 328 and accumulated DecisionState 310. The freeze operation 608 prevents any mutation of the evaluation context 602 during the evaluation process.

#### B. Rule Evaluation in Fixed Priority Order

The Referee 600 evaluates six named rules 610 against the frozen context 602 in fixed priority order 612:

**R6 — CERTIFICATE_PRECONDITION_VIOLATION (blocking):** Evaluates structural prerequisites for certificate eligibility including required field presence, state completeness, and structural validator passage. If R6 fires at step 614, it is immediately assigned the `dispositive` disposition 616, and all remaining rules are assigned the `superseded` disposition 618 without evaluation.

**R1 — TIER_ASSERTION_MISMATCH (blocking):** Evaluated at step 620 when R6 has not fired. Detects logical inconsistencies between phase-level tier assertions 622 embedded in phase outputs and the session's actual governor tier 220.

**R2 — CONSTRAINT_INVERSION (blocking):** Evaluated at step 624. Detects when a downstream phase output 328 implicitly inverts the dominant constraint 402 locked by the Constraint Selection Engine 400, i.e., recommends an action inconsistent with the survival-ranked or dependency-ranked dominant constraint.

**R5 — CONFIDENCE_FLOOR_VIOLATION (blocking / advisory):** Evaluated at step 626. Detects when the session's overall confidence score 628 falls below the minimum confidence floor 630 defined for the session's delivery tier. When Inevitable Decision Mode 632 is active for the session, R5 is demoted from blocking to advisory at step 634.

**R3 — TONAL_REGISTER_DRIFT (repairable):** Evaluated at step 636. Detects when the register (formal/informal, clinical/emotional, analytical/prescriptive) of one phase output 328 is inconsistent with the overall register of the session. R3 is repairable.

**R4 — PHASE_FAMILY_CONTAMINATION (repairable):** Evaluated at step 638. Detects when output from a phase belonging to one route family (e.g., psychological analysis) appears in a session routed to a different route family (e.g., factual lookup). R4 is repairable.

#### C. Repair-and-Escalate Mechanism

For repairable rules R3 640 and R4 642, the Referee 600 implements a repair-and-escalate mechanism 644 at step 646. When a repairable rule fires, the Referee 600 identifies the affected phase 648 and invokes the Phase Executor 324 in-process at step 650 with stricter prompting 652 (in the illustrated embodiment, stricter prompting includes explicit instructions to maintain the established register and avoid cross-family content). The Phase Executor 324 produces a repaired phase output 654 that replaces the original output 328 in the evaluation context 602.

If the re-executed phase output 654 still triggers the same rule at step 656, the rule disposition is updated from `detected` to `escalated` and then to `blocked` at step 658, converting the repairable violation to a blocking violation.

If the re-executed phase output 654 does not trigger the rule, the rule disposition is updated to `repaired` at step 660.

#### D. Blocking Disposition Resolution

When at least one blocking violation exists at step 662, the Referee 600 designates one violation as dispositive 664 (the highest-priority blocking violation in the fixed evaluation order 612). Concurrent blocking violations are designated as superseded 666.

The Referee 600 assigns an action 668 of either `withhold` or `escalate` based on the disposition results. A `withhold` action 670 blocks delivery and suppresses certificate generation at step 672. A skip code 674 (CROSS_PHASE_CONTRADICTION_WITHHOLD) is recorded in the certificate generation log to identify the specific cause of certificate suppression.

#### E. Outcome Recording

The `crossPhaseRefereeOutcome` 676 is written to the session's `adaptiveIntelligence` field 678 at step 680. The outcome 676 records the disposition of each evaluated rule, the action taken, the dispositive blocker identity, and the timestamp. This record is available to the Certificate Generator 700, the Terminal Authority 800, and administrative review interfaces.

### VIII. ADES Containment and Artifact Class Delivery Gate

#### A. Artifact Classification

Referring to FIG. 8, every candidate output 682 produced by the synthesis module 684 is tagged with an artifact class 686 by the Artifact Classification module 688 at step 690. The artifact class 686 is selected from a defined set of artifact classes 692 comprising, in the illustrated embodiment:
- `user_final_answer` — the primary deliverable answer for user consumption
- `withhold_message` — a structured message explaining why an answer is withheld
- `internal_enforcement_diagnostic` — diagnostic output not for user consumption
- `audit_note` — internal audit record not for user consumption
- `quality_gate_note` — quality gate output not for user consumption
- `phase_intermediate` — intermediate phase output not for user consumption
- `user_partial_answer` — a partial answer admitted only under permissive fallback policies

#### B. Class Membership Gate

At step 694, the Delivery Gate module 696 evaluates the artifact class 686 against the set of deliverable classes 698. In the standard (non-permissive) delivery mode, the deliverable classes 698 comprise only `user_final_answer` and `withhold_message`. Candidate outputs 682 with non-deliverable artifact classes are rejected at step 700 without further content evaluation.

The route-family-aware delivery gate variant 702 additionally admits `user_partial_answer` to the deliverable classes 698 when the session's route family 232 has been configured with a permissive fallback policy 704.

#### C. Diagnostic Leak Pattern Scan

For candidate outputs 682 that pass the class membership gate, the Diagnostic Leak Scanner 706 applies a pattern library 708 at step 710. The pattern library 708 comprises a set of regular expression patterns 712 matching internal system state strings that must not appear in user-facing output.

The pattern library 708 in the illustrated embodiment includes patterns matching: internal terminal state labels from the governance contract 714 (such as VALID_DECISION, DEGRADED_DECISION, FAILED, HARDLOCK), internal containment state strings 716, and internal enforcement diagnostic identifiers 718.

When any pattern 712 matches content in the candidate output 682 at step 720, the candidate is rejected 722 regardless of its artifact class.

#### D. Sanitized Withhold Generation

When a candidate output 682 fails either the class membership gate 694 or the diagnostic leak scan 710, the Sanitized Withhold Generator 724 produces a withhold artifact 726 at step 728. The withhold artifact 726 is constructed using the WithholdReason enum 730, which restricts the internal reason to a defined set of enumerated values. The withhold message presented to the user contains no internal system labels, no breach type codes, and no implementation-specific terminology.

### IX. Terminal Authority and Publication State Translation

#### A. Single Chokepoint Architecture

Referring to FIG. 9, the Terminal Authority module 800 is the single authorized chokepoint between the system's internal execution state 802 and the user-facing publication state 804. The governance constraint 806 enforces that no other module in the system 100 may produce or modify the user-facing publication state 804 after the Terminal Authority 800 has executed.

#### B. Input Evaluation

The Terminal Authority 800 evaluates the following session fields at step 808:
- finalStatus 810 and outputStatus 812: must satisfy the canonical terminal combination 814 for the target publication state
- publicationState 816: if already set (by a prior invocation), must be consistent
- integrityScore 818: a computed score reflecting the overall quality of the session's processing; scores below a defined threshold (70 in the illustrated embodiment) prevent the `certified` publication state
- terminalAssessment.certification_passed 820: when explicitly false, prevents the `certified` publication state

Critical failure conditions 822 are evaluated first. If any critical failure condition 822 is present, the Terminal Authority 800 cannot assign the `certified` verdict regardless of other field values.

#### C. Internal-to-Public Translation Table

The Terminal Authority 800 applies a translation table 824 at step 826 mapping internal terminal states 802 to public publication states 804. In the illustrated embodiment, the translation table 824 is defined in `shared/governance-contract.ts` as:

- Internal VALID_DECISION → public `certified`
- Internal DEGRADED_DECISION → public `advisory`
- Internal FAILED → public `withheld` (with recovery path to `advisory` for safe decision-shaped inputs)
- Internal HARDLOCK → public `withheld`

This translation table 824 is the single canonical source for the internal-to-public mapping. All downstream modules that display or process the publication state 804 consume it from this table; no other module computes the translation independently.

#### D. Field Governance

The Terminal Authority 800 governs all user-visible fields in a single pass 828:
- publicationState 804: set according to translation table 824
- finalStatus 810 and outputStatus 812: set according to canonical tuple 814
- synthesizedOutput 830: the body of the answer the user reads; set from the approved synthesis candidate
- terminalAssessment.delivery_tier 832 and terminalAssessment.certification_passed 834: set according to the verdict
- adaptiveIntelligence.confidenceLevel 836 and confidenceJustification 838: set according to the verdict and cognitive contract results

After the Terminal Authority 800 completes its single pass 828, these fields are locked. Subsequent operations (certificate generation, output bundle assembly, emergence detection) may read but not modify these fields.

#### E. Canonical Tuple Preservation

The Canonical Tuple Preservation module 840 at step 842 ensures that any rescue or recovery path that re-invokes the session finalization function cannot overwrite a previously decided publication state 804. The derivePreservedCanonicalTuple() 844 function applies three priority rules:

1. If publicationState 816 is already set: derive the full tuple from publicationState 816 (canonical authority)
2. If prior finalStatus 810 and outputStatus 812 are already set: preserve them (earlier decision takes precedence)
3. Otherwise: default to (certified, delivered) for the clean first-write case

Rule 1 prevents the "certified upgrade" race condition in which a rescue path upgrades a previously degraded session to certified status. The Canonical Tuple Preservation module 840 enforces this constraint independently of the Terminal Authority 800, providing defense-in-depth.
