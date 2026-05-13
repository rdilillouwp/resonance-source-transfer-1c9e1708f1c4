> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Application Draft Section 6: Detailed Description — Part 2 (Constraint Selection and Hardlock)

---

## DETAILED DESCRIPTION — PART 2

### V. Constraint Selection Engine

#### A. Overview and Trigger Condition

Referring to FIG. 4, the Constraint Selection Engine (CSE) module 400 is triggered after execution of constraint-relevant phases 242 in decision-type sessions. The CSE 400 implements an eight-step deterministic process for selecting a single dominant constraint 402 from a plurality of candidate constraints 404 extracted from the session.

The CSE 400 is triggered only when the route profile 232 is classified as a decision route by the Decision Route Authority module 406. The Decision Route Authority 406 classifies user input 202 as decision-shaped when the input contains decision-asking language patterns and at least one temporal or dependency indicator.

#### B. Step 1: Candidate Extraction

At step 410, the CSE 400 submits an extraction prompt 412 to an AI language model 160 to extract a plurality of candidate constraints 404 from the user input 202 and prior phase outputs 306. The extraction is bounded to a maximum of seven candidates (MAX_EXTRACTION_CANDIDATES) in the illustrated embodiment. The AI model 160 returns candidate constraint strings 414 in a structured format.

#### C. Step 2: Non-Constraint Filtering

At step 416, the CSE 400 applies a non-constraint keyword filter 418 to each candidate 414. The non-constraint keyword filter 418 comprises a set of regular expression patterns that identify content that expresses preferences, aspirations, emotional states, or meta-commentary rather than binding external constraints. Candidates matching any filter pattern are discarded at step 420.

Examples of non-constraint patterns include patterns matching: "I want," "I wish," "I hope," "I prefer," "excited about," "looking forward to," "personal brand," "thought leader," and candidates beginning with meta-commentary language such as "this suggests" or "indicates that."

#### D. Step 3: Proxy Label Expansion

At step 422, the CSE 400 applies a proxy expansion mapping 424 to each remaining candidate. The proxy expansion mapping 424 associates common proxy labels (brief, vague descriptions) with their explicit consequence chain expansions (specific, outcome-anchored descriptions). For example, the proxy label "financial stress" is expanded to "loss of stable income leading to inability to cover essential living expenses" in the illustrated embodiment.

Proxy expansion ensures that vague labels compete in the tournament on equal terms with specific constraints by resolving them to their underlying consequence chains before comparison.

#### E. Step 4: Semantic Clustering and Normalization

At step 426, the CSE 400 maps each candidate to a semantic cluster 428 using a cluster mapping 430. The cluster mapping 430 defines a plurality of semantic clusters (income_loss, child_impact, mortgage_default, dependency_burden, career_stagnation, time_window_closure in the illustrated embodiment) each with associated keyword patterns and synonym lists.

When multiple candidates map to the same semantic cluster 428, they are merged at step 432 into a single cluster representative 434. Only the cluster representative 434 from each cluster competes in the tournament, preventing the same underlying constraint from winning by appearing multiple times under different surface labels.

#### F. Step 5: Category Classification

At step 436, each cluster representative 434 is classified into a constraint category 438 from the ranked category hierarchy 440. The ranked category hierarchy 440 in the illustrated embodiment comprises:
- survival (rank 6) — constraints involving basic sustenance, solvency, or shelter
- dependency (rank 5) — constraints involving obligations to dependents (children, elders, partners)
- time (rank 4) — constraints involving irreversible time window expiration
- irreversibility (rank 3) — constraints involving one-way door decisions
- structural (rank 2) — constraints involving legal, contractual, or regulatory obligations
- opportunity (rank 1) — constraints involving potential upside or growth

#### G. Step 6: Pairwise Elimination Tournament

At step 442, the CSE 400 executes a pairwise elimination tournament 444 using the tournament engine 446. The tournament engine 446 compares candidates in pairs using a predefined priority criterion sequence 448. In the illustrated embodiment, the priority criterion sequence 448 is: non_recoverability → time_sensitivity → dependency_impact → systemic_cascade → financial_impact → category_rank (tiebreaker).

For each pair comparison, the tournament engine 446 evaluates the first criterion 450 on which the two candidates differ. The candidate scoring higher on that criterion wins the comparison. Category rank 440 serves as the final tiebreaker when all other criteria are equal.

The tournament produces a single tournament winner 452.

#### H. Step 7: Protected System Override

At step 454, the CSE 400 checks whether the tournament winner 452 matches any target in the protected system override set 456. The protected system override set 456 comprises targets that represent preferences or aspirational goals rather than binding constraints, including: "career growth," "identity fulfillment," "financial optimization," "upside opportunity," "preference satisfaction," "status," "prestige," and "emotional relief."

When the tournament winner 452 matches a protected override target, and at least one non-protected candidate exists in the candidate set 404, the CSE 400 replaces the tournament winner 452 with the next-highest non-protected candidate at step 458.

#### I. Step 8: Stability Cross-Validation

At step 460, the CSE 400 re-executes the tournament up to a maximum number of times (MAX_PSYCH_SELECTION_RUNS = 2 in the illustrated embodiment) to verify consistency of the dominant constraint selection 402.

#### J. Audit Trail Recording

The CSE 400 records the constraint selection trace 462 comprising: all candidate constraints 404, the elimination rounds 464, the final dominant constraint 402, the selection reason 466, a collapse risk flag 468, and a stability result 470. The constraint selection trace 462 is persisted to the session record 182 and incorporated into the cryptographic certificate 188 at the certification stage.

### VI. Hardlock Manager

#### A. Trigger Condition Detection

Referring to FIG. 5, a hardlock trigger condition 500 is detected when a phase validator 502 produces a validation result 504 with the hardlocked flag 506 set to true. The phase validator 502 is invoked after each phase execution and evaluates the phase output 328 against a set of validation rules 508.

When the hardlocked flag 506 is set, the system 100 maps the triggering rule identifier 510 to a breach type 512 using the breach type classification table 514. In the illustrated embodiment, the breach type classification table 514 maps:
- `no_symbolic_validator` → SYMBOLIC_CONTAMINATION
- `forbidden_pattern_validator` → SECTION_0_VIOLATION
- `legal_safety_validator` → LEGAL_SAFETY_FAILURE
- Default → HARDLOCK_CONDITION_MET

#### B. Terminal State Write

Upon hardlock trigger, the Hardlock Manager module 516 writes the terminal state at step 518. In the illustrated embodiment, when Terminal Outcome V2 mode is enabled, the Hardlock Manager 516 constructs a failure envelope 520 using buildFailureEnvelopeOutcome() and calls persistTerminalOutcome() 522 as the single atomic writer. When V2 mode is disabled (legacy path), the Hardlock Manager 516 calls legacyWriteSessionStatusColumns() 524 to set the session status to "hardlocked" directly.

The atomic write 522 ensures that the session status, final status, and output status are updated as a single database transaction 526 that cannot be partially committed, eliminating the partial-state window that a two-write pattern could produce.

#### C. Credit Restoration

At step 528, the Hardlock Manager 516 invokes restoreTokenUsage() 530 to restore usage credits consumed by the session:

1. The Hardlock Manager 516 queries the audit log 186 for any prior `token_restored` events for the session at step 532. If a prior restoration record exists, the current restoration is skipped at step 534 to prevent double restoration.

2. If no prior restoration exists, the Hardlock Manager 516 retrieves the user session record at step 536 and checks the `hasRun` flag 538. If the flag 538 indicates the session token has not been consumed, restoration is skipped.

3. If the token has been consumed, the Hardlock Manager 516 calls tryUnmarkSessionTokenUsed() 540 to restore the session token at step 542.

4. If the user session is associated with an invite code identifier 544, the Hardlock Manager 516 calls decrementInviteCodeUseCount() 546 to restore the invite code credit at step 548.

5. The Hardlock Manager 516 logs either a `token_restored` 550 or `token_restore_skipped` 552 event to the audit log 186.

#### D. Immutable Audit Record

At step 554, the Hardlock Manager 516 creates an immutable audit log entry 556 comprising: the breach type 512, the triggering phase identifier 510, the triggering reason 558, an optional prompt hash 560 (when the triggering prompt is available), and a timestamp 562. The audit log entry 556 is written to the audit log 186 as a non-modifiable record.

#### E. User-Facing Presentation

The hardlock reason 558 presented to the user is selected from an enumerated set of sanitized reason descriptions 564. The sanitized descriptions 564 contain no internal system state labels, no breach type codes, and no implementation-specific terminology. The mapping from breach type 512 to sanitized description 564 is maintained in a public contract 566 (implemented in `shared/hardlock-public-contract.ts` in the illustrated embodiment).

#### F. Administrator Override

An administrator override 568 may be initiated by an authorized administrator at step 570. The administrator supplies a justification string 572 and an override-by identifier 574. The Hardlock Manager 516 computes a SHA-256 override hash 576 from the session identifier, justification 572, override-by identifier 574, and timestamp 578. The override hash 576, justification 572, override-by identifier 574, and timestamp 578 are recorded in an audit log entry 580 with a critical severity designation 582 (implemented as `severity: "AUDIT_CRITICAL"` in the illustrated embodiment). The session state is then transitioned back to an active execution state at step 584 at the phase index 586 where the hardlock occurred.
